// Download one region out of a large remote PMTiles map file.
//
// The remote file (the daily OpenStreetMap planet build) is about 140 GB. This
// reads only its index, works out which tiles fall inside the chosen region,
// and downloads just those byte ranges into a new, self-contained map file.
// Downloads can be paused and resumed.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const fmt = require('./pmtiles-format');

const REQUEST_BYTES = Number(process.env.OM_REQUEST_BYTES) || 12 * 1024 * 1024; // target size of one download request (tests set it smaller)
const GAP_BYTES = 128 * 1024; // skip over gaps larger than this
const PARALLEL = 4;

// ---------------------------------------------------------------------------
// Region covering: which tile ids touch a polygon
// ---------------------------------------------------------------------------
function project(lon, lat) {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

function polygonsOf(geometry) {
  if (!geometry) throw new Error('Region has no shape.');
  if (geometry.type === 'Feature') return polygonsOf(geometry.geometry);
  if (geometry.type === 'FeatureCollection') return geometry.features.flatMap(polygonsOf);
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  throw new Error('Region must be a polygon.');
}

function segmentTouchesBox(ax, ay, bx, by, x0, y0, x1, y1) {
  if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) return false;
  let t0 = 0; let t1 = 1;
  const dx = bx - ax; const dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; } else {
      const r = q[i] / p[i];
      if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return true;
}

class Ranges {
  constructor() { this.start = []; this.end = []; }
  add(s, e) { this.start.push(s); this.end.push(e); }
  merged() {
    const n = this.start.length;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    const st = this.start;
    order.sort((a, b) => st[a] - st[b]);
    const outS = []; const outE = [];
    for (let k = 0; k < n; k++) {
      const s = this.start[order[k]]; const e = this.end[order[k]];
      if (outS.length && s <= outE[outE.length - 1]) { if (e > outE[outE.length - 1]) outE[outE.length - 1] = e; } else { outS.push(s); outE.push(e); }
    }
    return { start: Float64Array.from(outS), end: Float64Array.from(outE), count: outS.length };
  }
}

function coverPolygon(rings, minZoom, maxZoom, ranges) {
  // Flatten edges in world coordinates (0..1)
  const ex1 = []; const ey1 = []; const ex2 = []; const ey2 = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const a = project(ring[i][0], ring[i][1]); const b = project(ring[i + 1][0], ring[i + 1][1]);
      if (a[0] === b[0] && a[1] === b[1]) continue;
      ex1.push(a[0]); ey1.push(a[1]); ex2.push(b[0]); ey2.push(b[1]);
    }
  }
  const E = ex1.length;
  if (!E) return;
  // Horizontal bands speed up the inside test
  const BANDS = 4096;
  const bands = Array.from({ length: BANDS }, () => []);
  for (let i = 0; i < E; i++) {
    const lo = Math.max(0, Math.floor(Math.min(ey1[i], ey2[i]) * BANDS));
    const hi = Math.min(BANDS - 1, Math.floor(Math.max(ey1[i], ey2[i]) * BANDS));
    for (let b = lo; b <= hi; b++) bands[b].push(i);
  }
  const inside = (px, py) => {
    const list = bands[Math.max(0, Math.min(BANDS - 1, Math.floor(py * BANDS)))];
    let c = false;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      if ((ey1[i] > py) !== (ey2[i] > py) && px < ((ex2[i] - ex1[i]) * (py - ey1[i])) / (ey2[i] - ey1[i]) + ex1[i]) c = !c;
    }
    return c;
  };
  const all = new Uint32Array(E);
  for (let i = 0; i < E; i++) all[i] = i;

  const visit = (z, x, y, edges) => {
    const size = 1 / 2 ** z;
    const x0 = x * size; const y0 = y * size; const x1 = x0 + size; const y1 = y0 + size;
    const sub = [];
    for (let k = 0; k < edges.length; k++) {
      const i = edges[k];
      if (segmentTouchesBox(ex1[i], ey1[i], ex2[i], ey2[i], x0, y0, x1, y1)) sub.push(i);
    }
    const pos = fmt.zxyToId(z, x, y) - fmt.zoomBase(z);
    if (sub.length === 0) {
      if (!inside(x0 + size / 2, y0 + size / 2)) return;
      for (let zz = Math.max(z, minZoom); zz <= maxZoom; zz++) {
        const span = 4 ** (zz - z);
        ranges.add(fmt.zoomBase(zz) + pos * span, fmt.zoomBase(zz) + (pos + 1) * span);
      }
      return;
    }
    if (z >= minZoom) ranges.add(fmt.zoomBase(z) + pos, fmt.zoomBase(z) + pos + 1);
    if (z < maxZoom) {
      visit(z + 1, x * 2, y * 2, sub); visit(z + 1, x * 2 + 1, y * 2, sub);
      visit(z + 1, x * 2, y * 2 + 1, sub); visit(z + 1, x * 2 + 1, y * 2 + 1, sub);
    }
  };
  visit(0, 0, 0, all);
}

function covering(geometry, minZoom, maxZoom) {
  const ranges = new Ranges();
  for (const rings of polygonsOf(geometry)) coverPolygon(rings, minZoom, maxZoom, ranges);
  return ranges.merged();
}

function boundsOf(geometry) {
  let b = [180, 90, -180, -90];
  for (const rings of polygonsOf(geometry)) for (const p of rings[0]) b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])];
  return b;
}

// ---------------------------------------------------------------------------
// HTTP range reader
// ---------------------------------------------------------------------------
class RemoteFile {
  constructor(url, { signal } = {}) {
    this.url = url;
    this.signal = signal;
    this.agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: PARALLEL + 2 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: PARALLEL + 2 }) };
    this.bytesFetched = 0;
  }

  close() { this.agents['http:'].destroy(); this.agents['https:'].destroy(); }

  once(url, start, end, redirects = 0) {
    return new Promise((resolve, reject) => {
      const u = new URL(url);
      const lib = u.protocol === 'http:' ? http : https;
      const req = lib.request(u, {
        method: 'GET', agent: this.agents[u.protocol],
        headers: { Range: `bytes=${start}-${end}`, 'User-Agent': 'OfflineMaps/0.1 (map download)', 'Accept-Encoding': 'identity' },
      }, (res) => {
        const code = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          if (redirects >= 5) return reject(new Error('Too many redirects from the map server.'));
          const next = new URL(res.headers.location, u).toString();
          if (code === 301 || code === 308) this.url = next;
          return resolve(this.once(next, start, end, redirects + 1));
        }
        if (code === 404) { res.resume(); const e = new Error('The map build was not found on the server (it may have been replaced by a newer one).'); e.fatal = true; return reject(e); }
        if (code !== 206) { res.resume(); const e = new Error(`The map server answered ${code} instead of a partial download.`); e.fatal = code === 200 || code === 403 || code === 416; return reject(e); }
        const want = end - start + 1;
        const chunks = []; let got = 0;
        res.on('data', (c) => { chunks.push(c); got += c.length; });
        res.on('end', () => {
          if (got !== want) return reject(new Error(`Download was cut short (${got} of ${want} bytes).`));
          this.bytesFetched += got;
          const body = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, got);
          chunks.length = 0;
          resolve(body);
        });
        res.on('error', reject);
      });
      req.setTimeout(60000, () => req.destroy(new Error('The map server stopped responding.')));
      req.on('error', reject);
      if (this.signal) {
        if (this.signal.aborted) req.destroy(new Error('aborted'));
        else {
          // The listener must be removed when the request ends. Left in place, it keeps the request,
          // and with it every piece of map data it fetched, in memory until the whole download ends.
          const onAbort = () => req.destroy(new Error('aborted'));
          this.signal.addEventListener('abort', onAbort, { once: true });
          req.once('close', () => this.signal.removeEventListener('abort', onAbort));
        }
      }
      req.end();
    });
  }

  async read(start, length) {
    const end = start + length - 1;
    let lastErr;
    for (let attempt = 0; attempt < 7; attempt++) {
      if (this.signal && this.signal.aborted) throw new Error('aborted');
      try { return await this.once(this.url, start, end); } catch (e) {
        lastErr = e;
        if (e.fatal || (this.signal && this.signal.aborted)) throw e;
        await new Promise((r) => setTimeout(r, Math.min(30000, 1000 * 2 ** attempt)));
      }
    }
    throw lastErr;
  }
}

async function pool(items, limit, fn) {
  let next = 0; let failed = null;
  const worker = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try { await fn(items[i], i); } catch (e) { failed = failed || e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed) throw failed;
}

// ---------------------------------------------------------------------------
// Plan: read the remote index and decide exactly which bytes are needed
// ---------------------------------------------------------------------------
class Grow {
  constructor() { this.cap = 1 << 16; this.n = 0; this.ids = new Float64Array(this.cap); this.offsets = new Float64Array(this.cap); this.lengths = new Uint32Array(this.cap); this.runs = new Uint32Array(this.cap); }
  push(id, off, len, run) {
    if (this.n === this.cap) {
      this.cap *= 2;
      for (const k of ['ids', 'offsets']) { const a = new Float64Array(this.cap); a.set(this[k]); this[k] = a; }
      for (const k of ['lengths', 'runs']) { const a = new Uint32Array(this.cap); a.set(this[k]); this[k] = a; }
    }
    this.ids[this.n] = id; this.offsets[this.n] = off; this.lengths[this.n] = len; this.runs[this.n] = run; this.n++;
  }
}

async function plan({ url, geometry, minZoom, maxZoom, signal, onStatus = () => {} }) {
  const remote = new RemoteFile(url, { signal });
  try {
    onStatus({ phase: 'index', message: 'Reading the map index' });
    const head = await remote.read(0, 16384);
    const h = fmt.parseHeader(head);
    if (!h.clustered) throw new Error('This map file cannot be partially downloaded (it is not clustered).');
    const zMin = Math.max(h.minZoom, minZoom ?? h.minZoom);
    const zMax = Math.min(h.maxZoom, maxZoom ?? h.maxZoom);
    const cover = covering(geometry, zMin, zMax);

    const overlaps = (lo, hi, from) => {
      // first range index whose end > lo, starting the search at `from`
      let j = from;
      while (j < cover.count && cover.end[j] <= lo) j++;
      return { j, hit: j < cover.count && cover.start[j] < hi };
    };

    const picked = new Grow();
    let dirBytes = 0;

    const takeTiles = (d) => {
      let j = 0;
      for (let i = 0; i < d.n; i++) {
        if (d.runs[i] === 0) continue;
        const a = d.ids[i]; const b = a + d.runs[i];
        while (j < cover.count && cover.end[j] <= a) j++;
        for (let k = j; k < cover.count && cover.start[k] < b; k++) {
          const s = Math.max(a, cover.start[k]); const e = Math.min(b, cover.end[k]);
          picked.push(s, d.offsets[i], d.lengths[i], e - s);
        }
      }
    };

    const walk = async (d, depth) => {
      // Tile entries in this directory
      takeTiles(d);
      // Child directories that overlap the region
      const kids = [];
      let j = 0;
      for (let i = 0; i < d.n; i++) {
        if (d.runs[i] !== 0) continue;
        let hi = Infinity;
        for (let k = i + 1; k < d.n; k++) { if (d.ids[k] > d.ids[i]) { hi = d.ids[k]; break; } }
        const o = overlaps(d.ids[i], hi, j); j = o.j;
        if (o.hit) kids.push({ offset: d.offsets[i], length: d.lengths[i], order: i });
      }
      if (!kids.length) return;
      if (depth > 3) throw new Error('Map index is nested too deeply.');
      // Group neighbouring child directories into shared requests
      const groups = [];
      for (const kid of kids) {
        const g = groups[groups.length - 1];
        if (g && kid.offset - g.end <= 65536 && kid.offset + kid.length - g.start <= 8 * 1024 * 1024) { g.end = kid.offset + kid.length; g.kids.push(kid); } else groups.push({ start: kid.offset, end: kid.offset + kid.length, kids: [kid] });
      }
      let done = 0;
      const parsed = new Array(kids.length);
      const index = new Map(kids.map((k, n) => [k, n]));
      await pool(groups, PARALLEL, async (g) => {
        const buf = await remote.read(h.leafOffset + g.start, g.end - g.start);
        dirBytes += buf.length;
        for (const kid of g.kids) parsed[index.get(kid)] = fmt.parseDirectory(buf.subarray(kid.offset - g.start, kid.offset - g.start + kid.length), h.internalCompression);
        done += g.kids.length;
        onStatus({ phase: 'index', message: 'Reading the map index', fraction: done / kids.length });
      });
      for (const child of parsed) await walk(child, depth + 1);
    };

    const root = fmt.parseDirectory(head.subarray(h.rootOffset, h.rootOffset + h.rootLength), h.internalCompression);
    await walk(root, 0);
    if (!picked.n) throw new Error('The map server has no data for this region.');

    onStatus({ phase: 'plan', message: 'Working out the download' });
    // Entries arrive in tile order. Find each distinct piece of tile data.
    const n = picked.n;
    let cap = Math.max(1024, n);
    let srcOff = new Float64Array(cap); let len = new Uint32Array(cap);
    let count = 0;
    const stragglers = new Map();
    let maxSeen = -1;
    for (let i = 0; i < n; i++) {
      const off = picked.offsets[i];
      if (off > maxSeen) { srcOff[count] = off; len[count] = picked.lengths[i]; count++; maxSeen = off; } else if (off !== maxSeen) stragglers.set(off, picked.lengths[i]);
    }
    const find = (arr, size, target) => {
      let lo = 0; let hi = size - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < target) lo = mid + 1; else hi = mid; }
      return lo;
    };
    // Tile data shared with places outside the region can sit earlier in the file
    const extra = [];
    for (const [o, l] of stragglers) if (srcOff[find(srcOff, count, o)] !== o) extra.push([o, l]);
    if (extra.length) {
      extra.sort((x, y) => x[0] - y[0]);
      const mOff = new Float64Array(count + extra.length); const mLen = new Uint32Array(count + extra.length);
      let i = 0; let j = 0; let k = 0;
      while (i < count || j < extra.length) {
        if (j >= extra.length || (i < count && srcOff[i] < extra[j][0])) { mOff[k] = srcOff[i]; mLen[k] = len[i]; i++; } else { mOff[k] = extra[j][0]; mLen[k] = extra[j][1]; j++; }
        k++;
      }
      srcOff = mOff; len = mLen; count = k;
    } else { srcOff = srcOff.subarray(0, count); len = len.subarray(0, count); }
    const newOff = new Float64Array(count);
    let total = 0;
    for (let i = 0; i < count; i++) { newOff[i] = total; total += len[i]; }
    // Point every entry at its new offset
    let addressed = 0;
    const entries = { n, ids: picked.ids.subarray(0, n), runs: picked.runs.subarray(0, n), lengths: picked.lengths.subarray(0, n), offsets: new Float64Array(n) };
    for (let i = 0; i < n; i++) {
      entries.offsets[i] = newOff[find(srcOff, count, picked.offsets[i])];
      addressed += entries.runs[i];
    }
    // Merge adjacent entries that continue the same tile data (keeps the index small)
    let w = 0;
    for (let i = 1; i < n; i++) {
      if (entries.ids[i] === entries.ids[w] + entries.runs[w] && entries.offsets[i] === entries.offsets[w] && entries.lengths[i] === entries.lengths[w]) entries.runs[w] += entries.runs[i];
      else { w++; entries.ids[w] = entries.ids[i]; entries.runs[w] = entries.runs[i]; entries.lengths[w] = entries.lengths[i]; entries.offsets[w] = entries.offsets[i]; }
    }
    entries.n = w + 1;

    // Requests: runs of nearby pieces, each up to REQUEST_BYTES
    const requests = [];
    let r = null;
    for (let i = 0; i < count; i++) {
      const end = srcOff[i] + len[i];
      if (r && srcOff[i] - r.end <= GAP_BYTES && end - r.start <= REQUEST_BYTES) { r.end = end; r.last = i; } else { r = { start: srcOff[i], end, first: i, last: i }; requests.push(r); }
    }

    const metadata = h.metadataLength ? await remote.read(h.metadataOffset, h.metadataLength) : Buffer.alloc(0);
    const dirs = fmt.buildDirectories(entries);
    const b = boundsOf(geometry);
    const header = {
      ...h,
      rootOffset: fmt.HEADER_SIZE, rootLength: dirs.root.length,
      metadataOffset: fmt.HEADER_SIZE + dirs.root.length, metadataLength: metadata.length,
      leafOffset: fmt.HEADER_SIZE + dirs.root.length + metadata.length, leafLength: dirs.leaves.length,
      tileDataOffset: fmt.HEADER_SIZE + dirs.root.length + metadata.length + dirs.leaves.length, tileDataLength: total,
      addressedTiles: addressed, tileEntries: entries.n, tileContents: count,
      clustered: true, internalCompression: 2,
      minZoom: zMin, maxZoom: zMax,
      minLon: Math.max(-180, b[0]), minLat: Math.max(-85, b[1]), maxLon: Math.min(180, b[2]), maxLat: Math.min(85, b[3]),
      centerZoom: Math.min(zMax, 8), centerLon: (b[0] + b[2]) / 2, centerLat: (b[1] + b[3]) / 2,
    };
    if (h.internalCompression !== 2 && metadata.length) throw new Error('Unsupported metadata compression in the source map.');
    const prefix = Buffer.concat([fmt.serializeHeader(header), dirs.root, metadata, dirs.leaves]);
    const fingerprint = crypto.createHash('sha1').update(url).update(JSON.stringify([zMin, zMax, count, total, requests.length])).update(dirs.root).digest('hex');
    return {
      remote, header, prefix, requests, srcOff, len, newOff,
      totalBytes: prefix.length + total, tileBytes: total, tiles: addressed, indexBytes: dirBytes, fingerprint,
      sourceTileOffset: h.tileDataOffset, minZoom: zMin, maxZoom: zMax,
    };
  } catch (e) {
    remote.close();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Download according to a plan (resumable)
// ---------------------------------------------------------------------------
async function download(p, outPath, { signal, onProgress = () => {} } = {}) {
  const partPath = outPath + '.part';
  const statePath = outPath + '.state.json';
  const nReq = p.requests.length;
  let done = new Uint8Array(nReq);
  let resumed = false;
  try {
    const st = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (st.fingerprint === p.fingerprint && fs.existsSync(partPath) && fs.statSync(partPath).size >= p.prefix.length) {
      const bits = Buffer.from(st.done, 'base64');
      if (bits.length === nReq) { done = new Uint8Array(bits); resumed = true; }
    }
  } catch { /* fresh start */ }

  const fd = await fs.promises.open(partPath, resumed ? 'r+' : 'w+');
  const reqBytes = (r) => { let s = 0; for (let i = r.first; i <= r.last; i++) s += p.len[i]; return s; };
  let doneBytes = 0;
  for (let i = 0; i < nReq; i++) if (done[i]) doneBytes += reqBytes(p.requests[i]);
  const startBytes = doneBytes;
  const started = Date.now();
  let lastSave = Date.now();
  const saveState = () => fs.promises.writeFile(statePath, JSON.stringify({ fingerprint: p.fingerprint, done: Buffer.from(done).toString('base64'), saved: new Date().toISOString() }));
  const report = () => {
    const secs = (Date.now() - started) / 1000;
    const rate = secs > 1 ? (doneBytes - startBytes) / secs : 0;
    onProgress({ phase: 'download', doneBytes: doneBytes + p.prefix.length, totalBytes: p.totalBytes, bytesPerSecond: rate, secondsLeft: rate > 0 ? (p.tileBytes - doneBytes) / rate : null });
  };

  try {
    if (!resumed) await fd.write(p.prefix, 0, p.prefix.length, 0);
    const base = p.header.tileDataOffset;
    const todo = [];
    for (let i = 0; i < nReq; i++) if (!done[i]) todo.push(i);
    report();
    await pool(todo, PARALLEL, async (ri) => {
      const r = p.requests[ri];
      const body = await p.remote.read(p.sourceTileOffset + r.start, r.end - r.start);
      // Write runs of pieces that are contiguous in both source and output
      let i = r.first;
      while (i <= r.last) {
        let k = i;
        while (k < r.last && p.srcOff[k + 1] === p.srcOff[k] + p.len[k]) k++;
        const from = p.srcOff[i] - r.start;
        const size = p.srcOff[k] + p.len[k] - p.srcOff[i];
        await fd.write(body, from, size, base + p.newOff[i]);
        i = k + 1;
      }
      done[ri] = 1;
      doneBytes += reqBytes(r);
      report();
      if (Date.now() - lastSave > 3000) { lastSave = Date.now(); await fd.datasync().catch(() => {}); await saveState(); }
    });
    await fd.sync();
    await fd.close();
    await fs.promises.rename(partPath, outPath);
    await fs.promises.rm(statePath, { force: true });
    return { finished: true, bytes: p.totalBytes };
  } catch (e) {
    try { await fd.datasync(); } catch { /* ignore */ }
    await fd.close().catch(() => {});
    await saveState().catch(() => {});
    if (signal && signal.aborted) return { finished: false, paused: true };
    throw e;
  } finally {
    p.remote.close();
  }
}

const planExtract = plan;

function discard(outPath) {
  for (const f of [outPath + '.part', outPath + '.state.json']) fs.rmSync(f, { force: true });
}

module.exports = { planExtract, download, discard, covering, boundsOf, RemoteFile };

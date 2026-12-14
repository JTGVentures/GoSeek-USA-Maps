// ZIP code areas: which ZIP code a spot on the map falls in.
//
// The areas come from the U.S. Census Bureau (ZIP Code Tabulation Areas, public domain), downloaded once as a
// shapefile inside a zip file. build() turns that into one compact file; ZipAreas answers lookups from it.
// Nothing here touches the internet.
'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');

const MAGIC = 'GSZIPAR1';
const HEAD = 24; const REC = 32; const RING = 8; const E6 = 1e6;

// ---- reading the downloaded zip file ----
// Returns the named entries as Buffers. `want` picks entries by lower-case name.
function unzip(buf, want) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('The downloaded file is not a zip file.');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The downloaded zip file is damaged.');
    const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28); const extraLen = buf.readUInt16LE(p + 30); const commentLen = buf.readUInt16LE(p + 32); const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).toLowerCase();
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (usize > 1.5e9) throw new Error('A file inside the zip is larger than expected.');
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('The downloaded zip file is damaged.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, zlib.inflateRawSync(data, { maxOutputLength: Math.max(usize, 1) + 1024 }));
    else throw new Error('The zip file uses a kind of compression this app does not read.');
  }
  return out;
}

// ---- the ZIP code of every record, from the table that comes with the shapes ----
function dbfCodes(dbf) {
  const records = dbf.readUInt32LE(4); const headLen = dbf.readUInt16LE(8); const recLen = dbf.readUInt16LE(10);
  const fields = []; let off = 1;
  for (let p = 32; p + 32 <= headLen && dbf[p] !== 0x0d; p += 32) {
    const name = dbf.toString('latin1', p, p + 11).replace(/\0.*$/, '').trim().toUpperCase(); const len = dbf[p + 16];
    fields.push({ name, off, len }); off += len;
  }
  const f = fields.find((x) => /^ZCTA5CE/.test(x.name)) || fields.find((x) => /^(GEOID|NAME)\d*$/.test(x.name) && x.len >= 5) || fields.find((x) => x.len === 5);
  if (!f) throw new Error('The ZIP code table in the download has no ZIP code column.');
  const codes = new Array(records);
  for (let i = 0; i < records; i++) { const at = headLen + i * recLen + f.off; codes[i] = dbf.toString('latin1', at, at + f.len).trim().slice(-5); }
  return codes;
}

// ---- build the compact file from the downloaded zip ----
// zipPath: the downloaded file. outPath: where the compact file goes. Returns { records, rings, points, bytes }.
function build(zipPath, outPath) {
  const entries = unzip(fs.readFileSync(zipPath), (n) => n.endsWith('.shp') || n.endsWith('.dbf'));
  let shp = null; let dbf = null;
  for (const [n, b] of entries) { if (n.endsWith('.shp')) shp = b; if (n.endsWith('.dbf')) dbf = b; }
  if (!shp || !dbf) throw new Error('The download does not hold the ZIP code shapes.');
  if (shp.length < 100 || shp.readInt32BE(0) !== 9994) throw new Error('The ZIP code shapes in the download are not readable.');
  const codes = dbfCodes(dbf);

  // pass 1: count
  const recs = []; let rings = 0; let points = 0;
  for (let p = 100, i = 0; p + 8 <= shp.length; i++) {
    const len = shp.readInt32BE(p + 4) * 2; const c = p + 8; p = c + len;
    if (len < 44 || p > shp.length) continue;
    const type = shp.readInt32LE(c); if (type !== 5 && type !== 15 && type !== 25) continue;
    const code = codes[i]; if (!/^\d{5}$/.test(code || '')) continue;
    const parts = shp.readInt32LE(c + 36); const pts = shp.readInt32LE(c + 40);
    if (parts < 1 || pts < 3 || c + 44 + parts * 4 + pts * 16 > p) continue;
    recs.push({ c, code, parts, pts }); rings += parts; points += pts;
  }
  if (recs.length < 1) throw new Error('No ZIP code areas were found in the download.');

  // pass 2: write
  const head = Buffer.alloc(HEAD); head.write(MAGIC, 0, 'latin1'); head.writeUInt32LE(recs.length, 8); head.writeUInt32LE(rings, 12); head.writeUInt32LE(points, 16);
  const recT = Buffer.alloc(recs.length * REC); const ringT = Buffer.alloc(rings * RING); const pt = Buffer.alloc(points * 8);
  let ri = 0; let pi = 0;
  recs.forEach((r, n) => {
    const o = n * REC; recT.write(r.code, o, 5, 'latin1');
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    const partsAt = r.c + 44; const ptsAt = partsAt + r.parts * 4;
    recT.writeUInt32LE(ri, o + 24); recT.writeUInt32LE(r.parts, o + 28);
    for (let k = 0; k < r.parts; k++) {
      const a = shp.readInt32LE(partsAt + k * 4); const b = k + 1 < r.parts ? shp.readInt32LE(partsAt + (k + 1) * 4) : r.pts;
      ringT.writeUInt32LE(pi, ri * RING); ringT.writeUInt32LE(Math.max(0, b - a), ri * RING + 4); ri++;
      for (let j = a; j < b; j++) {
        const x = Math.round(shp.readDoubleLE(ptsAt + j * 16) * E6); const y = Math.round(shp.readDoubleLE(ptsAt + j * 16 + 8) * E6);
        pt.writeInt32LE(x, pi * 8); pt.writeInt32LE(y, pi * 8 + 4); pi++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    recT.writeInt32LE(x0, o + 8); recT.writeInt32LE(y0, o + 12); recT.writeInt32LE(x1, o + 16); recT.writeInt32LE(y1, o + 20);
  });
  const fd = fs.openSync(outPath, 'w');
  try { for (const b of [head, recT, ringT, pt.subarray(0, pi * 8)]) fs.writeSync(fd, b); } finally { fs.closeSync(fd); }
  return { records: recs.length, rings, points: pi, bytes: fs.statSync(outPath).size };
}

// ---- lookups ----
const CELL = 0.25; // degrees
class ZipAreas {
  constructor(file) {
    this.fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(HEAD); fs.readSync(this.fd, head, 0, HEAD, 0);
      if (head.toString('latin1', 0, 8) !== MAGIC) throw new Error('Not a ZIP code areas file.');
      this.count = head.readUInt32LE(8); const rings = head.readUInt32LE(12);
      this.recT = Buffer.alloc(this.count * REC); fs.readSync(this.fd, this.recT, 0, this.recT.length, HEAD);
      this.ringT = Buffer.alloc(rings * RING); fs.readSync(this.fd, this.ringT, 0, this.ringT.length, HEAD + this.recT.length);
      this.pointsAt = HEAD + this.recT.length + this.ringT.length;
    } catch (e) { fs.closeSync(this.fd); this.fd = null; throw e; }
    this.grid = new Map(); this.cache = new Map();
    for (let n = 0; n < this.count; n++) {
      const o = n * REC; const x0 = Math.floor(this.recT.readInt32LE(o + 8) / E6 / CELL); const y0 = Math.floor(this.recT.readInt32LE(o + 12) / E6 / CELL);
      const x1 = Math.floor(this.recT.readInt32LE(o + 16) / E6 / CELL); const y1 = Math.floor(this.recT.readInt32LE(o + 20) / E6 / CELL);
      if (x1 - x0 > 400) continue; // a shape that wraps the whole globe is not a real area
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 4096 + y; const c = this.grid.get(k); if (c) c.push(n); else this.grid.set(k, [n]); }
    }
  }
  close() { if (this.fd != null) { try { fs.closeSync(this.fd); } catch { /* already closed */ } this.fd = null; } this.cache.clear(); }
  points(n) {
    let b = this.cache.get(n); if (b) return b;
    const o = n * REC; const first = this.recT.readUInt32LE(o + 24); const parts = this.recT.readUInt32LE(o + 28);
    const start = this.ringT.readUInt32LE(first * RING); const lastRing = (first + parts - 1) * RING;
    const end = this.ringT.readUInt32LE(lastRing) + this.ringT.readUInt32LE(lastRing + 4);
    b = { start, buf: Buffer.alloc((end - start) * 8) };
    fs.readSync(this.fd, b.buf, 0, b.buf.length, this.pointsAt + start * 8);
    if (this.cache.size > 48) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(n, b);
    return b;
  }
  // The 5-digit ZIP code at this spot, or null when it is not inside any area (water, wilderness, outside the country).
  find(lat, lon) {
    if (this.fd == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const px = Math.round(lon * E6); const py = Math.round(lat * E6);
    const cell = this.grid.get(Math.floor(lon / CELL) * 4096 + Math.floor(lat / CELL)); if (!cell) return null;
    for (const n of cell) {
      const o = n * REC;
      if (px < this.recT.readInt32LE(o + 8) || py < this.recT.readInt32LE(o + 12) || px > this.recT.readInt32LE(o + 16) || py > this.recT.readInt32LE(o + 20)) continue;
      const { start, buf } = this.points(n); const first = this.recT.readUInt32LE(o + 24); const parts = this.recT.readUInt32LE(o + 28);
      let inside = false; // even-odd over every ring, so holes count as outside
      for (let r = first; r < first + parts; r++) {
        const a = this.ringT.readUInt32LE(r * RING) - start; const cnt = this.ringT.readUInt32LE(r * RING + 4);
        for (let i = 0, j = cnt - 1; i < cnt; j = i++) {
          const xi = buf.readInt32LE((a + i) * 8); const yi = buf.readInt32LE((a + i) * 8 + 4); const xj = buf.readInt32LE((a + j) * 8); const yj = buf.readInt32LE((a + j) * 8 + 4);
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      if (inside) return this.recT.toString('latin1', o, o + 5);
    }
    return null;
  }
}

module.exports = { build, ZipAreas, unzip, dbfCodes };

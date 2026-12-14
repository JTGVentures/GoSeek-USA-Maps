// ZIP code areas: which ZIP code a spot on the map falls in.
//
// The areas ship with the app as one compact file (assets/zip-areas.bin), made once by tools/build-zip-areas.mjs
// from a public shapefile. build() makes that file; ZipAreas answers lookups from it. Nothing here goes online.
'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');

const MAGIC = 'GSZIPAR2';
const HEAD = 24; const REC = 32; const RING = 8;
const UNIT = 1e5; // coordinates are kept as whole numbers of 0.00001 degree, about one meter

// ---- reading a zip file ----
// Returns the named entries as Buffers. `want` picks entries by lower-case name.
function unzip(buf, want) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('The file is not a zip file.');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28); const extraLen = buf.readUInt16LE(p + 30); const commentLen = buf.readUInt16LE(p + 32); const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).toLowerCase();
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (usize > 1.5e9) throw new Error('A file inside the zip is larger than expected.');
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('The zip file is damaged.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, zlib.inflateRawSync(data, { maxOutputLength: Math.max(usize, 1) + 1024 }));
    else throw new Error('The zip file uses a kind of compression this tool does not read.');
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
  if (!f) throw new Error('The table in the shapefile has no ZIP code column.');
  const codes = new Array(records);
  for (let i = 0; i < records; i++) { const at = headLen + i * recLen + f.off; codes[i] = dbf.toString('latin1', at, at + f.len).trim().slice(-5); }
  return codes;
}

// A buffer that grows as it is written.
class Grow {
  constructor(size) { this.buf = Buffer.alloc(size); this.len = 0; }
  need(n) { if (this.len + n > this.buf.length) { const b = Buffer.alloc(Math.max(this.buf.length * 2, this.len + n)); this.buf.copy(b, 0, 0, this.len); this.buf = b; } }
  i32(v) { this.need(4); this.buf.writeInt32LE(v, this.len); this.len += 4; }
  i16(v) { this.need(2); this.buf.writeInt16LE(v, this.len); this.len += 2; }
}

// ---- build the compact file from a zipped shapefile ----
// Each ring is stored as a first point and then small steps from point to point, which halves the size.
// Returns { records, rings, points, bytes }.
function build(zipPath, outPath) {
  const entries = unzip(fs.readFileSync(zipPath), (n) => n.endsWith('.shp') || n.endsWith('.dbf'));
  let shp = null; let dbf = null;
  for (const [n, b] of entries) { if (n.endsWith('.shp')) shp = b; if (n.endsWith('.dbf')) dbf = b; }
  if (!shp || !dbf) throw new Error('The zip does not hold the ZIP code shapes.');
  if (shp.length < 100 || shp.readInt32BE(0) !== 9994) throw new Error('The ZIP code shapes are not readable.');
  const codes = dbfCodes(dbf);

  const recs = []; const ringRows = []; const data = new Grow(Math.max(1024, Math.floor(shp.length / 3))); let points = 0;
  for (let p = 100, i = 0; p + 8 <= shp.length; i++) {
    const len = shp.readInt32BE(p + 4) * 2; const c = p + 8; p = c + len;
    if (len < 44 || p > shp.length) continue;
    const type = shp.readInt32LE(c); if (type !== 5 && type !== 15 && type !== 25) continue;
    const code = codes[i]; if (!/^\d{5}$/.test(code || '')) continue;
    const parts = shp.readInt32LE(c + 36); const pts = shp.readInt32LE(c + 40);
    if (parts < 1 || pts < 3 || c + 44 + parts * 4 + pts * 16 > p) continue;
    const partsAt = c + 44; const ptsAt = partsAt + parts * 4;
    const rec = { code, firstRing: ringRows.length, rings: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let k = 0; k < parts; k++) {
      const a = shp.readInt32LE(partsAt + k * 4); const b = k + 1 < parts ? shp.readInt32LE(partsAt + (k + 1) * 4) : pts;
      const at = data.len; let n = 0; let px = 0; let py = 0;
      for (let j = a; j < b; j++) {
        const x = Math.round(shp.readDoubleLE(ptsAt + j * 16) * UNIT); const y = Math.round(shp.readDoubleLE(ptsAt + j * 16 + 8) * UNIT);
        if (n === 0) { data.i32(x); data.i32(y); n = 1; } else {
          if (x === px && y === py) continue;
          // a step too long for a small number is cut into equal shorter steps along the same line
          const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x - px), Math.abs(y - py)) / 32000));
          let cx = px; let cy = py;
          for (let s = 1; s <= steps; s++) { const nx = px + Math.round(((x - px) * s) / steps); const ny = py + Math.round(((y - py) * s) / steps); data.i16(nx - cx); data.i16(ny - cy); cx = nx; cy = ny; n++; }
        }
        px = x; py = y;
        if (x < rec.x0) rec.x0 = x; if (x > rec.x1) rec.x1 = x; if (y < rec.y0) rec.y0 = y; if (y > rec.y1) rec.y1 = y;
      }
      ringRows.push([at, n]); rec.rings++; points += n;
    }
    recs.push(rec);
  }
  if (recs.length < 1) throw new Error('No ZIP code areas were found.');

  const head = Buffer.alloc(HEAD); head.write(MAGIC, 0, 'latin1'); head.writeUInt32LE(recs.length, 8); head.writeUInt32LE(ringRows.length, 12); head.writeUInt32LE(points, 16);
  const recT = Buffer.alloc(recs.length * REC); const ringT = Buffer.alloc(ringRows.length * RING);
  recs.forEach((r, n) => { const o = n * REC; recT.write(r.code, o, 5, 'latin1'); recT.writeInt32LE(r.x0, o + 8); recT.writeInt32LE(r.y0, o + 12); recT.writeInt32LE(r.x1, o + 16); recT.writeInt32LE(r.y1, o + 20); recT.writeUInt32LE(r.firstRing, o + 24); recT.writeUInt32LE(r.rings, o + 28); });
  ringRows.forEach(([at, n], i) => { ringT.writeUInt32LE(at, i * RING); ringT.writeUInt32LE(n, i * RING + 4); });
  const fd = fs.openSync(outPath, 'w');
  try { for (const b of [head, recT, ringT, data.buf.subarray(0, data.len)]) fs.writeSync(fd, b); } finally { fs.closeSync(fd); }
  return { records: recs.length, rings: ringRows.length, points, bytes: fs.statSync(outPath).size };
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
      this.dataAt = HEAD + this.recT.length + this.ringT.length;
    } catch (e) { fs.closeSync(this.fd); this.fd = null; throw e; }
    this.grid = new Map(); this.cache = new Map();
    for (let n = 0; n < this.count; n++) {
      const o = n * REC; const x0 = Math.floor(this.recT.readInt32LE(o + 8) / UNIT / CELL); const y0 = Math.floor(this.recT.readInt32LE(o + 12) / UNIT / CELL);
      const x1 = Math.floor(this.recT.readInt32LE(o + 16) / UNIT / CELL); const y1 = Math.floor(this.recT.readInt32LE(o + 20) / UNIT / CELL);
      if (x1 - x0 > 400) continue; // a shape that wraps the whole globe is not a real area
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 4096 + y; const c = this.grid.get(k); if (c) c.push(n); else this.grid.set(k, [n]); }
    }
  }
  close() { if (this.fd != null) { try { fs.closeSync(this.fd); } catch { /* already closed */ } this.fd = null; } this.cache.clear(); }
  // The rings of one area as lists of whole-number points: [Int32Array x0,y0,x1,y1,...] per ring.
  rings(n) {
    let r = this.cache.get(n); if (r) return r;
    const o = n * REC; const first = this.recT.readUInt32LE(o + 24); const parts = this.recT.readUInt32LE(o + 28);
    const start = this.ringT.readUInt32LE(first * RING); const last = first + parts - 1;
    const lastN = this.ringT.readUInt32LE(last * RING + 4); const end = this.ringT.readUInt32LE(last * RING) + (lastN ? 8 + (lastN - 1) * 4 : 0);
    const buf = Buffer.alloc(end - start); fs.readSync(this.fd, buf, 0, buf.length, this.dataAt + start);
    r = [];
    for (let k = first; k <= last; k++) {
      const cnt = this.ringT.readUInt32LE(k * RING + 4); const out = new Int32Array(cnt * 2); if (!cnt) { r.push(out); continue; }
      let p = this.ringT.readUInt32LE(k * RING) - start; let x = buf.readInt32LE(p); let y = buf.readInt32LE(p + 4); p += 8; out[0] = x; out[1] = y;
      for (let i = 1; i < cnt; i++) { x += buf.readInt16LE(p); y += buf.readInt16LE(p + 2); p += 4; out[i * 2] = x; out[i * 2 + 1] = y; }
      r.push(out);
    }
    if (this.cache.size > 48) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(n, r);
    return r;
  }
  // The 5-digit ZIP code at this spot, or null when it is not inside any area (water, wilderness, outside the country).
  find(lat, lon) {
    if (this.fd == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const px = Math.round(lon * UNIT); const py = Math.round(lat * UNIT);
    const cell = this.grid.get(Math.floor(lon / CELL) * 4096 + Math.floor(lat / CELL)); if (!cell) return null;
    for (const n of cell) {
      const o = n * REC;
      if (px < this.recT.readInt32LE(o + 8) || py < this.recT.readInt32LE(o + 12) || px > this.recT.readInt32LE(o + 16) || py > this.recT.readInt32LE(o + 20)) continue;
      let inside = false; // even-odd over every ring, so holes count as outside
      for (const ring of this.rings(n)) {
        const cnt = ring.length / 2;
        for (let i = 0, j = cnt - 1; i < cnt; j = i++) {
          const xi = ring[i * 2]; const yi = ring[i * 2 + 1]; const xj = ring[j * 2]; const yj = ring[j * 2 + 1];
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      if (inside) return this.recT.toString('latin1', o, o + 5);
    }
    return null;
  }
}

module.exports = { build, ZipAreas, unzip, dbfCodes };

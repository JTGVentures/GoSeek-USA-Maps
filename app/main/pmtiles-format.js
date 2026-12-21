// PMTiles v3 file format helpers (header, directories, tile ids).
// Written from the public PMTiles v3 specification. No dependencies.
'use strict';
const zlib = require('node:zlib');

const HEADER_SIZE = 127;
const ROOT_BUDGET = 16384 - HEADER_SIZE;

function readU64(buf, pos) {
  return Number(buf.readBigUInt64LE(pos));
}
function writeU64(buf, pos, v) {
  buf.writeBigUInt64LE(BigInt(Math.round(v)), pos);
}

function parseHeader(buf) {
  if (buf.length < HEADER_SIZE || buf.toString('utf8', 0, 7) !== 'PMTiles') throw new Error('This is not a PMTiles map file.');
  if (buf[7] !== 3) throw new Error('Unsupported PMTiles version ' + buf[7]);
  return {
    rootOffset: readU64(buf, 8), rootLength: readU64(buf, 16),
    metadataOffset: readU64(buf, 24), metadataLength: readU64(buf, 32),
    leafOffset: readU64(buf, 40), leafLength: readU64(buf, 48),
    tileDataOffset: readU64(buf, 56), tileDataLength: readU64(buf, 64),
    addressedTiles: readU64(buf, 72), tileEntries: readU64(buf, 80), tileContents: readU64(buf, 88),
    clustered: buf[96] === 1, internalCompression: buf[97], tileCompression: buf[98], tileType: buf[99],
    minZoom: buf[100], maxZoom: buf[101],
    minLon: buf.readInt32LE(102) / 1e7, minLat: buf.readInt32LE(106) / 1e7,
    maxLon: buf.readInt32LE(110) / 1e7, maxLat: buf.readInt32LE(114) / 1e7,
    centerZoom: buf[118], centerLon: buf.readInt32LE(119) / 1e7, centerLat: buf.readInt32LE(123) / 1e7,
  };
}

function serializeHeader(h) {
  const buf = Buffer.alloc(HEADER_SIZE);
  buf.write('PMTiles', 0, 'utf8');
  buf[7] = 3;
  writeU64(buf, 8, h.rootOffset); writeU64(buf, 16, h.rootLength);
  writeU64(buf, 24, h.metadataOffset); writeU64(buf, 32, h.metadataLength);
  writeU64(buf, 40, h.leafOffset); writeU64(buf, 48, h.leafLength);
  writeU64(buf, 56, h.tileDataOffset); writeU64(buf, 64, h.tileDataLength);
  writeU64(buf, 72, h.addressedTiles); writeU64(buf, 80, h.tileEntries); writeU64(buf, 88, h.tileContents);
  buf[96] = h.clustered ? 1 : 0; buf[97] = h.internalCompression; buf[98] = h.tileCompression; buf[99] = h.tileType;
  buf[100] = h.minZoom; buf[101] = h.maxZoom;
  buf.writeInt32LE(Math.round(h.minLon * 1e7), 102); buf.writeInt32LE(Math.round(h.minLat * 1e7), 106);
  buf.writeInt32LE(Math.round(h.maxLon * 1e7), 110); buf.writeInt32LE(Math.round(h.maxLat * 1e7), 114);
  buf[118] = h.centerZoom;
  buf.writeInt32LE(Math.round(h.centerLon * 1e7), 119); buf.writeInt32LE(Math.round(h.centerLat * 1e7), 123);
  return buf;
}

// ---- directories -----------------------------------------------------------
// A directory is held as four parallel arrays for speed and low memory.
function decompress(buf, compression) {
  if (compression === 2) return zlib.gunzipSync(buf);
  if (compression === 1 || compression === 0) return buf;
  if (compression === 3) return zlib.brotliDecompressSync(buf);
  throw new Error('Unsupported directory compression ' + compression);
}

function parseDirectory(raw, compression) {
  const b = decompress(raw, compression);
  let pos = 0;
  const varint = () => {
    let result = 0; let mul = 1; let byte;
    do { byte = b[pos++]; result += (byte & 0x7f) * mul; mul *= 128; } while (byte & 0x80);
    return result;
  };
  const n = varint();
  const ids = new Float64Array(n);
  const runs = new Uint32Array(n);
  const lengths = new Uint32Array(n);
  const offsets = new Float64Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) { last += varint(); ids[i] = last; }
  for (let i = 0; i < n; i++) runs[i] = varint();
  for (let i = 0; i < n; i++) lengths[i] = varint();
  for (let i = 0; i < n; i++) {
    const v = varint();
    offsets[i] = i > 0 && v === 0 ? offsets[i - 1] + lengths[i - 1] : v - 1;
  }
  return { n, ids, runs, lengths, offsets };
}

class VarintWriter {
  constructor(cap = 1 << 16) { this.buf = Buffer.allocUnsafe(cap); this.pos = 0; }
  ensure(n) {
    if (this.pos + n > this.buf.length) {
      const next = Buffer.allocUnsafe(Math.max(this.buf.length * 2, this.pos + n));
      this.buf.copy(next, 0, 0, this.pos); this.buf = next;
    }
  }
  write(v) {
    this.ensure(10);
    while (v >= 128) { this.buf[this.pos++] = (v % 128) | 0x80; v = Math.floor(v / 128); }
    this.buf[this.pos++] = v;
  }
  done() { return this.buf.subarray(0, this.pos); }
}

// Serialize entries [from, to) of the parallel arrays.
function serializeDirectory(d, from, to) {
  const w = new VarintWriter((to - from) * 6 + 16);
  w.write(to - from);
  let last = 0;
  for (let i = from; i < to; i++) { w.write(d.ids[i] - last); last = d.ids[i]; }
  for (let i = from; i < to; i++) w.write(d.runs[i]);
  for (let i = from; i < to; i++) w.write(d.lengths[i]);
  for (let i = from; i < to; i++) {
    if (i > from && d.offsets[i] === d.offsets[i - 1] + d.lengths[i - 1]) w.write(0);
    else w.write(d.offsets[i] + 1);
  }
  return zlib.gzipSync(w.done(), { level: 6 });
}

// Build root + leaf directories so the root fits in the first 16 KB.
function buildDirectories(d) {
  const whole = d.n <= 16384 ? serializeDirectory(d, 0, d.n) : null;
  if (whole && whole.length <= ROOT_BUDGET) return { root: whole, leaves: Buffer.alloc(0), leafCount: 0 };
  let leafSize = 4096;
  while (d.n / leafSize > 1800) leafSize *= 2;
  for (;;) {
    const parts = [];
    const count = Math.ceil(d.n / leafSize);
    const root = { n: count, ids: new Float64Array(count), runs: new Uint32Array(count), lengths: new Uint32Array(count), offsets: new Float64Array(count) };
    let off = 0;
    for (let i = 0, k = 0; i < d.n; i += leafSize, k++) {
      const bytes = serializeDirectory(d, i, Math.min(d.n, i + leafSize));
      root.ids[k] = d.ids[i]; root.runs[k] = 0; root.lengths[k] = bytes.length; root.offsets[k] = off;
      off += bytes.length; parts.push(bytes);
    }
    const rootBytes = serializeDirectory(root, 0, count);
    if (rootBytes.length <= ROOT_BUDGET) return { root: rootBytes, leaves: Buffer.concat(parts), leafCount: count };
    leafSize *= 2;
  }
}

// ---- tile ids (Hilbert curve order) -----------------------------------------
function zoomBase(z) { return (Math.pow(4, z) - 1) / 3; }

function zxyToId(z, x, y) {
  let acc = zoomBase(z);
  for (let a = z - 1; a >= 0; a--) {
    const s = 2 ** a;
    const rx = Math.floor(x / s) % 2 ? s : 0;
    const ry = Math.floor(y / s) % 2 ? s : 0;
    // ((3 * rx) ^ ry) << a, done without 32-bit overflow
    const quad = (rx ? (ry ? 2 : 3) : (ry ? 1 : 0));
    acc += quad * s * s;
    if (ry === 0) {
      if (rx !== 0) { x = s - 1 - (x % s); y = s - 1 - (y % s); } else { x %= s; y %= s; }
      const t = x; x = y; y = t;
    } else { x %= s; y %= s; }
  }
  return acc;
}

// The x and y of the tile at a position along the curve of one zoom level (the reverse of zxyToId, less the zoom base).
function idToXy(z, pos) {
  let x = 0; let y = 0; let t = pos;
  for (let s = 1; s < 2 ** z; s *= 2) {
    const quad = t % 4; t = Math.floor(t / 4);
    const rx = quad === 2 || quad === 3 ? 1 : 0; const ry = quad === 1 || quad === 2 ? 1 : 0;
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const k = x; x = y; y = k; }
    x += s * rx; y += s * ry;
  }
  return [x, y];
}

module.exports = { HEADER_SIZE, ROOT_BUDGET, parseHeader, serializeHeader, parseDirectory, serializeDirectory, buildDirectories, zoomBase, zxyToId, idToXy, decompress };

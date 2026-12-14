// Reads single tiles out of a local PMTiles file. Used by offline directions.
'use strict';
const fs = require('node:fs');
const F = require('./pmtiles-format');

class TileFile {
  constructor(file) {
    this.file = file;
    this.fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(F.HEADER_SIZE);
    fs.readSync(this.fd, head, 0, F.HEADER_SIZE, 0);
    this.header = F.parseHeader(head);
    this.root = this.dir(this.header.rootOffset, this.header.rootLength);
    this.leaves = new Map();
  }
  close() { try { fs.closeSync(this.fd); } catch { /* already closed */ } }
  bytes(offset, length) { const b = Buffer.allocUnsafe(length); fs.readSync(this.fd, b, 0, length, offset); return b; }
  dir(offset, length) { return F.parseDirectory(this.bytes(offset, length), this.header.internalCompression); }
  leaf(offset, length) {
    let d = this.leaves.get(offset);
    if (!d) { d = this.dir(this.header.leafOffset + offset, length); this.leaves.set(offset, d); if (this.leaves.size > 600) this.leaves.delete(this.leaves.keys().next().value); }
    return d;
  }
  // Raw (still compressed) tile bytes, or null when this file does not hold the tile.
  raw(z, x, y) {
    const h = this.header;
    if (z < h.minZoom || z > h.maxZoom) return null;
    const id = F.zxyToId(z, x, y);
    let d = this.root;
    for (let depth = 0; depth < 4; depth++) {
      const ids = d.ids; let lo = 0; let hi = d.n - 1; let at = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (ids[mid] <= id) { at = mid; lo = mid + 1; } else hi = mid - 1; }
      if (at < 0) return null;
      const run = d.runs[at];
      if (run === 0) { d = this.leaf(d.offsets[at], d.lengths[at]); continue; }
      if (id - ids[at] >= run) return null;
      return this.bytes(h.tileDataOffset + d.offsets[at], d.lengths[at]);
    }
    return null;
  }
  tile(z, x, y) {
    const raw = this.raw(z, x, y);
    return raw ? F.decompress(raw, this.header.tileCompression) : null;
  }
}

module.exports = { TileFile };

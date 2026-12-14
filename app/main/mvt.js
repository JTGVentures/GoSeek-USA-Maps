// Minimal reader for one layer of a Mapbox Vector Tile (protobuf). Used by offline directions.
'use strict';

function reader(buf, pos = 0, end = buf.length) {
  return {
    buf, pos, end,
    varint() {
      let b = this.buf[this.pos++]; let v = b & 0x7f; if (b < 0x80) return v;
      b = this.buf[this.pos++]; v |= (b & 0x7f) << 7; if (b < 0x80) return v;
      b = this.buf[this.pos++]; v |= (b & 0x7f) << 14; if (b < 0x80) return v;
      b = this.buf[this.pos++]; v |= (b & 0x7f) << 21; if (b < 0x80) return v;
      let hi = 0; let shift = 0; v >>>= 0;
      b = this.buf[this.pos++]; v += (b & 0x0f) * 268435456; hi = (b & 0x7f) >> 4; if (b < 0x80) return v + hi * 4294967296;
      shift = 3;
      for (;;) { b = this.buf[this.pos++]; hi |= (b & 0x7f) << shift; shift += 7; if (b < 0x80 || shift > 31) break; }
      return v + (hi >>> 0) * 4294967296;
    },
    skip(wire) {
      if (wire === 0) { while (this.buf[this.pos++] >= 0x80); } else if (wire === 2) { const n = this.varint(); this.pos += n; } else if (wire === 5) this.pos += 4; else if (wire === 1) this.pos += 8; else throw new Error('Unreadable map tile');
    },
  };
}

function readValue(buf, pos, end) {
  const r = reader(buf, pos, end); let out = null;
  while (r.pos < r.end) {
    const tag = r.varint(); const field = tag >> 3; const wire = tag & 7;
    if (field === 1) { const n = r.varint(); out = buf.toString('utf8', r.pos, r.pos + n); r.pos += n; }
    else if (field === 2) { out = buf.readFloatLE(r.pos); r.pos += 4; }
    else if (field === 3) { out = buf.readDoubleLE(r.pos); r.pos += 8; }
    else if (field === 4 || field === 5) out = r.varint();
    else if (field === 6) { const v = r.varint(); out = v % 2 ? -(v + 1) / 2 : v / 2; }
    else if (field === 7) out = r.varint() !== 0;
    else r.skip(wire);
  }
  return out;
}

// Returns { extent, features: [{ type, props, lines: [[x, y, x, y, ...]], points?: [x, y, ...] }] } for the named layer, or null.
// Lines are read for line features and points for point features; polygon shapes are skipped.
function readLayer(buf, wanted) {
  const top = reader(buf);
  while (top.pos < top.end) {
    const tag = top.varint();
    if ((tag >> 3) !== 3 || (tag & 7) !== 2) { top.skip(tag & 7); continue; }
    const len = top.varint(); const start = top.pos; const stop = start + len; top.pos = stop;
    const r = reader(buf, start, stop);
    let name = ''; let extent = 4096; const keys = []; const values = []; const feats = [];
    while (r.pos < r.end) {
      const t = r.varint(); const field = t >> 3; const wire = t & 7;
      if (field === 1) { const n = r.varint(); name = buf.toString('utf8', r.pos, r.pos + n); r.pos += n; if (name !== wanted) break; }
      else if (field === 2) { const n = r.varint(); feats.push([r.pos, r.pos + n]); r.pos += n; }
      else if (field === 3) { const n = r.varint(); keys.push(buf.toString('utf8', r.pos, r.pos + n)); r.pos += n; }
      else if (field === 4) { const n = r.varint(); values.push(readValue(buf, r.pos, r.pos + n)); r.pos += n; }
      else if (field === 5) extent = r.varint();
      else r.skip(wire);
    }
    if (name !== wanted) continue;
    const features = [];
    for (const [a, b] of feats) {
      const f = reader(buf, a, b); let type = 0; const props = {}; let geomAt = -1; let geomEnd = -1;
      while (f.pos < f.end) {
        const t = f.varint(); const field = t >> 3; const wire = t & 7;
        if (field === 2) { const n = f.varint(); const e = f.pos + n; while (f.pos < e) { const k = f.varint(); const v = f.varint(); props[keys[k]] = values[v]; } }
        else if (field === 3) type = f.varint();
        else if (field === 4) { const n = f.varint(); geomAt = f.pos; geomEnd = f.pos + n; f.pos = geomEnd; }
        else f.skip(wire);
      }
      const lines = [];
      if (geomAt >= 0 && type === 1) {
        // points: one flat list of x, y pairs
        const g = reader(buf, geomAt, geomEnd); let x = 0; let y = 0; const pts = [];
        while (g.pos < g.end) {
          const cmd = g.varint(); let n = cmd >> 3;
          if ((cmd & 7) !== 1) break;
          while (n--) { const dx = g.varint(); const dy = g.varint(); x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); pts.push(x, y); }
        }
        features.push({ type, props, lines, points: pts });
        continue;
      }
      if (geomAt >= 0 && type === 2) {
        const g = reader(buf, geomAt, geomEnd); let x = 0; let y = 0; let cur = null;
        while (g.pos < g.end) {
          const cmd = g.varint(); const id = cmd & 7; let n = cmd >> 3;
          if (id === 1) { while (n--) { const dx = g.varint(); const dy = g.varint(); x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); if (cur && cur.length > 2) lines.push(cur); cur = [x, y]; } }
          else if (id === 2) { while (n--) { const dx = g.varint(); const dy = g.varint(); x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); cur.push(x, y); } }
          else break;
        }
        if (cur && cur.length > 2) lines.push(cur);
      }
      features.push({ type, props, lines });
    }
    return { extent, features };
  }
  return null;
}

module.exports = { readLayer };

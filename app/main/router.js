// Offline directions. Builds a road network straight from the map tiles already on this
// computer and finds the fastest way through it. No second download, no internet.
//
// Near each stop the finest tiles are used (every street, one-way rules). On long trips the
// stretch in between runs on coarser tiles that hold the main roads only, which keeps a
// cross-state route quick to work out.
'use strict';
const { readLayer } = require('./mvt');

const WORLD = 134217728; // world width in units: a zoom 15 tile is 4096 units across
const TILE = 4096;
const EARTH = 40075016.686;
const FINE = 15; const MID = 12; const COARSE = 9;

// Road classes. Index = class id.
const CLASSES = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
  'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'track', 'pedestrian', 'footway', 'cycleway', 'steps', 'ferry'];
const CLASS_OF = Object.fromEntries(CLASSES.map((c, i) => [c, i]));
for (const k of ['driveway', 'parking_aisle', 'alley', 'emergency_access', 'drive-through']) CLASS_OF[k] = 13;
for (const k of ['sidewalk', 'crossing', 'path', 'corridor', 'bridleway', 'pier']) CLASS_OF[k] = 16;
const MPH = 0.44704;
//                motorway link trunk link prim link sec  link tert link uncl resi living serv track ped  foot cycle steps ferry
const SPEEDS = {
  drive: [62, 35, 50, 30, 38, 25, 32, 22, 28, 20, 25, 22, 10, 10, 0, 0, 0, 0, 0, 0],
  bike: [0, 0, 10, 10, 10, 10, 11, 11, 11, 11, 11, 11, 9, 8, 7, 5, 5, 12, 0, 9],
  walk: [0, 0, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 12],
};
const TOP_SPEED = { drive: 62, bike: 12, walk: 12 };
// Course styles for driving: how much longer each kind of road is made to look.
//           motorway link trunk link prim link sec  link  (everything smaller = 1)
const COURSE = {
  fast: null,
  highway: [1, 1, 1, 1, 1.25, 1.25, 1.45, 1.45, 1.6, 1.6, 1.7, 1.7, 1.7, 1.7, 1, 1, 1, 1, 1, 1],
  back: [4.5, 4.5, 2.6, 2.6, 1.25, 1.25, 1, 1, 1, 1, 1, 1.1, 1.2, 1.5, 1, 1, 1, 1, 1, 1],
  quiet: [7, 7, 5, 5, 2.8, 2.8, 1.5, 1.5, 1, 1, 0.95, 1.05, 1.2, 1.6, 1, 1, 1, 1, 1, 1],
};

function lonOf(wx) { return (wx / WORLD) * 360 - 180; }
function latOf(wy) { return (Math.atan(Math.sinh(Math.PI * (1 - (2 * wy) / WORLD))) * 180) / Math.PI; }
function wxOf(lon) { return ((lon + 180) / 360) * WORLD; }
function wyOf(lat) { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD; }
function metersPerUnit(wy) { return (EARTH / WORLD) * Math.cos((latOf(wy) * Math.PI) / 180); }

class UnionFind {
  constructor() { this.p = []; }
  make() { this.p.push(this.p.length); return this.p.length - 1; }
  find(i) { const p = this.p; while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p[b] = a; return a; }
}

// ---- one tile -> a small road graph -------------------------------------------------
function clipLine(line, E, out, attr) {
  let cur = null;
  const flush = () => { if (cur && cur.length >= 4) out.push({ pts: cur, attr }); cur = null; };
  for (let i = 0; i + 3 < line.length; i += 2) {
    const x0 = line[i]; const y0 = line[i + 1]; const x1 = line[i + 2]; const y1 = line[i + 3];
    if (x0 >= 0 && x0 <= E && y0 >= 0 && y0 <= E && x1 >= 0 && x1 <= E && y1 >= 0 && y1 <= E) {
      if (!cur) cur = [x0, y0];
      cur.push(x1, y1);
      continue;
    }
    // Liang-Barsky against the tile square
    const dx = x1 - x0; const dy = y1 - y0; let t0 = 0; let t1 = 1; let ok = true;
    const edge = (p, q) => { if (p === 0) { if (q < 0) ok = false; return; } const r = q / p; if (p < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else if (r < t0) ok = false; else if (r < t1) t1 = r; };
    edge(-dx, x0); if (ok) edge(dx, E - x0); if (ok) edge(-dy, y0); if (ok) edge(dy, E - y0);
    if (!ok || t1 - t0 < 1e-9) { flush(); continue; }
    const ax = x0 + t0 * dx; const ay = y0 + t0 * dy; const bx = x0 + t1 * dx; const by = y0 + t1 * dy;
    if (t0 > 0 || !cur) { flush(); cur = [ax, ay]; }
    cur.push(bx, by);
    if (t1 < 1) flush();
  }
  flush();
}

function buildTile(z, tx, ty, buf) {
  const layer = buf ? readLayer(buf, 'roads') : null;
  const scale = 2 ** (FINE - z);
  const tile = { z, x: tx, y: ty, scale, nodeX: [], nodeY: [], edges: [], boundary: [], names: [] };
  if (!layer) return tile;
  const E = layer.extent; const unit = (TILE / E) * scale;
  const ox = tx * TILE * scale; const oy = ty * TILE * scale;
  const tol = z >= 14 ? 1.2 : 2.6;

  // 1. keep the usable roads, cut to the tile square
  const pieces = [];
  for (const f of layer.features) {
    const p = f.props; let cls;
    if (p.kind === 'ferry') cls = 19;
    else if (p.kind === 'highway' || p.kind === 'major_road' || p.kind === 'minor_road' || p.kind === 'path' || p.kind === 'other') cls = CLASS_OF[p.kind_detail];
    if (cls === undefined) continue;
    const a = p.access;
    const access = a === undefined || a === 'yes' || a === 'designated' || a === 'unknown' ? 0 : (a === 'customers' || a === 'destination' || a === 'permissive' || a === 'delivery' || a === 'residents' || a === 'discouraged') ? 1 : 2;
    const attr = { cls, oneway: p.oneway === 'yes' ? 1 : p.oneway === '-1' ? -1 : 0, layered: !!(p.is_bridge || p.is_tunnel), access, name: p.name || '', ref: p.ref || '', link: !!p.is_link };
    for (const line of f.lines) clipLine(line, E, pieces, attr);
  }
  if (!pieces.length) return tile;

  // 2. nodes: piece ends, vertices shared by two roads, and crossings found by geometry
  const uf = new UnionFind(); const keyNode = new Map(); const px = []; const py = [];
  const nodeAt = (x, y) => { const k = Math.round(x * 8) * 40000 + Math.round(y * 8); let n = keyNode.get(k); if (n === undefined) { n = uf.make(); keyNode.set(k, n); px.push(x); py.push(y); } return n; };
  const seen = new Map();
  for (const pc of pieces) for (let i = 0; i < pc.pts.length; i += 2) { const k = Math.round(pc.pts[i] * 8) * 40000 + Math.round(pc.pts[i + 1] * 8); seen.set(k, (seen.get(k) || 0) + 1); }
  const splits = pieces.map(() => []); // per piece: [segment index, t, node]
  const G = 128; const cells = new Map();
  const segP = []; const segI = [];
  pieces.forEach((pc, pi) => {
    for (let i = 0; i + 3 < pc.pts.length; i += 2) {
      const s = segP.length; segP.push(pi); segI.push(i);
      const cx0 = Math.floor(Math.min(pc.pts[i], pc.pts[i + 2]) / G); const cx1 = Math.floor(Math.max(pc.pts[i], pc.pts[i + 2]) / G);
      const cy0 = Math.floor(Math.min(pc.pts[i + 1], pc.pts[i + 3]) / G); const cy1 = Math.floor(Math.max(pc.pts[i + 1], pc.pts[i + 3]) / G);
      for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const k = cx * 64 + cy; let list = cells.get(k); if (!list) cells.set(k, list = []); list.push(s); }
    }
  });
  const tested = new Set(); const nseg = segP.length;
  const onSeg = (qx, qy, ax, ay, bx, by) => { // returns t when (qx,qy) sits on the inside of a-b
    const dx = bx - ax; const dy = by - ay; const L2 = dx * dx + dy * dy; if (L2 === 0) return -1;
    const t = ((qx - ax) * dx + (qy - ay) * dy) / L2; if (t <= 0 || t >= 1) return -1;
    const ex = ax + t * dx - qx; const ey = ay + t * dy - qy; return ex * ex + ey * ey <= tol * tol ? t : -1;
  };
  for (const list of cells.values()) {
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const s1 = list[a]; const s2 = list[b]; const p1 = segP[s1]; const p2 = segP[s2];
      if (p1 === p2) continue;
      const pk = s1 * nseg + s2; if (tested.has(pk)) continue; tested.add(pk);
      const A = pieces[p1]; const B = pieces[p2]; const i = segI[s1]; const j = segI[s2];
      const ax = A.pts[i]; const ay = A.pts[i + 1]; const bx = A.pts[i + 2]; const by = A.pts[i + 3];
      const cx = B.pts[j]; const cy = B.pts[j + 1]; const dx = B.pts[j + 2]; const dy = B.pts[j + 3];
      if (Math.max(ax, bx) < Math.min(cx, dx) - tol || Math.max(cx, dx) < Math.min(ax, bx) - tol || Math.max(ay, by) < Math.min(cy, dy) - tol || Math.max(cy, dy) < Math.min(ay, by) - tol) continue;
      if ((ax === cx && ay === cy) || (ax === dx && ay === dy) || (bx === cx && by === cy) || (bx === dx && by === dy)) continue; // already share a vertex
      const layered = A.attr.layered || B.attr.layered;
      // a vertex of one road lying on the other
      let touched = false;
      const touch = (P, pi, vi, Q, qi, sj) => {
        const t = onSeg(P.pts[vi], P.pts[vi + 1], Q.pts[sj], Q.pts[sj + 1], Q.pts[sj + 2], Q.pts[sj + 3]);
        if (t < 0) return;
        const isEnd = vi === 0 || vi === P.pts.length - 2;
        if (layered && !isEnd) return;
        const n = nodeAt(P.pts[vi], P.pts[vi + 1]);
        if (!isEnd) splits[pi].push([vi, 0, n]);
        splits[qi].push([sj, t, n]); touched = true;
      };
      touch(A, p1, i, B, p2, j); touch(A, p1, i + 2, B, p2, j); touch(B, p2, j, A, p1, i); touch(B, p2, j + 2, A, p1, i);
      if (touched || layered) continue;
      const rx = bx - ax; const ry = by - ay; const sx = dx - cx; const sy = dy - cy; const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * sy - (cy - ay) * sx) / den; const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
      if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
      const n = nodeAt(ax + t * rx, ay + t * ry);
      splits[p1].push([i, t, n]); splits[p2].push([j, u, n]);
    }
  }

  // 3. cut every piece into edges between nodes
  const mpu = metersPerUnit(oy + (TILE * scale) / 2) * unit;
  const local = new Map(); // union-find root -> node index in this tile
  const nodeIndex = (n) => { const r = uf.find(n); let i = local.get(r); if (i === undefined) { i = tile.nodeX.length; local.set(r, i); tile.nodeX.push(ox + px[r] * unit); tile.nodeY.push(oy + py[r] * unit); } return i; };
  const nameIds = new Map();
  const nameId = (s) => { let i = nameIds.get(s); if (i === undefined) { i = tile.names.length; nameIds.set(s, i); tile.names.push(s); } return i; };
  pieces.forEach((pc, pi) => {
    const pts = pc.pts; const last = pts.length - 2; const sp = splits[pi].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let si = 0; let from = nodeAt(pts[0], pts[1]); let coords = [pts[0], pts[1]]; let len = 0;
    const emit = (to) => {
      if (coords.length >= 4 && len > 0) {
        const a = nodeIndex(from); const b = nodeIndex(to);
        if (a !== b || len > 4) {
          const w = new Array(coords.length);
          for (let k = 0; k < coords.length; k += 2) { w[k] = ox + coords[k] * unit; w[k + 1] = oy + coords[k + 1] * unit; }
          tile.edges.push({ a, b, len: len * mpu, cls: pc.attr.cls, oneway: pc.attr.oneway, access: pc.attr.access, link: pc.attr.link, name: nameId(pc.attr.name), ref: nameId(pc.attr.ref), coords: w });
        }
      }
      from = to; coords = coords.slice(-2); len = 0;
    };
    for (let i = 0; i < last; i += 2) {
      let cxp = pts[i]; let cyp = pts[i + 1];
      while (si < sp.length && sp[si][0] === i) {
        const t = sp[si][1]; const n = sp[si][2]; si++;
        if (t <= 0) { if (i > 0 && uf.find(n) !== uf.find(from)) emit(n); else if (i === 0) uf.union(n, from); continue; }
        const qx = pts[i] + t * (pts[i + 2] - pts[i]); const qy = pts[i + 1] + t * (pts[i + 3] - pts[i + 1]);
        len += Math.hypot(qx - cxp, qy - cyp); coords.push(qx, qy); cxp = qx; cyp = qy;
        emit(n);
      }
      const nx = pts[i + 2]; const ny = pts[i + 3];
      len += Math.hypot(nx - cxp, ny - cyp); coords.push(nx, ny);
      const k = Math.round(nx * 8) * 40000 + Math.round(ny * 8);
      if (i + 2 === last || seen.get(k) > 1 || keyNode.has(k)) emit(nodeAt(nx, ny));
    }
    // ends that sit on the tile edge join the neighbouring tile
    for (const [x, y] of [[pts[0], pts[1]], [pts[last], pts[last + 1]]]) {
      const side = x <= 1e-6 ? 0 : x >= E - 1e-6 ? 1 : y <= 1e-6 ? 2 : y >= E - 1e-6 ? 3 : -1;
      if (side < 0) continue;
      const node = nodeIndex(nodeAt(x, y));
      const vertical = side < 2;
      tile.boundary.push({ node, vertical, line: vertical ? (side === 0 ? ox : ox + TILE * scale) : (side === 2 ? oy : oy + TILE * scale), pos: vertical ? oy + y * unit : ox + x * unit, sign: side === 0 || side === 2 ? 1 : -1, cls: pc.attr.cls });
    }
  });
  return tile;
}

// ---- search -------------------------------------------------------------------------
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) { const k = this.k; const v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() {
    const k = this.k; const v = this.v; const top = v[0]; const key = k.pop(); const val = v.pop(); const n = k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; }
    return top;
  }
}

class Router {
  // files: objects with tile(z, x, y) -> Buffer|null and header { minZoom, maxZoom }
  constructor(files) { this.files = files; this.cache = new Map(); this.cacheMax = 1500; }
  setFiles(files) { this.files = files; this.cache.clear(); if (this.legs) this.legs.clear(); }

  tileGraph(z, x, y) {
    const key = z * 4294967296 + x * 65536 + y;
    let t = this.cache.get(key);
    if (t) { this.cache.delete(key); this.cache.set(key, t); return t; }
    let buf = null;
    for (const f of this.files) { try { buf = f.tile(z, x, y); } catch { buf = null; } if (buf) break; }
    t = buildTile(z, x, y, buf);
    t.key = key; t.missing = !buf;
    this.cache.set(key, t);
    if (this.cache.size > this.cacheMax) this.cache.delete(this.cache.keys().next().value);
    return t;
  }

  // Which zoom a spot is routed at, for one leg.
  planner(a, b, fineOnly) {
    const d = Math.hypot(a.wx - b.wx, a.wy - b.wy) * metersPerUnit((a.wy + b.wy) / 2);
    const mode = d < 40000 ? 0 : d < (this.farAt || 450000) || fineOnly ? 1 : 2;
    const near = (wx, wy, z) => { const s = TILE * 2 ** (FINE - z); const x = Math.floor(wx / s); const y = Math.floor(wy / s); for (const p of [a, b]) if (Math.abs(Math.floor(p.wx / s) - x) <= 1 && Math.abs(Math.floor(p.wy / s) - y) <= 1) return true; return false; };
    return (wx, wy) => {
      const z = mode === 0 || near(wx, wy, MID) ? FINE : mode === 1 || near(wx, wy, COARSE) ? MID : COARSE;
      const s = TILE * 2 ** (FINE - z);
      return [z, Math.floor(wx / s), Math.floor(wy / s)];
    };
  }

  newQuery(a, b, fineOnly) {
    return { at: this.planner(a, b, fineOnly), tiles: new Map(), gx: [], gy: [], adj: [], edgeInfo: [], buckets: new Map(), loaded: 0, missing: 0 };
  }

  ensure(q, z, x, y) {
    const key = z * 4294967296 + x * 65536 + y;
    let entry = q.tiles.get(key);
    if (entry) return entry;
    const tg = this.tileGraph(z, x, y);
    const gid = new Int32Array(tg.nodeX.length).fill(-1);
    entry = { tg, gid };
    q.tiles.set(key, entry); q.loaded++; if (tg.missing) q.missing++;
    for (const bn of tg.boundary) {
      if (gid[bn.node] >= 0) continue;
      const base = (bn.vertical ? 'v' : 'h') + bn.line / TILE + ':'; const cell = Math.floor(bn.pos / TILE);
      let best = null; let bestD = Infinity;
      for (let c = cell - 1; c <= cell + 1; c++) {
        const list = q.buckets.get(base + c); if (!list) continue;
        for (const en of list) {
          if (en.sign === bn.sign) continue;
          const d = Math.abs(en.pos - bn.pos); const limit = 6 * Math.max(en.scale, tg.scale) * (en.scale === tg.scale ? 1 : 1.6);
          if (d <= limit && d < bestD && (en.scale === tg.scale || (en.cls < 2) === (bn.cls < 2))) { best = en; bestD = d; }
        }
      }
      if (best) { gid[bn.node] = best.g; continue; }
      const g = q.gx.length; q.gx.push(tg.nodeX[bn.node]); q.gy.push(tg.nodeY[bn.node]); q.adj.push([]); q.edgeInfo.push(bn);
      gid[bn.node] = g;
      let list = q.buckets.get(base + cell); if (!list) q.buckets.set(base + cell, list = []);
      list.push({ pos: bn.pos, g, sign: bn.sign, scale: tg.scale, cls: bn.cls });
    }
    for (let i = 0; i < gid.length; i++) if (gid[i] < 0) { gid[i] = q.gx.length; q.gx.push(tg.nodeX[i]); q.gy.push(tg.nodeY[i]); q.adj.push([]); q.edgeInfo.push(null); }
    for (const e of tg.edges) {
      const ga = gid[e.a]; const gb = gid[e.b];
      q.adj[ga].push({ to: gb, e, rev: false, tg, coarse: tg.z < FINE });
      q.adj[gb].push({ to: ga, e, rev: true, tg, coarse: tg.z < FINE });
    }
    return entry;
  }

  // Seconds to travel an edge, or Infinity when not allowed.
  static cost(ref, mode, speeds, course) {
    const e = ref.e; const v = speeds[e.cls];
    if (!v) return Infinity;
    if (!ref.coarse && e.oneway && (mode === 'drive' || (mode === 'bike' && e.cls < 14))) { if ((e.oneway === 1) === ref.rev) return Infinity; }
    const len = ref.len ?? e.len;
    let c = len / (v * MPH);
    if (e.access === 2) c *= mode === 'walk' ? 5 : 14; else if (e.access === 1 && mode === 'drive') c *= 2;
    if (e.cls === 13 && mode === 'drive') c *= 1.5;
    if (course) c *= course[e.cls];
    return c;
  }

  snap(q, p, mode) {
    const speeds = SPEEDS[mode]; const s = TILE;
    const tx = Math.floor(p.wx / s); const ty = Math.floor(p.wy / s);
    let best = null;
    for (let pass = 0; pass < 2 && !best; pass++) {
      const r = pass === 0 ? 1 : 3;
      for (let x = tx - r; x <= tx + r; x++) for (let y = ty - r; y <= ty + r; y++) {
        const { tg, gid } = this.ensure(q, FINE, x, y);
        for (const e of tg.edges) {
          if (!speeds[e.cls] || e.cls === 19) continue;
          const pen = e.access === 2 ? 60 : e.cls <= 1 ? 25 : 0; // prefer ordinary streets over private roads and freeways
          const c = e.coords;
          for (let i = 0; i + 3 < c.length; i += 2) {
            const dx = c[i + 2] - c[i]; const dy = c[i + 3] - c[i + 1]; const L2 = dx * dx + dy * dy;
            const t = L2 ? Math.max(0, Math.min(1, ((p.wx - c[i]) * dx + (p.wy - c[i + 1]) * dy) / L2)) : 0;
            const qx = c[i] + t * dx; const qy = c[i + 1] + t * dy; const d = Math.hypot(qx - p.wx, qy - p.wy) + pen;
            if (!best || d < best.d) best = { d, e, tg, gid, i, t, wx: qx, wy: qy };
          }
        }
      }
    }
    if (!best) return null;
    // split the edge at the snapped point
    const c = best.e.coords; const head = c.slice(0, best.i + 2); head.push(best.wx, best.wy);
    const tail = [best.wx, best.wy, ...c.slice(best.i + 2)];
    const lenOf = (a) => { let L = 0; for (let i = 0; i + 3 < a.length; i += 2) L += Math.hypot(a[i + 2] - a[i], a[i + 3] - a[i + 1]); return L; };
    const total = lenOf(c) || 1; const frac = lenOf(head) / total;
    best.frac = frac; best.head = head; best.tail = tail;
    best.off = (best.d - (best.e.access === 2 ? 60 : best.e.cls <= 1 ? 25 : 0)) * metersPerUnit(p.wy);
    return best;
  }

  // One leg of a trip. "Fastest" is checked against the other courses, so it never shows more time than one of them:
  // where another course turns out quicker by the app's own count, that way is the fastest and is the one given. Back roads
  // and Less traveled are compared on legs up to about 35 miles and Mainly highways up to about 150, which is as far as
  // they have been seen to come out ahead. Each leg worked out is kept for a while, so comparing costs nothing twice.
  leg(a, b, mode, style) {
    if (mode !== 'drive' || style !== 'fast') return this.legKept(a, b, mode, style);
    let best = this.legKept(a, b, mode, style);
    if (best.failed) return best;
    const d = Math.hypot(a.wx - b.wx, a.wy - b.wy) * metersPerUnit((a.wy + b.wy) / 2);
    for (const other of d < 60000 ? ['highway', 'back', 'quiet'] : d < 250000 ? ['highway'] : []) {
      let o; try { o = this.legKept(a, b, mode, other); } catch { o = null; }
      if (o && !o.failed && o.seconds < best.seconds - 0.5) best = o;
    }
    return best;
  }
  legKept(a, b, mode, style) {
    if (!this.legs) this.legs = new Map();
    const key = `${a.wx},${a.wy},${b.wx},${b.wy},${mode},${style}`;
    const had = this.legs.get(key); if (had) return had;
    const r = this.legOnce(a, b, mode, style);
    if (!r.failed) { this.legs.set(key, r); if (this.legs.size > 60) this.legs.delete(this.legs.keys().next().value); }
    return r;
  }
  legOnce(a, b, mode, style) {
    const speeds = SPEEDS[mode];
    const course = mode === 'drive' ? COURSE[style] || null : null;
    const q = this.newQuery(a, b, style === 'back' || style === 'quiet');
    const sa = this.snap(q, a, mode); const sb = this.snap(q, b, mode);
    if (!sa || !sb) return { failed: true, reason: 'no-road', missing: q.missing > 0 };
    if (sa.off > 2500 || sb.off > 2500) return { failed: true, reason: 'far-from-road' };
    const S = q.gx.length; q.gx.push(sa.wx); q.gy.push(sa.wy); q.adj.push([]); q.edgeInfo.push(null);
    const T = q.gx.length; q.gx.push(sb.wx); q.gy.push(sb.wy); q.adj.push([]); q.edgeInfo.push(null);
    const rev = (arr) => { const out = new Array(arr.length); for (let i = 0; i < arr.length; i += 2) { out[arr.length - 2 - i] = arr[i]; out[arr.length - 1 - i] = arr[i + 1]; } return out; };
    const ea = sa.e; const eb = sb.e;
    q.adj[S].push({ to: sa.gid[ea.b], e: ea, rev: false, len: ea.len * (1 - sa.frac), coords: sa.tail });
    q.adj[S].push({ to: sa.gid[ea.a], e: ea, rev: true, len: ea.len * sa.frac, coords: rev(sa.head) });
    q.adj[sb.gid[eb.a]].push({ to: T, e: eb, rev: false, len: eb.len * sb.frac, coords: sb.head });
    q.adj[sb.gid[eb.b]].push({ to: T, e: eb, rev: true, len: eb.len * (1 - sb.frac), coords: rev(sb.tail) });
    if (ea === eb) {
      // both ends on the same stretch of road
      const fwd = sb.frac >= sa.frac; const c = ea.coords;
      const pts = fwd ? [sa.wx, sa.wy, ...c.slice(sa.i + 2, sb.i + 2), sb.wx, sb.wy] : [sa.wx, sa.wy, ...rev(c.slice(sb.i + 2, sa.i + 2)), sb.wx, sb.wy];
      q.adj[S].push({ to: T, e: ea, rev: !fwd, len: ea.len * Math.abs(sb.frac - sa.frac), coords: pts });
    }

    const mT = metersPerUnit(sb.wy); const hSpeed = TOP_SPEED[mode] * MPH; const W = 1.2;
    const h = (g) => (Math.hypot(q.gx[g] - sb.wx, q.gy[g] - sb.wy) * mT / hSpeed) * W;
    const dist = []; const prev = []; const via = []; const done = [];
    const heap = new Heap();
    dist[S] = 0; heap.push(h(S), S);
    const started = Date.now(); let found = false; let pops = 0;
    while (heap.size) {
      const g = heap.pop();
      if (done[g]) continue; done[g] = true;
      if (g === T) { found = true; break; }
      if ((++pops & 1023) === 0 && (Date.now() - started > 45000 || q.loaded > 9000)) break;
      const bn = q.edgeInfo[g];
      if (bn) {
        for (const d of [-2, 2]) { const t = bn.vertical ? q.at(bn.line + d, bn.pos) : q.at(bn.pos, bn.line + d); this.ensure(q, t[0], t[1], t[2]); }
      }
      const dg = dist[g]; const list = q.adj[g];
      for (let i = 0; i < list.length; i++) {
        const ref = list[i]; const to = ref.to;
        if (done[to]) continue;
        const c = Router.cost(ref, mode, speeds, course);
        if (c === Infinity) continue;
        const nd = dg + c + (list.length > 2 && ref.e.cls > 3 ? (mode === 'drive' ? 2.5 : 0) : 0);
        if (dist[to] === undefined || nd < dist[to]) { dist[to] = nd; prev[to] = g; via[to] = ref; heap.push(nd + h(to), to); }
      }
    }
    if (!found) return { failed: true, reason: q.missing > q.loaded / 2 ? 'no-map' : 'no-way', missing: q.missing > 0 };
    const refs = []; for (let g = T; g !== S; g = prev[g]) refs.push(via[g]);
    refs.reverse();
    const coords = [a.wx, a.wy]; const parts = []; let meters = 0; let seconds = 0;
    for (const ref of refs) {
      const c = ref.coords || (ref.rev ? rev(ref.e.coords) : ref.e.coords);
      const len = ref.len ?? ref.e.len;
      meters += len; seconds += len / (speeds[ref.e.cls] * MPH);
      const tg = ref.tg || (ref.e === ea ? sa.tg : sb.tg);
      parts.push({ name: tg.names[ref.e.name] || '', ref: tg.names[ref.e.ref] || '', cls: ref.e.cls, link: ref.e.link, len, start: coords.length });
      for (let i = 0; i < c.length; i += 2) coords.push(c[i], c[i + 1]);
    }
    coords.push(b.wx, b.wy);
    return { coords, parts, meters: meters + sa.off + sb.off, seconds: seconds + (sa.off + sb.off) / (3 * MPH), tiles: q.loaded };
  }

  // points: [{ lat, lon }]. Returns one result with a line that follows the roads.
  route(points, mode = 'drive', style = 'fast') {
    if (!SPEEDS[mode]) mode = 'drive';
    const pts = points.map((p) => ({ wx: wxOf(p.lon), wy: wyOf(p.lat) }));
    const line = []; const legs = []; const steps = []; let meters = 0; let seconds = 0; let anyFailed = false; let reason = null;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]; const b = pts[i + 1];
      let r;
      try { r = this.leg(a, b, mode, style); } catch (e) { r = { failed: true, reason: 'error', message: e.message }; }
      if (r.failed) {
        anyFailed = true; reason = reason || r.reason;
        const m = Math.hypot(a.wx - b.wx, a.wy - b.wy) * metersPerUnit((a.wy + b.wy) / 2);
        const s = m / (SPEEDS[mode][11] * MPH);
        legs.push({ meters: m, seconds: s, straight: true, reason: r.reason, from: Math.max(0, line.length - 1), to: line.length + 1 });
        meters += m; seconds += s;
        line.push([lonOf(a.wx), latOf(a.wy)], [lonOf(b.wx), latOf(b.wy)]);
        steps.push({ text: 'Straight line (no road route found for this part)', meters: m, at: [lonOf(a.wx), latOf(a.wy)], kind: 'straight' });
        continue;
      }
      const leg = { meters: r.meters, seconds: r.seconds, from: Math.max(0, line.length - 1), to: 0 };
      legs.push(leg);
      meters += r.meters; seconds += r.seconds;
      for (const s of describe(r, i === 0, i + 2 === pts.length ? 'finish' : points[i + 1].via ? null : 'stop')) steps.push(s);
      const c = r.coords;
      for (let k = 0; k < c.length; k += 2) {
        const lon = Math.round(lonOf(c[k]) * 1e6) / 1e6; const lat = Math.round(latOf(c[k + 1]) * 1e6) / 1e6;
        const last = line[line.length - 1];
        if (!last || last[0] !== lon || last[1] !== lat) line.push([lon, lat]);
      }
      leg.to = line.length - 1;
    }
    return { line, legs, steps, meters, seconds, mode, style, partial: anyFailed, reason };
  }
}

// ---- turn-by-turn text ---------------------------------------------------------------
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
function bearingAt(c, i, forward) {
  // bearing of the line near point index i (flat array), looking a short way along it
  const step = forward ? 2 : -2; let j = i; let dx = 0; let dy = 0;
  for (let n = 0; n < 6; n++) { const k = j + step; if (k < 0 || k >= c.length) break; dx = c[k] - c[i]; dy = c[k + 1] - c[i + 1]; j = k; if (dx * dx + dy * dy > 60 * 60) break; }
  if (!forward) { dx = -dx; dy = -dy; }
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}
function describe(r, isFirst, arriving) {
  const label = (p) => p.name || p.ref || '';
  // group consecutive parts that carry the same road name
  const groups = [];
  for (const p of r.parts) {
    const g = groups[groups.length - 1];
    if (g && (label(p) === g.label || (!label(p) && p.len < 40))) { g.len += p.len; continue; }
    groups.push({ label: label(p), len: p.len, start: p.start, link: p.link, cls: p.cls });
  }
  // fold very short unnamed pieces (turn lanes, junction stubs) into the road that follows
  const merged = [];
  for (const g of groups) {
    const prev = merged[merged.length - 1];
    if (prev && ((prev.len < 30 && !prev.label) || prev.label === g.label)) { prev.label = prev.label || g.label; prev.link = prev.link && g.link; prev.cls = g.cls; prev.len += g.len; continue; }
    merged.push({ ...g });
  }
  const out = []; const c = r.coords;
  merged.forEach((g, i) => {
    const at = [Math.round(lonOf(c[g.start]) * 1e6) / 1e6, Math.round(latOf(c[g.start + 1]) * 1e6) / 1e6];
    const on = g.label ? g.label : g.link ? 'the ramp' : g.cls >= 14 ? 'the path' : 'the road';
    if (i === 0) {
      const b = (bearingAt(c, g.start, true) + 360) % 360;
      out.push({ text: `${isFirst ? 'Head' : 'Continue'} ${COMPASS[Math.round(b / 45) % 8]} on ${on}`, meters: g.len, at, kind: 'start' });
      return;
    }
    let turn = bearingAt(c, g.start, true) - bearingAt(c, g.start, false);
    turn = ((turn + 540) % 360) - 180;
    const side = turn < 0 ? 'left' : 'right'; const mag = Math.abs(turn);
    let text; let kind;
    if (g.link && !g.label) { text = `Take the ramp${mag > 20 ? ' on the ' + side : ''}`; kind = 'ramp-' + side; }
    else if (mag < 22) { text = `Continue onto ${on}`; kind = 'straight'; }
    else if (mag < 50) { text = `Bear ${side} onto ${on}`; kind = 'slight-' + side; }
    else if (mag < 140) { text = `Turn ${side} onto ${on}`; kind = side; }
    else { text = `Sharp ${side} onto ${on}`; kind = side; }
    out.push({ text, meters: g.len, at, kind });
  });
  for (let pass = 0; pass < 2; pass++) for (let i = out.length - 1; i > 0; i--) {
    if (out[i].kind === 'straight' && (out[i].meters < 320 || out[i].text === out[i - 1].text)) { out[i - 1].meters += out[i].meters; out.splice(i, 1); }
  }
  if (arriving) out.push({ text: arriving === 'finish' ? 'Arrive at the finish' : 'Arrive at the stop', meters: 0, at: [Math.round(lonOf(c[c.length - 2]) * 1e6) / 1e6, Math.round(latOf(c[c.length - 1]) * 1e6) / 1e6], kind: arriving });
  return out;
}

module.exports = { Router, buildTile, wxOf, wyOf, lonOf, latOf };

// Offline place search over SQLite full-text indexes.
'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');

const R = 6371008.8;
function distanceM(lat1, lon1, lat2, lon2) {
  const p1 = (lat1 * Math.PI) / 180; const p2 = (lat2 * Math.PI) / 180;
  const a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(((lon2 - lon1) * Math.PI) / 360) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

class Search {
  constructor(files) {
    this.dbs = [];
    for (const f of files) {
      if (!fs.existsSync(f)) continue;
      try { this.dbs.push(new DatabaseSync(f, { readOnly: true })); } catch (e) { console.error('search index failed to open', f, e.message); }
    }
  }
  close() { for (const d of this.dbs) { try { d.close(); } catch { /* ignore */ } } }

  query(text, { lat, lon, limit = 8 } = {}) {
    const q = fold(text);
    const tokens = q.match(/[\p{L}\p{N}]+/gu);
    if (!tokens) return [];
    const numeric = /^\d+$/.test(tokens.join(''));
    const match = tokens.map((t) => `"${t}"*`).join(' ');
    const out = [];
    this.dbs.forEach((db, n) => {
      let rows;
      try {
        rows = db.prepare(`SELECT p.id, p.name, p.kind, p.admin, p.lat, p.lon, p.rank, p.bbox
          FROM place_fts JOIN place p ON p.id = place_fts.rowid WHERE place_fts MATCH ? ORDER BY p.rank DESC LIMIT 600`).all(match);
      } catch { rows = []; }
      for (const r of rows) {
        const name = fold(r.name);
        let score = r.rank;
        if (name === q) score += 70;
        else if (name.startsWith(q)) score += 45;
        else if (tokens.every((t) => name.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(t)))) score += 25;
        else if (tokens.some((t) => name.includes(t))) score += 5;
        else score -= 30;
        if (r.kind === 'zip') score += numeric ? 60 : -40;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const d = distanceM(lat, lon, r.lat, r.lon);
          r.distance_m = d;
          score += d < 40000 ? 28 : d < 150000 ? 20 : d < 500000 ? 10 : d < 1500000 ? 4 : 0;
        }
        out.push({ id: `s${n}-${r.id}`, name: r.name, kind: r.kind, admin: r.admin, lat: r.lat, lon: r.lon, bbox: r.bbox ? JSON.parse(r.bbox) : null, distance_m: r.distance_m, score });
      }
    });
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
  }
}

module.exports = { Search, distanceM };

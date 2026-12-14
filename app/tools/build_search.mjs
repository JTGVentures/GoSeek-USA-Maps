// Build assets/search-base.db: the place search index that ships with the app.
// Sources: GeoNames cities (all-the-cities), US Cities Database, ZIP codes
// (zipcodes), Natural Earth (states, countries, world cities, parks, lakes).
// Usage: node tools/build_search.mjs NE_DIR OUT.db
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const [NE, OUT] = process.argv.slice(2);
const here = path.dirname(new URL(import.meta.url).pathname);
const load = (n) => JSON.parse(fs.readFileSync(path.join(NE, n + '.geojson'), 'utf8')).features;
const P = (p, k) => p[k] ?? p[k.toUpperCase()] ?? p[k.toLowerCase()];

const rows = [];
const add = (name, kind, admin, lat, lon, rank, alt = '', bbox = null) => {
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
  rows.push({ name: String(name), kind, admin: admin || '', lat: +lat.toFixed(5), lon: +lon.toFixed(5), rank: Math.round(rank), alt, bbox: bbox ? JSON.stringify(bbox) : null });
};
const popRank = (pop) => (pop > 0 ? Math.min(95, Math.round(Math.log10(pop) * 14)) : 20);

// States (with their outline box so the map can frame them)
const regions = JSON.parse(fs.readFileSync(path.join(here, '../assets/regions.json'), 'utf8'));
const stateName = {};
for (const s of regions.states) {
  stateName[s.code] = s.name;
  add(s.name, 'state', 'United States', s.center[1], s.center[0], 97, s.code, s.bbox);
}

// Countries
for (const f of load('ne_50m_admin_0_countries')) {
  const p = f.properties;
  const name = P(p, 'name_en') || P(p, 'name');
  add(name, 'country', '', P(p, 'label_y'), P(p, 'label_x'), 90, `${P(p, 'adm0_a3') || ''} ${P(p, 'name') || ''}`);
}

// US cities and towns
const seen = new Set();
const key = (n, st) => `${n.toLowerCase().replace(/[^a-z0-9]/g, '')}|${st}`;
for (const c of require('all-the-cities')) {
  if (c.country !== 'US') continue;
  const st = c.adminCode;
  seen.add(key(c.name, st));
  add(c.name, c.population >= 50000 ? 'city' : 'town', `${stateName[st] || st}`, c.loc.coordinates[1], c.loc.coordinates[0], popRank(c.population), `${st} ${c.altName || ''}`);
}
const csv = fs.readFileSync(path.join(here, 'data/us_cities.csv'), 'utf8').split(/\r?\n/).slice(1);
for (const line of csv) {
  const m = line.match(/^(\d+),([A-Z]{2}),([^,]*),("[^"]*"|[^,]*),("[^"]*"|[^,]*),([-\d.]+),([-\d.]+)/);
  if (!m) continue;
  const st = m[2];
  const name = m[4].replace(/^"|"$/g, '');
  const county = m[5].replace(/^"|"$/g, '');
  if (seen.has(key(name, st))) continue;
  seen.add(key(name, st));
  add(name, 'town', `${county ? county + ' County, ' : ''}${stateName[st] || m[3]}`, +m[6], +m[7], 18, st);
}

// World cities outside the US
for (const f of load('ne_10m_populated_places')) {
  const p = f.properties;
  if (P(p, 'adm0_a3') === 'USA') continue;
  const [lon, lat] = f.geometry.coordinates;
  add(P(p, 'name'), 'city', P(p, 'adm0name') || '', lat, lon, Math.max(10, popRank(P(p, 'pop_max')) - 10), P(p, 'nameascii') || '');
}

// ZIP codes
const zips = require('zipcodes').codes;
for (const z of Object.values(zips)) {
  if (z.country !== 'US' || !/^\d{5}$/.test(z.zip)) continue;
  add(z.zip, 'zip', `${z.city}, ${z.state}`, z.latitude, z.longitude, 15, `${z.city} ${z.state}`);
}

// National parks and large lakes
for (const f of load('ne_10m_parks_and_protected_lands_area')) {
  const p = f.properties;
  const b = bboxOf(f.geometry);
  add(`${P(p, 'name')} ${P(p, 'unit_type') || ''}`.trim(), 'park', 'United States', (b[1] + b[3]) / 2, (b[0] + b[2]) / 2, 70, P(p, 'unit_code') || '', b);
}
const lakeSeen = new Set();
for (const f of load('ne_10m_lakes')) {
  const p = f.properties;
  const name = P(p, 'name');
  if (!name || lakeSeen.has(name)) continue;
  lakeSeen.add(name);
  const b = bboxOf(f.geometry);
  add(/lake|reservoir|sea|pond/i.test(name) ? name : `Lake ${name}`, 'water', '', (b[1] + b[3]) / 2, (b[0] + b[2]) / 2, 45, name, b);
}

function bboxOf(g) {
  let b = [180, 90, -180, -90];
  const walk = (c) => {
    if (typeof c[0] === 'number') { b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; } else c.forEach(walk);
  };
  walk(g.coordinates);
  return b.map((v) => +v.toFixed(4));
}

if (fs.existsSync(OUT)) fs.unlinkSync(OUT);
const db = new DatabaseSync(OUT);
db.exec(`
  PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA page_size = 4096;
  CREATE TABLE place (id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, admin TEXT, lat REAL, lon REAL, rank INTEGER, bbox TEXT);
  CREATE VIRTUAL TABLE place_fts USING fts5(name, alt, content='', tokenize="unicode61 remove_diacritics 2", prefix='1 2 3 4');
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
`);
const ins = db.prepare('INSERT INTO place (id, name, kind, admin, lat, lon, rank, bbox) VALUES (?,?,?,?,?,?,?,?)');
const fts = db.prepare('INSERT INTO place_fts (rowid, name, alt) VALUES (?,?,?)');
db.exec('BEGIN');
rows.forEach((r, i) => {
  ins.run(i + 1, r.name, r.kind, r.admin, r.lat, r.lon, r.rank, r.bbox);
  fts.run(i + 1, r.name, `${r.alt} ${r.admin}`);
});
db.prepare('INSERT INTO meta VALUES (?,?)').run('built', new Date().toISOString().slice(0, 10));
db.prepare('INSERT INTO meta VALUES (?,?)').run('count', String(rows.length));
db.exec('COMMIT');
db.exec("INSERT INTO place_fts(place_fts) VALUES('optimize'); VACUUM;");
db.close();
console.log(rows.length, 'places ->', OUT, (fs.statSync(OUT).size / 1e6).toFixed(1), 'MB');

// The street index: every street name in the downloaded maps, and where each one is.
//
// Street names are read from the zoom 14 map tiles and kept here, in one small database file in the data folder.
// With it an address can be found anywhere in the downloaded maps, whatever part of the map is on screen. The index
// is built in the background, a little at a time, and picks up where it left off after the app is closed.
// Nothing here uses the internet.
//
//   name  one row for each different street name ("Hudson Avenue")
//   tok   the words of each name, shortened the way typed text is ("hudson", "ave"), to find names by a typed word
//   at    where a name is: one row for each zoom 14 tile it appears in, with a point on the street
//   done  the tiles that have been read
'use strict';
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = '3';

class StreetIndex {
  // file: the database file, or null to keep the index in memory. sigs: one text for each map file, which changes when the map does.
  constructor(file, sigs) {
    this.db = new DatabaseSync(file || ':memory:');
    try { this.setUp(sigs); } catch (e) { try { this.db.close(); } catch { /* not open */ } throw e; } // a damaged file is let go of, so it can be replaced
  }
  setUp(sigs) {
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -24000; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)');
    this.getM = this.db.prepare('SELECT value FROM meta WHERE key = ?');
    let had = []; try { had = JSON.parse(this.meta('files') || '[]'); } catch { had = []; }
    // an index from an older version, or a map that was removed or replaced: start again, so no street is listed where there is no map
    if (this.meta('schema') !== SCHEMA || had.some((s) => !sigs.includes(s))) this.db.exec('DROP TABLE IF EXISTS streets; DROP TABLE IF EXISTS name; DROP TABLE IF EXISTS tok; DROP TABLE IF EXISTS at; DROP TABLE IF EXISTS done; DELETE FROM meta');
    this.db.exec(`CREATE TABLE IF NOT EXISTS name (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS tok (t TEXT NOT NULL, id INTEGER NOT NULL, PRIMARY KEY (t, id)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS at (id INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, lon INTEGER NOT NULL, lat INTEGER NOT NULL, PRIMARY KEY (id, x, y)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS at_xy ON at (x, y);
      CREATE TABLE IF NOT EXISTS done (key INTEGER PRIMARY KEY)`);
    this.putM = this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    this.setMeta('schema', SCHEMA); this.setMeta('files', JSON.stringify(sigs));
    this.selDone = this.db.prepare('SELECT 1 AS d FROM done WHERE key = ?');
    this.insDone = this.db.prepare('INSERT OR IGNORE INTO done (key) VALUES (?)');
    this.selName = this.db.prepare('SELECT id FROM name WHERE name = ?');
    this.insName = this.db.prepare('INSERT INTO name (name) VALUES (?)');
    this.insTok = this.db.prepare('INSERT OR IGNORE INTO tok (t, id) VALUES (?, ?)');
    this.insAt = this.db.prepare('INSERT OR IGNORE INTO at (id, x, y, lon, lat) VALUES (?, ?, ?, ?, ?)');
    this.cntExact = this.db.prepare('SELECT COUNT(*) AS c FROM (SELECT 1 FROM tok WHERE t = ? LIMIT ?)');
    this.cntPrefix = this.db.prepare('SELECT COUNT(*) AS c FROM (SELECT 1 FROM tok WHERE t >= ? AND t < ? LIMIT ?)');
    this.idsExact = this.db.prepare('SELECT id FROM tok WHERE t = ? LIMIT ?');
    this.idsPrefix = this.db.prepare('SELECT DISTINCT id FROM tok WHERE t >= ? AND t < ? LIMIT ?');
    this.selStretch = this.db.prepare('SELECT x, y, lon, lat FROM at WHERE id = ? AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?');
    this.selAround = this.db.prepare('SELECT id, x, y, lon, lat FROM at INDEXED BY at_xy WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?');
    this.ids = new Map(); // name -> id, for the names met lately while reading tiles
    this.names = new Map(); // id -> name, for the names met lately while searching
    this.open = false;
  }
  close() { try { this.commit(); this.db.close(); } catch { /* already closed */ } }
  meta(key) { const r = this.getM.get(key); return r ? r.value : null; }
  setMeta(key, value) { this.putM.run(key, String(value)); }

  // Reading many tiles goes inside one begin and commit, which is far quicker than saving after every row.
  begin() { if (!this.open) { this.db.exec('BEGIN'); this.open = true; } }
  commit() { if (this.open) { this.db.exec('COMMIT'); this.open = false; } }

  isDone(key) { return !!this.selDone.get(key); }
  // rows: [[name, lon, lat]] for one zoom 14 tile. tokensOf: turns a name into its words.
  addTile(key, x, y, rows, tokensOf) {
    for (const [name, lon, lat] of rows) {
      let id = this.ids.get(name);
      if (id === undefined) {
        const r = this.selName.get(name);
        if (r) id = r.id;
        else { id = Number(this.insName.run(name).lastInsertRowid); for (const t of new Set(tokensOf(name))) this.insTok.run(t, id); }
        this.ids.set(name, id); if (this.ids.size > 150000) this.ids.delete(this.ids.keys().next().value);
      }
      this.insAt.run(id, x, y, Math.round(lon * 1e5), Math.round(lat * 1e5));
    }
    this.insDone.run(key);
  }

  // How many names have this word (or a word that starts with it). Counting stops at cap.
  count(t, prefix, cap) { return prefix ? this.cntPrefix.get(t, t + '\uffff', cap).c : this.cntExact.get(t, cap).c; }
  // The ids of those names, cap at most.
  idsFor(t, prefix, cap) { return (prefix ? this.idsPrefix.all(t, t + '\uffff', cap) : this.idsExact.all(t, cap)).map((r) => r.id); }
  // The ids of the names that have the word t (or a word that starts with it) and also every one of the whole words in
  // others, cap at most. For a word that is in too many names to go through one by one.
  idsWith(t, prefix, others, cap) {
    const sql = `SELECT a.id AS id FROM tok a WHERE ${prefix ? 'a.t >= ? AND a.t < ?' : 'a.t = ?'}${others.map(() => ' AND EXISTS (SELECT 1 FROM tok b WHERE b.t = ? AND b.id = a.id)').join('')} LIMIT ?`;
    const args = prefix ? [t, t + '\uffff', ...others, cap] : [t, ...others, cap];
    return [...new Set(this.db.prepare(sql).all(...args).map((r) => r.id))];
  }
  // id -> name for a list of ids.
  namesOf(ids) {
    const out = new Map(); const ask = [];
    for (const id of ids) { const n = this.names.get(id); if (n !== undefined) out.set(id, n); else ask.push(id); }
    for (let i = 0; i < ask.length; i += 900) {
      for (const r of this.db.prepare(`SELECT id, name FROM name WHERE id IN (${ask.slice(i, i + 900).join(',')})`).all()) { out.set(r.id, r.name); this.names.set(r.id, r.name); }
    }
    while (this.names.size > 120000) this.names.delete(this.names.keys().next().value);
    return out;
  }
  // Where the names with these ids are, nearest the tile (cx, cy) first: the search widens in steps until want rows
  // are found or the whole area has been looked at. box: { x0, x1, y0, y1 } to stay inside, or null. reach: how many
  // tiles out to go at most.
  near(ids, cx, cy, box, want, reach = 20000) {
    if (!ids.length) return [];
    const list = ids.join(','); let rows = [];
    for (const step of [6, 24, 96, 400, 1600, 20000]) {
      const half = Math.min(step, reach);
      let x0 = cx - half; let x1 = cx + half; let y0 = cy - half; let y1 = cy + half;
      if (box) { x0 = Math.max(x0, box.x0); x1 = Math.min(x1, box.x1); y0 = Math.max(y0, box.y0); y1 = Math.min(y1, box.y1); }
      rows = x0 > x1 || y0 > y1 ? [] : this.db.prepare(`SELECT id, x, y, lon, lat FROM at WHERE id IN (${list}) AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?`).all(x0, x1, y0, y1);
      const all = half >= reach || (box && cx - half <= box.x0 && cx + half >= box.x1 && cy - half <= box.y0 && cy + half >= box.y1);
      if (rows.length >= want || all) break;
    }
    return rows;
  }
  // Every name within half tiles of (cx, cy). Used when the typed text is too short to pick names by.
  around(cx, cy, half, box) {
    let x0 = cx - half; let x1 = cx + half; let y0 = cy - half; let y1 = cy + half;
    if (box) { x0 = Math.max(x0, box.x0); x1 = Math.min(x1, box.x1); y0 = Math.max(y0, box.y0); y1 = Math.min(y1, box.y1); }
    return x0 > x1 || y0 > y1 ? [] : this.selAround.all(x0, x1, y0, y1);
  }
  // The tiles one name appears in, within r tiles of (x, y): the stretch of a street around a spot.
  stretch(id, x, y, r) { return this.selStretch.all(id, x - r, x + r, y - r, y + r); }
}

module.exports = { StreetIndex };

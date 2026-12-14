// Local storage for the user's own data: places, collections, routes, photos, settings.
// One SQLite file plus a photos folder. Nothing here ever leaves the computer.
'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.photoDir = path.join(dataDir, 'photos');
    fs.mkdirSync(this.photoDir, { recursive: true });
    this.file = path.join(dataDir, 'places.db');
    this.db = new DatabaseSync(this.file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT, icon TEXT,
        visible INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS places (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
        icon TEXT NOT NULL DEFAULT 'pin', color TEXT NOT NULL DEFAULT 'red', note TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '', collection_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
        created TEXT NOT NULL, updated TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY, place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        file TEXT NOT NULL, thumb TEXT, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS routes (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'blue', mode TEXT NOT NULL DEFAULT 'drive',
        stops TEXT NOT NULL, distance_m REAL NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
        visible INTEGER NOT NULL DEFAULT 1, collection_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
        created TEXT NOT NULL, updated TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    // added in 0.2: how the route was made, the road-following line, and the travel time
    const have = new Set(this.db.prepare('PRAGMA table_info(routes)').all().map((c) => c.name));
    if (!have.has('style')) this.db.exec("ALTER TABLE routes ADD COLUMN style TEXT NOT NULL DEFAULT 'draw'");
    if (!have.has('path')) this.db.exec('ALTER TABLE routes ADD COLUMN path TEXT');
    if (!have.has('duration_s')) this.db.exec('ALTER TABLE routes ADD COLUMN duration_s REAL');
  }

  close() { try { this.db.close(); } catch { /* already closed */ } }

  // ---- settings ----
  getSettings() {
    const out = {};
    for (const r of this.db.prepare('SELECT key, value FROM settings').all()) { try { out[r.key] = JSON.parse(r.value); } catch { /* skip bad row */ } }
    return out;
  }
  setSetting(key, value) {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(String(key), JSON.stringify(value));
    return true;
  }

  // ---- collections ----
  listCollections() { return this.db.prepare('SELECT * FROM collections ORDER BY sort, name COLLATE NOCASE').all(); }
  saveCollection(c) {
    if (c.id && this.db.prepare('SELECT 1 FROM collections WHERE id = ?').get(c.id)) {
      this.db.prepare('UPDATE collections SET name = ?, color = ?, icon = ?, visible = ?, sort = ? WHERE id = ?')
        .run(c.name, c.color ?? null, c.icon ?? null, c.visible === false || c.visible === 0 ? 0 : 1, c.sort ?? 0, c.id);
      return this.db.prepare('SELECT * FROM collections WHERE id = ?').get(c.id);
    }
    const id = c.id || uid();
    this.db.prepare('INSERT INTO collections (id, name, color, icon, visible, sort, created) VALUES (?,?,?,?,?,?,?)')
      .run(id, c.name || 'New collection', c.color ?? null, c.icon ?? null, 1, c.sort ?? Date.now() % 1e9, now());
    return this.db.prepare('SELECT * FROM collections WHERE id = ?').get(id);
  }
  deleteCollection(id) { this.db.prepare('DELETE FROM collections WHERE id = ?').run(id); return true; }

  // ---- places ----
  listPlaces() {
    return this.db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM photos ph WHERE ph.place_id = p.id) AS photo_count
      FROM places p ORDER BY p.name COLLATE NOCASE`).all();
  }
  savePlace(p) {
    const t = now();
    if (p.id && this.db.prepare('SELECT 1 FROM places WHERE id = ?').get(p.id)) {
      this.db.prepare('UPDATE places SET name = ?, lat = ?, lon = ?, icon = ?, color = ?, note = ?, detail = ?, collection_id = ?, updated = ? WHERE id = ?')
        .run(p.name, p.lat, p.lon, p.icon || 'pin', p.color || 'red', p.note || '', p.detail || '', p.collection_id || null, t, p.id);
    } else {
      p.id = p.id || uid();
      this.db.prepare('INSERT INTO places (id, name, lat, lon, icon, color, note, detail, collection_id, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(p.id, p.name || 'Dropped pin', p.lat, p.lon, p.icon || 'pin', p.color || 'red', p.note || '', p.detail || '', p.collection_id || null, t, t);
    }
    return this.db.prepare('SELECT p.*, (SELECT COUNT(*) FROM photos ph WHERE ph.place_id = p.id) AS photo_count FROM places p WHERE id = ?').get(p.id);
  }
  deletePlace(id) {
    for (const ph of this.listPhotos(id)) this.removePhotoFiles(ph);
    this.db.prepare('DELETE FROM places WHERE id = ?').run(id);
    return true;
  }

  // ---- photos ----
  listPhotos(placeId) { return this.db.prepare('SELECT * FROM photos WHERE place_id = ? ORDER BY created').all(placeId); }
  addPhotos(placeId, sourcePaths) {
    const added = [];
    for (const src of sourcePaths) {
      const ext = (path.extname(src) || '.jpg').toLowerCase();
      if (!['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(ext)) continue;
      const id = uid();
      const file = id + ext;
      fs.copyFileSync(src, path.join(this.photoDir, file));
      this.db.prepare('INSERT INTO photos (id, place_id, file, thumb, created) VALUES (?,?,?,?,?)').run(id, placeId, file, null, now());
      added.push(this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id));
    }
    return added;
  }
  setThumb(photoId, bytes) {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId);
    if (!row) return null;
    const thumb = photoId + '.thumb.jpg';
    fs.writeFileSync(path.join(this.photoDir, thumb), Buffer.from(bytes));
    this.db.prepare('UPDATE photos SET thumb = ? WHERE id = ?').run(thumb, photoId);
    return thumb;
  }
  removePhotoFiles(ph) {
    for (const f of [ph.file, ph.thumb]) if (f) fs.rmSync(path.join(this.photoDir, path.basename(f)), { force: true });
  }
  deletePhoto(id) {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
    if (row) { this.removePhotoFiles(row); this.db.prepare('DELETE FROM photos WHERE id = ?').run(id); }
    return true;
  }

  // ---- routes ----
  listRoutes() {
    return this.db.prepare('SELECT * FROM routes ORDER BY updated DESC').all().map((r) => { let line = null; try { line = r.path ? JSON.parse(r.path) : null; } catch { line = null; } return { ...r, stops: JSON.parse(r.stops), path: line }; });
  }
  saveRoute(r) {
    const t = now();
    const stops = JSON.stringify(r.stops || []);
    const line = Array.isArray(r.path) && r.path.length > 1 ? JSON.stringify(r.path) : null;
    const style = r.style || 'draw'; const duration = Number.isFinite(r.duration_s) ? r.duration_s : null;
    if (r.id && this.db.prepare('SELECT 1 FROM routes WHERE id = ?').get(r.id)) {
      this.db.prepare('UPDATE routes SET name = ?, color = ?, mode = ?, stops = ?, distance_m = ?, note = ?, visible = ?, collection_id = ?, updated = ?, style = ?, path = ?, duration_s = ? WHERE id = ?')
        .run(r.name, r.color || 'blue', r.mode || 'drive', stops, r.distance_m || 0, r.note || '', r.visible === false || r.visible === 0 ? 0 : 1, r.collection_id || null, t, style, line, duration, r.id);
    } else {
      r.id = r.id || uid();
      this.db.prepare('INSERT INTO routes (id, name, color, mode, stops, distance_m, note, visible, collection_id, created, updated, style, path, duration_s) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(r.id, r.name || 'New route', r.color || 'blue', r.mode || 'drive', stops, r.distance_m || 0, r.note || '', 1, r.collection_id || null, t, t, style, line, duration);
    }
    const row = this.db.prepare('SELECT * FROM routes WHERE id = ?').get(r.id);
    return { ...row, stops: JSON.parse(row.stops) };
  }
  deleteRoute(id) { this.db.prepare('DELETE FROM routes WHERE id = ?').run(id); return true; }

  // ---- backup ----
  backupTo(folder) {
    const stamp = new Date().toISOString().slice(0, 10);
    let dest = path.join(folder, `GoSeek Offline Maps backup ${stamp}`);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(folder, `GoSeek Offline Maps backup ${stamp} (${i})`);
    fs.mkdirSync(path.join(dest, 'photos'), { recursive: true });
    this.db.exec(`VACUUM INTO '${path.join(dest, 'places.db').replace(/'/g, "''")}'`);
    let photos = 0;
    for (const f of fs.readdirSync(this.photoDir)) { fs.copyFileSync(path.join(this.photoDir, f), path.join(dest, 'photos', f)); photos++; }
    return { folder: dest, photos, places: this.db.prepare('SELECT COUNT(*) AS c FROM places').get().c, routes: this.db.prepare('SELECT COUNT(*) AS c FROM routes').get().c };
  }
}

module.exports = { Store };

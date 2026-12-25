// Street address search, worked out from the map tiles already on this computer.
//
// Street names come from the zoom 14 tiles around where you are looking (or around the town,
// ZIP code or state you typed). House numbers come from the address points in the zoom 15
// tiles along the matching street. What has been read once is remembered in a small cache
// file, so the next search in the same area is instant. Nothing here uses the internet.
'use strict';
const { readLayer } = require('./mvt');
const { DatabaseSync } = require('node:sqlite');
const { ZipAreas } = require('./zipareas');
const { StreetIndex } = require('./street-index');
const fs = require('node:fs');

const WORLD = 134217728; const TILE = 4096; const EARTH = 40075016.686;
const lonOf = (wx) => (wx / WORLD) * 360 - 180;
const latOf = (wy) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * wy) / WORLD))) * 180) / Math.PI;
const wxOf = (lon) => ((lon + 180) / 360) * WORLD;
const wyOf = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD; };
const mpu = (wy) => (EARTH / WORLD) * Math.cos((latOf(wy) * Math.PI) / 180);
// How far a search with no town or ZIP code typed looks from the middle of the map, in meters: NEAR at least, the part of the map
// on screen when that is more, WIDE at most. Maps that add up to no more than SMALL_COVER z14 tiles (a state or two) are
// searched whole when the map is zoomed out past WIDE. One search reads MAX_TILES tiles at most.
const NEAR = 14000; const WIDE = 170000; const SMALL_COVER = 60000; const MAX_TILES = 25000;
// meters between two spots given as { lat, lon }
const between = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180));

const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const SHORT = {
  north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw',
  street: 'st', saint: 'st', avenue: 'ave', av: 'ave', boulevard: 'blvd', road: 'rd', drive: 'dr', lane: 'ln', court: 'ct', place: 'pl', terrace: 'ter',
  parkway: 'pkwy', highway: 'hwy', square: 'sq', circle: 'cir', trail: 'trl', turnpike: 'tpke', expressway: 'expy', freeway: 'fwy', route: 'rte',
  crescent: 'cres', heights: 'hts', junction: 'jct', mount: 'mt', mountain: 'mtn', point: 'pt', plaza: 'plz', extension: 'ext', alley: 'aly', way: 'way',
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th',
};
const SUFFIXES = new Set(['st', 'ave', 'blvd', 'rd', 'dr', 'ln', 'ct', 'pl', 'ter', 'pkwy', 'hwy', 'sq', 'cir', 'trl', 'tpke', 'expy', 'fwy', 'way', 'rte', 'aly', 'plz']);
const tokensOf = (s) => (fold(s).match(/[a-z0-9]+/g) || []).map((t) => SHORT[t] || t);
// Words that end a street name far more often than they name a town or a state: kinds of street, directions and the like.
// Typed last with no comma ("300 Hudson Avenue", "12 Elm Ct", "100 5th St NE") they are read as part of the street first.
const STREET_WORDS = new Set([...SUFFIXES, ...Object.keys(SHORT).filter((k) => SUFFIXES.has(SHORT[k])),
  'n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw', 'north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest',
  'park', 'center', 'centre', 'lake', 'valley', 'hill', 'grove', 'ridge', 'point', 'landing', 'loop', 'pike', 'row', 'run', 'path', 'crossing', 'heights', 'view', 'bend', 'cove', 'glen', 'green', 'commons', 'walk', 'extension']);
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };

class AddressSearch {
  // files: tile files (most detailed first), each with sig, a text that changes when the map does. baseDb: the bundled
  // place index. cacheFile: where the street index is kept (in memory when there is none).
  constructor({ files, baseDb, cacheFile, zipAreas }) {
    this.areas = null;
    if (zipAreas) { try { this.areas = new ZipAreas(zipAreas); } catch { this.areas = null; } }
    this.files = files.filter((f) => f.header.maxZoom >= 14);
    this.tileData = new Map(); // small LRU of decoded tiles
    this.zips = []; this.zipByCode = new Map(); this.zipGrid = new Map(); this.cities = new Map(); this.states = new Map(); this.stateCodes = new Map();
    this.loadPlaces(baseDb);
    const sigs = this.files.map((f, i) => f.sig || f.file || 'map' + i);
    // with no map open (the files are let go for a moment while one is removed or moved) the saved index is left alone
    if (!this.files.length) cacheFile = null;
    try { this.index = new StreetIndex(cacheFile || null, sigs); }
    catch { // a damaged index file: start a new one
      if (cacheFile) for (const ext of ['', '-wal', '-shm']) { try { fs.rmSync(cacheFile + ext, { force: true }); } catch { /* in use */ } }
      try { this.index = new StreetIndex(cacheFile || null, sigs); } catch { this.index = new StreetIndex(null, sigs); }
    }
    // the walk through every tile of every map, which fills the index in the background
    this.walk = { fi: 0, it: null, sigs, total: 0, done: 0 };
    for (const [i, f] of this.files.entries()) {
      let n = Number(this.index.meta('total:' + sigs[i]));
      if (!Number.isFinite(n) || n <= 0) { n = f.count ? f.count(14) : 0; this.index.setMeta('total:' + sigs[i], n); }
      this.walk.total += n; this.walk.done += this.index.meta('complete:' + sigs[i]) === '1' ? n : Math.min(n, Number(this.index.meta('walked:' + sigs[i])) || 0);
    }
    this.complete = this.files.every((f, i) => this.index.meta('complete:' + sigs[i]) === '1');
    this.region = null; // the tiles being read for the search in hand
  }
  close() { try { this.index.close(); } catch { /* ignore */ } if (this.areas) this.areas.close(); }
  // How far the index has got: { done, total } in zoom 14 tiles, or null when it is complete.
  progress() { return this.complete ? null : { done: Math.min(this.walk.done, this.walk.total), total: this.walk.total }; }

  loadPlaces(file) {
    let db;
    try { db = new DatabaseSync(file, { readOnly: true }); } catch { return; }
    try {
      for (const r of db.prepare("SELECT name, admin, lat, lon FROM place WHERE kind = 'zip'").all()) {
        const z = { zip: r.name, place: r.admin, lat: r.lat, lon: r.lon };
        this.zips.push(z); this.zipByCode.set(z.zip, z);
        const k = Math.floor(r.lat * 5) * 10000 + Math.floor((r.lon + 180) * 5);
        let cell = this.zipGrid.get(k); if (!cell) this.zipGrid.set(k, cell = []); cell.push(z);
      }
      for (const r of db.prepare("SELECT name, kind, admin, lat, lon, rank, bbox FROM place WHERE kind IN ('city', 'town', 'state') ORDER BY rank DESC").all()) {
        if (r.kind === 'state') { this.states.set(fold(r.name), { name: r.name, lat: r.lat, lon: r.lon, bbox: r.bbox ? JSON.parse(r.bbox) : null }); continue; }
        const k = fold(r.name); let list = this.cities.get(k); if (!list) this.cities.set(k, list = []);
        if (list.length < 60) list.push({ name: r.name, state: r.admin, lat: r.lat, lon: r.lon, rank: r.rank }); // largest first; enough of them that a small town near the user is in the list
      }
      for (const [code, name] of Object.entries(STATES)) if (this.states.has(fold(name))) { const st = this.states.get(fold(name)); st.code = code; this.stateCodes.set(code.toLowerCase(), st); }
    } finally { db.close(); }
  }

  // The ZIP code for a spot. With the ZIP code areas installed it is the area the spot falls in (exact: true).
  // Without them, or outside every area, it is the nearest ZIP code center (exact: false).
  zipAt(lat, lon) {
    const near = this.nearestZip(lat, lon);
    if (this.areas) {
      const code = this.areas.find(lat, lon);
      if (code) { const known = this.zipByCode.get(code); return { zip: code, place: known ? known.place : near ? near.place : '', exact: true }; }
    }
    return near ? { zip: near.zip, place: near.place, exact: false } : null;
  }

  nearestZip(lat, lon) {
    let best = null; let bestD = Infinity; const cy = Math.floor(lat * 5); const cx = Math.floor((lon + 180) * 5); const k = Math.cos((lat * Math.PI) / 180);
    for (let r = 1; r <= 3 && !best; r++) for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const cell = this.zipGrid.get(y * 10000 + x); if (!cell) continue;
      for (const z of cell) { const d = (z.lat - lat) ** 2 + ((z.lon - lon) * k) ** 2; if (d < bestD) { bestD = d; best = z; } }
    }
    return best && bestD < 0.25 ? best : null;
  }

  // One map tile, or null. readFailed says whether a map could not be read just now (a drive that dropped out for a
  // moment), so that a tile that was not read is never taken for a tile with no streets.
  raw(z, x, y) {
    this.readFailed = false;
    for (const f of this.files) { try { const b = f.tile(z, x, y); if (b) { this.readFailed = false; return b; } } catch { this.readFailed = true; } }
    return null;
  }

  // Street names inside one zoom 14 tile, each with a point on the street: [[name, lon, lat]].
  tileRows(x, y, given) {
    const rows = [];
    const buf = given !== undefined ? given : this.raw(14, x, y);
    const layer = buf ? readLayer(buf, 'roads') : null;
    if (layer) {
      const E = layer.extent; const best = new Map();
      for (const f of layer.features) {
        const p = f.props; if (!p.name || !(p.kind === 'highway' || p.kind === 'major_road' || p.kind === 'minor_road' || p.kind === 'other')) continue;
        for (const line of f.lines) {
          let len = 0; for (let i = 0; i + 3 < line.length; i += 2) len += Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]);
          const m = Math.floor(line.length / 4) * 2; // a vertex near the middle
          const px = Math.max(0, Math.min(E, line[m])); const py = Math.max(0, Math.min(E, line[m + 1]));
          const cur = best.get(p.name);
          if (!cur || len > cur.len) best.set(p.name, { len, px, py });
        }
      }
      for (const [name, b] of best) rows.push([name, +lonOf((x + b.px / E) * TILE * 2).toFixed(5), +latOf((y + b.py / E) * TILE * 2).toFixed(5)]);
    }
    return rows;
  }
  // Read one zoom 14 tile into the index, unless it is there already. Returns true when it was read now, false when
  // there was nothing to do, and null when the tile could not be read this time. A tile that no downloaded map holds is
  // not marked as read, so a map added later is still read there.
  indexTile(x, y) {
    const key = x * 65536 + y;
    if (this.index.isDone(key)) return false;
    const buf = this.raw(14, x, y);
    if (!buf) return this.readFailed ? null : false;
    let rows;
    try { rows = this.tileRows(x, y, buf); } catch { rows = []; } // a tile that cannot be made sense of has no streets to list
    this.index.addTile(key, x, y, rows, tokensOf);
    return true;
  }
  // Fill the index in the background: read tiles for ms milliseconds, going through every tile of every map in turn.
  // It picks up where it stopped, also after the app was closed. Returns true while there is more to read.
  // A map that cannot be read just now (its drive dropped out) is not skipped: the walk waits (this.stalled is set, and the
  // caller tries again in a while) and goes on from the same tile. Only a tile that still cannot be read after many tries is left out.
  indexStep(ms = 30) {
    if (this.complete) return false;
    const started = Date.now(); const w = this.walk; this.stalled = false; this.index.begin();
    try {
      while (Date.now() - started < ms) {
        const f = this.files[w.fi]; if (!f) { this.complete = true; break; }
        const sig = w.sigs[w.fi];
        if (!w.it) {
          if (this.index.meta('complete:' + sig) === '1' || !f.walk) { w.fi++; continue; }
          w.it = f.walk(14, Number(this.index.meta('next:' + sig)) || 0); w.next = null; w.walked = Number(this.index.meta('walked:' + sig)) || 0;
        }
        let t;
        if (w.held) { t = { done: false, value: w.held }; w.held = null; }
        else {
          try { t = w.it.next(); }
          catch { // the list of tiles could not be read: start the walk again from the last tile that was saved
            if (w.next != null) { this.index.setMeta('next:' + sig, w.next); this.index.setMeta('walked:' + sig, w.walked); }
            w.it = null; w.held = null; w.tries = (w.tries || 0) + 1;
            if (w.tries > 40) { w.tries = 0; w.fi++; continue; } // this map cannot be read at all: go on with the next one, and try it again next time the app starts
            this.stalled = true; break;
          }
        }
        if (t.done) { this.index.setMeta('complete:' + sig, '1'); w.it = null; w.tries = 0; w.fi++; continue; }
        const [x, y, id, n] = t.value;
        if (x >= 0 && this.indexTile(x, y) === null) {
          w.tries = (w.tries || 0) + 1;
          if (w.tries <= 40) { w.held = t.value; this.stalled = true; break; } // try this same tile again in a while
        }
        w.tries = 0;
        w.next = id + 1; w.walked += n; w.done += n;
      }
      if (w.it && w.next != null) { this.index.setMeta('next:' + w.sigs[w.fi], w.next); this.index.setMeta('walked:' + w.sigs[w.fi], w.walked); }
    } finally { this.index.commit(); }
    return !this.complete;
  }

  remember(key, make) {
    let v = this.tileData.get(key);
    if (v) { this.tileData.delete(key); this.tileData.set(key, v); return v; }
    v = make(); this.tileData.set(key, v);
    if (this.tileData.size > 500) this.tileData.delete(this.tileData.keys().next().value);
    return v;
  }
  // The lines of one named street in a zoom 14 tile, in world units.
  streetLines(x, y, name) {
    const all = this.remember('r' + x + '/' + y, () => {
      const out = new Map(); const buf = this.raw(14, x, y); const layer = buf ? readLayer(buf, 'roads') : null;
      if (layer) for (const f of layer.features) { if (!f.props.name) continue; let list = out.get(f.props.name); if (!list) out.set(f.props.name, list = []); const u = (TILE * 2) / layer.extent; for (const l of f.lines) list.push(l.map((v, i) => (i % 2 ? y * TILE * 2 + v * u : x * TILE * 2 + v * u))); }
      return out;
    });
    return all.get(name) || [];
  }
  // Address points in a zoom 15 tile: [number text, wx, wy]
  numbers(x, y) {
    return this.remember('a' + x + '/' + y, () => {
      const out = []; const buf = this.raw(15, x, y); const layer = buf ? readLayer(buf, 'buildings') : null;
      if (layer) for (const f of layer.features) { const n = f.props.addr_housenumber; if (n == null || !f.points) continue; const u = TILE / layer.extent; for (let i = 0; i + 1 < f.points.length; i += 2) out.push([fold(n).replace(/\s+/g, ''), x * TILE + f.points[i] * u, y * TILE + f.points[i + 1] * u]); }
      return out;
    });
  }

  // ---- reading the typed text ----
  // Many town names repeat across the country. With no state typed, the one meant is the one near where the map
  // is looking, then one inside a downloaded map, then the largest.
  pickTown(list, state, at) {
    if (state) { const want = fold(state.name); return list.find((q) => { const a = fold(q.state); return a === want || a.endsWith(', ' + want); }) || null; }
    if (at && Number.isFinite(at.lat) && Number.isFinite(at.lon)) {
      const k = Math.cos((at.lat * Math.PI) / 180); let best = null; let bd = Infinity;
      for (const c of list) { const d = Math.hypot((c.lat - at.lat) * 111320, (c.lon - at.lon) * 111320 * k); if (d < bd) { bd = d; best = c; } }
      if (best && bd < 100000) return best;
    }
    return list.find((c) => this.covered(c.lat, c.lon)) || list[0];
  }
  // Whether a downloaded street-level map has this spot.
  covered(lat, lon) {
    const s = TILE * 2; const x = Math.floor(wxOf(lon) / s); const y = Math.floor(wyOf(lat) / s); const key = x * 65536 + y;
    if (!this.coverCache) this.coverCache = new Map();
    if (!this.coverCache.has(key)) this.coverCache.set(key, !!this.raw(14, x, y));
    return this.coverCache.get(key);
  }

  // at: where the map is looking. Returns { number, streetTokens, hint } and, when the text can be read two ways, alt: the other reading.
  parse(text, at) {
    const parts = String(text).split(',').map((s) => s.trim()).filter(Boolean);
    const rawFirst = (fold(parts[0] || '').match(/[a-z0-9]+/g) || []);
    const place = (words, strict) => {
      // words: raw lower-case tokens. Returns { lat, lon, radius, state?, label } or null.
      if (!words.length) return null;
      let w = words.slice(); let state = null;
      const last = w[w.length - 1];
      if (/^\d{5}$/.test(last)) { const z = this.zips.find((q) => q.zip === last); if (z && (!strict || w.length === 1 || place(w.slice(0, -1), true))) return { lat: z.lat, lon: z.lon, radius: 6000, label: z.zip, zip: z.zip }; if (strict) return null; }
      if (this.stateCodes.has(last) && w.length > 0) { state = this.stateCodes.get(last); w = w.slice(0, -1); }
      else if (!['new york', 'new york city'].includes(w.join(' '))) for (const n of [3, 2, 1]) { const s = this.states.get(w.slice(-n).join(' ')); if (s && w.length >= n) { state = s; w = w.slice(0, -n); break; } }
      if (w.length) {
        // "New York" next to a street means the city far more often than the state
        if (['new york', 'new york city', 'nyc'].includes(w.join(' ')) && (!state || state.code === 'NY')) return { lat: 40.7128, lon: -74.006, radius: 26000, label: 'New York', state: null, code: 'NY', nyc: true };
        const list = this.cities.get(w.join(' '));
        if (list) { const c = this.pickTown(list, state, at); if (c) return { lat: c.lat, lon: c.lon, radius: c.rank >= 75 ? 22000 : 12000, label: c.name, town: c.name }; }
        // an unknown town with a known state still narrows the search to that state
        return state && !strict ? { state, radius: 26000, label: state.name } : null;
      }
      return state ? { state, radius: 26000, label: state.name } : null;
    };
    // "new york" after a street is read as the city first, and as the state when nothing is found in the city
    const ny = this.states.get('new york'); const nyState = ny ? { state: ny, radius: 26000, label: ny.name } : null;
    const split = (tokens, hint) => {
      let number = null; let streetTokens = tokens;
      if (streetTokens.length > 1 && /^\d+[a-z]?$/.test(streetTokens[0]) && !(streetTokens.length === 2 && SUFFIXES.has(streetTokens[1]))) { number = streetTokens[0]; streetTokens = streetTokens.slice(1); }
      return { number, streetTokens, hint };
    };
    if (parts.length > 1) {
      const hint = place((fold(parts.slice(1).join(' ')).match(/[a-z0-9]+/g) || []));
      const first = split(tokensOf(parts[0] || ''), hint);
      // A big city's name is on the mail of places well outside it ("Atlanta" on an address 20 miles north). When nothing is found
      // around the town or ZIP code typed and the map is looking at the same area, the part of the map on screen is searched too.
      first.alts = [];
      if (hint && hint.nyc && nyState) first.alts.push(split(tokensOf(parts[0] || ''), nyState));
      if (hint && Number.isFinite(hint.lat) && at && Number.isFinite(at.lat) && Number.isFinite(at.lon) && between(hint, at) < 60000) first.alts.push({ ...split(tokensOf(parts[0] || ''), null), wanted: hint });
      return first;
    }
    const plain = split(tokensOf(parts[0] || ''), null);
    // no commas: see whether the last one to three words name a town, a ZIP code or a state
    for (const n of [4, 3, 2, 1]) {
      if (rawFirst.length - n < 2) continue;
      // "300 Hudson Avenue 12210": the word before the ZIP code is the kind of street, not the small town called Avenue
      if (n === 2 && /^\d{5}$/.test(rawFirst[rawFirst.length - 1]) && STREET_WORDS.has(rawFirst[rawFirst.length - 2])) continue;
      const h = place(rawFirst.slice(-n), true);
      if (!h) continue;
      const guess = split(tokensOf(rawFirst.slice(0, -n).join(' ')), h);
      // "300 Hudson Avenue", "12 Elm Ct", "100 5th St NE": a last word that is a kind of street or a direction is far more
      // often that than the small town or the state of the same name, so the street is tried first and the place second
      const last = rawFirst[rawFirst.length - 1];
      const more = h.nyc && nyState ? [split(tokensOf(rawFirst.slice(0, -n).join(' ')), nyState)] : [];
      return n === 1 && STREET_WORDS.has(last) ? { ...plain, alts: [guess, ...more] } : { ...guess, alts: [...more, plain] };
    }
    return plain;
  }

  static match(q, name) {
    // every typed word must match a different word of the street name; the last typed word may be a beginning
    if (!q.length) return -1;
    const used = new Array(name.length).fill(false); let score = 0;
    for (let i = 0; i < q.length; i++) {
      const t = q[i]; let hit = -1; let exact = false;
      for (let j = 0; j < name.length; j++) { if (!used[j] && name[j] === t) { hit = j; exact = true; break; } }
      if (hit < 0) for (let j = 0; j < name.length; j++) { if (used[j]) continue; if (name[j].startsWith(t) && (i === q.length - 1 || t.length >= 3 || /^\d+$/.test(t))) { hit = j; break; } }
      if (hit < 0) return -1;
      used[hit] = true; score += exact ? 10 : 6; if (hit === i) score += 2;
    }
    return score - (name.length - q.length) * 2.5;
  }

  // ---- search ----
  // Returns { results, more, indexing }. more: the area around the search is still being read, and asking again will find
  // more. indexing: how far the street index has got ({ done, total }) while it is not complete.
  query(text, opts = {}) {
    if (!this.files.length) return { results: [], more: false, noMap: true };
    // an apartment or unit after the street is not part of the address on the map: "300 Hudson Avenue Apt 4", "... #4"
    text = String(text).replace(/(\S\s*),?\s+(?:(?:apt|apartment|unit|suite|ste)\.?\s*#?|#)\s*(?:\d[a-z0-9-]*|[a-z])(?=\s*(?:,|$))/i, '$1');
    const p = this.parse(text, { lat: opts.lat, lon: opts.lon });
    const ways = [p, ...(p.alts || [])]; // the ways the text can be read, likeliest first
    let last = null;
    for (const w of ways) { last = this.run(w, opts); if (last.results.length || last.more) return last; }
    // Nothing found any way. The text may still be on its way to being typed:
    const typing = [];
    for (const w of ways) {
      const t = w.streetTokens; const end = t[t.length - 1];
      // the kind of street half typed ("100 State Stree"): read it as the kind it is the beginning of
      if (t.length > 1 && end.length > 1 && !SUFFIXES.has(end) && !/\d/.test(end)) for (const short of new Set(Object.keys(SHORT).filter((k) => k.startsWith(end) && SUFFIXES.has(SHORT[k])).map((k) => SHORT[k]))) typing.push({ ...w, streetTokens: [...t.slice(0, -1), short] });
      // a town or ZIP code half typed after the street ("300 Hudson Avenue 1221"): look for the street on its own meanwhile
      let cut = -1; for (let i = t.length - 2; i >= 1; i--) if (SUFFIXES.has(t[i])) { cut = i; break; }
      if (cut > 0) typing.push({ ...w, streetTokens: t.slice(0, cut + 1) });
    }
    for (const w of typing) { const r = this.run(w, opts); if (r.results.length || r.more) return r; }
    // the kind of street typed may be the wrong one ("ave" for "st"), so look again without it
    for (const w of [...ways, ...typing]) {
      const t = w.streetTokens;
      if (t.length < 2 || !SUFFIXES.has(t[t.length - 1])) continue;
      const r = this.run({ ...w, streetTokens: t.slice(0, -1) }, opts);
      if (r.results.length) return r;
    }
    return last;
  }

  // The street names that hold every typed word, best match first: [{ id, name, tokens, sc }]. Gives null when the text is
  // too short to pick names by (thousands of names start with "ma"); the search then goes by what is near instead.
  matchNames(q) {
    const CAP = 2500; const common = this.commonOver != null ? this.commonOver : CAP; let driver = null; let best = Infinity;
    q.forEach((t, i) => {
      if (q.length > 1 && (SUFFIXES.has(t) || (t.length < 2 && !/\d/.test(t)))) return; // "st", "ave", "n" are in too many names to pick by
      const prefix = i === q.length - 1 || t.length >= 3 || /^\d+$/.test(t);
      const n = this.index.count(t, prefix, CAP + 1);
      if (n < best) { best = n; driver = { t, prefix }; }
    });
    if (!driver) { const t = q[q.length - 1]; driver = { t, prefix: true }; best = this.index.count(t, true, CAP + 1); }
    if (best === 0) return [];
    let ids;
    if (best > common) {
      // A very common word ("park", "hill"): thousands of names hold it. The names are then picked by the other typed words as
      // well, each as a whole word. When that still leaves too many, or nothing, the search goes by what is near instead.
      const others = q.filter((t, i) => t !== driver.t && (i < q.length - 1 || SUFFIXES.has(t)) && (t.length > 1 || /\d/.test(t)));
      if (!others.length) return null;
      ids = this.index.idsWith(driver.t, driver.prefix, others, CAP + 1);
      if (!ids.length || ids.length > CAP) return null;
    } else ids = this.index.idsFor(driver.t, driver.prefix, CAP + 1);
    const out = [];
    for (const [id, name] of this.index.namesOf(ids)) {
      const tokens = tokensOf(name); const sc = AddressSearch.match(q, tokens);
      if (sc >= 0) out.push({ id, name, tokens, sc });
    }
    return out.sort((a, b) => b.sc - a.sc);
  }
  // The matching streets near a spot, for text too short to pick names by: looks wider in steps, up to maxHalf tiles out.
  nearby(q, cx, cy, box, maxHalf) {
    let rows = [];
    for (const step of [3, 6, 12, 24, 48]) {
      const half = Math.min(step, maxHalf);
      const got = this.index.around(cx, cy, half, box); const ok = new Map();
      for (const [id, name] of this.index.namesOf([...new Set(got.map((r) => r.id))])) { const tokens = tokensOf(name); const sc = AddressSearch.match(q, tokens); if (sc >= 0) ok.set(id, { id, name, tokens, sc }); }
      rows = got.filter((r) => ok.has(r.id)).map((r) => ({ ...ok.get(r.id), x: r.x, y: r.y, lon: r.lon / 1e5, lat: r.lat / 1e5 }));
      if (rows.length >= 150 || got.length > 60000 || half >= maxHalf) break;
    }
    return rows;
  }
  // The tiles one street runs through around a spot, as one connected stretch, so a house number further along is found.
  stretchOf(g) {
    const all = this.index.stretch(g.id, g.near.x, g.near.y, 45).map((r) => ({ x: r.x, y: r.y, st: { name: g.name, tokens: g.near.st.tokens, lon: r.lon / 1e5, lat: r.lat / 1e5 } }));
    const left = all.filter((t) => !(t.x === g.near.x && t.y === g.near.y)); const out = [g.near];
    for (let i = 0; i < out.length; i++) for (let j = left.length - 1; j >= 0; j--) if (Math.abs(left[j].x - out[i].x) <= 2 && Math.abs(left[j].y - out[i].y) <= 2) out.push(left.splice(j, 1)[0]);
    return out;
  }
  // Read the tiles around a spot into the index, nearest first, for budget milliseconds. Returns true while some are left.
  readAround(cwx, cwy, radius, everywhere, budget) {
    const tiles = this.tilesAround(cwx, cwy, radius, everywhere); const job = this.lastTiles;
    if (job.next == null) job.next = 0;
    const started = Date.now(); this.index.begin();
    try { while (job.next < tiles.length && Date.now() - started < budget) { const t = tiles[job.next++]; this.indexTile(t[1], t[2]); } }
    finally { this.index.commit(); }
    this.region = job.next < tiles.length ? job : null;
    return job.next < tiles.length;
  }

  run(p, { lat, lon, span, budget = 260 } = {}) {
    if (!p.streetTokens.length || !p.streetTokens.some((t) => /[a-z]/.test(t) || /\d/.test(t))) return { results: [], more: false };
    if (p.streetTokens.join('').length < 2) return { results: [], more: false };
    const s = TILE * 2;
    // Where the search is centered and how far it may go. No town, ZIP code or state typed: every downloaded map, nearest the
    // middle of the screen first. A town or ZIP code: around it. A state: inside it.
    let center = { lat, lon }; let stateBox = null; let box = null; let reachM = Infinity; let readM = NEAR;
    const stateCode = p.hint && (p.hint.code || (p.hint.state && p.hint.state.code)) || null;
    if (p.hint) {
      if (p.hint.state && p.hint.state.bbox) {
        const b = p.hint.state.bbox; stateBox = b; const inside = b && Number.isFinite(lat) && lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
        if (!inside) { const top = this.topCity(p.hint.state.name); center = top || { lat: p.hint.state.lat, lon: p.hint.state.lon }; }
        box = { x0: Math.floor(wxOf(b[0]) / s), x1: Math.floor(wxOf(b[2]) / s), y0: Math.floor(wyOf(b[3]) / s), y1: Math.floor(wyOf(b[1]) / s) };
        readM = p.hint.radius;
      } else { center = { lat: p.hint.lat, lon: p.hint.lon }; reachM = p.hint.zip ? 40000 : 60000; readM = p.hint.radius; }
    }
    if (!Number.isFinite(center.lat) || !Number.isFinite(center.lon)) return { results: [], more: false };
    const cwx = wxOf(center.lon); const cwy = wyOf(center.lat); const cx = Math.floor(cwx / s); const cy = Math.floor(cwy / s); const m = mpu(cwy);
    // Until the whole index is ready, the part of the map that matters now is read first: around the town typed, or the
    // part of the map on screen (span is how far the corners of the screen are from its middle).
    let more = false;
    if (!this.complete) {
      let everywhere = false; let radius = readM;
      if (!p.hint && Number.isFinite(span) && span > NEAR) { if (span > WIDE && this.coverTiles() <= SMALL_COVER) everywhere = true; else radius = Math.min(span, WIDE); }
      more = this.readAround(cwx, cwy, radius, everywhere, budget);
    }
    // the streets that match, nearest first
    const reach = Number.isFinite(reachM) ? Math.ceil(reachM / (s * m)) + 1 : 20000;
    const named = this.matchNames(p.streetTokens); let rows = [];
    if (named === null) rows = this.nearby(p.streetTokens, cx, cy, box, Math.min(reach, 48));
    else if (named.length) {
      // the best matches are looked for as far as it takes; weaker ones fill in only when those are few
      const byId = new Map(named.map((n) => [n.id, n])); const top = named[0].sc;
      const first = named.filter((n) => n.sc >= top - 3).map((n) => n.id); const rest = named.filter((n) => n.sc < top - 3).map((n) => n.id);
      let got = this.index.near(first, cx, cy, box, 150, reach);
      if (got.length < 150 && rest.length) got = got.concat(this.index.near(rest, cx, cy, box, 150 - got.length, reach));
      rows = got.map((r) => ({ ...byId.get(r.id), x: r.x, y: r.y, lon: r.lon / 1e5, lat: r.lat / 1e5 }));
    }
    let hits = [];
    for (const r of rows) {
      const d = Math.hypot(wxOf(r.lon) - cwx, wyOf(r.lat) - cwy) * m;
      if (d > reachM) continue;
      if (stateBox && (r.lon < stateBox[0] || r.lon > stateBox[2] || r.lat < stateBox[1] || r.lat > stateBox[3])) continue;
      hits.push({ sc: r.sc, id: r.id, d, st: { name: r.name, tokens: r.tokens, lon: r.lon, lat: r.lat }, x: r.x, y: r.y });
    }
    hits.sort((a, b) => a.d - b.d); if (hits.length > 600) hits = hits.slice(0, 600);

    // group by street name, then by stretches of neighbouring tiles (the same name can exist in two towns)
    const byName = new Map();
    for (const h of hits) { let l = byName.get(h.id); if (!l) byName.set(h.id, l = []); l.push(h); }
    const groups = [];
    for (const [id, list] of byName) {
      const left = list.slice();
      while (left.length) {
        const cluster = [left.shift()]; // the nearest one left
        for (let i = 0; i < cluster.length; i++) for (let j = left.length - 1; j >= 0; j--) if (Math.abs(left[j].x - cluster[i].x) <= 2 && Math.abs(left[j].y - cluster[i].y) <= 2) cluster.push(left.splice(j, 1)[0]);
        let near = cluster[0]; for (const c of cluster) if (c.d < near.d) near = c;
        groups.push({ id, name: near.st.name, sc: near.sc, near, meters: near.d, tiles: cluster });
      }
    }
    groups.sort((a, b) => (b.sc - a.sc) || (a.meters - b.meters));
    for (const g of groups.slice(0, 40)) g.tiles = this.stretchOf(g);
    const asked = p.hint || p.wanted || null; // the town or ZIP code that was typed, also when the search had to look beyond it
    const zipWanted = asked && asked.zip ? asked.zip : null; const townWanted = asked && asked.town ? asked : null;
    const results = []; const byPoint = new Map();
    // With a house number typed, the same street name can turn up in many towns. The first seven are listed as before;
    // beyond those, up to forty are looked through for the number itself, so the address is found even when its street is not
    // among the nearest of that name. Looking stops after six addresses or a quarter of a second.
    // Every street is looked through by the same rule, nearest first, so a nearer street is never passed over for a farther
    // one, and a street says it has no house numbers only when it was looked through. With a state typed, streets of the same
    // name just over the state line are passed over without using up the list.
    const lookStart = Date.now(); let addresses = 0; let listed = 0;
    for (const [gi, g] of groups.slice(0, p.number || stateCode ? 40 : 7).entries()) {
      if (!p.number && listed >= 7) break;
      let found = []; const first = p.number ? gi < 7 : true;
      if (p.number) {
        if (addresses >= 6 || (!first && Date.now() - lookStart >= 250)) { if (first) continue; break; }
        found = this.locate(g, p.number, cwx, cwy, zipWanted, townWanted ? townWanted.town : null);
      }
      if (!first) found = found.filter((r) => r.kind === 'address' && !r.between);
      else if (!found.length) found = [{ kind: 'street', name: g.name, lat: g.near.st.lat, lon: g.near.st.lon, number: null }];
      addresses += found.filter((r) => r.kind === 'address').length;
      let kept = false;
      for (const r of found) {
        const z = r.z !== undefined ? r.z : this.zipAt(r.lat, r.lon); const lineM = r.lineM; delete r.z; delete r.inZip; delete r.far; delete r.lineM; delete r.order; delete r.groupFar;
        if (stateCode && z && z.place && !z.place.endsWith(', ' + stateCode)) continue; // the typed state rules out look-alike streets next door
        const where = z ? (z.exact ? `${z.place} ${z.zip}`.trim() : `${z.place}, near ZIP ${z.zip}`) : '';
        if (z) { r.zip = z.zip; r.zipExact = z.exact; }
        r.distance_m = Math.hypot(wxOf(r.lon) - cwx, wyOf(r.lat) - cwy) * m;
        // a ZIP code was typed and this match lies outside its area: say so, so a look-alike in the next town is not taken for the one asked for
        const outside = r.kind === 'address' && zipWanted && z && z.exact && z.zip !== zipWanted ? `Outside the ${zipWanted} area.` : '';
        // a town was typed and this match carries another town's name and is not right in the middle of it: the list says how far
        if (r.kind === 'address' && townWanted && z && z.place && fold(z.place.split(',')[0]) !== fold(townWanted.town)) { const d = between(r, townWanted); if (d > 1000) r.away = { m: Math.round(d), town: townWanted.town }; }
        // the town and ZIP code come first, then any note, so the town is never the part that is cut off in a narrow list
        const note = r.between ? `Estimated between ${r.between[0]} and ${r.between[1]}.` : r.kind === 'address' ? '' : r.near ? `Closest number on the map is ${r.near}.` : p.number ? 'No house numbers on the map for this street.' : '';
        const notes = [note, outside].filter(Boolean).join(' ');
        r.admin = where && notes ? `${where}. ${notes}` : where || notes;
        r.id = `${r.kind}:${r.name}:${r.lat.toFixed(5)},${r.lon.toFixed(5)}`;
        // one address point can lie within reach of two streets (Broadway and New Broadway): it is listed once, under the street it sits closest to
        if (lineM != null) {
          const key = `${r.lat.toFixed(5)},${r.lon.toFixed(5)}`; const prev = byPoint.get(key);
          if (prev) { if (prev.lineM <= lineM) continue; results.splice(results.indexOf(prev.r), 1); }
          byPoint.set(key, { r, lineM });
        }
        results.push(r); kept = true;
      }
      if (kept) listed++;
    }
    // exact addresses first, then nearest
    results.sort((a, b) => ((b.kind === 'address') - (a.kind === 'address')));
    // a ZIP code was typed and the number was found only outside it: the street inside that ZIP code goes first
    if (zipWanted && !results.some((r) => r.kind === 'address' && r.zip === zipWanted)) results.sort((a, b) => (b.zip === zipWanted) - (a.zip === zipWanted));
    return { results: results.slice(0, 6), more, indexing: this.progress() };
  }

  // The z14 tiles to look through, nearest first: those within radius meters of the middle, or every tile of the downloaded
  // maps when everywhere is set. Beyond the usual few miles only tiles inside a downloaded map are listed, and no more than
  // MAX_TILES. The list is kept between calls, because the same search is asked again while the area is still being read.
  tilesAround(cwx, cwy, radius, everywhere) {
    const s = TILE * 2; const cx = Math.floor(cwx / s); const cy = Math.floor(cwy / s); const key = `${cx},${cy},${everywhere ? 'all' : Math.round(radius)}`;
    if (this.lastTiles && this.lastTiles.key === key) return this.lastTiles.tiles;
    const tiles = []; const rUnits = radius / mpu(cwy); const wide = everywhere || radius > NEAR;
    const boxes = wide ? this.coverBoxes() : null;
    const add = (x0, x1, y0, y1, inCircle) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const d = Math.hypot((x + 0.5) * s - cwx, (y + 0.5) * s - cwy); if (!inCircle || d <= rUnits + s) tiles.push([d, x, y]); } };
    if (!wide) add(Math.floor((cwx - rUnits) / s), Math.floor((cwx + rUnits) / s), Math.floor((cwy - rUnits) / s), Math.floor((cwy + rUnits) / s), true);
    else {
      const seen = new Set(); const before = tiles.length;
      for (const b of boxes) {
        const x0 = everywhere ? b.x0 : Math.max(b.x0, Math.floor((cwx - rUnits) / s)); const x1 = everywhere ? b.x1 : Math.min(b.x1, Math.floor((cwx + rUnits) / s));
        const y0 = everywhere ? b.y0 : Math.max(b.y0, Math.floor((cwy - rUnits) / s)); const y1 = everywhere ? b.y1 : Math.min(b.y1, Math.floor((cwy + rUnits) / s));
        add(x0, x1, y0, y1, !everywhere);
      }
      // two maps can overlap: each tile once
      const once = tiles.slice(0, before);
      for (let i = before; i < tiles.length; i++) { const k = tiles[i][1] * 65536 + tiles[i][2]; if (!seen.has(k)) { seen.add(k); once.push(tiles[i]); } }
      tiles.length = 0; for (const t of once) tiles.push(t);
    }
    tiles.sort((a, b) => a[0] - b[0]);
    if (tiles.length > MAX_TILES) tiles.length = MAX_TILES;
    this.lastTiles = { key, tiles };
    return tiles;
  }
  // The downloaded street-level maps as ranges of z14 tiles, and how many tiles that is in all.
  coverBoxes() {
    if (!this.boxes) {
      const s = TILE * 2;
      this.boxes = this.files.map((f) => f.header).filter((h) => h && Number.isFinite(h.minLon) && Number.isFinite(h.maxLat) && h.maxLon > h.minLon && h.maxLat > h.minLat)
        .map((h) => ({ x0: Math.floor(wxOf(h.minLon) / s), x1: Math.floor(wxOf(h.maxLon) / s), y0: Math.floor(wyOf(Math.min(85, h.maxLat)) / s), y1: Math.floor(wyOf(Math.max(-85, h.minLat)) / s) }));
    }
    return this.boxes;
  }
  coverTiles() { let n = 0; for (const b of this.coverBoxes()) n += (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1); return n; }

  topCity(stateName) {
    let best = null;
    for (const list of this.cities.values()) for (const c of list) if (c.state === stateName && (!best || c.rank > best.rank)) best = c;
    return best;
  }

  // Find a house number along one stretch of a street. The same number can repeat where a street runs on through
  // several towns, so each place it is found is returned: inside the typed ZIP code area first when one was typed,
  // then nearest to the middle of the search (the typed town, or where the map is looking).
  locate(group, number, cwx, cwy, zipWanted, townWanted) {
    const want = fold(number); const wantN = parseInt(want, 10);
    const tiles = group.tiles.slice().sort((a, b) => Math.hypot(wxOf(a.st.lon) - cwx, wyOf(a.st.lat) - cwy) - Math.hypot(wxOf(b.st.lon) - cwx, wyOf(b.st.lat) - cwy)).slice(0, 40);
    const lines = []; const seen = new Set(); const cand = [];
    for (const t of tiles) for (const l of this.streetLines(t.x, t.y, group.name)) lines.push(l);
    if (!lines.length) return [];
    const dist = (px, py) => { let best = Infinity; for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) { const dx = l[i + 2] - l[i]; const dy = l[i + 3] - l[i + 1]; const L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, ((px - l[i]) * dx + (py - l[i + 1]) * dy) / L2)) : 0; const d = Math.hypot(l[i] + t * dx - px, l[i + 1] + t * dy - py); if (d < best) best = d; } return best; };
    const m = mpu(cwy);
    for (const t of tiles) for (const dx of [0, 1]) for (const dy of [0, 1]) {
      const ax = t.x * 2 + dx; const ay = t.y * 2 + dy; const k = ax * 65536 + ay; if (seen.has(k)) continue; seen.add(k);
      for (const [n, wx, wy] of this.numbers(ax, ay)) {
        const exact = n === want || n.split(/[-;,]/).includes(want);
        const num = parseInt(n, 10);
        if (!exact && !(Number.isFinite(num) && Math.abs(num - wantN) <= 60 && (num - wantN) % 2 === 0)) continue;
        const d = dist(wx, wy) * m;
        if (d > 75) continue;
        cand.push({ exact, n, num, wx, wy, d });
      }
    }
    const apart = (a, b) => Math.hypot(a.wx - b.wx, a.wy - b.wy) * m;
    const spot = (c) => { const lat = +latOf(c.wy).toFixed(6); const lon = +lonOf(c.wx).toFixed(6); const z = this.zipAt(lat, lon); return { lat, lon, z, far: Math.hypot(c.wx - cwx, c.wy - cwy) * m, inZip: !!(zipWanted && z && z.zip === zipWanted) }; };
    const name = `${number.toUpperCase()} ${group.name}`;
    // The number itself, for each ZIP code area it is found in. The map does not say which street a house number belongs to,
    // so a house on a side street close by can carry the same number. Within one ZIP code area the one closest to this street
    // is the likeliest and comes first; one other is kept below it in case it is the one meant. Points within 150 m of each
    // other are the same building or lot. In another ZIP code area it is another place, and gets its own line.
    const places = [];
    for (const c of cand.filter((q) => q.exact).sort((a, b) => a.d - b.d)) {
      if (places.some((q) => apart(q, c) < 150)) continue;
      const sp = spot(c); const key = sp.z ? sp.z.zip : null; const same = key ? places.filter((q) => q.key === key) : [];
      if (same.length >= 2) continue;
      places.push({ ...c, key, sp, order: same.length, groupFar: same.length ? same[0].sp.far : sp.far });
    }
    const out = places.map((c) => ({ kind: 'address', name, number, lineM: c.d, order: c.order, groupFar: c.groupFar, ...c.sp }));
    // not on the map at that spot: estimate it between the nearest numbers on either side. Where the number repeats in several
    // towns the pair nearest the middle of the search is used.
    const pairs = [];
    for (const lo of cand) { if (lo.exact || !(lo.num < wantN)) continue; for (const up of cand) { if (up.exact || !(up.num > wantN) || apart(lo, up) >= 450) continue; pairs.push({ lo, up, gap: up.num - lo.num, wx: (lo.wx + up.wx) / 2, wy: (lo.wy + up.wy) / 2 }); } }
    if (pairs.length) {
      let nearest = pairs[0]; let nd = Infinity;
      for (const q of pairs) { const d = Math.hypot(q.wx - cwx, q.wy - cwy); if (d < nd) { nd = d; nearest = q; } }
      const best = pairs.filter((q) => apart(q, nearest) < 600).sort((a, b) => a.gap - b.gap)[0];
      const t = (wantN - best.lo.num) / (best.up.num - best.lo.num);
      const est = { wx: best.lo.wx + t * (best.up.wx - best.lo.wx), wy: best.lo.wy + t * (best.up.wy - best.lo.wy) };
      const e = { kind: 'address', name, number, between: [best.lo.n.toUpperCase(), best.up.n.toUpperCase()], order: 0, ...spot(est) }; e.groupFar = e.far;
      // Beside exact matches an estimate is listed only for the place that was asked for: it lies in the ZIP code typed, or carries
      // the name of the town typed and is nearer the middle of it than every exact match. It must also be in a ZIP code area none
      // of the exact matches is in, with close numbers on both sides. Anywhere else an estimate next to an exact match is a guess too many.
      const ez = e.z ? e.z.zip : null; const etown = e.z && e.z.place ? fold(e.z.place.split(',')[0]) : null;
      const askedFor = (zipWanted && ez === zipWanted) || (townWanted && etown === fold(townWanted) && out.every((o) => e.far < o.groupFar));
      if (!out.length || (best.gap <= 50 && ez && !places.some((q) => q.key === ez) && askedFor)) out.push(e);
    }
    if (out.length) return out.sort((a, b) => (b.inZip - a.inZip) || (a.groupFar - b.groupFar) || (a.order - b.order)).slice(0, 4);
    const near = cand.sort((a, b) => Math.abs(a.num - wantN) - Math.abs(b.num - wantN) || a.d - b.d)[0];
    if (near) return [{ kind: 'street', name: group.name, lat: +latOf(near.wy).toFixed(6), lon: +lonOf(near.wx).toFixed(6), near: near.n.toUpperCase(), number: null }];
    return [];
  }

  // What is at this spot: the nearest street, the nearest house number when one is close, and the town.
  reverse(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (!this.files.length) { const z = this.zipAt(lat, lon); return z && z.exact ? { street: null, number: null, place: z.place || null, zip: z.zip, zipExact: true } : null; }
    const wx = wxOf(lon); const wy = wyOf(lat); const m = mpu(wy); const s = TILE * 2;
    const tx = Math.floor(wx / s); const ty = Math.floor(wy / s);
    let street = null; let sd = Infinity;
    for (let x = tx - 1; x <= tx + 1; x++) for (let y = ty - 1; y <= ty + 1; y++) {
      if (Math.abs((x + 0.5) * s - wx) > s * 0.5 + 400 / m || Math.abs((y + 0.5) * s - wy) > s * 0.5 + 400 / m) continue;
      this.streetLines(x, y, ''); // reads the tile's streets into the short-term store
      const all = this.tileData.get('r' + x + '/' + y) || new Map();
      for (const [name, lines] of all) for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) {
        const dx = l[i + 2] - l[i]; const dy = l[i + 3] - l[i + 1]; const L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, ((wx - l[i]) * dx + (wy - l[i + 1]) * dy) / L2)) : 0;
        const d = Math.hypot(l[i] + t * dx - wx, l[i + 1] + t * dy - wy); if (d < sd) { sd = d; street = name; }
      }
    }
    const z = this.zipAt(lat, lon);
    const out = { street: street && sd * m < 250 ? street : null, number: null, place: z ? z.place : null, zip: z ? z.zip : null, zipExact: !!(z && z.exact) };
    if (out.street) {
      let nd = Infinity;
      for (let x = Math.floor(wx / TILE) - 1; x <= Math.floor(wx / TILE) + 1; x++) for (let y = Math.floor(wy / TILE) - 1; y <= Math.floor(wy / TILE) + 1; y++) {
        if (Math.abs((x + 0.5) * TILE - wx) > TILE * 0.5 + 40 / m || Math.abs((y + 0.5) * TILE - wy) > TILE * 0.5 + 40 / m) continue;
        for (const [n, ax, ay] of this.numbers(x, y)) { const d = Math.hypot(ax - wx, ay - wy) * m; if (d < nd) { nd = d; if (d < 28) out.number = n.toUpperCase(); } }
      }
    }
    return out;
  }

  // Read a little more of the area still waiting. Returns true while there is more to do.
  // Background work for ms milliseconds: first the tiles a search is waiting for, then the rest of the index.
  // Returns true while there is more to do.
  pump(ms = 40) {
    this.stalled = false;
    const job = this.region;
    if (job && job.next < job.tiles.length) {
      const started = Date.now(); this.index.begin();
      try { while (job.next < job.tiles.length && Date.now() - started < ms) { const t = job.tiles[job.next++]; this.indexTile(t[1], t[2]); } }
      finally { this.index.commit(); }
      if (job.next >= job.tiles.length) this.region = null;
      return true;
    }
    this.region = null;
    return this.indexStep(ms);
  }
}

module.exports = { AddressSearch, tokensOf };

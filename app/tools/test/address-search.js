// Street address search, tested on a small made-up street plan laid over Albany, New York and the towns north of it.
// The streets and house numbers here are invented for the test. Only the town names and ZIP code areas are real,
// and they come from the files that ship with the app. Run: node tools/test/address-search.js
// It is also run inside the app by tools/dev/ci-smoke.js.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { AddressSearch, tokensOf } = require(path.join(__dirname, '../../main/address.js'));

const WORLD = 134217728; const TILE = 4096;
const wxOf = (lon) => ((lon + 180) / 360) * WORLD;
const wyOf = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD; };

// The made-up plan. Each street is a straight line between two spots: [name, [lat, lon], [lat, lon]].
// Broadway and 2nd Avenue run on through several towns, and their house numbers start again in each one.
const STREETS = [
  ['Broadway', [42.6440, -73.7552], [42.7300, -73.6980]],
  ['New Broadway', [42.6500, -73.7514], [42.6512, -73.7470]], // leaves Broadway at an angle, so a doorway near the corner is within reach of both
  ['2nd Avenue', [42.7150, -73.7045], [42.7900, -73.6965]],
  ['State Street', [42.6495, -73.7500], [42.6540, -73.7620]],
  ['State Street', [42.7280, -73.6940], [42.7300, -73.6860]],
  ['Hudson Avenue', [42.6490, -73.7560], [42.6560, -73.7740]],
  ['Elm Court', [42.6600, -73.7800], [42.6610, -73.7780]],
  ['Main Street', [42.7060, -73.6990], [42.7100, -73.6950]],
];
// House numbers: [street, which of its lines, number, how far along the line (0 to 1), how far off the line in degrees (about 9 m unless given)].
const NUMBERS = [
  ['Broadway', 0, '598', 0.096], ['Broadway', 0, '600', 0.098], ['Broadway', 0, '575', 0.088], ['Broadway', 0, '625', 0.108], // downtown Albany
  ['Broadway', 0, '600', 0.722], ['Broadway', 0, '601', 0.724], ['Broadway', 0, '575', 0.700], // the next town north
  ['Broadway', 0, '590', 0.760],
  ['2nd Avenue', 0, '50', 0.094], ['2nd Avenue', 0, '50', 0.930], // two towns, the same number
  ['State Street', 0, '100', 0.10], ['State Street', 1, '100', 0.50],
  ['Hudson Avenue', 0, '300', 0.48],
  ['Elm Court', 0, '12', 0.50],
  ['Main Street', 0, '1', 0.10],
  ['New Broadway', 0, '700', 0.2],
  ['State Street', 1, '100', 0.05, 0.0005], // the same number about 55 m off the street, like a house on a side street close by
];

// A search engine that reads the made-up plan instead of map tiles. Everything else is the app's own code,
// the street index included (kept in memory here).
function plan() {
  const byTile = new Map(); const points = new Map(); const s = TILE * 2;
  STREETS.forEach(([name, a, b], i) => {
    const steps = 80; const line = [];
    for (let k = 0; k <= steps; k++) {
      const lat = a[0] + ((b[0] - a[0]) * k) / steps; const lon = a[1] + ((b[1] - a[1]) * k) / steps; const wx = wxOf(lon); const wy = wyOf(lat);
      line.push(wx, wy);
      const key = Math.floor(wx / s) * 65536 + Math.floor(wy / s);
      let rows = byTile.get(key); if (!rows) byTile.set(key, rows = new Map());
      if (!rows.has(name + '#' + i)) rows.set(name + '#' + i, { name, lon: +lon.toFixed(5), lat: +lat.toFixed(5), line });
    }
  });
  for (const [name, which, n, t, off] of NUMBERS) {
    const [, a, b] = STREETS.filter((st) => st[0] === name)[which];
    const lat = a[0] + (b[0] - a[0]) * t + (off || 0.00008); const lon = a[1] + (b[1] - a[1]) * t; const wx = wxOf(lon); const wy = wyOf(lat); // about 9 m off the line, like a doorway
    const key = Math.floor(wx / TILE) * 65536 + Math.floor(wy / TILE);
    let rows = points.get(key); if (!rows) points.set(key, rows = []);
    rows.push([n, wx, wy]);
  }
  return { byTile, points };
}
class Planned extends AddressSearch {
  constructor(opts, { covered = true } = {}) {
    const made = plan(); const tiles = [...made.byTile.keys()].map((k) => [Math.floor(k / 65536), k % 65536]);
    // a made-up map of the Albany area, which can list its tiles the way a real map file does
    const file = { sig: 'plan', header: { maxZoom: 15, minLon: -74.0, minLat: 42.5, maxLon: -73.5, maxLat: 42.9 }, tile: () => null, close() {}, count: () => tiles.length, * walk(z, from = 0) { for (const [i, t] of tiles.entries()) if (i + 1 >= from) yield [t[0], t[1], i + 1, 1]; } };
    super({ ...opts, files: [file] });
    this.isCovered = covered; this.byTile = made.byTile; this.points = made.points;
  }
  // the made-up map covers the Albany area only
  raw(z, x, y) { const n = 2 ** z; const lon = ((x + 0.5) / n) * 360 - 180; const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI; return lat > 42.5 && lat < 42.9 && lon > -74.0 && lon < -73.5 ? Buffer.alloc(1) : null; }
  covered(lat, lon) { return this.isCovered && super.covered(lat, lon); }
  tileRows(x, y) { const rows = this.byTile.get(x * 65536 + y); return rows ? [...rows.values()].map(({ name, lon, lat }) => [name, lon, lat]) : []; }
  streetLines(x, y, name) { const rows = this.byTile.get(x * 65536 + y); return rows ? [...rows.values()].filter((r) => r.name === name).map((r) => r.line) : []; }
  numbers(x, y) { return this.points.get(x * 65536 + y) || []; }
}

// Returns [{ name, ok, extra }]. assets: the app's assets folder.
function run(assets = path.join(__dirname, '../../assets')) {
  const out = []; const check = (name, ok, extra = '') => out.push({ name: 'address search: ' + name, ok: !!ok, extra: String(extra) });
  const zipFile = path.join(assets, 'zip-areas.bin');
  const opts = { baseDb: path.join(assets, 'search-base.db'), zipAreas: fs.existsSync(zipFile) ? zipFile : null };
  const eng = new Planned(opts); const bare = new Planned(opts, { covered: false }); const fresh = new Planned(opts);
  while (eng.indexStep(50)); // the street index, built in full as it is in the app after a while
  while (bare.indexStep(50));
  const ALBANY = { lat: 42.6526, lon: -73.7562 }; const NORTH = { lat: 42.7060, lon: -73.7132 }; const TROY = { lat: 42.7284, lon: -73.6918 }; const COLORADO = { lat: 39.0, lon: -105.5 };
  const ask = (text, at, e = eng) => { let r; for (let i = 0; i < 50; i++) { r = e.query(text, { ...at, budget: 2000 }); if (!r.more) break; e.pump(200); } return r.results; };
  const line = (rows) => rows.map((r) => `${r.name} @ ${r.lat.toFixed(3)},${r.lon.toFixed(3)} ${r.zip || ''} ${r.admin}`).join(' ; ');
  const near = (r, lat) => !!r && Math.abs(r.lat - lat) < 0.004;
  try {
    // 1. a street word typed in full at the end is not taken for the small town of the same name
    let r = ask('300 Hudson Avenue', ALBANY); check('"300 Hudson Avenue" with no town finds it', r[0] && r[0].name === '300 Hudson Avenue' && r[0].kind === 'address', line(r));
    r = ask('100 State Street', TROY); check('"100 State Street" with the map on Troy finds the one in Troy first', near(r[0], 42.729) && r[0].name === '100 State Street', line(r));
    r = ask('100 State Street', ALBANY); check('"100 State Street" with the map on Albany finds the one in Albany first', near(r[0], 42.650), line(r));
    r = ask('12 Elm Ct', ALBANY); check('"12 Elm Ct" is a court, not Connecticut', r[0] && r[0].name === '12 Elm Court', line(r));
    r = ask('300 hudson ave', ALBANY); check('the short form "300 hudson ave" still works', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    let p = eng.parse('100 Main Street Ridge', ALBANY); check('a street word that is also a town is tried as a street first, then as the town', !p.hint && p.alts && p.alts[0] && p.alts[0].hint && p.alts[0].hint.town === 'Ridge', JSON.stringify({ hint: p.hint, alt: p.alts && p.alts[0] && p.alts[0].hint && p.alts[0].hint.town }));
    p = eng.parse('100 State Street Troy', ALBANY); check('a town typed last with no comma is still read as the town', p.hint && p.hint.town === 'Troy' && p.number === '100', JSON.stringify(p.hint));
    // 2. the town or ZIP code typed chooses between the same number in different towns
    r = ask('600 Broadway', ALBANY); check('"600 Broadway" with the map on Albany gives the downtown one first', near(r[0], 42.652), line(r));
    r = ask('600 Broadway', NORTH); check('the same search with the map farther north gives the northern one first', near(r[0], 42.706), line(r));
    check('both are listed, each on its own line', r.filter((x) => x.name === '600 Broadway').length === 2, line(r));
    r = ask('600 Broadway, Albany', COLORADO); check('"600 Broadway, Albany" gives the one nearest the middle of Albany first', near(r[0], 42.652), line(r));
    r = ask('50 2nd Avenue, Watervliet', ALBANY); check('"50 2nd Avenue, Watervliet" gives the one in Watervliet, not the look-alike two towns north', near(r[0], 42.722) && r.length >= 2 && near(r[1], 42.785), line(r));
    check('the look-alike says how far it is from the town that was typed', r[1] && r[1].away && r[1].away.town === 'Watervliet' && r[1].away.m > 3000 && !r[0].away, JSON.stringify(r.map((x) => x.away || null)));
    r = ask('1 Main Street, Albany', ALBANY); check('a street that is only in another town is still found, with how far it is from the town typed', r[0] && r[0].name === '1 Main Street' && r[0].away && r[0].away.town === 'Albany' && r[0].away.m > 3000, line(r) + ' ' + JSON.stringify(r[0] && r[0].away));
    if (eng.areas) {
      r = ask('600 Broadway 12207', NORTH); check('a typed ZIP code wins: "600 Broadway 12207" gives the one in 12207 first', r[0] && r[0].zip === '12207' && !/Outside/.test(r[0].admin), line(r));
      check('the one outside that ZIP code says so', r[1] && r[1].zip !== '12207' && / Outside the 12207 area\.$/.test(r[1].admin), line(r));
      r = ask('600 Broadway, Albany, NY 12204', ALBANY); check('with a town and a ZIP code typed, the ZIP code decides', r[0] && r[0].zip === '12204' && near(r[0], 42.706), line(r));
      r = ask('601 Broadway 12207', ALBANY); check('a number not on the map is estimated inside the typed ZIP code, ahead of an exact one outside it', r[0] && r[0].zip === '12207' && /^Albany, NY 12207\. Estimated between 575 and 625\.$/.test(r[0].admin) && r[1] && / Outside the 12207 area\.$/.test(r[1].admin), line(r));
      r = ask('50 2nd Avenue 12189', ALBANY); check('"50 2nd Avenue 12189" gives the one in 12189', r[0] && r[0].zip === '12189', line(r));
    }
    r = ask('700 Broadway', ALBANY); check('a doorway within reach of two streets is listed once, under the street it is closest to', r.filter((x) => x.kind === 'address').length === 1 && r[0].name === '700 New Broadway', line(r));
    r = ask('598 Broadway, Albany', ALBANY); check('an exact number is not replaced by an estimate', r[0] && r[0].name === '598 Broadway' && !/Estimated/.test(r[0].admin) && near(r[0], 42.652), line(r));
    r = ask('99999 Broadway, Albany', ALBANY); check('a number that is nowhere on the street gives the street, with a note', r[0] && r[0].kind === 'street' && r[0].name === 'Broadway' && /No house numbers/.test(r[0].admin), line(r));
    r = ask('Hudson Avenue', ALBANY); check('a street with no number gives the street', r[0] && r[0].kind === 'street' && r[0].name === 'Hudson Avenue', line(r));
    // the map does not say which street a number belongs to: within one ZIP code area the one closest to the street comes first
    r = ask('100 State Street, Troy', TROY); const troy = r.filter((x) => x.name === '100 State Street' && x.zip === r[0].zip);
    check('the same number twice in one ZIP code area: the one on the street first, the one off it second', troy.length === 2 && Math.abs(troy[0].lon + 73.690) < 0.001 && Math.abs(troy[1].lon + 73.6936) < 0.001, line(r));
    // an estimate is added beside an exact match only for the place that was asked for
    r = ask('601 Broadway', ALBANY); check('"601 Broadway" with no town or ZIP code gives the exact one and no estimate', r[0] && r[0].name === '601 Broadway' && !r.some((x) => /Estimated/.test(x.admin)), line(r));
    // a town typed that the street is not in: the nearest match around that town is given, with how far it is from it
    r = ask('300 Hudson Avenue, Saratoga Springs', ALBANY); check('a town typed that the street is not in: the nearest one around it is given, with how far', r[0] && r[0].name === '300 Hudson Avenue' && r[0].away && r[0].away.town === 'Saratoga Springs' && r[0].away.m > 30000, line(r) + ' ' + JSON.stringify(r[0] && r[0].away));
    r = ask('300 Hudson Avenue, Saratoga Springs', COLORADO); check('the same wherever the map is looking', r[0] && r[0].name === '300 Hudson Avenue' && r[0].away && r[0].away.town === 'Saratoga Springs', line(r));
    // the index knows every street in the downloaded maps: where the map is looking decides the order, not what is found
    const NORTH20 = { lat: 42.86, lon: -73.76 }; // about 14 miles north of the address
    check('the street index is complete and says so', eng.complete === true && eng.progress() === null && eng.query('300 Hudson Avenue', ALBANY).indexing === null);
    r = ask('300 Hudson Avenue', NORTH20); check('with the map 14 miles away and zoomed in, the address is still found', r[0] && r[0].name === '300 Hudson Avenue' && r[0].kind === 'address', line(r));
    r = ask('300 Hud', NORTH20); check('the same with the street only partly typed', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('300 Hudson Avenue', COLORADO); check('with the map on the other side of the country, the address is still found', r[0] && r[0].name === '300 Hudson Avenue' && r[0].kind === 'address', line(r));
    r = ask('50 2nd Avenue', COLORADO); check('from there, the same address in two towns gives both', r.filter((x) => x.name === '50 2nd Avenue' && x.kind === 'address').length === 2, line(r));
    r = ask('100 State Street', { lat: 42.9, lon: -73.6 }); check('nearest first: from north-east of Troy, the one in Troy comes before the one in Albany', near(r[0], 42.729) && near(r.filter((x) => x.name === '100 State Street').pop(), 42.650), line(r));
    // a state typed keeps the search inside it
    r = ask('300 Hudson Avenue, NY', COLORADO); check('"300 Hudson Avenue, NY" finds it in New York', r[0] && r[0].name === '300 Hudson Avenue' && r[0].zip === '12210', line(r));
    r = ask('300 Hudson Avenue, New York', COLORADO); check('"New York" after a street means the city first, then the state', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('300 Hudson Avenue, California', ALBANY); check('"300 Hudson Avenue, California" does not give the one in New York', r.length === 0, line(r));
    // the kind of street typed is wrong: the street is still found
    r = ask('300 Hudson Street', ALBANY); check('"300 Hudson Street" finds 300 Hudson Avenue when there is no Hudson Street', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('100 State Avenue, Troy', ALBANY); check('"100 State Avenue, Troy" finds 100 State Street in Troy', near(r[0], 42.729) && r[0].name === '100 State Street', line(r));
    // while the index is still being built: the part of the map on screen is read first, and the answer says the index is not ready
    let q = fresh.query('300 Hudson Avenue', { ...NORTH20, span: 9000, budget: 2000 }); for (let i = 0; i < 50 && q.more; i++) { fresh.region && fresh.pump(200); q = fresh.query('300 Hudson Avenue', { ...NORTH20, span: 9000, budget: 2000 }); }
    check('index not built yet, zoomed in 14 miles away: not found yet, and the answer says the maps are still being read', q.results.length === 0 && q.indexing && q.indexing.total > 0 && q.indexing.done < q.indexing.total, JSON.stringify(q.indexing) + ' ' + line(q.results));
    q = fresh.query('300 Hudson Avenue', { ...NORTH20, span: 45000, budget: 2000 }); for (let i = 0; i < 50 && q.more; i++) q = fresh.query('300 Hudson Avenue', { ...NORTH20, span: 45000, budget: 2000 });
    check('index not built yet, zoomed out so the address is on screen: found at once', q.results[0] && q.results[0].name === '300 Hudson Avenue', line(q.results));
    let steps = 0; while (fresh.pump(20) && steps++ < 5000);
    q = fresh.query('50 2nd Avenue', { ...COLORADO, span: 9000 });
    check('once the index has been built in the background, everything is found from anywhere', fresh.complete && q.indexing === null && q.results.filter((x) => x.name === '50 2nd Avenue').length === 2, line(q.results));
    // 3. a town name shared with a bigger town elsewhere
    r = ask('100 State Street, Troy', ALBANY); check('"100 State Street, Troy" near Troy, New York means that Troy', near(r[0], 42.729), line(r));
    r = ask('100 State Street, Troy', COLORADO); check('from far away it means the Troy inside a downloaded map', near(r[0], 42.729), line(r));
    p = bare.parse('100 State Street, Troy', COLORADO); check('with no map of any Troy it means the largest Troy', p.hint && p.hint.town === 'Troy' && p.hint.lon > -90 && p.hint.lon < -80, JSON.stringify(p.hint));
    p = eng.parse('100 State Street, Troy, MI', ALBANY); check('a typed state still decides', p.hint && p.hint.lon > -90 && p.hint.lon < -80, JSON.stringify(p.hint));
    p = eng.parse('100 State Street, Albany', ALBANY); check('Albany near Albany, New York means that Albany', p.hint && Math.abs(p.hint.lat - 42.65) < 0.1, JSON.stringify(p.hint));
    // 4. text that is still being typed, and an apartment after the street
    r = ask('300 Hudson Aven', ALBANY); check('the kind of street half typed ("300 Hudson Aven") still finds the address', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('100 State Stree', ALBANY); check('"100 State Stree" finds State Street', near(r[0], 42.650) && r[0].name === '100 State Street', line(r));
    r = ask('300 Hudson Avenue 1220', ALBANY); check('a ZIP code half typed after the street does not empty the list', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('300 Hudson Avenue Alb', ALBANY); check('a town half typed after the street does not empty the list', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('300 Hudson Avenue Apt 4', ALBANY); check('"300 Hudson Avenue Apt 4": the apartment is left out and the address is found', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    r = ask('300 Hudson Avenue #4', ALBANY); check('"300 Hudson Avenue #4" is found the same way', r[0] && r[0].name === '300 Hudson Avenue', line(r));
    p = eng.parse('300 Hudson Avenue 12210', ALBANY); check('a ZIP code typed with no comma leaves the kind of street with the street', p.hint && p.hint.zip === '12210' && p.streetTokens.join(' ') === 'hudson ave', JSON.stringify({ hint: p.hint && p.hint.zip, street: p.streetTokens }));
    // 5. a word that is in a great many street names: the names are picked by the other typed words as well
    eng.commonOver = 0; // as if thousands of names held each word
    r = ask('100 State Street', COLORADO); check('a street with a very common word is still found from far away', r.some((x) => x.name === '100 State Street'), line(r));
    r = ask('100 State', COLORADO); check('with nothing else typed to pick by, that search goes by what is near, as before', r.length === 0, line(r));
    eng.commonOver = null;
    // 6. what was not read is never counted as read
    const later = new Planned(opts); let on = false; const rawOf = later.raw.bind(later);
    later.raw = (z, x, y) => (on ? rawOf(z, x, y) : null); // at first no map holds these tiles
    later.query('100 State Street', { ...ALBANY, budget: 500 }); on = true; // a search looks around Albany and finds no map there; then the map is there
    while (later.indexStep(50));
    r = ask('100 State Street', ALBANY, later); check('a place searched before its map was there is still read once the map is', later.complete && near(r[0], 42.650), line(r));
    const shaky = new Planned(opts); let fails = 3; const rawOk = shaky.raw.bind(shaky);
    shaky.raw = (z, x, y) => { if (fails > 0) { fails--; shaky.readFailed = true; return null; } shaky.readFailed = false; return rawOk(z, x, y); };
    let waits = 0; for (let i = 0; i < 400 && shaky.indexStep(20); i++) if (shaky.stalled) waits++;
    const full = eng.index.db.prepare('SELECT COUNT(*) AS c FROM at').get().c; const got = shaky.index.db.prepare('SELECT COUNT(*) AS c FROM at').get().c;
    check('a map that cannot be read for a moment is waited for, and nothing is left out', shaky.complete && waits === 3 && got === full, `waits ${waits}, rows ${got} of ${full}`);
    later.close(); shaky.close();
  } catch (e) { check('the test ran to the end', false, e.stack || e); }
  eng.close(); bare.close(); fresh.close();
  return out;
}

module.exports = { run };
if (require.main === module) {
  const res = run(); let bad = 0;
  for (const r of res) { if (!r.ok) bad++; console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '  [' + r.extra + ']')); }
  console.log(bad ? `FAILED: ${bad} of ${res.length}` : `PASS: address search, ${res.length} checks`);
  process.exit(bad ? 1 : 0);
}

// Test for the ZIP code areas: reading the Census download format, the lookups, and the download itself.
//   node tools/test/zip-areas.js          made-up shapes served from this computer
//   node tools/test/zip-areas.js --real   also fetches the real Census Bureau file (needs the internet)
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { build, ZipAreas } = require('../../main/zipareas');
const { ZipPack } = require('../../main/zippack');

let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : '')); };

// ---- a small shapefile, written the way the Census files are ----
function polygonRecord(rings) {
  const pts = rings.flat(); const parts = []; let n = 0; for (const r of rings) { parts.push(n); n += r.length; }
  const b = Buffer.alloc(44 + parts.length * 4 + pts.length * 16);
  b.writeInt32LE(5, 0);
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  b.writeDoubleLE(Math.min(...xs), 4); b.writeDoubleLE(Math.min(...ys), 12); b.writeDoubleLE(Math.max(...xs), 20); b.writeDoubleLE(Math.max(...ys), 28);
  b.writeInt32LE(parts.length, 36); b.writeInt32LE(pts.length, 40);
  parts.forEach((p, i) => b.writeInt32LE(p, 44 + i * 4));
  pts.forEach((p, i) => { b.writeDoubleLE(p[0], 44 + parts.length * 4 + i * 16); b.writeDoubleLE(p[1], 44 + parts.length * 4 + i * 16 + 8); });
  return b;
}
function shapefile(shapes) {
  const recs = shapes.map((s, i) => { const c = s.rings ? polygonRecord(s.rings) : (() => { const z = Buffer.alloc(4); z.writeInt32LE(0, 0); return z; })(); const h = Buffer.alloc(8); h.writeInt32BE(i + 1, 0); h.writeInt32BE(c.length / 2, 4); return Buffer.concat([h, c]); });
  const head = Buffer.alloc(100); head.writeInt32BE(9994, 0); head.writeInt32LE(1000, 28); head.writeInt32LE(5, 32);
  const shp = Buffer.concat([head, ...recs]); shp.writeInt32BE(shp.length / 2, 24);
  // the table: two columns, like the real file (the code column is not the first one)
  const fields = [['AFFGEOID20', 14], ['ZCTA5CE20', 5]]; const recLen = 1 + fields.reduce((a, f) => a + f[1], 0); const headLen = 32 + fields.length * 32 + 1;
  const dbf = Buffer.alloc(headLen + shapes.length * recLen, 0x20); dbf[0] = 3; dbf.writeUInt32LE(shapes.length, 4); dbf.writeUInt16LE(headLen, 8); dbf.writeUInt16LE(recLen, 10);
  dbf.fill(0, 12, headLen);
  fields.forEach((f, i) => { const p = 32 + i * 32; dbf.write(f[0], p, 'latin1'); dbf[p + 11] = 0x43; dbf[p + 16] = f[1]; });
  dbf[headLen - 1] = 0x0d;
  shapes.forEach((s, i) => { const at = headLen + i * recLen; dbf.write(('860Z200US' + s.code).padEnd(14), at + 1, 'latin1'); dbf.write(s.code, at + 15, 'latin1'); });
  return { shp, dbf };
}
function zipOf(files) {
  const locals = []; const central = []; let off = 0;
  for (const [name, data, store] of files) {
    const comp = store ? data : zlib.deflateRawSync(data); const n = Buffer.from(name);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(store ? 0 : 8, 8); l.writeUInt32LE(comp.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(store ? 0 : 8, 10); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, comp); central.push(c, n); off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const sq = (x0, y0, x1, y1, hole) => (hole ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]] : [[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'om-zip-'));
  const { shp, dbf } = shapefile([
    { code: '11111', rings: [sq(-100, 40, -98, 42), sq(-99.5, 40.5, -98.5, 41.5, true)] }, // a square with a hole
    { code: '22222', rings: [sq(-99.5, 40.5, -98.5, 41.5)] }, // the area that sits in that hole
    { code: null }, // an empty shape, as some files have
    { code: '03301', rings: [sq(-72, 43, -71.8, 43.2), sq(-71.5, 43, -71.3, 43.2)] }, // two separate pieces, and a leading zero
  ].map((s) => ({ ...s, code: s.code || '00000' })));
  const zipBuf = zipOf([['cb_test_zcta520_500k.shp', shp], ['cb_test_zcta520_500k.dbf', dbf], ['cb_test_zcta520_500k.prj', Buffer.from('x'), true]]);
  const zipFile = path.join(dir, 'test.zip'); fs.writeFileSync(zipFile, zipBuf);
  const out = path.join(dir, 'areas.bin');
  const info = build(zipFile, out);
  check('builds the lookup file from a zipped shapefile', info.records === 3 && info.rings === 5, JSON.stringify(info));
  const a = new ZipAreas(out);
  check('a spot inside an area', a.find(40.2, -99.8) === '11111');
  check('a spot in a hole belongs to the area that fills the hole', a.find(41, -99) === '22222');
  check('an area in two pieces answers for both', a.find(43.1, -71.9) === '03301' && a.find(43.1, -71.4) === '03301');
  check('between the two pieces is no area', a.find(43.1, -71.65) === null);
  check('far away is no area', a.find(10, 10) === null && a.find(NaN, 5) === null);
  let t = process.hrtime.bigint(); for (let i = 0; i < 20000; i++) a.find(40 + (i % 200) / 100, -100 + (i % 173) / 86); const per = Number(process.hrtime.bigint() - t) / 20000 / 1000;
  check('lookups are quick', per < 200, per.toFixed(1) + ' microseconds each');
  a.close(); check('closed file answers nothing', a.find(40.2, -99.8) === null);
  let bad = false; try { build(path.join(dir, 'areas.bin'), path.join(dir, 'x.bin')); } catch { bad = true; } check('a file that is not a zip is refused', bad);

  // ---- the download, from a server on this computer (with a redirect, as real servers do) ----
  let slow = false;
  const server = http.createServer((req, res) => {
    if (req.url === '/moved.zip') { res.writeHead(302, { location: '/real.zip' }); return res.end(); }
    if (req.url === '/missing.zip') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-length': zipBuf.length });
    if (!slow) return res.end(zipBuf);
    res.write(zipBuf.subarray(0, 200)); // then hangs, so the test can cancel
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const maps = path.join(dir, 'maps'); fs.mkdirSync(maps);
  const events = []; let released = 0; let reloaded = 0;
  const pack = new ZipPack({ mapsDir: maps, onEvent: (c, p) => events.push(p.status), release: async () => { released++; }, reload: () => { reloaded++; } });
  const wait = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  check('nothing installed at first', !pack.info().installed);
  pack.download({ sourceUrl: base + '/missing.zip' });
  await wait(() => pack.info().status === 'error');
  check('a missing file is reported, nothing is installed', pack.info().status === 'error' && /404/.test(pack.info().error) && !pack.info().installed, pack.info().error);
  pack.cancel(); check('the error can be cleared', pack.info().status === 'idle');
  slow = true; pack.download({ sourceUrl: base + '/real.zip' });
  await wait(() => pack.info().doneBytes > 0); pack.cancel(); await wait(() => pack.info().status === 'idle');
  check('a download can be cancelled and leaves nothing behind', pack.info().status === 'idle' && fs.readdirSync(maps).length === 0, fs.readdirSync(maps).join());
  slow = false; pack.download({ sourceUrl: base + '/moved.zip' });
  await wait(() => pack.info().installed && pack.info().status === 'idle');
  const got = pack.info();
  check('downloads, follows the redirect, builds and installs', got.installed && got.records === 3 && !!got.created, JSON.stringify(got));
  check('only the lookup file and its note are kept', fs.readdirSync(maps).sort().join() === 'zip-areas.bin,zip-areas.json', fs.readdirSync(maps).join());
  check('the address search is told to let go and reopen', released === 1 && reloaded === 1, `${released}/${reloaded}`);
  const b = new ZipAreas(pack.file); check('the installed file answers', b.find(41, -99) === '22222'); b.close();
  await pack.remove(); check('remove deletes it', !pack.info().installed && fs.readdirSync(maps).length === 0);
  server.close();

  // ---- the real file ----
  if (process.argv.includes('--real')) {
    const real = new ZipPack({ mapsDir: maps, onEvent: () => {} });
    const t0 = Date.now(); real.download();
    const ok = await wait(() => real.info().installed || real.info().status === 'error', 600000);
    const r = real.info();
    console.log('real download:', JSON.stringify({ ok, seconds: Math.round((Date.now() - t0) / 1000), status: r.status, error: r.error, records: r.records, MB: r.bytes ? +(r.bytes / 1e6).toFixed(1) : null, downloadedMB: +(r.doneBytes / 1e6).toFixed(1) }));
    if (r.installed) {
      const z = new ZipAreas(real.file);
      const spots = { 'Beverly Hills city hall': [34.0731, -118.4004, '90210'], 'Albany, NY capitol area': [42.6526, -73.7562, null], 'Denver capitol area': [39.7392, -104.9849, null], 'middle of Lake Michigan': [43.5, -87.0, 'none'] };
      for (const [name, [lat, lon, want]] of Object.entries(spots)) { const code = z.find(lat, lon); console.log(`  ${name}: ${code}`); if (want) check(`real data: ${name}`, want === 'none' ? code === null : code === want, String(code)); else check(`real data: ${name} has a ZIP code`, /^\d{5}$/.test(code || ''), String(code)); }
      check('real data: about 33,000 areas', r.records > 30000 && r.records < 36000, String(r.records));
      const t1 = process.hrtime.bigint(); for (let i = 0; i < 2000; i++) z.find(30 + (i % 180) / 10, -120 + (i % 400) / 10); console.log('  lookup time:', (Number(process.hrtime.bigint() - t1) / 2000 / 1000).toFixed(0), 'microseconds each');
      z.close();
    } else check('real data: the Census file downloads and installs', false, r.error || r.status);
  }
  console.log(failed ? `FAIL: ${failed} checks failed` : 'PASS: ZIP code areas');
  process.exit(failed ? 1 : 0);
})();

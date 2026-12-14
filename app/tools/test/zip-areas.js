// Test for the ZIP code areas: reading a zipped shapefile, the compact storage, and the lookups.
//   node tools/test/zip-areas.js           made-up shapes
//   node tools/test/zip-areas.js --asset   also checks the real file that ships with the app (assets/zip-areas.bin)
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { build, ZipAreas } = require('../../main/zipareas');

let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : '')); };

// ---- a small shapefile, laid out like the real one ----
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

  // ---- long edges and repeated points survive the compact storage ----
  const big = shapefile([
    { code: '59001', rings: [[[-112, 45], [-112, 47.5], [-112, 47.5], [-108, 47.5], [-108, 45], [-112, 45]]] }, // edges far longer than one stored step, and a repeated point
    { code: '59002', rings: [sq(-108, 45, -107.99999, 45.00001)] }, // about a meter across
  ]);
  const bigZip = path.join(dir, 'big.zip'); fs.writeFileSync(bigZip, zipOf([['b.shp', big.shp], ['b.dbf', big.dbf]]));
  const bigOut = path.join(dir, 'big.bin'); const bi = build(bigZip, bigOut); const bz = new ZipAreas(bigOut);
  check('a very large area keeps its shape', bz.find(46, -110) === '59001' && bz.find(47.49, -111.99) === '59001' && bz.find(47.51, -110) === null && bz.find(46, -107.9) === null, JSON.stringify(bi));
  check('long edges are stored as several short steps', bi.points > 6, String(bi.points));
  bz.close();

  // ---- the file that ships with the app ----
  const asset = path.join(__dirname, '..', '..', 'assets', 'zip-areas.bin');
  if (process.argv.includes('--asset')) {
    check('the app has its ZIP code areas file', fs.existsSync(asset));
    if (fs.existsSync(asset)) {
      const z = new ZipAreas(asset);
      const spots = { 'Beverly Hills city hall': [34.0731, -118.4004, '90210'], 'Albany, New York capitol': [42.6526, -73.7562, '12207'], 'Denver capitol': [39.7392, -104.9849, '80203'], 'middle of Lake Michigan': [43.5, -87.0, null] };
      for (const [name, [lat, lon, want]] of Object.entries(spots)) { const code = z.find(lat, lon); check(`shipped file: ${name}`, code === want, String(code)); }
      check('shipped file: about 33,000 areas', z.count > 30000 && z.count < 36000, String(z.count));
      const mb = fs.statSync(asset).size / 1e6; check('shipped file: under 30 MB', mb < 30, mb.toFixed(1) + ' MB');
      let hits = 0; const t1 = process.hrtime.bigint(); for (let i = 0; i < 4000; i++) if (z.find(30 + (i % 180) / 10, -120 + (i % 400) / 10)) hits++;
      const each = Number(process.hrtime.bigint() - t1) / 4000 / 1000; check('shipped file: lookups are quick', each < 500, `${each.toFixed(0)} microseconds each, ${hits} of 4000 spots in an area`);
      z.close();
    }
  }
  console.log(failed ? `FAIL: ${failed} checks failed` : 'PASS: ZIP code areas');
  process.exit(failed ? 1 : 0);
})();

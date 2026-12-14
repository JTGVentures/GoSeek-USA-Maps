// Downloads part of a map from a local server, stops it partway as if it failed, resumes it,
// and checks that every tile in the result matches the source. Run: node tools/test/download-resume.js <source.pmtiles>
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.OM_REQUEST_BYTES = process.env.OM_REQUEST_BYTES || '65536'; // many small requests, so the test can stop halfway
const ex = require(path.join(__dirname, '../../main/extract.js'));
const { TileFile } = require(path.join(__dirname, '../../main/tilefile.js'));

const src = process.argv[2];
const fd = fs.openSync(src, 'r'); const size = fs.fstatSync(fd).size;
let served = 0; let failAfter = Infinity;
const server = http.createServer((req, res) => {
  const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '');
  const a = +m[1]; const b = Math.min(+m[2], size - 1);
  if (++served > failAfter) { res.destroy(); return; } // the connection drops, like a network failure
  const buf = Buffer.alloc(b - a + 1); fs.readSync(fd, buf, 0, buf.length, a);
  res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': buf.length }); res.end(buf);
});
server.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${server.address().port}/x.pmtiles`;
  const out = path.join(os.tmpdir(), 'om-resume-test.pmtiles'); ex.discard(out); fs.rmSync(out, { force: true });
  // a small area for a street-level source, a whole state for the zoomed-out starter map
  const head = new TileFile(src).header; const zMax = head.maxZoom; const zMin = Math.max(head.minZoom, zMax - 5);
  // a small area in the middle of a street-level source, a larger one for the zoomed-out starter map
  const mid = [(head.minLon + head.maxLon) / 2, (head.minLat + head.maxLat) / 2];
  const box = zMax >= 12 ? [mid[0] - 0.1, mid[1] - 0.065, mid[0] + 0.1, mid[1] + 0.065] : [-114, 34, -96, 45];
  const geometry = { type: 'Polygon', coordinates: [[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]]] };
  const plan = () => ex.planExtract({ url, geometry, minZoom: zMin, maxZoom: zMax });
  let p = await plan();
  console.log(`plan: ${p.requests.length} requests, ${(p.totalBytes / 1e6).toFixed(1)} MB`);
  failAfter = served + Math.floor(p.requests.length / 2);
  let failed = false;
  try { await ex.download(p, out); } catch (e) { failed = true; }
  const partial = fs.existsSync(out + '.part') && fs.existsSync(out + '.state.json');
  console.log(`first try stopped partway: ${failed && partial}`);
  failAfter = Infinity; const before = served;
  p = await plan();
  const r = await ex.download(p, out);
  console.log(`resumed and finished: ${r.finished}; fetched ${served - before} more requests of ${p.requests.length}`);
  const a = new TileFile(src); const b = new TileFile(out); let same = 0; let diff = 0;
  for (let z = zMin; z <= zMax; z++) {
    const n = 2 ** z; const x0 = Math.floor(((box[0] + 180) / 360) * n); const x1 = Math.floor(((box[2] + 180) / 360) * n);
    const yOf = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    for (let x = x0; x <= x1; x++) for (let y = yOf(box[3]); y <= yOf(box[1]); y++) { const t1 = a.raw(z, x, y); const t2 = b.raw(z, x, y); if (t1 && t2 && t1.equals(t2)) same++; else if (t1 || t2) diff++; }
  }
  server.close();
  const ok = failed && partial && r.finished && served - before < p.requests.length && diff === 0 && same > 20;
  console.log(`tiles identical: ${same}, different or missing: ${diff}`);
  console.log(ok ? 'PASS: a stopped download resumes and the result matches the source' : 'FAIL');
  process.exit(ok ? 0 : 1);
});

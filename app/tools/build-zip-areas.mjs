// Makes assets/zip-areas.bin, the ZIP code areas that ship inside the app.
// Run once when setting up a build machine:  node tools/build-zip-areas.mjs
// It fetches one public shapefile (2020 ZIP code areas, public domain) and packs it into the app's compact format.
// Pass a path to a zip you already have to skip the download:  node tools/build-zip-areas.mjs my-file.zip
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { build, ZipAreas } = require('../main/zipareas.js');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'assets', 'zip-areas.bin');
const SOURCE = 'https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_zcta520_500k.zip';

function fetchTo(link, file, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 5) return reject(new Error('Too many redirects.'));
    https.get(link, { headers: { 'User-Agent': 'zip-areas-build' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); return fetchTo(new URL(res.headers.location, link).toString(), file, hops + 1).then(resolve, reject); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`The server answered ${res.statusCode}.`)); }
      const w = fs.createWriteStream(file); res.pipe(w); w.on('finish', () => resolve(fs.statSync(file).size)); w.on('error', reject); res.on('error', reject);
    }).on('error', reject);
  });
}

let zip = process.argv[2]; let tmp = null;
if (!zip) {
  tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zip-areas-')), 'areas.zip');
  let got = null; let err = null;
  for (let i = 0; i < 3 && got == null; i++) { try { got = await fetchTo(SOURCE, tmp); } catch (e) { err = e; await new Promise((r) => setTimeout(r, 3000)); } }
  if (got == null) { console.error('Could not fetch the ZIP code shapes: ' + err.message); process.exit(1); }
  console.log(`fetched ${(got / 1e6).toFixed(1)} MB`);
  zip = tmp;
}
const info = build(zip, out + '.part');
// a file that is far too small or answers wrongly is not shipped
const z = new ZipAreas(out + '.part');
const checks = process.argv[2] ? [] : [[34.0731, -118.4004, '90210'], [43.5, -87.0, null]];
for (const [lat, lon, want] of checks) { const got = z.find(lat, lon); if (got !== want) { z.close(); fs.rmSync(out + '.part', { force: true }); console.error(`The built file answers ${got} at ${lat}, ${lon}; expected ${want}.`); process.exit(1); } }
z.close();
if (!process.argv[2] && info.records < 30000) { fs.rmSync(out + '.part', { force: true }); console.error('The built file holds too few areas: ' + info.records); process.exit(1); }
fs.renameSync(out + '.part', out);
if (tmp) fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
console.log(`built assets/zip-areas.bin: ${info.records} areas, ${info.rings} rings, ${info.points} points, ${(info.bytes / 1e6).toFixed(1)} MB`);

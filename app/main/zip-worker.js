// Downloads the Census Bureau ZIP code areas file and turns it into the app's compact lookup file.
// Runs in a background thread. The request is a plain download of one public file: nothing about the
// user, the app or its data is sent.
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const https = require('node:https');
const http = require('node:http');
const { build } = require('./zipareas');

const { url, tmpPath, outPath } = workerData;
let current = null; let stopped = false;
const say = (m) => parentPort.postMessage(m);

function fetchTo(link, file, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 5) return reject(new Error('The server kept sending the download somewhere else.'));
    const lib = link.startsWith('http://') ? http : https;
    const req = lib.get(link, { headers: { 'User-Agent': 'GoSeekOfflineMaps (ZIP code areas download)' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); return fetchTo(new URL(res.headers.location, link).toString(), file, hops + 1).then(resolve, reject); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`The Census Bureau server answered ${res.statusCode}.`)); }
      const total = Number(res.headers['content-length']) || null; let done = 0; let last = 0;
      if (total && total > 2e9) { res.destroy(); return reject(new Error('The download is far larger than expected, so it was stopped.')); }
      const out = fs.createWriteStream(file);
      res.on('data', (c) => { done += c.length; if (done > 2e9) { res.destroy(new Error('The download is far larger than expected, so it was stopped.')); return; } const now = Date.now(); if (now - last > 250) { last = now; say({ type: 'progress', doneBytes: done, totalBytes: total }); } });
      res.on('error', (e) => { out.destroy(); reject(e); });
      out.on('error', reject);
      out.on('finish', () => { if (total && done !== total) return reject(new Error('The download was cut short. Try again.')); say({ type: 'progress', doneBytes: done, totalBytes: total || done }); resolve(done); });
      res.pipe(out);
    });
    current = req;
    req.setTimeout(45000, () => req.destroy(new Error('The Census Bureau server did not respond.')));
    req.on('error', (e) => reject(new Error(e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'No internet connection.' : e.message)));
  });
}

parentPort.on('message', (m) => { if (m.type === 'stop') { stopped = true; if (current) current.destroy(new Error('stopped')); } });

(async () => {
  try {
    const bytes = await fetchTo(url, tmpPath);
    if (stopped) throw new Error('stopped');
    say({ type: 'status', message: 'Getting the ZIP code areas ready' });
    const info = build(tmpPath, outPath);
    fs.rmSync(tmpPath, { force: true });
    say({ type: 'built', ...info, downloadBytes: bytes });
  } catch (e) {
    fs.rmSync(tmpPath, { force: true }); fs.rmSync(outPath, { force: true });
    say(stopped ? { type: 'stopped' } : { type: 'error', message: String(e && e.message ? e.message : e) });
  }
})();

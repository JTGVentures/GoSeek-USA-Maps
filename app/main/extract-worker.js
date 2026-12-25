// Runs a map download in a background thread so the window stays responsive.
'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const ex = require('./extract');

const ac = new AbortController();
let go = null;
const goSignal = new Promise((resolve) => { go = resolve; });

parentPort.on('message', (m) => {
  if (m.type === 'start') go(true);
  if (m.type === 'stop') { go(false); ac.abort(); }
});

(async () => {
  try {
    const p = await ex.planExtract({
      url: workerData.url, geometry: workerData.geometry, minZoom: workerData.minZoom, maxZoom: workerData.maxZoom,
      signal: ac.signal, onStatus: (s) => parentPort.postMessage({ type: 'status', ...s }),
    });
    parentPort.postMessage({ type: 'planned', totalBytes: p.totalBytes, tiles: p.tiles, requests: p.requests.length });
    // a download that starts by itself still stops here when the drive is too small for it
    if (workerData.autoStart && workerData.maxBytes != null && p.totalBytes > workerData.maxBytes) {
      p.remote.close();
      const gb = (n) => (n / 1e9).toFixed(1) + ' GB';
      parentPort.postMessage({ type: 'error', message: `Not enough free space. This map needs ${gb(p.totalBytes)} and the drive has ${gb(workerData.maxBytes + 2e9)} free. Pick fewer states, or move your data folder to a bigger drive in Settings, Your data.` });
      return;
    }
    const proceed = workerData.autoStart ? true : await goSignal;
    if (!proceed) { p.remote.close(); parentPort.postMessage({ type: 'stopped' }); return; }
    let last = 0;
    const r = await ex.download(p, workerData.outPath, {
      signal: ac.signal,
      onProgress: (s) => { const t = Date.now(); if (t - last > 400 || s.doneBytes === s.totalBytes) { last = t; parentPort.postMessage({ type: 'progress', ...s }); } },
    });
    parentPort.postMessage(r.finished ? { type: 'done', bytes: r.bytes } : { type: 'stopped', paused: true });
  } catch (e) {
    parentPort.postMessage(ac.signal.aborted ? { type: 'stopped', paused: true } : { type: 'error', message: e.message || String(e) });
  } finally {
    parentPort.unref(); // the work is over: nothing keeps this thread alive any longer
  }
})();

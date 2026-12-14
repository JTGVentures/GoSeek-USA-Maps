// Works out directions in a background thread so the window never freezes.
'use strict';
const { parentPort } = require('node:worker_threads');
const { TileFile } = require('./tilefile');
const { Router } = require('./router');

let files = [];
const router = new Router([]);

parentPort.on('message', (m) => {
  if (m.type === 'files') {
    for (const f of files) f.close();
    files = [];
    for (const p of m.paths) { try { const f = new TileFile(p); if (f.header.maxZoom >= 12) files.push(f); } catch { /* skip unreadable file */ } }
    // largest zoom range first so the most detailed file answers first
    files.sort((a, b) => b.header.maxZoom - a.header.maxZoom);
    router.setFiles(files);
    return;
  }
  if (m.type === 'route') {
    let result;
    try {
      if (!files.length) result = { failed: true, reason: 'no-map' };
      else result = router.route(m.points, m.mode, m.style);
    } catch (e) { result = { failed: true, reason: 'error', message: e.message }; }
    parentPort.postMessage({ id: m.id, result });
  }
});

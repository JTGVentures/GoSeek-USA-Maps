// Street address search in a background thread, so typing in the search box never stutters.
'use strict';
const { parentPort } = require('node:worker_threads');
const { TileFile } = require('./tilefile');
const { AddressSearch } = require('./address');

let files = []; let engine = null; let pumping = false;

function pump() {
  if (!engine) { pumping = false; return; }
  if (engine.pump(35)) setImmediate(pump); else pumping = false;
}

parentPort.on('message', (m) => {
  if (m.type === 'files') {
    if (engine) engine.close();
    for (const f of files) f.close();
    files = [];
    for (const p of m.paths) { try { files.push(new TileFile(p)); } catch { /* skip unreadable file */ } }
    files.sort((a, b) => b.header.maxZoom - a.header.maxZoom);
    // with no street-level map there are no streets to search, but the ZIP code of a spot still works
    try { engine = files.length || m.zipAreas ? new AddressSearch({ files, baseDb: m.baseDb, cacheFile: m.cacheFile, signature: m.signature, zipAreas: m.zipAreas }) : null; } catch { engine = null; }
    return;
  }
  if (m.type === 'reverse') {
    let result = null;
    try { result = engine ? engine.reverse(m.lat, m.lon) : null; } catch { result = null; }
    parentPort.postMessage({ id: m.id, result });
    return;
  }
  if (m.type === 'query') {
    let result;
    try { result = engine && files.length ? engine.query(m.text, { lat: m.lat, lon: m.lon, span: m.span }) : { results: [], more: false, noMap: true }; } catch (e) { result = { results: [], more: false, error: e.message }; }
    parentPort.postMessage({ id: m.id, result });
    if (result.more && !pumping) { pumping = true; setImmediate(pump); }
  }
});

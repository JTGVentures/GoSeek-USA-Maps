// Street address search in a background thread, so typing in the search box never stutters.
'use strict';
const { parentPort } = require('node:worker_threads');
const { TileFile } = require('./tilefile');
const { AddressSearch } = require('./address');

let files = []; let engine = null; let pumping = false; let told = 0;

// Background work in short steps, so a search typed meanwhile is answered between two of them: first the tiles a search
// is waiting for, then the rest of the street index. The main process is told how far the index has got.
function pump() {
  if (!engine) { pumping = false; return; }
  let more = false;
  try { more = engine.pump(35); } catch { more = false; }
  if (!more || Date.now() - told > 1500) { told = Date.now(); parentPort.postMessage({ type: 'index', progress: engine.progress() }); }
  if (more) setImmediate(pump); else pumping = false;
}
function work() { if (engine && files.length && !pumping) { pumping = true; setImmediate(pump); } }

parentPort.on('message', (m) => {
  if (m.type === 'files') {
    if (engine) engine.close();
    for (const f of files) f.close();
    files = [];
    for (const [i, p] of m.paths.entries()) { try { const f = new TileFile(p); f.sig = (m.sigs && m.sigs[i]) || p; files.push(f); } catch { /* skip unreadable file */ } }
    files.sort((a, b) => b.header.maxZoom - a.header.maxZoom);
    // with no street-level map there are no streets to search, but the ZIP code of a spot still works
    try { engine = files.length || m.zipAreas ? new AddressSearch({ files, baseDb: m.baseDb, cacheFile: m.cacheFile, zipAreas: m.zipAreas }) : null; } catch { engine = null; }
    parentPort.postMessage({ type: 'index', progress: engine && files.length ? engine.progress() : null });
    work();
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
    work();
  }
});

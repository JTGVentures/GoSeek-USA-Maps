// GoSeek Offline Maps: main process.
//
// Privacy rules enforced here:
//  1. The map window can load only files that ship with the app (om:// scheme).
//     Every other request is cancelled, and the browser engine is told that no
//     internet host exists.
//  2. The only code that opens an internet connection is the map downloader
//     (packs.js), and only after the user presses a download button.
//  3. The app never listens for incoming connections.
'use strict';
const { app, BrowserWindow, protocol, session, ipcMain, dialog, shell, nativeTheme, Menu, clipboard, powerSaveBlocker, powerMonitor } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const APP_ROOT = path.join(__dirname, '..');
const DIST = path.join(APP_ROOT, 'dist');
const ASSETS = path.join(APP_ROOT, 'assets');
const ZIP_AREAS = path.join(ASSETS, 'zip-areas.bin'); // ZIP code areas for the whole country, shipped with the app
const TESTING = !app.isPackaged && !!process.env.OM_TEST_SCRIPT;

// The installed app refuses to start with a debugging port open: another program could use one to look inside the window.
if (app.isPackaged && process.argv.some((a) => /^--(remote-debugging|inspect|js-flags)/i.test(a))) { app.exit(1); }

// Chromium may not resolve any host name, so nothing in the window can reach the internet.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('disable-features', 'OptimizationHints,MediaRouter,Translate,AutofillServerCommunication,CertificateTransparencyComponentUpdater');

protocol.registerSchemesAsPrivileged([{ scheme: 'om', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

if (!TESTING && !app.requestSingleInstanceLock()) { app.quit(); return; }

// Where the user's pins, routes, photos and downloaded maps live. The choice itself is kept
// in a small file in the app's own settings folder, so it survives updates of the app.
// The file is one line of plain text (the folder path) so the installer can write it too.
const DATA_NAME = 'GoSeek Offline Maps';
function configFile() { return path.join(app.getPath('userData'), 'datadir.txt'); }
// Written as UTF-16 with a byte-order mark, the form the Windows installer reads and writes.
function writeDataDirChoice(dir) { fs.mkdirSync(path.dirname(configFile()), { recursive: true }); fs.writeFileSync(configFile(), Buffer.from('\ufeff' + dir, 'utf16le')); }
function readDataDirChoice() {
  const b = fs.readFileSync(configFile());
  const text = b.length >= 2 && b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8');
  return text.replace(/^\uFEFF/, '').split(/\r?\n/)[0].trim();
}
function defaultDataDir() {
  let base;
  try { base = app.getPath('documents'); } catch { base = app.getPath('userData'); }
  const dir = path.join(base, DATA_NAME);
  // early test builds used "Offline Maps": keep using that folder when it is the one that exists
  const old = path.join(base, 'Offline Maps');
  if (!fs.existsSync(dir) && fs.existsSync(path.join(old, 'places.db'))) return old;
  return dir;
}
// missingDataDir: the folder that was chosen, when it cannot be reached (a drive that is not plugged in). The app then
// asks what to do before it opens, instead of starting on an empty folder without a word.
let missingDataDir = null;
function dataDir() {
  if (process.env.OFFLINE_MAPS_DATA) return process.env.OFFLINE_MAPS_DATA;
  let chosen = null;
  try { chosen = readDataDirChoice(); } catch { chosen = null; } // not set
  missingDataDir = null;
  if (chosen && path.isAbsolute(chosen)) {
    try { fs.mkdirSync(chosen, { recursive: true }); return chosen; } catch { missingDataDir = chosen; } // the drive is not there
  }
  return defaultDataDir();
}
// Returns the folder to use, or null to close the app.
function askAboutMissingDataDir() {
  for (;;) {
    const dir = dataDir();
    if (!missingDataDir) return dir;
    const answer = TESTING ? ({ again: 0, standard: 1, close: 2 }[process.env.OM_TEST_MISSING_DATA] ?? 2) : dialog.showMessageBoxSync({
      type: 'warning', title: 'GoSeek Offline Maps', message: 'Your data folder could not be found',
      detail: `${missingDataDir}\n\nYour pins, routes, photos and maps are kept in that folder. If it is on a drive that is not plugged in, plug it in and choose Try again.\n\nUse the standard folder starts with the folder in Documents instead. What you save there stays there, and the app asks again next time.`,
      buttons: ['Try again', 'Use the standard folder', 'Close'], defaultId: 0, cancelId: 2, noLink: true,
    });
    if (TESTING && answer === 0) { process.env.OM_TEST_MISSING_DATA = 'close'; if (process.env.OM_TEST_MISSING_FIX) fs.rmSync(process.env.OM_TEST_MISSING_FIX, { force: true }); continue; } // the test plugs the drive back in
    if (answer === 0) continue;
    if (answer === 1) { missingDataDir = null; return dir; }
    return null;
  }
}
const isDataName = (dir) => ['goseek offline maps', 'offline maps'].includes(path.basename(dir).toLowerCase());
function folderBytes(dir) {
  let total = 0;
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); total += e.isDirectory() ? folderBytes(f) : fs.statSync(f).size; } } catch { /* unreadable */ }
  return total;
}
// Move everything to a new folder, then restart so every part of the app opens it there.
async function moveData(target) {
  const from = store.dataDir;
  let to = path.resolve(target);
  if (!isDataName(to)) to = path.join(to, DATA_NAME);
  if (to === from) return { same: true, dir: from };
  if (to.startsWith(from + path.sep)) throw new Error('Pick a folder outside the current one.');
  const madeTo = !fs.existsSync(to);
  fs.mkdirSync(to, { recursive: true });
  const probe = path.join(to, '.write-test');
  try { fs.writeFileSync(probe, 'ok'); fs.rmSync(probe); } catch { throw new Error('This folder cannot be written to. Pick another one.'); }
  if (fs.existsSync(path.join(to, 'places.db'))) {
    // an Offline Maps folder already lives there: switch to it without copying over it
    writeDataDirChoice(to);
    return { dir: to, adopted: true, restart: true };
  }
  if (packs.job && ['planning', 'downloading'].includes(packs.job.status)) throw new Error('Wait for the map download to finish or pause it first.');
  // Is there room? Maps on the same drive are moved in place and need none; everything else is copied first.
  const mapNames = fs.existsSync(path.join(from, 'maps')) ? fs.readdirSync(path.join(from, 'maps')) : [];
  let sameDrive = false; try { sameDrive = fs.statSync(from).dev === fs.statSync(to).dev; } catch { sameDrive = false; }
  let need = folderBytes(path.join(from, 'photos')); try { need += fs.statSync(path.join(from, 'places.db')).size; } catch { /* no pins file yet */ }
  if (!sameDrive) need += folderBytes(path.join(from, 'maps'));
  let free = null; try { const st = fs.statfsSync(to); free = Number(st.bavail) * Number(st.bsize); } catch { free = null; }
  if (free != null && need + 50e6 > free) {
    if (madeTo) { try { fs.rmdirSync(to); } catch { /* something is in it */ } }
    throw new Error(`There is not enough room there: about ${formatSize(need)} is needed and ${formatSize(free)} is free. Nothing was moved.`);
  }
  try { await packs.shutdown(); } catch { /* nothing running */ }
  syncAddressFiles(true);
  if (routeWorker) routeWorker.postMessage({ type: 'files', paths: [] });
  await new Promise((r) => setTimeout(r, 500));
  for (const id of [...packs.handles.keys()]) await packs.closeHandle(id);
  // Everything is put in the new folder first and the old folder is left whole until that has worked. The pins file goes last,
  // so a move that stopped half way is never taken for a finished one. If any step fails, what was done is undone.
  const made = []; const renamed = []; const hadPhotos = fs.existsSync(path.join(to, 'photos')); const hadMaps = fs.existsSync(path.join(to, 'maps'));
  const tmpDb = path.join(to, 'places.db.moving');
  try {
    if (fs.existsSync(path.join(from, 'photos'))) fs.cpSync(path.join(from, 'photos'), path.join(to, 'photos'), { recursive: true });
    fs.mkdirSync(path.join(to, 'maps'), { recursive: true });
    for (const f of mapNames) {
      const a = path.join(from, 'maps', f); const b = path.join(to, 'maps', f);
      let moved = false;
      if (sameDrive) { try { fs.renameSync(a, b); renamed.push([a, b]); moved = true; } catch { moved = false; } }
      if (!moved) { made.push(b); fs.cpSync(a, b, { recursive: true }); }
    }
    store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    fs.rmSync(tmpDb, { force: true });
    store.db.exec(`VACUUM INTO '${tmpDb.replace(/'/g, "''")}'`);
    fs.renameSync(tmpDb, path.join(to, 'places.db'));
    try { writeDataDirChoice(to); } catch (e) { fs.rmSync(path.join(to, 'places.db'), { force: true }); throw e; }
  } catch (e) {
    for (const [a, b] of renamed.reverse()) { try { fs.renameSync(b, a); } catch { /* left where it is; the next try picks it up */ } }
    for (const f of made) { try { fs.rmSync(f, { recursive: true, force: true }); } catch { /* ignore */ } }
    try { fs.rmSync(tmpDb, { force: true }); } catch { /* ignore */ }
    if (!hadPhotos) { try { fs.rmSync(path.join(to, 'photos'), { recursive: true, force: true }); } catch { /* ignore */ } }
    if (!hadMaps) { try { fs.rmdirSync(path.join(to, 'maps')); } catch { /* not empty */ } }
    try { fs.rmdirSync(to); } catch { /* something else is in there */ }
    syncRouteFiles(); // directions and address search go on working from the old folder
    const full = e && (e.code === 'ENOSPC' || /ENOSPC|no space/i.test(String(e.message)));
    throw new Error(full ? 'There is not enough room there. Nothing was moved, and your data is where it was.' : `The move did not work, and your data is where it was. (${String(e && e.message ? e.message : e).split('\n')[0]})`);
  }
  // the street index goes along, so address search does not have to read the maps again
  try { if (!fs.existsSync(path.join(from, 'address-cache.db-wal')) && fs.existsSync(path.join(from, 'address-cache.db'))) fs.cpSync(path.join(from, 'address-cache.db'), path.join(to, 'address-cache.db')); } catch { /* it is built again */ }
  // the old copies are removed only now that the new ones are in place
  store.close();
  for (const f of ['places.db', 'places.db-wal', 'places.db-shm', 'address-cache.db', 'address-cache.db-wal', 'address-cache.db-shm']) fs.rmSync(path.join(from, f), { force: true });
  fs.rmSync(path.join(from, 'photos'), { recursive: true, force: true });
  for (const f of made) { try { fs.rmSync(path.join(from, 'maps', path.basename(f)), { recursive: true, force: true }); } catch { /* ignore */ } }
  try { fs.rmdirSync(path.join(from, 'maps')); fs.rmdirSync(from); } catch { /* something else is in there: leave it */ }
  return { dir: to, restart: true };
}
const formatSize = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.pbf': 'application/x-protobuf', '.woff2': 'font/woff2',
};

let win = null;
let store = null;
let packs = null;
let search = null;
let blockedRequests = 0;
let locationLock = null;
let routeWorker = null;
let routeSeq = 0;
const routeWaiting = new Map();

function startRouteWorker() {
  const { Worker } = require('node:worker_threads');
  routeWorker = new Worker(path.join(__dirname, 'route-worker.js'));
  routeWorker.on('message', (m) => { const done = routeWaiting.get(m.id); if (done) { routeWaiting.delete(m.id); done(m.result); } });
  routeWorker.on('error', (e) => { logError('directions', e); for (const done of routeWaiting.values()) done({ failed: true, reason: 'error', message: e.message }); routeWaiting.clear(); routeWorker = null; });
  syncRouteFiles();
}
function syncRouteFiles() {
  syncAddressFiles();
  if (!routeWorker) return;
  routeWorker.postMessage({ type: 'files', paths: packs.list().filter((p) => p.kind === 'detail').map((p) => p.file) });
}
// Address search: one question at a time; a newer question replaces one that is still waiting.
let addressWorker = null; let addressBusy = null; let addressNext = null; let addressSeq = 0;
function startAddressWorker() {
  const { Worker } = require('node:worker_threads');
  addressWorker = new Worker(path.join(__dirname, 'address-worker.js'));
  addressWorker.on('message', (m) => {
    if (m.type === 'index') { addressIndex = m.progress || null; return; } // how far the street index has got
    if (addressBusy && addressBusy.id === m.id) { addressBusy.resolve(m.result); addressBusy = null; }
    const waiting = addressOther.get(m.id); if (waiting) { addressOther.delete(m.id); waiting(m.result); }
    // the question that is waiting goes next only once the one before it has been answered, so no answer is ever left hanging
    if (!addressBusy && addressNext) { addressBusy = addressNext; addressNext = null; addressWorker.postMessage({ type: 'query', id: addressBusy.id, ...addressBusy.q }); }
  });
  addressWorker.on('error', (e) => { logError('address search', e); if (addressBusy) addressBusy.resolve({ results: [], more: false }); if (addressNext) addressNext.resolve({ results: [], more: false }); for (const done of addressOther.values()) done(null); addressOther.clear(); addressBusy = addressNext = null; addressWorker = null; addressIndex = null; });
  syncAddressFiles();
}
function syncAddressFiles(none) {
  if (!addressWorker) {
    // a street-level map has just been downloaded or added: its streets are read right away, without waiting for the first search
    try { if (!none && packs && packs.list().some((p) => p.kind === 'detail' && p.maxZoom >= 14)) startAddressWorker(); } catch { /* the first search starts it */ }
    return;
  }
  const detail = none ? [] : packs.list().filter((p) => p.kind === 'detail' && p.maxZoom >= 14);
  addressWorker.postMessage({ type: 'files', paths: detail.map((p) => p.file), zipAreas: !none && fs.existsSync(ZIP_AREAS) ? ZIP_AREAS : null, baseDb: path.join(ASSETS, 'search-base.db'), cacheFile: path.join(store.dataDir, 'address-cache.db'), sigs: detail.map((p) => `${p.id}:${p.bytes}`) });
  // until the worker says how far the index has got, it is not reported as finished
  addressIndex = detail.length ? addressIndex || { done: 0, total: 1 } : null;
}
const addressOther = new Map();
let addressIndex = null; // { done, total } while the street index is being built, null when it is ready
function addressReverse(lat, lon) {
  if (!addressWorker) startAddressWorker();
  return new Promise((resolve) => { const id = ++addressSeq; addressOther.set(id, resolve); addressWorker.postMessage({ type: 'reverse', id, lat, lon }); });
}
function addressQuery(q) {
  if (!addressWorker) startAddressWorker();
  return new Promise((resolve) => {
    const job = { id: ++addressSeq, q, resolve };
    if (!addressBusy) { addressBusy = job; addressWorker.postMessage({ type: 'query', id: job.id, ...q }); return; }
    if (addressNext) addressNext.resolve({ results: [], more: false, stale: true });
    addressNext = job;
  });
}
function computeRoute(points, mode, style) {
  if (!routeWorker) startRouteWorker();
  return new Promise((resolve) => { const id = ++routeSeq; routeWaiting.set(id, resolve); routeWorker.postMessage({ type: 'route', id, points, mode, style }); });
}

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

// Pages and pictures made by the app for printing to PDF. Held in memory only and served to the hidden print window.
const memDocs = new Map();
async function serve(request) {
  const url = new URL(request.url);
  if (url.hostname === 'mem') { const d = memDocs.get(decodeURIComponent(url.pathname).slice(1)); return d ? new Response(d.body, { status: 200, headers: { 'content-type': d.type, 'cache-control': 'no-store' } }) : new Response('Not found', { status: 404 }); }
  const roots = { app: DIST, assets: ASSETS, photo: store ? store.photoDir : null };
  const root = roots[url.hostname];
  if (!root) return new Response('Not found', { status: 404 });
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
  try {
    const body = await fs.promises.readFile(file);
    return new Response(body, { status: 200, headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': url.hostname === 'photo' ? 'no-cache' : 'max-age=3600', 'access-control-allow-origin': 'om://app' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

function lockNetwork(ses) {
  // The engine asks a public server for a spelling dictionary when it starts, even with spell check off. Host names
  // cannot be looked up, so that request never left the computer. Pointing it at the app itself means it is not even tried.
  try { ses.setSpellCheckerDictionaryDownloadURL('om://app/none/'); } catch { /* not offered on this system */ }
  ses.webRequest.onBeforeRequest((details, done) => {
    const u = details.url;
    if (u.startsWith('om://') || u.startsWith('devtools://') || u.startsWith('blob:') || u.startsWith('data:')) return done({});
    blockedRequests++;
    done({ cancel: true });
  });
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setSpellCheckerEnabled(false);
}

function createWindow() {
  const settings = store.getSettings();
  nativeTheme.themeSource = settings.theme === 'auto' ? 'system' : settings.theme === 'light' ? 'light' : 'dark';
  const b = settings.windowBounds || {};
  // The window opens where it was, unless that spot is no longer on a screen (a second monitor that was unplugged): then it opens in the middle.
  let at = {};
  try {
    const { screen } = require('electron'); const w = b.width || 1360;
    if (Number.isFinite(b.x) && Number.isFinite(b.y) && screen.getAllDisplays().some((d) => { const a = d.workArea; return b.x + w > a.x + 100 && b.x < a.x + a.width - 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 60; })) at = { x: b.x, y: b.y };
  } catch { at = {}; }
  win = new BrowserWindow({
    width: b.width || 1360, height: b.height || 860, ...at,
    minWidth: 880, minHeight: 560,
    title: 'GoSeek Offline Maps',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e23' : '#a9d3ef',
    show: false,
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, webSecurity: true },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // F12 opens the developer tools while developing. The installed app has no way to open them.
  if (!app.isPackaged) win.webContents.on('before-input-event', (_e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
  else win.webContents.on('devtools-opened', () => win.webContents.closeDevTools());
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('om://app/')) e.preventDefault(); });
  win.on('close', () => {
    try { store.setSetting('windowBounds', { ...win.getNormalBounds(), maximized: win.isMaximized() }); } catch { /* ignore */ }
  });
  win.on('closed', () => { win = null; });
  win.loadURL('om://app/index.html');
}

// The guide (GoSeek Map Guide) opens in its own window. It is a file inside the app, so it works with no internet.
let guideWin = null;
function openGuide() {
  if (guideWin && !guideWin.isDestroyed()) { guideWin.focus(); return; }
  guideWin = new BrowserWindow({ width: 1040, height: 820, minWidth: 520, minHeight: 400, title: 'GoSeek Map Guide', backgroundColor: '#12151b', icon: path.join(ASSETS, 'icon.png'), parent: undefined, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  guideWin.setMenuBarVisibility(false);
  guideWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  guideWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('om://app/guide.html')) e.preventDefault(); });
  guideWin.on('closed', () => { guideWin = null; });
  guideWin.loadURL('om://app/guide.html');
}

function handlers() {
  const h = (channel, fn) => ipcMain.handle(channel, async (_e, ...args) => fn(...args));

  h('app:info', () => ({ guideOnDesktop: ['GoSeek Map Guide.lnk', 'GoSeek Map Guide.html', 'How to use GoSeek Offline Maps.lnk', 'How to use GoSeek Offline Maps.html'].some((f) => { try { return fs.existsSync(path.join(app.getPath('desktop'), f)); } catch { return false; } }), version: app.getVersion(), dataDir: store.dataDir, defaultDataDir: defaultDataDir(), dataDirLocked: !!process.env.OFFLINE_MAPS_DATA, platform: process.platform, dark: nativeTheme.shouldUseDarkColors, blockedRequests }));
  // The location lock is kept by the location code alone: the window can neither read it nor change it through these calls.
  const LOCKED_KEYS = ['locationLock', 'locationSource'];
  h('settings:all', () => { const s = { ...store.getSettings() }; for (const k of LOCKED_KEYS) delete s[k]; return s; });
  h('settings:set', (key, value) => { if (LOCKED_KEYS.includes(String(key))) throw new Error('That setting is changed from Find my location.'); return store.setSetting(key, value); });
  h('theme:set', (mode) => { nativeTheme.themeSource = mode === 'auto' ? 'system' : mode === 'light' ? 'light' : 'dark'; store.setSetting('theme', mode); return nativeTheme.shouldUseDarkColors; });

  h('collections:list', () => store.listCollections());
  h('collections:save', (c) => store.saveCollection(c));
  h('collections:delete', (id) => store.deleteCollection(id));
  h('places:list', () => store.listPlaces());
  h('places:save', (p) => store.savePlace(p));
  h('places:delete', (id) => store.deletePlace(id));
  h('photos:list', (placeId) => store.listPhotos(placeId));
  h('photos:add', async (placeId) => {
    const r = await dialog.showOpenDialog(win, { title: 'Add photos', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }] });
    if (r.canceled) return [];
    return store.addPhotos(placeId, r.filePaths);
  });
  h('photos:thumb', (photoId, bytes) => store.setThumb(photoId, bytes));
  h('photos:delete', (id) => store.deletePhoto(id));
  h('routes:list', () => store.listRoutes());
  h('routes:save', (r) => store.saveRoute(r));
  h('routes:delete', (id) => store.deleteRoute(id));

  h('packs:list', () => packs.list());
  h('packs:read', (id, offset, length) => packs.read(id, offset, length));
  h('packs:regions', () => ({ ...packs.regionList(), freeBytes: packs.freeBytes() }));
  h('packs:remove', async (id) => { syncAddressFiles(true); if (routeWorker) routeWorker.postMessage({ type: 'files', paths: [] }); await packs.remove(id); syncRouteFiles(); send('packs:changed', {}); return true; });
  h('packs:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add a map file', properties: ['openFile'], filters: [{ name: 'Map files', extensions: ['pmtiles'] }] });
    if (r.canceled) return null;
    const out = await packs.importFile(r.filePaths[0]);
    syncRouteFiles();
    send('packs:changed', {});
    return out;
  });
  h('packs:checkUpdates', () => packs.checkUpdates({ latestKey: TESTING ? process.env.OM_TEST_LATEST : undefined }));
  h('packs:updateAll', () => packs.updateAll({ sourceUrl: TESTING ? process.env.OM_TEST_SOURCE : undefined, latestKey: TESTING ? process.env.OM_TEST_LATEST : undefined }));
  h('app:restart', () => { if (TESTING) return false; setTimeout(() => { app.relaunch(); app.quit(); }, 250); return true; });
  h('download:state', () => packs.state());
  h('download:prepare', (spec, opts) => packs.prepare(spec, { autoStart: !!(opts && opts.autoStart), sourceUrl: TESTING ? process.env.OM_TEST_SOURCE : undefined }));
  h('download:begin', () => packs.begin());
  h('download:stop', (opts) => packs.stop(opts || {}));
  h('download:dismiss', () => packs.dismiss());

  h('search:query', (text, opts) => search.query(text, opts || {}));
  // Location: every call below except status needs the password or an already unlocked lock (see location.js)
  h('location:status', () => locationLock.status());
  h('location:setup', (password) => locationLock.setup(password));
  h('location:unlock', (password, opts) => locationLock.unlock(password == null ? null : String(password), opts));
  h('location:use', (opts) => locationLock.use(opts));
  h('location:lock', () => locationLock.lock());
  h('location:change', (oldPassword, newPassword) => locationLock.change(oldPassword, newPassword));
  h('location:recover', (code, newPassword) => locationLock.recover(code, newPassword));
  h('location:remove', (password) => locationLock.remove(password));
  h('location:get', () => locationLock.position());
  h('window:print', () => new Promise((resolve) => { win.webContents.print({ silent: false, printBackground: false }, (ok, reason) => resolve({ ok, reason: reason || null })); }));
  h('search:reverse', (lat, lon) => addressReverse(Number(lat), Number(lon)));
  h('search:address', (text, opts) => {
    const t = String(text || '').slice(0, 120); const o = opts || {};
    if (t.trim().length < 3) return { results: [], more: false };
    return addressQuery({ text: t, lat: Number(o.lat), lon: Number(o.lon), span: Number(o.span) });
  });
  h('search:index', () => { if (!addressWorker) syncAddressFiles(); return addressIndex; });

  h('file:saveText', async ({ title, defaultName, text, extension }) => {
    if (TESTING && process.env.OM_TEST_SAVE_DIR) { const to = path.join(process.env.OM_TEST_SAVE_DIR, path.basename(String(defaultName || 'export.txt'))); await fs.promises.writeFile(to, text, 'utf8'); return to; }
    const r = await dialog.showSaveDialog(win, { title: title || 'Save', defaultPath: defaultName, filters: [{ name: (extension || 'txt').toUpperCase(), extensions: [extension || 'txt'] }] });
    if (r.canceled || !r.filePath) return null;
    await fs.promises.writeFile(r.filePath, text, 'utf8');
    return r.filePath;
  });
  h('file:savePdf', async ({ title, defaultName, html, landscape }) => {
    const name = String(defaultName || 'Directions.pdf').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120);
    let filePath;
    if (TESTING && process.env.OM_TEST_SAVE_DIR) filePath = path.join(process.env.OM_TEST_SAVE_DIR, name);
    else {
      const r = await dialog.showSaveDialog(win, { title: title || 'Save as PDF', defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return null;
      filePath = r.filePath;
    }
    // the page is laid out in a hidden window that runs no scripts, then printed to a PDF file
    const page = new BrowserWindow({ show: false, width: 900, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
    const id = require('node:crypto').randomBytes(12).toString('hex');
    try {
      memDocs.set(id + '.html', { body: String(html), type: 'text/html; charset=utf-8' });
      await page.loadURL(`om://mem/${id}.html`);
      const pdf = await page.webContents.printToPDF({ pageSize: 'Letter', landscape: !!landscape, printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.75, right: 0.75 } });
      await fs.promises.writeFile(filePath, pdf);
    } finally { page.destroy(); memDocs.delete(id + '.html'); }
    if (!TESTING) shell.openPath(filePath);
    return filePath;
  });
  // Capture: a picture of part of the map window. Held in memory until it is saved or dropped.
  h('capture:grab', async (rect) => {
    const r = { x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
    const image = await win.webContents.capturePage(r);
    if (image.isEmpty()) throw new Error('The picture came back empty.');
    const id = require('node:crypto').randomBytes(12).toString('hex');
    for (const k of memDocs.keys()) if (k.endsWith('.png')) memDocs.delete(k); // one picture at a time
    memDocs.set(id + '.png', { body: image.toPNG(), type: 'image/png' });
    const size = image.getSize();
    return { id, width: size.width, height: size.height };
  });
  h('capture:savePng', async ({ id, defaultName }) => {
    const doc = memDocs.get(String(id) + '.png'); if (!doc) throw new Error('The picture is no longer available.');
    const name = String(defaultName || 'GoSeek map.png').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120);
    let filePath;
    if (TESTING && process.env.OM_TEST_SAVE_DIR) filePath = path.join(process.env.OM_TEST_SAVE_DIR, name);
    else {
      const r = await dialog.showSaveDialog(win, { title: 'Save the map as a picture', defaultPath: path.join(app.getPath('pictures'), name), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return null;
      filePath = r.filePath;
    }
    await fs.promises.writeFile(filePath, doc.body);
    if (!TESTING) shell.showItemInFolder(filePath);
    return filePath;
  });
  h('capture:drop', (id) => { memDocs.delete(String(id) + '.png'); return true; });
  h('file:openText', async ({ title, extensions }) => {
    if (TESTING && process.env.OM_TEST_OPEN_FILE) return { name: path.basename(process.env.OM_TEST_OPEN_FILE), text: await fs.promises.readFile(process.env.OM_TEST_OPEN_FILE, 'utf8') };
    const r = await dialog.showOpenDialog(win, { title: title || 'Open', properties: ['openFile'], filters: [{ name: 'Files', extensions: extensions || ['gpx'] }] });
    if (r.canceled) return null;
    const stat = await fs.promises.stat(r.filePaths[0]);
    if (stat.size > 50 * 1024 * 1024) throw new Error('That file is too large to import.');
    return { name: path.basename(r.filePaths[0]), text: await fs.promises.readFile(r.filePaths[0], 'utf8') };
  });
  h('backup:run', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose where to save the backup', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    return store.backupTo(r.filePaths[0]);
  });
  h('shell:openDataFolder', () => shell.openPath(store.dataDir));
  h('guide:open', () => { openGuide(); return true; });
  h('guide:toDesktop', async () => {
    const src = path.join(DIST, 'guide.html');
    const dest = path.join(app.getPath('desktop'), 'GoSeek Map Guide.html');
    await fs.promises.copyFile(src, dest);
    return dest;
  });
  h('routes:compute', (points, mode, style) => {
    if (!Array.isArray(points) || points.length < 2 || points.length > 60) return { failed: true, reason: 'error' };
    return computeRoute(points.map((p) => ({ lat: Number(p.lat), lon: Number(p.lon), via: !!p.via })), String(mode || 'drive'), String(style || 'fast'));
  });
  h('routes:ready', () => packs.list().some((p) => p.kind === 'detail' && p.maxZoom >= 12));
  h('data:info', () => ({ dir: store.dataDir, defaultDir: defaultDataDir(), isDefault: store.dataDir === defaultDataDir(), locked: !!process.env.OFFLINE_MAPS_DATA, bytes: folderBytes(store.dataDir), freeBytes: packs.freeBytes() }));
  h('data:choose', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose where GoSeek Offline Maps keeps your data', defaultPath: path.dirname(store.dataDir), properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Use this folder' });
    if (r.canceled || !r.filePaths[0]) return null;
    let to = path.resolve(r.filePaths[0]);
    if (!isDataName(to)) to = path.join(to, DATA_NAME);
    return { dir: to, same: to === store.dataDir };
  });
  h('data:move', async (target) => {
    if (process.env.OFFLINE_MAPS_DATA && !TESTING) throw new Error('The data folder is fixed by a system setting on this computer.');
    const r = await moveData(String(target));
    if (r.restart && !TESTING) { setTimeout(() => { app.relaunch(); app.exit(0); }, 400); }
    return r;
  });
  h('clipboard:write', (text) => { clipboard.writeText(String(text)); return true; });
}

// Keep a small log of unexpected errors next to the user's data, so problems can be diagnosed offline.
function logError(kind, err) {
  try { fs.appendFileSync(path.join(store && store.dataDir ? store.dataDir : dataDir(), 'error-log.txt'), `${new Date().toISOString()} ${kind}: ${err && err.stack ? err.stack : err}\n`); } catch { /* nothing more to do */ }
}
process.on('uncaughtException', (e) => logError('error', e));
process.on('unhandledRejection', (e) => logError('rejection', e));

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  const dir = askAboutMissingDataDir();
  if (!dir) { app.quit(); return; }
  fs.mkdirSync(dir, { recursive: true });
  const { Store } = require('./store');
  const { Packs } = require('./packs');
  const { Search } = require('./search');
  store = new Store(dir);
  search = new Search([path.join(ASSETS, 'search-base.db')]);
  packs = new Packs({
    assetsDir: ASSETS, dataDir: dir, onEvent: (channel, payload) => { if (channel === 'packs:changed') syncRouteFiles(); send(channel, payload); },
    powerSave: { start: () => powerSaveBlocker.start('prevent-app-suspension'), stop: (id) => { if (id != null && powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id); } },
  });
  const { LocationLock } = require('./location');
  // version 0.3.5 offered the ZIP code areas as a download into the maps folder. They ship with the app now, so that copy is removed.
  for (const f of ['zip-areas.bin', 'zip-areas.json', 'zip-areas.download', 'zip-areas.bin.part']) fs.rmSync(path.join(packs.mapsDir, f), { force: true });
  locationLock = new LocationLock({ store, onState: (s) => send('location:state', s), onGps: (g) => send('location:gps', g), testNmea: TESTING ? process.env.OM_TEST_NMEA : null, testPosition: TESTING ? process.env.OM_TEST_LOCATION : null });
  Menu.setApplicationMenu(null);
  protocol.handle('om', serve);
  lockNetwork(session.defaultSession);
  handlers();
  nativeTheme.on('updated', () => send('theme:changed', { dark: nativeTheme.shouldUseDarkColors }));
  createWindow();
  // the street index for address search is built in the background, so it is started without waiting for the first search
  setTimeout(() => { try { if (!addressWorker && packs.list().some((p) => p.kind === 'detail' && p.maxZoom >= 14)) startAddressWorker(); } catch { /* search starts it later */ } }, 4000);
  // Location turns itself off when the computer is locked or goes to sleep, so it is never left on unattended.
  for (const ev of ['lock-screen', 'suspend']) powerMonitor.on(ev, () => { try { if (locationLock && locationLock.unlocked()) locationLock.lock(); } catch { /* ignore */ } });
  if (TESTING) require(path.resolve(process.env.OM_TEST_SCRIPT))({ app, getWindow: () => win, store, packs });
});

// Every window the app ever makes: no embedded pages, no pop-ups, and no leaving the app's own files.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e, url) => { if (!url.startsWith('om://')) e.preventDefault(); });
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', async () => {
  try { await packs.shutdown(); } catch { /* ignore */ }
  try { search.close(); store.close(); } catch { /* ignore */ }
});

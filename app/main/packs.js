// Map packs: the bundled starter map plus any detailed maps the user has downloaded.
// Also runs map downloads. This is the only part of the app that talks to the
// internet, and only after the user presses a download button.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { Worker } = require('node:worker_threads');
const fmt = require('./pmtiles-format');
const ex = require('./extract');

const BUILDS_INDEX = 'https://build-metadata.protomaps.dev/builds.json';
const BUILDS_BASE = 'https://build.protomaps.com/';

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'OfflineMaps/0.1 (map download)' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`The map server answered ${res.statusCode}.`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new Error('The map server sent an unreadable build list.')); } });
    });
    req.setTimeout(30000, () => req.destroy(new Error('The map server did not respond.')));
    req.on('error', (e) => reject(new Error(e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'No internet connection.' : e.message)));
  });
}

class Packs {
  constructor({ assetsDir, dataDir, onEvent, powerSave }) {
    this.assetsDir = assetsDir;
    this.mapsDir = path.join(dataDir, 'maps');
    fs.mkdirSync(this.mapsDir, { recursive: true });
    this.onEvent = onEvent || (() => {});
    this.powerSave = powerSave || { start: () => null, stop: () => {} };
    this.handles = new Map();
    this.regions = JSON.parse(fs.readFileSync(path.join(assetsDir, 'regions.json'), 'utf8'));
    this.job = null; // { state, worker, spec, ... }
    this.updateQueue = [];
    this.applyUpdates();
  }

  // ---- updates ---------------------------------------------------------------
  // An update is downloaded as <id>.update.pmtiles next to the map in use, which keeps working meanwhile.
  // The switch happens here, when the app starts and nothing has the old file open.
  updatesReady() {
    const out = [];
    for (const f of fs.readdirSync(this.mapsDir)) {
      if (!f.endsWith('.update.pmtiles')) continue;
      const id = f.slice(0, -'.update.pmtiles'.length);
      if (fs.existsSync(path.join(this.mapsDir, id + '.update.json')) && !fs.existsSync(path.join(this.mapsDir, f + '.part'))) out.push(id);
    }
    return out;
  }
  applyUpdates() {
    for (const id of this.updatesReady()) {
      const at = (ext) => path.join(this.mapsDir, id + ext);
      try {
        fs.rmSync(at('.pmtiles'), { force: true });
        fs.renameSync(at('.update.pmtiles'), at('.pmtiles'));
        fs.renameSync(at('.update.json'), at('.json'));
      } catch (e) { console.error('could not switch to the updated map', id, e.message); }
    }
  }
  // Which downloaded maps are older than the newest build on the map server.
  async checkUpdates({ latestKey } = {}) {
    const latest = latestKey || (await this.latestBuild()).key;
    const ready = this.updatesReady();
    const mine = this.list().filter((p) => p.kind === 'detail' && p.spec);
    const outdated = mine.filter((p) => !ready.includes(p.id) && (!p.build || p.build < latest)).map((p) => ({ id: p.id, name: p.name, bytes: p.bytes, build: p.build, spec: p.spec }));
    return { latest, outdated, ready, maps: mine.length, freeBytes: this.freeBytes() };
  }
  // Download the newest build of every outdated map, one after another.
  async updateAll(opts = {}) {
    if (this.job && ['planning', 'ready', 'downloading'].includes(this.job.status)) throw new Error('A map download is already running.');
    const r = await this.checkUpdates(opts);
    if (!r.outdated.length) return { started: 0, ...r };
    this.updateQueue = r.outdated.map((p) => p.spec); this.updateOpts = { sourceUrl: opts.sourceUrl, buildKey: opts.latestKey };
    await this.nextUpdate();
    return { started: r.outdated.length, ...r };
  }
  async nextUpdate() {
    const spec = this.updateQueue.shift(); if (!spec) return;
    if (this.job && ['done', 'error', 'paused'].includes(this.job.status)) this.job = null;
    await this.prepare(spec, { autoStart: true, ...(this.updateOpts || {}) });
  }

  // ---- installed packs -------------------------------------------------------
  describe(file, extra) {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(fmt.HEADER_SIZE);
      fs.readSync(fd, head, 0, fmt.HEADER_SIZE, 0);
      const h = fmt.parseHeader(head);
      return { file, bytes: fs.fstatSync(fd).size, minZoom: h.minZoom, maxZoom: h.maxZoom, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat], ...extra };
    } finally { fs.closeSync(fd); }
  }

  list() {
    const out = [];
    const starter = path.join(this.assetsDir, 'overview.pmtiles');
    out.push(this.describe(starter, { id: 'starter', name: 'Starter map', kind: 'starter' }));
    const relief = path.join(this.assetsDir, 'relief.pmtiles');
    if (fs.existsSync(relief)) out.push(this.describe(relief, { id: 'relief', name: 'Terrain', kind: 'relief' }));
    for (const f of fs.readdirSync(this.mapsDir).filter((n) => n.endsWith('.pmtiles') && !n.endsWith('.update.pmtiles')).sort()) {
      const id = f.replace(/\.pmtiles$/, '');
      let side = {};
      try { side = JSON.parse(fs.readFileSync(path.join(this.mapsDir, id + '.json'), 'utf8')); } catch { /* no sidecar */ }
      try {
        out.push(this.describe(path.join(this.mapsDir, f), { id, name: side.name || id, kind: 'detail', build: side.build || null, created: side.created || null, region: side.region || null, spec: side.spec || null }));
      } catch (e) { console.error('skipping unreadable map file', f, e.message); }
    }
    return out;
  }

  fileFor(id) {
    if (id === 'starter') return path.join(this.assetsDir, 'overview.pmtiles');
    if (id === 'relief') return path.join(this.assetsDir, 'relief.pmtiles');
    if (!/^[\w.-]+$/.test(id)) throw new Error('Bad map id');
    return path.join(this.mapsDir, id + '.pmtiles');
  }

  async read(id, offset, length) {
    let fh = this.handles.get(id);
    if (!fh) { fh = await fs.promises.open(this.fileFor(id), 'r'); this.handles.set(id, fh); }
    const buf = Buffer.allocUnsafe(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return bytesRead === length ? buf : buf.subarray(0, bytesRead);
  }

  async closeHandle(id) {
    const fh = this.handles.get(id);
    if (fh) { this.handles.delete(id); await fh.close().catch(() => {}); }
  }

  async remove(id) {
    if (id === 'starter' || id === 'relief') throw new Error('The starter map is part of the app.');
    await this.closeHandle(id);
    for (const ext of ['.pmtiles', '.json', '.update.pmtiles', '.update.json', '.update.pmtiles.part', '.update.pmtiles.state.json', '.update.download.json']) fs.rmSync(path.join(this.mapsDir, id + ext), { force: true });
    return true;
  }

  async importFile(src) {
    const info = this.describe(src, {});
    let id = path.basename(src).replace(/\.pmtiles$/i, '').replace(/[^\w.-]+/g, '-').toLowerCase() || 'map';
    for (let i = 2; fs.existsSync(path.join(this.mapsDir, id + '.pmtiles')); i++) id = id.replace(/-\d+$/, '') + '-' + i;
    await fs.promises.copyFile(src, path.join(this.mapsDir, id + '.pmtiles'));
    fs.writeFileSync(path.join(this.mapsDir, id + '.json'), JSON.stringify({ name: path.basename(src).replace(/\.pmtiles$/i, ''), created: new Date().toISOString(), imported: true }));
    return { id, bytes: info.bytes };
  }

  freeBytes() {
    try { const s = fs.statfsSync(this.mapsDir); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
  }

  // ---- regions ---------------------------------------------------------------
  regionList() {
    return { us: { name: this.regions.us.name, view: this.regions.us.view }, states: this.regions.states.map((s) => ({ code: s.code, name: s.name, bbox: s.bbox })) };
  }

  resolveSpec(spec) {
    if (spec.type === 'us') return { id: 'united-states', name: 'United States', geometry: this.regions.us.geometry, minZoom: 0 };
    if (spec.type === 'states') {
      const picked = this.regions.states.filter((s) => spec.codes.includes(s.code));
      if (!picked.length) throw new Error('Pick at least one state.');
      const polys = [];
      for (const s of picked) { if (s.geometry.type === 'Polygon') polys.push(s.geometry.coordinates); else polys.push(...s.geometry.coordinates); }
      const codes = picked.map((s) => s.code.toLowerCase()).sort();
      return {
        id: 'states-' + (codes.length <= 6 ? codes.join('-') : codes.slice(0, 5).join('-') + '-and-' + (codes.length - 5) + '-more'),
        name: picked.length <= 3 ? picked.map((s) => s.name).join(', ') : `${picked.length} states`,
        geometry: { type: 'MultiPolygon', coordinates: polys }, minZoom: 8,
      };
    }
    throw new Error('Unknown region.');
  }

  // ---- downloads -------------------------------------------------------------
  state() {
    const j = this.job;
    if (!j) return { status: 'idle', pending: this.pendingDownload(), restart: this.updatesReady().length > 0 };
    return { status: j.status, name: j.name, id: j.id, spec: j.spec, update: !!j.update, queued: this.updateQueue.length, restart: this.updatesReady().length > 0, hasPart: !!(j.outPath && fs.existsSync(j.outPath + '.part')), message: j.message || null, fraction: j.fraction ?? null, totalBytes: j.totalBytes ?? null, doneBytes: j.doneBytes ?? null, bytesPerSecond: j.bytesPerSecond ?? null, secondsLeft: j.secondsLeft ?? null, build: j.build || null, freeBytes: this.freeBytes(), error: j.error || null };
  }
  emit() { this.onEvent('download:state', this.state()); }

  pendingDownload() {
    for (const f of fs.readdirSync(this.mapsDir)) {
      if (!f.endsWith('.download.json')) continue;
      try { const d = JSON.parse(fs.readFileSync(path.join(this.mapsDir, f), 'utf8')); if (fs.existsSync(path.join(this.mapsDir, (d.out || d.id) + '.pmtiles.part'))) return { id: d.id, name: d.name, spec: d.spec, build: d.build, update: !!d.update }; } catch { /* ignore */ }
    }
    return null;
  }

  async latestBuild() {
    const list = await getJson(BUILDS_INDEX);
    const ok = list.filter((b) => /^\d{8}\.pmtiles$/.test(b.key)).sort((a, b) => a.key.localeCompare(b.key));
    if (!ok.length) throw new Error('No map builds are listed on the server.');
    return ok[ok.length - 1];
  }

  // Step 1: work out the size. Step 2 (begin) starts the transfer.
  async prepare(spec, { sourceUrl, autoStart = false, buildKey } = {}) {
    if (this.job && ['planning', 'ready', 'downloading'].includes(this.job.status)) throw new Error('A map download is already running.');
    const r = this.resolveSpec(spec);
    // a map that is already here is being updated: the new copy goes beside it and the old one stays in use
    const update = fs.existsSync(path.join(this.mapsDir, r.id + '.pmtiles'));
    const base = update ? r.id + '.update' : r.id;
    const outPath = path.join(this.mapsDir, base + '.pmtiles');
    const metaPath = path.join(this.mapsDir, base + '.download.json');
    if (update) for (const ext of ['.update.pmtiles', '.update.json']) fs.rmSync(path.join(this.mapsDir, r.id + ext), { force: true }); // an older finished update is replaced by this one
    this.job = { status: 'planning', id: r.id, name: r.name, spec, message: 'Contacting the map server', outPath, metaPath, base, update, region: r.geometry, autoStart };
    this.emit();
    try {
      let build = buildKey || null; let url = sourceUrl;
      if (!url) {
        // Resume with the same build if a partial download exists
        let prior = null;
        try { prior = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { /* none */ }
        if (prior && prior.build && fs.existsSync(outPath + '.part')) build = prior.build;
        else build = (await this.latestBuild()).key;
        url = BUILDS_BASE + build;
      }
      this.job.build = build;
      fs.writeFileSync(metaPath, JSON.stringify({ id: r.id, out: base, update, name: r.name, spec, build, started: new Date().toISOString() }));
      const worker = new Worker(path.join(__dirname, 'extract-worker.js'), { workerData: { url, geometry: r.geometry, minZoom: r.minZoom, maxZoom: 15, outPath, autoStart, maxBytes: fs.existsSync(outPath + '.part') || this.freeBytes() == null ? null : this.freeBytes() - 2e9 } });
      this.job.worker = worker;
      worker.on('message', (m) => this.onWorker(m));
      worker.on('error', (e) => { this.fail(e.message); });
    } catch (e) { this.fail(e.message); }
    return this.state();
  }

  onWorker(m) {
    const j = this.job; if (!j) return;
    if (m.type === 'status') { j.message = m.message; j.fraction = m.fraction ?? null; }
    if (m.type === 'planned') {
      j.totalBytes = m.totalBytes; j.tiles = m.tiles; j.message = null; j.fraction = null;
      if (j.status === 'planning') { j.status = j.autoStart ? 'downloading' : 'ready'; if (j.autoStart) { j.doneBytes = 0; j.blocker = this.powerSave.start(); } }
    }
    if (m.type === 'progress') {
      if (j.status !== 'downloading') { j.status = 'downloading'; if (j.blocker == null) j.blocker = this.powerSave.start(); }
      Object.assign(j, { doneBytes: m.doneBytes, totalBytes: m.totalBytes, bytesPerSecond: m.bytesPerSecond, secondsLeft: m.secondsLeft });
    }
    if (m.type === 'done') {
      this.powerSave.stop(j.blocker);
      fs.writeFileSync(path.join(this.mapsDir, (j.base || j.id) + '.json'), JSON.stringify({ name: j.name, build: j.build, spec: j.spec, region: j.region, created: new Date().toISOString() }));
      fs.rmSync(j.metaPath, { force: true });
      if (!j.update) this.closeHandle(j.id);
      j.status = 'done'; j.doneBytes = j.totalBytes = m.bytes;
      this.emit(); if (!j.update) this.onEvent('packs:changed', {});
      if (this.updateQueue.length) setTimeout(() => { this.nextUpdate().catch((e) => this.fail(e.message)); }, 400);
      return;
    }
    if (m.type === 'stopped') {
      this.powerSave.stop(j.blocker);
      this.updateQueue = [];
      if (j.discard) { ex.discard(j.outPath); fs.rmSync(j.metaPath, { force: true }); this.job = null; } else j.status = 'paused';
    }
    if (m.type === 'error') return this.fail(m.message);
    this.emit();
  }

  fail(message) {
    const j = this.job; if (!j) return;
    this.powerSave.stop(j.blocker);
    j.status = 'error'; j.error = message; this.updateQueue = [];
    this.emit();
  }

  begin() {
    const j = this.job;
    if (!j || j.status !== 'ready') throw new Error('Nothing is ready to download.');
    const free = this.freeBytes();
    if (free !== null && j.totalBytes > free - 2e9) throw new Error('There is not enough free disk space for this map.');
    j.status = 'downloading'; j.doneBytes = 0; j.blocker = this.powerSave.start();
    j.worker.postMessage({ type: 'start' });
    this.emit();
    return this.state();
  }

  stop({ discard = false } = {}) {
    const j = this.job;
    if (!j) {
      if (discard) { const p = this.pendingDownload(); if (p) { const base = p.update ? p.id + '.update' : p.id; ex.discard(path.join(this.mapsDir, base + '.pmtiles')); fs.rmSync(path.join(this.mapsDir, base + '.download.json'), { force: true }); } }
      return this.state();
    }
    j.discard = discard;
    if (j.worker && ['planning', 'ready', 'downloading'].includes(j.status)) j.worker.postMessage({ type: 'stop' });
    else { if (discard) { ex.discard(j.outPath); fs.rmSync(j.metaPath, { force: true }); } this.job = null; this.emit(); }
    return this.state();
  }

  dismiss() { if (this.job && ['done', 'error', 'paused'].includes(this.job.status)) this.job = null; this.emit(); return this.state(); }

  async shutdown() {
    if (this.job && this.job.worker) { try { this.job.worker.postMessage({ type: 'stop' }); await new Promise((r) => setTimeout(r, 400)); await this.job.worker.terminate(); } catch { /* ignore */ } }
    for (const id of [...this.handles.keys()]) await this.closeHandle(id);
  }
}

module.exports = { Packs };

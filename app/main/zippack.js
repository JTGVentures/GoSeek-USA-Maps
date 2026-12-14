// The optional ZIP code areas download: state, start, cancel, remove.
// Like map downloads, it goes online only after the user presses the button, and only to fetch one public file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const SOURCE = 'https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_zcta520_500k.zip';
const SOURCE_NAME = 'U.S. Census Bureau, 2020 ZIP Code Tabulation Areas';

class ZipPack {
  // release(): everything that holds the lookup file open lets go of it. reload(): they open it again.
  constructor({ mapsDir, onEvent, release, reload }) {
    this.file = path.join(mapsDir, 'zip-areas.bin'); this.meta = path.join(mapsDir, 'zip-areas.json'); this.tmp = path.join(mapsDir, 'zip-areas.download'); this.part = this.file + '.part';
    this.onEvent = onEvent || (() => {}); this.release = release || (async () => {}); this.reload = reload || (() => {});
    this.job = null;
    for (const f of [this.tmp, this.part]) fs.rmSync(f, { force: true }); // leftovers from a run that was cut off
  }
  installed() { return fs.existsSync(this.file); }
  info() {
    let meta = null;
    if (this.installed()) { try { meta = JSON.parse(fs.readFileSync(this.meta, 'utf8')); } catch { meta = {}; } meta.bytes = fs.statSync(this.file).size; }
    const j = this.job;
    return { installed: !!meta, records: meta ? meta.records || null : null, bytes: meta ? meta.bytes : null, created: meta ? meta.created || null : null, source: SOURCE_NAME,
      status: j ? j.status : 'idle', doneBytes: j ? j.doneBytes || 0 : 0, totalBytes: j ? j.totalBytes || null : null, message: j ? j.message || null : null, error: j ? j.error || null : null };
  }
  emit() { this.onEvent('zip:state', this.info()); }
  download({ sourceUrl } = {}) {
    if (this.job && ['downloading', 'building'].includes(this.job.status)) return this.info();
    const worker = new Worker(path.join(__dirname, 'zip-worker.js'), { workerData: { url: sourceUrl || SOURCE, tmpPath: this.tmp, outPath: this.part } });
    const job = this.job = { status: 'downloading', worker, doneBytes: 0, totalBytes: null };
    worker.on('message', async (m) => {
      if (this.job !== job) return;
      if (m.type === 'progress') { job.doneBytes = m.doneBytes; job.totalBytes = m.totalBytes; }
      if (m.type === 'status') { job.status = 'building'; job.message = m.message; }
      if (m.type === 'built') {
        try {
          await this.release();
          let moved = false; let last = null;
          for (let i = 0; i < 10 && !moved; i++) { try { fs.renameSync(this.part, this.file); moved = true; } catch (e) { last = e; await new Promise((r) => setTimeout(r, 200)); } }
          if (!moved) throw last;
          fs.writeFileSync(this.meta, JSON.stringify({ records: m.records, created: new Date().toISOString(), source: SOURCE_NAME }));
          this.job = null;
        } catch (e) { fs.rmSync(this.part, { force: true }); job.status = 'error'; job.error = 'The ZIP code areas could not be saved: ' + e.message; }
        this.reload();
      }
      if (m.type === 'stopped') this.job = null;
      if (m.type === 'error') { job.status = 'error'; job.error = m.message; }
      this.emit();
    });
    worker.on('error', (e) => { if (this.job === job) { job.status = 'error'; job.error = e.message; this.emit(); } });
    this.emit();
    return this.info();
  }
  cancel() {
    const j = this.job;
    if (j && j.worker && ['downloading', 'building'].includes(j.status)) j.worker.postMessage({ type: 'stop' });
    else { this.job = null; this.emit(); }
    return this.info();
  }
  async remove() {
    await this.release();
    for (const f of [this.file, this.meta]) fs.rmSync(f, { force: true, maxRetries: 5, retryDelay: 150 });
    this.reload(); this.emit();
    return this.info();
  }
  async shutdown() { if (this.job && this.job.worker) { try { this.job.worker.postMessage({ type: 'stop' }); await new Promise((r) => setTimeout(r, 200)); await this.job.worker.terminate(); } catch { /* ignore */ } } }
}

module.exports = { ZipPack, SOURCE_NAME };

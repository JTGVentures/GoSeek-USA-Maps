// "Find my location", locked behind a password.
//
// Rules:
//  - Nothing here runs until the user has set a password and unlocked with it.
//  - The unlocked state lives in memory only. It ends after the time the user chose, when they turn it
//    off, and whenever the app closes.
//  - The password and the recovery code are never stored. Only salted scrypt hashes are kept.
//  - A found position is handed to the map window and is not written to disk by this module.
//
// Two sources, chosen by the user each time location is turned on:
//  - 'usb'  a USB GPS receiver. Read straight from the receiver; nothing leaves the computer and no
//           internet is needed.
//  - 'wifi' the Windows location service. Without a GPS chip Windows sends the list of nearby Wi-Fi
//           networks to Microsoft, which needs the internet.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const { execFile, spawn } = require('node:child_process');

// Windows' own PowerShell by its full path, so a look-alike program elsewhere on the computer is never run instead.
const POWERSHELL = process.platform === 'win32' ? require('node:path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe';

const KDF = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const hash = (secret, salt) => crypto.scryptSync(String(secret).normalize('NFKC'), Buffer.from(salt, 'hex'), 32, KDF).toString('hex');
const same = (a, b) => { const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex'); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Recovery codes avoid look-alike characters (no 0 O 1 I L).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newRecoveryCode() {
  const bytes = crypto.randomBytes(20); let out = '';
  for (let i = 0; i < 20; i++) { out += ALPHABET[bytes[i] % ALPHABET.length]; if (i % 4 === 3 && i < 19) out += '-'; }
  return out;
}
const cleanCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
// How long location stays on, in minutes: 0 means until the user turns it off, otherwise 1 minute to 24 hours.
const DEFAULT_MINUTES = 15; const MAX_MINUTES = 24 * 60;
const cleanMinutes = (m) => { const n = Math.round(Number(m)); return m === null || m === undefined || m === '' || !Number.isFinite(n) || n < 0 ? null : Math.min(n, MAX_MINUTES); };

// ---- Windows location service (Wi-Fi) ----
const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Device',
  '$w = New-Object System.Device.Location.GeoCoordinateWatcher([System.Device.Location.GeoPositionAccuracy]::High)',
  '$w.Start()',
  '$n = 0',
  "while (($w.Status -ne 'Ready' -or $w.Position.Location.IsUnknown) -and $w.Permission -ne 'Denied' -and $n -lt 200) { Start-Sleep -Milliseconds 100; $n++ }",
  "if ($w.Permission -eq 'Denied') { 'DENIED' } elseif ($w.Position.Location.IsUnknown) { 'UNKNOWN' } else { $l = $w.Position.Location; [string]::Format([Globalization.CultureInfo]::InvariantCulture, 'OK {0} {1} {2}', $l.Latitude, $l.Longitude, $l.HorizontalAccuracy) }",
  '$w.Stop()',
].join('; ');

function windowsPosition() {
  return new Promise((resolve) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', PS_SCRIPT], { windowsHide: true, timeout: 30000 }, (err, stdout) => {
      const line = String(stdout || '').trim().split(/\r?\n/).pop() || '';
      const m = /^OK (-?[\d.]+) (-?[\d.]+) (\S+)/.exec(line);
      if (m) { const acc = parseFloat(m[3]); return resolve({ ok: true, lat: parseFloat(m[1]), lon: parseFloat(m[2]), accuracy: Number.isFinite(acc) ? acc : null }); }
      if (line === 'DENIED') return resolve({ ok: false, reason: 'denied' });
      if (line === 'UNKNOWN') return resolve({ ok: false, reason: 'unknown' });
      resolve({ ok: false, reason: err && err.killed ? 'timeout' : 'failed' });
    });
  });
}

// ---- USB GPS receiver ----
// A USB GPS receiver shows up in Windows as a serial (COM) port and sends lines of text called NMEA
// sentences about once a second. This script looks at every COM port, at the usual speeds, for one
// that is sending GPS sentences, then passes the sentences on, one per line, until it is stopped.
const GPS_SCRIPT = `
$ErrorActionPreference = 'Stop'
function Say($t) { [Console]::Out.WriteLine($t); [Console]::Out.Flush() }
$ports = @([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object -Unique)
if ($ports.Count -eq 0) { Say 'NOPORTS'; exit }
$found = $null
foreach ($p in $ports) {
  foreach ($b in 4800, 9600, 38400, 115200) {
    $s = $null
    try {
      $s = New-Object System.IO.Ports.SerialPort $p, $b, 'None', 8, 'One'
      $s.ReadTimeout = 1200; $s.DtrEnable = $true; $s.RtsEnable = $true; $s.NewLine = "\`n"
      $s.Open()
      $ok = $false; $until = [DateTime]::UtcNow.AddSeconds(2.6)
      while ([DateTime]::UtcNow -lt $until) { try { $l = $s.ReadLine(); if ($l -match '^\\$G[A-Z]{4},') { $ok = $true; break } } catch [TimeoutException] { } }
      if ($ok) { $found = $s; Say "PORT $p $b"; break } else { $s.Close() }
    } catch { if ($s) { try { $s.Close() } catch { } } }
  }
  if ($found) { break }
}
if (-not $found) { Say ('NOGPS ' + ($ports -join ',')); exit }
$found.ReadTimeout = 6000
while ($true) {
  try { $l = $found.ReadLine().Trim(); if ($l.StartsWith('$')) { Say $l } }
  catch [TimeoutException] { Say 'IDLE' }
  catch { Say 'LOST'; exit }
}
`;

// One NMEA sentence -> the useful part of it, or null. Sentences with a wrong checksum are dropped.
function parseNmea(line) {
  const m = /^\$([A-Z]{2})([A-Z]{3}),([^*]*)\*([0-9A-Fa-f]{2})/.exec(line);
  if (!m) return null;
  let sum = 0; const body = line.slice(1, line.indexOf('*'));
  for (let i = 0; i < body.length; i++) sum ^= body.charCodeAt(i);
  if (sum !== parseInt(m[4], 16)) return null;
  const f = m[3].split(',');
  const deg = (v, hemi) => { if (!v || !hemi) return null; const dot = v.indexOf('.'); const d = parseFloat(v.slice(0, dot - 2)); const min = parseFloat(v.slice(dot - 2)); if (!Number.isFinite(d) || !Number.isFinite(min)) return null; const x = d + min / 60; return hemi === 'S' || hemi === 'W' ? -x : x; };
  if (m[2] === 'GGA') {
    const quality = parseInt(f[5], 10) || 0;
    return { type: 'GGA', fix: quality > 0, lat: deg(f[1], f[2]), lon: deg(f[3], f[4]), sats: parseInt(f[6], 10) || 0, hdop: parseFloat(f[7]) || null, altitude: parseFloat(f[8]) };
  }
  if (m[2] === 'RMC') {
    const kn = parseFloat(f[6]); const course = parseFloat(f[7]);
    return { type: 'RMC', fix: f[1] === 'A', lat: deg(f[2], f[3]), lon: deg(f[4], f[5]), speed: Number.isFinite(kn) ? kn * 0.514444 : null, course: Number.isFinite(course) ? course : null };
  }
  return null;
}

class LocationLock {
  // store: has getSettings() / setSetting(). onState: the lock opened, closed or changed. onGps: news from the USB receiver.
  constructor({ store, onState, onGps, testPosition, testNmea }) {
    this.store = store; this.onState = onState || (() => {}); this.onGps = onGps || (() => {});
    this.testPosition = testPosition || null; this.testNmea = testNmea || null;
    this.until = 0; this.timer = null; this.fails = 0; this.blockedUntil = 0;
    this.source = null; this.gps = null; this.gpsState = { state: 'off' }; this.fix = null; this.lastSent = 0;
  }
  record() { return this.store.getSettings().locationLock || null; }
  // The way to be found is remembered. The time is not: it starts at 15 minutes every time, so a long time is always a choice.
  lastChoice() { const s = this.store.getSettings(); return { minutes: DEFAULT_MINUTES, source: s.locationSource === 'usb' ? 'usb' : 'wifi' }; }
  supported() { return process.platform === 'win32' || !!this.testPosition || !!this.testNmea; }
  unlocked() { return this.until > Date.now(); }
  status() {
    const r = this.record(); const on = this.unlocked();
    return { configured: !!r, unlocked: on, until: on && Number.isFinite(this.until) ? this.until : null, forever: on && !Number.isFinite(this.until), source: on ? this.source : null, minutes: on ? this.minutes : null, gps: on && this.source === 'usb' ? this.gpsState : null, last: this.lastChoice(), supported: this.supported(), since: r ? r.created : null };
  }

  // Turn location on (or change how it runs while it is on). minutes 0 = until turned off.
  open({ source, minutes } = {}) {
    const last = this.lastChoice();
    const src = source === 'usb' || source === 'wifi' ? source : this.source || last.source;
    const asked = cleanMinutes(minutes);
    // changing only the source while on keeps the time already running
    const keep = asked === null && this.unlocked();
    const mins = asked === null ? last.minutes : asked;
    this.store.setSetting('locationSource', src);
    if (keep) { if (src !== this.source || (src === 'usb' && !this.gps)) { this.stopGps(); this.source = src; if (src === 'usb') this.startGps(); } this.onState(this.status()); return this.status(); }
    this.until = mins === 0 ? Infinity : Date.now() + mins * 60000; this.minutes = mins;
    clearTimeout(this.timer); this.timer = null;
    if (mins !== 0) this.timer = setTimeout(() => this.lock(), mins * 60000 + 50);
    this.fails = 0;
    if (src !== this.source || (src === 'usb' && !this.gps)) { this.stopGps(); this.source = src; if (src === 'usb') this.startGps(); }
    this.onState(this.status());
    return this.status();
  }
  lock() {
    this.until = 0; clearTimeout(this.timer); this.timer = null;
    this.stopGps(); this.source = null;
    this.onState(this.status());
    return this.status();
  }
  // Used while location is on: switch source or change how long it stays on. No password needed, it is already unlocked.
  use(opts) { if (!this.unlocked()) return { ok: false, status: this.status() }; return { ok: true, status: this.open(opts || {}) }; }

  checkPassword(password) {
    const r = this.record(); if (!r) return false;
    if (Date.now() < this.blockedUntil) throw new Error(`Too many wrong tries. Wait ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} seconds.`);
    const ok = same(hash(password, r.salt), r.hash);
    if (!ok) { this.fails++; if (this.fails >= 5) { this.blockedUntil = Date.now() + Math.min(300, 30 * (this.fails - 4)) * 1000; } }
    return ok;
  }
  write(password) {
    const salt = crypto.randomBytes(16).toString('hex'); const rsalt = crypto.randomBytes(16).toString('hex');
    const code = newRecoveryCode();
    this.store.setSetting('locationLock', { v: 1, salt, hash: hash(password, salt), rsalt, rhash: hash(cleanCode(code), rsalt), created: new Date().toISOString() });
    return code;
  }
  static checkNew(password) {
    if (typeof password !== 'string' || password.length < 8) throw new Error('Use at least 8 characters.');
    if (password.length > 200) throw new Error('That password is too long.');
  }

  // First-time setup. Returns the recovery code, shown to the user once. Location is not turned on yet:
  // the user still chooses how to be found. A short pass lets them do that without typing the password again.
  setup(password) {
    if (this.record()) throw new Error('A location password is already set.');
    LocationLock.checkNew(password);
    const code = this.write(password);
    this.pass = Date.now() + 10 * 60000;
    return { recoveryCode: code, status: this.status() };
  }
  // Turn on with the password, or with the short pass given right after setup or recovery.
  unlock(password, opts) {
    if (!this.record()) throw new Error('Location is not set up yet.');
    const passOk = password == null && this.pass && Date.now() < this.pass;
    if (!passOk && !this.checkPassword(password)) return { ok: false, status: this.status() };
    this.pass = 0;
    return { ok: true, status: this.open(opts || {}) };
  }
  change(oldPassword, newPassword) {
    if (!this.checkPassword(oldPassword)) return { ok: false };
    LocationLock.checkNew(newPassword);
    return { ok: true, recoveryCode: this.write(newPassword) };
  }
  // Forgotten password: the printed recovery code sets a new one. A new code is made; the old one stops working.
  recover(code, newPassword) {
    const r = this.record(); if (!r) throw new Error('Location is not set up yet.');
    if (Date.now() < this.blockedUntil) throw new Error(`Too many wrong tries. Wait ${Math.ceil((this.blockedUntil - Date.now()) / 1000)} seconds.`);
    if (!same(hash(cleanCode(code), r.rsalt), r.rhash)) { this.fails++; if (this.fails >= 5) this.blockedUntil = Date.now() + 60000; return { ok: false }; }
    LocationLock.checkNew(newPassword);
    const fresh = this.write(newPassword);
    this.fails = 0; this.pass = Date.now() + 10 * 60000;
    return { ok: true, recoveryCode: fresh, status: this.status() };
  }
  remove(password) {
    if (!this.checkPassword(password)) return { ok: false };
    this.store.setSetting('locationLock', null);
    this.lock();
    return { ok: true };
  }

  // ---- USB receiver ----
  setGps(state) { this.gpsState = state; this.onGps({ ...state }); }
  startGps() {
    this.fix = null; this.partial = {};
    this.setGps({ state: 'searching' });
    if (this.testNmea) {
      // tests: replay a recorded file of sentences
      const lines = fs.readFileSync(this.testNmea, 'utf8').split(/\r?\n/).filter(Boolean); let i = 0;
      const t = setInterval(() => { if (i < lines.length) this.onGpsLine(lines[i++]); }, 120);
      this.gps = { kill: () => clearInterval(t) };
      return;
    }
    if (process.platform !== 'win32') { this.setGps({ state: 'unsupported' }); return; }
    let child;
    try { child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(GPS_SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { this.setGps({ state: 'failed' }); return; }
    this.gps = child; let buf = '';
    child.stdout.on('data', (d) => { buf += d.toString('latin1'); if (buf.length > 8192) buf = buf.slice(-2048); /* a receiver sending junk cannot fill memory */ let n; while ((n = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, n).trim(); buf = buf.slice(n + 1); if (line && this.gps === child) this.onGpsLine(line); } });
    child.on('error', () => { if (this.gps === child) { this.gps = null; this.setGps({ state: 'failed' }); } });
    child.on('exit', () => { if (this.gps === child) { this.gps = null; if (['searching', 'waiting', 'fix'].includes(this.gpsState.state)) this.setGps({ state: 'lost' }); } });
  }
  stopGps() {
    const g = this.gps; this.gps = null; this.fix = null;
    if (g) { try { g.kill(); } catch { /* already gone */ } }
    if (this.gpsState.state !== 'off') { this.gpsState = { state: 'off' }; }
  }
  // Whatever is plugged in is treated as untrusted: only short, well-formed GPS sentences with a correct checksum are read, and nothing is ever sent to the receiver.
  onGpsLine(line) {
    if (!this.unlocked() || line.length > 120) return;
    if (line === 'NOPORTS') return this.setGps({ state: 'no-receiver' });
    if (line.startsWith('NOGPS')) return this.setGps({ state: 'no-signal-from-ports', ports: line.slice(6) });
    if (line === 'LOST') return this.setGps({ state: 'lost' });
    if (line.startsWith('PORT ')) { const [, port, baud] = line.split(' '); this.port = port; return this.setGps({ state: 'waiting', port, baud: Number(baud) }); }
    if (line === 'IDLE') return;
    const s = parseNmea(line); if (!s) return;
    const p = this.partial;
    if (s.type === 'GGA') { p.sats = s.sats; p.hdop = s.hdop; p.gga = s.fix; if (s.fix && s.lat != null) { p.lat = s.lat; p.lon = s.lon; } }
    if (s.type === 'RMC') { p.rmc = s.fix; p.speed = s.speed; p.course = s.course; if (s.fix && s.lat != null) { p.lat = s.lat; p.lon = s.lon; } }
    const has = (p.gga || p.rmc) && p.lat != null && p.lon != null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0);
    if (!has) { if (this.gpsState.state !== 'waiting' || this.gpsState.sats !== p.sats) this.setGps({ state: 'waiting', port: this.port, sats: p.sats || 0 }); this.fix = null; return; }
    // a consumer receiver is good to a few meters under open sky; the spread value from the receiver scales that
    this.fix = { ok: true, lat: p.lat, lon: p.lon, accuracy: Math.max(4, Math.round((p.hdop || 1.5) * 5)), speed: p.speed, course: p.course, sats: p.sats || 0, time: Date.now() };
    if (Date.now() - this.lastSent >= 900 || this.gpsState.state !== 'fix') { this.lastSent = Date.now(); this.setGps({ state: 'fix', port: this.port, ...this.fix }); }
  }

  async position() {
    if (!this.unlocked()) return { ok: false, reason: 'locked' };
    if (this.source === 'usb') return this.fix ? { ...this.fix } : { ok: false, reason: 'gps-' + this.gpsState.state };
    if (this.testPosition) { const [lat, lon, accuracy] = this.testPosition.split(',').map(Number); return { ok: true, lat, lon, accuracy, time: Date.now() }; }
    if (process.platform !== 'win32') return { ok: false, reason: 'unsupported' };
    const r = await windowsPosition();
    if (!this.unlocked()) return { ok: false, reason: 'locked' };
    return r.ok ? { ...r, time: Date.now() } : r;
  }
}

module.exports = { LocationLock, parseNmea };

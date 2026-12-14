// Builds the Windows installer (setup .exe) from the packaged app folder.
//   node tools/package-win.mjs && node tools/build-installer.mjs
// Needs makensis (NSIS 3). On Ubuntu: apt-get install nsis. On Windows: install NSIS and put makensis on PATH.
// If signing details are set in the environment (see tools/sign-win.mjs), the app and the installer are signed.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { canSign, sign } from './sign-win.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, '..', 'release');
const src = path.join(releaseDir, `GoSeek-Offline-Maps-${pkg.version}-win-x64`);
const out = path.join(releaseDir, `GoSeek-Offline-Maps-Setup-${pkg.version}.exe`);
if (!fs.existsSync(path.join(src, 'GoSeek Offline Maps.exe'))) throw new Error('Run tools/package-win.mjs first.');

// sign the program before it goes into the installer, then the installer itself
if (canSign()) sign(path.join(src, 'GoSeek Offline Maps.exe'));
fs.rmSync(out, { force: true });
execFileSync('makensis', ['-V2', `-DVERSION=${pkg.version}`, `-DSRC=${src}`, `-DOUT=${out}`, `-DICON=${path.join(root, 'assets/icon.ico')}`, path.join(root, 'tools/installer.nsi')], { stdio: 'inherit' });
if (canSign()) sign(out); else console.log('not signed: no certificate configured (see tools/sign-win.mjs)');
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1), 'MB');

// Build the Windows app folder and zip it.
//   node tools/package-win.mjs [path-to-electron-win32-x64.zip]
// Without an argument it downloads the matching Electron build from the official
// Electron release page on GitHub. Output: ../release/GoSeek-Offline-Maps-<version>-win-x64.zip
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';
import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version;
const releaseDir = path.join(root, '..', 'release');
const name = `GoSeek-Offline-Maps-${pkg.version}-win-x64`;
const outDir = path.join(releaseDir, name);

execFileSync('node', [path.join(root, 'tools/build-renderer.mjs'), '--minify'], { stdio: 'inherit' });

let zip = process.argv[2];
if (!zip) {
  zip = path.join(os.tmpdir(), `electron-v${electronVersion}-win32-x64.zip`);
  if (!fs.existsSync(zip)) {
    const url = `https://github.com/electron/electron/releases/download/v${electronVersion}/electron-v${electronVersion}-win32-x64.zip`;
    console.log('downloading', url);
    execFileSync('curl', ['-fL', '--retry', '3', '-o', zip, url], { stdio: 'inherit' });
  }
}
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
execFileSync('unzip', ['-q', zip, '-d', outDir]);

// Keep only the English interface strings for the browser engine (saves space)
const locales = path.join(outDir, 'locales');
for (const f of fs.readdirSync(locales)) if (f !== 'en-US.pak') fs.rmSync(path.join(locales, f));

// The app itself: plain files under resources/app (no build step needed on Windows)
const appDir = path.join(outDir, 'resources', 'app');
fs.rmSync(path.join(outDir, 'resources', 'default_app.asar'), { force: true });
// the ZIP code areas are made by tools/build-zip-areas.mjs and must be in place before packaging
if (!fs.existsSync(path.join(root, 'assets', 'zip-areas.bin'))) { console.error('assets/zip-areas.bin is missing. Run: node tools/build-zip-areas.mjs'); process.exit(1); }
for (const dir of ['main', 'dist', 'assets']) fs.cpSync(path.join(root, dir), path.join(appDir, dir), { recursive: true });
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, description: pkg.description, main: pkg.main, author: pkg.author }, null, 2));

// Name, icon and version details on the program file
const exeSrc = path.join(outDir, 'electron.exe');
const exe = ResEdit.NtExecutable.from(fs.readFileSync(exeSrc), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const icon = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'assets/icon.ico')));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const groupId = groups.length ? groups[0].id : 1;
const lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, icon.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [maj, min, pat] = pkg.version.split('.').map(Number);
vi.setFileVersion(maj, min, pat, 0, lang); vi.setProductVersion(maj, min, pat, 0, lang);
vi.setStringValues({ lang, codepage: 1200 }, { FileDescription: 'GoSeek Offline Maps', ProductName: 'GoSeek Offline Maps', CompanyName: 'JTG Ventures', LegalCopyright: 'Map data © OpenStreetMap contributors', OriginalFilename: 'GoSeek Offline Maps.exe', InternalName: 'GoSeek Offline Maps' });
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(path.join(outDir, 'GoSeek Offline Maps.exe'), Buffer.from(exe.generate()));
fs.rmSync(exeSrc);

// Switch off the parts of the engine this app never uses, so the program file cannot be turned into a general script runner or debugged from outside.
await flipFuses(path.join(outDir, 'GoSeek Offline Maps.exe'), {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
});

// The how-to guide sits next to the program so it can be opened without starting the app
fs.copyFileSync(path.join(root, 'dist', 'guide.html'), path.join(outDir, 'How to use GoSeek Offline Maps.html'));

const zipOut = path.join(releaseDir, name + '.zip');
fs.rmSync(zipOut, { force: true });
execFileSync('zip', ['-q', '-r', '-9', zipOut, name], { cwd: releaseDir });
console.log('wrote', zipOut, (fs.statSync(zipOut).size / 1e6).toFixed(1), 'MB');

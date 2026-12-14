// Draw the app icon (assets/icon.png, assets/icon.ico) from assets/icon.svg.
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets');
// The GoSeek mark (blue shield with the broken status ring), shared with the GoSeek USA app.
// The master file is assets/icon.svg.
export const ICON_SVG = fs.readFileSync(path.join(assets, 'icon.svg'), 'utf8');

const png = (size) => new Resvg(ICON_SVG, { fitTo: { mode: 'width', value: size } }).render().asPng();
fs.writeFileSync(path.join(assets, 'icon.png'), png(512));

// ICO container holding PNG images (supported by Windows Vista and later)
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = sizes.map(png);
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header[e] = s === 256 ? 0 : s; header[e + 1] = s === 256 ? 0 : s; header[e + 2] = 0; header[e + 3] = 0;
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(images[i].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += images[i].length;
});
fs.writeFileSync(path.join(assets, 'icon.ico'), Buffer.concat([header, ...images]));
console.log('icon written');

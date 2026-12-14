// Builds the how-to guide as one self-contained HTML file (pictures inside), so it can be
// opened from the desktop, from the Start menu or from inside the app with no internet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let html = fs.readFileSync(path.join(root, 'guide/guide.html'), 'utf8');
html = html.replace(/\{\{img:([\w-]+)\}\}/g, (_m, name) => 'data:image/webp;base64,' + fs.readFileSync(path.join(root, 'guide/img', name + '.webp')).toString('base64'));
html = html.replace('{{logo}}', 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'assets/icon.svg')).toString('base64'));
html = html.replaceAll('{{version}}', pkg.version);
if (/\{\{/.test(html)) throw new Error('guide has an unfilled placeholder');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/guide.html'), html);
console.log('built dist/guide.html', Math.round(html.length / 1024), 'KB');

// Small N, E, S and W letters on the edges of the map. They move around the edge as the map is turned,
// so the edge a letter sits on is always that direction. The same letters are drawn inside a captured picture.
import { h } from '../dom.js';

const DIRS = [['N', 0], ['E', 90], ['S', 180], ['W', 270]];

// Put the four letters on the edge of a box of the given size, for a map turned by `bearing` degrees.
export function placeLetters(els, width, height, bearing, inset = 14) {
  const hw = Math.max(1, width / 2 - inset); const hh = Math.max(1, height / 2 - inset);
  DIRS.forEach(([, deg], i) => {
    const a = (deg - bearing) * Math.PI / 180; const vx = Math.sin(a); const vy = -Math.cos(a);
    const s = Math.min(Math.abs(vx) > 1e-6 ? hw / Math.abs(vx) : Infinity, Math.abs(vy) > 1e-6 ? hh / Math.abs(vy) : Infinity);
    els[i].style.left = `${(width / 2 + vx * s).toFixed(1)}px`; els[i].style.top = `${(height / 2 + vy * s).toFixed(1)}px`;
  });
}
export const makeLetters = () => DIRS.map(([letter]) => h('span', { class: 'edge-letter' + (letter === 'N' ? ' north' : ''), 'aria-hidden': 'true' }, letter));

// The letters on the main map. They sit under the panels and buttons and take no clicks.
export function initEdgeLetters(map) {
  const box = h('div', { id: 'edge-letters' }); const els = makeLetters(); box.append(...els);
  document.body.append(box);
  const place = () => placeLetters(els, box.clientWidth, box.clientHeight, map.getBearing());
  map.on('rotate', place); map.on('resize', place); window.addEventListener('resize', place);
  place();
}

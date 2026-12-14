// Ruler: click points on the map to measure straight-line distance.
import { app, units } from '../state.js';
import { $, h, icon, clear } from '../dom.js';
import { pathLength, formatDistance, bearing, formatBearing } from '../geo.js';

export function startMeasure(first) {
  if (app.mode === 'measure') return stopMeasure();
  if (app.mode === 'route') app.hooks.closeSheet();
  app.hooks.closeSheet();
  app.mode = 'measure';
  const hud = $('#hud');
  const map = app.view.map;
  map.doubleClickZoom.disable();
  const editor = app.view.startEditor({ points: first ? [first] : [], dashed: true, labels: true, color: 'blue', onChange: draw, onState: () => { if (app.mode === 'measure') draw(); } });
  const onDbl = (e) => { e.preventDefault(); editor.setAdding(false); draw(); };
  map.on('dblclick', onDbl);
  app.hooks.measureCleanup = () => { map.off('dblclick', onDbl); };

  function draw() {
    const pts = editor.points;
    const total = pathLength(pts);
    const u = units();
    let rest;
    if (pts.length === 0) rest = 'Click the map to start measuring';
    else if (pts.length === 1) rest = 'Click the next point';
    else rest = `${pts.length} points${pts.length === 2 ? `, bearing ${formatBearing(bearing(pts[0], pts[1]))}` : ''}${editor.adding ? '. Double-click or press Esc to stop adding points.' : ''}`;
    clear(hud).append(
      h('div', null, h('div', { class: 'big' }, pts.length > 1 ? formatDistance(total, u) : 'Measure distance'), h('div', { class: 'rest' }, rest)),
      h('div', { class: 'tools' },
        h('button', { class: 'btn sm', title: 'Remove the last point', disabled: !pts.length, onClick: () => { editor.undo(); editor.setAdding('free'); draw(); } }, icon('undo-2'), 'Undo'),
        pts.length > 1 ? h('button', { class: 'btn sm', title: 'Keep this path as a route', onClick: () => { const stops = pts.map((p) => ({ lat: p.lat, lon: p.lon })); stopMeasure(); app.hooks.openRoute(null, stops); } }, icon('route'), 'Make route') : null,
        h('button', { class: 'btn sm primary', onClick: stopMeasure }, 'Done')));
    hud.hidden = false;
  }
  draw();
  syncChip();
}

export function stopMeasure() {
  if (app.mode !== 'measure') return;
  app.mode = null;
  app.view.stopEditor();
  if (app.hooks.measureCleanup) { app.hooks.measureCleanup(); app.hooks.measureCleanup = null; }
  $('#hud').hidden = true;
  syncChip();
}

function syncChip() { const chip = document.querySelector('[data-chip="measure"]'); if (chip) chip.setAttribute('aria-pressed', String(app.mode === 'measure')); }

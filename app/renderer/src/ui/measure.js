// Ruler: click points on the map to measure straight-line distance.
import { api } from '../api.js';
import { app, units, reloadData } from '../state.js';
import { $, h, icon, clear, modal, toast } from '../dom.js';
import { pathLength, formatDistance, bearing, formatBearing } from '../geo.js';

export function startMeasure(first) {
  if (app.mode === 'measure') return closeMeasure();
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
        pts.length > 1 ? h('button', { class: 'btn sm', title: 'Keep this path, exactly as measured, as a saved route', onClick: closeMeasure }, icon('save'), 'Save as route') : null,
        h('button', { class: 'btn sm primary', title: pts.length > 1 ? 'Finish measuring. You are asked whether to save this path.' : 'Close the measure tool', onClick: closeMeasure }, 'Done')));
    hud.hidden = false;
  }
  draw();
  syncChip();
}

// Leaving the measure tool. A path of two or more points is never thrown away silently: the person is asked whether to
// keep it as a route. Resolves true when measuring has ended (saved or not), false when they chose to keep measuring.
let asking = null;
export function closeMeasure() {
  if (app.mode !== 'measure') return Promise.resolve(true);
  const editor = app.view.editor; const pts = editor ? editor.points.map((p) => ({ lat: p.lat, lon: p.lon })) : [];
  if (pts.length < 2) { stopMeasure(); return Promise.resolve(true); }
  if (asking) return asking;
  asking = new Promise((resolve) => {
    let answer = null; const meters = pathLength(pts); const dist = formatDistance(meters, units());
    const was = editor.adding; if (was) editor.setAdding(false); // no line follows the mouse while the question is up
    const fallback = `Measured path, ${dist}`;
    const input = h('input', { class: 'input', id: 'measure-name', value: fallback, maxLength: 80, 'aria-label': 'Route name', onKeydown: (e) => { if (e.key === 'Enter') { answer = 'save'; m.close(); } } });
    const m = modal({
      title: 'Save this measurement?', narrow: true,
      content: [
        h('p', null, `You measured ${dist} across ${pts.length} points. Save it as a route to keep it on the map and in your saved routes.`),
        h('label', { class: 'field' }, h('span', null, 'Route name'), input),
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }),
          h('button', { class: 'btn', id: 'measure-discard', title: 'Clear this measurement', onClick: () => { answer = 'discard'; m.close(); } }, 'Don\'t save'),
          h('button', { class: 'btn primary', id: 'measure-save', onClick: () => { answer = 'save'; m.close(); } }, icon('save'), 'Save as route')),
      ],
      onClose: async () => {
        asking = null;
        if (answer === 'save') {
          // kept exactly as measured: straight lines through every point, with the points in between as bends
          const stops = pts.map((p, i) => ({ lat: p.lat, lon: p.lon, via: i > 0 && i < pts.length - 1 }));
          try {
            await api('routes:save', { name: input.value.trim() || fallback, color: 'blue', mode: 'drive', style: 'draw', stops, distance_m: meters, duration_s: null, path: null });
            stopMeasure(); await reloadData(); toast('Saved to your routes');
          } catch (e) { toast('The route could not be saved'); if (was) editor.setAdding(was); return resolve(false); }
          return resolve(true);
        }
        if (answer === 'discard') { stopMeasure(); return resolve(true); }
        if (was && app.mode === 'measure') editor.setAdding(was);
        resolve(false);
      },
    });
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
  return asking;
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

// Route planner: type or click a start and a finish, add stops, pick a course, and get a line that
// follows the roads with distance, time, arrival time and turn-by-turn directions. Other ways to
// go are drawn on the map with their times. Or draw the line yourself.
import { api } from '../api.js';
import { app, units, coordFormat, reloadData, showSheet, closeSheet } from '../state.js';
import { h, icon, toast, confirmDialog, debounce } from '../dom.js';
import { bearing, pathLength, formatDistance, formatBearing, formatDuration, formatCoord } from '../geo.js';
import { COLORS } from '../catalog.js';
import { toGpx } from '../gpx.js';
import { lookup } from './search.js';
import { docHtml, esc, today } from '../printdoc.js';
import { startCapture, stopCapture } from './capture.js';
import { closeMeasure } from './measure.js';

const MODES = { drive: { label: 'Drive', icon: 'car', mph: 45 }, bike: { label: 'Bike', icon: 'bike', mph: 10 }, walk: { label: 'Walk', icon: 'footprints', mph: 3 } };
// Courses: how the line between your stops is chosen.
const COURSES = [
  ['fast', 'Fastest', 'zap', 'The quickest way by road.'],
  ['highway', 'Mainly highways', 'milestone', 'Stays on freeways and main roads as much as it can.'],
  ['back', 'Back roads', 'trees', 'Keeps off freeways and uses smaller roads.'],
  ['quiet', 'Less traveled', 'leaf', 'Avoids freeways and busy main roads. Slower and quieter.'],
  ['draw', 'Draw my own', 'pencil', 'You shape the line yourself, on or off the road.'],
];
const COURSE_LABEL = Object.fromEntries(COURSES.map(([k, l]) => [k, l]));
const ROAD_COURSES = ['fast', 'highway', 'back', 'quiet'];
const REASONS = {
  'no-map': 'Road directions need a street-level map of this area. Download one in Settings, Maps. Showing a straight line for now.',
  'no-road': 'One of these points has no road nearby in your downloaded maps. Showing a straight line for that part.',
  'far-from-road': 'One of these points is too far from a road. Showing a straight line for that part.',
  'no-way': 'No way by road was found for part of this route. Showing a straight line for that part.',
  error: 'Directions could not be worked out for part of this route. Showing a straight line for that part.',
};
const TURN_ICONS = { left: 'corner-up-left', right: 'corner-up-right', 'slight-left': 'corner-up-left', 'slight-right': 'corner-up-right', 'ramp-left': 'corner-up-left', 'ramp-right': 'corner-up-right', start: 'navigation-2', finish: 'flag', stop: 'circle-dot', straight: 'arrow-up' };
const EXPORT_TIP = 'Export this route: turn-by-turn directions as a PDF, a GPX file for GPS units, or a picture of the map';
const clock = (secondsFromNow) => new Date(Date.now() + secondsFromNow * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// route: existing saved route, or null for a new one. seed: stops to start with.
// draft: a route that was closed before it was saved, brought back as it was.
export async function openRoutePlanner(route, seed = [], { finishPinned = false, draft = null } = {}) {
  const canRoute = await api('routes:ready');
  // whatever is open is closed first, so its closing never takes this planner's markers and line with it
  closeSheet();
  let r = draft ? { ...draft, stops: draft.stops.map((s) => ({ ...s })) } : route
    ? { ...route, style: route.style || 'draw', stops: route.stops.map((s) => ({ ...s })), noStart: false, noFinish: false }
    // a new route may begin with only a start, only a finish (finishPinned), both, or nothing
    : { id: null, name: '', color: 'blue', mode: 'drive', style: canRoute ? 'fast' : 'draw', stops: seed.map((s) => ({ ...s })), path: null, noStart: seed.length === 0 || (seed.length === 1 && finishPinned), noFinish: seed.length === 0 || (seed.length === 1 && !finishPinned) };
  let dirty = draft ? true : !route && seed.length > 0;
  let result = null; // the answer for the chosen course
  let notice = null; // why part of the route is a straight line
  let working = false; let token = 0; let showSteps = false; let moved = false;
  let adjusting = false; // Adjust route is on: the bending dots and the Bend buttons are showing
  const cache = new Map(); // answers already worked out for these stops, by course
  let others = {}; // course -> answer, for the other ways to go
  app.mode = 'route';
  app.view.select(null);
  document.querySelector('#btn-route').classList.add('on');

  const list = h('ul', { class: 'stops' });
  const totals = h('div'); const hint = h('div'); const courseBox = h('div', { class: 'courses' }); const actions = h('div', { class: 'btn-row tight' }); const stepsBox = h('div');
  const nameInput = h('input', { class: 'title-input', placeholder: 'New route', value: r.name, maxLength: 120, 'aria-label': 'Route name', onInput: (e) => { r.name = e.target.value; dirty = true; } });
  const swatches = h('div', { class: 'swatches' });
  const modeSeg = h('div', { class: 'seg' });
  const saveBtn = h('button', { class: 'btn primary grow', onClick: save }, icon('save'), 'Save route');
  // shown once the route exists on this computer, which includes the moment after it is first saved
  const deleteBtn = h('button', { class: 'btn danger', id: 'btn-delete-route', title: 'Delete route', hidden: !(route || r.id), onClick: async () => {
    if (!(await confirmDialog({ title: `Delete "${r.name || 'this route'}"?`, message: 'The saved route is removed from this computer. It cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    if (r.id) await api('routes:delete', r.id);
    dirty = false; closeSheet(); await reloadData(); toast('Route deleted');
  } }, icon('trash-2'));

  const editor = app.view.startEditor({
    points: r.stops, lettered: true, color: r.color, routeId: r.id, noStart: r.noStart, noFinish: r.noFinish, handles: true,
    onChange: (pts) => { r.stops = pts.map((p) => ({ ...p })); r.noStart = editor.noStart; r.noFinish = editor.noFinish; dirty = true; moved = true; plan(); draw(); },
    onState: () => draw(),
  });
  editor.onPickAlt = (key) => setStyle(key);
  // the dot under the mouse on the map points at its stretch in the list
  editor.onHot = (range) => { for (const li of list.querySelectorAll('li.leg')) li.classList.toggle('hot', !!range && Number(li.dataset.from) === range[0]); };
  if (route && route.path && route.style !== 'draw') editor.setLine(route.path, null);

  // where: 'start' | 'finish' | 'stop' | undefined (a place picked from search: fills the start, then the finish, then adds stops)
  // Each of the three only ever makes its own kind of point. A stop is numbered and goes after the other stops and
  // before the finish, whether or not the route has a start or a finish yet. It is never shown as the finish.
  const addPoint = (p, where) => {
    const point = { lat: p.lat, lon: p.lon, name: p.name, placeId: p.placeId, via: false };
    const kind = where || (editor.noStart ? 'start' : editor.noFinish ? 'finish' : 'stop');
    if (kind === 'start') editor.setStart(point); else if (kind === 'finish') editor.setFinish(point); else editor.addStop(point);
    // The map moves only when the new point is not already in view (a typed address far away).
    // A point picked on the map itself is in view, and the map stays where the person left it.
    const map = app.view.map; const at = map.project([point.lon, point.lat]); const pad = app.view.padding(); const box = map.getCanvas().getBoundingClientRect();
    const inView = at.x > (pad.left || 0) + 10 && at.x < box.width - (pad.right || 0) - 10 && at.y > (pad.top || 0) + 10 && at.y < box.height - (pad.bottom || 0) - 10;
    if (!inView) app.view.fitPoints(editor.points, Math.max(11, map.getZoom()));
  };
  app.hooks.routeAdd = addPoint;

  const byRoad = () => r.style !== 'draw';
  const realStops = () => r.stops.map((s, i) => ({ s, i })).filter((x) => !x.s.via);
  // a route can be saved, exported and reversed once it has both a start and a finish
  const ready = () => !editor.noStart && !editor.noFinish && realStops().length >= 2;
  // i: where the point is in r.stops
  function stopName(s, i) { if (s.name) return s.name; const role = editor.role(i); return role === 'start' ? 'Start point' : role === 'finish' ? 'Finish point' : editor.roleName(i); }

  // ---- directions ----
  const sig = () => `${r.mode}|${r.stops.map((s) => `${s.lat.toFixed(6)},${s.lon.toFixed(6)}${s.via ? 'v' : ''}`).join(';')}`;
  async function compute(style) {
    const key = `${sig()}|${style}`;
    if (cache.has(key)) return cache.get(key);
    let res;
    try { res = await api('routes:compute', r.stops.map((s) => ({ lat: s.lat, lon: s.lon, via: !!s.via })), r.mode, style); } catch (e) { res = { failed: true, reason: 'error' }; }
    if (res && !res.failed && !res.partial) { if (cache.size > 24) cache.clear(); cache.set(key, res); }
    return res;
  }
  const alike = (a, b) => Math.abs(a.meters - b.meters) < Math.max(30, a.meters * 0.004) && Math.abs(a.seconds - b.seconds) < Math.max(10, a.seconds * 0.01);
  function showOthers() {
    if (!result || !byRoad()) { editor.setAlternates([], null); return; }
    const shown = [result]; const alts = [];
    for (const key of ROAD_COURSES) {
      const o = others[key]; if (!o || key === r.style || o.failed || o.partial) continue;
      if (shown.some((x) => alike(x, o))) continue;
      shown.push(o); alts.push({ key, line: o.line, label: `${formatDuration(o.seconds)}, ${COURSE_LABEL[key]}` });
    }
    editor.setAlternates(alts, `${formatDuration(result.seconds)}, ${COURSE_LABEL[r.style]}`);
  }
  const plan = debounce(async () => {
    const mine = ++token;
    others = {};
    if (!byRoad() || r.stops.length < 2) { result = null; notice = null; working = false; editor.setLine(null); draw(); return; }
    working = true; editor.setPending(); draw();
    const style = r.mode === 'drive' ? r.style : 'fast';
    const res = await compute(style);
    if (mine !== token) return;
    working = false;
    if (!res || res.failed) { result = null; notice = REASONS[res && res.reason] || REASONS.error; editor.setLine(!moved && route && route.path ? route.path : null); }
    else { result = res; notice = res.partial ? REASONS[res.reason] || REASONS.error : null; editor.setLine(res.line, res.legs.map((l) => [l.from, l.to])); }
    showOthers(); draw();
    // the other ways to go, one after another, so their times can be compared on the map
    if (!result || result.partial || r.mode !== 'drive') return;
    for (const key of ROAD_COURSES) {
      if (key === r.style) continue;
      if (result.meters > 400000 && (key === 'back' || key === 'quiet')) continue; // too slow to compare on very long trips
      const o = await compute(key);
      if (mine !== token) return;
      others[key] = o; showOthers(); draw();
    }
  }, 140);

  function totalsNow() {
    if (byRoad() && result) return { meters: result.meters, seconds: result.seconds };
    const meters = pathLength(r.stops);
    return { meters, seconds: (meters / 1609.344 / MODES[r.mode].mph) * 3600 };
  }

  // ---- typed stops ----
  let openSuggest = null;
  function suggestFor(input, row, onPick) {
    let box = null; let items = []; let active = 0; let seq = 0;
    const close = () => { if (box) box.remove(); box = null; if (openSuggest === close) openSuggest = null; };
    const paint = () => {
      if (!items.length) return close();
      if (!box) { box = h('ul', { class: 'suggest', role: 'listbox' }); row.after(box); if (openSuggest && openSuggest !== close) openSuggest(); openSuggest = close; }
      box.replaceChildren(...items.map((it, i) => h('li', null, h('button', { class: i === active ? 'active' : '', onMousedown: (e) => { e.preventDefault(); pick(it); } }, icon(it.icon || 'map-pin'), h('span', null, it.name, h('span', { class: 's' }, it.sub || ''))))));
    };
    const pick = (it) => { close(); delete input.dataset.dirty; input.blur(); onPick(it.me ? { lat: app.view.me.lat, lon: app.view.me.lon, name: 'My location' } : { lat: it.lat, lon: it.lon, name: it.name, placeId: it.placeId }); };
    const run = debounce(async () => {
      const mine = ++seq; const text = input.value;
      if (text.trim().length < 2) { items = app.view.me ? [{ me: true, name: 'My location', sub: 'The blue dot', icon: 'locate' }] : []; active = 0; return paint(); }
      for (let round = 0; round < 200; round++) { // a zoomed-out map means a wide area to read: keep asking until it is all read
        const found = await lookup(text);
        if (mine !== seq || document.activeElement !== input) return;
        items = found; active = 0; paint();
        if (!found.more) return;
        await new Promise((res) => setTimeout(res, 250));
        if (mine !== seq) return;
      }
    }, 130);
    input.addEventListener('input', () => { input.dataset.dirty = '1'; run(); });
    input.addEventListener('focus', () => { input.select(); if (!input.value && app.view.me) run(); });
    input.addEventListener('blur', () => setTimeout(close, 140));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; paint(); }
      else if (e.key === 'Enter') { if (items.length) { e.preventDefault(); pick(items[active]); } }
      else if (e.key === 'Escape') { e.stopPropagation(); close(); delete input.dataset.dirty; input.blur(); draw(); }
    });
  }

  function stopRow({ letter, cls, role, value, placeholder, coords, onPick, tools }) {
    const input = h('input', { class: 'stop-input', type: 'text', value: value || '', placeholder, spellcheck: false, autocomplete: 'off', 'aria-label': role, title: 'Type a place or an address, or click the map' });
    const row = h('li', { class: 'stop' },
      h('span', { class: 'letter' + cls, style: { background: COLORS[r.color] } }, letter),
      h('span', { style: { minWidth: 0 } }, h('div', { class: 'role' }, role), input, coords ? h('div', { class: 's' }, coords) : null),
      h('span', { class: 'tools' }, tools || null));
    suggestFor(input, row, onPick);
    return row;
  }

  const TYPE_HERE = 'Type a place or address, or click the map';
  // The line between two rows: how far and how long that stretch is, and the buttons that bend it.
  function legRow(prev, i) {
    const u = units(); const s = r.stops[i]; const shaped = i - prev - 1; let text;
    if (byRoad() && result) {
      let m = 0; let sec = 0; let straight = false;
      for (let j = prev; j < i; j++) { const leg = result.legs[j]; if (leg) { m += leg.meters; sec += leg.seconds; straight = straight || leg.straight; } }
      text = `${formatDistance(m, u)}, ${formatDuration(sec)}${straight ? ' (straight line)' : ''}`;
    } else if (byRoad() && working) text = 'Finding the way';
    else { const m = pathLength(r.stops.slice(prev, i + 1)); text = shaped ? formatDistance(m, u) : `${formatDistance(m, u)}, bearing ${formatBearing(bearing(r.stops[prev], s))}`; }
    const stretch = `${editor.roleName(prev)} to ${editor.roleName(i)}`;
    const bending = editor.adding === 'bend' && editor.bendLeg && editor.bendLeg[0] === prev;
    let tools = null;
    if (!byRoad()) tools = shaped > 0 ? h('button', { class: 'link', title: 'Remove the shaping points on this stretch', onClick: () => editor.clearShaping(prev, i) }, 'Put back') : null;
    else if (bending) tools = [h('span', { class: 'leg-note' }, 'Now click the road it should pass'), h('button', { class: 'link', title: 'Leave this stretch as it is', onClick: () => editor.setAdding(false) }, 'Cancel')];
    else if (result && !working && (!editor.adding || editor.adding === 'ends')) tools = [
      adjusting ? h('button', { class: 'link bend', title: `Send the stretch from ${stretch} another way. Press this, then click the road it should pass. You can also drag its blue dot on the map.`, onClick: () => editor.startBend(prev, i) }, icon('move'), shaped > 0 ? 'Bend again' : 'Bend') : null,
      shaped > 0 ? h('button', { class: 'link', title: `Remove the bend. ${stretch} goes back to the usual way.`, onClick: () => editor.clearShaping(prev, i) }, 'Put back') : null];
    const li = h('li', { class: 'leg' + (bending ? ' bending' : ''), 'data-from': String(prev) }, h('span', { class: 'leg-text' }, text + (byRoad() && shaped > 0 ? ', bent' : '')), tools);
    if (byRoad() && adjusting) { li.addEventListener('mouseenter', () => editor.setHot([prev, i])); li.addEventListener('mouseleave', () => editor.setHot(null)); }
    return li;
  }

  // Rows, top to bottom: the start (filled or waiting), the stops 1, 2, 3, a stop being added, the finish (filled or waiting).
  function drawList() {
    const stops = realStops(); const count = stops.length;
    editor.setHot(null);
    list.replaceChildren();
    const waiting = (role, extra) => stopRow({ letter: role === 'Start' ? 'S' : 'F', cls: role === 'Start' ? ' start' : ' finish', role, value: '', placeholder: TYPE_HERE, coords: extra || null, onPick: (p) => addPoint(p, role === 'Start' ? 'start' : 'finish') });
    const newStop = () => stopRow({ letter: '+', cls: '', role: 'New stop', value: '', placeholder: TYPE_HERE, onPick: (p) => addPoint(p, 'stop'), tools: h('button', { class: 'icon-btn sm', title: 'Cancel', onClick: () => editor.setAdding(false) }, icon('x')) });
    if (editor.noStart) list.append(waiting('Start'));
    stops.forEach(({ s, i }, k) => {
      const role = editor.role(i); const title = editor.roleName(i);
      if (k > 0) list.append(legRow(stops[k - 1].i, i));
      // a stop being added shows as an empty row where it will go: after the other stops, just before the finish
      if (role === 'finish' && editor.adding === 'stop') list.append(newStop(), h('li', { class: 'leg' }, ''));
      list.append(stopRow({
        letter: role === 'start' ? 'S' : role === 'finish' ? 'F' : title.replace('Stop ', ''), cls: role === 'start' ? ' start' : role === 'finish' ? ' finish' : '', role: title,
        value: stopName(s, i), placeholder: 'Type a place or address', coords: formatCoord(s.lat, s.lon, coordFormat()),
        onPick: (p) => editor.replace(i, { lat: p.lat, lon: p.lon, name: p.name, placeId: p.placeId, via: false }),
        tools: [
          h('button', { class: 'icon-btn sm', title: 'Move up', disabled: k === 0, onClick: () => editor.move(i, stops[k - 1].i) }, icon('arrow-up')),
          h('button', { class: 'icon-btn sm', title: 'Move down', disabled: k === count - 1, onClick: () => editor.move(i, stops[k + 1].i) }, icon('arrow-down')),
          h('button', { class: 'icon-btn sm', title: role === 'start' ? 'Clear the start' : role === 'finish' ? 'Clear the finish' : 'Remove this stop', onClick: () => editor.remove(i) }, icon('x'))],
      }));
    });
    if (editor.noFinish) {
      if (editor.adding === 'stop') list.append(newStop());
      // with stops in and no finish yet, one press makes the last stop the finish
      const last = count ? stops[count - 1] : null;
      const endHere = last && count > 1 && editor.role(last.i) === 'stop' ? h('button', { class: 'link', id: 'end-at-last', title: `Make ${editor.roleName(last.i)} the finish of this route`, onClick: () => editor.endAtLastStop() }, `Or end the route at ${editor.roleName(last.i)}`) : null;
      list.append(waiting('Finish', endHere));
    }
  }

  function draw() {
    const u = units(); const count = realStops().length;
    // On a route that follows the roads, the bending dots and Bend buttons stay out of sight until Adjust route is pressed.
    // A route drawn by hand is shaped with its dots, so there they always show.
    if (!byRoad() || count < 2) adjusting = false;
    editor.setDots(!byRoad() || adjusting);
    // courses, each with its time once known
    courseBox.replaceChildren(...COURSES.map(([key, label, ic, tip]) => {
      const off = key !== 'draw' && (!canRoute || (key !== 'fast' && r.mode !== 'drive'));
      const known = key === r.style ? (byRoad() ? result : null) : others[key];
      return h('button', { class: 'course', 'aria-pressed': String(r.style === key), disabled: off, title: !canRoute && key !== 'draw' ? 'Needs a street-level map. Download one in Settings, Maps.' : off ? 'This course is for driving.' : tip, onClick: () => setStyle(key) },
        icon(ic), h('span', null, label), known && !known.failed && !known.partial && count > 1 ? h('span', { class: 'tm' }, formatDuration(known.seconds)) : null);
    }));
    // leave the rows alone while someone is typing in one of them
    const el = document.activeElement;
    const inBox = el && el.classList && el.classList.contains('stop-input') && list.contains(el);
    const typing = inBox && el.dataset.dirty;
    if (!typing) {
      drawList();
      // the rows were rebuilt: put the cursor back in the box it was in
      if (inBox) { const again = [...list.querySelectorAll('.stop-input')].find((x) => x.getAttribute('aria-label') === el.getAttribute('aria-label')); if (again) again.focus(); }
    }
    // what to do next
    let message; let quiet = false; const all = realStops(); const lastStop = all.length ? editor.roleName(all[all.length - 1].i) : '';
    if (editor.adding === 'stop') message = 'Type the stop in the new row, or click the map where it goes. Press Esc to cancel.';
    else if (editor.adding === 'bend' && editor.bendLeg) message = `Bending ${editor.roleName(editor.bendLeg[0])} to ${editor.roleName(editor.bendLeg[1])}. Click the road this stretch should pass, or drag its blue dot. Press Esc to cancel.`;
    else if (editor.adding === 'draw') message = 'Click along the way you want to go. Each click bends the line. Double-click, press Esc or press Done when you are finished.';
    else if (count === 0) message = 'Type your start and finish, or click them on the map. You can also click one of your pins.';
    else if (editor.noStart && editor.noFinish) message = 'Your stops are in. Now type or click your start, then your finish.';
    else if (editor.noStart) message = 'Now type or click where you start.';
    else if (editor.noFinish) message = count === 1 ? 'Start is set. Now type or click your finish.' : `Now type or click your finish. Until then the route is drawn as far as ${lastStop}.`;
    else if (adjusting) message = 'Adjusting the route. Press Bend beside a stretch in the list, then click the road it should pass. Or drag that stretch\'s blue dot on the map. The dots are not stops. Press Done adjusting when you are finished.';
    else if (notice) message = notice;
    else { quiet = true; message = byRoad() ? 'Other ways to go are drawn faintly with their times: click one to take it. To send part of the route down a road of your choice, press Adjust route.' : 'Drag the small dots to shape your line, or press Draw path and click it out point by point.'; }
    hint.replaceChildren(h('div', { class: 'hint' + (quiet ? ' quiet' : '') }, icon(notice && count > 1 && !editor.adding ? 'triangle-alert' : 'info'), h('span', null, message)));
    const placing = ['stop', 'draw', 'bend'].includes(editor.adding);
    actions.replaceChildren(...(count < 1 ? [] : [
      // While a stop is being added the button stays put and shows it is on, so a double-click cannot cancel it.
      // Cancel with the X on the new row, or Esc.
      editor.adding === 'draw'
        ? h('button', { class: 'btn primary', onClick: () => editor.finishDrawing() }, icon('check'), 'Done drawing')
        : editor.adding === 'stop'
          ? h('button', { class: 'btn primary', disabled: true }, icon('plus'), 'Now click the map')
          : h('button', { class: 'btn', title: 'Add a stop. It goes after your other stops and before the finish.', disabled: editor.adding === 'bend', onClick: () => { editor.setAdding('stop'); setTimeout(() => { const box = list.querySelector('.stop-input[aria-label="New stop"]'); if (box) box.focus(); }, 30); } }, icon('plus'), 'Add stop'),
      !byRoad() && !placing && ready() ? h('button', { class: 'btn', title: 'Click out the line point by point', onClick: () => editor.setAdding('draw') }, icon('pencil'), 'Draw path') : null,
      !placing && count > 1 && !adjusting ? h('button', { class: 'btn', title: 'Turn the route around: it runs from the finish back to the start', onClick: () => editor.reverse() }, icon('undo-2'), 'Reverse') : null,
      // a quiet extra, off to the side: most routes never need it
      byRoad() && count > 1 && editor.adding !== 'stop' && editor.adding !== 'draw' ? (adjusting
        ? h('button', { class: 'btn primary', id: 'btn-adjust', title: 'Hide the dots and the Bend buttons. Your changes stay.', onClick: () => { adjusting = false; draw(); } }, icon('check'), 'Done adjusting')
        : h('button', { class: 'btn quiet', id: 'btn-adjust', title: 'Send part of the route down a road of your choice. Shows a blue dot and a Bend button for each stretch.', disabled: !result || working, onClick: () => { adjusting = true; draw(); } }, icon('move'), 'Adjust route')) : null,
    ].filter(Boolean)));
    // totals
    const t = totalsNow(); r.distance_m = t.meters; r.duration_s = t.seconds;
    const between = all.filter((x) => editor.role(x.i) === 'stop').length; const whole = ready();
    totals.replaceChildren(...(count > 1 ? [h('div', { class: 'totals' },
      h('span', { class: 'big' }, working ? 'Finding the way' : formatDuration(t.seconds)),
      working ? null : h('span', { class: 'rest' }, `${formatDistance(t.meters, u)}${whole ? '' : ' so far'}${byRoad() && result ? `, ${COURSE_LABEL[r.style].toLowerCase()}` : ` at ${u === 'km' ? Math.round(MODES[r.mode].mph * 1.609) + ' km/h' : MODES[r.mode].mph + ' mph'}, straight lines`}${between > 0 ? `, ${between} ${between === 1 ? 'stop' : 'stops'}` : ''}`,
        byRoad() && result && whole ? h('span', { class: 'eta' }, `Leave now, arrive about ${clock(t.seconds)}`) : null))] : []));
    // turn-by-turn
    const steps = byRoad() && result ? result.steps : [];
    stepsBox.replaceChildren(...(steps.length ? [
      h('button', { class: 'steps-toggle', 'aria-expanded': String(showSteps), onClick: () => { showSteps = !showSteps; draw(); } }, icon('list'), h('span', null, `Steps, ${steps.length}`), icon(showSteps ? 'chevron-down' : 'chevron-right')),
      showSteps ? h('ol', { class: 'steps' }, steps.map((s) => h('li', null, h('button', { title: 'Show this turn on the map', onClick: () => app.view.flyTo(s.at[1], s.at[0], Math.max(app.view.map.getZoom(), 15)) }, icon(TURN_ICONS[s.kind] || 'arrow-up'), h('span', { class: 't' }, s.text), s.meters > 0 ? h('span', { class: 'd' }, formatDistance(s.meters, u)) : null)))) : null,
    ].filter(Boolean) : []));
    modeSeg.replaceChildren(...Object.entries(MODES).map(([key, m]) => h('button', { 'aria-pressed': String(r.mode === key), title: m.label, onClick: () => { r.mode = key; if (key !== 'drive' && r.style !== 'draw' && r.style !== 'fast') r.style = 'fast'; dirty = true; plan(); draw(); } }, icon(m.icon), m.label)));
    swatches.replaceChildren(...Object.entries(COLORS).map(([key, hex]) => h('button', { class: 'swatch', title: key, 'aria-pressed': String(r.color === key), style: { background: hex, color: hex }, onClick: () => { r.color = key; dirty = true; editor.setColor(key); draw(); } }, r.color === key ? h('span', { style: { color: '#fff', display: 'grid' } }, icon('check')) : null)));
    // saving and exporting wait for a start and a finish
    saveBtn.disabled = !whole || working; saveBtn.title = whole ? '' : 'Set a start and a finish to save this route';
    const exportBtn = document.getElementById('btn-export'); if (exportBtn) { exportBtn.disabled = !whole || working; exportBtn.title = whole ? EXPORT_TIP : 'Set a start and a finish to export this route'; }
  }

  function setStyle(key) {
    if (r.style === key) return;
    const was = r.style; r.style = key; dirty = true;
    // a long hand-drawn line has too many shaping points to make sense as a road route: keep the stops, drop the shaping
    if (was === 'draw' && key !== 'draw' && r.stops.filter((s) => s.via).length > 12) { editor.clearShaping(0, r.stops.length); return; }
    if (editor.adding === 'draw') editor.setAdding(false);
    // switching between road courses that are already worked out is instant
    const ready = key !== 'draw' && others[key] && !others[key].failed && !others[key].partial ? others[key] : null;
    if (ready && result) {
      others[was] = result; result = ready; delete others[key]; notice = null;
      editor.setLine(result.line, result.legs.map((l) => [l.from, l.to])); showOthers(); draw(); return;
    }
    plan(); draw();
  }

  async function save() {
    const stops = realStops(); if (!ready()) return;
    if (!r.name.trim()) { r.name = `${stopName(stops[0].s, stops[0].i)} to ${stopName(stops[stops.length - 1].s, stops[stops.length - 1].i)}`; nameInput.value = r.name; }
    const t = totalsNow();
    const { noStart, noFinish, ...plain } = r;
    const saved = await api('routes:save', { ...plain, name: r.name.trim(), distance_m: t.meters, duration_s: t.seconds, path: byRoad() && result ? result.line : null });
    r.id = saved.id; editor.routeId = saved.id; dirty = false; deleteBtn.hidden = false;
    await reloadData();
    toast('Route saved on this computer');
  }

  // The directions as a PDF: the stops, then every step with its street, distance and coordinates.
  function directionsHtml() {
    const u = units(); const stops = realStops(); const t = totalsNow(); const road = byRoad() && result;
    const name = r.name.trim() || `${stopName(stops[0].s, stops[0].i)} to ${stopName(stops[stops.length - 1].s, stops[stops.length - 1].i)}`;
    const ll = (lat, lon) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    const stopRows = stops.map(({ s, i }, k) => `<tr><td class="n">${k === 0 ? 'Start' : k === stops.length - 1 ? 'Finish' : 'Stop ' + k}</td><td>${esc(stopName(s, i))}</td><td class="c">${ll(s.lat, s.lon)}</td></tr>`).join('');
    let body;
    if (road) body = `<h2>Step by step</h2><table class="steps"><thead><tr><th>#</th><th>What to do</th><th>For</th><th>At (latitude, longitude)</th></tr></thead><tbody>${result.steps.map((s, i) => `<tr><td class="n">${i + 1}</td><td>${esc(s.text)}</td><td class="d">${s.meters > 0 ? esc(formatDistance(s.meters, u)) : ''}</td><td class="c">${ll(s.at[1], s.at[0])}</td></tr>`).join('')}</tbody></table>`;
    else body = `<h2>Leg by leg</h2><table class="steps"><thead><tr><th>#</th><th>From and to</th><th>Distance</th><th>Compass bearing</th></tr></thead><tbody>${stops.slice(1).map(({ s, i }, k) => { const prev = stops[k]; return `<tr><td class="n">${k + 1}</td><td>${esc(stopName(prev.s, prev.i))} to ${esc(stopName(s, i))}</td><td class="d">${esc(formatDistance(pathLength(r.stops.slice(prev.i, i + 1)), u))}</td><td class="c">${esc(formatBearing(bearing(prev.s, s)))}</td></tr>`; }).join('')}</tbody></table>`;
    const how = `${MODES[r.mode].label}${road ? ', ' + COURSE_LABEL[r.style].toLowerCase() : ', drawn by hand (straight lines)'}`;
    return docHtml({
      title: name,
      body: `<h1>${esc(name)}</h1>
      <p style="font-size:12.5pt;margin:0 0 2pt"><b>${esc(formatDistance(t.meters, u))}</b>, about <b>${esc(formatDuration(t.seconds))}</b></p>
      <p style="color:#444;margin:0">${esc(how)}</p>
      <h2>Stops</h2><table><tbody>${stopRows}</tbody></table>
      ${body}`,
      foot: `${esc(today())}. These directions do not include traffic, closures or turn restrictions, and times assume open roads. Follow the signs and conditions in front of you. Map data &copy; OpenStreetMap contributors.`,
    });
  }
  async function exportGpx() {
    const ok = await api('file:saveText', { title: 'Export route as GPX', defaultName: `${(r.name || 'route').replace(/[^\w -]+/g, '').trim() || 'route'}.gpx`, extension: 'gpx', text: toGpx({ routes: [{ ...r, name: r.name || 'Route', path: byRoad() && result ? result.line : null, duration_s: byRoad() && result ? result.seconds : null }] }) });
    if (ok) toast('Route exported as GPX');
  }
  // Export: a small menu with the two kinds of file
  function exportMenu(e) {
    const old = document.querySelector('.export-menu'); if (old) { old.remove(); return; }
    const item = (label, sub, ic, fn) => h('button', { class: 'menu-item', title: sub, onClick: () => { menu.remove(); fn(); } }, icon(ic), h('span', null, label, h('small', null, sub)));
    const menu = h('div', { class: 'export-menu' },
      item('Turn-by-turn PDF', 'Print it or keep it open on your trip. Every turn in order, with street names, distances and coordinates.', 'list', exportPdf),
      item('GPX file', 'A copy of this route as a file. Bring it back here later with Import, or load it into a GPS unit or another map app.', 'file-down', exportGpx),
      item('Map picture', 'A picture of the map with this route on it. Mark the part you want, then save it as a PDF to print or as a PNG picture.', 'crop', () => { const tt = totalsNow(); startCapture({ title: r.name || 'Route map', subtitle: tt && tt.meters ? `${formatDistance(tt.meters, app.settings.units)}${tt.seconds ? ', about ' + formatDuration(tt.seconds) : ''}` : '' }); }));
    document.body.append(menu);
    const opener = e.currentTarget; const b = opener.getBoundingClientRect(); const m = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(b.left, window.innerWidth - m.width - 8)) + 'px';
    menu.style.top = Math.max(8, b.top - m.height - 8) + 'px';
    const away = (ev) => { if (!menu.contains(ev.target) && !opener.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', away, true); } };
    window.addEventListener('resize', () => menu.remove(), { once: true }); // a menu placed for the old window size is closed, never left stranded
    setTimeout(() => document.addEventListener('mousedown', away, true), 0);
  }
  async function exportPdf() {
    const stops = realStops(); if (!ready()) return;
    const base = (r.name || `${stopName(stops[0].s, stops[0].i)} to ${stopName(stops[stops.length - 1].s, stops[stops.length - 1].i)}`).replace(/[^\w -]+/g, '').trim() || 'Directions';
    try { const saved = await api('file:savePdf', { title: 'Save directions as a PDF', defaultName: `${base} directions.pdf`, html: directionsHtml() }); if (saved) toast('Directions saved as a PDF'); } catch (e) { toast('Could not save the PDF: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 6000); }
  }

  draw();
  showSheet([
    h('div', { class: 'sheet-head' }, h('div', { style: { flex: 1, minWidth: 0 } }, nameInput, h('div', { style: { fontSize: '14px', color: 'var(--ink-2)', marginTop: '3px' } }, route ? 'Saved route' : 'Directions')),
      h('button', { class: 'icon-btn', title: 'Close', onClick: closeSheet }, icon('x'))),
    h('div', { class: 'sheet-body' },
      modeSeg, list, actions, hint, totals, stepsBox,
      h('div', { class: 'field' }, h('span', null, 'Course'), courseBox),
      h('div', { class: 'field' }, h('span', null, 'Line color'), swatches),
      h('div', { class: 'btn-row' }, saveBtn,
        h('button', { class: 'btn', id: 'btn-export', title: EXPORT_TIP, onClick: exportMenu }, icon('file-down'), 'Export'),
        deleteBtn)),
  ], {
    onClose: () => {
      token++;
      if (openSuggest) openSuggest();
      const menu = document.querySelector('.export-menu'); if (menu) menu.remove();
      stopCapture();
      app.mode = null; app.hooks.routeAdd = null;
      document.querySelector('#btn-route').classList.remove('on');
      app.view.stopEditor();
      // an unsaved route is not lost the moment its panel closes: one press brings it back exactly as it was
      if (dirty && r.stops.length > 1) { const kept = { ...r, stops: r.stops.map((s) => ({ ...s })) }; toast('Route closed without saving', 15000, { label: 'Reopen', onClick: async () => { if (!(await closeMeasure())) return; openRoutePlanner(kept.id ? kept : null, [], { draft: kept }); } }); }
    },
  });
  if (r.stops.length > 1) { app.view.fitPoints(r.stops); if (byRoad()) plan(); }
}

// Offline Maps: map window entry point.
import { initEdgeLetters } from './ui/edgeletters.js';
import { startCapture, stopCapture } from './ui/capture.js';
import { api, onEvent } from './api.js';
import { app, saveSetting, reloadData, closeSheet, coordFormat } from './state.js';
import { $, h, icon, clear, toast, debounce, initTips, confirmDialog } from './dom.js';
import { MapView, preparePoiBadges } from './mapview.js';
import { formatCoord } from './geo.js';
import { initSearch, clearSearch } from './ui/search.js';
import { openPlace } from './ui/placecard.js';
import { openSaved } from './ui/saved.js';
import { openRoutePlanner } from './ui/routeplanner.js';
import { startMeasure, closeMeasure } from './ui/measure.js';
import { openSettings, initDownloads } from './ui/settings.js';
import { needsSetup, runSetup } from './ui/setup.js';
import { initLocation, locationUsed, locationIntro } from './ui/location.js';

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function resolveTheme() {
  const pref = app.settings.theme || 'dark';
  return pref === 'auto' ? (systemDark.matches ? 'dark' : 'light') : pref;
}
function applyTheme() {
  const theme = resolveTheme();
  document.documentElement.dataset.theme = theme;
  if (app.view) app.view.setTheme(theme);
  const btn = $('#btn-theme');
  if (btn) btn.replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon'));
}

async function setTheme(pref) {
  app.settings.theme = pref;
  await api('theme:set', pref);
  // give the system color scheme a moment to follow the app setting
  setTimeout(applyTheme, 60);
  applyTheme();
}

// ---- context menu ----
function showContextMenu({ lat, lon, x, y }) {
  const menu = $('#context-menu');
  const item = (label, ic, fn) => h('button', { class: 'menu-item', onClick: () => { hideContextMenu(); fn(); } }, icon(ic), label);
  const hit = app.view.pick(app.view.map.project([lon, lat]));
  const place = hit && hit.type === 'place' ? app.places.find((x) => x.id === hit.id) : null;
  const here = place ? { lat: place.lat, lon: place.lon, name: place.name, placeId: place.id } : { lat, lon };
  const planning = app.mode === 'route';
  clear(menu).append(...[
    h('div', { class: 'menu-coords' }, place ? place.name : formatCoord(lat, lon, coordFormat())),
    place ? item('Open this pin', 'map-pin', () => openPlace({ id: place.id })) : item('Drop a pin here', 'map-pin', () => openPlace({ lat, lon, kind: 'point' })),
    item(planning ? 'Make this the start' : 'Start a route here', 'corner-up-right', () => routeFrom(here)),
    planning ? item('Add a stop here', 'plus', () => routeStop(here)) : null,
    item(planning ? 'Make this the finish' : 'Route to here', 'flag', () => routeTo(here)),
    item('Measure from here', 'ruler', () => measureFrom({ lat: here.lat, lon: here.lon })),
    h('div', { class: 'menu-sep' }),
    item('Copy coordinates', 'copy', async () => { await api('clipboard:write', formatCoord(here.lat, here.lon, coordFormat())); toast('Coordinates copied'); }),
    item('Center map here', 'locate', () => app.view.flyTo(here.lat, here.lon, app.view.map.getZoom())),
    place ? h('div', { class: 'menu-sep' }) : null,
    place ? h('button', { class: 'menu-item danger', onClick: async () => {
      hideContextMenu();
      if (!(await confirmDialog({ title: `Remove "${place.name}"?`, message: 'This deletes the pin with its notes and photos from this computer. It cannot be undone.', confirmLabel: 'Remove pin', danger: true }))) return;
      if (app.view.selected && app.view.selected.placeId === place.id) closeSheet();
      await api('places:delete', place.id); await reloadData(); toast('Pin removed');
    } }, icon('trash-2'), 'Remove this pin') : null].filter(Boolean));
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(x, window.innerWidth - r.width - 10) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - r.height - 10) + 'px';
}
function hideContextMenu() { $('#context-menu').hidden = true; }

// ---- actions shared across the interface ----
async function routeTo(p) {
  if (app.mode === 'route' && app.hooks.routeAdd) return app.hooks.routeAdd(p, 'finish');
  if (!(await closeMeasure())) return;
  // with Find my location on, directions start from the blue dot
  const me = app.view.me;
  if (me) openRoutePlanner(null, [{ lat: me.lat, lon: me.lon, name: 'My location' }, p]);
  else openRoutePlanner(null, [p], { finishPinned: true });
}
async function routeFrom(p) {
  if (app.mode === 'route' && app.hooks.routeAdd) return app.hooks.routeAdd(p, 'start');
  if (!(await closeMeasure())) return;
  openRoutePlanner(null, [p]);
}
function routeStop(p) { if (app.mode === 'route' && app.hooks.routeAdd) app.hooks.routeAdd(p, 'stop'); }
async function measureFrom(p) { if (!(await closeMeasure())) return; startMeasure(p); }
async function openRoute(route, seed) { if (!(await closeMeasure())) return; clearSearch(); openRoutePlanner(route, seed || []); }

function onPick(hit) {
  hideContextMenu();
  if (hit.type === 'place') {
    if (app.mode === 'route' && app.hooks.routeAdd) { const p = app.places.find((x) => x.id === hit.id); if (p) return app.hooks.routeAdd({ lat: p.lat, lon: p.lon, name: p.name, placeId: p.id }); }
    return openPlace({ id: hit.id });
  }
  if (app.mode) return; // a tool is active; plain clicks belong to it
  if (hit.type === 'route') { const r = app.routes.find((x) => x.id === hit.id); if (r) return openRoute(r); }
  if (hit.type === 'label') return openPlace({ name: hit.name, lat: hit.lat, lon: hit.lon, kind: 'poi' });
  // Empty map: first click closes an open card, the next one drops a pin
  if (!$('#sheet').hidden) return closeSheet();
  openPlace({ lat: hit.lat, lon: hit.lon, kind: 'point' });
}

function buildChrome() {
  $('#btn-menu').append(icon('menu'));
  $('#btn-clear').append(icon('x'));
  $('#btn-route').append(icon('corner-up-right'));
  $('#btn-menu').addEventListener('click', async () => { if (await closeMeasure()) openSaved(); });
  $('#btn-route').addEventListener('click', () => { if (app.mode === 'route') closeSheet(); else openRoute(null); });

  const chip = (key, label, ic, tip, fn) => h('button', { class: 'chip', 'data-chip': key, 'aria-pressed': 'false', title: tip, onClick: fn }, icon(ic), h('span', null, label));
  $('#chips').append(
    chip('saved', 'Saved', 'bookmark', 'Your pins, grouped into collections', async () => { if (await closeMeasure()) openSaved('places'); }),
    chip('routes', 'Routes', 'route', 'Your saved routes', async () => { if (await closeMeasure()) openSaved('routes'); }),
    chip('measure', 'Measure', 'ruler', 'Click points on the map to measure distance', () => startMeasure()),
    chip('capture', 'Capture', 'crop', 'Save a picture of the map as a PDF to print, or as a PNG picture', async () => { if (await closeMeasure()) startCapture(); }));

  $('#top-right').append(
    h('button', { class: 'round', id: 'btn-theme', title: 'Switch between light and dark', onClick: () => setTheme(resolveTheme() === 'dark' ? 'light' : 'dark') }),
    h('button', { class: 'round', title: 'GoSeek Map Guide: how to use the app', onClick: () => api('guide:open') }, icon('circle-help')),
    h('button', { class: 'round', id: 'btn-settings', title: 'Settings', onClick: () => openSettings('maps') }, icon('settings')));

  const compass = h('button', { id: 'compass', title: 'Point north up', onClick: () => app.view.map.easeTo({ bearing: 0, pitch: 0, duration: 400 }), html: '<svg viewBox="0 0 24 24" width="22" height="22"><path class="north" d="M12 2.500 15.500 12h-7z"/><path class="south" d="M12 21.500 8.500 12h7z"/></svg>' });
  $('#controls').append(
    h('div', { class: 'zoom' },
      compass,
      h('button', { title: 'Zoom in', onClick: () => app.view.map.zoomIn() }, icon('plus')),
      h('button', { title: 'Zoom out', onClick: () => app.view.map.zoomOut() }, icon('minus'))));

  $('#offline-pill').addEventListener('click', () => openSettings('privacy'));
  $('#attr-btn').addEventListener('click', () => openSettings('about'));
}

function keyboard() {
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (e.key === 'Escape') {
      if (!$('#context-menu').hidden) return hideContextMenu();
      { const open = document.querySelector('.export-menu'); if (open) return open.remove(); } // Esc closes an open menu first, not the panel under it
      if (app.mode === 'measure') { if (app.view.editor && app.view.editor.adding && app.view.editor.points.length > 1) return app.view.editor.setAdding(false); return closeMeasure(); }
      if (app.mode === 'route' && app.view.editor && ['stop', 'draw', 'bend'].includes(app.view.editor.adding)) return app.view.editor.adding === 'draw' ? app.view.editor.finishDrawing() : app.view.editor.setAdding(false);
      if (typing) return document.activeElement.blur();
      if (!$('#sheet').hidden) return closeSheet();
      return;
    }
    // while setup, a dialog or the tip about the location button is open, the map shortcuts wait until it is closed
    if (document.querySelector('.scrim, .setup-scrim, .coach')) return;
    if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'f'))) { e.preventDefault(); $('#search-input').focus(); $('#search-input').select(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') app.view.map.zoomIn();
    else if (e.key === '-' || e.key === '_') app.view.map.zoomOut();
    else if (e.key === 'n' || e.key === 'N') app.view.map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
    else if (e.key === 'm' || e.key === 'M') startMeasure();
  });
  document.addEventListener('mousedown', (e) => { if (!$('#context-menu').hidden && !$('#context-menu').contains(e.target)) hideContextMenu(); }, true);
  window.addEventListener('blur', hideContextMenu);
}

// After setup: start the download that was picked, and say plainly whether it started.
async function startChosen(spec) {
  if (!spec) return;
  try {
    const s = await api('download:prepare', spec, { autoStart: true });
    if (s && s.status === 'error') toast(`The map download could not start. ${s.error ? s.error.replace(/\.?$/, '. ') : ''}Click the box at the top right to try again.`, 8000);
    else toast('Your maps are downloading. Progress is at the top right.', 6000);
  } catch (e) { toast(e.message); }
}

// After setup: frame the states that were picked, otherwise the whole country.
async function showChosen(spec) {
  try {
    if (spec && spec.type === 'states') {
      const r = await api('packs:regions'); const b = [180, 90, -180, -90];
      for (const st of r.states) if (spec.codes.includes(st.code) && st.bbox) { b[0] = Math.min(b[0], st.bbox[0]); b[1] = Math.min(b[1], st.bbox[1]); b[2] = Math.max(b[2], st.bbox[2]); b[3] = Math.max(b[3], st.bbox[3]); }
      if (b[0] < b[2]) { app.view.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, duration: 0 }); return; }
    }
  } catch { /* fall back to the whole country */ }
  app.view.map.jumpTo({ center: [-96.5, 38.6], zoom: 3.6, bearing: 0, pitch: 0 });
}

async function start() {
  [app.info, app.settings, app.packs] = await Promise.all([api('app:info'), api('settings:all'), api('packs:list')]);
  document.documentElement.dataset.theme = resolveTheme();
  buildChrome();
  applyTheme();

  await preparePoiBadges();
  const firstRun = needsSetup();
  app.view = new MapView('map', { theme: resolveTheme(), packs: app.packs, view: firstRun || app.settings.startView === 'country' ? null : app.settings.lastView, units: app.settings.units === 'km' ? 'km' : 'mi' });
  app.hooks = {
    openPlace, openRoute, routeTo, routeFrom, measureFrom, closeSheet, setTheme,
    // While planning a route, picking a search result adds a stop instead of opening its card
    addStopOr: (otherwise, stop) => (app.mode === 'route' && app.hooks.routeAdd ? app.hooks.routeAdd(stop) : otherwise()),
  };
  app.view.on('pick', onPick)
    .on('context', showContextMenu)
    .on('movestart', (byHand) => { if (byHand) hideContextMenu(); }) // the app moving the map by itself (a route arriving) must not close a menu that was just opened
    .on('moved', debounce((v) => { if (!locationUsed() && app.settings.startView !== 'country') saveSetting('lastView', v); }, 600)) // set to open on the whole country: where the map was looking is not kept
    .on('rotated', (b) => { $('#compass svg').style.transform = `rotate(${-b}deg)`; });

  app.hooks.runSetup = async () => { await saveSetting('setup', null); app.view.map.jumpTo({ center: [-96.5, 38.6], zoom: 3.6, bearing: 0, pitch: 0 }); const spec = await runSetup(); await showChosen(spec); await startChosen(spec); await locationIntro(); };
  initTips();
  initSearch();
  initDownloads();
  await initLocation();
  initEdgeLetters(app.view.map);
  keyboard();

  await new Promise((resolve) => { if (app.view.map.isStyleLoaded()) resolve(); else app.view.map.once('load', resolve); });
  await reloadData();

  systemDark.addEventListener('change', applyTheme);
  onEvent('theme:changed', applyTheme);
  onEvent('packs:changed', async () => { app.packs = await api('packs:list'); app.view.setPacks(app.packs); });

  window.__omMap = app.view.map;
  window.__omReady = true;
  if (firstRun) {
    const spec = await runSetup();
    await showChosen(spec);
    await startChosen(spec);
    await locationIntro(); // points out the location button and offers to set it up now or later
  }
}

start().catch((e) => {
  console.error(e);
  document.body.append(h('div', { class: 'scrim' }, h('div', { class: 'dialog narrow' }, h('div', { class: 'dialog-head' }, h('h2', null, 'GoSeek Offline Maps could not start')), h('div', { class: 'dialog-body' }, h('p', null, String(e && e.message ? e.message : e))))));
});



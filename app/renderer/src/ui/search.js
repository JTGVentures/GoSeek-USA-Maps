// Search box: saved places, routes, coordinates and the offline place index.
import { api } from '../api.js';
import { app, units, saveSetting, closeSheet } from '../state.js';
import { $, h, icon, clear, debounce } from '../dom.js';
import { parseCoordinates, formatCoord, formatDistance, distance } from '../geo.js';
import { KIND_ICON, KIND_LABEL, colorOf, pinIconName } from '../catalog.js';

let items = [];
let active = -1;
let seq = 0;

const input = () => $('#search-input');
const panel = () => $('#results');

// Closing the list also stops a search that is still asking for more, so the list never comes back by itself.
export function hideResults() { seq++; panel().hidden = true; clear(panel()); items = []; active = -1; }
export function clearSearch() { input().value = ''; $('#btn-clear').hidden = true; hideResults(); }

function choose(item) {
  hideResults();
  input().blur();
  if (item.type === 'place') { input().value = item.place.name; $('#btn-clear').hidden = false; return app.hooks.addStopOr(() => app.hooks.openPlace({ id: item.place.id }, { fly: true }), { lat: item.place.lat, lon: item.place.lon, name: item.place.name, placeId: item.place.id }); }
  if (item.type === 'route') { clearSearch(); return app.hooks.openRoute(item.route); }
  const r = item.result;
  input().value = r.name; $('#btn-clear').hidden = false;
  if (r.kind !== 'coords') {
    const recents = [r, ...(app.settings.recents || []).filter((x) => !(x.name === r.name && x.admin === r.admin))].slice(0, 6);
    saveSetting('recents', recents);
  }
  app.hooks.addStopOr(() => app.hooks.openPlace({ name: r.name, lat: r.lat, lon: r.lon, kind: r.kind, admin: r.admin, bbox: r.bbox }, { fly: true }), { lat: r.lat, lon: r.lon, name: r.name });
}

// How far the corners of the map on screen are from its middle, in meters. Address search covers that much.
function viewSpan() { try { const m = app.view.map; const c = m.getCenter(); const b = m.getBounds(); const d = distance({ lat: c.lat, lon: c.lng }, { lat: b.getNorth(), lon: b.getEast() }); return Number.isFinite(d) ? d : 0; } catch { return 0; } }

// The line under an address in the list. A match that is well away from the town that was typed says how far, so it is not taken for one in that town.
const addressLine = (r) => { const base = r.admin || KIND_LABEL[r.kind] || ''; return r.away ? `${base}${/\.$/.test(base) ? '' : '.'} ${formatDistance(r.away.m, units())} from the center of ${r.away.town}.` : base; };

function row(item, i) {
  let badge; let name; let sub; let dist = null;
  const c = app.view.map.getCenter();
  if (item.type === 'place') {
    const p = item.place;
    badge = h('span', { class: 'badge saved', style: { background: colorOf(p.color) } }, icon(pinIconName(p.icon)));
    name = p.name; sub = 'Saved place'; dist = distance({ lat: c.lat, lon: c.lng }, p);
  } else if (item.type === 'route') {
    badge = h('span', { class: 'badge saved', style: { background: colorOf(item.route.color) } }, icon('route'));
    name = item.route.name; sub = `Saved route, ${formatDistance(item.route.distance_m, units())}`;
  } else {
    const r = item.result;
    badge = h('span', { class: 'badge' }, icon(KIND_ICON[r.kind] || 'map-pin'));
    name = r.name; sub = r.kind === 'address' || r.kind === 'street' ? addressLine(r) : r.kind === 'coords' ? (r.admin || KIND_LABEL[r.kind]) : [KIND_LABEL[r.kind], r.admin].filter(Boolean).join(' in ').replace('ZIP code in', 'ZIP code,');
    if (r.kind !== 'coords' && r.kind !== 'country') dist = distance({ lat: c.lat, lon: c.lng }, r);
  }
  return h('button', { class: 'result' + (i === active ? ' active' : ''), role: 'option', onMousedown: (e) => { e.preventDefault(); choose(item); } },
    badge, h('span', { class: 't' }, h('div', { class: 'n' }, name), h('div', { class: 's' }, sub)),
    dist != null && dist > 500 ? h('span', { class: 'd' }, formatDistance(dist, units())) : null);
}

function render(head, note) {
  const el = clear(panel());
  if (head) el.append(h('div', { class: 'results-head' }, head));
  items.forEach((it, i) => el.append(row(it, i)));
  if (!items.length && note) el.append(h('div', { class: 'results-note' }, note));
  el.hidden = !(items.length || note);
  if (!el.hidden) { closeSheetQuietly(); }
}
function closeSheetQuietly() { $('#sheet').style.display = 'none'; }
export function restoreSheet() { $('#sheet').style.display = ''; }

async function run() {
  const text = input().value.trim();
  $('#btn-clear').hidden = !input().value;
  const my = ++seq;
  if (!text) {
    items = (app.settings.recents || []).map((r) => ({ type: 'result', result: r }));
    active = -1;
    if (document.activeElement === input() && items.length) render('Recent'); else { hideResults(); restoreSheet(); }
    return;
  }
  const out = [];
  const coords = parseCoordinates(text);
  if (coords) out.push({ type: 'result', result: { kind: 'coords', name: formatCoord(coords.lat, coords.lon, 'dd'), admin: coords.grid ? 'Grid reference' : 'Go to these coordinates', lat: coords.lat, lon: coords.lon } });
  const q = text.toLowerCase();
  for (const p of app.places) if (p.name.toLowerCase().includes(q) || (p.note || '').toLowerCase().includes(q)) { out.push({ type: 'place', place: p }); if (out.length >= 5) break; }
  for (const r of app.routes) if (r.name.toLowerCase().includes(q)) { out.push({ type: 'route', route: r }); if (out.length >= 6) break; }
  const c = app.view.map.getCenter();
  let found = [];
  try { found = await api('search:query', text, { lat: c.lat, lon: c.lng, limit: 8 }); } catch (e) { console.warn(e); }
  if (my !== seq) return;
  const places = found.map((r) => ({ type: 'result', result: r }));
  let shown = null;
  const show = (addresses, pending, indexing) => {
    // a typed house number means an address is wanted: those go first
    const numbered = /^\s*\d+[a-z]?\s+\S/i.test(text);
    const a = addresses.map((r) => ({ type: 'result', result: r }));
    const next = (numbered ? [...out, ...a, ...places] : [...out, ...places.slice(0, a.length ? 5 : 8), ...a]).slice(0, 10);
    const reading = indexing && indexing.total ? `No matches yet. Still reading your maps: ${Math.min(99, Math.floor((indexing.done / indexing.total) * 100))}%` : null;
    const note = pending ? 'Looking through the streets on this part of the map' : app.packs.some((p) => p.kind === 'detail') ? (reading || 'No matches') : 'No matches. Street addresses need a street-level map: Settings, Maps.';
    // asked again with nothing new: the list is left as it is, with the row picked by the arrow keys still picked
    const now = JSON.stringify([next.map((it) => (it.type === 'place' ? 'p' + it.place.id : it.type === 'route' ? 'r' + it.route.id : `${it.result.kind}|${it.result.id || ''}|${it.result.name}|${it.result.admin || ''}`)), next.length ? '' : note]);
    if (now === shown && !panel().hidden) return;
    shown = now; items = next; active = items.length ? 0 : -1;
    render(null, note);
  };
  show([], false);
  // street addresses come from the downloaded map; a large area is read in steps, so ask again while it is still reading
  if (text.length < 3 || coords) return;
  // the part of the map on screen is searched, so a zoomed-out map means more to read: keep asking until it has all been read
  // While the app is still reading the streets of a newly downloaded map, the same question is asked again every little
  // while, so the list fills in by itself as the streets are read.
  const span = viewSpan(); const began = Date.now();
  for (let round = 0; ; round++) {
    let res;
    try { res = await api('search:address', text, { lat: c.lat, lon: c.lng, span }); } catch (e) { return; }
    if (my !== seq || !res || res.stale) return;
    const reading = !!(res.indexing && res.indexing.total);
    const last = (!res.more && !reading) || Date.now() - began > 30 * 60000;
    show(res.results || [], !last && !!res.more && !(res.results || []).length, res.indexing);
    if (last) return;
    await new Promise((r) => setTimeout(r, res.more && round < 240 ? 220 : 2000));
    if (my !== seq) return;
  }
}

// Suggestions for a typed stop in the route planner: your pins, towns and ZIP codes, then streets and addresses.
export async function lookup(text) {
  const q = text.trim().toLowerCase(); const out = [];
  if (q.length < 2) return out;
  const coords = parseCoordinates(text);
  if (coords) out.push({ name: formatCoord(coords.lat, coords.lon, 'dd'), sub: 'Coordinates', lat: coords.lat, lon: coords.lon, icon: 'crosshair' });
  for (const p of app.places) if (p.name.toLowerCase().includes(q)) { out.push({ name: p.name, sub: 'Saved place', lat: p.lat, lon: p.lon, placeId: p.id, icon: pinIconName(p.icon) }); if (out.length >= 3) break; }
  const c = app.view.map.getCenter();
  const [places, addr] = await Promise.all([
    api('search:query', text, { lat: c.lat, lon: c.lng, limit: 4 }).catch(() => []),
    q.length >= 3 && !coords ? api('search:address', text, { lat: c.lat, lon: c.lng, span: viewSpan() }).catch(() => null) : null,
  ]);
  const a = ((addr && addr.results) || []).map((r) => ({ name: r.name, sub: addressLine(r), lat: r.lat, lon: r.lon, icon: KIND_ICON[r.kind] }));
  const p = (places || []).filter((r) => r.kind !== 'country' && r.kind !== 'state').map((r) => ({ name: r.name, sub: [KIND_LABEL[r.kind], r.admin].filter(Boolean).join(' in ').replace('ZIP code in', 'ZIP code,'), lat: r.lat, lon: r.lon, icon: KIND_ICON[r.kind] || 'map-pin' }));
  const numbered = /^\s*\d+[a-z]?\s+\S/i.test(text);
  const list = [...out, ...(numbered ? [...a, ...p] : [...p.slice(0, a.length ? 3 : 4), ...a])].slice(0, 7).map((x) => ({ ...x, more: !!(addr && addr.more) }));
  list.more = !!(addr && addr.more); // still reading the area: ask again, also when nothing has been found yet
  return list;
}

export function initSearch() {
  const el = input();
  const go = debounce(run, 90);
  el.addEventListener('input', go);
  el.addEventListener('focus', run);
  el.addEventListener('blur', () => setTimeout(() => { hideResults(); restoreSheet(); }, 120));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      [...panel().querySelectorAll('.result')].forEach((n, i) => n.classList.toggle('active', i === active));
    } else if (e.key === 'Enter') {
      if (items.length) { e.preventDefault(); choose(items[Math.max(0, active)]); }
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (el.value) { clearSearch(); run(); } else el.blur();
    }
  });
  $('#btn-clear').addEventListener('click', () => { clearSearch(); el.focus(); });
}

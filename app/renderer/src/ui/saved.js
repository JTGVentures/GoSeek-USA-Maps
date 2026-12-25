// "Saved": the user's places (grouped by collection) and routes.
import { api } from '../api.js';
import { app, units, reloadData, showSheet, closeSheet } from '../state.js';
import { h, icon, toast, confirmDialog } from '../dom.js';
import { formatDistance, pathLength } from '../geo.js';
import { colorOf, pinIconName } from '../catalog.js';
import { toGpx, fromGpx } from '../gpx.js';
import { askName } from './placecard.js';

let tab = 'places';
const collapsed = new Set();

export function openSaved(which) {
  if (which) tab = which;
  const body = h('div', { class: 'sheet-body flush' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const foot = h('div', { class: 'sheet-foot' });

  const draw = () => {
    tabs.replaceChildren(
      h('button', { class: 'tab', role: 'tab', 'aria-selected': String(tab === 'places'), onClick: () => { tab = 'places'; draw(); } }, `Places (${app.places.length})`),
      h('button', { class: 'tab', role: 'tab', 'aria-selected': String(tab === 'routes'), onClick: () => { tab = 'routes'; draw(); } }, `Routes (${app.routes.length})`));
    if (tab === 'places') drawPlaces(); else drawRoutes();
  };

  const placeRow = (p) => h('button', { class: 'item', onClick: () => app.hooks.openPlace({ id: p.id }, { fly: true }) },
    h('span', { class: 'dot', style: { background: colorOf(p.color) } }, icon(pinIconName(p.icon))),
    h('span', { class: 't' }, h('div', { class: 'n' }, p.name), h('div', { class: 's' }, [p.note ? p.note.split('\n')[0] : null, p.photo_count ? `${p.photo_count} photo${p.photo_count > 1 ? 's' : ''}` : null].filter(Boolean).join(', ') || p.detail || 'Saved place')));

  function drawPlaces() {
    body.replaceChildren();
    if (!app.places.length && !app.collections.length) {
      body.append(h('div', { class: 'empty' }, h('strong', null, 'No saved places yet'), 'Click anywhere on the map, or right-click and choose "Drop a pin here", then press Save.'));
    }
    const groups = [...app.collections.map((c) => ({ c, list: app.places.filter((p) => p.collection_id === c.id) })), { c: null, list: app.places.filter((p) => !p.collection_id || !app.collections.some((c) => c.id === p.collection_id)) }];
    for (const g of groups) {
      if (!g.c && !g.list.length) continue;
      const key = g.c ? g.c.id : '__none';
      const open = !collapsed.has(key);
      body.append(h('div', { class: 'group-head' },
        h('button', { class: 'icon-btn sm', title: open ? 'Collapse' : 'Expand', onClick: () => { if (open) collapsed.add(key); else collapsed.delete(key); draw(); } }, icon(open ? 'chevron-down' : 'chevron-right')),
        h('span', { class: 'name' }, g.c ? g.c.name : 'No collection', h('span', { class: 'count' }, g.list.length)),
        g.c ? [
          h('button', { class: 'icon-btn sm', title: g.c.visible ? 'Hide on map' : 'Show on map', onClick: async () => { await api('collections:save', { ...g.c, visible: !g.c.visible }); await reloadData(); draw(); } }, icon(g.c.visible ? 'eye' : 'eye-off')),
          h('button', { class: 'icon-btn sm', title: 'Rename collection', onClick: async () => { const name = await askName('Rename collection', 'Name', g.c.name); if (name) { await api('collections:save', { ...g.c, name }); await reloadData(); draw(); } } }, icon('pencil')),
          h('button', { class: 'icon-btn sm', title: 'Delete collection', onClick: async () => { if (await confirmDialog({ title: `Delete "${g.c.name}"?`, message: 'The collection is removed. Its places are kept and move to "No collection".', confirmLabel: 'Delete collection', danger: true })) { await api('collections:delete', g.c.id); await reloadData(); draw(); } } }, icon('trash-2')),
        ] : null));
      if (open) for (const p of g.list) body.append(placeRow(p));
      if (open && g.c && !g.list.length) body.append(h('div', { class: 'item', style: { color: 'var(--ink-3)', fontSize: '14px' } }, 'Empty. Open one of your pins and choose this collection to put it here.'));
    }
    foot.replaceChildren(
      h('button', { class: 'btn sm', title: 'A collection is a folder for your pins, such as Water, Fuel or Route north. You can hide or show a whole collection on the map with one click.', onClick: async () => { const name = await askName('New collection', 'Name', ''); if (name) { await api('collections:save', { name }); await reloadData(); draw(); } } }, icon('folder-plus'), 'New collection'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn sm', title: 'Import places and routes from a GPX file', onClick: importGpx }, icon('file-up'), 'Import'),
      h('button', { class: 'btn sm', title: 'Export all places and routes as GPX', disabled: !app.places.length && !app.routes.length, onClick: exportAll }, icon('file-down'), 'Export'));
  }

  function drawRoutes() {
    body.replaceChildren();
    if (!app.routes.length) body.append(h('div', { class: 'empty' }, h('strong', null, 'No saved routes yet'), 'Plan a route by clicking stops on the map. Distances and bearings add up as you go.'));
    for (const r of app.routes) {
      body.append(h('button', { class: 'item', onClick: () => app.hooks.openRoute(r) },
        h('span', { class: 'dot', style: { background: colorOf(r.color) } }, icon('route')),
        h('span', { class: 't' }, h('div', { class: 'n' }, r.name), h('div', { class: 's' }, `${formatDistance(r.distance_m, units())}, ${r.stops.filter((x) => !x.via).length} stops`))));
    }
    foot.replaceChildren(h('button', { class: 'btn sm primary', onClick: () => app.hooks.openRoute(null) }, icon('plus'), 'New route'),
      h('span', { style: { flex: 1 } }),
      h('button', { class: 'btn sm', onClick: importGpx }, icon('file-up'), 'Import'));
  }

  async function importGpx() {
    let file;
    try { file = await api('file:openText', { title: 'Import a GPX file', extensions: ['gpx'] }); } catch (e) { return toast(e.message); }
    if (!file) return;
    let data;
    try { data = fromGpx(file.text); } catch (e) { return toast(e.message); }
    if (!data.places.length && !data.routes.length) return toast('No places or routes found in that file.');
    let collectionId = null;
    if (data.places.length) collectionId = (await api('collections:save', { name: file.name.replace(/\.gpx$/i, '') })).id;
    for (const p of data.places) await api('places:save', { name: p.name || 'Imported place', lat: p.lat, lon: p.lon, note: p.note, collection_id: collectionId });
    for (const r of data.routes) {
      const line = r.path && r.path.length > 1 ? r.path.map(([lon, lat]) => ({ lat, lon })) : r.stops;
      await api('routes:save', { name: r.name, stops: r.stops, distance_m: pathLength(line), ...(r.own ? { color: r.color, mode: r.mode, style: r.style, path: r.path, duration_s: r.duration_s } : {}), ...(r.track ? { style: 'draw' } : {}) });
    }
    await reloadData(); draw();
    toast(`Imported ${data.places.length} places and ${data.routes.length} routes`);
  }
  async function exportAll() {
    const saved = await api('file:saveText', { title: 'Export places and routes', defaultName: 'offline-maps-export.gpx', extension: 'gpx', text: toGpx({ places: app.places, routes: app.routes }) });
    if (saved) toast('Export saved');
  }

  draw();
  showSheet([
    h('div', { class: 'sheet-head' }, h('h2', null, 'Saved'), h('button', { class: 'icon-btn', title: 'Close', onClick: closeSheet }, icon('x'))),
    tabs, body, foot,
  ]);
}

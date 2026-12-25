// The card for one place: a saved pin, a search result, or a point clicked on the map.
import { api } from '../api.js';
import { app, coordFormat, reloadData, showSheet, closeSheet } from '../state.js';
import { h, icon, toast, debounce, confirmDialog, modal } from '../dom.js';
import { formatCoord, formatUsng } from '../geo.js';
import { COLORS, PIN_ICONS, KIND_LABEL } from '../catalog.js';

const KIND_DEFAULT_ICON = { park: 'woods', water: 'water', city: 'building', town: 'home' };

async function copy(text, what) { await api('clipboard:write', text); toast(`${what} copied`); }

function coordRows(lat, lon) {
  const main = formatCoord(lat, lon, coordFormat() === 'usng' ? 'dd' : coordFormat());
  const grid = formatUsng(lat, lon);
  return h('div', { class: 'rows' },
    h('div', { class: 'row' }, icon('crosshair'), h('div', { class: 'v' }, main, h('small', null, 'Latitude, longitude')),
      h('button', { class: 'icon-btn sm', title: 'Copy coordinates', onClick: () => copy(main, 'Coordinates') }, icon('copy'))),
    grid ? h('div', { class: 'row' }, icon('map'), h('div', { class: 'v' }, grid, h('small', null, 'USNG / MGRS grid')),
      h('button', { class: 'icon-btn sm', title: 'Copy grid reference', onClick: () => copy(grid, 'Grid reference') }, icon('copy'))) : null);
}

function action(label, iconName, onClick, cls = '') {
  return h('button', { class: 'action ' + cls, onClick }, icon(iconName), label);
}

export function openPlace(target, { fly = false, focusName = false } = {}) {
  const saved = target.id ? app.places.find((p) => p.id === target.id) : null;
  if (target.id && !saved) return;
  return saved ? openSaved(saved, { fly, focusName }) : openTemp(target, { fly });
}

function frame(lat, lon, zoom, bbox) {
  if (bbox && (bbox[2] - bbox[0] > 0.2 || bbox[3] - bbox[1] > 0.2)) app.view.fit(bbox, 12);
  else app.view.flyTo(lat, lon, zoom);
}

function openTemp(t, { fly }) {
  const title = t.name || 'Dropped pin';
  const sub = t.kind && t.kind !== 'point' ? ([KIND_LABEL[t.kind] || null, t.admin].filter(Boolean).join(' in ') || 'Place on the map') : 'Not saved yet';
  app.view.select({ lat: t.lat, lon: t.lon, color: 'red', icon: 'pin' });
  if (fly) frame(t.lat, t.lon, { state: 6, country: 4, city: 11, town: 12, zip: 13, park: 9, water: 9, coords: 14, address: 17, street: 16 }[t.kind] || undefined, t.bbox);
  const save = async () => {
    const place = await api('places:save', { name: title, lat: t.lat, lon: t.lon, icon: KIND_DEFAULT_ICON[t.kind] || 'pin', color: 'red', detail: t.admin ? [KIND_LABEL[t.kind], t.admin].filter(Boolean).join(' in ') : '' });
    await reloadData();
    toast('Saved to your places');
    openSaved(app.places.find((p) => p.id === place.id), { focusName: !t.name });
  };
  const subEl = h('div', { class: 'sub' }, sub);
  // say what is at this spot, from the downloaded map
  if (!t.kind || t.kind === 'point' || t.kind === 'coords') api('search:reverse', t.lat, t.lon).then((w) => {
    if (!w || !subEl.isConnected) return;
    const zip = w.zip && w.zipExact ? w.zip : '';
    if (w.street) subEl.textContent = `Near ${w.number ? w.number + ' ' : ''}${w.street}${w.place ? ', ' + w.place : ''}${zip ? ' ' + zip : ''}. Not saved yet`;
    else if (zip) subEl.textContent = `${w.place ? w.place + ' ' : 'ZIP code '}${zip}. Not saved yet`;
  }).catch(() => {});
  showSheet([
    h('div', { class: 'sheet-head' }, h('h2', null, title, subEl),
      h('button', { class: 'icon-btn', title: 'Close', onClick: closeSheet }, icon('x'))),
    h('div', { class: 'sheet-body' },
      h('div', { class: 'actions' },
        action('Save', 'bookmark', save, 'primary'),
        action('Directions', 'corner-up-right', () => app.hooks.routeTo({ lat: t.lat, lon: t.lon, name: t.name || undefined })),
        action('Measure', 'ruler', () => app.hooks.measureFrom({ lat: t.lat, lon: t.lon }))),
      coordRows(t.lat, t.lon)),
  ], { onClose: () => app.view.select(null) });
}

function openSaved(place, { fly, focusName }) {
  let p = { ...place };
  const mark = () => app.view.select({ lat: p.lat, lon: p.lon, color: p.color, icon: p.icon, placeId: p.id });
  mark();
  if (fly) app.view.flyTo(p.lat, p.lon);

  const persist = debounce(async () => {
    await api('places:save', p);
    await reloadData();
  }, 250);
  const change = (patch) => { p = { ...p, ...patch }; persist(); if ('color' in patch || 'icon' in patch) { mark(); paintPickers(); } };

  const nameInput = h('input', { class: 'title-input', value: p.name, 'aria-label': 'Name', maxLength: 120, onInput: (e) => change({ name: e.target.value.trim() || 'Unnamed place' }), onKeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });

  // Pin style
  const swatches = h('div', { class: 'swatches' });
  const iconGrid = h('div', { class: 'icon-grid' });
  function paintPickers() {
    swatches.replaceChildren(...Object.entries(COLORS).map(([key, hex]) => h('button', { class: 'swatch', title: key, 'aria-pressed': String(p.color === key), style: { background: hex, color: hex }, onClick: () => change({ color: key }) }, p.color === key ? h('span', { style: { color: '#fff', display: 'grid' } }, icon('check')) : null)));
    iconGrid.replaceChildren(...PIN_ICONS.map(([key, lucide, label]) => h('button', { class: 'icon-pick', title: label, 'aria-pressed': String(p.icon === key), onClick: () => change({ icon: key }) }, icon(lucide))));
  }
  paintPickers();

  // Collection
  const select = h('select', { class: 'select', onChange: async (e) => {
    if (e.target.value === '__new') {
      const name = await askName('New collection', 'Name', '');
      if (!name) { e.target.value = p.collection_id || ''; return; }
      const c = await api('collections:save', { name });
      change({ collection_id: c.id });
      await reloadData(); fillCollections();
    } else change({ collection_id: e.target.value || null });
  } });
  function fillCollections() {
    select.replaceChildren(h('option', { value: '' }, 'No collection'), ...app.collections.map((c) => h('option', { value: c.id, selected: c.id === p.collection_id }, c.name)), h('option', { value: '__new' }, 'New collection…'));
    select.value = p.collection_id || '';
  }
  fillCollections();

  // Photos
  const photos = h('div', { class: 'photos' });
  async function loadPhotos() {
    const list = await api('photos:list', p.id);
    photos.replaceChildren(
      ...list.map((ph) => h('div', { class: 'photo' },
        h('img', { src: `om://photo/${ph.thumb || ph.file}`, loading: 'lazy', alt: '', onClick: () => lightbox(ph) }),
        h('button', { class: 'rm', title: 'Remove photo', onClick: async (e) => { e.stopPropagation(); if (await confirmDialog({ title: 'Remove this photo?', message: 'The copy kept with this place will be deleted. Your original photo file is not touched.', confirmLabel: 'Remove', danger: true })) { await api('photos:delete', ph.id); loadPhotos(); reloadData(); } } }, icon('x')))),
      h('button', { class: 'photo-add', onClick: addPhotos }, icon('image-plus'), 'Add photos'));
    for (const ph of list) if (!ph.thumb) makeThumb(ph).then((ok) => { if (ok) loadPhotos(); });
  }
  async function addPhotos() {
    const added = await api('photos:add', p.id);
    if (!added.length) return;
    await Promise.all(added.map(makeThumb));
    toast(added.length === 1 ? 'Photo added' : `${added.length} photos added`);
    loadPhotos(); reloadData();
  }
  loadPhotos();

  showSheet([
    h('div', { class: 'sheet-head' }, h('div', { style: { flex: 1, minWidth: 0 } }, nameInput, h('div', { class: 'sub', style: { fontSize: '14px', color: 'var(--ink-2)' } }, p.detail || 'Saved place')),
      h('button', { class: 'icon-btn', title: 'Close', onClick: closeSheet }, icon('x'))),
    h('div', { class: 'sheet-body' },
      h('div', { class: 'actions' },
        action('Directions', 'corner-up-right', () => app.hooks.routeTo({ lat: p.lat, lon: p.lon, name: p.name, placeId: p.id }), 'primary'),
        action('Measure', 'ruler', () => app.hooks.measureFrom({ lat: p.lat, lon: p.lon })),
        action('Center', 'locate', () => app.view.flyTo(p.lat, p.lon, Math.max(app.view.map.getZoom(), 13)))),
      coordRows(p.lat, p.lon),
      h('label', { class: 'field' }, h('span', null, 'Color'), swatches),
      h('div', { class: 'field' }, h('span', null, 'Icon'), iconGrid),
      h('label', { class: 'field' }, h('span', null, 'Collection'), select),
      h('label', { class: 'field' }, h('span', null, 'Notes'), h('textarea', { class: 'textarea', placeholder: 'Access, hours, what is stored here…', value: p.note || '', onInput: (e) => change({ note: e.target.value }) })),
      h('div', { class: 'field' }, h('span', null, 'Photos'), photos),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn danger', onClick: async () => {
          if (!(await confirmDialog({ title: `Delete "${p.name}"?`, message: 'This removes the pin, its notes and its photos from this computer. It cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
          await api('places:delete', p.id); closeSheet(); await reloadData(); toast('Place deleted');
        } }, icon('trash-2'), 'Delete'))),
  ], { onClose: () => app.view.select(null) });
  if (focusName) setTimeout(() => { nameInput.focus(); nameInput.select(); }, 60);
}

// Make a small preview image in the window and hand it to the app to store.
async function makeThumb(ph) {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `om://photo/${ph.file}`;
    await img.decode();
    const max = 420; const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    await api('photos:thumb', ph.id, new Uint8Array(await blob.arrayBuffer()));
    return true;
  } catch { return false; }
}

function lightbox(ph) {
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey, true); };
  const scrim = h('div', { class: 'scrim', onClick: close }, h('img', { class: 'lightbox', src: `om://photo/${ph.file}`, alt: '' }));
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  document.getElementById('modal-root').append(scrim);
}

export function askName(title, label, value) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { class: 'input', value, maxLength: 80, onKeydown: (e) => { if (e.key === 'Enter') { result = input.value.trim(); m.close(); } } });
    const m = modal({
      title, narrow: true,
      content: [h('label', { class: 'field', style: { marginTop: 0 } }, h('span', null, label), input),
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onClick: () => { result = input.value.trim(); m.close(); } }, 'Save'))],
      onClose: () => resolve(result || null),
    });
    setTimeout(() => { input.focus(); input.select(); }, 40);
  });
}

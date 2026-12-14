// Shared app state and the handful of actions every part of the interface uses.
import { api } from './api.js';
import { $, clear } from './dom.js';

export const app = {
  info: {}, settings: {}, places: [], collections: [], routes: [], packs: [],
  view: null, // MapView
  mode: null, // null | 'route' | 'measure'
  sheetClose: null,
  hooks: {}, // filled by ui modules
};

export const units = () => (app.settings.units === 'km' ? 'km' : 'mi');
export const coordFormat = () => app.settings.coordFormat || 'dd';

export async function saveSetting(key, value) { app.settings[key] = value; await api('settings:set', key, value); }

export function hiddenCollections() { return new Set(app.collections.filter((c) => !c.visible).map((c) => c.id)); }

export async function reloadData() {
  [app.collections, app.places, app.routes] = await Promise.all([api('collections:list'), api('places:list'), api('routes:list')]);
  await app.view.setPlaces(app.places, hiddenCollections());
  app.view.hiddenCollections = hiddenCollections();
  app.view.setRoutes(app.routes);
}

// One sheet at a time under the search bar.
export function showSheet(content, { onClose } = {}) {
  closeSheet();
  const sheet = $('#sheet');
  clear(sheet).append(...[content].flat());
  sheet.hidden = false;
  app.sheetClose = onClose || null;
}
export function closeSheet() {
  const sheet = $('#sheet');
  const fn = app.sheetClose;
  app.sheetClose = null;
  if (fn) fn();
  sheet.hidden = true;
  clear(sheet);
}

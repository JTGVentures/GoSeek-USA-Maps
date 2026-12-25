// Settings: map downloads, display, your data, privacy, about.
import { api, onEvent } from '../api.js';
import { app, saveSetting, units } from '../state.js';
import { h, icon, modal, toast, confirmDialog } from '../dom.js';
import { formatBytes, formatDuration } from '../geo.js';
import { TERMS } from '../terms.js';
import { locationSettings, locationUsed } from './location.js';
import { estimateStatesBytes, roughSize, coveredStates, US_RANGE_TEXT } from '../sizes.js';

function showTerms() {
  modal({ title: 'Terms of use', content: h('div', { class: 'terms plain' }, TERMS.map(([title, text]) => [h('h3', null, title), ...text.split('\n').map((p) => h('p', null, p))])) });
}

let current = null; // open settings modal
let dl = { status: 'idle' };
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const buildDay = (b) => (b && /^\d{8}/.test(b) ? day(Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8), 12)) : null);
let picked = new Set();
let choosing = false;

export function initDownloads() {
  onEvent('download:state', (s) => { dl = s; syncPill(); if (current) current.redrawMaps(); });
  api('download:state').then((s) => { dl = s; syncPill(); });
}
// The small status box under the Settings button: shows a map download at a glance and opens Settings, Maps.
let lastStatus = 'idle';
function syncStatus() {
  const box = document.getElementById('dl-status'); const gear = document.getElementById('btn-settings');
  if (!box) return;
  const s = dl; const pending = s.status === 'idle' && s.pending;
  let title = null; let sub = ''; let pct = null; let kind = '';
  if (s.status === 'planning') { title = s.update ? 'Getting the map update ready' : 'Getting your maps ready'; sub = 'Checking the size with the map server'; pct = -1; }
  else if (s.status === 'downloading') { const f = s.totalBytes ? (s.doneBytes || 0) / s.totalBytes : 0; title = `${s.update ? 'Updating maps' : 'Downloading maps'}: ${Math.floor(f * 100)}%`; pct = f; sub = `${formatBytes(s.doneBytes || 0)} of ${formatBytes(s.totalBytes)}${s.secondsLeft ? (s.secondsLeft < 60 ? ', under a minute left' : `, about ${formatDuration(s.secondsLeft)} left`) : ''}`; }
  else if (s.status === 'ready') { title = 'Maps ready to download'; sub = 'Click to see the size and start'; }
  else if (s.status === 'paused' || pending) { title = 'Map download paused'; sub = 'Click to resume'; kind = 'warn'; }
  else if (s.status === 'error') { title = 'Map download stopped'; sub = 'Click to see why and resume'; kind = 'warn'; }
  else if (s.status === 'done' && s.update && s.queued) { title = 'Updating maps'; sub = `${s.queued} more to go`; pct = -1; }
  else if (s.status === 'done' && s.update) { title = 'Map update ready'; sub = 'Restart the app to switch to it. Click for details.'; kind = 'ok'; }
  else if (s.status === 'done') { title = 'Maps downloaded'; sub = 'Zoom in to see streets. Click to close this.'; kind = 'ok'; }
  box.hidden = !title;
  if (gear) gear.classList.toggle('attn', !!title && s.status !== 'done');
  if (title) {
    box.className = kind;
    box.replaceChildren(...[h('span', { class: 't' }, title), pct != null ? h('span', { class: 'progress' + (pct < 0 ? ' indet' : '') }, h('i', { style: { width: `${Math.max(0, pct * 100).toFixed(1)}%` } })) : null, h('span', { class: 's' }, sub)].filter(Boolean));
    box.onclick = async () => { if (dl.status === 'done' && !dl.update) { await api('download:dismiss'); return; } openSettings('maps'); };
    box.dataset.tip = s.status === 'done' ? 'Your maps are ready' : 'Open Settings, Maps for the full download status';
  }
  if (s.status === 'done' && lastStatus !== 'done' && !s.queued) toast(s.update ? 'The map update is downloaded. Restart the app to switch to it.' : `${s.name || 'Your map'} is downloaded and ready`, 6000);
  lastStatus = s.status;
}
// The pill at the bottom left says whether anything is using the internet right now.
// Green "Offline": nothing is. Amber: a map download you started. Red: location is on.
let loc = { on: false, source: null };
let checkingUpdates = false; // Update maps is asking the map server whether newer map data is out
document.addEventListener('goseek-location', (e) => { loc = e.detail; syncPill(); });
function syncPill() {
  syncStatus();
  const pill = document.getElementById('offline-pill'); if (!pill) return;
  const busy = ['planning', 'downloading'].includes(dl.status) || checkingUpdates;
  const wifi = loc.on && loc.source === 'wifi'; const usb = loc.on && loc.source === 'usb';
  pill.classList.toggle('busy', busy && !loc.on); pill.classList.toggle('online', loc.on);
  let text = 'Offline'; let tip = 'The map is not using the internet. Click for details.';
  if (wifi) { text = 'Online'; tip = 'Location is on through Wi-Fi, so Windows is using the internet to find you. Turn off location to go back to offline.'; }
  else if (usb) { text = busy ? 'GPS on, downloading' : 'GPS on'; tip = 'Location is on from a USB GPS receiver. It does not use the internet.'; }
  else if (busy) { text = dl.status === 'downloading' && dl.totalBytes ? `Downloading map ${Math.floor(((dl.doneBytes || 0) / dl.totalBytes) * 100)}%` : 'Contacting map server'; tip = 'A map download you started is using the internet. Nothing else is.'; }
  pill.title = tip; pill.dataset.tip = tip;
  pill.replaceChildren(h('span', { class: 'led' }), text);
}

function seg(options, value, onPick) {
  const el = h('div', { class: 'seg' });
  const draw = (v) => el.replaceChildren(...options.map(([key, label]) => h('button', { 'aria-pressed': String(v === key), onClick: () => { draw(key); onPick(key); } }, label)));
  draw(value);
  return el;
}

export async function openSettings(startPane = 'maps') {
  if (current) current.modal.close();
  choosing = false;
  const info = await api('app:info');
  let regions = await api('packs:regions');
  const pane = h('div', { class: 'pane' });
  const nav = h('nav');
  let active = startPane;

  const panes = {
    maps: ['Maps', 'map', drawMaps],
    display: ['Display', 'sun-moon', drawDisplay],
    data: ['Your data', 'hard-drive', drawData],
    privacy: ['Privacy', 'shield-check', drawPrivacy],
    about: ['About', 'info', drawAbout],
  };
  const drawNav = () => nav.replaceChildren(...Object.entries(panes).map(([key, [label, ic]]) => h('button', { 'aria-selected': String(active === key), onClick: () => { active = key; drawNav(); panes[key][2](); } }, icon(ic), label)));

  // ---------------- Maps ----------------
  function packCard(p) {
    const isStarter = p.kind === 'starter';
    // a map whose own update is downloading is not removed from under that download
    const updating = !!(dl && dl.update && ['planning', 'ready', 'downloading'].includes(dl.status) && (!dl.id || dl.id === p.id));
    return h('div', { class: 'card' }, h('div', { class: 'top' },
      h('span', { class: 't' }, h('div', { class: 'n' }, p.name), h('div', { class: 's' }, isStarter ? `Comes with the app. The whole world at low detail, with terrain, plus ZIP code areas for the whole United States.` : `Street level, ${formatBytes(p.bytes)}${p.created ? `. Downloaded ${new Date(p.created).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : ''}${p.build ? `, with map data from ${new Date(Date.UTC(+p.build.slice(0, 4), +p.build.slice(4, 6) - 1, +p.build.slice(6, 8), 12)).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : ''}`)),
      isStarter ? h('button', { class: 'btn sm', disabled: true, title: 'This map comes with the app. It is always on this computer and needs no download.' }, icon('check'), 'Built in') : h('button', { class: 'btn sm danger', disabled: updating, title: updating ? 'This map is being updated. Wait for the update to finish, or cancel it first.' : null, onClick: async () => {
        if (!(await confirmDialog({ title: `Remove the ${p.name} map?`, message: `This deletes the downloaded map file (${formatBytes(p.bytes)}) from this computer. Your places and routes are not affected. You can download it again later.`, confirmLabel: 'Remove map', danger: true }))) return;
        await api('packs:remove', p.id); toast('Map removed');
      } }, 'Remove')));
  }

  function downloadBlock() {
    const s = dl;
    const free = s.freeBytes ?? regions.freeBytes;
    if (s.status === 'planning') {
      return h('div', { class: 'card' }, h('div', { class: 'n' }, `Checking the size of ${s.name}`),
        h('div', { class: 'progress' + (s.fraction == null ? ' indet' : '') }, h('i', { style: { width: `${Math.round((s.fraction || 0) * 100)}%` } })),
        h('div', { class: 's' }, s.message || 'Contacting the map server'),
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: () => api('download:stop', { discard: true }) }, 'Cancel')));
    }
    if (s.status === 'ready') {
      const tooBig = free != null && s.totalBytes > free - 2e9;
      return h('div', { class: 'card' }, h('div', { class: 'n' }, `${s.name}: ${formatBytes(s.totalBytes)}`),
        h('div', { class: 's' }, `Free space on this drive: ${formatBytes(free)}. Street-level detail for the whole area, straight from today's OpenStreetMap build.`),
        tooBig ? h('div', { class: 'error-text' }, 'There is not enough free space for this map.') : null,
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }),
          h('button', { class: 'btn sm', onClick: () => api('download:stop', { discard: true }) }, 'Cancel'),
          h('button', { class: 'btn sm primary', disabled: tooBig, onClick: async () => { try { await api('download:begin'); } catch (e) { toast(e.message); } } }, icon('download'), 'Download')));
    }
    if (s.status === 'downloading') {
      const pct = s.totalBytes ? (s.doneBytes || 0) / s.totalBytes : 0;
      return h('div', { class: 'card' }, h('div', { class: 'n' }, s.update ? `Updating ${s.name}${s.queued ? `, then ${s.queued} more` : ''}` : `Downloading ${s.name}`),
        h('div', { class: 'progress' }, h('i', { style: { width: `${(pct * 100).toFixed(1)}%` } })),
        h('div', { class: 's' }, `${formatBytes(s.doneBytes || 0)} of ${formatBytes(s.totalBytes)}${s.bytesPerSecond ? `, ${formatBytes(s.bytesPerSecond)} per second` : ''}${s.secondsLeft ? (s.secondsLeft < 60 ? ', under a minute left' : `, about ${formatDuration(s.secondsLeft)} left`) : ''}`),
        h('div', { class: 's', style: { marginTop: '6px' } }, s.update ? 'Your current map keeps working while the new one downloads. You can pause and pick up later.' : 'Keep the laptop plugged in and awake. You can keep using the map, and you can pause and pick up later.'),
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }),
          h('button', { class: 'btn sm', onClick: () => api('download:stop', {}) }, icon('pause'), 'Pause'),
          h('button', { class: 'btn sm danger', onClick: async () => { if (await confirmDialog({ title: 'Cancel this download?', message: 'The part downloaded so far will be deleted.', confirmLabel: 'Cancel download', danger: true })) api('download:stop', { discard: true }); } }, 'Cancel')));
    }
    if (s.status === 'paused' || (s.status === 'idle' && s.pending)) {
      const p = s.status === 'paused' ? { name: s.name, spec: null } : s.pending;
      return h('div', { class: 'card' }, h('div', { class: 'n' }, `Paused: ${p.name}`),
        h('div', { class: 's' }, 'The part already downloaded is kept. Resume when you are back online.'),
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }),
          h('button', { class: 'btn sm danger', onClick: async () => { if (await confirmDialog({ title: 'Discard this download?', message: 'The part downloaded so far will be deleted.', confirmLabel: 'Discard', danger: true })) { await api('download:stop', { discard: true }); await api('download:dismiss'); dl = await api('download:state'); drawMaps(); } } }, 'Discard'),
          h('button', { class: 'btn sm primary', onClick: async () => { const st = await api('download:state'); const spec = st.spec || (st.pending && st.pending.spec) || s.spec || lastSpec; if (!spec) return toast('Nothing to resume.'); await api('download:dismiss'); api('download:prepare', spec, { autoStart: true }); } }, icon('play'), 'Resume')));
    }
    if (s.status === 'done' && s.update) {
      if (s.queued) return h('div', { class: 'card' }, h('div', { class: 'n' }, `${s.name} is updated`), h('div', { class: 's' }, `Starting the next one. ${s.queued} more to go.`));
      // otherwise the restart card at the top of the page says the rest, and the choices below stay available
    }
    if (s.status === 'done' && !s.update) {
      return h('div', { class: 'card' }, h('div', { class: 'top' }, h('span', { class: 't' }, h('div', { class: 'n' }, `${s.name} is ready`), h('div', { class: 's' }, 'The map now works with no internet. Zoom in to see streets.')),
        h('button', { class: 'btn sm primary', onClick: async () => { await api('download:dismiss'); } }, 'OK')));
    }
    if (s.status === 'error') {
      return h('div', { class: 'card' }, h('div', { class: 'n' }, `${s.name} stopped downloading`), h('div', { class: 'error-text' }, s.error),
        s.hasPart ? h('div', { class: 's', style: { marginTop: '6px' } }, 'What was already downloaded is kept. Resume picks up where it stopped.') : null,
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: () => api('download:dismiss') }, 'Dismiss'),
          h('button', { class: 'btn sm primary', onClick: async () => { const again = s.spec || lastSpec; await api('download:dismiss'); if (again) api('download:prepare', again, { autoStart: !!s.hasPart }); } }, s.hasPart ? icon('play') : null, s.hasPart ? 'Resume' : 'Try again')));
    }
    // idle
    if (choosing) {
      const { have } = coveredStates(packsNow);
      const grid = h('div', { class: 'state-grid' }, regions.states.map((st) => have.has(st.code) ? h('label', { class: 'check have', title: 'Already on this computer' }, h('input', { type: 'checkbox', checked: true, disabled: true }), st.name, h('span', { class: 'have-mark', 'aria-label': 'downloaded' }, icon('check'))) : h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: picked.has(st.code), onChange: (e) => { if (e.target.checked) picked.add(st.code); else picked.delete(st.code); btn.disabled = !picked.size; count(); } }), st.name)));
      const tally = h('div', { class: 'size-tally' });
      const count = () => { const bytes = estimateStatesBytes([...picked]); const free = regions.freeBytes; const tight = free != null && bytes > free * 0.9; tally.className = 'size-tally' + (tight ? ' warn' : ''); tally.textContent = picked.size ? `${picked.size} ${picked.size === 1 ? 'state' : 'states'} picked, ${roughSize(bytes)} to download.${tight ? ' That may not fit on this drive.' : free != null ? ` ${Math.round(free / 1e9)} GB free.` : ''}` : 'Pick at least one state.'; };
      const btn = h('button', { class: 'btn sm primary', disabled: !picked.size, onClick: () => start({ type: 'states', codes: [...picked] }) }, 'Check exact size');
      count();
      return h('div', { class: 'card' }, h('div', { class: 'n' }, 'Choose states'), h('div', { class: 's', style: { marginBottom: '8px' } }, 'Each state includes a margin past its border.'), grid, tally,
        h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: () => { choosing = false; drawMaps(); } }, 'Back'), btn));
    }
    const got = coveredStates(packsNow);
    const allStates = regions.states.every((st) => got.have.has(st.code));
    const downloaded = () => h('button', { class: 'btn sm', disabled: true, title: 'This map is already on this computer' }, icon('check'), 'Downloaded');
    return [
      h('div', { class: 'card' }, h('div', { class: 'top' }, h('span', { class: 't' }, h('div', { class: 'n' }, 'Whole United States'), h('div', { class: 's' }, `All 50 states, DC, Puerto Rico and the U.S. Virgin Islands at street level. A large download, ${US_RANGE_TEXT}; the exact size is checked first.`)),
        got.all ? downloaded() : h('button', { class: 'btn sm primary', onClick: () => start({ type: 'us' }) }, 'Check exact size'))),
      h('div', { class: 'card' }, h('div', { class: 'top' }, h('span', { class: 't' }, h('div', { class: 'n' }, 'Just some states'), h('div', { class: 's' }, 'Smaller and faster. A good first download to see street-level maps in minutes.')),
        allStates ? downloaded() : h('button', { class: 'btn sm', onClick: () => { choosing = true; drawMaps(); } }, 'Choose states'))),
    ];
  }
  // ---- updates ----
  function restartCard() {
    if (!dl.restart || (dl.status === 'done' && dl.queued) || ['planning', 'downloading'].includes(dl.status)) return null;
    return h('div', { class: 'card accent', id: 'restart-card' }, h('div', { class: 'top' }, h('span', { class: 't' }, h('div', { class: 'n' }, 'Updated maps are ready'), h('div', { class: 's' }, 'The new maps are downloaded. The app switches to them the next time it starts.')),
      h('button', { class: 'btn sm primary', onClick: async () => { await api('download:dismiss'); const ok = await api('app:restart'); if (!ok) toast('Close the app and open it again to switch.'); } }, 'Restart now')));
  }
  let checking = false;
  function updateRow(packs) {
    const mine = packs.filter((p) => p.kind === 'detail' && p.spec);
    if (!mine.length) return null;
    const busy = ['planning', 'ready', 'downloading'].includes(dl.status);
    const btn = h('button', { class: 'btn sm', id: 'btn-update', disabled: busy || checking, title: 'Asks the map server whether newer map data is out, then downloads it again for the maps you have. Nothing about you or your places is sent.', onClick: async () => {
      checking = true; btn.disabled = true; btn.lastChild.textContent = 'Checking';
      checkingUpdates = true; syncPill(); // the light shows that the map server is being asked
      let r; try { r = await api('packs:checkUpdates'); } catch (e) { checking = false; checkingUpdates = false; syncPill(); drawMaps(); return toast('Could not check for updates: ' + e.message, 6000); }
      checking = false; checkingUpdates = false; syncPill(); drawMaps();
      if (!r.outdated.length) return toast(r.ready.length ? 'The update is already downloaded. Restart the app to switch to it.' : `Your maps are up to date. Newest map data: ${buildDay(r.latest) || 'today'}.`, 5000);
      const total = r.outdated.reduce((a, p) => a + p.bytes, 0); const tight = r.freeBytes != null && total > r.freeBytes - 2e9;
      if (tight) return modal({ title: 'Not enough free space', narrow: true, content: [h('p', null, `The update needs about ${formatBytes(total)} free while it downloads, because your current maps keep working until it is done. This drive has ${formatBytes(r.freeBytes)} free.`)] });
      const names = r.outdated.length === 1 ? r.outdated[0].name : `${r.outdated.length} maps`;
      if (!(await confirmDialog({ title: `Update ${names}?`, message: `Newer map data is out (${buildDay(r.latest) || 'today'}). About ${formatBytes(total)} will be downloaded. Your current maps keep working the whole time, and your pins and routes are not touched. When it is done, restart the app to switch.`, confirmLabel: 'Update' }))) return;
      try { await api('packs:updateAll'); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 6000); }
    } }, icon('download'), h('span', null, 'Update maps'));
    return h('div', { class: 'btn-row', style: { margin: '2px 0 4px' } }, btn);
  }
  let lastSpec = null; let packsNow = app.packs;
  async function start(spec) {
    lastSpec = spec; choosing = false;
    try { await api('download:prepare', spec, {}); } catch (e) { toast(e.message); }
  }

  async function drawMaps() {
    if (active !== 'maps') return;
    const packs = await api('packs:list');
    packsNow = packs;
    regions = await api('packs:regions');
    // address search reads every street in the downloaded maps once, in the background: say how far it has got
    let reading = null; try { reading = await api('search:index'); } catch { reading = null; }
    if (active !== 'maps') return;
    const searchLine = packs.some((p) => p.kind === 'detail') ? h('p', { id: 'index-line', style: { fontSize: '13px', color: 'var(--ink-2)', margin: '6px 2px 0' } }, reading && reading.total ? `Address search is reading your maps: ${Math.min(99, Math.floor((reading.done / reading.total) * 100))}%. It works meanwhile for the part of the map on screen, and for everywhere once this is done.` : 'Address search covers all of your maps.') : null;
    if (reading && reading.total) setTimeout(() => { if (active === 'maps' && document.getElementById('index-line')) drawMaps(); }, 4000);
    pane.replaceChildren(...[
      h('h3', null, 'On this computer'), restartCard(), ...packs.filter((p) => p.kind !== 'relief').map(packCard), searchLine, updateRow(packs),
      h('h3', null, 'Get detailed maps'),
      h('p', null, 'Downloading is the only time this app uses the internet, and only for maps you chose. Map data comes from OpenStreetMap and is refreshed daily at the source.'),
      ...[downloadBlock()].flat(),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', onClick: async () => { try { const r = await api('packs:import'); if (r) toast('Map file added'); } catch (e) { toast(e.message); } } }, icon('folder'), 'Add a map file from disk'))].flat().filter(Boolean));
  }

  // ---------------- Display ----------------
  function drawDisplay() {
    // What the map shows when the app opens. The note under the choice always says what the current choice does.
    const START = { last: 'Now: the app opens where the map was last looking.', country: 'Now: the app opens on the whole country every time. Where the map was looking is not remembered.' };
    const startNow = () => (app.settings.startView === 'country' ? 'country' : 'last');
    const startNote = h('small', { id: 'start-note' }, START[startNow()]);
    const pickStart = async (v) => {
      await saveSetting('startView', v); startNote.textContent = START[v];
      // the whole country: forget the last spot right away. Where I left off: remember where the map is now, unless location has been on.
      await saveSetting('lastView', v === 'country' || locationUsed() ? null : app.view.view());
    };
    pane.replaceChildren(
      h('h3', null, 'When the app opens'),
      h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'The map shows', startNote), seg([['last', 'Where I left off'], ['country', 'The whole country']], startNow(), pickStart)),
      h('h3', null, 'Appearance'),
      h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Theme', h('small', null, 'Automatic follows Windows.')), seg([['dark', 'Dark'], ['light', 'Light'], ['auto', 'Automatic']], app.settings.theme || 'dark', (v) => app.hooks.setTheme(v))),
      h('h3', null, 'Measurements'),
      h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Distance units'), seg([['mi', 'Miles'], ['km', 'Kilometers']], units(), async (v) => { await saveSetting('units', v); app.view.setUnits(v); })),
      h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Coordinates', h('small', null, 'The USNG / MGRS grid is always shown on place cards too.')), seg([['dd', 'Decimal'], ['dms', 'Deg Min Sec'], ['usng', 'USNG']], app.settings.coordFormat || 'dd', (v) => saveSetting('coordFormat', v))),
      h('h3', null, 'Keyboard'),
      h('p', null, h('span', { class: 'kbd' }, '/'), ' search   ', h('span', { class: 'kbd' }, 'Esc'), ' close or cancel   ', h('span', { class: 'kbd' }, '+'), ' ', h('span', { class: 'kbd' }, '-'), ' zoom   ', h('span', { class: 'kbd' }, 'N'), ' north up   ', h('span', { class: 'kbd' }, 'M'), ' measure'),
      h('p', null, 'Right-click the map for quick actions. Hold the right mouse button, or Ctrl and drag, to rotate and tilt.'));
  }

  // ---------------- Your data ----------------
  function drawData() {
    pane.replaceChildren(
      h('h3', null, 'Where your data lives'),
      h('p', null, 'Your places, routes, notes, photos and downloaded maps are stored in one folder on this computer. Everything you save is written there right away and is there the next time you open the app. Nothing is uploaded anywhere.'),
      h('div', { class: 'card' }, h('div', { class: 'top' }, h('span', { class: 't' }, h('div', { class: 'n', style: { userSelect: 'text', overflowWrap: 'anywhere' } }, info.dataDir), h('div', { class: 's' }, `${app.places.length} places, ${app.routes.length} routes, ${app.collections.length} collections`)),
        h('button', { class: 'btn sm', onClick: () => api('shell:openDataFolder') }, icon('folder'), 'Open folder'))),
      info.dataDirLocked ? null : h('div', { class: 'btn-row', style: { marginTop: '8px' } }, h('button', { class: 'btn sm', title: 'Move your pins, routes, photos and maps to another folder or drive', onClick: async () => {
        const pick = await api('data:choose');
        if (!pick || pick.same) return;
        if (!(await confirmDialog({ title: 'Move your data?', message: `Everything moves to ${pick.dir}. Large maps can take a few minutes on another drive. The app restarts when it is done.`, confirmLabel: 'Move and restart' }))) return;
        try { toast('Moving your data. The app will restart.', 60000); const r = await api('data:move', pick.dir); if (!r.restart) toast(r.same ? 'That is the current folder.' : 'Moved.'); } catch (e) { toast('Could not move: ' + e.message, 7000); }
      } }, icon('folder-open'), 'Change folder')),
      h('h3', null, 'Backup'),
      h('p', null, 'Copies your places, routes and photos into a dated folder, for example on an external drive. Map files are not included because they can be downloaded again.'),
      h('button', { class: 'btn primary', onClick: async () => { try { const r = await api('backup:run'); if (r) toast(`Backup saved: ${r.places} places, ${r.routes} routes, ${r.photos} photo files`, 4500); } catch (e) { toast('Backup failed: ' + e.message, 5000); } } }, icon('save'), 'Back up now'));
  }

  // ---------------- Privacy ----------------
  async function drawPrivacy() {
    const locationCard = await locationSettings(() => { if (active === 'privacy') drawPrivacy(); });
    pane.replaceChildren(
      h('h3', null, 'How this app stays private'),
      h('div', { class: 'card' }, h('div', { class: 'n' }, 'The map never goes online'), h('div', { class: 's' }, 'Every map tile, label, search result, route and set of directions comes from files on this computer. The map window is blocked from making any internet request at all.')),
      h('div', { class: 'card' }, h('div', { class: 'n' }, 'One exception, and you start it'), h('div', { class: 's' }, 'Downloading or updating a map connects to a public map server, and only when you ask: for the maps you pick in setup, and when you press Check exact size, Download or Update maps in Settings. It is a plain download of public map data. Nothing about you, your places or this app is sent, and nothing can reach in through it. As with any download, that server can see your internet address.')),
      h('div', { class: 'card' }, h('div', { class: 'n' }, 'Nothing can connect in'), h('div', { class: 's' }, 'The app does not listen for connections, has no account, no ads and no usage tracking.')),
      locationCard,
      h('p', null, `Internet requests blocked from the map window since launch: ${info.blockedRequests}.`));
  }

  // ---------------- About ----------------
  function drawAbout() {
    pane.replaceChildren(
      h('div', { class: 'brand', style: { marginBottom: '8px' } }, h('img', { src: './app-icon.png', alt: '' }), h('span', { class: 'word' }, 'GoSeek'), h('span', { class: 'product' }, `Offline Maps ${info.version}`)),
      h('p', null, 'An early build from JTG Ventures.'),
      h('div', { class: 'btn-row', style: { marginTop: '4px', marginBottom: '14px' } },
        h('button', { class: 'btn sm', onClick: () => api('guide:open') }, 'GoSeek Map Guide'),
        h('button', { class: 'btn sm', onClick: () => showTerms() }, 'Terms of use'),
        h('button', { class: 'btn sm', onClick: () => { m.close(); app.hooks.runSetup(); } }, 'Run setup again')),
      h('h3', null, 'Credits'),
      h('p', null, 'Map data © OpenStreetMap contributors, available under the Open Database License. Detailed map tiles are built by the Protomaps basemap project.'),
      h('p', null, 'Starter map made with Natural Earth. Place search uses GeoNames (CC BY 4.0), the US Cities Database and public ZIP code data.'),
      h('p', null, 'Built with MapLibre GL, PMTiles, Electron and SQLite. Icons by Lucide. Interface type is Atkinson Hyperlegible Next; map labels are Noto Sans.'));
  }

  drawNav();
  const m = modal({ title: 'Settings', content: [], onClose: () => { current = null; } });
  m.body.style.padding = '0';
  m.body.append(h('div', { class: 'settings' }, nav, pane));
  current = { modal: m, redrawMaps: drawMaps };
  panes[active][2]();
}

onEvent('packs:changed', () => { if (current) current.redrawMaps(); });

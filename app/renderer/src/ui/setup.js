// First-run setup: welcome, terms, preferences, choosing maps to download.
import { api } from '../api.js';
import { app, saveSetting } from '../state.js';
import { h, icon, toast, confirmDialog } from '../dom.js';
import { TERMS_VERSION, TERMS } from '../terms.js';
import { estimateStatesBytes, roughSize, coveredStates, US_RANGE_TEXT, US_LOW_BYTES } from '../sizes.js';

// Raise SETUP_VERSION when setup gains pages, so people who set up an older version go through it once more.
export const SETUP_VERSION = 2;
export function needsSetup() { const s = app.settings.setup; return !(s && s.termsVersion === TERMS_VERSION && (s.version || 1) >= SETUP_VERSION); }

export function runSetup() {
  return new Promise((resolve) => {
    const draft = app.settings.setupDraft || null; // set when the app restarted in the middle of setup to move the data folder
    let step = draft ? draft.step : 0;
    let agreed = !!draft;
    let storage = null;
    let guideOnDesktop = !app.info.guideOnDesktop; // the installer may already have put it there
    api('data:info').then((d) => { storage = d; if (step === 3) draw(); });
    let mapChoice = null; // nothing is chosen for the user
    const picked = new Set();
    const { have, all: haveAll } = coveredStates(app.packs);
    const haveNames = app.packs.filter((p) => p.kind === 'detail').map((p) => p.name);
    let regions = null;
    api('packs:regions').then((r) => { regions = r; if (step === 4) draw(); });

    const card = h('div', { class: 'setup-card', role: 'dialog', 'aria-label': 'Set up GoSeek Offline Maps' });
    const scrim = h('div', { class: 'setup-scrim' }, card);
    document.getElementById('modal-root').append(scrim);

    const seg = (options, value, onPick) => {
      const el = h('div', { class: 'seg' });
      const paint = (v) => el.replaceChildren(...options.map(([key, label]) => h('button', { 'aria-pressed': String(v === key), onClick: () => { paint(key); onPick(key); } }, label)));
      paint(value);
      return el;
    };
    const steps = ['Welcome', 'Terms', 'Preferences', 'Storage', 'Maps', 'Ready'];
    const progress = () => h('ol', { class: 'setup-steps' }, steps.map((label, i) => h('li', { class: i === step ? 'now' : i < step ? 'done' : '' }, h('span', { class: 'n' }, i < step ? icon('check') : String(i + 1)), label)));
    const nav = (nextLabel, { disabled = false, onNext, back = true } = {}) => h('div', { class: 'setup-nav' },
      back && step > 0 ? h('button', { class: 'btn', onClick: () => { step--; draw(); } }, 'Back') : h('span'),
      h('button', { class: 'btn primary', disabled, onClick: onNext || (() => { step++; draw(); }) }, nextLabel));

    function draw() {
      let body;
      if (step === 0) {
        body = [
          h('div', { class: 'brand big' }, h('img', { src: './app-icon.png', alt: '' }), h('span', { class: 'word' }, 'GoSeek'), h('span', { class: 'product' }, 'Offline Maps')),
          h('h1', null, 'Welcome to GoSeek Offline Maps'),
          h('p', { class: 'lead' }, 'Maps of the United States that keep working when the internet does not.'),
          h('ul', { class: 'setup-points' },
            h('li', null, icon('wifi-off'), h('span', null, h('strong', null, 'Works with no connection. '), 'Maps, search and your routes are read from this computer.')),
            h('li', null, icon('shield-check'), h('span', null, h('strong', null, 'Private. '), 'No account, no ads, no tracking. The map cannot reach the internet.')),
            h('li', null, icon('map-pin'), h('span', null, h('strong', null, 'Yours. '), 'Pins, routes, notes and photos stay in one folder that you control.'))),
          nav('Get started', { back: false }),
        ];
      } else if (step === 1) {
        const check = h('input', { type: 'checkbox', checked: agreed, onChange: (e) => { agreed = e.target.checked; next.disabled = !agreed; } });
        const next = h('button', { class: 'btn primary', disabled: !agreed, onClick: () => { step++; draw(); } }, 'Agree and continue');
        body = [
          h('h1', null, 'Terms of use'),
          h('p', { class: 'lead' }, 'Please read these before using the app.'),
          h('div', { class: 'terms', tabIndex: 0 }, TERMS.map(([title, text]) => [h('h3', null, title), ...text.split('\n').map((p) => h('p', null, p))])),
          h('label', { class: 'check agree' }, check, 'I have read and agree to these terms'),
          h('div', { class: 'setup-nav' }, h('button', { class: 'btn', onClick: () => { step--; draw(); } }, 'Back'), next),
        ];
      } else if (step === 2) {
        body = [
          h('h1', null, 'Your preferences'),
          h('p', { class: 'lead' }, 'You can change these later in Settings.'),
          h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Theme', h('small', null, 'Automatic follows Windows.')), seg([['dark', 'Dark'], ['light', 'Light'], ['auto', 'Automatic']], app.settings.theme || 'dark', (v) => app.hooks.setTheme(v))),
          h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Distance units'), seg([['mi', 'Miles'], ['km', 'Kilometers']], app.settings.units === 'km' ? 'km' : 'mi', async (v) => { await saveSetting('units', v); app.view.setUnits(v); })),
          h('div', { class: 'setting-row' }, h('span', { class: 't' }, 'Coordinates', h('small', null, 'USNG matches the grid on paper topo maps.')), seg([['dd', 'Decimal'], ['dms', 'Deg Min Sec'], ['usng', 'USNG']], app.settings.coordFormat || 'dd', (v) => saveSetting('coordFormat', v))),
          nav('Continue'),
        ];
      } else if (step === 3) {
        const changeFolder = async () => {
          const pick = await api('data:choose');
          if (!pick || pick.same) return;
          if (!(await confirmDialog({ title: 'Keep your data here?', message: `${pick.dir}. The app restarts once to switch folders, then setup continues from this page.`, confirmLabel: 'Use this folder' }))) return;
          try { await saveSetting('setupDraft', { step: 3 }); const r = await api('data:move', pick.dir); if (!r.restart) { storage = await api('data:info'); draw(); } else toast('Switching folders. The app will restart.', 6000); } catch (e) { toast(e.message, 6000); }
        };
        body = [
          h('h1', null, 'Where to keep your data'),
          h('p', { class: 'lead' }, 'Your pins, routes, notes, photos and downloaded maps are kept in one folder on this computer. Everything you save is written there right away, so it is still there the next time you open the app.'),
          h('div', { class: 'folder-line' }, icon('folder'), h('span', { class: 'p' }, storage ? storage.dir : 'Checking', h('small', null, storage ? `${storage.isDefault ? 'The standard place, inside your Documents folder. ' : ''}${storage.freeBytes != null ? Math.round(storage.freeBytes / 1e9) + ' GB free on this drive.' : ''}` : '')),
            storage && !storage.locked ? h('button', { class: 'btn', onClick: changeFolder }, 'Change folder') : null),
          h('p', { class: 'lead', style: { fontSize: '14px', marginBottom: 0 } }, 'Street-level maps of the whole country are large. Pick a drive with plenty of room. You can move the folder later in Settings, Your data.'),
          nav('Continue'),
        ];
      } else if (step === 4) {
        const option = (key, title, text, extra) => h('label', { class: 'choice' + (mapChoice === key ? ' on' : '') },
          h('input', { type: 'radio', name: 'maps', checked: mapChoice === key, onChange: () => { mapChoice = key; draw(); } }),
          h('span', { class: 't' }, h('strong', null, title), h('small', null, text), mapChoice === key ? extra : null));
        const free = regions && regions.freeBytes != null ? regions.freeBytes : null;
        const freeText = free != null ? ` You have ${Math.round(free / 1e9)} GB free on the drive that holds your data.` : '';
        const tally = h('div', { class: 'size-tally' });
        const count = () => {
          const bytes = estimateStatesBytes([...picked]); const tight = free != null && bytes > free * 0.9;
          tally.className = 'size-tally' + (tight ? ' warn' : '');
          tally.textContent = picked.size ? `${picked.size} ${picked.size === 1 ? 'state' : 'states'} picked, ${roughSize(bytes)} to download.${tight ? ' That may not fit on this drive.' : freeText}` : 'Pick at least one state.';
        };
        count();
        const all = regions ? h('div', { class: 'pick-all' }, h('button', { class: 'link', onClick: () => { for (const st of regions.states) if (!have.has(st.code)) picked.add(st.code); draw(); } }, 'Pick all'), h('button', { class: 'link', onClick: () => { picked.clear(); draw(); } }, 'Clear')) : null;
        const grid = regions ? [all, h('div', { class: 'state-grid' }, regions.states.map((st) => have.has(st.code) ? h('label', { class: 'check have', title: 'Already on this computer' }, h('input', { type: 'checkbox', checked: true, disabled: true }), st.name, h('span', { class: 'have-mark', 'aria-label': 'downloaded' }, icon('check'))) : h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: picked.has(st.code), onChange: (e) => { if (e.target.checked) picked.add(st.code); else picked.delete(st.code); cont.disabled = !picked.size; count(); } }), st.name))), tally] : null;
        const cont = h('button', { class: 'btn primary', disabled: !mapChoice || (mapChoice === 'states' && !picked.size), onClick: () => { step++; draw(); } }, 'Continue');
        body = [
          h('h1', null, 'Choose your maps'),
          h('p', { class: 'lead' }, 'A starter map of the whole country is already built in. Street-level maps, directions and address search need a download. Pick what you want. Sizes here are estimates. The download starts when you finish setup, and you can pause or cancel it any time.'),
          haveNames.length ? h('div', { class: 'size-tally' }, `Already on this computer: ${haveNames.join('; ')}.`) : null,
          haveAll ? null : option('states', haveNames.length ? 'Add some states' : 'Just some states', 'Smaller and faster. Pick the states you need.', grid),
          haveAll ? null : option('us', 'Whole United States', `All 50 states, DC, Puerto Rico and the U.S. Virgin Islands. A large download, ${US_RANGE_TEXT}. Allow time and disk space.`, h('div', { class: 'size-tally' + (free != null && free < US_LOW_BYTES * 1.1 ? ' warn' : '') }, free != null && free < US_LOW_BYTES * 1.1 ? `This drive has ${Math.round(free / 1e9)} GB free, which is probably not enough. Pick some states, or go back and choose a bigger drive.` : `Directions and address search cover everything you download.${freeText}`)),
          option('none', haveNames.length ? 'Keep what I have' : 'Not now', haveNames.length ? 'Use the maps already on this computer. You can download more any time in Settings.' : 'Start with the built-in starter map. You can download maps any time in Settings.'),
          !mapChoice ? h('p', { class: 'lead', style: { fontSize: '14px', margin: '10px 0 0' } }, 'Choose one to continue.') : null,
          h('div', { class: 'setup-nav' }, h('button', { class: 'btn', onClick: () => { step--; draw(); } }, 'Back'), cont),
        ];
      } else {
        body = [
          h('h1', null, 'You are ready'),
          h('p', { class: 'lead' }, mapChoice === 'none' ? (haveNames.length ? 'Your maps are ready to use.' : 'The starter map is ready to use.') : 'Your maps start downloading when you press the button below. You can use the map while they download, and the progress shows at the top right.'),
          h('ul', { class: 'setup-points' },
            h('li', null, icon('map-pin'), h('span', null, h('strong', null, 'Drop a pin. '), 'Click the map, or right-click (press and hold on a touchscreen) for more actions.')),
            h('li', null, icon('route'), h('span', null, h('strong', null, 'Plan a route. '), 'Press the arrow in the search bar, click your start and finish, and pick a course. With a street-level map the line follows the roads.')),
            h('li', null, icon('ruler'), h('span', null, h('strong', null, 'Measure. '), 'Press Measure and click points to see the distance.'))),
          app.info.guideOnDesktop ? h('p', { class: 'lead', style: { fontSize: '14px' } }, 'The GoSeek Map Guide is on your desktop, and under the question mark at the top right of the map.') : h('label', { class: 'check agree' }, h('input', { type: 'checkbox', checked: guideOnDesktop, onChange: (e) => { guideOnDesktop = e.target.checked; } }), 'Put the GoSeek Map Guide on my desktop'),
          nav(mapChoice === 'none' ? 'Open the map' : 'Download and open the map', { onNext: finish }),
        ];
      }
      card.replaceChildren(progress(), h('div', { class: 'setup-body' }, body));
    }

    async function finish() {
      await saveSetting('setup', { termsVersion: TERMS_VERSION, version: SETUP_VERSION, agreed: new Date().toISOString(), firstMaps: mapChoice });
      if (app.settings.setupDraft) await saveSetting('setupDraft', null);
      if (guideOnDesktop) { try { await api('guide:toDesktop'); toast('The GoSeek Map Guide is on your desktop'); } catch (e) { /* the guide is also under the question mark button */ } }
      scrim.remove();
      resolve(mapChoice === 'us' ? { type: 'us' } : mapChoice === 'states' ? { type: 'states', codes: [...picked] } : null);
    }
    draw();
  });
}

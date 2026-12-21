// Find my location. Locked behind a password that the user sets; nothing here runs without it.
// Each time it is turned on the user chooses how to be found (USB GPS receiver or Wi-Fi) and for how long.
import { api, onEvent } from '../api.js';
import { app } from '../state.js';
import { $, h, icon, modal, toast } from '../dom.js';
import { docHtml, esc, today } from '../printdoc.js';

let status = { configured: false, unlocked: false, supported: false, last: { minutes: 15, source: 'wifi' } };
let gps = { state: 'off' };
let busy = false;
let follow = false; // keep the map centered on the dot until the user drags the map
let firstFix = false;
// Once location has been on, the app stops remembering where the map was looking for the rest of this run,
// so the last spot it saves to disk is never your own position.
let used = false;
export const locationUsed = () => used;

const WHY = {
  denied: 'Windows is not sharing location with apps on this computer. Open Windows Settings, then Privacy & security, then Location. Turn on "Location services" and "Let desktop apps access your location", then try again.',
  unknown: 'Windows could not work out where this computer is. It needs Wi-Fi switched on with networks in range.',
  unsupported: 'Finding your location works on Windows in this build.',
  timeout: 'Windows took too long to answer. Try again in a moment.',
  failed: 'Windows did not return a position. Try again in a moment.',
  locked: 'Location is off.',
};
const DURATIONS = [[15, '15 min'], [60, '1 hour'], [240, '4 hours'], ['custom', 'Custom'], [0, 'Until I turn it off']];
const howLong = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); if (m < 60) return `${m} min`; const hrs = Math.floor(m / 60); const rest = m % 60; return rest ? `${hrs} hr ${rest} min` : `${hrs} ${hrs === 1 ? 'hour' : 'hours'}`; };
const clean = (e) => String(e && e.message ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// What the USB receiver is doing, in plain words. tryAgain: offer a button to look again.
function gpsLine() {
  const g = gps;
  if (g.state === 'searching') return { text: 'Looking for a USB GPS receiver' };
  if (g.state === 'no-receiver') return { text: 'No GPS receiver found. Plug it in, then press Look again.', tryAgain: true, warn: true };
  if (g.state === 'no-signal-from-ports') return { text: 'Nothing plugged in is sending GPS data. Check the receiver, then press Look again.', tryAgain: true, warn: true };
  if (g.state === 'lost') return { text: 'The GPS receiver stopped answering. Plug it back in, then press Look again.', tryAgain: true, warn: true };
  if (g.state === 'failed' || g.state === 'unsupported') return { text: 'The GPS receiver could not be read on this computer.', tryAgain: true, warn: true };
  if (g.state === 'waiting') return { text: `Receiver found${g.port ? ' on ' + g.port : ''}. Waiting for satellites${g.sats ? ` (${g.sats} so far)` : ''}. It needs a clear view of the sky.` };
  if (g.state === 'fix') {
    const mph = g.speed != null ? g.speed * 2.23694 : 0;
    const speed = mph >= 2 ? (app.settings.units === 'km' ? `, ${Math.round(mph * 1.609)} km/h` : `, ${Math.round(mph)} mph`) : '';
    return { text: `USB GPS, ${g.sats} satellites${speed}` };
  }
  return { text: 'USB GPS receiver' };
}

function paint() {
  const btn = $('#btn-locate'); const box = $('#loc-box'); if (!btn || !box) return;
  btn.classList.toggle('on', status.unlocked);
  // same button in every state: plain before setup, struck through while off, filled blue while on
  btn.replaceChildren(icon(status.configured && !status.unlocked ? 'locate-off' : 'locate'));
  btn.classList.toggle('off', status.configured && !status.unlocked);
  btn.dataset.tip = status.unlocked ? 'Center the map on my location' : status.configured ? 'Location is off. Press to turn it on. Asks for your location password.' : 'Find my location. You set a password first; nothing is looked up until you do.';
  btn.removeAttribute('title');
  box.hidden = !status.unlocked;
  if (status.unlocked) used = true;
  document.dispatchEvent(new CustomEvent('goseek-location', { detail: { on: !!status.unlocked, source: status.unlocked ? status.source : null } }));
  if (!status.unlocked) { if (app.view) app.view.setMe(null); return; }
  const usb = status.source === 'usb'; const line = usb ? gpsLine() : { text: 'Wi-Fi, through Windows' };
  const left = status.forever ? 'On until you turn it off' : `Turns off by itself in ${howLong(status.until - Date.now())}`;
  box.replaceChildren(...[
    h('div', { class: 't' }, h('span', { class: 'led' }), 'Location is on'),
    h('div', { class: 's' + (line.warn ? ' warn' : '') }, line.text),
    h('div', { class: 's' }, left),
    h('div', { class: 'loc-row' },
      line.tryAgain ? h('button', { class: 'btn sm', onClick: () => api('location:use', { source: 'usb' }) }, 'Look again') : null,
      h('button', { class: 'btn sm', title: 'Change how you are found, or how long location stays on', onClick: () => chooseDialog({ needPassword: false }) }, 'Change'),
      h('button', { class: 'btn sm primary', title: 'Turn location off now. Turning it on again needs your password.', onClick: turnOff }, 'Turn off location')),
  ].filter(Boolean));
}

function field(label, attrs) {
  const input = h('input', { class: 'input', type: 'password', autocomplete: 'off', spellcheck: false, ...attrs });
  return [h('label', { class: 'field' }, h('span', null, label), input), input];
}
// A small form in a dialog. run() gets the typed values; it returns { error } to show a message and stay open.
function ask({ title, intro, fields, confirm, run, extra, above }) {
  return new Promise((resolve) => {
    let done = false;
    const inputs = fields.map(([label, attrs]) => field(label, attrs));
    const err = h('p', { class: 'error-text', hidden: true });
    const go = h('button', { class: 'btn primary', onClick: submit }, confirm);
    async function submit() {
      err.hidden = true; go.disabled = true;
      try {
        const out = await run(...inputs.map(([, el]) => el.value));
        if (out && out.error) { err.textContent = out.error; err.hidden = false; }
        else { done = true; for (const [, el] of inputs) el.value = ''; m.close(); resolve(out || true); }
      } catch (e) { err.textContent = clean(e); err.hidden = false; }
      go.disabled = false;
    }
    const m = modal({ title, narrow: true, content: [
      ...[intro].flat().filter(Boolean).map((t) => h('p', null, t)),
      ...(above || []),
      ...inputs.map(([row]) => row), err,
      h('div', { class: 'btn-row' }, extra ? extra(() => { done = true; m.close(); }, resolve) : null, h('span', { class: 'grow' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'), go),
    ].filter(Boolean), onClose: () => { if (!done) resolve(null); } });
    for (const [, el] of inputs) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    setTimeout(() => { if (inputs[0]) inputs[0][1].focus(); }, 30);
  });
}

// The recovery code as a page to save or print.
function recoveryHtml(code) {
  return docHtml({
    title: 'GoSeek Offline Maps recovery code',
    body: `<h1>Location recovery code</h1>
      <p>This code sets a new location password if the password is forgotten.</p>
      <p class="code">${esc(code)}</p>
      <h2>How to use it</h2>
      <p>In GoSeek Offline Maps, press the location button, choose <b>Forgot password</b>, type this code and pick a new password. Each code works once. Using it gives you a new code, and this one stops working.</p>
      <h2>Keep it safe</h2>
      <p>Print this page and keep it away from the computer, for example with your important papers. Anyone who has this code and the computer can turn location on. If you saved this page as a file, delete the file after printing or move it to a USB stick you keep somewhere else.</p>`,
    foot: `Made on ${esc(today())}. The code is not stored in the app in a form anyone can read.`,
    extraCss: `.code{font:bold 22pt/1.4 Consolas,'Courier New',monospace;letter-spacing:.07em;border:1.5pt solid #111;padding:14pt 8pt;text-align:center;margin:14pt 0 6pt}`,
  });
}

// The recovery code is shown once. The user saves, prints or writes it down before going on.
function showRecoveryCode(code) {
  return new Promise((resolve) => {
    const sheet = h('div', { id: 'print-sheet' },
      h('h1', null, 'GoSeek Offline Maps'), h('h2', null, 'Location recovery code'),
      h('p', { class: 'code' }, code),
      h('p', null, 'This code sets a new location password if the password is forgotten. Each code works once: using it makes a new code.'),
      h('p', null, 'Keep this page somewhere safe, away from the computer. Anyone who has this code and the computer can turn on location.'),
      h('p', { class: 'small' }, `Made on ${today()}`));
    document.body.append(sheet);
    const check = h('input', { type: 'checkbox', onChange: () => { ok.disabled = !check.checked; } });
    const ok = h('button', { class: 'btn primary', disabled: true, onClick: () => m.close() }, 'Done');
    const savePdf = async () => {
      try { const f = await api('file:savePdf', { title: 'Save your recovery code', defaultName: 'GoSeek Offline Maps recovery code.pdf', html: recoveryHtml(code) }); if (f) toast('Recovery code saved as a PDF. Print it, then keep the file somewhere safe.', 6000); } catch (e) { toast('Could not save the PDF: ' + clean(e), 6000); }
    };
    // only Done closes this one, so the code is not dismissed by accident: not Esc, not a click outside, and there is no corner button
    const m = modal({ title: 'Your recovery code', narrow: true, sticky: true, content: [
      h('p', null, 'If you forget the location password, this code is the only way back in. It is shown once and is not stored where anyone can read it.'),
      h('div', { class: 'recovery-code', 'aria-label': 'Recovery code' }, code),
      h('p', null, 'Save it as a PDF, print it, or write it down exactly. Keep it somewhere safe, away from this computer.'),
      h('div', { class: 'btn-row', style: { marginTop: '8px' } },
        h('button', { class: 'btn', title: 'Save a page with the code as a PDF file', onClick: savePdf }, icon('file-down'), 'Save as PDF'),
        h('button', { class: 'btn', title: 'Send the page to a printer', onClick: async () => { const r = await api('window:print'); if (r && !r.ok && r.reason && !/cancel/i.test(r.reason)) toast('Printing did not start. Save it as a PDF or write the code down instead.', 5000); } }, 'Print')),
      h('label', { class: 'check agree' }, check, 'I have saved, printed or written it down'),
      h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), ok),
    ], onClose: () => { sheet.remove(); resolve(); } });
  });
}

const twice = (a, b) => (a !== b ? { error: 'The two passwords do not match.' } : a.length < 8 ? { error: 'Use at least 8 characters.' } : null);

async function setupFlow() {
  const out = await ask({
    title: 'Set up Find my location',
    intro: [
      'Location is off until you set a password. The password does one thing: it turns on Find my location. The rest of the app never asks for it.',
      'After this you choose how to be found: a USB GPS receiver, which needs no internet, or Wi-Fi through Windows.',
    ],
    fields: [['Choose a location password (8 characters or more)', { 'aria-label': 'New password' }], ['Type it again', { 'aria-label': 'Repeat password' }]],
    confirm: 'Set password',
    run: async (a, b) => twice(a, b) || api('location:setup', a),
  });
  if (!out) return false;
  status = out.status; paint();
  await showRecoveryCode(out.recoveryCode);
  return true;
}

async function recoverFlow() {
  const out = await ask({
    title: 'Use your recovery code',
    intro: 'Type the recovery code from your saved or printed page, then choose a new location password. You will get a new recovery code afterward.',
    fields: [['Recovery code', { type: 'text', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX', 'aria-label': 'Recovery code' }], ['New password (8 characters or more)', { 'aria-label': 'New password' }], ['Type it again', { 'aria-label': 'Repeat password' }]],
    confirm: 'Set new password',
    run: async (code, a, b) => { const bad = twice(a, b); if (bad) return bad; const r = await api('location:recover', code, a); return r.ok ? r : { error: 'That recovery code is not right.' }; },
  });
  if (!out) return false;
  status = out.status; paint();
  await showRecoveryCode(out.recoveryCode);
  return true;
}

// Turn location on, or change how it runs: how to be found, for how long, and the password when it is off.
async function chooseDialog({ needPassword }) {
  let source = status.source || (status.last && status.last.source) || 'wifi';
  // the time starts at 15 minutes every time; while on, it starts at what is running now
  const on = status.unlocked;
  let minutes = on && status.minutes != null ? status.minutes : 15;
  let custom = ![15, 60, 240, 0].includes(minutes); let amount = custom ? (minutes % 60 === 0 ? minutes / 60 : minutes) : 30; let unit = custom && minutes % 60 === 0 ? 'hours' : 'minutes';
  const customRow = h('div', { class: 'loc-custom' });
  const total = () => Math.round(Number(amount) * (unit === 'hours' ? 60 : 1));
  const sources = h('div', { class: 'loc-choices' });
  const durations = h('div', { class: 'seg wrap' });
  const draw = () => {
    const opt = (key, title, text, ic) => h('label', { class: 'choice' + (source === key ? ' on' : '') }, h('input', { type: 'radio', name: 'loc-source', checked: source === key, onChange: () => { source = key; draw(); } }), h('span', { class: 't' }, h('strong', null, icon(ic), title), h('small', null, text)));
    sources.replaceChildren(
      opt('usb', 'USB GPS receiver', 'Works with no internet, and follows you as you move. Plug the receiver in first. It needs a clear view of the sky, and the first fix can take a minute or two.', 'usb'),
      opt('wifi', 'Wi-Fi', 'Windows works out where you are from nearby Wi-Fi networks. Needs the internet, and Windows sends the list of networks to Microsoft.', 'wifi'));
    durations.replaceChildren(...DURATIONS.map(([m, label]) => h('button', { 'aria-pressed': String(m === 'custom' ? custom : !custom && minutes === m), onClick: () => { if (m === 'custom') custom = true; else { custom = false; minutes = m; } draw(); } }, label)));
    customRow.hidden = !custom;
    if (custom && !customRow.firstChild) {
      const num = h('input', { class: 'input', type: 'number', min: '1', max: '1440', step: '1', value: String(amount), 'aria-label': 'How long', onInput: (e) => { amount = e.target.value; } });
      const sel = h('select', { class: 'input', 'aria-label': 'Minutes or hours', onChange: (e) => { unit = e.target.value; } }, h('option', { value: 'minutes', selected: unit === 'minutes' }, 'minutes'), h('option', { value: 'hours', selected: unit === 'hours' }, 'hours'));
      customRow.append(h('span', null, 'Turn off after'), num, sel);
    }
  };
  draw();
  const out = await ask({
    title: on ? 'Location settings' : 'Turn on location',
    above: [h('div', { class: 'field' }, h('span', null, 'How should the app find you?'), sources), h('div', { class: 'field' }, h('span', null, 'Keep location on for'), durations, customRow)],
    fields: needPassword ? [['Location password', { 'aria-label': 'Location password' }]] : [],
    confirm: on ? 'Save' : 'Turn on',
    run: async (p) => {
      if (custom) { const m = total(); if (!Number.isFinite(m) || m < 1 || m > 1440) return { error: 'Type a time between 1 minute and 24 hours.' }; minutes = m; }
      const r = on ? await api('location:use', { source, minutes }) : await api('location:unlock', needPassword ? p : null, { source, minutes }); return r.ok ? r : { error: needPassword ? 'That password is not right.' : 'Location could not be turned on. Press the location button and try again.' }; },
    extra: needPassword ? (close, resolve) => h('button', { class: 'link', onClick: async () => { close(); resolve((await recoverFlow()) ? { recovered: true } : null); } }, 'Forgot password') : null,
  });
  if (!out) return false;
  if (out.recovered) return chooseDialog({ needPassword: false });
  status = out.status; gps = status.gps || { state: 'off' }; follow = true; firstFix = true; paint();
  if (status.source === 'wifi') fetchWifi(true);
  else toast('Looking for your USB GPS receiver', 3500);
  return true;
}

function show(r, announce) {
  app.view.setMe(r);
  if (follow) {
    if (firstFix) { app.view.flyTo(r.lat, r.lon, Math.max(app.view.map.getZoom(), r.accuracy && r.accuracy > 1500 ? 11 : 15)); firstFix = false; }
    else app.view.map.easeTo({ center: [r.lon, r.lat], duration: 700 });
  }
  if (announce) { const acc = r.accuracy ? (app.settings.units === 'km' ? `${Math.round(r.accuracy)} m` : `${Math.round(r.accuracy * 3.281)} ft`) : null; toast(acc ? `You are within about ${acc} of the blue dot` : 'Found your location', 4500); }
}

async function fetchWifi(announce) {
  if (busy) return;
  busy = true; $('#btn-locate').classList.add('working');
  let r;
  try { r = await api('location:get'); } catch (e) { r = { ok: false, reason: 'failed' }; }
  busy = false; $('#btn-locate').classList.remove('working');
  if (r.ok) return show(r, announce);
  if (announce && r.reason !== 'locked') modal({ title: 'Location not found', narrow: true, content: [h('p', null, WHY[r.reason] || WHY.failed)] });
}

async function locate() {
  status = await api('location:status');
  if (!status.supported) return toast(WHY.unsupported, 5000);
  if (!status.configured) { if (await setupFlow()) await chooseDialog({ needPassword: false }); return; }
  if (!status.unlocked) { await chooseDialog({ needPassword: true }); return; }
  // already on: bring the map back to the dot
  follow = true;
  if (status.source === 'wifi') { firstFix = true; return fetchWifi(true); }
  if (gps.state === 'fix') { firstFix = true; show(gps, false); } else toast(gpsLine().text, 5000);
}

// The tip shown once setup is finished: it lights up the location button, says what it does and the two ways to be found,
// and offers to set it up now or later. It only talks; setting up runs the same steps as pressing the button.
export async function locationIntro() {
  const btn = $('#btn-locate');
  try { status = await api('location:status'); } catch { return 'skipped'; }
  if (!btn || !status.supported || status.configured || document.querySelector('.coach')) return 'skipped';
  const choice = await new Promise((resolve) => {
    const later = h('button', { class: 'btn', onClick: () => close('later') }, 'Set up later');
    const now = h('button', { class: 'btn primary', onClick: () => close('now') }, 'Set up location now');
    const ring = h('button', { class: 'coach-ring', tabIndex: -1, 'aria-label': 'Set up location now', onClick: () => close('now') });
    const arrow = h('span', { class: 'coach-arrow' });
    const card = h('div', { class: 'coach-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'coach-title', tabIndex: -1 },
      h('h2', { id: 'coach-title' }, icon('locate'), 'Find my location'),
      h('p', null, 'This button shows where you are on the map, only when you ask for it. It stays off until you turn it on with a password you choose.'),
      h('p', { class: 'coach-sub' }, 'There are two ways to be found:'),
      h('ul', { class: 'coach-ways' },
        h('li', null, icon('usb'), h('span', null, h('strong', null, 'USB GPS receiver. '), 'The private way. A receiver only listens to satellites, so your location stays on this computer and is not sent or shared. Works with no internet.')),
        h('li', null, icon('wifi'), h('span', null, h('strong', null, 'Wi-Fi. '), 'No extra hardware. Windows works out where you are from nearby Wi-Fi networks. This needs the internet, and Windows sends the list of networks to Microsoft.'))),
      h('p', { class: 'coach-note' }, 'Either way, location turns itself off, and you can set it up any time by pressing this button.'),
      h('div', { class: 'btn-row' }, h('span', { class: 'grow' }), later, now),
      arrow);
    const root = h('div', { class: 'coach' }, ring, card);
    const place = () => {
      const r = btn.getBoundingClientRect(); const pad = 7; const gap = 20; const edge = 12;
      Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
      const cw = card.offsetWidth; const ch = card.offsetHeight; const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
      let left = r.left - pad - gap - cw; let top = cy - ch + 44; let side = 'left';
      if (left < edge) { side = 'above'; left = r.right - cw; top = r.top - pad - gap - ch; } // no room beside the button: sit above it
      left = Math.max(edge, Math.min(window.innerWidth - cw - edge, left)); top = Math.max(edge, Math.min(window.innerHeight - ch - edge, top));
      Object.assign(card.style, { left: `${left}px`, top: `${top}px` }); card.dataset.side = side;
      if (side === 'left') Object.assign(arrow.style, { top: `${Math.max(18, Math.min(ch - 18, cy - top)) - 7}px`, left: '' });
      else Object.assign(arrow.style, { left: `${Math.max(18, Math.min(cw - 18, cx - left)) - 7}px`, top: '' });
    };
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('later'); return; }
      if (e.key !== 'Tab') { e.stopPropagation(); return; } // map shortcuts wait until the tip is answered. Enter and Space still press the button that has the focus.
      e.preventDefault(); e.stopPropagation();
      (document.activeElement === now ? later : now).focus();
    };
    function close(what) { document.removeEventListener('keydown', keys, true); window.removeEventListener('resize', place); root.remove(); resolve(what); }
    document.getElementById('modal-root').append(root);
    place();
    document.addEventListener('keydown', keys, true); window.addEventListener('resize', place);
    card.focus({ preventScroll: true });
  });
  if (choice === 'now') { if (await setupFlow()) await chooseDialog({ needPassword: false }); }
  else btn.focus({ preventScroll: true });
  return choice;
}

export async function turnOff() { status = await api('location:lock'); gps = { state: 'off' }; paint(); }

// The Find my location card on the Privacy page in Settings.
export async function locationSettings(redraw) {
  status = await api('location:status');
  const rows = [];
  if (!status.supported) rows.push(h('div', { class: 's' }, WHY.unsupported));
  else if (!status.configured) {
    rows.push(h('div', { class: 's' }, 'Off. Nothing about where you are is looked up or shared. To use it, set a location password.'),
      h('div', { class: 'btn-row', style: { marginTop: '10px' } }, h('button', { class: 'btn sm primary', onClick: async () => { if (await setupFlow()) await chooseDialog({ needPassword: false }); redraw(); } }, 'Set up location')));
  } else {
    rows.push(h('div', { class: 's' }, status.unlocked ? `On right now, using ${status.source === 'usb' ? 'a USB GPS receiver' : 'Wi-Fi through Windows'}. It turns off at the time you chose, when you turn it off, and whenever the app closes.` : 'Set up and off. Press the location button on the map, choose USB GPS or Wi-Fi, and type your password to turn it on.'),
      h('div', { class: 's', style: { marginTop: '6px' } }, 'A USB GPS receiver works with no internet and sends nothing anywhere. Wi-Fi location goes through Windows, which sends nearby network names to Microsoft.'),
      h('div', { class: 'btn-row', style: { marginTop: '10px', flexWrap: 'wrap' } },
        status.unlocked ? h('button', { class: 'btn sm', onClick: async () => { await turnOff(); redraw(); } }, 'Turn off location') : null,
        h('button', { class: 'btn sm', onClick: async () => {
          const out = await ask({ title: 'Change location password', intro: 'You will get a new recovery code. The old one stops working.', fields: [['Current password', {}], ['New password (8 characters or more)', {}], ['Type it again', {}]], confirm: 'Change password',
            run: async (old, a, b) => { const bad = twice(a, b); if (bad) return bad; const r = await api('location:change', old, a); return r.ok ? r : { error: 'The current password is not right.' }; } });
          if (out) { await showRecoveryCode(out.recoveryCode); redraw(); }
        } }, 'Change password'),
        h('button', { class: 'btn sm', onClick: async () => { if (await recoverFlow()) redraw(); } }, 'Forgot password'),
        h('button', { class: 'btn sm danger', onClick: async () => {
          const out = await ask({ title: 'Remove location', intro: 'This removes the location password and recovery code from this computer. Find my location stays off until you set it up again.', fields: [['Location password', {}]], confirm: 'Remove', run: async (p) => { const r = await api('location:remove', p); return r.ok ? r : { error: 'That password is not right.' }; } });
          if (out) { status = await api('location:status'); paint(); toast('Location is removed'); redraw(); }
        } }, 'Remove location')));
  }
  return h('div', { class: 'card' }, h('div', { class: 'n' }, 'Find my location'), ...rows);
}

export async function initLocation() {
  $('#controls').prepend(h('div', { id: 'loc-box', hidden: true }), h('button', { class: 'round', id: 'btn-locate', 'aria-label': 'Find my location', onClick: locate }));
  status = await api('location:status'); gps = status.gps || { state: 'off' };
  paint();
  onEvent('location:state', (s) => { const was = status.unlocked; status = s; if (!s.unlocked) gps = { state: 'off' }; paint(); if (was && !s.unlocked) toast('Location is off'); });
  onEvent('location:gps', (g) => { gps = g; if (g.state === 'fix' && status.unlocked) show(g, false); paint(); });
  app.view.map.on('dragstart', () => { follow = false; });
  // the time left, and a fresh Wi-Fi position about once a minute while it is on
  setInterval(() => { if (!status.unlocked) return; paint(); if (status.source === 'wifi') fetchWifi(false); }, 60000);
}

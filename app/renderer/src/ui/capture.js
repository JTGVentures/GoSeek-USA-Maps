// Capture: save a picture of part of the map as a PDF page or a PNG image.
// The screen dims, the user marks the part to keep, and the app saves just that part with the
// panels and buttons left out. Three ways to mark it: drag a box, or use a page-shaped frame
// (portrait or landscape) and move the map underneath it.
import { api } from '../api.js';
import { app } from '../state.js';
import { h, icon, toast } from '../dom.js';
import { docHtml, esc, today } from '../printdoc.js';
import { makeLetters, placeLetters } from './edgeletters.js';

// The room for the picture on a Letter page, in inches, under the heading and above the credit line.
const ROOM = { portrait: [7, 7.8], landscape: [9.5, 5.35] };
const PAGE = { portrait: ROOM.portrait[0] / ROOM.portrait[1], landscape: ROOM.landscape[0] / ROOM.landscape[1] };
let open = null;

export function stopCapture() { if (open) open.close(); }

// title, subtitle: printed above the picture on a PDF page (a route's name, and its distance and time).
export function startCapture({ title, subtitle } = {}) {
  if (open) return;
  let shape = 'free'; let format = 'pdf'; let box = null; let drag = null; let saving = false;
  // A dark map prints as a page of ink. On a dark screen the picture is taken in the light map colors unless the person turns that off.
  const appTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; let light = appTheme === 'dark';
  const map = app.view.map;
  const colors = () => app.view.setTheme(light ? 'light' : appTheme);
  const mapReady = () => new Promise((r) => { if (map.loaded() && map.areTilesLoaded()) return r(); let done = false; const go = () => { if (!done) { done = true; r(); } }; map.once('idle', go); setTimeout(go, 6000); });
  // the picture shows the route and the stops, without the dots, time labels and other ways to go used for editing
  const quiet = (q) => { document.body.classList.toggle('capture-open', q); const ed = app.view.editor; if (ed) { ed.quiet = q; ed.drawLine(); ed.renderBubbles(); } };
  const letters = makeLetters();
  const frame = h('div', { class: 'cap-frame', hidden: true }, ...letters, h('span', { class: 'cap-credit' }, '© OpenStreetMap'));
  const veil = h('div', { class: 'cap-veil' });
  const hint = h('div', { class: 'cap-hint' });
  const seg = (items, get, set) => { const el = h('div', { class: 'seg' }); const draw = () => el.replaceChildren(...items.map(([k, label, tip]) => h('button', { 'aria-pressed': String(get() === k), title: tip, onClick: () => { set(k); draw(); layout(); } }, label))); draw(); return el; };
  const saveBtn = h('button', { class: 'btn primary', id: 'cap-save', onClick: save }, icon('download'), 'Save');
  const bar = h('div', { class: 'cap-bar' },
    h('strong', null, 'Capture the map'),
    seg([['free', 'Free form', 'Drag a box around the part you want'], ['portrait', 'Portrait', 'A tall page. Move the map until it sits right inside the frame.'], ['landscape', 'Landscape', 'A wide page. Move the map until it sits right inside the frame.']], () => shape, (k) => { shape = k; box = null; }),
    seg([['pdf', 'PDF', 'A page ready to print'], ['png', 'PNG', 'A picture file']], () => format, (k) => { format = k; }),
    appTheme === 'dark' ? h('button', { class: 'btn cap-light', id: 'cap-light', 'aria-pressed': 'true', title: 'Take the picture in the light map colors. Easier to read on paper and uses far less ink. Turn it off to keep the dark colors you see now.', onClick: (e) => { light = !light; e.currentTarget.setAttribute('aria-pressed', String(light)); colors(); } }, icon('sun'), 'Light colors') : null,
    h('span', { class: 'grow' }),
    h('button', { class: 'btn', onClick: () => close() }, 'Cancel'), saveBtn);
  const root = h('div', { id: 'capture', class: 'free' }, veil, frame, hint, bar);
  document.body.append(root);

  function pageBox() {
    const top = 84; const pad = 28; const w = window.innerWidth - pad * 2; const hgt = window.innerHeight - top - 52;
    const ratio = PAGE[shape]; let bw = w; let bh = bw / ratio; if (bh > hgt) { bh = hgt; bw = bh * ratio; }
    return { x: Math.round((window.innerWidth - bw) / 2), y: Math.round(top + (hgt - bh) / 2), w: Math.round(bw), h: Math.round(bh) };
  }
  function layout() {
    root.className = shape === 'free' ? 'free' : 'page';
    const b = shape === 'free' ? box : pageBox();
    frame.hidden = !b; veil.hidden = !!b;
    if (b) {
      Object.assign(frame.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' }); placeLetters(letters, b.w, b.h, app.view.map.getBearing(), 11);
      // a small picture keeps only the N, so the letters never crowd the map
      const small = Math.min(b.w, b.h) < 260; letters.forEach((el, i) => { el.hidden = small && i > 0; });
    }
    root.dataset.format = format;
    hint.textContent = shape === 'free' ? (b ? 'Drag again to change it, then press Save' : 'Drag a box around the part of the map you want') : 'Move and zoom the map until it sits right inside the frame, then press Save';
    saveBtn.disabled = !b || b.w < 40 || b.h < 40;
  }
  // free form: drag a box
  const pt = (e) => ({ x: Math.max(0, Math.min(window.innerWidth, e.clientX)), y: Math.max(0, Math.min(window.innerHeight, e.clientY)) });
  const down = (e) => { if (shape !== 'free' || saving || e.button > 0 || bar.contains(e.target)) return; drag = pt(e); box = null; root.setPointerCapture(e.pointerId); e.preventDefault(); layout(); };
  const move = (e) => { if (!drag) return; const p = pt(e); box = { x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) }; layout(); };
  const up = () => { if (!drag) return; drag = null; if (box && (box.w < 40 || box.h < 40)) box = null; layout(); };
  root.addEventListener('pointerdown', down); root.addEventListener('pointermove', move); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Enter' && !saveBtn.disabled) save(); };
  document.addEventListener('keydown', key, true);
  window.addEventListener('resize', layout);
  app.view.map.on('rotate', layout);

  function close() {
    document.removeEventListener('keydown', key, true); window.removeEventListener('resize', layout); app.view.map.off('rotate', layout);
    document.body.classList.remove('capturing'); quiet(false); app.view.setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'); root.remove(); open = null; // the map goes back to the colors the app is in now
    const chip = document.querySelector('[data-chip="capture"]'); if (chip) chip.setAttribute('aria-pressed', 'false');
  }
  const frames = (n) => new Promise((r) => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : r()); step(); });

  async function save() {
    const b = shape === 'free' ? box : pageBox(); if (!b || saving) return;
    saving = true;
    // hide the panels and buttons, keep the map, its pins and routes, and a small credit line inside the picture
    document.body.classList.add('capturing'); root.classList.add('shooting');
    await mapReady(); await frames(3);
    let shot;
    try { shot = await api('capture:grab', { x: b.x, y: b.y, width: b.w, height: b.h }); } catch (e) { shot = null; }
    document.body.classList.remove('capturing'); root.classList.remove('shooting');
    saving = false;
    if (!shot) return toast('The picture could not be taken. Try again.', 5000);
    const name = (title || 'GoSeek map').replace(/[^\w -]+/g, '').trim() || 'GoSeek map';
    let file = null;
    try {
      if (format === 'png') file = await api('capture:savePng', { id: shot.id, defaultName: `${name}.png` });
      else {
        const wide = b.w > b.h;
        // The picture is made as large as the page allows without turning soft (it is never stretched below about
        // 80 dots per inch on paper), and never spills onto a second page.
        const [roomW, roomH] = ROOM[wide ? 'landscape' : 'portrait']; const wIn = b.w / 96; const hIn = b.h / 96;
        const scale = Math.min(roomW / wIn, roomH / hIn, 1.25 * (window.devicePixelRatio || 1));
        const html = docHtml({
          title: name,
          body: `<h1>${esc(title || 'Map')}</h1><p class="when">${subtitle ? esc(subtitle) + '. ' : ''}${esc(today())}</p><img src="om://mem/${shot.id}.png" alt="" style="width:${(wIn * scale).toFixed(2)}in;height:${(hIn * scale).toFixed(2)}in">`,
          foot: 'Map data &copy; OpenStreetMap contributors.',
          extraCss: `h1{font-size:15pt;margin:0} .when{font-size:9.5pt;color:#555;margin:0 0 8pt} img{display:block;margin:0 auto;border:.75pt solid #444} .brand{margin-bottom:8pt} .foot{margin-top:8pt}`,
        });
        file = await api('file:savePdf', { title: 'Save the map as a PDF', defaultName: `${name}.pdf`, html, landscape: wide });
      }
    } catch (e) { toast('Could not save it: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 6000); }
    api('capture:drop', shot.id);
    if (file) { toast(format === 'png' ? 'Map saved as a picture' : 'Map saved as a PDF'); close(); }
  }

  open = { close };
  quiet(true); if (light) colors();
  const chip = document.querySelector('[data-chip="capture"]'); if (chip) chip.setAttribute('aria-pressed', 'true');
  layout();
}

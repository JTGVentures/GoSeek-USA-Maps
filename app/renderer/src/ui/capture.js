// Capture: save a picture of part of the map as a PDF page or a PNG image.
// The screen dims, the user marks the part to keep, and the app saves just that part with the
// panels and buttons left out. Three ways to mark it: drag a box, or use a page-shaped frame
// (portrait or landscape) and move the map underneath it.
import { api } from '../api.js';
import { app } from '../state.js';
import { h, icon, toast } from '../dom.js';
import { docHtml, esc, today } from '../printdoc.js';
import { makeLetters, placeLetters } from './edgeletters.js';

// Shape of the picture area on a Letter page under the page heading: width / height
const PAGE = { portrait: 7 / 8.1, landscape: 9.5 / 5.6 };
let open = null;

export function stopCapture() { if (open) open.close(); }

export function startCapture({ title } = {}) {
  if (open) return;
  let shape = 'free'; let format = 'pdf'; let box = null; let drag = null; let saving = false;
  const letters = makeLetters();
  const frame = h('div', { class: 'cap-frame', hidden: true }, ...letters, h('span', { class: 'cap-credit' }, 'GoSeek Offline Maps. Map data © OpenStreetMap'));
  const veil = h('div', { class: 'cap-veil' });
  const hint = h('div', { class: 'cap-hint' });
  const seg = (items, get, set) => { const el = h('div', { class: 'seg' }); const draw = () => el.replaceChildren(...items.map(([k, label, tip]) => h('button', { 'aria-pressed': String(get() === k), title: tip, onClick: () => { set(k); draw(); layout(); } }, label))); draw(); return el; };
  const saveBtn = h('button', { class: 'btn primary', id: 'cap-save', onClick: save }, icon('download'), 'Save');
  const bar = h('div', { class: 'cap-bar' },
    h('strong', null, 'Capture the map'),
    seg([['free', 'Free form', 'Drag a box around the part you want'], ['portrait', 'Portrait', 'A tall page. Move the map until it sits right inside the frame.'], ['landscape', 'Landscape', 'A wide page. Move the map until it sits right inside the frame.']], () => shape, (k) => { shape = k; box = null; }),
    seg([['pdf', 'PDF', 'A page ready to print'], ['png', 'PNG', 'A picture file']], () => format, (k) => { format = k; }),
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
    if (b) { Object.assign(frame.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' }); placeLetters(letters, b.w, b.h, app.view.map.getBearing(), 13); }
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
    document.body.classList.remove('capturing'); root.remove(); open = null;
    const chip = document.querySelector('[data-chip="capture"]'); if (chip) chip.setAttribute('aria-pressed', 'false');
  }
  const frames = (n) => new Promise((r) => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : r()); step(); });

  async function save() {
    const b = shape === 'free' ? box : pageBox(); if (!b || saving) return;
    saving = true;
    // hide the panels and buttons, keep the map, its pins and routes, and a small credit line inside the picture
    document.body.classList.add('capturing'); root.classList.add('shooting');
    await frames(3);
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
        // the picture fills the page under the heading without spilling onto a second page
        const html = docHtml({
          title: name,
          body: `<h1>${esc(title || 'Map')}</h1><p class="when">Made on ${esc(today())}</p><img src="om://mem/${shot.id}.png" alt="">`,
          foot: 'Map data &copy; OpenStreetMap contributors. Made with GoSeek Offline Maps from maps stored on this computer.',
          extraCss: `h1{font-size:15pt;margin:0} .when{font-size:9.5pt;color:#555;margin:0 0 8pt} img{display:block;max-width:100%;max-height:${wide ? '5.3in' : '7.7in'};margin:0 auto;border:.75pt solid #444} .brand{margin-bottom:8pt} .foot{margin-top:8pt}`,
        });
        file = await api('file:savePdf', { title: 'Save the map as a PDF', defaultName: `${name}.pdf`, html, landscape: wide });
      }
    } catch (e) { toast('Could not save it: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 6000); }
    api('capture:drop', shot.id);
    if (file) { toast(format === 'png' ? 'Map saved as a picture' : 'Map saved as a PDF'); close(); }
  }

  open = { close };
  const chip = document.querySelector('[data-chip="capture"]'); if (chip) chip.setAttribute('aria-pressed', 'true');
  layout();
}

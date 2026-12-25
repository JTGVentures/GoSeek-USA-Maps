// Tiny DOM helpers.
import { ICON_PATHS } from './icons.generated.js';

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'value') el.value = v;
      else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function iconSvg(name, extra = '') {
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" ${extra}>${ICON_PATHS[name] || ICON_PATHS['map-pin']}</svg>`;
}
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = iconSvg(name);
  return t.content.firstChild;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

let toastTimer = null;
// A short note at the bottom of the window. action: { label, onClick } adds one button to it, for undoing what just happened.
export function toast(message, ms = 2600, action = null) {
  const root = $('#toasts');
  clear(root);
  root.append(h('div', { class: 'toast' + (action ? ' with-action' : '') }, h('span', null, message),
    action ? h('button', { class: 'toast-action', onClick: () => { clearTimeout(toastTimer); clear(root); action.onClick(); } }, action.label) : null));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => clear(root), ms);
}

// Modal dialog. Returns { close, body }.
// sticky: only the dialog's own buttons close it. Esc and a click outside do nothing, and there is no corner button.
export function modal({ title, narrow = false, content, onClose, sticky = false }) {
  const root = $('#modal-root');
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey, true); if (onClose) onClose(); };
  // Esc closes the dialog on top only, one at a time
  const onKey = (e) => { if (e.key === 'Escape') { if (root.lastElementChild !== scrim) return; e.stopPropagation(); if (!sticky) close(); } };
  const body = h('div', { class: 'dialog-body' }, content);
  const scrim = h('div', { class: 'scrim', onMousedown: (e) => { if (e.target === scrim && !sticky) close(); } },
    h('div', { class: 'dialog' + (narrow ? ' narrow' : ''), role: 'dialog', 'aria-label': title },
      h('div', { class: 'dialog-head' }, h('h2', null, title), sticky ? null : h('button', { class: 'icon-btn', title: 'Close', onClick: close }, icon('x'))),
      body));
  root.append(scrim);
  document.addEventListener('keydown', onKey, true);
  return { close, body, scrim };
}

export function confirmDialog({ title, message, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const m = modal({
      title, narrow: true,
      content: [
        h('p', null, message),
        h('div', { class: 'btn-row' },
          h('span', { class: 'grow' }),
          h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onClick: () => { answered = true; m.close(); } }, confirmLabel)),
      ],
      onClose: () => resolve(answered),
    });
  });
}

// Hover tips: a small translucent box that explains a button, shown after a short pause.
export function initTips() {
  const tip = h('div', { id: 'tip', role: 'tooltip', hidden: true });
  document.body.append(tip);
  let timer = null; let current = null;
  const hide = () => { clearTimeout(timer); timer = null; current = null; tip.hidden = true; };
  const show = (el) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    tip.textContent = text; tip.hidden = false;
    const r = el.getBoundingClientRect(); const t = tip.getBoundingClientRect();
    let x = r.left + r.width / 2 - t.width / 2; let y = r.bottom + 8;
    if (y + t.height > window.innerHeight - 6) y = r.top - t.height - 8;
    x = Math.max(8, Math.min(x, window.innerWidth - t.width - 8));
    tip.style.left = Math.round(x) + 'px'; tip.style.top = Math.round(y) + 'px';
  };
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest && e.target.closest('[title], [data-tip]');
    if (!el || el === current) return;
    // Take over from the system tooltip so only ours shows
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.dataset.tip); el.removeAttribute('title'); }
    hide(); current = el;
    timer = setTimeout(() => show(el), 380);
  });
  document.addEventListener('mouseout', (e) => { if (current && !current.contains(e.relatedTarget)) hide(); });
  for (const ev of ['mousedown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, hide, { capture: true, passive: true });
  window.addEventListener('blur', hide);
}

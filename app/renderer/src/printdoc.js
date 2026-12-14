// Pages the app saves as PDF or prints share one plain, traditional look with the GoSeek mark at the top.
const SHIELD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="34" height="34"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5D8BFF"/><stop offset="1" stop-color="#2F5FE8"/></linearGradient></defs><path d="M256 46 L432 102 V250 C432 368 350 440 256 472 C162 440 80 368 80 250 V102 Z" fill="url(#s)" stroke="#6E97FF" stroke-width="14" stroke-linejoin="round"/><path d="M 173.3 230.4 A 84 84 0 1 0 241.4 162.3" fill="none" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round"/><circle cx="196.6" cy="185.6" r="24" fill="#FFFFFF"/></svg>';

export const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const today = () => new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

// body: HTML for the page. foot: one line of small print at the bottom.
export function docHtml({ title, body, foot = '', extraCss = '' }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:11.5pt/1.45 Georgia,'Times New Roman',serif;color:#111;margin:0}
    .brand{display:flex;align-items:center;gap:8pt;border-bottom:1.5pt solid #2f5fe8;padding-bottom:7pt;margin-bottom:16pt}
    .brand b{font:700 17pt Arial,Helvetica,sans-serif;letter-spacing:-.01em;color:#111}
    .brand span{font:11pt Arial,Helvetica,sans-serif;color:#555;border-left:.75pt solid #999;padding-left:8pt}
    h1{font-size:20pt;margin:0 0 4pt} h2{font-size:13pt;margin:18pt 0 6pt}
    p{margin:0 0 8pt}
    table{border-collapse:collapse;width:100%} th,td{text-align:left;padding:5pt 6pt;border-bottom:.5pt solid #bbb;vertical-align:top}
    th{font:600 9pt Arial,Helvetica,sans-serif;color:#444;border-bottom:1pt solid #444} tr{break-inside:avoid}
    .n{white-space:nowrap;width:1%;font-weight:bold} .d{white-space:nowrap} .c{white-space:nowrap;font:9.5pt Consolas,'Courier New',monospace;color:#333}
    .foot{margin-top:18pt;font-size:9pt;color:#555;border-top:.5pt solid #bbb;padding-top:6pt}
    ${extraCss}
  </style></head><body>
    <div class="brand">${SHIELD}<b>GoSeek</b><span>Offline Maps</span></div>
    ${body}
    ${foot ? `<p class="foot">${foot}</p>` : ''}
  </body></html>`;
}

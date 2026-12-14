// Development test harness. Runs inside the app when OM_TEST_SCRIPT points here
// (never in a packaged build). Drives the window and saves screenshots.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ app, getWindow, store, packs }) => {
  const outDir = process.env.OM_SHOTS || '/tmp/om-shots';
  fs.mkdirSync(outDir, { recursive: true });
  const scenario = require(path.resolve(process.env.OM_SCENARIO));
  const win = getWindow();
  const wc = win.webContents;
  const logs = [];
  wc.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' || e.level === 'warning' || /error/i.test(m)) logs.push(`[${e.level}] ${m} (${(e.sourceId || '').split('/').pop()}:${e.lineNumber})`); });
  wc.on('render-process-gone', (_e, d) => logs.push('RENDERER GONE ' + JSON.stringify(d)));
  wc.on('did-fail-load', (_e, code, desc, url) => logs.push(`LOAD FAIL ${code} ${desc} ${url}`));
  const js = (code) => wc.executeJavaScript(code, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = {
    win, wc, js, sleep, store, packs, logs,
    async waitFor(expr, ms = 20000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await js(`!!(${expr})`)) return true; } catch { /* retry */ } await sleep(150); } throw new Error('timeout waiting for ' + expr); },
    async idle(ms = 12000) { await js(`new Promise((r) => { const m = window.__map; if (!m) return r(); const t = setTimeout(r, ${ms}); const check = () => { if (m.loaded() && m.areTilesLoaded()) { clearTimeout(t); setTimeout(r, 350); } else m.once('idle', check); }; check(); })`); },
    async shot(name) { await sleep(250); const img = await wc.capturePage(); fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG()); console.log('shot', name, img.getSize()); },
    async click(sel) { const ok = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`); if (!ok) throw new Error('no element ' + sel); await sleep(200); },
    async clickText(text, root = 'body') { const ok = await js(`(() => { const els = [...document.querySelector(${JSON.stringify(root)}).querySelectorAll('button, .item, .result')].filter((e) => e.offsetParent !== null && e.textContent.trim().includes(${JSON.stringify(text)})); if (!els.length) return false; els[els.length - 1].click(); return true; })()`); if (!ok) throw new Error('no button with text ' + text); await sleep(250); },
    async type(sel, text) { await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(350); },
    async mapClick(lon, lat, button = 'left') {
      const p = await js(`(() => { const p = window.__map.project([${lon}, ${lat}]); const r = document.getElementById('map').getBoundingClientRect(); return { x: Math.round(p.x + r.left), y: Math.round(p.y + r.top) }; })()`);
      wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button, clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button, clickCount: 1 });
      if (button === 'right') wc.sendInputEvent({ type: 'contextMenu', x: p.x, y: p.y });
      await sleep(400);
    },
    async view(lon, lat, zoom) { await js(`window.__map.jumpTo({ center: [${lon}, ${lat}], zoom: ${zoom} }); 1`); await api.idle(); },
  };
  (async () => {
    try {
      await api.waitFor('window.__omReady', 40000);
      await js('window.__map = window.__omMap; 1');
      await api.idle();
      await scenario(api);
      console.log('SCENARIO OK');
    } catch (e) { console.log('SCENARIO FAILED', e.stack || e); try { await api.shot('failure'); } catch { /* ignore */ } }
    if (logs.length) console.log('RENDERER LOG:\n' + [...new Set(logs)].slice(0, 40).join('\n'));
    app.quit();
  })();
};

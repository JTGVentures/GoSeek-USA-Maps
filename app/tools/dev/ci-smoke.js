// A short run of the real app for the Windows test machine. No downloaded maps are needed.
// Used by .github/workflows/windows-test.yml through tools/dev/harness.js.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');

module.exports = async (t) => {
  const passed = []; const failed = [];
  const check = (name, ok, extra = '') => { (ok ? passed : failed).push(name + (ok || !extra ? '' : ' [' + extra + ']')); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : '')); };
  const done = () => { if (process.env.OM_RESULT) fs.writeFileSync(process.env.OM_RESULT, JSON.stringify({ passed, failed })); };
  try {
    t.win.setBounds({ x: 0, y: 0, width: 1400, height: 900 }); await t.sleep(800);
    check('runs on this system', true, process.platform + ' ' + process.arch);
    await t.waitFor(`document.querySelector('.setup-card')`, 15000);
    await t.shot('01-setup');
    await t.clickText('Get started');
    await t.js(`document.querySelector('.agree input').click(); 1`); await t.clickText('Agree and continue'); await t.clickText('Continue'); await t.sleep(300);
    check('storage page shows the data folder', (await t.js(`document.querySelector('.folder-line').innerText`)).includes('om-data'));
    await t.clickText('Continue'); await t.sleep(400);
    check('no maps are picked for the user', await t.js(`[...document.querySelectorAll('.setup-card button')].find(b => b.textContent === 'Continue').disabled`));
    await t.js(`document.querySelector('input[name=maps]').click(); 1`); await t.sleep(300);
    await t.js(`[...document.querySelectorAll('.state-grid input')][31].click(); 1`); await t.sleep(200);
    check('size estimate shows', /1 state picked, about/.test(await t.js(`document.querySelector('.size-tally').textContent`)));
    await t.js(`[...document.querySelectorAll('input[name=maps]')].pop().click(); 1`); await t.sleep(200); await t.clickText('Continue');
    await t.js(`(() => { const b = document.querySelector('.setup-card .agree input'); if (b && b.checked) b.click(); })(); 1`);
    await t.clickText('Open the map'); await t.sleep(900);
    check('setup finishes', !(await t.js(`!!document.querySelector('.setup-card')`)));
    // where location can work, a tip points at the location button and offers to set it up now or later
    if (process.platform === 'win32' || process.env.OM_TEST_LOCATION || process.env.OM_TEST_NMEA) {
      await t.waitFor(`document.querySelector('.coach-card')`, 6000).catch(() => {});
      const tip = await t.js(`(() => { const c = document.querySelector('.coach-card'); const b = document.querySelector('#btn-locate'); const r = document.querySelector('.coach-ring'); if (!c || !b || !r) return null;
        const br = b.getBoundingClientRect(); const rr = r.getBoundingClientRect(); const cr = c.getBoundingClientRect();
        return { text: c.innerText, off: Math.max(Math.abs(br.left + br.width / 2 - rr.left - rr.width / 2), Math.abs(br.top + br.height / 2 - rr.top - rr.height / 2)),
          inside: cr.left >= 0 && cr.top >= 0 && cr.right <= innerWidth && cr.bottom <= innerHeight, apart: cr.right <= rr.left || cr.bottom <= rr.top }; })()`);
      check('after setup a tip lights up the location button', !!tip && tip.off < 1 && tip.inside && tip.apart, JSON.stringify(tip && { off: tip.off, inside: tip.inside, apart: tip.apart }));
      check('the tip explains both ways and offers now or later', !!tip && /USB GPS receiver/.test(tip.text) && /not sent or shared/.test(tip.text) && /Wi-Fi/.test(tip.text) && /Set up later/.test(tip.text) && /Set up location now/.test(tip.text));
      await t.shot('01b-location-tip');
      // the map shortcuts wait until the tip is answered
      for (const k of ['m', '+']) { for (const type of ['keyDown', 'char', 'keyUp']) t.wc.sendInputEvent({ type, keyCode: k }); await t.sleep(150); }
      await t.sleep(600);
      check('map shortcuts do nothing while the tip is up', await t.js(`document.querySelector('#hud').hidden && Math.abs(window.__omMap.getZoom() - 3.6) < 0.2 && !!document.querySelector('.coach-card')`));
      await t.clickText('Set up later'); await t.sleep(400);
      check('Set up later closes the tip and leaves location off', !(await t.js(`!!document.querySelector('.coach')`)) && (await t.js(`window.om.call('location:status')`)).configured === false);
    }
    check('the map starts on the whole country', Math.abs((await t.js(`window.__omMap.getZoom()`)) - 3.6) < 0.5);
    await t.view(-96.5, 38.6, 4); await t.shot('02-map');
    check('the map draws', (await t.js(`window.__omMap.loaded() && window.__omMap.queryRenderedFeatures().length`)) > 20);
    // search the built-in place list
    await t.js(`document.querySelector('#search-input').focus(); 1`); await t.type('#search-input', 'albany'); await t.sleep(1500);
    check('search finds a city', /Albany/.test(await t.js(`document.querySelector('#results').innerText`)));
    await t.js(`document.querySelector('#btn-clear').click(); document.querySelector('#search-input').blur(); 1`); await t.sleep(300);
    // pin
    await t.mapClick(-98.0, 39.5); await t.sleep(900); await t.clickText('Save', '#sheet'); await t.sleep(800);
    check('a pin is saved to disk', t.store.listPlaces().length === 1);
    await t.click('.sheet-head .icon-btn'); await t.sleep(300);
    // a hand-drawn route (no street map on this machine)
    await t.click('#btn-route'); await t.sleep(600);
    await t.mapClick(-100, 40); await t.mapClick(-95, 38); await t.sleep(700);
    check('a route can be drawn', /mi/.test(await t.js(`(document.querySelector('.totals') || { innerText: '' }).innerText`)));
    await t.clickText('Save route'); await t.sleep(800);
    check('a route is saved to disk', t.store.listRoutes().length === 1);
    await t.click('.sheet-head .icon-btn'); await t.sleep(300); await t.shot('03-route');
    // a route built only from the right-click menu, in the order a person would: start, stop, stop, finish
    await t.click('#btn-route'); await t.sleep(600);
    const pickMenu = async (lon, lat, label) => { await t.mapClick(lon, lat, 'right'); await t.sleep(400); await t.clickText(label, '#context-menu'); await t.sleep(600); };
    const stopRows = () => t.js(`[...document.querySelectorAll('#sheet .stop')].map((e) => e.querySelector('.role').textContent + ' ' + ((e.querySelector('.s') || {}).textContent || '')).join(' | ')`);
    // the rows as "Role:longitude", longitude rounded to a whole degree
    const rowLons = async () => (await stopRows()).split(' | ').map((r) => { const m = /^(Start|Finish|Stop \d+).*?(-\d+\.\d+)\s*$/.exec(r); return m ? `${m[1]}:${Math.round(+m[2])}` : r; }).join(' ');
    await pickMenu(-106, 41, 'Make this the start');
    await pickMenu(-103, 37, 'Add a stop here');
    // a stop is always a numbered stop: with no finish yet it is Stop 1, and the Finish row stays empty
    check('right-click "Add a stop here" with only a start set adds Stop 1, not a finish', /^Start:-106 Stop 1:-103 Finish/.test(await rowLons()) && !/Finish:-/.test(await rowLons()), await stopRows());
    await pickMenu(-93, 41, 'Add a stop here');
    check('a second one is Stop 2, Stop 1 stays where it was, and the Finish is still empty', /^Start:-106 Stop 1:-103 Stop 2:-93 Finish/.test(await rowLons()) && !/Finish:-/.test(await rowLons()), await stopRows());
    check('the map shows S, 1 and 2, and no F', (await t.js(`[...document.querySelectorAll('.maplibregl-marker.vertex.lettered')].map((e) => e.textContent.trim()).join('')`)) === 'S12');
    // a right-click that lands on one of the route's dots still opens the menu
    await t.mapClick(-104.5, 39, 'right'); await t.sleep(400);
    check('a right-click on a dot of the route opens the menu', await t.js(`!document.querySelector('#context-menu').hidden && /Add a stop here/.test(document.querySelector('#context-menu').textContent)`), await t.js(`(document.elementFromPoint(...(() => { const p = window.__map.project([-104.5, 39]); const r = document.getElementById('map').getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; })()) || {}).className`));
    await t.js(`document.querySelector('#context-menu').hidden = true; 1`);
    await pickMenu(-90, 37, 'Make this the finish');
    check('start, two stops and a finish from the right-click menu, in order', (await rowLons()) === 'Start:-106 Stop 1:-103 Stop 2:-93 Finish:-90', await stopRows());
    await pickMenu(-100, 35.5, 'Add a stop here');
    check('one more stop goes in before the finish', (await rowLons()) === 'Start:-106 Stop 1:-103 Stop 2:-93 Stop 3:-100 Finish:-90', await stopRows());
    await t.clickText('Add stop', '#sheet'); await t.sleep(400); await t.mapClick(-93, 35); await t.sleep(700);
    check('the Add stop button then a click on the map adds a stop', (await rowLons()) === 'Start:-106 Stop 1:-103 Stop 2:-93 Stop 3:-100 Stop 4:-93 Finish:-90', await stopRows());
    // every marker and dot of the route must sit on the line that is drawn, not beside it
    const offLine = await t.js(`(() => { const map = window.__omMap; const cr = map.getCanvas().getBoundingClientRect(); const lines = map.getSource('draft').serialize().data.features.filter((f) => f.geometry.type === 'LineString').map((f) => f.geometry.coordinates.map((c) => map.project(c)));
      const far = (p) => { let best = Infinity; for (const l of lines) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; const dx = b.x - a.x, dy = b.y - a.y; const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy)); } return best; };
      const all = [...document.querySelectorAll('.vertex')].map((e) => { const r = e.getBoundingClientRect(); return Math.round(far({ x: r.x + r.width / 2 - cr.x, y: r.y + r.height / 2 - cr.y }) * 10) / 10; }); return { count: all.length, worst: Math.max(...all) }; })()`);
    check('all ' + offLine.count + ' markers and dots of the route sit on its line', offLine.count >= 6 && offLine.worst <= 6, JSON.stringify(offLine));
    await t.shot('03b-menu-route');
    await t.click('.sheet-head .icon-btn'); await t.sleep(300);
    // measure: the dots sit on the corners, Done asks, and the path can be saved as a route
    await t.clickText('Measure', '#chips'); await t.sleep(400);
    await t.mapClick(-104, 39); await t.mapClick(-101, 38); await t.mapClick(-99, 40); await t.sleep(400);
    const mOff = await t.js(`(() => { const map = window.__omMap; const cr = map.getCanvas().getBoundingClientRect(); const line = map.getSource('draft').serialize().data.features.find((f) => f.geometry.type === 'LineString'); const px = line.geometry.coordinates.map((c) => map.project(c)); const dots = [...document.querySelectorAll('.maplibregl-marker.vertex')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2 - cr.x, y: r.y + r.height / 2 - cr.y }; }); const bad = [...document.querySelectorAll('.maplibregl-marker')].filter((e) => getComputedStyle(e).position !== 'absolute').length; return { dots: dots.length, bad, worst: Math.round(Math.max(...dots.map((d) => Math.min(...px.map((p) => Math.hypot(p.x - d.x, p.y - d.y))))) * 10) / 10 }; })()`);
    check('the three dots of a measurement sit on its corners', mOff.dots === 3 && mOff.bad === 0 && mOff.worst <= 2.5, JSON.stringify(mOff));
    await t.clickText('Done', '#hud'); await t.sleep(500);
    check('Done asks whether to save the measurement', await t.js(`/Save this measurement/.test((document.querySelector('#modal-root .dialog') || { innerText: '' }).innerText)`));
    await t.click('#measure-save'); await t.sleep(1200);
    const mr = (await t.js(`window.om.call('routes:list')`)).find((r) => /^Measured path/.test(r.name));
    check('the measurement is saved as a route with its three points', !!mr && mr.stops.length === 3 && mr.style === 'draw' && mr.distance_m > 1000, JSON.stringify(mr ? { name: mr.name, stops: mr.stops.length, style: mr.style } : null));
    await t.js(`(() => { const d = [...document.querySelectorAll('#modal-root .dialog button')].find((b) => /Discard|Leave|Close without/.test(b.textContent)); if (d) d.click(); })(); 1`); await t.sleep(300);
    // the measure bar is one tidy row, and two right-clicks in quick succession both open the menu
    await t.clickText('Measure', '#chips'); await t.sleep(400); await t.mapClick(-104, 39); await t.mapClick(-101, 38); await t.sleep(300);
    const bar = await t.js(`(() => { const h = document.querySelector('#hud'); const a = h.children[0].getBoundingClientRect(); const b = h.querySelector('.tools').getBoundingClientRect(); const r = h.getBoundingClientRect(); return { oneRow: b.top < a.bottom - 4, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, width: Math.round(r.width) }; })()`);
    check('the measure bar is one row inside the window', bar.oneRow && bar.inside, JSON.stringify(bar));
    await t.clickText('Done', '#hud'); await t.sleep(400); await t.click('#measure-discard'); await t.sleep(400);
    check('Don\'t save clears the measurement', await t.js(`document.querySelector('#hud').hidden && !document.querySelector('.maplibregl-marker.vertex')`));
    await t.mapClick(-104, 39, 'right'); await t.mapClick(-100, 38.5, 'right'); await t.sleep(300);
    check('a second right-click straight after the first still opens the menu', await t.js(`!document.querySelector('#context-menu').hidden`));
    await t.js(`document.querySelector('#context-menu').hidden = true; 1`);
    // Settings, Display says what the map shows when the app opens, and which choice is on
    await t.click('#btn-settings'); await t.sleep(500); await t.clickText('Display', '#modal-root'); await t.sleep(400);
    const startChoice = () => t.js(`(() => { const b = [...document.querySelectorAll('#modal-root .seg button')].filter((x) => /^(Where I left off|The whole country)$/.test(x.textContent)); return b.map((x) => x.textContent + ':' + x.getAttribute('aria-pressed')).join(' | ') + ' | ' + (document.querySelector('#start-note') || { textContent: '' }).textContent; })()`);
    check('Settings, Display: the map opens where it was left, and says so', /^Where I left off:true \| The whole country:false \| Now: the app opens where the map was last looking/.test(await startChoice()), await startChoice());
    await t.clickText('The whole country', '#modal-root'); await t.sleep(400);
    check('choosing The whole country says so and forgets the last view', /The whole country:true \| Now: the app opens on the whole country every time/.test(await startChoice()) && (await t.js(`window.om.call('settings:all')`)).lastView == null && (await t.js(`window.om.call('settings:all')`)).startView === 'country', await startChoice());
    await t.clickText('Where I left off', '#modal-root'); await t.sleep(400);
    check('choosing Where I left off again remembers where the map is', /^Where I left off:true/.test(await startChoice()) && !!(await t.js(`window.om.call('settings:all')`)).lastView);
    await t.click('#modal-root .dialog-head .icon-btn'); await t.sleep(300);
    check('the guide is built in, under its name and with a quick start', (await t.js(`fetch('./guide.html').then(r => r.text()).then(x => x.includes('<title>GoSeek Map Guide</title>') && x.includes('id="quick"'))`)) === true);
    // location: the lock, then the real call to Windows (a test machine usually has location off, which is a valid answer)
    check('location is locked before setup', (await t.js(`window.om.call('location:get')`)).reason === 'locked');
    const secret = crypto.randomBytes(9).toString('base64');
    const made = await t.js(`window.om.call('location:setup', ${JSON.stringify(secret)})`);
    check('location password can be set and gives a recovery code', /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/.test(made.recoveryCode));
    check('location stays off after setup until it is turned on', (await t.js(`window.om.call('location:get')`)).reason === 'locked');
    check('a wrong password does not turn it on', !(await t.js(`window.om.call('location:unlock', 'not-the-password', { source: 'wifi', minutes: 15 })`)).ok);
    const on = await t.js(`window.om.call('location:unlock', ${JSON.stringify(secret)}, { source: 'wifi', minutes: 15 })`);
    check('the password turns it on with Wi-Fi for 15 minutes', on.ok && on.status.unlocked && on.status.source === 'wifi' && Math.abs((on.status.until - Date.now()) / 60000 - 15) < 1);
    await t.sleep(600);
    check('the light at the bottom left says Online in red while Wi-Fi location is on', await t.js(`(() => { const p = document.querySelector('#offline-pill'); return p.innerText.trim() === 'Online' && p.classList.contains('online'); })()`), await t.js(`document.querySelector('#offline-pill').innerText`));
    const pos = await t.js(`window.om.call('location:get')`);
    console.log('location answer:', JSON.stringify(pos));
    check('Windows answers the location request', pos.ok === true || ['denied', 'unknown'].includes(pos.reason), JSON.stringify(pos));
    // USB receiver: the real search of this computer's COM ports. A test machine has no receiver, and the app must say so.
    await t.js(`window.__gps = []; window.om.on('location:gps', (g) => window.__gps.push(g.state)); 1`);
    const usb = await t.js(`window.om.call('location:use', { source: 'usb' })`);
    check('switches to the USB receiver while on', usb.ok && usb.status.source === 'usb');
    let gps = [];
    for (let i = 0; i < 180; i++) { gps = await t.js(`window.__gps`); if (gps.some((g) => g !== 'searching')) break; await t.sleep(500); }
    console.log('usb receiver search:', gps.join(' > '));
    // the receiver search is built for Windows; elsewhere the app must say it cannot read one
    const want = process.platform === 'win32' ? ['no-receiver', 'no-signal-from-ports'] : ['unsupported'];
    check('the USB search finishes and reports no receiver', gps.some((g) => want.includes(g)), gps.join(' > '));
    check('the box on the map says so', /No GPS receiver found|Nothing plugged in is sending GPS data|could not be read on this computer/.test(await t.js(`document.querySelector('#loc-box').innerText`)));
    await t.js(`window.om.call('location:lock')`);
    check('location turns off', (await t.js(`window.om.call('location:get')`)).reason === 'locked' && (await t.js(`document.querySelector('#loc-box').hidden`)));
    // ZIP code areas ship with the app: a spot answers with its ZIP code even with no street map downloaded
    const zipSpot = await t.js(`window.om.call('search:reverse', 34.0731, -118.4004)`);
    check('the built-in ZIP code areas answer inside the app', !!zipSpot && zipSpot.zip === '90210' && zipSpot.zipExact === true, JSON.stringify(zipSpot));
    // street address search, on a small made-up street plan (see tools/test/address-search.js)
    for (const a of require(path.join(__dirname, '../test/address-search.js')).run()) check(a.name, a.ok, a.ok ? '' : a.extra.slice(0, 300));
    check('open water has no ZIP code', (await t.js(`window.om.call('search:reverse', 43.5, -87.0)`)) === null);
    // saving files: a PDF page and a picture of the map
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'om-save-')); process.env.OM_TEST_SAVE_DIR = outDir;
    const pdf = await t.js(`window.om.call('file:savePdf', { defaultName: 'test page.pdf', html: '<!doctype html><html><body><h1>GoSeek</h1><p>Test page</p></body></html>' })`);
    check('a PDF page is written', !!pdf && fs.existsSync(pdf) && fs.readFileSync(pdf).subarray(0, 5).toString() === '%PDF-', pdf ? String(fs.statSync(pdf).size) : 'none');
    const shot = await t.js(`window.om.call('capture:grab', { x: 200, y: 150, width: 400, height: 300 })`);
    const png = await t.js(`window.om.call('capture:savePng', { id: '${shot.id}', defaultName: 'test map.png' })`);
    check('a picture of the map is written', !!png && fs.existsSync(png) && fs.readFileSync(png).subarray(1, 4).toString() === 'PNG' && shot.width >= 400, JSON.stringify(shot));
    const withImg = await t.js(`window.om.call('file:savePdf', { defaultName: 'test map.pdf', landscape: true, html: '<!doctype html><html><body><img src="om://mem/${shot.id}.png"></body></html>' })`);
    check('a PDF with the map picture is written', !!withImg && fs.statSync(withImg).size > 3000, withImg ? String(fs.statSync(withImg).size) : 'none');
    await t.js(`window.om.call('capture:drop', '${shot.id}')`);
    // The Capture tool itself, start to finish: a landscape page, saved as a PDF.
    for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));
    await t.js(`window.om.call('location:lock')`); await t.sleep(500);
    check('the light goes back to Offline when location is turned off', (await t.js(`document.querySelector('#offline-pill').innerText.trim()`)) === 'Offline');
    await t.clickText('Capture', '#chips'); await t.sleep(1500);
    await t.clickText('Landscape', '#capture'); await t.sleep(400);
    check('nothing is printed over the map on a PDF page', await t.js(`(() => { const c = document.querySelector('.cap-credit'); return !!c && getComputedStyle(c).display === 'none'; })()`));
    await t.clickText('Save', '#capture');
    // a slow machine can take a while to make the page: wait for the file, up to 40 seconds
    for (let i = 0; i < 80; i++) { await t.sleep(500); if (fs.readdirSync(outDir).some((f) => f.endsWith('.pdf')) && !(await t.js(`!!document.querySelector('#capture')`))) break; }
    await t.sleep(1500);
    const pages = fs.readdirSync(outDir).filter((f) => f.endsWith('.pdf'));
    check('Capture saves a PDF page and closes', pages.length === 1 && fs.statSync(path.join(outDir, pages[0])).size > 20000 && !(await t.js(`!!document.querySelector('#capture')`)), pages.join() + ' ' + (pages[0] ? fs.statSync(path.join(outDir, pages[0])).size : 0));
    // ---- fixes of 0.3.23, with the built-in map only ----
    const call = (ch, ...a) => t.js(`window.om.call(${JSON.stringify(ch)}${a.map((x) => ', ' + JSON.stringify(x)).join('')}).then((r) => ({ ok: r }), (e) => ({ error: String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))`);
    const closeSheetNow = async () => { await t.js(`(() => { const x = document.querySelector('#sheet .sheet-head .icon-btn'); if (x && !document.querySelector('#sheet').hidden) x.click(); })(); 1`); await t.sleep(500); };
    const marks = () => t.js(`({ lettered: document.querySelectorAll('.vertex.lettered').length, sheet: !document.querySelector('#sheet').hidden, hud: !document.querySelector('#hud').hidden, routeOn: document.querySelector('#btn-route').classList.contains('on') })`);
    // the location lock stays out of the general settings calls
    const allNow = (await call('settings:all')).ok || {}; const refused = await call('settings:set', 'locationLock', null);
    check('the general settings calls neither show nor change the location lock', !('locationLock' in allNow) && !('locationSource' in allNow) && /Find my location/.test(refused.error || ''), JSON.stringify(refused));
    // Esc closes one dialog at a time
    await closeSheetNow();
    await t.click('#btn-settings'); await t.sleep(600); await t.clickText('About', '#modal-root'); await t.sleep(400); await t.clickText('Terms of use', '#modal-root'); await t.sleep(500);
    const dialogs = () => t.js(`document.querySelectorAll('#modal-root .scrim').length`);
    const esc = async () => { t.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); t.wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await t.sleep(400); };
    const d0 = await dialogs(); await esc(); const d1 = await dialogs(); await esc(); const d2 = await dialogs();
    check('Esc closes the dialog on top only, one at a time', d0 === 2 && d1 === 1 && d2 === 0, `${d0} > ${d1} > ${d2}`);
    // a measured path: bends are not counted as stops, and it comes back from a GPX file as it was
    await t.view(-105.5, 39.0, 7); await t.sleep(1500);
    await t.clickText('Measure', '#chips'); await t.sleep(500);
    for (const [lo, la] of [[-106.2, 39.3], [-105.8, 38.9], [-105.3, 39.2], [-104.9, 38.8]]) { await t.mapClick(lo, la); await t.sleep(350); }
    await t.clickText('Done', '#hud'); await t.sleep(500); await t.js(`(() => { document.querySelector('#measure-name').value = 'Smoke path'; })(); 1`); await t.click('#measure-save'); await t.sleep(1200);
    await t.clickText('Routes', '#chips'); await t.sleep(700);
    const listed = await t.js(`[...document.querySelectorAll('#sheet .item')].map((e) => e.innerText.replace(/\\n/g, ' / ')).find((x) => /Smoke path/.test(x)) || ''`);
    check('a measured path with four points is 2 stops in the Routes list', /, 2 stops/.test(listed), listed);
    for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));
    await t.clickText('Smoke path', '#sheet'); await t.sleep(1500); await t.click('#btn-export'); await t.sleep(400); await t.clickText('GPX', '.export-menu'); await t.sleep(1200);
    const gpxFile = path.join(outDir, 'Smoke path.gpx'); check('the route is exported as a GPX file', fs.existsSync(gpxFile), fs.readdirSync(outDir).join(', '));
    if (fs.existsSync(gpxFile)) {
      process.env.OM_TEST_OPEN_FILE = gpxFile;
      await t.clickText('Routes', '#chips'); await t.sleep(700); await t.clickText('Import', '#sheet'); await t.sleep(2000);
      const two = ((await call('routes:list')).ok || []).filter((r) => r.name === 'Smoke path');
      const alike = two.length === 2 && two[0].stops.length === 4 && two[1].stops.length === 4 && two[0].stops.every((p, i) => Math.abs(p.lat - two[1].stops[i].lat) < 2e-6 && Math.abs(p.lon - two[1].stops[i].lon) < 2e-6 && !!p.via === !!two[1].stops[i].via && (p.name || '') === (two[1].stops[i].name || '')) && two[0].style === two[1].style && two[0].color === two[1].color && two[0].mode === two[1].mode;
      check('imported again it is the same route: same points, bends still bends, no made-up names', alike, JSON.stringify(two.map((r) => [r.style, r.mode, r.color, r.stops.map((p) => [p.name || '', !!p.via])])));
      delete process.env.OM_TEST_OPEN_FILE;
    }
    await closeSheetNow();
    // Reopen after closing an unsaved route, pressed while Measure is on
    await t.mapClick(-106.0, 39.4, 'right'); await t.sleep(500); await t.clickText('Start a route here', '#context-menu'); await t.sleep(700);
    await t.mapClick(-105.0, 38.7); await t.sleep(900);
    await closeSheetNow();
    await t.clickText('Measure', '#chips'); await t.sleep(600);
    const offered = await t.js(`!!document.querySelector('.toast-action')`);
    if (offered) { await t.click('.toast-action'); await t.sleep(1500); }
    const back = await marks();
    check('Reopen pressed while Measure is on closes Measure and brings the route back whole', offered && !back.hud && back.sheet && back.routeOn && back.lettered === 2, JSON.stringify({ offered, ...back }));
    await closeSheetNow(); await t.js(`(() => { const r = document.querySelector('#toasts'); if (r) r.replaceChildren(); })(); 1`);
    check('no renderer errors', t.logs.length === 0, t.logs.slice(0, 3).join(' | '));
    // Moving the data folder comes last, because the app restarts after it. First a move that cannot be finished, then one that can.
    const fromDir = (await t.js(`window.om.call('app:info')`)).dataDir; const moveTo = fs.mkdtempSync(path.join(os.tmpdir(), 'om-move-')); const newDir = path.join(moveTo, 'GoSeek Offline Maps');
    const pinsBefore = ((await call('places:list')).ok || []).length; const routesBefore = ((await call('routes:list')).ok || []).length;
    fs.mkdirSync(path.join(newDir, 'places.db.moving', 'x'), { recursive: true });
    const stopped = await call('data:move', moveTo);
    check('a move of the data folder that cannot be finished says the data is where it was', /your data is where it was/i.test(stopped.error || ''), JSON.stringify(stopped).slice(0, 300));
    check('and it is: the pins file is still in the old folder and still answers', fs.existsSync(path.join(fromDir, 'places.db')) && !fs.existsSync(path.join(newDir, 'places.db')) && ((await call('routes:list')).ok || []).length === routesBefore);
    fs.rmSync(path.join(newDir, 'places.db.moving'), { recursive: true, force: true });
    const moved = await call('data:move', moveTo);
    check('a move that can be finished takes the pins file, the photos and the maps folder along', !!(moved.ok && moved.ok.restart) && fs.existsSync(path.join(newDir, 'places.db')) && fs.existsSync(path.join(newDir, 'maps')) && !fs.existsSync(path.join(fromDir, 'places.db')), JSON.stringify(moved).slice(0, 300) + ' | ' + (fs.existsSync(newDir) ? fs.readdirSync(newDir).join(', ') : 'no folder') + ` | ${pinsBefore} pins, ${routesBefore} routes`);
  } catch (e) { check('test run completed', false, String(e && e.message ? e.message : e)); }
  done();
};

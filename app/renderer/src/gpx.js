// GPX export and import, so routes and pins can move to and from GPS units and phones.
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

// What a GPS unit needs is written the standard way: route points, and the road line as a track. What only this app knows
// (how the route is traveled, its course and color, and the points it was bent through) goes in an extensions block of
// its own, which other programs skip, so a route brought back with Import is the route that was exported.
const NS = 'urn:goseek:offline-maps:gpx:1';
const MODES = ['drive', 'bike', 'walk']; const COURSES = ['fast', 'highway', 'back', 'quiet', 'draw'];

export function toGpx({ places = [], routes = [] }) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<gpx version="1.1" creator="GoSeek Offline Maps" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gs="${NS}">`];
  for (const p of places) out.push(`  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><name>${esc(p.name)}</name>${p.note ? `<desc>${esc(p.note)}</desc>` : ''}<sym>${esc(p.icon || 'pin')}</sym></wpt>`);
  for (const r of routes) {
    out.push(`  <rte><name>${esc(r.name)}</name>`);
    out.push(`    <extensions><gs:route mode="${esc(r.mode || 'drive')}" course="${esc(r.style || 'draw')}" color="${esc(r.color || 'blue')}"${Number.isFinite(r.duration_s) ? ` seconds="${Math.round(r.duration_s)}"` : ''}>`);
    for (const s of r.stops) out.push(`      <gs:pt lat="${s.lat.toFixed(6)}" lon="${s.lon.toFixed(6)}"${s.name ? ` name="${esc(s.name)}"` : ''}${s.via ? ' bend="1"' : ''}/>`);
    out.push('    </gs:route></extensions>');
    r.stops.filter((s) => !s.via || !r.path).forEach((s, i) => out.push(`    <rtept lat="${s.lat.toFixed(6)}" lon="${s.lon.toFixed(6)}"><name>${esc(s.name || `Stop ${i + 1}`)}</name></rtept>`));
    out.push('  </rte>');
    if (r.path && r.path.length > 1) {
      out.push(`  <trk><name>${esc(r.name)}</name><trkseg>`);
      for (const [lon, lat] of r.path) out.push(`    <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`);
      out.push('  </trkseg></trk>');
    }
  }
  out.push('</gpx>');
  return out.join('\n');
}

export function fromGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('That file is not valid GPX.');
  const pt = (el) => ({ lat: parseFloat(el.getAttribute('lat')), lon: parseFloat(el.getAttribute('lon')), name: el.querySelector(':scope > name')?.textContent?.trim() || '', note: el.querySelector(':scope > desc')?.textContent?.trim() || '' });
  const ok = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  const places = [...doc.querySelectorAll('gpx > wpt')].map(pt).filter(ok);
  const routes = []; let last = null; // the route read just before, which the track that follows may belong to
  for (const el of doc.documentElement ? [...doc.documentElement.children] : []) {
    if (el.localName === 'rte') {
      last = null;
      const name = el.querySelector(':scope > name')?.textContent?.trim() || 'Imported route';
      // a route this app exported: exactly as it was
      const own = [...el.querySelectorAll(':scope > extensions > *')].find((x) => x.localName === 'route' && x.namespaceURI === NS);
      const mine = own ? [...own.children].filter((x) => x.localName === 'pt').map((x) => ({ lat: parseFloat(x.getAttribute('lat')), lon: parseFloat(x.getAttribute('lon')), name: (x.getAttribute('name') || '').trim(), ...(x.getAttribute('bend') === '1' ? { via: true } : {}) })).filter(ok) : [];
      if (mine.length > 1) {
        const mode = own.getAttribute('mode'); const course = own.getAttribute('course'); const color = own.getAttribute('color'); const seconds = parseFloat(own.getAttribute('seconds'));
        last = { name, stops: mine, own: true, mode: MODES.includes(mode) ? mode : 'drive', style: COURSES.includes(course) ? course : 'draw', color: /^[a-z]{2,12}$/.test(color || '') ? color : 'blue', duration_s: Number.isFinite(seconds) ? seconds : null, path: null };
        routes.push(last); continue;
      }
      const stops = [...el.querySelectorAll(':scope > rtept')].map(pt).filter(ok);
      if (stops.length > 1) { last = { name, stops }; routes.push(last); }
    } else if (el.localName === 'trk') {
      let pts = [...el.querySelectorAll('trkpt')].map(pt).filter(ok);
      if (pts.length < 2) continue;
      const trackName = el.querySelector(':scope > name')?.textContent?.trim();
      if (trackName && last && last.name === trackName) {
        // the road line of the route read just above: kept as the line of that route when the route is this app's own
        if (last.own && last.style !== 'draw' && !last.path) last.path = pts.map((p) => [p.lon, p.lat]);
        last = null; continue;
      }
      if (trackName && routes.some((r) => r.name === trackName && !r.track)) continue; // the road line of a route already read
      // Tracks can hold thousands of points; keep the shape with at most 400. It is one line from its first point to its
      // last, bent through the points in between, not a trip with hundreds of stops.
      if (pts.length > 400) { const step = (pts.length - 1) / 399; pts = Array.from({ length: 400 }, (_, i) => pts[Math.round(i * step)]); }
      routes.push({ name: trackName || 'Imported track', track: true, style: 'draw', stops: pts.map((p, i) => ({ lat: p.lat, lon: p.lon, ...(i > 0 && i < pts.length - 1 ? { via: true } : {}) })) });
    }
  }
  return { places, routes };
}

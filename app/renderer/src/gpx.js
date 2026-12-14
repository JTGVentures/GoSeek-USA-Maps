// GPX export and import, so routes and pins can move to and from GPS units and phones.
const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

export function toGpx({ places = [], routes = [] }) {
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Offline Maps" xmlns="http://www.topografix.com/GPX/1/1">'];
  for (const p of places) out.push(`  <wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><name>${esc(p.name)}</name>${p.note ? `<desc>${esc(p.note)}</desc>` : ''}<sym>${esc(p.icon || 'pin')}</sym></wpt>`);
  for (const r of routes) {
    out.push(`  <rte><name>${esc(r.name)}</name>`);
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
  const routes = [];
  for (const r of doc.querySelectorAll('gpx > rte')) {
    const stops = [...r.querySelectorAll(':scope > rtept')].map(pt).filter(ok);
    if (stops.length > 1) routes.push({ name: r.querySelector(':scope > name')?.textContent?.trim() || 'Imported route', stops });
  }
  for (const t of doc.querySelectorAll('gpx > trk')) {
    let pts = [...t.querySelectorAll('trkpt')].map(pt).filter(ok);
    if (pts.length < 2) continue;
    const trackName = t.querySelector(':scope > name')?.textContent?.trim();
    if (trackName && routes.some((r) => r.name === trackName)) continue; // the road line of a route already read above
    // Tracks can hold thousands of points; keep the shape with at most 400
    if (pts.length > 400) { const step = (pts.length - 1) / 399; pts = Array.from({ length: 400 }, (_, i) => pts[Math.round(i * step)]); }
    routes.push({ name: t.querySelector(':scope > name')?.textContent?.trim() || 'Imported track', stops: pts.map((p) => ({ lat: p.lat, lon: p.lon })) });
  }
  return { places, routes };
}

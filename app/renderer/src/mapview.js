// The map itself: base style, the user's pins and routes, selection marker, path editing.
import * as maplibregl from 'maplibre-gl';
import { buildStyle, flavorFor } from './mapstyle.js';
import { installTileProtocol, setPacks as setTilePacks } from './tiles.js';
import { COLORS, colorOf, pinIconName, POI_KINDS, POI_GROUPS } from './catalog.js';
import { ICON_PATHS } from './icons.generated.js';
import { distance, formatDistance } from './geo.js';
import { h, icon } from './dom.js';

const PIN_W = 40; const PIN_H = 50; const RATIO = 2;
const glyphCache = new Map();
const pinCache = new Map(); // name -> ImageData

function loadGlyph(iconName) {
  if (glyphCache.has(iconName)) return glyphCache.get(iconName);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[iconName] || ICON_PATHS['map-pin']}</svg>`;
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  glyphCache.set(iconName, p);
  return p;
}


async function makePin(colorKey, iconKey) {
  const name = `pin-${colorKey}-${iconKey}`;
  if (pinCache.has(name)) return name;
  const glyph = await loadGlyph(pinIconName(iconKey));
  const c = document.createElement('canvas');
  c.width = PIN_W * RATIO; c.height = PIN_H * RATIO;
  const ctx = c.getContext('2d');
  ctx.scale(RATIO, RATIO);
  const cx = PIN_W / 2; const cy = 18; const r = 15.5; const tip = PIN_H - 3;
  const shape = () => {
    ctx.beginPath();
    const ang = 0.7;
    ctx.arc(cx, cy, r, Math.PI / 2 + ang, Math.PI / 2 - ang + Math.PI * 2);
    ctx.quadraticCurveTo(cx + 3, tip - 9, cx, tip);
    ctx.quadraticCurveTo(cx - 3, tip - 9, cx + r * Math.cos(Math.PI / 2 + ang), cy + r * Math.sin(Math.PI / 2 + ang));
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1.5;
  shape(); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
  shape(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  shape(); ctx.fillStyle = colorOf(colorKey); ctx.fill();
  ctx.drawImage(glyph, cx - 9, cy - 9, 18, 18);
  pinCache.set(name, ctx.getImageData(0, 0, c.width, c.height));
  return name;
}

// Round badges for businesses and services on the map.
const poiCache = new Map();
export async function preparePoiBadges() {
  const size = 26;
  await Promise.all(Object.entries(POI_KINDS).map(async ([kind, [iconName, group]]) => {
    const glyph = await loadGlyph(iconName);
    const c = document.createElement('canvas');
    c.width = size * RATIO; c.height = size * RATIO;
    const ctx = c.getContext('2d');
    ctx.scale(RATIO, RATIO);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 0.8;
    ctx.beginPath(); ctx.arc(size / 2, size / 2, 11.2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.arc(size / 2, size / 2, 9.8, 0, Math.PI * 2); ctx.fillStyle = POI_GROUPS[group].fill; ctx.fill();
    ctx.drawImage(glyph, size / 2 - 6.5, size / 2 - 6.5, 13, 13);
    poiCache.set('poi-' + kind, ctx.getImageData(0, 0, c.width, c.height));
  }));
}

export function markerElement(colorKey, iconKey) {
  const color = colorOf(colorKey);
  const el = document.createElement('div');
  el.className = 'sel-marker';
  el.innerHTML = `<svg viewBox="0 0 44 56" width="44" height="56"><path d="M22 54c-2-9-6-12.5-10.5-17A18 18 0 1 1 32.500 37C28 41.500 24 45 22 54z" fill="${color}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><g transform="translate(11.5 9.500) scale(.875)" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[pinIconName(iconKey)]}</g></svg>`;
  return el;
}

export class MapView {
  constructor(container, { theme, packs, view, units }) {
    installTileProtocol();
    setTilePacks(packs);
    this.theme = theme; this.packs = packs; this.units = units;
    this.places = []; this.routes = []; this.hiddenCollections = new Set();
    this.listeners = {};
    this.map = new maplibregl.Map({
      container, style: this.style(), attributionControl: false,
      center: view?.center || [-96.5, 38.6], zoom: view?.zoom ?? 3.6, bearing: view?.bearing || 0, pitch: view?.pitch || 0,
      minZoom: 1.2, maxZoom: 19, maxPitch: 60, hash: false, fadeDuration: 150, dragRotate: true,
      clickTolerance: 9, // a click still counts when the pointer slips a few pixels, as it does on a trackpad or touchscreen
      renderWorldCopies: true, canvasContextAttributes: { antialias: true },
    });
    this.scale = new maplibregl.ScaleControl({ unit: units === 'km' ? 'metric' : 'imperial', maxWidth: 110 });
    this.map.addControl(this.scale, 'bottom-left');
    this.map.on('style.load', () => this.afterStyle());
    this.map.on('styleimagemissing', (e) => { const data = poiCache.get(e.id) || pinCache.get(e.id); if (data && !this.map.hasImage(e.id)) this.map.addImage(e.id, data, { pixelRatio: RATIO }); });
    this.map.on('click', (e) => this.onClick(e));
    // A press-and-hold on a touchscreen can also arrive as a right-click for the same press: only that second one is dropped.
    // A right-click somewhere else always opens the menu, however quickly it follows.
    let lastContext = { at: 0, x: 0, y: 0 };
    const context = (lngLat, x, y) => { if (Date.now() - lastContext.at < 700 && Math.hypot(x - lastContext.x, y - lastContext.y) < 14) return; lastContext = { at: Date.now(), x, y }; this.emit('context', { lat: lngLat.lat, lon: lngLat.lng, x, y }); };
    // a right-click ends "add a stop", drawing and bending, but not the wait for a start and a finish
    const rightClick = (lngLat, x, y) => { if (this.editor && this.editor.lettered && (this.editor.adding === 'stop' || this.editor.adding === 'draw' || this.editor.adding === 'bend')) this.editor.setAdding(false); context(lngLat, x, y); };
    this.map.on('contextmenu', (e) => { e.preventDefault(); rightClick(e.lngLat, e.originalEvent.clientX, e.originalEvent.clientY); });
    // The dots, stops and time labels of a route sit on top of the map, and the map does not report a right-click that
    // lands on one of them. They call this, so a right-click opens the menu wherever it lands.
    this.contextAt = (x, y) => { const box = this.map.getCanvas().getBoundingClientRect(); rightClick(this.map.unproject([x - box.left, y - box.top]), x, y); };
    // Double-click ends point-by-point drawing
    this.map.on('dblclick', (e) => { if (this.editor && this.editor.adding === 'draw') { e.preventDefault(); this.editor.finishDrawing(); } });
    // Touchscreens: press and hold with one finger opens the same menu as a right-click
    let hold = null;
    const cancelHold = () => { clearTimeout(hold); hold = null; };
    this.map.on('touchstart', (e) => {
      cancelHold();
      if (e.originalEvent.touches.length !== 1) return;
      const t = e.originalEvent.touches[0]; const at = e.lngLat;
      hold = setTimeout(() => { hold = null; context(at, t.clientX, t.clientY); }, 600);
    });
    for (const ev of ['touchmove', 'touchend', 'touchcancel', 'movestart']) this.map.on(ev, cancelHold);
    this.map.on('mousemove', (e) => this.onHover(e));
    this.map.on('moveend', () => this.emit('moved', this.view()));
    this.map.on('zoomend', () => { if (this.editor && this.editor.handles) { this.editor.renderHandles(); this.editor.renderBubbles(); } });
    this.map.on('rotate', () => this.emit('rotated', this.map.getBearing()));
    this.map.on('movestart', (e) => this.emit('movestart', !!(e && e.originalEvent))); // true when a person moved the map, false when the app did
    this.selected = null;
    this.editor = null;
  }

  on(name, fn) { (this.listeners[name] ||= []).push(fn); return this; }
  emit(name, payload) { for (const fn of this.listeners[name] || []) fn(payload); }
  view() { const c = this.map.getCenter(); return { center: [c.lng, c.lat], zoom: this.map.getZoom(), bearing: this.map.getBearing(), pitch: this.map.getPitch() }; }

  style() {
    const s = buildStyle(this.theme, this.packs);
    const t = flavorFor(this.theme);
    const empty = { type: 'FeatureCollection', features: [] };
    s.sources.routes = { type: 'geojson', data: empty };
    s.sources['route-stops'] = { type: 'geojson', data: empty };
    s.sources.draft = { type: 'geojson', data: empty };
    s.sources.places = { type: 'geojson', data: empty };
    s.sources.me = { type: 'geojson', data: empty };
    s.layers.push(
      { id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': this.theme === 'dark' ? '#0d1117' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 4, 12, 8], 'line-opacity': 0.9 } },
      { id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'hex'], 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 12, 5] } },
      { id: 'route-stops', type: 'circle', source: 'route-stops', minzoom: 6, paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-stroke-color': ['get', 'hex'], 'circle-stroke-width': 2.5 } },
      { id: 'draft-alt-casing', type: 'line', source: 'draft', filter: ['==', ['get', 'alt'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': this.theme === 'dark' ? '#0d1117' : '#ffffff', 'line-width': 7, 'line-opacity': 0.7 } },
      { id: 'draft-alt', type: 'line', source: 'draft', filter: ['==', ['get', 'alt'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': this.theme === 'dark' ? '#7f93b8' : '#8a9cc0', 'line-width': 4 } },
      { id: 'draft-hot', type: 'line', source: 'draft', filter: ['==', ['get', 'hot'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': this.theme === 'dark' ? '#ffffff' : '#0d1117', 'line-width': 17, 'line-opacity': this.theme === 'dark' ? 0.34 : 0.22 } },
      { id: 'draft-casing', type: 'line', source: 'draft', filter: ['all', ['!=', ['get', 'alt'], true], ['!=', ['get', 'hot'], true]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': this.theme === 'dark' ? '#0d1117' : '#ffffff', 'line-width': 8, 'line-opacity': 0.9 } },
      { id: 'draft-line', type: 'line', source: 'draft', filter: ['all', ['!=', ['get', 'alt'], true], ['!=', ['get', 'hot'], true]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'hex'], COLORS.blue], 'line-width': 4.5, 'line-dasharray': ['case', ['==', ['get', 'dashed'], true], ['literal', [1.2, 1.6]], ['literal', [1, 0]]] } },
      { id: 'me-area', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.14 } },
      { id: 'me-edge', type: 'line', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#3b82f6', 'line-opacity': 0.45, 'line-width': 1.2 } },
      { id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': '#2f7bf6', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3 } },
      {
        id: 'places-pins', type: 'symbol', source: 'places',
        layout: {
          'icon-image': ['get', 'img'], 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.5, 7, 0.72, 11, 1],
          'symbol-sort-key': ['-', 0, ['get', 'lat']], 'symbol-z-order': 'source',
          'text-field': ['step', ['zoom'], '', 9, ['get', 'name']], 'text-font': ['Noto Sans Medium'], 'text-size': 12.5, 'text-anchor': 'top', 'text-offset': [0, 0.15], 'text-optional': true, 'text-max-width': 9,
        },
        paint: { 'text-color': t.city_label, 'text-halo-color': t.city_label_halo, 'text-halo-width': 1.6 },
      },
    );
    return s;
  }

  async afterStyle() {
    for (const [name, data] of [...poiCache, ...pinCache]) if (!this.map.hasImage(name)) this.map.addImage(name, data, { pixelRatio: RATIO });
    await this.renderPlaces();
    this.renderRoutes();
    this.renderMe();
    if (this.editor) this.editor.render();
  }

  setTheme(theme) { if (theme === this.theme) return; this.theme = theme; this.map.setStyle(this.style(), { diff: false }); }
  setPacks(packs) { this.packs = packs; setTilePacks(packs); this.map.setStyle(this.style(), { diff: false }); }
  setUnits(units) { this.units = units; this.scale.setUnit(units === 'km' ? 'metric' : 'imperial'); if (this.editor) this.editor.render(); }

  // ---- user data ----
  async setPlaces(places, hiddenCollections) {
    this.places = places; if (hiddenCollections) this.hiddenCollections = hiddenCollections;
    await this.renderPlaces();
  }
  async renderPlaces() {
    const visible = this.places.filter((p) => !(p.collection_id && this.hiddenCollections.has(p.collection_id)) && !(this.selected && this.selected.placeId === p.id));
    const names = await Promise.all(visible.map((p) => makePin(p.color in COLORS ? p.color : 'red', p.icon)));
    for (const name of new Set(names)) if (!this.map.hasImage(name)) this.map.addImage(name, pinCache.get(name), { pixelRatio: RATIO });
    const src = this.map.getSource('places');
    if (!src) return;
    src.setData({ type: 'FeatureCollection', features: visible.map((p, i) => ({ type: 'Feature', id: i, properties: { id: p.id, name: p.name, img: names[i], lat: p.lat }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
  }
  setRoutes(routes) { this.routes = routes; this.renderRoutes(); }
  // The blue dot: where this computer is, with a ring for how sure the fix is. Kept in memory only.
  setMe(pos) { this.me = pos && Number.isFinite(pos.lat) ? pos : null; this.renderMe(); }
  renderMe() {
    const src = this.map.getSource('me'); if (!src) return;
    const features = [];
    if (this.me) {
      const { lat, lon, accuracy } = this.me;
      if (accuracy && accuracy > 8) {
        const ring = []; const dLat = accuracy / 111320; const dLon = dLat / Math.cos((lat * Math.PI) / 180);
        for (let i = 0; i <= 64; i++) { const a = (i / 64) * 2 * Math.PI; ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]); }
        features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
      }
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } });
    }
    src.setData({ type: 'FeatureCollection', features });
  }
  renderRoutes() {
    const src = this.map.getSource('routes'); if (!src) return;
    const shown = this.routes.filter((r) => r.visible !== 0 && r.stops.length > 1 && !(this.editor && this.editor.routeId === r.id) && !(r.collection_id && this.hiddenCollections.has(r.collection_id)));
    src.setData({ type: 'FeatureCollection', features: shown.map((r) => ({ type: 'Feature', properties: { id: r.id, hex: colorOf(r.color) }, geometry: { type: 'LineString', coordinates: r.path && r.path.length > 1 ? r.path : r.stops.map((s) => [s.lon, s.lat]) } })) });
    this.map.getSource('route-stops').setData({ type: 'FeatureCollection', features: shown.flatMap((r) => r.stops.filter((s) => !s.via).map((s) => ({ type: 'Feature', properties: { id: r.id, hex: colorOf(r.color) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }))) });
  }

  // ---- selection ----
  select(sel) {
    // sel: { lat, lon, color, icon, placeId? } or null
    if (this.marker) { this.marker.remove(); this.marker = null; }
    this.selected = sel;
    if (sel) this.marker = new maplibregl.Marker({ element: markerElement(sel.color || 'red', sel.icon || 'pin'), anchor: 'bottom' }).setLngLat([sel.lon, sel.lat]).addTo(this.map);
    this.renderPlaces();
  }

  padding() {
    const left = document.getElementById('left').getBoundingClientRect();
    return { top: 90, bottom: 70, left: Math.round(left.right) + 40, right: 80 };
  }
  flyTo(lat, lon, zoom) {
    const z = zoom ?? Math.max(this.map.getZoom(), 12);
    const far = distance({ lat, lon }, { lat: this.map.getCenter().lat, lon: this.map.getCenter().lng }) > 1500000;
    this.map[far ? 'jumpTo' : 'easeTo']({ center: [lon, lat], zoom: z, padding: this.padding(), duration: 700 });
  }
  fit(bbox, maxZoom = 15) { this.map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: this.padding(), maxZoom, duration: 700 }); }
  fitPoints(points, maxZoom = 15) {
    if (!points.length) return;
    if (points.length === 1) return this.flyTo(points[0].lat, points[0].lon, Math.max(this.map.getZoom(), 11));
    const b = [180, 90, -180, -90];
    for (const p of points) { b[0] = Math.min(b[0], p.lon); b[1] = Math.min(b[1], p.lat); b[2] = Math.max(b[2], p.lon); b[3] = Math.max(b[3], p.lat); }
    this.fit(b, maxZoom);
  }

  // ---- pointer ----
  pick(point) {
    const box = [[point.x - 6, point.y - 6], [point.x + 6, point.y + 6]];
    const layers = ['places-pins', 'routes-line'].filter((id) => this.map.getLayer(id));
    const hits = this.map.queryRenderedFeatures(box, { layers });
    const pin = hits.find((f) => f.layer.id === 'places-pins');
    if (pin) return { type: 'place', id: pin.properties.id };
    const route = hits.find((f) => f.layer.id === 'routes-line');
    if (route) return { type: 'route', id: route.properties.id };
    const labelLayers = ['pois', 'places_locality', 'places_subplace', 'ov-places_locality'].filter((id) => this.map.getLayer(id));
    const label = this.map.queryRenderedFeatures(box, { layers: labelLayers }).find((f) => f.geometry.type === 'Point' && (f.properties['name:en'] || f.properties.name));
    if (label) return { type: 'label', name: label.properties['name:en'] || label.properties.name, kind: label.properties.kind, lat: label.geometry.coordinates[1], lon: label.geometry.coordinates[0] };
    return null;
  }
  onClick(e) {
    if (this.editor && this.editor.adding) {
      // Clicking one of your pins uses the pin's exact position and name
      const hit = this.pick(e.point);
      const place = hit && hit.type === 'place' ? this.places.find((p) => p.id === hit.id) : null;
      this.editor.click(place ? { lat: place.lat, lon: place.lon, name: place.name, placeId: place.id } : { lat: e.lngLat.lat, lon: e.lngLat.lng });
      return;
    }
    if (this.editor && this.editor.lettered) {
      // planning a route: plain clicks do not add anything, but clicking another course on the map takes it
      const alt = this.map.getLayer('draft-alt') ? this.map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['draft-alt'] })[0] : null;
      if (alt && this.editor.onPickAlt) this.editor.onPickAlt(alt.properties.key);
      return;
    }
    const hit = this.pick(e.point);
    this.emit('pick', hit || { type: 'point', lat: e.lngLat.lat, lon: e.lngLat.lng });
  }
  onHover(e) {
    if (this.editor && this.editor.adding) { this.map.getCanvas().style.cursor = 'crosshair'; this.editor.preview({ lat: e.lngLat.lat, lon: e.lngLat.lng }); return; }
    const layers = ['places-pins', 'routes-line'].filter((id) => this.map.getLayer(id));
    const hit = layers.length ? this.map.queryRenderedFeatures(e.point, { layers }) : [];
    this.map.getCanvas().style.cursor = hit.length ? 'pointer' : '';
  }

  // ---- path editing (route planner and ruler) ----
  startEditor(opts) { this.stopEditor(); this.editor = new PathEditor(this, opts); this.renderRoutes(); return this.editor; }
  stopEditor() { if (this.editor) { this.editor.destroy(); this.editor = null; this.map.getCanvas().style.cursor = ''; this.renderRoutes(); } }
}

// Editing a path on the map. Used by the ruler and the route planner.
//
// adding: false   plain clicks do nothing; markers and handles can be dragged
//         'free'  every click adds a point at the end (ruler)
//         'ends'  a click sets the start if there is none, otherwise the finish; turns itself off once both exist
//         'stop'  the next click adds one stop after the other stops, then adding turns itself off
//         'draw'  every click adds a shaping point before the finish, until the user says done
//         'bend'  the next click sends one stretch (bendLeg) through that spot, then adding turns itself off
//
// A route (lettered) has three kinds of point, and a point never changes kind by itself:
//   the start   the first point, unless noStart says the route has no start yet
//   the finish  the last point, unless noFinish says the route has no finish yet
//   stops       every other real point, numbered 1, 2, 3 in order
// plus bends (via: true), which only shape the stretch between two real points.
class PathEditor {
  constructor(view, { points = [], lettered = false, color = 'blue', dashed = false, labels = false, routeId = null, noStart = false, noFinish = false, handles = false, onChange = () => {}, onState = () => {} }) {
    this.view = view; this.map = view.map;
    this.points = points.map((p) => ({ ...p }));
    this.lettered = lettered; this.color = color; this.dashed = dashed; this.labels = labels; this.routeId = routeId;
    this.noStart = !!noStart; this.noFinish = !!noFinish;
    this.handles = handles; this.onChange = onChange; this.onState = onState;
    this.bendLeg = null; this.hot = null; this.onHot = null;
    this.dots = true; // whether the bending dots are on the map. The route planner keeps them off until Adjust route is pressed.
    this.normalize();
    this.adding = lettered ? (this.noStart || this.noFinish ? 'ends' : false) : 'free';
    this.markers = []; this.labelMarkers = []; this.handleMarkers = []; this.cursor = null;
    this.line = null; this.legRanges = null; this.pending = false; this.dragPreview = null; this.roadMode = false;
    this.alts = []; this.bubbles = []; this.mainLabel = null; this.onPickAlt = null;
    this.syncDoubleClick();
    this.render();
  }
  // A right-click on something of ours that sits on the map opens the same menu as a right-click on the map beside it.
  passRightClick(el) { el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (this.view.contextAt) this.view.contextAt(e.clientX, e.clientY); }); }
  // Keeps the three kinds of point straight after any change.
  normalize() {
    if (!this.lettered) return;
    // a bend with no real point on one side of it shapes nothing
    while (this.points.length && this.points[0].via) this.points.shift();
    while (this.points.length && this.points[this.points.length - 1].via) this.points.pop();
    const n = this.points.length;
    if (n === 0) { this.noStart = true; this.noFinish = true; }
    else if (n === 1 && !this.noStart && !this.noFinish) this.noFinish = true; // one point cannot be both ends
  }
  // 'start' | 'finish' | 'stop' | 'via' for the point at i
  role(i) {
    const p = this.points[i]; if (!p) return null;
    if (p.via) return 'via';
    if (!this.noStart && i === 0) return 'start';
    if (!this.noFinish && i === this.points.length - 1) return 'finish';
    return 'stop';
  }
  // "Start", "Finish" or "Stop 2" for the real point at i
  roleName(i) {
    const role = this.role(i); if (role === 'start') return 'Start'; if (role === 'finish') return 'Finish';
    let no = 0; for (let j = 0; j <= i; j++) if (this.role(j) === 'stop') no++;
    return 'Stop ' + no;
  }
  // where a new stop goes: after the other stops, before the finish
  stopIndex() { return this.noFinish ? this.points.length : this.points.length - 1; }
  // the two real points on either side of the point (or handle position) at i: the stretch it belongs to
  stretchOf(i) { let a = i; while (a > 0 && this.points[a].via) a--; let b = i; while (b < this.points.length - 1 && this.points[b].via) b++; return [a, b]; }
  setAdding(mode) {
    if (!mode && this.lettered && (this.noStart || this.noFinish)) mode = 'ends'; // a missing end is still waiting for its click
    this.adding = mode;
    if (mode !== 'bend') this.bendLeg = null;
    this.syncDoubleClick();
    if (!mode) { this.cursor = null; this.map.getCanvas().style.cursor = ''; }
    this.drawLine(); this.renderHandles(); this.renderBubbles(); this.onState();
  }
  // While points are being placed, a double-click places a point and must not also zoom the map.
  syncDoubleClick() {
    if (this.adding) this.map.doubleClickZoom.disable();
    else { clearTimeout(this.dblTimer); this.dblTimer = setTimeout(() => { if (!this.adding && !this.gone) this.map.doubleClickZoom.enable(); }, 450); }
  }
  setColor(color) { this.color = color; this.render(); }
  // A road-following line to show in place of straight lines between the points. ranges: per leg [from, to] indexes.
  setLine(line, ranges) { this.line = line && line.length > 1 ? line : null; this.legRanges = this.line ? ranges || null : null; this.pending = false; this.roadMode = !!this.line; if (!this.line) { this.alts = []; this.mainLabel = null; } this.drawLine(); this.renderHandles(); this.renderBubbles(); }
  setPending() { this.pending = true; this.drawLine(); this.renderHandles(); }
  // Other ways to go, shown faintly with a time on each. alts: [{ key, line, label }]. mainLabel: text for the chosen one.
  setAlternates(alts, mainLabel) { this.alts = alts || []; this.mainLabel = mainLabel || null; this.drawLine(); this.renderBubbles(); }
  renderBubbles() {
    for (const m of this.bubbles) m.remove();
    this.bubbles = [];
    if (!this.line || this.pending || this.adding || this.quiet) return;
    const place = (line, frac) => line[Math.max(0, Math.min(line.length - 1, Math.round((line.length - 1) * frac)))];
    const taken = [];
    // the start, the stops and the finish must stay readable: a time label keeps clear of them
    const stops = this.points.filter((p) => !p.via).map((p) => this.map.project([p.lon, p.lat]));
    const clear = (p) => Math.min(Infinity, ...taken.map((q) => Math.hypot(q.x - p.x, q.y - p.y) - 90), ...stops.map((q) => Math.max(Math.abs(q.x - p.x) - 86, q.y - p.y - 12, p.y - q.y - 60)));
    const add = (line, text, key) => {
      // pick a spot along the line that is not on top of another label or a stop; failing that, the least crowded one
      let at = place(line, 0.5); let best = -Infinity;
      for (const f of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85, 0.42, 0.58, 0.3, 0.7]) { const c = place(line, f); const room = clear(this.map.project(c)); if (room > 0) { at = c; break; } if (room > best) { best = room; at = c; } }
      taken.push(this.map.project(at));
      const el = h('button', { class: 'route-bubble' + (key ? '' : ' chosen'), title: key ? 'Take this way instead' : 'The way shown in the planner' }, text);
      if (key) el.addEventListener('click', (e) => { e.stopPropagation(); if (this.onPickAlt) this.onPickAlt(key); });
      this.passRightClick(el);
      this.bubbles.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -8] }).setLngLat(at).addTo(this.map));
    };
    if (this.mainLabel && this.alts.length) add(this.line, this.mainLabel, null);
    for (const a of this.alts) add(a.line, a.label, a.key);
  }
  click(p) {
    if (this.adding === 'free') return this.add(p);
    if (this.adding === 'ends') return this.noStart ? this.setStart(p) : this.setFinish(p);
    if (this.adding === 'stop') return this.addStop(p);
    if (this.adding === 'draw') { if (this.noStart || this.noFinish) return; this.points.splice(this.points.length - 1, 0, { lat: p.lat, lon: p.lon, via: true }); return this.changed(); }
    if (this.adding === 'bend' && this.bendLeg) return this.bendAt(this.bendLeg[0], this.bendLeg[1], p);
  }
  // The three things a person can place. Each one only ever makes its own kind of point.
  setStart(p) { const q = { ...p, via: false }; if (this.noStart) { this.points.unshift(q); this.noStart = false; } else this.points[0] = q; this.stopPlacing(); this.changed(); }
  setFinish(p) { const q = { ...p, via: false }; if (this.noFinish) { this.points.push(q); this.noFinish = false; } else this.points[this.points.length - 1] = q; this.stopPlacing(); this.changed(); }
  addStop(p) { this.points.splice(this.stopIndex(), 0, { ...p, via: false }); this.stopPlacing(); this.changed(); }
  // The route ends at its last stop: that stop becomes the finish because the person said so.
  endAtLastStop() { if (!this.noFinish || !this.points.length || this.role(this.points.length - 1) !== 'stop' || this.points.filter((q) => !q.via).length < 2) return; this.noFinish = false; this.changed(); }
  stopPlacing() { if (this.adding === 'stop' || this.adding === 'draw' || this.adding === 'bend') { this.adding = false; this.bendLeg = null; this.cursor = null; this.map.getCanvas().style.cursor = ''; } }
  // Shows or hides every bending dot: the fresh one on each stretch and the ones already dragged.
  setDots(on) { on = !!on; if (this.dots === on) return; this.dots = on; if (!on) this.setHot(null); if (!on && this.adding === 'bend') return this.setAdding(false); this.renderHandles(); }
  // Bending: one stretch, between the real points at a and b, is sent through a spot.
  startBend(a, b) { this.bendLeg = [a, b]; this.setAdding('bend'); }
  bendAt(a, b, p) {
    this.points = this.points.filter((q, i) => !(q.via && i > a && i < b));
    this.points.splice(a + 1, 0, { lat: p.lat, lon: p.lon, via: true });
    this.stopPlacing(); this.hot = null; this.changed();
  }
  // Lights up one stretch on the map (from the list, or from the dot under the mouse).
  setHot(range, tell) {
    const same = (!range && !this.hot) || (range && this.hot && range[0] === this.hot[0] && range[1] === this.hot[1]);
    if (same) return;
    this.hot = range || null; this.drawLine(); this.markHandles();
    if (tell && this.onHot) this.onHot(this.hot);
  }
  finishDrawing() {
    // the second click of a double-click added a twin of the last shaping point: drop it
    const n = this.points.length;
    if (n >= 4 && this.points[n - 2].via && this.points[n - 3].via) {
      const a = this.map.project([this.points[n - 2].lon, this.points[n - 2].lat]); const b = this.map.project([this.points[n - 3].lon, this.points[n - 3].lat]);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 6) this.points.splice(n - 2, 1);
    }
    this.setAdding(false); this.changed();
  }
  add(p, at) { this.points.splice(at ?? this.points.length, 0, p); this.changed(); }
  replace(i, p) { this.points[i] = p; this.changed(); }
  // Taking away the start or the finish leaves that end empty. The stops stay stops.
  remove(i) { const role = this.role(i); this.points.splice(i, 1); if (role === 'start') this.noStart = true; if (role === 'finish') this.noFinish = true; this.changed(); }
  move(from, to) { if (to < 0 || to >= this.points.length) return; const [p] = this.points.splice(from, 1); this.points.splice(to, 0, p); this.changed(); }
  reverse() { this.points.reverse(); const s = this.noStart; this.noStart = this.noFinish; this.noFinish = s; this.changed(); }
  undo() { if (this.points.length) { this.points.pop(); this.changed(); } }
  clear() { this.points = []; this.changed(); }
  clearShaping(from, to) { this.points = this.points.filter((p, i) => !(p.via && i > from && i < to)); this.changed(); }
  setPoints(points) { this.points = points.map((p) => ({ ...p })); this.render(); }
  changed() {
    this.normalize();
    if (this.lettered) {
      const missing = this.noStart || this.noFinish;
      if (missing && !this.adding) this.adding = 'ends';
      if (!missing && this.adding === 'ends') { this.adding = false; this.cursor = null; this.map.getCanvas().style.cursor = ''; }
    }
    this.syncDoubleClick();
    this.render(); this.onChange(this.points); this.onState();
  }
  preview(p) { this.cursor = p; this.drawLine(); }

  drawLine() {
    const src = this.map.getSource('draft'); if (!src) return;
    const coords = this.points.map((p) => [p.lon, p.lat]);
    const hex = colorOf(this.color);
    const features = [];
    if (this.line && !this.pending && !this.adding && !this.quiet) for (const a of this.alts) features.push({ type: 'Feature', properties: { alt: true, key: a.key }, geometry: { type: 'LineString', coordinates: a.line } });
    if (this.line && !this.pending) features.push({ type: 'Feature', properties: { hex, dashed: false }, geometry: { type: 'LineString', coordinates: this.line } });
    else if (coords.length > 1) features.push({ type: 'Feature', properties: { hex, dashed: this.dashed || this.pending }, geometry: { type: 'LineString', coordinates: coords } });
    const c = this.cursor ? [this.cursor.lon, this.cursor.lat] : null;
    if (c && coords.length) {
      let band = null;
      if (this.adding === 'free') band = [coords[coords.length - 1], c];
      else if (this.adding === 'ends') band = this.noStart ? [c, coords[0]] : [coords[coords.length - 1], c];
      else if (this.adding === 'draw' && coords.length > 1) band = [coords[coords.length - 2], c, coords[coords.length - 1]];
      else if (this.adding === 'bend' && this.bendLeg && coords[this.bendLeg[1]]) band = [coords[this.bendLeg[0]], c, coords[this.bendLeg[1]]];
      if (band) features.push({ type: 'Feature', properties: { hex, dashed: true }, geometry: { type: 'LineString', coordinates: band } });
    }
    if (this.dragPreview) features.push({ type: 'Feature', properties: { hex, dashed: true }, geometry: { type: 'LineString', coordinates: this.dragPreview } });
    // the stretch being bent, or the one under the mouse, glows
    const lit = this.bendLeg || this.hot;
    if (lit && coords[lit[0]] && coords[lit[1]]) {
      const road = this.byRoad() && this.legRanges[lit[0]] && this.legRanges[lit[1] - 1];
      const part = road ? this.line.slice(this.legRanges[lit[0]][0], this.legRanges[lit[1] - 1][1] + 1) : coords.slice(lit[0], lit[1] + 1);
      if (part.length > 1) features.push({ type: 'Feature', properties: { hot: true, hex }, geometry: { type: 'LineString', coordinates: part } });
    }
    src.setData({ type: 'FeatureCollection', features });
  }

  render() {
    for (const m of [...this.markers, ...this.labelMarkers]) m.remove();
    this.markers = []; this.labelMarkers = [];
    let stopNo = 0;
    this.points.forEach((p, i) => {
      const role = this.lettered ? this.role(i) : '';
      let el;
      if (p.via) el = h('div', { class: 'vertex via', title: 'Shaping point. Drag to move it, double-click to remove it.' });
      else if (this.lettered) { if (role === 'stop') stopNo++; el = h('div', { class: 'vertex lettered ' + (role === 'stop' ? '' : role), title: `${role === 'start' ? 'Start' : role === 'finish' ? 'Finish' : 'Stop ' + stopNo}. Drag to move.` }, role === 'start' ? 'S' : role === 'finish' ? 'F' : String(stopNo)); }
      else el = h('div', { class: 'vertex', title: 'Drag to move' });
      if (this.lettered && !p.via) el.style.background = colorOf(this.color); else el.style.borderColor = colorOf(this.color);
      const m = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(this.map);
      m.on('drag', () => { const ll = m.getLngLat(); this.points[i] = { ...this.points[i], lat: ll.lat, lon: ll.lng, name: this.points[i].placeId ? undefined : this.points[i].name, placeId: undefined }; if (this.line && !this.pending) { this.pending = true; this.renderHandles(); } this.drawLine(); this.renderLabels(); });
      m.on('dragend', () => { if (this.adding === 'bend') this.stopPlacing(); this.changed(); }); // dragging a dot while Bend is waiting for a click is the bend
      el.addEventListener('click', (e) => e.stopPropagation());
      this.passRightClick(el);
      if (p.via) el.addEventListener('dblclick', (e) => { e.stopPropagation(); e.preventDefault(); this.remove(i); });
      if (p.via && this.lettered) { el.addEventListener('mouseenter', () => this.setHot(this.stretchOf(i), true)); el.addEventListener('mouseleave', () => this.setHot(null, true)); }
      this.markers.push(m);
    });
    this.renderLabels();
    this.renderHandles();
    this.drawLine();
  }

  // True when the line on the map follows the roads and matches the points as they are now.
  // While a new route is being worked out the old line no longer matches, so this is false until it arrives.
  byRoad() { return !!(this.line && !this.pending && this.legRanges && this.legRanges.length === this.points.length - 1); }
  // The spot half way along the road line between two places in it.
  static middleOf(line, from, to) {
    const a = Math.max(0, Math.min(from, to)); const b = Math.min(line.length - 1, Math.max(from, to));
    if (b <= a) return line[a];
    const k = Math.cos((line[a][1] * Math.PI) / 180); let total = 0; const len = [];
    for (let i = a; i < b; i++) { const d = Math.hypot((line[i + 1][0] - line[i][0]) * k, line[i + 1][1] - line[i][1]); len.push(d); total += d; }
    let left = total / 2;
    for (let i = a; i < b; i++) { const d = len[i - a]; if (left <= d) { const f = d ? left / d : 0; return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]; } left -= d; }
    return line[b];
  }

  // The bending dots. On a route that follows the roads there is exactly one per stretch between two stops,
  // and it always sits on the line: in the middle of the stretch, or where the person last dragged it.
  // Drag it to send that stretch another way. A route drawn by hand keeps a dot on every piece of the path.
  renderHandles() {
    for (const m of this.handleMarkers) m.remove();
    this.handleMarkers = [];
    // a dot that was dragged earlier is tucked away with the rest while the dots are off; the route still passes it
    this.points.forEach((p, i) => { if (p.via && this.markers[i]) this.markers[i].getElement().hidden = !this.dots; });
    // no bending dots while a stop is being placed or a path drawn: a click on the line must reach the map
    if (!this.handles || !this.dots || this.points.length < 2 || this.adding === 'draw' || this.adding === 'stop') return;
    const road = this.byRoad(); const n = this.points.length;
    // a dragged dot is drawn on the road it snapped to, so it never floats beside the line
    this.points.forEach((p, i) => {
      if (!p.via || !this.markers[i]) return;
      const el = this.markers[i].getElement(); el.classList.toggle('bend', !!this.roadMode);
      if (this.roadMode) { const [a, b] = this.stretchOf(i); el.title = `${this.roleName(a)} to ${this.roleName(b)} is bent here. Drag to move the bend. Double-click to put the route back.`; el.style.background = colorOf(this.color); el.style.borderColor = '#fff'; if (!el.firstChild) el.append(icon('move')); }
      if (road) this.markers[i].setLngLat(this.line[this.legRanges[i][0]]);
    });
    // a road route waiting for its new line shows no fresh dots: they would sit beside the road until the line arrives
    if (this.roadMode && !road) return;
    for (let i = 0; i + 1 < n; i++) {
      const a = this.points[i]; const b = this.points[i + 1];
      if (road) {
        // only stretches with no dragged dot get a fresh one
        if (a.via || b.via) continue;
      }
      const at = road ? PathEditor.middleOf(this.line, this.legRanges[i][0], this.legRanges[i][1]) : [(a.lon + b.lon) / 2, (a.lat + b.lat) / 2];
      const pa = this.map.project([a.lon, a.lat]); const pb = this.map.project([b.lon, b.lat]);
      if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < 46) continue; // too close together to grab
      const el = h('div', { class: 'vertex handle' + (road ? ' bend' : ''), title: this.lettered ? `Not a stop. Drag this dot to send the stretch from ${this.roleName(i)} to ${this.roleName(i + 1)} another way.` : 'Drag to send the route another way' });
      el.dataset.leg = String(i);
      if (road) { el.style.background = colorOf(this.color); el.style.borderColor = '#fff'; el.append(icon('move')); } else el.style.borderColor = colorOf(this.color);
      const m = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' }).setLngLat(at).addTo(this.map);
      m.on('drag', () => { const ll = m.getLngLat(); this.dragPreview = [[a.lon, a.lat], [ll.lng, ll.lat], [b.lon, b.lat]]; this.drawLine(); });
      m.on('dragend', () => { const ll = m.getLngLat(); this.dragPreview = null; this.points.splice(i + 1, 0, { lat: ll.lat, lon: ll.lng, via: true }); if (this.adding === 'bend') this.stopPlacing(); this.changed(); });
      el.addEventListener('click', (e) => e.stopPropagation());
      this.passRightClick(el);
      if (this.lettered) { el.addEventListener('mouseenter', () => this.setHot([i, i + 1], true)); el.addEventListener('mouseleave', () => this.setHot(null, true)); }
      this.handleMarkers.push(m);
    }
    this.markHandles();
  }
  // The dot of the stretch being bent pulses, and the dot of the stretch under the mouse stands out.
  markHandles() {
    const lit = this.bendLeg || this.hot; const pulse = !!this.bendLeg;
    for (const m of this.handleMarkers) { const el = m.getElement(); const on = !!lit && Number(el.dataset.leg) === lit[0]; el.classList.toggle('lit', on); el.classList.toggle('pulse', on && pulse); }
    this.points.forEach((p, i) => { if (!p.via || !this.markers[i]) return; const s = this.stretchOf(i); const on = !!lit && s[0] === lit[0] && s[1] === lit[1]; const el = this.markers[i].getElement(); el.classList.toggle('lit', on); el.classList.toggle('pulse', on && pulse); });
  }

  renderLabels() {
    for (const m of this.labelMarkers) m.remove();
    this.labelMarkers = [];
    if (!this.labels) return;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1]; const b = this.points[i];
      const el = h('div', { class: 'seg-label' }, formatDistance(distance(a, b), this.view.units));
      this.labelMarkers.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([(a.lon + b.lon) / 2, (a.lat + b.lat) / 2]).addTo(this.map));
    }
  }

  destroy() {
    for (const m of [...this.markers, ...this.labelMarkers, ...this.handleMarkers, ...this.bubbles]) m.remove();
    this.gone = true; clearTimeout(this.dblTimer);
    setTimeout(() => this.map.doubleClickZoom.enable(), 450);
    const src = this.map.getSource('draft');
    if (src) src.setData({ type: 'FeatureCollection', features: [] });
  }
}

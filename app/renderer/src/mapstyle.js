// The look of the map. Colors live in two "flavors" (light and dark); the layer
// rules come from the open Protomaps basemap style and are adjusted below.
import { layers as baseLayers } from '@protomaps/basemaps';
import { POI_KINDS, POI_GROUPS } from './catalog.js';

const LIGHT = {
  background: '#a9d3ef', earth: '#f3f1ec',
  park_a: '#dcebd2', park_b: '#c3e2b3', hospital: '#f7e7e4', industrial: '#eae9e5', school: '#f2ecdc',
  wood_a: '#dbe9d2', wood_b: '#c8e2bb', pedestrian: '#ecebe6', scrub_a: '#e2ebd6', scrub_b: '#d3e4c4',
  glacier: '#f4f8fa', sand: '#f0e9d4', beach: '#f6eec8', aerodrome: '#e5e7eb', runway: '#d3d6dc',
  water: '#a9d3ef', zoo: '#d5e8d0', military: '#e7e3e1',
  tunnel_other_casing: '#e2e0da', tunnel_minor_casing: '#e2e0da', tunnel_link_casing: '#e6d7a4', tunnel_major_casing: '#dcd9d1', tunnel_highway_casing: '#e6cf8d',
  tunnel_other: '#eeece7', tunnel_minor: '#f3f1ee', tunnel_link: '#f6edc9', tunnel_major: '#f6f4f1', tunnel_highway: '#f7ebbf',
  pier: '#e7e4dd', buildings: '#e4e0d7',
  minor_service_casing: '#e3e1da', minor_casing: '#dcd9d1', link_casing: '#dfa93a', major_casing_late: '#d2cfc6', highway_casing_late: '#dfa93a',
  other: '#e6e3dc', minor_service: '#ffffff', minor_a: '#ffffff', minor_b: '#ffffff', link: '#fbdf8c',
  major_casing_early: '#cfccc3', major: '#ffffff', highway_casing_early: '#dfa93a', highway: '#f9d46e',
  railway: '#b7b4ad', boundaries: '#9a94a8',
  bridges_other_casing: '#d9d6ce', bridges_minor_casing: '#d2cfc6', bridges_link_casing: '#dfa93a', bridges_major_casing: '#c9c6bd', bridges_highway_casing: '#dfa93a',
  bridges_other: '#eeece7', bridges_minor: '#ffffff', bridges_link: '#fbdf8c', bridges_major: '#ffffff', bridges_highway: '#f9d46e',
  roads_label_minor: '#6a6e75', roads_label_minor_halo: '#ffffff', roads_label_major: '#4c5057', roads_label_major_halo: '#ffffff',
  ocean_label: '#4a80aa', subplace_label: '#767b83', subplace_label_halo: '#f7f6f2',
  city_label: '#262a2f', city_label_halo: '#ffffff', state_label: '#857f93', state_label_halo: '#f7f6f2', country_label: '#6a6575',
  address_label: '#8a8d92', address_label_halo: '#ffffff',
  pois: { blue: '#2a74d6', green: '#2a8f4d', lapis: '#4a5fc1', pink: '#cf3f85', red: '#d9423a', slategray: '#66707e', tangerine: '#de7412', turquoise: '#0f9494' },
  landcover: { barren: '#ece4d2', farmland: '#eef0dc', forest: '#c9e3bb', glacier: '#f4f8fa', grassland: '#dcebcb', scrub: '#d6e6c5', urban_area: '#e8e5dd' },
};

const DARK = {
  background: '#0b2240', earth: '#1e2633',
  park_a: '#213a2e', park_b: '#1d4a34', hospital: '#33282a', industrial: '#272a30', school: '#2e2b26',
  wood_a: '#203a2e', wood_b: '#1b4631', pedestrian: '#292d33', scrub_a: '#25372e', scrub_b: '#23402f',
  glacier: '#3a4046', sand: '#2f2d27', beach: '#37332a', aerodrome: '#2a2e35', runway: '#3b4048',
  water: '#0b2240', zoo: '#21392e', military: '#2b2a2b',
  tunnel_other_casing: '#1c1f24', tunnel_minor_casing: '#1c1f24', tunnel_link_casing: '#1c1f24', tunnel_major_casing: '#1c1f24', tunnel_highway_casing: '#1c1f24',
  tunnel_other: '#2a2e34', tunnel_minor: '#30353c', tunnel_link: '#4b4126', tunnel_major: '#383d45', tunnel_highway: '#54482a',
  pier: '#2a3340', buildings: '#2c3646',
  minor_service_casing: '#1b1e23', minor_casing: '#1b1e23', link_casing: '#1b1e23', major_casing_late: '#1b1e23', highway_casing_late: '#1b1e23',
  other: '#313a48', minor_service: '#384353', minor_a: '#414d60', minor_b: '#414d60', link: '#a08238',
  major_casing_early: '#161c26', major: '#5a6880', highway_casing_early: '#161c26', highway: '#c09a45',
  railway: '#4a5262', boundaries: '#9aa3b5',
  bridges_other_casing: '#1b1e23', bridges_minor_casing: '#1b1e23', bridges_link_casing: '#1b1e23', bridges_major_casing: '#1b1e23', bridges_highway_casing: '#1b1e23',
  bridges_other: '#313a48', bridges_minor: '#414d60', bridges_link: '#a08238', bridges_major: '#5a6880', bridges_highway: '#c09a45',
  roads_label_minor: '#a9b1bd', roads_label_minor_halo: '#141a24', roads_label_major: '#c6ccd6', roads_label_major_halo: '#141a24',
  ocean_label: '#7fa8d6', subplace_label: '#a3abb8', subplace_label_halo: '#141a24',
  city_label: '#f1f3f6', city_label_halo: '#141a24', state_label: '#c3c8d4', state_label_halo: '#141a24', country_label: '#d5d9e2',
  address_label: '#7d848e', address_label_halo: '#1d2025',
  pois: { blue: '#6aa5ff', green: '#5fc584', lapis: '#8a9bf0', pink: '#ee7fb5', red: '#f0776d', slategray: '#9aa4b1', tangerine: '#f3a04e', turquoise: '#4cc9c9' },
  landcover: { barren: '#37352c', farmland: '#2a3a2d', forest: '#1c4230', glacier: '#46505a', grassland: '#27432f', scrub: '#2a3d2c', urban_area: '#2c323c' },
};

export const flavorFor = (theme) => (theme === 'dark' ? DARK : LIGHT);

const ATTRIBUTION = '© OpenStreetMap contributors, Natural Earth';
const FALLBACK_LAYERS = new Set(['earth', 'water', 'landcover', 'boundaries', 'roads', 'places']);

// packs: installed detail packs (may be empty). The starter map is always present.
export function buildStyle(theme, packs) {
  const t = flavorFor(theme);
  const generated = baseLayers('basemap', t, { lang: 'en' });
  const background = generated.find((l) => l.id === 'background');
  const rest = generated.filter((l) => l.id !== 'background');

  // Starter-map extras: rivers and national parks only exist in the bundled starter map.
  const river = (id, source, extra) => ({
    id, type: 'line', source, 'source-layer': 'ov_rivers', ...extra,
    paint: { 'line-color': t.water, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.5, 7, ['case', ['<=', ['get', 'rank'], 5], 2, 1.1], 12, 3] },
    layout: { 'line-cap': 'round', 'line-join': 'round' },
  });
  const park = (id, source, extra) => ({
    id, type: 'fill', source, 'source-layer': 'ov_parks', ...extra,
    paint: { 'fill-color': t.park_b, 'fill-opacity': 0.7 },
  });

  // When zoomed past the starter map and no detailed pack covers the area, keep drawing
  // the starter map (stretched) so the screen is never blank.
  const fallback = [];
  for (const l of rest) {
    if (!FALLBACK_LAYERS.has(l['source-layer'])) continue;
    fallback.push({ ...l, id: 'ov-' + l.id, source: 'starter', minzoom: Math.max(8, l.minzoom || 0) });
  }
  const firstLine = fallback.findIndex((l) => l.type === 'line');
  fallback.splice(firstLine < 0 ? fallback.length : firstLine, 0, park('ov-parks', 'starter', { minzoom: 8 }), river('ov-rivers', 'starter', { minzoom: 8 }));

  const coverage = {
    id: 'coverage-mask', type: 'fill', source: 'coverage', minzoom: 8,
    paint: { 'fill-color': t.background, 'fill-antialias': false },
  };

  const waterIdx = rest.findIndex((l) => l.id === 'water');
  const main = rest.slice();
  main.splice(waterIdx + 1, 0, river('rivers-low', 'basemap', { maxzoom: 9 }));
  main.splice(waterIdx, 0, park('parks-low', 'basemap', { maxzoom: 9 }));

  tune(main, t);
  tune(fallback, t);

  // Zoomed out, the land is natural-color terrain imagery. Between zoom 4.5 and 7 it
  // crossfades into the clean drawn map.
  const dark = theme === 'dark';
  const terrain = {
    id: 'terrain', type: 'raster', source: 'relief', maxzoom: 7.5,
    paint: {
      'raster-opacity': ['interpolate', ['linear'], ['zoom'], 4.6, 1, 7, 0],
      'raster-brightness-min': dark ? 0.02 : 0.08,
      'raster-brightness-max': dark ? 0.5 : 0.97,
      'raster-saturation': dark ? 0.15 : 0.3,
      'raster-contrast': dark ? 0.32 : 0.22,
      'raster-fade-duration': 0,
      'raster-resampling': 'linear',
    },
  };
  const FADE_IN = ['interpolate', ['linear'], ['zoom'], 4.6, 0, 7, 1];
  for (const l of main) {
    if (l.id === 'earth') l.paint = { ...l.paint, 'fill-opacity': FADE_IN };
    if (l.id === 'landcover') l.paint = { ...l.paint, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4.6, 0, 6, 0.9, 7, 0.5, 8, 0] };
    if (l.id === 'parks-low') l.paint = { ...l.paint, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4.6, 0, 6.5, 0.7] };
    if (l.id === 'roads_highway' || l.id === 'roads_highway_casing_early' || l.id === 'roads_major' || l.id === 'roads_major_casing_early') l.paint = { ...l.paint, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.55, 6, 1] };
  }

  return {
    version: 8,
    name: 'Offline Maps ' + theme,
    // A globe when zoomed far out; it flattens into a normal map as you zoom in.
    projection: { type: 'globe' },
    sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 4, 0.5, 6, 0] },
    glyphs: 'om://assets/fonts/{fontstack}/{range}.pbf',
    sprite: `om://assets/sprites/${theme === 'dark' ? 'dark' : 'light'}`,
    sources: {
      basemap: { type: 'vector', tiles: ['omtiles://basemap/{z}/{x}/{y}'], minzoom: 0, maxzoom: 15, attribution: ATTRIBUTION },
      starter: { type: 'vector', tiles: ['omtiles://starter/{z}/{x}/{y}'], minzoom: 0, maxzoom: 7 },
      relief: { type: 'raster', tiles: ['omtiles://relief/{z}/{x}/{y}'], tileSize: 256, minzoom: 0, maxzoom: 5, attribution: 'Natural Earth' },
      coverage: { type: 'geojson', data: coverageData(packs) },
    },
    layers: [background, terrain, ...fallback, coverage, ...main],
  };
}

export function coverageData(packs) {
  const features = [];
  for (const p of packs || []) {
    if (p.kind !== 'detail') continue;
    const [w, s, e, n] = p.bounds;
    const geometry = p.region || { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
    features.push({ type: 'Feature', properties: { id: p.id }, geometry });
  }
  return { type: 'FeatureCollection', features };
}

// Adjustments on top of the generated layers: a little more road presence and calmer labels.
function tune(list, t) {
  for (const l of list) {
    const id = l.id.replace(/^ov-/, '');
    if (id === 'boundaries' && l.paint) { l.paint['line-color'] = t.boundaries; l.paint['line-opacity'] = 0.75; }
    if (id === 'places_locality' && l.paint) l.paint['text-halo-width'] = 1.4;
    if (id === 'places_region' && l.layout) l.layout['text-letter-spacing'] = 0.14;
    if ((id === 'places_region' || id === 'places_country') && l.paint) { l.paint['text-halo-width'] = 1.4; l.layout['text-font'] = ['Noto Sans Medium']; }
    if (id === 'places_country' && l.layout) l.layout['text-letter-spacing'] = 0.1;
    if ((id === 'roads_labels_major' || id === 'roads_labels_minor') && l.paint) l.paint['text-halo-width'] = 1.6;
    if (id === 'water_label_ocean' || id === 'water_label_lakes') { if (l.paint) l.paint['text-halo-width'] = 0.8; }
    if (id === 'pois') restylePois(l, t);
  }
}

// Businesses and services: our own round badges (drawn in mapview.js) with labels in a matching color.
function restylePois(l, t) {
  const dark = t === DARK;
  const kinds = Object.keys(POI_KINDS);
  l.filter = ['all', ['in', ['get', 'kind'], ['literal', kinds]], ['>=', ['zoom'], ['get', 'min_zoom']]];
  const byGroup = {};
  for (const [kind, [, group]] of Object.entries(POI_KINDS)) (byGroup[group] ||= []).push(kind);
  const color = ['match', ['get', 'kind']];
  for (const [group, list] of Object.entries(byGroup)) color.push(list, POI_GROUPS[group][dark ? 'dark' : 'light']);
  color.push(dark ? '#aab3c0' : '#535c69');
  l.layout = {
    ...l.layout,
    'icon-image': ['concat', 'poi-', ['get', 'kind']],
    'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.72, 16, 0.9, 18, 1],
    'text-font': ['Noto Sans Medium'],
    'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 17, 12.5, 19, 14],
    'text-offset': [1.05, 0],
    'text-max-width': 8,
    'icon-padding': 3,
  };
  l.paint = { 'text-color': color, 'text-halo-color': dark ? '#151a21' : '#ffffff', 'text-halo-width': 1.5 };
}

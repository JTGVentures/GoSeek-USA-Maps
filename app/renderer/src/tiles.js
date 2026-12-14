// Feeds map tiles to the map from local files only. Detailed packs are tried
// first; the bundled starter map fills in everything else at low zoom.
import { PMTiles } from 'pmtiles';
import * as maplibregl from 'maplibre-gl';
import { api } from './api.js';

class LocalSource {
  constructor(id) { this.id = id; }
  getKey() { return 'local:' + this.id; }
  async getBytes(offset, length) {
    const u8 = await api('packs:read', this.id, offset, length);
    return { data: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) };
  }
}

let starter = null;
let relief = null;
let detail = []; // [{ pm, minZoom, maxZoom, bounds }]

export function setPacks(packs) {
  starter = null; relief = null; detail = [];
  for (const p of packs) {
    const entry = { id: p.id, pm: new PMTiles(new LocalSource(p.id)), minZoom: p.minZoom, maxZoom: p.maxZoom, bounds: p.bounds };
    if (p.kind === 'starter') starter = entry; else if (p.kind === 'relief') relief = entry; else detail.push(entry);
  }
  detail.sort((a, b) => (b.maxZoom - a.maxZoom));
}

function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lat = (yy) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [(x / n) * 360 - 180, lat(y + 1), ((x + 1) / n) * 360 - 180, lat(y)];
}
const touches = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

async function fromPack(pack, z, x, y) {
  if (!pack || z < pack.minZoom || z > pack.maxZoom) return null;
  if (!touches(tileBounds(z, x, y), pack.bounds)) return null;
  try {
    const r = await pack.pm.getZxy(z, x, y);
    return r && r.data && r.data.byteLength ? r.data : null;
  } catch (e) {
    console.warn('tile read failed', pack.id, z, x, y, e);
    return null;
  }
}

export function installTileProtocol() {
  // The worker file sits next to the page; the library cannot guess that for a non-web address.
  maplibregl.setWorkerUrl(new URL('./vendor/maplibre-gl-worker.mjs', window.location.href).href);
  maplibregl.addProtocol('omtiles', async (params) => {
    const m = /^omtiles:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    if (!m) throw new Error('Bad tile address');
    const z = +m[2]; const x = +m[3]; const y = +m[4];
    if (m[1] === 'relief') { const img = await fromPack(relief, z, x, y); if (!img) throw new Error('No terrain tile'); return { data: img }; }
    if (m[1] === 'basemap') {
      for (const pack of detail) {
        const data = await fromPack(pack, z, x, y);
        if (data) return { data };
      }
    }
    const data = await fromPack(starter, z, x, y);
    return { data: data || new ArrayBuffer(0) };
  });
}

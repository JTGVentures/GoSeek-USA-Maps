// Distances, bearings, coordinate formats.
import { forward as mgrsForward, toPoint as mgrsToPoint } from 'mgrs';

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distance(a, b) {
  const p1 = rad(a.lat); const p2 = rad(b.lat);
  const x = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export function bearing(a, b) {
  const p1 = rad(a.lat); const p2 = rad(b.lat); const dl = rad(b.lon - a.lon);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
export function pathLength(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) d += distance(points[i - 1], points[i]);
  return d;
}
const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compassPoint = (b) => DIRS[Math.round(b / 22.5) % 16];
export const formatBearing = (b) => `${String(Math.round(b) % 360).padStart(3, '0')}° ${compassPoint(b)}`;

export function formatDistance(m, units = 'mi') {
  if (!Number.isFinite(m)) return '';
  if (units === 'km') {
    if (m < 1000) return `${Math.round(m)} m`;
    const km = m / 1000;
    return `${km < 10 ? km.toFixed(2) : km < 100 ? km.toFixed(1) : Math.round(km).toLocaleString()} km`;
  }
  const mi = m / 1609.344;
  if (mi < 0.19) return `${Math.round(m * 3.28084).toLocaleString()} ft`;
  return `${mi < 10 ? mi.toFixed(2) : mi < 100 ? mi.toFixed(1) : Math.round(mi).toLocaleString()} mi`;
}
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '';
  const m = Math.round(seconds / 60);
  if (m < 1) return 'under 1 min';
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60);
  if (hrs < 48) return `${hrs} hr ${m % 60} min`;
  return `${Math.floor(hrs / 24)} days ${hrs % 24} hr`;
}
export function formatBytes(b) {
  if (!Number.isFinite(b)) return '';
  if (b >= 1e9) return `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(b >= 1e8 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(b / 1e3))} KB`;
}

function dms(v, pos, neg) {
  // rounded to a tenth of a second first, so 59.96 seconds becomes the next minute and never shows as 60.0
  const t = Math.round(Math.abs(v) * 36000); const d = Math.floor(t / 36000); const m = Math.floor((t % 36000) / 600); const s = (t % 600) / 10;
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1).padStart(4, '0')}"${v >= 0 ? pos : neg}`;
}
export function formatUsng(lat, lon) {
  if (lat > 84 || lat < -80) return '';
  try {
    const s = mgrsForward([lon, lat], 5);
    const m = /^(\d{1,2}[A-Z])([A-Z]{2})(\d{5})(\d{5})$/.exec(s);
    return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : s;
  } catch { return ''; }
}
export function formatCoord(lat, lon, fmt = 'dd') {
  if (fmt === 'dms') return `${dms(lat, 'N', 'S')} ${dms(lon, 'E', 'W')}`;
  if (fmt === 'usng') return formatUsng(lat, lon) || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}

// Accepts "42.6526, -73.7562", "42.6526 N 73.7562 W", degrees-minutes-seconds, and USNG / MGRS grids.
export function parseCoordinates(text) {
  const t = text.trim();
  if (!t) return null;
  const grid = t.replace(/\s+/g, '').toUpperCase();
  if (/^\d{1,2}[C-HJ-NP-X][A-HJ-NP-Z]{2}(\d{2}){1,5}$/.test(grid)) {
    try { const [lon, lat] = mgrsToPoint(grid); if (Number.isFinite(lat)) return { lat, lon, grid: true }; } catch { /* not a grid */ }
  }
  const dd = /^([+-]?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i.exec(t);
  if (dd) {
    let lat = parseFloat(dd[1]); let lon = parseFloat(dd[3]);
    if (dd[2] && dd[2].toUpperCase() === 'S') lat = -Math.abs(lat);
    if (dd[4] && dd[4].toUpperCase() === 'W') lon = -Math.abs(lon);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  const part = String.raw`(\d{1,3})\s*[°d\s]\s*(\d{1,2})\s*['′m\s]\s*(\d{1,2}(?:\.\d+)?)?\s*(?:["″s])?\s*([NSEW])`;
  const m = new RegExp(`^${part}[\\s,;]+${part}$`, 'i').exec(t);
  if (m) {
    const val = (d, mi, s, hemi) => (parseInt(d, 10) + parseInt(mi, 10) / 60 + (parseFloat(s) || 0) / 3600) * (/[SW]/i.test(hemi) ? -1 : 1);
    let a = val(m[1], m[2], m[3], m[4]); let b = val(m[5], m[6], m[7], m[8]);
    if (/[EW]/i.test(m[4])) [a, b] = [b, a];
    if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lon: b };
  }
  return null;
}

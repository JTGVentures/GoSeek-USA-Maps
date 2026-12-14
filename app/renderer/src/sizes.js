// Rough download sizes for street-level maps, shown while the user is still choosing.
// The exact size is always checked against the map server before anything downloads.
//
// The figures come from a simple rule fitted to a real download (New York, New Jersey and
// Connecticut together were 1.06 GB in December 2026): about 28 MB per million people plus
// about 0.6 MB per thousand square kilometres. Treat them as estimates, not promises.
// [population in millions, area in thousands of square kilometres]
const STATES = {
  AL: [5.1, 136], AK: [0.73, 1718], AZ: [7.4, 295], AR: [3.1, 138], CA: [39.0, 424], CO: [5.9, 270], CT: [3.6, 14], DE: [1.0, 6], DC: [0.68, 0.2], FL: [22.6, 170],
  GA: [11.0, 154], HI: [1.4, 28], ID: [2.0, 216], IL: [12.5, 150], IN: [6.9, 94], IA: [3.2, 146], KS: [2.9, 213], KY: [4.5, 105], LA: [4.6, 135], ME: [1.4, 92],
  MD: [6.2, 32], MA: [7.0, 27], MI: [10.0, 250], MN: [5.7, 225], MS: [2.9, 125], MO: [6.2, 180], MT: [1.1, 381], NE: [2.0, 200], NV: [3.2, 286], NH: [1.4, 24],
  NJ: [9.3, 23], NM: [2.1, 315], NY: [19.6, 141], NC: [10.8, 139], ND: [0.78, 183], OH: [11.8, 116], OK: [4.1, 181], OR: [4.2, 255], PA: [13.0, 119], RI: [1.1, 4],
  SC: [5.4, 83], SD: [0.92, 200], TN: [7.1, 109], TX: [30.5, 696], UT: [3.4, 220], VT: [0.65, 25], VA: [8.7, 111], WA: [7.8, 185], WV: [1.8, 63], WI: [5.9, 170],
  WY: [0.58, 253], PR: [3.2, 14], VI: [0.09, 2],
};
const mbOf = ([people, area]) => Math.max(30, 28 * people + 0.6 * area);

export function coveredStates(packs) {
  const have = new Set(); let all = false;
  for (const p of packs || []) {
    if (p.kind !== 'detail' || !p.spec) continue;
    if (p.spec.type === 'us') all = true;
    else if (p.spec.type === 'states') for (const c of p.spec.codes || []) have.add(c);
  }
  if (all) for (const c of Object.keys(STATES)) have.add(c);
  return { have, all };
}

export function estimateStatesBytes(codes) {
  let mb = 0;
  for (const c of codes) mb += mbOf(STATES[c] || [1, 50]);
  return mb * 1e6;
}
// The whole country also carries the zoomed-out levels; the fit is least sure here, so a range is shown.
export const US_RANGE_TEXT = 'about 15 to 20 GB';
export const US_LOW_BYTES = 15e9;

export function roughSize(bytes) {
  const gb = bytes / 1e9;
  if (gb >= 10) return `about ${Math.round(gb)} GB`;
  if (gb >= 1) return `about ${gb.toFixed(1)} GB`;
  return `about ${Math.max(50, Math.round(bytes / 1e7) * 10)} MB`;
}

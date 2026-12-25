// Kleine rekenhulpen. Alles in meters op een plat vlak rond het Zillertal; de fout is hier verwaarloosbaar.
export const LAT0 = 47.2;
const RAD = Math.PI / 180;
export const MX = 111320 * Math.cos(LAT0 * RAD), MY = 111195;
export const LON0 = 11.9;
export const toX = lon => (lon - LON0) * MX;
export const toY = lat => (lat - LAT0) * MY;
export const toLon = x => x / MX + LON0;
export const toLat = y => y / MY + LAT0;

export function dist(a, b) { // [lon, lat]
  const k = Math.cos((a[1] + b[1]) / 2 * RAD);
  return Math.hypot((a[0] - b[0]) * k * 111320, (a[1] - b[1]) * MY);
}
export function lineLength(c) {
  let s = 0;
  for (let i = 1; i < c.length; i++) s += dist(c[i - 1], c[i]);
  return s;
}
export function median(arr) {
  if (!arr.length) return NaN;
  const a = Float64Array.from(arr).sort(), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function bboxOf(coords, b = [Infinity, Infinity, -Infinity, -Infinity]) {
  if (typeof coords[0] === 'number') {
    if (coords[0] < b[0]) b[0] = coords[0];
    if (coords[1] < b[1]) b[1] = coords[1];
    if (coords[0] > b[2]) b[2] = coords[0];
    if (coords[1] > b[3]) b[3] = coords[1];
  } else for (const c of coords) bboxOf(c, b);
  return b;
}
export function inRing(x, y, r) { // r: [[x, y], ...]
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Lijnstukken in een raster, om snel de lijnen rond een punt te vinden. */
export class SegIndex {
  constructor(cell = 120) { this.cell = cell; this.map = new Map(); this.segs = []; }
  add(line, x1, y1, x2, y2, s0) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (!len) return;
    const id = this.segs.push({ line, x1, y1, dx: (x2 - x1) / len, dy: (y2 - y1) / len, len, s0 }) - 1;
    const c = this.cell, r = 60;
    // lange stukken in hapjes, zodat een schuine kabel niet een heel vierkant vult
    const n = Math.max(1, Math.ceil(len / c)), seen = new Set();
    for (let i = 0; i < n; i++) {
      const ax = x1 + (x2 - x1) * i / n, ay = y1 + (y2 - y1) * i / n;
      const bx = x1 + (x2 - x1) * (i + 1) / n, by = y1 + (y2 - y1) * (i + 1) / n;
      for (let gx = Math.floor((Math.min(ax, bx) - r) / c); gx <= Math.floor((Math.max(ax, bx) + r) / c); gx++)
        for (let gy = Math.floor((Math.min(ay, by) - r) / c); gy <= Math.floor((Math.max(ay, by) + r) / c); gy++) {
          const k = gx * 100003 + gy;
          if (seen.has(k)) continue;
          seen.add(k);
          const l = this.map.get(k);
          if (l) l.push(id); else this.map.set(k, [id]);
        }
    }
  }
  /** Roept cb(lijn, afstand, plek langs de lijn, segment) aan voor de dichtste plek per lijn binnen r (<= 60 m). */
  near(x, y, r, cb) {
    const l = this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(y / this.cell));
    if (!l) return;
    let cur = null, bd = Infinity, bs = 0, bg = null;
    for (const id of l) { // segmenten van een lijn staan altijd achter elkaar
      const g = this.segs[id];
      if (g.line !== cur) {
        if (cur !== null && bd <= r) cb(cur, bd, bs, bg);
        cur = g.line; bd = Infinity;
      }
      const t = Math.max(0, Math.min(g.len, (x - g.x1) * g.dx + (y - g.y1) * g.dy));
      const d = Math.hypot(x - g.x1 - g.dx * t, y - g.y1 - g.dy * t);
      if (d < bd) { bd = d; bs = g.s0 + t; bg = g; }
    }
    if (cur !== null && bd <= r) cb(cur, bd, bs, bg);
  }
}

// Aanloop: van waar je ook bent naar het begin van de route. Beslist alleen of je er bent; tekenen en praten doet nav.js. Geen DOM, werkt ook in node.
// Zelfde regels als Auto.java: een lift of piste telt pas als je er echt langs beweegt en niet over een weg, dus autorijden door het dal telt niet.
import { toX, toY } from './geo.js';

const CELL = 250, LIFT = 'L', RUN = 'R', cell = v => Math.floor(v / CELL);
let T = null;
/** data/terrein.txt: per regel een soort (L lift, R piste, W weg) en punten, telkens het verschil met het vorige in 1e-5 graden. */
export function parse(text) {
  const grid = new Map(), len = [];
  text.split('\n').forEach(l => {
    const p = l.split(' '); if (p.length < 5) return;
    const line = len.length; let la = 0, lo = 0, px, py, s = 0;
    for (let i = 1; i + 1 < p.length; i += 2) {
      la += +p[i]; lo += +p[i + 1];
      const x = toX(lo / 1e5), y = toY(la / 1e5);
      if (i > 1) {
        const g = [l[0], line, px, py, x, y, s];
        for (let u = cell(Math.min(px, x)); u <= cell(Math.max(px, x)); u++) for (let v = cell(Math.min(py, y)); v <= cell(Math.max(py, y)); v++) { const k = u * 1e5 + v, a = grid.get(k); if (a) a.push(g); else grid.set(k, [g]); }
        s += Math.hypot(x - px, y - py);
      }
      px = x; py = y;
    }
    len.push(s);
  });
  return (T = { grid, len });
}
let loading = null;
/** Lukt dit niet, dan werkt alleen aankomen bij een station: liever te laat overgaan dan in de auto. */
export const load = () => (T ? Promise.resolve(T) : loading ||= fetch('data/terrein.txt').then(r => r.text()).then(parse).catch(() => { loading = null; return null; }));
function near(x, y) {
  const lifts = new Map(); let run = Infinity, road = Infinity;
  const seen = new Set();
  for (let u = cell(x - 45); u <= cell(x + 45); u++) for (let v = cell(y - 45); v <= cell(y + 45); v++) for (const g of T.grid.get(u * 1e5 + v) || []) {
    if (seen.has(g)) continue; seen.add(g);
    const [k, line, ax, ay, bx, by, s] = g, dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, f = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0, d = Math.hypot(x - ax - f * dx, y - ay - f * dy);
    if (k === LIFT) { if (d <= 45 && !(lifts.get(line)?.d <= d)) lifts.set(line, { d, s: s + f * Math.sqrt(L) }); } else if (k === RUN) run = Math.min(run, d); else road = Math.min(road, d);
  }
  return { lifts, run: run <= 35, road: road <= 15 };
}

const SLOW = 3, FAST = 8; // m/s: lopen of stilstaan, en rijden
/** at: plekken waar je kunt instappen [[lon, lat], ...]; de eerste is het begin. */
export function watch(at) {
  const P = at.map(c => [toX(c[0]), toY(c[1])]), rides = new Map();
  let track = [], last = null, drove = -Infinity, since = null, n = 0;
  /** Zoals Auto.piste(): van begin tot eind over de piste, omlaag, sneller dan wandelen, niet over een weg. */
  const piste = from => {
    const l = track.slice(from), a = l[0], b = l[l.length - 1]; if (l.length < 8) return false;
    const far = Math.hypot(b.x - a.x, b.y - a.y), s = (b.t - a.t) / 1000;
    return a.run && b.run && !b.road && s >= 40 && far >= 150 && far >= s * 2 && a.alt - b.alt >= 15 && l.filter(q => q.run).length >= l.length * .8 && l.filter(q => q.road).length < l.length * .5;
  };
  /** Eén meting -> null, 'begin' (je staat bij een instap) of 'lift' of 'piste' (je zit er echt op). */
  return ({ lon, lat, t = Date.now(), alt, speed, acc = 10 }) => {
    if (acc > 60) return null;
    const x = toX(lon), y = toY(lat), dt = last ? (t - last.t) / 1000 : 0, v = speed ?? (dt > 0 ? Math.hypot(x - last.x, y - last.y) / dt : 0);
    if (v > FAST || dt > 0 && dt < 600 && Math.hypot(x - last.x, y - last.y) / dt > FAST) drove = t;
    last = { x, y, t };
    // bij een station: niet erlangs rijden, en na een autorit ook niet even wachten voor een stoplicht
    const i = v > SLOW ? -1 : P.findIndex((p, k) => Math.hypot(x - p[0], y - p[1]) <= (k && acc > 35 ? 0 : 60 + acc * .7));
    if (i < 0) { since = null; n = 0; } else {
      since ??= t; n++;
      if (n >= 2 && t - since >= (i || t - drove < 90e3 ? 20e3 : 6e3)) return 'begin';
    }
    if (!T || acc > 35) return null;
    const h = near(x, y);
    for (const [k, q] of h.lifts) {
      const r = rides.get(k) || rides.set(k, []).get(k); r.push({ t, s: q.s, road: h.road, alt: alt ?? NaN });
      while (r[0].t < t - 90e3) r.shift();
      const gone = Math.abs(q.s - r[0].s), up = Math.abs(alt - r[0].alt);
      // geen lift gaat harder dan 45 km/u, en een lift gaat omhoog of omlaag: een straatje onder de kabel niet
      if (r.length >= 8 && T.len[k] >= 150 && gone >= Math.min(130, T.len[k] * .7) && gone <= (t - r[0].t) / 1000 * 12.5 && !(up < gone * .06) && r.filter(o => o.road).length < r.length * .5) return 'lift';
    }
    for (const [k, r] of rides) if (t - r[r.length - 1].t > 90e3) rides.delete(k);
    track.push({ x, y, t, alt: alt ?? NaN, run: h.run, road: h.road });
    track = track.filter(q => q.t >= t - 120e3);
    const half = track.findIndex(q => q.t >= t - 60e3);
    return piste(0) || piste(half) ? 'piste' : null;
  };
}

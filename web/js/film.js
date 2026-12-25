// Rekenkern van het terugkijken, zonder DOM: wat speel je af, waar is de stip op elk moment, en waar hangt de camera.
//
// Er zijn twee klokken. Spoortijd t (ms) is de tijd van de opname. Filmtijd (s) is wat je op je scherm ziet: op 16x gaat
// er 16 s spoor in 1 s film, en liften en stops worden ingekort. De hele camerabaan wordt vooraf in filmtijd uitgerekend.
// Daardoor is hij op elke snelheid even rustig, en hangt hij niet af van hoeveel beelden de telefoon haalt.
import { toLon, toLat, toX, toY } from './geo.js';

export const SPEEDS = [1, 4, 16, 60];
export const LEAD = 3000;      // ms, zo ver voor de start begint een losse afdaling
const STEP = 0.1;              // s film tussen twee punten van de camerabaan
const LIFT_MAX = 4, STILL_MAX = 1.2, STOP_MAX = 2; // s film, langer duurt een lift, pauze of stop niet
const STOP_MIN = 8000, GAP = 4000; // ms
export const EXAG = 1.15;      // zoals op de 3D-kaart

// ---------- wat speel je af ----------
/** what: 'dag' of het volgnummer van een stuk in A.segments. Geeft null als er niets af te spelen is. */
export function clip(A, what) {
  const S = A.segments, P = A.points;
  if (what === 'dag') {
    const move = S.filter(s => s.type !== 'still');
    if (!move.length) return null;
    return { what, seg: null, a: Math.max(P.t[0], move[0].t0 - LEAD), b: move[move.length - 1].t1 };
  }
  const s = S[what];
  if (!s || s.type === 'still') return null;
  return { what, seg: s, a: Math.max(P.t[0], s.t0 - LEAD), b: s.t1 };
}
/** Volgnummer van de volgende (1) of vorige (-1) afdaling vanaf een moment. */
export function neighbour(A, t, dir) {
  const runs = A.segments.map((s, i) => [s, i]).filter(([s]) => s.type === 'run');
  const hit = dir > 0 ? runs.find(([s]) => s.t0 > t) : runs.reverse().find(([s]) => s.t1 < t);
  return hit ? hit[1] : null;
}

// ---------- vloeiend pad ----------
/** Spoor op een raster van 1 s: gaten recht opgevuld, ruis bij stilstand weg, liften op de kabel. lines: { lift-id: [[lon, lat], ...] } */
export class Path {
  constructor(A, a, b, lines = {}) {
    const P = A.points, n = Math.max(2, Math.ceil((b - a) / 1000) + 1), F = () => new Float64Array(n);
    this.a = a; this.n = n;
    this.x = F(); this.y = F(); this.z = F(); this.v = F(); this.odo = F(); this.gap = new Uint8Array(n); this.lift = new Uint8Array(n);
    let i = 0;
    for (let k = 0; k < n; k++) {
      const t = Math.min(P.t[P.n - 1], Math.max(P.t[0], a + k * 1000));
      while (i < P.n - 2 && P.t[i + 1] < t) i++;
      const d = P.t[i + 1] - P.t[i], f = d > 0 ? Math.max(0, Math.min(1, (t - P.t[i]) / d)) : 0, mix = q => q[i] + (q[i + 1] - q[i]) * f;
      this.x[k] = mix(P.x); this.y[k] = mix(P.y); this.v[k] = mix(P.v); this.odo[k] = mix(P.odo);
      const z = mix(P.alt); this.z[k] = z === z ? z : k ? this.z[k - 1] : 0;
      this.gap[k] = d > GAP ? 1 : 0;
    }
    for (const s of A.segments) {
      if (s.type !== 'lift' || s.t1 < a || s.t0 > b) continue;
      const k0 = Math.max(0, Math.round((s.t0 - a) / 1000)), k1 = Math.min(n - 1, Math.round((s.t1 - a) / 1000));
      this.lift.fill(1, k0, k1 + 1);
      if (lines[s.id]) this.snap(lines[s.id].map(c => [toX(c[0]), toY(c[1])]), k0, k1);
    }
    // stilstand: de gps zwerft dan een paar meter rond, de stip hoort te staan
    for (let k = 0; k < n; k++) {
      if (this.v[k] >= 0.7 || this.lift[k]) continue;
      let e = k; while (e < n - 1 && this.v[e + 1] < 0.7 && !this.lift[e + 1]) e++;
      if (e - k >= 5) { let sx = 0, sy = 0; for (let j = k; j <= e; j++) { sx += this.x[j]; sy += this.y[j]; } this.x.fill(sx / (e - k + 1), k, e + 1); this.y.fill(sy / (e - k + 1), k, e + 1); }
      k = e;
    }
    for (const q of [this.x, this.y, this.z]) for (let r = 0; r < 3; r++) soft(q);
  }
  /** Tekenhoogte h: op de piste ligt het spoor op de grond van de kaart, in een lift erboven. De hoogte in cijfers (z) blijft de gemeten hoogte. */
  ground(dem) {
    this.h = new Float64Array(this.n);
    for (let k = 0; k < this.n; k++) { const g = dem.at(toLon(this.x[k]), toLat(this.y[k])); this.h[k] = g !== g ? this.z[k] : this.lift[k] ? Math.max(this.z[k], g + 6) : g; }
    for (let r = 0; r < 2; r++) soft(this.h);
    return this;
  }
  /** Punten van een liftrit op de kabel leggen; bij in- en uitstappen loopt het in 5 s over. */
  snap(line, k0, k1) {
    for (let k = k0; k <= k1; k++) {
      let bd = 90, bx = this.x[k], by = this.y[k];
      for (let j = 1; j < line.length; j++) {
        const [x1, y1] = line[j - 1], dx = line[j][0] - x1, dy = line[j][1] - y1, L = dx * dx + dy * dy || 1;
        const f = Math.max(0, Math.min(1, ((this.x[k] - x1) * dx + (this.y[k] - y1) * dy) / L)), qx = x1 + dx * f, qy = y1 + dy * f, d = Math.hypot(this.x[k] - qx, this.y[k] - qy);
        if (d < bd) { bd = d; bx = qx; by = qy; }
      }
      const w = Math.min(1, (k - k0) / 5, (k1 - k) / 5);
      this.x[k] += (bx - this.x[k]) * w; this.y[k] += (by - this.y[k]) * w;
    }
  }
  /** Plek op spoortijd t. Kromme door de punten, dus geen knikje elke seconde. */
  at(t, o = {}) {
    const q = Math.max(0, Math.min(this.n - 1.000001, (t - this.a) / 1000)), k = Math.floor(q), f = q - k;
    o.x = curve(this.x, k, f, this.n); o.y = curve(this.y, k, f, this.n); o.z = curve(this.z, k, f, this.n); o.h = this.h ? curve(this.h, k, f, this.n) : o.z;
    o.v = this.v[k] + (this.v[k + 1] - this.v[k]) * f; o.d = this.odo[k] + (this.odo[k + 1] - this.odo[k]) * f;
    o.gap = this.gap[k]; o.lift = this.lift[k];
    return o;
  }
}
function soft(a) { let p = a[0]; for (let i = 1; i < a.length - 1; i++) { const c = a[i]; a[i] = (p + 2 * c + a[i + 1]) / 4; p = c; } }
function curve(a, k, f, n) {
  const p1 = a[k], p2 = a[k + 1], p0 = k ? a[k - 1] : p1, p3 = k + 2 < n ? a[k + 2] : p2;
  return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
}

// ---------- tempo: spoortijd en filmtijd ----------
/** Stukken met een vast tempo: [{ t0, t1, f0, f1, fast }], t in ms, f in s film. real = niets inkorten (race). */
export function tempo(A, c, path, speed, real = false) {
  const parts = [];
  const add = (t0, t1, max) => { if (t1 > t0) parts.push({ t0, t1, max }); };
  if (real) add(c.a, c.b, Infinity);
  else {
    let from = c.a;
    const run = (a, b) => { // binnen een afdaling: alleen lange stops korter
      let s = a;
      for (let k = Math.max(0, Math.ceil((a - path.a) / 1000)); k < path.n && path.a + k * 1000 < b; k++) {
        if (path.v[k] >= 0.8 || path.gap[k]) continue;
        let e = k; while (e < path.n - 1 && path.v[e + 1] < 0.8 && !path.gap[e + 1]) e++;
        const t0 = path.a + k * 1000, t1 = Math.min(b, path.a + e * 1000);
        if (t1 - t0 >= STOP_MIN) { add(s, t0, Infinity); add(t0, t1, STOP_MAX); s = t1; }
        k = e;
      }
      add(s, b, Infinity);
    };
    for (const s of A.segments) {
      const t0 = Math.max(from, s.t0), t1 = Math.min(c.b, s.t1);
      if (t1 <= t0) continue;
      if (c.seg) { if (s === c.seg) { add(from, t0, Infinity); (s.type === 'run' ? run : (a, b) => add(a, b, Infinity))(t0, t1); from = t1; } continue; }
      if (t0 > from) add(from, t0, STILL_MAX);
      if (s.type === 'run') run(t0, t1); else add(t0, t1, s.type === 'lift' ? LIFT_MAX : Math.min(STILL_MAX, t0 === c.a ? 99 : STILL_MAX));
      from = t1;
    }
    add(from, c.b, Infinity);
  }
  let f = 0;
  for (const p of parts) { const d = (p.t1 - p.t0) / 1000 / speed; p.fast = d > p.max; p.f0 = f; f = p.f1 = f + Math.min(d, p.max); delete p.max; }
  return parts;
}
const find = (l, v, k) => { let a = 0, b = l.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (l[m][k] <= v) a = m; else b = m - 1; } return l[a]; };
export const toTrack = (parts, f) => { const p = find(parts, f, 'f0'); return p.t0 + (p.t1 - p.t0) * Math.max(0, Math.min(1, (f - p.f0) / (p.f1 - p.f0 || 1))); };
export const toFilm = (parts, t) => { const p = find(parts, t, 't0'); return p.f0 + (p.f1 - p.f0) * Math.max(0, Math.min(1, (t - p.t0) / (p.t1 - p.t0 || 1))); };

// ---------- camerabaan ----------
const ZOOM = { 1: 16.5, 4: 15.5, 16: 14.5, 60: 13.4 };
/**
 * De hele camerabaan in stapjes van 0,1 s film. dem: { at(lon, lat) } of null. height: hoogte van de kaart in px.
 * De camera kijkt van achteren mee, komt nooit in de berg te hangen (steile helling achter je = steiler omlaag kijken),
 * en draait nooit sneller dan rustig te volgen is.
 */
export function reel(A, c, path, speed, dem, { height = 850, real = false } = {}) {
  const parts = tempo(A, c, path, speed, real), dur = parts[parts.length - 1].f1, n = Math.max(2, Math.ceil(dur / STEP) + 1), F = () => new Float64Array(n);
  const X = F(), Y = F(), Z = F(), V = F(), fast = new Uint8Array(n), o = {};
  let j = 0;
  for (let k = 0; k < n; k++) {
    const f = Math.min(dur, k * STEP);
    while (j < parts.length - 1 && parts[j].f1 <= f) j++;
    const p = parts[j];
    path.at(p.t0 + (p.t1 - p.t0) * Math.min(1, (f - p.f0) / (p.f1 - p.f0 || 1)), o);
    X[k] = o.x; Y[k] = o.y; Z[k] = o.h; V[k] = o.v; fast[k] = p.fast && o.lift ? 1 : 0;
  }
  const R = { parts, dur, n, x: blur(X, 0.7), y: blur(Y, 0.7), z: blur(Z, 1.1), bearing: F(), zoom: F(), pitch: F() };
  // richting: van een sterk gladgestreken lijn, zodat bochtjes en gps-ruis de camera niet laten zwiepen
  const bx = blur(X, 2.4), by = blur(Y, 2.4), dir = F(), ahead = Math.round(0.9 / STEP);
  let last = NaN;
  for (let k = 0; k < n; k++) {
    const p = Math.max(0, k - 3), q = Math.min(n - 1, k + 3), dx = bx[q] - bx[p], dy = by[q] - by[p], sp = Math.hypot(dx, dy) / ((q - p) * STEP);
    if (sp > 1.2) { const a = Math.atan2(dx, dy) * 180 / Math.PI; last = last === last ? last + wrap(a - last) : a; } // stilstand: kijk waar je keek
    dir[k] = last;
  }
  let first = dir.findIndex(q => q === q);
  if (first < 0) { dir.fill(0); first = 0; }
  dir.fill(dir[first], 0, first);
  let a = dir[0], w = 0;
  const om = 1.7, top = 55; // veer zonder doorschieten, hooguit 55 graden per seconde
  for (let k = 0; k < n; k++) {
    R.bearing[k] = a;
    for (let h = 0; h < 4; h++) { const dt = STEP / 4; w += (om * om * (dir[Math.min(n - 1, k + ahead)] - a) - 2 * om * w) * dt; w = Math.max(-top, Math.min(top, w)); a += w * dt; }
  }
  const base = ZOOM[speed] ?? Math.max(13.2, Math.min(16.5, 16.5 - Math.log2(speed) / 2)); // een video kiest zijn eigen snelheid, dan ertussenin
  for (let k = 0; k < n; k++) R.zoom[k] = base - (speed <= 6 ? 0.35 * Math.min(1, V[k] / 22) : 0) - (fast[k] ? 0.5 : 0);
  R.zoom = blur(R.zoom, 1.4);
  const E = 5, m = Math.ceil(n / E) + 1, need = new Float64Array(m);
  for (let q = 0; q < m; q++) {
    const k = Math.min(n - 1, q * E);
    need[q] = dem ? climb(dem, R.x[k], R.y[k], R.z[k], R.bearing[k], R.zoom[k], height) : 0;
  }
  for (let k = 0; k < n; k++) {
    const q = Math.floor(k / E); let u = 0;
    for (let i = Math.max(0, q - 3); i <= Math.min(m - 1, q + 4); i++) u = Math.max(u, need[i]);
    R.pitch[k] = Math.max(28, Math.min(64, 81 - u));
  }
  R.pitch = blur(R.pitch, 1.3);
  return R;
}
/** Hoe steil (graden) loopt het terrein op tussen de stip en de camera erachter? Daarboven moet de camera hangen. */
export function climb(dem, x, y, z, bearing, zoom, height) {
  const D = 1.5 * height * 40075016 * 0.68 / (512 * 2 ** zoom), th = bearing * Math.PI / 180;
  let up = 0;
  for (let r = 0.04; r <= 1; r += 0.08) {
    const h = dem.at(toLon(x - Math.sin(th) * D * r), toLat(y - Math.cos(th) * D * r));
    if (h === h) up = Math.max(up, Math.atan2((h - z) * EXAG, D * r));
  }
  return up * 180 / Math.PI;
}
export const wrap = d => ((d + 540) % 360 + 360) % 360 - 180;
/** Vloeiend maken over s seconden film: drie keer een lopend gemiddelde is bijna een klokkromme. */
function blur(a, s) {
  const r = Math.max(1, Math.round(s / STEP * 0.9)), n = a.length;
  let p = Float64Array.from(a);
  for (let q = 0; q < 3; q++) {
    const o = new Float64Array(n), g = i => p[i < 0 ? 0 : i >= n ? n - 1 : i];
    let sum = 0; for (let i = -r; i <= r; i++) sum += g(i);
    for (let i = 0; i < n; i++) { o[i] = sum / (2 * r + 1); sum += g(i + r + 1) - g(i - r); }
    p = o;
  }
  return p;
}
/** Camera op filmtijd f. */
export function camera(R, f) {
  const q = Math.max(0, Math.min(R.n - 1.000001, f / STEP)), k = Math.floor(q), g = q - k, m = a => a[k] + (a[k + 1] - a[k]) * g;
  return { x: m(R.x), y: m(R.y), z: m(R.z), bearing: m(R.bearing), pitch: m(R.pitch), zoom: m(R.zoom) };
}

// ---------- cijfers ----------
/** Steilste stuk: de grootste daling over 100 m afstand (in procenten en graden). null als de afdaling korter is. */
export function steepest(A, s, over = 100) {
  const P = A.points, z = i => { // gemiddelde van 5 s, maar nooit over een gat heen
    let q = 0, c = 0;
    for (let j = Math.max(s.i0, i - 2); j <= Math.min(s.i1, i + 2); j++) if (Math.abs(P.t[j] - P.t[i]) < 2500 && P.alt[j] === P.alt[j]) { q += P.alt[j]; c++; }
    return q / c;
  };
  let best = null, a = s.i0;
  for (let i = s.i0 + 1; i <= s.i1; i++) {
    while (a < i - 1 && P.odo[i] - P.odo[a + 1] >= over) a++;
    const d = P.odo[i] - P.odo[a];
    if (d < over || d > over * 1.8) continue; // na een gat in het spoor is een hap te groot om iets te zeggen
    const g = (z(a) - z(i)) / d;
    if (g === g && (!best || g > best.g)) best = { g, i: (a + i) >> 1 };
  }
  return best && best.g > 0 ? { pct: best.g * 100, deg: Math.atan(best.g) * 180 / Math.PI, i: best.i, t: P.t[best.i] } : null;
}
export function facts(A, s) {
  const P = A.points;
  if (s.type === 'lift') return { type: 'lift', dur: s.dur, dz: s.up ? s.climb : -s.drop, dist: s.dist, avg: s.dist / Math.max(1, s.dur) };
  return { type: 'run', top: s.top, topT: P.t[s.topI], avg: s.avg, drop: s.drop, dur: s.dur, stops: s.stops, dist: s.dist, steep: steepest(A, s) };
}

// ---------- race ----------
/** Korte lijst van een dag om eerdere ritten op dezelfde piste te vinden zonder elke dag opnieuw uit te rekenen. */
export const runIndex = A => A.segments.map((s, i) => [s, i]).filter(([s]) => s.type === 'run' && s.main && !s.main.key.includes('|?'))
  .map(([s, i]) => ({ i, no: s.no, key: s.main.key, t0: s.t0, dur: Math.round(s.dur), top: +s.top.toFixed(2), dist: Math.round(s.dist), drop: Math.round(s.drop), line: coarse(A.points, s) }));
/** Grove lijn (elke 120 m een punt) om vooraf te zien of twee ritten echt over hetzelfde stuk gaan. */
function coarse(P, s) { const o = []; let d = -1e9; for (let i = s.i0; i <= s.i1; i++) if (P.odo[i] - d >= 120 && P.v[i] > 1.5) { o.push(Math.round(P.x[i]), Math.round(P.y[i])); d = P.odo[i]; } return o; }
function shared(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length - 2; j += 2) {
    const dx = b[j + 2] - b[j], dy = b[j + 3] - b[j + 1], f = Math.max(0, Math.min(1, ((a[i] - b[j]) * dx + (a[i + 1] - b[j + 1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(a[i] - b[j] - dx * f, a[i + 1] - b[j + 1] - dy * f) < 60) { n++; break; }
  }
  return n / (a.length / 2);
}
/** Welke ritten passen bij deze? Zelfde piste, ongeveer even lang, niet deze rit zelf. Snelste eerst. */
export const rivals = (me, list) => list.filter(r => r.key === me.key && r.t0 !== me.t0 && r.dist > me.dist * 0.5 && r.dist < me.dist * 2 && shared(me.line, r.line) > 0.6).sort((a, b) => a.dur - b.dur);

/**
 * Koppelt twee afdalingen op dezelfde piste. Beide klokken starten op de eerste plek die ze delen en stoppen op de laatste.
 * a, b: { A, s }. Geeft null als ze te weinig samen op gaan, anders { a0, a1, b0, b1, len, ta, tb, twin(t), gap(t) }:
 * twin(t) = waar de ander dan was (spoortijd van b), gap(t) = seconden dat jij op die plek voor ligt (min = achter).
 */
const still = (p, k0, k1) => { let n = 0; for (let k = Math.ceil(k0); k <= k1; k++) if (p.v[k] < 0.8 && !p.gap[k]) n++; return n; };
export function race(a, b, NEAR = 60) {
  const pa = new Path(a.A, a.s.t0, a.s.t1), pb = new Path(b.A, b.s.t0, b.s.t1), M = new Float64Array(pa.n).fill(NaN);
  const go = p => { let k = 0; while (k < p.n - 2 && p.v[k] < 1.5) k++; return k; };
  const to = (i, j) => { // plek van a geprojecteerd op stuk j..j+1 van b
    const dx = pb.x[j + 1] - pb.x[j], dy = pb.y[j + 1] - pb.y[j], L = dx * dx + dy * dy, f = L > 1e-6 ? Math.max(0, Math.min(1, ((pa.x[i] - pb.x[j]) * dx + (pa.y[i] - pb.y[j]) * dy) / L)) : 0;
    return [Math.hypot(pa.x[i] - pb.x[j] - dx * f, pa.y[i] - pb.y[j] - dy * f), j + f];
  };
  // Start en einde moeten echt gemeten zijn, en echt op dezelfde plek: niet in een gps-gat, en niet voor het begin of voorbij het einde van de andere rit
  const g0 = go(pb), sure = (i, q) => !pa.gap[i] && !pb.gap[Math.floor(q[1])] && !pb.gap[Math.min(pb.n - 1, Math.floor(q[1]) + 1)] && (q[0] <= 25 || q[1] > g0 + 0.5 && q[1] < pb.n - 1.5);
  let cur = NaN, i0 = -1, i1 = -1, end = -1, hit = 0, all = 0;
  for (let i = go(pa); i < pa.n; i++) {
    let best = [Infinity, 0], low = Infinity;
    if (cur !== cur) { for (let j = go(pb); j < pb.n - 1; j++) { const q = to(i, j); if (q[0] < best[0]) best = q; } }
    else for (let j = Math.floor(cur), way = 160 + 1.5 * (pa.odo[i] - pa.odo[i1]); j < pb.n - 1 && pb.odo[j] - pb.odo[Math.floor(cur)] < way; j++) { // alleen vooruit, en liever niet ver: pisten slingeren langs zichzelf
      const q = to(i, j), far = Math.max(0, pb.odo[j] - pb.odo[Math.floor(cur)] - 30 - (pa.odo[i] - pa.odo[i1])), cost = q[0] + far * 0.4;
      if (q[1] >= cur - 3 && cost < low) { low = cost; best = [q[0], Math.max(cur, q[1])]; } // stilstaan geeft kleine stapjes terug
    }
    if (pa.gap[i] || cur === cur && pb.gap[Math.floor(cur)]) { if (best[0] > NEAR) continue; } // rechtgetrokken gat: ligt logisch naast de piste
    else if (cur === cur && pa.v[i] > 1.5) all++;
    if (best[0] > NEAR || cur !== cur && !sure(i, best)) continue;
    if (cur !== cur) i0 = i; else if (!pa.gap[i] && !pb.gap[Math.floor(cur)] && pa.v[i] > 1.5) hit++;
    cur = best[1]; M[i] = cur; i1 = i; if (sure(i, best)) end = i;
  }
  i1 = end;
  if (i0 < 0 || i1 - i0 < 10) return null;
  // eerlijk klokken: start = het laatste moment op de startplek, einde = het eerste moment op de eindplek
  const spot = (p, k, m) => Math.abs(p.odo[m] - p.odo[k]) <= 3 || Math.hypot(p.x[m] - p.x[k], p.y[m] - p.y[k]) < 3;
  const leave = (p, k) => { const o = k; while (k < p.n - 2 && spot(p, o, k + 1)) k++; return k; }, reach = (p, k) => { const o = k; while (k > 0 && spot(p, o, k - 1)) k--; return k; };
  const len = pa.odo[i1] - pa.odo[i0];
  if (len < 250 || len < 0.5 * a.s.dist || hit < 0.65 * all) return null;
  for (let i = i0 + 1; i < i1; i++) if (M[i] !== M[i]) { let e = i; while (M[e] !== M[e]) e++; for (let k = i; k < e; k++) M[k] = M[i - 1] + (M[e] - M[i - 1]) * (k - i + 1) / (e - i + 1); }
  const e1 = Math.max(i0 + 1, reach(pa, i1)), s0 = Math.min(e1 - 1, leave(pa, i0)), j1 = Math.min(M[i1], reach(pb, Math.ceil(M[i1]))), j0 = Math.min(j1 - 1, Math.max(M[s0], leave(pb, Math.floor(M[s0]))));
  // stond je toen op deze plek stil, dan is er geen verschil zolang jouw tijd tussen aankomst en vertrek van toen valt
  const lo = new Float64Array(pa.n), hi = new Float64Array(pa.n);
  for (let i = s0; i <= e1; i++) { const m = Math.max(j0, Math.min(j1, M[i])), k = Math.round(m); lo[i] = Math.max(j0, Math.min(m, reach(pb, k))); hi[i] = Math.min(j1, Math.max(m, leave(pb, k))); }
  hi[s0] = lo[s0] = j0; hi[e1] = lo[e1] = j1;
  const a0 = pa.a + s0 * 1000, a1 = pa.a + e1 * 1000, b0 = pb.a + j0 * 1000, b1 = pb.a + j1 * 1000;
  return {
    a0, a1, b0, b1, len, ta: (a1 - a0) / 1000, tb: (b1 - b0) / 1000, sa: still(pa, s0, e1), sb: still(pb, j0, j1),
    /** Is dit punt bij jou of toen niet gemeten? Dan is het verschil een gok en tonen we het niet. */
    blind: t => { const i = Math.max(s0, Math.min(e1, Math.round((t - pa.a) / 1000))); return !!(pa.gap[i] || pb.gap[Math.round(lo[i])] || pb.gap[Math.round(hi[i])]); },
    twin: t => Math.max(b.s.t0, Math.min(b1, b0 + (t - a0))),
    /** Verschil in s op de plek waar jij nu bent: hoe laat was je daar toen, hoe laat nu, beide vanaf de start. Plus = nu sneller. */
    gap: t => {
      const q = Math.max(s0, Math.min(e1, (t - pa.a) / 1000)), k = Math.min(e1 - 1, Math.floor(q)), f = q - k, e = j0 + q - s0, l = lo[k] + (lo[k + 1] - lo[k]) * f, h = hi[k] + (hi[k + 1] - hi[k]) * f;
      return e < l ? l - e : e > h ? h - e : 0;
    },
  };
}

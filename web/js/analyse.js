// Van een ruw gps-spoor naar liften, afdalingen en pauzes. Zonder DOM, dus ook in node te testen.
//
// Volgorde: 1 inlezen, 2 ruis eruit, 3 liften langs de kabel zoeken, 4 de rest opdelen in afdaling en stil,
// 5 hoogte ijken, 6 pistenamen, 7 cijfers.
import { toX, toY, SegIndex, inRing, median } from './geo.js';
import { runLabel, runName, liftLabel, diffOf } from './names.js';

export const VERSION = 1;
const LIFT_R = 45;       // m, zo ver mag een punt van de kabel liggen
const RUN_R = 45;        // m, zo ver mag een punt van een piste liggen
const STILL_SPLIT = 180; // s, zo lange stop knipt een afdaling in tweeën
const MIN_DROP = 40;     // m, minder is geen afdaling

export function parseCsv(text) {
  const rows = [];
  let i = 0;
  const L = text.length;
  while (i < L) {
    let e = text.indexOf('\n', i);
    if (e < 0) e = L;
    const f = text.slice(i, e).split(',');
    i = e + 1;
    if (f.length < 3) continue;
    const t = +f[0], la = +f[1], lo = +f[2];
    if (!(t > 1e11) || !f[1] || !f[2] || !(Math.abs(la) <= 90) || !(Math.abs(lo) <= 180)) continue;
    rows.push([t, la, lo, num(f[3]), num(f[4]), num(f[5]), num(f[6]), num(f[7])]);
  }
  return rows;
}
const num = s => (s === undefined || s.trim() === '' ? NaN : +s);

/** Rasters van liften en pisten; één keer maken en hergebruiken. */
export function buildIndex(runs, lifts) {
  const li = new SegIndex(), ri = new SegIndex(), polys = [];
  const L = [], R = [];
  const put = (ix, id, co) => {
    let s = 0;
    for (let i = 1; i < co.length; i++) {
      const x1 = toX(co[i - 1][0]), y1 = toY(co[i - 1][1]), x2 = toX(co[i][0]), y2 = toY(co[i][1]);
      ix.add(id, x1, y1, x2, y2, s);
      s += Math.hypot(x2 - x1, y2 - y1);
    }
    return s;
  };
  for (const f of lifts) {
    let co = f.geometry.coordinates;
    if (co[0].length > 2 && co[0][2] > co[co.length - 1][2]) co = co.slice().reverse(); // altijd van dal naar berg
    const id = L.length, p = f.properties;
    L.push({ p, len: 0, v: p.dur ? p.len / p.dur : 0 });
    L[id].len = put(li, id, co);
  }
  for (const f of runs) {
    const p = f.properties, id = R.length;
    if (f.geometry.type === 'Polygon') {
      const ring = f.geometry.coordinates[0].map(c => [toX(c[0]), toY(c[1])]);
      let b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const c of ring) b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])];
      R.push({ p, key: runKey(p) });
      polys.push({ id, ring, b });
    } else {
      let co = f.geometry.coordinates;
      if (co[0].length > 2 && co[0][2] < co[co.length - 1][2]) co = co.slice().reverse(); // altijd omlaag
      R.push({ p, key: runKey(p) });
      put(ri, id, co);
    }
  }
  return { li, ri, polys, L, R };
}
/** Alle kaartstukken van de pisten (of de lift) van een stuk uit de tijdlijn. */
export const idsOf = (s, runs) => { if (s?.type !== 'run') return s?.type === 'lift' && s.id ? [s.id] : []; const k = new Set(s.pistes.map(e => (e.key.includes('|?') ? e.id : e.key + e.diff))); return runs.filter(f => k.has(f.properties.id) || k.has(runKey(f.properties) + diffOf(f.properties))).map(f => f.properties.id); }; // zonder naam of nummer: alleen dat stuk zelf
function runKey(p) {
  const { r, n } = runName(p);
  return r ? `${p.a}|${r}` : n ? `${p.a}|${n}` : `${p.a}|?${diffOf(p)}`;
}

/**
 * rows: uit parseCsv. ix: uit buildIndex. dem: { at(lon, lat) } of null.
 * Geeft { points, segments, stats }.
 */
export function analyse(rows, ix, dem) {
  const P = clean(rows);
  const n = P.n;
  if (n < 2) return { points: P, segments: [], stats: emptyStats() };
  P.dem = new Float64Array(n).fill(NaN);
  if (dem) for (let i = 0; i < n; i++) P.dem[i] = dem.at(P.lon[i], P.lat[i]);
  calibrate(P, null);
  let rides = findLifts(P, ix);
  rides = rides.concat(unknownLifts(P, rides)).sort((a, b) => a.i0 - b.i0);
  calibrate(P, rides);
  const segments = split(P, rides);
  for (const s of segments) if (s.type === 'run') nameRun(P, s, ix);
  return { points: P, segments, stats: figures(P, segments) };
}

const emptyStats = () => ({ runs: 0, lifts: 0, dist: 0, drop: 0, climb: 0, top: 0, topT: null, tSki: 0, tLift: 0, tStill: 0, maxAlt: null, minAlt: null, t0: null, t1: null, gap: 0, source: 'gps' });

// ---------- 2. ruis eruit ----------
function clean(rows) {
  rows = rows.slice().sort((a, b) => a[0] - b[0]);
  const keep = [];
  const recent = [];
  let last = null, bad = 0, gap = 0, prevT = null;
  for (const r of rows) {
    if (prevT !== null) { if (r[0] <= prevT) continue; gap = Math.max(gap, (r[0] - prevT) / 1000); }
    prevT = r[0];
    if (r[6] > 80) continue;
    if (last) {
      const dt = (r[0] - last[0]) / 1000;
      const d = Math.hypot(toX(r[2]) - toX(last[2]), toY(r[1]) - toY(last[1]));
      // sprong die op ski's niet kan, gezien de snelheid van zonet; na 5 sprongen op rij is de nieuwe plek echt
      const v0 = median(recent), lim = dt < 4 && recent.length > 2 ? Math.min(42, v0 + 8 * dt) : 42;
      if (d > lim * dt + 12 + Math.min(r[6] || 0, 25) * 0.6 && bad < 5) { bad++; continue; }
      if (recent.push(d / dt) > 5) recent.shift();
    }
    bad = 0;
    last = r;
    keep.push(r);
  }
  // losse uitschieters: ver van zowel vorige als volgende, terwijl die dicht bij elkaar liggen
  const k2 = keep.filter((r, i) => {
    if (!i || i === keep.length - 1) return true;
    const a = keep[i - 1], b = keep[i + 1];
    if (b[0] - a[0] > 6000) return true;
    const d1 = hyp(a, r), d2 = hyp(r, b), d3 = hyp(a, b);
    return !(d1 + d2 > d3 * 2.5 + 40);
  });
  const n = k2.length, F = () => new Float64Array(n);
  const P = { n, t: F(), lat: F(), lon: F(), x: F(), y: F(), gps: F(), baro: F(), dop: F(), acc: F(), v: F(), alt: F(), gap, raw: rows.length };
  k2.forEach((r, i) => {
    P.t[i] = r[0]; P.lat[i] = r[1]; P.lon[i] = r[2]; P.x[i] = toX(r[2]); P.y[i] = toY(r[1]);
    P.gps[i] = r[3]; P.baro[i] = r[4]; P.dop[i] = r[5]; P.acc[i] = r[6] === r[6] ? r[6] : 10;
  });
  // positie licht gladstrijken (gewogen, 5 s) en snelheid uit positie als de gps geen snelheid geeft
  const sx = F(), sy = F();
  for (let i = 0; i < n; i++) {
    let w = 0, a = 0, b = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) {
      const dt = Math.abs(P.t[j] - P.t[i]) / 1000;
      if (dt > 3) continue;
      const q = (3 - dt) / (4 + P.acc[j]);
      w += q; a += q * P.x[j]; b += q * P.y[j];
    }
    sx[i] = a / w; sy[i] = b / w;
  }
  P.x = sx; P.y = sy;
  P.cv = F(); // idem, maar recht van begin naar eind: minder ruis
  P.pv = F(); // snelheid uit de positie over ca. 4 s
  for (let i = 0; i < n; i++) {
    let a = i, b = i;
    while (a > 0 && P.t[i] - P.t[a] < 2000) a--;
    while (b < n - 1 && P.t[b] - P.t[i] < 2000) b++;
    const dt = (P.t[b] - P.t[a]) / 1000;
    let v = dt > 0 ? Math.hypot(P.x[b] - P.x[a], P.y[b] - P.y[a]) / dt : 0;
    P.cv[i] = v;
    if (v > 4) { // op snelheid telt de weg door de bocht; bij stilstand zou dat alleen ruis optellen
      let s = 0;
      for (let j = a + 1; j <= b; j++) s += Math.hypot(P.x[j] - P.x[j - 1], P.y[j] - P.y[j - 1]);
      v = s / dt;
    }
    P.pv[i] = v;
  }
  P.hasV = P.dop.reduce((s, q) => s + (q === q), 0) > n / 2;
  const w5 = new Float64Array(5);
  for (let i = 0; i < n; i++) { // wijkt hij ver af van de middelste van 5, dan is het een piek
    let m = 0;
    for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < n && Math.abs(P.t[j] - P.t[i]) < 6000) w5[m++] = P.dop[j] === P.dop[j] ? P.dop[j] : P.pv[j];
    const s = w5.slice(0, m).sort();
    const med = m % 2 ? s[m >> 1] : (s[m / 2 - 1] + s[m / 2]) / 2;
    P.v[i] = P.hasV && Math.abs(P.dop[i] - med) < 3.5 ? P.dop[i] : med;
  }
  return P;
}
const hyp = (a, b) => Math.hypot(toX(a[2]) - toX(b[2]), toY(a[1]) - toY(b[1]));

// ---------- 5. hoogte ----------
/**
 * Op de sneeuw is het hoogtemodel op de gps-plek de beste hoogte. In een lift hang je erboven: daar gps (of barometer).
 * gps: één vast verschil voor het hele spoor (WGS84 ligt hier ca. 50 m boven zeeniveau).
 * barometer: loopt langzaam weg met het weer, dus een glijdend verschil met het hoogtemodel over ca. 10 minuten.
 */
function calibrate(P, rides) {
  const { n, t, gps, baro, dem, alt } = P;
  const inLift = new Uint8Array(n);
  if (rides) for (const r of rides) inLift.fill(1, r.i0, r.i1 + 1);
  const d = [];
  for (let i = 0; i < n; i++) if (!inLift[i] && P.acc[i] < 25) { const q = gps[i] - dem[i]; if (q === q) d.push(q); }
  P.geoid = d.length > 20 ? median(d) : 50;
  let hasBaro = 0;
  for (let i = 0; i < n; i++) if (baro[i] === baro[i]) hasBaro++;
  P.source = hasBaro > n * 0.8 ? 'barometer' : dem.some(q => q === q) ? 'hoogtemodel' : 'gps';
  if (P.source === 'barometer') {
    const step = 60000, ks = [], ko = [];
    let i = 0;
    for (let T = t[0]; T <= t[n - 1]; T += step) {
      while (i < n && t[i] < T - 300000) i++;
      const w = [];
      for (let j = i; j < n && t[j] < T + 300000; j += 3) if (!inLift[j]) { const q = baro[j] - dem[j]; if (q === q) w.push(q); }
      if (w.length > 15) { ks.push(T); ko.push(median(w)); }
    }
    if (ks.length) {
      let k = 0;
      for (let j = 0; j < n; j++) {
        while (k < ks.length - 2 && ks[k + 1] < t[j]) k++;
        const a = ks[k], b = ks[Math.min(k + 1, ks.length - 1)];
        const f = b > a ? Math.max(0, Math.min(1, (t[j] - a) / (b - a))) : 0;
        alt[j] = baro[j] - (ko[k] * (1 - f) + ko[Math.min(k + 1, ks.length - 1)] * f);
        if (alt[j] !== alt[j]) alt[j] = dem[j];
      }
      smooth(P, alt, 2000);
      return;
    }
    P.source = 'hoogtemodel';
  }
  for (let i = 0; i < n; i++) {
    const g = gps[i] - P.geoid;
    alt[i] = inLift[i] ? (g === g ? g : dem[i]) : (dem[i] === dem[i] ? dem[i] : g);
  }
  if (rides) for (const r of rides) { // in de lift: gps is ruw, dus flink gladstrijken en aan de stations vastmaken
    smooth(P, alt, 12000, r.i0, r.i1);
    const a = dem[r.i0] - alt[r.i0], b = dem[r.i1] - alt[r.i1], T = t[r.i1] - t[r.i0] || 1;
    if (a === a && b === b) for (let i = r.i0; i <= r.i1; i++) alt[i] += a + (b - a) * (t[i] - t[r.i0]) / T;
  }
  smooth(P, alt, 3000);
}
function smooth(P, a, ms, i0 = 0, i1 = P.n - 1) {
  const o = a.slice(i0, i1 + 1), t = P.t;
  let j0 = i0, j1 = i0, s = 0, c = 0;
  const add = (j, q) => { const v = o[j - i0]; if (v === v) { s += q * v; c += q; } };
  for (let i = i0; i <= i1; i++) {
    while (j1 <= i1 && t[j1] <= t[i] + ms) add(j1++, 1);
    while (t[j0] < t[i] - ms) add(j0++, -1);
    if (c > 0 && a[i] === a[i]) a[i] = s / c;
  }
}

// ---------- 3. liften ----------
function findLifts(P, ix) {
  const { n, t, x, y } = P, open = new Map(), cand = [];
  const close = (id, r) => { open.delete(id); evalRide(P, ix, id, r, cand); };
  for (let i = 0; i < n; i++) {
    ix.li.near(x[i], y[i], Math.min(60, LIFT_R + Math.max(0, P.acc[i] - 10) * 0.5), (id, d, s) => {
      for (const dir of [1, -1]) {
        const k = id * 2 + (dir > 0 ? 0 : 1), q = dir > 0 ? s : ix.L[id].len - s;
        const r = open.get(k);
        if (r) {
          const dt = (t[i] - r.t) / 1000;
          // terug langs de kabel, of te snel vooruit: dit is niet (meer) deze rit
          if (q < r.max - 45 || q - r.s > 14 * dt + 60 || dt > 1500) {
            if (++r.off < 4 && dt < 1500) continue; // een losse misser breekt de rit niet af
            close(k, r);
          } else {
            r.off = 0;
            r.idx.push(i); r.pos.push(q); r.dd.push(d); r.s = q; r.t = t[i];
            if (q > r.max) r.max = q;
            continue;
          }
        }
        open.set(k, { idx: [i], pos: [q], dd: [d], s: q, max: q, t: t[i], off: 0 });
      }
    });
    if (i % 600 === 0) for (const [k, r] of open) if (t[i] - r.t > 1500e3) close(k, r);
  }
  for (const [k, r] of [...open]) close(k, r);
  // beste ritten eerst, daarna alleen wat er niet mee overlapt
  cand.sort((a, b) => b.score - a.score);
  const got = [];
  for (const c of cand) if (!got.some(g => c.i0 < g.i1 && c.i1 > g.i0)) got.push(c);
  return got.sort((a, b) => a.i0 - b.i0);
}

function evalRide(P, ix, k, r, cand) {
  const id = k >> 1, up = !(k & 1), lift = ix.L[id], { pos, idx, dd } = r;
  let m = pos.length;
  if (m < 4) return;
  // begin: het laatste punt vóór de echte beweging (de rij bij het dalstation is geen lift)
  let min = Infinity;
  for (const q of pos) if (q < min) min = q;
  let a = 0, b = m - 1;
  for (let i = 0; i < m; i++) { if (pos[i] <= min + 18) a = i; else if (pos[i] > min + 60) break; }
  // eind: het eerste punt bij de hoogste plek (even blijven staan bij de berg is geen lift)
  for (let i = m - 1; i > a; i--) { if (pos[i] >= r.max - 14) b = i; else if (pos[i] < r.max - 60) break; }
  m = b - a + 1;
  if (m < 4) return;
  const prog = pos[b] - pos[a], i0 = idx[a], i1 = idx[b], T = (P.t[i1] - P.t[i0]) / 1000;
  const part = prog / lift.len;
  if (prog < 25 || part < 0.35 && prog < 500 || part < 0.6 && lift.len < 400) return;
  // tijd dat hij echt beweegt, voor de rijsnelheid (lift kan stilvallen)
  let moving = 0, sum = 0, near = 0, back = 0;
  const ds = [];
  for (let i = a; i <= b; i++) {
    sum += dd[i]; ds.push(dd[i]);
    if (i > a) {
      const dt = (P.t[idx[i]] - P.t[idx[i - 1]]) / 1000;
      if (P.v[idx[i]] > 0.7 || dt > 5) moving += dt;
      if (pos[i] < pos[i - 1]) back += pos[i - 1] - pos[i];
    }
  }
  near = m / (i1 - i0 + 1); // welk deel van de punten in die tijd bij de kabel lag
  const mean = sum / m, v = prog / Math.max(1, moving);
  const drag = ['t-bar', 'platter', 'j-bar', 'drag_lift', 'rope_tow', 'magic_carpet'].includes(lift.p.t);
  const vmax = lift.p.t === 'cable_car' ? 14 : drag ? 6 : 9;
  if (near < 0.75 || v < 0.3 || v > vmax || T < 15) return;
  if (back > prog * 0.35 + 30) return;
  if (!up) { // omlaag in de lift: alleen gesloten bakken, strak langs de kabel en met vaste snelheid
    ds.sort((p, q) => p - q);
    let s1 = 0, s2 = 0, c = 0;
    for (let i = a; i <= b; i++) { const q = P.v[idx[i]]; if (q > 1) { s1 += q; s2 += q * q; c++; } }
    const cv = c ? Math.sqrt(Math.max(0, s2 / c - (s1 / c) ** 2)) / (s1 / c) : 1;
    if (!['gondola', 'cable_car', 'mixed_lift'].includes(lift.p.t) || part < 0.8 || mean > 16 || ds[Math.floor(m * 0.9)] > 28 || cv > 0.3) return;
  }
  // parallelle liften uit elkaar houden: afstand tot de kabel en de bekende rijsnelheid
  const pace = lift.v && moving > 30 ? Math.min(1, Math.abs(Math.log(v / lift.v))) : 0.3;
  cand.push({
    type: 'lift', i0, i1, id: lift.p.id, p: lift.p, up, name: liftLabel(lift.p), kind: lift.p.t, part, off: mean,
    score: prog * Math.min(1, near) - mean * 14 - pace * 180 + (up ? 0 : -150),
  });
}

/** Omhoog zonder bekende kabel (nieuwe lift, pendelbus): toch als lift tellen. */
function unknownLifts(P, rides) {
  const out = [], { n, t, alt } = P;
  let i = 0;
  const spans = [];
  for (const r of rides) { if (r.i0 - i > 30) spans.push([i, r.i0]); i = r.i1; }
  if (n - i > 30) spans.push([i, n - 1]);
  for (const [a, b] of spans) {
    let lo = a;
    for (let j = a; j <= b; j++) {
      if (alt[j] < alt[lo]) lo = j;
      if (alt[j] - alt[lo] > 45) {
        let hi = j;
        for (let q = j; q <= b && alt[q] > alt[hi] - 12; q++) if (alt[q] > alt[hi]) hi = q;
        const T = (t[hi] - t[lo]) / 1000, rate = (alt[hi] - alt[lo]) / T;
        if (rate > 0.35 && T > 40 && hi - lo > T * 0.5) out.push({ type: 'lift', i0: lo, i1: hi, id: null, p: null, up: true, name: 'Onbekende lift', kind: null, part: 1, off: 0 });
        lo = j = hi;
      }
    }
  }
  return out;
}

// ---------- 4. opdelen ----------
function split(P, rides) {
  const out = [];
  let i = 0;
  for (const r of rides) {
    if (r.i0 > i) between(P, i, r.i0, out);
    out.push(r);
    i = r.i1;
  }
  if (P.n - 1 > i) between(P, i, P.n - 1, out);
  // twee keer stil achter elkaar is één keer stil
  const res = [];
  for (const s of out) {
    const l = res[res.length - 1];
    if (l && l.type === 'still' && s.type === 'still') l.i1 = s.i1; else res.push(s);
  }
  let run = 0;
  for (const s of res) {
    s.t0 = P.t[s.i0]; s.t1 = P.t[s.i1];
    if (s.type === 'run') s.no = ++run;
  }
  return res;
}
function between(P, a, b, out) {
  const { t, x, y } = P;
  // stil: binnen 15 s minder dan 9 m verplaatst en de gps meldt geen snelheid
  const still = new Uint8Array(b - a + 1), lim = P.hasV ? 1.2 : 2;
  let j = a;
  for (let i = a; i <= b; i++) {
    while (t[i] - t[j] > 15000) j++;
    const slow = Math.hypot(x[i] - x[j], y[i] - y[j]) < 9 && P.v[i] < lim;
    if (slow || t[i] - t[Math.max(a, i - 1)] > 60000) still[i - a] = 1;
  }
  for (let i = a, k = a; i <= b; i++) { // het venster kijkt terug: de eerste 15 s van een stop horen er ook bij
    if (still[i - a]) { k = Math.max(k, a); for (let q = i; q > a && t[i] - t[q] < 14000 && P.v[q] < lim; q--) still[q - a] = 1; }
  }
  const parts = [];
  for (let i = a, from = a; i <= b;) {
    let e = i;
    while (e < b && still[e + 1 - a] === still[i - a]) e++;
    const s = !!still[i - a], hole = e < b && t[e + 1] - t[e] > 4000; // een gat in het spoor hoort bij het bewegen, niet bij de stop
    const to = Math.min(b, s && hole ? e : e + 1);
    parts.push({ i0: from, i1: to, s });
    from = to;
    i = e + 1;
  }
  // even bewegen tijdens een pauze (schuifelen, gps-drift) breekt de pauze niet
  const long = [];
  for (const p of parts) {
    const T = (t[p.i1] - t[p.i0]) / 1000, L = long[long.length - 1];
    const moved = Math.hypot(x[p.i1] - x[p.i0], y[p.i1] - y[p.i0]);
    if (!p.s && T < 40 && moved < 45 && L && L.s) { L.i1 = p.i1; L.hop = 1; continue; }
    if (p.s && L && L.s) { L.i1 = p.i1; continue; }
    long.push({ ...p });
  }
  const cuts = [];
  let cur = null;
  const flush = () => { if (cur) { cuts.push(cur); cur = null; } };
  for (const p of long) {
    const T = (t[p.i1] - t[p.i0]) / 1000;
    if (p.s && T >= STILL_SPLIT) { flush(); cuts.push({ type: 'still', i0: p.i0, i1: p.i1 }); } else if (cur) cur.i1 = p.i1;
    else cur = { type: 'run', i0: p.i0, i1: p.i1 };
  }
  flush();
  for (const c of cuts) {
    if (c.type === 'run') {
      // stilstaan aan het begin en eind (binding vast, rij bij de lift) hoort niet bij de afdaling
      let i0 = c.i0, i1 = c.i1;
      const L = long.filter(p => p.i0 >= c.i0 && p.i1 <= c.i1);
      const crawl = p => t[p.i1] - t[p.i0] < 90000 && Math.hypot(x[p.i1] - x[p.i0], y[p.i1] - y[p.i0]) < 90 && Math.abs(P.alt[p.i1] - P.alt[p.i0]) < 9;
      const stop = p => p.s && t[p.i1] - t[p.i0] > 9000;
      while (L.length > 1 && (stop(L[0]) || !L[0].s && crawl(L[0]) && stop(L[1]))) i0 = L.shift().i1;
      while (L.length > 1 && (stop(L[L.length - 1]) || !L[L.length - 1].s && crawl(L[L.length - 1]) && stop(L[L.length - 2]))) i1 = L.pop().i0;
      if (i1 - i0 > 5 && P.alt[i0] - P.alt[i1] >= MIN_DROP) {
        if (i0 > c.i0) out.push({ type: 'still', i0: c.i0, i1: i0 });
        out.push({ type: 'run', i0, i1 });
        if (i1 < c.i1) out.push({ type: 'still', i0: i1, i1: c.i1 });
        continue;
      }
    }
    out.push({ type: 'still', i0: c.i0, i1: c.i1 });
  }
}

// ---------- 6. pistenaam ----------
function nameRun(P, s, ix) {
  const { x, y } = P, tot = new Map(), order = [];
  let cur = null, hold = 0, next = null;
  for (let i = s.i0; i <= s.i1; i++) {
    const a = Math.max(s.i0, i - 3), b = Math.min(s.i1, i + 3), hx = x[b] - x[a], hy = y[b] - y[a], h = Math.hypot(hx, hy);
    let best = null, bs = Infinity, own = Infinity;
    ix.ri.near(x[i], y[i], RUN_R, (id, d, _s, g) => {
      const R = ix.R[id];
      let c = d;
      if (h > 6) { const q = (hx * g.dx + hy * g.dy) / h; if (q < -0.3) c += 40; else c += (1 - q) * 6; } // tegen de richting in is onlogisch
      if (R.key.includes('|?')) c += 8; // liever een piste met een naam
      if (R.key === cur && c < own) own = c;
      if (c < bs) { bs = c; best = R; }
    });
    if (!best) for (const q of ix.polys) {
      if (x[i] > q.b[0] && x[i] < q.b[2] && y[i] > q.b[1] && y[i] < q.b[3] && inRing(x[i], y[i], q.ring)) {
        const R = ix.R[q.id];
        if (!best || best.key.includes('|?')) best = R;
      }
    }
    const key = best ? best.key : null;
    // niet wisselen voor een paar tellen: kruisingen en pisten naast elkaar
    if (key !== cur) {
      if (own < bs + 12) hold = 0;
      else if (key === next) { if (++hold > 6 || cur === null) { cur = key; hold = 0; } } else { next = key; hold = 1; if (cur === null) cur = key; }
    } else hold = 0;
    if (i > s.i0 && cur) {
      const d = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
      let e = tot.get(cur);
      if (!e) { e = { key: cur, d: 0, ps: new Map() }; tot.set(cur, e); order.push(e); }
      e.d += d;
      if (best && best.key === cur) e.ps.set(best, (e.ps.get(best) || 0) + d);
    }
  }
  const all = order.reduce((q, e) => q + e.d, 0);
  const list = order.filter(e => e.ps.size && e.d > Math.max(90, all * 0.09)).map(e => {
    const p = [...e.ps].sort((a, b) => (b[0].p.n ? 1.5 : 1) * b[1] - (a[0].p.n ? 1.5 : 1) * a[1])[0][0].p;
    return { key: e.key, d: Math.round(e.d), label: runLabel(p), r: runName(p).r, diff: diffOf(p), id: p.id, a: p.a };
  });
  s.pistes = list;
  const known = list.filter(e => !e.key.includes('|?'));
  const main = (known.length ? known : list).slice().sort((a, b) => b.d - a.d)[0];
  s.name = main ? main.label : 'Buiten de piste';
  s.main = main || null;
}

// ---------- 7. cijfers ----------
/** Daling en stijging met 3 m speling, zodat ruis niet optelt. */
function updown(alt, a, b) {
  let ref = alt[a], up = 0, down = 0;
  for (let i = a + 1; i <= b; i++) {
    const d = alt[i] - ref;
    if (d > 3) { up += d; ref = alt[i]; } else if (d < -3) { down -= d; ref = alt[i]; }
  }
  const e = alt[b] - ref;
  if (e < 0) down -= e; else up += e;
  return { up, down };
}
/** Topsnelheid: de hoogste snelheid die 3 s lang gehaald is en die ook bij de afgelegde weg past. */
function topSpeed(P, a, b) {
  let top = 0, at = a;
  for (let i = a + 1; i < b; i++) {
    if (P.acc[i] > 25 || P.t[i + 1] - P.t[i - 1] > 4500) continue;
    const v = P.hasV ? (P.v[i - 1] + 2 * P.v[i] + P.v[i + 1]) / 4 : (P.cv[i - 1] + P.cv[i] + P.cv[i + 1]) / 3;
    // past het niet bij de afgelegde weg vlak ervoor of erna, dan is het een gps-piek
    if (P.hasV && v > Math.max(P.pv[Math.max(a, i - 2)], P.pv[i], P.pv[Math.min(b, i + 2)]) * 1.2 + 3) continue;
    if (v <= top || v > 45) continue;
    let lo = 0, c = 0; // een echte topsnelheid bouwt op en af; een piek staat alleen
    for (let j = Math.max(a, i - 4); j <= Math.min(b, i + 4); j++) if (Math.abs(P.t[j] - P.t[i]) < 4500) { c++; if (P.v[j] < v * 0.6) lo++; }
    if (lo > c * 0.5) continue;
    top = v; at = i;
  }
  return { top, at };
}
function figures(P, segs) {
  const { t, v, alt, x, y } = P, S = emptyStats();
  P.odo = new Float64Array(P.n);
  let lo = Infinity, hi = -Infinity;
  for (const s of segs) {
    s.dur = (s.t1 - s.t0) / 1000;
    s.a0 = alt[s.i0]; s.a1 = alt[s.i1];
    let d = 0, still = 0;
    for (let i = s.i0 + 1; i <= s.i1; i++) {
      const dt = (t[i] - t[i - 1]) / 1000, line = Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
      const mv = (v[i] + v[i - 1]) / 2;
      const step = s.type === 'still' ? 0 : dt > 4 ? line : mv > 0.8 ? mv * dt : 0; // gps-snelheid is nauwkeuriger dan losse posities
      if (s.type === 'run' && mv <= 0.8) still += dt;
      d += step;
      P.odo[i] = P.odo[i - 1] + step;
    }
    s.dist = d;
    if (s.type === 'run') {
      const u = updown(alt, s.i0, s.i1), q = topSpeed(P, s.i0, s.i1);
      s.drop = u.down; s.climb = u.up; s.top = q.top; s.topI = q.at; s.stops = still;
      s.avg = d / Math.max(1, s.dur - still);
      S.runs++; S.dist += d; S.drop += u.down; S.tSki += s.dur - still; S.tStill += still;
      if (q.top > S.top) { S.top = q.top; S.topT = t[q.at]; S.topI = q.at; }
    } else if (s.type === 'lift') {
      s.climb = Math.max(0, s.a1 - s.a0); s.drop = Math.max(0, s.a0 - s.a1);
      S.lifts++; S.tLift += s.dur; S.climb += s.climb;
    } else S.tStill += s.dur;
  }
  for (let i = 0; i < P.n; i++) if (alt[i] === alt[i]) { if (alt[i] < lo) lo = alt[i]; if (alt[i] > hi) hi = alt[i]; }
  Object.assign(S, { minAlt: lo < 1e5 ? lo : null, maxAlt: hi > -1e5 ? hi : null, t0: t[0], t1: t[P.n - 1], gap: P.gap, source: P.source, n: P.n });
  return S;
}

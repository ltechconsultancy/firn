// Maakt een realistische skidag over echte liften en pisten, met gps-fouten en de bekende waarheid erbij.
import { toX, toY, toLon, toLat } from '../../web/js/geo.js';
import { runLabel, runName, liftLabel } from '../../web/js/names.js';

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, g, r: (a2, b) => a2 + (b - a2) * u(), pick: l => l[Math.floor(u() * l.length)] };
}
const up = c => (c[0][2] > c[c.length - 1][2] ? c.slice().reverse() : c);

/** Netwerk van pisten: punten om de ca. 25 m, omlaag gericht, met overstapjes tussen pisten die elkaar raken. */
export function network(runs, lifts, area) {
  const V = [], grid = new Map(), C = 40;
  const cell = (x, y) => Math.floor(x / C) * 100003 + Math.floor(y / C);
  for (const f of runs) {
    if (f.geometry.type !== 'LineString' || !area.includes(f.properties.a)) continue;
    const c = up(f.geometry.coordinates).slice().reverse();
    let prev = -1;
    for (let i = 0; i < c.length; i++) {
      const x = toX(c[i][0]), y = toY(c[i][1]);
      const n = i ? Math.max(1, Math.round(Math.hypot(x - toX(c[i - 1][0]), y - toY(c[i - 1][1])) / 25)) : 1;
      for (let k = 1; k <= n; k++) {
        const q = i ? k / n : 1, a = c[Math.max(0, i - 1)];
        const v = { x: toX(a[0]) + (x - toX(a[0])) * q, y: toY(a[1]) + (y - toY(a[1])) * q, z: a[2] + (c[i][2] - a[2]) * q, f, out: [] };
        const id = V.push(v) - 1;
        if (prev >= 0) V[prev].out.push(id);
        prev = id;
        const g = cell(v.x, v.y);
        (grid.get(g) || grid.set(g, []).get(g)).push(id);
      }
    }
  }
  const near = (x, y, r) => {
    const o = [];
    for (let i = -Math.ceil(r / C); i <= Math.ceil(r / C); i++) for (let j = -Math.ceil(r / C); j <= Math.ceil(r / C); j++)
      for (const id of grid.get((Math.floor(x / C) + i) * 100003 + Math.floor(y / C) + j) || []) {
        const d = Math.hypot(V[id].x - x, V[id].y - y);
        if (d <= r) o.push([d, id]);
      }
    return o.sort((a, b) => a[0] - b[0]);
  };
  const L = lifts.filter(f => area.includes(f.properties.a) && f.properties.len > 250 && f.properties.n && f.geometry.coordinates[0].length > 2)
    .map(f => ({ f, p: f.properties, c: up(f.geometry.coordinates) })).filter(l => l.p.top - l.p.bot > 40);
  return { V, near, L };
}

/** Kortste weg omlaag van de top van een lift naar het dal van een andere. */
function routes(N, lift, R) {
  const { V, near } = N, t = lift.c[lift.c.length - 1], cost = new Map(), from = new Map(), heap = [];
  const push = (c, id, f) => { if (c < (cost.get(id) ?? Infinity)) { cost.set(id, c); from.set(id, f); heap.push([c, id]); let i = heap.length - 1; while (i && heap[(i - 1) >> 1][0] > heap[i][0]) { const p = (i - 1) >> 1; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k][0] < heap[m][0]) m = k; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return r; };
  const w = new Map(); // elke dag een andere smaak: pisten krijgen een toevallig gewicht
  const W = f => { if (!w.has(f)) w.set(f, R.r(1, 2.2) * (f.properties.n || f.properties.r ? 1 : 1.8)); return w.get(f); };
  for (const [d, id] of near(toX(t[0]), toY(t[1]), 110)) if (V[id].z < t[2] + 12) push(d * 2, id, -1);
  while (heap.length) {
    const [c, id] = pop();
    if (c > cost.get(id)) continue;
    const v = V[id];
    for (const o of v.out) push(c + Math.hypot(V[o].x - v.x, V[o].y - v.y) * W(v.f), o, id);
    for (const [d, o] of near(v.x, v.y, 26)) if (V[o].f !== v.f && V[o].z <= v.z + 3) push(c + d * 2 + 40, o, id);
  }
  const res = [];
  for (const l of N.L) {
    const b = l.c[0];
    let best = null;
    for (const [d, id] of near(toX(b[0]), toY(b[1]), 75)) if (cost.has(id) && (!best || cost.get(id) + d * 4 < best[0])) best = [cost.get(id) + d * 4, id];
    if (!best) continue;
    const path = [];
    for (let i = best[1]; i >= 0; i = from.get(i)) path.push(V[i]);
    path.reverse();
    if (path.length > 12 && path[0].z - path[path.length - 1].z > 90) res.push({ to: l, path });
  }
  return res;
}

const SPEED = { gondola: 5.5, cable_car: 9, mixed_lift: 4.6, chair_lift: 4.4, 't-bar': 2.9, platter: 2.6, 'j-bar': 2.4, drag_lift: 2.4, rope_tow: 1.5 };
const DRAG = new Set(['t-bar', 'platter', 'j-bar', 'drag_lift', 'rope_tow']);

/**
 * opt: { seed, start (ms UTC), hours, areas, first (naam van de eerste lift), baro, noise (1 = normaal), noSpeed, rideDown }
 * Geeft { csv, truth: { segs, dist, drop, top } }.
 */
export function skidag(env, opt) {
  const R = rng(opt.seed), N = network(env.runs, env.lifts, opt.areas), h = (x, y) => env.dem.at(toLon(x), toLat(y));
  const pts = []; // waarheid per seconde: x, y, z, v, soort
  const segs = [];
  let t = 0, cur = null;
  const put = (x, y, over = 0, kind = 0, z = h(x, y)) => {
    const p = pts[pts.length - 1], v = p ? Math.hypot(x - p.x, y - p.y) : 0;
    pts.push({ t: t++, x, y, z: z + over, v, kind });
  };
  const begin = (type, name, extra) => { cur = { type, name, i0: Math.max(0, pts.length - 1), ...extra }; segs.push(cur); };
  const end = () => { cur.i1 = pts.length - 1; };
  const wait = (x, y, s, tx = x, ty = y) => { // schuifelen naar een punt (rij bij de lift)
    begin('still', 'Stil');
    const a = pts[pts.length - 1] || { x, y }, d = Math.hypot(tx - a.x, ty - a.y), walk = Math.min(s - 5, d / 1.4);
    for (let i = 1; i <= s; i++) { const q = d ? Math.max(0, Math.min(1, (i - (s - walk)) / walk)) : 0; put(a.x + (tx - a.x) * q, a.y + (ty - a.y) * q); }
    end();
  };
  const ride = (l, down = false) => {
    const c = (down ? l.c.slice().reverse() : l.c).map(q => [toX(q[0]), toY(q[1])]);
    const S = [0];
    for (let i = 1; i < c.length; i++) S.push(S[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]));
    const len = S[S.length - 1], v0 = l.p.dur ? Math.min(9, l.p.len / l.p.dur) : SPEED[l.p.t] || 4, over = DRAG.has(l.p.t) ? 0 : l.p.t === 'cable_car' ? 40 : 11;
    begin('lift', liftLabel(l.p), { id: l.p.id, down });
    let s = 0, v = 0, k = 0, stop = R.u() < 0.18 ? R.r(0.2, 0.8) * len : Infinity, hold = 0;
    while (s < len) {
      if (s > stop) { stop = Infinity; hold = Math.round(R.r(25, 110)); }
      v += ((hold-- > 0 ? 0 : v0) - v) * 0.35;
      s = Math.min(len, s + Math.max(hold > 0 ? 0 : 0.4, v));
      while (k < S.length - 2 && S[k + 1] < s) k++;
      const q = (s - S[k]) / (S[k + 1] - S[k] || 1), e = Math.min(1, s / 60, (len - s) / 60);
      put(c[k][0] + (c[k + 1][0] - c[k][0]) * q, c[k][1] + (c[k + 1][1] - c[k][1]) * q, over * Math.max(0, e), over ? 2 : 1);
    }
    end();
  };
  const ski = (path, pause) => {
    // de hoeken van de kaartlijn afronden, en dan bochtjes eroverheen
    let q = path.map(v => [v.x, v.y]);
    const a = pts[pts.length - 1];
    if (Math.hypot(q[0][0] - a.x, q[0][1] - a.y) > 3) q.unshift([a.x, a.y]);
    for (let r = 0; r < 4; r++) q = q.map((c, i) => (i && i < q.length - 1 ? [(q[i - 1][0] + 2 * c[0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * c[1] + q[i + 1][1]) / 4] : c));
    const S = [0];
    for (let i = 1; i < q.length; i++) S.push(S[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
    const len = S[S.length - 1], amp = R.r(3, 8), lam = R.r(45, 95), style = R.r(0.75, 1.3);
    const names = new Map();
    path.forEach((v, i) => { if (i) { const { r, n } = runName(v.f.properties), k = r || n || '?'; const e = names.get(k) || { d: 0, label: runLabel(v.f.properties), k, r }; e.d += Math.hypot(v.x - path[i - 1].x, v.y - path[i - 1].y); names.set(k, e); } });
    const list = [...names.values()].sort((x, y) => y.d - x.d), main = list.find(e => e.k !== '?') || list[0];
    const stops = [];
    for (let i = 0; i < 3; i++) if (R.u() < 0.45) stops.push([R.r(0.15, 0.85) * len, Math.round(R.r(12, 80))]);
    if (pause) stops.push([0.5 * len, pause]);
    stops.sort((x, y) => x[0] - y[0]);
    const info = { piste: main.label, key: main.k, share: main.d / len, list: list.map(e => [e.label, Math.round(e.d)]) };
    begin('run', main.label, info);
    let s = 0, v = 1, k = 0;
    // dwarsrichting vloeiend van punt naar punt, anders verspringt de skiër in elke knik van de kaartlijn
    const nrm = q.map((_, i) => { const p = q[Math.max(0, i - 2)], n = q[Math.min(q.length - 1, i + 2)], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1; return [-(n[1] - p[1]) / l, (n[0] - p[0]) / l]; });
    const at = d => { while (k < S.length - 2 && S[k + 1] < d) k++; while (k > 0 && S[k] > d) k--; const f = Math.min(1, (d - S[k]) / (S[k + 1] - S[k] || 1)), g = 1 - f, o = amp * Math.sin(2 * Math.PI * d / lam) * Math.min(1, d / 60, (len - d) / 60); return [0, 1].map(j => q[k][j] * g + q[k + 1][j] * f + (nrm[k][j] * g + nrm[k + 1][j] * f) * o); };
    let ph = R.r(0, 6);
    // een geprepareerde piste ligt dwars vlak en is in de lengte glad: hoogte van het hart van de piste, over 80 m gemiddeld
    const prof = [], zs = [];
    for (let d = 0, j = 0; d <= len + 10; d += 10) { while (j < S.length - 2 && S[j + 1] < d) j++; const f = Math.min(1, (d - S[j]) / (S[j + 1] - S[j] || 1)); prof.push(h(q[j][0] + (q[j + 1][0] - q[j][0]) * f, q[j][1] + (q[j + 1][1] - q[j][1]) * f)); }
    prof.forEach((_, i) => { const w = Math.min(4, i, prof.length - 1 - i), l = prof.slice(i - w, i + w + 1); zs.push(l.reduce((x, y) => x + y, 0) / l.length); });
    const putMid = c => { const i = Math.min(zs.length - 2, Math.floor(s / 10)), f = s / 10 - i; put(c[0], c[1], 0, 0, zs[i] + (zs[i + 1] - zs[i]) * Math.min(1, f)); };
    const go = want => { // v is de echte snelheid over de bochten, niet langs de kaartlijn
      const p = pts[pts.length - 1];
      let c = [p.x, p.y];
      for (let d = 0; d < want && s < len;) { s = Math.min(len, s + 0.25); const n = at(s); d += Math.hypot(n[0] - c[0], n[1] - c[1]); c = n; }
      const d = Math.hypot(c[0] - p.x, c[1] - p.y);
      return d > want ? [p.x + (c[0] - p.x) * want / d, p.y + (c[1] - p.y) * want / d] : c;
    };
    while (s < len - 1) {
      if (stops.length && s > stops[0][0]) {
        const [, T] = stops.shift(), p = pts[pts.length - 1];
        for (let i = 0; i < 3; i++) { v *= 0.4; putMid(go(v)); }
        const c = pts[pts.length - 1];
        if (T >= 200) { end(); begin('still', 'Stil'); }
        for (let i = 0; i < T; i++) put(c.x, c.y, 0, 0, c.z);
        if (T >= 200) { end(); begin('run', main.label, info); }
        v = 1;
        continue;
      }
      const p = pts[pts.length - 1], ahead = at(Math.min(len, s + 40)), slope = Math.max(0, (h(p.x, p.y) - h(...ahead)) / 40);
      ph += 0.02;
      const goal = Math.min(24, (4 + 33 * slope) * style * (1 + 0.15 * Math.sin(ph)));
      v += Math.max(-2.2, Math.min(1.6, (Math.min(goal, 1.5 + (len - s) * 0.12) - v) * 0.3));
      putMid(go(Math.max(0.8, v)));
    }
    end();
  };

  let lift = N.L.find(l => l.p.n === opt.first) || N.L[0];
  const used = new Map(), total = opt.hours * 3600;
  let lunch = false, mid = false;
  put(toX(lift.c[0][0]) + 25, toY(lift.c[0][1]) + 10);
  wait(pts[0].x, pts[0].y, 240, toX(lift.c[0][0]), toY(lift.c[0][1]));
  for (;;) {
    used.set(lift.p.id, (used.get(lift.p.id) || 0) + 1);
    ride(lift);
    const top = pts[pts.length - 1];
    if (!lunch && t > total * 0.45) { lunch = true; wait(top.x, top.y, 2700); } else wait(top.x, top.y, Math.round(R.r(12, 70)));
    let o = routes(N, lift, R);
    if (!o.length) { // geen piste vanaf hier: aansluitende lift
      const n = N.L.map(l => [Math.hypot(toX(l.c[0][0]) - top.x, toY(l.c[0][1]) - top.y), l]).sort((a, b) => a[0] - b[0]).find(q => q[1] !== lift);
      if (!n || n[0] > 260) break;
      wait(top.x, top.y, 120 + Math.round(n[0]), toX(n[1].c[0][0]), toY(n[1].c[0][1]));
      lift = n[1];
      continue;
    }
    o = o.map(q => [R.u() / (1 + 2 * (used.get(q.to.p.id) || 0)) * Math.min(1, (q.path[0].z - q.path[q.path.length - 1].z) / 350), q]).sort((a, b) => b[0] - a[0]);
    const pause = !mid && t > total * 0.7 ? 600 : 0;
    if (pause) mid = true;
    ski(o[0][1].path, pause);
    lift = o[0][1].to;
    const e = pts[pts.length - 1];
    if (t > total) { wait(e.x, e.y, 180); break; }
    wait(e.x, e.y, Math.round(R.r(25, 260)), toX(lift.c[0][0]), toY(lift.c[0][1]));
  }
  if (opt.rideDown) {
    const g = N.L.find(l => l.p.n === opt.rideDown), e = pts[pts.length - 1], b = g.c[g.c.length - 1];
    wait(e.x, e.y, 60); // vanaf hier met de hand naar het bergstation: gat in de opname
    t += 600; put(toX(b[0]), toY(b[1])); wait(toX(b[0]), toY(b[1]), 120); ride(g, true); const z = pts[pts.length - 1]; wait(z.x, z.y, 200);
  }

  // ---- gps-fouten ----
  const k = opt.noise ?? 1, lines = [], ar = (p, tau, sig) => p * Math.exp(-1 / tau) + R.g() * sig * Math.sqrt(1 - Math.exp(-2 / tau));
  let ex = 0, ey = 0, ez = 0, drop = 0, spike = 0, sx = 0, sy = 0, bw = 0;
  const T0 = opt.start, H = pts.length;
  let dropped = 0, spikes = 0;
  pts.forEach((p, i) => {
    const sig = (p.kind === 2 ? 5.5 : 2.6) * k;
    ex = ar(ex, 35, sig); ey = ar(ey, 35, sig); ez = ar(ez, 120, 5 * k); bw = ar(bw, 900, 6);
    if (drop > 0) { drop--; dropped++; return; }
    if (R.u() < (p.kind === 2 ? 0.0011 : 0.00025) * k) drop = Math.round(R.r(6, p.kind === 2 ? 130 : 40));
    if (spike > 0) spike--; else if (R.u() < 0.0008 * k) { spike = Math.round(R.r(1, 3)); const a = R.r(0, 6.28), d = R.r(60, 420); sx = Math.cos(a) * d; sy = Math.sin(a) * d; spikes++; }
    const on = spike > 0, x = p.x + ex + R.g() * 0.5 * k + (on ? sx : 0), y = p.y + ey + R.g() * 0.5 * k + (on ? sy : 0);
    const v = Math.max(0, p.v + R.g() * 0.3 * k + (on ? R.r(8, 40) : 0)), alt = p.z + 50.6 + ez + R.g() * 0.8 + (on ? R.r(-60, 60) : 0);
    const acc = Math.max(2.5, sig * 1.5 + Math.abs(R.g()) * 2 + (on && R.u() < 0.5 ? 40 : 0));
    const baro = opt.baro ? (p.z * 1.012 - 38 + 22 * Math.sin(i / H * 3) + bw * 0.4 + R.g() * 0.12).toFixed(2) : '';
    lines.push(`${T0 + p.t * 1000 + Math.floor(R.r(0, 60))},${toLat(y).toFixed(7)},${toLon(x).toFixed(7)},${alt.toFixed(1)},${baro},${opt.noSpeed ? '' : v < 0.35 ? '0.00' : v.toFixed(2)},${acc.toFixed(1)},`);
  });

  // ---- waarheid ----
  let dist = 0, fall = 0, top = 0;
  for (const s of segs) {
    s.t0 = T0 + pts[s.i0].t * 1000; s.t1 = T0 + pts[s.i1].t * 1000;
    if (s.type !== 'run') continue;
    let ref = pts[s.i0].z; s.dist = s.drop = s.top = 0;
    for (let i = s.i0 + 1; i <= s.i1; i++) {
      s.dist += pts[i].v; if (pts[i].v > s.top) s.top = pts[i].v;
      const d = pts[i].z - ref; if (d > 1) ref = pts[i].z; else if (d < -1) { s.drop -= d; ref = pts[i].z; }
    }
    dist += s.dist; fall += s.drop; top = Math.max(top, s.top);
    s.steep = 0; // steilste 100 m, in procenten
    for (let i = s.i0, a = s.i0, d = 0; i < s.i1;) { i++; d += pts[i].v; while (d - pts[a + 1].v >= 100) { a++; d -= pts[a].v; } if (d >= 100) s.steep = Math.max(s.steep, (pts[a].z - pts[i].z) / d * 100); }
  }
  return { csv: lines.join('\n') + '\n', truth: { pts, segs, dist, drop: fall, top, dropped, spikes, n: lines.length } };
}
/** De testsporen: vier gebieden, met en zonder barometer, rustig en rommelig. */
export const DAGEN = {
  mayrhofen: { seed: 7, start: Date.UTC(2026, 11, 27, 7, 42), hours: 6.6, areas: ['mayrhofen'], first: 'Penkenbahn' },
  hintertux: { seed: 21, start: Date.UTC(2026, 11, 28, 7, 55), hours: 6.4, areas: ['hintertux'], first: 'Gletscherbus 1', baro: true, rideDown: 'Gletscherbus 1' },
  arena: { seed: 5, start: Date.UTC(2026, 11, 29, 8, 5), hours: 5.5, areas: ['arena'], first: 'Rosenalmbahn 1', noise: 1.8 },
  hochzillertal: { seed: 12, start: Date.UTC(2026, 11, 30, 8, 0), hours: 4.5, areas: ['hochzillertal'], first: 'Hochzillertal I' },
};
/** Buiten de KPI's: een toestel dat geen snelheid meegeeft. */
export const EXTRA = { 'arena zonder gps-snelheid': { ...DAGEN.arena, seed: 9, noise: 1, noSpeed: true } };

// Navigatie: het rekendeel. Geen DOM, geen netwerk, werkt ook in node. Invoer: data/net.json (tools/build_net.py).
//   load(net, { poi })                    eenmalig
//   snapTo(lon, lat)                      dichtstbijzijnde plek op piste of lift
//   route({ from, to, level, prefer, closed, open })
//   valley({ from, ... })                 dalstations die je kunt halen, snelste eerst
//   track(route, fix)                     welke stap doe ik, wat komt er, ben ik van de route af
// Van, naar: [lon, lat] | { lon, lat } | { lift: id, at: 'top'|'bottom' } | { run: id } | { poi: feature } | resultaat van snapTo.
import { toX, toY, toLon, toLat } from './geo.js';
import { DIFF, LIFT, runLabel, runName } from './names.js';

export const LEVELS = {
  makkelijk: { n: 'Makkelijk', max: 0, short: 500 }, // blauw; samen hooguit 500 m rood als het niet anders kan
  gemiddeld: { n: 'Gemiddeld', max: 1, short: 0 }, // blauw en rood
  alles: { n: 'Alles', max: 3, short: 0 }, // ook zwart en skiroutes
};
const RANK = { novice: 0, easy: 0, intermediate: 1, advanced: 2, expert: 2, freeride: 3, other: 3 };
export const COLORS = ['blauw', 'rood', 'zwart', 'route'];
// soorten verbindingen
const RUN = 0, UP = 1, DOWN = 2, GLIDE = 3, WALK = 4;
// m/s en wachttijd (s) per lifttype, alleen als OpenStreetMap geen duur geeft
const SPEED = { gondola: 5.5, cable_car: 8, chair_lift: 4, 't-bar': 2.8, platter: 2.6, 'j-bar': 2.4, drag_lift: 2.4, rope_tow: 1.8, magic_carpet: .7, mixed_lift: 4.5 };
const WAIT = { gondola: 90, cable_car: 420, chair_lift: 90, mixed_lift: 90, magic_carpet: 20 };

let N = null; // het netwerk

// ------------------------------------------------------------------ laden
function dec(s) {
  const o = [];
  let v = 0, sh = 0, last = 0;
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c > 92) c--;
    c -= 35;
    v |= (c & 31) << sh;
    if (c & 32) { sh += 5; continue; }
    last += v & 1 ? -((v + 1) >> 1) : v >> 1;
    o.push(last);
    v = 0; sh = 0;
  }
  return o;
}
/** Snelheid in m/s op een helling (dz per m, positief = omlaag) voor een gewone skier, met bochten en kort stilstaan. Geijkt op de tijden van de Arenatour. */
export function skiSpeed(g, rank) {
  if (g < -.02) return .9; // omhoog: zijwaarts stappen of lopen
  if (g < .02) return 1.8; // vlak: afzetten
  if (g < .06) return 3;
  return rank >= 2 ? 3.6 : rank === 1 ? 4.6 : 4.4;
}
/** net: inhoud van net.json. poi: features uit poi.geojson (alleen nodig voor namen van hutten in meldingen). */
export function load(net, { poi = [] } = {}) {
  const n = net.nodes, X = new Float64Array(n).fill(NaN), Y = new Float64Array(n), H = new Float64Array(n);
  const E = []; // { a, b, k soort, i piste of lift, s0, s1, m, t, up, dn, rank }
  const put = (id, x, y, z) => { if (X[id] !== X[id]) { X[id] = x; Y[id] = y; H[id] = z; } };
  const lifts = net.lifts.map(([id, nm, t, a, dur, len, zb, zt, down, b, top, ex, ey]) => {
    const x = dec(ex), y = dec(ey), l = { k: 'lift', id, n: nm, t, a, len, zb, zt, down, b, top, x, y, label: nm || LIFT[t] || 'Lift' };
    l.dur = dur || Math.round(len / (SPEED[t] || 3));
    l.wait = WAIT[t] ?? 60;
    put(b, x[0], y[0], zb); put(top, x[x.length - 1], y[y.length - 1], zt);
    return l;
  });
  const runs = net.runs.map(([id, nm, r, d, a, half, flags, ex, ey, eh, cuts]) => {
    const x = dec(ex), y = dec(ey), h = dec(eh), s = new Float64Array(x.length), p = { n: nm, r, d };
    for (let i = 0; i < h.length; i++) h[i] /= 2;
    for (let i = 1; i < x.length; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    const label = runLabel(p), num = runName(p).r;
    return { k: 'run', id, n: nm, r, d, a, half, two: flags & 1, skiroute: !!(flags & 2), x, y, h, s, cuts, label, num, rank: flags & 2 ? 3 : RANK[d] ?? 3, c: flags & 2 ? 'route' : (DIFF[d] || DIFF.other)[0], diff: (DIFF[d] || DIFF.other)[0], key: a + '|' + (num || label), named: !!(nm || num) };
  });
  const piece = (r, i, j) => { // van punt i naar punt j op piste r, i > j = terug
    let t = 0, up = 0, dn = 0;
    const st = i < j ? 1 : -1;
    for (let q = i; q !== j; q += st) {
      const m = Math.abs(r.s[q + st] - r.s[q]);
      if (!m) continue;
      const dz = r.h[q] - r.h[q + st];
      if (dz > 0) dn += dz; else up -= dz;
      t += m / skiSpeed(dz / m, r.rank);
    }
    return { m: Math.abs(r.s[j] - r.s[i]), t, up, dn };
  };
  runs.forEach((r, i) => {
    r.pieces = [];
    for (let q = 0; q < r.cuts.length; q += 2) put(r.cuts[q + 1], r.x[r.cuts[q]], r.y[r.cuts[q]], r.h[r.cuts[q]]);
    for (let q = 0; q + 3 < r.cuts.length; q += 2) {
      const [v, a, w, b] = r.cuts.slice(q, q + 4);
      r.pieces.push(E.push({ a, b, k: RUN, i, v, w, rank: r.rank, ...piece(r, v, w) }) - 1);
      if (r.two) r.pieces.push(E.push({ a: b, b: a, k: RUN, i, v: w, w: v, rank: r.rank, ...piece(r, w, v) }) - 1);
    }
  });
  lifts.forEach((l, i) => {
    l.e = E.push({ a: l.b, b: l.top, k: UP, i, m: l.len, t: l.dur + l.wait, up: l.zt - l.zb, dn: 0, rank: -1 }) - 1;
    if (l.down) E.push({ a: l.top, b: l.b, k: DOWN, i, m: l.len, t: l.dur + l.wait, up: 0, dn: l.zt - l.zb, rank: -1 });
  });
  for (let q = 0; q < net.links.length; q += 3) {
    const a = net.links[q], b = net.links[q + 1], w = net.links[q + 2];
    const m = Math.hypot(X[a] - X[b], Y[a] - Y[b]), dz = H[a] - H[b];
    const glide = w === 0 || dz > m * .03;
    E.push({ a, b, k: glide ? GLIDE : WALK, i: -1, m, t: glide ? m / 2.5 : m / 1 + Math.max(0, -dz) * 4, up: Math.max(0, -dz), dn: Math.max(0, dz), rank: -1 });
  }
  // uitgaande lijst per knoop
  const fan = (key) => {
    const head = new Int32Array(n + 1), list = new Int32Array(E.length);
    for (const e of E) head[e[key] + 1]++;
    for (let i = 0; i < n; i++) head[i + 1] += head[i];
    const at = head.slice();
    E.forEach((e, i) => { list[at[e[key]]++] = i; });
    return { head, list };
  };
  const byId = new Map();
  for (const l of lifts) byId.set(l.id, l);
  for (const r of runs) byId.set(r.id, r);
  N = { n, X, Y, H, E, lifts, runs, byId, out: fan('a'), inn: fan('b'), poi, src: net.src };
  // pisten die in het dal gewoon ophouden (Aschau, Hintertux)
  N.valley = runs.map(r => r.cuts[r.cuts.length - 1]).filter(e => N.out.head[e] === N.out.head[e + 1] && H[e] < 1650);
  // stukken van dezelfde piste (zelfde nummer, sluiten op elkaar aan)
  const groups = new Map();
  for (const r of runs) if (r.named) { const g = groups.get(r.key); if (g) g.push(r); else groups.set(r.key, [r]); }
  for (const r of runs) r.fam = null;
  for (const g of groups.values()) for (const r of g) {
    if (r.fam) continue;
    const got = [r], ends = o => [o.cuts[1], o.cuts[o.cuts.length - 1]];
    r.fam = got;
    for (let i = 0; i < got.length; i++) for (const o of g) if (!o.fam && (ends(o).some(e => got[i].cuts.some((f, q) => q % 2 && (e === f || Math.hypot(X[e] - X[f], Y[e] - Y[f]) < 40))) || ends(got[i]).some(e => o.cuts.some((f, q) => q % 2 && e === f)))) { o.fam = got; got.push(o); }
  }
  return { nodes: n, edges: E.length, runs: runs.length, lifts: lifts.length };
}
export const ready = () => !!N;
export const graph = () => N; // voor de tests

// ------------------------------------------------------------------ plek op de kaart
/** Dichtstbijzijnde plek op één piste of liftlijn: { d, s, v (punt ervoor), f (deel), x, y } */
function onLine(o, px, py) {
  let bd = Infinity, bv = 0, bf = 0;
  const { x, y } = o;
  for (let i = 1; i < x.length; i++) {
    const dx = x[i] - x[i - 1], dy = y[i] - y[i - 1], L = dx * dx + dy * dy;
    let f = L ? ((px - x[i - 1]) * dx + (py - y[i - 1]) * dy) / L : 0;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const ex = px - x[i - 1] - f * dx, ey = py - y[i - 1] - f * dy, d = ex * ex + ey * ey;
    if (d < bd) { bd = d; bv = i - 1; bf = f; }
  }
  const X = x[bv] + bf * (x[bv + 1] - x[bv]), Y = y[bv] + bf * (y[bv + 1] - y[bv]);
  return { d: Math.sqrt(bd), v: bv, f: bf, x: X, y: Y, s: o.s ? o.s[bv] + bf * (o.s[bv + 1] - o.s[bv]) : 0 };
}
const pub = (o, q) => ({ lon: toLon(q.x), lat: toLat(q.y), d: Math.round(q.d), on: o.k, id: o.id, label: o.label, num: o.num || '', c: o.c || '', a: o.a, s: Math.round(q.s) });
/**
 * Dichtstbijzijnde plek op het netwerk, of null als er binnen max (m) niets ligt.
 * { lon, lat, d meters ernaast, on 'run'|'lift', id, label, num, c, a, off: true als je niet op een piste of bij een station bent, near: [andere kandidaten] }
 * Een lift telt alleen als er geen piste is die even dichtbij ligt, want je kunt er ook onderdoor skien.
 */
export function snapTo(lon, lat, { max = 400 } = {}) {
  const x = toX(lon), y = toY(lat), c = [];
  for (const r of N.runs) { const q = onLine(r, x, y); if (q.d <= max) c.push([q.d, r, q]); }
  for (const l of N.lifts) {
    const q = onLine(l, x, y);
    if (q.d > max) continue;
    const st = Math.min(Math.hypot(x - N.X[l.b], y - N.Y[l.b]), Math.hypot(x - N.X[l.top], y - N.Y[l.top]));
    c.push([st < 40 ? q.d : q.d + 25, l, q]);
  }
  if (!c.length) return null;
  c.sort((a, b) => a[0] - b[0]);
  const [, o, q] = c[0], r = pub(o, q);
  r.off = q.d > (o.half || 40) + 15;
  r.near = c.slice(1, 6).filter(k => k[0] < c[0][0] + 40).map(k => pub(k[1], k[2]));
  return r;
}

// ------------------------------------------------------------------ begin- en eindpunten
const XY = p => Array.isArray(p) ? [toX(p[0]), toY(p[1])] : p.lon != null ? [toX(p.lon), toY(p.lat)] : p.geometry ? XY(p.geometry.coordinates) : null;
/** Alle stukken van een piste met hetzelfde nummer of dezelfde naam die op elkaar aansluiten. */
const family = r => r.fam || [r];
/** Plekken bij een punt: [{ e verbinding, s plek op de piste } of { n knoop }, extra tijd, m lopen]. start: vandaar vertrekken, anders aankomen. */
function around(x, y, reach, start) {
  const o = [];
  for (const r of N.runs) {
    const q = onLine(r, x, y);
    if (q.d > reach) continue;
    for (const id of r.pieces) {
      const e = N.E[id], lo = Math.min(e.v, e.w), hi = Math.max(e.v, e.w);
      if (q.v >= lo && q.v < hi || q.v === hi && q.f === 0) o.push({ e: id, s: q.s, x: q.x, y: q.y, d: q.d, z: r.h[q.v] + q.f * (r.h[q.v + 1] - r.h[q.v]) });
    }
  }
  for (const l of N.lifts) for (const n of [l.b, l.top]) {
    const d = Math.hypot(x - N.X[n], y - N.Y[n]);
    if (d <= reach) o.push({ n, d, x: N.X[n], y: N.Y[n], lift: l });
  }
  if (start && o.length) { // niet starten vanaf een piste verderop als je er al op een staat
    const m = Math.min(...o.map(q => q.d)), lim = m < 60 ? m + 20 : m + 60;
    return o.filter(q => q.d <= lim || q.n != null && q.d < 60);
  }
  return o;
}
function resolve(p, start) {
  if (!p) return { err: start ? 'Geen beginpunt' : 'Geen bestemming' };
  if (typeof p === 'string') p = N.byId.get(p)?.k === 'lift' ? { lift: p } : { run: p };
  if (p.on === 'lift' && !p.off && start && p.d < 40) { // in de lift: verder vanaf het bovenstation, tenzij je bij een station staat
    const l = N.byId.get(p.id), [x, y] = XY(p), db = Math.hypot(x - N.X[l.b], y - N.Y[l.b]);
    return { label: l.label, at: [{ n: db < 60 ? l.b : l.top, d: 0, lift: l }] };
  }
  if (p.lift) {
    const l = N.byId.get(p.lift);
    if (!l || l.k !== 'lift') return { err: 'Onbekende lift' };
    const top = p.at ? p.at === 'top' : !!start;
    return { label: l.label, kind: 'lift', id: l.id, at: [{ n: top ? l.top : l.b, d: 0, lift: l }] };
  }
  if (p.run) {
    const r = N.byId.get(p.run);
    if (!r || r.k !== 'run') return { err: 'Onbekende piste' };
    if (start) return { label: r.label, at: [{ n: r.cuts[1], d: 0 }] };
    const f = family(r), ids = new Set(f.map(o => o.id)), inn = new Set(f.map(o => o.cuts[o.cuts.length - 1]));
    let tops = f.filter(o => !inn.has(o.cuts[1]));
    if (!tops.length) tops = [r];
    const all = f.flatMap(o => o.cuts.filter((_, i) => i % 2).map((n, i) => ({ n, d: 0, late: i ? 1 : 0 })));
    return { label: r.label, kind: 'run', id: r.id, ids, at: tops.map(o => ({ n: o.cuts[1], d: 0 })), later: all, rank: Math.max(...f.filter(o => o.s[o.s.length - 1] > 50 || f.length === 1).map(o => o.rank), 0), len: f.reduce((q, o) => q + o.s[o.s.length - 1], 0) };
  }
  const f = p.poi || p.place || (p.geometry ? p : null), q = XY(f || p);
  if (!q || !isFinite(q[0]) || !isFinite(q[1])) return { err: 'Onbekende plek' };
  const pr = f?.properties || {}, town = pr.k === 'place';
  const label = p.label && !p.on ? p.label : pr.n || (pr.k === 'wc' ? 'Wc' : 'Gekozen punt');
  const o = { label, kind: town ? 'place' : pr.k || 'point', x: q[0], y: q[1], at: [] };
  if (!town) for (const reach of start || !pr.k ? [60, 150] : [60, 120, 250]) { // verder van de piste af: dat is vrij terrein
    o.at = around(q[0], q[1], reach, start);
    if (o.at.length) return o;
  }
  if (town || start) for (const reach of town ? [1000, 3000] : [1500]) { // in het dal: naar een station, niet zomaar naar een piste boven het dorp
    for (const l of N.lifts) for (const n of [l.b, l.top]) {
      const d = Math.hypot(q[0] - N.X[n], q[1] - N.Y[n]);
      if (d <= reach && (town || n === l.b && l.zb < 1650) && (l.t === 'gondola' || l.t === 'cable_car')) o.at.push({ n, d, x: N.X[n], y: N.Y[n], lift: l });
    }
    if (town) for (const n of N.valley) { const d = Math.hypot(q[0] - N.X[n], q[1] - N.Y[n]); if (d <= reach) o.at.push({ n, d, x: N.X[n], y: N.Y[n] }); }
    if (o.at.length) break;
  }
  return o;
}

// ------------------------------------------------------------------ kortste weg
const asTest = c => !c ? () => false : typeof c === 'function' ? c : c instanceof Set ? i => c.has(i) : Array.isArray(c) ? i => c.includes(i) : c instanceof Map ? i => !!c.get(i) : i => !!c[i];
class Heap {
  constructor() { this.k = []; this.v = []; }
  push(k, v) {
    const K = this.k, V = this.v;
    let i = K.length;
    K.push(k); V.push(v);
    while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = k; V[i] = v;
  }
  pop() {
    const K = this.k, V = this.v, r = V[0], k = K.pop(), v = V.pop(), n = K.length;
    this.min = n ? K[0] : k;
    if (!n) return r;
    let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
    K[i] = k; V[i] = v;
    return r;
  }
}
/** Kosten van een verbinding in seconden, of Infinity als hij niet mag. */
function price(o) {
  const { max, short } = LEVELS[o.level] || LEVELS.gemiddeld, ski = o.prefer === 'ski' ? .35 : 1;
  return e => {
    if (e.k === RUN) {
      const r = N.runs[e.i];
      if (o.shut(r.id)) return Infinity;
      let f = ski;
      if (e.rank > max) { if (!o.hard && (o.strict || !(short && e.rank === max + 1))) return Infinity; f = 12 * (e.rank - max); }
      return e.t * f + e.up * 6;
    }
    if (e.k === UP || e.k === DOWN) {
      const l = N.lifts[e.i];
      if (o.shut(l.id)) return Infinity;
      return e.k === UP ? e.t + 45 : e.t * 1.5 + (l.down === 2 ? 900 : 300); // liever skien dan met de lift omlaag
    }
    return e.t * (e.k === WALK ? 2.5 : 1.5);
  };
}
function search(from, to, o) {
  const { E, out } = N, cost = price(o), M = E.length, D = new Float64Array(M).fill(Infinity), P = new Int32Array(M).fill(-1), last = new Int32Array(M).fill(-1), done = new Uint8Array(M), h = new Heap();
  const goalN = new Map(), goalE = new Map(), startE = new Map();
  for (const g of to) if (g.n != null) { const c = g.d * 1.2 + (g.pen || 0); if (!(goalN.get(g.n)?.c <= c)) goalN.set(g.n, { c, g }); } else { const l = goalE.get(g.e); if (l) l.push(g); else goalE.set(g.e, [g]); }
  let best = Infinity, end = null;
  const part = (e, s0, s1) => { const r = N.runs[e.i], a = r.s[e.v], b = r.s[e.w]; return Math.abs(s1 - s0) / (Math.abs(b - a) || 1); };
  const relax = (i, d, prev, grp) => { if (d < D[i]) { D[i] = d; P[i] = prev; last[i] = grp; h.push(d, i); } };
  const grpOf = (e, was) => e.k === RUN ? e.i : e.k === GLIDE ? was : -1;
  const sw = (e, was) => e.k !== RUN || was < 0 || e.i === was ? 0 : N.runs[e.i].key === N.runs[was].key ? 0 : N.runs[e.i].named || e.m > 150 ? 20 : 8;
  for (const f of from) {
    const c0 = f.d * 1.2;
    if (f.n != null) {
      const g = goalN.get(f.n);
      if (g && c0 + g.c < best) { best = c0 + g.c; end = { e: -1, g: g.g, f }; }
      for (let q = out.head[f.n]; q < out.head[f.n + 1]; q++) { const i = out.list[q], c = cost(E[i]); if (c < Infinity && c0 + c < D[i]) { startE.delete(i); relax(i, c0 + c, -1, grpOf(E[i], -1)); startE.set(i, f); } }
    } else {
      const e = E[f.e], c = cost(e);
      if (c === Infinity) continue;
      const r = N.runs[e.i], w = c * part(e, f.s, r.s[e.w]);
      const fwd = e.w > e.v;
      for (const g of goalE.get(f.e) || []) if (fwd ? g.s >= f.s - 1 : g.s <= f.s + 1) { const t = c0 + c * part(e, f.s, g.s) + g.d * 1.2 + (g.pen || 0); if (t < best) { best = t; end = { e: f.e, g, f, only: true }; } }
      if (c0 + w < D[f.e]) { relax(f.e, c0 + w, -1, e.i); startE.set(f.e, f); }
    }
  }
  while (h.k.length) {
    const k = h.k[0], i = h.pop();
    if (done[i] || k > D[i]) continue;
    done[i] = 1;
    if (k >= best) break;
    const e = E[i], g = goalN.get(e.b);
    if (g && k + g.c < best) { best = k + g.c; end = { e: i, g: g.g }; }
    for (let q = out.head[e.b]; q < out.head[e.b + 1]; q++) {
      const j = out.list[q], x = E[j];
      if (done[j] && !goalE.has(j)) continue;
      if (x.b === e.a && x.k !== RUN) continue; // niet meteen terug
      const c = cost(x);
      if (c === Infinity) continue;
      const base = k + sw(x, last[i]);
      for (const y of goalE.get(j) || []) { const t = base + c * part(x, N.runs[x.i].s[x.v], y.s) + y.d * 1.2 + (y.pen || 0); if (t < best) { best = t; end = { e: j, g: y, prev: i }; } }
      if (!done[j] && base + c < D[j]) { startE.delete(j); relax(j, base + c, i, grpOf(x, last[i])); }
    }
  }
  if (!end) return { ok: false, D };
  const path = [];
  if (end.e >= 0) {
    if (end.g.e != null) { path.push(end.e); for (let i = end.only ? -1 : end.prev; i >= 0; i = P[i]) path.push(i); }
    else for (let i = end.e; i >= 0; i = P[i]) path.push(i);
  }
  path.reverse();
  return { ok: true, path, from: end.only || !path.length ? end.f : startE.get(path[0]) || from[0], to: end.g, cost: best };
}

// ------------------------------------------------------------------ van pad naar stappen
/** Punten van een verbinding als [x, y, z, ...] van plek s0 tot s1 (alleen bij pisten een deel). */
function trace(e, s0, s1) {
  if (e.k === RUN) {
    const r = N.runs[e.i], st = e.w > e.v ? 1 : -1, a = s0 ?? r.s[e.v], b = s1 ?? r.s[e.w], o = [], at = s => {
      let i = Math.min(e.v, e.w);
      while (i < Math.max(e.v, e.w) - 1 && r.s[i + 1] < s) i++;
      const f = (s - r.s[i]) / (r.s[i + 1] - r.s[i] || 1);
      return [r.x[i] + f * (r.x[i + 1] - r.x[i]), r.y[i] + f * (r.y[i + 1] - r.y[i]), r.h[i] + f * (r.h[i + 1] - r.h[i])];
    };
    o.push(at(a));
    for (let i = e.v; i !== e.w + st; i += st) if (st > 0 ? r.s[i] > a + .5 && r.s[i] < b - .5 : r.s[i] < a - .5 && r.s[i] > b + .5) o.push([r.x[i], r.y[i], r.h[i]]);
    o.push(at(b));
    return o;
  }
  if (e.k === UP || e.k === DOWN) {
    const l = N.lifts[e.i], n = l.x.length, o = [];
    for (let i = 0; i < n; i++) o.push([l.x[i], l.y[i], l.zb + (l.zt - l.zb) * i / (n - 1)]);
    return e.k === UP ? o : o.reverse();
  }
  return [[N.X[e.a], N.Y[e.a], N.H[e.a]], [N.X[e.b], N.Y[e.b], N.H[e.b]]];
}
function measure(pts, rank) { // afstand, tijd en hoogte van een stuk piste
  let m = 0, t = 0, up = 0, dn = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]), z = pts[i - 1][2] - pts[i][2];
    if (!d) continue;
    m += d; t += d / skiSpeed(z / d, rank);
    if (z > 0) dn += z; else up -= z;
  }
  return { m, t, up, dn };
}
/** Steilste 60 m in procenten. */
function steepest(pts) {
  let best = 0, j = 0;
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  for (let i = 1; i < pts.length; i++) {
    while (j + 1 < i && s[i] - s[j + 1] >= 60) j++;
    if (s[i] - s[j] >= 60) best = Math.max(best, (pts[j][2] - pts[i][2]) / (s[i] - s[j]));
  }
  if (!best && s.length > 1 && s[s.length - 1] > 10) best = (pts[0][2] - pts[pts.length - 1][2]) / s[s.length - 1];
  return Math.round(Math.max(0, best) * 100);
}
const bearing = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI + 360) % 360;
function heading(pts, atEnd, dist = 40) {
  if (pts.length < 2) return null;
  const p = atEnd ? pts.slice().reverse() : pts;
  let m = 0, i = 1;
  for (; i < p.length - 1; i++) { m += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (m >= dist) break; }
  return atEnd ? bearing(p[i], p[0]) : bearing(p[0], p[i]);
}
export function turnOf(from, to) {
  if (from == null || to == null) return null;
  const d = (to - from + 540) % 360 - 180;
  return Math.abs(d) < 25 ? 'rechtdoor' : Math.abs(d) > 150 ? 'omkeren' : d > 0 ? 'rechts' : 'links';
}
function build(res, o, from, to) {
  const { E } = N, raw = [];
  const lead = res.from;
  res.path.forEach((i, q) => {
    const e = E[i], s0 = !q && lead?.e === i ? lead.s : undefined, s1 = q === res.path.length - 1 && res.to.e === i ? res.to.s : undefined;
    const pts = trace(e, s0, s1).map(p => [p[0], p[1], p[2], e.rank]), w = s0 == null && s1 == null ? { m: e.m, t: e.t, up: e.up, dn: e.dn } : measure(pts, e.rank);
    raw.push({ e, pts, ...w });
  });
  // aan elkaar: zelfde piste of lift = één stap
  const steps = [];
  let cur = null;
  const add = (s, w) => { s.pts = s.pts.concat(s.pts.length ? w.pts.slice(1) : w.pts); s.m += w.m; s.t += w.t; s.up += w.up; s.dn += w.dn; };
  let pend = []; // schuifstukjes horen bij de volgende stap
  for (const w of raw) {
    const { e } = w;
    if (e.k === GLIDE) { if (cur?.type === 'run') add(cur, w); else pend.push(w); continue; }
    if (e.k === WALK) { cur = cur?.type === 'walk' ? cur : { type: 'walk', pts: [], m: 0, t: 0, up: 0, dn: 0 }; for (const p of pend) add(cur, p); pend = []; if (!steps.includes(cur)) steps.push(cur); add(cur, w); continue; }
    if (e.k === UP || e.k === DOWN) {
      const l = N.lifts[e.i];
      cur = { type: 'lift', id: l.id, label: l.label, lift: l.t, up_: e.k === UP, ask: e.k === DOWN && l.down === 2, pts: [], m: 0, t: 0, up: 0, dn: 0, ids: [l.id] };
      for (const p of pend) add(cur, p);
      pend = []; steps.push(cur); add(cur, w);
      cur.wait = l.wait;
      continue;
    }
    const r = N.runs[e.i], same = cur?.type === 'run' && (cur.key === r.key && (r.named || cur.rank === r.rank));
    if (!same) { cur = { type: 'run', key: r.key, id: r.id, label: r.label, num: r.num, named: r.named, rank: r.rank, diff: r.diff, pts: [], m: 0, t: 0, up: 0, dn: 0, ids: [], parts: [0, 0, 0, 0] }; for (const p of pend) add(cur, p); pend = []; steps.push(cur); }
    add(cur, w);
    cur.parts[r.rank] += w.m;
    if (!cur.ids.includes(r.id)) cur.ids.push(r.id);
  }
  if (pend.length) { const s = steps[steps.length - 1]; for (const p of pend) if (s) add(s, p); }
  // een paar passen naar de lift is geen stap
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i].type === 'walk' && steps[i].m < 20 && steps.length > 1) steps.splice(i, 1);
  // korte naamloze overgangen (< 120 m) en snippers van een andere piste (< 50 m) horen bij de piste ernaast; hun kleur blijft in parts staan
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (s.type !== 'run' || s.m >= (s.named ? 50 : 120)) continue;
    const a = steps[i + 1]?.type === 'run' ? steps[i + 1] : null, b = steps[i - 1]?.type === 'run' ? steps[i - 1] : null, t = a || b;
    if (!t) continue;
    t.pts = t === a ? s.pts.concat(t.pts.slice(1)) : t.pts.concat(s.pts.slice(1));
    for (const k of ['m', 't', 'up', 'dn']) t[k] += s[k];
    s.parts.forEach((v, k) => { t.parts[k] += v; });
    t.ids = t === a ? s.ids.concat(t.ids) : t.ids.concat(s.ids);
    steps.splice(i, 1); i = Math.max(-1, i - 2);
  }
  for (let i = 1; i < steps.length; i++) { // na het samenvoegen kan dezelfde piste twee keer achter elkaar staan
    const a = steps[i - 1], b = steps[i];
    if (a.type === 'run' && b.type === 'run' && a.key === b.key && a.named) {
      a.pts = a.pts.concat(b.pts.slice(1)); for (const k of ['m', 't', 'up', 'dn']) a[k] += b[k];
      b.parts.forEach((v, k) => { a.parts[k] += v; }); a.ids = [...new Set(a.ids.concat(b.ids))];
      steps.splice(i--, 1);
    }
  }
  const res2 = { ok: true, level: o.level, prefer: o.prefer, from: from.label, to: to.label, steps: [], s: 0, m: 0, up: 0, down: 0, lifts: 0 };
  const unknown = [], hard = new Map(), limit = LEVELS[o.level].max;
  let hardest = null, at = 0;
  steps.forEach((s, i) => {
    const prev = steps[i - 1], hd = heading(s.pts), x = { i, type: s.type, id: s.id || null, ids: s.ids || [], label: s.label || 'Lopen', m: Math.round(s.m), s: Math.round(s.t), up: Math.round(s.up), down: Math.round(s.dn) };
    x.coords = s.pts.map(p => [+toLon(p[0]).toFixed(6), +toLat(p[1]).toFixed(6), Math.round(p[2])]);
    x.turn = prev ? turnOf(heading(prev.pts, true), hd) : null;
    x.heading = hd == null ? null : Math.round(hd);
    if (s.type !== 'walk') {
      const u = s.ids.filter(k => !o.isOpen(k));
      x.status = u.length ? 'unknown' : 'open';
      if (u.length) unknown.push(x.label);
    }
    if (s.type === 'lift') { x.t = s.lift; x.dir = s.up_ ? 'up' : 'down'; x.ask = s.ask; x.wait = s.wait; res2.lifts++; if (s.up_) res2.up += s.up; else res2.liftDown = (res2.liftDown || 0) + Math.round(s.dn); }
    if (s.type === 'run') {
      const top = s.parts.reduce((b, v, k) => v > 15 ? k : b, 0), main = s.parts.indexOf(Math.max(...s.parts));
      x.cc = []; // [vanaf welk punt, kleur]
      s.pts.forEach((p, q) => { const c = COLORS[p[3]]; if (q && c && x.cc[x.cc.length - 1]?.[1] !== c) x.cc.push([x.cc.length ? q - 1 : 0, c]); });
      x.num = s.num; x.c = COLORS[main]; x.max = COLORS[Math.max(top, main)]; x.steep = steepest(s.pts); x.diff = s.diff; // kleur op de kaart, ook bij een skiroute
      x.parts = Object.fromEntries(s.parts.map((v, k) => [COLORS[k], Math.round(v)]).filter(v => v[1]));
      res2.m += s.m; res2.down += s.dn;
      s.parts.forEach((v, k) => { if (k > limit && v >= 1) { const g = hard.get(x.label + k) || { label: x.label, num: x.num, c: COLORS[k], m: 0, steep: x.steep }; g.m += v; hard.set(x.label + k, g); } });
      const h = { label: x.label, num: x.num, c: x.max, m: Math.round(s.parts[Math.max(top, main)]), steep: x.steep }, w = Math.max(top, main) * 1000 + x.steep;
      if (!hardest || w > hardest.w) hardest = { ...h, w };
    }
    x.at = Math.round(at); at += s.m;
    res2.s += s.t;
    res2.steps.push(x);
  });
  const k = res.to, tail = k.d || 0;
  Object.assign(res2, { s: Math.round(res2.s + tail * 1.2), m: Math.round(res2.m), up: Math.round(res2.up), down: Math.round(res2.down), total: Math.round(at) });
  if (hardest) delete hardest.w;
  res2.hardest = hardest;
  res2.harder = [...hard.values()].map(h => ({ ...h, m: Math.round(h.m) })); // stukken zwaarder dan gevraagd
  res2.unknown = [...new Set(unknown)];
  res2.end = to.x != null ? { lon: toLon(to.x), lat: toLat(to.y), walk: Math.round(tail) } : null;
  res2.start = lead?.d > 1 ? { walk: Math.round(lead.d) } : null;
  return res2;
}

// ------------------------------------------------------------------ route
/**
 * route({ from, to, level = 'gemiddeld', prefer = 'fast'|'ski', closed, open })
 * closed / open: Set, array of { id: true } met kaart-id's; niet in beide = status onbekend (mag, maar staat in unknown).
 * Gelukt: { ok: true, steps, s, m, up, down, lifts, hardest, harder, unknown, end }.
 * end.walk / start.walk = meters van of naar de route, hemelsbreed en niet over de piste.
 * Mislukt: { ok: false, reason: 'closed'|'too_hard'|'not_connected'|'off_piste'|'unknown_place', text, closed?, needs?, alternatives: [...] }.
 */
export function route({ from, to, level = 'gemiddeld', prefer = 'fast', closed, open } = {}) {
  if (!N) throw new Error('eerst load(net)');
  if (!LEVELS[level]) level = 'gemiddeld';
  const isShut = asTest(closed), isOpen = asTest(open), memo = new Map();
  // LiftRadar is niet aan elk kaartstuk gekoppeld: zijn alle bekende stukken van een piste dicht, dan geldt dat ook voor de rest van die piste
  const shut = id => {
    if (isShut(id)) return true;
    if (memo.has(id)) return memo.get(id);
    const f = N.byId.get(id)?.fam, v = !!f && f.length > 1 && !isOpen(id) && f.some(r => isShut(r.id)) && !f.some(r => isOpen(r.id));
    memo.set(id, v);
    return v;
  };
  const o = { level, prefer, shut, isOpen };
  const F = resolve(from, true), T = resolve(to, false);
  if (F.err || T.err) return { ok: false, reason: 'unknown_place', text: F.err || T.err, alternatives: [] };
  if (!F.at.length) return { ok: false, reason: 'off_piste', text: 'Je bent te ver van een piste of lift. Routes lopen alleen over pisten en liften.', near: nearInfo(from), alternatives: [] };
  if (!T.at.length) return { ok: false, reason: 'off_piste', text: `${T.label} ligt niet bij een piste of lift.`, alternatives: nearestTo(F, T, o) };
  const tight = (opt, goals = T.at) => {
    const r = search(F.at, goals, opt);
    return r.ok ? build(r, opt, F, T) : r;
  };
  const fits = r => r.ok && r.harder.reduce((a, h) => a + h.m, 0) <= LEVELS[level].short;
  // de bestemming zelf kan dicht of te moeilijk zijn
  const self = T.kind === 'lift' ? [T.id] : T.kind === 'run' ? [...T.ids] : [], shutSelf = self.length && self.every(o.shut);
  const pick = opt => {
    const r = tight(opt);
    if (r.ok || !T.later) return r;
    const l = tight(opt, T.later); // bovenaan niet te bereiken: dan halverwege invoegen
    if (l.ok) l.joins = true;
    return l;
  };
  const r = pick(o), selfHard = T.rank > LEVELS[level].max;
  if (fits(r) && !shutSelf && !selfHard) return r;
  // waarom niet?
  const none = () => false, free = pick({ ...o, shut: none, hard: true });
  const fail = { ok: false, from: F.label, to: T.label, alternatives: [] };
  if (!free.ok) {
    const alt = transfer(F, T, o);
    return { ...fail, reason: 'not_connected', text: `${T.label} is vanaf hier niet met pisten en liften verbonden.`, alternatives: [...alt, ...(alt.length ? [] : nearestTo(F, T, o))] };
  }
  const openHard = pick({ ...o, hard: true }), shutEasy = pick({ ...o, shut: none });
  const needs = x => x.harder.map(h => ({ ...h }));
  if (shutSelf) return { ...fail, reason: 'closed', closed: self.map(nameOf), text: `${T.label} is dicht.`, alternatives: [...nearestTo(F, T, o)] };
  if (openHard.ok && !shutSelf) {
    const n = needs(openHard), byShut = fits(shutEasy);
    if (selfHard && !n.some(h => h.label === T.label)) n.push({ label: T.label, num: N.byId.get(T.id).num, c: COLORS[T.rank], m: Math.round(T.len) });
    return {
      ...fail, reason: byShut && !selfHard ? 'closed' : 'too_hard', needs: n,
      closed: byShut ? blocked(shutEasy, o) : [],
      text: byShut && !selfHard ? `De route van niveau ${LEVELS[level].n.toLowerCase()} is dicht (${some(blocked(shutEasy, o))}). Het kan alleen over ${list(n)}.` : selfHard && n.length === 1 && n[0].label === T.label ? `${T.label} is ${n[0].c === 'route' ? 'een skiroute' : n[0].c}: zwaarder dan niveau ${LEVELS[level].n.toLowerCase()}.` : `Dit kan niet op niveau ${LEVELS[level].n.toLowerCase()}: ${list(n)}.`,
      alternatives: [{ kind: 'harder', route: openHard }, ...nearestTo(F, T, o)],
    };
  }
  const b = blocked(free, o);
  return { ...fail, reason: 'closed', closed: b, text: `Geen open route naar ${T.label}. Dicht: ${some(b)}.`, alternatives: nearestTo(F, T, o) };
}
const nearInfo = p => { const q = XY(p.poi || p.place || p); return q ? snapTo(toLon(q[0]), toLat(q[1]), { max: 3000 }) : null; };
const some = l => l.length > 3 ? `${l.slice(0, 2).join(', ')} en nog ${l.length - 2}` : l.join(', ');
const nameOf = id => N.byId.get(id)?.label || id;
const list = n => n.slice(0, 3).map(h => `${h.label} (${h.c === 'route' ? 'skiroute' : h.c}${h.m ? `, ${h.m < 1000 ? Math.round(h.m / 10) * 10 + ' m' : (h.m / 1000).toFixed(1).replace('.', ',') + ' km'}` : ''})`).join(', ') || 'een zwaardere piste';
const blocked = (r, o) => [...new Set(r.steps.flatMap(s => s.ids.filter(o.shut).map(nameOf)))];
/** Verst haalbare plek in de richting van het doel: het liftstation of piste-einde dat het dichtst bij het doel ligt (hemelsbreed). */
function nearestTo(F, T, o) {
  o = { ...o, strict: true };
  const x = T.x ?? N.X[T.at[0]?.n], y = T.y ?? N.Y[T.at[0]?.n];
  if (x == null) return [];
  const { D } = search(F.at, [], o), c = [];
  const got = reachedNodes(D, F);
  for (const l of N.lifts) for (const n of [l.b, l.top]) if (got[n]) c.push([Math.hypot(N.X[n] - x, N.Y[n] - y), n, l]);
  c.sort((a, b) => a[0] - b[0]);
  const s = snapNode(F);
  if (!c.length || s != null && Math.hypot(N.X[s] - x, N.Y[s] - y) <= c[0][0]) return [];
  const [d, n, l] = c[0], r = search(F.at, [{ n, d: 0 }], o);
  return r.ok ? [{ kind: 'nearest', to: { lift: l.id, at: n === l.b ? 'bottom' : 'top' }, label: `${l.label} ${n === l.b ? 'dal' : 'berg'}`, m: Math.round(d), route: build(r, o, F, { label: l.label }) }] : [];
}
const snapNode = F => F.at.find(a => a.n != null)?.n ?? null;
function reachedNodes(D, F) {
  const g = new Uint8Array(N.n);
  for (let i = 0; i < D.length; i++) if (D[i] < Infinity) g[N.E[i].b] = 1;
  for (const f of F.at) if (f.n != null) g[f.n] = 1;
  return g;
}
/** Twee losse gebieden: het kortste stuk tussen een dalstation hier en een dalstation daar. Met de skibus of te voet, buiten de pisten om. */
function transfer(F, T, o) {
  const got = reachedNodes(search(F.at, [], o).D, F), back = reverse(T.at.concat(T.later || []), o), A = [], B = [];
  for (const l of N.lifts) { if (got[l.b] && l.t !== 'magic_carpet' && l.t !== 'rope_tow') A.push(l); if (back[l.b]) B.push(l); }
  let best = null;
  for (const a of A) for (const b of B) {
    const d = Math.hypot(N.X[a.b] - N.X[b.b], N.Y[a.b] - N.Y[b.b]);
    if (!best || d < best.d) best = { d, a, b };
  }
  if (!best) return [];
  const { d, a, b } = best, r1 = search(F.at, [{ n: a.b, d: 0 }], o), r2 = search([{ n: b.b, d: 0 }], T.at, o);
  return [{
    kind: 'transfer', to: { lift: a.id, at: 'bottom' }, m: Math.round(d), leave: a.label, board: b.label, at: [toLon(N.X[a.b]), toLat(N.Y[a.b])], next: [toLon(N.X[b.b]), toLat(N.Y[b.b])],
    text: `Ga naar het dalstation van ${a.label}, daarna met de bus of te voet naar ${b.label} (${d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'} hemelsbreed).`,
    route: r1.ok ? build(r1, o, F, { label: a.label }) : null, then: r2.ok ? build(r2, o, { label: b.label }, T) : null,
  }];
}
function reverse(goals, o) {
  const g = new Uint8Array(N.n), q = [], { E, inn } = N, cost = price(o);
  const see = n => { if (!g[n]) { g[n] = 1; q.push(n); } };
  for (const t of goals) see(t.n != null ? t.n : E[t.e].a);
  while (q.length) { const n = q.pop(); for (let i = inn.head[n]; i < inn.head[n + 1]; i++) { const e = E[inn.list[i]]; if (cost(e) < Infinity) see(e.a); } }
  return g;
}

// ------------------------------------------------------------------ naar het dal
let bases = null;
/** Dalstations: grotere liften die bij een dorp beginnen, en niet halverwege waar de lift uit het dal boven komt. */
function valleyLifts() {
  if (bases?.N === N) return bases.l;
  const towns = N.poi.filter(f => f.properties.k === 'place' && f.properties.s <= 2).map(f => [f.properties.n, ...XY(f)]), tops = N.lifts.filter(l => l.zt - l.zb > 250), l = [];
  for (const q of N.lifts) {
    const big = q.t === 'gondola' || q.t === 'cable_car';
    if (!q.n || q.zb > 1700 || q.zt - q.zb < 200 || !big && q.t !== 'chair_lift') continue;
    const x = N.X[q.b], y = N.Y[q.b], t = towns.map(p => [Math.hypot(p[1] - x, p[2] - y), p[0]]).sort((a, b) => a[0] - b[0])[0];
    if (!t || t[0] > (big ? 1200 : 600) || tops.some(o => o !== q && Math.hypot(N.X[o.top] - x, N.Y[o.top] - y) < 250)) continue;
    l.push({ l: q, town: t[1] });
  }
  bases = { N, l };
  return l;
}
/** Alle dalstations die je vanaf hier kunt halen, snelste eerst: [{ lift, label, town, a, z, lon, lat, route }]. Zelfde opties als route(). shut: [{ town, text }] = nu alleen niet omdat er iets dicht is. */
export function valley(o) {
  if (!N) throw new Error('eerst load(net)');
  const c = [], shut = [];
  for (const { l, town } of valleyLifts()) {
    const r = route({ ...o, to: { lift: l.id, at: 'bottom' } });
    if (r.ok) c.push({ lift: l.id, label: l.label, town, a: l.a, z: l.zb, lon: toLon(N.X[l.b]), lat: toLat(N.Y[l.b]), route: r });
    else if (r.reason === 'closed') shut.push({ town, text: r.text });
  }
  c.sort((p, q) => p.route.s - q.route.s);
  const o2 = c.filter((p, i) => !c.slice(0, i).some(q => Math.hypot(toX(p.lon) - toX(q.lon), toY(p.lat) - toY(q.lat)) < 250)); // twee liften op dezelfde plek = één dalstation
  o2.shut = shut.filter((p, i) => !c.some(q => q.town === p.town) && shut.findIndex(q => q.town === p.town) === i);
  return o2;
}
/** Coördinaten van een begin of doel, zoals route() het opvat. */
export function spot(p) { const r = resolve(p, true), a = r.at?.[0]; return r.x != null ? [toLon(r.x), toLat(r.y)] : a ? [toLon(N.X[a.n]), toLat(N.Y[a.n])] : null; }
/** Kan een route hier beginnen: op of bij een piste, bij een station, of in het dal vlak bij een grote lift? */
export const canStart = p => !!resolve(p, true).at?.length;
/** Is dit een lift die in het dal begint? */
export const fromValley = id => valleyLifts().some(q => q.l.id === id);
/** Dalstations: [{ lift, label, town, a, lon, lat, m hemelsbreed van at, shut }], dichtstbij eerst; zonder plek op naam. */
export function stations(at, closed) {
  const shut = asTest(closed), l = valleyLifts().map(({ l, town }) => ({ lift: l.id, label: l.label, town, a: l.a, lon: toLon(N.X[l.b]), lat: toLat(N.Y[l.b]), m: at ? Math.round(Math.hypot(toX(at[0]) - N.X[l.b], toY(at[1]) - N.Y[l.b])) : null, shut: shut(l.id) }));
  l.sort((a, b) => a.shut - b.shut || (at ? a.m - b.m : a.town.localeCompare(b.town)));
  return l.filter((p, i) => !l.slice(0, i).some(q => Math.hypot(toX(p.lon) - toX(q.lon), toY(p.lat) - toY(q.lat)) < 250));
}
/**
 * Waar begin je als je nog niet bij een piste of lift bent? Dalstations vanwaar het doel op dit niveau te bereiken is, beste eerst:
 * weinig reizen (hemelsbreed, 12 m/s), een korte route, en liever een lift waarvan bekend is dat hij open is.
 * Lukt het nergens, dan het station waar het het minst aan schort, met in route de reden. [] = geen dalstations.
 */
export function starts({ at, to, level = 'gemiddeld', prefer = 'fast', closed, open }) {
  const all = stations(at, closed), any = all.some(b => !b.shut) ? all.filter(b => !b.shut) : all, isOpen = asTest(open), o = { level, prefer, shut: asTest(closed), isOpen }, T = resolve(to, false), goals = (T.at || []).concat(T.later || []);
  const rank = opt => any.map(b => ({ b, r: goals.length ? search([{ n: N.byId.get(b.lift).b, d: 0 }], goals, opt) : { ok: false } })).filter(q => q.r.ok).map(q => ({ ...q.b, cost: q.r.cost + (q.b.m || 0) / 12 + (isOpen(q.b.lift) ? 0 : 600) })).sort((a, b) => a.cost - b.cost);
  const way = b => ({ ...b, route: route({ from: { lift: b.lift, at: 'bottom' }, to, level, prefer, closed, open }) }), good = [];
  for (const b of rank(o).slice(0, 6)) { const q = way(b); if (q.route.ok) good.push(q); if (good.length === 4) break; }
  if (good.length) return good;
  const next = rank({ ...o, hard: true })[0] || rank({ ...o, hard: true, shut: () => false })[0] || any[0];
  return next ? [way(next)] : [];
}
/** Alle stukken van de piste waar je op staat, of []. Is die dicht, dan moet je er toch af kunnen. */
export function under(lon, lat) { const q = snapTo(lon, lat, { max: 60 }), f = q?.on === 'run' && N.byId.get(q.id); return f ? family(f).map(r => r.id) : []; }
/** Dichtstbijzijnde dalstation bij een plek, voor een beginpunt langs de weg: { lift, label, m } of null. */
export function baseNear(lon, lat, max = 1500) {
  let b = null;
  for (const l of N.lifts) { const m = Math.hypot(toX(lon) - N.X[l.b], toY(lat) - N.Y[l.b]); if (m <= max && l.t !== 'magic_carpet' && l.t !== 'rope_tow' && (!b || m < b.m)) b = { lift: l.id, label: l.label, m: Math.round(m) }; }
  return b;
}

// ------------------------------------------------------------------ onderweg
const live = new WeakMap();
const mText = m => m >= 950 ? (m / 1000).toFixed(1).replace('.', ',') + ' kilometer' : (m >= 300 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10)) + ' meter';
const stepName = s => rawName(s).replace(/;\s*/g, ' en '); // piste met twee nummers
const rawName = s => /^(Blauwe|Rode|Zwarte) piste$|^Skiroute$/.test(s.label) ? 'de ' + s.label.toLowerCase() : s.type === 'lift' ? s.label : s.type === 'walk' ? 'een stukje lopen' : s.num && s.label.startsWith(s.num + ' ') ? `piste ${s.num}, ${s.label.slice(s.num.length + 1)}` : s.label.charAt(0).toLowerCase() + s.label.slice(1);
/** 'Begin bij de Penkenbahn', 'bij piste 34, Harakiri'. */
export const atText = s => (s.type === 'lift' ? (/(bahn|lift|jet|express)( [IVX]+)?$/i.test(s.label) ? 'de ' : '') + s.label : stepName(s));
/** Wat je zegt of toont bij het begin van een stap. */
export function stepText(s) {
  if (s.type === 'lift') return s.dir === 'down' ? `Neem ${s.label} naar beneden` : `Neem ${s.label}`;
  if (s.type === 'walk') return 'Loop een stukje';
  return ({ links: 'Links naar ', rechts: 'Rechts naar ', omkeren: 'Keer om naar ' }[s.turn] || 'Volg ') + stepName(s);
}
export const resetTrack = r => live.delete(r);
function begin(r) {
  const px = [], py = [], ps = [], from = [], to = [];
  let s = 0;
  for (const st of r.steps) {
    from.push(s);
    st.coords.forEach((c, i) => {
      const x = toX(c[0]), y = toY(c[1]), n = px.length;
      if (n) s += Math.hypot(x - px[n - 1], y - py[n - 1]);
      if (i || !n) { px.push(x); py.push(y); ps.push(s); } else { px.push(x); py.push(y); ps.push(s); }
    });
    to.push(s);
  }
  const tol = r.steps.map(st => st.type === 'run' ? Math.max(35, ...st.ids.map(id => N?.byId.get(id)?.half || 0)) + 12 : st.type === 'lift' ? 45 : 55);
  const w = { px, py, ps, from, to, tol, len: s, s: null, t: null, step: 0, bad: 0, badT: null, good: 0, off: false, back: 0, said: new Set(), out: null };
  live.set(r, w);
  return w;
}
/**
 * Volger. Geef elke meting door: { lat, lon, acc?, speed?, t? } (t in ms). De stand hoort bij het route-object; een nieuwe route begint opnieuw.
 * Geeft { step, now, next, toNext m, turn, left m, leftS s, off, offBy m, arrived, heading, at: [lon, lat], weak, say } terug.
 * toNext = meters tot het eind van deze stap (de afslag of de lift). say = tekst die nu gezegd mag worden, elke tekst komt één keer; cue = soort: start, voor, nu, off of end.
 */
export function track(r, fix) {
  const w = live.get(r) || begin(r), acc = fix.acc ?? 10, x = toX(fix.lon), y = toY(fix.lat);
  if (!r.steps.length) return { step: 0, now: null, next: null, toNext: 0, left: 0, leftS: 0, off: false, offBy: 0, arrived: true, say: null, cue: null };
  if (acc > 80 && w.out) return { ...w.out, weak: true, say: null, cue: null }; // te onnauwkeurig: niets veranderen
  const dt = w.t != null && fix.t != null ? Math.max(0, Math.min(3600, (fix.t - w.t) / 1000)) : 1;
  if (fix.t != null) w.t = fix.t;
  // plek op de route: dichtbij, en in de tijd haalbaar vanaf de vorige plek (een route kan onder zijn eigen lift door lopen)
  let best = Infinity, bs = 0, bd = 0, bx = 0, by = 0;
  const { px, py, ps } = w, far = 25 * dt + 60;
  for (let i = 1; i < px.length; i++) {
    const dx = px[i] - px[i - 1], dy = py[i] - py[i - 1], L = dx * dx + dy * dy;
    let f = L ? ((x - px[i - 1]) * dx + (y - py[i - 1]) * dy) / L : 0;
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    const X = px[i - 1] + f * dx, Y = py[i - 1] + f * dy, d = Math.hypot(x - X, y - Y), s = ps[i - 1] + f * (ps[i] - ps[i - 1]);
    const j = w.s == null ? s * .004 : s < w.s ? Math.max(0, w.s - s - 25) * .25 : Math.max(0, s - w.s - far) * .2;
    if (d + j < best) { best = d + j; bs = s; bd = d; bx = X; by = Y; }
  }
  let k = w.step;
  const tolAt = s => { let i = 0; while (i < r.steps.length - 1 && w.to[i] <= s) i++; return w.tol[i] + Math.min(60, acc) * .7; }, tol = tolAt(bs);
  if (bd <= tol) {
    if (w.s == null || bs >= w.s) { w.s = bs; w.back = 0; } else if (w.s - bs > 60 && ++w.back >= 6) { w.s = bs; w.back = 0; k = 0; } // echt teruggegaan
    w.good++; w.bad = 0; w.badT = null;
    if (w.off && w.good >= 3) w.off = false;
  } else {
    w.good = 0; w.bad += 1;
    if (w.badT == null) w.badT = fix.t ?? null;
    const sec = fix.t != null && w.badT != null ? (fix.t - w.badT) / 1000 : w.bad;
    if (w.bad >= 4 && (sec >= 8 || bd > tol + 120 && sec >= 4)) w.off = true;
  }
  if (w.s == null) w.s = bs;
  while (k < r.steps.length - 1 && w.s >= w.to[k] + (r.steps[k + 1].type === 'lift' ? 15 : 8)) k++;
  w.step = k;
  const now = r.steps[k], next = r.steps[k + 1] || null, toNext = Math.max(0, w.to[k] - w.s), left = Math.max(0, w.len - w.s);
  const part = Math.min(1, toNext / Math.max(1, w.to[k] - w.from[k])), leftS = Math.round(now.s * part + r.steps.slice(k + 1).reduce((a, q) => a + q.s, 0));
  const z = px.length - 1, arrived = !w.off && (left < 25 || left < 150 && Math.hypot(x - px[z], y - py[z]) < 25 + Math.min(40, acc));
  // richting: naar een punt iets verderop, of terug naar de route
  let hx = bx, hy = by;
  if (!w.off) { let i = 1; while (i < ps.length - 1 && ps[i] < w.s + 60) i++; hx = px[i]; hy = py[i]; }
  let say = null, cue = null;
  const once = (key, text) => { if (!say && !w.said.has(key)) { w.said.add(key); say = text; cue = key.replace(/\d+$/, ''); } };
  const soon = Math.max(120, (fix.speed || 0) * 14);
  if (w.off) { once('off', 'Je bent van de route af.'); } else {
    w.said.delete('off');
    if (arrived) once('end', 'Je bent er.');
    else if (next && toNext <= 45) { w.said.add('voor' + (k + 1)); once('nu' + (k + 1), stepText(next) + '.'); }
    else if (next && now.type !== 'lift' && toNext <= soon) once('voor' + (k + 1), `Over ${mText(toNext)}: ${stepText(next).replace(/^./, c => c.toLowerCase())}.`);
    else if (w.said.size === 0) once('start', stepText({ ...now, turn: null }) + '.');
  }
  return (w.out = {
    step: k, now, next, toNext: Math.round(toNext), turn: next ? next.turn : null, left: Math.round(left), leftS, off: w.off, offBy: Math.round(bd), arrived,
    heading: Math.round(bearing([x, y], [hx, hy])), at: [toLon(bx), toLat(by)], weak: false, say, cue,
  });
}

// Bakt web/data/lanes.json: pisten en liften die (bijna) over elkaar lopen schuiven op het scherm uit elkaar, zoals metrolijnen.
// Draai dit na build_data.py. Verandert niets aan runs.geojson en lifts.geojson; de id's blijven gelijk.
//
// Per band (heel zoomniveau, a = 10 en lager, f = 15 en hoger) een eigen verschoven lijn. De kaart kiest met een filter de band van dat moment:
// zo is elke lijn echt vloeiend, blijft een stippellijn heel, en klopt de tik. Zelfde vorm in meer banden = één keer in het bestand.
// run/lift: [id, banden, lijn]. bridge: stuk van de bovenste piste op een kruising. num: waar nummers en pijltjes mogen staan (niet op een kruising).
// lijn = [lon, lat, dlon, dlat, ...] in 1e-6 graad, of 0 voor de lijn uit runs.geojson zelf.
import fs from 'node:fs';
import path from 'node:path';
import { toX, toY, toLon, toLat } from '../web/js/geo.js';
import { runName, runLabel, diffOf } from '../web/js/names.js';
const DATA = path.join(import.meta.dirname, '../web/data'), read = f => JSON.parse(fs.readFileSync(path.join(DATA, f))).features;
const B = 'abcdef', Z = [10.4, 11.4, 12.4, 13.4, 14.4, 15.4], MPP = Z.map(z => 40075016.7 * Math.cos(47.2 * Math.PI / 180) / 512 / 2 ** z);
const GAP = { run: [2.8, 4.2, 5.6, 7.2, 9.2, 12], lift: [3.2, 4.2, 6, 8, 9.5, 10.5] }; // zo ver uit elkaar, in px
const STEP = 10, MAXT = 90, ANG = Math.sin(25 * Math.PI / 180);
const RANK = { route: 0, blauw: 1, rood: 2, zwart: 3 };

function prepare(features, kind) {
  const L = [];
  for (const f of features) {
    if (f.geometry.type !== 'LineString') continue;
    const c = f.geometry.coordinates.slice();
    if (kind === 'run' && c[0].length > 2 && c[0][2] < c[c.length - 1][2]) c.reverse(); // zelfde regel als data.js
    const p = f.properties, xy = c.map(q => [toX(q[0]), toY(q[1])]), m = [0];
    for (let i = 1; i < xy.length; i++) m.push(m[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
    L.push({ id: p.id, xy, m, len: m[m.length - 1], key: kind === 'run' ? [p.a, runName(p).r || runLabel(p), diffOf(p)].join('|') : p.id, rank: kind === 'run' ? RANK[diffOf(p)] : 0, i: L.length });
  }
  for (const l of L) { // meetpunten elke 10 m, met richting
    l.s = [];
    const n = Math.max(1, Math.round(l.len / STEP));
    let k = 1;
    for (let q = 0; q <= n; q++) {
      const d = l.len * q / n; while (k < l.m.length - 1 && l.m[k] < d) k++;
      const t = (d - l.m[k - 1]) / Math.max(1e-6, l.m[k] - l.m[k - 1]), a = l.xy[k - 1], b = l.xy[k], h = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      l.s.push({ d, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ux: (b[0] - a[0]) / h, uy: (b[1] - a[1]) / h });
    }
    // richting over 30 m: een kaartpunt met een knikje mag de kant niet laten omslaan
    const s = l.s, u = s.map((_, i) => { const a = s[Math.max(0, i - 2)], b = s[Math.min(s.length - 1, i + 2)], h = Math.hypot(b.x - a.x, b.y - a.y) || 1; return [(b.x - a.x) / h, (b.y - a.y) / h]; });
    s.forEach((q, i) => { [q.ux, q.uy] = u[i]; });
  }
  return L;
}
/** Volgende stuk van dezelfde piste: daar loopt de verschuiving gewoon door. */
function links(L) {
  const at = new Map(), k = (p, key) => `${Math.round(p[0])},${Math.round(p[1])}|${key}`;
  for (const l of L) { l.next = l.prev = null; const q = k(l.xy[0], l.key); if (!at.has(q)) at.set(q, l); }
  for (const l of L) { const n = at.get(k(l.xy[l.xy.length - 1], l.key)); if (n && n !== l && !n.prev) { l.next = n; n.prev = l; } }
}
function lanes(L, gap) {
  const C = MAXT, grid = new Map(), cell = (x, y) => `${Math.floor(x / C)},${Math.floor(y / C)}`;
  for (const l of L) l.s.forEach((p, j) => { const k = cell(p.x, p.y); (grid.get(k) || grid.set(k, []).get(k)).push([l, j]); });
  // buren: per meetpunt de dichtste plek van elke andere lijn die dezelfde kant op loopt, met zijdelingse afstand (+ = rechts van mij)
  for (const l of L) for (const p of l.s) {
    const best = new Map(), gx = Math.floor(p.x / C), gy = Math.floor(p.y / C);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (const [o, j] of grid.get(`${x},${y}`) || []) {
      if (o === l || o === l.next || o === l.prev) continue;
      const q = o.s[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d > MAXT || Math.abs(p.ux * q.uy - p.uy * q.ux) > ANG || Math.abs(dx * p.ux + dy * p.uy) > STEP) continue;
      if (!best.has(o) || d < best.get(o).d) best.set(o, { d, lat: dx * p.uy - dy * p.ux, same: p.ux * q.ux + p.uy * q.uy > 0, j });
    }
    p.near = best;
  }
  // vaste kant per gedeeld stuk: kruipen twee lijnen even over elkaar, dan houden ze hun eigen spoor
  for (const l of L) {
    const open = new Map();
    const shut = r => { const s = r.sum === 0 || Math.abs(r.sum / r.n) < .5 ? (l.i < r.o.i ? 1 : -1) * (l.i < r.o.i || r.same ? 1 : -1) : Math.sign(r.sum); for (const e of r.e) e.side = s; };
    l.s.forEach((p, i) => {
      for (const [o, e] of p.near) { const r = open.get(o) || open.set(o, { o, n: 0, sum: 0, e: [], same: e.same }).get(o); r.n++; r.sum += e.lat; r.e.push(e); r.last = i; }
      for (const [o, r] of open) if (i - r.last > 4) { shut(r); open.delete(o); }
    });
    for (const r of open.values()) shut(r);
  }
  for (const l of L) for (const p of l.s) {
    p.o = Z.map((_, zi) => {
      const w = gap[zi], mpp = MPP[zi], T = Math.min(MAXT, w * mpp * 1.15);
      const row = [{ x: 0, me: 1, i: l.i }];
      for (const [o, e] of p.near) if (e.d <= T) row.push({ x: e.side * Math.max(.02, e.lat * e.side) / mpp, i: o.i });
      if (row.length < 2) return 0;
      row.sort((a, b) => a.x - b.x || a.i - b.i);
      // zo weinig mogelijk schuiven met minstens w px ertussen (isotone regressie)
      const B = [];
      row.forEach((r, i) => { B.push({ v: r.x - i * w, n: 1 }); while (B.length > 1 && B[B.length - 2].v > B[B.length - 1].v) { const b = B.pop(), a = B[B.length - 1]; a.v = (a.v * a.n + b.v * b.n) / (a.n + b.n); a.n += b.n; } });
      const y = B.flatMap(b => Array(b.n).fill(b.v)).map((v, i) => v + i * w), me = row.findIndex(r => r.me);
      return Math.max(-1.6 * w, Math.min(1.6 * w, y[me] - row[me].x));
    });
  }
  // vloeiend maken langs de lijn, door over de grens met het volgende stuk, en naar nul op een echt eind
  for (const l of L) {
    const chain = [], pre = l.prev?.s.slice(-40) || [], post = l.next?.s.slice(0, 40) || [];
    chain.push(...pre, ...l.s, ...post);
    const all = [...pre.map(p => p.d - l.prev.len), ...l.s.map(p => p.d), ...post.map(p => p.d + l.len)];
    l.s.forEach((p, i) => {
      p.q = Z.map((_, zi) => {
        const R = Math.max(30, 13 * MPP[zi]); let s = 0, n = 0;
        for (let j = i + pre.length, d; j >= 0 && (d = Math.abs(all[j] - p.d)) < R; j--) { const g = 1 - d / R; s += g * chain[j].o[zi]; n += g; }
        for (let j = i + pre.length + 1, d; j < chain.length && (d = Math.abs(all[j] - p.d)) < R; j++) { const g = 1 - d / R; s += g * chain[j].o[zi]; n += g; }
        const E = 7 * MPP[zi], end = Math.min(l.prev ? 1 : p.d / E, l.next ? 1 : (l.len - p.d) / E, 1);
        return s / n * end;
      });
    });
  }
  for (const l of L) l.moved = Z.map((_, zi) => l.s.some(p => Math.abs(p.q[zi]) > .7));
}
/** Lijn in band zi, van a tot b meter, verschoven en daarna vereenvoudigd tot wat op dat zoomniveau te zien is. */
function shape(l, zi, a = 0, b = l.len) {
  const ds = [a, b, ...l.s.map(p => p.d), ...l.m].filter(d => d >= a && d <= b).sort((x, y) => x - y).filter((d, i, z) => !i || d - z[i - 1] > .5), n = l.s.length - 1;
  let k = 1;
  const pts = ds.map(d => {
    while (k < l.m.length - 1 && l.m[k] < d) k++;
    const t = Math.max(0, Math.min(1, (d - l.m[k - 1]) / Math.max(1e-6, l.m[k] - l.m[k - 1]))), x = l.xy[k - 1][0] + (l.xy[k][0] - l.xy[k - 1][0]) * t, y = l.xy[k - 1][1] + (l.xy[k][1] - l.xy[k - 1][1]) * t;
    if (!l.moved[zi]) return [x, y];
    const f = d / l.len * n, i = Math.min(n - 1, Math.floor(f)), g = f - i, A = l.s[i], C = l.s[i + 1], q = (A.q[zi] * (1 - g) + C.q[zi] * g) * MPP[zi], ux = A.ux * (1 - g) + C.ux * g, uy = A.uy * (1 - g) + C.uy * g, h = Math.hypot(ux, uy) || 1;
    return [x + uy / h * q, y - ux / h * q];
  });
  const tol = .22 * MPP[zi], keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) { const [p, q] = st.pop(), [ax, ay] = pts[p], dx = pts[q][0] - ax, dy = pts[q][1] - ay, h = Math.hypot(dx, dy); let m = 0, w = -1; for (let i = p + 1; i < q; i++) { const d = h ? Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / h : Math.hypot(pts[i][0] - ax, pts[i][1] - ay); if (d > m) { m = d; w = i; } } if (m > tol) { keep[w] = 1; st.push([p, w], [w, q]); } }
  const o = []; let px = 0, py = 0;
  pts.forEach((p, i) => { if (!keep[i]) return; const x = Math.round(toLon(p[0]) * 1e6), y = Math.round(toLat(p[1]) * 1e6); o.push(x - px, y - py); px = x; py = y; });
  return o;
}
function lines(L) {
  const out = [];
  for (const l of L) {
    const still = [...B].filter((_, i) => !l.moved[i]).join('');
    if (still) out.push([l.id, still, 0]);
    [...B].forEach((c, i) => { if (l.moved[i]) out.push([l.id, c, shape(l, i)]); });
  }
  return out;
}
/** Echte kruisingen van twee pisten: niet bij een begin of eind, en niet als ze naast elkaar lopen. */
function crossings(L) {
  const C = 120, grid = new Map(), X = [];
  for (const l of L) for (let i = 1; i < l.xy.length; i++) { const [a, b] = [l.xy[i - 1], l.xy[i]]; for (let x = Math.floor(Math.min(a[0], b[0]) / C); x <= Math.floor(Math.max(a[0], b[0]) / C); x++) for (let y = Math.floor(Math.min(a[1], b[1]) / C); y <= Math.floor(Math.max(a[1], b[1]) / C); y++) { const k = x + ',' + y; (grid.get(k) || grid.set(k, []).get(k)).push([l, i]); } }
  const seen = new Set();
  for (const c of grid.values()) for (let p = 0; p < c.length; p++) for (let q = p + 1; q < c.length; q++) {
    const [A, i] = c[p], [B, j] = c[q]; if (A === B) continue;
    const a = A.xy[i - 1], b = A.xy[i], e = B.xy[j - 1], f = B.xy[j], d = (b[0] - a[0]) * (f[1] - e[1]) - (b[1] - a[1]) * (f[0] - e[0]), la = A.m[i] - A.m[i - 1], lb = B.m[j] - B.m[j - 1];
    if (Math.abs(d) < .35 * la * lb) continue;
    const t = ((e[0] - a[0]) * (f[1] - e[1]) - (e[1] - a[1]) * (f[0] - e[0])) / d, u = ((e[0] - a[0]) * (b[1] - a[1]) - (e[1] - a[1]) * (b[0] - a[0])) / d;
    if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
    const ma = A.m[i - 1] + t * la, mb = B.m[j - 1] + u * lb, k = [A.i < B.i ? A.i : B.i, A.i < B.i ? B.i : A.i, Math.round((A.i < B.i ? ma : mb) / 40)].join();
    if (seen.has(k)) continue; seen.add(k); X.push({ A, B, ma, mb });
  }
  return X;
}
const R = prepare(read('runs.geojson'), 'run'), F = prepare(read('lifts.geojson'), 'lift');
links(R); links(F);
lanes(R, GAP.run); lanes(F, GAP.lift);
const out = { run: lines(R), lift: lines(F), bridge: [], num: [] };
const free = (l, m) => (l.prev || m > 40) && (l.next || l.len - m > 40), cut = new Map();
for (const { A, B: C, ma, mb } of crossings(R)) {
  for (const [l, m] of [[A, ma], [C, mb]]) (cut.get(l) || cut.set(l, []).get(l)).push(m);
  if (!free(A, ma) || !free(C, mb) || A.key === C.key) continue;
  const top = A.rank - C.rank || A.len - C.len, [T, m] = top >= 0 ? [A, ma] : [C, mb];
  [...B].forEach((c, i) => { if (i >= 2) { const h = 6.5 * MPP[i]; out.bridge.push([T.id, c, shape(T, i, Math.max(0, m - h), Math.min(T.len, m + h))]); } });
}
for (const l of R) {
  const a = [], c = (cut.get(l) || []).sort((x, y) => x - y); let from = 0;
  for (const m of [...c, l.len + 45]) { const e = Math.min(l.len, m - 45); if (e - from > 60) a.push([from, e]); from = Math.max(from, m + 45); }
  if (!c.length || !a.length) a.splice(0, 9, [0, l.len]); // overal kruisingen: dan toch over de hele lijn
  for (const [x, y] of a) out.num.push([l.id, '', l.moved[4] || a.length > 1 || c.length ? shape(l, 4, x, y) : 0]);
}
fs.writeFileSync(path.join(DATA, 'lanes.json'), JSON.stringify(out));
const cnt = o => `${o.length} lijnen, ${o.reduce((a, b) => a + (b[2] ? b[2].length / 2 : 0), 0)} punten`;
console.log('pisten:', cnt(out.run), '| liften:', cnt(out.lift), '| kruisingen:', cnt(out.bridge), '| nummers:', cnt(out.num), '| bestand', Math.round(fs.statSync(path.join(DATA, 'lanes.json')).size / 1024), 'kB');

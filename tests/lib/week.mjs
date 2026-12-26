// Een hele vakantie als meetrij voor de Android-simulatie (android/test/AutoTest.java), met wat er echt gebeurde erbij:
// reis door het dal, skidagen, lunch in een hut, een stilstaande lift, geen ontvangst, nachtskiën, winkelen en après-ski.
// node tests/lib/week.mjs <map>  ->  week.csv en waarheid.json
// Regel: t, lat, lon, hoogte, snelheid, nauwkeurigheid, dekking (0 buiten, 1 binnen, 2 geen ontvangst), beweging (0 stil, 1 echt, 2 zweven in een lift)
// Tussen twee regels met een gat staat de telefoon stil op de laatste plek, met de dekking van die laatste regel.
import fs from 'node:fs';
import path from 'node:path';
import { env, json } from './env.mjs';
import { skidag } from './skidag.mjs';
import { toX, toY, toLon, toLat } from '../../web/js/geo.js';

const E = await env(), out = process.argv[2];
let seed = 99;
const u = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const g = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());

// ---- wegen in het dal
const nodes = [], ids = new Map(), adj = [];
const node = c => { const k = c[0].toFixed(5) + ',' + c[1].toFixed(5); if (!ids.has(k)) { ids.set(k, nodes.length); nodes.push([toX(c[0]), toY(c[1])]); adj.push([]); } return ids.get(k); };
for (const f of json('web/data/base_road.geojson').features) {
  const co = f.geometry.coordinates, w = [0, 1, 1.3, 2.2][f.properties.k];
  for (let i = 1; i < co.length; i++) { const a = node(co[i - 1]), b = node(co[i]), d = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]); adj[a].push([b, d * w]); adj[b].push([a, d * w]); }
}
{ // eindpunten die elkaar net niet raken aan elkaar knopen
  const grid = new Map(), key = p => Math.floor(p[0] / 30) + ',' + Math.floor(p[1] / 30);
  nodes.forEach((p, i) => (grid.get(key(p)) || grid.set(key(p), []).get(key(p))).push(i));
  nodes.forEach((p, i) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get(`${Math.floor(p[0] / 30) + a},${Math.floor(p[1] / 30) + b}`) || []) if (j > i && Math.hypot(nodes[j][0] - p[0], nodes[j][1] - p[1]) < 30) { adj[i].push([j, 40]); adj[j].push([i, 40]); } });
}
// alleen wegen die aan het hoofdnet vastzitten
const comp = new Int32Array(nodes.length).fill(-1), size = [];
nodes.forEach((_, i) => { if (comp[i] >= 0) return; const c = size.length, st = [i]; let n = 0; comp[i] = c; while (st.length) { const a = st.pop(); n++; for (const [b] of adj[a]) if (comp[b] < 0) { comp[b] = c; st.push(b); } } size.push(n); });
const main = size.indexOf(Math.max(...size));
const snap = p => { let b = -1, d = Infinity; nodes.forEach((q, i) => { const e = Math.hypot(q[0] - p[0], q[1] - p[1]); if (comp[i] === main && e < d) { d = e; b = i; } }); return b; };
function road(p, q) {
  const a = snap(p), z = snap(q), D = new Float64Array(nodes.length).fill(Infinity), F = new Int32Array(nodes.length).fill(-1), done = new Uint8Array(nodes.length);
  D[a] = 0;
  const heap = [[0, a]];
  while (heap.length) {
    let m = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[m][0]) m = i;
    const [d, i] = heap[m]; heap[m] = heap[heap.length - 1]; heap.pop();
    if (done[i]) continue; done[i] = 1;
    if (i === z) break;
    for (const [j, w] of adj[i]) if (d + w < D[j]) { D[j] = d + w; F[j] = i; heap.push([d + w, j]); }
  }
  if (D[z] === Infinity) throw new Error('geen weg');
  const r = []; for (let i = z; i >= 0; i = F[i]) r.push(nodes[i]);
  return [p, ...r.reverse(), q];
}

// ---- de rij
const W = fs.createWriteStream(path.join(out, 'week.csv')), truth = { dagen: [], stil: [], reizen: [] };
let t = 0, pos = null, ex = 0, ey = 0;
const h = (x, y) => { const z = E.dem.at(toLon(x), toLat(y)); return z === z ? z : 600; };
const row = (x, y, v, cover, move) => {
  const sig = cover === 1 ? 18 : 4, tau = cover === 1 ? 60 : 30;
  ex = ex * Math.exp(-1 / tau) + g() * sig * Math.sqrt(1 - Math.exp(-2 / tau)); ey = ey * Math.exp(-1 / tau) + g() * sig * Math.sqrt(1 - Math.exp(-2 / tau));
  W.write(`${t},${toLat(y + ey).toFixed(7)},${toLon(x + ex).toFixed(7)},${(h(x, y) + 50 + g() * 2).toFixed(1)},${Math.max(0, v + g() * 0.3).toFixed(2)},${(cover === 1 ? 22 + Math.abs(g()) * 14 : 4 + Math.abs(g()) * 2).toFixed(1)},${cover},${move}\n`);
  t += 1000; pos = [x, y];
};
const until = T => { T = Math.ceil(T / 1000) * 1000; if (T < t) throw new Error(`tijd loopt terug: ${new Date(t).toISOString()} -> ${new Date(T).toISOString()}`); t = T; };
/** Ergens gaan zitten: vanaf nu stil, met deze dekking. */
const sit = cover => { row(...pos, 0, cover, 0); };
/** Langs een lijn: walk (1,3 m/s) of auto (tot max m/s, met af en toe een stoplicht). */
function along(p, max, cover = 0) {
  const car = max > 3;
  let v = 0, hold = 0;
  let x = p[0][0], y = p[0][1], i = 1, light = 400 + u() * 2500;
  while (i < p.length) {
    if (hold > 0) { hold--; v = 0; row(x, y, 0, cover, 0); continue; }
    const a = p[Math.min(p.length - 1, i)], turn = car && i + 1 < p.length ? Math.abs(Math.atan2(Math.sin(Math.atan2(p[i + 1][1] - a[1], p[i + 1][0] - a[0]) - Math.atan2(a[1] - y, a[0] - x)), Math.cos(Math.atan2(p[i + 1][1] - a[1], p[i + 1][0] - a[0]) - Math.atan2(a[1] - y, a[0] - x)))) : 0;
    const goal = car ? max * (turn > 0.6 ? 0.45 : turn > 0.25 ? 0.7 : 1) : max * (0.9 + 0.2 * u());
    v += Math.max(-2.5, Math.min(1.8, goal - v));
    let left = v; light -= v;
    if (car && light < 0) { light = 900 + u() * 4000; hold = Math.round(5 + u() * 55); }
    while (left > 0 && i < p.length) { const d = Math.hypot(p[i][0] - x, p[i][1] - y); if (d <= left) { [x, y] = p[i]; left -= d; i++; } else { x += (p[i][0] - x) * left / d; y += (p[i][1] - y) * left / d; left = 0; } }
    row(x, y, v, cover, 1);
  }
}
const walk = (q, cover) => along([pos, [(pos[0] + q[0]) / 2 + 20, (pos[1] + q[1]) / 2 - 15], q], 1.3, cover);
const drive = (q, max = 19) => { const a = t, r = road(pos, q); along(r.slice(0, 2), 1.3); along(r.slice(1, -1), max); along(r.slice(-2), 1.3); truth.reizen.push([a, t]); }; // naar de auto lopen, rijden, laatste stukje lopen
const LL = (lat, lon) => [toX(lon), toY(lat)];
const lift = n => { const c = E.lifts.find(f => f.properties.n === n).geometry.coordinates, b = c[0][2] < c[c.length - 1][2] ? c[0] : c[c.length - 1]; return [toX(b[0]), toY(b[1])]; };
const at = (d, hh, mm = 0) => Date.UTC(2026, 11, d, hh - 1, mm); // Oostenrijkse tijd

/** Skidag uit tests/lib/skidag.mjs, met een hut voor de lange stops en wat er onderweg mis kan gaan. */
function ski(naam, opt, { stuk, dood, kelder } = {}) {
  const S = skidag(E, { ...opt, start: t }), segs = S.truth.segs, rows = S.csv.split('\n').filter(Boolean).map(l => l.split(','));
  let shift = 0, j = 0;
  const t0 = t, lifts = segs.filter(s => s.type === 'lift'), stuck = stuk ? lifts[stuk.lift] : null, midT = stuck && (stuck.t0 + stuck.t1) / 2;
  const kept = [];
  const dark = dood ? [t0 + dood[0] * 3600e3, t0 + dood[1] * 3600e3] : [0, 0];
  let last = null, stopped = false, prev = null, go = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], T = +r[0], hole = i + 1 < rows.length && +rows[i + 1][0] - T > 1500; // even geen ontvangst
    while (j < segs.length - 1 && T > segs[j].t1) j++;
    const s = segs[j], inside = s.type === 'still' && s.t1 - s.t0 > 1500e3 && T > s.t0 + 60e3 && T < s.t1 - 60e3;
    if (stuck && !stopped && T >= midT) { // de lift staat stil, halverwege
      stopped = true;
      const x = toX(+prev[2]), y = toY(+prev[1]), a = t;
      for (let k = 0; k < stuk.sec; k++) { row(x, y, 0, 0, 0); kept.push(null); }
      shift = stuk.sec * 1000;
      truth.stil.push([a, t]);
    }
    if (!prev || T - prev[0] > 3e5 || s !== last && s.type === 'lift') go = 8; // instappen merkt de telefoon wel
    last = s; prev = r;
    t = T + shift;
    const cover = hole || T > dark[0] && T < dark[1] ? 2 : inside ? 1 : 0;
    if (inside) { row(toX(+r[2]), toY(+r[1]), 0, kelder ? 2 : 1, 0); continue; }
    pos = [toX(+r[2]), toY(+r[1])];
    W.write(`${t},${r[1]},${r[2]},${r[3]},${r[5]},${r[6]},${cover},${go-- > 0 ? 1 : s.type === 'lift' ? 2 : +r[5] > 0.7 ? 1 : 0}\n`);
  }
  t += 1000;
  truth.dagen.push({ naam, hoog: h(...pos), t0, t1: t, csv: S.csv, runs: segs.filter(s => s.type === 'run').length, lifts: lifts.length, stop: stuck ? [midT, stuk.sec * 1000] : null, dood: dark, segs: segs.map(s => ({ type: s.type, name: s.name, t0: s.t0 + (stuck && s.t0 >= midT ? shift : 0), t1: s.t1 + (stuck && s.t1 >= midT ? shift : 0) })) });
}

const hotel = LL(47.1668, 11.8628), bar = [lift('Penkenbahn')[0] + 60, lift('Penkenbahn')[1] - 30], eten = LL(47.1690, 11.8650);
const thuis = () => { t = at(26, 6, 30); W.write(`${t},51.2700000,6.0400000,30,0,20,1,0\n`); };
if (process.argv[3] === 'ritten') { // alleen maar rijden en wandelen, over willekeurige wegen vlak bij liften en pisten
  thuis();
  const near = nodes.map((_, i) => i).filter(i => comp[i] === main), dal = E.lifts.filter(f => f.properties.len > 400).map(f => f.geometry.coordinates).map(c => (c[0][2] < c[c.length - 1][2] ? c[0] : c[c.length - 1])).map(c => [toX(c[0]), toY(c[1])]);
  const at2 = p => { let b = Infinity; for (const i of near) b = Math.min(b, Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1])); return b < 200; }, stations = dal.filter(at2);
  pos = nodes[near[0]];
  for (let d = 27; d < 32; d++) {
    until(at(d, 7, 30));
    for (let i = 0; i < 9; i++) { const q = i % 2 ? nodes[near[Math.floor(u() * near.length)]] : stations[Math.floor(u() * stations.length)]; drive(nodes[snap(q)], 12 + u() * 10); walk([pos[0] + g() * 90, pos[1] + g() * 90]); sit(u() < 0.6 ? 1 : 0); until(t + (3 + u() * 30) * 60e3); }
  }
  truth.herstart = t + 60e3; truth.eind = t + 4 * 3600e3;
} else if (process.argv[3] === 'bus') { // met skibus, lijnbus en trein door het dal, langs alle dalstations; daarna twee skidagen met de bus heen en terug
  thuis();
  const B = json('web/data/bus.json'), H = Object.fromEntries(B.haltes.map(x => [x.id, LL(x.p[1], x.p[0])])), id = i => B.haltes[i].id, stopt = n => { for (let i = 0; i < n; i++) row(...pos, 0, 0, 0); };
  /** De echte weg van een lijn (pad in bus.json), van halte p naar halte q. */
  const net = {}, langs = (l, p, q) => {
    const G = net[l] ||= (() => { const N = [], K = new Map(), A = [], n = c => { const k = c.map(v => Math.round(v)).join(); if (!K.has(k)) { K.set(k, N.length); N.push(c); A.push([]); } return K.get(k); };
      for (const o of B.lijnen.find(x => x.id === l).pad) for (let i = 1; i < o.length; i++) { const [a, b] = [LL(o[i - 1][1], o[i - 1][0]), LL(o[i][1], o[i][0])], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 25)); let v = n(a); for (let j = 1; j <= m; j++) { const w = n([a[0] + (b[0] - a[0]) * j / m, a[1] + (b[1] - a[1]) * j / m]); A[v].push(w); A[w].push(v); v = w; } }
      return { N, A }; })(), dicht = c => { let b = 0, d = Infinity; G.N.forEach((o, i) => { const e = Math.hypot(o[0] - c[0], o[1] - c[1]); if (e < d) { d = e; b = i; } }); return b; }, z = dicht(q), F = new Map([[dicht(p), -1]]), Q = [...F.keys()];
    for (let i = 0; i < Q.length && !F.has(z); i++) for (const w of G.A[Q[i]]) if (!F.has(w)) { F.set(w, Q[i]); Q.push(w); }
    if (!F.has(z)) throw new Error(`geen weg voor ${l}`); const r = [q]; for (let i = z; i >= 0; i = F.get(i)) r.unshift(G.N[i]); return [p, ...r]; };
  /** Eén rit van een lijn langs deze haltes, bij elke halte 15 tot 60 seconden stil. */
  const rit = (l, s) => { const a = t; pos = [...H[s[0]]]; stopt(40); for (let i = 1; i < s.length; i++) { along(langs(l, pos, H[s[i]]), l === 'zb' ? 19 : 13); stopt(15 + Math.round(u() * 45)); } truth.reizen.push([a, t]); };
  until(at(27, 6, 0));
  for (const l of B.lijnen) { const seen = new Set(); for (const d of B.diensten.filter(x => x.l === l.id)) for (const g of d.g) { const s = g.s.concat(g.na || []).map(id); if (s.length < 5 || seen.size > 3 || seen.has(d.k + s.length)) continue; seen.add(d.k + s.length); rit(l.id, s); walk([pos[0] + 40, pos[1] + 30]); sit(1); until(t + 6 * 60e3); } }
  if (t > at(28, 6, 0)) throw new Error('te veel ritten voor één dag');
  until(at(28, 8, 3)); rit('h4', ['firstmtn', 'aufenfeld', 'gemeinde', 'vaya', 'hzt']); ski('hochzillertal', { seed: 12, hours: 5, areas: ['hochzillertal'], first: 'Hochzillertal I', rideDown: 'Hochzillertal I' });
  until(t + 120e3); walk(H.hzt); stopt(240); rit('h4', ['hzt', 'aufenfeld', 'gemeinde', 'firstmtn']); sit(1);
  until(at(29, 8, 33)); rit('a8', ['firstmtn', 'a8_zumlwen', 'a8_raikaascha', 'aufenfeld', 'kar', 'ros']); ski('arena', { seed: 5, hours: 5, areas: ['arena'], first: 'Rosenalmbahn 1', rideDown: 'Rosenalmbahn 1' });
  until(t + 120e3); walk(H.ros); stopt(300); rit('a8', ['ros', 'kar', 'aufenfeld', 'a8_raikaascha', 'a8_zumlwen', 'firstmtn']); sit(1);
  truth.herstart = t + 6 * 3600e3; truth.eind = t + 7 * 3600e3;
} else if (process.argv[3] === 'dagen') { // veel verschillende skidagen, met de lift omlaag of niet
  thuis();
  const A = [['mayrhofen', 'Penkenbahn'], ['hintertux', 'Gletscherbus 1'], ['arena', 'Rosenalmbahn 1'], ['hochzillertal', 'Hochzillertal I'], ['spieljoch', 'Spieljochbahn I'], ['mayrhofen', 'Horbergbahn'], ['arena', 'Dorfbahn Gerlos I']], n0 = +process.argv[4] || 0;
  pos = hotel;
  for (let i = 0; i < 14; i++) {
    const [a, first] = A[(i + n0) % A.length];
    until(Date.UTC(2026, 11, 27 + i, 7, 5 + Math.floor(u() * 50))); drive(lift(first), 14 + u() * 7);
    ski(`${i} ${a}`, { seed: 300 + n0 * 50 + i * 7, hours: 2.5 + u() * 4, areas: [a], first, noise: 0.8 + u(), ...(i % 3 ? { rideDown: first } : {}) }, { kelder: u() < 0.3 });
    until(t + 60e3); drive(hotel, 15); sit(1);
  }
  truth.herstart = t + 6 * 3600e3; truth.eind = t + 7 * 3600e3;
} else {
// zaterdag: aankomst. Het begint thuis in Limburg, met Automatisch al aan
t = at(26, 6, 30);
W.write(`${t},51.2700000,6.0400000,30,0,20,1,0\n`);
t = at(26, 15, 0); pos = nodes[snap(LL(47.39, 11.81))]; // dalingang
drive(hotel, 21); sit(1);
until(at(26, 18, 30)); walk(eten); sit(1);
until(at(26, 20, 30)); walk(hotel); sit(1);
// zondag: Mayrhofen, lopend naar de lift, lunch in een hut, après-ski naast de lift
until(at(27, 8, 10)); walk(lift('Penkenbahn')); ski('mayrhofen', { seed: 7, hours: 6.4, areas: ['mayrhofen'], first: 'Penkenbahn', rideDown: 'Penkenbahn' });
until(t + 60e3); drive(bar, 12); sit(1);
until(t + 50 * 60e3); walk([bar[0] + 40, bar[1] + 10]); walk(bar); sit(1); until(t + 40 * 60e3); walk(hotel); sit(1);
until(at(27, 19, 0)); walk(eten); sit(1); until(at(27, 21, 15)); walk(hotel); sit(1);
// maandag: met de auto naar Hintertux, een lift die 18 minuten stilstaat, lunch zonder ontvangst
until(at(28, 7, 50)); drive(lift('Gletscherbus 1')); ski('hintertux', { seed: 21, hours: 6, areas: ['hintertux'], first: 'Gletscherbus 1', rideDown: 'Gletscherbus 1' }, { stuk: { lift: 3, sec: 18 * 60 }, kelder: true });
until(t + 120e3); drive(hotel, 17); sit(1);
// dinsdag: geen ski. Winkelen in Zell, Kaltenbach en Gerlos, langs alle dalstations; 's avonds nachtskiën
until(at(29, 10, 0)); drive(lift('Rosenalmbahn 1'), 18); walk([pos[0] + 150, pos[1] + 90]); sit(1); until(t + 35 * 60e3);
drive(lift('Hochzillertal I'), 20); walk([pos[0] - 120, pos[1] + 60]); sit(0); until(t + 25 * 60e3);
drive(LL(47.2237, 12.0290), 17); sit(1); until(t + 70 * 60e3); drive(hotel, 18); sit(1);
until(at(29, 18, 15)); drive(lift('Rosenalmbahn 1'), 18); ski('nachtski', { seed: 31, hours: 2.2, areas: ['arena'], first: 'Rosenalmbahn 1', rideDown: 'Rosenalmbahn 1' });
until(t + 120e3); drive(hotel, 18); sit(1);
// woensdag: Arena tot in de avond door, en 25 minuten geen ontvangst
until(at(30, 12, 20)); drive(lift('Rosenalmbahn 1'), 18); ski('lange avond', { seed: 5, hours: 7, areas: ['arena'], first: 'Rosenalmbahn 1', rideDown: 'Rosenalmbahn 1', noise: 1.5 }, { dood: [2, 2.42] });
until(t + 120e3); drive(hotel, 18); sit(1);
// donderdag: Hochzillertal, telefoon start om 11:20 opnieuw (AutoTest)
until(at(31, 8, 0)); drive(lift('Hochzillertal I'), 19); ski('hochzillertal', { seed: 12, hours: 5, areas: ['hochzillertal'], first: 'Hochzillertal I', rideDown: 'Hochzillertal I' });
truth.herstart = at(31, 11, 20);
until(t + 120e3); drive(hotel, 18); sit(1);
// vrijdag naar huis
until(Date.UTC(2027, 0, 1, 9, 0)); drive(nodes[snap(LL(47.39, 11.81))], 21); row(...pos, 0, 0, 0);
truth.eind = t + 3600e3;
}
await new Promise(r => W.end(r));
fs.writeFileSync(path.join(out, 'waarheid.json'), JSON.stringify(truth));
for (const d of truth.dagen) console.log(d.naam, 'eindigt op', Math.round(d.hoog), 'm', new Date(d.t0).toISOString(), new Date(d.t1).toISOString(), d.runs, 'afdalingen', d.lifts, 'liften');

// Bussen en trein: welke rit gaat wanneer. Rekent met de dienstregeling in data/bus.json. Geen DOM, werkt ook in node.
// Tijden zijn minuten na middernacht op de klok van Oostenrijk, op de dag waarop de rit begint. Een rit na middernacht heeft dus 1440 of meer.
import { tirol, tirolMs } from './live.js';

let B = null, byId = {}, nr = {}, memo = {}, loading = null;
export function use(j) { B = j; memo = {}; byId = Object.fromEntries(j.haltes.map((h, i) => [h.id, { ...h, i }])); nr = Object.fromEntries(j.lijnen.map(l => [l.id, l])); return B; }
/** Laadt de dienstregeling één keer. null = niet gelukt. */
export const load = () => (B ? Promise.resolve(B) : loading ||= fetch('data/bus.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(use).catch(e => { console.warn('bus', e); loading = null; return null; }));
export const ready = () => !!B;
export const data = () => B;
export const halte = id => byId[id] || null;
export const lijn = id => nr[id];
export const bron = l => B.bronnen[nr[l].b];

/** Stand van de skiroute Aschau zoals het skigebied hem vandaag gaf: 'open', 'dicht' of null. Alleen voor de dag d; andere dagen volgen wat de dienstregeling verwacht. */
let stand = null;
export function setRoute(s, now = Date.now()) { const d = tirol(now).d; if (stand?.s === s && stand?.d === d) return false; stand = s ? { s, d } : null; memo = {}; return true; }
const iso = d => new Date(d * 864e5).toISOString().slice(0, 10), wd = d => new Date(d * 864e5).getUTCDay();
const rijdt = (dag, d) => { if (dag === 'alle') return true; const w = wd(d), vrij = B.vrij.includes(iso(d)); return !vrij && (dag === 'mavr' ? w > 0 && w < 6 : dag === 'maza' ? w > 0 : w === 5 || w === 6); };
/** Welke diensten gelden op dag d (dagnummer). Van lijn 4 zijn er twee tabellen: skiroute open en dicht. */
export function diensten(d) {
  const s = iso(d);
  return B.diensten.filter(x => x.van <= s && x.tot >= s && rijdt(x.dag, d) && (!x.als || (stand?.d === d ? stand.s === x.als : x.verwacht)));
}
/** Alle ritten van dag d: { l, k, als, s: haltenummers, t: minuten, na } */
function ritten(d) { return (memo[d] ||= diensten(d).flatMap(x => x.g.flatMap(g => g.t.map(t => ({ l: x.l, k: x.k, als: x.als, s: g.s, t, na: g.na || [] }))))); }
/** Ritten die op dag d nog of al rijden: ook die van gisteren die na middernacht doorgaan. */
const rond = d => [...ritten(d - 1).filter(r => r.t[r.t.length - 1] >= 1440).map(r => ({ ...r, t: r.t.map(x => x - 1440) })), ...ritten(d)];

const I = l => (Array.isArray(l) ? l : [l]).map(k => byId[k]?.i);
/**
 * Ritten van een halte naar een halte op één dag, op volgorde. van en naar mogen ook meer haltes zijn (de dalstations van een skigebied).
 * -> [{ l, k, als, dep, arr, dur, van, naar, ook: [[halte, min]], at }]   dep, arr: minuten. arr null = die tijd staat niet in de dienstregeling.
 */
export function tussen(van, naar, now = Date.now(), plus = 0) {
  if (!B) return [];
  const d = tirol(now).d + plus, V = I(van), N = I(naar), out = [];
  for (const r of rond(d)) for (let i = 0; i < r.s.length; i++) {
    if (!V.includes(r.s[i]) || V.length > 1 && r.s.slice(0, i).some(q => V.includes(q))) continue;
    let j = -1; for (let q = i + 1; q < r.s.length; q++) if (N.includes(r.s[q]) && !V.includes(r.s[q])) { j = q; break; }
    const los = j < 0 && r.na.find(q => N.includes(q)); if (j < 0 && los == null) continue;
    const ook = []; if (V.length > 1) for (let q = i + 1; q < r.s.length; q++) if (V.includes(r.s[q])) ook.push([B.haltes[r.s[q]].id, r.t[q]]);
    if (N.length > 1 && j > 0) for (let q = j + 1; q < r.s.length; q++) if (N.includes(r.s[q]) && !ook.some(o => o[0] === B.haltes[r.s[q]].id)) ook.push([B.haltes[r.s[q]].id, r.t[q]]);
    out.push({ l: r.l, k: r.k, als: r.als, dep: r.t[i], arr: j < 0 ? null : r.t[j], van: B.haltes[r.s[i]].id, naar: B.haltes[j < 0 ? los : r.s[j]].id, ook, at: tirolMs(d, r.t[i]) });
  }
  // later weg en eerder of even vroeg daar: dan heeft de andere rit geen zin (lijn 4 rijdt 's middags een rondje, en komt dan twee keer langs)
  return out.filter(a => a.dep >= 0 && !out.some(b => b !== a && a.arr != null && b.arr != null && b.van === a.van && b.dep >= a.dep && b.arr <= a.arr && (b.dep > a.dep || b.arr < a.arr))).sort((a, b) => a.dep - b.dep || (a.arr ?? 1e4) - (b.arr ?? 1e4)).filter((x, i, l) => !i || l[i - 1].dep !== x.dep || l[i - 1].l !== x.l);
}
/** Alles wat op dag d van deze halte vertrekt met lijn l in kant k. */
function langs(id, l, k, now, plus) {
  const d = tirol(now).d + plus, i = byId[id].i, out = [];
  for (const r of rond(d)) if (r.l === l && r.k === k) r.s.forEach((q, n) => { if (q === i && (n < r.s.length - 1 || r.na.length)) out.push({ l, k, als: r.als, dep: r.t[n], arr: r.na.length ? null : r.t[r.t.length - 1], van: id, naar: B.haltes[r.na.length ? r.na[r.na.length - 1] : r.s[r.s.length - 1]].id, ook: [], at: tirolMs(d, r.t[n]) }); });
  return out.filter(x => x.dep >= 0).sort((a, b) => a.dep - b.dep);
}

export const GEBIED = { hochzillertal: ['hzt'], arena: ['kar', 'ros'] };
const WAAR = { hochzillertal: 'Hochzillertal', arena: 'Zillertal Arena' };
let kan = null;
/** Welke lijnen doen welke halte ooit aan, het hele seizoen. */
function kaart() {
  if (kan?.B === B) return kan;
  kan = { B, l: {} };
  for (const x of B.diensten) for (const g of x.g) { const all = [...g.s, ...(g.na || [])]; all.forEach((q, n) => { const o = kan.l[q] ||= {}, e = o[x.l] ||= { heen: 0, terug: 0 }; if (n < all.length - 1) e[x.k] = 1; }); }
  return kan;
}
export const lijnenVan = id => Object.keys(kaart().l[byId[id]?.i] || {});
/**
 * De richtingen van een halte. soort 'heen' = naar de lift, 'terug' = van de lift hierheen, 'lijn' = trein of bus verder het dal door.
 * -> [{ key, soort, titel, l: [lijnen], gebied, trips(now, plus) }]
 */
export function richtingen(id) {
  const h = byId[id]; if (!h || !B) return [];
  const L = lijnenVan(id), out = [], E = kaart().l[h.i], skibus = l => nr[l].s === 'skibus';
  if (!h.lift) for (const [g, st] of Object.entries(GEBIED)) {
    const l = L.filter(x => st.some(s => lijnenVan(s).includes(x))); if (!l.length) continue;
    out.push({ key: 'heen-' + g, soort: 'heen', gebied: g, l, titel: `Naar ${WAAR[g]}`, trips: (now, p) => tussen(id, st, now, p) }, { key: 'terug-' + g, soort: 'terug', gebied: g, l, titel: `Terug van ${WAAR[g]}`, trips: (now, p) => tussen(st, id, now, p) });
  }
  for (const l of L) for (const k of ['heen', 'terug']) {
    if (!E[l][k] || !h.lift && skibus(l) || h.lift && skibus(l) && k === 'heen') continue;
    out.push({ key: `${l}-${k}`, soort: h.lift && skibus(l) ? 'terug' : 'lijn', l: [l], titel: `${nr[l].s === 'trein' ? 'Trein' : 'Bus ' + nr[l].nr} naar ${nr[l][k]}`, trips: (now, p) => langs(id, l, k, now, p) });
  }
  return out.filter(r => r.l.length);
}
// ---------- mijn rit: van een plek naar een plek. Een plek is een halte of een heel skigebied. ----------
/** -> { id, n, gebied } of null als die plek niet (meer) bestaat. gebied: ligt hij bij de lift van dat skigebied. */
export function plaats(x) {
  if (!B || typeof x !== 'string') return null;
  if (Object.hasOwn(GEBIED, x)) return { id: x, n: WAAR[x], gebied: x, heel: true };
  const h = Object.hasOwn(byId, x) && byId[x]; return h ? { id: x, n: h.n, gebied: h.lift || null, trein: h.trein } : null;
}
/** Een skigebied met maar één dalstation: die halte en dat skigebied zijn hetzelfde. */
export const alsGebied = x => Object.keys(GEBIED).find(g => GEBIED[g].length === 1 && GEBIED[g][0] === x) || x;
const stops = x => (Object.hasOwn(GEBIED, x) ? GEBIED[x] : [x]);
/** Lijnen die ergens in het seizoen rechtstreeks van a naar b gaan. Leeg = overstappen. Zelfde regel als tussen(). */
export function rechtstreeks(a, b) {
  const V = I(stops(a)), N = I(stops(b)).filter(q => !V.includes(q)), out = new Set();
  if (N.length) for (const x of B.diensten) if (!out.has(x.l)) for (const g of x.g) { const i = g.s.findIndex(q => V.includes(q)); if (i >= 0 && (g.s.slice(i + 1).some(q => N.includes(q)) || g.na?.some(q => N.includes(q)))) { out.add(x.l); break; } }
  return [...out];
}
/** De rit als richting, zodat straks() en het scherm hem kennen. null = er gaat niets rechtstreeks. */
export function rit(van, naar) {
  const a = plaats(van), b = plaats(naar), l = a && b ? rechtstreeks(van, naar) : []; if (!l.length) return null;
  const soort = b.gebied && !a.gebied ? 'heen' : a.gebied && !b.gebied ? 'terug' : 'lijn';
  return { key: `rit-${van}-${naar}`, rit: true, soort, gebied: soort === 'lijn' ? null : a.gebied || b.gebied, l, titel: `${a.n} naar ${b.n}`, trips: (now, p) => tussen(stops(van), stops(naar), now, p) };
}
/** Vanaf nu: de volgende ritten van vandaag, de laatste, en als het voor vandaag klaar is die van morgen. */
export function straks(r, now = Date.now()) {
  const m = tirol(now).m, all = r.trips(now, 0), next = all.filter(x => x.dep >= m), morgen = next.length ? null : r.trips(now, 1)[0] || null;
  return { all, next, laatste: all[all.length - 1] || null, morgen };
}
/** Waarom er op deze dag niets rijdt, of null als er wel een dienstregeling is. */
export function periode(l, now = Date.now(), plus = 0) {
  const s = iso(tirol(now).d + plus), D = B.diensten.filter(x => x.l === l), van = D.map(x => x.van).sort()[0], tot = D.map(x => x.tot).sort().pop();
  if (D.some(x => x.van <= s && x.tot >= s)) return null;
  if (nr[l].geen?.some(([a, b]) => a <= s && b >= s)) return { k: 'beperkt', van, tot };
  return { k: s < van ? 'nog niet' : 'voorbij', van, tot };
}
/** 'open' of 'dicht' voor de tabel van lijn 4 die nu geldt, en of dat de echte stand van vandaag is. null = er is maar één tabel. */
export function dienst(l, now = Date.now(), plus = 0) { const d = tirol(now).d + plus, x = diensten(d).find(q => q.l === l && q.als); return x ? { als: x.als, echt: stand?.d === d } : null; }

export const hhmm = m => { const q = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(q / 60)).padStart(2, '0')}:${String(q % 60).padStart(2, '0')}`; };
const meters = (a, b) => Math.hypot((a[0] - b[0]) * 75700, (a[1] - b[1]) * 111195);
/** Haltes op volgorde van afstand (hemelsbreed, m). ok = welke mogen meedoen. */
export const bij = (p, max = Infinity, ok = () => true) => (B ? B.haltes.filter(ok).map(h => ({ h: byId[h.id], d: meters(p, h.p) })).filter(x => x.d <= max).sort((a, b) => a.d - b.d) : []);
/** Lopen: hemelsbreed maal 1,3 met 4,5 km/u, in hele minuten. */
export const lopen = m => Math.max(1, Math.ceil(m * 1.3 / 75));

/** Skigebied van een plek in het dal: het dalstation waar een skibus stopt en dat dichtbij genoeg is. */
export function gebiedVan(p, max = 450) { const x = bij(p, max, h => h.lift && GEBIED[h.lift])[0]; return x ? x.h.lift : null; }
/**
 * Naar de lift: ik ben op p, de lift ligt op doel. mijn = mijn halte. -> { rit, halte, m, min } of null.
 * Alleen als je nog niet bij de lift bent en er binnen 900 m een halte is met een rechtstreekse bus of trein die je lopend haalt.
 */
export function naarLift(p, doel, mijn, now = Date.now()) {
  if (!B) return null;
  const g = gebiedVan(doel); if (!g || meters(p, doel) < 700) return null;
  const m = tirol(now).m, l = bij(p, 900, h => !h.lift); l.sort((a, b) => (b.h.id === mijn) - (a.h.id === mijn) || a.d - b.d);
  let best = null;
  for (const { h, d } of l.slice(0, 6)) {
    const min = d < 40 ? 0 : lopen(d), rit = tussen(h.id, GEBIED[g], now).find(x => x.dep >= m + min); if (!rit || rit.dep - m > 150) continue;
    const c = { rit, halte: h, m: d, min };
    if (h.id === mijn) return c; // je eigen halte gaat voor
    if (!best || rit.arr + min * .5 < best.rit.arr + best.min * .5) best = c;
  }
  return best;
}
/** Terug: je komt (straks) bij plek p aan, om tijdstip aan. -> { halte, m, min, rit, laatste, mis } of null. mis = de laatste is dan al weg. lopen: zo dicht bij huis dat lopen ook kan. */
export function naarHuis(p, mijn, aan = Date.now()) {
  const h = byId[mijn]; if (!B || !h) return null;
  const thuis = meters(p, h.p); if (thuis < 120) return null;
  let best = null;
  for (const { h: s, d } of bij(p, 650, q => q.id !== mijn).slice(0, 6)) {
    const min = d < 40 ? 0 : lopen(d), all = tussen(s.id, mijn, aan); if (!all.length) continue;
    const m = tirol(aan).m + min, rit = all.find(x => x.dep >= m) || null, c = { halte: s, m: d, min, rit, laatste: all[all.length - 1], mis: !rit };
    if (!best || best.mis && !c.mis || c.rit && best.rit && (c.rit.arr ?? c.rit.dep + 15) < (best.rit.arr ?? best.rit.dep + 15) || c.mis && best.mis && c.laatste.dep > best.laatste.dep) best = c;
  }
  return best && { ...best, voet: thuis < 1200 ? lopen(thuis) : null };
}

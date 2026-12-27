// Kaartlagen en kleuren: keuze bewaren, en het werk dat pas nodig is als een laag aan gaat (hoogtelijnen, steilheid per stuk, eigen sporen, satelliet).
import { store } from './ui.js';
import * as native from './native.js';

export const BASES = { auto: 'Volgt de app', winter: 'Winter', nacht: 'Nacht', contrast: 'Contrast', lijnen: 'Hoogtelijnen', sat: 'Satelliet' };
export const COLORS = { std: 'Standaard', blind: 'Kleurenblind', steil: 'Steilheid' };
const START = { base: 'auto', colors: 'std', steep: false, status: true, huts: true, names: true, bus: true, weer: false, tracks: false, route: 'lime' };
export const look = () => ({ ...START, ...store.get('lagen', {}) });
export const save = l => { store.set('lagen', Object.fromEntries(Object.entries(l).filter(([k, v]) => START[k] !== undefined && START[k] !== v))); mark(); };

// ---------- mijn route ----------
/** Kleur van je eigen spoor bij 0, 20, 40, 60 en 80+ km/u. Licht = langzaam, donker = snel. */
export const ROUTES = { lime: ['Lime', '#FFF9B0', '#E3F95A', '#A5E000', '#3FA52B', '#0B5A32'], paars: ['Paars', '#F0E4FF', '#C9A4FF', '#9B5CFF', '#6B21D9', '#360080'] };
const chosen = () => (ROUTES[look().route] || ROUTES.lime).slice(1);
/** [[km/u, kleur], ...] */
export const speeds = () => chosen().map((c, i) => [i * 20, c]);
/** Skiroutes zijn normaal paars. Is je eigen spoor paars, dan worden ze overal petrol: kaart, bordjes en uitleg (--route in app.css). */
export const purple = () => look().route === 'paars';
const mark = () => { document.documentElement.dataset.route = purple() ? 'paars' : 'lime'; };
if (typeof document !== 'undefined') mark();
/** Mijn sporen: eerste keer licht, vaker = donkerder, in dezelfde kleurfamilie. */
export const heat = () => { const c = chosen(); return [c[1], c[4]]; };
export const blend = ([a, b], f) => { const h = q => [1, 3, 5].map(i => parseInt(q.slice(i, i + 2), 16)), x = h(a), y = h(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * f)).join(' ')})`; };
export const setRoute = v => save({ ...look(), route: v });
export const routeTiles = () => `<div class="tiles two">${Object.entries(ROUTES).map(([k, [n, ...c]]) => `<button data-act="route" data-v="${k}" aria-pressed="${look().route === k}"><i class="c">${c.map(q => `<u style="background:${q}"></u>`).join('')}</i>${n}</button>`).join('')}</div>`;

// ---------- steilheid ----------
/** Terrein, in graden. Zelfde klassen als op lawinekaarten. */
export const STEEP = [[30, '#FFD600'], [35, '#FF8A00'], [40, '#E21A3C'], [45, '#7A0C78']];
/** Piste per stuk, in procent (zoals op de borden): blauw is officieel tot 25, rood tot 40. */
export const GRADE = [[0, '#FFE08A'], [15, '#FDB13B'], [25, '#EE6A35'], [40, '#BD1F5E'], [60, '#4A0F5E']];
/** Klassen langs een piste: [van, tot, klasse] in delen van de lengte. Hoogte eerst glad over 80 m: een kaartpunt met 5 m fout is geen muur. */
export function grades(c, meters) {
  const m = meters(c), L = m[m.length - 1];
  if (!(L > 0) || c.some(q => q[2] == null)) return null;
  const at = d => { let k = 1; while (k < c.length - 1 && m[k] < d) k++; const t = Math.max(0, Math.min(1, (d - m[k - 1]) / Math.max(1e-6, m[k] - m[k - 1]))); return c[k - 1][2] + (c[k][2] - c[k - 1][2]) * t; };
  const n = Math.max(1, Math.round(L / 40)), out = [];
  for (let i = 0; i < n; i++) {
    const mid = L * (i + .5) / n, a = Math.max(0, mid - 40), b = Math.min(L, mid + 40), p = Math.abs(at(b) - at(a)) / Math.max(1, b - a) * 100;
    let k = GRADE.length - 1; while (k && p < GRADE[k][0]) k--;
    if (out.length && out[out.length - 1][2] === k) out[out.length - 1][1] = (i + 1) / n; else out.push([i / n, (i + 1) / n, k]);
  }
  return out;
}

// ---------- hoogtelijnen ----------
let lines = null;
/** 50 m ertussen, elke 200 m dikker en met een getal. */
export const contours = () => (lines ||= fetch('data/lijnen.json').then(r => r.json()).then(j => ({ type: 'FeatureCollection', features: Object.entries(j).map(([e, L]) => ({ type: 'Feature', properties: { e: +e, k: e % 200 === 0 ? 2 : e % 100 === 0 ? 1 : 0 }, geometry: { type: 'MultiLineString', coordinates: L.map(a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) o.push([(x += a[i]) / 1e5, (y += a[i + 1]) / 1e5]); return o; }) } })) })).catch(() => { lines = null; return null; }));

// ---------- mijn sporen ----------
const kept = new Map();
/** Eén dag als lijnen met punten van minstens 12 m uit elkaar; bij een gat of gps-sprong begint een nieuwe lijn. */
export function thin(csv) {
  const out = []; let line = [], x, y, t;
  const cut = () => { if (line.length > 1) out.push(line); line = []; };
  for (const l of csv.split('\n')) {
    const f = l.split(','), T = +f[0], la = +f[1], lo = +f[2];
    if (!(T > 1e11) || !f[1] || !f[2] || +f[6] > 40) continue;
    if (line.length) { const d = Math.hypot((lo - x) * 75700, (la - y) * 111195), dt = (T - t) / 1000; if (d < 12) { t = T; continue; } if (dt > 60 && d > 150 || d / Math.max(1, dt) > 45) cut(); }
    line.push([+lo.toFixed(5), +la.toFixed(5)]); x = lo; y = la; t = T;
  }
  cut(); return out;
}
/** Alle eigen dagen. Leest een dag maar één keer; de lopende opname staat al als spoor op de kaart. */
export async function tracks(skip) {
  const L = native.listTracks().filter(t => t.id !== skip);
  for (const t of L) if (!kept.has(t.id)) { kept.set(t.id, thin(native.readTrack(t.id))); await new Promise(r => setTimeout(r)); }
  return { days: L.length, data: { type: 'FeatureCollection', features: L.flatMap(t => kept.get(t.id).map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }))) } };
}

// ---------- satelliet ----------
const SAT = 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/', MAX = 2500; // ongeveer 35 MB
export const EMPTY = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='), c => c.charCodeAt(0));
export const sat = { missed: false };
let count = 0;
/** Tegel uit het bewaarde deel, anders van basemap.at. Zonder internet en niet bewaard: leeg, en dat staat dan op de kaart. */
export async function satTile({ url }, abort) {
  const u = SAT + url.slice(6) + '.jpeg'; let c = null;
  try { c = await caches.open('firn-satelliet'); const h = await c.match(u); if (h) return { data: await h.arrayBuffer() }; } catch { /* geen opslag */ }
  try {
    const r = await fetch(u, { signal: abort?.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (r.status === 404) return { data: EMPTY.slice().buffer }; // over de grens
    if (!r.ok) throw new Error(r.status);
    const b = await r.clone().arrayBuffer();
    if (c) { c.put(u, r).catch(() => {}); if (++count % 200 === 0) c.keys().then(k => { for (const q of k.slice(0, Math.max(0, k.length - MAX))) c.delete(q); }).catch(() => {}); }
    return { data: b };
  } catch (e) {
    if (abort?.signal.aborted) throw e;
    if (!sat.missed) { sat.missed = true; dispatchEvent(new Event('firn.sat')); }
    return { data: EMPTY.slice().buffer };
  }
}

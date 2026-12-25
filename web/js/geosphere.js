// Ophalen en bewaren van de rasters voor de sneeuwkaart. Bron: GeoSphere Austria (CC BY 4.0), zonder sleutel, 240 verzoeken per uur.
// Alleen op verzoek van de sneeuwkaart, hooguit één keer per run van het model. Het laatste raster blijft bewaard voor zonder bereik.
import { parse, parsePoints } from './sneeuwreken.js';

const MIN = 60e3, HOUR = 3600e3, BASE = 'https://dataset.api.hub.geosphere.at/v1/grid/', Q = '&bbox=47.02,11.60,47.42,12.20&output_format=geojson';
// verder dan 48 uur: grof raster van 7 x 7 punten van Open-Meteo, in één aanvraag. Hoogtes: gemiddelde van de omgeving, uit hoogte1km.json
const FAR = { w: 11.6, s: 47.02, dx: .1, dy: .0667, nx: 7, ny: 7 };
const FARH = [2370, 2290, 2320, 2560, 2140, 2030, 2660, 2150, 2400, 1870, 2010, 2340, 2450, 2300, 2260, 1970, 1600, 1580, 1990, 2440, 2170, 1870, 2070, 1940, 1100, 1710, 1710, 1520, 960, 1320, 1660, 1080, 1970, 1980, 1910, 1370, 880, 1140, 1290, 1640, 1460, 1510, 1670, 1550, 720, 970, 1240, 1160, 990];
const farUrl = () => { const lat = [], lon = []; for (let j = 0; j < FAR.ny; j++) for (let i = 0; i < FAR.nx; i++) { lat.push((FAR.s + j * FAR.dy).toFixed(3)); lon.push((FAR.w + i * FAR.dx).toFixed(2)); } return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&elevation=${FARH}&hourly=snowfall&timezone=Europe%2FVienna&forecast_days=8`; };
const iso = t => new Date(t).toISOString().slice(0, 10);
/** next: vanaf wanneer kan er iets nieuws zijn (gemeten vertraging van de bron). wait: zo lang niet opnieuw vragen als er nog niets nieuws was. */
export const SETS = {
  nwp: { mb: '1,8', url: () => `${BASE}forecast/nwp-v2-1h-1km?parameters=sf&parameters=snowlmt${Q}`, next: g => g.ref + 7.25 * HOUR, wait: 30 * MIN }, // elke 3 uur een run, die ruim 4 uur later klaar is
  now: { mb: '0,7', url: () => `${BASE}forecast/nowcast-v1-15min-1km?parameters=rr&parameters=pt${Q}`, next: g => g.ref + 29 * MIN, wait: 5 * MIN },
  sg: { mb: '0,5', url: now => `${BASE}historical/snowgrid_cl-v2-1d-1km?parameters=snow_depth&start=${iso(now - 8 * 24 * HOUR)}T00:00&end=${iso(now)}T00:00${Q}`, next: g => g.t[g.t.length - 1] + 57.25 * HOUR, wait: HOUR }, // een dag is de volgende ochtend om 09:10 UTC klaar
  far: { mb: '0,1', url: farUrl, parse: j => parsePoints(j, FAR), next: (g, e) => e.at + 6 * HOUR, wait: HOUR },
};
const FAIL = 2 * MIN; // na een mislukte poging
const mem = {}, busy = {};

// IndexedDB: localStorage is te klein, en de rasters mogen de rest niet verdringen
const db = () => new Promise((ok, no) => { const r = indexedDB.open('firn-geo', 1); r.onupgradeneeded = () => r.result.createObjectStore('raster'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function store(mode, fn) {
  const d = await db();
  try { return await new Promise((ok, no) => { const t = d.transaction('raster', mode), r = fn(t.objectStore('raster')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); }
}
/** Het bewaarde raster { at, g } of null. Haalt niets op. */
export async function saved(key) {
  if (mem[key] === undefined) { let e = null; try { e = await store('readonly', s => s.get(key)) || null; } catch { /* geen opslag: dan alleen in het geheugen */ } mem[key] ??= e; }
  return mem[key];
}
const tries = () => { try { return JSON.parse(localStorage.getItem('geo:tried')) || {}; } catch { return {}; } };
/** Mag er nu opgehaald worden? force = de gebruiker tikt zelf op "opnieuw". */
export function due(key, e, now = Date.now(), force) {
  if (document.hidden || !navigator.onLine) return false;
  if (e && now < SETS[key].next(e.g, e) && now > e.at - HOUR) return false;
  const [t, ok] = tries()[key] || [0, 0];
  return !!force || now < t || now - t >= (ok ? SETS[key].wait : FAIL);
}
/** Haalt op als het mag. -> { e, error }. */
export async function load(key, force) {
  const old = await saved(key), now = Date.now();
  if (busy[key]) return busy[key];
  if (!due(key, old, now, force)) return { e: old, error: false };
  const mark = ok => { try { localStorage.setItem('geo:tried', JSON.stringify({ ...tries(), [key]: [now, ok] })); } catch { /* vol */ } };
  return busy[key] = (async () => {
    mark(0);
    const c = new AbortController(), t = setTimeout(() => c.abort(), 60e3);
    try {
      const r = await fetch(SETS[key].url(now), { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const e = mem[key] = { at: Date.now(), g: (SETS[key].parse || parse)(await r.json()) };
      mark(1);
      try { await store('readwrite', s => s.put(e, key)); } catch { /* geen opslag */ }
      return { e, error: false };
    } catch { return { e: old, error: true }; } finally { clearTimeout(t); delete busy[key]; }
  })();
}
export const loading = key => !!busy[key];

// Kaartdata, status en de zware onderdelen (hoogtemodel, analyse) die pas geladen worden als ze nodig zijn.
import { AREAS, runName, runLabel, liftLabel, diffOf, LIFT, bare } from './names.js';
import { bboxOf, dist, lineLength } from './geo.js';
import * as live from './live.js';
import { build } from './lanes.js';

export const D = { runs: [], lifts: [], poi: [], link: null, status: {}, byId: {}, bounds: {}, index: null };
const get = f => fetch('data/' + f).then(r => { if (!r.ok) throw new Error(f); return r.json(); });

export async function loadBase() {
  const [runs, lifts, link, lanes] = await Promise.all([get('runs.geojson'), get('lifts.geojson'), get('link.json'), get('lanes.json')]);
  D.runs = runs.features; D.lifts = lifts.features; D.link = link;
  for (const f of D.runs) {
    const p = f.properties, { r } = runName(p);
    p.k = 'run'; p.c = diffOf(p); p.num = r; p.label = runLabel(p);
    const c = f.geometry.coordinates;
    if (f.geometry.type === 'LineString' && c[0].length > 2 && c[0][2] < c[c.length - 1][2]) c.reverse(); // pijltjes wijzen omlaag
    D.byId[p.id] = f;
  }
  for (const f of D.lifts) {
    f.properties.k = 'lift'; f.properties.label = liftLabel(f.properties);
    D.byId[f.properties.id] = f;
    const a = f.properties.a;
    D.bounds[a] = bboxOf(f.geometry.coordinates, D.bounds[a]);
  }
  D.lanes = build(D.byId, lanes);
  applyStatus();
}
/** Zet de bewaarde status op de kaartstukken. st alleen als hij van vandaag is; oude status kleurt de kaart nooit. */
export function applyStatus() {
  D.status = live.statusMap(D.link, D.runs, D.lifts);
  let changed = false; const now = Date.now();
  for (const f of [...D.runs, ...D.lifts]) {
    const s = D.status[f.properties.id], v = s && live.fresh(s.t, now, f.properties.a) ? (s.s === 'open' ? 'open' : s.s === 'unknown' ? '' : 'shut') : '';
    if ((f.properties.st || '') !== v) { f.properties.st = v; changed = true; }
  }
  return changed;
}
/** Oudste tijdstip van de status over alle gebieden (of één gebied). */
export const statusTime = live.statusAt;
export async function refreshStatus() {
  await live.loadAll(live.liftKeys());
  return applyStatus();
}

/** Een piste bestaat op de kaart vaak uit stukken: volg vanaf het aangetikte stuk omhoog en omlaag dezelfde naam. */
export function chain(id) {
  const f = D.byId[id];
  if (!f || f.geometry.type !== 'LineString') return { ids: [id], coords: null };
  const p = f.properties, key = q => q.a + '|' + (q.num || q.label);
  const pool = p.num || p.n ? D.runs.filter(g => g !== f && g.geometry.type === 'LineString' && key(g.properties) === key(p)) : [];
  let co = f.geometry.coordinates.slice();
  const ids = [id];
  for (let go = true; go;) {
    go = false;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i].geometry.coordinates;
      if (dist(co[co.length - 1], c[0]) < 30) co = co.concat(c); else if (dist(c[c.length - 1], co[0]) < 30) co = c.concat(co); else continue;
      ids.push(pool[i].properties.id); pool.splice(i, 1); go = true;
      break;
    }
  }
  return { ids, coords: co };
}
export function facts(id) {
  const f = D.byId[id], p = f.properties;
  let len = p.len, top = p.top, bot = p.bot, ids = [id];
  if (p.k === 'run') {
    const c = chain(id);
    ids = c.ids;
    if (c.coords) {
      len = lineLength(c.coords);
      const z = c.coords.map(q => q[2]).filter(q => q != null);
      if (z.length) { top = Math.max(...z); bot = Math.min(...z); }
    }
  }
  const dz = top != null && bot != null ? top - bot : null;
  const mix = p.k === 'run' ? [...new Set(ids.map(i => D.byId[i].properties.c))].filter(c => c !== p.c) : []; // OpenStreetMap geeft stukken soms een andere kleur
  const st = ids.map(i => D.status[i]).find(Boolean) || null;
  return { f, p, ids, len, top, bot, dz, slope: dz && len ? dz / len * 100 : null, st, mix };
}

// ---------- zoeken ----------
export const norm = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss');
let items = null;
export async function loadPoi() { if (!D.poi.length) D.poi = (await get('poi.geojson')).features; }
export async function searchItems() {
  if (items) return items;
  await loadPoi();
  const out = [], seen = new Map();
  for (const f of D.lifts) { const p = f.properties; if (p.n) out.push({ k: 'lift', id: p.id, t: p.t, label: p.n, sub: `${LIFT[p.t] || 'Lift'}, ${AREAS[p.a].n}`, w: 3 }); }
  for (const f of D.runs) {
    const p = f.properties;
    if (!p.num && !p.n) continue;
    const key = `${p.a}|${p.label}`, o = seen.get(key), len = f.geometry.type === 'LineString' ? p.len : 1;
    if (o) { if (len > o.len) Object.assign(o, { id: p.id, len, c: p.c }); continue; }
    const e = { k: 'run', id: p.id, len, num: p.num, c: p.c, label: p.label, sub: `Piste, ${AREAS[p.a].n}`, w: 3 };
    seen.set(key, e); out.push(e);
  }
  const N = { food: ['Hut of restaurant', 2], peak: ['Berg', 0], place: ['Plaats', 1] };
  for (const f of D.poi) { const p = f.properties; if (p.n && N[p.k]) out.push({ k: p.k, label: p.n, sub: p.e ? `Berg, ${p.e} m` : N[p.k][0], at: f.geometry.coordinates, w: N[p.k][1] - (p.s === 3 ? 1 : 0) }); }
  for (const e of out) { e.q = norm(bare(e.label, e.num)); e.qs = norm(e.label).split(/[^a-z0-9]+/).filter(Boolean); }
  return (items = out);
}
export function search(list, text, area) {
  const q = norm(text.trim()).replace(/^piste\s+(?=\d)/, '');
  if (!q) return [];
  const words = q.split(/\s+/), res = [];
  for (const e of list) {
    if (!words.every(w => e.qs.some(x => x.startsWith(w)) || w.length > 2 && e.q.includes(w))) continue;
    let s = e.w;
    if (e.num && e.num.toLowerCase() === words[0]) s += 8;
    if (e.q === q) s += 6; else if (e.q.startsWith(q)) s += 4; else if (e.qs.some(x => x.startsWith(q))) s += 2;
    if (area && e.id && D.byId[e.id].properties.a === area) s += 3;
    res.push([s, e]);
  }
  return res.sort((a, b) => b[0] - a[0] || a[1].label.localeCompare(b[1].label, 'nl', { numeric: true })).slice(0, 40).map(r => r[1]);
}

// ---------- analyse ----------
let tools = null;
export function analyser() {
  return tools ||= (async () => {
    const [{ Dem, browserLoader }, A, { Stand }] = await Promise.all([import('./dem.js'), import('./analyse.js'), import('./stand.js')]);
    return { dem: new Dem(browserLoader), ix: A.buildIndex(D.runs, D.lifts), parse: A.parseCsv, Stand, VERSION: A.VERSION, run: async (rows, T) => {
      if (rows.length) {
        const b = [180, 90, -180, -90];
        for (const r of rows) { if (r[6] > 80) continue; if (r[2] < b[0]) b[0] = r[2]; if (r[1] < b[1]) b[1] = r[1]; if (r[2] > b[2]) b[2] = r[2]; if (r[1] > b[3]) b[3] = r[1]; }
        if (b[0] <= b[2]) await T.dem.load([b[0] - .003, b[1] - .003, b[2] + .003, b[3] + .003]);
      }
      return A.analyse(rows, T.ix, T.dem);
    } };
  })();
}

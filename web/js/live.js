// Live bronnen: hooguit één keer per uur per bestand, laatste antwoord bewaren, altijd met tijdstip.
import { AREAS, runName } from './names.js';
import * as native from './native.js';
import * as B from './bronnen.js';
import { KOPPEL } from './bron-koppel.js';

const HOUR = 3600e3, P = 'live:';
export const SOURCES = {};
for (const a of Object.values(AREAS)) {
  SOURCES['lr_' + a.lr] = { url: `https://liftradar.eu/json/at/${a.lr}.json`, pick: pickResort };
  SOURCES['lrd_' + a.lr] = { url: `https://liftradar.eu/json/at/${a.lr}.details.json`, pick: pickDetails };
}
SOURCES.avalanche = { url: 'https://static.avalanche.report/bulletins/latest/EUREGIO_de_CAAMLv6.json', pick: pickAvalanche };
SOURCES.stations = { url: 'https://static.avalanche.report/weather_stations/stations.geojson', pick: pickStations };
// vaste punten op de berg, nooit de plek van de gebruiker
export const METEO = { hintertux: [47.075, 11.67, 2660], mayrhofen: [47.165, 11.83, 2000], arena: [47.24, 12.03, 2000], hochzillertal: [47.255, 11.83, 2000], spieljoch: [47.33, 11.83, 1860] };
const M = Object.values(METEO), col = i => M.map(m => m[i]).join(',');
SOURCES.meteo = {
  url: `https://api.open-meteo.com/v1/forecast?latitude=${col(0)}&longitude=${col(1)}&elevation=${col(2)}&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall&hourly=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall,rain,cloud_cover,visibility,freezing_level_height&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max&timezone=Europe%2FVienna&forecast_days=4`,
  pick: pickMeteo,
};

// 14 dagen vooruit: 51 berekeningen van ECMWF naast elkaar, zodat te zien is hoe zeker het is. Eén aanvraag voor alle gebieden, hooguit elke 6 uur.
SOURCES.vooruit = {
  url: `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${col(0)}&longitude=${col(1)}&elevation=${col(2)}&models=ecmwf_ifs025_ensemble&daily=snowfall_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max&timezone=Europe%2FVienna&forecast_days=15`,
  pick: pickVooruit, every: 6 * HOUR,
};
SOURCES.zon = { url: `https://api.open-meteo.com/v1/forecast?latitude=${col(0)}&longitude=${col(1)}&elevation=${col(2)}&daily=sunshine_duration&timezone=Europe%2FVienna&forecast_days=8`, pick: pickZon, every: 6 * HOUR };

/** Bewaard antwoord: { at: moment van ophalen (ms), data } of null. */
export function saved(key) {
  try { return JSON.parse(localStorage.getItem(P + key)); } catch { return null; }
}
// ---------- rechtstreeks van de pagina van het skigebied ----------
// Alleen in de Android-app (een browser mag die pagina's niet lezen). Bewaard als 'bron_<naam>': { at, data: { t, stand, sig, cnt, tot, lifts, slopes } }.
// t = wanneer wij de losse liften voor het laatst bevestigd zagen, stand = het tijdstip dat het skigebied er zelf bij zet.
const OWN = Object.fromEntries(Object.entries(B.PAGES).map(([k, p]) => ['bron_' + k, { ...p, k }])), big = {}; // big: laatste keer dat de grote pagina is gehaald, { at, bad }
/** Alles waar de liftstatus uit komt. */
export const liftKeys = () => [...Object.keys(OWN), ...Object.values(AREAS).flatMap(a => ['lrd_' + a.lr, 'lr_' + a.lr])];
const own = lr => { const k = Object.keys(OWN).find(q => OWN[q].lr === lr), e = k && saved(k)?.data; return e ? { ...e, src: OWN[k].n } : null; };
const mins = s => +s.slice(0, 2) * 60 + +s.slice(3, 5), clock = t => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
const hoursOf = lr => saved('lr_' + lr)?.data.hours || null;
/** Is er nu iets te halen? Van een uur voor openen tot een half uur na sluiten. 's Nachts nooit. */
const awake = (lr, now = Date.now()) => { const h = hoursOf(lr) || ['08:00', '17:00'], m = clock(now); return m >= mins(h[0]) - 60 && m <= mins(h[1]) + 30; };
let shutMemo = [0, 0];
/** Minuut van de dag waarop het laatste gebied sluit. */
function lastShut(now) {
  const m = Math.floor(now / 60e3);
  if (shutMemo[0] !== m) { const l = Object.values(AREAS).map(a => hoursOf(a.lr)?.[1]).filter(Boolean).map(mins); shutMemo = [m, l.length ? Math.max(...l) : 17 * 60]; }
  return shutMemo[1];
}
/** Leest de pagina('s) van één skigebied. -> nieuwe data; gooit een fout als er iets niet klopt. */
async function readOwn(s, old, hand) {
  if (s.kort) {
    const k = B.arenaKort(await native.page(s.kort), Date.now());
    if (!k) throw new Error('korte pagina onleesbaar');
    const now = Date.now(), cnt = JSON.stringify(k.open), last = big[s.k], same = !!old && new Date(old.t).toDateString() === new Date(now).toDateString();
    if (same && old.sig === k.sig) return { ...old, t: now, stand: k.stand };
    // De grote pagina is 0,5 MB. Zijn de aantallen gelijk of ging het net mis, dan hooguit elk half uur (met de hand elke 5 min). t blijft dan staan: eerlijk over hoe oud het is.
    if (last && Math.abs(now - last.at) < (hand ? 5 : 30) * 60e3 && (last.bad || same && old.cnt === cnt)) { if (same) return old; throw new Error('straks weer'); }
    big[s.k] = { at: now, bad: true };
    const items = B.arena(await native.page(s.k), now), sum = {};
    for (const i of items || []) if (i.k === 'l') sum[i.a] = (sum[i.a] || 0) + (i.s === 'open');
    if (!items || Object.keys(k.open).some(a => sum[a] !== k.open[a])) throw new Error('pagina\'s spreken elkaar tegen');
    big[s.k].bad = false;
    return pack(s, items, { t: now, stand: k.stand, sig: k.sig, cnt });
  }
  const now = Date.now(), p = B[s.k](await native.page(s.k), now);
  if (!p) throw new Error('pagina onleesbaar');
  return pack(s, p.items, { t: now, stand: p.stand });
}
function pack(s, items, o) {
  const m = B.toIds(items, KOPPEL[s.k]);
  if (!m) throw new Error('te veel onbekende namen');
  const tot = k => { const l = items.filter(i => i.k === k); return { open: l.filter(i => i.s === 'open').length, total: l.length }; };
  return { ...o, ...m, tot: { lifts: tot('l'), slopes: tot('p') } };
}
const sigOf = d => d && JSON.stringify([d.lifts, d.slopes, d.stand]);

const tried = {};
const busy = {};
const MIN = 60e3;
/** Kortste tijd tussen twee keer ophalen. LiftRadar vraagt om hooguit één keer per uur per bestand: daar verandert ook de verversknop niets aan. */
const gap = (key, hand) => { const s = SOURCES[key]; return OWN[key] ? (hand ? MIN : 9.5 * MIN) : /^lrd?_/.test(key) ? HOUR : hand ? MIN : s.every || HOUR; };
const sameData = (a, b) => (a?.t && b?.t ? a.t >= b.t : JSON.stringify(a) === JSON.stringify(b));
/** Eén bron ophalen als dat mag. -> { e: beste antwoord of null, r: 'nieuw' | 'zelfde' | 'wacht' (mag nog niet) | 'dicht' (gebied is dicht) | 'mislukt' | 'offline' } */
function grab(key, hand) {
  if (busy[key]) return busy[key];
  const old = saved(key), now = Date.now(), s = SOURCES[key], o = OWN[key];
  if (o && !native.canPage()) return Promise.resolve({ e: old, r: 'wacht' });
  if (hand && !navigator.onLine) return Promise.resolve({ e: old, r: 'offline' }); // eerst zeggen wat er echt aan de hand is
  if (o && !awake(o.lr, now)) return Promise.resolve({ e: old, r: 'dicht' });
  if (old && now - old.at < gap(key, hand) && now > old.at - HOUR) return Promise.resolve({ e: old, r: 'wacht' }); // klok een beetje teruggezet: niet opnieuw halen
  if (!navigator.onLine) return Promise.resolve({ e: old, r: 'offline' });
  if (Math.abs(now - (tried[key] || 0)) < (hand ? MIN : 5 * MIN)) return Promise.resolve({ e: old, r: 'mislukt' }); // net mislukt
  return busy[key] = (async () => {
    tried[key] = now;
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    try {
      if (o) {
        const e = { at: Date.now(), data: await readOwn(o, old?.data, hand) };
        try { localStorage.setItem(P + key, JSON.stringify(e)); } catch { /* vol */ }
        return { e, r: sigOf(old?.data) === sigOf(e.data) ? 'zelfde' : 'nieuw' };
      }
      const r = await fetch(s.url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      const e = { at: Date.now(), data: s.pick(await r.json()) };
      try { localStorage.setItem(P + key, JSON.stringify(e)); } catch { /* vol: dan alleen nu tonen */ }
      return { e, r: old && sameData(old.data, e.data) ? 'zelfde' : 'nieuw' };
    } catch (x) { if (o) console.warn('bron', key, x.message); return { e: old, r: 'mislukt' }; } finally { clearTimeout(t); delete busy[key]; }
  })();
}
/** Ophalen als het laatste antwoord oud genoeg is. Geeft altijd het beste wat er is. */
export const load = async key => (await grab(key)).e;
export const loadAll = keys => Promise.all(keys.map(load));

// ---------- verversknop ----------
const GROUPS = { liften: liftKeys, lawine: () => ['avalanche'], stations: () => ['stations'], weer: () => ['meteo', 'vooruit', 'zon'] };
let running = null;
/**
 * Alles nu ophalen: liften, pisten, sneeuw, weer en lawinebericht. Vaker tikken mag: per bron hooguit één keer per minuut echt ophalen, LiftRadar één keer per uur per bestand.
 * -> { at, r: 'nieuw' | 'zelfde' | 'mislukt' | 'offline' (van de liftstatus), t: tijdstip van de liftstand, groups: { liften, lawine, stations, weer: zelfde woorden }, text: korte zin voor in beeld }.
 * area = alleen het tijdstip van dat gebied in de zin. Na afloop komt er 'firn.live' op window: app.js zet de nieuwe status dan op de kaart.
 */
export async function refresh(area) {
  const groups = await (running ||= (async () => {
    try {
      const out = {};
      await Promise.all(Object.entries(GROUPS).map(async ([g, keys]) => {
        const l = (await Promise.all(keys().map(k => grab(k, true)))).map(x => x.r);
        out[g] = ['nieuw', 'offline', 'zelfde', 'wacht', 'dicht', 'mislukt'].find(r => l.includes(r)); // een deel gelukt telt als gelukt
        if (out[g] === 'wacht' || out[g] === 'dicht') out[g] = 'zelfde';
      }));
      dispatchEvent(new Event('firn.live'));
      return out;
    } finally { running = null; }
  })());
  const at = Date.now(), z = area ? resort(area) : null, t = z?.stand || statusAt(area), r = groups.liften, stand = t ? `stand van ${when(t)}` : 'nog geen stand';
  const text = r === 'nieuw' ? `Bijgewerkt ${hm(at)}` : r === 'offline' ? `Geen internet, ${stand}` : r === 'mislukt' ? `Ophalen lukt nu niet, ${stand}`
    : clock(at) > lastShut(at) ? `Liften zijn dicht, ${stand}` : `${groups.weer === 'nieuw' ? 'Weer bijgewerkt. Liften: niets nieuwers' : 'Bron heeft niets nieuwers'}, ${stand}`;
  return { at, r, t, groups, text };
}
/** Oudste tijdstip van de liftstatus over alle gebieden, of van één gebied. */
export function statusAt(area) {
  const l = (area ? [AREAS[area]] : Object.values(AREAS)).map(a => Math.max(saved('lrd_' + a.lr)?.data.t || 0, own(a.lr)?.t || 0)).filter(Boolean);
  return l.length ? Math.min(...l) : null;
}

/**
 * Aantallen van één gebied, uit de nieuwste bron: zoals pickResort, met erbij lt (tijdstip van de liften en pisten), src (naam van de bron) en
 * stand (tijdstip dat het skigebied er zelf bij zet, null bij LiftRadar). Sneeuw en uren komen altijd van LiftRadar (t). null = nog niets.
 */
export function resort(area) {
  const lr = AREAS[area].lr, d = saved('lr_' + lr)?.data, o = own(lr);
  if (o && o.t >= (d?.t || 0)) return { ...d, ...o.tot, lt: o.t, src: o.src, stand: o.stand };
  return d ? { ...d, lt: d.t, src: 'LiftRadar', stand: null } : null;
}

// ---------- alleen bewaren wat de app toont ----------
export function pickResort(j) {
  const c = o => (o && o.total ? { open: o.open, total: o.total, km: o.open_km ?? null, kmTotal: o.total_km ?? null, est: !!o.open_km_estimated } : null);
  const s = j.snow || {};
  const h = j.hours?.sessions?.find(x => x.kind === 'day');
  return {
    t: Date.parse(j.fetched_at) || null, status: j.status, lifts: c(j.lifts), slopes: c(j.slopes), hours: h?.from ? [h.from, h.to] : null,
    snow: { top: s.mountain_cm ?? null, valley: s.valley_cm ?? null, fresh: s.fresh_cm ?? null, last: s.last_snowfall || null },
  };
}
export function pickDetails(j) {
  const m = l => Object.fromEntries((l || []).map(x => [x.id, [x.status, x.name, x.ref && x.ref.length < 4 ? x.ref : null]]));
  return { t: Date.parse(j.fetched_at) || null, lifts: m(j.lifts), slopes: m(j.slopes) };
}
export function pickMeteo(j) {
  const o = {};
  (Array.isArray(j) ? j : [j]).forEach((x, i) => {
    const h = x.hourly, now = x.current.time.slice(0, 13), k = Math.max(0, h.time.findIndex(t => t.slice(0, 13) === now));
    o[Object.keys(METEO)[i]] = {
      time: x.current.time, off: x.utc_offset_seconds, temp: x.current.temperature_2m, code: x.current.weather_code, wind: x.current.wind_speed_10m, gust: x.current.wind_gusts_10m,
      zero: h.freezing_level_height?.[k] ?? null, elev: x.elevation,
      byHour: pickHours(h, k),
      days: x.daily.time.map((d, q) => [d, x.daily.weather_code[q], x.daily.temperature_2m_min[q], x.daily.temperature_2m_max[q], x.daily.snowfall_sum[q], x.daily.wind_gusts_10m_max[q]]),
    };
  });
  return o;
}
/**
 * Komende 72 uur vanaf het lopende uur. Kolom 13:00 = 13:00 tot 14:00. Neerslag en windstoten geeft Open-Meteo over het uur vóór het tijdstip:
 * die staan dus één plek verder in de lijst. Ontbreekt er iets, dan null.
 */
export function pickHours(h, k, n = 72) {
  if (!h.wind_gusts_10m) return null; // bewaard antwoord van vóór 0.2
  const len = Math.max(0, Math.min(n, h.time.length - k)), at = (a, o = 0) => [...Array(len)].map((_, i) => h[a]?.[k + i + o] ?? null);
  return { from: h.time[k], temp: at('temperature_2m'), code: at('weather_code'), wind: at('wind_speed_10m'), gust: at('wind_gusts_10m', 1), snow: at('snowfall', 1), rain: at('rain', 1), cloud: at('cloud_cover'), vis: at('visibility'), zero: at('freezing_level_height') };
}
/** Waarde waar een deel q van de berekeningen onder zit. */
export function quant(a, q) { const s = a.filter(v => v != null).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * q, f = Math.floor(i); return s[f] + (s[Math.min(s.length - 1, f + 1)] - s[f]) * (i - f); }
/** Per dag de spreiding (10 tot 90 %) en het midden. Optellen gebeurt per berekening en daarna pas de spreiding: anders is de som te breed. */
export function pickVooruit(j) {
  const o = {}, r = (v, d = 1) => (v == null ? null : +v.toFixed(d));
  (Array.isArray(j) ? j : [j]).forEach((x, i) => {
    const d = x.daily, set = n => Object.keys(d).filter(k => k === n || k.startsWith(n + '_member')).map(k => d[k]), S = set('snowfall_sum'), at = (m, q, k) => r(quant(m.map(a => a[k]), q));
    const lo = set('temperature_2m_min'), hi = set('temperature_2m_max'), g = set('wind_gusts_10m_max');
    const sum = n => { const t = S.map(a => a.slice(1, n + 1)).filter(a => a.length === n && a.every(v => v != null)).map(a => a.reduce((p, v) => p + v, 0)); return t.length ? [r(quant(t, .1)), r(quant(t, .5)), r(quant(t, .9))] : null; };
    o[Object.keys(METEO)[i]] = {
      off: x.utc_offset_seconds, runs: S.length, from: d.time[1], sum: { 3: sum(3), 7: sum(7), 14: sum(14) },
      days: d.time.map((t, k) => ({ d: t, snow: [at(S, .1, k), at(S, .5, k), at(S, .9, k)], min: at(lo, .5, k), max: at(hi, .5, k), maxr: [at(hi, .1, k), at(hi, .9, k)], gust: at(g, .5, k) })).filter(q => q.snow[1] != null),
    };
  });
  return o;
}
/** Uren zon per dag: { gebied: { '2026-12-26': 7.5 } }. */
export function pickZon(j) { return Object.fromEntries((Array.isArray(j) ? j : [j]).map((x, i) => [Object.keys(METEO)[i], Object.fromEntries(x.daily.time.map((d, k) => [d, x.daily.sunshine_duration[k] == null ? null : +(x.daily.sunshine_duration[k] / 3600).toFixed(1)]))])); }
/** Beste skidag in de komende week: verse sneeuw van de dag ervoor, weinig wind, zon. Verder weg dan 7 dagen is niets te zeggen. */
export function bestDay(days, today) {
  let best = null;
  days.forEach((x, i) => {
    const y = days[i - 1], n = Math.round((Date.parse(x.d) - Date.parse(today)) / 864e5);
    if (!y || n < 1 || n > 7 || x.gust == null) return;
    const fresh = y.snow[1], s = Math.min(fresh, 25) / 25 + (x.sun || 0) / 8 * .8 - Math.max(0, x.gust - 45) / 40 - Math.max(0, x.snow[1] - 8) / 25;
    if (!best || s > best.s) best = { s, d: x.d, n, fresh, gust: x.gust, sun: x.sun };
  });
  return best;
}
// Per skigebied de streek van de lawinedienst (naam uit de meetstations) en meetstations dichtbij, hoogste eerst.
export const REGIONS = {
  hintertux: ['Tuxer Alpen West', 'Zillertaler Alpen Nordwest'], mayrhofen: ['Tuxer Alpen Ost', 'Zillertaler Alpen Nordost'],
  hochzillertal: ['Tuxer Alpen Ost'], arena: ['Kitzbüheler Alpen Brixental', 'Zillertaler Alpen Nordost'], spieljoch: ['Tuxer Alpen Ost'],
};
const STATIONS = {
  hintertux: ['Tuxerjoch Schneestation'], mayrhofen: ['Lämmerbichlalm'], hochzillertal: ['Sonntagsköpfl'], arena: ['Wilde Krimml'], spieljoch: ['Loassattel'],
};
const LEVEL = { no_snow: 0, no_rating: 0, low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
export function pickAvalanche(j) {
  const o = {};
  for (const b of j.bulletins || []) for (const g of b.regions || []) {
    const n = g.name;
    if (!Object.values(REGIONS).some(l => l.includes(n))) continue;
    o[n] = {
      pub: Date.parse(b.publicationTime), from: Date.parse(b.validTime?.startTime), to: Date.parse(b.validTime?.endTime),
      levels: (b.dangerRatings || []).map(r => ({ v: LEVEL[r.mainValue] ?? 0, lo: r.elevation?.lowerBound ?? null, hi: r.elevation?.upperBound ?? null, p: r.validTimePeriod || 'all_day' })),
      probs: (b.avalancheProblems || []).map(p => ({ k: p.problemType, lo: p.elevation?.lowerBound ?? null, hi: p.elevation?.upperBound ?? null, asp: p.aspects || [] })),
      tend: b.tendency?.[0]?.tendencyType || null,
    };
  }
  return o;
}
export function pickStations(j) {
  const o = { _all: [] }; // _all: alle stations in het gebied, voor de sneeuwkaart
  for (const f of j.features || []) {
    const [lon, lat, e] = f.geometry.coordinates, q = f.properties;
    if (q.HS != null && lon > 11.6 && lon < 12.2 && lat > 47.02 && lat < 47.42) o._all.push([q.name.replace(' Schneestation', ''), +lon.toFixed(5), +lat.toFixed(5), Math.round(e), q.HS, q.HSD24 ?? null, Date.parse(q.date)]);
    const p = f.properties, a = Object.keys(STATIONS).find(k => STATIONS[k].includes(p.name));
    if (a && p.HS != null) o[a] = { n: p.name.replace(' Schneestation', ''), e: Math.round(f.geometry.coordinates[2]), hs: p.HS, d24: p.HSD24 ?? null, temp: p.LT ?? null, t: Date.parse(p.date) };
  }
  return o;
}

// ---------- status op de kaart ----------
/** Het nummer waarmee LiftRadar een piste noemt: "10 Gerent", "Königsleiten Nr. 51a Abfahrt". "6er" is geen nummer. */
export function lrNumber(name, ref) {
  const m = /\bNr\.? ?(\d+[a-z]?)\b/i.exec(name) || /^\s*(\d{1,3}[a-z]?)(?=\s|$)/i.exec(name);
  return (m ? m[1] : ref || '').toLowerCase();
}
/** Nummers die elkaar tegenspreken: dan hoort deze status waarschijnlijk bij een andere piste. Liever geen status dan een foute. */
export function clash(lr, props) {
  const a = lrNumber(lr[1], lr[2]), b = runName(props).r.toLowerCase();
  return !!(a && b && !b.split(/[;,/ ]+/).includes(a));
}
/** Status per kaart-id: { [id]: { s, t, name, src, stand } }. Per lift en piste wint de nieuwste bron. */
export function statusMap(link, runs, lifts) {
  const out = {}, byId = {};
  for (const f of runs) byId[f.properties.id] = f.properties;
  for (const a of Object.values(AREAS)) {
    const e = saved('lrd_' + a.lr), o = own(a.lr), et = e ? e.data.t || e.at : 0;
    for (const kind of ['lifts', 'slopes']) for (const id of new Set([...Object.keys(e?.data[kind] || {}), ...Object.keys(o?.[kind] || {})])) for (const k of link[kind][`${a.lr}/${id}`] || []) {
      const x = e?.data[kind][id], y = o?.[kind][id], mine = y && o.t >= et;
      if (kind === 'slopes' && byId[k] && clash(x || y, byId[k])) continue;
      out[k] = mine ? { s: y[0], t: o.t, name: y[1], src: o.src, stand: o.stand } : { s: (x || y)[0], t: x ? et : o.t, name: (x || y)[1], src: x ? 'LiftRadar' : o.src, stand: x ? null : o.stand };
    }
  }
  return out;
}
/** Is een liftstatus van dit moment nog bruikbaar als "nu"? Alleen dezelfde dag, hooguit 6 uur oud, en niet meer als het laatste gebied dicht is: bronnen laten liften daarna op open staan. */
export function fresh(t, now = Date.now()) {
  return recent(t, now) && clock(now) <= lastShut(now);
}
/** Vandaag en hooguit 6 uur oud, ook 's avonds: voor sneeuwhoogte. */
export const recent = (t, now = Date.now()) => !!t && now - t < 6 * HOUR && new Date(t).toDateString() === new Date(now).toDateString();
const DAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'], MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export const hm = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const day = t => { const d = new Date(t); return `${DAYS[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
/** "09:41", "gisteren 13:40" of "za 19 dec 13:40". */
export function when(t, now = Date.now()) {
  if (!t) return 'onbekend tijdstip';
  const a = new Date(t).toDateString();
  if (a === new Date(now).toDateString()) return hm(t);
  if (a === new Date(now - 864e5).toDateString()) return `gisteren ${hm(t)}`;
  return `${day(t)} ${hm(t)}`;
}

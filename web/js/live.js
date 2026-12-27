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
// Weerplekken: vaste punten, nooit de plek van de gebruiker. Elk punt is een liftstation: plek en hoogte uit data/lifts.geojson, nagerekend met het hoogtemodel (tests/weer.test.mjs).
// [breedte, lengte, hoogte, naam, station]. De bergpunten staan vooraan in de aanvraag, in deze volgorde; daar rekenen ook 14 dagen, zon en de melding mee.
export const SOORT = { berg: 'Berg', midden: 'Midden', dal: 'Dal' };
export const WEER = {
  hintertux: { berg: [47.06267, 11.68053, 3233, 'Gefrorene Wand', 'Bergstation Gletscherbus 3'], midden: [47.07743, 11.67059, 2600, 'Fernerhaus', 'Bergstation Gletscherbus 2'], dal: [47.10683, 11.67498, 1501, 'Hintertux', 'Dalstation Gletscherbus 1'] },
  mayrhofen: { berg: [47.19367, 11.76387, 2468, 'Horbergjoch', 'Bergstation 8er Horbergjoch'], midden: [47.17545, 11.82934, 1789, 'Penken', 'Bergstation Penkenbahn'], dal: [47.16342, 11.86064, 646, 'Mayrhofen', 'Dalstation Penkenbahn'] },
  arena: { berg: [47.25349, 11.97812, 2500, 'Wilde Krimml', 'Bergstation Wilde Krimml'], midden: [47.24765, 11.94144, 1736, 'Rosenalm', 'Bergstation Rosenalmbahn 2'], dal: [47.23719, 11.89944, 572, 'Zell am Ziller', 'Dalstation Rosenalmbahn 1'] },
  hochzillertal: { berg: [47.25745, 11.80768, 2372, 'Wedelexpress', 'Bergstation 4er Wedelexpress'], midden: [47.27044, 11.84728, 1732, 'Hochzillertal III', 'Bergstation Hochzillertal III'], dal: [47.28931, 11.87275, 553, 'Kaltenbach', 'Dalstation Hochzillertal III'] },
  spieljoch: { berg: [47.332, 11.7952, 1853, 'Spieljoch', 'Bergstation Spieljochbahn II'], midden: [47.3342, 11.81596, 1195, 'Spieljochbahn I', 'Bergstation Spieljochbahn I'], dal: [47.33894, 11.84311, 638, 'Fügen', 'Dalstation Spieljochbahn I'] },
};
const PUNTEN = Object.keys(SOORT).flatMap(k => Object.keys(WEER).filter(a => WEER[a][k]).map(a => [a, k])), BERG = Object.keys(WEER);
const plekken = (l = BERG.map(a => [a, 'berg'])) => ['latitude', 'longitude', 'elevation'].map((n, i) => `${n}=${l.map(([a, k]) => WEER[a][k][i]).join(',')}`).join('&');
SOURCES.meteo = {
  url: `https://api.open-meteo.com/v1/forecast?${plekken(PUNTEN)}&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall&hourly=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,snowfall,rain,showers,cloud_cover,visibility,freezing_level_height&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max,rain_sum,showers_sum&timezone=Europe%2FVienna&forecast_days=4`,
  pick: pickMeteo,
};

// 14 dagen vooruit: 51 berekeningen van ECMWF naast elkaar, zodat te zien is hoe zeker het is. Eén aanvraag voor alle gebieden, hooguit elke 6 uur.
SOURCES.vooruit = {
  url: `https://ensemble-api.open-meteo.com/v1/ensemble?${plekken()}&models=ecmwf_ifs025_ensemble&daily=snowfall_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max&timezone=Europe%2FVienna&forecast_days=15`,
  pick: pickVooruit, every: 6 * HOUR,
};
SOURCES.zon = { url: `https://api.open-meteo.com/v1/forecast?${plekken()}&daily=sunshine_duration&timezone=Europe%2FVienna&forecast_days=8`, pick: pickZon, every: 6 * HOUR };

const vol = {}; // past het niet meer in de opslag, dan geldt het antwoord zolang de app open is
/** Bewaard antwoord: { at: moment van ophalen (ms), data } of null. */
export function saved(key) {
  if (vol[key]) return vol[key];
  try { return JSON.parse(localStorage.getItem(P + key)); } catch { return null; }
}
function keep(key, e) { dayMemo = {}; delete vol[key]; try { localStorage.setItem(P + key, JSON.stringify(e)); } catch { vol[key] = e; } }

// ---------- klok van het skigebied ----------
// Openingstijden gelden in Tirol. De telefoon kan in een andere tijdzone staan: vergelijken doen we met de klok daar, tonen met de klok van de telefoon.
const VIE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }), offs = {};
function off(t) { const h = Math.floor(t / HOUR); if (offs[h] == null) { const p = Object.fromEntries(VIE.formatToParts(h * HOUR).map(x => [x.type, +x.value])); offs[h] = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - h * HOUR; } return offs[h]; }
const mins = s => +s.slice(0, 2) * 60 + +s.slice(3, 5), clock = t => Math.floor((t + off(t)) / 60e3) % 1440, dayOf = t => Math.floor((t + off(t)) / 864e5);
export const sameDay = (a, b) => dayOf(a) === dayOf(b);
/** Klok van Tirol: dagnummer, minuten na middernacht en verschil met UTC (ms). Voor de dienstregeling van bus en trein. */
export const tirol = t => ({ d: dayOf(t), m: clock(t), off: off(t) });
/** Dagnummer en minuten (mag voorbij 1440) in Tirol -> ms. */
export const tirolMs = (d, m) => { const u = d * 864e5 + m * 60e3; return u - off(u - HOUR); };
/** 'hh:mm' in Tirol, plus dagen na de dag van t -> ms. */
const atClock = (t, s, plus = 0) => { const u = (dayOf(t) + plus) * 864e5 + mins(s) * 60e3; return u - off(u - off(t)); };
// ---------- rechtstreeks van de pagina van het skigebied ----------
// Alleen in de Android-app (een browser mag die pagina's niet lezen). Bewaard als 'bron_<naam>': { at, data: { t, stand, sig, cnt, tot, lifts, slopes } }.
// t = wanneer wij de losse liften voor het laatst bevestigd zagen, stand = het tijdstip dat het skigebied er zelf bij zet.
const OWN = Object.fromEntries(Object.entries(B.PAGES).map(([k, p]) => ['bron_' + k, { ...p, k }])), big = {}; // big: laatste keer dat de grote pagina is gehaald, { at, bad }
/** Alles waar de liftstatus uit komt. */
export const liftKeys = () => [...Object.keys(OWN), ...Object.values(AREAS).flatMap(a => ['lrd_' + a.lr, 'lr_' + a.lr])];
const own = lr => { const k = Object.keys(OWN).find(q => OWN[q].lr === lr), e = k && saved(k)?.data; return e ? { ...e, at: saved(k).at, src: OWN[k].n } : null; };
const hoursOf = lr => saved('lr_' + lr)?.data.hours || null;
/** Heeft vanzelf ophalen nu zin? Van een uur voor openen tot een half uur na sluiten. 's Nachts nooit. */
const awake = (lr, now = Date.now()) => { const h = hoursOf(lr) || ['08:00', '17:00'], m = clock(now); return m >= mins(h[0]) - 60 && m <= mins(h[1]) + 30; };
let dayMemo = {};
/** Openingstijden van één gebied op een dag, [van, tot] in ms. null = niet bekend, te lang geleden gehoord, of buiten het seizoen. */
function hoursOn(a, now, plus = 0) {
  const d = saved('lr_' + AREAS[a].lr)?.data, h = d?.hours, iso = new Date((dayOf(now) + plus) * 864e5).toISOString().slice(0, 10), [van, tot] = d?.season || [];
  if (!h?.[0] || !h[1] || Math.abs(now - d.t) > 14 * 864e5 || van && iso < van || tot && iso > tot || plus && d.odd) return null;
  return [atClock(now, h[0], plus), atClock(now, h[1], plus)];
}
/**
 * Zijn de liften nu open, volgens de gewone openingstijden? -> { s: 'vroeg' | 'open' | 'dicht', next: volgende opening (ms) of null, tot: sluittijd (ms) of null }
 * Zonder gebied: van de eerste die opent tot de laatste die sluit. Kennen we de tijden van een gebied niet, dan telt de laatste sluiting in het dal en noemen we geen opening.
 */
export function opening(area, now = Date.now()) {
  const k = `${area || ''}|${Math.floor(now / 60e3)}`; if (dayMemo[k]) return dayMemo[k];
  const all = Object.keys(AREAS), l = area ? [area] : all, on = (x, p) => x.map(a => hoursOn(a, now, p)).filter(Boolean), H = on(l, 0), m = clock(now);
  const shut = Math.max(...(H.length ? H : on(all, 0)).map(h => h[1])), first = p => { const x = on(l, p); return x.length ? Math.min(...x.map(h => h[0])) : null; };
  const s = m > (isFinite(shut) ? clock(shut) : 17 * 60) ? 'dicht' : m < (H.length ? clock(first(0)) : 7 * 60) ? 'vroeg' : 'open';
  if (Object.keys(dayMemo).length > 20) dayMemo = {};
  return (dayMemo[k] = { s, next: s === 'dicht' ? first(1) : s === 'vroeg' ? first(0) : null, tot: H.length ? shut : null });
}
/** "morgen vanaf 07:30" of "vanaf 07:30"; leeg als we de opening niet weten. */
export const openText = (o, now = Date.now()) => (!o.next ? '' : `${new Date(o.next).toDateString() === new Date(now).toDateString() ? '' : 'morgen '}vanaf ${hm(o.next)}`);
/**
 * Zegt deze pagina iets over de liften van nu? Na sluiting, 's nachts, en met een stand van gisteren, van morgen of van midden in de nacht niet:
 * dan kan er van alles staan (nog open, alles op 0). De pagina gaf wel antwoord, dus dat telt als nagekeken, maar onze laatste stand blijft staan.
 */
function idle(s, mark, now) {
  const a = Object.keys(AREAS).find(k => AREAS[k].lr === s.lr), van = mins((hoursOf(s.lr) || ['08:00'])[0]);
  return !awake(s.lr, now) || opening(a, now).s === 'dicht' || mark > 0 && (!sameDay(mark, now) || clock(mark) < van - 120);
}
/** Leest de pagina('s) van één skigebied. -> nieuwe data, of de oude (ook null) als de pagina nu niets zegt; gooit een fout als er iets niet klopt. */
async function readOwn(s, old, hand) {
  const html = await native.page(s.kort || s.k), mark = B.herken(s.k, html);
  if (mark == null) throw new Error('pagina onbekend');
  if (idle(s, mark, Date.now())) return old || null;
  if (s.kort) {
    const k = B.arenaKort(html, Date.now());
    if (!k) throw new Error('korte pagina onleesbaar');
    const now = Date.now(), cnt = JSON.stringify(k.open), last = big[s.k], same = !!old && sameDay(old.t, now);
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
  const now = Date.now(), p = B[s.k](html, now);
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
const MIN = 60e3, LONG = 15e3; // langer wachten op een klein bestand heeft geen zin
/** Kortste tijd tussen twee keer ophalen. LiftRadar vraagt om hooguit één keer per uur per bestand: daar verandert ook de verversknop niets aan. */
const gap = (key, hand) => { const s = SOURCES[key]; return OWN[key] ? (hand ? MIN : 9.5 * MIN) : /^lrd?_/.test(key) ? HOUR : hand ? MIN : s.every || HOUR; };
const sameData = (a, b) => (a?.t && b?.t ? a.t >= b.t : JSON.stringify(a) === JSON.stringify(b));
/** Eén bron ophalen als dat mag. -> { e: beste antwoord of null, r: 'nieuw' | 'zelfde' | 'wacht' (mag nog niet) | 'dicht' (gebied is dicht: vanzelf niet, met de knop wel) | 'mislukt' | 'traag' (geen antwoord op tijd) | 'offline' | 'geen' (kan hier niet) } */
function grab(key, hand) {
  if (busy[key]) return busy[key];
  const old = saved(key), now = Date.now(), s = SOURCES[key], o = OWN[key];
  if (o && !native.canPage()) return Promise.resolve({ e: old, r: 'geen' });
  if (hand && !navigator.onLine) return Promise.resolve({ e: old, r: 'offline' }); // eerst zeggen wat er echt aan de hand is
  if (o && !hand && !awake(o.lr, now)) return Promise.resolve({ e: old, r: 'dicht' });
  if (old && now - old.at < gap(key, hand) && now > old.at - HOUR) return Promise.resolve({ e: old, r: 'wacht' }); // klok een beetje teruggezet: niet opnieuw halen
  if (!navigator.onLine) return Promise.resolve({ e: old, r: 'offline' });
  if (Math.abs(now - (tried[key] || 0)) < (hand ? MIN : 5 * MIN)) return Promise.resolve({ e: old, r: 'mislukt' }); // net mislukt
  return busy[key] = (async () => {
    tried[key] = now;
    const c = new AbortController(), t = setTimeout(() => c.abort(), LONG);
    try {
      if (o) {
        const e = { at: Date.now(), data: await readOwn(o, old?.data, hand) };
        keep(key, e);
        return { e, r: sigOf(old?.data) === sigOf(e.data) ? 'zelfde' : 'nieuw' };
      }
      const r = await fetch(s.url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      const e = { at: Date.now(), data: s.pick(await r.json()) };
      keep(key, e);
      return { e, r: old && sameData(old.data, e.data) ? 'zelfde' : 'nieuw' };
    } catch (x) { if (o) console.warn('bron', key, x.message); return { e: old, r: c.signal.aborted ? 'traag' : 'mislukt' }; } finally { clearTimeout(t); delete busy[key]; }
  })();
}
/** Ophalen als het laatste antwoord oud genoeg is. Geeft altijd het beste wat er is. */
export const load = async key => (await grab(key)).e;
export const loadAll = keys => Promise.all(keys.map(load));

// ---------- verversknop ----------
const REST = ['avalanche', 'stations', 'meteo', 'vooruit', 'zon'], SLOW = LONG + 1000; // zo lang wacht de knop; een pagina van een skigebied mag daarna nog binnenkomen
const keysOf = a => [...Object.keys(OWN).filter(k => OWN[k].lr === AREAS[a].lr), 'lrd_' + AREAS[a].lr, 'lr_' + AREAS[a].lr];
const names = l => l.map(a => AREAS[a].n).join(', ').replace(/, ([^,]*)$/, ' en $1');
let running = null;
/**
 * Alles nu ophalen: liften, pisten, sneeuw, weer en lawinebericht. Vaker tikken mag: per bron hooguit één keer per minuut echt ophalen, LiftRadar één keer per uur per bestand.
 * -> { at, r, note, rest }. r van de liftstatus (van area, of van alle gebieden): 'nieuw' | 'zelfde' (er kwam een antwoord) | 'wacht' (nog niet opgehaald, mag straks) | 'mislukt' | 'traag' | 'offline'.
 * note = wat er bij look() bij moet staan omdat er niet (overal) gekeken is; leeg als er gewoon een antwoord kwam. rest = hetzelfde soort woord voor sneeuw, weer en lawinebericht.
 * Na afloop komt er 'firn.live' op window: app.js zet de nieuwe status dan op de kaart.
 */
export async function refresh(area) {
  const res = await (running ||= (async () => {
    try {
      const out = {}, late = [];
      await Promise.all([...liftKeys(), ...REST].map(async k => {
        let t; const g = grab(k, true), x = await Promise.race([g, new Promise(ok => { t = setTimeout(ok, SLOW, { r: 'traag' }); })]);
        clearTimeout(t); out[k] = x.r; if (x.r === 'traag') late.push(g);
      }));
      if (late.length) Promise.all(late).then(() => dispatchEvent(new Event('firn.live')));
      dispatchEvent(new Event('firn.live'));
      return out;
    } finally { running = null; }
  })());
  const at = Date.now(), best = l => ['nieuw', 'zelfde', 'traag', 'offline', 'mislukt'].find(r => l.some(k => res[k] === r)) || 'wacht';
  const areas = area ? [area] : Object.keys(AREAS), by = Object.fromEntries(areas.map(a => [a, best(keysOf(a))])), is = (...w) => areas.filter(a => w.includes(by[a]));
  const ok = is('nieuw', 'zelfde'), wait = is('wacht'), bad = is('mislukt', 'offline', 'traag'), r = ok.length ? (is('nieuw').length ? 'nieuw' : 'zelfde') : bad.length ? by[bad[0]] : 'wacht';
  const again = Math.min(...wait.flatMap(a => keysOf(a)).map(k => (saved(k)?.at || at) + gap(k, true))), from = again - at > 90e3 ? ` weer vanaf ${hm(again)}` : ' straks weer';
  const note = bad.length === areas.length ? { offline: 'Er is niets opgehaald.', mislukt: `Ophalen lukte niet om ${hm(at)}.`, traag: `Het internet is te traag, niet gelukt om ${hm(at)}.` }[r]
    : wait.length === areas.length ? `Net al nagekeken,${from}.`
      : [ok.length < areas.length && ok.length ? `Nu nagekeken: ${names(ok)}.` : '', bad.length ? `Niet gelukt: ${names(bad)}.` : '', wait.length ? `De rest kan${from}.` : ''].filter(Boolean).join(' ');
  return { at, r, note, rest: best(REST) };
}
/** Wordt de liftstatus nu opgehaald? */
export const loading = () => liftKeys().some(k => busy[k]);
/** Oudste tijdstip van de liftstatus over alle gebieden, of van één gebied. */
export function statusAt(area) {
  const l = (area ? [AREAS[area]] : Object.values(AREAS)).map(a => Math.max(saved('lrd_' + a.lr)?.data.t || 0, own(a.lr)?.t || 0)).filter(Boolean);
  return l.length ? Math.min(...l) : null;
}
/**
 * Hoe vers is de liftstatus, in woorden. -> { k: 'nu' | 'dicht' | 'vroeg' | 'oud' | 'leeg', kop, sub, next, at, stand }
 * at = wanneer er voor het laatst echt een antwoord van een bron kwam, stand = het tijdstip dat de bron eraan geeft, next = volgende opening als we die weten. Over meer gebieden telt de oudste.
 */
export function look(area, now = Date.now()) {
  const l = (area ? [AREAS[area]] : Object.values(AREAS)).map(a => {
    const d = saved('lrd_' + a.lr), z = saved('lr_' + a.lr), o = own(a.lr), k = Object.keys(OWN).find(q => OWN[q].lr === a.lr), t = d?.data.t || 0, lr = Math.min(d?.at ?? Infinity, z?.at ?? Infinity);
    return !t && !o ? null : { at: Math.max(isFinite(lr) ? lr : 0, k && saved(k)?.at || 0), t: Math.max(t, o?.t || 0), stand: o && o.t >= t ? o.stand || o.t : t };
  }).filter(Boolean), min = k => Math.min(...l.map(x => x[k])), net = navigator.onLine ? '' : 'Geen internet. ';
  if (!l.length) return { k: 'leeg', kop: 'Nog geen liftstatus', sub: net ? 'Geen internet' : 'Tik om op te halen', at: null, stand: null };
  const mis = area ? [] : Object.keys(AREAS).filter(a => !statusAt(a)), at = min('at'), stand = min('stand'), t = min('t'), o = opening(area, now), k = fresh(t, now, area) ? 'nu' : o.s === 'open' ? 'oud' : o.s, n = openText(o, now), next = n ? `Open ${n}` : '';
  const lack = mis.length ? `. Niet binnen: ${names(mis)}` : '', sub = `${net}Nagekeken ${when(at, now)}, stand ${when(stand, now)}${lack}`;
  return k === 'nu' ? { k, kop: `Nagekeken ${when(at, now)}`, sub: `${net}Liften, stand ${when(stand, now)}${lack}`, at, stand }
    : { k, kop: k === 'dicht' ? 'Liften dicht' : k === 'vroeg' ? 'Liften nog dicht' : sameDay(t, now) ? 'Liftstatus is te oud' : 'Geen liftstatus van vandaag', sub, next: k === 'oud' ? '' : next, at, stand };
}

/**
 * Aantallen van één gebied, uit de nieuwste bron: zoals pickResort, met erbij lt (tijdstip van de liften en pisten), at (wanneer Firn dat ophaalde), src (naam van de bron) en
 * stand (tijdstip dat het skigebied er zelf bij zet, null bij LiftRadar). Sneeuw en uren komen altijd van LiftRadar (t). null = nog niets.
 */
export function resort(area) {
  const lr = AREAS[area].lr, d = saved('lr_' + lr)?.data, o = own(lr);
  if (o && o.t >= (d?.t || 0)) return { ...d, ...o.tot, lt: o.t, at: o.at, src: o.src, stand: o.stand };
  return d ? { ...d, lt: d.t, at: saved('lr_' + lr).at, src: 'LiftRadar', stand: null } : null;
}

// ---------- alleen bewaren wat de app toont ----------
export function pickResort(j) {
  const c = o => (o && o.total ? { open: o.open, total: o.total, km: o.open_km ?? null, kmTotal: o.total_km ?? null, est: !!o.open_km_estimated } : null);
  const s = j.snow || {};
  const h = j.hours?.sessions?.find(x => x.kind === 'day');
  return {
    t: Date.parse(j.fetched_at) || null, status: j.status, lifts: c(j.lifts), slopes: c(j.slopes), hours: h?.from ? [h.from, h.to] : null, season: h?.starts || h?.ends ? [h.starts, h.ends] : null, odd: !!(h?.days || h?.varies || j.hours?.special_days?.length),
    snow: { top: s.mountain_cm ?? null, valley: s.valley_cm ?? null, fresh: s.fresh_cm ?? null, last: s.last_snowfall || null },
  };
}
export function pickDetails(j) {
  const m = l => Object.fromEntries((l || []).map(x => [x.id, [x.status, x.name, x.ref && x.ref.length < 4 ? x.ref : null]]));
  return { t: Date.parse(j.fetched_at) || null, lifts: m(j.lifts), slopes: m(j.slopes) };
}
const som = (a, b) => (a == null ? null : a + (b ?? 0)); // regen en buien staan bij de bron apart
/** { gebied: weer op de berg, met daarin midden: en dal: }. Zo blijft een oud bewaard antwoord (alleen de berg) gewoon werken, ook voor de melding. */
export function pickMeteo(j) {
  const o = {};
  (Array.isArray(j) ? j : [j]).forEach((x, i) => {
    if (!PUNTEN[i]) return;
    const [a, soort] = PUNTEN[i], h = x.hourly, now = x.current.time.slice(0, 13), k = Math.max(0, h.time.findIndex(t => t.slice(0, 13) === now));
    const w = {
      time: x.current.time, off: x.utc_offset_seconds, temp: x.current.temperature_2m, code: x.current.weather_code, wind: x.current.wind_speed_10m, gust: x.current.wind_gusts_10m,
      zero: h.freezing_level_height?.[k] ?? null, elev: x.elevation,
      byHour: pickHours(h, k),
      days: x.daily.time.map((d, q) => [d, x.daily.weather_code[q], x.daily.temperature_2m_min[q], x.daily.temperature_2m_max[q], x.daily.snowfall_sum[q], x.daily.wind_gusts_10m_max[q], som(x.daily.rain_sum?.[q], x.daily.showers_sum?.[q])]),
    };
    if (soort === 'berg') o[a] = w; else if (o[a]) o[a][soort] = w;
  });
  return o;
}
/**
 * Het weer op één plek: { a, k, w, e: hoogte, n: naam, st: station, at: [lengte, breedte] }, of null. Een oud bewaard antwoord gold voor een ander punt: dan geen naam en geen plek, alleen de hoogte.
 */
export function weather(a, k = 'berg', d = saved('meteo')?.data) {
  const p = WEER[a]?.[k], w = k === 'berg' ? d?.[a] : d?.[a]?.[k];
  return !p || w?.temp == null ? null : { a, k, w, e: w.elev, ...(Math.round(w.elev) === p[2] ? { n: p[3], st: p[4], at: [p[1], p[0]] } : { n: '', st: '', at: null }) };
}
/** Alle plekken van een gebied waar we weer van hebben, van boven naar beneden. Zonder gebied: alles. */
export function weathers(a) { const d = saved('meteo')?.data; return d ? (a ? [a] : BERG).flatMap(x => Object.keys(SOORT).map(k => weather(x, k, d))).filter(Boolean) : []; }
/** Tijdstip waar de getallen voor gelden (ms), en of dat te lang geleden is om nog te tonen. */
export const weatherAt = w => Date.parse(w.time + 'Z') - w.off * 1000;
export const weatherOld = (w, now = Date.now()) => now - weatherAt(w) > 6 * HOUR;
/**
 * Komende 72 uur vanaf het lopende uur. Kolom 13:00 = 13:00 tot 14:00. Neerslag en windstoten geeft Open-Meteo over het uur vóór het tijdstip:
 * die staan dus één plek verder in de lijst. Ontbreekt er iets, dan null.
 */
export function pickHours(h, k, n = 72) {
  if (!h.wind_gusts_10m) return null; // bewaard antwoord van vóór 0.2
  const len = Math.max(0, Math.min(n, h.time.length - k)), at = (a, o = 0) => [...Array(len)].map((_, i) => h[a]?.[k + i + o] ?? null);
  return { from: h.time[k], temp: at('temperature_2m'), code: at('weather_code'), wind: at('wind_speed_10m'), gust: at('wind_gusts_10m', 1), snow: at('snowfall', 1), rain: at('rain', 1).map((v, i) => som(v, h.showers?.[k + i + 1])), cloud: at('cloud_cover'), vis: at('visibility'), zero: at('freezing_level_height') };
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
    o[BERG[i]] = {
      off: x.utc_offset_seconds, elev: x.elevation ?? null, runs: S.length, from: d.time[1], sum: { 3: sum(3), 7: sum(7), 14: sum(14) },
      days: d.time.map((t, k) => ({ d: t, snow: [at(S, .1, k), at(S, .5, k), at(S, .9, k)], min: at(lo, .5, k), max: at(hi, .5, k), maxr: [at(hi, .1, k), at(hi, .9, k)], gust: at(g, .5, k) })).filter(q => q.snow[1] != null),
    };
  });
  return o;
}
/** Uren zon per dag: { gebied: { '2026-12-26': 7.5 } }. */
export function pickZon(j) { return Object.fromEntries((Array.isArray(j) ? j : [j]).map((x, i) => [BERG[i], Object.fromEntries(x.daily.time.map((d, k) => [d, x.daily.sunshine_duration[k] == null ? null : +(x.daily.sunshine_duration[k] / 3600).toFixed(1)]))])); }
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
/** Status per kaart-id: { [id]: { s, t, at, name, src, stand } }. t = hoe oud de status is, at = wanneer Firn hem ophaalde. Per lift en piste wint de nieuwste bron. */
export function statusMap(link, runs, lifts) {
  const out = {}, byId = {};
  for (const f of runs) byId[f.properties.id] = f.properties;
  for (const a of Object.values(AREAS)) {
    const e = saved('lrd_' + a.lr), o = own(a.lr), et = e ? e.data.t || e.at : 0;
    for (const kind of ['lifts', 'slopes']) for (const id of new Set([...Object.keys(e?.data[kind] || {}), ...Object.keys(o?.[kind] || {})])) for (const k of link[kind][`${a.lr}/${id}`] || []) {
      const x = e?.data[kind][id], y = o?.[kind][id], mine = y && o.t >= et;
      if (kind === 'slopes' && byId[k] && clash(x || y, byId[k])) continue;
      out[k] = mine ? { s: y[0], t: o.t, at: o.at, name: y[1], src: o.src, stand: o.stand } : { s: (x || y)[0], t: x ? et : o.t, at: x ? e.at : o.at, name: (x || y)[1], src: x ? 'LiftRadar' : o.src, stand: x ? null : o.stand };
    }
  }
  return out;
}
/** Is een liftstatus van dit moment nog bruikbaar als "nu"? Alleen dezelfde dag, hooguit 6 uur oud, en niet meer als het gebied dicht is (zonder gebied: het laatste gebied): bronnen laten liften daarna op open staan. */
export function fresh(t, now = Date.now(), area) {
  return recent(t, now) && opening(area, now).s !== 'dicht';
}
/** Vandaag en hooguit 6 uur oud, ook 's avonds. */
export const recent = (t, now = Date.now()) => !!t && now - t < 6 * HOUR && sameDay(t, now);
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

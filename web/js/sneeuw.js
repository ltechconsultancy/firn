// Scherm Sneeuw: per gebied liften, pisten, sneeuw, lawinegevaar en weer. Altijd met tijdstip.
import { I, esc, num, store, fig, againBtn } from './ui.js';
import { AREAS } from './names.js';
import * as live from './live.js';
import { about } from './sneeuwreken.js';
import { go } from './app.js';
import * as V from './bussen.js';

let busy = false, told = null;
/** Alles nu ophalen. De knop en de regels eronder zeggen daarna wanneer er gekeken is. app.js tekent daarna de kaart bij. */
async function again() {
  if (busy) return;
  busy = true; told = null; refresh();
  const [x] = await Promise.all([live.refresh().catch(() => ({ note: 'Ophalen lukt nu niet.' })), new Promise(ok => setTimeout(ok, 500))]);
  told = x.note ? { at: Date.now(), text: x.note + (x.r !== 'offline' && ['nieuw', 'zelfde'].includes(x.rest) ? ' Sneeuw en weer zijn wel nagekeken.' : '') } : null;
  busy = false; refresh();
}
let el, alive = 0, open = store.get('snowopen', {});
const LV = ['Geen oordeel', 'Laag', 'Matig', 'Aanzienlijk', 'Groot', 'Zeer groot'];
const PROB = { new_snow: 'verse sneeuw', wind_slab: 'stuifsneeuw', persistent_weak_layers: 'zwakke oude lagen', wet_snow: 'natte sneeuw', gliding_snow: 'glijdende sneeuw', cornices: 'overhangende randen', no_distinct_avalanche_problem: 'geen duidelijk probleem', favourable_situation: 'gunstig' };
const WX = c => (c <= 1 ? ['Zon', I.sun] : c === 2 ? ['Half bewolkt', I.part] : c === 3 ? ['Bewolkt', I.cloud] : c <= 48 ? ['Mist', I.fog] : c <= 57 ? ['Motregen', I.rain] : c <= 67 ? ['Regen', I.rain] : c <= 77 ? ['Sneeuw', I.snowy] : c <= 82 ? ['Buien', I.rain] : c <= 86 ? ['Sneeuwbuien', I.snowy] : ['Onweer', I.storm]);
const E = v => (v === 'treeline' ? 'boomgrens' : `${num(+v)} m`);
const band = l => (l.lo && l.hi ? `${E(l.lo)} tot ${E(l.hi)}` : l.lo ? `Boven ${E(l.lo)}` : l.hi ? `Onder ${E(l.hi)}` : 'Alle hoogtes');
/** Wanneer keken wij (at), en hoe oud is wat de bron geeft (t). word = hoe je dat noemt. */
const stamp = (t, src, at, old, word = 'stand') => `<p class="when">${old ? I.warn : I.time}<span>Nagekeken ${live.when(at)}<span class="bron">${src}, ${old ? '<b style="color:var(--ink)">verouderd</b>: ' : `${word} `}${live.when(t)}</span></span></p>`;

export function show(root) {
  el = root; const my = ++alive;
  draw();
  live.loadAll([...live.liftKeys(), 'avalanche', 'stations', 'meteo']).then(() => { if (my === alive) draw(); });
  live.loadAll(['vooruit', 'zon']).then(() => { if (my === alive) draw(); });
  return () => { alive++; told = null; };
}
function draw() {
  const pg = el.querySelector('.page'), sc = pg?.scrollTop || 0, side = Object.fromEntries([...el.querySelectorAll('.hrs')].map(h => [h.dataset.k, h.scrollLeft])), first = store.get('area'), z = live.look();
  const keys = Object.keys(AREAS).sort((a, b) => (b === first) - (a === first));
  el.innerHTML = `<div class="page"><div class="head sn-head"><div class="g"><h1>Sneeuw</h1><div class="versknop" aria-live="polite">${againBtn('again', 'Verversen', `${navigator.onLine ? '' : 'Geen internet. '}${z.at ? `Liften nagekeken ${live.when(z.at)}` : 'Nog geen gegevens'}`, { busy: busy || !z.at && live.loading(), note: told && Date.now() - told.at < 5 * 60e3 ? told.text : '' })}</div></div><button class="btn sq" data-act="info" aria-label="Bronnen">${I.info}</button></div>
    ${navigator.onLine ? '' : `<section class="card" style="background:var(--yellow);color:#0A0A0A"><h2>Geen internet</h2><p style="margin-top:4px">Je ziet de laatst bewaarde gegevens. Let op het tijdstip.</p></section>`}
    <button class="btn choice pri" data-act="map"><span>Sneeuwkaart<span class="small">Wat valt er, wat ligt er</span></span>${I.next}</button>
    ${V.blok()}${keys.map(k => area(k, open[k] ?? k === keys[0])).join('')}</div>`;
  el.querySelector('.page').scrollTop = sc;
  for (const h of el.querySelectorAll('.hrs')) h.scrollLeft = side[h.dataset.k] || 0;
}
/** Kopregel die iets in- en uitklapt. Overal hetzelfde: hele regel tikbaar, pijltje rechts, dicht = alleen deze regel. val = kort de waarde als hij dicht is. */
const bar = (id, tag, title, on, val = '') => `<button class="fold" data-act="fold" data-k="${id}" aria-expanded="${on}"><${tag}>${title}</${tag}>${on || !val ? '' : `<span class="val">${val}</span>`}<span class="ico" style="transform:rotate(${on ? 180 : 0}deg)">${I.down}</span></button>`;
const SHUT = { uur: 1, vooruit: 1, station: 1 }; // standaard dicht
function sub(k, id, title, val, body) {
  if (!body) return '';
  const on = open[`${k}/${id}`] ?? !SHUT[id];
  return `<div class="sub">${bar(`${k}/${id}`, 'h3', title, on, val)}${on ? `<div class="in">${body()}</div>` : ''}</div>`;
}
/** Officiële pagina met geopende liften, alle gecontroleerd op 25-12-2026. */
export const LIFTPAGE = {
  hintertux: [['Liftpagina Hintertux', 'https://www.hintertuxergletscher.at/de/informationen/aktuelles/geoeffnete-anlagen/']],
  mayrhofen: [['Liftpagina Mayrhofen', 'https://www.mayrhofen.at/de/mountopolis/winter/pistenplan-geoeffnete-anlagen']],
  hochzillertal: [['Liftpagina Hochzillertal', 'https://www.hochzillertal.com/skiregion/schneebericht'], ['Liftpagina Hochfügen', 'https://www.hochfuegenski.com/am-berg/live-aktuelles/geoeffnete-lifte-pisten/']],
  arena: [['Liftpagina Zillertal Arena', 'https://www.zillertalarena.com/info-service/livecams-wetter/schneebericht/']],
  spieljoch: [['Liftpagina Spieljoch', 'https://www.spieljochbahn.at/winter/schneebericht-anlagen/']],
};
const links = k => `<div class="links">${LIFTPAGE[k].map(([n, u]) => `<a class="btn" href="${u}" target="_blank" rel="noopener noreferrer">${n}${OUT}</a>`).join('')}</div>`;
const OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true"><path d="M10 4H4v16h16v-6 M14 3h7v7 M20 4l-9 9"/></svg>';
function area(k, isOpen) {
  const head = bar(k, 'h2', AREAS[k].n, isOpen);
  if (!isOpen) return `<section class="card area">${head}</section>`;
  const d = live.resort(k), s = live.saved('stations')?.data[k], w = live.saved('meteo')?.data[k], o = live.opening(k), old = d && !live.fresh(d.lt, Date.now(), k), done = old && o.s !== 'open', stale = old && (!done || Date.now() - d.lt > 864e5), late = d && Date.now() - d.t > 20 * 3600e3, next = live.openText(o), st = s && Date.now() - s.t < 12 * 3600e3 ? s : null;
  const part = (o, n) => (o ? `<div class="num"><b>${old ? '–' : num(o.open)}<i>van ${num(o.total)}</i></b><span>${n} open</span>${old ? '' : `<div class="bar" aria-hidden="true"><i style="width:${Math.round(o.open / Math.max(1, o.total) * 100)}%"></i></div>`}</div>` : fig('–', '', `${n} open`));
  const fresh = st?.d24 != null ? Math.max(0, st.d24) : d?.snow?.fresh, cm = d?.snow?.top != null ? `${num(d.snow.top)} cm` : '';
  const none = !d && !w && !s ? '<p class="in">Nog geen gegevens. Open dit scherm een keer met internet.</p>' : '';
  return `<section class="card area">${head}${none}
    ${sub(k, 'lift', 'Liften en pisten', d?.lifts ? (done ? 'dicht' : old ? 'verouderd' : `${num(d.lifts.open)} van ${num(d.lifts.total)}`) : '', () => `${d ? `<div class="nums">${part(d.lifts, 'liften')}${part(d.slopes, 'pisten')}</div>${done ? `<p style="margin-top:8px"><b>De liften zijn ${o.s === 'dicht' ? 'nu' : 'nog'} dicht${next ? `, ${next}` : ''}.</b></p>` : ''}${stamp(d.stand || d.lt, d.src, d.at, stale)}` : `<p>${live.loading() ? 'Liftstatus ophalen' : 'De liftstatus van dit gebied is nog niet binnen.'}</p>`}<p class="small" style="margin-top:10px">Actueler staat het bij het skigebied zelf:</p>${links(k)}`)}
    ${sub(k, 'sneeuw', 'Sneeuw', cm, d?.snow && (() => `<div class="nums">${fig(num(d.snow.top), 'cm', `berg${d.snow.valley != null ? `, dal ${num(d.snow.valley)} cm` : ''}`)}${fig(fresh == null ? '–' : `+${num(fresh)}`, fresh == null ? '' : 'cm', fresh == null ? 'vers, onbekend' : 'vers in 24 uur')}</div>${stamp(d.t, 'LiftRadar', live.saved('lr_' + AREAS[k].lr).at, late)}`))}
    ${danger(k)}${weather(k, w)}${ahead(k)}${s ? sub(k, 'station', 'Meetstation', st ? `${num(s.hs)} cm` : 'verouderd', () => station(s)) : ''}
  </section>`;
}
function danger(k) {
  const av = live.saved('avalanche');
  if (!av) return '';
  const list = live.REGIONS[k].map(n => [n, av.data[n]]).filter(x => x[1]);
  if (!list.length) return '';
  const sig = b => JSON.stringify([b.levels, b.from]), uniq = list.filter((x, i) => list.findIndex(y => sig(y[1]) === sig(x[1])) === i);
  const top = uniq.flatMap(([, b]) => (b.to && Date.now() > b.to ? [] : b.levels)).sort((x, y) => y.v - x.v)[0], low = x => band(x)[0].toLowerCase() + band(x).slice(1);
  return sub(k, 'lawine', 'Lawinegevaar', top ? `${top.v || '?'} ${low(top)}` : 'verlopen', () => `<p class="small">Buiten de piste</p>${uniq.map(([n, b]) => {
    const old = b.to && Date.now() > b.to, all = [...b.levels].sort((x, y) => (y.lo ? 1 : 0) - (x.lo ? 1 : 0));
    const later = all.some(l => l.p === 'later') ? { earlier: 'ochtend: ', later: 'middag: ' } : {};
    return `${uniq.length > 1 ? `<p class="small" style="margin-top:8px">${esc(n)}</p>` : ''}${all.map(l => `<div class="row" style="margin-top:8px"><span class="dl l${l.v}">${l.v || '?'}</span><div class="g"><b>${LV[l.v]}</b><p class="small">${later[l.p] || ''}${band(l)}</p></div></div>`).join('')}
      ${b.probs.length ? `<p class="small" style="margin-top:8px">Let op: ${[...new Set(b.probs.map(p => PROB[p.k] || p.k))].join(', ')}.</p>` : ''}${stamp(b.pub, 'avalanche.report', av.at, old, 'bericht van')}${old ? `<p class="small">Dit bericht geldt niet meer. ${av.at > b.to ? 'Er is nog geen nieuw bericht.' : 'Tik bovenaan op Verversen.'}</p>` : b.to ? `<p class="small">Geldig tot ${live.when(b.to)}.</p>` : ''}`;
  }).join('')}`);
}
function weather(k, w) {
  if (!w) return '';
  const got = live.saved('meteo').at, t = Date.parse(w.time + 'Z') - w.off * 1000, old = Date.now() - t > 6 * 3600e3, [txt, ic] = WX(w.code), today = new Date().toLocaleDateString('sv');
  const days = w.days.filter(d => d[0] >= today).slice(0, 4);
  return sub(k, 'weer', 'Weer', old ? 'verouderd' : `${num(w.temp)}°`, () => `<p class="small">Op ${num(w.elev)} m</p>
    <div class="row" style="margin-top:8px"><span style="width:44px;height:44px">${ic}</span><div class="num"><b style="font-size:32px">${num(w.temp)}°</b></div><div class="g"><b>${txt}</b><p class="small">Wind ${num(w.wind)}, stoten ${num(w.gust)} km/u${w.zero != null ? `. Vorstgrens ${num(Math.round(w.zero / 50) * 50)} m` : ''}</p></div></div>
    <div class="wx">${days.map(d => `<div><b>${d[0] === today ? 'vandaag' : live.day(Date.parse(d[0] + 'T12:00')).slice(0, 2)}</b>${WX(d[1])[1]}<div class="small" style="color:var(--ink)">${num(d[2])}° / ${num(d[3])}°</div><div class="small">${d[4] >= .5 ? `+${num(d[4])} cm` : 'droog'}</div></div>`).join('')}</div>
    ${stamp(t, 'Open-Meteo', got, old)}`) + hours(k, w, t, old, got);
}
/** Per uur vanaf nu, opzij te schuiven. Zicht als de bron dat geeft, anders bewolking. */
function hours(k, w, t, old, got) {
  const h = w.byHour; if (!h) return '';
  const t0 = Date.parse(h.from + 'Z') - w.off * 1000, skip = Math.max(0, Math.floor((Date.now() - t0) / 3600e3)), at = i => new Date(t0 + i * 3600e3 + w.off * 1000); // klok van het skigebied
  const ix = h.temp.map((_, i) => i).slice(skip);
  if (!ix.length) return '';
  const sum = h.snow.slice(skip, skip + 24).filter(v => v != null).reduce((a, b) => a + b, 0), wet = ix.some(i => h.rain[i] >= .1), vis = ix.some(i => h.vis[i] != null);
  const row = (n, unit, f, cls = '') => `<tr class="${cls}"><th scope="row">${n}<small>${unit}</small></th>${ix.map(i => `<td>${f(i)}</td>`).join('')}</tr>`, v = (x, d) => (x == null ? '–' : num(x, d));
  const km = m => (m == null ? '–' : m < 950 ? `${num(Math.max(.1, m / 1000), 1)}` : m >= 20000 ? '20+' : num(m / 1000));
  const body = () => `<div class="hrs" data-k="${k}" tabindex="0" role="region" aria-label="Weer per uur, schuif opzij"><table><thead><tr><th scope="col">Uur</th>${ix.map((i, q) => `<td class="${at(i).getUTCHours() === 0 ? 'new' : ''}">${q === 0 ? 'nu' : at(i).getUTCHours() === 0 ? DAY[at(i).getUTCDay()] : String(at(i).getUTCHours()).padStart(2, '0')}</td>`).join('')}</tr></thead><tbody>
    ${row('Weer', '', i => (h.code[i] == null ? '–' : `<span title="${WX(h.code[i])[0]}">${WX(h.code[i])[1]}</span>`))}${row('Temp.', '°C', i => v(h.temp[i]), 'big')}${row('Sneeuw', 'cm', i => (h.snow[i] == null ? '–' : h.snow[i] >= .1 ? `<b>${num(h.snow[i], h.snow[i] < 10 ? 1 : 0)}</b>` : '0'))}${wet ? row('Regen', 'mm', i => (h.rain[i] == null ? '–' : h.rain[i] >= .1 ? `<b>${num(h.rain[i], 1)}</b>` : '0')) : ''}
    ${row('Wind', 'km/u', i => v(h.wind[i]))}${row('Stoten', 'km/u', i => (h.gust[i] >= 60 ? `<b>${v(h.gust[i])}</b>` : v(h.gust[i])))}${vis ? row('Zicht', 'km', i => km(h.vis[i])) : row('Bewolkt', '%', i => v(h.cloud[i]))}${row('Vorst', 'm', i => (h.zero[i] == null ? '–' : num(Math.round(h.zero[i] / 50) * 50)))}</tbody></table></div>
    <p class="small" style="margin-top:8px">Verwachting op ${num(w.elev)} m. Vorst = hoogte waar het 0° is.</p>${stamp(t, 'Open-Meteo', got, old)}`;
  return sub(k, 'uur', 'Weer per uur', sum >= .5 ? `+${num(sum)} cm in 24 u` : 'droog', body);
}
const span = ([lo, , hi], unit = '') => { const a = about(lo), b = about(hi); return hi < 1 ? 'geen' : a === b ? `ca. ${num(b)}${unit}` : `${num(a)} tot ${num(b)}${unit}`; };
const T = d => live.day(Date.parse(d + 'T12:00'));
/** Komende 14 dagen. Hoe verder weg, hoe minder er staat en hoe rustiger het getekend is. */
function ahead(k) {
  const e = live.saved('vooruit'), w = e?.data[k], today = new Date().toLocaleDateString('sv');
  if (!w) return '';
  const old = Date.now() - e.at > 24 * 3600e3, days = w.days.map(x => ({ ...x, n: Math.round((Date.parse(x.d) - Date.parse(today)) / 864e5) })).filter(x => x.n >= 0 && x.n <= 14);
  if (days.length < 2) return '';
  const zon = live.saved('zon')?.data[k] || {}; // apart: de dagsom zon van de 51 berekeningen klopt niet (telt maar 1 van elke 3 uur)
  for (const x of days) x.sun = zon[x.d] ?? null;
  const top = Math.max(15, ...days.map(x => x.snow[2])), b = live.bestDay(days, today), sums = Date.parse(w.from) - Date.parse(today) === 864e5;
  const bar = ([lo, mid, hi]) => (hi < 1 ? '' : `<i style="left:${lo / top * 100}%;right:${100 - hi / top * 100}%"></i><u style="left:${mid / top * 100}%"></u>`);
  const row = x => `<tr class="${x.n > 7 ? 'far' : ''}"><th scope="row">${x.n === 0 ? 'vandaag' : T(x.d).replace(/ [a-z]+$/, '')}</th><td class="s"><b>${span(x.snow, ' cm')}</b><span class="rng" aria-hidden="true">${bar(x.snow)}</span></td>${x.n > 7 ? `<td colspan="3">${num(x.maxr[0])}° tot ${num(x.maxr[1])}°</td>` : `<td>${num(x.min)}°<br>${num(x.max)}°</td><td>${x.gust >= 70 ? `<b>${num(x.gust)}</b>` : num(x.gust)}</td><td>${x.sun == null ? '–' : num(x.sun)}</td>`}</tr>`;
  const part = (n, sub, l, cols) => (l.length ? `<tbody><tr class="part"><th colspan="2"><b>${n}</b> ${sub}</th>${cols}</tr>${l.map(row).join('')}</tbody>` : '');
  const cols = '<td>min<br>max</td><td>stoten<br>km/u</td><td>zon<br>uur</td>';
  return sub(k, 'vooruit', 'Komende 14 dagen', sums && w.sum[7] ? `${span(w.sum[7], ' cm')}, 7 d` : '', () => `${sums ? `<div class="sums">${[3, 7, 14].map(n => (w.sum[n] ? `<div><b>${span(w.sum[n])}</b><span>cm, ${n} dagen</span></div>` : '')).join('')}</div>` : ''}
    ${b ? `<p class="best"><b>Beste dag: ${T(b.d)}.</b> ${[b.fresh >= 1 ? `Ca. ${num(about(b.fresh))} cm vers van de dag ervoor` : 'Geen verse sneeuw', b.gust < 50 ? 'weinig wind' : `windstoten tot ${num(b.gust)} km/u`, b.sun >= 1 ? `${num(b.sun)} uur zon` : 'geen zon'].join(', ')}.${b.n > 3 ? ' Dit kan nog schuiven.' : ''}</p>` : ''}
    <table class="fc">${part('Betrouwbaar', '', days.filter(x => x.n <= 3), cols)}${part('Redelijk', 'zeker', days.filter(x => x.n > 3 && x.n <= 7), cols)}${part('Alleen een trend', '', days.filter(x => x.n > 7), '<td colspan="3">max</td>')}</table>
    <p class="small" style="margin-top:8px">Sneeuw: zo ver lopen ${w.runs} berekeningen uiteen (10 tot 90 %), het streepje is het midden. Optelling vanaf morgen.</p><p class="when">${old ? I.warn : I.time}<span>${old ? '<b style="color:var(--ink)">Verouderd</b>, nagekeken' : 'Nagekeken'} ${live.when(e.at)}<span class="bron">ECMWF via Open-Meteo</span></span></p>`);
}
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const station = s => `<p><b>${esc(s.n)}</b></p><p style="margin-top:4px">${num(s.e)} m: ${num(s.hs)} cm sneeuw${s.d24 != null ? `, ${s.d24 >= 0 ? '+' : '−'}${num(Math.abs(s.d24))} cm in 24 uur` : ''}${s.temp != null ? `, ${num(s.temp, 1)}°` : ''}</p>${stamp(s.t, 'avalanche.report', live.saved('stations').at, Date.now() - s.t > 12 * 3600e3, 'gemeten')}`;
export const acts = { again, ...V.knoppen(() => draw()), info: () => go('info'), map: () => go('kaart/sneeuw'), fold(b) { const k = b.dataset.k; open = { ...open, [k]: b.getAttribute('aria-expanded') !== 'true' }; store.set('snowopen', open); draw(); } };
export const refresh = () => el?.isConnected && el.querySelector('.page') && draw();

// Bus en trein in beeld: het kaartje van een halte, het scherm Bus en trein, 'mijn halte' en het blok 'Bus' op Kaart, Sneeuw en Opnemen.
// Mijn halte blijft op de telefoon: hij staat alleen in de opslag van de app en gaat nergens heen.
import { $, I, esc, store, toast, km } from './ui.js';
import * as B from './bus.js';
import * as K from './klap.js';
import * as native from './native.js';
import { D } from './data.js';
import { fresh, tirol } from './live.js';
import { R } from './rec.js';
import { go } from './app.js';

const OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true"><path d="M10 4H4v16h16v-6 M14 3h7v7 M20 4l-9 9"/></svg>';
const MND = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'], dag = s => `${+s.slice(8)} ${MND[+s.slice(5, 7) - 1]}`;
export const mijn = () => { const h = store.get('halte'); return h && (!B.ready() || B.halte(h)) ? h : null; };
const naam = h => h.n, waar = h => (h.n.startsWith(h.pl) || h.lift ? h.lift ? h.pl : '' : h.pl), changed = () => dispatchEvent(new Event('firn.bus'));

/** De skiroute Aschau: volgens het skigebied zelf als we de stand van vandaag hebben, anders wat de dienstregeling verwacht. */
export function sync() {
  if (!B.ready()) return false;
  const f = D.byId[B.data().skiroute], s = f && D.status[f.properties.id], now = Date.now(), v = s && fresh(s.t, now, 'hochzillertal') && (s.s === 'open' ? 'open' : s.s === 'closed' ? 'dicht' : null), old = store.get('skiroute');
  if (v) { if (old?.s !== v || old?.d !== tirol(now).d) store.set('skiroute', { s: v, d: tirol(now).d }); return B.setRoute(v, now); }
  return B.setRoute(old?.d === tirol(now).d ? old.s : null, now); // na sluiten: de laatste stand van vandaag
}
let started = null;
export const start = () => (started ||= B.load().then(b => { if (!b) { started = null; return null; } sync(); changed(); peil(); return b; }));

// ---------- teksten ----------
const over = (at, now) => { const m = Math.round((at - now) / 60e3); return m < 1 ? 'nu' : m < 60 ? `over ${m} min` : `over ${Math.floor(m / 60)} u ${String(m % 60).padStart(2, '0')}`; };
const nrs = l => { const x = B.lijn(l); return x.s === 'trein' ? 'trein' : x.s === 'skibus' ? `lijn ${x.nr}` : `bus ${x.nr}`; };
const aan = t => (t.arr == null ? '' : `, aan ${B.hhmm(t.arr)}`), kortLift = id => B.halte(id).n.replace('Dalstation ', '');
/** Eén rit als zin, voor navigatie en melding: "Bus 4 om 08:06 vanaf Erlach, aan 08:26". */
export const zin = t => { const x = B.lijn(t.l); return `${x.s === 'trein' ? 'Trein' : 'Bus ' + x.nr} om ${B.hhmm(t.dep)} vanaf ${naam(B.halte(t.van))}${aan(t)}`; };

/** Kort, voor de melding: "Bus 4 om 08:55, aan 09:00". */
export const kort = t => { const x = B.lijn(t.l); return `${x.s === 'trein' ? 'Trein' : 'Bus ' + x.nr} om ${B.hhmm(t.dep)}${aan(t)}`; };

// ---------- een halte ----------
let dagen = {};
/** Welke dalstations een rit aandoet, met de tijd erbij: "Karspitzbahn 09:15, Rosenalmbahn 09:18". */
const stations = l => l.map(([h, m]) => `${kortLift(h)}${m == null ? '' : ' ' + B.hhmm(m)}`).join(', ');
const uitleg = (t, r) => (r.gebied === 'arena' ? `${nrs(t.l)}. ${r.soort === 'heen' ? stations([[t.naar, t.arr], ...t.ook]) : `${stations([[t.van, t.dep], ...t.ook])}${aan(t)}`}` : nrs(t.l) + aan(t));
const rij = (t, now, r, eerst) => `<div class="bus-r ${eerst ? 'eerst' : ''}"><b class="bus-t">${B.hhmm(t.dep)}</b><span class="g"><b>${over(t.at, now)}</b><small>${uitleg(t, r)}</small></span></div>`;
function richting(r, now, id) {
  const s = B.straks(r, now), k = id + r.key, on = !!dagen[k], P = r.l.map(l => [l, B.periode(l, now)]), weg = P.every(([, p]) => p), d = r.l.map(l => B.dienst(l, now)).find(Boolean), m = tirol(now).m;
  let h;
  if (weg) { const [l, p] = P[0]; h = `<p class="bus-n">${p.k === 'beperkt' ? 'Deze dagen rijdt er een beperkte skibus. De tijden staan niet in de dienstregeling.' : p.k === 'nog niet' ? `Rijdt vanaf ${dag(p.van)}.` : `Reed tot en met ${dag(p.tot)}. Nieuwe tijden hebben we nog niet.`}</p><div class="links"><a class="btn" href="${esc(B.bron(l).url)}" target="_blank" rel="noopener noreferrer">Kijk op de officiële pagina${OUT}</a></div>`; }
  else if (!s.next.length) h = `<p class="bus-n">${s.all.length ? 'Vandaag gaat er geen meer.' : 'Vandaag rijdt hij niet.'}${s.morgen ? ` Morgen de eerste om <b>${B.hhmm(s.morgen.dep)}</b>${aan(s.morgen)}.` : ''}</p>`;
  else {
    const l = s.laatste, left = l.dep - m;
    h = s.next.slice(0, r.soort === 'lijn' ? 2 : 3).map((t, i) => rij(t, now, r, !i)).join('')
      + (r.soort !== 'heen' ? `<p class="bus-l"><span class="tag ${left <= 45 ? 'warn' : 'soft'}">${left <= 45 ? I.warn : I.time}Laatste ${r.soort === 'terug' ? 'terug ' : ''}${B.hhmm(l.dep)}</span></p>` : '');
  }
  if (!weg && s.all.length) h += `<button class="btn klein" data-act="busdag" data-k="${k}" aria-expanded="${on}">${on ? 'Hele dag dicht' : `Hele dag (${s.all.length})`}${K.arrow(on, true)}</button>${on ? `<div class="bus-d">${s.all.map(t => `<span class="${t.dep < m ? 'weg' : ''}"><b>${B.hhmm(t.dep)}</b>${t.arr == null ? '' : `<small>aan ${B.hhmm(t.arr)}</small>`}${r.l.length > 1 ? `<small>${nrs(t.l)}</small>` : ''}</span>`).join('')}</div>` : ''}`;
  const zonder = r.soort === 'terug' && s.all.some(t => t.arr == null) ? '<p class="small">Wanneer hij hier aankomt staat niet in de dienstregeling.</p>' : '', dienst = !weg && d ? `<p class="small">Dienst: skiroute Aschau ${d.als}${d.echt ? ', stand van vandaag' : ', verwacht'}.</p>` : '';
  return `<section class="bus-g"><h3>${esc(r.titel)}</h3>${h}${zonder}${dienst}</section>`;
}
/** Alles over één halte. Kop zit er niet in. */
export function lichaam(id, now = Date.now()) {
  const h = B.halte(id); if (!h) return '';
  sync();
  const l = B.richtingen(id), middag = tirol(now).m >= 750, rang = { heen: middag ? 1 : 0, terug: middag ? 0 : 1, lijn: 2 }, mij = mijn() === id, L = [...new Set(l.flatMap(r => r.l))], vijf = B.bij(h.p, 600, x => x.id !== id && (x.trein && !h.trein || !L.length)).slice(0, 1);
  const bronnen = [...new Map(L.map(q => [B.lijn(q).b, B.bron(q)])).values()], tz = new Date(now).getTimezoneOffset() * -60e3 !== tirol(now).off;
  return `<button class="btn bus-m ${mij ? 'on' : ''}" data-act="bushalte" data-id="${id}" aria-pressed="${mij}">${mij ? I.check : I.place}${mij ? 'Dit is mijn halte' : 'Maak dit mijn halte'}</button>
    ${l.sort((a, b) => rang[a.soort] - rang[b.soort]).map(r => richting(r, now, id)).join('')}
    ${vijf.map(x => `<button class="item" data-act="busopen" data-id="${x.h.id}"><span class="shield lift">${I.trein}</span><span class="g"><b>${esc(x.h.n)}</b><span class="small">Ongeveer ${B.lopen(x.d)} min lopen</span></span><span class="ico">${I.next}</span></button>`).join('')}
    <p class="small bus-b">${tz ? 'Tijden op de klok van Oostenrijk. ' : ''}Verwachte tijden, geen live gegevens.${h.ca ? ' De plek van deze halte is ongeveer.' : ''}</p>
    <div class="links bus-s">${bronnen.map(b => `<a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">${esc(b.n)}</a><span class="small">Geldig ${esc(b.geldig)}. Opgehaald ${dag(b.op)} ${b.op.slice(0, 4)}.</span>`).join('')}</div>`;
}
/** Kop en inhoud voor het blad op de kaart. */
export const kaartje = id => { const h = B.halte(id), l = B.lijnenVan(id).map(nrs); return { kop: `<span class="shield lift">${h.trein ? I.trein : I.bus}</span><span class="g"><h2>${esc(naam(h))}</h2><span class="small">${esc([waar(h), ...l].filter(Boolean).join(', '))}</span></span>`, body: lichaam(id) }; };

// ---------- mijn halte ----------
export function kies(id) {
  const weg = mijn() === id;
  if (weg) store.del('halte'); else { store.set('halte', id); toast(`${naam(B.halte(id))} is nu jouw halte. Dat blijft op deze telefoon.`); }
  changed();
}
let near = null, asked = false;
const vroegLaat = now => { const m = tirol(now).m; return m >= 300 && m < 660 || m >= 960; };
/** Mijn plek als de app hem toch al weet: van de opname of van de kaart. */
export function plek(p) { const f = R.state.lastFix; return f && Date.now() - f.t < 5 * 60e3 && (f.acc || 0) <= 100 ? [f.lon, f.lat] : p || (near && Date.now() - near.at < 10 * 60e3 ? near.p : null); }
/** Eén keer per keer openen kijken of je bij een halte staat, alleen als je er nog geen koos en de app je plek al mag weten. */
async function peil() {
  if (asked || mijn() || !vroegLaat(Date.now()) || nee()) return;
  asked = true;
  try { if (native.has() ? !native.state().perm?.location : (await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return; } catch { return; }
  navigator.geolocation?.getCurrentPosition(({ coords: c }) => { if (c.accuracy <= 100) { near = { p: [c.longitude, c.latitude], at: Date.now() }; if (voorstel()) changed(); } }, () => {}, { enableHighAccuracy: false, maximumAge: 10 * 60e3, timeout: 15e3 });
}
const nee = () => { const n = store.get('halte-nee', []); return n.length > 1 || n.includes(tirol(Date.now()).d); };
/** Sta je 's ochtends of 's avonds binnen 150 m van een halte? Dan is dat waarschijnlijk de jouwe. */
export function voorstel(p, now = Date.now()) {
  if (!B.ready() || mijn() || !vroegLaat(now) || nee()) return null;
  const q = plek(p); return q ? B.bij(q, 150, h => !h.lift)[0] || null : null;
}
const vraag = v => `<div class="bus-v"><span class="ico">${I.bus}</span><span class="g"><b>Is dit je halte?</b><small>${esc(naam(v.h))}, ${km(Math.max(10, Math.round(v.d / 10) * 10))}</small></span><button class="btn klein pri" data-act="bushalte" data-id="${v.h.id}">Ja</button><button class="btn klein" data-act="busnee">Nee</button></div>`;

// ---------- blok 'Bus' ----------
/** Wat nu telt: 's ochtends naar de lift, daarna terug, en na de laatste bus de eerste van morgen. -> { heen, l: [{ r, s }] } */
export function nu(id, now = Date.now()) {
  const all = B.richtingen(id).filter(r => r.gebied || r.soort === 'terug').map(r => ({ r, s: B.straks(r, now) })), pick = k => all.filter(x => x.r.soort === k && x.s.next.length).sort((a, b) => a.s.next[0].dep - b.s.next[0].dep);
  const heen = pick('heen'), terug = pick('terug'), vroeg = tirol(now).m < 750;
  if (vroeg && heen.length || !terug.length && heen.length) return { heen: true, l: heen };
  if (terug.length) return { heen: false, l: terug };
  const m = all.filter(x => x.r.soort === 'heen' && x.s.morgen).sort((a, b) => a.s.morgen.dep - b.s.morgen.dep); return m.length ? { morgen: true, l: m } : null;
}
const kop = r => (r.gebied === 'arena' ? 'Arena' : r.gebied === 'hochzillertal' ? 'Hochzillertal' : r.titel);
/** Eén regel voor onder op de kaart. */
export function chip(p, now = Date.now()) {
  if (!B.ready()) return '';
  sync();
  const v = voorstel(p, now); if (v) return vraag(v);
  const id = mijn(), n = id && nu(id, now); if (!n) return '';
  const [a, ...rest] = n.l, t = n.morgen ? a.s.morgen : a.s.next[0], left = a.s.laatste ? a.s.laatste.dep - tirol(now).m : 1e3;
  const regel = `${n.morgen ? 'Morgen ' : ''}${B.hhmm(t.dep)} ${a.r.soort === 'terug' ? `terug van ${kop(a.r)}` : `naar ${kop(a.r)}`}`;
  const sub = [nrs(t.l).replace(/^./, c => c.toUpperCase()) + (n.morgen ? '' : `, ${over(t.at, now)}`), a.r.soort === 'terug' ? (a.s.next.length === 1 ? 'Dit is de laatste' : `Laatste ${B.hhmm(a.s.laatste.dep)}`) : rest[0] && !n.morgen ? `${kop(rest[0].r)} ${B.hhmm(rest[0].s.next[0].dep)}` : aan(t).slice(2)].filter(Boolean).join('. ');
  return `<button class="chip knop bus-k ${a.r.soort === 'terug' && left <= 45 ? 'warn' : ''}" data-act="bus">${B.lijn(t.l).s === 'trein' ? I.trein : I.bus}<span><b>${esc(regel)}</b><small>${esc(sub)}</small></span></button>`;
}
/** Kaartje voor Sneeuw en Opnemen. */
export function blok(p, now = Date.now()) {
  if (!B.ready()) return '';
  sync();
  const v = voorstel(p, now); if (v) return `<section class="card" style="padding:4px 14px">${vraag(v)}</section>`;
  const id = mijn(), n = id && nu(id, now);
  if (!id) return `<button class="btn choice" data-act="bus"><span>Bus en trein<span class="small">Kies je halte</span></span>${I.next}</button>`;
  const h = B.halte(id); if (!n) return `<button class="btn choice" data-act="bus"><span>Bus en trein<span class="small">${esc(naam(h))}</span></span>${I.next}</button>`;
  const tijden = x => (n.morgen ? [x.s.morgen] : x.s.next.slice(0, 3)), t0 = tijden(n.l[0])[0];
  return K.fold('bus', 'Bus', `<p class="small">${n.morgen ? 'Morgen vanaf ' : n.heen ? 'Vanaf ' : 'Terug naar '}${esc(naam(h))}</p>${n.l.map(x => { const l = tijden(x), left = x.s.laatste ? x.s.laatste.dep - tirol(now).m : 1e3; return `<div class="bus-r eerst"><b class="bus-t">${B.hhmm(l[0].dep)}</b><span class="g"><b>${n.heen || n.morgen ? 'Naar' : 'Van'} ${esc(kop(x.r))}</b><small>${nrs(l[0].l)}${n.morgen ? '' : `, ${over(l[0].at, now)}`}${aan(l[0])}${l.length > 1 ? `. Daarna ${l.slice(1).map(t => B.hhmm(t.dep)).join(', ')}` : ''}</small></span></div>${n.heen || n.morgen ? '' : `<p class="bus-l"><span class="tag ${left <= 45 ? 'warn' : 'soft'}">${left <= 45 ? I.warn : I.time}Laatste terug ${B.hhmm(x.s.laatste.dep)}</span></p>`}`; }).join('')}
    <button class="btn" data-act="bus" style="margin-top:12px;width:calc(100% - var(--sh))">Alle tijden</button>`, { val: `${n.morgen ? 'morgen ' : ''}${B.hhmm(t0.dep)}` });
}

// ---------- scherm ----------
let el = null, arg = null, zoek = '', alive = 0, list = null;
export function show(root, a) {
  el = root; arg = a || null; zoek = ''; list = null; const my = ++alive;
  draw(); start().then(b => { if (my !== alive) return; if (!b) el.innerHTML = '<div class="page"><h1>Bus en trein</h1><p>De dienstregeling kon niet laden. Sluit de app en open hem opnieuw.</p></div>'; else draw(); });
  return () => { alive++; el = null; };
}
const kiezer = () => {
  const w = zoek.trim().toLowerCase(), all = list || B.data().haltes.map(h => ({ h })), hit = all.filter(({ h }) => !w || `${h.n} ${h.pl}`.toLowerCase().includes(w)), knop = ({ h, d }) => `<button class="item" data-act="busopen" data-id="${h.id}"><span class="shield lift">${h.trein ? I.trein : I.bus}</span><span class="g"><b>${esc(naam(h))}</b><span class="small">${esc([d == null ? '' : km(Math.round(d / 10) * 10), h.pl, ...B.lijnenVan(h.id).map(nrs)].filter(Boolean).join(', '))}</span></span><span class="ico">${I.next}</span></button>`;
  if (list || w) return hit.slice(0, w ? 40 : 12).map(knop).join('') || '<p style="padding:18px 4px">Geen halte gevonden.</p>';
  const orde = ['Aschau', 'Kaltenbach', 'Zell']; const pl = [...new Set(hit.map(x => x.h.pl))].sort((a, b) => (orde.indexOf(a) + 9) % 9 - (orde.indexOf(b) + 9) % 9 || a.localeCompare(b));
  return pl.map(q => K.fold('bus-pl-' + q, q, `<div class="list">${hit.filter(x => x.h.pl === q).map(knop).join('')}</div>`, { def: false, val: String(hit.filter(x => x.h.pl === q).length) })).join('');
};
function draw() {
  if (!el) return;
  const pg = $('.page', el), sc = pg?.scrollTop || 0, id = B.ready() && (arg && B.halte(arg) ? arg : mijn()), h = id && B.halte(id);
  if (!B.ready()) { el.innerHTML = '<div class="page"><div class="head"><h1>Bus en trein</h1></div><p class="muted">Even geduld</p></div>'; return; }
  el.innerHTML = h && arg !== 'kies' ? `<div class="page"><div class="head"><div class="g"><h1>${esc(naam(h))}</h1><p class="kick">${esc([waar(h), ...B.lijnenVan(id).map(nrs)].filter(Boolean).join(', '))}</p></div></div><section class="card bus-p">${lichaam(id)}</section>
      <button class="btn choice" data-act="buskies"><span>Andere halte</span>${I.next}</button><button class="btn choice" data-act="buskaart" data-id="${id}"><span>Op de kaart</span>${I.map}</button></div>`
    : `<div class="page"><div class="head"><h1>Kies een halte</h1></div><p style="margin-bottom:14px">Je halte blijft alleen op deze telefoon.</p><button class="btn pri big" data-act="busbij" style="margin-bottom:14px">${I.loc}Haltes bij mij in de buurt</button>
      <label class="field" style="margin-bottom:14px">${I.search}<input id="bq" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Naam van halte of dorp" value="${esc(zoek)}"></label><div id="bl" class="list">${kiezer()}</div></div>`;
  $('#bq', el)?.addEventListener('input', e => { zoek = e.target.value; $('#bl', el).innerHTML = kiezer(); });
  const p = $('.page', el); if (p) p.scrollTop = sc;
}
export const refresh = () => { if (el && document.activeElement?.id !== 'bq') draw(); };
export const back = () => { if (arg) go('bus'), arg === 'kies' && !mijn() && go('kaart'); else go('kaart'); };
/** Knoppen die op elk scherm hetzelfde doen. again = dit scherm opnieuw tekenen. */
export const knoppen = again => ({
  bus: () => go('bus'), bushalte(b) { kies(b.dataset.id); again(); },
  busnee() { store.set('halte-nee', [...store.get('halte-nee', []), tirol(Date.now()).d]); changed(); again(); },
  busdag(b) { dagen[b.dataset.k] = !dagen[b.dataset.k]; again(); }, busopen: b => go('bus/' + b.dataset.id),
});
export const acts = {
  ...knoppen(() => draw()), buskies: () => go('bus/kies'), buskaart: b => go('kaart/halte-' + b.dataset.id),
  busbij() {
    const ok = p => { list = B.bij(p); if (list[0]?.d > 5000) { list = null; toast('Je bent niet in het Zillertal. Kies je halte uit de lijst.'); } draw(); }, p = plek();
    if (p) return ok(p);
    toast('Je plek zoeken');
    navigator.geolocation?.getCurrentPosition(({ coords: c }) => { near = { p: [c.longitude, c.latitude], at: Date.now() }; if (el) ok(near.p); }, e => toast(e.code === 1 ? 'Geen toestemming voor je plek.' : 'Je plek is nog niet gevonden. Probeer het buiten.'), { enableHighAccuracy: true, maximumAge: 60e3, timeout: 25e3 });
  },
};
addEventListener('firn.bus', () => refresh());

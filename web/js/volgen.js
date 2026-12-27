// Volgen: zien waar anderen zijn en zelf je plek delen. Met de groep (wie een uitnodiging heeft), en met een losse link voor wie Firn niet heeft.
// Niemand is te zien zonder dat hij het zelf aanzet. Versturen: Android (Volg.java), ook met het scherm uit; op de website zender.js, zolang die open is.
// Hier: het scherm, de balk en het lezen van de anderen (volg-code.js).
import { $, esc, I, store, toast, put, every } from './ui.js';
import * as native from './native.js';
import { go, modal, closeModal } from './app.js';
import { hm } from './live.js';
import { bare } from './names.js';
import * as K from './klap.js';
import { ML } from './map.js';
import * as kaart from './kaart.js';
import * as Z from './zender.js';
import { readLink, readInvite, Watch, color, age, track, shown } from './volg-code.js';

export const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M2 12c3-5 6.5-7 10-7s7 2 10 7c-3 5-6.5 7-10 7s-7-2-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
let el, S = {}, busy = 0, web = null, text = { name: null, link: '', server: null };
const opt = () => ({ time: '4u', gtime: 'dag', stats: true, track: true, speed: true, open: true, ...store.get('volg') });
const keep = o => store.set('volg', { ...opt(), ...o });
/** S.on = de losse link, S.deel = je plek voor de groep, S.groep = { base, id, key, p, s, name } als je in de groep zit. */
export const pull = () => (S = native.canVolg() ? native.volg() : web ? { groep: web, deel: Z.state(), web: true } : {});
export const can = () => { pull(); return !!(S.groep || S.server || S.on); };
const eyes = n => (n ? `${n} ${n === 1 ? 'kijkt' : 'kijken'} nu` : 'nu kijkt niemand');
/** Hoe staat het delen met de groep ervoor? Met dit scherm open vragen we het de server zelf: de telefoon hoort het pas als hij weer iets verstuurt. */
function stand() {
  const d = S.deel, now = performance.now(), fresh = G && !G.gone && !G.fails && G.okAt && now - G.okAt < 30000, m = fresh ? G.mine : null, seen = !!m?.sent || !fresh && !!d.made;
  const ago = m?.sent ? Math.max(0, (m.time - m.at + now - m.got) / 1000) : null;
  const line = d.failing ? (fresh ? 'Versturen lukt nu niet. Firn probeert het opnieuw.' : 'Geen bereik: Firn stuurt alles na zodra het kan.')
    : !d.made ? 'Even verbinden...' : !seen ? 'Je telefoon zoekt nog je plek. De groep ziet je zodra die er is. Binnen kan dat lang duren.'
    : ago != null ? `Laatst verstuurd: ${span(ago)} geleden. ${S.web ? 'Laat Firn open en het scherm aan.' : 'Gaat door met het scherm uit.'}` : S.web ? 'Laat Firn open en het scherm aan.' : 'Gaat door met het scherm uit.';
  return { title: seen ? 'De groep ziet je plek' : 'Delen staat aan', eyes: seen ? eyes(fresh ? G.eyes : d.eyes) : 'Nog niet te zien', line };
}
const till = t => (new Date(t).toDateString() === new Date().toDateString() ? hm(t) : new Date(t).toLocaleString('nl-NL', { weekday: 'long', hour: '2-digit', minute: '2-digit' }));
const TIMES = { '4u': ['4 uur', () => Date.now() + 4 * 3600e3], dag: ['Vandaag', () => { const d = new Date(); d.setHours(23, 59, 0, 0); return +d - Date.now() < 30 * 60e3 ? +d + 864e5 : +d; }], stop: ['Tot ik stop', () => Date.now() + 7 * 864e5 - 60e3] };
const SHOW = [['stats', 'Cijfers van vandaag', 'Afdalingen, meters, kilometers. Alleen als je opneemt'], ['track', 'Spoor', 'Waar je geweest bent sinds je deelt'], ['speed', 'Snelheid', ''], ['open', 'Anderen mogen meedoen', 'Met Firn, op dezelfde losse link']];

// ---------------------------------------------------------------- het scherm
export function show(root, arg) {
  el = root; busy = 0; pull();
  if (text.name == null) text.name = store.get('volgnaam') || S.groep?.name || '';
  draw(); sync();
  const stop = every(1000, () => people());
  if (arg === 'mee') setTimeout(() => $('#v-link', el || document)?.focus(), 50);
  return () => { stop(); el = null; sync(); };
}
const sw = ([k, n, t], o) => `<button class="item" role="switch" aria-checked="${!!o[k]}" data-act="flip" data-v="${k}"><span class="g"><b>${n}</b>${t ? `<span class="small vrij">${t}</span>` : ''}</span><span class="sw">${o[k] ? I.check : ''}</span></button>`;
const field = (id, label, val, more = '') => `<label class="veld" for="${id}">${label}<span class="field"><input id="${id}" value="${esc(val)}" autocomplete="off" ${more}></span></label>`;
const times = (k, o) => `<h3 style="margin:16px 0 8px">Hoe lang?</h3><div class="seg4 weer3 tijden" role="group" aria-label="Hoe lang">${Object.entries(TIMES).map(([v, [n]]) => `<button data-act="time" data-k="${k}" data-v="${v}" aria-pressed="${o[k] === v}">${n}</button>`).join('')}</div>${o[k] === 'stop' ? '<p class="small" style="margin-top:8px">Na 7 dagen stopt het vanzelf.</p>' : ''}`;
function draw() {
  if (!el) return;
  pull();
  const o = opt(), y = $('.page', el)?.scrollTop || 0;
  const head = `<div class="head"><div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><h1 style="font-size:26px">Volgen</h1></div></div>`;
  const old = S.erasing ? `<section class="card"><div class="row"><span class="ico">${I.warn}</span><p class="g">Je vorige plek is nog niet gewist op de server: er is geen bereik. Firn probeert het opnieuw.</p></div></section>` : '';
  const why = S.ended ? `<section class="card"><h2>Delen is klaar</h2><p style="margin:6px 0 14px">${S.ended === 'tijd' ? 'De gekozen tijd was om.' : 'Het delen is gestopt, of je hebt geen toegang meer.'} Je plek is gewist.</p><button class="btn" data-act="seen">Oké</button></section>` : '';
  const name = field('v-naam', 'Je naam', text.name, 'maxlength="24" placeholder="Zo sta je op de kaart" autocapitalize="words"');
  const both = S.groep && !S.deel; // de naam staat maar één keer in beeld
  el.innerHTML = `<div class="page volgen">${head}${old}${why}${S.groep ? groep(o, name) : ''}<section class="card" id="v-mensen" hidden></section>${los(o, both ? '' : name)}${paste(both || S.server && !S.on ? '' : name)}${server()}</div>`;
  $('.page', el).scrollTop = y;
  people();
}
const asleep = (x, k) => `<h2>Delen staat stil</h2><p style="margin:8px 0 16px">Je telefoon is opnieuw gestart. Sindsdien ziet niemand waar je bent. Wil je verder delen tot ${till(x.until)}?</p><button class="btn pri big" data-act="wake" style="margin-bottom:12px">Verder delen</button><button class="btn big" data-act="stop" data-k="${k}">Stoppen en wissen</button>`;
function groep(o, name) {
  const d = S.deel;
  if (!d) return `<section class="card"><h2>De groep</h2><p style="margin:6px 0 14px"><b>Niemand ziet nu waar je bent.</b> Ook niet wie jou uitnodigde. Zet je dit aan, dan ziet iedereen met een uitnodiging je op de kaart.</p>${name}${times('gtime', o)}
    <button class="btn pri big" data-act="gstart" style="margin-top:18px">${EYE}Deel mijn plek met de groep</button>${S.web ? '<p class="small" style="margin-top:12px">Werkt zolang Firn open is en het scherm aan. De Android-app gaat ook door met het scherm uit.</p>' : ''}</section>`;
  if (d.asleep) return `<section class="card">${asleep(d, 'groep')}</section>`;
  const s = stand();
  return `<section class="card"><div class="row"><span class="ico">${EYE}</span><h2 class="g" id="v-titel">${s.title}</h2></div><p style="margin:8px 0 4px"><b id="v-ogen">${s.eyes}</b></p><p class="small" id="v-stand">${s.line}</p><p class="small">Tot ${till(d.until)}.</p>
    <button class="btn big" data-act="stop" data-k="groep" style="margin-top:16px">Stop met delen</button></section>`;
}
/** De losse link: alleen in de app, want die kan doorgaan met het scherm uit. */
function los(o, name) {
  const on = S.on;
  if (on?.asleep) return S.deel?.asleep ? '' : `<section class="card">${asleep(on, 'link')}</section>`;
  if (on) return `<section class="card"><div class="row"><span class="ico">${EYE}</span><h2 class="g">Je wordt gevolgd${S.groep ? ' met een link' : ''}</h2></div><p style="margin:8px 0 4px"><b>${eyes(on.eyes)}</b></p><p class="small">Tot ${till(on.until)}. ${on.failing ? on.made ? 'Geen bereik: Firn stuurt alles na zodra het kan.' : 'De link werkt zodra je telefoon bereik heeft.' : on.made ? 'Alleen wie de link heeft, ziet je plek.' : 'Even verbinden...'}</p>
    <button class="btn pri big" data-act="send" style="margin:16px 0 12px">${I.share}Deel de link</button><button class="btn big" data-act="stop" data-k="link">Stoppen en wissen</button></section>`;
  if (!S.server) return '';
  return `<section class="card"><h2>${S.groep ? 'Voor familie thuis' : 'Laat me volgen'}</h2><p style="margin:6px 0 14px">Je krijgt een link. Wie die opent, ziet op de kaart waar je bent. Zonder app, zonder uitnodiging en zonder account.</p>${name}${times('time', o)}
    <button class="btn ${S.groep ? '' : 'pri '}big" data-act="start" style="margin-top:18px" ${busy ? 'disabled' : ''}>${I.share}${busy ? 'Link maken...' : 'Maak link en deel'}</button></section>
    ${K.fold('volg-wat', 'Wat ziet de ander?', `<p class="small" style="margin-bottom:4px">Je plek en de piste of lift altijd. De rest kies je zelf.</p>${SHOW.map(x => sw(x, o)).join('')}`, { def: false })}`;
}
const paste = name => (S.web || S.on && S.groep ? '' : `<section class="card"><h2>Ik kreeg een link</h2><p style="margin:6px 0 14px">${S.groep ? 'Plak hier een volglink van iemand anders, dan staan jullie op dezelfde kaart.' : 'Plak hier je uitnodiging voor de groep, of een volglink van iemand anders.'}</p>${name}${field('v-link', 'De link', text.link, 'inputmode="url" autocapitalize="none" spellcheck="false" placeholder="https://"')}<button class="btn big" data-act="join" style="margin-top:14px" ${busy ? 'disabled' : ''}>Doe mee</button></section>${S.groep ? '<button class="btn" data-act="uit" style="margin-bottom:20px">Uit de groep gaan</button>' : ''}`);
const server = () => (S.fixed || S.web || S.groep ? '' : `<section class="card"><h2>Eigen server</h2><p style="margin:6px 0 12px">Deze versie van Firn heeft geen vaste server. Heb je er zelf een, vul dan het adres in. Hoe je er een opzet staat in de map volg van de broncode.</p>${field('v-server', 'Adres, begint met https://', text.server ?? S.server ?? '', 'inputmode="url" autocapitalize="none" spellcheck="false"')}<button class="btn" data-act="server" style="margin-top:12px">Bewaar</button></section>`);
/** Wie is er: iedereen die nu zelf deelt, met hoe oud hun plek is. */
function people() {
  if (el && S.deel && !S.deel.asleep && $('#v-stand', el)) { const s = stand(); for (const [id, t] of [['v-titel', s.title], ['v-ogen', s.eyes], ['v-stand', s.line]]) { const x = $('#' + id, el); if (x.textContent !== t) x.textContent = t; } }
  const box = el && $('#v-mensen', el);
  if (!box) return;
  const l = all();
  box.hidden = !l.length && !S.groep;
  put(box, `<h2 style="margin-bottom:6px">Wie is er</h2>${l.length ? l.map(o => {
    const s = shown(o), a = age(o), on = s.on;
    return `<button class="item" data-act="who" data-p="${esc(o.p)}"><i class="volgstip" style="background:${color(o)}"></i><span class="g"><b>${esc(s.name)}</b><span class="small">${esc(old(o))}${on && !a.lost ? ', ' + esc(on.lift ? 'in ' + on.name : bare(on.name, on.num) || 'piste ' + on.num) : ''}</span></span><span class="ico">${I.next}</span></button>`;
  }).join('') : `<p class="small">${G?.fails > 1 ? 'Geen verbinding. Firn probeert het opnieuw.' : 'Nu deelt niemand zijn plek.'}</p>`}`);
}
const span = s => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} u`);
const old = o => { const a = age(o); return a.lost ? `geen bereik sinds ${hm(a.placeAt)}` : `${a.still ? 'staat stil, ' : ''}${span(a.place)} geleden`; };

const WHY = { permission: 'Geef toestemming voor je locatie en probeer het nog een keer.', gps_off: 'Gps staat uit. Zet locatie aan op de telefoon.', link: 'Deze link klopt niet. Kopieer hem helemaal, ook het stuk na het hekje.', toegang: 'Deze uitnodiging werkt niet meer. Vraag om een nieuwe.', toestellen: 'Deze uitnodiging is al op alle toestellen gebruikt. Vraag om een nieuwe.', net: 'Geen verbinding. Probeer het nog een keer.', name: 'Vul eerst je naam in.', time: 'Deze tijd is al voorbij.', asleep: 'Kies eerst of je verder wilt met wat je al deelde.', server: 'Er is nog geen server ingevuld.', service: 'Android laat het delen nu niet starten. Open Firn opnieuw en probeer het nog eens.' };
function read() {
  if (!el) return;
  for (const [k, id] of [['name', 'v-naam'], ['link', 'v-link'], ['server', 'v-server']]) { const x = $('#' + id, el); if (x) text[k] = x.value.trim(); }
  if (text.name) store.set('volgnaam', text.name);
}
/** link = meedoen. */
function begin(link) {
  const o = opt(), r = native.volgStart({ name: text.name, until: link ? Date.now() + 7 * 864e5 - 60e3 : TIMES[o.time][1](), stats: o.stats, track: o.track, speed: o.speed, open: o.open, ...(link ? { link } : {}) });
  closeModal();
  if (!r.ok) return toast(WHY[r.reason] || 'Dat lukt nu niet. Probeer het nog een keer.');
  text.link = '';
  busy = link ? 0 : Date.now();
  if (!link) waitForLink();
  draw(); sync(); bar();
}
/** Je plek voor de groep. */
function share() {
  const o = opt(), until = TIMES[o.gtime][1]();
  closeModal();
  if (S.web) { if (!Z.start(link(web), web.p, text.name, until, { track: o.track, speed: o.speed }, () => toast('Geef Firn toestemming voor je locatie in de browser, en probeer het nog een keer.'))) toast('Deze browser geeft geen locatie door.'); }
  else { const r = native.volgStart({ groep: true, name: text.name, until, stats: o.stats, track: o.track, speed: o.speed }); if (!r.ok) return toast(WHY[r.reason] || 'Dat lukt nu niet. Probeer het nog een keer.'); }
  draw(); sync(); bar();
}
/** Uitnodiging in de app: geopend of geplakt. */
let invite = null;
function invited(i) {
  invite = i;
  modal(`<div class="card"><h2>In de groep?</h2><p style="margin:8px 0">Je bent uitgenodigd op <b style="overflow-wrap:anywhere">${esc(i.host)}</b>. Je ziet dan op de kaart waar de anderen zijn, als ze dat zelf aanzetten.</p><p style="margin:8px 0 18px"><b>Niemand ziet waar jij bent.</b> Dat kan pas als je zelf "Deel mijn plek met de groep" aanzet. Ook wie jou uitnodigde ziet je anders niet.</p><button class="btn pri big" data-act="inyes" style="margin-bottom:12px">Kom in de groep</button><button class="btn big" data-act="close">Toch niet</button></div>`, true);
}
async function enter() {
  const i = invite; let r, b;
  if (!i) return;
  try { r = await fetch(i.base + '/toegang/api/in', { method: 'POST', body: JSON.stringify({ t: i.t, app: true }), credentials: 'omit' }); b = await r.json(); } catch { return toast(WHY.net); }
  if (!r.ok) { closeModal(); return toast(WHY[b.fout] || WHY.net); }
  invite = null; closeModal(); text.link = '';
  native.groepIn({ base: i.base, id: b.id, key: i.key, p: b.p, s: b.s, name: b.name });
  text.name ||= b.name; draw(); sync(); bar(); toast('Je zit in de groep. Niemand ziet waar je bent, tot je het zelf aanzet.');
}
/** Pas delen als de server de link kent, anders ziet de ander een lege pagina. Duurt dat te lang, dan kan het toch, met uitleg. */
function waitForLink() {
  const my = busy, t = setInterval(() => {
    if (busy !== my) return clearInterval(t);
    pull();
    if (!S.on?.made && Date.now() - my < 12000 && S.on) return;
    clearInterval(t); busy = 0; draw();
    if (S.on?.made) send(); else if (S.on) toast('Nog geen verbinding. De link werkt zodra je telefoon bereik heeft.');
  }, 250);
}
const send = () => { if (S.on) native.shareText(`${S.on.owner ? `Volg ${S.on.name} op de kaart` : 'Volg ons op de kaart'}: ${S.on.link}`); };
export const acts = {
  back: () => (history.length > 1 ? history.back() : go('kaart')),
  time(b) { read(); keep({ [b.dataset.k]: b.dataset.v }); draw(); }, flip(b) { read(); keep({ [b.dataset.v]: !opt()[b.dataset.v] }); draw(); },
  start() {
    read();
    if (!text.name) { $('#v-naam', el)?.focus(); return toast(WHY.name); }
    if (store.get('volguitleg')) return begin();
    modal(`<div class="card"><h2>Wie kan het zien?</h2><p style="margin:8px 0">Iedereen met de link. Ook als iemand hem doorstuurt.</p><p style="margin:8px 0">Alles gaat op slot van je telefoon naar de kijker. De server kan het niet lezen.</p><p style="margin:8px 0 18px">Stoppen kan altijd, ook in de melding. Dan is alles meteen gewist.</p><button class="btn pri big" data-act="yes" style="margin-bottom:12px">Goed, maak de link</button><button class="btn big" data-act="close">Toch niet</button></div>`, true);
  },
  yes() { store.set('volguitleg', 1); begin(); },
  gstart() {
    read();
    if (!text.name) { $('#v-naam', el)?.focus(); return toast(WHY.name); }
    if (store.get('groepuitleg')) return share();
    modal(`<div class="card"><h2>Zo werkt het</h2><p style="margin:8px 0">Iedereen met een uitnodiging voor Firn ziet je op de kaart, zolang je deelt. Zonder dit aan te zetten ziet niemand je, ook de beheerder niet.</p><p style="margin:8px 0">Alles gaat op slot naar de anderen. De server kan het niet lezen.</p><p style="margin:8px 0 18px">Stoppen kan altijd. Dan is je plek meteen gewist.</p><button class="btn pri big" data-act="gyes" style="margin-bottom:12px">Goed, deel mijn plek</button><button class="btn big" data-act="close">Toch niet</button></div>`, true);
  },
  gyes() { store.set('groepuitleg', 1); share(); },
  uit() { modal(`<div class="card"><h2>Uit de groep?</h2><p style="margin:8px 0 18px">Je ziet de anderen dan niet meer. Terug kan met je uitnodiging.</p><button class="btn pri big" data-act="close" style="margin-bottom:12px">Blijf in de groep</button><button class="btn big" data-act="uitja">Uit de groep</button></div>`, true); },
  uitja() { native.groepUit(); closeModal(); draw(); sync(); bar(); },
  join() {
    read();
    const i = readInvite(text.link);
    if (i) return invited(i);
    const l = readLink(text.link);
    if (!l || !l.server.startsWith('https://')) return toast(WHY.link);
    if (!text.name) { $('#v-naam', el)?.focus(); return toast(WHY.name); }
    modal(`<div class="card"><h2>Meedoen?</h2><p style="margin:8px 0">Je plek gaat op slot naar <b style="overflow-wrap:anywhere">${esc(l.host)}</b>. ${S.server && new URL(S.server).host === l.host ? '' : 'Dat is een andere server dan die van Firn zelf. Doe dit alleen als je de afzender kent. '}Iedereen met de link kan je zien.</p><p style="margin:8px 0 18px">Stoppen kan altijd. Dan is jouw plek meteen gewist.</p><button class="btn pri big" data-act="joinyes" style="margin-bottom:12px">Doe mee</button><button class="btn big" data-act="close">Toch niet</button></div>`, true);
  },
  joinyes: () => begin(text.link),
  inyes: () => enter(), send, stop: b => ask(b.dataset.k), wake() { const r = native.volgOn(); if (!r.ok) toast(WHY[r.reason] || 'Dat lukt nu niet.'); draw(); bar(); }, seen() { native.volgSeen(); draw(); },
  server() { read(); const r = native.volgServer(text.server); toast(r.ok ? 'Bewaard' : 'Dit adres klopt niet. Het moet met https:// beginnen.'); if (r.ok) { text.server = null; draw(); } },
  who: b => go('kaart/volg-' + b.dataset.p),
};
export const refresh = () => { if (!el) return; const f = document.activeElement; if (!f || !el.contains(f) || f.tagName !== 'INPUT') { read(); draw(); } sync(); };

// ---------------------------------------------------------------- de balk: op elk scherm te zien zolang iemand mee kan kijken
function ask(k = '') {
  pull();
  const g = S.deel, on = S.on;
  if (k !== 'link' && g && !(k === '' && on)) return modal(`<div class="card"><h2>De groep ziet je plek</h2><p style="margin:8px 0 18px">Te zien tot ${till(g.until)}. Stop je, dan is je plek meteen gewist.</p><button class="btn pri big" data-volg="stop" data-k="groep" style="margin-bottom:12px">Stop met delen</button><button class="btn big" data-act="close">Ga door met delen</button></div>`, true);
  if (k === '' && g && on) return modal(`<div class="card"><h2>Je plek is te zien</h2><p style="margin:8px 0 18px">Voor de groep, en voor wie je link heeft. Stop je, dan is alles meteen gewist.</p><button class="btn pri big" data-volg="stop" data-k="" style="margin-bottom:12px">Stop met alles delen</button><button class="btn big" data-act="close">Ga door met delen</button></div>`, true);
  if (!on) return;
  modal(`<div class="card"><h2>Je wordt gevolgd</h2><p style="margin:8px 0 18px">${S.on.asleep ? 'Het delen staat stil sinds je telefoon opnieuw startte.' : `${eyes(S.on.eyes)[0].toUpperCase() + eyes(S.on.eyes).slice(1)}. Te zien tot ${till(S.on.until)}.`} ${S.on.owner ? 'Stop je, dan is alles meteen gewist. Doen er anderen mee, dan stopt het ook voor hen.' : 'Stop je, dan is jouw plek meteen gewist. De anderen gaan door.'}</p><button class="btn pri big" data-volg="stop" data-k="link" style="margin-bottom:12px">Stoppen en wissen</button><button class="btn big" data-act="close">Ga door met delen</button></div>`, true);
}
export function bar() {
  pull();
  const b = $('#volgbalk'), l = [S.deel, S.on].filter(Boolean), q = G && !G.fails && G.okAt && performance.now() - G.okAt < 30000, n = l.reduce((x, o) => x + (q && o === S.deel ? G.eyes : o.eyes || 0), 0);
  document.documentElement.classList.toggle('volgt', !!l.length);
  b.hidden = !l.length;
  if (l.length) put(b, `<button class="g" data-volg="open">${EYE}<span>${l.every(o => o.asleep) ? 'Delen staat stil' : l.length === 1 && S.deel && stand().eyes === 'Nog niet te zien' ? 'Delen staat aan<small>nog niet te zien</small>' : `Wordt gevolgd<small>${n ? eyes(n) : 'niemand kijkt'}</small>`}</span></button><button class="uit" data-volg="ask">Stop</button>`);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-volg]');
  if (!b) return;
  if (b.dataset.volg === 'open') { if (document.body.classList.contains('nv-on')) ask(); else go('volgen'); }
  else if (b.dataset.volg === 'ask') ask();
  else if (b.dataset.volg === 'stop') { if (S.web) Z.stop(); else native.volgStop(b.dataset.k); closeModal(); pull(); sync(); bar(); if (el) draw(); toast(S.erasing ? 'Gestopt. Wissen op de server volgt zodra er bereik is.' : 'Gestopt. Je plek is gewist.'); }
});
addEventListener('firn.zender', () => { bar(); if (el) refresh(); });
addEventListener('firn.zender.uit', e => { toast(e.detail); bar(); if (el) draw(); });

// ---------------------------------------------------------------- de anderen, op de eigen kaart
let watch = null, G = null, busyPoll = false, timer = null, map = null, onMap = false, want = '', pins = new Map();
const link = g => ({ server: (g.base || location.origin) + '/groep', id: g.id, key: g.key });
const all = () => [...(G?.list() || []), ...(watch?.list() || []).filter(o => !G?.people.has(o.p))];
export function init(m) {
  map = m;
  map.on('firn.mode', () => map.once('style.load', paint));
  document.addEventListener('visibilitychange', sync);
  if (!native.has()) entered(); else opened();
}
/** Op de website: hoort dit toestel bij de groep? De sleutel is bij de uitnodiging bewaard, de server zegt of de toegang er nog is. */
async function entered() {
  const g = store.get('firn-groep');
  if (!/^[\w-]{22}$/.test(g?.key || '') || !/^[\w-]{22}$/.test(g?.id || '')) return;
  try {
    const r = await fetch('/toegang/api/ik', { method: 'POST', body: '{}', cache: 'no-store' });
    if (r.status === 403) return shut();
    if (r.ok) { const b = await r.json(); store.set('firn-groep', Object.assign(g, { id: b.id, p: b.p, name: b.name })); }
  } catch { /* geen internet: de groep komt terug zodra het er is */ }
  web = g; Z.resume(link(web), web.p); sync(); bar(); if (onMap) kaart.draw(); if (el) draw();
}
/** Toegang ingetrokken: weg uit beeld, en de pagina laat het slot zien. */
function shut() { Z.stop(); store.del('firn-groep'); web = G = null; paint(); bar(); location.reload(); }
/** App geopend met een uitnodiging. */
function opened() { const l = native.groepLink(); if (!l) return; const i = readInvite(l); if (!i) return toast(WHY.link); go('volgen'); setTimeout(() => invited(i), 400); }
export function mapOpen(v, who) { onMap = v; want = who || ''; sync(); if (v) paint(); }
/** Alleen vragen als je ernaar kijkt: de kaart of het scherm Volgen open. */
function sync() {
  clearTimeout(timer); timer = null;
  const on = S.on, g = S.groep, need = on && !on.asleep && on.made && (on.people > 1 || !on.owner);
  if (!need) watch = null; else if (watch?.link.id !== readLink(on.link)?.id) watch = new Watch(readLink(on.link), { me: on.me });
  if (!g) G = null; else if (G?.link.id !== g.id || G.me !== g.p) G = new Watch(link(g), { me: g.p, s: g.s });
  if (!watch && !G) return paint();
  if (document.hidden || !onMap && !el || busyPoll) return;
  const w = [watch, G].filter(x => x && !x.gone);
  busyPoll = true;
  Promise.all(w.map(x => x.poll())).finally(() => {
    busyPoll = false;
    if (G?.gone && G.code === 403) { if (S.web) return shut(); native.groepUit(); toast('Je hebt geen toegang meer tot de groep.'); pull(); G = null; if (el) draw(); bar(); }
    paint(); people(); bar();
    clearTimeout(timer);
    if (!document.hidden && (onMap || el)) timer = setTimeout(sync, w.some(x => x.fails) ? 20000 : all().length ? 7000 : 20000);
  });
}
/** Kaartje van iemand, met een knop voor de route ernaartoe. */
function tap(p) { const o = all().find(x => x.p === p); if (!o) return; const s = shown(o), on = s.on; kaart.person(s.name, `Plek: ${old(o)}${on ? ', ' + (on.lift ? 'in ' + on.name : on.name || 'piste ' + on.num) : ''}`, [s.lon, s.lat]); }
function paint() {
  if (!map) return;
  const l = onMap ? all() : [];
  for (const [p, m] of pins) if (!l.some(o => o.p === p)) { m.remove(); pins.delete(p); }
  for (const o of l) {
    const s = shown(o), a = age(o);
    let m = pins.get(o.p);
    if (!m) {
      const d = document.createElement('div');
      d.className = 'volgpin'; d.innerHTML = '<svg viewBox="-24 -24 48 48"><path d="M0 -22 9 -8H-9Z" fill="#0A0A0A" stroke="#FFF" stroke-width="2"/></svg><i></i><span></span>'; d.addEventListener('click', e => { e.stopPropagation(); tap(o.p); });
      pins.set(o.p, m = new ML.Marker({ element: d }).setLngLat([s.lon, s.lat]).addTo(map));
    }
    m.setLngLat([s.lon, s.lat]);
    const d = m.getElement();
    d.classList.toggle('oud', a.lost); d.children[1].style.background = color(o);
    const turn = s.head != null && !a.lost && !a.still; d.firstChild.style.display = turn ? '' : 'none'; if (turn) d.firstChild.style.transform = `rotate(${s.head - map.getBearing()}deg)`;
    d.lastChild.textContent = `${s.name}, ${a.lost ? 'geen bereik' : span(a.place)}`;
  }
  const o = want && l.find(x => x.p === want);
  if (o) { want = ''; const s = shown(o); map.jumpTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 14) }); tap(o.p); }
  if (!map.isStyleLoaded() && !map.getSource('volg')) { if (l.length) map.once('idle', paint); return; }
  const data = { type: 'FeatureCollection', features: l.flatMap(x => track(x).filter(q => q.length > 1).map(q => ({ type: 'Feature', properties: { c: color(x) }, geometry: { type: 'LineString', coordinates: q.map(p => [p[2], p[1]]) } }))) };
  if (map.getSource('volg')) map.getSource('volg').setData(data);
  else if (data.features.length) {
    map.addSource('volg', { type: 'geojson', data, tolerance: .4 });
    for (const [id, c, w] of [['volg-r', '#0A0A0A', 6.5], ['volg', ['get', 'c'], 3.6]]) map.addLayer({ id, type: 'line', source: 'volg', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c, 'line-width': w } });
  }
}
/** Elke seconde op de kaart: hoe oud is de plek? Android meldt zelf als het aantal kijkers verandert. */
every(5000, () => { if (onMap && (watch || G)) paint(); });
addEventListener('firn.android', () => { bar(); sync(); if (native.has()) opened(); });

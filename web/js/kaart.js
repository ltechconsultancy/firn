// Scherm Kaart: bediening over de kaart, info bij een tik, zoeken, gebiedskeuze.
import { $, esc, I, km, num, fig, statusTag, store, toast, liftIcon, againBtn, themeRow, put } from './ui.js';
import { AREAS, DIFF, LIFT, bare } from './names.js';
import { D, facts, searchItems, search } from './data.js';
import { when, fresh, refresh, look, loading, opening, openText, sameDay, load, weather, weathers, weatherAt, weatherOld, SOORT } from './live.js';
import * as T from './weer.js';
import * as M from './map.js';
import { go, modal, closeModal } from './app.js';
import * as native from './native.js';
import { R } from './rec.js';
import * as L from './lagen.js';
import * as K from './klap.js';
import * as W from './kompas.js';
import * as V from './bussen.js';
import * as B from './bus.js';
import * as G from './volgen.js';
import * as Web from './browser.js';

let map, el, d3 = false, watch = null, me = null, pos = null, vague = 0, follow = false, drawn = {}, paused = false, area = store.get('area');
const PAD = { top: 150, bottom: 150, left: 34, right: 60 };

export function init(m) {
  map = m;
  map.on('click', e => {
    if (nav?.isOpen()) return;
    if (K.isClean()) return snowing() ? void snow.tap(e) : undefined; // schone kaart: geen kaartjes
    const w = map.getLayer('weer') && M.pick(map, e.point)?.properties; if (w?.k === 'weer') return weerkaartje(w.a, w.p);
    if (snowing()) return hide() || snow.tap(e); // op de sneeuwkaart geeft een tik de waarde
    const l = M.picks(map, e.point), f = l[0];
    if (!f) return hide() || pinWeg();
    if (l.length > 1) return choose(l.map(x => x.properties));
    if (f.properties.k === 'halte') return halte(f.properties.id);
    if (f.properties.k === 'food') return spot(f.properties.n, 'Hut of restaurant', 'food', f.geometry.coordinates);
    openItem(f.properties.id);
  });
  map.on('rotate', compass);
  map.on('rotate', () => aim()); map.on('pitch', () => aim()); W.listen(aim); // de richting hoort bij de kaart, ook gedraaid en in 3D
  map.on('pitch', tilted); map.on('pitchend', tilted);
  map.on('dragstart', () => { if (follow) { follow = false; draw(); } }); // zelf schuiven stopt het volgen
  let t;
  map.on('moveend', seen); map.on('moveend', sight);
  seen();
  map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { const c = map.getCenter(); store.set('cam', { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2), bearing: Math.round(map.getBearing()) }); }, 400); });
  map.on('firn.mode', () => { map.once('style.load', () => { if (d3) terrain(true); if (sel) M.select(map, ...sel); live(true); }); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); }); // app bleef een nacht open staan
  document.addEventListener('visibilitychange', () => { // niet in beeld: gps van 'mijn plek' uit
    if (document.hidden) { if (watch != null) { stopLoc(); paused = true; } } else if (paused) { paused = false; startLoc(); }
  });
}
/** De gebiedsknop zegt wat er in beeld is, niet wat je ooit koos. */
function seen() {
  let a = null;
  if (map.getZoom() >= 10.7) {
    const c = map.getCenter(); let best = .06;
    for (const k of Object.keys(AREAS)) { const b = D.bounds[k], d = Math.hypot(Math.max(b[0] - c.lng, 0, c.lng - b[2]) * .68, Math.max(b[1] - c.lat, 0, c.lat - b[3])); if (d < best) { best = d; a = k; } }
  }
  if (a === area) return;
  area = a; store.set('area', a); draw();
}
/** De sneeuwkaart zit in een los bestand dat pas geladen wordt als je hem opent. */
let snow = null, shown = false;
const snowing = () => !!snow?.isOpen();
async function snowOn(stand) {
  const m = await import('./sneeuwkaart.js');
  if (!shown) return;
  if (map.firnLook.steep) await change({ steep: false }); // hooguit één kleurvlak tegelijk
  hide(); snow = m; m.open(map, el, stand); draw();
}
function snowOff() { if (snow?.close()) { if (location.hash.startsWith('#kaart/')) history.replaceState(null, '', '#kaart'); if (shown) draw(); } }
addEventListener('firn.snow', snowOff);
/** Terugknop: eerst het kaartje, dan de waarde, dan de sneeuwkaart. */
export function back() { if (K.clean(false)) return true; if (nav?.back() || hide() || pinWeg()) return true; if (!snowing()) return false; if (!snow.dismiss()) snowOff(); return true; }
// ---------- navigatie ----------
/** Navigatie zit in een los bestand dat pas geladen wordt als je een route wilt. */
let nav = null, resumed = false;
async function withNav() {
  const m = await import('./nav.js');
  try { await m.init(map); } catch (e) { console.error(e); toast('De route kon niet laden. Probeer het nog een keer.'); throw new Error('nav'); }
  return (nav = m);
}
export const navStatus = () => nav?.statusChanged();
/** Mijn plek zoals de kaart hem kent, of null. vagueness = hoeveel meter hij ernaast kan zitten als dat veel is, anders 0. */
export const place = () => pos;
export const vagueness = () => vague;
/** Navigatie neemt de kaart over: geen kaartje, geen volgen, geen sneeuwkaart. */
export function quiet(on) { follow = false; stopLoc(); paused = false; if (!on) unMe(); snowOff(); hide(); live(true); }
const NAVI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M5 21V12h13 M13 6l6 6-6 6"/></svg>';
let here = null;
const bring = (id = '') => `<button class="btn big pri" style="margin-top:12px;min-height:58px;font-size:17px" data-act="nav" data-do="here" data-id="${id}">${NAVI}Breng me hierheen</button>${Web.deelknop(id ? Web.kaartlink(id) : Web.puntlink(here))}`;
/** Iemand die zijn plek deelt (volgen.js): kaartje met een route ernaartoe. */
export const person = (name, sub, at) => spot(name, sub, 'loc', at);
/** Hut of dorp van het open kaartje. */
export const spotNow = () => here;

const X = `<button class="btn sq x" data-act="hide" aria-label="Sluiten">${I.x}</button>`;

export function show(root, arg) {
  el = root; shown = true;
  if (R.state.recording && !pos) follow = true; // tijdens een opname begint de kaart bij jou
  K.cleanInfo(kept);
  draw();
  if (arg === 'sneeuw') snowOn();
  G.mapOpen(true, arg?.startsWith('volg-') ? arg.slice(5) : '');
  if (arg?.startsWith('halte-')) V.start().then(b => { const h = b && B.halte(arg.slice(6)); if (h && shown) { map.jumpTo({ center: h.p, zoom: Math.max(map.getZoom(), 14.4) }); halte(h.id); } });
  if (arg?.startsWith('weer-')) toonWeer(...arg.slice(5).split('-'));
  if (arg && !/^(sneeuw$|volg-|halte-|weer-)/.test(arg)) { resumed = true; Web.openLink(arg, { open: id => openItem(id, true), spot(...a) { map.jumpTo({ center: a[3], zoom: 14.2 }); spot(...a); }, nav: withNav }); }
  if (!resumed) { resumed = true; wake(true); }
  sight();
  return () => { G.mapOpen(false); K.clean(false); nav?.leave(); shown = false; sight(); snowOff(); map.stop(); stopLoc(); paused = false; hide(); pinWeg(); };
}
/** Liep er een navigatie, of ligt er een route klaar voor vandaag? next = opening waarvoor hij bewaard is, way = nog op weg naar het begin. */
function wake(first) {
  const o = store.get('nav'), now = Date.now();
  if (!o || !shown || nav?.isOpen()) return;
  if (o.next ? sameDay(o.next, now) : first && (o.way ? sameDay(o.at, now) : now - o.at < 2 * 3600e3)) withNav().then(n => shown && !n.isOpen() && n.resume(o)); else if (o.next && now > o.next) store.del('nav'); // voor een andere dag
}
/** Ligt er op dit punt iets om op te tikken? Voor de muis op een computer. */
export const raak = p => !snowing() && M.picks(map, p).length > 0;
export function draw() {
  if (!el || !$('.top', el) && el.children.length) return;
  const z = look(area), note = told && told.area === area && Date.now() - told.at < 5 * 60e3 && !(z.at > told.at) ? told.text : '';
  const busy = fetching || z.k === 'leeg' && !note && loading();
  const bus = V.chip(pos && !vague ? pos : null); shownLook = z.kop + z.sub + bus;
  const status = againBtn('fresh', z.kop, z.k === 'leeg' && busy ? 'Even geduld' : [z.sub, !note && z.next], { busy, warn: z.k === 'oud', note });
  const side = K.isOpen('zijknoppen');
  el.innerHTML = `
    <div class="strip"></div><div class="strip low2"></div>
    <div class="over top">
      <button class="btn searchbtn" data-act="search">${I.search}<span>Zoeken</span></button>
      <button class="btn areabtn" data-act="areas"><span>${area ? AREAS[area].n : 'Hele dal'}</span>${I.down}</button>
    </div>
    <div class="over side">
      <div class="duoknop">${side ? K.cleanBtn : ''}<button class="btn sq" data-klap="zijknoppen" aria-expanded="${side}" aria-label="${side ? 'Knoppen inklappen' : 'Knoppen uitklappen'}">${K.arrow(side, true)}</button></div>${side ? `
      <button class="btn sq" data-act="nav" data-do="open" aria-label="Route zoeken">${NAVI}</button>
      <button class="tweed" data-act="d3" aria-pressed="${d3}" aria-label="3D-kaart"><span>2D</span><span>3D</span></button>
      <button class="btn sq ${follow ? 'on' : ''}" data-act="loc" aria-pressed="${follow}" aria-label="${follow ? 'Stop met volgen' : 'Volg mijn plek'}">${I.loc}</button>
      <button class="btn sq ${snowing() ? 'on' : ''}" data-act="layers" aria-label="Kaartlagen${snowing() ? ', sneeuwkaart staat aan' : ''}">${LAYERS}</button>
      ${G.can() ? `<button class="btn sq" data-act="volgen" aria-label="Laat me volgen">${G.EYE}</button>` : ''}
      <button class="btn sq" data-act="info" aria-label="Legenda en bronnen">${I.info}</button>
      <button class="btn sq north" data-act="north" aria-label="Kaart naar het noorden" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 L16.5 12 H7.5 Z" fill="#E5202B" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter"/><path d="M12 22.5 L7.5 12 H16.5 Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter"/></svg></button>` : ''}
    </div>
    <div class="over low" ${snowing() || !$('#sheet').hidden ? 'hidden' : ''}>${scales()}${bus ? `<div class="bus-rij">${bus}</div>` : ''}${status}<button class="osm" data-act="info">${osm()}</button></div>`;
  K.paintClean();
  snow?.mount(el);
  nav?.mount(el);
  compass();
}
let shownLook = '';
/** Elke minuut: sluitingstijd voorbij, dag om, te oud geworden? Alleen dan opnieuw tekenen. */
export function minute() { const z = look(area); weerBij(); if (shown && z.kop + z.sub + V.chip(pos && !vague ? pos : null) !== shownLook) { draw(); refreshItem(); } if (stop && !$('#sheet').hidden) halte(stop, true); }
const osm = () => K.source(map);
/** Wat op de schone kaart blijft staan: bron, opname, en bij de sneeuwkaart het tijdstip. */
function kept() {
  const s = snowing() ? snow.brief() : null;
  return { osm: osm() + (s?.src ? `<br>© ${s.src}` : ''), line: s?.time || '', rec: !R.state.recording ? '' : R.state.auto?.state === 'pauze' ? 'Pauze' : Date.now() - (R.state.lastFix?.t ?? R.state.startedAt) > 60e3 ? 'Opname, geen gps' : 'Opname' };
}
addEventListener('firn.snowtime', () => K.paintClean());
addEventListener('firn.klap', e => {
  if (!shown) return;
  const k = e.detail.key;
  if (k === 'zijknoppen' || k === 'schaal') draw();
  if (k === 'sneeuw' && $('#sheet').dataset.zone === 'lagen') hide(); // tik op de smalle balk: terug naar de sneeuwkaart
  if (k === 'schoon') { if (e.detail.on) hide(); snow?.klapped(); }
});
// ---------- status verversen ----------
const AGAIN = I.again;
let fetching = false, told = null;
/** Tik op de status: nu ophalen. De knop zegt daarna wanneer er gekeken is; told = waarom dat deze keer niet (overal) kon. */
async function freshen() {
  if (fetching) return;
  fetching = true; told = null; draw();
  const a = area, x = await Promise.all([refresh(a).catch(e => { console.warn('verversen', e); return { note: 'Ophalen lukt nu niet.' }; }), new Promise(ok => setTimeout(ok, 500))]); // ook als er niets te halen is, moet je zien dat je tik aankwam
  told = x[0].note ? { text: x[0].note, area: a, at: Date.now() } : null; // app.js zet de nieuwe status op de kaart
  fetching = false;
  if (shown) draw();
}
/** Kompasknop: alleen te zien als de kaart gedraaid is. De rode punt wijst naar het noorden, een tik draait de kaart recht. */
function compass() {
  const b = el && $('.north', el); if (!b || !map) return;
  const g = map.getBearing(); b.hidden = Math.abs(g) < 1; b.firstElementChild.style.transform = `rotate(${-g}deg)`;
}

const LAYERS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z M3.5 12.5L12 17l8.5-4.5 M3.5 16.5L12 21l8.5-4.5"/></svg>';
export const acts = {
  nav: b => withNav().then(n => n.act(b)), ...Web.acts, ...V.knoppen(() => { if (stop) halte(stop, true); }),
  busopen(b) { const h = B.halte(b.dataset.id); map.easeTo({ center: h.p, zoom: Math.max(map.getZoom(), 14.4), duration: 600 }); halte(h.id); },
  fresh: freshen,
  layers() { K.set('lagen', true); panel(); },
  base: b => change({ base: b.dataset.v }), colors: b => change({ colors: b.dataset.v }), route: b => change({ route: b.dataset.v }), flip: b => change({ [b.dataset.v]: b.getAttribute('aria-checked') !== 'true' }),
  snow() { hide(); snowOn(); },
  hide, info: () => go('info'), volgen: () => go('volgen'),
  d3() { terrain(!d3); draw(); },
  north() { map.easeTo({ bearing: 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 }); }, // midden, zoom en 3D blijven staan
  loc: locate,
  search: () => openSearch(),
  areas() {
    modal(`<div class="head"><h1>Gebied</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>
      <button class="btn choice ${area ? '' : 'pri'}" data-act="area" data-id=""><span>Hele dal<span class="small">Alle gebieden</span></span></button>
      ${Object.entries(AREAS).map(([k, a]) => `<button class="btn choice ${k === area ? 'pri' : ''}" data-act="area" data-id="${k}"><span>${a.n}<span class="small">${a.long}</span></span>${I.next}</button>`).join('')}`);
  },
  one: b => openItem(b.dataset.id),
  area(b) { const a = b.dataset.id || null; follow = false; closeModal(); hide(); draw(); fit(a); },
  mine() { const f = picking; closeModal(); f(null); },
  open(b) { const e = hits[+b.dataset.i]; closeModal(); if (picking) return picking(e); if (e.id) openItem(e.id, true); else { hide(); map.easeTo({ center: e.at, zoom: Math.max(map.getZoom(), 14.2) }); spot(e.label, e.sub, e.k, e.at); } },
};
export function fit(a) { map.fitBounds(a ? D.bounds[a] : M.VALLEY, { padding: { ...(a ? PAD : { top: 12, right: 12, bottom: 12, left: 12 }), ...(snowing() ? { bottom: 110 } : {}) }, duration: 700, bearing: 0, maxZoom: 14 }); }

/** Met twee vingers plat of schuin gezet, of door de navigatie: de schakelaar en het reliëf gaan mee. */
let tilting = 0;
function tilted(e) {
  const on = map.getPitch() >= 12;
  if (tilting) return;
  $('.tweed', el || document)?.setAttribute('aria-pressed', on);
  if (e.type !== 'pitchend' || on === d3) return; // reliëf pas wisselen als je vingers klaar zijn
  d3 = on; map.setTerrain(on ? { source: 'dem3', exaggeration: 1.15 } : null);
}
function terrain(on) {
  tilting++; map.stop(); // een vorige beweging eerst afmaken, anders telt het eind daarvan als het eind van deze
  const my = tilting; map.once('moveend', () => { if (tilting === my) tilting = 0; });
  d3 = on;
  if (on) map.setTerrain({ source: 'dem3', exaggeration: 1.15 });
  map.easeTo({ pitch: on ? 60 : 0, bearing: on ? M.uphill(map) : 0, zoom: on ? Math.max(map.getZoom() + .5, 13) : map.getZoom() - .5, duration: 800 });
  if (!on) map.once('moveend', () => { if (!d3) map.setTerrain(null); });
}

// ---------- lagen ----------
const SW = { auto: ['linear-gradient(135deg,#F3F7FB 50%,#1D242B 50%)', '#DB1F26'], winter: ['#E4EDF5', '#0B6BD3'], nacht: ['#1D242B', '#2F8DF5'], contrast: ['#FFFFFF', '#0A0A0A'], lijnen: ['repeating-radial-gradient(circle at 20% 110%,#F3F7FB 0 5px,#8A5A2B 5px 6px)', '#DB1F26'], sat: ['radial-gradient(circle at 30% 40%,#5C7350 0 30%,#3E5237 31% 60%,#7D8468 61%)', '#F0222B'] };
const CO = { std: ['#0B6BD3', '#DB1F26', '#0A0A0A'], blind: ['#0072B2', '#D55E00', '#0A0A0A'], steil: L.GRADE.map(x => x[1]) };
const ON = [['steep', 'Steilheid', 'Terrein van 30 graden en meer'], ['status', 'Open en dicht', 'Dichte liften en pisten herkenbaar'], ['huts', "Hutten en wc's", ''], ['names', 'Namen', 'Bergen, dorpen en liften'], ['bus', 'Bussen en trein', 'Lijnen en haltes in het dal'], ['weer', 'Weer', 'Verwachting op de berg en in het dal'], ['tracks', 'Mijn sporen', 'Al je dagen over elkaar']];
function panel() {
  const l = map.firnLook, sc = $('#sheet .lagen') ? $('#sheet').scrollTop : 0;
  hide();
  card('lagen', '<h2 class="g">Kaartlagen</h2>', `<div class="lagen">
    <h3>Weergave</h3>${themeRow()}${['auto', 'lijnen'].includes(l.base) ? '' : `<p class="small">De kaart blijft op ${L.BASES[l.base]}: die koos je bij Ondergrond.</p>`}
    <h3>Ondergrond</h3><div class="tiles">${Object.entries(L.BASES).map(([k, n]) => `<button data-act="base" data-v="${k}" aria-pressed="${l.base === k}"><i style="background:${SW[k][0]}"><u style="background:${SW[k][1]}"></u></i>${n}</button>`).join('')}</div>
    ${l.base === 'sat' ? '<p class="small">Zomerfoto. Werkt alleen met internet; bekeken stukken blijven bewaard.</p>' : ''}
    <h3>Erop</h3><button class="item" data-act="snow"><span class="g"><b>Sneeuwkaart</b><span class="small">${snowing() ? 'Staat aan. Tik om terug te gaan' : 'Verwacht, radar, ligt er nu'}</span></span><span class="ico">${I.next}</span></button>
    ${ON.filter(([k]) => k !== 'tracks' || native.has()).map(([k, n, t]) => `<button class="item" role="switch" data-act="flip" data-v="${k}" aria-checked="${!!l[k]}"><span class="g"><b>${n}</b>${t ? `<span class="small">${t}</span>` : ''}</span><span class="sw">${l[k] ? I.check : ''}</span></button>`).join('')}
    <h3>Pistekleuren</h3><div class="tiles">${Object.entries(L.COLORS).map(([k, n]) => `<button data-act="colors" data-v="${k}" aria-pressed="${l.colors === k}"><i class="c">${CO[k].map(c => `<u style="background:${c}"></u>`).join('')}</i>${n}</button>`).join('')}</div>
    ${native.has() ? `<h3>Mijn route</h3>${L.routeTiles()}<p class="small">Voor Dag, Terugkijken en Mijn sporen. Licht is langzaam, donker is snel.</p>` : ''}</div>`);
  $('#sheet').scrollTop = sc;
}
async function change(d) {
  const l = { ...map.firnLook, ...d }, open = !!$('#sheet .lagen');
  if (d.steep && snowing()) { snowOff(); toast('Sneeuwkaart is dicht: hooguit één kleurvlak tegelijk.'); }
  L.save(l);
  await M.setLook(map, l, R.state.recording ? R.id : null);
  if (d.weer) weerHalen();
  if (!shown) return;
  if (open) panel();
  draw();
}
/** Wat aan staat heeft zijn schaal in beeld. */
function scales() {
  const l = map.firnLook, bar = (t, S, u, note = '') => `<div class="sc"><b>${t}</b><span>${S.map(([v, c], i) => `<i style="background:${c}"></i>${v}${i === S.length - 1 ? '+' : ''}`).join(' ')} ${u}</span>${note}</div>`;
  const h = [l.steep ? bar('Terrein', L.STEEP, '°', '<small>Indicatie uit het hoogtemodel, geen lawineadvies.</small>') : '', l.colors === 'steil' ? bar('Piste', L.GRADE, '%') : '',
    l.colors === 'blind' ? `<div class="sc"><span><i class="ln" style="background:${CO.blind[0]}"></i>blauw <i class="ln" style="background:linear-gradient(90deg,#fff 0 60%,transparent 0) 0 50%/10px 2px repeat-x ${CO.blind[1]}"></i>rood <i class="ln" style="background:radial-gradient(circle,#fff 0 1.5px,transparent 2px) 0 50%/8px 100% repeat-x ${CO.blind[2]}"></i>zwart</span></div>` : '',
    l.tracks ? '<div class="sc"><b>Mijn sporen</b><span>' + [[.2, '1 keer'], [.49, 'vaker'], [.74, 'vaak']].map(([f, n]) => `<i style="background:${L.blend(L.heat(), f)}"></i>${n}`).join(' ') + '</span></div>' : '',
    l.weer ? weerSchaal() : '',
    l.base === 'sat' && (L.sat.missed || !navigator.onLine) ? `<div class="sc"><b>${I.warn}Satelliet: geen internet</b><small>Alleen stukken die je eerder bekeek.</small></div>` : ''].join('');
  if (!h) return '';
  const on = K.isOpen('schaal');
  return `<div class="scales">${on ? `<div>${h}</div>` : ''}<button class="btn klein" data-klap="schaal" aria-expanded="${on}" aria-label="Legenda ${on ? 'inklappen' : 'uitklappen'}">${on ? '' : 'Legenda'}${K.arrow(on)}</button></div>`;
}
addEventListener('firn.sat', () => shown && draw());
addEventListener('online', () => { if (map?.firnLook.base === 'sat' && L.sat.missed && shown) change({}); });

// ---------- info bij piste of lift ----------
let sel = null, openId = null;
/** Nieuwe status binnen terwijl het kaartje open staat. */
export const refreshItem = () => { if ($('#sheet').hidden) return; if (openId) openItem(openId); else if (wk) weerkaartje(...wk, true); };
/** Blad over de kaart. De kop is de greep: dicht blijft alleen die regel over. */
function card(key, head, body) {
  const s = $('#sheet'), on = K.isOpen(key);
  s.dataset.zone = key; s.classList.toggle('dicht', !on);
  s.innerHTML = `<div class="row kop">${K.grip(key, on, head, false, 'g')}${X}</div><div class="kin" ${on ? '' : 'hidden'}>${body}</div>`;
  s.hidden = false; for (const q of key === 'lagen' ? ['.low'] : ['.low', '.snw']) $(q, el)?.setAttribute('hidden', '');
  share();
}
/** Sneeuwkaart en Kaartlagen samen: de sneeuwkaart wordt een smalle balk met de lagen erboven. Pas na het tekenen, want het blad gaat bij elke tik even dicht en weer open. */
const share = () => queueMicrotask(() => { const s = $('#sheet'), on = snowing() && !s.hidden && s.dataset.zone === 'lagen'; document.body.classList.toggle('lagen-sneeuw', on); snow?.squeeze(on); });
const spot = (n, sub, icon, at) => { hide(); here = { k: icon, label: n, at }; card('kaartje', `<span class="shield lift">${I[icon]}</span><span class="g"><h2>${esc(n)}</h2><span class="small">${esc(sub)}</span></span>`, icon === 'peak' ? '' : bring()); }; // een bergtop ligt niet aan de piste
/** Kaartje van een bus- of treinhalte. stay = alleen de inhoud vernieuwen, je blijft staan waar je was. */
let stop = null;
function halte(id, stay) {
  if (!B.halte(id)) return;
  const top = stay ? $('#sheet').scrollTop : 0, k = V.kaartje(id); if (!stay) { hide(); K.set('halte', true); }
  if (!K.isOpen('halte')) return;
  stop = id; card('halte', k.kop, k.body + Web.deelknop('halte-' + id)); $('#sheet').scrollTop = top;
}
/** Meer dan één piste of lift onder de vinger: kort lijstje in plaats van gokken. */
function choose(l) {
  hide();
  K.set('keuze', true);
  card('keuze', '<h2 class="g">Welke bedoel je?</h2>', `<div class="list">${l.map(p => { const s = D.status[p.id], ok = s && fresh(s.t, Date.now(), D.byId[p.id].properties.a); return `<button class="item" data-act="one" data-id="${p.id}">${p.k === 'run' ? `<span class="shield ${p.c}">${esc(p.num) || I.peak}</span>` : `<span class="shield lift">${liftIcon(p.t)}</span>`}<span class="g"><b>${esc(bare(p.label, p.num))}</b></span>${ok ? statusTag(s.s) : ''}</button>`; }).join('')}</div>`);
}
export function hide() {
  const s = $('#sheet'), was = !s.hidden;
  s.hidden = true; if (el) $(snowing() ? '.snw' : '.low', el)?.removeAttribute('hidden');
  openId = null; stop = null; wk = null;
  if (sel) { M.select(map, null, []); sel = null; }
  share();
  return was;
}
export function openItem(id, move) {
  if (move && follow) { follow = false; draw(); }
  openId = id;
  const x = facts(id), { p } = x;
  sel = [p.k, x.ids];
  M.select(map, ...sel);
  const isRun = p.k === 'run', now = x.st && fresh(x.st.t, Date.now(), p.a), o = opening(p.a), shut = o.s === 'open' ? '' : `Liften ${o.s === 'dicht' ? 'nu' : 'nog'} dicht${o.next ? `, ${openText(o)}` : ''}`;
  const kind = isRun ? (DIFF[p.d] || DIFF.other)[1] : [LIFT[p.t] || 'Lift', p.occ ? `${p.occ} personen` : ''].filter(Boolean).join(', ');
  const nums = [
    x.len ? fig(...(x.len < 1000 ? [num(x.len), 'm'] : [num(x.len / 1000, 1), 'km']), 'lengte') : '',
    x.dz != null ? fig(num(x.dz), 'm', 'hoogteverschil') : '',
    isRun && x.slope != null ? fig(num(x.slope), '%', 'gem. helling') : p.dur ? fig(num(p.dur / 60), 'min', 'rijtijd') : p.cap ? fig(num(p.cap), '', 'personen per uur') : '',
  ].filter(Boolean);
  card('kaartje', `${isRun ? `<span class="shield ${p.c}">${esc(p.num) || I.peak}</span>` : `<span class="shield lift">${liftIcon(p.t)}</span>`}
      <span class="g"><h2>${esc(bare(p.label, p.num))}</h2><span class="alsdicht">${x.st ? statusTag(x.st.s, now) : `<span class="tag soft">${I.help}Geen status</span>`}</span><span class="small alsopen">${kind}${x.mix?.length ? `, deels ${x.mix.map(c => (c === 'route' ? 'skiroute' : c)).join(' en ')}` : ''}${isRun && p.lit ? ', verlicht' : ''}. ${AREAS[p.a].n}</span></span>`, `${nums.length ? `<div class="nums c${Math.max(2, nums.length)}" style="margin-top:14px">${nums.join('')}</div>` : ''}
    ${x.top != null ? `<p class="small" style="margin-top:10px">Van ${num(isRun ? x.top : x.bot)} m naar ${num(isRun ? x.bot : x.top)} m</p>` : ''}
    <div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px 12px">${x.st ? `${statusTag(x.st.s, now)}<span class="when" style="margin:0">${I.time}<span>${x.st.at ? `Nagekeken ${when(x.st.at)}` : ''}<span class="bron">${esc(x.st.src)}, stand ${when(x.st.stand || x.st.t)}</span></span></span>` : `<span class="tag soft">${I.help}Geen status bekend</span>`}</div>${shut && !now ? `<p class="small" style="margin-top:8px">${shut}.</p>` : ''}${bring(id)}`);
  if (move) {
    const b = new M.ML.LngLatBounds();
    for (const i of x.ids) { const c = D.byId[i].geometry.coordinates; for (const q of D.byId[i].geometry.type === 'Polygon' ? c[0] : c) b.extend(q.slice(0, 2)); }
    map.fitBounds(b, { padding: { ...PAD, bottom: Web.breed() ? 60 : K.isOpen('kaartje') ? 330 : 190 }, maxZoom: 14.6, duration: 700 });
  }
}

// ---------- weer ----------
let pin = null, wk = null; // pin = het grote merkteken { a, k, m }, wk = het open kaartje [gebied, plek]
/** Alleen als er weer op de kaart staat. Hoe vaak er echt iets opgehaald wordt bewaakt live.js: hooguit één keer per uur, samen met Sneeuw. */
export async function weerHalen() { if (map.firnLook?.weer || pin) { await load('meteo'); weerBij(); if (shown && map.firnLook?.weer) draw(); } }
/** Nieuwe of te oud geworden gegevens: labels, merkteken en kaartje bijwerken. */
export function weerBij() {
  if (map?.firnLook?.weer) M.updateWeather(map, pin ? `${pin.a}-${pin.k}` : '');
  if (pin) merk();
}
function weerSchaal() {
  const l = weathers().filter(p => p.at), v = l.filter(p => !weatherOld(p.w));
  return `<div class="sc"><b>${v.length ? 'Weer' : `${I.warn}Weer: ${l.length ? 'te oud' : 'nog niet binnen'}`}</b><small>${v.length ? `Verwachting voor ${when(weatherAt(v[0].w))}, geen meting. Tik op een label.` : navigator.onLine ? 'Firn haalt het hooguit één keer per uur op.' : 'Geen internet.'}</small></div>`;
}
/** Vanaf Sneeuw: naar de plek toe, met een groot merkteken. */
async function toonWeer(a, k) {
  await load('meteo');
  if (!shown) return;
  const p = weather(a, k); if (!p?.at) return toast('Van deze plek is nog geen weer binnen.');
  follow = false; pinWeg(true); pin = { a, k };
  map.jumpTo({ center: p.at, zoom: Math.max(12.6, Math.min(14, map.getZoom())) }); map.panBy([26, -10], { duration: 0 }); // vrij van de knoppen rechts
  merk(); weerBij(); draw();
}
function merk() {
  const p = weather(pin.a, pin.k); if (!p?.at) return pinWeg();
  if (!pin.m) {
    const d = Object.assign(document.createElement('div'), { className: 'weerpin' });
    d.addEventListener('click', e => { e.stopPropagation(); if (K.isClean()) return; if (e.target.closest('.wp-x')) pinWeg(); else weerkaartje(p.a, p.k); });
    pin.m = new M.ML.Marker({ element: d, anchor: 'bottom' }).setLngLat(p.at).addTo(map);
  }
  const old = weatherOld(p.w), [t, ic] = T.WX(p.w.code);
  put(pin.m.getElement(), `<div class="wp-b"><button class="wp-g" aria-label="${esc(p.n)}, ${num(p.e)} m, ${old ? 'weer is te oud' : `${T.graad(p.w)}, ${t}`}. Tik voor meer">${old ? '' : `<span class="wp-t">${ic}<b>${T.graad(p.w)}</b></span>`}<span class="wp-n"><b>${esc(p.n)}</b><small>${num(p.e)} m${old ? ', weer te oud' : ''}</small></span></button><button class="wp-x" aria-label="Merkteken weg">${I.x}</button></div><i></i>`);
}
/** stil = er komt meteen een ander merkteken. */
function pinWeg(stil) {
  if (!pin) return false;
  pin.m?.remove(); pin = null; weerBij();
  if (!stil && location.hash.startsWith('#kaart/weer-')) history.replaceState(null, '', '#kaart');
  return true;
}
/** Kaartje met het weer op deze plek. stay = alleen de inhoud vernieuwen. */
function weerkaartje(a, k, stay) {
  const p = weather(a, k); if (!p) return;
  const t = weatherAt(p.w), old = weatherOld(p.w), top = stay ? $('#sheet').scrollTop : 0;
  if (!stay) { hide(); K.set('kaartje', true); }
  wk = [a, k];
  card('kaartje', `<span class="shield lift">${T.WX(p.w.code)[1]}</span><span class="g"><h2>${esc(p.n)}</h2><span class="small">${AREAS[a].n} ${SOORT[k].toLowerCase()}, ${num(p.e)} m</span></span>`, `${T.nu(p)}${T.dagen(p)}
    <p class="small" style="margin-top:10px">${esc(p.st)}. ${T.SOM}</p><p class="when">${old ? I.warn : I.time}<span>${old ? 'Verouderd, stand' : 'Stand'} ${when(t)}<span class="bron">Open-Meteo</span></span></p>`);
  $('#sheet').scrollTop = top;
}

// ---------- zoeken ----------
let hits = [], picking = null;
/** pick: functie die het gekozen resultaat krijgt (route), anders opent het resultaat op de kaart. mine = ook 'Mijn plek' aanbieden. */
export async function openSearch(pick, title, mine) {
  picking = typeof pick === 'function' ? pick : null;
  modal(`${picking ? `<h1 style="margin-bottom:12px">${title}</h1>` : ''}<div class="row"><label class="field">${I.search}<input id="q" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Piste, lift, hut of ${picking ? 'dorp' : 'berg'}" aria-label="Zoeken"></label><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>${mine ? `<button class="btn choice" style="margin-top:12px" data-act="mine"><span class="g">Vanaf mijn plek</span>${I.loc}</button>` : ''}<div class="list" id="res" style="margin-top:10px"></div>`);
  const q = $('#q'), res = $('#res');
  q.focus();
  const all = await searchItems(), list = picking ? all.filter(e => e.k !== 'peak') : all;
  const run = () => {
    hits = search(list, q.value, area);
    res.innerHTML = hits.map((e, i) => {
      const s = e.id && D.status[e.id], ok = s && fresh(s.t, Date.now(), D.byId[e.id].properties.a);
      return `<button class="item" data-act="open" data-i="${i}">${e.k === 'run' ? `<span class="shield ${e.c}">${esc(e.num) || I.peak}</span>` : `<span class="shield lift">${e.k === 'lift' ? liftIcon(e.t) : I[e.k]}</span>`}<span class="g"><b>${esc(bare(e.label, e.num))}</b><span class="small">${esc(e.sub)}</span></span>${ok ? statusTag(s.s) : ''}</button>`;
    }).join('') || (q.value.trim() ? '<p style="padding:18px 4px">Niets gevonden. Probeer een nummer of een deel van de naam.</p>' : '<p class="muted" style="padding:18px 4px">Typ een pistenummer, of een deel van een naam.</p>');
  };
  q.addEventListener('input', run);
  run();
}

// ---------- mijn plek ----------
function locate() {
  W.ask();
  if (follow) { // knop uit is ook gps uit; tijdens een opname blijft je plek staan
    follow = false;
    if (watch != null) { stopLoc(); unMe(); }
    draw(); return;
  }
  follow = true;
  const f = R.state.recording && R.state.lastFix;
  if (f && Date.now() - f.t < 30000) { setMe(f.lon, f.lat, true, f.acc || 0); draw(); return; } // de opname weet al waar je bent
  if (watch == null) {
    if (!navigator.geolocation) { follow = false; return toast('Deze telefoon geeft geen plek door.'); }
    startLoc();
  } else if (pos) setMe(...pos, true);
  draw();
}
function startLoc() {
  watch = navigator.geolocation.watchPosition(({ coords: c, timestamp: t }) => { setMe(c.longitude, c.latitude, false, c.accuracy); W.gps({ t, lat: c.latitude, lon: c.longitude, speed: c.speed, acc: c.accuracy, dir: c.heading }); }, e => {
    stopLoc(); follow = false; draw();
    toast(e.code === 1 ? 'Geen toestemming voor je plek.' : 'Je plek is nog niet gevonden. Probeer het buiten.');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 });
}
function stopLoc() { if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; } }
function unMe() { me?.remove(); me = null; pos = null; vague = 0; sight(); }
/** Kegel = daar kijk je heen (kompas), pijl = daar ga je heen (gps). Weten we het niet, dan blijft het een stip. */
const WIJS = `<svg class="wijs" viewBox="-75 -75 150 150" aria-hidden="true"><defs><radialGradient id="kegelv" cx="0" cy="0" r="70" gradientUnits="userSpaceOnUse"><stop offset=".15" stop-color="#CAFC03" stop-opacity=".95"/><stop offset=".7" stop-color="#CAFC03" stop-opacity=".75"/><stop offset="1" stop-color="#CAFC03" stop-opacity="0"/></radialGradient><radialGradient id="kegelr" cx="0" cy="0" r="66" gradientUnits="userSpaceOnUse"><stop offset=".5" stop-color="#0A0A0A" stop-opacity="1"/><stop offset="1" stop-color="#0A0A0A" stop-opacity="0"/></radialGradient></defs>
  <g class="kegel" fill="url(#kegelv)" stroke="url(#kegelr)" stroke-width="2"><path class="smal" d="M0 0L-28 -64A70 70 0 0 1 28 -64Z"/><path class="wijd" d="M0 0L-54 -44.500A70 70 0 0 1 54 -44.500Z"/></g>
  <g class="koers" stroke-linejoin="miter"><path d="M0 -27L19 20 0 10 -19 20Z" fill="#fff" stroke="#fff" stroke-width="11"/><path d="M0 -27L19 20 0 10 -19 20Z" fill="#CAFC03" stroke="#0A0A0A" stroke-width="5"/></g></svg>`;
function aim(w = W.get()) {
  if (!me) return;
  const e = me.getElement(), c = e.classList;
  c.toggle('kijkt', w.k === 'kompas'); c.toggle('breed', w.wide); c.toggle('rijdt', w.k === 'koers');
  // eerst draaien, dan plat op de schuine kaart leggen: zo klopt de richting ook in 3D
  if (w.k) e.firstElementChild.style.transform = `scale(1,${Math.cos(map.getPitch() * Math.PI / 180).toFixed(3)}) rotate(${(w.h - map.getBearing()).toFixed(1)}deg)`;
}
/** Kompas alleen aan als je stip echt in beeld is. */
function sight() {
  const q = me && shown && map.project(pos);
  W.want('stip', !!q && q.x > -20 && q.y > -20 && q.x < innerWidth + 20 && q.y < innerHeight + 20, pos);
}
export function setMe(lon, lat, jump, acc = vague) {
  const first = !pos || jump, was = vague;
  vague = acc > 150 ? acc : 0;
  pos = [lon, lat];
  const b = M.BOUNDS, inside = lon > b[0][0] - .1 && lon < b[1][0] + .1 && lat > b[0][1] - .05 && lat < b[1][1] + .05;
  if (!inside) { if (follow) { follow = false; draw(); toast('Je bent buiten het Zillertal. De kaart loopt niet verder.'); } me?.remove(); me = null; sight(); return; }
  if (!me) { const m = Object.assign(document.createElement('div'), { className: 'me' }); m.setAttribute('aria-label', 'Mijn plek'); m.innerHTML = WIJS; me = new M.ML.Marker({ element: m }).setLngLat(pos).addTo(map); aim(); } else me.setLngLat(pos);
  sight();
  me.getElement().classList.toggle('vaag', !!vague);
  if (vague && !was && follow) toast(`Je plek klopt nog niet precies. Je kunt ${km(Math.round(vague / 50) * 50)} verderop zijn.`);
  if (!follow || !el?.isConnected || !$('.top', el)) return;
  if (first) { map.easeTo({ center: pos, zoom: Math.max(map.getZoom(), 14), duration: 700, easing: t => t }); return; }
  // stilstaan is alleen gps-ruis: niet tekenen. Een klein stukje schuiven hoeft ook niet bijna een seconde te duren.
  const d = M.px(map, map.getCenter(), pos);
  if (d >= 4) map.easeTo({ center: pos, duration: Math.min(900, 80 + d * 8), easing: t => t });
}
/** Tijdens een opname: spoor van vandaag en je plek uit de opname zelf (geen tweede gps-aanvraag nodig). */
export function live(force) {
  if (!native.has() || !map) return;
  K.paintClean();
  const f = R.state.recording && R.state.lastFix, ok = f && Date.now() - f.t < 30000, A = R.id && R.A;
  if (ok) { stopLoc(); paused = false; if (drawn.t !== f.t) { drawn.t = f.t; setMe(f.lon, f.lat, false, f.acc || 0); if (Date.now() - f.t < 8000) W.gps(f); } } // de opname heeft de gps al aan
  else if (watch == null && me && !nav?.isOpen()) unMe();
  if (force || drawn.id !== R.id) { // force: alles opnieuw
    for (const s of ['track', 'track-live', 'track-now']) map.getSource(s)?.setData(M.fc([]));
    drawn = { id: R.id, t: drawn.t, parts: -1, done: [], A: null, now: null };
  }
  if (!A || nav?.isOpen()) return; // tijdens navigeren is de route het verhaal, niet het spoor van vandaag
  if (A.parts.length !== drawn.parts) { // zelden: er is weer een stuk van de dag dat niet meer verandert
    for (const p of A.parts.slice(Math.max(0, drawn.parts))) drawn.done.push(...M.trackData(p).features);
    drawn.parts = A.parts.length;
    M.addTrack(map, M.fc(drawn.done), 'track');
  }
  if (A !== drawn.A) { drawn.A = A; drawn.now = null; M.addTrack(map, M.trackData(A.tail), 'track-live'); }
  if (ok && A.points.n && M.px(map, drawn.now, [f.lon, f.lat]) >= 3) { drawn.now = [f.lon, f.lat]; M.addTrack(map, M.nowLine(A.points, f), 'track-now'); }
}

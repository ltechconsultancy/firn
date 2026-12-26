// Navigatie: kiezen, resultaat en onderweg. Het rekenen zit in route.js; de app laadt dit bestand pas bij de eerste route.
// Onderweg komt elke meting binnen via window.onFirnFix (Android) of via de browser. Met het scherm uit gaan spraak en trillen door, tekenen niet.
import { $, I, esc, num, km, dur, store, toast, put, liftIcon } from './ui.js';
import { AREAS, bare } from './names.js';
import { D, statusTime, loadPoi } from './data.js';
import { fresh, when, hm, look, opening, openText, sameDay } from './live.js';
import * as M from './map.js';
import * as K from './kaart.js';
import * as native from './native.js';
import { modal, closeModal } from './app.js';
import { R } from './rec.js';
import * as N from './route.js';
import * as V from './klap.js';
import * as W from './aanloop.js';
import * as C from './kompas.js';
import * as melding from './melding.js';
import * as B from './bus.js';
import * as V2 from './bussen.js';

const S = { mode: null, dest: null, from: null, level: 'gemiddeld', prefer: 'fast', r: null, t: null, pos: null, free: false, over: false, ...store.get('nav-pref', {}) };
const sound = { say: true, buzz: true, ...store.get('nav-geluid', {}) };
let map, box = null, ready = null, press = 0;

// ---------- spreken, trillen, metingen ----------
let mute = false;
const bridge = k => !!window.FirnNative?.[k];
function say(text) {
  if (!sound.say || !text) return;
  if (bridge('say')) {
    const r = native.say(text);
    if (!r.ok && r.reason !== 'empty' && !mute) { mute = true; draw(); } // geen Nederlandse stem: dat staat dan in beeld, met een knop
    return;
  }
  const v = window.speechSynthesis?.getVoices().find(x => /^nl/i.test(x.lang) && x.localService); // alleen een stem op het toestel zelf, nooit via internet
  if (v) { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { voice: v, lang: v.lang })); }
}
/** Voelbaar verschil (aan, uit, aan): links één keer lang, rechts twee keer kort, lift of rechtdoor één keer kort, van de route af vier keer kort. */
const BUZZ = { links: [700], rechts: [180, 160, 180], kort: [250], af: [150, 120, 150, 120, 150, 120, 150], er: [600, 250, 600] };
function buzz(k) {
  if (!sound.buzz) return;
  const p = BUZZ[k] || BUZZ.kort;
  if (bridge('vibrate')) native.vibrate(p); else navigator.vibrate?.(p);
}
let watch = null;
/** way: nog op weg naar het begin, dus wel metingen maar geen opname. */
function feed(on, way) {
  if (on) {
    window.onFirnFix = fix;
    if (way && bridge('approach')) return native.approach({ lat: way.c[1], lon: way.c[0], label: way.label, until: way.until });
    if (bridge('navigate')) return native.navigate(true);
    if (!navigator.geolocation) return { ok: false, reason: 'gps' };
    watch ??= navigator.geolocation.watchPosition(p => fix({ t: p.timestamp, lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude, speed: p.coords.speed, acc: p.coords.accuracy, dir: p.coords.heading }), e => { if (e.code === 1) { stop(); toast('Geen toestemming voor je plek.'); } }, { enableHighAccuracy: true, maximumAge: 0 });
    return { ok: true };
  }
  delete window.onFirnFix;
  if (bridge('navigate')) native.navigate(false);
  if (watch != null) { navigator.geolocation.clearWatch(watch); watch = null; }
  return { ok: true };
}

// ---------- openen en sluiten ----------
export const isOpen = () => !!S.mode;
export const underway = () => S.mode === 'go';
export async function init(m) {
  map ||= m;
  await (ready ||= (async () => {
    const [net] = await Promise.all([fetch('data/net.json').then(r => r.json()), loadPoi()]);
    N.load(net, { poi: D.poi });
    map.on('firn.mode', () => map.once('style.load', () => paint())); // nieuwe ondergrond: route opnieuw erop
    map.on('dragstart', () => { if (S.mode === 'go' && !S.free) { S.free = true; draw(); } });
    map.on('rotate', () => { if (S.way) draw(); }); // de pijl hoort bij de kaart
    C.listen(aim);
    addEventListener('firn.android', e => { if (S.asked && e.detail === 'permission' && S.mode === 'plan' && native.state().perm?.location) start(); }); // net toestemming gegeven na een tik op Start
    setInterval(() => { if (S.mode === 'go' && !S.end && !document.hidden) { if (S.way && Date.now() > S.way.until) over(); else draw(); } }, 5000); // geen meting meer: dat moet in beeld komen
    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.mode) { if (S.way && Date.now() > S.way.until) return over(); draw(); paint(); camera(true); } });
    addEventListener('firn.klap', e => { // paneel in of uit, of alle knoppen weg: de kaart krijgt meer of minder ruimte
      if (!S.mode || !['nav', 'nav-balk', 'plan', 'schoon'].includes(e.detail.key)) return;
      draw(); if (S.mode === 'go') camera(true); else fitRoute();
    });
  })().catch(e => { ready = null; throw e; }));
}
export function mount(el) {
  document.body.classList.toggle('nv-on', !!S.mode && el.isConnected);
  if (!S.mode) return;
  box ||= Object.assign(document.createElement('div'), { className: 'nv' });
  if (!box.firn1) { // onder je vinger niet hertekenen: met handschoenen duurt een tik langer dan een meting
    box.firn1 = true;
    box.addEventListener('pointerdown', () => { press = Date.now(); }, true);
    for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => { if (press) { press = 0; setTimeout(draw, 60); } }, true);
  }
  if (box.parentNode !== el) el.append(box);
  draw();
}
/** Weg van de kaart: een voorbeeld sluit, navigeren loopt door. */
export function leave() { C.want('begin', false); document.body.classList.remove('nv-on'); if (S.mode && S.mode !== 'go') { const o = S.saved; close(); if (o) store.set('nav', o); } } // bewaard voor vandaag blijft bewaard
function mode(m) {
  S.mode = m;
  K.quiet(!!m);
  K.draw();
  document.body.classList.toggle('nv-on', !!m);
}
export function close() {
  C.want('begin', false);
  if (S.mode === 'go') feed(false);
  Object.assign(S, { mode: null, r: null, t: null, dest: null, from: null, end: false, stuck: null, over: false, pos: null, note: null, way: null, back: null, prop: null, base: null, asked: false, saved: null, k: null, told: 0, f: null });
  store.del('nav');
  melding.nav(null);
  box?.remove(); if (box) put(box, '');
  M.navRoute(map, null); M.navWay(map, null);
  mode(null);
}
const stop = close;
export function back() {
  if (!S.mode) return false;
  if (S.mode === 'go' && !S.end) ask(); else close();
  return true;
}
function ask() {
  modal(`<div class="card"><h2>Stoppen met navigeren?</h2>${R.id ? '<p style="margin-top:8px">Je opname loopt gewoon door.</p>' : ''}
    <button class="btn big pri" style="margin-top:16px" data-act="nav" data-do="stop">${I.x}Stoppen</button><button class="btn big" style="margin-top:8px" data-act="close">Doorgaan</button></div>`, true);
}

// ---------- waarheen ----------
const seg = () => `<div class="grp nv-seg" role="group" aria-label="Niveau">${Object.entries(N.LEVELS).map(([k, l]) => `<button data-act="nav" data-do="level" data-v="${k}" aria-pressed="${S.level === k}">${l.n}</button>`).join('')}</div>`;
const seg2 = () => `<div class="grp nv-seg" role="group" aria-label="Voorkeur">${[['fast', 'Snelste'], ['ski', 'Meeste skiën']].map(([k, n]) => `<button data-act="nav" data-do="prefer" data-v="${k}" aria-pressed="${S.prefer === k}">${n}</button>`).join('')}</div>`;
const LEVEL = { makkelijk: 'Blauw. Kan het niet anders, dan hooguit 500 m rood.', gemiddeld: 'Blauw en rood, geen zwart.', alles: 'Ook zwart en skiroutes.' };
export function choose() {
  const q = (d, icon, n, t) => `<button class="btn choice" data-act="nav" data-do="${d}">${icon}<span class="g">${n}<span class="small">${t}</span></span>${I.next}</button>`;
  const o = store.get('nav');
  modal(`<div class="head"><h1>Waarheen?</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>
    <button class="btn searchbtn nv-find" data-act="nav" data-do="search">${I.search}<span>Piste, lift, hut of dorp</span></button>
    <div class="nv-quick">${o?.next ? q('saved', I.time, esc(bare(o.dest.label, o.dest.num)), `Bewaard voor ${sameDay(o.next, Date.now()) ? 'vandaag' : 'morgen'}`) : ''}${q('dal', DAL, 'Naar het dal', 'Kies je dalstation')}${R.id ? q('begin', I.flag, 'Mijn beginpunt', 'Waar je vandaag begon') : ''}${q('hut', I.food, 'Dichtstbijzijnde hut', 'Snelste over de piste')}${q('wc', I.wc, 'Dichtstbijzijnde wc', 'Snelste over de piste')}</div>
    <h2 style="margin:12px 0 8px">Niveau</h2><div id="nv-l">${seg()}<p class="small" style="margin:8px 0 14px">${LEVEL[S.level]}</p>${seg2()}</div>`);
}
/** Doel uit een zoekresultaat of kaartje. */
export function destOf(e) {
  if (e.id) { const p = D.byId[e.id].properties; return { to: { [p.k]: e.id }, label: p.label, k: p.k, num: p.num, c: p.c, t: p.t, sub: p.k === 'lift' ? 'Onderstation' : '' }; }
  return { to: { poi: { properties: { k: e.k, n: e.label }, geometry: { coordinates: e.at } } }, label: e.label || 'Wc', k: e.k, sub: '' };
}
const badge = d => (d.k === 'run' ? `<span class="shield ${d.c}">${esc(two(d.num || '')) || I.peak}</span>` : `<span class="shield lift">${d.k === 'lift' ? liftIcon(d.t) : I[d.k] || I.flag}</span>`);
/** Route naar een doel laten zien, vanaf je eigen plek of vanaf S.from. */
export async function to(dest, r) {
  closeModal();
  if (!S.pos && K.place()) { S.pos = K.place(); S.vague = K.vagueness(); }
  Object.assign(S, { dest, r: r || null, over: false, end: false, stuck: null, t: null, prop: null, base: null, way: null, asked: false, saved: null });
  V.set('plan', true); // een nieuwe route begint altijd open
  mode('plan');
  if (S.from || r) return plan(r);
  if (!S.pos) { S.wait = true; draw(); S.pos = await locate(); S.wait = false; }
  if (S.mode === 'plan' && S.dest === dest) plan();
}
/** Je plek: uit de opname, van de kaart, of één keer opvragen. null = niet gevonden. */
async function locate() {
  const f = R.state.recording && R.state.lastFix;
  S.vague = 0; S.v = null;
  if (f && Date.now() - f.t < 30e3) { S.v = f.speed ?? null; return [f.lon, f.lat]; }
  const k = K.place(); if (k) { S.vague = K.vagueness(); return k; }
  if (!navigator.geolocation) return null;
  return new Promise(ok => navigator.geolocation.getCurrentPosition(p => { S.vague = p.coords.accuracy > 150 ? p.coords.accuracy : 0; S.v = p.coords.speed; ok([p.coords.longitude, p.coords.latitude]); }, () => ok(null), { enableHighAccuracy: true, maximumAge: 15e3, timeout: 12e3 }));
}
/** In de lift telt de lift, anders de plek zelf. Onder een lift uit het dal alleen als je beweegt: daar staan ook hotels en parkeerplaatsen. */
const begin = ([lon, lat]) => { const s = N.snapTo(lon, lat); return s && s.on === 'lift' && !s.off && (S.mode === 'go' || S.v >= 1.5 || !N.fromValley(s.id)) ? s : [lon, lat]; };
const away = ([ax, ay], [bx, by]) => Math.hypot((ax - bx) * 75700, (ay - by) * 111195);
const setOf = v => { const o = new Set(); for (const f of [...D.runs, ...D.lifts]) if (f.properties.st === v) o.add(f.properties.id); return o; };
function opts(from) {
  const closed = setOf('shut');
  if (Array.isArray(from)) for (const id of N.under(...from)) closed.delete(id); // sta je op een piste die dicht is, dan moet je er wel af
  return { from, level: S.level, prefer: S.prefer, closed, open: setOf('open') };
}
function calc(from, dest = S.dest) {
  const r = N.route({ ...opts(from), to: dest.to }), h = S.over && !r.ok && r.alternatives.find(a => a.kind === 'harder');
  return h ? h.route : r;
}
/** Vanaf deze plek kan geen route beginnen (thuis, hotel, auto, geen gps): zelf een begin in het dal voorstellen. */
function propose() {
  const l = N.starts({ ...opts(null), to: S.dest.to, at: S.pos }), b = l[0];
  if (!b) return null;
  S.begins = l;
  const h = S.over && !b.route.ok && b.route.alternatives.find(a => a.kind === 'harder');
  S.prop = { to: { lift: b.lift, at: 'bottom' }, label: b.label, town: b.town, m: b.m };
  return h ? h.route : b.route;
}
/** Route vanaf hier, onderweg. Hang je in een lift, dan is die lift de eerste stap; anders zou je 'van de route af' zijn tot je boven bent. */
function calcHere(sure) {
  const s = N.snapTo(...S.pos), l = s && [s, ...s.near].find(q => q.on === 'lift' && q.d <= 45), here = begin(S.pos);
  if (l && (sure || !Array.isArray(here))) { const o = opts({ lift: l.id, at: 'bottom' }); o.closed.delete(l.id); const r = N.route({ ...o, to: S.dest.to }); if (r.ok && r.steps[0]?.id === l.id) return r; }
  return calc(sure && l ? { lift: l.id, at: 'top' } : here);
}
function plan(r) {
  const from = S.from ? S.from.to : S.prop && r ? S.prop.to : S.pos && begin(S.pos); let got = r || (from ? calc(from) : null);
  if (!r) S.prop = null;
  if (!r && !S.from && (!got || !got.ok && (!N.canStart(from) || !N.snapTo(...S.pos, { max: 150 })))) got = propose() || got;
  S.r = got;
  if (S.pos) K.setMe(...S.pos, false, S.vague || 0);
  paint(); fitRoute(); draw();
}
function paint() { if (S.mode) { M.navRoute(map, S.r?.ok ? S.r : null, S.t?.step || 0); M.navWay(map, S.way && S.pos, S.way?.c); } }
function fitRoute(l = S.r?.ok ? S.r.steps : []) {
  if (!l.length) return;
  const b = new M.ML.LngLatBounds(); for (const s of l) for (const c of s.coords) b.extend(c.slice(0, 2));
  draw(); // eerst het paneel, dan weten we hoeveel kaart er over is
  const h = $('.nv-plan', box)?.offsetHeight || 400;
  map.fitBounds(b, { padding: { top: 130, left: 46, right: 46, bottom: h + 50 }, maxZoom: 15, bearing: 0, pitch: 0, duration: 700 });
}

// ---------- sluitingstijd ----------
/** Laatste tijd (ms) waarop de liften van een gebied vandaag draaien, volgens LiftRadar. Onbekend = null, dan zeggen we er niets over. */
const closing = area => (AREAS[area] ? opening(area).tot : null);
/** Draaien de liften op deze route nu volgens de gewone openingstijden niet? -> opening() van dat gebied, of null. */
function resting(r) {
  for (const s of r.steps) if (s.type === 'lift') { const a = D.byId[s.id]?.properties.a, o = a && opening(a); if (o && o.s !== 'open') return o; }
  return null;
}
/** Eerste lift op de route die krap of te laat is: { s stap, at aankomst, end sluit, late } */
function tight(r, from = 0, done = 0) { // done < 0: zo lang duurt het minstens tot je er bent
  let t = Date.now() - done * 1000;
  for (const s of r.steps.slice(from)) {
    const end = s.type === 'lift' && !(s.i === from && done > 0) && closing(D.byId[s.id]?.properties.a);
    if (end && t > end - 20 * 60e3) return { s, at: t, end, late: t > end };
    t += s.s * 1000;
  }
  return null;
}
const tightText = (k, way) => (k.late && k.end < Date.now() ? `De liften bij ${k.s.label} zijn al dicht, uiterlijk sinds ${hm(k.end)}.` : k.late ? `Je bent ${way ? 'op zijn vroegst ' : ''}rond ${hm(k.at)} bij ${k.s.label}. De liften sluiten daar uiterlijk om ${hm(k.end)}.` : `Krap: ${way ? 'op zijn vroegst ' : ''}rond ${hm(k.at)} bij ${k.s.label}, en de liften sluiten daar uiterlijk om ${hm(k.end)}.`);

// ---------- de melding van Android ----------
const mark = s => (s.type === 'run' ? s.c : s.type === 'lift' ? 'lift:' + (s.t || 'lift') : 'lift:lopen'), numOf = s => (s.type === 'run' ? two(s.num || '') : '');
/** Wat er nu in de melding hoort: hetzelfde als in beeld, maar ook met het scherm uit. Android bewaakt zelf hoe oud het is (t = de laatste goede meting). */
// ---------- bus en trein ----------
let fast = 0, bm = null;
/**
 * In de aanloop: de volgende bus of trein naar de lift, met lopen naar de halte. Kom je in het dal uit: de bus naar je eigen halte, en onderweg een waarschuwing als het krap wordt.
 * -> { text, kort, sub, dep } of { warn, say }, null als er niets te zeggen is.
 */
function ride() {
  if (S.mode !== 'go' || !S.r || !B.ready()) return null;
  const now = Date.now(), key = [S.way ? 'way' : S.end ? 'end' : S.t?.step, V2.mijn()].join(); if (bm && bm.key === key && now - bm.at < 5000 && now >= bm.at) return bm.v;
  const calc = () => {
    if (S.way) {
      if (!S.pos || S.vague || now - fast < 3 * 60e3) return null; // je zit al in de bus of in de auto
      const x = B.naarLift(S.pos, S.way.c, V2.mijn(), now); return x && { text: V2.zin(x.rit), kort: V2.kort(x.rit), dep: x.rit.at, sub: x.min ? `${x.min} min lopen naar de halte` : 'Je staat bij de halte' };
    }
    const mij = V2.mijn(), l = S.r.steps, c = S.end && S.pos && !S.vague ? S.pos : l.length ? l[l.length - 1].coords.slice(-1)[0] : N.spot(S.dest.to); if (!mij || !c) return null;
    const x = B.naarHuis(c, mij, S.end ? now : now + (S.t ? S.t.leftS : S.r.s) * 1000); if (!x) return null;
    const last = B.hhmm(x.laatste.dep), voet = x.voet ? `Lopen kan ook: ongeveer ${x.voet} min` : '', walk = x.min ? `${x.min} min lopen naar de halte` : '';
    if (S.end) return x.rit ? { text: V2.zin(x.rit), kort: V2.kort(x.rit), dep: x.rit.at, sub: [walk, x.rit.dep === x.laatste.dep ? 'Dit is de laatste' : '', voet].filter(Boolean).join('. '), last: x.rit.dep === x.laatste.dep } : { text: `De laatste bus ging om ${last}`, sub: voet };
    const left = x.laatste.at - now - (S.t ? S.t.leftS : S.r.s) * 1000 - x.min * 60e3; if (left > 25 * 60e3) return null;
    return x.mis ? { warn: `Laatste bus ${last} haal je niet`, say: `De laatste bus naar ${B.halte(mij).n} gaat om ${last}. Die haal je waarschijnlijk niet.` } : { warn: `Laatste bus ${last}`, say: `De laatste bus naar ${B.halte(mij).n} gaat om ${last}.` };
  };
  bm = { key, at: now, v: calc() }; return bm.v;
}
const rideRow = x => (x?.text ? `<div class="nv-bus">${I.bus}<span><b>${esc(x.text)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></div>` : '');
function tell() {
  if (S.mode !== 'go' || !S.r) return melding.nav(null);
  const { r, t, dest, way: w, f } = S, base = { t: f && !S.t?.weak || w ? S.seen || '' : S.told || '', area: area(), say: +sound.say };
  if (f && !t?.weak) S.told = S.seen;
  const bus = ride(), busOut = bus?.text ? { bus: bus.kort || bus.text, 'bus.t': bus.dep } : {};
  if (S.end) return melding.nav({ ...base, ...busOut, k: 'end', name: bare(dest.label, dest.num) });
  const o = resting(r), k = S.k, warn = S.shutSaid ? `${S.shutSaid} is dicht` : o ? `Liften dicht${o.next ? `, open ${openText(o)}` : ''}` : k ? `${k.late ? 'Liften dicht om' : 'Krap: lift dicht om'} ${hm(k.end)}` : bus?.warn || '';
  if (w) {
    const deg = S.pos && w.d != null ? (Math.atan2((w.c[0] - S.pos[0]) * 75700, (w.c[1] - S.pos[1]) * 111195) * 180 / Math.PI + 360) % 360 : null, s = w.s;
    return melding.nav({ ...base, ...busOut, k: 'way', m: w.d == null ? null : Math.round(w.d), deg: deg == null ? null : Math.round(deg), name: w.label, c: s && mark(s), num: s && numOf(s), left: Math.round(r.s), warn });
  }
  const full = melding.route(r), all = Math.max(1, r.s), route = r.steps.map(s => `${Math.max(1, Math.round(s.s))}:${s.type === 'run' ? s.c : 'lift'}`).join(), at = S.f && { lat: S.f.lat, lon: S.f.lon };
  if (!t) return melding.nav({ ...base, t: '', k: 'nav', name: r.steps[0] ? nameOf(r.steps[0]) : bare(dest.label, dest.num), c: r.steps[0] && mark(r.steps[0]), num: r.steps[0] && numOf(r.steps[0]) });
  const pos = { ...at, along: Math.round(full - t.left) };
  if (S.stuck) return melding.nav({ ...base, ...pos, k: 'off', m: Math.round(t.offBy), name: S.stuck.text });
  const n = t.next, then = r.steps[t.step + 2], lift = t.now.type === 'lift';
  let ico = 'vlag', lead = 'Bestemming';
  if (n) { ico = n.type === 'run' ? t.turn || 'rechtdoor' : n.type === 'lift' ? n.t || 'lift' : 'lopen'; lead = n.type === 'lift' ? `Neem de lift${n.dir === 'down' ? ' omlaag' : ''}` : n.type === 'walk' ? 'Loop een stukje' : TURN[t.turn] || 'Naar'; }
  if (lift) { ico = t.now.t || 'lift'; lead = `Na de lift ${lead.charAt(0).toLowerCase()}${lead.slice(1)}`; }
  melding.nav({
    ...base, ...pos, k: lift ? 'lift' : 'nav', ico, lead, m: Math.round(t.toNext), min: lift ? inLift(t) : null, warn, route,
    c: n ? mark(n) : '', num: n ? numOf(n) : '', name: !n ? bare(dest.label, dest.num) : n.type === 'walk' ? short(n.m) : nameOf(n),
    'then.c': then && mark(then), 'then.num': then && numOf(then), 'then.name': then && nameOf(then), 'then.st': then && statusKnown() ? { open: 'open', shut: 'dicht' }[D.byId[then.ids?.[0]]?.properties.st] : null,
    left: Math.round(t.leftS), dist: Math.round(r.steps.slice(t.step).reduce((a, s, i) => a + (s.type !== 'run' ? 0 : i ? s.m : t.toNext), 0)), done: +Math.max(0, Math.min(1, 1 - t.leftS / all)).toFixed(3),
  });
}
/** Een knop in de melding (NoteReceiver.java). */
if (typeof window !== 'undefined') window.onFirnNote = a => { if (S.mode !== 'go') return; if (a === 'say') ACT.say(); else if (a === 'navstop') { closeModal(); close(); } };

// ---------- resultaat ----------
const WALK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M12 9v6l-4 6 M12 15l4 6 M7 13l5-4 5 3"/><circle cx="12" cy="4.500" r="2"/></svg>';
const stepBadge = s => (s.type === 'run' ? `<span class="shield ${s.c}">${esc(two(s.num)) || I.peak}</span>` : `<span class="shield lift">${s.type === 'lift' ? liftIcon(s.t) : WALK}</span>`);
const two = n => n.replace(/;\s*/g, '/');
/** Naam naast het bordje: zonder nummer, en 'Piste 67;66' als 'Piste 67 en 66'. */
/** Lange Duitse namen breken netjes af: Hasenmulden-abfahrt, niet midden in een lettergreep. */
const soft = n => esc(n).replace(/(\p{L}{5,})(abfahrt|sesselbahn|bahn|lift|piste|express)/gu, '$1&shy;$2');
const nameOf = s => (s.type === 'walk' ? 'Stukje lopen' : bare(s.label, s.num).replace(/;\s*/g, ' en '));
const colorOf = c => (c === 'route' ? 'skiroute' : c);
const short = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${num(m / 1000, m < 2e4 ? 1 : 0)} km`);
const statusKnown = () => fresh(statusTime(null));
function stepRow(s) {
  const more = s.type === 'run' && s.max !== s.c ? `, deels ${colorOf(s.max)}` : '';
  const sub = s.type === 'lift' ? `${s.dir === 'down' ? 'Omlaag' : 'Omhoog'}${s.ask ? ', vraag of dat mag' : ''}` : s.type === 'walk' ? short(s.m) : `${short(s.m)}, ${colorOf(s.c)}${more}`;
  const u = s.status === 'unknown' && statusKnown() ? ', status onbekend' : '';
  return `<button class="item" data-act="nav" data-do="look" data-i="${s.i}">${stepBadge(s)}<span class="g"><b>${esc(nameOf(s))}</b><span class="small">${sub}${u}</span></span><span class="nv-min">${dur(Math.max(60, s.s))}</span></button>`;
}
function statusLine(r) {
  const ar = [...new Set(r.steps.map(s => D.byId[s.ids[0]]?.properties.a).filter(Boolean))], t = ar.map(statusTime).filter(Boolean), at = t.length ? Math.min(...t) : null, zs = ar.map(a => look(a)).filter(z => z.at), seen = zs.length && Math.min(...zs.map(z => z.at)), n = r.unknown.length;
  const o = resting(r), ok = at && ar.every(a => fresh(statusTime(a), Date.now(), a));
  if (o) return `${I.time}<span>De liften ${o.s === 'dicht' ? 'zijn nu dicht' : 'draaien nog niet'}${o.next ? `. Weer open ${openText(o)}` : ''}. Wat er dan open is, staat er nog niet bij.</span>`;
  if (!ok) return `${I.warn}<span>${ar.some(a => opening(a).s === 'dicht') ? 'De liften zijn dicht. Kijk of de piste nog open is.' : `Geen verse liftstatus${at ? `, de laatste is van ${when(at)}` : ''}. Kijk of alles open is.`}</span>`;
  return `${I.time}<span>Status nagekeken ${when(seen)}, stand ${when(Math.min(...zs.map(z => z.stand)))}. ${n ? `Onbekend: ${n > 2 ? n + ' stukken' : r.unknown.map(esc).join(' en ')}.` : 'Alles op deze route is open.'}</span>`;
}
const vagueText = () => `Je plek klopt nog niet precies, je kunt ${km(Math.round(S.vague / 50) * 50)} verderop zijn. Kies anders zelf een beginpunt.`;
function notes(r) {
  const o = [], g = goal(), way = !atStart(g), k = !resting(r) && tight(r, 0, way ? -travel(g) : 0);
  if (S.vague && !S.from) o.push(vagueText());
  if (r.harder.length) o.push(`Zwaarder dan je niveau: ${r.harder.map(h => `${esc(h.label)}, ${short(h.m)} ${colorOf(h.c)}`).join('; ')}.`);
  if (k) o.push(tightText(k, way));
  if (r.start?.walk > 40 && r.start.walk <= 150) o.push(`Je staat ${short(r.start.walk)} naast de piste. Ga eerst terug naar de piste.`);
  if (r.end?.walk > 40) o.push(`Het laatste stuk is ${short(r.end.walk)} hemelsbreed, niet over de piste.`);
  if (S.dest.k === 'run' && N.COLORS.indexOf(S.dest.c) > N.LEVELS[S.level].max) o.push(`${esc(S.dest.label)} zelf is ${colorOf(S.dest.c)}. De route stopt bovenaan.`);
  if (r.joins) o.push('Het begin van deze piste is niet te bereiken. De route komt er halverwege op.');
  const p = S.prop, where = p ? `Je ${S.pos ? 'bent niet bij een piste of lift' : 'plek is niet gevonden'}. ${S.pos ? 'Een goed begin is' : 'Een logisch begin is'} ${esc(p.label)} in ${esc(p.town)}${p.m ? `, ${short(p.m)} hemelsbreed` : ''}.` : way && S.pos && away(S.pos, g.c) > 150 ? `Het begin, ${esc(g.label)}, is ${short(away(S.pos, g.c))} hemelsbreed van je plek.` : '';
  return (where ? `<p class="nv-note rust">${I.flag}<span>${where}</span></p>` : '') + o.map(t => `<p class="nv-note">${I.warn}<span>${t}</span></p>`).join('');
}
const alts = l => l.map((a, i) => a.kind === 'nearest' && a.m < 60 && l.some(q => q.kind === 'harder') ? '' : a.kind === 'harder' ? alt(i, a.route.harder.length ? `Toch, met ${harderText(a.route)}` : `Toch naar ${bare(S.dest.label, S.dest.num)}`, `${a.route.harder.length ? '' : `De piste zelf is ${colorOf(S.dest.c)}. `}${dur(a.route.s)}, ${km(a.route.m)} skiën`)
  : a.kind === 'nearest' ? alt(i, `Tot ${a.label}station`, `Daarna nog ${short(a.m)} hemelsbreed`) : a.route ? alt(i, `Naar ${a.leave}`, 'Dalstation, daarna bus of te voet') : '').join('');
const alt = (i, n, t) => `<button class="btn choice" data-act="nav" data-do="alt" data-i="${i}"><span class="g">${esc(n)}<span class="small">${t}</span></span>${I.next}</button>`;
const harderText = r => { const by = {}; for (const h of r.harder) by[h.c] = (by[h.c] || 0) + h.m; return Object.entries(by).map(([c, m]) => `${short(m)} ${colorOf(c)}`).join(' en ') || 'een zwaardere piste'; };
function planHtml() {
  const d = S.dest, r = S.r, on = V.isOpen('plan'), head = `<div class="row kop nv-head">${V.grip('plan', on, `${badge(d)}<span class="g"><h2>${esc(bare(d.label, d.num))}</h2></span>${!on && r?.ok ? `<b class="nv-min">${dur(r.s)}</b>` : ''}`, false, 'g')}<button class="btn sq x" data-act="nav" data-do="close" aria-label="Sluiten">${I.x}</button></div>${on ? `<button class="nv-from" data-act="nav" data-do="from">Vanaf ${esc(S.from ? S.from.label : S.prop ? S.prop.label : 'mijn plek')}<u>Wijzig</u></button>` : ''}`;
  if (!on) return head;
  if (S.wait) return `${head}<p style="padding:14px 0 6px">Je plek zoeken...</p>`;
  const from = `<button class="btn big" style="margin-top:12px" data-act="nav" data-do="from">Kies een beginpunt</button>`;
  if (!r) return `${head}<p style="padding:14px 0 0">Je plek is niet gevonden. Kies waar je begint.</p>${from}`;
  if (!r.ok) return `${head}<div class="nv-body">${seg()}<p class="nv-why">${esc(r.text)}</p>${r.alternatives.filter(a => a.kind === 'transfer').map(a => `<p style="margin-bottom:12px">${esc(a.text)}</p>`).join('')}${alts(r.alternatives)}${r.reason === 'off_piste' && !S.from ? from : ''}</div>`;
  const way = !atStart(goal()), o = resting(r), wait = o?.next && o.next - Date.now() > 3 * 3600e3, morning = wait && !sameDay(o.next, Date.now());
  // de liften gaan pas over uren open: dan is bewaren handiger dan de hele nacht wachten
  const go = `<button class="btn big ${wait && way ? '' : 'pri'} nv-start" data-act="nav" data-do="start">${ARROW.rechtdoor}Start${wait && way ? ' nu' : ''}</button>`, foot = wait ? `<div class="nv-two"><button class="btn big ${way ? 'pri' : ''}" data-act="nav" data-do="later">Bewaar voor ${morning ? 'morgen' : 'straks'}</button>${go}</div>` : go;
  if (!r.steps.length) return way ? `${head}<div class="nv-body">${notes(r)}<p class="nv-note soft">${I.info}<span>${esc(bare(d.label, d.num))} is zelf het begin. Firn wijst de richting tot je er bent.</span></p></div>${foot}` : `${head}<p style="padding:14px 0 6px">Je bent er al.</p>`;
  const h = r.hardest;
  return `${head}<div class="nv-body">${seg()}
    <div class="nums c3 nv-nums">${[[dur(r.s), o ? 'onderweg' : way ? fromText(r) : 'aankomst ' + hm(Date.now() + r.s * 1000)], [km(r.m), 'skiën'], [r.lifts, r.lifts === 1 ? 'lift' : 'liften']].map(([v, l]) => `<div class="num"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    ${h ? `<div class="nv-hard"><span class="shield ${h.c}">${esc(two(h.num)) || I.peak}</span><span>Zwaarste stuk: ${colorOf(h.c)}, ${short(h.m)}, tot ${num(h.steep)} %</span></div>` : ''}
    ${notes(r)}<p class="nv-note soft">${statusLine(r)}</p>
    <div class="list">${r.steps.map(stepRow).join('')}</div>
    <div style="margin-top:16px">${seg2()}</div><p class="small" style="margin-top:12px">Borden en afsluitingen op de piste gaan altijd voor.</p></div>
    ${foot}`;
}

// ---------- onderweg ----------
const A = d => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="6.500" stroke-linecap="butt" stroke-linejoin="miter" aria-hidden="true">${d}</svg>`;
const ARROW = { rechtdoor: A('<path d="M24 45V9 M9 23L24 8l15 15"/>'), rechts: A('<path d="M11 45V21h27 M26 7l14 14-14 14"/>'), links: A('<path d="M37 45V21H10 M22 7L8 21l14 14"/>'), omkeren: A('<path d="M37 45V12H14v26 M3 26l11 12 11-12"/>') };
const TURN = { rechtdoor: 'Rechtdoor naar', rechts: 'Rechts naar', links: 'Links naar', omkeren: 'Omkeren naar' };
/** Waar je heen ging, voor als Android de app sluit. at = laatste teken van leven. */
const trip = () => { S.kept = Date.now(); store.set('nav', { dest: S.dest, at: S.kept, way: !!S.way, from: S.way ? S.base : null, over: S.over, tight: S.tightSaid, shut: S.shutSaid }); };
/** o: de bewaarde rit bij vanzelf verdergaan. Dan niet alles opnieuw voorlezen. */
function start(o) {
  if (!S.r?.ok) return;
  const to = goal(), way = atStart(to) ? null : entry(to), g = feed(true, way);
  S.asked = g.reason === 'permission';
  if (g.ok === false) { feed(false); if (g.reason === 'gps_off') native.openSettings('location'); return toast({ permission: 'Geef Firn eerst toestemming voor je plek, en tik dan weer op Start.', gps_off: 'Zet eerst de locatie van je telefoon aan.', storage: 'De opslag van je telefoon is vol.' }[g.reason] || 'Navigeren kan nu niet starten. Kijk bij Opnemen wat er mist.'); }
  const base = S.from || S.prop && { to: S.prop.to, label: S.prop.label };
  fast = 0; bm = null;
  Object.assign(S, { base, way, busSaid: null, back: null, saved: null, k: null, from: null, prop: null, t: null, end: false, stuck: null, free: false, seen: way ? 0 : Date.now(), tried: 0, sig: sigOf(S.r), shutSaid: o?.shut || '', tightSaid: o?.tight || null, tightAt: 0, note: null, hush: !!o });
  trip();
  mode('go');
  paint();
  tell();
  if (S.pos || way) camera(true);
  if (way && !o) { say(`Navigatie staat klaar. Begin bij ${way.say}.`); buzz('kort'); }
}
// ---------- aanloop: nog niet bij het begin ----------
/** Het begin van de route: { c plek, label, say, s eerste stap }. Zonder stappen is het doel zelf het begin (een dalstation). */
function goal() {
  const l = S.r.steps, s = l[0]?.type === 'walk' ? l[1] || l[0] : l[0], base = S.from || S.prop || S.base, up = s?.type === 'lift' && s.dir === 'down' ? ' bergstation' : '';
  if (!l.length) return { c: N.spot(S.dest.to.lift && !S.dest.to.at ? { ...S.dest.to, at: 'bottom' } /* het dalstation, niet het bergstation */ : S.dest.to), label: bare(S.dest.label, S.dest.num), say: S.dest.k === 'lift' ? N.atText({ type: 'lift', label: S.dest.label }) : S.dest.label, s: null };
  return s.type === 'walk' ? { c: s.coords[0], label: base?.label || 'de piste', say: base?.label || 'de piste', s } : { c: l[0].coords[0], label: nameFull(s) + up, say: N.atText(s) + up, s };
}
const nameFull = s => (s.type === 'run' && s.num ? `Piste ${two(s.num)}` : nameOf(s));
/** Sta je al bij het begin, of hang je in de lift, dan begint de route meteen. */
const atStart = g => !!S.pos && !S.vague && (!S.from && !S.prop && !Array.isArray(begin(S.pos)) || away(S.pos, g.c) <= 60);
/** Zo lang (s) duurt de reis erheen minstens: hemelsbreed met 90 km/u. De echte reistijd kennen we niet. */
const travel = g => (S.pos ? away(S.pos, g.c) / 25 : 0);
const fromText = r => `vanaf ${r.steps[0]?.type === 'lift' ? 'de lift' : 'het begin'}`;
function entry(g) {
  const a = area(), o = a && opening(a), now = Date.now(); W.load();
  const long = o && (o.s === 'dicht' || o.next && o.next - now > 3 * 3600e3), until = long ? now + 3 * 3600e3 : o?.tot > now ? o.tot : now + 8 * 3600e3; // daarna heeft wachten geen zin meer
  return { ...g, until, look: W.watch([g.c, ...S.r.steps.slice(1).filter(s => s.type === 'lift').map(s => s.coords[0])]), d: S.pos && !S.vague ? away(S.pos, g.c) : null, shown: null };
}
const area = () => D.byId[S.r.steps.find(s => s.type === 'lift')?.id || S.dest.to.lift]?.properties.a;
/** Te laat, of met de hand: de route staat de volgende keer dat de liften draaien klaar. */
function later(text) {
  const a = area(), next = a && opening(a).next || new Date(Date.now() + 864e5).setHours(7, 0, 0, 0), o = { dest: S.dest, from: S.mode === 'go' ? S.base : S.from, over: S.over, at: Date.now(), next };
  close(); store.set('nav', o);
  toast(`${text}Bewaard. ${sameDay(next, Date.now()) ? 'Straks' : 'Morgen'} staat je route klaar.`);
}
const over = () => later('Je bent niet bij het begin gekomen. ');
function wayFix(f) {
  const w = S.way, now = Date.now();
  if (now > w.until) return over();
  if ((f.acc || 0) <= 150) { const first = w.d == null; w.d = away(S.pos, w.c); S.vague = 0; if (first) camera(true); }
  const v = w.look(f);
  if (v && depart(f, v)) return;
  if (now - (S.tightAt || 0) > 60e3) {
    S.tightAt = now;
    const k = S.k = resting(S.r) ? null : tight(S.r, 0, -travel(w)), key = k && k.s.id + k.late;
    if (k && S.tightSaid !== key) { S.tightSaid = key; say('Let op. ' + tightText(k, true)); }
  }
  if (!document.hidden) M.navWay(map, S.pos, w.c);
  draw(); camera();
}
/** Van aanloop naar de route: bij het begin, ergens halverwege, of met een nieuwe route vanaf de piste of lift waar je nu op zit. */
function depart(f, v) {
  let pre = '';
  if (!S.r.steps.length) {
    if (v !== 'begin') return false;
    S.way = null; S.end = true; V.clean(false); store.del('nav'); say('Je bent er.'); buzz('er'); setTimeout(() => S.end && feed(false), 6000); paint(); draw(); return true;
  }
  if (v !== 'begin' && N.track({ ...S.r }, f).offBy > 50) {
    if (now(f) - S.tried < 10e3) return false;
    S.tried = now(f);
    const r = calcHere(v === 'lift'); if (!r.ok || !r.steps.length) return false; // geen route vanaf hier: het begin blijft het begin
    S.r = r; S.sig = sigOf(r); pre = 'Nieuwe route. ';
  }
  const back = v === 'begin' ? S.way : null, g = feed(true); // nu begint ook de opname
  Object.assign(S, { way: null, back, t: null, hush: false, tried: 0, free: false, tightAt: 0, note: g.ok === false ? { text: 'De opname start niet', at: Date.now() + 60e3 } : pre ? { text: 'Nieuwe route', at: Date.now() } : null });
  trip(); paint(); camera(true);
  fix(f, pre);
  return true;
}
const now = f => f.t ?? Date.now();
/** Toch weer weg bij het begin (een stoplicht naast het dalstation, eerst nog koffie): geen 'van de route af', gewoon weer aanlopen. */
function reenter(f) {
  const g = goal(); if (away(S.pos, g.c) <= 250) { S.t.say = null; draw(); return; }
  Object.assign(S, { way: entry(g), back: null, t: null, stuck: null }); feed(true, S.way); trip(); paint(); camera(true); wayFix(f);
}
const sigOf = r => r.steps.map(s => s.id || s.type).join();
/** Eén meting. Mag nooit van een timer of van tekenen afhangen: met het scherm uit komt alleen dit door. */
export function fix(f, pre = '') { step(f, pre); tell(); }
function step(f, pre) {
  if (S.mode !== 'go' || S.end || f?.lat == null) return;
  S.pos = [f.lon, f.lat]; S.f = f; S.seen = Date.now();
  if (!document.hidden) { K.setMe(f.lon, f.lat, false, f.acc || 0); C.gps(f); }
  if (Date.now() - S.kept > 30e3) trip();
  if ((f.speed || 0) > 6) fast = Date.now();
  if (S.way) return wayFix(f);
  const was = S.t?.step;
  let t = S.t = N.track(S.r, f);
  if (S.back) { if (t.off) return reenter(f); if (t.step || S.r.steps[0].m - t.toNext > 150) S.back = null; }
  if (S.hush && t.cue) { S.hush = false; if (t.cue === 'start') t.say = null; } // die zin hoorde je al
  if (S.stuck && !t.off && !t.weak) S.stuck = null; // zelf weer op de route
  if (t.weak) return draw();
  const shut = S.r.steps.slice(t.step + 1).find(s => s.ids.length && s.ids.some(i => D.byId[i]?.properties.st === 'shut'));
  if (t.off || S.stuck || shut && S.shutSaid !== shut.label) {
    const why = shut && !t.off ? `${shut.label} is dicht. ` : '', at = f.t ?? Date.now();
    if (at - S.tried >= 6000 || why) {
      S.tried = at;
      const r = calcHere();
      if (r.ok) {
        const sig = sigOf(r), same = sig === S.sig;
        Object.assign(S, { r, sig, stuck: null, note: same ? null : { text: why || 'Nieuwe route', at: Date.now() } });
        t = S.t = N.track(r, f);
        if (same) t.say = null; else { pre = why + 'Nieuwe route. '; buzz('af'); }
        paint();
      } else if (why) { S.shutSaid = shut.label; say(`Let op. ${why}${r.text}`); buzz('af'); S.note = { text: why, at: Date.now() + 60e3 }; } else {
        const text = r.reason === 'off_piste' ? 'Je bent naast de piste. Ga terug naar de piste.' : r.text;
        if (!S.stuck) { say(`Je bent van de route af. ${text}`); buzz('af'); }
        S.stuck = { text, alts: r.alternatives };
        t.say = null;
      }
    } else if (t.off) t.say = null;
  }
  if (t.arrived && !S.stuck) { S.end = true; V.clean(false); store.del('nav'); setTimeout(() => S.end && feed(false), 6000); } // de laatste zin eerst laten uitspreken
  if (t.say) {
    say(pre + t.say);
    if (!pre) buzz(t.cue === 'end' ? 'er' : t.cue === 'start' ? 'kort' : t.next?.type === 'run' ? t.turn : 'kort');
  }
  const now = Date.now();
  if (!S.end && !S.stuck && now - (S.tightAt || 0) > 60e3) { // één keer zeggen dat het krap wordt, en nog één keer als het te laat is
    S.tightAt = now;
    const k = tight(S.r, t.step, S.r.steps[t.step].s - stepLeft(t)), key = k && k.s.id + k.late;
    S.k = k;
    if (k && S.tightSaid !== key) { S.tightSaid = key; if (!t.say) say('Let op. ' + tightText(k)); else S.tightSaid = null; }
  }
  const bus = !S.end && !S.stuck && ride();
  if (bus?.warn && S.busSaid !== bus.warn && !t.say) { S.busSaid = bus.warn; say('Let op. ' + bus.say); }
  if (was != null && was !== t.step) paint();
  draw(); camera();
}
const stepLeft = t => t.now.s * Math.min(1, t.toNext / Math.max(1, t.now.m));
/** De kaart loopt mee, met de rijrichting omhoog en jij onderin. Stilstaan = niet tekenen. */
function camera(jump) {
  if (S.way) return wayCamera(jump);
  if (S.mode !== 'go' || S.free || document.hidden || !S.pos || !box?.isConnected) return;
  const H = innerHeight, a = $('.nv-top', box)?.getBoundingClientRect().bottom || 0, b = $('.nv-bot', box)?.getBoundingClientRect().top || H, off = [0, a + (b - a) * (S.end ? .5 : .66) - H / 2];
  const q = map.project(S.pos), d = Math.hypot(q.x - innerWidth / 2, q.y - H / 2 - off[1]), g = map.getBearing(), w = S.t && !S.t.off && !S.end ? S.t.heading : g, turn = Math.abs((w - g + 540) % 360 - 180);
  if (!jump && d < 4 && turn < 12) return;
  const soft = matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.easeTo({ center: S.pos, offset: off, bearing: turn >= 12 || jump ? w : g, zoom: jump ? 14.9 : map.getZoom(), duration: soft ? 0 : jump ? 700 : Math.min(900, 80 + d * 8 + turn * 6), easing: x => x });
}
/** Aanloop: jij en het begin samen in beeld, noorden boven. Ben je buiten de kaart, dan alleen het begin. */
function wayCamera(jump) {
  if (S.mode !== 'go' || S.free || document.hidden || !box?.isConnected) return;
  const w = S.way, H = innerHeight, high = $('.nv-top', box)?.getBoundingClientRect().bottom || 0, low = Math.max(120, H - ($('.nv-low', box)?.getBoundingClientRect().top || H) + 24), top = Math.max(90, high + (H - high - low > 200 ? 80 : 34)), b = M.BOUNDS, inside = S.pos && S.pos[0] > b[0][0] && S.pos[0] < b[1][0] && S.pos[1] > b[0][1] && S.pos[1] < b[1][1];
  const q = inside && map.project(S.pos), seen = !inside || q.x > 20 && q.x < innerWidth - 20 && q.y > Math.max(70, high + 14) && q.y < H - low + 10;
  if (!jump && seen && w.shown != null && w.d > w.shown * .6 && w.d < w.shown * 1.6) return;
  w.shown = w.d ?? 0;
  const box2 = new M.ML.LngLatBounds(w.c, w.c); if (inside) box2.extend(S.pos);
  map.fitBounds(box2, { padding: { top, bottom: low, left: 50, right: 50 }, maxZoom: inside ? 16 : 13.5, bearing: 0, pitch: 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 });
}
/** Zo dicht bij een afslag (meters) is de smalle balk er altijd. */
const NEAR = 200;
const inLift = s => Math.max(1, Math.round(s.toNext / (s.now.m / Math.max(30, s.now.s - (s.now.wait || 0))) / 60));
const dist = m => (m >= 995 ? [num(m / 1000, m < 2e4 ? 1 : 0), 'km'] : [num(m >= 300 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10), 'm']);
/** Twee pijlen, en je ziet welke het is. 'Vanaf jou': boven is waar je kijkt of heen rijdt, alleen als dat betrouwbaar bekend is. 'Op de kaart': klopt met de kaart, de N is het noorden. */
const fromMe = () => { const w = C.get(); return !!w.k && w.sure; };
let mine = false;
function aim() { if (S.mode !== 'go' || !S.way || !S.pos) return; if (fromMe() !== mine) draw(); else if (mine) spin(); }
/** Draait alleen de pijl; de rest van de balk blijft staan. */
function spin() { const g = mine && $('.nv-ico [data-wijs]', box); if (g) g.setAttribute('transform', `rotate(${Math.round(Math.atan2((S.way.c[0] - S.pos[0]) * 75700, (S.way.c[1] - S.pos[1]) * 111195) * 180 / Math.PI - C.get().h)} 24 24)`); }
const wayArrow = (c, big) => { mine = fromMe(); const what = `<small>${mine ? (big ? 'Vanaf jou' : 'Jij') : big ? 'Op de kaart' : 'Kaart'}</small>`; if (mine) return `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" aria-hidden="true"><g data-wijs stroke-width="6"><path d="M24 42V9 M11.500 21.500L24 8 36.500 21.500"/></g></svg>${what}`; const deg = Math.round((Math.atan2((c[0] - S.pos[0]) * 75700, (c[1] - S.pos[1]) * 111195) * 180 / Math.PI - map.getBearing()) / 5) * 5, n = Math.round(-map.getBearing() / 5) * 5; return `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" aria-hidden="true"><g transform="rotate(${n} 24 24)"><text x="24" y="8" font-family="var(--head)" font-size="8.500" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">N</text></g><g transform="rotate(${deg} 24 24)" stroke-width="5.500"><path d="M24 38V14 M14.500 23L24 12.500 33.500 23"/></g></svg>${what}`; };
const row = (n, s) => (s ? `<div class="nv-now"><span>${n}</span>${stepBadge(s)}<b>${esc(nameOf(s))}</b></div>` : '');
/** Kaartapp met alleen het begin erin; je eigen plek geven we niet mee, die weet die app zelf. */
const mapLink = c => `https://www.google.com/maps/dir/?api=1&destination=${c[1].toFixed(5)},${c[0].toFixed(5)}`;
const barHtml = () => { const b = (d, icon, n, on) => `<button data-act="nav" data-do="${d}"${on == null ? '' : ` aria-pressed="${on}"`}>${icon}<span>${n}</span></button>`; return `<div class="nv-bar">${b('say', sound.say ? SPK : SPKX, sound.say ? 'Stem aan' : 'Stem uit', sound.say)}${b('buzz', sound.buzz ? BUZ : BUZX, sound.buzz ? 'Trillen aan' : 'Trillen uit', sound.buzz)}${S.r.steps.length ? b('steps', LIST, 'Stappen') : ''}<button data-kaal="1" aria-label="Schone kaart, verberg alle knoppen">${V.HIDE}<span>Schoon</span></button>${b('ask', I.x, 'Stop')}</div>`; };
function wayHtml() {
  const { way: w, r } = S, clean = V.isClean(), big = !clean && V.isOpen('nav'), low = V.isOpen('nav-balk'), ago = S.seen ? Date.now() - S.seen : null, known = w.d != null && S.pos, [v, u] = known ? dist(w.d) : ['Gps', 'zoeken'];
  const o = resting(r), shield = w.s ? stepBadge(w.s) : badge(S.dest), far = !known || w.d > 500;
  const tag = S.note && Date.now() - S.note.at < 8000 ? `<span class="tag">${I.again}${esc(S.note.text)}</span>` : mute && sound.say ? `<button class="tag warn nv-voice" data-act="nav" data-do="voice">${I.warn}Geen Nederlandse stem, tik om te regelen</button>` : ago > 7 * 60e3 ? `<span class="tag warn">${I.warn}Geen gps sinds ${hm(S.seen)}</span>` : known && ago > 60e3 ? `<span class="tag">${I.time}Plek van ${hm(S.seen)}</span>`
    : o ? `<span class="tag warn">${I.time}Liften dicht${o.next ? `, open ${openText(o)}` : ''}</span>` : S.k ? `<span class="tag warn">${I.time}${S.k.late ? 'Liften dicht om ' : 'Krap, dicht om '}${hm(S.k.end)}</span>` : '';
  return `<div class="nv-top ${big ? '' : 'mini'} ${!known || w.d < NEAR ? 'nu' : ''}" data-klap="nav" data-veeg role="button" tabindex="0" aria-expanded="${big}" aria-label="Aanwijzing groter of kleiner" aria-live="off">
      <div class="nv-main"><span class="nv-ico soort">${known ? wayArrow(w.c, big) : I.loc}</span><div class="nv-d ${known ? '' : 'zoek'}"><b>${v}</b><i>${u}</i></div>${big ? '' : `<div class="nv-mini"><b>${soft(w.label)}</b></div>`}${clean ? '' : V.arrow(big, true)}</div>
      ${big ? `<div class="nv-to"><span>Naar het begin${known ? ', hemelsbreed' : ''}</span><div>${shield}<b class="${w.label.length > 34 ? 'long' : ''}">${soft(w.label)}</b></div></div>${rideRow(ride())}${far ? `<a class="btn big nv-maps" href="${mapLink(w.c)}" target="_blank" rel="noopener noreferrer">${I.map}Route erheen</a>` : ''}${row('Eerst', r.steps[0])}${row('Daarna', r.steps[1])}` : ''}
    </div>
    <div class="nv-low"><div class="nv-mid"><div class="nv-tags">${tag}</div><div class="nv-rt">${S.free ? `<button class="btn nv-re" data-act="nav" data-do="follow">${I.loc}Terug</button>` : ''}<span class="osm">${V.source(map)}</span></div></div>
    <div class="nv-bot" data-veeg>${V.grip('nav-balk', low, r.steps.length ? `<b>${dur(Math.max(60, r.s))}</b><b><small>${fromText(r)}</small></b><b>${km(r.m)}</b>` : '<b><small>Firn wijst de richting</small></b>', false, 'nv-left')}${low ? barHtml() : ''}</div></div>`;
}
function goHtml() {
  if (S.way) return wayHtml();
  const { t, r, dest } = S, quietGps = !S.end && Date.now() - S.seen > 15e3, clean = V.isClean(), big = !clean && (S.end || V.isOpen('nav')), low = V.isOpen('nav-balk');
  let ico, v, u, lead, shield = '', name, after = '';
  if (S.end) { ico = I.flag; v = 'Je bent er'; u = ''; lead = ''; shield = badge(dest); name = bare(dest.label, dest.num); }
  else if (!t) { const s = r.steps[0]; ico = s.type === 'lift' ? liftIcon(s.t) : ARROW.rechtdoor; v = 'Gps'; u = 'zoeken'; lead = 'Begin met'; shield = stepBadge(s); name = nameOf(s); }
  else if (S.stuck) { ico = I.warn; [v, u] = dist(t.offBy); lead = 'Van de route af'; name = S.stuck.text; }
  else {
    const n = t.next, then = r.steps[t.step + 2], lift = t.now.type === 'lift';
    [v, u] = lift ? [inLift(t), 'min'] : dist(t.toNext);
    if (n) { ico = n.type === 'lift' ? liftIcon(n.t) : ARROW[t.turn] || ARROW.rechtdoor; lead = n.type === 'lift' ? `Neem de lift${n.dir === 'down' ? ' omlaag' : ''}` : n.type === 'walk' ? 'Loop een stukje' : TURN[t.turn] || 'Naar'; if (lift) lead = `Na de lift ${lead.charAt(0).toLowerCase()}${lead.slice(1)}`; shield = stepBadge(n); name = n.type === 'walk' ? short(n.m) : nameOf(n); } else { ico = I.flag; lead = 'Bestemming'; shield = badge(dest); name = bare(dest.label, dest.num); }
    after = `<div class="nv-now"><span>Nu</span>${stepBadge(t.now)}<b>${esc(nameOf(t.now))}</b></div>${then ? `<div class="nv-now"><span>Daarna</span>${stepBadge(then)}<b>${esc(nameOf(then))}</b></div>` : ''}`;
  }
  const tag = quietGps ? `<span class="tag warn">${I.warn}Geen gps</span>` : t?.weak ? `<span class="tag warn">${I.warn}Gps onnauwkeurig</span>` : S.note && Date.now() - S.note.at < 8000 ? `<span class="tag">${I.again}${esc(S.note.text.replace(/\. $/, ''))}</span>` : mute && sound.say && !S.end ? `<button class="tag warn nv-voice" data-act="nav" data-do="voice">${I.warn}Geen Nederlandse stem, tik om te regelen</button>` : S.k && !S.end ? `<span class="tag warn">${I.time}${S.k.late ? 'Liften dicht om ' : 'Krap, dicht om '}${hm(S.k.end)}</span>` : !S.end && ride()?.warn ? `<span class="tag warn">${I.bus}${esc(ride().warn)}</span>` : '';
  const left = t ? t.leftS : r.s, m = r.steps.slice(t ? t.step : 0).reduce((a, s, i) => a + (s.type !== 'run' ? 0 : t && !i ? t.toNext : s.m), 0);
  // op de schone kaart komt de smalle balk vanzelf terug als je hem nodig hebt
  const soon = !t || S.stuck || S.end || quietGps || (t.now.type === 'lift' ? inLift(t) <= 1 : t.toNext < NEAR);
  return `<div class="nv-top ${big ? '' : 'mini'} ${S.end ? 'end' : ''} ${soon ? 'nu' : ''}" ${S.end ? '' : `data-klap="nav" ${S.stuck ? '' : 'data-veeg'} role="button" tabindex="0" aria-expanded="${big}" aria-label="Aanwijzing groter of kleiner"`} aria-live="off">
      <div class="nv-main"><span class="nv-ico">${ico}</span><div class="nv-d ${S.end ? 'txt' : t ? '' : 'zoek'}"><b>${v}</b><i>${u}</i></div>${big ? '' : `<div class="nv-mini">${t?.next?.type === 'lift' ? '' : shield}<b>${soft(name)}</b></div>`}${S.end || clean ? '' : V.arrow(big, true)}</div>
      ${big ? `<div class="nv-to">${lead ? `<span>${lead}</span>` : ''}<div>${shield}<b class="${name.length > 34 ? 'long' : ''}">${soft(name)}</b></div></div>${after}${S.end ? rideRow(ride()) : ''}` : ''}
      ${S.stuck && !S.end ? alts(S.stuck.alts) : ''}
    </div>
    <div class="nv-low"><div class="nv-mid"><div class="nv-tags">${tag}</div><div class="nv-rt">${S.free ? `<button class="btn nv-re" data-act="nav" data-do="follow">${I.loc}Naar mij</button>` : ''}<span class="osm">${V.source(map)}</span></div></div>
    <div class="nv-bot" ${S.end ? '' : 'data-veeg'}>${S.end ? `<div class="nv-fin"><button class="btn big pri" data-act="nav" data-do="close">${I.check}Klaar</button><button class="btn big" data-act="nav" data-do="more">Verder naar...</button></div>`
      : `${V.grip('nav-balk', low, `<b>${dur(Math.max(60, left))}</b><b>${km(m)}</b><b><small>aankomst</small> ${hm(Date.now() + left * 1000)}</b>`, false, 'nv-left')}${!low ? '' : `
      ${barHtml()}`}`}</div></div>`;
}
const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const DAL = P('<path d="M12 3v13 M6 10.500l6 6 6-6 M4 21h16"/>'), SPK = P('<path d="M3 9h4l5-5v16l-5-5H3z M16 8.500c2 2 2 5 0 7 M19 5.500c3.500 3.500 3.500 9.500 0 13"/>'), SPKX = P('<path d="M3 9h4l5-5v16l-5-5H3z M16 9l6 6 M22 9l-6 6"/>'), BUZ = P('<path d="M8 4h8v16H8z M4 8v8 M20 8v8 M1 10v4 M23 10v4"/>'), BUZX = P('<path d="M8 4h8v16H8z M3 21L21 3"/>'), LIST = P('<path d="M9 6h12 M9 12h12 M9 18h12 M3.500 6h.1 M3.500 12h.1 M3.500 18h.1"/>');
export function draw() {
  C.want('begin', S.mode === 'go' && !!S.way && !!S.pos && !!box?.isConnected, S.pos);
  if (!S.mode || !box?.isConnected || document.hidden || press && Date.now() - press < 1500) return;
  if (S.mode === 'go') { put(box, goHtml()); if (S.way) spin(); return; }
  const at = $('.nv-body', box)?.scrollTop || 0;
  if (put(box, `<div class="nv-plan ${V.isOpen('plan') ? '' : 'dicht'}"><span class="osm">${V.source(map)}</span>${planHtml()}</div>`) && at) $('.nv-body', box)?.scrollTo(0, at);
}
/** Status is ververst: een voorbeeld klopt dan misschien niet meer. */
export function statusChanged() {
  if (S.mode === 'plan' && !S.wait && S.r) {
    if (S.prop) S.r = propose() || S.r; else { const from = S.from ? S.from.to : S.pos && begin(S.pos); if (!from) return; S.r = calc(from); }
    paint(); draw();
  } else if (S.way) { // in de aanloop alleen iets doen als er op de route iets dicht gaat
    const shut = S.r.steps.find(s => s.ids.some(i => D.byId[i]?.properties.st === 'shut')); if (!shut || S.shutSaid === shut.label) return;
    S.shutSaid = shut.label;
    const q = N.starts({ ...opts(null), to: S.dest.to, at: S.pos })[0];
    if (q?.route.ok) { S.r = q.route; S.sig = sigOf(S.r); S.base = { to: { lift: q.lift, at: 'bottom' }, label: q.label }; S.way = entry(goal()); feed(true, S.way); trip(); say(`${shut.label} is dicht. Nieuwe route. Begin bij ${S.way.say}.`); buzz('kort'); } else say(`Let op. ${shut.label} is dicht.`);
    S.note = { text: `${shut.label} is dicht`, at: Date.now() + 60e3 }; paint(); draw(); camera(true); tell();
  }
}

// ---------- snelknoppen ----------
let bases = [], based = null;
/** Lijst met dalstations: om te beginnen, of om heen te gaan. */
function pickBase(title, text, l, cb, more = '') {
  bases = l; based = cb;
  modal(`<div class="head"><h1>${title}</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>${text ? `<p style="margin-bottom:14px">${text}</p>` : ''}
    ${l.map((v, i) => `<button class="btn choice" data-act="nav" data-do="pick" data-i="${i}"><span class="g">${esc(v.town)}<span class="small">${esc(v.label)}${v.shut ? ', nu dicht' : ''}${v.route?.ok ? `, route ${dur(v.route.s)}` : ''}</span></span>${v.m == null ? I.next : `<b>${short(v.m)}</b>`}</button>`).join('')}${more}`);
}
const baseFrom = v => ({ to: { lift: v.lift, at: 'bottom' }, label: v.label });
const NOT_THERE = p => (p ? 'Je bent niet bij een piste of lift.' : 'Je plek is niet gevonden.');
async function near(k, base) { // hemelsbreed de dichtste zes, en daarvan de snelste over de piste
  let p = S.pos = await locate();
  if (!base && (!p || !N.canStart(begin(p)))) return pickBase('Waar begin je?', `${NOT_THERE(p)} Kies een dalstation, dan zoekt Firn vanaf daar.`, N.stations(p, setOf('shut')), v => near(k, v));
  S.from = base ? baseFrom(base) : null; if (base) p = [base.lon, base.lat];
  const l = D.poi.filter(f => f.properties.k === k).map(f => [Math.hypot((f.geometry.coordinates[0] - p[0]) * 75700, (f.geometry.coordinates[1] - p[1]) * 111195), f]).sort((a, b) => a[0] - b[0]).slice(0, 6), o = opts(base ? S.from.to : begin(p));
  let best = null;
  for (const [, f] of l) { const r = N.route({ ...o, to: { poi: f } }); if (r.ok && (!best || r.s < best.r.s)) best = { r, f }; }
  if (!best) return toast(k === 'wc' ? 'Geen wc te bereiken op dit niveau.' : 'Geen hut te bereiken op dit niveau.');
  to(destOf({ k, label: best.f.properties.n || (k === 'wc' ? 'Wc' : 'Hut'), at: best.f.geometry.coordinates }), best.r);
}
let valley = [];
async function dal() {
  const p = S.pos = await locate();
  S.from = null;
  if (!p || !N.canStart(begin(p))) return pickBase('Naar het dal', `${NOT_THERE(p)} Kies een dalstation, dan wijst Firn de richting.`, N.stations(p, setOf('shut')), v => { S.from = baseFrom(v); to({ to: S.from.to, label: v.label, k: 'lift', t: D.byId[v.lift].properties.t, sub: v.town }); });
  valley = N.valley(opts(begin(p)));
  modal(`<div class="head"><h1>Naar het dal</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>${valley.length ? '' : '<p>Vanaf hier is geen dalstation te bereiken op dit niveau. Kies een hoger niveau, of kijk op de borden.</p>'}
    ${valley.map((v, i) => `<button class="btn choice ${i ? '' : 'pri'}" data-act="nav" data-do="base" data-i="${i}"><span class="g">${esc(v.town)}<span class="small">${esc(v.label)}, ${num(v.z)} m${v.route.hardest ? `, tot ${colorOf(v.route.hardest.c)}` : ''}</span></span><b>${dur(v.route.s)}</b></button>`).join('')}${(valley.shut || []).map(v => `<p class="nv-note soft">${I.x}<span>${esc(v.town)}: nu niet te bereiken. ${esc(v.text)}</span></p>`).join('')}`);
}
/** Beginpunt van vandaag: het eerste liftstation waar je opname langskwam. */
function first() {
  let P = [];
  const a = R.A?.points;
  if (a?.n) for (let i = 0; i < a.n; i += 20) P.push([a.lon[i], a.lat[i]]);
  else P = native.readTrack(R.id, 0).split('\n').filter((l, i) => l && i % 20 === 0).map(l => l.split(',')).map(q => [+q[2], +q[1]]);
  for (const p of P) { const b = N.baseNear(...p, 250); if (b) return b; }
  return P[0] && N.baseNear(...P[0]);
}
function begunAt() {
  const b = R.id && first();
  if (!b) return toast('Je beginpunt van vandaag is niet bekend.');
  to({ to: { lift: b.lift, at: 'bottom' }, label: 'Mijn beginpunt', k: 'flag', sub: b.label });
}

// ---------- knoppen ----------
const keep = () => store.set('nav-pref', { level: S.level, prefer: S.prefer }), keepSound = () => store.set('nav-geluid', { say: sound.say, buzz: sound.buzz });
const ACT = {
  open: choose, close, stop() { closeModal(); close(); }, ask, start: () => start(), more() { close(); choose(); },
  here: b => { S.pos = null; S.from = null; to(destOf(b.dataset.id ? { id: b.dataset.id } : K.spotNow())); },
  level(b) { S.level = b.dataset.v; keep(); again(); }, prefer(b) { S.prefer = b.dataset.v; keep(); again(); },
  search: () => K.openSearch(e => { S.pos = null; S.from = null; to(destOf(e)); }, 'Waarheen?'),
  from() { S.prop ? pickBase('Waar begin je?', '', S.begins, v => { S.from = baseFrom(v); to(S.dest); }, `<button class="btn choice" data-act="nav" data-do="from2"><span class="g">Andere plek<span class="small">Piste, lift, hut of dorp</span></span>${I.search}</button>`) : ACT.from2(); },
  // een lift als beginpunt = het onderstation: daar stap je in
  from2: () => K.openSearch(e => { const d = e && destOf(e); S.from = d ? { to: d.to.lift ? { ...d.to, at: 'bottom' } : d.to, label: e.label } : null; S.pos = null; to(S.dest); }, 'Vanaf waar?', S.from || S.prop),
  pick(b) { closeModal(); based(bases[+b.dataset.i]); }, later: () => later(''), saved: () => { const o = store.get('nav'); closeModal(); if (o) resume(o); },
  hut: () => near('food'), wc: () => near('wc'), dal, begin: begunAt,
  base(b) { const v = valley[+b.dataset.i]; to({ to: { lift: v.lift, at: 'bottom' }, label: v.town, k: 'place', sub: v.label }, v.route); },
  alt(b) {
    const a = (S.stuck ? S.stuck.alts : S.r.alternatives)[+b.dataset.i];
    if (a.kind === 'harder') S.over = true; else S.dest = { to: a.to, label: a.kind === 'nearest' ? a.label + 'station' : a.leave, k: 'lift', sub: '' };
    if (S.mode === 'go') { Object.assign(S, { r: a.route, sig: sigOf(a.route), stuck: null, t: null }); paint(); if (S.f) fix(S.f); else draw(); } else plan(a.route);
  },
  voice() { mute = false; native.openSettings('voice'); },
  look(b) { fitRoute([S.r.steps[+b.dataset.i]]); },
  follow() { S.free = false; draw(); camera(true); },
  say() { sound.say = !sound.say; keepSound(); draw(); tell(); if (sound.say) say('Stem aan.'); }, buzz() { sound.buzz = !sound.buzz; keepSound(); draw(); buzz('kort'); },
  steps() {
    const at = S.t?.step || 0;
    modal(`<div class="head"><h1>Stappen</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div><div class="list nv-steps">${S.r.steps.slice(at).map(stepRow).join('')}</div>
      <p class="small" style="margin-top:14px">Trillen: links één keer lang, rechts twee keer kort, lift of rechtdoor één keer kort, van de route af vier keer kort.</p><p class="small" style="margin-top:8px">Borden en afsluitingen op de piste gaan altijd voor.</p>`);
  },
};
function again() {
  if (!$('#modal').hidden) { const l = $('#nv-l'); if (l) l.innerHTML = `${seg()}<p class="small" style="margin:8px 0 14px">${LEVEL[S.level]}</p>${seg2()}`; return; }
  S.over = false;
  if (S.mode === 'plan') plan();
}
export const act = b => ACT[b.dataset.do]?.(b);
/** App opnieuw gestart tijdens navigeren (o.way: nog in de aanloop, de hele dag geldig; anders hooguit 2 uur oud), of een route die voor vandaag bewaard is (o.next). Klopt alles nog, dan gaat het vanzelf verder; anders staat de route klaar. */
export async function resume(o) {
  S.pos = null; S.from = o.from || null;
  await to(o.dest);
  const mine = () => S.mode === 'plan' && S.dest === o.dest && (S.from || null) === (o.from || null); // intussen iets anders gekozen? Dan niets doen
  if (!mine()) return;
  if (o.over && S.r && !S.r.ok) { S.over = true; plan(); } // 'Toch' had je al gekozen
  const r = S.r;
  if (!r?.ok) return;
  if (o.next) { S.saved = o; toast('Je bewaarde route staat klaar. Tik op Start.'); return; }
  if (!r.steps.length && atStart(goal())) { store.del('nav'); return; }
  const ar = r.steps.map(s => D.byId[s.ids[0]]?.properties.a).filter(Boolean);
  if (o.way && sameDay(o.at, Date.now()) && (!r.harder?.length || o.over) && ar.every(a => opening(a).s !== 'dicht')) { start(o); if (S.mode === 'go') toast('Navigeren gaat verder.'); return; }
  if (sameDay(o.at, Date.now()) && !S.prop && !S.vague && !(r.start?.walk > 300) && (!r.harder.length || o.over) && ar.every(a => opening(a).s === 'open')) {
    start(o);
    if (S.mode === 'go') toast('Navigeren gaat verder.');
  } else toast('Je was aan het navigeren. Tik op Start om verder te gaan.');
}
export const _s = S; // voor de tests

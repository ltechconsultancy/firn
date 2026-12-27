// Scherm Opnemen: grote startknop, en tijdens de opname de cijfers.
import { $, I, num, dur, clock, fig, toast, esc, every, put } from './ui.js';
import * as native from './native.js';
import { R, pull, tick, altitude } from './rec.js';
import { go, modal, closeModal, nav } from './app.js';
import { hm } from './live.js';
import { bare } from './names.js';
import * as K from './klap.js';
import { link } from './meldkeuze.js';
import * as V from './bussen.js';
import * as G from './volgen.js';

let el, alt = null, starting = 0;
export function show(root) {
  el = root;
  alt = null;
  draw(true);
  tick(true).then(() => upd());
  const stop = every(1000, () => upd());
  return () => { stop(); native.keepScreenOn(false); el = null; };
}
/** Laat me volgen: ook zonder opname. Loopt het al, dan staat dat in de balk onderaan. */
const volg = () => (G.can() && !native.volg().on ? `<button class="btn choice" data-act="volgen"><span>Laat me volgen<span class="small">Deel met een link waar je bent</span></span><span class="ico">${G.EYE}</span></button>` : '');
let mode = null;
const kind = s => (s.recording ? (s.auto?.state === 'pauze' ? 'pauze' : 'loopt') : 'uit');

// ---- automatisch
/** Eén schakelaar, en wat Firn nu doet. */
function autoCard(s) {
  const a = s.auto;
  if (!a) return '';
  const rec = !!s.recording, line = !a.on ? 'Laat hem de hele week aan. Firn begint bij de lift, pauzeert in de hut en bewaart de dag als je klaar bent. In de skigebieden op de kaart.'
    : rec ? 'Stopt vanzelf als je klaar bent met skiën.'
      : a.rest ? 'Je stopte zelf. Morgen begint Firn weer vanzelf.'
        : a.state === 'stil' ? 'Android heeft Firn gestopt. Sluit de app en open hem opnieuw.' : 'Begint vanzelf bij de lift of op de piste. Tot dan kijkt de gps alleen af en toe.';
  const tag = !a.on || rec ? '' : a.rest ? `<span class="tag soft">${I.check}Klaar voor vandaag</span>` : a.state === 'stil' ? `<span class="tag warn">${I.warn}Staat stil</span>` : `<span class="tag ok">${I.time}Wacht op de lift</span>`;
  return `<section class="card auto"><button class="item" role="switch" aria-checked="${!!a.on}" data-act="auto"><span class="g"><b>Automatisch</b></span><span class="sw">${a.on ? I.check : ''}</span></button>${tag ? `<div style="margin:2px 0 8px">${tag}</div>` : ''}<p class="small">${line}</p></section>`;
}
/** De dag die vanzelf klaar was: tot de volgende ochtend bovenaan. */
function dayCard(s) {
  const id = s.auto?.day, t = id && native.listTracks().find(x => x.id === id);
  if (!t || new Date(t.endedAt).toDateString() !== new Date().toDateString()) return '';
  return `<section class="card"><div class="row" style="justify-content:space-between"><h2>Dag opgeslagen</h2><span class="tag ok">${I.check}Klaar</span></div><p style="margin:6px 0 14px">Van ${hm(t.startedAt)} tot ${hm(t.endedAt)}. De reis heen en terug is eraf.</p>
    <button class="btn pri" data-act="day" data-id="${t.id}" style="width:calc(100% - var(--sh));margin-bottom:10px">Bekijk je dag</button><button class="btn" data-act="goon" style="width:calc(100% - var(--sh))">Toch doorgaan</button></section>`;
}
function draw() {
  const s = pull();
  mode = kind(s);
  nav();
  if (mode !== 'uit') return live(s);
  native.keepScreenOn(false);
  const p = s.perm || {};
  const todo = [
    !p.location && ['Locatie', 'Nodig om op te nemen. Kies "Precies" en "Tijdens gebruik".', 'location', 'Regel'],
    s.gps === false && ['Gps staat uit', 'Zet locatie aan op de telefoon.', 'location', 'Zet aan'],
    !p.battery && ['Batterijbeperking staat aan', 'Android kan de opname stoppen als het scherm uit is.', 'battery', 'Regel'],
    !p.notify && ['Meldingen', 'Dan zie je in de balk dat de opname loopt.', 'app', 'Regel'],
  ].filter(Boolean);
  el.innerHTML = `<div class="page">
    <div class="head"><div><h1>Opnemen</h1><p class="kick">1 punt per seconde</p></div></div>
    ${dayCard(s)}${s.auto?.on ? autoCard(s) : ''}
    <button class="btn ${s.auto?.on ? '' : 'pri '}big start" data-act="start">${I.rec}${s.auto?.on ? 'Start nu' : 'Start'}</button>
    ${s.auto?.on ? '' : autoCard(s)}${volg()}${V.blok()}
    ${todo.length ? `<section class="card"><h2>Eerst regelen</h2>${todo.map(([t, x, w, b]) => `<div class="check"><div class="g"><b>${t}</b><p class="small">${x}</p></div><button class="btn pri" data-act="settings" data-w="${w}">${b}</button></div>`).join('')}</section>`
    : `<section class="card"><div class="row"><span class="tag ok">${I.check}Klaar</span><p class="g">Locatie, meldingen en batterij staan goed.</p></div></section>`}
    ${K.fold('op-camera', 'Voor de Insta360 X3', `<p>${s.auto?.on ? '' : 'Start de opname vóór de eerste lift. '}Verbind de camera 's ochtends één keer met de telefoon, dan loopt de cameraklok gelijk.</p>`)}
    ${link()}<button class="btn choice" data-act="toestel"><span>Toestelcheck<span class="small">Wat kan deze telefoon?</span></span>${I.next}</button>
  </div>`;
}
const q = a => (a == null ? 0 : a <= 6 ? 4 : a <= 12 ? 3 : a <= 25 ? 2 : 1);
const QW = ['Geen gps', 'Slecht', 'Matig', 'Goed', 'Heel goed'];
function live(s) {
  native.keepScreenOn(false);
  el.innerHTML = `<div class="page"><div class="live">
    <div class="head"><div class="row">${mode === 'pauze' ? `<span class="ico">${I.pause}</span>` : '<span class="recdot"></span>'}<h2>${mode === 'pauze' ? 'Pauze' : 'Opname loopt'}</h2></div><span class="mono" id="l-t" style="font-size:20px"></span></div>
    ${mode === 'pauze' ? `<section class="card" style="margin-top:6px"><h2 style="font-size:28px">Sinds ${hm(s.auto.since)}</h2><p style="margin-top:6px">Firn gaat vanzelf verder als je vertrekt. De pauze telt niet mee in je cijfers. De gps staat uit en kijkt af en toe of je er nog bent.</p></section>`
    : '<div class="row" style="align-items:flex-end;gap:8px;min-height:120px"><div class="speed" id="l-v">0</div><div class="unit">km/u</div></div>'}
    <div id="l-now" style="margin:12px 0 18px;min-height:34px"></div>
    ${K.fold('op-cijfers', 'Vandaag', '<div class="nums" id="l-n"></div>')}
    ${mode === 'pauze' ? '' : '<div class="row" id="l-g" style="min-height:34px;margin-bottom:18px"></div>'}
    <div style="margin:auto 0 20px"><button class="btn big" data-act="ask">Stoppen</button></div>
    ${volg()}${V.mijn() || V.heleRit() ? V.blok() : ''}${autoCard(s)}
  </div></div>`;
  upd(s);
}
async function upd(s0) {
  if (!el) return;
  const s = s0 || pull();
  if (kind(s) !== mode) return draw();
  if (mode === 'uit') return;
  tick();
  const f = s.lastFix, age = f ? (Date.now() - f.t) / 1000 : Infinity, ok = age < 8, A = R.A, st = A?.stats;
  $('#l-t', el).textContent = clock(Math.max(0, (Date.now() - s.startedAt) / 1000));
  if (mode === 'loopt') $('#l-v', el).textContent = ok && f.speed != null ? num(f.speed < 0.6 ? 0 : f.speed * 3.6) : '–';
  const last = A?.segments[A.segments.length - 1], prev = A && [...A.segments].reverse().find(x => x.type !== 'still');
  put($('#l-now', el), !A || !prev ? `<span class="tag soft">${I.time}${s.points < 5 ? 'Wacht op de eerste metingen' : 'Eerste lift of afdaling volgt'}</span>${s.points < 5 && Date.now() - s.startedAt > 60e3 ? '<p class="small" style="margin-top:8px">Nog geen plek gevonden. Ga naar buiten, met vrij zicht op de lucht. De opname loopt door.</p>' : ''}`
    : `<div class="row"><span class="shield ${prev.type === 'lift' ? 'lift' : prev.main?.diff || 'route'}">${prev.type === 'lift' ? I.lift : esc(prev.main?.r || '') || I.peak}</span><div class="g"><h3>${esc(bare(prev.name, prev.main?.r))}</h3><p class="small">${last === prev && mode !== 'pauze' ? (prev.type === 'lift' ? 'In de lift' : 'Afdaling') + ` sinds ${hm(prev.t0)}` : (prev.type === 'lift' ? 'Laatste lift' : 'Laatste afdaling') + `, klaar om ${hm(prev.t1)}`}</p></div></div>`);
  const figs = () => put($('#l-n', el || document), `<div id="l-a">${fig(alt == null ? '–' : num(alt), 'm', 'hoogte')}</div>`
    + fig(num(st?.runs ?? 0), '', st?.runs === 1 ? 'afdaling' : 'afdalingen') + fig(num(st?.drop ?? 0), 'm', 'gedaald')
    + fig(num((st?.dist ?? 0) / 1000, 1), 'km', 'afstand') + fig(num((st?.top ?? 0) * 3.6), '', 'top km/u') + fig(num(st?.lifts ?? 0), '', st?.lifts === 1 ? 'lift' : 'liften'));
  figs();
  altitude(ok ? f : null).then(z => { if (z != null && el) { alt = z; figs(); } });
  const k = ok ? q(f.acc) : 0;
  if (mode === 'loopt') put($('#l-g', el), `<span class="bars" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= k ? 'f' : ''}"></i>`).join('')}</span><b style="white-space:nowrap">${k ? 'Gps: ' + QW[k].toLowerCase() : QW[0]}</b><span class="muted">${ok && f.acc != null ? `± ${num(f.acc)} m` : f ? `laatste meting ${age < 90 ? num(age) + ' s' : dur(age)} geleden` : ''}</span>`);
}
const why = (r, then = 'start de opname') => toast({ permission: `Geef toestemming voor je locatie, dan ${then}.`, gps_off: 'Gps staat uit. Zet locatie aan op de telefoon.', storage: 'De opslag is vol. Maak ruimte vrij op de telefoon.', service: 'Android laat de opname nu niet starten. Open Firn opnieuw en probeer het nog eens.' }[r] || 'De opname start niet. Kijk bij Toestelcheck.');
export const acts = {
  start() {
    if (Date.now() - starting < 1500) return;
    starting = Date.now();
    const r = native.start();
    if (r.ok) { draw(); return; }
    why(r.reason);
  },
  auto() {
    if (Date.now() - starting < 600) return;
    starting = Date.now();
    const on = !R.state.auto?.on, r = native.auto(on);
    if (!r.ok) return why(r.reason, 'staat Automatisch aan');
    draw();
  },
  goon() { const r = native.goOn(); if (r.ok) draw(); else why(r.reason, 'gaat de opname verder'); },
  day(b) { go('dag/' + b.dataset.id); },
  ask() {
    modal(`<div class="card"><h2>Opname stoppen?</h2><p style="margin:8px 0 18px">De dag wordt bewaard bij Dagen.${R.state.auto?.on ? ' Vandaag begint Firn niet meer vanzelf, morgen wel.' : ''}</p><button class="btn pri big" data-act="close" style="margin-bottom:12px">Ga door met opnemen</button><button class="btn big" data-act="stop">Stop en bewaar</button></div>`, true);
  },
  stop() {
    const id = R.id;
    native.stop(); closeModal(); pull(); nav();
    if (id && native.listTracks().some(t => t.id === id)) go('dag/' + id); else draw();
  },
  settings(b) { native.openSettings(b.dataset.w); },
  ...V.knoppen(() => draw()), toestel: () => go('toestel'), volgen: () => go('volgen'), melding: () => go('melding'),
};
export const refresh = () => { if (el) { if (mode === 'uit' || kind(native.state()) !== mode) draw(); else upd(); } };

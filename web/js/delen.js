// Scherm Delen: afbeelding, video, je cijfers over je eigen clip, of een losse overlay. Alles wordt op de telefoon gemaakt.
import { $, I, esc, num, store, toast, isDark } from './ui.js';
import * as native from './native.js';
import { hm, day as dayName } from './live.js';
import { bare } from './names.js';
import * as L from './lagen.js';
import { go, modal, closeModal } from './app.js';
import * as B from './delen-beeld.js';
import * as K from './delen-stuk.js';
import * as V from './delen-film.js';
import * as C from './delen-clip.js';
import { hand, picked, WHY } from './delen-bestand.js';
import { guess } from './delen-tijd.js';
import { ban } from './delen-codec.js';

const TABS = { beeld: 'Beeld', video: 'Video', clip: 'Eigen clip', los: 'Overlay' };
const START = { tab: 'beeld', format: '9:16', secs: 15, mark: true, dark: null, style: 'blok', corner: 'lb', size: 'M', show: { v: true, z: true, map: true, name: true, prof: true }, key: 'groen', move: false };
const SAVE = I.share.replace(/<path.*\/>/, '<path d="M12 2v12 M7 10l5 5 5-5 M4 14v7h16v-7"/>');
let U = null, my = 0, who = ''; // je naam blijft alleen staan zolang de app open is
export const _u = () => U;
const O = () => U.o, opt = () => ({ ...U.o, dark: U.o.dark ?? isDark(), name: who, all: U.whole });
const keep = () => { const { kind, ...o } = U.o; store.set('delen', o); };
const mmss = (s, d = 0) => `${Math.floor(s / 60)}:${(s % 60).toFixed(d).padStart(d ? 3 + d : 2, '0').replace('.', ',')}`;

// ---------- openen en sluiten ----------
export function show(root, id, what = 'dag') {
  const me = ++my; document.body.classList.add('deel');
  root.innerHTML = '<div class="dlp"></div>';
  U = { id, what, o: { ...START, ...store.get('delen', {}) }, el: root.firstChild, job: 0, d: null, whole: what === 'dag', at: 0, out: null };
  frame();
  (async () => {
    const d = await K.piece(id, what).catch(e => { console.warn(e); return null; }); if (me !== my) return;
    if (!d) { $('.dl-view', U.el).innerHTML = '<p class="dl-empty">In dit spoor staat niets om te delen.</p>'; return; }
    U.d = d; const k = K.kinds(d); U.o.kind = d.race ? 'race' : d.day ? 'dag' : 'afdaling'; if (!k.includes(U.o.kind)) U.o.kind = k[0];
    U.at = d.seg ? d.A.points.t[d.seg.topI] : d.c.a; U.from = d.c.a; U.ready = true;
    draw();
  })();
  return () => { my++; stopJob(); closeSrc(); drop(); U = null; document.body.classList.remove('deel'); native.keepScreenOn(false); };
}
const closeSrc = () => { U?.clip?.src.close(); if (U) U.clip = null; };
const drop = () => { if (U?.out?.url) URL.revokeObjectURL(U.out.url); if (U) U.out = null; };
/** Elke wijziging krijgt een nieuw nummer; werk met een oud nummer stopt vanzelf. */
function stopJob() { if (U) { U.job++; U.busy = null; } native.keepScreenOn(false); }

function frame() {
  const t = +U.id;
  U.el.innerHTML = `<div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><div class="g"><b>Delen</b><span class="small" id="dl-sub">${esc(dayName(t))}</span></div></div>
    <div class="dl-tabs" role="tablist">${Object.entries(TABS).map(([k, n]) => `<button role="tab" data-act="tab" data-v="${k}" aria-selected="${O().tab === k}">${n}</button>`).join('')}</div>
    <div class="dl-view" id="dl-view"><p class="small">Bezig met laden</p></div><div class="dl-opt" id="dl-opt"></div><div class="dl-bar" id="dl-bar"></div>`;
}
function draw() { sub(); options(); bar(); preview(); }
addEventListener('firn.thema', () => { if (U?.ready && !U.busy && U.o.dark == null) { stale(); options(); bar(); preview(); } }); // zelf licht of donker gekozen: dan blijft het beeld zo
function sub() { const d = U.d, s = d.seg; $('#dl-sub').textContent = d.race ? `Race op ${s.name}` : U.whole ? `${dayName(d.c.a)}, hele dag` : s ? `${bare(s.name, s.main?.r)}, ${hm(s.t0)}` : dayName(d.c.a); }

// ---------- keuzes ----------
const seg = (k, list, cur = O()[k], cls = '') => `<div class="seg4 ${cls}" role="group">${list.map(([v, n, x]) => `<button data-act="set" data-k="${k}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${x && x[0] === '<' ? x : ''}${n}${x && x[0] !== '<' ? `<small>${x}</small>` : ''}</button>`).join('')}</div>`;
const check = (k, n, on) => `<button class="dl-check" role="checkbox" data-act="flip" data-k="${k}" aria-checked="${!!on}"><i>${I.check}</i>${n}</button>`;
const formats = () => `<h3>Formaat</h3>${seg('format', Object.entries(B.FORMATS).map(([k, f]) => [k, k, f[2]]))}`;
const looks = () => `<h3>Kleur</h3>${seg('route', Object.entries(L.ROUTES).map(([k, [n, ...c]]) => [k, n, `<i class="c">${c.map(q => `<u style="background:${q}"></u>`).join('')}</i>`]), L.look().route)}<div style="height:10px"></div>${seg('dark', [[false, 'Licht'], [true, 'Donker']], opt().dark)}`;
const extras = () => `<h3>Naam</h3><label class="field"><input id="dl-name" maxlength="24" placeholder="Leeg is geen naam" autocomplete="off" value="${esc(who)}"></label>${check('mark', 'Klein Firn-merk', O().mark)}<p class="small">Alleen het stuk tussen je eerste en laatste lift of afdaling komt in beeld. In het bestand staat geen locatie en geen toestel.</p>`;
const layout = () => `<h3>Stijl</h3>${seg('style', Object.entries(C.STYLES))}<h3>Wat laat je zien?</h3><div class="dl-parts">${Object.entries(C.PARTS).map(([k, n]) => check('show.' + k, n, O().show[k])).join('')}${check('mark', 'Firn-merk', O().mark)}</div>
  <h3>Plek van de cijfers</h3>${seg('corner', [['lb', 'Links<br>onder'], ['rb', 'Rechts<br>onder'], ['lt', 'Links<br>boven'], ['rt', 'Rechts<br>boven']])}<h3>Grootte</h3>${seg('size', [['S', 'Klein'], ['M', 'Gewoon'], ['L', 'Groot']])}`;
const scope = () => (U.d.day && U.d.seg && !U.d.race ? `<h3>Wat?</h3>${seg('whole', [[true, 'Hele dag'], [false, 'Snelste afdaling']], U.whole)}` : '');
function options() {
  const o = O(), d = U.d, p = $('#dl-opt'), y = p.scrollTop; let h = '';
  if (o.tab === 'beeld') h = `${K.kinds(d).length > 1 ? `<h3>Sjabloon</h3>${seg('kind', K.kinds(d).map(k => [k, B.TEMPLATES[k]]), o.kind, 'wrap')}` : ''}${formats()}${looks()}${extras()}`;
  if (o.tab === 'video') h = `${scope()}<h3>Lengte</h3>${seg('secs', [[10, '10 s'], [15, '15 s'], [30, '30 s']])}${formats()}${looks()}${extras()}`;
  if (o.tab === 'clip' && U.clip) h = clipOptions() + layout() + looks();
  if (o.tab === 'clip' && !U.clip) h = `<section class="card"><h2>Zo werkt het</h2><ol class="how"><li><span>Kies een gewone foto of video. Uit de Insta360-app: eerst een platte clip maken en die bewaren.</span></li><li><span>Firn zoekt met de opnametijd het goede stuk van je spoor.</span></li><li><span>Klopt het net niet? Schuif tot de cijfers passen bij wat je ziet.</span></li></ol></section>`;
  if (o.tab === 'los') h = `<h3>Soort</h3>${seg('move', [[false, 'Afbeelding', 'doorzichtig'], [true, 'Video', 'op een effen kleur']])}${o.move ? `<h3>Achtergrond</h3>${seg('key', Object.entries(C.KEYS).map(([k, v]) => [k, v[1]]))}<p class="small">${o.key === 'groen' && !L.purple() ? 'Let op: CapCut haalt met het groen ook de lime cijfers weg. Kies Blauw, of de routekleur Paars.' : o.key === 'zwart' ? 'Zwart is voor de mengstand Scherm in CapCut; zwarte vlakken worden dan ook doorzichtig.' : 'Haal deze kleur weg met Chroma-key in CapCut.'} Een doorzichtige video neemt CapCut op een telefoon niet betrouwbaar aan, daarom een effen kleur.</p><h3>Lengte</h3>${seg('looseLen', [[15, '15 s'], [30, '30 s'], [60, '60 s'], ...(long() ? [] : [[0, 'Hele stuk']])], long() && !U.looseLen ? 30 : U.looseLen ?? 30)}` : ''}<h3>${o.move ? 'Begin' : 'Moment'}</h3>${momentRow()}${formats()}${layout()}${looks()}`;
  p.innerHTML = h; p.scrollTop = y; bind();
}
const momentRow = () => { const s = span(); return `<p class="dl-now"><span id="dl-t">${hm(U.at)}:${String(new Date(U.at).getSeconds()).padStart(2, '0')}</span><span>${hm(s[0])} tot ${hm(s[1])}</span></p><input class="dl-range" id="dl-when" type="range" min="0" max="1000" value="${Math.round((U.at - s[0]) / (s[1] - s[0]) * 1000)}" aria-label="Moment in je spoor">`; };
const MAX = 600; // s: langer dan tien minuten in één keer is te veel voor een telefoon
const long = () => { const s = span(); return s[1] - s[0] > MAX * 1000; };
const span = () => (U.d.day && U.whole ? [U.d.c.a, U.d.c.b] : [U.d.seg?.t0 ?? U.d.c.a, U.d.seg?.t1 ?? U.d.c.b]);
function clipOptions() {
  const c = U.clip, s = c.src, len = c.b - c.a;
  const t = c.t0 == null ? `<p>Er staat geen opnametijd in die in je spoor past. Kies de afdaling, schuif naar het begin ervan en tik op Hier begon de afdaling.</p>` : `<p class="dl-now"><span>${hm(c.t0 + c.shift)}:${String(new Date(c.t0 + c.shift).getSeconds()).padStart(2, '0')}</span><span style="font-family:var(--head);font-weight:500">${esc(c.why)}</span></p>`;
  return `${s.photo ? '' : `<p class="dl-now"><span id="dl-t">${mmss(c.at, 1)}</span><span>${mmss(s.dur)}</span></p><input class="dl-range" id="dl-scrub" type="range" min="0" max="1000" value="${Math.round(c.at / s.dur * 1000)}" aria-label="Plek in de clip">
    ${s.dur > 15 ? `<h3>Welk stuk?</h3>${seg('len', [[15, '15 s'], [30, '30 s'], [60, '60 s'], [0, 'Alles']].filter(([n]) => (n ? n < s.dur : s.dur <= MAX)), c.len)}` : ''}${c.len ? `<div class="row" style="margin-top:8px"><span class="g mono" style="font-size:15px">${mmss(c.a)} tot ${mmss(c.b)}</span><button class="btn" data-act="begin" style="min-height:48px;box-shadow:none">Begin bij dit beeld</button></div>` : ''}${len > 180 ? '<p class="small">Dit is een lang stuk. Het maken duurt dan ook lang.</p>' : ''}`}
    <h3>Tijd</h3>${t}<p class="small" style="margin:10px 0 8px">Tijdcorrectie <b class="mono" id="dl-shift" style="color:var(--ink)">${shiftText(c.shift)}</b></p>
    <div class="dl-steps">${[-10, -1, -.1, .1, 1, 10].map(n => `<button class="btn" data-act="shift" data-n="${n}">${n < 0 ? '−' : '+'}${String(Math.abs(n)).replace('.', ',')}</button>`).join('')}</div>
    <div class="dl-steps" style="margin-top:10px"><button class="btn" data-act="pickrun">Kies afdaling</button><button class="btn" data-act="here">Hier begon de afdaling</button></div><div style="height:18px"></div><button class="btn" data-act="choose" style="min-height:48px">Ander bestand</button><div style="height:18px"></div>`;
}
const shiftText = ms => `${ms > 0 ? '+' : ms < 0 ? '−' : ''}${num(Math.abs(ms) / 1000, 1)} s`;
function bind() {
  const n = $('#dl-name'); n?.addEventListener('input', () => { who = n.value.trim(); stale(); later(); });
  const live = (e, f) => e?.addEventListener('input', () => f(e.value / 1000));
  live($('#dl-scrub'), k => { const c = U.clip; c.at = k * c.src.dur; $('#dl-t').textContent = mmss(c.at, 1); stale(); quick(); });
  live($('#dl-when'), k => { const s = span(); U.at = s[0] + k * (s[1] - s[0]); $('#dl-t').textContent = `${hm(U.at)}:${String(new Date(U.at).getSeconds()).padStart(2, '0')}`; stale(); quick(); });
}
let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(() => U && preview(), 350); };
/** Er is iets veranderd: het gemaakte bestand klopt niet meer. */
function stale() { if (U.out) { drop(); bar(); } }

// ---------- voorbeeld ----------
const view = () => $('#dl-view');
const place = (e, cls = '') => { const v = view(); delete v.dataset.klaar; v.className = 'dl-view ' + cls; v.replaceChildren(e); };
const tag = s => { const v = view(); v.querySelector('.tag')?.remove(); if (s) v.insertAdjacentHTML('beforeend', `<span class="tag">${s}</span>`); };
let qBusy = false, qMore = false;
/** Tijdens het schuiven: steeds het nieuwste beeld, nooit een rij wachtenden. */
async function quick() { if (qBusy) { qMore = true; return; } qBusy = true; const me = my; do { qMore = false; if (me === my) await preview().catch(() => {}); } while (qMore); qBusy = false; }
async function preview() {
  if (!U.ready || U.busy) return;
  const job = ++U.job, u = U, o = opt(), live = () => U === u && U.job === job;
  if (o.tab === 'beeld') {
    tag('Bezig'); const cv = await K.still(U.d, o, () => !live()).catch(e => { console.warn(e); return null; }); if (!live()) return;
    if (!cv) { place(Object.assign(document.createElement('p'), { className: 'dl-empty', textContent: 'Dit beeld lukt niet.' })); return; }
    place(cv); drop(); U.cv = cv; bar();
  } else if (o.tab === 'video') {
    if (U.out) return; tag('Bezig'); const [w, h] = B.FORMATS[o.format].map(x => x / 2), cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
    try { const p = await V.plan(U.d, o, w, h, () => !live()); try { if (live()) await p.draw(cv.getContext('2d'), Math.round((p.n - V.END * V.FPS) * .55), w, h, 8000); } finally { p.close(); } } catch (e) { if (!(e instanceof V.Stop)) console.warn(e); return; }
    if (live()) { place(cv); view().dataset.klaar = 1; }
  } else if (o.tab === 'clip') {
    const c = U.clip; if (!c) { empty(); return; } if (U.out && !c.src.photo) return;
    const t = c.t0 == null ? c.guess0 : c.t0, now = (t ?? U.from) + c.shift + c.at * 1000, x = track(now, c), [w, h] = C.outSize(c.src.w, c.src.h), k = c.src.photo ? 1 : .5;
    const r = await C.single(c.src, x, now, o, Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2, c.at).catch(e => { console.warn(e); return null; }); if (!live() || !r) return;
    place(r.cv); tag(r.seen ? '' : 'Geen spoor op deze tijd'); U.cv = r.cv; if (c.src.photo) bar();
  } else {
    if (U.out) return; const [w, h] = B.FORMATS[o.format], x = track(U.at), cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d'); await B.fonts(); if (!live()) return;
    if (o.move) { g.fillStyle = C.KEYS[o.key][0]; g.fillRect(0, 0, w, h); }
    C.overlay(g, w, h, x, U.at, o, K.look(o)); place(cv, 'check'); U.cv = cv; bar();
  }
}
/** Spoor rond een tijd; blijft bewaard zolang de tijd erin valt. */
function track(t, c) {
  const s = c || !U.whole ? U.d.A.segments.find(q => q.type !== 'still' && t >= q.t0 && t <= q.t1) : null, a = s?.t0 ?? t - 60e3, b = Math.max(s?.t1 ?? 0, t + (c ? c.src.dur * 1000 : 60e3)), x = U.x;
  if (x && x.d === U.d && t > x.from + 30e3 && t < x.to - 30e3) return x;
  return (U.x = C.prepare(U.d, Math.min(a, t), b));
}
function empty() { view().className = 'dl-view'; view().innerHTML = `<div class="dl-empty"><button class="btn pri" data-act="choose">${I.share}Kies foto of video</button><p class="small">Het bestand blijft op je telefoon.</p></div>`; }

// ---------- knoppen onderaan ----------
function bar() {
  const o = O(), b = $('#dl-bar'); if (!b) return;
  const c = U.clip, make = !U.out && (o.tab === 'video' || o.tab === 'clip' && c && !c.src.photo || o.tab === 'los' && o.move), none = o.tab === 'clip' && !c;
  b.hidden = none; if (none) return;
  $('#dl-opt').classList.toggle('off', !!U.busy);
  if (U.busy) b.innerHTML = `<button class="btn" data-act="cancel">${I.x}Annuleer</button>`;
  else if (make) b.innerHTML = `<button class="btn pri" data-act="make" ${o.tab === 'clip' && c.t0 == null ? 'disabled' : ''}>${I.play}Maak video</button>`;
  else b.innerHTML = `<button class="btn" data-act="save" ${U.ready ? '' : 'disabled'}>${SAVE}Bewaar</button><button class="btn pri" data-act="send" ${U.ready ? '' : 'disabled'}>${I.share}Deel</button>`;
}
async function make() {
  if (U.busy) return;
  drop(); U.job++; const u = U, o = opt(), job = U.job, t0 = performance.now(); U.busy = true; native.keepScreenOn(true); bar();
  const box = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }), bx = box.getContext('2d');
  const old = view().querySelector('canvas'); if (old) { box.width = old.width; box.height = old.height; bx.drawImage(old, 0, 0); }
  place(box, o.tab === 'los' ? 'check' : ''); view().insertAdjacentHTML('beforeend', `<div class="dl-busy" role="status"><div class="row"><b id="dl-pct">Voorbereiden</b><span class="small" id="dl-eta"></span></div><div class="bar"><i id="dl-prog"></i></div></div>`);
  const on = { stop: () => U !== u || U.job !== job, step(k, cv) {
    if (on.stop()) return; if (cv) { if (box.width !== cv.width >> 1) { box.width = cv.width >> 1; box.height = cv.height >> 1; } bx.drawImage(cv, 0, 0, box.width, box.height); }
    $('#dl-prog').style.width = (k * 100).toFixed(1) + '%'; $('#dl-pct').textContent = `${Math.floor(k * 100)}%`;
    const s = (performance.now() - t0) / 1000, r = s / k * (1 - k); if (s > 3 && k > .03) $('#dl-eta').textContent = r > 90 ? `nog ${Math.round(r / 60)} min` : `nog ${Math.max(1, Math.round(r / 5) * 5)} s`;
  } };
  try {
    const c = U.clip, once = () => {
      if (o.tab === 'video') return V.film(U.d, o, on);
      if (o.tab === 'clip') return C.burn(c.src, C.prepare(U.d, c.t0 + c.shift + c.a * 1000, c.t0 + c.shift + c.b * 1000), c.t0 + c.shift, c.a, c.b, o, on);
      const s = span(), n = long() ? U.looseLen || 30 : U.looseLen ?? 30, a = n ? U.at : s[0], b = n ? U.at + n * 1000 : s[1]; return C.loose(C.prepare(U.d, a, b), a, b, o, on);
    };
    const r = await once().catch(e => { if (on.stop() || !e.encoder || !ban(e.encoder)) throw e; console.warn('delen', e.message); return once(); }); // loopt de ene encoder vast, dan opnieuw met de andere
    if (on.stop()) return;
    U.busy = null; U.out = { blob: r.blob, url: URL.createObjectURL(r.blob), name: fileName('mp4'), made: { ...r, blob: null, s: (performance.now() - t0) / 1000 } };
    place(Object.assign(document.createElement('video'), { src: U.out.url, controls: true, loop: true, playsInline: true, muted: o.tab !== 'clip' }), o.tab === 'los' ? 'check' : '');
    if (o.tab === 'clip' && !r.sound && c.src.info?.audio) toast('Het geluid van deze clip kon niet mee.');
  } catch (e) {
    if (on.stop()) return; U.busy = null; if (!(e instanceof V.Stop)) { console.warn('delen', e.message, e.log || e); toast(e.log ? 'Deze telefoon kan hier geen video maken. Een afbeelding lukt wel.' : 'De video is niet gelukt. Probeer een korter stuk of een ander formaat.'); }
    preview();
  } finally { if (U === u && U.job === job) { native.keepScreenOn(false); bar(); } }
}
const slug = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
function fileName(ext) {
  const t = new Date(U.d.c.a), p = n => String(n).padStart(2, '0'), o = O(), s = !U.whole || ['afdaling', 'top'].includes(o.kind) && o.tab === 'beeld' ? U.d.seg : null;
  return `firn-${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${o.tab === 'beeld' ? o.kind : o.tab === 'los' ? 'overlay' : o.tab}${s ? '-' + slug(s.name) : ''}-${o.tab === 'clip' ? 'eigen' : o.format.replace(':', 'x')}.${ext}`;
}
async function give(how) {
  if (U.giving) return; const u = U, o = O(); let f = U.out;
  if (!f) { if (!U.cv) return; const clear = o.tab === 'los', photo = o.tab === 'clip', type = photo ? 'image/jpeg' : 'image/png'; const blob = await new Promise(r => U.cv.toBlob(r, type, .94)); if (U !== u || !blob) return; f = { blob, name: fileName(photo ? 'jpg' : 'png'), clear }; }
  U.giving = true; bar(); const r = await hand([{ blob: f.blob, name: f.name }], how); if (U === u) U.giving = false;
  if (!r.ok) toast(WHY[r.reason] || (how === 'deel' ? 'Delen lukt niet. Probeer het nog een keer.' : 'Bewaren lukt niet. Probeer het nog een keer.')); else if (how !== 'deel') toast('Bewaard in je galerij, map Firn.');
}

// ---------- eigen bestand ----------
const file = () => new Promise(r => { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/*,image/*' }); i.id = 'dl-file'; i.hidden = true; document.getElementById('dl-file')?.remove(); document.body.append(i); i.onchange = () => { r(i.files[0] || null); i.remove(); }; i.oncancel = () => { r(null); i.remove(); }; i.click(); });
export async function take(f) {
  const u = U; view().innerHTML = '<p class="small">Bestand lezen</p>'; let src;
  try { src = await C.source(f, picked()); } catch (e) { console.warn(e); if (U === u) { empty(); toast('Dit bestand kan Firn niet lezen. Een gewone mp4 of foto lukt wel.'); } return; }
  if (U !== u) { src.close(); return; }
  closeSrc(); drop();
  const days = native.listTracks().map(t => ({ id: t.id, a: t.startedAt, b: t.endedAt })), g = guess(src, days, U.id);
  if (g.day && g.day !== U.id) { const d = await K.piece(g.day, 'dag').catch(() => null); if (U !== u) return; if (d) { U.d = d; U.id = g.day; U.whole = true; U.x = null; toast(`Deze clip is van ${dayName(+g.day)}.`); } } // clip van een andere dag: die dag erbij pakken
  const len = src.dur > 61 ? 30 : 0;
  U.clip = { src, t0: g.t, why: g.why, guess0: U.d.seg?.t0 ?? U.d.c.a, shift: 0, at: 0, len, a: 0, b: len || src.dur };
  if (g.t != null) { const s = U.d.A.segments.find(q => q.type !== 'still' && q.t1 > g.t && q.t0 < g.t + Math.max(1, src.dur) * 1000); if (s?.type === 'run') K.choose(U.d, s); }
  draw();
}
function setLen(n) { const c = U.clip, D = c.src.dur; c.len = n; if (!n) { c.a = 0; c.b = D; } else { c.a = Math.max(0, Math.min(D - n, c.a)); c.b = Math.min(D, c.a + n); } }

export function back() { if (closeModal()) return; if (U?.busy) { acts.cancel(); return; } const h = store.get('deelterug'); go(h && h.includes(location.hash.split('/')[1]) ? h : 'dag/' + location.hash.split('/')[1]); }
export const acts = {
  back, make, cancel() { stopJob(); bar(); preview(); },
  save: () => give('bewaar'), send: () => give('deel'),
  tab(b) { if (!U.ready || b.dataset.v === O().tab) return; stopJob(); drop(); U.cv = null; O().tab = b.dataset.v; keep(); U.el.querySelectorAll('[role=tab]').forEach(x => x.setAttribute('aria-selected', x === b)); view().innerHTML = ''; $('#dl-opt').scrollTop = 0; draw(); },
  set(b) {
    if (U.busy) return; const { k, v } = b.dataset, val = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v;
    if (k === 'route') L.setRoute(v); else if (k === 'whole') { U.whole = val; sub(); } else if (k === 'len') setLen(val); else if (k === 'looseLen') U.looseLen = val; else { O()[k] = val; keep(); }
    stale(); options(); bar(); preview();
  },
  flip(b) { if (U.busy) return; const [k, q] = b.dataset.k.split('.'), on = b.getAttribute('aria-checked') !== 'true'; if (q) O().show = { ...O().show, [q]: on }; else O()[k] = on; keep(); b.setAttribute('aria-checked', on); stale(); preview(); },
  async choose() { const f = await file(); if (f && U) take(f); },
  begin() { const c = U.clip; c.a = c.at; setLen(c.len); stale(); options(); },
  shift(b) { const c = U.clip; c.shift = Math.round((c.shift + b.dataset.n * 1000) / 100) * 100; if (c.t0 == null) c.t0 = c.guess0; stale(); options(); bar(); preview(); },
  here() { const c = U.clip, s = U.d.seg; if (!s) return; c.t0 = s.t0 - c.at * 1000; c.shift = 0; c.why = 'zelf gekozen'; stale(); options(); bar(); preview(); },
  pickrun() { modal(`<div class="head"><h1>Welke afdaling?</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div><div class="list">${U.d.A.segments.map((s, i) => (s.type !== 'run' ? '' : `<button class="item" data-act="run" data-i="${i}"><span class="shield ${s.main?.diff || 'route'}">${esc(s.main?.r || '') || I.peak}</span><span class="g"><b>${esc(bare(s.name, s.main?.r))}</b><span class="small">${hm(s.t0)}, top ${num(s.top * 3.6)} km/u</span></span></button>`)).join('')}</div>`); },
  run(b) { closeModal(); const c = U.clip, s = U.d.A.segments[+b.dataset.i]; K.choose(U.d, s); c.guess0 = s.t0; c.t0 = s.t0 - c.at * 1000; c.shift = 0; c.why = 'zelf gekozen'; stale(); options(); bar(); preview(); },
};

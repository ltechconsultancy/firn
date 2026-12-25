// Terugkijken: een afdaling, lift of hele dag naspelen op de 3D-kaart. Rekenwerk zit in film.js, tekenen van het spoor in spoorlaag.js.
import { $, I, esc, num, km, dur, kmh, fig, store, liftIcon, toast } from './ui.js';
import * as native from './native.js';
import { D, analyser } from './data.js';
import { bare } from './names.js';
import { hm, day as dayName } from './live.js';
import { toLon, toLat, toX, toY, MX, MY } from './geo.js';
import * as M from './map.js';
import * as F from './film.js';
import { idsOf } from './analyse.js';
import { TrackLayer } from './spoorlaag.js';
import * as dagen from './dagen.js';
import { go, modal, closeModal } from './app.js';
import * as K from './klap.js';
import { R as REC } from './rec.js';

const SLOW = () => matchMedia('(prefers-reduced-motion: reduce)').matches; // de kaart vliegt dan nergens heen; het afspelen zelf is waar je om vraagt
const TEMPO = { run: 4, lift: 16, dag: 16 };
let el, my = 0, S = null;
/** Alles van het lopende scherm in één object, dan is er na het sluiten niets om op te ruimen. Ook voor de tests. */
export const _t = () => S;

// ---------- openen en sluiten ----------
export function show(root, id, what = 'dag') {
  el = root; const me = ++my;
  document.body.classList.add('terug');
  el.innerHTML = `<div class="tk"><div id="tk-map"></div><div id="tk-labels" aria-hidden="true"></div><div id="tk-touch" aria-label="Sleep om rond te kijken"></div>
    <div class="over top"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><div class="tk-name" id="tk-name"><b>Bezig met laden</b></div></div><div class="over tk-note" id="tk-note"></div>
    <div class="over side">${K.cleanBtn}<button class="btn sq" id="tk-behind" data-act="behind" aria-label="Terug achter de skiër" hidden>${I.behind}</button><button class="btn" id="tk-race" data-act="race" aria-label="Race tegen een eerdere afdaling" hidden>${I.flag}Race</button></div>
    <div class="tk-panel" id="tk-panel" data-veeg></div></div>`;
  K.cleanInfo(() => ({ osm: K.source(S?.map), rec: REC.state.recording ? 'Opname' : '' }));
  start(id, what, me).catch(e => { if (me === my) $('#tk-name').innerHTML = '<b>Dit spoor is niet te lezen</b>'; console.warn(e); });
  document.addEventListener('visibilitychange', hidden);
  addEventListener('firn.klap', folded);
  return () => {
    removeEventListener('firn.klap', folded); K.clean(false);
    my++; pause(); if (S) { cancelAnimationFrame(S.raf); S.map.remove(); } S = null;
    document.removeEventListener('visibilitychange', hidden); document.body.classList.remove('terug'); native.keepScreenOn(false);
  };
}
const hidden = () => { if (document.hidden) pause(); };
/** Paneel in of uit, of alle knoppen weg: de film krijgt meer of minder ruimte. */
function folded(e) {
  if (!S?.path || !['terugkijken', 'tk-eind', 'schoon'].includes(e.detail.key)) return;
  if (e.detail.key === 'schoon') S.pad = pads(); else panel();
  S.hudAt = 0; blend(.4); need();
}
async function start(id, what, me) {
  const { A } = await dagen.load(id), T = await analyser();
  if (me !== my) return;
  let c = F.clip(A, what === 'dag' ? 'dag' : +what);
  if (!c) c = F.clip(A, 'dag');
  if (!c) { $('#tk-name').innerHTML = '<b>Niets om af te spelen</b>'; return; }
  const P = A.points; let b = [180, 90, -180, -90];
  for (let i = 0; i < P.n; i += 20) b = [Math.min(b[0], P.lon[i]), Math.min(b[1], P.lat[i]), Math.max(b[2], P.lon[i]), Math.max(b[3], P.lat[i])];
  await T.dem.load([b[0] - .02, b[1] - .014, b[2] + .02, b[3] + .014]); // ruim: de camera hangt achter je en mag niet in de berg zitten
  if (me !== my) return;
  S = { id, A, T, f: 0, speed: 0, picked: {}, playing: false, ended: false, look: { b: 0, p: 0, z: 0 }, o: {}, o2: {}, draws: 0 };
  S.map = M.createMap($('#tk-map'), { camera: { center: [P.lon[0], P.lat[0]], zoom: 14 }, padding: 0 });
  const m = S.map;
  m.setPixelRatio(Math.min(devicePixelRatio, 2)); // op 3,25 is het vier keer zoveel punten als nodig voor bewegend beeld
  m.setCenterClampedToGround(false);
  m.on('firn.mode', () => { m.once('style.load', dress); });
  touch($('#tk-touch'));
  await new Promise(r => m.once('style.load', r));
  if (me !== my) return;
  open(c);
  dress();
  await Promise.race([new Promise(r => m.once('idle', r)), new Promise(r => setTimeout(r, 2500))]); // niet beginnen op een lege kaart
  if (me === my && !document.hidden && !S.held) play();
}
/** Kaartstijl voor terugkijken: 3D, en geen status van vandaag want dit is een oude dag. */
function dress() {
  const m = S.map; if (!m.getLayer('run')) return;
  m.setTerrain({ source: 'dem3', exaggeration: F.EXAG });
  if (m.terrain) m.terrain.meshSize = 64; // vier keer minder driehoeken; dichtbij nog steeds fijner dan het hoogtemodel (13 m)
  S.keep = null; rest();
  if (S.path) lay();
}
/** Alles rustig op de achtergrond, behalve de piste of lift waar je nu op zit. */
function rest() {
  const q = S.c && (S.c.seg || S.A.segments[seg(S.t)]), k = q?.type === 'still' ? S.keep : q || '';
  if (k === S.keep) return;
  S.keep = k; M.dim(S.map, idsOf(k || null, D.runs));
}
function lay() {
  const m = S.map;
  if (m.getLayer('spoor')) m.removeLayer('spoor');
  if (m.getLayer('spoor-toen')) m.removeLayer('spoor-toen');
  S.old = S.race ? new TrackLayer(S.race.path, M.isDark(), true) : null; if (S.old) m.addLayer(S.old);
  S.lay = new TrackLayer(S.path, M.isDark()); S.lay.after = labels;
  m.addLayer(S.lay);
  need();
}

/** Een stuk klaarzetten: 'dag', een afdaling of een lift. */
function open(c, race = null) {
  const A = S.A, lines = {};
  for (const s of A.segments) if (s.type === 'lift' && D.byId[s.id]) lines[s.id] = D.byId[s.id].geometry.coordinates;
  Object.assign(S, { c, race, f: 0, t: c.a, ended: false, name: null, kind: c.seg ? c.seg.type : 'dag', look: { b: 0, p: 0, z: 0 }, mix: null });
  S.path = new F.Path(A, c.a, c.b, lines).ground(S.T.dem);
  S.facts = c.seg ? F.facts(A, c.seg) : null;
  S.ski = null;
  if (!c.seg) { let n = 0; S.ski = A.segments.map(s => { const q = n; if (s.type === 'run') n += s.dist; return q; }); } // op de dag telt alleen wat je zelf skiede
  S.d0 = S.path.at(c.seg ? c.seg.t0 : c.a).d;
  const top = c.seg ? S.facts.topT : A.stats.topT;
  S.top = c.seg?.type !== 'lift' && top ? { ...S.path.at(top), v: c.seg ? S.facts.top : A.stats.top } : null;
  $('#tk-labels').innerHTML = (S.top && !race ? `<div class="tk-top" id="tk-top">Top ${kmh(S.top.v)} km/u</div>` : '') + (race ? `<div class="tk-who" id="tk-me">Nu</div><div class="tk-who w" id="tk-them">Toen</div>` : '');
  S.speed = S.picked[S.kind] || TEMPO[S.kind];
  film();
  panel(); title(true);
  $('#tk-race').hidden = !(c.seg?.type === 'run' && F.runIndex(A).some(r => r.i === c.what)); $('#tk-race').classList.toggle('on', !!race); $('#tk-race').setAttribute('aria-pressed', !!race); $('#tk-behind').hidden = true;
  if (S.map.getLayer('run')) { rest(); lay(); }
  need();
}
const film = () => { S.R = F.reel(S.A, S.c, S.path, S.speed, S.T.dem, { height: S.map.getContainer().clientHeight, real: !!S.race }); };
const clipHash = () => history.replaceState(null, '', `#terug/${S.id}/${S.c.what}`);
function jump(what) { const c = F.clip(S.A, what); if (!c) return; open(c); clipHash(); play(); }

// ---------- afspelen ----------
function play() {
  if (!S || S.playing) return;
  if (S.ended) { S.f = 0; S.ended = false; panel(); blend(.8); }
  S.playing = true; S.last = 0; native.keepScreenOn(true);
  button(); S.raf ||= requestAnimationFrame(tick);
}
function pause() {
  if (!S?.playing) return;
  S.playing = false; native.keepScreenOn(false); button();
}
/** Eén keer tekenen, zonder te gaan spelen. */
function need() { if (S && !S.held) S.raf ||= requestAnimationFrame(tick); }
function tick(ts) {
  if (!S) return;
  S.raf = 0;
  const dt = S.last ? Math.min(.1, (ts - S.last) / 1000) : 0; S.last = ts; // na een hapering niet vooruitspringen
  if (S.mix) S.mix.k = Math.min(1, S.mix.k + dt / S.mix.s);
  if (S.playing && !S.grab) S.f += dt;
  if (S.f >= S.R.dur && S.playing) { S.f = S.R.dur; frame(); return finish(); }
  frame();
  if (S.playing || S.mix) S.raf = requestAnimationFrame(tick); else S.last = 0;
}
function finish() {
  pause(); S.ended = true; S.look = { b: 0, p: 0, z: 0 };
  panel(); $('#tk-behind').hidden = true;
  blend(1.8); need();
}
/** Van het huidige beeld rustig overlopen naar het nieuwe. */
function blend(s) { if (S.cam && !SLOW()) S.mix = { from: S.cam, k: 0, s }; S.last = 0; }

function frame() {
  const { R, path, lay: L, map } = S;
  S.draws++;
  const t = S.t = F.toTrack(R.parts, S.f), o = path.at(t, S.o);
  if (L) {
    L.now = (t - path.a) / 1000;
    L.dots = [{ x: o.x, y: o.y, h: o.h, fill: '#CAFC03' }];
    if (S.race) { const q = S.race.path.at(S.race.g.twin(t), S.o2); L.dots.unshift({ x: q.x, y: q.y, h: q.h, fill: '#FFFFFF', r: 13 }); S.old.now = (S.race.g.twin(t) - S.race.path.a) / 1000; }
  }
  let c = S.ended ? over() : follow();
  if (S.mix) {
    const a = S.mix.from, k = S.mix.k * S.mix.k * (3 - 2 * S.mix.k), m = {};
    for (const q of ['x', 'y', 'z', 'pitch', 'zoom', 'pt', 'pb']) m[q] = a[q] + (c[q] - a[q]) * k;
    m.bearing = a.bearing + F.wrap(c.bearing - a.bearing) * k;
    if (S.mix.k >= 1) S.mix = null; else c = m;
  }
  S.cam = c;
  map.jumpTo({ center: [toLon(c.x), toLat(c.y)], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, elevation: c.z * F.EXAG, padding: { top: c.pt, bottom: c.pb, left: 0, right: 0 } });
  map.triggerRepaint();
  hud(t, o);
}
const pads = () => ({ pt: 90, pb: $('#tk-panel').offsetHeight + 24 });
/** Camera achter de skiër, plus wat je zelf gedraaid hebt. */
function follow() {
  const c = { ...F.camera(S.R, S.f), ...S.pad }, l = S.look;
  if (!l.b && !l.p && !l.z) return c;
  c.bearing += l.b; c.zoom = Math.max(11.5, Math.min(17, c.zoom + l.z));
  const up = F.climb(S.T.dem, c.x, c.y, c.z, c.bearing, c.zoom, S.map.getContainer().clientHeight);
  c.pitch = Math.max(0, Math.min(70, 84 - up, c.pitch + l.p));
  return c;
}
/** Aan het eind: het hele stuk in beeld, in de richting waarin je ging. Zo hoeft de camera niet om te draaien. */
function over() {
  if (S.fin && S.fin.c === S.c && S.fin.pb === S.pad.pb) return turned(S.fin);
  const p = S.path, b = new M.ML.LngLatBounds(); let z = 0;
  for (let k = 0; k < p.n; k += 3) { b.extend([toLon(p.x[k]), toLat(p.y[k])]); z += p.h[k]; }
  const n = p.n - 1, B = S.kind === 'dag' ? M.uphill(S.map) : Math.atan2(p.x[n] - p.x[0], p.y[n] - p.y[0]) * 180 / Math.PI, m = b.getCenter();
  const x = toX(m.lng), y = toY(m.lat), dx = b.getEast() - b.getWest(), dy = b.getNorth() - b.getSouth(), C = S.map.getContainer(), W = C.clientWidth - 70, H = C.clientHeight - S.pad.pt - S.pad.pb - 70, th = B * Math.PI / 180, w = dx * MX, h = dy * MY;
  const across = Math.abs(w * Math.cos(th)) + Math.abs(h * Math.sin(th)), along = Math.abs(w * Math.sin(th)) + Math.abs(h * Math.cos(th));
  const need = Math.max(across / W, along * .95 / Math.max(120, H), 1.2), zoom = Math.min(15.4, Math.log2(40075016 * .68 / 512 / need));
  const mid = z / Math.ceil(p.n / 3), up = F.climb(S.T.dem, x, y, mid, B, zoom, C.clientHeight);
  S.fin = { c: S.c, x, y, z: mid, bearing: B, zoom, pitch: Math.max(20, Math.min(48, 82 - up)), ...S.pad };
  return turned(S.fin);
}
const turned = c => (S.look.b || S.look.p || S.look.z ? { ...c, bearing: c.bearing + S.look.b, zoom: Math.max(10.5, Math.min(17, c.zoom + S.look.z)), pitch: Math.max(0, Math.min(66, c.pitch + S.look.p)) } : c);

// ---------- zelf rondkijken ----------
function touch(t) {
  const P = new Map(); let d0 = 0, z0 = 0;
  const span = () => { const [a, b] = [...P.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  t.addEventListener('pointerdown', e => { t.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (P.size === 2) { d0 = span(); z0 = S?.look.z || 0; } });
  t.addEventListener('pointermove', e => {
    const p = P.get(e.pointerId); if (!p || !S?.R) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (P.size === 1) { S.look.b = F.wrap(S.look.b - dx * .45); S.look.p = Math.max(-60, Math.min(40, S.look.p - dy * .25)); }
    else if (P.size === 2 && d0) S.look.z = Math.max(-3, Math.min(2, z0 + Math.log2(span() / d0)));
    S.mix = null; $('#tk-behind').hidden = false; need();
  });
  for (const n of ['pointerup', 'pointercancel']) t.addEventListener(n, e => { P.delete(e.pointerId); d0 = 0; });
  t.addEventListener('wheel', e => { if (!S?.R) return; S.look.z = Math.max(-3, Math.min(2, S.look.z - e.deltaY / 400)); $('#tk-behind').hidden = false; need(); }, { passive: true });
}

// ---------- cijfers en knoppen ----------
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const shield = s => (s.type === 'lift' ? `<span class="shield lift">${liftIcon(s.kind)}</span>` : `<span class="shield ${s.main?.diff || 'route'}">${esc(s.main?.r || '') || I.peak}</span>`);
const label = s => (s.type === 'lift' ? esc(s.name) : esc(bare(s.name, s.main?.r)));
const osm = () => `<span class="osm">${K.source(S.map)}</span>`;
function panel() {
  const p = $('#tk-panel'), s = S.c.seg, on = K.isOpen(S.ended ? 'tk-eind' : 'terugkijken');
  p.className = 'tk-panel' + (S.ended ? ' end' : '') + (on ? '' : ' dicht');
  if (S.ended) { const [h, b] = S.race ? raceEnd() : end(); p.innerHTML = osm() + K.grip('tk-eind', on, `<h2 class="g">${h}</h2>`) + (on ? b : ''); } else if (!on) { // smal: afspelen en snelheid
    p.innerHTML = osm() + `<div class="tk-klein"><button data-act="toggle" id="tk-play"></button>${K.grip('terugkijken', false, '<div class="tk-v"><b id="tk-v">0</b><span>km/u</span></div><b class="mono g" id="tk-t"></b>')}</div>`;
    button();
  } else {
    p.innerHTML = osm() + K.grip('terugkijken', true, `<div class="tk-v"><b id="tk-v">0</b><span>km/u</span></div><div class="tk-n"><div><b id="tk-z"></b><span>hoogte</span></div><div><b id="tk-d"></b><span>${s ? 'afstand' : 'geskied'}</span></div><div><b id="tk-t"></b><span>${s ? 'tijd' : 'klok'}</span></div></div>`, false, 'tk-hud') + `
      <div class="tk-prof" id="tk-prof" role="slider" tabindex="0" aria-label="Plek in de opname" aria-valuemin="0" aria-valuemax="100"><div class="base">${prof()}</div><div class="done">${prof()}</div><i></i></div>
      <div class="tk-ctl"><div class="grp"><button data-act="prev" aria-label="Vorige afdaling">${I.prev}</button><button data-act="toggle" id="tk-play"></button><button data-act="nextrun" aria-label="Volgende afdaling">${I.skip}</button></div>
      <div class="grp sp" role="group" aria-label="Snelheid">${F.SPEEDS.map(n => `<button data-act="speed" data-n="${n}" aria-pressed="${n === S.speed}">${n}x</button>`).join('')}</div></div>`;
    slide($('#tk-prof')); button();
  }
  S.seen = {}; S.pad = pads();
}
function button() { const b = $('#tk-play'); if (!b) return; b.innerHTML = S.playing ? I.pause : I.play; b.setAttribute('aria-label', S.playing ? 'Pauze' : 'Speel af'); }
const put = (id, v) => { if (S.seen[id] === v) return; S.seen[id] = v; const e = document.getElementById(id); if (e) e.textContent = v; };
function hud(t, o) {
  const s = S.c.seg, p = S.path;
  if (!S.ended && $('#tk-prof')) {
    const k = (t - p.a) / (S.c.b - p.a), w = $('#tk-prof'), done = w.children[1], bar = w.children[2];
    done.style.clipPath = `inset(0 ${(100 - k * 100).toFixed(2)}% 0 0)`; bar.style.transform = `translateX(${(k * w.clientWidth).toFixed(1)}px)`;
  }
  const now = performance.now();
  if (S.skip || S.playing && now - (S.hudAt || 0) < 95 && S.f < S.R.dur) return; // cijfers tien keer per seconde is al sneller dan je leest
  S.hudAt = now;
  if (!S.c.seg && S.map.getLayer('run')) rest();
  title();
  if (S.ended) return;
  const at = s || S.A.segments[seg(t)]; // nooit harder dan de topsnelheid eronder: losse gps-pieken tellen daar ook niet
  put('tk-v', num(Math.min(o.v, at.type === 'run' ? at.top : 99) * 3.6)); put('tk-z', num(o.z) + ' m');
  let d = o.d - S.d0;
  if (!s) { const i = seg(t), q = S.A.segments[i]; d = S.ski[i] + (q?.type === 'run' ? Math.max(0, Math.min(q.dist, o.d - p.at(q.t0).d)) : 0); }
  put('tk-d', km(Math.max(0, d))); put('tk-t', s ? mmss(Math.max(0, (t - s.t0) / 1000)) : hm(t));
  if ($('#tk-prof')) $('#tk-prof').setAttribute('aria-valuenow', Math.round((t - p.a) / (S.c.b - p.a) * 100)); $('#tk-prof')?.setAttribute('aria-valuetext', `${hm(t)}, ${num(o.z)} meter`);
}
function seg(t) { const l = S.A.segments; let i = 0; while (i < l.length - 1 && l[i + 1].t0 <= t) i++; return i; }
/** Bovenbalk: waar ben je, en wat is er bijzonder aan dit moment. */
function title(force) {
  const s = S.c.seg || S.A.segments[seg(S.t ?? S.c.a)], runs = S.A.stats.runs, part = S.R.parts.find(p => S.t < p.t1) || S.R.parts.at(-1);
  let note = '';
  if (S.race && !S.ended && S.race.g.blind(S.t)) note = `<span class="tag soft">Geen gps</span>`;
  else if (S.race && !S.ended) { const g = S.race.g.gap(S.t ?? S.c.a); note = `<span class="tag ${Math.abs(g) < .5 ? '' : g > 0 ? 'ok' : 'warn'}">${Math.abs(g) < .5 ? 'Gelijk' : `${num(Math.abs(g), 1)} s ${g > 0 ? 'voor' : 'achter'}`}</span>`; }
  else if (!S.ended && S.o.gap) note = `<span class="tag soft">Geen gps</span>`;
  else if (!S.ended && part.fast) note = `<span class="tag soft">Versneld</span>`;
  const sub = s.type === 'still' ? `${dur(s.dur)} stil` : s.type === 'lift' ? `Lift, ${hm(s.t0)}` : S.race ? `Tegen ${S.race.label}` : `Afdaling ${s.no} van ${runs}, ${hm(s.t0)}`;
  const h = (s.type === 'still' ? `<span class="shield lift">${I.still}</span>` : shield(s)) + `<div class="g"><b>${s.type === 'still' ? 'Pauze' : label(s)}</b><span class="small">${sub}</span></div>`;
  if (force || h !== S.name) { S.name = h; $('#tk-name').innerHTML = h; }
  if (force || note !== S.note) { S.note = note; $('#tk-note').innerHTML = note; }
}
/** Plek van de labels op het scherm, na elk getekend beeld. */
function labels() {
  if (!S?.lay) return;
  const set = (e, q, dy) => { if (!e) return; const p = q?.x != null && S.lay.project(q.x, q.y, q.h); e.style.transform = p && !p.near && !(S.ended && e.classList.contains('tk-who')) && p.x > -200 && p.x < 800 ? `translate(${p.x.toFixed(1)}px, ${(p.y - dy).toFixed(1)}px) translate(-50%, ${dy < 0 ? 0 : -100}%)` : 'translate(-999px, 0)'; };
  set($('#tk-top'), S.top, 12);
  if (S.race) { set($('#tk-me'), S.o, 19); set($('#tk-them'), S.o2, -17); /* eronder, zodat het jouw stip niet afdekt */ }
}

// ---------- hoogteprofiel als schuif ----------
function prof() {
  const p = S.path, W = 340, H = 46; let lo = Infinity, hi = -Infinity;
  for (const z of p.z) { if (z < lo) lo = z; if (z > hi) hi = z; }
  const st = Math.max(1, Math.floor(p.n / 340)), y = z => (4 + (hi - z) / Math.max(30, hi - lo) * (H - 10)).toFixed(1); let d = '';
  for (let k = 0; k < p.n; k += st) d += `${k ? 'L' : 'M'}${(k / (p.n - 1) * W).toFixed(1)} ${y(p.z[k])}`;
  d += `L${W} ${y(p.z[p.n - 1])}`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${d}V${H}H0Z"/><path class="l" d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
}
function seek(t) { S.f = F.toFilm(S.R.parts, Math.max(S.c.a, Math.min(S.c.b, t))); if (S.f > S.R.dur - .02) S.f = S.R.dur - .02; S.hudAt = 0; need(); }
function slide(e) {
  const at = ev => { const b = e.getBoundingClientRect(); seek(S.c.a + Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width)) * (S.c.b - S.c.a)); };
  e.addEventListener('pointerdown', ev => { e.setPointerCapture(ev.pointerId); S.grab = true; blend(.25); at(ev); });
  e.addEventListener('pointermove', ev => { if (S.grab) at(ev); });
  for (const n of ['pointerup', 'pointercancel']) e.addEventListener(n, () => { S.grab = false; });
  e.addEventListener('keydown', ev => { const s = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (s) { ev.preventDefault(); seek(S.t + s * (S.c.b - S.c.a) / 50); } });
}

// ---------- einde ----------
const foot = () => `<div class="tk-end"><button class="btn" data-act="again">${I.again}Opnieuw</button>${next() == null ? `<button class="btn" data-act="back">Naar de dag</button>` : `<button class="btn pri" data-act="follow">${I.skip}Volgende</button>`}</div><div class="tk-end">${S.kind === 'lift' ? '' : `<button class="btn" data-act="deel">${I.share}Delen</button>`}<button class="btn" data-act="insta">Insta360</button></div>`;
const next = () => (S.kind === 'dag' ? null : F.neighbour(S.A, S.c.seg.t1 - 1, 1));
function end() {
  const f = S.facts, T = S.A.stats;
  if (!f) return ['De hele dag', `<div class="nums c3">${fig(num(T.runs), '', 'afdalingen')}${fig(num(T.drop), 'm', 'gedaald')}${fig(num(T.dist / 1000, 1), 'km', 'op de ski\'s')}${fig(kmh(T.top), 'km/u', 'top')}${fig(num(T.lifts), '', T.lifts === 1 ? 'lift' : 'liften')}${fig(num(T.maxAlt), 'm', 'hoogste punt')}</div>${foot()}`];
  if (f.type === 'lift') return [f.dz < 0 ? 'Beneden' : 'Boven', `<div class="nums c3">${fig(dur(f.dur), '', 'duur')}${fig(num(Math.abs(f.dz)), 'm', f.dz < 0 ? 'omlaag' : 'omhoog')}${fig(kmh(f.avg), 'km/u', 'gemiddeld')}</div>${foot()}`];
  return ['Beneden', `<div class="nums c3">${fig(kmh(f.top), 'km/u', 'top')}${fig(kmh(f.avg), 'km/u', 'gemiddeld')}${fig(num(f.drop), 'm', 'gedaald')}${fig(mmss(f.dur), '', f.stops > 20 ? `duur, ${mmss(f.stops)} stil` : 'duur')}${fig(num(f.dist / 1000, 1), 'km', 'afstand')}${fig(f.steep ? num(f.steep.pct) : '–', f.steep ? '%' : '', 'steilste 100 m')}</div>${foot()}`];
}
function raceEnd() {
  const { g, s, label: l } = S.race, d = g.tb - g.ta, eq = Math.abs(d) < .5, me = S.c.seg;
  const row = (n, a, b) => `<tr><th>${n}</th><td>${a}</td><td>${b}</td></tr>`;
  return [eq ? 'Even snel' : `${num(Math.abs(d), 1)} s ${d > 0 ? 'sneller' : 'langzamer'}`, `<p class="small">Over de ${km(g.len)} die beide ritten samen hebben.</p>
    <table class="tk-vs"><thead><tr><td></td><th><i class="dot"></i>${hm(me.t0)}</th><th><i class="dot w"></i>${esc(l)}</th></tr></thead><tbody>${row('Tijd', mmss(Math.round(g.ta)), mmss(Math.round(g.tb)))}${g.sa > 5 || g.sb > 5 ? row('Waarvan stil', mmss(g.sa), mmss(g.sb)) : ''}${row('Top', kmh(me.top) + ' km/u', kmh(s.top) + ' km/u')}</tbody></table>
    <div class="tk-end"><button class="btn" data-act="again">${I.again}Opnieuw</button><button class="btn" data-act="race">${I.flag}Andere rit</button></div><div class="tk-end"><button class="btn pri" data-act="deel">${I.share}Delen</button><button class="btn" data-act="norace">Stop race</button></div>`];
}

// ---------- racen tegen jezelf ----------
/** Eerdere en latere ritten op dezelfde piste, over alle dagen. Per dag blijft een korte lijst bewaard. */
async function rides() {
  const T = S.T, out = [];
  for (const t of native.listTracks()) {
    if (native.state().id === t.id) continue; // de lopende dag komt pas mee als hij klaar is
    const k = `runs:${t.id}:${t.bytes}:${T.VERSION}`; let l = store.get(k);
    if (!l) {
      l = F.runIndex(t.id === S.id ? S.A : await T.run(T.parse(native.readTrack(t.id, 0)), T));
      for (const q of Object.keys(localStorage)) if (q.startsWith(`runs:${t.id}:`)) store.del(q);
      store.set(k, l); await new Promise(r => setTimeout(r));
    }
    out.push(...l.map(r => ({ ...r, id: t.id })));
  }
  return out;
}
const when = t => `${dayName(t).replace(/^\S+ /, '')}, ${hm(t)}`;
async function raceMenu() {
  pause();
  const me = my, a = S, head = `<div class="head"><h1>Race tegen jezelf</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>`;
  modal(head + '<p>Je ritten op deze piste zoeken</p>');
  const list = await rides(); if (me !== my || a !== S || $('#modal').hidden) return;
  const mine = F.runIndex(S.A).find(r => r.i === S.c.what), l = mine ? F.rivals(mine, list) : [];
  S.list = l;
  modal(head + (l.length ? `<p style="margin-bottom:10px">Kies een andere rit op <b>${label(S.c.seg)}</b>. Beide ritten starten op dezelfde plek.</p><div class="list">${l.map((r, i) => `<button class="item" data-act="pickrace" data-n="${i}"><span class="g"><b>${when(r.t0)}</b><span class="small">top ${kmh(r.top)} km/u, ${km(r.dist)}</span></span><b class="mono">${mmss(r.dur)}</b>${I.next.replace('<svg', '<svg class="ico"')}</button>`).join('')}</div>` : `<section class="card"><h2>Nog geen tweede rit</h2><p style="margin-top:6px">Ski deze piste nog een keer met de opname aan. Dan kun je hier tegen jezelf racen.</p></section>`));
}
async function pickRace(b) {
  const r = S.list[+b.dataset.n], T = S.T, me = my, A = r.id === S.id ? S.A : await T.run(T.parse(native.readTrack(r.id, 0)), T);
  if (me !== my) return;
  const s = A.segments[r.i], g = F.race({ A: S.A, s: S.c.seg }, { A, s });
  if (!g) { toast('Deze rit loopt te ver naast jouw lijn om eerlijk te racen.'); return; }
  closeModal();
  const c = { ...S.c, a: Math.max(S.A.points.t[0], g.a0 - F.LEAD), b: g.a1 };
  open(c, { id: r.id, i: r.i, g, s, A, label: when(r.t0), path: new F.Path(A, s.t0, s.t1).ground(T.dem) });
  play();
}

// ---------- knoppen ----------
export function back() { if (K.clean(false)) return; if (!closeModal()) go('dag/' + (S?.id || location.hash.split('/')[1])); }
export const acts = {
  ...dagen.exportActs, back,
  toggle() { if (S.playing) pause(); else play(); },
  again() { S.look = { b: 0, p: 0, z: 0 }; $('#tk-behind').hidden = true; play(); },
  follow() { const n = next(); if (n != null) jump(n); },
  nextrun() {
    if (S.kind === 'dag') { const n = F.neighbour(S.A, S.t, 1); if (n != null) { blend(.6); seek(S.A.segments[n].t0 - F.LEAD); } return; }
    const n = next(); if (n == null) toast('Dit was de laatste afdaling.'); else jump(n);
  },
  prev() { // eerst naar het begin, zoals bij muziek; nog een keer is de vorige
    const s0 = S.kind === 'dag' ? S.A.segments[seg(S.t)].t0 : S.c.a;
    if (S.t - s0 > 12000) { blend(.6); return seek(s0 - (S.kind === 'dag' ? F.LEAD : 0)); }
    const n = F.neighbour(S.A, s0, -1);
    if (n == null) return seek(S.c.a);
    if (S.kind === 'dag') { blend(.6); seek(S.A.segments[n].t0 - F.LEAD); } else jump(n);
  },
  speed(b) {
    S.speed = S.picked[S.kind] = +b.dataset.n; const t = S.t ?? S.c.a;
    film(); S.f = F.toFilm(S.R.parts, t); blend(.8); need();
    document.querySelectorAll('.tk-ctl .sp button').forEach(x => x.setAttribute('aria-pressed', x === b));
  },
  behind() { S.look = { b: 0, p: 0, z: 0 }; $('#tk-behind').hidden = true; blend(.7); need(); },
  insta() { pause(); dagen.exportSeg(S.c.seg); },
  deel() { pause(); const r = S.race; dagen.share(S.id, r ? `${S.c.what}~${r.id}~${r.i}` : S.c.what, `terug/${S.id}/${S.c.what}`); },
  race: raceMenu, pickrace: pickRace,
  norace() { open(F.clip(S.A, S.c.what)); play(); },
};
/** Voor het filmpje: beeld voor beeld tekenen in plaats van op de klok. */
export const _hold = () => { S.held = true; pause(); cancelAnimationFrame(S.raf); S.raf = 0; };
export const _frame = (f, dt = 1 / 30, skip = false) => { S.hudAt = 0; S.skip = skip; if (S.mix) S.mix.k = Math.min(1, S.mix.k + dt / S.mix.s); S.f = Math.min(f, S.R.dur); frame(); };
export const _finish = finish;

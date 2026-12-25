// Sneeuwkaart: verwacht, radar en wat er ligt, als kleurvlak onder de pisten. Wordt pas geladen als je hem opent; dicht = niets ophalen, niets tekenen.
import { I, esc, num, every, put } from './ui.js';
import * as M from './map.js';
import * as G from './geosphere.js';
import * as R from './sneeuwreken.js';
import * as live from './live.js';
import { D, searchItems } from './data.js';
import { dist } from './geo.js';
import * as K from './klap.js';

// Kleuren: één reeks van weinig naar veel. Licht: hoe donkerder hoe meer. Donker: hoe lichter hoe meer.
const RAMP = { light: ['#BFEDEA', '#86D6DE', '#4FB3D2', '#3F86C6', '#5560BC', '#6E3FA8', '#7A1F86', '#4A0A4C'], dark: ['#1F4E63', '#236F8C', '#2F8FB8', '#5AA6DC', '#8DB4F0', '#B9BEF7', '#DCCFFB', '#FBEFFF'] };
const RAIN = { light: ['#F2C879', '#E09A2B', '#B86A00', '#7A4300'], dark: ['#6B4A12', '#A06F14', '#D69A2C', '#FFCF70'] }, ICE = { light: '#D1126B', dark: '#FF5FA8' };
const GROW = { light: ['#A9DDE6', '#4FB3D2', '#3F75C4', '#5E45AE', '#4A0A4C'], dark: ['#1F5A70', '#2F8FB8', '#7FB2F0', '#C3C2F9', '#FBEFFF'] }, MELT = { light: ['#F2C879', '#DB8F1F', '#A65A00', '#653600'], dark: ['#5E4212', '#A06F14', '#DFA136', '#FFD98C'] };
const STEPS = { nwp: [1, 5, 10, 20, 30, 50, 75, 100], sg: [1, 10, 25, 50, 100, 150, 200, 300], snow: [.2, 1, 2, 4, 6, 10], rain: [.2, 1, 3, 6], grow: [2, 10, 25, 50, 100], melt: [2, 10, 25, 50] };
const SNOW6 = [0, 1, 2, 3, 5, 7], OP = { light: .8, dark: .84 }, S = 12;
const TABS = { nwp: 'Verwacht', now: 'Radar', sg: 'Ligt er nu' };

let map = null, box = null, tab = 'nwp', diff = false, far = false, stopEvery = null, turn = 0, timer = null;
let entry = {}, failed = {}, busy = {}, heights = null, hgt = null;   // per stand: bewaard raster en laatste poging
let run = null, pos = { nwp: 5, far: 6, now: 0, sg: 0 }, touched = {};        // run = de rekenreeks bij "nu"
const key = () => (tab === 'nwp' && far ? 'far' : tab); // 'far' = verder dan 48 uur, grover model
let paint = null, cv = null, pin = null, hit = null, dem = null, drawnKey = '';
const mode = () => (M.darkMap(map) ? 'dark' : 'light');
export const isOpen = () => !!map;

export function open(m, root, stand) {
  if (map) { if (stand) pick(stand); return; }
  map = m; failed = {}; touched = {}; drawnKey = '';
  if (stand && TABS[stand]) tab = stand;
  box = Object.assign(document.createElement('div'), { className: 'over snw' });
  box.dataset.veeg = '';
  box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Sneeuwkaart');
  box.innerHTML = `<div class="sn-t" role="group" aria-label="Soort kaart">${Object.entries(TABS).map(([k, n]) => `<button data-sn="tab" data-k="${k}">${n}</button>`).join('')}</div><button class="sn-x" data-sn="close" aria-label="Sneeuwkaart sluiten">${I.x}</button>
    <div class="sn-h"></div><div class="sn-l"></div>
    <div class="sn-c"><button class="sn-p" data-sn="play"></button><input type="range" min="0" step="1" aria-label="Tijd"></div><div class="sn-b"></div><p class="sn-s"></p>`;
  box.addEventListener('click', onClick);
  box.querySelector('input').addEventListener('input', e => { stop(); go(+e.target.value); });
  mount(root);
  map.on('style.load', restyle);
  document.addEventListener('visibilitychange', onVis);
  stopEvery = every(60e3, tick); // staat stil met het scherm uit
  pick(tab);
  room();
}
/** Kaartlagen open: zolang alleen de smalle balk. Wat je zelf koos (in- of uitgeklapt) blijft bewaard en komt daarna terug. */
let tight = false;
export function squeeze(on) { if (!map || on === tight) return; tight = on; render(); room(); }
const wideOpen = () => !tight && K.isOpen('sneeuw');
/** Het midden van de kaart hoort boven het paneel. */
function room() { map.easeTo({ padding: { top: 0, right: 0, left: 0, bottom: K.isClean() ? 0 : wideOpen() ? 250 : 110 }, duration: 300 }); }
/** Paneel in- of uitgeklapt, of alle knoppen weg: opnieuw tekenen en de kaart meer ruimte geven. */
export function klapped() { if (map) { render(); room(); } }
addEventListener('firn.klap', e => { if (e.detail.key === 'sneeuw') klapped(); });
/** Voor de schone kaart: tijdstip en bron. */
let said = { time: '', src: '' };
export const brief = () => said;
/** Het kaartscherm tekent zijn knoppen soms opnieuw: dan het paneel terugzetten. */
export function mount(root) { if (map && box.parentNode !== root) root.append(box); }
export function close() {
  if (!map) return false;
  stop(); stopEvery(); turn++;
  map.off('style.load', restyle); document.removeEventListener('visibilitychange', onVis);
  unpin();
  for (const l of ['snst', 'snow']) if (map.getLayer(l)) map.removeLayer(l);
  for (const s of ['snst', 'snow']) if (map.getSource(s)) map.removeSource(s);
  map.easeTo({ padding: { top: 0, right: 0, left: 0, bottom: 0 }, duration: 0 });
  tight = false; document.body.style.removeProperty('--snh');
  box.remove(); map = box = cv = paint = run = null; entry = {};
  return true;
}
function onVis() { if (document.hidden) stop(); else tick(); }
/** Elke minuut dat de kaart in beeld is: is er een nieuwe run, en klopt "nu" nog? Meestal kost dit niets. */
function tick() { if (timer) return; fetchTab(); prepare(); render(); }
function pick(k) { stop(); tab = k; unpin(); fetchTab(); prepare(); render(); }

async function fetchTab(force) {
  const k = key(), my = turn;
  if (entry[k] === undefined) { const e = await G.saved(k); if (my !== turn) return; entry[k] = e; prepare(); render(); }
  if (k === 'sg') live.load('stations').then(() => { if (my === turn && tab === k) { stations(); render(); } });
  if (!heights && k === 'nwp') { hgt ||= fetch('data/hoogte1km.json').then(r => r.json()).catch(() => null); heights = await hgt; if (my !== turn) return; run = null; }
  if (!G.loading(k) && !G.due(k, entry[k], Date.now(), force)) { prepare(); return render(); }
  busy[k] = true; render();
  const { e, error } = await G.load(k, force);
  busy[k] = false;
  if (my !== turn) return;
  if (e && e !== entry[k]) { entry[k] = e; run = null; drawnKey = ''; }
  failed[k] = error;
  if (key() === k) { prepare(); render(); }
}
/** Aantal standen van de schuif en waar hij hoort te staan. */
function prepare() {
  const e = entry[key()], now = Date.now();
  if (!e) return;
  if (tab === 'nwp') {
    const base = Math.round(now / 36e5);
    if (!run || run.base !== base || run.e !== e) {
      const h = !far && heights && (run?.e === e && run.h || R.cellHeights(e.g, heights)), s = far ? R.farSeries(e.g, now) : R.series(e.g, h, now);
      // schuif blijft op hetzelfde tijdstip staan als "nu" een uur opschuift
      if (run?.e === e && touched[key()] && s.ends.length) pos[key()] = Math.max(0, s.ends.findIndex(t => t >= run.ends[pos[key()]]));
      run = { ...s, base, e, h }; drawnKey = '';
    }
    if (pos[key()] >= run.ends.length) pos[key()] = Math.max(0, run.ends.length - 1);
  } else if (tab === 'now') {
    const c = R.current(e.g, now);
    if (!touched.now || pos.now < c) pos.now = Math.max(0, c);
  } else if (!touched.sg || pos.sg >= e.g.t.length) pos.sg = e.g.t.length - 1;
}
/** Laagste en hoogste stand die nog zin heeft. */
function range() {
  const e = entry[key()]; if (!e) return null;
  if (tab === 'nwp') return run?.ends.length ? [0, run.ends.length - 1] : null;
  if (tab === 'now') { const c = R.current(e.g, Date.now()); return c < 0 ? null : [c, e.g.t.length - 1]; }
  return [diff ? 1 : 0, e.g.t.length - 1];
}
function go(p) { const r = range(); if (!r) return; pos[key()] = Math.max(r[0], Math.min(r[1], p)); touched[key()] = true; render(); }
function play() {
  if (timer) { stop(); return render(); }
  const r = range(); if (!r) return;
  if (pos[key()] >= r[1]) go(r[0]);
  timer = setInterval(() => { const q = range(); if (!q || pos[key()] >= q[1]) { stop(); return render(); } go(pos[key()] + 1); }, key() === 'nwp' ? 420 : 700);
  render();
}
function stop() { clearInterval(timer); timer = null; }

function onClick(ev) {
  const b = ev.target.closest('[data-sn]'); if (!b) return;
  const a = b.dataset.sn;
  if (a === 'close') dispatchEvent(new CustomEvent('firn.snow', { detail: 'close' }));
  else if (a === 'tab') pick(b.dataset.k);
  else if (a === 'play') play();
  else if (a === 'to') { stop(); if (tab === 'nwp') wide(b.dataset.far === '1'); go(+b.dataset.p); }
  else if (a === 'diff') { stop(); diff = b.dataset.v === '1'; const r = range(); if (r && pos.sg < r[0]) pos.sg = r[0]; render(); }
  else if (a === 'retry') fetchTab(true);
}

/** Wisselen tussen fijn (48 uur) en grof (7 dagen). */
function wide(on) { if (far === on) return; far = on; run = null; if (on) touched.far = false; fetchTab(); prepare(); }

// ---------- paneel ----------
const chip = (p, n, on, off, f = 0) => `<button data-sn="to" data-far="${f}" data-p="${p}" aria-pressed="${on}" ${off ? 'disabled' : ''}>${n}</button>`;
function render() {
  if (!map || document.hidden) return;
  const e = entry[key()], r = range(), now = Date.now(), p = pos[key()], $ = s => box.querySelector(s);
  for (const b of box.querySelectorAll('.sn-t button')) b.setAttribute('aria-pressed', b.dataset.k === tab);
  const on = wideOpen();
  let head, sub = '', chips = '', src = '', kind = '', time = '';
  box.classList.toggle('mini', !on);
  const old = e && now > G.SETS[key()].next(e.g, e) + (tab === 'now' ? 20 * 60e3 : 2 * 36e5);
  if (!r) {
    head = busy[key()] || e === undefined ? 'Laden' : !navigator.onLine ? 'Geen internet' : e ? 'Kaart is te oud' : 'Niet gelukt';
    sub = busy[key()] || e === undefined ? `Even geduld, ${G.SETS[key()].mb} MB.` : !navigator.onLine ? (e ? `De bewaarde kaart van ${R.moment(e.g.ref || e.at, now)} is te oud.` : 'Er is nog geen kaart bewaard. Open dit een keer met bereik.') : 'De bron gaf geen bruikbaar antwoord.';
    if (!busy[key()] && e !== undefined && navigator.onLine) chips = '<button data-sn="retry">Opnieuw proberen</button>';
  } else if (tab === 'nwp') {
    head = far ? `Verse sneeuw tot en met ${R.dayName(run.ends[p] - 36e5, now)}` : `Verse sneeuw tot ${R.moment(run.ends[p], now)}`;
    chips = [6, 12, 24, 48].map(h => chip(h - 1, `+${h}u`, !far && p === h - 1, !far && h > run.ends.length)).join('') + chip(6, '7 dgn', far, 0, 1);
    if (far) sub = `<b>Grof model</b>, vakken van 7 km. Na 3 dagen onzeker`;
    src = `Vanaf nu. Nagekeken ${R.moment(e.at, now)}${far ? '' : `, berekening van ${R.moment(e.g.ref, now)}`}`;
  } else if (tab === 'now') {
    const t = e.g.t[p], st = e.g.t[1] - e.g.t[0];
    head = `Neerslag ${R.clock(t - st)} tot ${R.clock(t)}`;
    chips = [0, 1, 2, 3].map(h => { const q = h === 3 ? r[1] : r[0] + h * 4; return chip(q, h === 3 ? 'Eind' : h ? `+${h} u` : 'Nu', p === q && !(h === 3 && r[1] === r[0]), h && h < 3 && q > r[1]); }).join('');
    src = `Nagekeken ${R.moment(e.at, now)}, radar van ${R.moment(e.g.ref, now)}`;
  } else {
    const d = R.date(e.g.t[p]);
    head = diff ? `Erbij of eraf op ${d}` : `Sneeuwhoogte ${d}`;
    chips = `<button data-sn="diff" data-v="0" aria-pressed="${!diff}">Hoogte</button><button data-sn="diff" data-v="1" aria-pressed="${diff}">Verschil per dag</button>`;
    const st = stationList(), last = p === e.g.t.length - 1, er = last && !diff && R.against(e.g, p, st);
    src = er ? `Model, zit nu gemiddeld ${num(er.abs)} cm naast ${er.n} meetstations` : 'Model, geen meting';
    if (last && st.length) sub = `Cijfers: gemeten${diff ? ' in 24 uur' : ''}, ${R.moment(Math.max(...st.map(s => s.t)), now)}`;
  }
  if (r && old) sub = `${I.warn}<b>${navigator.onLine ? 'Verouderd' : 'Geen internet'}</b>, laatst bewaarde kaart`;
  else if (r && busy[key()]) sub = 'Nieuwe kaart wordt opgehaald';
  if (r) [kind, time] = tab === 'nwp' ? ['Verse sneeuw', `Tot ${far ? R.dayName(run.ends[p] - 36e5, now) : R.moment(run.ends[p], now)}`] : tab === 'now' ? ['Neerslag', head.replace('Neerslag ', '')] : [diff ? 'Erbij of eraf' : 'Sneeuwhoogte', R.date(e.g.t[p])];
  put($('.sn-h'), K.grip('sneeuw', on, `<span class="g"><b>${on || !r ? head : time}</b><span>${on || !r ? sub : old ? sub : kind}</span></span>`));
  said = { time: r ? `${kind} ${time.charAt(0).toLowerCase()}${time.slice(1)}` : head, src: far && tab === 'nwp' ? 'Open-Meteo' : 'GeoSphere Austria' };
  dispatchEvent(new Event('firn.snowtime'));
  put($('.sn-l'), r ? legend() : '');
  put($('.sn-b'), chips);
  put($('.sn-p'), timer ? I.still : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3l15 9-15 9z"/></svg>');
  $('.sn-p').setAttribute('aria-label', timer ? 'Stop' : 'Afspelen');
  $('.sn-c').hidden = !r;
  if (r) { const i = $('input'); i.min = r[0]; i.max = r[1]; if (+i.value !== p) i.value = p; i.style.setProperty('--p', `${r[1] > r[0] ? (p - r[0]) / (r[1] - r[0]) * 100 : 0}%`); i.setAttribute('aria-valuetext', head); }
  put($('.sn-s'), `${src && on ? src + '. ' : ''}© ${said.src}, CC BY 4.0. © OpenStreetMap`);
  if (tight) document.body.style.setProperty('--snh', box.offsetHeight + 'px'); // zo hoog moet Kaartlagen erboven beginnen
  draw(r); stations(); if (hit) label();
}
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** Kleur zoals hij op de kaart staat (half doorschijnend op de ondergrond), zodat legenda en kaart kloppen. */
function seen(h) { const a = OP[mode()], b = rgb(mode() === 'dark' ? '#1D242B' : '#F3F7FB'); return `rgb(${rgb(h).map((v, i) => Math.round(v * a + b[i] * (1 - a))).join(' ')})`; }
const dekt = (c, t) => `<div class="sn-k"><span>${t}</span>${c}</div>`;
const strip = (cols, marks, cls = '') => `<div class="sn-r ${cls}">${cols.map((c, i) => `<i style="background-color:${seen(c)}"><em>${marks[i]}</em></i>`).join('')}</div>`;
const short = v => num(v, v % 1 ? 1 : 0);
function legend() {
  const m = mode();
  if (tab === 'now') return dekt(strip(SNOW6.map(i => RAMP[m][i]), STEPS.snow.map(short)), 'Sneeuw<br>cm/uur') + dekt(strip(RAIN[m], STEPS.rain.map(short), 'hatch'), 'Regen<br>mm/uur');
  if (tab === 'sg' && diff) return dekt(strip([...MELT[m]].reverse().concat(GROW[m]), [...STEPS.melt].reverse().map(v => `−${v}`).concat(STEPS.grow.map(v => `+${v}`)), 'div'), 'cm');
  const s = STEPS[tab]; return dekt(strip(RAMP[m], s.map((v, i) => (i === s.length - 1 ? `${v}+` : v))), tab === 'nwp' ? 'ca.<br>cm' : 'cm');
}

// ---------- kleurvlak ----------
function draw(r) {
  const e = entry[key()], sig = r ? [key(), diff, pos[key()], mode(), e.at, run?.base].join() : '';
  if (sig === drawnKey && (!sig || map.getLayer('snow'))) return;
  drawnKey = sig;
  if (!sig) { paint = null; if (map.getLayer('snow')) map.setLayoutProperty('snow', 'visibility', 'none'); return; }
  const g = e.g, { nx, ny } = g, W = nx * S, H = ny * S, m = mode(), p = pos[key()];
  cv ||= document.createElement('canvas');
  if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
  const c2 = cv.getContext('2d'), im = c2.createImageData(W, H), px = new Uint32Array(im.data.buffer), int = h => { const [a, b, c] = rgb(h); return (255 << 24 | c << 16 | b << 8 | a) >>> 0; };
  const F = a => R.fill(a, nx, ny), near = (ok, q) => ok[(ny - 1 - Math.floor(Math.floor(q / W) / S)) * nx + Math.floor(q % W / S)];
  if (tab === 'now') {
    const x = R.radar(g, p), rate = F(x.rate), snow = F(x.snow), ice = F(x.ice);
    paint = { rate, snow, ice };
    const a = R.upscale(rate.f, nx, ny, S), s = R.upscale(snow.f, nx, ny, S), z = R.upscale(ice.f, nx, ny, S), cs = SNOW6.map(i => int(RAMP[m][i])), cr = RAIN[m].map(int), ci = int(ICE[m]), ink = int(m === 'dark' ? '#0A0D10' : '#FFFFFF');
    for (let q = 0; q < px.length; q++) {
      if (!near(rate.ok, q)) continue;
      const k = R.kindOf(s[q], z[q]), stripe = (q % W + Math.floor(q / W)) % S, v = a[q];
      if (k === 'sneeuw' || k === 'mix' && stripe > 3) { const b = R.bin(v, STEPS.snow); if (b >= 0) px[q] = cs[b]; } else {
        const b = R.bin(v, STEPS.rain); if (b < 0) continue;
        px[q] = k === 'ijzel' ? (stripe < 6 ? ci : cr[b]) : k === 'regen' && stripe < 3 ? ink : cr[b]; // regen is altijd gestreept: ook zonder kleur te zien
      }
    }
  } else {
    const v = F(tab === 'nwp' ? run.cm[p] : diff ? R.change(g, p) : R.depth(g, p));
    paint = { v };
    const a = R.upscale(v.f, nx, ny, S), two = tab === 'sg' && diff, st = STEPS[tab], cols = RAMP[m].map(int), up = GROW[m].map(int), dn = MELT[m].map(int);
    for (let q = 0; q < px.length; q++) {
      if (!near(v.ok, q)) continue;
      const b = two ? R.bin(Math.abs(a[q]), a[q] < 0 ? STEPS.melt : STEPS.grow) : R.bin(a[q], st);
      if (b >= 0) px[q] = two ? (a[q] < 0 ? dn : up)[b] : cols[b];
    }
  }
  c2.putImageData(im, 0, 0);
  layer(g);
}
function layer(g) {
  const cor = [[-.5, g.ny - .5], [g.nx - .5, g.ny - .5], [g.nx - .5, -.5], [-.5, -.5]].map(q => R.point(g, ...q)), s = map.getSource('snow');
  if (!map.getLayer('run')) return; // stijl laadt nog; style.load zet hem erop
  if (!s) {
    map.addSource('snow', { type: 'canvas', canvas: cv, animate: false, coordinates: cor });
    map.addLayer({ id: 'snow', type: 'raster', source: 'snow', paint: { 'raster-opacity': OP[mode()], 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'veld'); // onder water, wegen, pisten en namen
    return;
  }
  s.setCoordinates(cor);
  map.setLayoutProperty('snow', 'visibility', 'visible');
  s.play(); map.once('render', () => map?.getSource('snow')?.pause()); // één keer het nieuwe beeld doorgeven, dan weer stil
}
function restyle() { drawnKey = ''; if (map) render(); }

// ---------- meetstations ----------
function stationList() { const a = live.saved('stations')?.data._all || [], now = Date.now(); return a.map(([n, lon, lat, e, hs, d24, t]) => ({ n, lon, lat, e, hs, d24, t })).filter(s => now - s.t < 12 * 36e5); }
function stations() {
  if (!map || !map.getLayer('run')) return;
  const e = entry.sg, on = tab === 'sg' && e && pos.sg === e.g.t.length - 1;
  const f = on ? stationList().filter(s => !diff || s.d24 != null).map(s => ({ type: 'Feature', properties: { v: diff ? `${s.d24 > 0 ? '+' : s.d24 < 0 ? '−' : ''}${Math.abs(Math.round(s.d24))}` : String(Math.round(s.hs)) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) : [];
  const src = map.getSource('snst'), sig = JSON.stringify(f);
  if (src) { if (src.sig !== sig) { src.setData(M.fc(f)); src.sig = sig; } return; }
  if (!f.length) return;
  const dark = M.darkMap(map);
  map.addSource('snst', { type: 'geojson', data: M.fc(f) }); map.getSource('snst').sig = sig;
  map.addLayer({ id: 'snst', type: 'symbol', source: 'snst', layout: { 'text-font': ['Noto Sans Medium'], 'text-field': ['get', 'v'], 'text-size': 14, 'icon-image': 'label', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 5, 3, 5], 'text-allow-overlap': true, 'icon-allow-overlap': true }, paint: { 'text-color': dark ? '#F4F7FA' : '#0A0A0A' } });
}

// ---------- tik voor de waarde ----------
export async function tap(ev) {
  const { lng, lat } = ev.lngLat, f = M.pick(map, ev.point), my = turn, me = hit = { lon: lng, lat, h: null, name: '', y: ev.point.y };
  if (f) { const p = f.properties, q = p.k === 'food' ? p : D.byId[p.id]?.properties; me.name = q?.label || q?.n || ''; }
  label();
  const [items, h] = await Promise.all([f ? [] : searchItems(), height(lng, lat)]);
  if (my !== turn || hit !== me) return;
  me.h = h;
  if (!me.name) { let best = 2500; for (const x of items) if (x.at) { const d = dist([lng, lat], x.at); if (d < best) { best = d; me.name = `Bij ${x.label}`; } } }
  label();
}
async function height(lon, lat) {
  try { if (!dem) { const m = await import('./dem.js'); dem = new m.Dem(m.browserLoader); } await dem.load([lon, lat, lon, lat]); const h = dem.at(lon, lat); return isFinite(h) ? h : null; } catch { return null; }
}
function unpin() { pin?.remove(); pin = null; hit = null; }
/** De tekst bij de tik. Schatting = afgerond en met ca. */
function label() {
  const e = entry[key()], r = range();
  if (!hit || !e || !r || !paint) return pin?.remove(), pin = null;
  const g = e.g, xy = R.locate(g, hit.lon, hit.lat), V = a => R.at(a, g.nx, g.ny, ...xy), now = Date.now(), p = pos[key()];
  let v, when, extra = '';
  if (tab === 'now') {
    const m = V(paint.rate), k = R.kindOf(V({ ...paint.snow, ok: paint.rate.ok }), V({ ...paint.ice, ok: paint.rate.ok })), t = m < 1 ? num(m, 1) : num(m, m < 3 ? 1 : 0);
    v = !isFinite(m) ? 'Geen gegevens' : m < .1 ? 'Droog' : k === 'sneeuw' ? `ca. ${t} cm sneeuw per uur` : k === 'mix' ? `Sneeuw en regen, ${t} mm per uur` : k === 'ijzel' ? `IJzel, ${t} mm per uur` : `${t} mm regen per uur`;
    when = `${R.clock(g.t[p] - (g.t[1] - g.t[0]))} tot ${R.clock(g.t[p])}`;
  } else {
    const c = V(paint.v), a = isFinite(c) ? R.about(c) : 0;
    if (tab === 'nwp') { v = !isFinite(c) ? 'Geen gegevens' : c < 1 ? (c < .2 ? 'Geen verse sneeuw' : 'Minder dan 1 cm') : `ca. ${num(a)} cm vers`; when = far ? `van nu tot en met ${R.dayName(run.ends[p] - 36e5, now)}, grof` : `van nu tot ${R.moment(run.ends[p], now)}`; } else {
      v = !isFinite(c) ? 'Geen gegevens' : diff ? (a ? `ca. ${a > 0 ? '+' : ''}${num(a)} cm` : 'Geen verschil') : c < 1 ? 'Geen sneeuw' : `ca. ${num(a)} cm`;
      when = `model, ${R.date(g.t[p])}`;
      const st = p === g.t.length - 1 && stationList().filter(s => !diff || s.d24 != null).map(s => ({ ...s, km: dist([hit.lon, hit.lat], [s.lon, s.lat]) / 1000 })).sort((x, y) => x.km - y.km)[0];
      if (st) extra = `<span class="m">Gemeten, ${num(st.km, 1)} km verderop op ${num(st.e)} m: <b>${diff && st.d24 > 0 ? '+' : ''}${num(diff ? st.d24 : st.hs)} cm</b></span>`;
    }
  }
  const html = `<b>${v}</b><span>${esc([hit.name, hit.h != null ? `${num(Math.round(hit.h / 10) * 10)} m` : ''].filter(Boolean).join(', '))}</span><span>${when}</span>${extra}`;
  if (!pin) {
    const el = Object.assign(document.createElement('div'), { className: 'sn-pin' }), t = document.createElement('div'); el.append(t);
    const top = hit.y < 290; el.classList.toggle('below', top);
    pin = new M.ML.Marker({ element: el, anchor: top ? 'top' : 'bottom' }).setLngLat([hit.lon, hit.lat]).addTo(map); pin.t = t; pin.h = hit;
  } else if (pin.h !== hit) { pin.remove(); pin = null; return label(); }
  put(pin.t, html);
}
/** Tik op de tekst of de terugknop: eerst de tekst weg. */
export function dismiss() { if (!hit) return false; unpin(); return true; }

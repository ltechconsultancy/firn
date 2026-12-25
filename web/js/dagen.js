// Scherm Dagen: lijst, dagoverzicht en export voor Insta360.
import { $, I, esc, num, km, dur, kmh, fig, toast, store, liftIcon } from './ui.js';
import * as native from './native.js';
import { D, analyser } from './data.js';
import { idsOf } from './analyse.js';
import { R, tick } from './rec.js';
import { AREAS, bare } from './names.js';
import { hm, day as dayName } from './live.js';
import * as M from './map.js';
import * as L from './lagen.js';
import { go, modal, closeModal, _map } from './app.js';
import * as K from './klap.js';

let el, alive = 0, cur = null, dmap = null, mark = null, shift = 0, what = null, picks = [], askDel = null, stay = null, dress = null;
const KEY = (t, v) => `sum:${t.id}:${t.bytes}:${v}`;

export async function load(id) {
  if (cur?.id === id) return cur;
  const T = await analyser(), A = await T.run(T.parse(native.readTrack(id, 0)), T);
  return (cur = { id, A });
}
const sum = A => {
  const areas = {};
  for (const s of A.segments) { const a = s.p?.a || s.main?.a; if (a) areas[a] = (areas[a] || 0) + 1; }
  const S = A.stats;
  return { runs: S.runs, lifts: S.lifts, drop: S.drop, dist: S.dist, top: S.top, areas: Object.keys(areas).sort((x, y) => areas[y] - areas[x]) };
};
/** Cijfers van één dag, uit het geheugen als hij niet veranderd is. t: regel uit listTracks(). */
export async function daySum(t, busy = false) {
  const T = await analyser(), k = KEY(t, T.VERSION); let s = busy ? null : store.get(k);
  if (s) return s;
  s = sum((await load(t.id)).A);
  for (const q of Object.keys(localStorage)) if (q.startsWith(`sum:${t.id}:`)) store.del(q);
  store.set(k, s);
  await new Promise(r => setTimeout(r)); // tussendoor blijft het scherm bedienbaar
  return s;
}

// ---------- lijst ----------
export function show(root) {
  el = root; const my = ++alive;
  const list = native.listTracks(), rec = native.state();
  el.innerHTML = `<div class="page"><div class="head"><div><h1>Dagen</h1><p class="kick">${list.length} opgenomen</p></div></div>
    ${list.length ? '' : `<section class="card"><h2>Nog geen dagen</h2><p style="margin:6px 0 14px">Start de opname op je eerste skidag. Daarna zie je hier je afdalingen, liften en snelheid.</p><button class="btn pri" data-act="rec">Naar Opnemen</button></section>`}
    ${list.map(t => `<button class="card hit" style="display:block;width:calc(100% - var(--shl))" data-act="day" data-id="${t.id}"><div class="row" style="justify-content:space-between"><h2>${cap(dayName(t.startedAt))}</h2>${rec.recording && rec.id === t.id ? '<span class="tag warn"><span class="recdot"></span>Loopt</span>' : I.next.replace('<svg', '<svg class="ico"')}</div><div id="d-${t.id}"><p class="small" style="margin-top:4px">${hm(t.startedAt)} tot ${hm(t.endedAt)}</p><p style="margin-top:12px;min-height:46px" class="muted">Bezig met uitrekenen</p></div></button>`).join('')}</div>`;
  (async () => {
    for (const t of list) {
      const busy = rec.recording && rec.id === t.id;
      let s = null;
      if (busy) { await tick(true); if (R.A && R.id === t.id) s = sum(R.A); } // de lopende opname is al bijna helemaal uitgerekend
      s ||= await daySum(t, busy);
      if (my !== alive) return;
      const d = $('#d-' + t.id);
      if (d) d.innerHTML = `<p class="small" style="margin-top:4px">${hm(t.startedAt)} tot ${hm(t.endedAt)}${s.areas.length ? '. ' + s.areas.map(a => AREAS[a].n).join(', ') : ''}</p>${!s.runs && !s.lifts ? '<p style="margin-top:8px">Geen lift of afdaling in deze opname.</p>' : `<div class="nums c4" style="margin-top:12px">${fig(num(s.runs), '', s.runs === 1 ? 'afdaling' : 'afdalingen')}${fig(num(s.drop), '', 'm daling')}${fig(num(s.dist / 1000), '', 'km')}${fig(kmh(s.top), '', 'top km/u')}</div>`}`;
    }
  })();
  return () => { alive++; };
}
const cap = s => s[0].toUpperCase() + s.slice(1);

// ---------- één dag ----------
export function showDay(root, id) {
  el = root; const my = ++alive;
  shift = store.get('shift', 0); what = null;
  const start = +id;
  el.innerHTML = `<div class="page"><div class="head"><div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><h1 style="font-size:26px">${cap(dayName(start))}</h1></div></div><p id="wait">Bezig met uitrekenen</p><div id="body"></div></div>`;
  load(id).then(({ A }) => { if (my !== alive) return; detail(A); if (stay?.id === id) $('.page', el).scrollTop = stay.y; stay = null; }).catch(() => { const w = $('#wait'); if (w) w.textContent = 'Dit spoor is niet te lezen.'; });
  return () => { alive++; dmap?.remove(); dmap = null; mark = null; };
}
function detail(A) {
  const S = A.stats, segs = A.segments, tot = S.tSki + S.tLift + S.tStill || 1;
  $('#wait').remove();
  if (!segs.length || !S.runs && !S.lifts && S.t1 - S.t0 < 180e3) { $('#body').innerHTML = `<section class="card"><h2>${segs.length ? 'Niets om te laten zien' : 'Te weinig metingen'}</h2><p style="margin:6px 0 14px">${segs.length ? `Geen lift of afdaling. Deze opname duurt maar ${S.t1 - S.t0 < 90e3 ? num((S.t1 - S.t0) / 1000) + ' s' : dur((S.t1 - S.t0) / 1000)}.` : 'De opname stopte voordat de gps je plek goed wist.'}</p><button class="btn" data-act="del">${I.trash}Verwijder dag</button></section>`; return; }
  const P = A.points, [[w, z], [o, n]] = M.BOUNDS;
  if (!S.runs && !S.lifts && (P.lon[0] < w || P.lon[0] > o || P.lat[0] < z || P.lat[0] > n)) { // thuis geprobeerd: een lege kaart helpt niemand
    $('#body').innerHTML = `<section class="card"><h2>Buiten het Zillertal</h2><p style="margin:6px 0 14px">Van ${hm(S.t0)} tot ${hm(S.t1)}, ${num(S.n)} metingen. Firn heeft hier geen kaart, pisten of liften. De opname zelf is goed bewaard.</p><button class="btn" data-act="insta">${CAM}Insta360</button></section><button class="btn" data-act="del">${I.trash}Verwijder dag</button>`; return;
  }
  $('#body').innerHTML = `
    <div class="daymap"><div class="in" id="dm"></div></div>
    <button class="speedkey" id="speedkey" data-act="routes" aria-label="Kleur van je route kiezen">${speedKey()}</button>
    <div id="dayacts">${dayActs()}</div>
    ${K.fold('dag-cijfers', 'Cijfers', `<div class="nums c3">
      ${fig(kmh(S.top), 'km/u', `top, ${hm(S.topT || S.t0)}`)}${fig(num(S.drop), 'm', 'gedaald')}${fig(num(S.dist / 1000, 1), 'km', 'op de ski\'s')}
      ${fig(num(S.runs), '', S.runs === 1 ? 'afdaling' : 'afdalingen')}${fig(num(S.lifts), '', S.lifts === 1 ? 'lift' : 'liften')}${fig(num(S.maxAlt), 'm', 'hoogste punt')}
    </div><hr>
      <div class="split" aria-hidden="true"><i class="f-ski" style="flex:${S.tSki / tot}"></i><i class="f-lift" style="flex:${S.tLift / tot}"></i><i class="f-still" style="flex:${S.tStill / tot}"></i></div>
      <div class="legend" style="margin:0"><span><i class="f-ski"></i>Ski's ${dur(S.tSki)}</span><span><i class="f-lift"></i>Lift ${dur(S.tLift)}</span><span><i class="f-still"></i>Stil ${dur(S.tStill)}</span></div>`, { val: `${num(S.runs)} ${S.runs === 1 ? 'afdaling' : 'afdalingen'}` })}
    ${K.fold('dag-hoogte', 'Hoogte', `<p class="small" id="p-read">Schuif met je vinger over de lijn</p><div class="prof" id="prof">${profile(A)}</div>`)}
    ${K.fold('dag-tijdlijn', 'Tijdlijn', timeline(A))}
    <p class="small" style="margin-bottom:16px">Hoogte uit ${{ barometer: 'de barometer, geijkt met het hoogtemodel', hoogtemodel: 'gps en hoogtemodel', gps: 'gps' }[S.source]}. ${S.gap > 10 ? `Langste gat in de opname: ${S.gap < 90 ? num(S.gap) + ' s' : dur(S.gap)}.` : 'Geen gaten in de opname.'}</p>
    <button class="btn" data-act="del">${I.trash}Verwijder dag</button>`;
  const b = new M.ML.LngLatBounds();
  for (const s of segs) if (s.type !== 'still') for (let i = s.i0; i <= s.i1; i += 5) b.extend([P.lon[i], P.lat[i]]);
  if (b.isEmpty()) b.extend([P.lon[0], P.lat[0]]);
  dmap = M.createMap($('#dm'), { bounds: b, padding: 26 });
  dmap.firnTrack = true; // hier wel snelheidskleuren
  dmap.touchZoomRotate.disableRotation(); dmap.dragRotate.disable(); dmap.touchPitch.disable();
  dress = () => { M.dim(dmap, idsOf(what, D.runs)); M.addTrack(dmap, M.trackData(A)); };
  dmap.once('style.load', dress); dmap.on('load', () => { window.firnDay = true; });
  dmap.on('firn.mode', () => dmap.once('style.load', dress));
  scrub(A);
}

const CAM = I.phone.replace(/<path.*\/>/, '<path d="M7 2h10v20H7z"/><circle cx="12" cy="7.5" r="2.200"/><path d="M12 14v4"/>'); // de X3: een staafje met een lens
/** Knoppen onder de kaart. Ze gaan over de hele dag, of over het stuk dat je in de tijdlijn hebt gekozen. */
const dayActs = () => { const i = what ? cur.A.segments.indexOf(what) : 'dag'; return `${what ? `<p class="small" style="margin:-4px 0 10px">Gekozen: <b style="color:var(--ink)">${esc(what.name)}</b>, ${hm(what.t0)}</p>` : ''}<button class="btn pri big" data-act="play" data-i="${i}" style="margin-bottom:12px">${I.play}${what ? 'Speel af' : 'Speel de dag af'}</button>
    <div class="duo">${what?.type === 'lift' ? '' : `<button class="btn" data-act="deel" data-i="${i}">${I.share}Delen</button>`}<button class="btn" data-act="insta">${CAM}Insta360</button></div>`; };
/** Legenda van je route; een tik erop is de kleur kiezen. */
const speedKey = () => `<span class="bar">${L.speeds().map(([, c]) => `<i style="background:${c}"></i>`).join('')}</span><span class="lab">${L.speeds().map(([k]) => `<span>${k}${k === 80 ? '+' : ''}</span>`).join('')}</span><span class="chg">km/u<b>Kleur</b></span>`;
function timeline(A) {
  const P = A.points;
  return A.segments.map((s, i) => {
    if (s.type === 'still') return s.dur < 600 ? '' : `<div class="seg"><div class="tap"><span class="shield lift">${I.still}</span><div class="g"><b>Pauze</b><span class="small">${hm(s.t0)}, op ${num(P.alt[s.i0])} m</span></div><div class="r">${dur(s.dur)}</div></div></div>`;
    const row = (n, h, cam = '') => `<div class="seg"><button class="tap" data-act="seg" data-i="${i}">${h}</button>${cam}<button class="playone" data-act="play" data-i="${i}" aria-label="Speel ${esc(n)} van ${hm(s.t0)} af">${I.play}</button></div>`;
    if (s.type === 'lift') return row(s.name, `<span class="shield lift">${liftIcon(s.kind)}</span><div class="g"><b>${esc(s.name)}</b><span class="small">${hm(s.t0)}, ${s.up ? '' : 'omlaag, '}${dur(s.dur)}</span></div><div class="r">${s.up ? '+' : '−'}${num(s.up ? s.climb : s.drop)} m</div>`);
    const m = s.main, rest = s.pistes.filter(p => p !== m && p.key !== m?.key && p.r).map(p => p.r);
    return row(s.name, `<span class="shield ${m?.diff || 'route'}">${esc(m?.r || '') || I.peak}</span><div class="g"><b>${esc(bare(s.name, m?.r))}</b><span class="small">${hm(s.t0)}, ${km(s.dist)}, ${dur(s.dur)}</span><span class="small" style="display:block">top ${kmh(s.top)}, −${num(s.drop)} m${rest.length ? `, ook ${[...new Set(rest)].slice(0, 3).join(', ')}` : ''}</span></div>`,
      `<button class="playone" data-act="insta" data-i="${i}" aria-label="${esc(s.name)} van ${hm(s.t0)} naar Insta360">${CAM}</button>`);
  }).join('');
}

// ---------- hoogteprofiel ----------
const W = 330, H = 168, PB = 20, PL = 40;
function scale(A) {
  const S = A.stats, lo = Math.floor((S.minAlt - 40) / 100) * 100, hi = Math.ceil((S.maxAlt + 40) / 100) * 100, T = S.t1 - S.t0 || 1;
  return { lo, hi, x: t => PL + (t - S.t0) / T * (W - PL), y: z => 6 + (hi - z) / (hi - lo) * (H - PB - 6), T };
}
function profile(A) {
  const P = A.points, k = scale(A), base = H - PB;
  const path = s => {
    let d = ''; const n = Math.max(2, Math.round((s.t1 - s.t0) / k.T * W * 1.5)), st = Math.max(1, Math.floor((s.i1 - s.i0) / n));
    for (let i = s.i0; i < s.i1; i += st) if (P.alt[i] === P.alt[i]) d += `${d ? 'L' : 'M'}${k.x(P.t[i]).toFixed(1)} ${k.y(P.alt[i]).toFixed(1)}`;
    return d + `L${k.x(s.t1).toFixed(1)} ${k.y(P.alt[s.i1]).toFixed(1)}`;
  };
  const area = s => `${path(s)}L${k.x(s.t1).toFixed(1)} ${base}L${k.x(s.t0).toFixed(1)} ${base}Z`;
  const step = k.hi - k.lo > 1400 ? 500 : k.hi - k.lo > 600 ? 200 : 100, grid = [], hours = [];
  for (let z = Math.ceil(k.lo / step) * step; z < k.hi; z += step) grid.push(`<line x1="${PL}" x2="${W}" y1="${k.y(z)}" y2="${k.y(z)}" stroke="var(--soft)" stroke-width="1.5"/><text x="${PL - 5}" y="${k.y(z) + 4}" text-anchor="end">${num(z)}</text>`);
  const h = new Date(A.stats.t0); h.setMinutes(0, 0, 0);
  const every = k.T > 5 * 3600e3 ? 2 : 1;
  for (let t = h.getTime(); t < A.stats.t1; t += 3600e3) if (t > A.stats.t0 && new Date(t).getHours() % every === 0) hours.push([k.x(t), new Date(t).getHours()]);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Hoogte over de dag, van ${num(A.stats.minAlt)} tot ${num(A.stats.maxAlt)} meter">
    <defs><pattern id="hs" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="var(--ink)" stroke-width="1.6" opacity=".55"/></pattern></defs>
    ${grid.join('')}
    ${A.segments.map(s => (s.type === 'still' ? '' : `<path d="${area(s)}" fill="${s.type === 'run' ? 'var(--accent)' : 'url(#hs)'}"/>`)).join('')}
    <path d="${A.segments.map(path).join('')}" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linejoin="round"/>
    <line x1="${PL}" x2="${W}" y1="${base}" y2="${base}" stroke="var(--ink)" stroke-width="2"/>
    ${hours.filter(([x]) => x > PL + 14 && x < W - 14).map(([x, u]) => `<text x="${x}" y="${H - 4}" text-anchor="middle">${u}:00</text>`).join('')}
    <g id="p-c" visibility="hidden"><line y1="0" y2="${base}" stroke="var(--ink)" stroke-width="2"/><circle r="5.5" fill="var(--paper)" stroke="var(--ink)" stroke-width="3"/></g></svg>`;
}
function scrub(A) {
  const el2 = $('#prof'), P = A.points, k = scale(A), c = $('#p-c'), r = $('#p-read');
  const at = e => {
    const b = el2.getBoundingClientRect(), t = A.stats.t0 + Math.max(0, Math.min(1, ((e.clientX - b.left) / b.width * W - PL) / (W - PL))) * k.T;
    let lo = 0, hi = P.n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.t[m] < t) lo = m; else hi = m; }
    const s = A.segments.find(q => lo >= q.i0 && lo <= q.i1), x = k.x(P.t[lo]), y = k.y(P.alt[lo]);
    c.setAttribute('visibility', 'visible'); c.firstChild.setAttribute('x1', x); c.firstChild.setAttribute('x2', x); c.lastChild.setAttribute('cx', x); c.lastChild.setAttribute('cy', y);
    r.innerHTML = `<b class="mono" style="color:var(--ink)">${hm(P.t[lo])}  ${num(P.alt[lo])} m  ${kmh(P.v[lo])} km/u</b>${s && s.name ? ' ' + esc(s.name) : ''}`;
    if (dmap) { if (!mark) { mark = new M.ML.Marker({ element: Object.assign(document.createElement('div'), { className: 'me' }) }).setLngLat([P.lon[lo], P.lat[lo]]).addTo(dmap); } else mark.setLngLat([P.lon[lo], P.lat[lo]]); }
  };
  let on = false;
  el2.addEventListener('pointerdown', e => { on = true; at(e); });
  el2.addEventListener('pointermove', e => { if (on || e.pointerType === 'mouse') at(e); });
  for (const n of ['pointerup', 'pointercancel']) el2.addEventListener(n, () => { on = false; });
}

// ---------- Naar Insta360 ----------
const PIPS = [0, 15, 30, 60, 120, 300], margin = () => ({ voor: 60, na: 60, ...store.get('marge', {}) });
const pickName = () => (!picks.length ? 'Hele dag' : picks.length > 1 ? `${picks.length} afdalingen` : picks[0].type === 'run' ? `Afdaling ${picks[0].no}: ${picks[0].name}` : `Lift: ${picks[0].name}`);
const pickSub = () => (!picks.length ? `${hm(cur.A.stats.t0)} tot ${hm(cur.A.stats.t1)}, past bij elke video van deze dag` : picks.length > 1 ? `Elke afdaling krijgt zijn eigen bestand` : `${hm(picks[0].t0)} tot ${hm(picks[0].t1)}, ${km(picks[0].dist)}`);
const signed = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} s`;
function insta() {
  const m = margin(), row = (k, n) => `<div class="row" style="margin-top:8px"><span class="g">${n}</span><div class="seg4" style="width:270px">${PIPS.map(q => `<button data-act="marge" data-k="${k}" data-v="${q}" aria-pressed="${m[k] === q}">${q < 120 ? q : q / 60 + 'm'}</button>`).join('')}</div></div>`;
  modal(`<div class="head"><h1>Naar Insta360</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div>
    <h3>Welk stuk?</h3>
    <button class="btn choice" data-act="pickrun" style="margin-top:8px"><span>${esc(pickName())}<span class="small">${pickSub()}</span></span>${I.down}</button>
    ${picks.length ? `<h3 style="margin-top:6px">Extra tijd</h3><p class="small" style="margin-top:2px">Seconden erbij, omdat een clip vaak eerder begint dan de afdaling.</p>${row('voor', 'Vooraf')}${row('na', 'Achteraf')}` : ''}
    <h3 style="margin-top:20px">Tijdcorrectie</h3><p class="small" style="margin:2px 0 10px">Loopt de camera 3 seconden voor op de telefoon? Kies dan +3.</p>
    <div class="step">${[-10, -1].map(n => `<button class="btn" data-act="shift" data-n="${n}">−${-n}</button>`).join('')}<output>${signed(shift)}</output>${[1, 10].map(n => `<button class="btn" data-act="shift" data-n="${n}">+${n}</button>`).join('')}</div>
    <button class="btn pri big" data-act="gpx" style="margin:22px 0 22px">${I.share}Deel ${picks.length > 1 ? picks.length + ' ' : ''}GPX</button>
    <section class="card"><h2>Zo werkt het met de X3</h2><ol class="how">
      <li><span>Maak in de Insta360-app eerst een gewone, platte clip van je 360-video. Op een 360-video zelf kan de app geen snelheid tonen.</span></li>
      <li><span>Tik hier op Deel GPX en kies Insta360. Staat die er niet bij? Bewaar het bestand en kies in de app Stats Dashboard, Data Source, Local Files.</span></li>
      <li><span>Zet Stats aan. De app zoekt het goede stuk op tijd. Klopt het net niet? Deel opnieuw met een tijdcorrectie.</span></li>
    </ol></section>`);
}
/** Export openen voor één stuk (of null voor de hele dag). Ook vanuit het terugkijken. */
export function exportSeg(s) { shift = store.get('shift', 0); picks = s ? [s] : []; insta(); }
export const exportActs = {
  reinsta: insta,
  pickrun() {
    const runs = cur.A.segments.filter(s => s.type === 'run'), all = runs.every(s => picks.includes(s));
    modal(`<div class="head"><h1>Welk stuk?</h1><button class="btn sq" data-act="reinsta" aria-label="Terug">${I.x}</button></div><div class="duo" style="margin-bottom:8px"><button class="btn ${picks.length ? '' : 'pri'}" data-act="run" data-n="0">Hele dag</button><button class="btn" data-act="allruns">${all ? 'Geen' : 'Alle los'}</button></div>
      <div class="list">${runs.map(s => `<button class="item" role="checkbox" aria-checked="${picks.includes(s)}" data-act="run" data-n="${s.no}"><i class="box">${I.check}</i><span class="shield ${s.main?.diff || 'route'}">${esc(s.main?.r || '') || I.peak}</span><span class="g"><b>${s.no}. ${esc(bare(s.name, s.main?.r))}</b><span class="small">${hm(s.t0)} tot ${hm(s.t1)}, ${km(s.dist)}</span></span></button>`).join('')}</div>
      <div class="stick"><button class="btn pri big" data-act="reinsta" id="pickdone">${pickDone()}</button></div>`);
  },
  run(b) {
    if (b.dataset.n === '0') { picks = []; insta(); return; }
    const s = cur.A.segments.find(q => q.type === 'run' && q.no === +b.dataset.n), on = !picks.includes(s);
    picks = picks.filter(q => q !== s && q.type === 'run'); if (on) picks.push(s); picks.sort((x, y) => x.t0 - y.t0);
    b.setAttribute('aria-checked', on); $('#pickdone').textContent = pickDone();
  },
  allruns() { const runs = cur.A.segments.filter(s => s.type === 'run'); picks = runs.every(s => picks.includes(s)) ? [] : runs; const y = $('#modal').scrollTop; exportActs.pickrun(); $('#modal').scrollTop = y; },
  marge(b) { store.set('marge', { ...margin(), [b.dataset.k]: +b.dataset.v }); b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); },
  shift(b) { shift = Math.max(-3600, Math.min(3600, shift + +b.dataset.n)); store.set('shift', shift); $('.step output').textContent = signed(shift); },
  async gpx(b) {
    const { makeGpx, fileName } = await import('./gpx.js'), m = margin(), name = s => (s ? `Firn ${dayName(s.t0)}, ${s.name}` : `Firn ${dayName(cur.A.stats.t0)}`);
    const l = (picks.length ? picks : [null]).map(s => ({ name: fileName(s ? s.t0 : cur.A.stats.t0, s), xml: makeGpx(cur.A.points, { seg: s, shift, name: name(s), before: m.voor, after: m.na }).xml }));
    let r;
    if (l.length === 1) r = native.share(l[0].name, 'application/gpx+xml', l[0].xml);
    else { b.disabled = true; const { hand } = await import('./delen-bestand.js'); r = await hand(l.map(f => ({ name: f.name, blob: new Blob([f.xml], { type: 'application/gpx+xml' }) })), 'deel'); b.disabled = false; }
    if (!r.ok) toast('Delen lukt niet. Probeer het nog een keer.');
  },
};
const pickDone = () => (picks.length ? `Klaar, ${picks.length} gekozen` : 'Klaar, hele dag');
/** Naar het deelscherm, en daarna weer hierheen terug. */
export function share(id, piece, from) { store.set('deelterug', from); go(`deel/${id}/${piece}`); }
export const acts = {
  ...exportActs,
  play(b) { const p = $('.page', el); stay = { id: cur.id, y: p.scrollTop }; go(`terug/${cur.id}/${b.dataset.i}`); },
  rec: () => go('opnemen'), day: b => go('dag/' + b.dataset.id), back: () => go('dagen'),
  insta: b => exportSeg(b.dataset.i != null ? cur.A.segments[+b.dataset.i] : what),
  deel(b) { const p = $('.page', el); stay = { id: cur.id, y: p.scrollTop }; share(cur.id, b.dataset.i, `dag/${cur.id}`); },
  routes: () => modal(`<div class="head"><h1>Mijn route</h1><button class="btn sq" data-act="close" aria-label="Sluiten">${I.x}</button></div><p style="margin-bottom:14px">Licht is langzaam, donker is snel. Geldt voor Dag, Terugkijken en Mijn sporen.</p>${L.routeTiles()}`),
  route(b) { L.setRoute(b.dataset.v); closeModal(); $('#speedkey').innerHTML = speedKey(); if (dmap) M.restyle(dmap); M.setLook(_map(), L.look()); },
  seg(b) {
    const s = cur.A.segments[+b.dataset.i], P = cur.A.points, bb = new M.ML.LngLatBounds(), row = b.parentElement, was = row.classList.contains('sel');
    el.querySelectorAll('.seg.sel').forEach(x => x.classList.remove('sel'));
    if (!was) row.classList.add('sel');
    const all = was ? cur.A.segments.filter(x => x.type !== 'still') : [s];
    for (const q of all) for (let i = q.i0; i <= q.i1; i += 5) bb.extend([P.lon[i], P.lat[i]]);
    dmap?.fitBounds(bb, { padding: 30, duration: 500, maxZoom: 15 });
    what = was ? null : s; $('#dayacts').innerHTML = dayActs(); if (dmap) M.dim(dmap, idsOf(what, D.runs)); // de gekozen piste houdt zijn kleur en bordje
    $('.page', el).scrollTo({ top: 0, behavior: 'smooth' });
  },
  del() { askDel = location.hash.split('/')[1]; modal(`<div class="card"><h2>Dag verwijderen?</h2><p style="margin:8px 0 18px">Het spoor is dan weg. Dit kan niet terug.</p><button class="btn pri big" data-act="close" style="margin-bottom:12px">Bewaar de dag</button><button class="btn big" data-act="delyes">${I.trash}Verwijder</button></div>`, true); },
  delyes() {
    const r = native.deleteTrack(askDel);
    closeModal();
    if (r.ok) { cur = null; go('dagen'); } else toast(r.reason === 'recording' ? 'Deze opname loopt nog. Stop hem eerst.' : 'Verwijderen lukt niet.');
  },
};

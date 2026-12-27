// De kijkpagina: haalt versleutelde blokken op, opent ze hier met de sleutel uit de link en tekent ze op de kaart.
import * as ML from './vendor/maplibre-gl.mjs';
import { readLink, Watch, color, age, track, shown, esc } from './volg-code.js';

const T = {
  nl: { wait: 'Even kijken...', live: 'Live', old: 'Ouder', off: 'Geen bereik', ago: 'Plek van {a} geleden', still: 'Staat stil, plek van {a} geleden', lost: 'Geen bereik sinds {t}. Dit is de laatste plek.', net: 'Je eigen internet hapert. We proberen het opnieuw.', netold: 'Je bent zelf offline. Dit is wat we het laatst zagen, om {t}.',
    s: '{n} s', m: '{n} min', h: '{n} u {m} min', d: '{n} dagen', speed: 'snelheid', alt: 'hoogte', runs: 'afdalingen', drop: 'gedaald', dist: 'geskied', lifts: 'liften', follow: 'Volg', whole: 'Hele spoor', until: 'Te volgen tot {t}. Alleen wie deze link heeft, kan dit zien.',
    gone: 'Hier is niets te zien', gone1: 'Het delen is gestopt of de tijd is om. De plek en het spoor zijn van de server gewist.', gone2: 'Klopt dat niet? Vraag om een nieuwe link.', bad: 'Deze link is niet compleet', bad1: 'Kopieer de hele link, ook het stuk achter het hekje (#). Daar zit de sleutel in.', nobody: 'Nog geen plek binnen', nobody1: 'De telefoon zoekt nog. Deze pagina ververst vanzelf.', lift: 'In de lift', src: 'Kaart © {o}, via OpenSkiMap', nogl: 'De kaart werkt niet in deze browser. De gegevens hieronder wel.', },
  de: { wait: 'Einen Moment...', live: 'Live', old: 'Älter', off: 'Kein Empfang', ago: 'Position vor {a}', still: 'Steht, Position vor {a}', lost: 'Kein Empfang seit {t}. Das ist die letzte Position.', net: 'Deine Internetverbindung stockt. Wir versuchen es erneut.', netold: 'Du bist offline. Das ist der letzte Stand von {t}.',
    s: '{n} s', m: '{n} Min.', h: '{n} Std. {m} Min.', d: '{n} Tagen', speed: 'Tempo', alt: 'Höhe', runs: 'Abfahrten', drop: 'Abstieg', dist: 'gefahren', lifts: 'Lifte', follow: 'Folgen', whole: 'Ganze Spur', until: 'Zu sehen bis {t}. Nur wer diesen Link hat, kann das sehen.',
    gone: 'Hier gibt es nichts zu sehen', gone1: 'Das Teilen wurde beendet oder die Zeit ist abgelaufen. Position und Spur sind vom Server gelöscht.', gone2: 'Stimmt das nicht? Bitte um einen neuen Link.', bad: 'Dieser Link ist nicht vollständig', bad1: 'Kopiere den ganzen Link, auch den Teil hinter der Raute (#). Dort steckt der Schlüssel.', nobody: 'Noch keine Position', nobody1: 'Das Telefon sucht noch. Diese Seite aktualisiert sich selbst.', lift: 'Im Lift', src: 'Karte © {o}, über OpenSkiMap', nogl: 'Die Karte funktioniert in diesem Browser nicht. Die Daten schon.', },
  en: { wait: 'One moment...', live: 'Live', old: 'Older', off: 'No signal', ago: 'Position from {a} ago', still: 'Standing still, position from {a} ago', lost: 'No signal since {t}. This is the last position.', net: 'Your own connection is failing. Trying again.', netold: 'You are offline. This is the last we saw, at {t}.',
    s: '{n} s', m: '{n} min', h: '{n} h {m} min', d: '{n} days', speed: 'speed', alt: 'altitude', runs: 'runs', drop: 'descent', dist: 'skied', lifts: 'lifts', follow: 'Follow', whole: 'Whole track', until: 'Visible until {t}. Only people with this link can see it.',
    gone: 'Nothing to see here', gone1: 'Sharing has stopped or the time is up. The position and track have been erased from the server.', gone2: 'Not right? Ask for a new link.', bad: 'This link is not complete', bad1: 'Copy the whole link, including the part after the hash (#). That holds the key.', nobody: 'No position yet', nobody1: 'The phone is still searching. This page updates by itself.', lift: 'On the lift', src: 'Map © {o}, via OpenSkiMap', nogl: 'The map does not work in this browser. The data does.', },
};
const lang = (navigator.languages || [navigator.language || 'nl']).map(l => l.slice(0, 2).toLowerCase()).find(l => T[l]) || 'en', loc = { nl: 'nl-NL', de: 'de-AT', en: 'en-GB' }[lang];
const t = (k, o = {}) => T[lang][k].replace(/\{(\w)\}/g, (_, x) => o[x] ?? '');
document.documentElement.lang = lang;
const $ = s => document.querySelector(s), card = $('#card'), page = $('#page'), dark = matchMedia('(prefers-color-scheme: dark)');
const clock = ms => new Date(ms).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
const when = ms => new Date(ms).toDateString() === new Date().toDateString() ? clock(ms) : new Date(ms).toLocaleString(loc, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = s => s < 60 ? t('s', { n: Math.max(0, Math.round(s)) }) : s < 3600 ? t('m', { n: Math.floor(s / 60) }) : s < 172800 ? t('h', { n: Math.floor(s / 3600), m: Math.floor(s % 3600 / 60) }) : t('d', { n: Math.floor(s / 86400) });
const fmt = (v, d = 0) => v.toLocaleString(loc, { maximumFractionDigits: d, minimumFractionDigits: d });
const LIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M2 7 22 3M12 5v5M6 10h12v9H6zM6 15h12"/></svg>';
$('#src').innerHTML = t('src', { o: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>' });
$('#follow').textContent = t('follow'); $('#whole').textContent = t('whole');

function full(title, ...text) {
  page.hidden = false; card.hidden = $('#side').hidden = true;
  page.innerHTML = `<div><span class="logo">FIRN</span><h1>${esc(title)}</h1>${text.map(x => `<p>${esc(x)}</p>`).join('')}</div>`;
}

// ---------------------------------------------------------------- de kaart
const LIGHT = { bg: '#F3F7FB', wood: '#D3E0DA', glacier: '#D4ECFA', water: '#8FC4E8', town: '#E3DFDA', road: '#FFFFFF', edge: '#C9CFD6', rail: '#9AA3AB', text: '#0A0A0A', halo: '#FFFFFF', dim: '#3F4C59', lift: '#0A0A0A', casing: '#FFFFFF', blauw: '#0B6BD3', rood: '#DB1F26', zwart: '#0A0A0A', route: '#6B4FA0' };
const DARK = { bg: '#1D242B', wood: '#18262A', glacier: '#24384A', water: '#16405F', town: '#2A2E33', road: '#434B53', edge: '#1D242B', rail: '#5A6570', text: '#F4F7FA', halo: '#0A0D10', dim: '#AEBBC7', lift: '#FFFFFF', casing: '#0A0D10', blauw: '#2F8DF5', rood: '#F0383F', zwart: '#0A0A0A', route: '#9C80DA' };
const fc = features => ({ type: 'FeatureCollection', features }), feat = (type, coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type, coordinates } });
const un = c => { const o = []; let x = 0, y = 0; for (let i = 0; i < c.length; i += 2) o.push([(x += c[i]) / 1e5, (y += c[i + 1]) / 1e5]); return o; };
function sources(k) {
  const poly = a => fc([feat('MultiPolygon', a.map(p => p.map(un)))]), line = a => fc([feat('MultiLineString', a.map(un))]);
  return {
    wood: poly(k.wood), glacier: poly(k.glacier), water: poly(k.water), town: poly(k.town), river: line(k.river), road1: line(k.road1), road: line(k.road), rail: line(k.rail),
    field: fc(k.runs.filter(r => r[0]).map(r => feat('Polygon', r[4].map(un), { c: r[1] }))),
    run: fc(k.runs.filter(r => !r[0]).map(r => feat('LineString', un(r[4]), { c: r[1], r: r[2] }))),
    lift: fc(k.lifts.map(l => feat('LineString', un(l[1]), { n: l[0] }))),
    bus: fc(k.bus.map(b => feat('LineString', un(b[2]), { nr: b[0], c: b[1] }))), stop: fc(k.stops.map(s => feat('Point', [s[1] / 1e5, s[2] / 1e5], { n: s[0] }))),
    place: fc(k.places.map(p => feat('Point', [p[2] / 1e5, p[3] / 1e5], { k: p[0], n: p[1], e: p[4] }))),
  };
}
const Z = (...a) => ['interpolate', ['linear'], ['zoom'], ...a], cap = { 'line-cap': 'round', 'line-join': 'round' };
function layers(isDark) {
  const c = isDark ? DARK : LIGHT, kind = ['match', ['get', 'c'], 'blauw', c.blauw, 'rood', c.rood, 'zwart', c.zwart, c.route], casing = isDark ? ['match', ['get', 'c'], 'zwart', '#F4F7FA', c.casing] : c.casing, F = ['Noto Sans Medium'];
  const word = (size, col = c.text) => [{ 'text-font': F, 'text-size': size, 'text-max-width': 8 }, { 'text-color': col, 'text-halo-color': c.halo, 'text-halo-width': 1.6 }];
  const text = (id, source, layout, size, o = {}, col) => { const [l, p] = word(size, col); return { id, type: 'symbol', source, ...o, layout: { ...l, ...layout }, paint: p }; };
  const fill = (id, col) => ({ id, type: 'fill', source: id, paint: { 'fill-color': col, 'fill-antialias': false } }), line = (id, source, paint, o = {}) => ({ id, type: 'line', source, layout: cap, paint, ...o });
  return [
    { id: 'bg', type: 'background', paint: { 'background-color': c.bg } }, fill('wood', c.wood), fill('glacier', c.glacier), fill('town', c.town), fill('water', c.water),
    line('river', 'river', { 'line-color': c.water, 'line-width': Z(10, 1, 15, 4) }), line('road', 'road', { 'line-color': isDark ? c.road : '#C4CBD2', 'line-width': Z(11, .4, 15, 2.5) }, { minzoom: 11 }),
    line('road1c', 'road1', { 'line-color': c.edge, 'line-width': Z(9, 2, 15, 8) }), line('road1', 'road1', { 'line-color': c.road, 'line-width': Z(9, 1, 15, 5.5) }), line('rail', 'rail', { 'line-color': c.rail, 'line-width': 1.6, 'line-dasharray': [3, 2] }),
    line('bus', 'bus', { 'line-color': ['get', 'c'], 'line-width': Z(10, 1.4, 15, 3.5), 'line-opacity': .8 }),
    { id: 'field', type: 'fill', source: 'field', paint: { 'fill-color': kind, 'fill-opacity': .28 } },
    line('runc', 'run', { 'line-color': casing, 'line-width': Z(10, 2.4, 13, 6, 16, 12) }), line('run', 'run', { 'line-color': kind, 'line-width': Z(10, 1.3, 13, 3.6, 16, 8.5) }),
    line('liftc', 'lift', { 'line-color': c.halo, 'line-width': Z(10, 2, 15, 5) }), line('lift', 'lift', { 'line-color': c.lift, 'line-width': Z(10, 1, 15, 2.6) }),
    { id: 'stop', type: 'circle', source: 'stop', minzoom: 12, paint: { 'circle-radius': 4.5, 'circle-color': '#FFD400', 'circle-stroke-color': '#0A0A0A', 'circle-stroke-width': 1.6 } },
    line('trackc', 'track', { 'line-color': '#0A0A0A', 'line-width': Z(10, 4, 14, 7.5) }), line('track', 'track', { 'line-color': ['get', 'c'], 'line-width': Z(10, 2.2, 14, 4.2) }),
    text('t-run', 'run', { 'symbol-placement': 'line', 'text-field': ['get', 'r'], 'symbol-spacing': 260, 'text-rotation-alignment': 'viewport' }, 13, { minzoom: 12.6 }),
    text('t-lift', 'lift', { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-offset': [0, .9] }, 12, { minzoom: 13 }),
    text('t-stop', 'stop', { 'text-field': ['get', 'n'], 'text-offset': [0, 1], 'text-anchor': 'top' }, 12, { minzoom: 13.5 }, c.dim),
    text('t-food', 'place', { 'text-field': ['get', 'n'] }, 12, { minzoom: 14, filter: ['==', ['get', 'k'], 'food'] }, c.dim),
    text('t-peak', 'place', { 'text-field': ['concat', '▲ ', ['get', 'n']] }, 12, { minzoom: 12, filter: ['==', ['get', 'k'], 'peak'] }, c.dim),
    text('t-place', 'place', { 'text-field': ['get', 'n'] }, Z(9, 12, 14, 17), { filter: ['==', ['get', 'k'], 'place'] }),
  ];
}
let map, data, ready = false;
const style = () => ({ version: 8, glyphs: new URL('vendor/fonts/', location.href.split('#')[0]).href + '{fontstack}/{range}.pbf', sources: Object.fromEntries([...Object.entries(data || {}), ['track', fc([])]].map(([k, d]) => [k, { type: 'geojson', data: d, tolerance: .4 }])), layers: layers(dark.matches).filter(l => !l.source || l.source === 'track' || data?.[l.source]) });
function start(center) {
  ML.setWorkerUrl(new URL('vendor/maplibre-gl-worker.mjs', location.href.split('#')[0]).href);
  try { map = new ML.Map({ container: 'map', style: style(), center, zoom: 13.4, minZoom: 8, maxZoom: 17.5, maxPitch: 0, dragRotate: false, pitchWithRotate: false, attributionControl: false }); }
  catch { map = null; return; }
  map.touchZoomRotate.disableRotation();
  map.on('style.load', () => { ready = true; draw(); });
  map.on('dragstart', () => follow(false)); // zelf slepen: dan niet terugspringen
  fetch('kaart/kaart.json').then(r => r.json()).then(k => { data = sources(k); ready = false; map.setStyle(style(), { diff: false }); }).catch(() => {});
  dark.addEventListener('change', () => { ready = false; map.setStyle(style(), { diff: false }); });
}

// ---------------------------------------------------------------- wie, waar en hoe oud
let watch, sel = null, following = true, seenFirst = 0;
const pins = new Map();
const pick = () => { const l = watch.list(); return l.find(o => o.p === sel) || l[0]; };
const room = () => { const r = card.getBoundingClientRect(), wide = r.width < innerWidth * .6; return wide ? { left: r.right + 20, top: 40, right: 60, bottom: 40 } : { left: 40, right: 70, top: 70, bottom: innerHeight - r.top + 34 }; };
function follow(on) { following = on; $('#follow').setAttribute('aria-pressed', on); if (on) center(true); }
function center(smooth) {
  const o = pick();
  if (!map || !o) return;
  const s = shown(o), p = room();
  map[smooth ? 'easeTo' : 'jumpTo']({ center: [s.lon, s.lat], offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2], ...(smooth ? { duration: 900 } : {}) });
}
$('#follow').onclick = () => follow(!following);
$('#whole').onclick = () => {
  const o = pick(), b = new ML.LngLatBounds();
  if (!map || !o) return;
  follow(false);
  for (const l of track(o)) for (const p of l) b.extend([p[2], p[1]]);
  const s = shown(o); b.extend([s.lon, s.lat]);
  map.fitBounds(b, { padding: room(), maxZoom: 15.5, duration: 700 });
};
card.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { sel = b.dataset.p; draw(); follow(true); } });

function draw() {
  const list = watch.list(), me = pick();
  if (map && ready) {
    map.getSource('track')?.setData(fc([...list].sort((a, b) => (a === me) - (b === me)).flatMap(o => track(o).filter(l => l.length > 1).map(l => feat('LineString', l.map(p => [p[2], p[1]]), { c: color(o) })))));
  }
  for (const [p, m] of pins) if (!list.some(o => o.p === p)) { m.remove(); pins.delete(p); }
  if (map) for (const o of list) {
    const s = shown(o), a = age(o);
    let m = pins.get(o.p);
    if (!m) {
      const el = document.createElement('div');
      el.className = 'me'; el.innerHTML = '<div class="pin"></div><div class="tip"></div>';
      pins.set(o.p, m = new ML.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map));
    }
    m.setLngLat([s.lon, s.lat]);
    const el = m.getElement(), arrow = s.head != null && !a.still && !a.lost;
    el.classList.toggle('old', a.lost || a.place > 180 && !a.still); el.style.zIndex = o === me ? 2 : 1;
    const key = color(o) + arrow; // alleen opnieuw tekenen als hij anders wordt
    if (el.dataset.k !== key) { el.dataset.k = key; el.firstChild.innerHTML = `<svg viewBox="-19 -19 38 38">${arrow ? `<path d="M0 -27 11.5 -8H-11.5Z" fill="#0A0A0A" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>` : ''}<circle r="12.5" fill="#FFFFFF" stroke="#0A0A0A" stroke-width="3"/><circle r="7.5" fill="${color(o)}" stroke="#0A0A0A" stroke-width="2"/></svg>`; }
    el.firstChild.style.transform = arrow ? `rotate(${s.head}deg)` : '';
    el.lastChild.textContent = s.name;
  }
  $('#side').hidden = !list.length || !map;
  if (me) $('#whole').hidden = !track(me).length;
  tell();
}
function tell() {
  if (watch.gone) return;
  const list = watch.list(), o = pick();
  if (!o) { card.innerHTML = `<h1>${t(watch.okAt ? 'nobody' : 'wait')}</h1>${watch.okAt ? `<p class="age">${t('nobody1')}</p>` : watch.fails > 1 ? `<p class="age">${t('net')}</p>` : ''}`; return; }
  const s = shown(o), a = age(o), offline = watch.fails > 1, d = s.day, on = s.on;
  const word = x => { const y = age(x); return y.lost ? t('off') : span(y.place); };
  const nums = [s.speed != null && !a.lost && a.place < 60 ? [fmt(s.speed), 'km/u', t('speed')] : null, s.alt != null ? [fmt(s.alt), 'm', t('alt')] : null, ...(d ? [d.runs != null && [fmt(d.runs), '', t('runs')], d.drop != null && [fmt(d.drop), 'm', t('drop')], d.dist != null && [fmt(d.dist / 1000, 1), 'km', t('dist')], d.lifts != null && [fmt(d.lifts), '', t('lifts')]] : [])].filter(Boolean);
  if (lang === 'de' || lang === 'en') for (const n of nums) if (n[1] === 'km/u') n[1] = 'km/h';
  const html = `${list.length > 1 ? `<div class="who">${list.map(x => `<button data-p="${esc(x.p)}" aria-pressed="${x === o}"><i class="dot"></i><span>${esc(shown(x).name)}<small>${esc(word(x))}</small></span></button>`).join('')}</div>` : ''}
    <div class="top"><i class="dot"></i><h1>${esc(s.name)}</h1><span class="tag ${offline || a.lost ? 'off' : a.live ? 'ok' : 'old'}">${offline ? 'Offline' : a.lost ? t('off') : a.live ? t('live') : a.still ? clock(a.placeAt) : t('old')}</span></div>
    <p class="age${a.lost || offline ? ' lost' : ''}">${esc(offline ? t('netold', { t: when(Date.now() - (performance.now() - watch.okAt)) }) : a.lost ? t('lost', { t: when(a.placeAt) }) : t(a.still ? 'still' : 'ago', { a: span(a.place) }))}</p>
    ${on ? `<div class="on"><span class="sh ${on.lift ? 'lift' : on.kind}">${on.lift ? LIFT : esc(on.num || '•')}</span><span>${esc(on.lift ? on.name : on.num && on.name.startsWith(on.num + ' ') ? on.name.slice(on.num.length + 1) : on.name || t('runs'))}</span></div>` : ''}
    ${nums.length ? `<div class="nums">${nums.map(([v, u, l]) => `<div><b>${esc(v)}${u ? `<i>${u}</i>` : ''}</b><span>${esc(l)}</span></div>`).join('')}</div>` : ''}
    ${map === null ? `<p class="muted foot">${esc(t('nogl'))}</p>` : ''}<p class="muted foot">${esc(t('until', { t: when(Date.now() + watch.left - (performance.now() - watch.okAt)) }))}</p>`;
  if (card.dataset.h === html) return;
  const x = card.querySelector('.who')?.scrollLeft || 0;
  card.dataset.h = html; card.innerHTML = html;
  card.querySelectorAll('.who button').forEach((b, i) => { b.querySelector('.dot').style.background = color(list[i]); });
  card.querySelector('.top .dot').style.background = color(o);
  const w = card.querySelector('.who'); if (w) w.scrollLeft = x;
  document.title = 'Firn · ' + s.name;
}

let timer, busy = false;
async function tick() {
  clearTimeout(timer);
  if (busy) return;
  busy = true;
  try { await watch.poll(); } finally { busy = false; }
  if (watch.gone) { map?.remove(); map = null; document.title = 'Firn'; full(t('gone'), t('gone1'), t('gone2')); return; }
  const o = pick();
  if (!o || !seenFirst) {
    if (!seenFirst) { seenFirst = 1; start(o ? [shown(o).lon, shown(o).lat] : [11.88, 47.22]); if (o) seenFirst = 2; }
  } else if (seenFirst === 1) { seenFirst = 2; if (map) map.setZoom(13.4); }
  draw();
  if (following) center(seenFirst === 3);
  if (o) seenFirst = 3;
  timer = setTimeout(tick, document.hidden ? 60000 : watch.fails ? Math.min(30000, 4000 * watch.fails) : 5000);
}
function begin() {
  const link = readLink(location.href);
  if (!link) return full(t('bad'), t('bad1'));
  watch = new Watch(link);
  tell(); tick();
  setInterval(() => { if (!document.hidden && !watch.gone) tell(); }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !watch.gone) tick(); });
  addEventListener('online', () => { if (!watch.gone) tick(); });
}
addEventListener('hashchange', () => location.reload());
begin();

// Alleen op de website: bewaren voor offline, installeren, het paneel op een computer, toetsen en muis.
import { _map, go } from './app.js';
import { $, I, num, esc, toast, put, every } from './ui.js';
import * as kaart from './kaart.js';
import * as live from './live.js';
import { AREAS } from './names.js';
import { SITE, breed } from './browser.js';

const map = _map(), HIER = `v/${SITE}/`, BAK = 'firn-site', onderweg = () => document.body.classList.contains('nv-on');
const opKaart = () => !location.hash || /^#(kaart.*)?$/.test(location.hash);
/** Naar de kaart, en dan pas doen: de knoppen van het vorige scherm horen daar niet meer bij. */
const eerstKaart = f => { if (opKaart()) return f(); addEventListener('hashchange', () => setTimeout(f), { once: true }); go('kaart'); };

// ---------- paneel op een computer ----------
const P = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const ROUTE = P('<path d="M5 21V12h13 M13 6l6 6-6 6"/>'), LAGEN = P('<path d="M12 3l9 5-9 5-9-5z M3.5 12.5L12 17l8.5-4.5 M3.5 16.5L12 21l8.5-4.5"/>');
const zij = Object.assign(document.createElement('section'), { id: 'zijvak' }), zoom = Object.assign(document.createElement('div'), { id: 'zoomknop' });
zij.setAttribute('aria-label', 'Overzicht');
zoom.innerHTML = `<button data-site="in" aria-label="Inzoomen">${P('<path d="M12 4v16 M4 12h16"/>')}</button><button data-site="uit" aria-label="Uitzoomen">${P('<path d="M4 12h16"/>')}</button>`;
document.body.append(zij, zoom);
function stand(a) {
  const r = live.resort(a), o = live.opening(a);
  if (r?.lifts && live.fresh(r.lt, Date.now(), a)) return `${num(r.lifts.open)} van ${num(r.lifts.total)} liften open`;
  return o.s === 'open' ? 'Geen verse stand' : `Liften ${o.s === 'dicht' ? '' : 'nog '}dicht${o.next ? `, ${live.openText(o)}` : ''}`;
}
function paneel() {
  if (!breed()) return;
  const k = (act, icon, n, t, extra = '') => `<button class="btn choice" data-act="${act}" ${extra}>${icon}<span class="g">${n}<span class="small">${t}</span></span>${I.next}</button>`;
  put(zij, `${k('nav', ROUTE, 'Route zoeken', 'Naar een piste, lift, hut of dorp', 'data-do="open"')}${k('layers', LAGEN, 'Kaartlagen', 'Sneeuwkaart, steilheid, satelliet')}${k('bus', I.bus, 'Bus en trein', 'Kies je halte')}
    <h2>Gebieden</h2><div class="list">${Object.entries(AREAS).map(([a, x]) => `<button class="item" data-act="area" data-id="${a}"><span class="g"><b>${esc(x.n)}</b><span class="small">${stand(a)}</span></span><span class="ico">${I.next}</span></button>`).join('')}</div>
    <button class="btn choice zv-t" data-act="info">${I.info}<span class="g">Legenda en bronnen</span>${I.next}</button><p class="small">Toetsen: / zoekt, Esc sluit, + en - zoomen.</p>`);
}
for (const n of ['firn.live', 'resize', 'hashchange']) addEventListener(n, paneel);
every(4000, paneel); paneel(); // tekent alleen als er iets veranderd is
// op een computer blijft de kaart naast Sneeuw en Legenda staan: een tik op een piste hoort dan weer bij de kaart
map.on('click', () => { if (!opKaart() && !$('#sheet').hidden) go('kaart'); });
if (matchMedia('(hover: hover)').matches) {
  let t = 0;
  map.on('mousemove', e => { if (e.originalEvent.timeStamp - t < 60 || map.isMoving()) return; t = e.originalEvent.timeStamp; map.getCanvas().style.cursor = !onderweg() && kaart.raak(e.point) ? 'pointer' : ''; });
}

// ---------- toetsen ----------
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typt = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range';
  if (e.key === 'Escape') { if (typt) e.target.blur(); window.onFirnBack(); e.preventDefault(); return; }
  if (e.target.id === 'q' || e.target.closest?.('#res')) {
    const l = [...document.querySelectorAll('#res .item')], i = l.indexOf(document.activeElement);
    if (e.key === 'Enter' && typt) { l[0]?.click(); e.preventDefault(); } else if (e.key === 'ArrowDown') { l[Math.min(l.length - 1, i + 1)]?.focus(); e.preventDefault(); } else if (e.key === 'ArrowUp') { (l[i - 1] || $('#q')).focus(); e.preventDefault(); }
    return;
  }
  if (typt) return;
  if (e.key === '/' && !onderweg()) { e.preventDefault(); eerstKaart(() => kaart.openSearch()); } else if (e.target !== map.getCanvas() && (e.key === '+' || e.key === '=')) map.zoomIn(); else if (e.target !== map.getCanvas() && e.key === '-') map.zoomOut();
});

// ---------- bewaren ----------
let lijst = null, hoever = null, nieuw = false, installeer = null;
const kan = 'serviceWorker' in navigator && 'caches' in window;
const naam = h => new URL('bewaard/' + h, document.baseURI).href;
const haalLijst = async () => (lijst ||= await fetch(HIER + 'lijst.json').then(r => (r.ok ? r.json() : Promise.reject(new Error('lijst')))));
/** Wat staat er al? -> { open: de app opent zonder internet, mist: nog te halen bestanden } */
async function staat() {
  const l = await haalLijst(), c = await caches.open(BAK), er = new Set((await c.keys()).map(q => q.url));
  return { open: er.has(naam('blad-' + SITE)), mist: l.groot.filter(x => !er.has(naam(x[1]))) };
}
async function bewaar() {
  if (hoever != null) return;
  hoever = 0; teken();
  try {
    navigator.storage?.persist?.().catch(() => {}); // vraagt de browser om het niet op te ruimen
    const { mist } = await staat(), rij = [...mist], alles = mist.reduce((a, x) => a + x[2], 0) || 1; let klaar = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = rij.shift());) { const r = await fetch(HIER + x[0]); if (!r.ok) throw new Error(r.status); await r.arrayBuffer(); klaar += x[2]; hoever = klaar / alles; teken(); } }));
    hoever = null; const { mist: nog } = await staat();
    toast(nog.length ? 'Niet alles past. Maak ruimte op je toestel en probeer het opnieuw.' : 'Alles is bewaard. Firn werkt nu helemaal zonder internet.');
  } catch { hoever = null; toast('Bewaren is gestopt. Wat er al is, blijft. Probeer het straks opnieuw.'); }
  teken();
}
const IOS = /iPhone|iPad/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, los = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function teken() {
  const v = $('#sitevak'); if (!v) return;
  let s = null; try { if (kan) s = await staat(); } catch { /* geen opslag, of geen internet */ }
  if (!v.isConnected) return;
  const mb = s ? s.mist.reduce((a, x) => a + x[2], 0) / 1e6 : 0;
  put(v, `<h2>Op dit toestel</h2><p>${!kan ? 'Deze browser bewaart niets. Firn heeft hier internet nodig.' : !s?.open ? 'De kaart wordt bewaard. Laat Firn nog even open.' : mb ? 'De kaart, routes en bustijden zijn bewaard. Reliëf en 3D alleen waar je al keek.' : 'Alles is bewaard, ook reliëf en 3D.'}</p>
    ${nieuw ? `<button class="btn big pri" data-site="herlaad">${I.again}Nieuwe versie, herlaad</button>` : ''}
    ${hoever != null ? `<div class="bar"><i style="width:${Math.round(hoever * 100)}%"></i></div><p class="small">Bewaren, ${Math.round(hoever * 100)}%</p>` : s?.open && mb ? `<button class="btn big" data-site="bewaar">Bewaar voor offline (${num(Math.max(1, mb))} MB)</button>` : ''}
    ${los ? '' : installeer ? `<button class="btn big" data-site="installeer">Zet Firn op je scherm</button>` : IOS ? '<p class="small" style="margin-top:10px">Op je beginscherm: tik op Deel en dan op Zet op beginscherm. Een iPhone ruimt een site die je een week niet opent anders op.</p>' : ''}`);
}
document.addEventListener('click', e => {
  const d = e.target.closest('[data-site]')?.dataset.site;
  if (d === 'in') map.zoomIn(); else if (d === 'uit') map.zoomOut(); else if (d === 'bewaar') bewaar(); else if (d === 'herlaad') location.reload(); else if (d === 'installeer') { installeer?.prompt(); installeer = null; teken(); }
});
addEventListener('firn.legenda', teken);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installeer = e; teken(); });

// ---------- service worker en toegang ----------
if (kan) {
  const W = navigator.serviceWorker, vers = !W.controller;
  W.addEventListener('message', e => { if (e.data?.firn === 'slot' && !onderweg()) location.reload(); });
  W.addEventListener('controllerchange', async () => {
    teken();
    if (vers) { // eerste keer: wat deze pagina al ophaalde ook bewaren. Komt uit de browser zelf, niet nog eens van internet
      for (const r of performance.getEntriesByType('resource')) if (r.name.includes(`/${HIER}data/`)) fetch(r.name).then(q => q.arrayBuffer()).catch(() => {});
    }
  });
  W.register('sw.js', { updateViaCache: 'none' }).then(async r => {
    if (r.active && !r.installing && !(await staat()).open) r.active.postMessage({ firn: 'vul' });
  }).catch(e => console.warn('bewaren', e.message));
}
/** Af en toe kijken of er een nieuwe versie is, en of je er nog in mag. Nooit tijdens navigeren. */
let keek = Date.now();
async function kijk(nu) {
  if (document.hidden || onderweg() || !nu && Date.now() - keek < 10 * 60e3) return;
  keek = Date.now();
  let r; try { r = await fetch('./', { cache: 'no-store' }); } catch { return; }
  if (r.status === 401 || r.status === 403) { // toegang ingetrokken: het bewaarde deel gaat weg
    if (kan) { await caches.delete(BAK); for (const q of await navigator.serviceWorker.getRegistrations()) await q.unregister(); }
    return location.reload();
  }
  const m = r.ok && /data-site="([0-9a-f]{12})"/.exec(await r.text());
  if (m && m[1] !== SITE && !nieuw) { nieuw = true; teken(); toast('Er is een nieuwe versie van Firn. Herlaad de pagina.'); }
}
addEventListener('online', () => kijk(true)); document.addEventListener('visibilitychange', () => kijk()); setInterval(kijk, 15 * 60e3);
if (!navigator.onLine || performance.getEntriesByType('navigation')[0]?.workerStart) setTimeout(() => kijk(true), 4000); // uit de bewaarplaats geopend

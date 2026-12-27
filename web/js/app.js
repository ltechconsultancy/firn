// Start, router en onderbalk.
import { $, I, store, every, put } from './ui.js';
import * as native from './native.js';
import { loadBase, refreshStatus, applyStatus } from './data.js';
import * as Map_ from './map.js';
import * as kaart from './kaart.js';
import * as update from './update.js';
import * as melding from './melding.js';
import * as bussen from './bussen.js';
import * as dienst from './bus.js';
import * as volgen from './volgen.js';
import { R, pull, tick } from './rec.js';

const LAZY = { volgen: async () => volgen, opnemen: () => import('./opnemen.js'), dagen: () => import('./dagen.js'), dag: () => import('./dagen.js'), terug: () => import('./terugkijk.js'), deel: () => import('./delen.js'), sneeuw: () => import('./sneeuw.js'), bus: () => import('./bussen.js'), toestel: () => import('./toestel.js'), melding: () => import('./meldkeuze.js'), info: () => import('./info.js') };
const TAB = { kaart: 'kaart', opnemen: 'opnemen', toestel: 'opnemen', melding: 'kaart', dagen: 'dagen', dag: 'dagen', terug: 'dagen', deel: 'dagen', sneeuw: 'sneeuw', bus: 'kaart', info: 'kaart', volgen: 'kaart' };
let page = kaart, clean = null, name = 'kaart', turn = 0, map;
const view = $('#view');

export const go = h => { location.hash = h; };
export function nav() {
  const rec = native.has() && !!R.state.recording;
  const t = [['kaart', 'Kaart', I.map], ...(native.has() ? [['opnemen', rec ? (R.state.auto?.state === 'pauze' ? 'Pauze' : 'Loopt') : 'Opnemen', rec ? '<span class="recdot" style="width:22px;height:22px"></span>' : I.rec], ['dagen', 'Dagen', I.days]] : []), ['sneeuw', 'Sneeuw', I.snow]];
  put($('#nav'), t.map(([k, n, i]) => `<button data-go="${k}" ${TAB[name] === k ? 'aria-current="page"' : ''}>${i}<span>${n}</span></button>`).join(''));
  pulse();
}
/** De kaart loopt mee met een opname; zonder opname of op een ander scherm staat deze timer uit. */
let stopPulse = null;
function pulse() {
  const on = name === 'kaart' && !!map && !!R.id;
  if (on === !!stopPulse) return;
  if (on) stopPulse = every(2000, beat); else { stopPulse(); stopPulse = null; }
}
function beat() {
  pull();
  kaart.live();
  if (!R.id) return pulse();
  tick().then(fresh => { if (fresh && name === 'kaart') kaart.live(); });
}
export function modal(html, ask) { const m = $('#modal'); m.className = ask ? 'ask' : ''; m.innerHTML = html; m.hidden = false; m.scrollTop = 0; }
export function closeModal() { const m = $('#modal'), was = !m.hidden; m.hidden = true; m.innerHTML = ''; return was; }

async function route() {
  let [n, arg, arg2] = location.hash.slice(1).split('/');
  if (!TAB[n] || !native.has() && ['opnemen', 'dagen', 'dag', 'terug', 'deel', 'melding'].includes(n) || n === 'volgen' && !native.canVolg() && !volgen.can()) n = 'kaart';
  const my = ++turn, P = n === 'kaart' ? kaart : await LAZY[n]();
  if (my !== turn) return;
  clean?.(); clean = null;
  closeModal();
  name = n; page = P;
  view.innerHTML = '';
  $('#map').style.visibility = n === 'kaart' ? 'visible' : 'hidden'; // een verborgen kaart tekent niet
  nav(); volgen.bar();
  clean = (n === 'dag' ? P.showDay : P.show)(view, arg, arg2);
  if (map && window.firnReady && Date.now() - asked > 9.5 * 60e3) status();
  if (n === 'kaart' && R.id) { kaart.live(); tick(true).then(() => { if (name === 'kaart') kaart.live(); }); }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-go]');
  if (!b) return;
  if (b.dataset.go) { if (b.dataset.go === name) $('.page', view)?.scrollTo({ top: 0, behavior: 'smooth' }); else go(b.dataset.go); return; }
  if (b.dataset.act === 'close') return closeModal();
  if (b.dataset.act === 'thema') { window.firnThema.set(b.dataset.v); for (const q of document.querySelectorAll('[data-act=thema]')) q.setAttribute('aria-pressed', q.dataset.v === window.firnThema.mode); return; }
  page.acts?.[b.dataset.act]?.(b);
});
/** Terugknop van Android: eerst vensters dicht, dan een scherm terug. true = afgehandeld. */
window.onFirnBack = () => {
  if (closeModal()) return true;
  if (name === 'kaart') return kaart.back();
  if (page.back) { page.back(); return true; }
  go({ dag: 'dagen', toestel: native.has() ? 'opnemen' : 'info', melding: 'info', volgen: 'kaart' }[name] || 'kaart');
  return true;
};
window.onFirnEvent = e => { pull(); nav(); page.refresh?.(); if (name === 'kaart') kaart.live(); update.sync(); dispatchEvent(new CustomEvent('firn.android', { detail: e?.type })); };
window.addEventListener('hashchange', route);

/** Liftstatus vaker: alleen als de kaart of Sneeuw in beeld is, of tijdens navigatie (dan ook met het scherm uit). live.js bewaakt hoe vaak er echt iets gehaald wordt. */
let asked = 0;
async function status() {
  if (document.hidden || name !== 'kaart' && name !== 'sneeuw') { if (!native.state().navigating) return; }
  asked = Date.now();
  const got = refreshStatus(); if (name === 'kaart') kaart.draw(); // de knop zegt dat er opgehaald wordt
  if (await got && map) Map_.updateStatus(map); shown();
  melding.weather(); kaart.weerHalen();
}
/** Na de verversknop (live.refresh) de nieuwe stand op de kaart zetten. */
addEventListener('firn.live', () => { if (applyStatus() && map) Map_.updateStatus(map); shown(); });
function shown() { melding.areas(); if (name === 'kaart') { kaart.weerBij(); kaart.draw(); kaart.refreshItem(); kaart.navStatus(); } else if (name === 'sneeuw') page.refresh?.(); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  pull(); nav(); page.refresh?.();
  if (applyStatus()) Map_.updateStatus(map); // na een nacht is de status van gisteren niet meer geldig
  status();
  if (R.id) { if (name === 'kaart') kaart.live(); tick(true).then(() => name === 'kaart' && kaart.live()); }
});
window.addEventListener('offline', () => shown()); // de verversknop en Sneeuw zeggen dan dat er geen internet is
window.addEventListener('online', () => { if (!document.hidden) status(); }); // geen netwerk met het scherm uit

pull();
nav();
update.init(); // updateknop: alleen in de Android-app
await loadBase();
map = Map_.createMap($('#map'), { camera: store.get('cam'), padding: 12 });
kaart.init(map); volgen.init(map);
route();
map.once('load', () => { performance.mark('firn-kaart'); window.firnReady = true; melding.areas(); status(); bussen.start(); });
addEventListener('firn.bus', () => { if (map) Map_.setBus(map, dienst.data(), bussen.mijn()); if (name === 'kaart') kaart.draw(); else if (name !== 'bus') page.refresh?.(); });
setInterval(status, 10 * 60e3); // geen every(): tijdens navigatie loopt dit door met het scherm uit
every(60e3, () => { if (applyStatus()) Map_.updateStatus(map); bussen.sync(); if (name === 'kaart') kaart.minute(); else if (name === 'sneeuw' || name === 'bus' || name === 'opnemen') page.refresh?.(); }); // om 17:00 of om middernacht klopt de status ineens niet meer
export const _map = () => map;

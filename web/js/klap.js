// Inklappen, overal hetzelfde: tik op de regel met het pijltje, of veeg. Het pijltje wijst waar het paneel heen gaat.
// Ook de schone kaart: alle bediening weg, met één knop terug.
import { $, I, esc, store, toast } from './ui.js';

const all = store.get('klap', {});
/** Staat dit paneel open? Wat je kiest wordt per paneel onthouden. */
export const isOpen = (key, def = true) => all[key] ?? def;
export function set(key, on) { if (all[key] === on) return; all[key] = on; store.set('klap', all); }
/** Zetten en het scherm laten weten dat er iets veranderde. */
export function turn(key, on) { set(key, on); dispatchEvent(new CustomEvent('firn.klap', { detail: { key, on } })); }

/** up: het paneel klapt naar boven dicht (bovenaan het scherm, of in een lijst). Anders naar beneden. */
export const arrow = (on, up) => `<span class="ico pijl" data-up="${up ? 1 : 0}" style="transform:rotate(${on === !!up ? 180 : 0}deg)">${I.down}</span>`;
/** Kop van een paneel: de hele regel is de greep. */
export const grip = (key, on, html, up, cls = '') => `<button class="grip ${cls}" data-klap="${key}" aria-expanded="${on}">${html}${arrow(on, up)}</button>`;
/** Kaart in een lijst met een kop die in- en uitklapt. */
export function fold(key, title, body, { def = true, val = '', style = '' } = {}) {
  const on = isOpen(key, def);
  return `<section class="card vouw ${on ? '' : 'dicht'}" data-zone="${key}"${style ? ` style="${style}"` : ''}><button class="fold" data-klap="${key}" aria-expanded="${on}"><h2>${title}</h2>${val ? `<span class="val alsdicht">${val}</span>` : ''}${arrow(on, true)}</button><div class="kin" ${on ? '' : 'hidden'}>${body}</div></section>`;
}

let swiped = 0;
document.addEventListener('click', e => {
  if (Date.now() - swiped < 350) { swiped = 0; e.stopPropagation(); e.preventDefault(); return; }
  const b = e.target.closest('[data-klap], [data-act]'); if (!b?.dataset.klap) return; // een knop op het paneel gaat voor
  flip(b.dataset.klap, b.getAttribute('aria-expanded') !== 'true', b);
}, true);
function flip(key, on, b) {
  const z = b?.closest('[data-zone]');
  if (z) { // paneel dat niet opnieuw getekend hoeft te worden
    z.classList.toggle('dicht', !on); const k = $('.kin', z); if (k) k.hidden = !on;
    b.setAttribute('aria-expanded', on); const p = $('.pijl', b); if (p) p.style.transform = `rotate(${on === (p.dataset.up === '1') ? 180 : 0}deg)`;
  }
  turn(key, on);
}
// Vegen: begin op een greep of op een paneel met data-veeg. Schuiven en sliders blijven gewoon werken.
let g = null;
document.addEventListener('pointerdown', e => {
  g = null;
  if (e.target.closest('input, [role=slider], .fold')) return;
  const z = e.target.closest('[data-veeg], .grip'); if (!z) return;
  const b = z.dataset.klap ? z : $('[data-klap]', z); if (b) g = { b, id: e.pointerId, x: e.clientX, y: e.clientY };
}, true);
document.addEventListener('pointerup', e => {
  const s = g; g = null; if (!s || s.id !== e.pointerId || !s.b.isConnected) return;
  const dx = e.clientX - s.x, dy = e.clientY - s.y;
  if (Math.abs(dy) < 36 || Math.abs(dy) < Math.abs(dx) * 1.4) return;
  const on = $('.pijl', s.b)?.dataset.up === '1' ? dy > 0 : dy < 0;
  swiped = Date.now(); setTimeout(() => { swiped = 0; }, 350);
  if (on !== (s.b.getAttribute('aria-expanded') === 'true')) flip(s.b.dataset.klap, on, s.b);
}, true);
document.addEventListener('pointercancel', () => { g = null; }, true);

// ---------- schone kaart ----------
const eye = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M2 12c4-8 16-8 20 0-4 8-16 8-20 0z"/><circle cx="12" cy="12" r="3"/>${d}</svg>`;
export const HIDE = eye('<path d="M4 21L20 3"/>'), SHOW = eye('');
/** Knop die alle bediening weghaalt. */
export const cleanBtn = `<button class="btn sq" data-kaal="1" aria-label="Schone kaart, verberg alle knoppen">${HIDE}</button>`;
export const isClean = () => document.body.classList.contains('schoon');
let info = () => ({});
/** Per scherm: wat er op de schone kaart moet blijven staan. { osm, line, rec } */
export function cleanInfo(f) { info = f; }
export function paintClean() {
  const k = $('#kaal'); if (!k) return;
  const { osm = '© OpenStreetMap', line = '', rec = '' } = info(), h = `<div class="kaal-l">${rec ? `<span class="chip">${rec === 'Pauze' ? I.pause : '<i class="recdot"></i>'}${esc(rec)}</span>` : ''}${line ? `<span class="chip">${esc(line)}</span>` : ''}<span class="osm">${osm}</span></div><button class="btn sq" data-kaal="0" aria-label="Knoppen terug">${SHOW}</button>`;
  if (k.firn !== h) { k.firn = h; k.innerHTML = h; }
}
/** Bronvermelding die altijd in beeld moet blijven, ook op de schone kaart. */
export const source = map => `© OpenStreetMap${map?.firnLook?.base === 'sat' ? '<br>Datenquelle: basemap.at' : ''}`;
export function clean(on) {
  if (on === isClean()) return false;
  document.body.classList.toggle('schoon', on); // staat nergens opgeslagen: na opnieuw openen is alles er weer
  if (on) {
    document.body.append(Object.assign(document.createElement('div'), { id: 'kaal' })); paintClean();
    if (!store.get('kaalwist')) { store.set('kaalwist', true); toast('Knoppen terug: het oog rechtsonder, of de terugknop.'); }
  } else $('#kaal')?.remove();
  dispatchEvent(new CustomEvent('firn.klap', { detail: { key: 'schoon', on } }));
  return true;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-kaal]'); if (b) clean(b.dataset.kaal === '1'); });

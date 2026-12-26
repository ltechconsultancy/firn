// Kijk- of rijrichting voor de stip en voor de pijl naar het begin. Zet het kompas aan als iemand het nodig heeft en het scherm aan is, anders uit.
import * as native from './native.js';
import { Richting, fromEvent, diff, norm } from './richting.js';
import { store, toast } from './ui.js';

const STEP = 66; // ms: hooguit 15 keer per seconde tekenen
const NORTH = 4.7; // graden: in het Zillertal wijst het magnetische noorden zoveel naar het oosten (eind 2026); de Android-app rekent dit zelf uit
const S = new Richting(), need = new Set(), fns = new Set();
let on = false, timer = 0, drawn = 0, shown = { k: null, h: 0, wide: false, sure: false }, spot = [0, 0], poor = 0;

/** Wat er nu te zien is: { k: 'koers' | 'kompas' | null, h, wide, sure }. */
export const get = () => shown;
export const listen = f => { fns.add(f); };
/** who = 'stip' of 'begin', at = [lon, lat] van je plek. Zonder vragers staat alles uit. */
export function want(who, yes, at) {
  if (at) spot = [at[1], at[0]];
  if (need.has(who) === !!yes) return;
  if (yes) need.add(who); else need.delete(who);
  sync(); if (yes) kick();
}
/** Elke gps-meting, waar hij ook vandaan komt: { t, lat, lon, speed, acc, dir, dirAcc }. */
export function gps(f) { if (document.hidden) return; S.gps(f, Date.now()); sync(); kick(); }

// ---------- kompas aan en uit ----------
function sync() {
  const yes = need.size > 0 && !document.hidden && !S.steady(Date.now()); // tijdens het rijden telt alleen de gps
  if (yes === on) return;
  on = yes; poor = 0;
  if (native.has()) native.compass(on, ...spot);
  else for (const e of ['deviceorientationabsolute', 'deviceorientation']) (on ? addEventListener : removeEventListener)(e, turned);
}
globalThis.onFirnCompass = (h, acc) => { if (on) { S.compass(h, acc, Date.now()); kick(); } };
let heard = 0;
function turned(e) {
  const t = Date.now(); if (t - heard < 60) return;
  const r = fromEvent(e, screen.orientation?.angle ?? window.orientation ?? 0); if (!r) return;
  heard = t; S.compass(r.h + NORTH, r.acc, t); kick();
}
/** Alleen in een tik: een iPhone vraagt eerst toestemming voor het kompas. */
export function ask() { try { if (!native.has()) globalThis.DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch { /* geen kompas */ } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); S.clear(); tell({ ...shown, k: null }); } sync(); });

// ---------- vloeiend in beeld ----------
function kick() { clearTimeout(timer); timer = setTimeout(tick, Math.max(0, drawn + STEP - performance.now())); }
function tell(w) { shown = w; for (const f of fns) f(w); }
function tick() {
  if (!need.size || document.hidden) return;
  const t = Date.now(), w = S.at(t); let more = false;
  sync();
  if (!w) { if (shown.k) { drawn = performance.now(); tell({ ...shown, k: null, sure: false }); } }
  else {
    const d = diff(w.h, shown.h); let h = w.h;
    if (shown.k && Math.abs(d) > 1) { h = norm(shown.h + d * .35); more = true; } // van kompas naar koers draait de pijl door, hij springt niet
    if (!shown.k || Math.abs(diff(h, shown.h)) >= .5 || w.k !== shown.k || w.wide !== shown.wide || w.sure !== shown.sure) { drawn = performance.now(); tell({ ...w, h }); }
  }
  hint(t);
  if (more) timer = setTimeout(tick, STEP); else if (w || on && S.poor(t)) timer = setTimeout(tick, 1000); // stil: alleen kijken of het nog klopt
}
/** Kompas in de war: één keer uitleggen hoe je hem ijkt, daarna nooit meer. In de Toestelcheck staat het altijd. */
function hint(t) {
  if (!on || !S.poor(t) || S.steady(t)) { poor = 0; return; }
  poor ||= t;
  if (t - poor < 5000 || store.get('kompastip')) return;
  store.set('kompastip', 1);
  toast('Het kompas klopt nog niet. Draai een paar keer een 8 met je telefoon, weg van metaal en magneten.');
}
export const _s = S;

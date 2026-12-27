// Alles wat een gewone browser zelf moet doen: plek, stem en scherm aan tijdens navigeren, en deelbare links.
// In de Android-app (native.has()) doet dit bestand niets: daar regelt Android het.
import * as native from './native.js';
import { I, store, toast } from './ui.js';
import * as kompas from './kompas.js';
import { D, loadPoi } from './data.js';

export const web = () => !native.has();
/** De website (site/bouw.sh) zet hier zijn versie neer; leeg als web/ los draait. */
export const SITE = globalThis.document?.documentElement.dataset.site || '';
const vinger = () => matchMedia('(pointer: coarse)').matches;
/** Computer: het paneel staat naast de kaart (zelfde grens als site.css), dus er ligt niets over de kaart heen. */
export const breed = () => !!SITE && matchMedia('(min-width: 900px) and (min-height: 500px)').matches && !document.body.classList.contains('schoon');

// ---------- plek ----------
let f = null, geen = null, kijkt = null, gehoord = 0, begonnen = 0, vraagt = false, klok = 0, weg = 0;
const get = (x, min) => (Number.isFinite(x) && x >= min ? x : null);
function meting(p) {
  if (!f) return;
  const c = p.coords, nu = Date.now(), t = Math.abs(p.timestamp - nu) > 3600e3 ? nu : p.timestamp; // een enkele browser telt vanaf een ander jaar
  if (nu - t > 20e3) return; // een oude, bewaarde plek
  gehoord = nu;
  f({ t, lat: c.latitude, lon: c.longitude, alt: c.altitude, speed: get(c.speed, 0), acc: c.accuracy, dir: get(c.heading, 0) });
}
const mis = e => { if (e.code === 1 && f) { const g = geen; los(); g?.(); } }; // niet gevonden of te laat: dat staat als 'Geen gps' in beeld
function kijk() {
  if (kijkt != null) navigator.geolocation.clearWatch(kijkt);
  begonnen = Date.now();
  kijkt = navigator.geolocation.watchPosition(meting, mis, { enableHighAccuracy: true, maximumAge: 0 });
}
/** Sta je stil, dan meldt een browser soms niets meer. Dan vragen we het zelf, en na een halve minuut beginnen we opnieuw. */
function pols() {
  const nu = Date.now();
  if (!f || document.hidden || nu - Math.max(gehoord, begonnen) < 8000) return;
  if (nu - begonnen > 30e3) kijk();
  if (vraagt) return;
  vraagt = true;
  navigator.geolocation.getCurrentPosition(p => { vraagt = false; meting(p); }, e => { vraagt = false; mis(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10e3 });
}
/** Metingen in dezelfde vorm als window.onFirnFix. weigert = geen toestemming. */
export function volg(fix, weigert) {
  if (!navigator.geolocation) return { ok: false, reason: 'gps' };
  f = fix; geen = weigert;
  if (kijkt == null) { gehoord = 0; vraagt = false; kijk(); klok = setInterval(pols, 4000); }
  wakker();
  return { ok: true };
}
export function los() {
  f = geen = null; clearInterval(klok);
  if (kijkt != null) navigator.geolocation?.clearWatch(kijkt);
  kijkt = null; slot?.release?.().catch(() => {}); slot = null;
}

// ---------- scherm aan ----------
let slot = null, gezegd = false;
async function wakker() {
  if (slot || document.hidden) return;
  try {
    slot = {}; // bezig met vragen
    const s = await navigator.wakeLock.request('screen');
    if (!f) { s.release(); slot = null; return; }
    slot = s; s.addEventListener('release', () => { if (slot === s) slot = null; });
  } catch {
    slot = null;
    if (!gezegd && f && vinger()) { gezegd = true; toast('Je browser houdt het scherm niet vanzelf aan. Zet automatisch vergrendelen zelf even uit.'); }
  }
}
globalThis.document?.addEventListener('visibilitychange', () => {
  if (native.has() || !f) return;
  if (document.hidden) { weg = Date.now(); return; }
  kijk(); wakker(); // een iPhone hervat de metingen niet altijd uit zichzelf
  if (weg && Date.now() - weg > 20e3) toast('Firn was even niet in beeld. Zolang stond de navigatie stil.');
  weg = 0;
});

// ---------- stem en trillen ----------
const S = () => globalThis.speechSynthesis;
let spreekt = null, open = false;
/** Alleen een stem op het toestel zelf, nooit via internet. */
export function stem() { const l = (S()?.getVoices() || []).filter(v => /^nl/i.test(v.lang) && v.localService); return l.find(v => /^nl.nl/i.test(v.lang)) || l[0] || null; }
const klaar = () => new Promise(ok => { if (!S() || S().getVoices().length) return ok(); const t = setTimeout(ok, 2000); S().addEventListener?.('voiceschanged', () => { clearTimeout(t); ok(); }, { once: true }); }); // de lijst komt soms later
let beurt = 0;
/** weg() als er geen Nederlandse stem is. Een nieuwe tekst vervangt de vorige. */
export async function zeg(text, weg) {
  const b = ++beurt;
  if (!stem()) await klaar();
  if (b !== beurt) return;
  const v = stem(); if (!v) return weg?.();
  S().cancel();
  spreekt = Object.assign(new SpeechSynthesisUtterance(text), { voice: v, lang: v.lang.replace('_', '-') }); // bewaren: anders ruimt een browser hem halverwege op
  S().speak(spreekt);
}
export const stil = () => { beurt++; S()?.cancel(); };
export const geenStem = () => toast(/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'Zet een Nederlandse stem op je toestel: Instellingen, Toegankelijkheid, Gesproken materiaal, Stemmen. Open Firn daarna opnieuw.' : 'Deze browser heeft geen Nederlandse stem. Zet er een aan bij de instellingen voor spraak van je toestel, of kijk mee op het scherm.');
/** Kan dit toestel trillen? Een iPhone en een computer niet: dan ook geen knop. */
export const trilt = () => native.has() || !!navigator.vibrate && vinger();
// Een iPhone laat stem en kompas alleen toe als ze voor het eerst in een tik gestart worden.
globalThis.document?.addEventListener('click', e => {
  if (native.has() || !e.target.closest('.nv, [data-do]')) return;
  const d = e.target.closest('[data-do]')?.dataset.do;
  if (d === 'start' || d === 'here') kompas.ask();
  if (open || !S() || !(d === 'say' || store.get('nav-geluid')?.say)) return;
  open = true;
  try { S().speak(Object.assign(new SpeechSynthesisUtterance(' '), { volume: 0 })); } catch { /* geen spraak */ }
}, true);

/** Onder een route: eerlijk over wat een browser niet kan. */
export const regel = stemAan => (native.has() ? '' : `<p class="nv-note soft">${I.phone}<span>Laat Firn open en het scherm aan. Gaat het scherm uit, dan stopt navigeren in een browser. De Android-app gaat dan wel door.${stemAan ? '' : ' De stem staat uit, die zet je onderweg aan.'}</span></p>`);
/** Voor de Toestelcheck. */
export function rijen(row) {
  const v = stem();
  return [row('wakeLock' in navigator ? 'ok' : 'none', 'Scherm aan houden', '', 'wakeLock' in navigator ? 'Tijdens navigeren blijft het scherm aan. Gaat het toch uit, dan staat de navigatie stil.' : 'Zet tijdens navigeren automatisch vergrendelen zelf uit.'),
    row(v ? 'ok' : 'none', 'Nederlandse stem', '', v ? 'Staat uit tot je hem onderweg aanzet.' : 'Geen Nederlandse stem op dit toestel gevonden. De aanwijzingen staan wel in beeld.'),
    row(trilt() ? 'ok' : 'none', 'Trillen', '', trilt() ? 'Voelbaar verschil tussen links en rechts.' : 'Deze browser kan niet trillen.')];
}

// ---------- in de legenda ----------
export const APP = 'https://github.com/ltechconsultancy/firn/releases/latest';
export const vak = () => (native.has() ? '' : `${SITE ? '<section class="card" id="sitevak"></section>' : ''}<p class="small" style="margin-bottom:12px"><a href="${APP}" target="_blank" rel="noopener noreferrer" style="color:inherit">Android-app downloaden</a>. Die kan ook opnemen, en navigeert door met het scherm uit.</p>`);

// ---------- deelbare links: #kaart/piste-<id>, lift-<id>, halte-<id>, punt-<lat>,<lon> of naar~<doel>~<begin>~<niveau> ----------
export const deelknop = l => (native.has() || !l ? '' : `<button class="btn br-deel" data-act="deellink" data-l="${l}">${I.share}Deel link</button>`);
const punt = ([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`;
const teken = to => (to.poi ? 'p' + punt(to.poi.geometry.coordinates) : (to.lift || to.run || '') + (to.at ? '_' + to.at : ''));
export const kaartlink = id => `${D.byId[id].properties.k === 'run' ? 'piste' : 'lift'}-${id}`;
export const puntlink = h => (h && h.k !== 'loc' ? 'punt-' + punt(h.at) : ''); // 'loc' = iemand die zijn plek deelt (volgen.js): die geef je niet door
/** Link van een route. Begint hij op je eigen plek, dan gaat alleen het doel mee: waar jij bent gaat niemand iets aan. */
export function routelink({ dest, from, prop, level }) {
  const b = from || prop, d = dest.to;
  if (b && teken(b.to) && teken(d)) return `naar~${teken(d)}~${teken(b.to)}~${level}`;
  return d.poi ? 'punt-' + punt(d.poi.geometry.coordinates) : d.lift || d.run ? kaartlink(d.lift || d.run) : '';
}
export const acts = {
  async deellink(b) {
    const url = `${location.origin}${location.pathname}#kaart/${b.dataset.l}`;
    if (navigator.share && vinger()) { try { await navigator.share({ title: 'Firn', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link gekopieerd.'); } catch { toast(url); }
  },
};
const poiBij = s => { const [la, lo] = s.split(',').map(Number); return D.poi.find(q => Math.abs(q.geometry.coordinates[0] - lo) < 2e-5 && Math.abs(q.geometry.coordinates[1] - la) < 2e-5); };
const SOORT = { food: 'Hut of restaurant', peak: 'Berg', place: 'Plaats', wc: 'Wc' };
/** Een link openen. k: { open(id), spot(naam, soort, k, at), nav() }. Klopt hij niet, dan gewoon de kaart. */
export async function openLink(arg, k) {
  try { arg = decodeURIComponent(arg || ''); } catch { return; }
  let m;
  if ((m = /^(?:piste|lift)-(\w+)$/.exec(arg))) return D.byId[m[1]] ? k.open(m[1]) : toast('Deze piste of lift staat niet meer op de kaart.');
  if ((m = /^punt-([\d.]+,[\d.]+)$/.exec(arg))) { await loadPoi(); const p = poiBij(m[1]); if (p) k.spot(p.properties.n || SOORT[p.properties.k], SOORT[p.properties.k] || '', p.properties.k, p.geometry.coordinates); return; }
  if (!(m = /^naar~([^~]+)~([^~]+)~(\w+)$/.exec(arg))) return;
  const n = await k.nav(), doel = s => {
    if (s[0] === 'p' && s.includes(',')) { const p = poiBij(s.slice(1)); return p && n.destOf({ k: p.properties.k, label: p.properties.n, at: p.geometry.coordinates }); }
    const [id, at] = s.split('_'); if (!D.byId[id]) return null;
    const d = n.destOf({ id }); return at === 'bottom' || at === 'top' ? { ...d, to: { ...d.to, at } } : d;
  }, a = doel(m[1]), b = doel(m[2]);
  if (a && b) n.vanLink(a, { to: b.to, label: b.label }, m[3]); else toast('Deze route klopt niet meer met de kaart.');
}

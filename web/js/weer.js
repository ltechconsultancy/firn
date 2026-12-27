// Weer in beeld, gedeeld door Sneeuw en de kaart: tekens, het blok 'nu', de dagen en de keuze Berg, Midden of Dal. Gegevens: live.js (weather).
import { I, esc, num, store } from './ui.js';
import * as live from './live.js';

/** Weercode -> [woord, teken, naam van het teken]. */
export const WX = c => { const [t, k] = c <= 1 ? ['Zon', 'sun'] : c === 2 ? ['Half bewolkt', 'part'] : c === 3 ? ['Bewolkt', 'cloud'] : c <= 48 ? ['Mist', 'fog'] : [56, 57, 66, 67].includes(c) ? ['IJzel', 'rain'] : c <= 57 ? ['Motregen', 'rain'] : c <= 67 ? ['Regen', 'rain'] : c <= 77 ? ['Sneeuw', 'snowy'] : c <= 82 ? ['Buien', 'rain'] : c <= 86 ? ['Sneeuwbuien', 'snowy'] : ['Onweer', 'storm']; return [t, I[k], k]; };
export const TEKENS = ['sun', 'part', 'cloud', 'fog', 'rain', 'snowy', 'storm'];
export const graad = w => `${num(w.temp)}°`;

// ---------- Berg, Midden of Dal ----------
/** Je keuze geldt voor alle gebieden en wordt onthouden. Heeft een gebied die plek niet, dan de berg. */
export const kies = l => { const k = store.get('weerplek', 'berg'); return l.find(p => p.k === k) || l[0]; };
export const zet = k => store.set('weerplek', k);
export const keuze = (l, p) => (l.length < 2 ? '' : `<div class="seg4 wkeus" role="group" aria-label="Weer op welke hoogte">${l.map(x => `<button data-act="weerplek" data-v="${x.k}" aria-pressed="${x === p}">${live.SOORT[x.k]}<small>${graad(x.w)}</small></button>`).join('')}</div>`);
/** "Gefrorene Wand, 3.233 m"; zonder naam (oud bewaard antwoord) "Op 2.660 m". */
export const waar = p => (p.n ? `${esc(p.n)}, ${num(p.e)} m` : `Op ${num(p.e)} m`);

// ---------- nu en de komende dagen ----------
export const nu = ({ w }) => { const [t, ic] = WX(w.code); return `<div class="row" style="margin-top:8px"><span style="width:44px;height:44px;flex:none">${ic}</span><div class="num"><b style="font-size:32px">${graad(w)}</b></div><div class="g"><b>${t}</b><p class="small">Wind ${num(w.wind)}, stoten ${num(w.gust)} km/u${w.zero != null ? `. Vorstgrens ${num(Math.round(w.zero / 50) * 50)} m` : ''}</p></div></div>`; };
/** Wat er valt: sneeuw in cm, en regen in mm als dat ertoe doet. Een dag met regen in het dal is niet droog. */
export const valt = (snow, rain) => { const l = [snow >= .5 ? `+${num(snow)} cm` : '', rain >= (snow >= .5 ? 2 : .5) ? `${num(rain)} mm regen` : ''].filter(Boolean); return l.length ? l : ['droog']; };
export function dagen({ w }) {
  const today = new Date().toLocaleDateString('sv');
  return `<div class="wx">${w.days.filter(d => d[0] >= today).slice(0, 4).map(d => `<div><b>${d[0] === today ? 'vandaag' : live.day(Date.parse(d[0] + 'T12:00')).slice(0, 2)}</b>${WX(d[1])[1]}<div class="small" style="color:var(--ink)">${num(d[2])}° / ${num(d[3])}°</div><div class="small">${valt(d[4], d[6]).join('<br>')}</div></div>`).join('')}</div>`;
}
/** Eerlijk over wat het is. */
export const SOM = 'Verwachting van een weermodel, geen meting.';

// Scherm Melding: hoe ziet de melding eruit op het vergrendelscherm en in de balk. De keuze bewaart Android, hij werkt meteen door in een melding die er al staat.
import { I, put, toast, every } from './ui.js';
import * as native from './native.js';
import { go } from './app.js';

let el;
const NAMES = { zwart: 'Zwart', lime: 'Lime', kaart: 'Kaart' };
/** Klein voorbeeld op de knop: zelfde kleuren als Look.java. */
const C = { zwart: ['#0A0A0A', '#FAFAFA', '#CAFC03', '#0A0A0A', '#CAFC03'], lime: ['#CAFC03', '#0A0A0A', '#0A0A0A', '#CAFC03', '#0A0A0A'], kaart: ['#FAFAFA', '#0A0A0A', '#CAFC03', '#0A0A0A', '#CAFC03'] };
const mini = k => { const [bg, ink, tile, arrow, go1] = C[k];
  return `<svg viewBox="0 0 100 74" aria-hidden="true"><rect x=".5" y=".5" width="99" height="73" rx="9" fill="${bg}" ${k === 'kaart' ? 'stroke="#B5B5B5"' : ''}/><rect x="8" y="8" width="18" height="18" fill="${tile}" ${k === 'kaart' ? 'stroke="#0A0A0A" stroke-width="1.5"' : ''}/><path d="M21 22v-7h-7M17 11l-4 4 4 4" fill="none" stroke="${arrow}" stroke-width="2.4"/><text x="31" y="24" font-size="19" font-weight="700" fill="${ink}" font-family="inherit" letter-spacing="-.8">170</text><text x="66" y="24" font-size="9" font-weight="700" fill="${ink}" font-family="inherit">m</text>
    ${k === 'kaart' ? '<rect x="8" y="32" width="84" height="19" fill="#E4EBF1" stroke="#0A0A0A" stroke-width="1.5"/><path d="M9 47C30 30 50 52 91 36" fill="none" stroke="#0A0A0A" stroke-width="5"/><path d="M9 47C30 30 50 52 91 36" fill="none" stroke="#CAFC03" stroke-width="2.8"/>' : `<rect x="8" y="33" width="58" height="4" fill="${ink}"/><rect x="8" y="43" width="84" height="5" fill="${ink}" opacity=".28"/><rect x="8" y="43" width="38" height="5" fill="${k === 'lime' ? ink : tile}"/>`}
    <rect x="8" y="56" width="39" height="11" fill="${go1}" ${k === 'kaart' ? 'stroke="#0A0A0A" stroke-width="1.5"' : ''}/><rect x="53.7" y="56.700" width="37.600" height="9.600" fill="none" stroke="${ink}" stroke-width="1.5"/></svg>`; };
const TEXT = { zwart: 'Zwart blok met lime. Rustig, en goed te lezen in de zon.', lime: 'Helemaal lime. Valt het meest op.', kaart: 'Wit, met een strook van de kaart: je route, of je spoor tijdens het opnemen.' };

export function show(root) {
  el = root; el.innerHTML = '<div class="page"></div>'; draw();
  const stop = every(1500, draw);
  return () => { stop(); el = null; };
}
const sw = (k, on, name, text) => `<button class="item" role="switch" aria-checked="${on}" data-act="zet" data-k="${k}" data-v="${!on}"><span class="g"><b>${name}</b><span class="small">${text}</span></span><span class="sw">${on ? I.check : ''}</span></button>`;
function draw() {
  if (!el) return;
  const n = native.noteState(), s = NAMES[n.style] ? n.style : 'zwart';
  put(el.querySelector('.page'), `<div class="head"><div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><h1 style="font-size:26px">Melding</h1></div></div>
  <div class="stijl" role="group" aria-label="Stijl">${Object.keys(NAMES).map(k => `<button data-act="zet" data-k="style" data-v="${k}" aria-pressed="${s === k}">${mini(k)}<span>${s === k ? I.check : ''}${NAMES[k]}</span></button>`).join('')}</div>
  <p class="small" style="margin:0 0 18px">${TEXT[s]}</p>
  <button class="btn big ${n.demo ? '' : 'pri'}" data-act="demo" data-on="${!n.demo}">${n.demo ? I.x : I.phone}${n.demo ? 'Stop voorbeeld' : 'Voorbeeld tonen'}</button>
  <p class="small" style="margin:10px 0 22px">${n.demo ? 'Trek de balk naar beneden, of zet je scherm uit en weer aan. Elke 8 seconden komt de volgende.' : 'Alle standen na elkaar, als echte melding met testgegevens. Kijk ook op je vergrendelscherm.'}</p>
  <h2 style="margin-bottom:10px">Hoeveel</h2>
  <div class="grp nv-seg" role="group" aria-label="Uitgebreid of compact">${[['false', 'Uitgebreid'], ['true', 'Compact']].map(([v, t]) => `<button data-act="zet" data-k="small" data-v="${v}" aria-pressed="${String(!!n.small) === v}">${t}</button>`).join('')}</div>
  <p class="small" style="margin:8px 0 18px">${n.small ? 'Eén regel met het belangrijkste. De knoppen staan eronder als je hem uitklapt.' : 'Met cijfers, balk of kaart en grote knoppen.'}</p>
  <div class="list">${sw('secret', !!n.secret, 'Privé op vergrendelscherm', 'Dan staat er alleen dat Firn loopt.')}${n.canLive ? sw('live', !!n.live, 'Live in de statusbalk', 'Afstand naast de klok bij navigatie.') : ''}</div>
  ${n.canLive && n.live ? `<p class="small" style="margin-top:10px">${n.liveNo ? 'Je telefoon laat dit voor Firn niet toe. Je ziet daarom gewoon je eigen stijl.' : 'Dit is de vorm van Android zelf. Jouw stijl geldt dan bij opnemen, niet bij navigatie.'}</p>` : ''}
  <button class="btn choice" style="margin-top:20px" data-act="regel"><span>Instellingen van Android<span class="small">Vergrendelscherm, vorm en plek</span></span>${I.next}</button></div>`);
}
export const acts = {
  back: () => (history.length > 1 ? history.back() : go('info')),
  zet(b) { native.setNote(b.dataset.k, b.dataset.v); draw(); },
  demo(b) { demo(b.dataset.on === 'true'); draw(); },
  regel: () => native.openSettings('note'),
};
/** Ook vanuit de Toestelcheck. */
export function demo(on) {
  const r = native.noteDemo(on);
  if (!r.ok) toast(r.reason === 'notify' ? 'Geef Firn eerst toestemming voor meldingen.' : 'Het voorbeeld start niet. Probeer het nog eens.');
  else if (on) toast('Trek de balk naar beneden, of kijk op je vergrendelscherm.');
}
export const refresh = draw;
/** Rij naar dit scherm, voor de i-knop en Opnemen. */
export const link = () => (native.canNote() ? `<button class="btn choice" data-act="melding"><span>Melding<span class="small">Stijl ${NAMES[native.noteState().style] || 'Zwart'}, met voorbeeld</span></span>${I.next}</button>` : '');

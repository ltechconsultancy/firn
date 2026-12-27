// Legenda, bronnen en versie.
import { I, themeRow } from './ui.js';
import * as native from './native.js';
import { go } from './app.js';
import * as K from './klap.js';
import * as update from './update.js';
import { link } from './meldkeuze.js';
import { EYE, can } from './volgen.js';
import * as Web from './browser.js';
const line = (c, dash) => `<svg class="swatch" viewBox="0 0 44 18"><path d="M3 9h38" stroke="${c}" stroke-width="${dash ? 4 : 7}" ${dash ? 'stroke-dasharray="7 5"' : ''}/></svg>`;
const lift = c => `<svg class="swatch" viewBox="0 0 44 18"><path d="M3 9h38M9 4v10M22 4v10M35 4v10" stroke="${c}" stroke-width="2.4"/></svg>`;
const shut = `<span class="swatch" style="display:flex;justify-content:center"><svg width="18" height="18" viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/><path d="M5 5l8 8M13 5l-8 8" stroke="var(--ink)" stroke-width="2.6"/></svg></span>`;
export function show(el) {
  el.innerHTML = `<div class="page"><div class="head"><div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><h1 style="font-size:26px">Legenda</h1></div></div>
  <section class="weergave"><h2>Weergave</h2>${themeRow()}</section>
  ${link()}
  ${K.fold('leg-kaart', 'Kleuren en tekens', `
    <div class="leg">${line('var(--blauw)')}Blauw, makkelijk</div><div class="leg">${line('var(--rood)')}Rood, gemiddeld</div><div class="leg">${line('var(--zwart)').replace('<path', '<rect x="0" y="3" width="44" height="12" fill="#fff"/><path')}Zwart, moeilijk</div><div class="leg">${line('var(--route)')}Skiroute of overig</div>
    <div class="leg">${lift('var(--ink)')}Lift</div><div class="leg">${lift('var(--muted)')}Lift dicht of in voorbereiding</div><div class="leg">${line('var(--rood)', 1)}Piste dicht of in voorbereiding</div><div class="leg">${shut}Dicht of in voorbereiding</div><div class="leg"><svg class="swatch" viewBox="0 0 44 18"><path d="M4 9h36" stroke="#00796B" stroke-width="8" stroke-linecap="round"/><path d="M4 9h36" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>Bus, met haltes als je inzoomt</div><div class="leg"><svg class="swatch" viewBox="0 0 44 18"><path d="M3 9h38" stroke="#4E342E" stroke-width="7"/><path d="M3 9h38" stroke="#fff" stroke-width="3" stroke-dasharray="8 8"/></svg>Trein, Zillertalbahn</div><div class="leg"><svg class="swatch" viewBox="0 0 44 18"><path d="M3 9h38" stroke="#0A0A0A" stroke-width="16"/><path d="M4 9h36" stroke="#CAFC03" stroke-width="12"/><path d="M4 9h36" stroke="var(--rood)" stroke-width="5"/></svg>Je route</div>
    <p class="small" style="margin-top:8px">Dicht staat alleen op de kaart als de status van vandaag is. Pisten zonder status staan er gewoon op: kijk altijd op de borden.</p>`)}
  ${K.fold('leg-nav', 'Navigatie', `<p class="small">De route loopt alleen over pisten, skiroutes en liften op de kaart en werkt zonder internet. De tijden zijn een schatting. De liftstatus ververst een paar keer per dag, in de Zillertal Arena en Hochzillertal hooguit elke 10 minuten: borden en afsluitingen op de piste gaan altijd voor.</p>
    ${Web.trilt() ? '<p class="small" style="margin-top:8px">Trillen: links één keer lang, rechts twee keer kort, lift of rechtdoor één keer kort, van de route af vier keer kort.</p>' : ''}`)}
  ${K.fold('leg-bronnen', 'Bronnen', `
    <p><b>Kaart, pisten en liften:</b> © OpenStreetMap-bijdragers (ODbL), via OpenSkiMap en OpenSkiData</p>
    <p style="margin-top:8px"><b>Liftstatus en sneeuwhoogte:</b> LiftRadar, liftradar.eu (CC BY 4.0), bron intermaps.com.</p>
    <p style="margin-top:8px"><b>Lawinebericht en meetstations:</b> avalanche.report</p>
    <p style="margin-top:8px"><b>Weer:</b> Open-Meteo (CC BY 4.0), 14 dagen met ECMWF</p>
    <p style="margin-top:8px"><b>Sneeuwkaart:</b> Data: GeoSphere Austria (data.hub.geosphere.at), CC BY 4.0. Water is omgerekend naar cm: een schatting</p>
    <p style="margin-top:8px"><b>Bus en trein:</b> dienstregelingen winter 2026/27 van Hochzillertal, Zillertal Arena en Zillertaler Verkehrsbetriebe, overgenomen op 26 december 2026. Verwachte tijden, zonder garantie. Haltes en lijnen: © OpenStreetMap-bijdragers</p>
    <p style="margin-top:8px"><b>Satelliet:</b> Datenquelle: <a href="https://basemap.at" target="_blank" rel="noopener noreferrer" style="color:inherit">basemap.at</a>, orthofoto (CC BY 4.0)</p>
    <p style="margin-top:8px"><b>Hoogtemodel:</b> Mapterhorn, met BEV, Land Salzburg en anderen (CC BY 4.0)</p>
    <p style="margin-top:8px"><b>Kaartsoftware:</b> MapLibre GL JS (BSD)</p>`)}
  ${native.canVolg() || can() ? `<button class="btn choice" data-act="volgen"><span>Volgen<span class="small">Deel met een link waar je bent, of doe mee</span></span><span class="ico">${EYE}</span></button>` : ''}
  <button class="btn choice" data-act="toestel"><span>Toestelcheck<span class="small">Wat werkt er op dit toestel?</span></span>${I.next}</button>
  ${update.slot()}${Web.vak()}
  <p class="small">Firn ${native.state().version || '0.3.10'}. ${native.has() ? 'Privé, zonder account. Je sporen blijven op deze telefoon, behalve wat je zelf deelt.' : 'Zonder account en zonder statistiek. Je plek blijft op dit toestel.'}</p></div>`;
  update.sync(); dispatchEvent(new Event('firn.legenda'));
}
export const acts = { back: () => history.length > 1 ? history.back() : go('kaart'), toestel: () => go('toestel'), volgen: () => go('volgen'), melding: () => go('melding') };

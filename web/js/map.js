// Winterkaart met MapLibre: reliëf, pisten, liften, hutten. Alles uit bestanden in de app.
import * as ML from '../vendor/maplibre-gl.mjs';
import { D } from './data.js';
import { AREAS } from './names.js';
import { resort, fresh, weathers, weatherOld } from './live.js';
import { WX, TEKENS, graad } from './weer.js';
import { lines, BAND, meters, slice } from './lanes.js';
import * as L_ from './lagen.js';

const abs = p => new URL(p, document.baseURI).href;
ML.setWorkerUrl(abs('vendor/maplibre-gl-worker.mjs'));
export { ML };
import { isDark, I } from './ui.js';
export { isDark };
const FONT = ['Noto Sans Medium'];
export const BOUNDS = [[11.60, 47.02], [12.20, 47.42]];
export const VALLEY = [[11.60, 47.04], [12.19, 47.37]];
/** Snelheid in km/u met de kleur van je eigen spoor, zoals gekozen bij Mijn route (lagen.js). */
export const speeds = L_.speeds;
export const OWN = '#CAFC03'; // je spoor in één kleur, tijdens een opname
export const speedBin = v => Math.max(0, Math.min(4, Math.floor(v * 3.6 / 20)));

/** Kleuren per ondergrond: light, dark, contrast (fel zonlicht) of sat. */
const THEME = {
  dark: {
  bg: '#1D242B', wood: '#18262A', glacier: '#24384A', water: '#16405F', river: '#25597F', town: '#2A2E33', road: '#434B53', road1: '#5A6570', rail: '#5A6570',
  shadow: '#05080B', light: '#5E7488', acc: '#0E1419', text: '#F4F7FA', halo: '#0A0D10', dim: '#AEBBC7', lift: '#FFFFFF', liftHalo: '#0A0A0A', casing: '#F4F7FA',
  blauw: '#2F8DF5', rood: '#F0383F', zwart: '#0A0A0A', route: '#9C80DA', shut: '#8D9AA6', sky: '#0A0D10', fog: '#1D242B', ex: .5,
  },
  light: {
  bg: '#F3F7FB', wood: '#D3E0DA', glacier: '#D4ECFA', water: '#8FC4E8', river: '#8FC4E8', town: '#E3DFDA', road: '#FFFFFF', road1: '#FFFFFF', rail: '#9AA3AB',
  shadow: '#567392', light: '#FFFFFF', acc: '#8FA6BB', text: '#0A0A0A', halo: '#FFFFFF', dim: '#3F4C59', lift: '#0A0A0A', liftHalo: '#FFFFFF', casing: '#FFFFFF',
  blauw: '#0B6BD3', rood: '#DB1F26', zwart: '#0A0A0A', route: '#6B4FA0', shut: '#5E6B77', sky: '#BFD9EE', fog: '#F3F7FB', ex: .36,
  },
};
THEME.contrast = { ...THEME.light, bg: '#FFFFFF', wood: '#FFFFFF', glacier: '#FFFFFF', town: '#E6E6E6', water: '#7DB4E6', river: '#A9CDEE', road: '#C4C4C4', road1: '#A8A8A8', rail: '#8A8A8A', ex: 0, blauw: '#0046C7', rood: '#D90012', route: '#5A2D9C', dim: '#0A0A0A', fog: '#FFFFFF' };
THEME.sat = { ...THEME.light, bg: '#3B4238', text: '#FFFFFF', halo: '#0A0A0A', dim: '#FFFFFF', blauw: '#1478F0', rood: '#F0222B', route: '#8E62E8', shut: '#C9D2DA', liftHalo: '#FFFFFF', fog: '#8FA6BB' };
const BLIND = { blauw: '#0072B2', rood: '#D55E00', zwart: '#0A0A0A', route: '#A3488F' }; // Okabe en Ito: ook te onderscheiden met rood-groenblindheid
const pal = (theme, look) => ({ ...THEME[theme], ...(look?.colors === 'blind' ? { ...BLIND, ...(theme === 'dark' ? { blauw: '#3FA3E0', rood: '#F07A1E', route: '#CC79B4' } : {}) } : {}), ...(L_.purple() ? { route: look?.colors === 'blind' ? (theme === 'dark' ? '#B5B5B5' : '#6E6E6E') : { dark: '#2FB3BC', sat: '#12A5B0' }[theme] || '#00808A' } : {}) }); // eigen spoor paars: skiroutes in een andere tint
/** Welke ondergrond hoort bij de keuze. 'Volgt de app' en Hoogtelijnen gaan mee met licht en donker. */
const themeOf = look => ({ winter: 'light', nacht: 'dark', contrast: 'contrast', sat: 'sat' })[look?.base] || (isDark() ? 'dark' : 'light');
/** Is de ondergrond van deze kaart donker? Los van het thema van de app. */
export const darkMap = map => (map?.firnTheme ? map.firnTheme === 'dark' : isDark());
const DEMB = [11.58, 47.01, 12.22, 47.43];
const Z = (...s) => ['interpolate', ['linear'], ['zoom'], ...s];

let extra = { lijnen: null, sporen: null, bus: null }; // alleen gevuld als de laag aan staat
function style(theme, plain, look) {
  const dark = theme === 'dark', O = look || {}, isSat = theme === 'sat', big = theme === 'contrast' ? 1.3 : 1, grade = O.colors === 'steil', noStatus = O.status === false;
  const c = pal(theme, look), src = f => ({ type: 'geojson', data: abs(`data/${f}.geojson`), tolerance: .5 });
  const kleur = ['match', ['get', 'c'], 'blauw', c.blauw, 'rood', c.rood, 'zwart', c.zwart, c.route], col = grade ? ['match', ['get', 'sl'], ...L_.GRADE.flatMap(([, q], i) => [i, q]), c.route] : kleur;
  const open = noStatus ? ['literal', true] : ['!=', ['get', 'st'], 'shut'], shut = noStatus ? ['literal', false] : ['==', ['get', 'st'], 'shut'], bopen = ['all', BAND, open], bshut = ['all', BAND, shut];
  const W = (...a) => Z(...a.map((v, i) => (i % 2 ? v * big : v))), rw = W(10, 1.5, 12, 2.9, 14, 5.3, 16, 9.5), cw = W(10, 2.5, 12, 4.9, 14, 8.2, 16, 13.4), fade = plain ? .4 : O.tracks && extra.sporen ? .45 : 1, none = ['==', ['get', 'id'], ''], cap = { 'line-cap': 'round', 'line-join': 'round' };
  const casing = dark ? ['match', ['get', 'c'], 'zwart', '#F4F7FA', '#0A0D10'] : c.casing, rank = ['match', ['get', 'c'], 'zwart', 3, 'rood', 2, 'blauw', 1, 0], tick = ['match', ['get', 'st'], 'shut', c.shut, c.lift];
  const L = [
    { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
    { id: 'wood', type: 'fill', source: 'wood', paint: { 'fill-color': c.wood, 'fill-antialias': false } },
    { id: 'glacier', type: 'fill', source: 'glacier', paint: { 'fill-color': c.glacier, 'fill-antialias': false } },
    { id: 'town', type: 'fill', source: 'town', paint: { 'fill-color': c.town, 'fill-antialias': false } },
    { id: 'hill', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': c.ex, 'hillshade-shadow-color': c.shadow, 'hillshade-highlight-color': c.light, 'hillshade-accent-color': c.acc, 'hillshade-illumination-direction': 315 } },
    ...(O.base === 'lijnen' && extra.lijnen ? [
      { id: 'hl', type: 'line', source: 'lijnen', filter: ['any', ['==', ['get', 'k'], 2], ['all', ['==', ['get', 'k'], 1], ['>=', ['zoom'], 11.5]], ['>=', ['zoom'], 13]], paint: { 'line-color': dark ? '#C79A6B' : '#8A5A2B', 'line-width': ['match', ['get', 'k'], 2, 1.4, 1, .8, .5], 'line-opacity': ['match', ['get', 'k'], 2, .85, .6] } }] : []),
    { id: 'veld', type: 'background', layout: { visibility: 'none' } }, // hieronder komt het kleurvlak: sneeuw of steilheid
    { id: 'river', type: 'line', source: 'river', minzoom: 10, layout: { 'line-cap': 'round' }, paint: { 'line-color': c.river, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'k'], 1, 1.2, .2], 15, ['match', ['get', 'k'], 1, 4, 1.5]], 'line-opacity': .8 } },
    { id: 'water', type: 'fill', source: 'water', paint: { 'fill-color': c.water, 'fill-antialias': false } },
    { id: 'road0', type: 'line', source: 'road', minzoom: 11.5, filter: ['<', ['get', 'k'], 3], paint: { 'line-color': dark ? '#0E1216' : '#A8B2BB', 'line-width': Z(11, 2, 15, 8) } },
    { id: 'road', type: 'line', source: 'road', filter: ['any', ['<', ['get', 'k'], 3], ['>=', ['zoom'], 13]], paint: { 'line-color': ['match', ['get', 'k'], 1, c.road1, c.road], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'k'], 1, 1.2, .3], 15, ['match', ['get', 'k'], 3, 2.5, 5.5]] } },
    { id: 'rail', type: 'line', source: 'rail', minzoom: 11, paint: { 'line-color': c.rail, 'line-width': 1.4, 'line-dasharray': [4, 2] } },
    // bus en trein: een holle lijn (gekleurde rand, licht midden), zo lijkt hij niet op een piste, lift of route. Lijnen op dezelfde weg liggen naast elkaar.
    ...(O.bus && !plain ? [
      { id: 'bus0', type: 'line', source: 'bus', minzoom: 11, filter: ['==', ['get', 's'], 0], layout: cap, paint: { 'line-color': ['get', dark || isSat ? 'd' : 'c'], 'line-width': Z(11, 1.4, 13, 4, 16, 7.5), 'line-offset': ['interpolate', ['linear'], ['zoom'], 12, 0, 13.5, ['*', 2.6, ['get', 'o']], 16, ['*', 5, ['get', 'o']]] } },
      { id: 'bus1', type: 'line', source: 'bus', minzoom: 12.4, filter: ['==', ['get', 's'], 0], layout: cap, paint: { 'line-color': dark ? '#0E1216' : '#FFFFFF', 'line-width': Z(12.4, .5, 13, 1.4, 16, 3), 'line-offset': ['interpolate', ['linear'], ['zoom'], 12, 0, 13.5, ['*', 2.6, ['get', 'o']], 16, ['*', 5, ['get', 'o']]] } },
      { id: 'trein0', type: 'line', source: 'bus', minzoom: 11, filter: ['==', ['get', 's'], 1], paint: { 'line-color': dark || isSat ? '#D7CCC8' : '#4E342E', 'line-width': Z(11, 1.4, 13, 3.4, 16, 6) } },
      { id: 'trein1', type: 'line', source: 'bus', minzoom: 12, filter: ['==', ['get', 's'], 1], paint: { 'line-color': dark ? '#0E1216' : '#FFFFFF', 'line-width': Z(12, .8, 13, 1.7, 16, 3.4), 'line-dasharray': [4, 4] } }] : []),
    { id: 'edge', type: 'fill', source: 'edge', paint: { 'fill-color': c.bg, 'fill-opacity': .3, 'fill-antialias': false } },
    { id: 'poly', type: 'fill', source: 'vlak', minzoom: 11.5, paint: { 'fill-color': col, 'fill-opacity': .16 * fade, 'fill-antialias': false } },
    ...(O.steep ? [{ id: 'steil', type: 'raster', source: 'steil', paint: { 'raster-opacity': dark ? .62 : .58, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }] : []),
    { id: 'run0', type: 'line', source: 'lanes', filter: BAND, layout: { ...cap, 'line-sort-key': rank }, paint: { 'line-color': casing, 'line-width': cw, 'line-opacity': dark ? .85 : .95 * (plain ? .7 : 1) } },
    { id: 'runx', type: 'line', source: 'lanes', filter: bshut, layout: { 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': Z(10, 1.2, 12, 2.2, 14, 3.4, 16, 6), 'line-dasharray': [1.6, 1.3], 'line-opacity': .8 * fade } },
    { id: 'run', type: 'line', source: 'lanes', filter: bopen, layout: { ...cap, 'line-sort-key': rank }, paint: { 'line-color': col, 'line-width': rw, 'line-opacity': fade } },
    // kruising: de bovenste piste nog een keer, met een lichte rand over de onderste
    { id: 'brug0', type: 'line', source: 'bridge', minzoom: 12.3, filter: bopen, layout: { 'line-join': 'round' }, paint: { 'line-color': casing, 'line-width': cw, 'line-opacity': plain ? 0 : 1 } },
    { id: 'brug', type: 'line', source: 'bridge', minzoom: 12.3, filter: bopen, layout: cap, paint: { 'line-color': col, 'line-width': rw, 'line-opacity': plain ? 0 : 1 } },
    ...(O.colors === 'blind' ? [ // patroon erbij: rood heeft een witte streep in het midden, zwart witte stippen
      { id: 'pat-rood', type: 'line', source: 'lanes', minzoom: 11.5, filter: ['all', bopen, ['==', ['get', 'c'], 'rood']], paint: { 'line-color': '#FFFFFF', 'line-width': Z(12, .9, 14, 1.7, 16, 3), 'line-dasharray': [5, 3] } },
      { id: 'pat-zwart', type: 'line', source: 'lanes', minzoom: 11.5, filter: ['all', bopen, ['==', ['get', 'c'], 'zwart']], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': Z(12, 1.2, 14, 2.2, 16, 4), 'line-dasharray': [.01, 3.5] } }] : []),
    ...(O.tracks && extra.sporen ? [ // eigen sporen: lime met zwarte rand, en hoe vaker je er kwam hoe dieper groen
      { id: 'sporen0', type: 'line', source: 'sporen', layout: cap, paint: { 'line-color': '#0A0A0A', 'line-width': Z(10, 3.4, 13, 6, 16, 11) } },
      { id: 'sporen1', type: 'line', source: 'sporen', layout: cap, paint: { 'line-color': L_.heat()[0], 'line-width': Z(10, 1.8, 13, 3.8, 16, 8) } },
      { id: 'sporen', type: 'line', source: 'sporen', layout: cap, paint: { 'line-color': L_.heat()[1], 'line-width': Z(10, 1.8, 13, 3.8, 16, 8), 'line-opacity': .2 } }] : []),
    // een lift is een dunne lijn met dwarsstreepjes en een lichte rand, altijd boven de pisten
    { id: 'lift0', type: 'line', source: 'liftl', filter: BAND, layout: { 'line-cap': 'round' }, paint: { 'line-color': c.liftHalo, 'line-width': Z(10, 2.6, 13, 5.4, 16, 7.5), 'line-opacity': .95 * (plain ? .6 : 1) } },
    { id: 'liftt', type: 'line', source: 'liftl', filter: BAND, minzoom: 12, paint: { 'line-color': tick, 'line-width': Z(12, 5, 14, 8, 16, 12), 'line-dasharray': [.17, 1.5], 'line-opacity': plain ? .4 : 1 } },
    { id: 'liftx', type: 'line', source: 'liftl', filter: bshut, paint: { 'line-color': c.shut, 'line-width': Z(10, 1, 13, 1.8, 16, 2.6), 'line-opacity': fade } },
    { id: 'lift', type: 'line', source: 'liftl', filter: bopen, layout: { 'line-cap': 'round' }, paint: { 'line-color': c.lift, 'line-width': W(10, 1.1, 13, 2, 16, 3), 'line-opacity': plain ? .5 : 1 } },
    // gekozen piste of lift: de rest zakt weg achter een sluier
    { id: 'veil', type: 'background', paint: { 'background-color': c.bg, 'background-opacity': 0, 'background-opacity-transition': { duration: 120 } } },
    ...[['', 'lanes', Z(10, 10, 14, 17, 16, 24), Z(10, 7, 14, 13, 16, 19), rw, col], ['l', 'liftl', Z(10, 10, 14, 15), Z(10, 7, 14, 11), Z(10, 2, 14, 3.4), '#0A0A0A']].flatMap(([k, source, a, b, w, q]) => [[k + 'sel0', a, '#0A0A0A'], [k + 'sel', b, '#CAFC03'], [k + 'selc', w, q]].map(([id, width, color]) => ({ id, type: 'line', source, filter: none, layout: cap, paint: { 'line-color': color, 'line-width': width } }))),
    { id: 'ends', type: 'circle', source: 'ends', minzoom: 11.8, paint: { 'circle-radius': Z(12, 2.6, 15, 6), 'circle-color': c.liftHalo, 'circle-stroke-color': ['match', ['get', 'st'], 'shut', c.shut, c.lift], 'circle-stroke-width': Z(12, 1.5, 15, 2.6), 'circle-opacity': plain ? .6 : 1, 'circle-stroke-opacity': plain ? .6 : 1 } },
  ];
  const halo = { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 };
  if (O.base === 'lijnen' && extra.lijnen) L.push({ id: 'hln', type: 'symbol', source: 'lijnen', minzoom: 12, filter: ['==', ['get', 'k'], 2], layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-font': FONT, 'text-field': ['to-string', ['get', 'e']], 'text-size': 11, 'text-padding': 12 }, paint: { 'text-color': dark ? '#E3BE93' : '#6E4318', 'text-halo-color': c.halo, 'text-halo-width': 1.6 } });
  if (!plain) L.push(
    { id: 'arrow', type: 'symbol', source: 'numbs', filter: open, minzoom: 14.2, layout: {  'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'arrow', 'icon-size': .8, 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': .9 } },
    { id: 'peak', type: 'symbol', source: 'poi', filter: ['==', ['get', 'k'], 'peak'], minzoom: 11.6, layout: { 'icon-image': 'peak', 'text-font': FONT, 'text-field': ['concat', ['get', 'n'], '\n', ['to-string', ['get', 'e']], ' m'], 'text-size': 11.5, 'text-anchor': 'top', 'text-offset': [0, .5], 'text-max-width': 8, 'symbol-sort-key': ['-', 0, ['get', 'e']], 'text-padding': 8 }, paint: { ...halo, 'text-color': c.dim } },
    { id: 'wc', type: 'symbol', source: 'poi', filter: ['in', ['get', 'k'], ['literal', ['wc', 'sos']]], minzoom: 13.6, layout: { 'icon-image': ['get', 'k'], 'icon-padding': 1 } },
    ...(O.bus ? [
      { id: 'halted', type: 'circle', source: 'halte', minzoom: 12.2, maxzoom: 13.4, paint: { 'circle-radius': 3.2, 'circle-color': dark ? '#0E1216' : '#FFFFFF', 'circle-stroke-width': 1.6, 'circle-stroke-color': dark || isSat ? '#F4F7FA' : '#0A0A0A' } },
      { id: 'halte', type: 'symbol', source: 'halte', minzoom: 13.4, filter: ['!', ['get', 'mij']], layout: { 'icon-image': ['get', 'i'], 'icon-allow-overlap': true, 'text-font': FONT, 'text-field': ['step', ['zoom'], '', 14, ['get', 'n']], 'text-size': 12, 'text-anchor': 'left', 'text-offset': [1, 0], 'text-justify': 'left', 'text-max-width': 9, 'text-optional': true, 'icon-padding': 1, 'symbol-sort-key': ['get', 'r'] }, paint: halo },
      { id: 'haltem', type: 'symbol', source: 'halte', minzoom: 11.4, filter: ['get', 'mij'], layout: { 'icon-image': 'halte-m', 'icon-allow-overlap': true, 'text-font': FONT, 'text-field': ['step', ['zoom'], '', 13, ['get', 'n']], 'text-size': 13, 'text-anchor': 'left', 'text-offset': [1.2, 0], 'text-justify': 'left', 'text-max-width': 9, 'text-optional': true }, paint: halo }] : []),
    { id: 'food', type: 'symbol', source: 'poi', filter: ['==', ['get', 'k'], 'food'], minzoom: 13, layout: { 'icon-image': 'food', 'text-font': FONT, 'text-field': ['step', ['zoom'], '', 13.6, ['get', 'n']], 'text-size': 12, 'text-anchor': 'left', 'text-offset': [1, 0], 'text-justify': 'left', 'text-max-width': 9, 'text-optional': true, 'icon-padding': 3 }, paint: halo },
    { id: 'place', type: 'symbol', source: 'poi', filter: ['all', ['==', ['get', 'k'], 'place'], ['any', ['==', ['get', 's'], 1], ['all', ['==', ['get', 's'], 2], ['>=', ['zoom'], 11]], ['>=', ['zoom'], 14]]], layout: { 'text-font': FONT, 'text-field': ['get', 'n'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 's'], 1, 13, 11.5], 14, ['match', ['get', 's'], 1, 17, 2, 14.5, 12]], 'symbol-sort-key': ['get', 's'], 'text-max-width': 8, 'text-padding': 4 }, paint: { ...halo, 'text-halo-width': 2 } },
    { id: 'liftn', type: 'symbol', source: 'liftl', minzoom: 12.4, filter: ['all', BAND, ['has', 'n']], layout: { 'symbol-placement': 'line-center', 'text-font': FONT, 'text-field': ['get', 'n'], 'text-size': Z(12, 11, 15, 14), 'text-offset': [0, -.9], 'text-max-angle': 40, 'text-padding': 3, 'symbol-sort-key': ['-', 0, ['get', 'len']] }, paint: { ...halo, 'text-halo-width': 2.2 } },
    { id: 'shutx', type: 'symbol', source: 'liftl', filter: bshut, minzoom: 11.8, layout: { 'symbol-placement': 'line-center', 'icon-image': 'shut', 'icon-size': Z(12, .75, 14, 1), 'icon-rotation-alignment': 'viewport', 'icon-allow-overlap': true } },
    { id: 'shutr', type: 'symbol', source: 'lanes', filter: ['all', bshut, ['>', ['coalesce', ['get', 'len'], 0], 250]], minzoom: 13.8, layout: { 'symbol-placement': 'line-center', 'icon-image': 'shut', 'icon-size': .85, 'icon-rotation-alignment': 'viewport', 'icon-padding': 0 } },
    // een laag per kleur: MapLibre plakt lijnen met hetzelfde nummer aan elkaar en gaf een rood stuk dan een zwart bordje
    ...['route', 'blauw', 'rood', 'zwart'].map(k => ({ id: 'numb-' + k, type: 'symbol', source: 'numbs', filter: ['all', ['==', ['get', 'c'], k], ['!=', ['get', 'num'], ''], ['<=', ['length', ['get', 'num']], 4]], minzoom: 11.6, layout: { 'symbol-placement': 'line', 'symbol-spacing': 170, 'text-font': FONT, 'text-field': ['get', 'num'], 'text-size': Z(12, 10.5, 15, 14), 'icon-image': 'sh-' + k, 'icon-text-fit': 'both', 'icon-text-fit-padding': [1.5, 4, 1.5, 4], 'text-rotation-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport', 'text-padding': 5, 'icon-padding': 4, 'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'len'], 0]] }, paint: { 'text-color': '#FFFFFF' } })),
    // weer: teken en temperatuur, onder de gebiedsnamen. Past er een niet, dan valt die weg: eerst het midden, dan het dal.
    ...(O.weer ? [{ id: 'weer', type: 'symbol', source: 'weer', layout: { 'text-font': FONT, 'text-field': ['format', ['image', ['get', 'i']], { 'vertical-align': 'center' }, ' ', {}, ['get', 't'], { 'vertical-align': 'center' }], 'text-size': 15, 'icon-image': 'label', 'icon-text-fit': 'both', 'icon-text-fit-padding': [3, 6, 4, 5], 'symbol-sort-key': ['get', 'r'], 'text-padding': 3, 'icon-padding': 3 }, paint: { 'text-color': dark ? '#F4F7FA' : '#0A0A0A' } }] : []),
    { id: 'area', type: 'symbol', source: 'areas', maxzoom: 11.2, layout: { 'text-font': FONT, 'text-field': ['format', ['get', 'n'], { 'font-scale': 1.12 }, ['case', ['has', 'sub'], ['concat', '\n', ['get', 'sub']], ''], { 'font-scale': .88 }], 'text-size': Z(9, 12, 10.5, 14), 'icon-image': 'label', 'icon-text-fit': 'both', 'icon-text-fit-padding': [4, 7, 5, 7], 'text-allow-overlap': true, 'icon-allow-overlap': true, 'text-line-height': 1.25 }, paint: { 'text-color': dark ? '#F4F7FA' : '#0A0A0A' } },
  );
  const off = new Set([...(isSat ? ['wood', 'glacier', 'town', 'hill', 'river', 'water', 'road0', 'road', 'rail', 'edge'] : []), ...(theme === 'contrast' ? ['hill', 'wood', 'edge'] : []), ...(O.names === false ? ['peak', 'place', 'liftn'] : []), ...(O.huts === false ? ['food', 'wc'] : [])]);
  if (isSat) L.splice(1, 0, { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 150, 'raster-brightness-max': .92 } });
  const demSrc = { type: 'raster-dem', tiles: [abs('data/dem/') + '{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, minzoom: 7, maxzoom: 12, bounds: DEMB };
  return {
    version: 8, glyphs: abs('vendor/fonts/') + '{fontstack}/{range}.pbf',
    sources: {
      ...(isSat ? { sat: { type: 'raster', tiles: ['sat://{z}/{y}/{x}'], tileSize: 256, minzoom: 7, maxzoom: 19, bounds: [11.3, 46.95, 12.5, 47.75] } } : {}),
      ...(O.steep ? { steil: { type: 'raster', tiles: [abs('data/steil/') + '{z}/{x}/{y}.webp'], tileSize: 512, minzoom: 10, maxzoom: 12, bounds: DEMB } } : {}),
      ...(O.base === 'lijnen' && extra.lijnen ? { lijnen: { type: 'geojson', data: extra.lijnen, tolerance: .4 } } : {}),
      ...(O.tracks && extra.sporen ? { sporen: { type: 'geojson', data: extra.sporen, tolerance: .5 } } : {}),
      dem: demSrc, dem3: { ...demSrc },
      ...Object.fromEntries(['wood', 'glacier', 'town', 'water', 'river', 'road', 'rail'].map(k => [k, src('base_' + k)])), poi: src('poi'),
      vlak: { type: 'geojson', data: areasOf(), tolerance: .3 },
      lanes: { type: 'geojson', data: laneData(grade), tolerance: .3 }, liftl: { type: 'geojson', data: lines(D.lanes.lift), tolerance: .3 }, bridge: { type: 'geojson', data: grade ? fc([]) : lines(D.lanes.bridge), tolerance: .2 }, numbs: { type: 'geojson', data: lines(D.lanes.num), tolerance: .5 },
      ...(O.bus && !plain ? { bus: { type: 'geojson', data: extra.bus?.l || fc([]), tolerance: .3 }, halte: { type: 'geojson', data: extra.bus?.h || fc([]) } } : {}),
      ...(O.weer && !plain ? { weer: { type: 'geojson', data: weerData() } } : {}),
      edge: { type: 'geojson', data: edge() }, ends: { type: 'geojson', data: ends() }, areas: { type: 'geojson', data: areas() },
    },
    sky: { 'sky-color': c.sky, 'horizon-color': c.fog, 'fog-color': c.fog, 'fog-ground-blend': .75, 'horizon-fog-blend': .8, 'sky-horizon-blend': .7 },
    layers: L.filter(l => !off.has(l.id)),
  };
}
const areasOf = () => fc(D.runs.filter(f => f.geometry.type !== 'LineString'));
/** Pisten naar kleur of, per stuk, naar steilheid. */
let graded = null;
function laneData(grade) {
  if (!grade) return lines(D.lanes.run);
  graded ||= D.lanes.run.flatMap(x => { const c = x.f.geometry.coordinates, g = (x.f.grades ??= L_.grades(c, meters) || 0); if (!g) return [{ ...x, sl: -1 }]; if (g.length === 1) return [{ ...x, sl: g[0][2] }]; const m = meters(x.g.coordinates), T = m[m.length - 1]; return g.map(([a, b, sl]) => ({ ...x, sl, g: slice(x.g.coordinates, m, a * T, b * T) })); });
  return lines(graded);
}
export const fc = f => ({ type: 'FeatureCollection', features: f });
/** De kaartdata houdt op bij een rechthoek; een zachte rand in plaats van een harde snede. */
const edge = () => fc([...Array(9)].map((_, i) => { const d = .004 + i * .0045, w = 11.585 + d, e = 12.215 - d, s = 47.013 + d * .7, n = 47.427 - d * .7, r = (a, b, c, q) => [[a, b], [c, b], [c, q], [a, q], [a, b]]; return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [r(10.5, 46.2, 13.3, 48.2), r(w, s, e, n).reverse()] } }; }));
const pt = (c, p) => ({ type: 'Feature', properties: p, geometry: { type: 'Point', coordinates: c.slice(0, 2) } });
const ends = () => fc(D.lifts.filter(f => f.properties.len > 120).flatMap(f => { const c = f.geometry.coordinates, p = { st: f.properties.st || '' }; return [pt(c[0], p), pt(c[c.length - 1], p)]; }));
// labels naast de pisten, niet erop
const LABEL = { hintertux: [11.745, 47.032], mayrhofen: [11.945, 47.128], hochzillertal: [11.728, 47.292], arena: [12.055, 47.193], spieljoch: [11.735, 47.357] };
const areas = () => fc(Object.entries(AREAS).map(([a, o]) => {
  const e = resort(a), ok = e?.lifts && fresh(e.lt, Date.now(), a);
  return pt(LABEL[a], { a, n: o.n, ...(ok ? { sub: `${e.lifts.open} van ${e.lifts.total} liften open` } : {}) });
}));

let gepind = ''; // deze plek heeft al een groot merkteken (kaart.js)
/** Alle weerplekken met verse gegevens. Is alles te oud, dan staat er niets: dat zegt de legenda dan. Streepje: de min van num() zit niet in het lettertype van de kaart. */
const weerData = () => fc(weathers().filter(p => p.at && !weatherOld(p.w) && `${p.a}-${p.k}` !== gepind).map(p => pt(p.at, { k: 'weer', a: p.a, p: p.k, i: 'wx-' + WX(p.w.code)[2], t: graad(p.w).replace('−', '–'), r: { berg: 0, dal: 1, midden: 2 }[p.k] })));
export function updateWeather(map, pin = '') {
  gepind = pin; const s = map.getSource('weer'), d = weerData(), sig = JSON.stringify(d);
  if (s && s.sig !== sig) { s.setData(d); s.sig = sig; } // elke minuut gevraagd: alleen tekenen als er iets verandert
}

// ---------- tekens op de kaart ----------
function icons(map) {
  const R = 3, theme = map.firnTheme, dark = theme === 'dark', c = pal(theme, map.firnLook);
  const add = (n, w, h, draw, opt = {}) => {
    if (map.hasImage(n)) return;
    const cv = Object.assign(document.createElement('canvas'), { width: w * R, height: h * R }), g = cv.getContext('2d');
    g.scale(R, R); draw(g);
    map.addImage(n, g.getImageData(0, 0, w * R, h * R), { pixelRatio: R, ...opt });
  };
  const box = (g, w, h, fill, line, bw) => { g.fillStyle = line; g.fillRect(0, 0, w, h); g.fillStyle = fill; g.fillRect(bw, bw, w - 2 * bw, h - 2 * bw); };
  for (const k of ['blauw', 'rood', 'zwart', 'route'])
    add('sh-' + k, 16, 16, g => box(g, 16, 16, c[k], '#FFFFFF', 1.5), { stretchX: [[9, 39]], stretchY: [[9, 39]], content: [6, 6, 42, 42] });
  add('label', 24, 24, g => { g.fillStyle = dark ? '#FAFAFA' : '#0A0A0A'; g.fillRect(3, 3, 21, 21); g.fillRect(0, 0, 21, 21); g.fillStyle = dark ? '#121212' : '#FFFFFF'; g.fillRect(2, 2, 17, 17); }, { stretchX: [[12, 48]], stretchY: [[12, 48]], content: [6, 6, 57, 57] });
  for (const t of TEKENS) add('wx-' + t, 20, 20, g => { // dezelfde tekens als op Sneeuw
    g.scale(20 / 24, 20 / 24); g.strokeStyle = dark ? '#F4F7FA' : '#0A0A0A'; g.lineWidth = 2.6; g.lineCap = 'square';
    for (const m of I[t].matchAll(/<path d="([^"]+)"/g)) g.stroke(new Path2D(m[1]));
    for (const m of I[t].matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) { g.beginPath(); g.arc(+m[1], +m[2], +m[3], 0, 7); g.stroke(); }
  });
  add('shut', 18, 18, g => { box(g, 18, 18, dark ? '#0A0A0A' : '#FFFFFF', dark ? '#FFFFFF' : '#0A0A0A', 1.8); g.strokeStyle = dark ? '#FFFFFF' : '#0A0A0A'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(5, 5); g.lineTo(13, 13); g.moveTo(13, 5); g.lineTo(5, 13); g.stroke(); });
  add('arrow', 14, 14, g => { g.strokeStyle = '#FFFFFF'; g.lineWidth = 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(5, 3.5); g.lineTo(9, 7); g.lineTo(5, 10.5); g.stroke(); });
  add('peak', 12, 11, g => { g.fillStyle = c.halo; g.beginPath(); g.moveTo(6, 0); g.lineTo(12, 11); g.lineTo(0, 11); g.fill(); g.fillStyle = c.dim; g.beginPath(); g.moveTo(6, 2.6); g.lineTo(10, 9.8); g.lineTo(2, 9.8); g.fill(); });
  const sq = (n, fill, ink, draw) => add(n, 22, 22, g => { box(g, 22, 22, fill, dark ? '#FAFAFA' : '#0A0A0A', 1.8); g.strokeStyle = g.fillStyle = ink; g.lineWidth = 2; draw(g); });
  sq('food', '#FFD400', '#0A0A0A', g => { g.beginPath(); g.moveTo(7.5, 5); g.lineTo(7.5, 17); g.moveTo(5, 5); g.lineTo(5, 9.5); g.lineTo(10, 9.5); g.lineTo(10, 5); g.moveTo(15, 17); g.lineTo(15, 5); g.quadraticCurveTo(11.8, 8, 13, 11.5); g.lineTo(15, 11.5); g.stroke(); });
  const rond = (n, w, fill, ring, ink, d) => add(n, w, w, g => { g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 1.2, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 2; g.strokeStyle = ring; g.stroke(); g.translate(w / 2 - 6, w / 2 - 6); g.strokeStyle = g.fillStyle = ink; g.lineWidth = 1.5; d(g); });
  const wagen = g => { g.strokeRect(1.5, 1.500, 9, 7.5); g.beginPath(); g.moveTo(1.5, 5.5); g.lineTo(10.5, 5.5); g.stroke(); g.fillRect(2.5, 9.5, 2, 1.8); g.fillRect(7.5, 9.5, 2, 1.8); }, spoor = g => { g.strokeRect(2.5, .8, 7, 7.5); g.beginPath(); g.moveTo(2.5, 4.4); g.lineTo(9.5, 4.4); g.moveTo(3.5, 8.500); g.lineTo(1.8, 11.4); g.moveTo(8.5, 8.500); g.lineTo(10.2, 11.4); g.stroke(); };
  rond('halte-b', 22, '#00695C', '#FFFFFF', '#FFFFFF', wagen); rond('halte-t', 22, '#4E342E', '#FFFFFF', '#FFFFFF', spoor); rond('halte-m', 28, '#CAFC03', '#0A0A0A', '#0A0A0A', wagen);
  sq('wc', dark ? '#121212' : '#FFFFFF', dark ? '#F4F7FA' : '#0A0A0A', g => { g.lineWidth = 1.6; g.beginPath(); g.moveTo(4.5, 7.5); g.lineTo(6, 14.5); g.lineTo(7.8, 9); g.lineTo(9.6, 14.5); g.lineTo(11, 7.5); g.moveTo(17.8, 9); g.quadraticCurveTo(13, 6, 13, 11); g.quadraticCurveTo(13, 16, 17.8, 13.4); g.stroke(); });
  sq('sos', '#DB1F26', '#FFFFFF', g => { g.fillRect(9.2, 5, 3.6, 12); g.fillRect(5, 9.2, 12, 3.6); });
}

/** Maakt een kaart. plain = rustige ondergrond voor een spoor. */
export function createMap(el, { plain = false, bounds = null, camera = null, padding = 40 } = {}) {
  const look = el.id === 'map' ? L_.look() : null, theme = themeOf(look); // keuzes gelden voor het kaartscherm
  if (look) ML.addProtocol('sat', L_.satTile);
  const map = new ML.Map({
    container: el, style: style(theme, plain, look), ...(camera || { bounds: bounds || VALLEY, fitBoundsOptions: { padding } }),
    maxBounds: [[11.3, 46.7], [12.5, 47.75]], minZoom: 9, maxZoom: 17.5, maxPitch: 72, attributionControl: false, dragRotate: !plain, pitchWithRotate: !plain,
    clickTolerance: 8, fadeDuration: 120, renderWorldCopies: false, validateStyle: false,
  });
  map.firnTheme = theme; map.firnLook = look; map.firnPlain = plain;
  map.on('styleimagemissing', () => icons(map));
  map.on('style.load', () => icons(map));
  if (look && (look.base === 'lijnen' || look.tracks)) map.once('load', () => setLook(map, look));
  const onMode = () => { if (themeOf(map.firnLook) !== map.firnTheme) restyle(map); };
  addEventListener('firn.thema', onMode);
  map.on('remove', () => removeEventListener('firn.thema', onMode));
  return map;
}
export function restyle(map) { map.firnTheme = themeOf(map.firnLook); map.setStyle(style(map.firnTheme, map.firnPlain, map.firnLook), { diff: false }); map.fire('firn.mode'); }
let step = 0;
/** Andere ondergrond, lagen of kleuren. Haalt eerst op wat daarvoor nodig is. */
export async function setLook(map, look, skip) {
  const my = ++step;
  if (look.base === 'lijnen') extra.lijnen = await L_.contours();
  if (look.tracks) extra.sporen = (await L_.tracks(skip)).data;
  if (my !== step) return;
  L_.sat.missed = false;
  map.firnLook = look; restyle(map);
}
/** Bussen en trein: b = data/bus.json, mijn = id van je eigen halte. */
export function setBus(map, b, mijn) {
  if (!b) return;
  const side = { h4: -1, a8: 1, a5: 1, a6: 1, a7: 1 }, light = { '#00796B': '#5FE0CC', '#B45309': '#FFB74D', '#546E7A': '#C3D0D8' };
  extra.bus = { l: fc(b.lijnen.map(l => ({ type: 'Feature', properties: { s: l.s === 'trein' ? 1 : 0, c: l.c, d: light[l.c] || l.c, o: side[l.id] || 0 }, geometry: { type: 'MultiLineString', coordinates: l.pad } }))),
    h: fc(b.haltes.map(h => pt(h.p, { k: 'halte', id: h.id, n: h.n, i: h.trein ? 'halte-t' : 'halte-b', r: h.lift ? 0 : h.trein ? 1 : 2, mij: h.id === mijn }))) };
  map.getSource('bus')?.setData(extra.bus.l); map.getSource('halte')?.setData(extra.bus.h);
}
/** Status is veranderd: lijnen, stations en gebiedslabels bijwerken. */
export function updateStatus(map) {
  for (const [s, d] of [['vlak', areasOf], ['lanes', () => laneData(map.firnLook?.colors === 'steil')], ['liftl', () => lines(D.lanes.lift)], ['bridge', () => (map.firnLook?.colors === 'steil' ? fc([]) : lines(D.lanes.bridge))], ['numbs', () => lines(D.lanes.num)], ['ends', ends], ['areas', areas]]) map.getSource(s)?.setData(d());
}
export const BANDS = BAND; // voor wie filters op 'run' of 'lift' zet: elke lijn staat er per zoomniveau in
export function select(map, kind, ids) {
  const f = l => ['all', BAND, ['in', ['get', 'id'], ['literal', l]]], r = kind === 'run' ? ids : [], l = kind === 'lift' ? ids : [];
  if (!map.getLayer('sel')) return;
  for (const n of ['sel0', 'sel', 'selc']) { map.setFilter(n, f(r)); map.setFilter('l' + n, f(l)); }
  map.setPaintProperty('veil', 'background-opacity', ids.length ? .55 : 0);
}
/** Route van de navigatie: lime rand met de kleur van de piste erin, liften met een stippellijn. Wat je al gehad hebt (stappen voor from) is grijs. null = weg. */
export function navRoute(map, r, from = 0) {
  if (!map.getLayer('run')) return;
  const F = [], P = [];
  for (const s of r?.steps || []) {
    const done = s.i < from ? 1 : 0, c = s.coords.map(q => q.slice(0, 2)), add = (k, co) => { if (co.length > 1) F.push({ type: 'Feature', properties: { k, done }, geometry: { type: 'LineString', coordinates: co } }); };
    if (s.type !== 'run') add(s.type, c); else s.cc.forEach(([a, k], i) => add(k, c.slice(a, (s.cc[i + 1]?.[0] ?? c.length - 1) + 1)));
    P.push(pt(c[0], { done, k: '' }));
  }
  if (r?.steps.length) P.push(pt(r.steps[r.steps.length - 1].coords.slice(-1)[0], { done: 0, k: 'end' }));
  map.setPaintProperty('veil', 'background-opacity', r ? .5 : 0);
  if (map.getSource('nav')) { map.getSource('nav').setData(fc(F)); map.getSource('nav-p').setData(fc(P)); return; }
  if (!r) return;
  const c = pal(map.firnTheme, map.firnLook), cap = { 'line-cap': 'round', 'line-join': 'round' }, todo = ['==', ['get', 'done'], 0], under = map.getLayer('arrow') ? 'arrow' : undefined, lay = (id, filter, paint, layout = cap) => map.addLayer({ id, type: 'line', source: 'nav', filter, layout, paint }, under);
  map.addSource('nav', { type: 'geojson', data: fc(F), tolerance: .2 }); map.addSource('nav-p', { type: 'geojson', data: fc(P) });
  const run = ['in', ['get', 'k'], ['literal', ['blauw', 'rood', 'zwart', 'route']]];
  lay('nav-d0', ['!', todo], { 'line-color': '#0A0A0A', 'line-width': Z(10, 4, 14, 8, 16, 11) }); lay('nav-d', ['!', todo], { 'line-color': '#B9BEC3', 'line-width': Z(10, 2, 14, 5, 16, 7.5) });
  lay('nav-0', todo, { 'line-color': '#0A0A0A', 'line-width': Z(10, 8, 14, 18, 16, 25) }); lay('nav-1', todo, { 'line-color': '#CAFC03', 'line-width': Z(10, 5.4, 14, 14, 16, 20) });
  lay('nav-2', ['all', todo, run], { 'line-color': ['match', ['get', 'k'], 'blauw', c.blauw, 'rood', c.rood, 'zwart', '#0A0A0A', c.route], 'line-width': Z(10, 2, 14, 5.6, 16, 9.5) });
  lay('nav-3', ['all', todo, ['!', run]], { 'line-color': '#0A0A0A', 'line-width': Z(10, 1.6, 14, 4), 'line-dasharray': [1.6, 1.2] }, { 'line-join': 'round' });
  map.addLayer({ id: 'nav-p', type: 'circle', source: 'nav-p', filter: ['all', todo, ['!=', ['get', 'k'], 'end']], paint: { 'circle-radius': Z(10, 2.5, 14, 6), 'circle-color': '#FFFFFF', 'circle-stroke-color': '#0A0A0A', 'circle-stroke-width': Z(10, 1.5, 14, 3) } }, under);
  map.addLayer({ id: 'nav-e', type: 'circle', source: 'nav-p', filter: ['==', ['get', 'k'], 'end'], paint: { 'circle-radius': 11, 'circle-color': '#0A0A0A', 'circle-stroke-color': '#CAFC03', 'circle-stroke-width': 5 } }, under);
}
/** Aanloop: stippellijn van je plek naar het begin, hemelsbreed. null = weg. */
export function navWay(map, a, b) {
  const s = map.getSource('nav-w'), d = fc(b ? [pt(b, {}), ...(a ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [a, b] } }] : [])] : []);
  if (s) { s.setData(d); return; }
  if (!b || !map.getLayer('run')) return;
  map.addSource('nav-w', { type: 'geojson', data: d }); const dash = { 'line-dasharray': [1.4, 1.1] };
  map.addLayer({ id: 'nav-w0', type: 'line', source: 'nav-w', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#0A0A0A', 'line-width': 9, 'line-opacity': .9 } });
  map.addLayer({ id: 'nav-w', type: 'line', source: 'nav-w', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#CAFC03', 'line-width': 5, ...dash } });
  map.addLayer({ id: 'nav-wb', type: 'circle', source: 'nav-w', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 9, 'circle-color': '#FFFFFF', 'circle-stroke-color': '#0A0A0A', 'circle-stroke-width': 6 } }); // jij bent lime, het begin is wit
}
/** Wat ligt er onder de vinger? Eerst precies, dan steeds ruimer (handschoenen). */
export function pick(map, p) {
  const layers = [['weer'], ['haltem', 'halte', 'halted'], ['food'], ['numb-zwart', 'numb-rood', 'numb-blauw', 'numb-route', 'liftn', 'lift', 'liftx', 'run', 'runx'], ['poly']];
  for (const r of [3, 9, 17, 24]) for (const l of r > 9 ? layers.slice(0, -1) : layers) {
    const f = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: l.filter(q => map.getLayer(q)) });
    if (f.length) return f[0];
  }
  return null;
}
/** Alles wat er onder de vinger ligt, elke piste of lift één keer. Tik je precies op een nummer of naam, dan is dat hem. */
export function picks(map, p) {
  const f = pick(map, p); if (!f || f.properties.k === 'weer' || f.properties.k === 'food' || f.properties.k === 'halte' || f.layer.id === 'poly') return f ? [f] : [];
  const q = (r, l) => map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: l.filter(x => map.getLayer(x)) });
  const l = q(4, ['numb-zwart', 'numb-rood', 'numb-blauw', 'numb-route', 'liftn']); if (l.length) return [l[0]];
  const out = new Map();
  for (const x of [f, ...q(9, ['lift', 'liftx', 'run', 'runx'])]) { const a = x.properties, key = a.k === 'run' ? [a.a, a.label, a.c].join('|') : a.id; if (!out.has(key)) out.set(key, x); }
  return [...out.values()].slice(0, 6);
}
/** Spoor op de kaart: lijnstukken per snelheidsklasse, liften apart. */
export function trackData(A) {
  const P = A.points, out = [];
  for (const s of A.segments) {
    if (s.type === 'still') continue;
    let co = [], bin = -1;
    const flush = () => { if (co.length > 1) out.push({ type: 'Feature', properties: { b: s.type === 'lift' ? -1 : bin, no: s.no || 0 }, geometry: { type: 'LineString', coordinates: co } }); };
    for (let i = s.i0; i <= s.i1; i++) {
      const c = [+P.lon[i].toFixed(6), +P.lat[i].toFixed(6)], lo = Math.max(s.i0, i - 2), hi = Math.min(s.i1, i + 2);
      let v = 0; for (let j = lo; j <= hi; j++) v += P.v[j];
      const b = s.type === 'lift' ? 0 : speedBin(v / (hi - lo + 1));
      if (bin < 0) bin = b;
      co.push(c);
      if (b !== bin) { flush(); co = [c]; bin = b; }
    }
    flush();
  }
  return fc(out);
}
/** Van het laatste berekende punt tot waar je nu bent. */
export function nowLine(P, f) {
  const e = P.n - 1;
  return fc(P.t[e] < f.t ? [{ type: 'Feature', properties: { b: speedBin(f.speed || 0) }, geometry: { type: 'LineString', coordinates: [[P.lon[e], P.lat[e]], [f.lon, f.lat]] } }] : []);
}
/** Afstand op het scherm in px. Minder dan een paar px is de kaart opnieuw tekenen niet waard. */
export function px(map, a, b) { if (!a) return Infinity; const p = map.project(a), q = map.project(b); return Math.hypot(p.x - q.x, p.y - q.y); }
/** src: 'track' ligt vast, 'track-live' is het laatste stuk, 'track-now' het lijntje tot je plek. Zo gaat per keer alleen het kleine deel naar de kaart. */
export function addTrack(map, data, src = 'track') {
  const dark = darkMap(map);
  const put = () => {
    if (map.getSource(src)) { map.getSource(src).setData(data); return; }
    map.addSource(src, { type: 'geojson', data, tolerance: .2 });
    const under = map.getLayer('arrow') ? 'arrow' : undefined; // onder de nummers en namen
    const id = n => n + src.slice(5), run = ['>=', ['get', 'b'], 0], cap = { 'line-cap': 'round', 'line-join': 'round' };
    map.addLayer({ id: id('tl0'), type: 'line', source: src, filter: ['<', ['get', 'b'], 0], layout: cap, paint: { 'line-color': dark ? '#0A0A0A' : '#FFFFFF', 'line-width': 5 } }, under);
    map.addLayer({ id: id('tl'), type: 'line', source: src, filter: ['<', ['get', 'b'], 0], paint: { 'line-color': dark ? '#FFFFFF' : '#0A0A0A', 'line-width': 2.2, 'line-dasharray': [1.4, 1.4] } }, under);
    // zwarte rand, en daarbuiten een lichte zoom zodat ook donkergroen op een donkere of drukke kaart los staat
    map.addLayer({ id: id('trh'), type: 'line', source: src, filter: run, layout: cap, paint: { 'line-color': '#FFFFFF', 'line-width': Z(10.5, 5, 13, 9), 'line-opacity': .9 } }, under);
    map.addLayer({ id: id('tr0'), type: 'line', source: src, filter: run, layout: cap, paint: { 'line-color': '#0A0A0A', 'line-width': Z(10.5, 3.8, 13, 6.8) } }, under);
    map.addLayer({ id: id('tr'), type: 'line', source: src, filter: run, layout: cap, paint: { 'line-color': map.firnTrack ? ['match', ['get', 'b'], ...speeds().flatMap(([, c], i) => [i, c]), '#888'] : OWN, 'line-width': Z(10.5, 2.2, 13, 4) } }, under); // snelheidskleuren alleen bij Dag

  };
  if (map.getLayer('run')) put(); else map.once('style.load', put); // isStyleLoaded() is ook onwaar als er nog tegels laden
}
/**
 * Pisten en liften rustig op de achtergrond, voor een kaart waar je eigen spoor het verhaal is. keep: ids die hun kleur, breedte en bordje houden.
 * Zet ook de status uit: een oude dag heeft niets aan wat er vandaag dicht is. Opnieuw aanroepen mag, ook na een nieuwe stijl.
 */
export function dim(map, keep = []) {
  if (!map.getLayer('run')) return;
  const on = ['in', ['get', 'id'], ['literal', keep]], or = (a, b) => ['case', on, a, b], w = (f, ...a) => Z(...a.map((v, i) => (i % 2 ? or(v, v * f) : v)));
  const P = (l, o) => { if (map.getLayer(l)) for (const [k, v] of Object.entries(o)) map.setPaintProperty(l, k, v); }, Y = (l, o) => { if (map.getLayer(l)) for (const [k, v] of Object.entries(o)) map.setLayoutProperty(l, k, v); };
  for (const l of ['runx', 'liftx', 'shutx', 'shutr', 'arrow', 'wc', 'food', 'area', 'poly']) Y(l, { visibility: 'none' });
  for (const l of ['run', 'lift', 'brug0', 'brug']) if (map.getLayer(l)) map.setFilter(l, BAND);
  P('run', { 'line-width': w(.55, 10, 1.6, 12, 3.2, 14, 5.6, 16, 10), 'line-opacity': or(1, .35) });
  P('run0', { 'line-width': w(.55, 10, 2.6, 12, 5.4, 14, 8.6, 16, 14), 'line-opacity': or(.95, .4) });
  P('brug', { 'line-opacity': or(1, 0) }); P('brug0', { 'line-opacity': or(1, 0) });
  P('lift', { 'line-width': w(.7, 10, 1.1, 13, 2, 16, 3), 'line-opacity': or(1, .42), 'line-color': darkMap(map) ? '#FFFFFF' : '#0A0A0A' }); P('lift0', { 'line-opacity': or(.95, .3) });
  P('liftt', { 'line-opacity': or(1, .32), 'line-color': darkMap(map) ? '#FFFFFF' : '#0A0A0A', 'line-width': w(.7, 12, 6, 14, 10, 16, 14) });
  P('ends', { 'circle-opacity': .5, 'circle-stroke-opacity': .45, 'circle-stroke-color': darkMap(map) ? '#FFFFFF' : '#0A0A0A' });
  for (const k of ['route', 'blauw', 'rood', 'zwart']) {
    Y('numb-' + k, { 'text-size': Z(12, or(11, 8.5), 15, or(14, 10)), 'icon-text-fit-padding': [1, 3, 1, 3], 'symbol-spacing': 260, 'symbol-sort-key': or(-1e6, ['-', 0, ['coalesce', ['get', 'len'], 0]]), 'text-offset': or(['literal', [2, 0]], ['literal', [0, 0]]) }); // bordje naast je spoor, niet eronder
    P('numb-' + k, { 'text-opacity': or(1, .5), 'icon-opacity': or(1, .35) });
  }
  P('liftn', { 'text-opacity': or(1, .5) }); P('peak', { 'text-opacity': .8 });
}
/** Kijkrichting bergop: gemiddelde richting van dal naar berg van de liften in beeld. */
export function uphill(map) {
  const b = map.getBounds(); let x = 0, y = 0;
  for (const f of D.lifts) {
    const c = f.geometry.coordinates, u = c[0][2] < c[c.length - 1][2] ? 1 : -1, a = c[0], z = c[c.length - 1];
    if (!b.contains(a.slice(0, 2)) && !b.contains(z.slice(0, 2))) continue;
    x += (z[0] - a[0]) * u * .68; y += (z[1] - a[1]) * u;
  }
  return x || y ? Math.atan2(x, y) * 180 / Math.PI : 0;
}

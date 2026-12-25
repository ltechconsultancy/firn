// Pisten en liften naast elkaar waar ze samenlopen, zoals metrolijnen. De verschoven lijnen komen kant-en-klaar uit data/lanes.json (tools/lanes.mjs).
import { toX, toY } from './geo.js';
const line = a => { const o = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) o.push([(x += a[i]) / 1e6, (y += a[i + 1]) / 1e6]); return { type: 'LineString', coordinates: o }; };
/** Eén keer bij het laden. Elk stuk onthoudt bij welke piste of lift het hoort: kleur en status komen steeds van daar. */
export function build(byId, L) {
  const part = l => l.filter(([id]) => byId[id]).map(([id, b, a]) => ({ f: byId[id], b, g: a ? line(a) : byId[id].geometry }));
  return { run: part(L.run), lift: part(L.lift), bridge: part(L.bridge), num: part(L.num) };
}
/** Naar GeoJSON, met de status van nu. */
export const lines = l => ({ type: 'FeatureCollection', features: l.map(({ f, b, g, sl }) => ({ type: 'Feature', properties: sl == null ? { ...f.properties, b } : { ...f.properties, b, sl }, geometry: g })) });
/** Alleen de lijnen die bij dit zoomniveau horen. */
export const BAND = ['in', ['step', ['zoom'], 'a', 11, 'b', 12, 'c', 13, 'd', 14, 'e', 15, 'f'], ['get', 'b']];
export const meters = c => { const m = [0]; for (let i = 1; i < c.length; i++) m.push(m[i - 1] + Math.hypot(toX(c[i][0]) - toX(c[i - 1][0]), toY(c[i][1]) - toY(c[i - 1][1]))); return m; };
/** Stuk van een lijn, van a tot b meter. */
export function slice(c, m, a, b) {
  const at = d => { let k = 1; while (k < c.length - 1 && m[k] < d) k++; const t = Math.max(0, Math.min(1, (d - m[k - 1]) / Math.max(1e-6, m[k] - m[k - 1]))); return [c[k - 1][0] + (c[k][0] - c[k - 1][0]) * t, c[k - 1][1] + (c[k][1] - c[k - 1][1]) * t]; };
  const o = [at(a)]; for (let i = 1; i < c.length - 1; i++) if (m[i] > a + .5 && m[i] < b - .5) o.push(c[i].slice(0, 2));
  o.push(at(b)); return { type: 'LineString', coordinates: o };
}

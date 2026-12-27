// Maakt wat de kijkpagina uit de app nodig heeft: node bouw.mjs [../web]
// kaart.json: dezelfde pisten, liften en bussen, met een vereenvoudigde ondergrond. Punten als verschillen in 1e-5 graad.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { runName, runLabel, liftLabel, diffOf } from '../web/js/names.js';

const web = new URL((process.argv[2] || '../web').replace(/\/?$/, '/'), import.meta.url), out = new URL('pub/', import.meta.url);
const read = f => JSON.parse(readFileSync(new URL('data/' + f, web), 'utf8'));
const R = v => Math.round(v * 1e5), KX = 0.757, M = 1.112; // meter per 1e-5 graad

/** Douglas-Peucker op hele getallen. */
function thin(c, m) {
  if (c.length < 3) return c;
  const keep = new Uint8Array(c.length), todo = [[0, c.length - 1]];
  keep[0] = keep[c.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(), dx = (c[b][0] - c[a][0]) * KX * M, dy = (c[b][1] - c[a][1]) * M, l = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = (c[i][0] - c[a][0]) * KX * M, y = (c[i][1] - c[a][1]) * M, d = l ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y);
      if (d > far) { far = d; at = i; }
    }
    if (far > m) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return c.filter((_, i) => keep[i]);
}
const code = c => { const o = []; let x = 0, y = 0; for (const p of c) { o.push(p[0] - x, p[1] - y); [x, y] = p; } return o; };
const line = (c, m) => code(thin(c.map(p => [R(p[0]), R(p[1])]), m));
const area = c => { let s = 0; for (let i = 0, j = c.length - 1; i < c.length; j = i++) s += (R(c[j][0]) * R(c[i][1]) - R(c[i][0]) * R(c[j][1])) * KX * M * M / 2; return Math.abs(s); };
const polys = (f, m, least) => read(f + '.geojson').features.flatMap(x => (x.geometry.type === 'Polygon' ? [x.geometry.coordinates] : x.geometry.coordinates))
  .filter(p => area(p[0]) > least).map(p => p.filter((r, i) => !i || area(r) > least).map(r => line(r, m)).filter(r => r.length >= 8));
const lines = (f, m, k) => read(f + '.geojson').features.filter(x => !k || k.includes(x.properties.k)).flatMap(x => (x.geometry.type === 'LineString' ? [x.geometry.coordinates] : x.geometry.coordinates)).map(c => line(c, m));

const bus = read('bus.json'), pois = read('poi.geojson').features;
const kaart = {
  wood: polys('base_wood', 18, 20000), glacier: polys('base_glacier', 12, 8000), water: polys('base_water', 6, 1500), town: polys('base_town', 8, 4000),
  river: lines('base_river', 8, [1]), road1: lines('base_road', 6, [1]), road: lines('base_road', 8, [2, 3]), rail: lines('base_rail', 5),
  runs: read('runs.geojson').features.map(f => {
    const p = f.properties, g = f.geometry, { r } = runName(p);
    return [g.type === 'Polygon' ? 1 : 0, diffOf(p), r, runLabel(p), g.type === 'Polygon' ? g.coordinates.map(c => line(c, 2)) : line(g.coordinates, 2)];
  }),
  lifts: read('lifts.geojson').features.map(f => [liftLabel(f.properties), line(f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0], 2)]),
  bus: bus.lijnen.flatMap(l => l.pad.map(p => [l.nr, l.c, line(p, 4)])),
  stops: bus.haltes.map(h => [h.n, R(h.p[0]), R(h.p[1])]),
  places: pois.filter(f => ['place', 'peak', 'food'].includes(f.properties.k)).map(f => [f.properties.k, f.properties.n, R(f.geometry.coordinates[0]), R(f.geometry.coordinates[1]), f.properties.e || 0]),
};
rmSync(new URL('vendor/', out), { recursive: true, force: true });
rmSync(new URL('kaart/', out), { recursive: true, force: true });
mkdirSync(new URL('vendor/fonts/Noto Sans Medium/', out), { recursive: true });
mkdirSync(new URL('kaart/', out), { recursive: true });
writeFileSync(new URL('kaart/kaart.json', out), JSON.stringify(kaart));
for (const f of ['maplibre-gl.css', 'maplibre-gl.mjs', 'maplibre-gl-worker.mjs', 'maplibre-LICENSE.txt', 'fonts/space_grotesk_bold.ttf', 'fonts/space_grotesk_medium.ttf', 'fonts/jetbrains_mono_bold.ttf', ...['0-255', '256-511', '8192-8447'].map(n => `fonts/Noto Sans Medium/${n}.pbf`)])
  copyFileSync(new URL('vendor/' + f, web), new URL('vendor/' + f, out));
copyFileSync(new URL('js/volg-code.js', web), new URL('volg-code.js', out));

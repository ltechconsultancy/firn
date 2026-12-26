// Klein bestand voor de opnameservice: waar lopen liften, pisten en wegen? node tools/terrein.mjs -> web/data/terrein.txt
// Per regel: soort (L lift, R piste, W weg) en dan lat, lon van het eerste punt en de verschillen daarna, in 1e-5 graad.
// Daarnaast web/data/namen.txt voor de melding: zelfde volgorde, alleen liften en pisten: soort|gebied|kleur of soort lift|nummer|naam.
// Liften lopen van dal naar berg. Wegen alleen binnen 1,2 km van een lift of piste. Opnieuw draaien na build_data.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toX, toY } from '../web/js/geo.js';
import { runName, diffOf, liftLabel, bare, runLabel } from '../web/js/names.js';
const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/data');
const read = n => JSON.parse(fs.readFileSync(path.join(D, n), 'utf8')).features;
const xy = c => [toX(c[0]), toY(c[1])];

/** Douglas-Peucker, tol in meter. */
function thin(co, tol) {
  const p = co.map(xy), keep = new Uint8Array(co.length);
  keep[0] = keep[co.length - 1] = 1;
  const todo = [[0, co.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], l = dx * dx + dy * dy;
    let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) {
      const f = l ? Math.max(0, Math.min(1, ((p[i][0] - p[a][0]) * dx + (p[i][1] - p[a][1]) * dy) / l)) : 0;
      const d = Math.hypot(p[i][0] - p[a][0] - f * dx, p[i][1] - p[a][1] - f * dy);
      if (d > m) { m = d; k = i; }
    }
    if (m > tol) { keep[k] = 1; todo.push([a, k], [k, b]); }
  }
  return co.filter((_, i) => keep[i]);
}
const out = [], names = [], name = (...a) => names.push(a.map(x => String(x ?? '').replace(/[|\n]/g, ' ').trim()).join('|'));
const put = (kind, co, tol) => {
  let a = 0, b = 0;
  out.push(kind + thin(co, tol).map(c => { const y = Math.round(c[1] * 1e5), x = Math.round(c[0] * 1e5), s = `${y - a} ${x - b}`; a = y; b = x; return ' ' + s; }).join(''));
};
const C = 400, near = new Set();
const mark = co => {
  for (let i = 1; i < co.length; i++) {
    const [x1, y1] = xy(co[i - 1]), [x2, y2] = xy(co[i]), n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 200) || 1;
    for (let k = 0; k <= n; k++) {
      const x = Math.floor((x1 + (x2 - x1) * k / n) / C), y = Math.floor((y1 + (y2 - y1) * k / n) / C);
      for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) near.add(`${x + u},${y + v}`);
    }
  }
};
for (const f of read('lifts.geojson')) {
  let co = f.geometry.coordinates;
  if (co[0][2] > co[co.length - 1][2]) co = co.slice().reverse();
  mark(co); put('L', co, 2); name('L', f.properties.a, f.properties.t, '', liftLabel(f.properties));
}
for (const f of read('runs.geojson')) {
  const co = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
  mark(co); put('R', co, 4);
  const p = f.properties, { r } = runName(p); name('R', p.a, diffOf(p), r, bare(runLabel(p), r));
}
const inside = c => near.has(xy(c).map(q => Math.floor(q / C)).join());
for (const f of read('base_road.geojson')) {
  const all = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const co of all) if (co.some(inside)) put('W', co, 5);
}
fs.writeFileSync(path.join(D, 'terrein.txt'), out.join('\n') + '\n');
fs.writeFileSync(path.join(D, 'namen.txt'), names.join('\n') + '\n');
console.log(out.length, 'lijnen,', fs.statSync(path.join(D, 'terrein.txt')).size, 'bytes');

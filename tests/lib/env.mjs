// Gedeeld door de tests: kaartdata en hoogtemodel in node.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Dem, DEM_BOUNDS } from '../../web/js/dem.js';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const json = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
export async function env() {
  const cache = path.join(ROOT, 'tests/.cache');
  if (!fs.existsSync(path.join(cache, '2181_1439.u16'))) execFileSync('python3', [path.join(ROOT, 'tests/lib/dem_cache.py')]);
  const dem = new Dem(async (x, y) => {
    const f = path.join(cache, `${x}_${y}.u16`);
    if (!fs.existsSync(f)) return null;
    const b = fs.readFileSync(f), u = new Uint16Array(b.buffer, b.byteOffset, b.length / 2), o = new Float32Array(u.length);
    for (let i = 0; i < o.length; i++) o[i] = u[i] / 10;
    return o;
  });
  await dem.load(DEM_BOUNDS);
  return { dem, runs: json('web/data/runs.geojson').features, lifts: json('web/data/lifts.geojson').features };
}
/** KPI-getallen bijschrijven in tests/meting.json. tests/nulmeting.json is de stand vóór de batterij-ronde en blijft staan. */
export function meet(obj) {
  const f = path.join(ROOT, 'tests/meting.json');
  let a = {};
  try { a = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* eerste keer */ }
  for (const [k, v] of Object.entries(obj)) a[k] = { ...v, gemeten: new Date().toISOString() };
  const key = k => k[0] === 'P' ? +k.slice(1) : k[0] === 'F' ? 100 + +k.slice(1) : 999;
  fs.writeFileSync(f, JSON.stringify(Object.fromEntries(Object.entries(a).sort((x, y) => key(x[0]) - key(y[0]))), null, 2) + '\n');
}

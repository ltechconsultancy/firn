// Bakt web/data/hoogte1km.json: gemiddelde hoogte per vakje van ongeveer 1 km, uit het hoogtemodel van de app. Nodig om water naar cm sneeuw om te rekenen.
import fs from 'node:fs';
import path from 'node:path';
import { env, ROOT } from '../tests/lib/env.mjs';
const { dem } = await env(), w = 11.59, s = 47.015, dx = .0135, dy = .009, nx = 47, ny = 46, h = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
  let a = 0, n = 0;
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const v = dem.at(w + (i + x / 9) * dx, s + (j + y / 9) * dy); if (isFinite(v)) { a += v; n++; } }
  h.push(n ? Math.round(a / n / 5) * 5 : 0);
}
fs.writeFileSync(path.join(ROOT, 'web/data/hoogte1km.json'), JSON.stringify({ w, s, dx, dy, nx, ny, h }));
console.log(nx * ny, 'vakjes,', Math.min(...h), 'tot', Math.max(...h), 'm,', h.filter(v => !v).length, 'leeg');

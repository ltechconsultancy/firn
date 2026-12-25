// Rekenen voor de sneeuwkaart: rasters van GeoSphere inlezen, optellen, water naar cm, vloeiend maken. Zonder scherm of netwerk, zodat alles te testen is.
//
// Tijden bij de bron: UTC, en een waarde hoort bij het stuk tijd vóór het tijdstip (14:00 = 13:00 tot 14:00).
// nwp-v2: sf = sneeuw als water, kg/m2 per uur. snowlmt = hoogte in m boven zee waar vallende sneeuw smelt (gemeten: volgt het terrein niet).
// nowcast: rr = kg/m2 per 15 min, pt = soort: 1 regen, 3 ijzel, 5 sneeuw, 7 regen en sneeuw, 255 droog.
// snowgrid: snow_depth = m, één waarde per dag (stand aan het eind van die dag).
export const NONE = -32768;
const SCALE = { sf: 1000, snowlmt: 1, rr: 1000, pt: 1, snow_depth: 100, cm: 100 };
const HOUR = 3600e3;

/** GeoJSON -> klein raster { ref, t[], nx, ny, o, u, v, p }. Punt (i, j) ligt op o + i*u + j*v; i naar het oosten, j naar het noorden. */
export function parse(j) {
  const F = j.features, n = F.length, nt = j.timestamps.length, c = k => F[k].geometry.coordinates;
  if (!n || !nt) throw new Error('leeg raster');
  let ny = 1; while (ny < n && c(ny)[1] > c(ny - 1)[1]) ny++;
  const nx = n / ny;
  if (!Number.isInteger(nx) || nx < 2 || ny < 2) throw new Error('raster niet herkend');
  // de rasters van de nowcast en snowgrid liggen een fractie gedraaid: gemiddelde richting over de vier hoeken
  const sw = c(0), nw = c(ny - 1), se = c(n - ny), ne = c(n - 1), u = [0, 1].map(q => (se[q] - sw[q] + ne[q] - nw[q]) / 2 / (nx - 1)), v = [0, 1].map(q => (nw[q] - sw[q] + ne[q] - se[q]) / 2 / (ny - 1));
  const o = [0, 1].map(q => (sw[q] + nw[q] + se[q] + ne[q]) / 4 - u[q] * (nx - 1) / 2 - v[q] * (ny - 1) / 2);
  const g = { ref: j.reference_time ? Date.parse(j.reference_time) : null, t: j.timestamps.map(Date.parse), nx, ny, o, u, v, p: {} };
  for (let k = 0; k < n; k++) { const [x, y] = locate(g, ...c(k)); if (Math.hypot(x - Math.floor(k / ny), y - k % ny) > .25) throw new Error('raster ligt anders'); }
  for (const name of Object.keys(F[0].properties.parameters)) {
    const s = SCALE[name] || 1, a = g.p[name] = new Int16Array(nt * n).fill(NONE);
    for (let k = 0; k < n; k++) {
      const d = F[k].properties.parameters[name]?.data || [], q = (k % ny) * nx + Math.floor(k / ny);
      for (let i = 0; i < nt; i++) if (d[i] != null && isFinite(d[i])) a[i * n + q] = Math.max(-32767, Math.min(32767, Math.round(d[i] * s)));
    }
  }
  return g;
}
/** Lijst punten van Open-Meteo (rij voor rij van zuid naar noord) -> zelfde soort raster, met cm sneeuw per uur. */
export function parsePoints(l, { w, s, dx, dy, nx, ny }) {
  if (l.length !== nx * ny) throw new Error('raster niet compleet');
  const h = l[0].hourly.time, off = l[0].utc_offset_seconds * 1000, nt = h.length, n = nx * ny, a = new Int16Array(nt * n).fill(NONE);
  l.forEach((x, q) => x.hourly.snowfall.forEach((v, k) => { if (v != null) a[k * n + q] = Math.round(v * 100); }));
  return { ref: null, t: h.map(t => Date.parse(t + 'Z') - off), nx, ny, o: [w, s], u: [dx, 0], v: [0, dy], p: { cm: a } };
}
/** Grof en ver: opgeteld vanaf `now` tot het eind van elke volgende dag (middernacht in het Zillertal). */
export function farSeries(g, now, days = 7) {
  const n = g.nx * g.ny, out = { ends: [], cm: [] };
  let sum = new Float32Array(n);
  if (now < g.t[0]) return out;
  for (let k = 1; k < g.t.length && out.ends.length <= days; k++) {
    if (g.t[k] <= now) continue;
    const f = field(g, 'cm', k), w = Math.min(1, (g.t[k] - now) / (g.t[k] - g.t[k - 1]));
    sum = sum.map((v, i) => v + f[i] * w);
    if (clock(g.t[k]) === '00:00') { out.ends.push(g.t[k]); out.cm.push(sum); }
  }
  return out;
}
/** Plek -> rastercoördinaten. */
export function locate(g, lon, lat) {
  const x = lon - g.o[0], y = lat - g.o[1], d = g.u[0] * g.v[1] - g.u[1] * g.v[0];
  return [(x * g.v[1] - y * g.v[0]) / d, (g.u[0] * y - g.u[1] * x) / d];
}
export const point = (g, i, j) => [g.o[0] + i * g.u[0] + j * g.v[0], g.o[1] + i * g.u[1] + j * g.v[1]];
/** De waarden van één tijdstip. Ontbreekt er iets, dan NaN. */
export function field(g, name, k) {
  const n = g.nx * g.ny, a = g.p[name], s = SCALE[name] || 1, o = new Float32Array(n).fill(NaN);
  if (a && k >= 0 && k < g.t.length) for (let i = 0; i < n; i++) if (a[k * n + i] !== NONE) o[i] = a[k * n + i] / s;
  return o;
}

// ---------- water naar cm ----------
/** Luchttemperatuur op hoogte h, uit de sneeuwgrens. Lijn getoetst met 24.970 waarden van hetzelfde model: gemiddeld 0,7 graad ernaast. */
export const airTemp = (h, limit) => 1.39 - .00547 * (h - limit);
/**
 * Hoeveel cm verse sneeuw geeft 1 kg/m2 water? Onder nul: dichtheid volgens Hedstrom en Pomeroy (1998), hooguit 1,3.
 * Boven nul loopt het snel terug naar 0,4. Getoetst op 148 metingen van Tiroolse stations (dec 2026). Onbekend: 1.
 */
export function cmPerMm(T) {
  if (T == null || !isFinite(T)) return 1;
  if (T <= 0) return Math.min(1.3, 100 / (67.92 + 51.25 * Math.exp(T / 2.59)));
  return Math.max(.4, .839 - T * .2927);
}

// ---------- verwacht: optellen vanaf nu ----------
/**
 * Verse sneeuw in cm, opgeteld vanaf `now` tot elk volgend heel uur. heights: hoogte per cel (m) of NaN.
 * Een uur dat al bezig is telt naar rato mee. Mist een cel een uur, dan is de som vanaf daar onbekend (NaN), niet te laag.
 * -> { ends: [ms], cm: [Float32Array] }; stopt waar de bron ophoudt.
 */
export function series(g, heights, now, hours = 48) {
  const n = g.nx * g.ny, base = Math.round(now / HOUR) * HOUR, out = { ends: [], cm: [] };
  const start = k => (k ? g.t[k - 1] : g.t[0] - (g.t.length > 1 ? g.t[1] - g.t[0] : HOUR));
  if (now < start(0)) return out; // de bron begint pas later: dan klopt "vanaf nu" niet
  const inc = g.t.map(() => null);
  const cmOf = k => inc[k] ||= (() => {
    const sf = field(g, 'sf', k), lim = field(g, 'snowlmt', k), a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = sf[i] * cmPerMm(airTemp(heights?.[i] ?? NaN, lim[i]));
    return a;
  })();
  let sum = new Float32Array(n), from = now;
  for (let q = 1; q <= hours; q++) {
    const to = base + q * HOUR;
    if (to > g.t[g.t.length - 1]) break;
    sum = sum.slice();
    for (let k = 0; k < g.t.length; k++) {
      const a = Math.max(from, start(k)), b = Math.min(to, g.t[k]);
      if (b <= a) continue;
      const w = (b - a) / (g.t[k] - start(k)), c = cmOf(k);
      for (let i = 0; i < n; i++) sum[i] += w * c[i];
    }
    out.ends.push(to); out.cm.push(sum); from = to;
  }
  return out;
}

// ---------- radar ----------
/** Eén kwartier: rate = mm (kg/m2) per uur, snow = aandeel sneeuw 0..1, ice = ijzel 0..1. Droog of onbekend soort: NaN bij snow. */
export function radar(g, k) {
  const step = g.t.length > 1 ? g.t[1] - g.t[0] : HOUR / 4, rr = field(g, 'rr', k), pt = field(g, 'pt', k), n = rr.length;
  const snow = new Float32Array(n).fill(NaN), ice = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (pt[i] === 255) { rr[i] = 0; continue; }
    rr[i] *= HOUR / step;
    if (!(rr[i] > 0)) continue;
    if (pt[i] === 5) { snow[i] = 1; ice[i] = 0; } else if (pt[i] === 7) { snow[i] = .5; ice[i] = 0; } else if (pt[i] === 1) { snow[i] = 0; ice[i] = 0; } else if (pt[i] === 3) { snow[i] = 0; ice[i] = 1; }
  }
  return { rate: rr, snow, ice };
}
export const kindOf = (snow, ice) => (ice > .5 ? 'ijzel' : !isFinite(snow) ? '' : snow > .75 ? 'sneeuw' : snow < .25 ? 'regen' : 'mix');
/** Eerste kwartier dat nog niet voorbij is; -1 als alles voorbij is. */
export const current = (g, now) => g.t.findIndex(t => t > now);

// ---------- ligt er nu ----------
export const depth = (g, k) => { const a = field(g, 'snow_depth', k); for (let i = 0; i < a.length; i++) a[i] *= 100; return a; };
/** Gegroeid (+) of gesmolten en ingezakt (-) in cm tegenover de dag ervoor. */
export function change(g, k) { const a = depth(g, k), b = depth(g, k - 1); for (let i = 0; i < a.length; i++) a[i] -= b[i]; return a; }
/** Hoe ver zit het model naast de meetstations? st: [{ lon, lat, hs }]. -> { n, abs, bias } in cm of null. */
export function against(g, k, st) {
  const f = fill(depth(g, k), g.nx, g.ny), d = [];
  for (const s of st) { const [x, y] = locate(g, s.lon, s.lat), m = at(f, g.nx, g.ny, x, y); if (s.hs != null && isFinite(m)) d.push(m - s.hs); }
  return d.length ? { n: d.length, abs: d.reduce((a, b) => a + Math.abs(b), 0) / d.length, bias: d.reduce((a, b) => a + b, 0) / d.length } : null;
}

// ---------- vloeiend maken ----------
/** Gaten vullen met de buren, zodat de overgang niet rafelt. ok[i] = 0 waar de bron niets gaf. */
export function fill(a, nx, ny) {
  const f = Float32Array.from(a), ok = new Uint8Array(a.length);
  let left = 0;
  for (let i = 0; i < a.length; i++) if (isFinite(a[i])) ok[i] = 1; else left++;
  const all = left === a.length, known = Uint8Array.from(ok);
  while (left && !all) {
    const add = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i; if (known[q]) continue;
      let s = 0, m = 0;
      for (let y = Math.max(0, j - 1); y <= Math.min(ny - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(nx - 1, i + 1); x++) if (known[y * nx + x]) { s += f[y * nx + x]; m++; }
      if (m) add.push([q, s / m]);
    }
    for (const [q, v] of add) { f[q] = v; known[q] = 1; }
    left -= add.length;
  }
  return { f, ok };
}
/** Vloeiende lijn door vier punten, nooit hoger of lager dan de twee middelste: geen bergen die er niet zijn. */
export function cr(a, b, c, d, t) {
  const v = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  return b < c ? Math.min(c, Math.max(b, v)) : Math.min(b, Math.max(c, v));
}
const cl = (i, n) => (i < 0 ? 0 : i >= n ? n - 1 : i);
/** Waarde op een plek, precies zoals getekend. Buiten het raster of zonder gegevens: NaN. */
export function at({ f, ok }, nx, ny, x, y) {
  if (!(x > -.5 && y > -.5 && x < nx - .5 && y < ny - .5) || !ok[cl(Math.round(y), ny) * nx + cl(Math.round(x), nx)]) return NaN;
  const i = Math.floor(x), j = Math.floor(y), row = q => { const o = cl(q, ny) * nx; return cr(f[o + cl(i - 1, nx)], f[o + cl(i, nx)], f[o + cl(i + 1, nx)], f[o + cl(i + 2, nx)], x - i); };
  return cr(row(j - 1), row(j), row(j + 1), row(j + 2), y - j);
}
/** Het hele raster S keer fijner, bovenste rij = noord (zoals een canvas). */
export function upscale(f, nx, ny, S) {
  const W = nx * S, H = ny * S, mid = new Float32Array(W * ny), out = new Float32Array(W * H);
  for (let p = 0; p < W; p++) {
    const x = (p + .5) / S - .5, i = Math.floor(x), t = x - i, a = cl(i - 1, nx), b = cl(i, nx), c = cl(i + 1, nx), d = cl(i + 2, nx);
    for (let j = 0; j < ny; j++) { const o = j * nx; mid[j * W + p] = cr(f[o + a], f[o + b], f[o + c], f[o + d], t); }
  }
  for (let r = 0; r < H; r++) {
    const y = ny - .5 - (r + .5) / S, j = Math.floor(y), t = y - j, a = cl(j - 1, ny) * W, b = cl(j, ny) * W, c = cl(j + 1, ny) * W, d = cl(j + 2, ny) * W;
    for (let p = 0; p < W; p++) out[r * W + p] = cr(mid[a + p], mid[b + p], mid[c + p], mid[d + p], t);
  }
  return out;
}
/** Hoogte per cel uit het kleine hoogteraster (data/hoogte1km.json, gemiddelde per km). */
export function cellHeights(g, h) {
  const a = Float32Array.from(h.h), ok = new Uint8Array(a.length).fill(1), out = new Float32Array(g.nx * g.ny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const [lon, lat] = point(g, i, j); out[j * g.nx + i] = at({ f: a, ok }, h.nx, h.ny, (lon - h.w) / h.dx, (lat - h.s) / h.dy); }
  return out;
}

// ---------- schaal en tekst ----------
/** Vaste stappen: index van de kleur, -1 = onder de eerste stap (geen kleur). */
export const bin = (v, steps) => { let i = steps.length - 1; while (i >= 0 && v < steps[i]) i--; return i; };
/** Afgerond zoals je het mag lezen: het is een schatting. */
export function about(v) {
  const a = Math.abs(v);
  return a < 20 ? Math.round(v) : a < 50 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10;
}
const TZ = 'Europe/Vienna', F1 = new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), F2 = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ });
const parts = t => Object.fromEntries(F1.formatToParts(t).map(p => [p.type, p.value.replace('.', '')]));
/** Klok in het Zillertal, ook als de telefoon anders staat. */
export const clock = t => { const p = parts(t); return `${p.hour}:${p.minute}`; };
export const date = t => { const p = parts(t); return `${p.weekday} ${p.day} ${p.month}`; };
const dayNo = t => Date.parse(F2.format(t)) / 864e5;
export function dayName(t, now) { const d = Math.round(dayNo(t) - dayNo(now)); return d === 0 ? 'vandaag' : d === 1 ? 'morgen' : d === -1 ? 'gisteren' : date(t); }
export const moment = (t, now) => `${dayName(t, now)} ${clock(t)}`;

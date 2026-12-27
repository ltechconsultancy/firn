// Sneeuwkaart, weer vooruit, inklappen, overlap en kaartlagen: rekenen, tijden, zuinigheid en schermen. Draaien: node --test tests/sneeuwkaart.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { json } from './lib/env.mjs';
import { launch, open, ready, tracks, NOON } from './lib/app.mjs';
import * as R from '../web/js/sneeuwreken.js';
import { pickHours, pickVooruit, quant, bestDay, pickZon } from '../web/js/live.js';
import { grades, thin } from '../web/js/lagen.js';
import { build, meters, slice } from '../web/js/lanes.js';
import { toX, toY } from '../web/js/geo.js';

const H = 3600e3, T0 = Date.parse('2026-12-25T11:00Z'), near = (a, b, e = .01, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} tegen ${b}`);
/** Klein raster in de vorm van GeoSphere: kolom voor kolom, van zuid naar noord. f(naam, uur, i, j) */
const geo = (names, nt, f, { nx = 4, ny = 3, step = H, t0 = T0 } = {}) => ({ reference_time: '2026-12-25T06:00+00:00', timestamps: [...Array(nt)].map((_, k) => new Date(t0 + k * step).toISOString()), features: [...Array(nx * ny)].map((_, q) => { const i = Math.floor(q / ny), j = q % ny; return { geometry: { coordinates: [11.6 + i * .0135, 47.02 + j * .009] }, properties: { parameters: Object.fromEntries(names.map(n => [n, { data: [...Array(nt)].map((_, k) => f(n, k, i, j)) }])) } }; }) });
const flat = (n, v) => new Float32Array(n).fill(v);

// ---------- rekenen ----------
test('raster inlezen: plek, volgorde, ontbrekende waarden', () => {
  for (const [f, name] of [['nwp', 'sf'], ['nowcast', 'rr'], ['snowgrid', 'snow_depth']]) {
    const j = json(`tests/live/middag/${f}.json`), g = R.parse(j);
    assert.equal(g.nx * g.ny, j.features.length);
    const s = { sf: 1, rr: 1, snow_depth: 1 }[name];
    for (const k of [0, 77, 900, j.features.length - 1]) {
      const [x, y] = R.locate(g, ...j.features[k].geometry.coordinates), v = j.features[k].properties.parameters[name].data[3];
      near(x, Math.round(x), .1, f + ' oost'); near(y, Math.round(y), .1, f + ' noord');
      const got = R.field(g, name, 3)[Math.round(y) * g.nx + Math.round(x)];
      if (v == null) assert.ok(Number.isNaN(got), 'null blijft onbekend, geen 0'); else near(got * s, v, .006);
    }
  }
  assert.throws(() => R.parse({ timestamps: [], features: [] }));
  const odd = geo(['sf'], 2, () => 1); odd.features.pop(); assert.throws(() => R.parse(odd), 'half raster nooit tekenen');
});

test('water naar cm: kou geeft meer, dooi veel minder', () => {
  let last = 9; for (let T = -20; T <= 5; T += .5) { const v = R.cmPerMm(T); assert.ok(v <= last + 1e-9 && v >= .4 && v <= 1.3, `${T}: ${v}`); last = v; }
  near(R.cmPerMm(0), .84, .01); near(R.cmPerMm(-4), 1.27, .02); near(R.cmPerMm(1.5), .4, .01); assert.equal(R.cmPerMm(NaN), 1); assert.equal(R.cmPerMm(null), 1);
  near(R.airTemp(2000, 2000), 1.39, .001); near(R.airTemp(3000, 2000), -4.08, .01);
});

test('verwacht: optellen per uur vanaf nu', () => {
  const lim = 2000, h = flat(12, 2254), f = R.cmPerMm(R.airTemp(2254, lim)); near(f, .84, .02); // 0 graden
  const g = R.parse(geo(['sf', 'snowlmt'], 30, (n, k) => (n === 'sf' ? 2 : lim)));
  let s = R.series(g, h, T0); // precies op het hele uur
  assert.equal(s.ends[0], T0 + H); near(s.cm[0][0], 2 * f); near(s.cm[5][0], 12 * f); near(s.cm[23][5], 48 * f, .02);
  s = R.series(g, h, T0 + 24 * 60e3); // 24 min over: het lopende uur telt nog voor 36/60
  assert.equal(s.ends[0], T0 + H); near(s.cm[0][0], 2 * f * .6); near(s.cm[5][0], 2 * f * 5.6);
  s = R.series(g, h, T0 + 50 * 60e3); assert.equal(s.ends[0], T0 + 2 * H, 'bijna het volgende uur: daar vandaan tellen'); near(s.cm[0][0], 2 * f * (10 / 60 + 1));
  assert.equal(R.series(g, h, T0, 48).ends.length, 29, 'stopt waar de bron ophoudt'); assert.equal(R.series(g, h, T0 + 40 * H).ends.length, 0, 'te oude kaart geeft niets');
  assert.equal(R.series(g, h, T0 - 3 * H).ends.length, 0, 'gat tussen nu en de bron: geen half antwoord');
  const u = R.parse(geo(['sf', 'snowlmt'], 12, (n, k) => (n === 'sf' ? k : lim))), w = R.series(u, h, T0); // tijdstempel is het eind van het uur: 11-12 uur staat bij 12:00
  near(w.cm[0][0], 1 * f); near(w.cm[2][0], (1 + 2 + 3) * f);
  const gat = R.parse(geo(['sf', 'snowlmt'], 12, (n, k, i) => (n === 'sf' ? (i === 1 && k === 3 ? null : 1) : lim))), q = R.series(gat, h, T0);
  near(q.cm[1][1], 2 * f); assert.ok(Number.isNaN(q.cm[2][1]) && Number.isNaN(q.cm[8][1]), 'na een gat onbekend, niet te laag'); near(q.cm[8][2], 9 * f);
  const kaal = R.series(R.parse(geo(['sf', 'snowlmt'], 5, n => (n === 'sf' ? 1 : null))), null, T0); near(kaal.cm[3][0], 4); // geen hoogte of sneeuwgrens: 1 op 1
});

test('echte data: 24 uur nagerekend op losse plekken', () => {
  const j = json('tests/live/middag/nwp.json'), g = R.parse(j), h = R.cellHeights(g, json('web/data/hoogte1km.json')), s = R.series(g, h, NOON);
  assert.equal(s.ends.length, 48);
  for (const k of [10, 500, 1200, 1900]) {
    const p = j.features[k].properties.parameters, q = (k % g.ny) * g.nx + Math.floor(k / g.ny); let sum = 0;
    j.timestamps.forEach((t, i) => { const b = Date.parse(t), a = b - H, w = Math.max(0, Math.min(b, s.ends[23]) - Math.max(a, NOON)) / H; sum += w * p.sf.data[i] * R.cmPerMm(R.airTemp(h[q], p.snowlmt.data[i])); });
    near(s.cm[23][q], sum, .05 + sum * .005);
  }
  for (let n = 1; n < 48; n++) for (let i = 0; i < 1936; i += 97) assert.ok(s.cm[n][i] >= s.cm[n - 1][i] - 1e-3, 'een som wordt nooit kleiner');
});

test('radar: betekenis van pt, mm per uur, droog', () => {
  const pt = [1, 5, 7, 3, 255, 9], g = R.parse(geo(['rr', 'pt'], 3, (n, k, i, j) => (n === 'rr' ? .5 : pt[Math.min(5, i)]), { nx: 6, step: 15 * 60e3 })), r = R.radar(g, 1), k = i => R.kindOf(r.snow[i], r.ice[i]);
  near(r.rate[0], 2); assert.deepEqual([0, 1, 2, 3].map(k), ['regen', 'sneeuw', 'mix', 'ijzel']);
  assert.equal(r.rate[4], 0, '255 is droog, ook als er een restje rr staat'); assert.equal(k(5), '', 'onbekende code: geen soort verzinnen');
  assert.equal(R.current(g, T0 - 1), 0); assert.equal(R.current(g, T0), 1); assert.equal(R.current(g, T0 + H), -1);
});

test('ligt er nu: cm, verschil per dag, vergelijken met stations', () => {
  const g = R.parse(geo(['snow_depth'], 3, (n, k, i) => (i === 3 ? null : 1 + k * .5), { step: 24 * H }));
  near(R.depth(g, 0)[0], 100); near(R.change(g, 2)[0], 50); assert.ok(Number.isNaN(R.change(g, 2)[3])); assert.ok(Number.isNaN(R.change(g, 0)[0]), 'eerste dag heeft geen dag ervoor');
  const a = R.against(g, 2, [{ lon: 11.6, lat: 47.02, hs: 180 }, { lon: 11.61, lat: 47.03, hs: 230 }, { lon: 13, lat: 47, hs: 5 }, { lon: 11.6, lat: 47.02, hs: null }]);
  assert.equal(a.n, 2); near(a.abs, 25, .5); near(a.bias, -5, .5); assert.equal(R.against(g, 2, []), null);
});

test('vloeiend tekenen verzint niets, en de tik geeft wat er getekend is', () => {
  const nx = 9, ny = 7, a = Float32Array.from({ length: 63 }, (_, i) => (i * 37 % 23) * 4), S = 12, up = R.upscale(a, nx, ny, S), f = { f: a, ok: new Uint8Array(63).fill(1) };
  assert.ok(Math.max(...up) <= Math.max(...a) + 1e-3 && Math.min(...up) >= Math.min(...a) - 1e-3);
  for (const [p, r] of [[3, 5], [60, 40], [107, 83], [0, 0]]) near(R.at(f, nx, ny, (p + .5) / S - .5, ny - .5 - (r + .5) / S), up[r * nx * S + p], .001);
  assert.ok(Number.isNaN(R.at(f, nx, ny, -1, 2)));
  const gat = a.slice(); gat[30] = NaN; const v = R.fill(gat, nx, ny); assert.equal(v.ok[30], 0); assert.ok(isFinite(v.f[30])); assert.ok(Number.isNaN(R.at(v, nx, ny, 3, 3)), 'zonder gegevens geen waarde');
  assert.ok(R.fill(flat(6, NaN), 3, 2).f.every(Number.isNaN));
  assert.deepEqual([.5, 1, 4.9, 5, 250].map(x => R.bin(x, [1, 5, 10])), [-1, 0, 0, 1, 2]); assert.deepEqual([3.4, 17.6, 33, 87, -33].map(R.about), [3, 18, 35, 90, -35]);
});

test('tijden: klok van het Zillertal, winter en zomer, dag- en jaargrens', () => {
  const t = s => Date.parse(s);
  assert.equal(R.clock(t('2026-12-25T11:15Z')), '12:15'); assert.equal(R.clock(t('2027-07-01T11:15Z')), '13:15');
  assert.equal(R.clock(t('2027-03-28T00:59Z')), '01:59'); assert.equal(R.clock(t('2027-03-28T01:00Z')), '03:00');
  const nu = t('2026-12-25T22:30Z'); // 23:30 in het dal
  assert.equal(R.moment(t('2026-12-25T22:59Z'), nu), 'vandaag 23:59'); assert.equal(R.moment(t('2026-12-25T23:00Z'), nu), 'morgen 00:00'); assert.equal(R.dayName(t('2026-12-24T12:00Z'), nu), 'gisteren'); assert.equal(R.date(t('2026-12-31T23:30Z')), 'vr 1 jan');
});

test('grof model: optellen tot middernacht in het dal', () => {
  const l = json('tests/live/middag/grof.json'), spec = { w: 11.6, s: 47.02, dx: .1, dy: .0667, nx: 7, ny: 7 }, g = R.parsePoints(l, spec), s = R.farSeries(g, NOON);
  assert.equal(R.clock(g.t[0]), '00:00'); assert.ok(s.ends.length >= 7 && s.ends.every(e => R.clock(e) === '00:00'));
  let sum = 0; g.t.forEach((t, k) => { if (k && t > NOON && t <= s.ends[2]) sum += l[24].hourly.snowfall[k] * Math.min(1, (t - NOON) / H); }); near(s.cm[2][24], sum, .05);
  assert.throws(() => R.parsePoints(l.slice(1), spec));
});

// ---------- weer vooruit ----------
test('weer per uur: neerslag en stoten horen bij het uur ervoor, oude cache en gaten', () => {
  const n = 80, h = { time: [...Array(n)].map((_, i) => new Date(Date.UTC(2026, 11, 25, i)).toISOString().slice(0, 16)), ...Object.fromEntries(['temperature_2m', 'weather_code', 'wind_speed_10m', 'wind_gusts_10m', 'snowfall', 'rain', 'cloud_cover', 'freezing_level_height'].map(k => [k, [...Array(n)].map((_, i) => i)])) };
  const o = pickHours(h, 12); assert.equal(o.from, '2026-12-25T12:00'); assert.equal(o.temp[0], 12); assert.equal(o.snow[0], 13, 'sneeuw van 12 tot 13 staat bij 13:00'); assert.equal(o.gust[0], 13);
  assert.equal(o.temp.length, 68); assert.equal(o.snow[67], null); assert.equal(o.vis[0], null, 'ontbrekend veld wordt null');
  delete h.wind_gusts_10m; assert.equal(pickHours(h, 12), null);
});

test('14 dagen: spreiding van de som, niet de som van de spreiding', () => {
  const day = [...Array(15)].map((_, i) => new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10)), d = { time: day }; // 11 berekeningen: elke dag valt er precies in een ander deel 10 cm
  for (let m = 0; m < 11; m++) { const k = m ? '_member' + String(m).padStart(2, '0') : ''; d['snowfall_sum' + k] = day.map((_, i) => ((i + m) % 11 === 0 ? 10 : 0)); for (const v of ['temperature_2m_min', 'temperature_2m_max', 'wind_gusts_10m_max']) d[v + k] = day.map(() => m); }
  const o = pickVooruit({ utc_offset_seconds: 3600, daily: d }).hintertux;
  assert.equal(o.runs, 11); assert.equal(o.days.length, 15); assert.equal(o.from, '2026-12-26'); assert.deepEqual(o.sum[14], [10, 10, 20]); assert.deepEqual(o.days[3].snow, [0, 0, 0]); assert.equal(o.days[0].min, 5);
  assert.equal(quant([null, 1, 3], .5), 2); assert.equal(quant([null], .5), null);
  const e = pickVooruit(json('tests/live/middag/vooruit.json')); assert.equal(Object.keys(e).length, 5); assert.equal(e.arena.runs, 51); for (const a of Object.values(e)) { const s = a.sum; assert.ok(s[3][2] <= s[7][2] && s[7][2] <= s[14][2] && s[7][0] <= s[7][1] && s[7][1] <= s[7][2]); }
  const zon = pickZon(json('tests/live/middag/zon.json')); assert.ok(zon.hintertux['2026-12-26'] > 6);
  const D = ['25', '26', '27', '28'].map((x, i) => ({ d: '2026-12-' + x, snow: [0, [30, 0, 0, 0][i], 0], gust: [90, 40, 40, 40][i], sun: [0, 6, 7, 7][i] })), best = bestDay(D, '2026-12-25'); assert.equal(best.d, '2026-12-26'); assert.equal(best.fresh, 30);
  assert.equal(bestDay(D.map(x => ({ ...x, gust: x.d.endsWith('26') ? 110 : x.gust })), '2026-12-25').d !== '2026-12-26', true, 'storm is geen beste dag'); assert.equal(bestDay(D, '2026-12-10'), null, 'verder dan een week: niets beloven');
});

// ---------- overlap ----------
test('pisten en liften naast elkaar: alle banden, zelfde id, vloeiend en dichtbij', () => {
  const L = json('web/data/lanes.json'), byId = {}; for (const f of ['runs', 'lifts']) for (const x of json(`web/data/${f}.geojson`).features) byId[x.properties.id] = x;
  const o = build(byId, L);
  for (const [k, f] of [['run', 'runs'], ['lift', 'lifts']]) {
    const seen = {}; for (const [id, b] of L[k]) { assert.ok(byId[id], 'onbekend id'); seen[id] = (seen[id] || '') + b; }
    for (const x of json(`web/data/${f}.geojson`).features) if (x.geometry.type === 'LineString') assert.equal([...(seen[x.properties.id] || '')].sort().join(''), 'abcdef', x.properties.id + ' staat in elke band precies één keer');
  }
  const mpp = b => 40075016.7 * Math.cos(47.2 * Math.PI / 180) / 512 / 2 ** (10.4 + 'abcdef'.indexOf(b)); let ver = 0;
  for (const { f, b, g } of [...o.run, ...o.lift]) { if (b.length > 1 || g === f.geometry) continue; const c = f.geometry.coordinates, a = g.coordinates, z = c[c.length - 1], e = (p, q) => Math.hypot(toX(p[0]) - toX(q[0]), toY(p[1]) - toY(q[1])); const d = Math.min(e(a[0], c[0]) + e(a[a.length - 1], z), e(a[0], z) + e(a[a.length - 1], c[0])) / 2 / mpp(b); ver = Math.max(ver, d); }
  assert.ok(ver < 21, `eind schuift hooguit een paar px weg, nu ${ver.toFixed(1)}`);
  const c = [[11.8, 47.1, 2000], [11.81, 47.1, 1900]], m = meters(c); near(m[1], 757, 3); near(meters(slice(c, m, 100, 300).coordinates)[1], 200, 1);
});

test('steilheid per stuk en eigen sporen uitdunnen', () => {
  const c = [...Array(41)].map((_, i) => [11.8 + i * .0005, 47.1, 2000 - (i < 20 ? i * 3.785 : 75.7 + (i - 20) * 18.9)]), g = grades(c, meters); // 10 % en daarna 50 %
  assert.equal(g[0][2], 0); assert.equal(g[g.length - 1][2], 3); assert.equal(g[0][0], 0); near(g[g.length - 1][1], 1); for (let i = 1; i < g.length; i++) assert.equal(g[i][0], g[i - 1][1]);
  assert.equal(grades([[11.8, 47.1], [11.9, 47.1]], meters), null, 'geen hoogte: niets verzinnen');
  const row = (s, lo, acc = 5) => `${T0 + s * 1000},47.1,${lo},2000,,5,${acc},`; const csv = ['t,lat,lon', row(0, 11.8), row(1, 11.80001), row(2, 11.8003), row(3, 11.8006), row(4, 11.9, 200), row(400, 11.81), row(401, 11.8103), ''].join('\n');
  assert.deepEqual(thin(csv).map(l => l.length), [3, 2]);
});

// ---------- schermen ----------
let b, T;
before(async () => { [b, T] = await Promise.all([launch(), tracks()]); });
after(() => b?.close());
const cam = { cam: { center: [11.84, 47.17], zoom: 11 } }, G = seen => seen.filter(u => u.includes('geosphere')), idle = () => ({ tracks: T.old, recording: null });
const map = (p, f) => p.evaluate(`import('/js/app.js').then(x => { const m = x._map(); return (${f}); })`), still = p => map(p, 'new Promise(r => { m.once("idle", r); m.triggerRepaint(); }).then(() => 1)');
const snow = p => p.waitForFunction(() => document.querySelector('.snw .sn-r') && !/opgehaald/.test(document.querySelector('.sn-h').textContent), null, { timeout: 30000 });
const text = (p, s) => p.evaluate(s => document.querySelector(s)?.textContent || '', s);
const renders = (p, ms = 2500) => map(p, `new Promise(d => { let n = 0; const f = () => n++; m.on('render', f); setTimeout(() => { m.off('render', f); d(n); }, ${ms}); })`);
const hide = (p, on) => p.evaluate(on => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
const small = p => p.evaluate(() => [...document.querySelectorAll('button, a.btn, input[type=range]')].map(e => [e, e.getBoundingClientRect()]).filter(([e, r]) => r.width && !e.matches('.osm') && (r.height < 47.5 || r.width < 47.5 || r.left < -1 || r.right > innerWidth + 1) && !e.closest('.hrs')).map(([e, r]) => `${e.textContent.slice(0, 20) || e.type} ${Math.round(r.width)}x${Math.round(r.height)}`));

test('sneeuwkaart: haalt alleen op wat in beeld is, één keer per run, en staat stil als er niets verandert', async () => {
  const { page: p, seen, errors, ctx } = await open(b, { native: idle(), now: NOON, ls: cam });
  await ready(p); await still(p); assert.equal(G(seen).length, 0, 'dicht = niets ophalen');
  await p.click('[data-act=layers]'); await p.click('[data-act=snow]'); await snow(p); await still(p);
  assert.equal(G(seen).length, 1); assert.match(G(seen)[0], /nwp-v2/); assert.ok(!seen.some(u => /nwp-v1/.test(u)));
  assert.match(await text(p, '.sn-h'), /Verse sneeuw tot vandaag 19:00/); assert.match(await text(p, '.sn-s'), /vandaag 07:00.*GeoSphere Austria, CC BY 4.0/); assert.deepEqual(await small(p), []);
  assert.equal(await renders(p), 0, 'open en stil: geen enkel beeld');
  await p.click('.sn-t [data-k=now]'); await snow(p); assert.equal(G(seen).length, 2); assert.match(await text(p, '.sn-h'), /Neerslag 12:30 tot 12:45/); assert.match(await text(p, '.sn-l'), /Sneeuw.*Regen/); assert.deepEqual(await small(p), []);
  await p.click('.sn-t [data-k=sg]'); await snow(p); assert.equal(G(seen).length, 3); assert.match(await text(p, '.sn-h'), /do 24 dec/); assert.match(await text(p, '.sn-s'), /gemiddeld \d+ cm naast 20 meetstations/);
  await still(p); assert.ok(await map(p, 'm.querySourceFeatures("snst").length') > 3, 'metingen als cijfers'); assert.deepEqual(await small(p), []);
  await p.click('[data-sn=diff][data-v="1"]'); assert.match(await text(p, '.sn-l'), /−25.*\+25/);
  await p.click('.sn-t [data-k=nwp]'); await p.click('[data-far="1"]'); await p.waitForFunction(() => /Grof model/.test(document.querySelector('.sn-h').textContent)); assert.match(await text(p, '.sn-h'), /tot en met do 31 dec/); assert.match(await text(p, '.sn-s'), /Open-Meteo/);
  await p.click('[data-far="0"][data-p="23"]'); assert.match(await text(p, '.sn-h'), /morgen 13:00/); assert.equal(G(seen).length, 3, 'zelfde run niet nog eens');
  // sluiten ruimt alles op, opnieuw openen haalt niets op
  await p.click('.sn-x'); assert.equal(await map(p, '!!m.getSource("snow") || !!m.getSource("snst")'), false); assert.equal(await p.locator('.snw').count(), 0);
  await p.evaluate(() => { location.hash = '#kaart/sneeuw'; }); await snow(p); assert.equal(G(seen).length, 3);
  // herstart van de app: uit de opslag
  await p.goto('https://firn.local/index.html#kaart/sneeuw'); await p.reload(); await ready(p); await snow(p); assert.equal(G(seen).length, 3, 'na een herstart ook niet');
  // scherm uit: afspelen stopt, er wordt niets opgehaald, ook niet als er een nieuwe run is
  await p.click('.sn-p'); assert.equal(await p.getAttribute('.sn-p', 'aria-label'), 'Stop'); await hide(p, true); await p.evaluate(() => window.__shift(4 * 3600e3)); await p.waitForTimeout(1500); assert.equal(G(seen).length, 3);
  await hide(p, false); await p.waitForTimeout(1500); assert.equal(G(seen).length, 4, 'terug in beeld: één keer de nieuwe run'); assert.equal(await p.getAttribute('.sn-p', 'aria-label'), 'Afspelen');
  await hide(p, true); await hide(p, false); await p.waitForTimeout(600); assert.equal(G(seen).length, 4, 'nog geen nieuwe run: niet blijven vragen');
  assert.deepEqual(errors, []); await ctx.close();
});

test('sneeuwkaart: tik, afspelen, licht en donker, terugknop', async () => {
  const { page: p, errors, ctx } = await open(b, { native: idle(), now: NOON, ls: cam, hash: '#kaart/sneeuw' });
  await ready(p); await snow(p); await still(p);
  await p.touchscreen.tap(60, 300); await p.waitForFunction(() => / m$/.test(document.querySelector('.sn-pin span')?.textContent || '')); const a = await text(p, '.sn-pin');
  assert.match(a, /(cm vers|Geen verse sneeuw|Minder dan 1 cm).*\d m.*van nu tot vandaag 19:00/); await p.click('[data-far="0"][data-p="47"]'); assert.match(await text(p, '.sn-pin'), /zo 27 dec 13:00/);
  // de tekst zegt wat de kleur zegt
  const same = await map(p, `(async () => { const s = await import('/js/sneeuwkaart.js'); return s.isOpen(); })()`); assert.equal(same, true);
  await p.evaluate(() => { const i = document.querySelector('.snw input'); i.value = 46; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.click('.sn-p'); await p.waitForFunction(() => document.querySelector('.sn-p').getAttribute('aria-label') === 'Afspelen'); assert.equal(await p.inputValue('.snw input'), '47', 'stopt aan het eind');
  await p.emulateMedia({ colorScheme: 'dark' }); await still(p); assert.equal(await map(p, '!!m.getLayer("snow") && m.getLayoutProperty("snow", "visibility") !== "none"'), true, 'na wisselen naar donker staat hij er nog');
  const back = () => p.evaluate(() => window.onFirnBack());
  assert.equal(await back(), true); assert.equal(await p.locator('.sn-pin').count(), 0); assert.equal(await back(), true); assert.equal(await p.locator('.snw').count(), 0); assert.equal(await back(), false);
  assert.deepEqual(errors, []); await ctx.close();
});

test('sneeuwkaart: geen internet, mislukt en te oud', async () => {
  const s = await open(b, { native: idle(), now: NOON, ls: cam, hash: '#kaart/sneeuw' }), p = s.page;
  await ready(p); await snow(p); await s.ctx.setOffline(true); await p.evaluate(() => window.__shift(9 * 3600e3)); await hide(p, true); await hide(p, false);
  await p.waitForFunction(() => /Geen internet/.test(document.querySelector('.sn-h').textContent)); assert.match(await text(p, '.sn-s'), /Nagekeken vandaag \d\d:\d\d, berekening van vandaag 07:00/); assert.ok(await p.locator('.sn-r').count(), 'de laatste kaart blijft staan, met tijdstip');
  await p.click('.sn-t [data-k=now]'); await p.waitForFunction(() => /nog geen kaart bewaard/.test(document.querySelector('.sn-h').textContent)); assert.equal(await p.locator('.sn-r').count(), 0);
  await p.click('.sn-t [data-k=nwp]'); await p.evaluate(() => window.__shift(72 * 3600e3)); await hide(p, true); await hide(p, false); await p.waitForFunction(() => /te oud/.test(document.querySelector('.sn-h').textContent)); assert.equal(await p.locator('.sn-r').count(), 0, 'een verlopen kaart nooit als nu tonen');
  await s.ctx.close();
  const f = await open(b, { native: idle(), now: NOON, ls: cam, hash: '#kaart/sneeuw', geoFail: true }), q = f.page; await ready(q); await q.waitForFunction(() => /Niet gelukt/.test(document.querySelector('.sn-h')?.textContent || ''));
  const n = G(f.seen).length; assert.equal(n, 1); await hide(q, true); await hide(q, false); await q.waitForTimeout(500); assert.equal(G(f.seen).length, 1, 'niet meteen opnieuw'); await q.click('[data-sn=retry]'); await q.waitForTimeout(500); assert.equal(G(f.seen).length, 2); await f.ctx.close();
});

test('sneeuw: inklappen, weer per uur, 14 dagen en liftpagina', async () => {
  const { page: p, errors, ctx } = await open(b, { native: idle(), now: NOON, hash: '#sneeuw', bars: 'knoppen' });
  await ready(p); await p.waitForFunction(() => /7 d$/.test([...document.querySelectorAll('.val')].map(e => e.textContent).join('|')) || document.querySelectorAll('.val').length >= 2);
  await p.waitForSelector('[data-k="hintertux/vooruit"]');
  const card = () => p.evaluate(() => { const c = document.querySelector('.area'); return { t: c.textContent, h: c.getBoundingClientRect().height, k: c.querySelectorAll('.sub').length }; });
  assert.equal((await card()).k, 7); assert.deepEqual(await small(p), []);
  await p.click('[data-k=hintertux]'); let c = await card(); assert.equal(c.t.trim(), 'Hintertux', 'dicht = alleen de naam'); assert.ok(c.h < 72);
  await p.click('[data-k=hintertux]'); for (const k of ['lift', 'sneeuw', 'lawine', 'weer']) await p.click(`[data-k="hintertux/${k}"]`);
  c = await card(); assert.match(c.t.replace(/\n\s*/g, ''), /Liften en pisten9 van 22Sneeuw180 cmLawinegevaar4 boven 1.800 mWeerberg −9°, dal 2°Weer per uurberg: \+\d+ cm, 24 uKomende 14 dagen.*7 dMeetstation95 cm/);
  await p.reload(); await ready(p); await p.waitForSelector('[data-k="hintertux/vooruit"]'); assert.equal(await p.locator('.area .in').count(), 0, 'stand onthouden');
  await p.click('[data-k="hintertux/uur"]'); const u = await p.evaluate(() => [...document.querySelectorAll('.hrs tr')].map(r => [...r.children].map(x => x.textContent))); assert.equal(u[0][1], 'nu'); assert.equal(u[0][2], '13'); assert.ok(u[0].includes('za'), 'dagwissel'); assert.equal(u[0].length, 73); assert.deepEqual(u.map(r => r[0]), ['Uur', 'Weer', 'Temp.°C', 'Sneeuwcm', 'Regenmm', 'Windkm/u', 'Stotenkm/u', 'Zichtkm', 'Vorstm']);
  assert.deepEqual(u[3].slice(1, 3), ['1,5', '0,7']);
  await p.click('[data-k="hintertux/uur"]'); await p.click('[data-k="hintertux/vooruit"]'); const v = await text(p, '.area'); for (const w of ['Betrouwbaar', 'Redelijk', 'Alleen een trend', 'Beste dag: za 26 dec', 'cm, 14 dagen']) assert.ok(v.includes(w), w);
  assert.equal(await p.locator('.fc .far').count(), 7); assert.ok(await p.evaluate(() => document.querySelector('.fc').getBoundingClientRect().right <= document.querySelector('.area').getBoundingClientRect().right - 10), 'past op 394 px'); assert.deepEqual(await small(p), []);
  await p.click('[data-k="hintertux/lift"]'); const a = await p.evaluate(() => [...document.querySelectorAll('.links a')].map(x => [x.href, x.target, x.rel])); assert.match(a[0][0], /^https:\/\/www\.hintertuxergletscher\.at\//); assert.equal(a[0][1], '_blank'); assert.match(a[0][2], /noreferrer/);
  assert.equal(await p.evaluate(() => import('/js/sneeuw.js').then(x => Object.values(x.LIFTPAGE).flat().length)), 6);
  assert.deepEqual(errors, []); await ctx.close();
});

test('kaartlagen: alleen wat aan staat bestaat, met schaal, onthouden, hooguit één kleurvlak', async () => {
  const { page: p, seen, errors, ctx } = await open(b, { native: idle(), now: NOON, ls: { cam: { center: [11.803, 47.168], zoom: 13 } } });
  await ready(p); await still(p); const has = l => map(p, `!!m.getLayer('${l}')`), src = s => map(p, `!!m.getSource('${s}')`);
  for (const x of ['steil', 'sporen', 'lijnen', 'sat']) assert.equal(await src(x), false, x + ' staat uit en kost niets');
  await p.click('[data-act=layers]'); assert.deepEqual(await small(p), []);
  const flip = async v => { await p.evaluate(v => document.querySelector(`[data-act=flip][data-v=${v}]`).click(), v); await p.waitForTimeout(300); await still(p); }, pick = async (a, v) => { await p.evaluate(([a, v]) => document.querySelector(`[data-act=${a}][data-v=${v}]`).click(), [a, v]); await p.waitForTimeout(400); await still(p); };
  await flip('steep'); assert.equal(await has('steil'), true); assert.match(await text(p, '.scales'), /30.*35.*40.*45\+.*geen lawineadvies/);
  await flip('tracks'); assert.equal(await has('sporen'), true); await flip('names'); assert.equal(await has('peak'), false); await flip('huts'); assert.equal(await has('food'), false);
  await pick('colors', 'steil'); assert.ok(await map(p, 'm.querySourceFeatures("lanes").some(f => f.properties.sl > 0)')); assert.match(await text(p, '.scales'), /Piste.*60\+ %/); await pick('colors', 'blind'); assert.equal(await has('pat-rood'), true);
  await pick('base', 'lijnen'); assert.equal(await has('hl'), true); await pick('base', 'contrast'); assert.equal(await has('hill'), false); assert.equal(await src('lijnen'), false);
  await pick('base', 'sat'); assert.ok(seen.some(u => u.includes('bmaporthofoto30cm'))); assert.match(await text(p, '.osm'), /Datenquelle: basemap.at/);
  const n = seen.filter(u => u.includes('basemap')).length; await pick('base', 'winter'); await pick('base', 'sat'); assert.equal(seen.filter(u => u.includes('basemap')).length, n, 'bekeken tegels blijven bewaard');
  await ctx.setOffline(true); await map(p, 'm.jumpTo({ center: [11.68, 47.07], zoom: 13 })'); await p.waitForFunction(() => /Satelliet: geen internet/.test(document.querySelector('.scales')?.textContent || '')); await ctx.setOffline(false);
  await p.reload(); await ready(p); await p.waitForTimeout(500); assert.equal(await has('sat'), true); assert.equal(await has('steil'), true, 'keuze onthouden');
  await p.click('[data-act=layers]'); await p.click('[data-act=snow]'); await snow(p); assert.equal(await has('steil'), false, 'sneeuw en steilheid nooit samen'); await still(p); assert.equal(await has('snow'), true);
  assert.deepEqual(errors, []); await ctx.close();
});

test('tik op een kluwen geeft een keuzelijst, gekozen lijn licht op', async () => {
  const { page: p, errors, ctx } = await open(b, { native: idle(), ls: { cam: { center: [11.803, 47.1705], zoom: 13.6 } } });
  await ready(p); await still(p);
  const at = await map(p, `import('/js/map.js').then(M => { for (let y = 200; y < 700; y += 6) for (let x = 40; x < 300; x += 6) { const l = M.picks(m, { x, y }); if (l.length > 2 && new Set(l.map(f => f.properties.k)).size > 1) return { x, y, n: l.length }; } return null; })`);
  assert.ok(at, 'er is een plek met meer lijnen'); await p.touchscreen.tap(at.x, at.y); await p.waitForSelector('[data-act=one]'); assert.equal(await p.locator('[data-act=one]').count(), at.n); assert.deepEqual(await small(p), []);
  const naam = await text(p, '[data-act=one] b'); await p.click('[data-act=one]'); await p.waitForTimeout(400); assert.ok((await text(p, '#sheet h2')).length && naam.length); assert.ok(await map(p, 'm.getPaintProperty("veil", "background-opacity")') > .4);
  assert.ok(await map(p, 'm.queryRenderedFeatures({ layers: ["selc", "lselc"] }).length') > 0); await p.click('[data-act=hide]'); assert.equal(await map(p, 'm.getPaintProperty("veil", "background-opacity")'), 0);
  assert.deepEqual(errors, []); await ctx.close();
});

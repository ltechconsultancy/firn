// Batterij-ronde: doet de app alleen iets als het nodig is? Telt werk, geen batterijverbruik. Draaien: node --test tests/
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, DEVICE, NOW } from './lib/app.mjs';
import { env } from './lib/env.mjs';
import { skidag, DAGEN } from './lib/skidag.mjs';
import { parseCsv, buildIndex, analyse } from '../web/js/analyse.js';
import { Stand } from '../web/js/stand.js';
let b, T;
before(async () => { [b, T] = await Promise.all([launch(), tracks()]); });
after(() => b?.close());
const rec = () => ({ tracks: [T.today, ...T.old], recording: T.today.id });
const cam = { cam: { center: [11.8, 47.168], zoom: 13 } };
const hide = (p, v) => p.evaluate(v => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
const watch = p => p.evaluate(async () => {
  const m = (await import('/js/app.js'))._map(), c = window.__n = { beelden: 0, aanroepen: 0 };
  m.on('render', () => c.beelden++);
  for (const k of ['state', 'readTrack', 'device']) { const o = FirnNative[k]; FirnNative[k] = (...a) => { c.aanroepen++; return o(...a); }; }
});
const n = p => p.evaluate(() => ({ ...window.__n }));

test('lopende opname: alleen het laatste stuk opnieuw rekenen geeft dezelfde stand', async () => {
  const E = await env(), ix = buildIndex(E.runs, E.lifts);
  for (const [k, o] of Object.entries(DAGEN)) {
    const rows = parseCsv(skidag(E, o).csv), S = new Stand(); let part = 0, whole = 0, most = 0;
    // 47 regels per keer, en een keer twee uur ineens (telefoon in de zak)
    for (let i = 0, c = 0; i < rows.length; c++) {
      const step = c === 100 ? 7200 : 47, A = await S.add(rows.slice(i, i + step), r => { part += r.length; return analyse(r, ix, E.dem); });
      i += step; whole += Math.min(i, rows.length);
      if (step === 47) most = Math.max(most, S.rows.length);
      if (c % 12 && i < rows.length) continue;
      const F = analyse(rows.slice(0, i), ix, E.dem), key = q => `${q.type} ${q.name ?? ''} ${q.no ?? ''}`, at = `${k} na ${i}`;
      assert.deepEqual(A.segments.map(key), F.segments.map(key), at);
      for (const [q, max] of [['dist', .002], ['drop', .003], ['climb', .003], ['top', .001], ['maxAlt', .001], ['minAlt', .001]]) assert.ok(Math.abs((A.stats[q] ?? 0) - (F.stats[q] ?? 0)) <= Math.max(5, max * F.stats[q]), `${at} ${q} ${A.stats[q]} ${F.stats[q]}`);
      assert.equal(A.stats.runs, F.stats.runs); assert.equal(A.stats.lifts, F.stats.lifts); assert.ok(Math.abs(A.stats.t0 - F.stats.t0) < 1 && Math.abs(A.stats.t1 - F.stats.t1) < 1 && A.stats.gap === F.stats.gap, at);
      assert.ok(A.parts.reduce((s, x) => s + x.segments.length, 0) + A.tail.segments.length === A.segments.length);
    }
    assert.ok(part < whole / 2, `${k}: ${part} van ${whole} punten`);
    console.log(`${k}: ${Math.round(part / whole * 100)}% van het rekenwerk, hooguit ${most} punten per keer`);
  }
});

test('scherm uit: geen timers, geen aanroepen, geen netwerk; daarna binnen 2 s weer bij', async () => {
  const s = await open(b, { native: rec(), ls: cam }), p = s.page; await ready(p); await p.waitForSelector('.me', { timeout: 15000 }); await p.waitForTimeout(2500);
  await watch(p); await hide(p, true); await p.waitForTimeout(1000); // wat al liep mag aflopen
  const a = await n(p), net = s.seen.length;
  await p.waitForTimeout(5000); assert.deepEqual(await n(p), a, 'niets gedaan');
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('live:')) localStorage.removeItem(k); window.__shift(2 * 3600e3); window.dispatchEvent(new Event('online')); });
  await p.waitForTimeout(2000);
  assert.equal((await n(p)).aanroepen, a.aanroepen); assert.equal(s.seen.length, net, 'geen netwerk'); // MapLibre tekent zelf één keer bij 'online'; echt verborgen gebeurt dat niet
  // twee uur later uit de zak: plek en cijfers lopen meteen mee (P8)
  const t = Date.now(); await hide(p, false);
  await p.waitForFunction(() => import('/js/rec.js').then(r => { const P = r.R.A.points; return P.t[P.n - 1] > Date.now() - 8000; }), null, { timeout: 10000 });
  assert.ok(Date.now() - t < 2000, `weer bij na ${Date.now() - t} ms`);
  await p.click('[data-go=opnemen]'); await p.waitForSelector('#l-now h3'); await p.waitForTimeout(1500); await watch(p); await hide(p, true); await p.waitForTimeout(200);
  const c = await n(p); await p.waitForTimeout(3000); assert.deepEqual(await n(p), c, 'ook op Opnemen niets');
  await hide(p, false); await p.click('[data-act=ask]'); await p.click('[data-act=stop]'); await p.waitForSelector('#body .card'); await p.click('[data-go=kaart]'); await p.waitForSelector('.top'); await p.waitForTimeout(1500);
  const d = await n(p); await p.waitForTimeout(4500); assert.deepEqual(await n(p), d, 'zonder opname staat de kaart stil');
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('kaart tijdens een opname: stilstaan tekent bijna niets, het spoor blijft heel', async () => {
  const rows = T.today.csv.split('\n').map(l => l.split(',')), i0 = rows.findIndex((r, i) => +r[0] > NOW + 3600e3 && rows.slice(i, i + 60).every(q => +q[5] < .6));
  const s = await open(b, { native: rec(), now: +rows[i0][0], ls: cam }), p = s.page; await ready(p); await p.waitForSelector('.me', { timeout: 15000 }); await p.waitForTimeout(8000);
  await watch(p); const a = await n(p); await p.waitForTimeout(12000); const z = await n(p);
  assert.ok(z.beelden - a.beelden < 40, `${z.beelden - a.beelden} beelden in 12 s`);
  // getekend spoor = spoor van de volledige analyse
  const k = await p.evaluate(async () => {
    const [{ _map }, { R }, M, D] = await Promise.all(['app', 'rec', 'map', 'data'].map(f => import(`/js/${f}.js`))), m = _map(), X = await D.analyser();
    const len = f => f.features.reduce((q, x) => q + x.geometry.coordinates.length, 0), got = [];
    for (const id of ['track', 'track-live']) got.push((await m.getSource(id).getData()));
    const F = M.trackData(await X.run(X.parse(FirnNative.readTrack(R.id, 0)).filter(r => r[0] <= R.A.stats.t1), X));
    return [len(got[0]), len(got[1]), len(F)];
  });
  assert.ok(k[0] > k[1], `grootste deel ligt vast ${k}`); assert.ok(Math.abs(k[0] + k[1] - k[2]) < k[2] * .005, `${k}`);
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('gps van mijn plek: uit bij knop, ander scherm en scherm uit', async () => {
  const s = await open(b, { native: { tracks: T.old, recording: null }, ls: cam }), p = s.page; await ready(p);
  await p.evaluate(() => { const g = navigator.geolocation, w = g.watchPosition.bind(g), c = g.clearWatch.bind(g); window.__w = new Set(); g.watchPosition = (...a) => { const i = w(...a); window.__w.add(i); return i; }; g.clearWatch = i => { window.__w.delete(i); c(i); }; });
  const on = () => p.evaluate(() => window.__w.size);
  await p.click('[data-act=loc]'); await p.waitForSelector('.me'); assert.equal(await on(), 1);
  await hide(p, true); assert.equal(await on(), 0); await hide(p, false); assert.equal(await on(), 1);
  await p.click('[data-act=loc]'); assert.equal(await on(), 0); assert.equal(await p.locator('.me').count(), 0, 'geen oude plek laten staan');
  await p.click('[data-act=loc]'); await p.waitForSelector('.me'); assert.equal(await on(), 1);
  await p.click('[data-go=sneeuw]'); await p.waitForSelector('h1:has-text("Sneeuw")'); assert.equal(await on(), 0);
  await hide(p, true); await hide(p, false); assert.equal(await on(), 0, 'komt niet vanzelf terug op een ander scherm');
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('toestelcheck: manier van opnemen met reden', async () => {
  const R = r => ({ native: { tracks: T.old, recording: null, device: { ...DEVICE, recorder: r } }, hash: '#toestel' }), q = '[data-row="Manier van opnemen"]';
  for (const [r, st, re] of [
    [DEVICE.recorder, 'ok', /Gebundeld met het scherm uit, 82%.*slaapt/s],
    [{ mode: 'gewoon', why: 'los', proven: false, off: true, bundledPct: 0 }, 'ok', /Gewoon.*blijft wakker.*levert elke meting los/s],
    [{ mode: 'gewoon', why: 'accu', proven: false, off: true, bundledPct: 0 }, 'ok', /Gewoon.*batterijbeperking/s],
    [{ mode: 'gewoon', why: 'start', proven: false, off: false, bundledPct: 0 }, 'wait', /Gewoon.*test dit vanzelf/s],
    [null, 'wait', /Nog geen opname/]]) {
    const s = await open(b, R(r)); await s.page.waitForSelector(q);
    assert.equal(await s.page.getAttribute(q, 'data-st'), st); assert.match(await s.page.textContent(q), re);
    assert.deepEqual(s.errors, []); await s.ctx.close();
  }
});

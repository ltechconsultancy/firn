// Terugkijken in de echte app: spelen, pauze, einde, race, zuinigheid. Draaien: node --test tests/
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, NOW } from './lib/app.mjs';
import { meet } from './lib/env.mjs';
let b, T, id;
before(async () => { [b, T] = await Promise.all([launch(), tracks()]); id = T.old[0].id; });
after(() => b?.close());
const idle = () => ({ tracks: T.old, recording: null });
const get = (p, f) => p.evaluate(`import('/js/terugkijk.js').then(x => { const S = x._t(); return S && (${f}); })`);
/** Wachten op iets in plaats van op de klok: zonder grafische chip tekent deze server soms maar een paar beelden per seconde. */
const until = async (p, f, what = f) => { for (let i = 0; i < 300; i++) { if (await get(p, f)) return; await p.waitForTimeout(100); } assert.fail(`niet gebeurd: ${what}`); };
const plays = p => until(p, 'S.playing');
const screen = p => p.evaluate(() => __log.filter(l => l[0] === 'screen').map(l => l[1]).at(-1));
const start = async (what, o = {}) => { const s = await open(b, { native: idle(), hash: `#terug/${o.id || id}/${what}`, ...o }); await ready(s.page); await plays(s.page); return s; };
const count = p => p.evaluate(() => import('/js/terugkijk.js').then(async x => { const S = x._t(); let n = 0; const f = () => n++; S.map.on('render', f); const a = S.draws; await new Promise(r => setTimeout(r, 2000)); S.map.off('render', f); return [S.draws - a, n]; }));
/** MapLibre maakt na het laatste beeld nog een handvol vervolgbeelden af (terrein, labels) en meldt dan 'idle'. Komt die melding niet, dan is er iets blijven lopen. */
const quiet = p => p.evaluate(() => import('/js/terugkijk.js').then(x => new Promise((ok, no) => { const m = x._t().map; m.once('idle', () => ok(1)); m.triggerRepaint(); setTimeout(() => no(new Error('kaart blijft tekenen')), 90000); })));
const toEnd = async p => { await p.evaluate(() => import('/js/terugkijk.js').then(x => { const S = x._t(); S.f = S.R.dur - .1; })); await p.waitForSelector('.tk-panel.end', { timeout: 30000 }); };

test('elke afdaling en lift heeft een afspeelknop; spelen, pauze, einde, volgende, Insta360 en terug', async () => {
  const s = await open(b, { native: idle(), hash: '#dag/' + id }), p = s.page; await ready(p); await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 });
  const segs = await p.evaluate(id => import('/js/dagen.js').then(async x => (await x.load(id)).A.segments.map((q, i) => ({ i, type: q.type, no: q.no, name: q.name }))), id);
  assert.equal(await p.locator('.playone[data-act=play]').count(), segs.filter(q => q.type !== 'still').length); assert.equal(await p.locator('[data-act=play][data-i=dag]').count(), 1);
  const r3 = segs.find(q => q.no === 3 && q.type === 'run'), r4 = segs.find(q => q.no === 4 && q.type === 'run');
  await p.click(`.playone[data-act=play][data-i="${r3.i}"]`); await plays(p);
  assert.equal(new URL(p.url()).hash, `#terug/${id}/${r3.i}`); assert.equal(await screen(p), true, 'scherm blijft aan'); assert.equal(await p.locator('#nav').isVisible(), false);
  assert.equal(await get(p, 'S.speed'), 4); const f = await get(p, 'S.f'); await until(p, `S.f > ${f} + .1`, 'loopt');
  assert.match(await p.textContent('#tk-name'), /Afdaling 3 van/);
  // pauze: niets meer tekenen, scherm mag weer uit
  await p.click('#tk-play'); assert.equal(await screen(p), false); await quiet(p); assert.deepEqual(await count(p), [0, 0], 'in pauze wordt niets getekend');
  await p.click('#tk-play'); assert.equal(await screen(p), true);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(await get(p, 'S.playing'), false, 'app uit beeld is pauze'); assert.equal(await screen(p), false);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.click('#tk-play'); await toEnd(p);
  assert.equal(await screen(p), false); const e = await p.textContent('#tk-panel'); for (const w of ['top', 'gemiddeld', 'gedaald', 'duur', 'afstand', 'steilste 100 m', 'Opnieuw', 'Volgende', 'Delen', 'Insta360']) assert.ok(e.includes(w), w);
  await quiet(p); assert.deepEqual(await count(p), [0, 0], 'na het einde wordt niets getekend');
  await p.click('[data-act=insta]'); assert.match(await p.textContent('.choice'), /Afdaling 3/); await p.click('[data-act=gpx]'); await p.waitForFunction(() => __log.some(l => l[0] === 'share')); assert.match(await p.evaluate(() => __log.find(l => l[0] === 'share')[1]), /-afdaling-03-.*\.gpx$/);
  await p.evaluate(() => onFirnBack()); assert.equal(await p.locator('#modal').isVisible(), false);
  await p.click('[data-act=again]'); await p.waitForSelector('#tk-play'); assert.ok(await get(p, 'S.playing && S.f < 3')); await toEnd(p);
  await p.click('[data-act=follow]'); await p.waitForFunction(() => /Afdaling 4 van/.test(document.querySelector('#tk-name').textContent)); assert.equal(new URL(p.url()).hash, `#terug/${id}/${r4.i}`); assert.ok(await get(p, 'S.playing'));
  assert.equal(await p.evaluate(() => onFirnBack()), true); await p.waitForFunction(() => location.hash.startsWith('#dag/') && window.firnDay);
  await p.waitForSelector('.playone'); await p.waitForFunction(() => document.querySelector('.page').scrollTop > 100); assert.equal(await screen(p), false); assert.equal(await get(p, 'S'), null, 'alles opgeruimd');
  assert.ok(await p.locator('#nav').isVisible()); assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('snelheid wisselen houdt de plek vast, schuiven, zelf draaien en weer terug achter de skiër', async () => {
  const s = await start(13), p = s.page;
  await until(p, 'S.f > 1'); await p.click('#tk-play'); await until(p, '!S.raf');
  for (const v of [1, 60, 16, 4]) { const t = await get(p, 'S.t'); await p.click(`[data-act=speed][data-n="${v}"]`); await until(p, '!S.raf && !S.mix'); assert.ok(Math.abs(await get(p, 'S.t') - t) < 200, `${v}x`); assert.equal(await get(p, 'S.speed'), v); }
  const q = await p.locator('#tk-prof').boundingBox(); await p.mouse.click(q.x + q.width * .5, q.y + 30); await until(p, '!S.raf && !S.mix');
  const k = await get(p, '(S.t - S.c.a) / (S.c.b - S.c.a)'); assert.ok(Math.abs(k - .5) < .02, `${k}`);
  assert.equal(await p.locator('#tk-behind').isVisible(), false); const h = await get(p, 'S.cam.bearing');
  await p.mouse.move(200, 420); await p.mouse.down(); await p.mouse.move(100, 400, { steps: 5 }); await p.mouse.up(); await until(p, '!S.raf');
  assert.ok(Math.abs(await get(p, 'S.cam.bearing') - h) > 30, 'gedraaid'); await p.click('#tk-behind'); await until(p, '!S.raf && !S.mix'); assert.ok(Math.abs(await get(p, 'S.cam.bearing') - h) < 1, 'terug achter de skiër');
  // vorige en volgende
  await p.click('[data-act=prev]'); await until(p, '!S.raf && !S.mix'); assert.ok(await get(p, 'S.t - S.c.a < 1000'), 'eerst naar het begin'); await p.click('[data-act=prev]'); await p.waitForFunction(() => /Afdaling 2 van/.test(document.querySelector('#tk-name').textContent));
  await p.click('[data-act=nextrun]'); await p.waitForFunction(() => /Afdaling 3 van/.test(document.querySelector('#tk-name').textContent));
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('racen: twee stippen, zelfde start, verschil onderweg en aan het eind', async () => {
  const s = await start(47, { id: T.today.id, native: { tracks: [T.today, ...T.old], recording: null }, now: NOW + 6.5 * 3600e3 }), p = s.page;
  await p.click('[data-act=race]'); await p.waitForSelector('[data-act=pickrace]', { timeout: 60000 }); assert.equal(await get(p, 'S.playing'), false);
  assert.equal(await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('runs:')).length), 4, 'korte lijst per dag bewaard');
  await p.click('[data-act=pickrace]'); await until(p, 'S.race && S.playing && S.f > .2');
  assert.equal(await get(p, 'S.lay.dots.length'), 2); assert.ok(await p.locator('#tk-them').count()); assert.match(await p.textContent('#tk-name'), /Tegen 24 dec/); assert.match(await p.textContent('#tk-note'), /voor|achter|Gelijk/);
  const last = await get(p, 'S.race.g.gap(S.race.g.a1)'); assert.ok(Math.abs(last - await get(p, 'S.race.g.tb - S.race.g.ta')) < .05, 'onderweg en eind dezelfde maat');
  await toEnd(p); const [d, h] = [await get(p, 'S.race.g.tb - S.race.g.ta'), await p.textContent('.tk-panel h2')]; assert.match(h, Math.abs(d) < .5 ? /Even snel/ : d > 0 ? /sneller/ : /langzamer/); assert.ok(h.startsWith(Math.abs(last).toFixed(1).replace('.', ',')), `${h} bij ${last}`);
  await p.click('[data-act=norace]'); await plays(p); assert.equal(await get(p, 'S.race'), null); assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('hele dag en een gekozen lift, zonder internet en met minder beweging aan', async () => {
  const s = await open(b, { native: idle(), hash: '#dagen', live: false }), p = s.page; await p.emulateMedia({ reducedMotion: 'reduce' }); await ready(p);
  await p.evaluate(h => { location.hash = h; }, `#terug/${id}/dag`); await plays(p); assert.equal(await get(p, 'S.speed'), 16);
  await until(p, 'S.f > .3', 'speelt ook met minder beweging');
  assert.match(await p.textContent('.tk-hud'), /klok/);
  await p.evaluate(() => import('/js/terugkijk.js').then(x => { const S = x._t(), l = S.A.segments.find(q => q.type === 'lift'); S.f = 0; while (S.f < S.R.dur && !S.R.parts.some(q => q.fast && S.f > q.f0 + .3 && S.f < q.f1 - .3)) S.f += .1; })); await p.waitForFunction(() => /Versneld/.test(document.querySelector('#tk-note').textContent), null, { timeout: 20000 });
  await toEnd(p); assert.match(await p.textContent('#tk-panel'), /afdalingen.*Naar de dag/s); await p.click('[data-act=back]:not(.sq)'); await p.waitForFunction(() => location.hash.startsWith('#dag/'));
  await p.evaluate(h => { location.hash = h; }, `#terug/${id}/11`); await plays(p); assert.match(await p.textContent('#tk-name'), /150er Tux.*Lift/); assert.equal(await p.locator('#tk-race').isVisible(), false); await toEnd(p); assert.match(await p.textContent('#tk-panel'), /omhoog/);
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('kleur van je route: lime of paars, meteen zichtbaar, onthouden, en nooit een pistekleur', async () => {
  const L = await import('../web/js/lagen.js'), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), light = h => { const [r, g, v] = rgb(h).map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4), y = .2126 * r + .7152 * g + .0722 * v; return 116 * Math.cbrt(y) - 16; };
  assert.deepEqual(Object.keys(L.ROUTES), ['lime', 'paars']);
  for (const [n, ...c] of Object.values(L.ROUTES)) {
    c.slice(1).forEach((q, i) => assert.ok(light(c[i]) - light(q) > 1, `${n}: elke stap donkerder`));
    for (const q of c) for (const p of ['#0B6BD3', '#DB1F26', '#0A0A0A', '#00808A']) assert.ok(Math.hypot(...rgb(q).map((x, i) => x - rgb(p)[i])) > 60, `${n} ${q} lijkt op piste ${p}`);
  }
  const s = await open(b, { native: idle(), hash: '#dag/' + id }), p = s.page; await ready(p); await p.waitForFunction(() => window.firnDay, null, { timeout: 90000 });
  const bar = () => p.evaluate(() => [...document.querySelectorAll('#speedkey .bar i')].map(e => e.getAttribute('style').slice(11).toUpperCase())), want = k => L.ROUTES[k].slice(1);
  assert.deepEqual(await bar(), want('lime')); await p.click('[data-act=routes]'); assert.equal(await p.locator('[data-act=route]').count(), 2); await p.click('[data-act=route][data-v=paars]');
  assert.deepEqual(await bar(), want('paars'), 'legenda meteen mee'); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--route').trim()), '#00808A', 'skiroutes niet meer paars');
  await p.click(`.playone[data-act=play][data-i="13"]`); await until(p, 'S.lay && S.playing');
  const used = await get(p, '(() => { const u = new Uint8Array(S.lay.data.buffer), m = new Set(); for (let k = 0; k < S.lay.n; k++) m.add(u[k * 16 + 12] < u[k * 16 + 14]); return [...m].join(); })()'); assert.equal(used, 'true', 'spoor is paars: overal meer blauw dan rood');
  await p.reload({ waitUntil: 'commit' }); await ready(p); assert.equal(await p.evaluate(() => document.documentElement.dataset.route), 'paars', 'onthouden na opnieuw openen');
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('tikdoelen, smal scherm en rekentijd per beeld', async () => {
  const s = await start(13), p = s.page, out = [];
  for (const w of [360, 394, 430]) {
    await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(300);
    out.push(...await p.evaluate(w => [...document.querySelectorAll('.tk button:not([hidden]), .tk-prof')].map(e => [e.id || e.dataset.act + (e.dataset.n || ''), e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.width < (w < 390 ? 42 : 47.5) || r.height < 48 || r.right > w || r.left < 0)).map(([n, r]) => `${w}: ${n} ${r.width.toFixed(0)}x${r.height.toFixed(0)}`), w));
  }
  assert.deepEqual(out, []);
  // alleen het rekenwerk van Firn zelf; het tekenen doet de grafische chip en is hier (zonder chip) niet te meten
  const ms = await p.evaluate(() => import('/js/terugkijk.js').then(x => { const S = x._t(); x._hold(); const l = []; for (let i = 0; i < 300; i++) { const a = performance.now(); x._frame(5 + i / 30); l.push(performance.now() - a); } l.sort((a, b) => a - b); return [l[150], l[285]]; }));
  console.log('rekentijd per beeld (ms), midden en 95 %:', ms.map(x => x.toFixed(2)).join(' / ')); assert.ok(ms[0] < 4);
  meet({ T_beeld: { naam: 'Terugkijken: rekentijd per beeld buiten de grafische chip (ms, midden en 95 %)', waarde: ms.map(x => +x.toFixed(2)), doel: '<= 4, en >= 50 fps op het toestel', gehaald: ms[0] <= 4, let_op: 'beelden per seconde alleen op de Xiaomi te meten' } });
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

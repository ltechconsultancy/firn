// Alles in te klappen en de schone kaart. Draaien: node --test tests/klap.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, NOW, NOON } from './lib/app.mjs';
import { ride } from './lib/rit.mjs';
let b, T;
before(async () => { b = await launch(); T = await tracks(); });
after(async () => b.close());
const cam = { cam: { center: [11.803, 47.168], zoom: 13.2, bearing: 0 } }, idle = () => ({ tracks: [...T.old], recording: null });
const PENKEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 };
const text = (p, s) => p.evaluate(s => document.querySelector(s)?.textContent || '', s);
const snow = p => p.waitForFunction(() => document.querySelector('.snw .sn-r') && document.querySelector('.sn-c:not([hidden])') && !/opgehaald/.test(document.querySelector('.sn-h').textContent), null, { timeout: 30000 });
const back = p => p.evaluate(() => window.onFirnBack());
const item = (p, k, n) => p.evaluate(([k, n]) => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D[k].find(f => f.properties.n === n).properties.id, true)), [k, n]);
const high = async (p, s) => (await p.locator(s).first().boundingBox())?.height || 0;
/** Echte veeg met een vinger, dus ook door touch-action heen. */
async function swipe(p, sel, dy) {
  const q = await p.locator(sel).first().boundingBox(), c = await p.context().newCDPSession(p), x = q.x + q.width * .4, y = q.y + q.height / 2;
  const ev = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await ev('touchStart', y); for (let i = 1; i <= 6; i++) { await ev('touchMove', y + dy * i / 6); await p.waitForTimeout(16); } await ev('touchEnd', 0);
  await p.waitForTimeout(450);
}
/** Knoppen op de kaart: groot genoeg voor handschoenen, en niet over elkaar of over de onderbalk. */
const layout = p => p.evaluate(() => {
  const see = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, bad = [];
  const l = [...document.querySelectorAll('#view button, #sheet button, #kaal button, #nav button')].filter(see).map(e => [e.getAttribute('aria-label') || e.textContent.trim().slice(0, 20) || e.className, e.getBoundingClientRect(), e]);
  for (const [n, r, e] of l) if ((r.height < 47.5 || r.width < 47.5) && !e.matches('.osm')) bad.push(`${n} ${Math.round(r.width)}x${Math.round(r.height)}`);
  const box = [...document.querySelectorAll('.side .btn, .top .btn, .snw, #sheet, #nav, .low > *, .scales .btn, .nv-top, .nv-low > *, .tk-panel')].filter(see);
  box.forEach((a, i) => box.slice(i + 1).forEach(c => { if (a.contains(c) || c.contains(a)) return; const q = a.getBoundingClientRect(), r = c.getBoundingClientRect(); if (Math.min(q.right, r.right) - Math.max(q.left, r.left) > 1 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 1) bad.push(`${a.className || a.id} over ${c.className || c.id}`); }));
  return bad;
});
/** Alles wat je op de schone kaart nog ziet. */
const seen = p => p.evaluate(() => [...document.querySelectorAll('#nav, .over, #sheet, .nv-top, .nv-low, .tk-panel, #kaal')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height; }).map(e => e.id || e.className.trim()));

test('sneeuwkaart: tik en veeg, smalle balk speelt af, stand blijft bewaard', async () => {
  const { page: p, errors } = await open(b, { native: idle(), now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { cam: { center: [11.86, 47.175], zoom: 10.9, bearing: 0 } } });
  await ready(p); await snow(p); const big = await high(p, '.snw'); assert.deepEqual(await layout(p), []);
  await p.click('.sn-h .grip'); const small = await high(p, '.snw');
  assert.ok(small < 125 && small < big * .5, `${small} van ${big}`); assert.deepEqual(await layout(p), []); assert.ok(await high(p, '.sn-h .grip') >= 48);
  assert.match(await text(p, '.sn-h'), /Tot vandaag 19:00.*Verse sneeuw/); assert.ok(await p.isVisible('.sn-r')); assert.match(await text(p, '.sn-s'), /GeoSphere Austria, CC BY 4.0.*OpenStreetMap/);
  await swipe(p, '.sn-h .grip', -90); assert.ok(await high(p, '.snw') > big * .9, 'omhoog vegen opent'); await swipe(p, '.sn-h .grip', 90); assert.ok(await high(p, '.snw') < 125, 'omlaag vegen sluit');
  const was = await text(p, '.sn-h'); await p.click('.sn-p'); await p.waitForFunction(w => document.querySelector('.sn-h').textContent !== w, was); await p.click('.sn-p');
  await p.reload(); await ready(p); await snow(p); assert.ok(await high(p, '.snw') < 125, 'onthouden'); assert.deepEqual(errors, []); await p.context().close();
});
test('schone kaart: alles weg, afspelen loopt door, knop en terugknop halen alles terug', async () => {
  const { page: p, errors } = await open(b, { native: idle(), now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { cam: { center: [11.86, 47.175], zoom: 10.9, bearing: 0 } } });
  await ready(p); await snow(p); await p.click('.sn-p'); await p.click('.side [data-kaal]');
  assert.deepEqual(await seen(p), ['kaal']); assert.match(await text(p, '#kaal'), /Verse sneeuw tot.*OpenStreetMap.*GeoSphere Austria/); assert.deepEqual(await layout(p), []);
  const t = await text(p, '#kaal .chip'); await p.waitForFunction(t => document.querySelector('#kaal .chip').textContent !== t, t);
  await p.touchscreen.tap(60, 300); await p.waitForSelector('.sn-pin');
  assert.equal(await back(p), true); assert.equal(await p.locator('#kaal').count(), 0); assert.ok(await p.isVisible('#nav') && await p.isVisible('.snw'), 'terugknop haalt eerst de knoppen terug');
  await p.click('.side [data-kaal]'); await p.click('#kaal button'); assert.ok(await p.isVisible('#nav'));
  await p.click('.side [data-kaal]'); await p.reload(); await ready(p); await snow(p); assert.ok(await p.isVisible('#nav'), 'na opnieuw openen staat hij uit');
  await p.click('.side [data-kaal]'); await p.evaluate(() => { location.hash = '#sneeuw'; }); await p.waitForSelector('.page'); assert.ok(await p.isVisible('#nav'), 'een ander scherm heeft altijd zijn knoppen');
  assert.deepEqual(errors, []); await p.context().close();
});
test('schone kaart tijdens een opname laat zien dat hij loopt', async () => {
  const { page: p } = await open(b, { native: { tracks: [T.today], recording: T.today.id }, ls: cam }); await ready(p);
  await p.click('.side [data-kaal]'); assert.match(await text(p, '#kaal'), /Opname.*OpenStreetMap/); await p.touchscreen.tap(200, 420); await p.waitForTimeout(300); assert.deepEqual(await seen(p), ['kaal'], 'een tik opent geen kaartje'); await p.context().close();
});
test('zijknoppen, legenda, kaartje en lagen', async () => {
  const { page: p, errors } = await open(b, { native: idle(), bars: 'knoppen', ls: { ...cam, lagen: { steep: true, tracks: true } } }); await ready(p); await p.waitForSelector('.scales .sc');
  assert.deepEqual(await layout(p), []); await p.click('[data-klap=zijknoppen]'); assert.equal(await p.locator('.side .btn').count(), 1); await p.click('.scales [data-klap]'); assert.equal(await p.locator('.sc').count(), 0); assert.match(await text(p, '.scales'), /Legenda/); assert.deepEqual(await layout(p), []);
  await item(p, 'lifts', '6er Knorren'); const big = await high(p, '#sheet'); assert.deepEqual(await layout(p), []); await swipe(p, '#sheet .grip', 90); assert.ok(await high(p, '#sheet') < 90 && big > 180); assert.match(await text(p, '#sheet .alsdicht'), /Open|status/i); assert.deepEqual(await layout(p), []);
  await item(p, 'lifts', '4er Nordhang'); assert.ok(await high(p, '#sheet') < 90, 'volgende kaartje ook klein'); await p.click('#sheet .grip'); assert.ok(await p.isVisible('#sheet [data-do=here]')); assert.match(await text(p, '#sheet .when'), /^Nagekeken 10:2\dLiftRadar, stand 09:4\d$/); await p.click('#sheet .x');
  await p.reload(); await ready(p); assert.equal(await p.locator('.side .btn').count(), 1, 'onthouden'); await p.click('[data-klap=zijknoppen]');
  await p.click('[data-act=layers]'); await p.click('#sheet .grip'); assert.equal(await p.isVisible('.lagen'), false); await p.click('#sheet .x'); await p.click('[data-act=layers]'); assert.ok(await p.isVisible('.lagen'), 'lagen gaan altijd open'); assert.deepEqual(errors, []); await p.context().close();
});
test('navigatie: smalle balken, en een afslag komt op de schone kaart vanzelf terug', async () => {
  const { page: p, errors } = await open(b, { native: { tracks: [], recording: null }, geo: PENKEN, bars: 'knoppen' }); await ready(p); await p.waitForFunction(() => /stand 09/.test(document.querySelector('.low').textContent));
  await item(p, 'lifts', 'Eggalmbahn'); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); assert.deepEqual(await layout(p), []);
  await p.click('.nv-plan .grip'); assert.ok(await high(p, '.nv-plan') < 90); assert.match(await text(p, '.nv-plan'), /Eggalmbahn.*(min|u)/); await p.click('.nv-plan .grip'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const r = await p.evaluate("import('/js/nav.js').then(n => n._s.r)"), F = ride(r, NOW, { noise: 2 }), at = async far => { // tot vlak voor, of ruim voor de eerste afslag
    const i = r.steps.findIndex((s, i) => i && s.type === 'run' && r.steps[i - 1].type === 'run' && r.steps[i - 1].m > 500 && /links|rechts/.test(s.turn)), j = F.findIndex(f => f.step === r.steps[i].i); assert.ok(j > 0); let d = 0, k = j; while (k > 0 && d < far) { k--; d += F[k].speed; } return F.slice(0, k + 1); };
  const feed = l => p.evaluate(async l => { const n = await import('/js/nav.js'); for (const f of l) window.onFirnFix(f); n._s.seen = Date.now(); n._s.free = false; n.draw(); return n._s.t?.toNext; }, l);
  const far = await at(400), near = await at(110); let m = await feed(far); assert.ok(m > 200, String(m)); assert.deepEqual(await layout(p), []);
  const big = await high(p, '.nv-top'); await swipe(p, '.nv-main', -80); assert.ok(await high(p, '.nv-top.mini') < 100 && big > 200); await swipe(p, '.nv-left', 80); assert.equal(await p.locator('.nv-bar').count(), 0); assert.ok(await high(p, '.nv-low .nv-bot') < 64); assert.deepEqual(await layout(p), []); assert.match(await text(p, '.nv-low'), /OpenStreetMap/);
  await p.click('.nv-left'); await p.click('.nv-bar [data-kaal]'); await feed(far); assert.deepEqual(await seen(p), ['kaal'], 'ver van de afslag is de kaart leeg'); assert.match(await text(p, '#kaal'), /Opname/);
  m = await feed(near.slice(far.length)); assert.ok(m < 200, String(m)); assert.ok((await seen(p)).some(x => /nv-top mini\s+nu/.test(x)), 'smalle balk is er weer'); assert.equal(await p.isVisible('.nv-low'), false);
  assert.equal(await back(p), true); assert.ok(await p.isVisible('.nv-low')); assert.equal(await p.isVisible('#modal'), false, 'terugknop vraagt niet meteen om te stoppen');
  await p.click('.nv-bar [data-kaal]'); await feed(F.slice(near.length)); assert.match(await text(p, '.nv-top'), /Je bent er/); assert.equal(await p.locator('#kaal').count(), 0, 'aangekomen: knoppen terug'); assert.deepEqual(errors, []); await p.context().close();
});
test('terugkijken: smal met afspelen en snelheid, schone kaart speelt door', async () => {
  const id = T.old[0].id, get = (p, f) => p.evaluate(`import('/js/terugkijk.js').then(x => { const S = x._t(); return ${f}; })`);
  const { page: p, errors } = await open(b, { native: idle(), bars: 'knoppen', hash: `#terug/${id}/13` }); await ready(p); while (!await get(p, 'S?.playing')) await p.waitForTimeout(200);
  const big = await high(p, '.tk-panel'), pad = await get(p, 'S.pad.pb'); await swipe(p, '.tk-hud', 80); assert.ok(await high(p, '.tk-panel') < 90 && big > 170); assert.ok(await get(p, 'S.pad.pb') < pad - 80, 'de film krijgt de ruimte'); assert.ok(await get(p, 'S.playing'));
  await p.waitForFunction(() => +document.querySelector('#tk-v').textContent > 0); assert.match(await text(p, '.tk-klein'), /km\/u/); assert.deepEqual(await layout(p), []); assert.match(await text(p, '.tk-panel'), /OpenStreetMap/);
  await p.click('#tk-play'); assert.equal(await get(p, 'S.playing'), false); await p.click('#tk-play'); await p.click('.side [data-kaal]'); assert.deepEqual(await seen(p), ['kaal']); const f = await get(p, 'S.f'); await p.waitForTimeout(900); assert.ok(await get(p, 'S.f') > f);
  assert.equal(await back(p), true); assert.match(p.url(), /#terug/); await p.click('.tk-klein .grip'); assert.ok(await p.isVisible('#tk-prof'));
  await p.evaluate(() => import('/js/terugkijk.js').then(x => { const S = x._t(); S.f = S.R.dur - .1; })); await p.waitForSelector('.tk-panel.end', { timeout: 30000 }); await p.click('.tk-panel .grip'); assert.ok(await high(p, '.tk-panel') < 72); assert.deepEqual(await layout(p), []); assert.deepEqual(errors, []); await p.context().close();
});
test('lange stukken op Dag, Opnemen, Toestelcheck en Legenda klappen in en blijven zo', async () => {
  const { page: p, errors } = await open(b, { native: idle(), hash: '#dag/' + T.old[0].id }); await ready(p);
  for (const [hash, sel, key] of [['#dag/' + T.old[0].id, '#prof', 'dag-hoogte'], ['#opnemen', '.kin', 'op-camera'], ['#toestel', '.check', 'check-opname'], ['#info', '.leg', 'leg-kaart']]) {
    await p.evaluate(h => { location.hash = h; }, hash); const z = `[data-zone=${key}]`; await p.waitForSelector(`${z} ${sel}`, { timeout: 60000 }); assert.ok(await high(p, `${z} .fold`) >= 48);
    await p.click(`${z} .fold`); assert.equal(await p.isVisible(`${z} .kin`), false); await p.waitForTimeout(1200); assert.equal(await p.isVisible(`${z} .kin`), false, `${key} blijft dicht als het scherm ververst`);
    await p.evaluate(() => { location.hash = '#dagen'; }); await p.waitForSelector('.page h1'); await p.waitForTimeout(150); await p.evaluate(h => { location.hash = h; }, hash); await p.waitForSelector(z, { timeout: 60000 }); assert.equal(await p.isVisible(`${z} .kin`), false, `${key} onthouden`); await p.click(`${z} .fold`); assert.ok(await p.isVisible(`${z} .kin`));
  }
  assert.deepEqual(errors, []); await p.context().close();
});
test('Kaartlagen boven de sneeuwkaart: die wordt een smalle balk en komt terug zoals hij stond', async () => {
  const { page: p, errors } = await open(b, { native: idle(), now: NOON, bars: 'knoppen', hash: '#kaart/sneeuw', ls: { cam: { center: [11.86, 47.175], zoom: 10.9, bearing: 0 } } }); await ready(p); await snow(p);
  const rand = () => p.evaluate(() => { const g = s => document.querySelector(s)?.getBoundingClientRect(), a = g('#sheet'), c = g('.snw'), n = g('#nav'); return [c.top - a.bottom, n.top - c.bottom, a.height]; });
  for (const tab of ['nwp', 'now', 'sg']) {
    await p.click(`[data-sn=tab][data-k=${tab}]`); await snow(p); const big = await high(p, '.snw'), wat = await p.evaluate(() => document.querySelector('.sn-p').parentNode.querySelector('input').value);
    await p.click('[data-act=layers]'); await p.waitForSelector('.lagen'); await p.waitForTimeout(400); assert.ok(await p.isVisible('.snw.mini')); assert.ok(await high(p, '.snw') < 150); assert.deepEqual(await layout(p), [], tab);
    const [t, o, h] = await rand(); assert.ok(t >= 4 && o >= 0 && h > 250, `${tab} ${[t, o, h]}`);
    await p.locator('[data-act=base][data-v=nacht]').click(); await p.waitForTimeout(900); assert.ok(await p.isVisible('.lagen') && await p.isVisible('.snw.mini'), 'blijft zo als je iets kiest'); await p.locator('[data-act=base][data-v=auto]').click(); await p.waitForTimeout(900);
    await p.click('#sheet .x'); await p.waitForTimeout(400); assert.ok(Math.abs(await high(p, '.snw') - big) < 3, 'weer groot'); assert.equal(await p.evaluate(() => document.querySelector('.snw input').value), wat); assert.deepEqual(await layout(p), []);
  }
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('klap') || '{}').sneeuw), undefined, 'jouw keuze is niet veranderd');
  await p.click('.sn-h .grip'); await p.click('[data-act=layers]'); await p.click('#sheet .x'); await p.waitForTimeout(300); assert.ok(await p.isVisible('.snw.mini'), 'was hij smal, dan blijft hij smal');
  await p.click('[data-act=layers]'); await p.click('.sn-h .grip'); await p.waitForTimeout(300); assert.equal(await p.isVisible('#sheet'), false); assert.equal(await p.locator('.snw.mini').count(), 0, 'tik op de balk: terug naar de sneeuwkaart');
  await p.click('[data-act=layers]'); assert.equal(await back(p), true); assert.ok(await p.isVisible('.snw') && !await p.isVisible('#sheet'), 'terugknop sluit alleen de lagen');
  await p.click('[data-act=layers]'); await p.click('[data-act=flip][data-v=steep]'); await p.waitForFunction(() => /één kleurvlak/.test(document.querySelector('#toast').textContent)); await p.waitForTimeout(600); assert.equal(await p.locator('.snw').count(), 0); assert.ok(await p.isVisible('.lagen')); assert.deepEqual(errors, []); await p.context().close();
});

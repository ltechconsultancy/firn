// Kompasknop op de kaart. Draaien: node --test tests/noord.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, shot } from './lib/app.mjs';
test('noordknop verschijnt na draaien, zet de kaart recht en laat midden, zoom en 3D staan', async () => {
  const b = await launch();
  try {
    const { page: p } = await open(b, { ls: { cam: { center: [11.803, 47.168], zoom: 13.2, bearing: 0 } } }); await ready(p);
    const m = f => p.evaluate(`import('/js/app.js').then(x => { const m = x._map(); return (${f})(m); })`);
    const get = () => m('m => [m.getBearing(), m.getCenter().lng, m.getCenter().lat, m.getZoom(), m.getPitch()]');
    assert.equal(await p.isVisible('.north'), false, 'recht: geen knop');
    await m('m => { m.jumpTo({ bearing: 75, pitch: 45 }); return 1; }');
    await p.waitForSelector('.north:not([hidden])'); const a = await get();
    assert.match(await p.getAttribute('.north svg', 'style'), /rotate\(-75deg\)/);
    const box = await p.locator('.north').boundingBox(); assert.ok(box.width >= 48 && box.height >= 48);
    await p.waitForTimeout(2500); await shot(p, process.env.UIT || '/tmp/noord.png');
    await p.click('.north'); await p.waitForSelector('.north', { state: 'hidden', timeout: 30000 }); await p.waitForTimeout(800);
    const c = await get();
    assert.ok(Math.abs(c[0]) < .01); for (const k of [1, 2]) assert.ok(Math.abs(c[k] - a[k]) < 1e-4); assert.ok(Math.abs(c[3] - a[3]) < .01 && Math.abs(c[4] - a[4]) < .5);
  } finally { await b.close(); }
});
test('2D/3D: één schakelaar die laat zien wat aan staat, ook als je de kaart zelf kantelt', async () => {
  const b = await launch();
  try {
    const { page: p, errors } = await open(b, { bars: 'knoppen', ls: { cam: { center: [11.803, 47.168], zoom: 13.2, bearing: 0 } } }); await ready(p);
    const m = f => p.evaluate(`import('/js/app.js').then(x => { const m = x._map(); return (${f})(m); })`), sw = p.locator('.tweed');
    const stand = async () => [await sw.getAttribute('aria-pressed'), await p.evaluate(() => [...document.querySelectorAll('.tweed span')].map(e => getComputedStyle(e).backgroundColor === 'rgb(202, 252, 3)' ? e.textContent.toUpperCase() : e.textContent.toLowerCase()).join())].join(' ');
    const rust = async (ok = () => true) => { for (let i = 0; i < 150; i++) { const x = await m('m => [m.isMoving(), m.getPitch(), !!m.getTerrain()]'); if (!x[0] && ok(x)) return; await p.waitForTimeout(100); } assert.fail('kaart komt niet tot rust'); };
    const wacht = on => rust(x => x[1] > 40 === on && x[2] === on);
    assert.equal(await sw.count(), 1); assert.match(await sw.textContent(), /2D.*3D/); assert.equal(await stand(), 'false 2D,3d');
    const q = await sw.boundingBox(); assert.ok(q.height >= 48 && q.width >= 96 && q.x + q.width <= 394, JSON.stringify(q));
    await p.touchscreen.tap(q.x + 20, q.y + 25); await wacht(true); assert.equal(await stand(), 'true 2d,3D', 'tikken op 2D wisselt ook');
    await p.touchscreen.tap(q.x + 85, q.y + 25); await wacht(false); assert.equal(await stand(), 'false 2D,3d');
    // twee vingers omhoog: schuin
    const c = await p.context().newCDPSession(p), ev = (type, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 110, y, id: 1 }, { x: 210, y, id: 2 }] });
    const veeg = async (a, z) => { await ev('touchStart', a); for (let i = 1; i <= 12; i++) { await ev('touchMove', a + (z - a) * i / 12); await p.waitForTimeout(25); } await ev('touchEnd'); await p.waitForTimeout(300); await rust(); await p.waitForTimeout(100); };
    await veeg(560, 380); assert.ok(await m('m => m.getPitch()') > 30); assert.equal(await stand(), 'true 2d,3D', 'schakelaar volgt je vingers'); assert.equal(await m('m => !!m.getTerrain()'), true);
    await veeg(330, 640); assert.ok(await m('m => m.getPitch()') < 12); assert.equal(await stand(), 'false 2D,3d'); assert.equal(await m('m => !!m.getTerrain()'), false);
    await sw.dblclick(); await wacht(false); assert.equal(await stand(), 'false 2D,3d', 'twee keer snel tikken is terug');
    assert.deepEqual(errors, []);
  } finally { await b.close(); }
});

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

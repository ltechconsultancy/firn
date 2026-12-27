// Weer op de berg, in het midden en in het dal: plekken, keuze, oude opslag en de kaart. Draaien: node --test tests/weer.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env, json } from './lib/env.mjs';
import { launch, open, ready, NOON } from './lib/app.mjs';
import { WEER, SOURCES, pickMeteo } from '../web/js/live.js';

const FULL = json('tests/live/middag/meteo.json');
/** Zoals een vorige versie het bewaarde: één punt per gebied, op een andere hoogte. */
const OUD = Object.fromEntries(Object.entries(pickMeteo(FULL.slice(0, 5).map(x => ({ ...x, elevation: x.elevation === 3233 ? 2660 : 2000 })))).map(([a, w]) => [a, { ...w, days: w.days.map(d => d.slice(0, 6)) }]));

test('weerplekken: echte liftstations, hoogte uit de kaartdata en nagerekend met het hoogtemodel, in één aanvraag', async () => {
  const { dem, lifts } = await env(), u = new URL(SOURCES.meteo.url).searchParams; let n = 0;
  for (const [a, l] of Object.entries(WEER)) {
    for (const [k, [lat, lon, e, naam, st]] of Object.entries(l)) {
      const [, soort, lift] = /^(Berg|Dal)station (.+)$/.exec(st), c = lifts.find(f => f.properties.a === a && f.properties.n === lift).geometry.coordinates, z = [c[0], c[c.length - 1]].sort((x, y) => x[2] - y[2])[soort === 'Berg' ? 1 : 0];
      assert.deepEqual([lat, lon, e], [z[1], z[0], z[2]], `${naam} ligt op ${st}`); assert.ok(Math.abs(dem.at(lon, lat) - e) < 3, `${naam}: hoogtemodel zegt ${dem.at(lon, lat)}`); n++;
    }
    assert.ok(l.berg[2] - l.midden[2] > 400 && l.midden[2] - l.dal[2] > 400, a + ': midden is echt iets anders');
  }
  for (const k of ['latitude', 'longitude', 'elevation']) assert.equal(u.get(k).split(',').length, n);
  const o = pickMeteo(FULL); assert.deepEqual([o.hintertux.elev, o.hintertux.midden.elev, o.hintertux.dal.elev, o.spieljoch.dal.elev], [3233, 2600, 1501, 638]); assert.ok(o.hintertux.dal.days[0][6] > 20, 'regen in het dal telt mee');
  assert.equal(OUD.arena.dal, undefined);
});

let b;
before(async () => { b = await launch(); });
after(() => b?.close());
const map = (p, f) => p.evaluate(`import('/js/app.js').then(x => { const m = x._map(); return (${f}); })`), text = (p, s) => p.evaluate(s => document.querySelector(s)?.innerText.replace(/\s+/g, ' ') || '', s);
const block = p => p.evaluate(() => { const s = k => document.querySelector(`[data-k="hintertux/${k}"]`).closest('.sub'); return { weer: s('weer').innerText.replace(/\s+/g, ' '), uur: [...s('uur').querySelectorAll('.hrs .big td')].slice(0, 6).map(x => x.textContent).join(), plek: s('uur').querySelector('.wplek')?.innerText || '' }; });
const small = p => p.evaluate(() => [...document.querySelectorAll('.page button, #sheet button, .weerpin button')].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.height < 44 || r.width < 44 || r.right > innerWidth + 1 || r.left < 0)).map(([e]) => e.textContent.slice(0, 30)));

test('Sneeuw: de keuze wisselt cijfers, dagen en uren en blijft bewaard; oude opslag toont alleen de berg', async () => {
  const s = await open(b, { now: NOON, hash: '#sneeuw', native: { tracks: [], recording: null }, ls: { snowopen: { 'hintertux/uur': true } } }), p = s.page; await p.setViewportSize({ width: 360, height: 740 }); await ready(p); await p.waitForSelector('.wkeus');
  const berg = await block(p); assert.match(berg.weer, /Gefrorene Wand, 3\.233 m Bergstation Gletscherbus 3 −9° Sneeuw/); assert.match(berg.weer, /weermodel, geen meting/);
  await p.click('[data-act=weerplek][data-v=dal]'); const dal = await block(p); assert.match(dal.weer, /Hintertux, 1\.501 m Dalstation Gletscherbus 1 2° Regen/); assert.match(dal.weer, /24 mm regen/); assert.match(dal.plek, /1\.501 m/); assert.notEqual(dal.uur, berg.uur); assert.deepEqual(await small(p), []);
  await p.reload(); await ready(p); await p.waitForSelector('.wkeus'); assert.equal((await block(p)).uur, dal.uur, 'keuze onthouden'); await p.click('[data-k="hintertux/weer"]'); assert.match(await text(p, '[data-k="hintertux/weer"]'), /berg −9°, dal 2°/);
  assert.equal(s.seen.filter(u => u.includes('wind_speed_10m')).length, 1, 'alle plekken in één keer, en niet nog eens binnen het uur'); assert.ok(!s.seen.some(u => /47\.1656|11\.8145/.test(u)), 'nooit je eigen plek'); assert.deepEqual(s.errors, []); await s.ctx.close();
  // bewaard door een vorige versie, geen internet
  const q = await open(b, { now: NOON, live: false, hash: '#sneeuw', native: { tracks: [], recording: null }, ls: { weerplek: 'dal', 'live:meteo': { at: NOON - 20 * 60e3, data: OUD }, lagen: { weer: true }, snowopen: { 'hintertux/uur': true } } }), o = q.page; await ready(o); await o.waitForSelector('.wx');
  const oud = await block(o); assert.match(oud.weer, /Op 2\.660 m −9° Sneeuw/); assert.doesNotMatch(oud.weer, /Gefrorene|dal/i); assert.ok(oud.uur); assert.equal(await o.locator('.wkeus').count(), 0); assert.equal(await o.locator('.wkaart').count(), 0, 'dat punt kennen we niet meer');
  await o.evaluate(() => { location.hash = '#kaart'; }); await o.waitForSelector('.scales'); assert.match(await text(o, '.scales'), /Weer: nog niet binnen/); assert.match(await o.evaluate(() => import('/js/melding.js').then(m => m.areaLine('hintertux'))), /\t-[89]\t\d+$/, 'de melding houdt de berg'); assert.deepEqual(q.errors, []); await q.ctx.close();
});

test('kaart: merkteken vanaf Sneeuw, weg te tikken; laag Weer aan en uit, tik geeft een kaartje', async () => {
  const s = await open(b, { now: NOON, hash: '#sneeuw', native: { tracks: [], recording: null } }), p = s.page; await ready(p); await p.waitForSelector('.wkaart'); await p.click('.wkaart');
  await p.waitForSelector('.weerpin'); assert.match(await text(p, '.weerpin'), /−9° Gefrorene Wand 3\.233 m/); assert.deepEqual(await small(p), []);
  const vrij = await p.evaluate(() => { const a = document.querySelector('.weerpin').getBoundingClientRect(); return [...document.querySelectorAll('.side > *, .top > *, .low > *, #nav')].every(e => { const r = e.getBoundingClientRect(); return !r.width || r.left >= a.right || r.right <= a.left || r.top >= a.bottom || r.bottom <= a.top; }); }); assert.ok(vrij, 'niet onder de knoppen');
  await p.click('.weerpin .wp-g'); assert.match(await text(p, '#sheet'), /Gefrorene Wand Hintertux berg, 3\.233 m .*−9° Sneeuw.*geen meting/i); await p.click('#sheet .x'); await p.click('.weerpin .wp-x'); assert.equal(await p.locator('.weerpin').count(), 0); assert.equal(await p.evaluate(() => location.hash), '#kaart');
  assert.equal(await map(p, '!!m.getLayer("weer")'), false, 'standaard uit'); await p.click('[data-act=layers]'); await p.click('[data-act=flip][data-v=weer]'); await p.waitForFunction("import('/js/app.js').then(x => !!x._map().getLayer('weer') && x._map().queryRenderedFeatures({ layers: ['weer'] }).length > 0)"); await p.click('#sheet .x'); assert.match(await text(p, '.scales'), /Weer Verwachting voor 12:30, geen meting/);
  await map(p, 'm.jumpTo({ center: [11.86064, 47.16342], zoom: 13 })'); await p.waitForFunction("import('/js/app.js').then(x => x._map().queryRenderedFeatures({ layers: ['weer'] }).some(f => f.properties.a === 'mayrhofen' && f.properties.p === 'dal'))");
  const at = await map(p, '(q => [q.x, q.y])(m.project([11.86064, 47.16342]))'); await p.touchscreen.tap(...at); await p.waitForFunction(() => /Mayrhofen/.test(document.querySelector('#sheet:not([hidden])')?.innerText)); assert.match(await text(p, '#sheet'), /Mayrhofen dal, 646 m .*4° Regen/); assert.deepEqual(await small(p), []);
  await p.click('#sheet .x'); await p.click('[data-act=layers]'); await p.click('[data-act=flip][data-v=weer]'); await p.waitForFunction("import('/js/app.js').then(x => x._map().getLayer('run') && !x._map().getLayer('weer'))");
  assert.equal(s.seen.filter(u => u.includes('wind_speed_10m')).length, 1); assert.deepEqual(s.errors, []); await s.ctx.close();
});

// Ziet de gebruiker wat er echt gebeurt? 's Avonds verversen, half of geen antwoord, geen of slechte gps, een opname van niets. Draaien: node --test tests/eerlijk.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, ready, NOW } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
let b;
const { PAGES } = await import('../web/js/bronnen.js'); // leeg in de openbare versie
before(async () => { b = await launch(); });
after(() => b?.close());
const T = s => Date.parse(s), AVOND = T('2026-12-25T21:15:00+01:00'), cam = { cam: { center: [11.803, 47.168], zoom: 13.2, bearing: 0 } }, PENKEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 };
/** LiftRadar zoals hij 's avonds is: laatste stand van 13:40. */
const mid = u => { const m = /json\/at\/(.+?)(\.details)?\.json$/.exec(u); if (!m) return null; const j = JSON.parse(fs.readFileSync(path.join(ROOT, `tests/live/${m[2] ? 'lrd' : 'lr'}_${m[1]}.json`))); j.fetched_at = '2026-12-25T13:40:00+01:00'; return JSON.stringify(j); };
const start = async (o = {}) => { const s = await open(b, { native: { tracks: [], recording: null }, bars: 'knoppen', ls: cam, net: mid, ...o }); await ready(s.page); return s; };
const F = '[data-act=fresh]', chip = p => p.evaluate(() => document.querySelector('[data-act=fresh]').innerText.replace(/\s+/g, ' ').trim());
const until = (p, re, sel = F) => p.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s)?.innerText || '').replace(/\s+/g, ' ')), [sel, re.source], { timeout: 20000 });
const tik = async (p, sel = F) => { await p.click(sel); assert.equal(await p.getAttribute(sel, 'aria-busy'), 'true', 'je ziet dat je tik aankwam'); await p.waitForFunction(s => document.querySelector(s).getAttribute('aria-busy') === 'false', sel, { timeout: 20000 }); };
const item = (p, k, n) => p.evaluate(([k, n]) => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D[k].find(f => f.properties.n === n).properties.id, true)), [k, n]);
const go = (p, h) => p.evaluate(h => { location.hash = h; }, h);

test('melding 25-12: \'s avonds verversen laat zien dat er nu gekeken is, en dat blijft staan', async () => {
  const { page: p, errors, seen } = await start({ now: AVOND }); await until(p, /^Liften dicht Nagekeken 21:1[56], stand 13:40 Open morgen vanaf 07:30$/);
  assert.equal(await p.locator('.low .warn').count(), 0, 'dichte liften in de avond zijn geen waarschuwing'); assert.ok((await p.locator(F).boundingBox()).height >= 48);
  const n = seen.filter(u => u.includes('liftradar')).length; await tik(p); assert.match(await chip(p), /Net al nagekeken, weer vanaf 22:1[56]\./); assert.equal(seen.filter(u => u.includes('liftradar')).length, n, 'LiftRadar hooguit één keer per uur');
  await p.evaluate(() => window.__shift(3601e3)); await tik(p); assert.match(await chip(p), /^Liften dicht Nagekeken 22:1[56], stand 13:40 Open morgen/);
  await p.waitForTimeout(7000); assert.match(await chip(p), /Nagekeken 22:1[56], stand 13:40/, 'staat er na 7 seconden nog');
  await item(p, 'lifts', '6er Knorren'); const s = (await p.innerText('#sheet')).replace(/\s+/g, ' '); assert.match(s, /WAS OPEN/i); assert.match(s, /Nagekeken 22:1[56] ?LiftRadar, stand 13:40 Liften nu dicht, morgen vanaf 07:30\./);
  await go(p, 'sneeuw'); await until(p, /Liften nagekeken 22:1[56]/, '.head .knop'); const t = (await p.innerText('.card.area')).replace(/\s+/g, ' ');
  assert.match(t, /De liften zijn nu dicht, morgen vanaf 07:30\. Nagekeken 22:1[56] ?LiftRadar, stand 13:40/); assert.doesNotMatch(t.slice(0, t.indexOf('Lawinegevaar')), /verouderd/); assert.match(t, /Dit bericht geldt niet meer\. Er is nog geen nieuw bericht\./);
  await tik(p, '.head .knop'); await until(p, Object.keys(PAGES).length ? /Niet gelukt: Hochzillertal en Zillertal Arena\. De rest kan weer vanaf 23:1[56]\./ : /Net al nagekeken, weer vanaf 23:1[56]\./, '.head .knop'); // de eigen pagina's worden met de knop ook 's avonds gevraagd, en zijn er in deze test niet
  await go(p, 'toestel'); await p.waitForSelector('[data-row=Liftstatus][data-st=ok]'); assert.match(await p.innerText('[data-row=Liftstatus]'), /nagekeken 22:1[56], stand 13:40[\s\S]*Liften dicht/);
  assert.deepEqual(errors, []); await p.context().close();
});
test('geen antwoord, een half antwoord en geen internet staan er als zodanig, en blijven staan', async () => {
  let stuk = /liftradar/; const net = u => (stuk.test(u) ? 500 : null), { page: p, ctx, errors } = await start({ net });
  await until(p, /Nog geen liftstatus Tik om op te halen/); await p.evaluate(() => window.__shift(61e3)); await tik(p); await until(p, /Ophalen lukte niet om 10:2\d/); await p.waitForTimeout(6500); assert.match(await chip(p), /Ophalen lukte niet om 10:2\d/);
  stuk = /mayrhofen/; await p.evaluate(() => { window.__shift(61e3); return import('/js/app.js').then(x => x._map().jumpTo({ center: [11.86, 47.2], zoom: 9.8 })); }); await tik(p); await until(p, /^Nagekeken 10:2\d Liften, stand 09:4\d\. Niet binnen: Mayrhofen/); assert.match(await chip(p), /Niet gelukt: Mayrhofen\./);
  await ctx.setOffline(true); await until(p, /Geen internet\. Liften, stand/); await tik(p); await until(p, /Er is niets opgehaald\./);
  assert.deepEqual(errors.filter(e => !/500/.test(e)), []); await ctx.close();
});
test('traag internet: de knop blijft niet draaien', { timeout: 90000 }, async () => {
  const { page: p } = await start({ net: () => 'hang' }); await until(p, /Ophalen Even geduld/); await p.click(F); const t = Date.now();
  await until(p, /Het internet is te traag, niet gelukt om 10:2\d/); assert.ok(Date.now() - t < 19000); await p.context().close();
});
test('route: \'s avonds voor morgen, en thuis buiten het Zillertal', async () => {
  const s = await start({ now: AVOND, geo: PENKEN }), p = s.page; await until(p, /Liften dicht/); await item(p, 'lifts', 'Eggalmbahn'); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 });
  const t = await p.innerText('.nv-plan'); assert.match(t, /De liften zijn nu dicht\. Weer open morgen vanaf 07:30/); assert.match(t, /onderweg/); assert.doesNotMatch(t, /aankomst|uiterlijk|Geen liftstatus/); assert.deepEqual(s.errors, []); await s.ctx.close();
  const h = await start({ geo: { latitude: 51.28, longitude: 6.05, accuracy: 10 } }), q = h.page;
  for (const k of ['hut', 'dal']) { await q.evaluate(() => { document.querySelector('#toast').hidden = true; }); if (!await q.isVisible('.nv-quick')) await q.click('[data-act=nav]'); await q.click(`[data-do=${k}]`); await q.waitForFunction(() => !document.querySelector('#toast').hidden); assert.match(await q.textContent('#toast'), /niet bij een piste of lift/); }
  await h.ctx.close();
});
test('onnauwkeurige plek is te zien op de kaart en bij de route', async () => {
  const { page: p, errors } = await start({ geo: { ...PENKEN, accuracy: 3000 } }); await p.click('[data-act=loc]'); await p.waitForSelector('.me.vaag'); assert.match(await p.textContent('#toast'), /3,0 km verderop/);
  await item(p, 'lifts', '6er Knorren'); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); assert.match(await p.innerText('.nv-body'), /Je plek klopt nog niet precies/);
  await p.context().setGeolocation(PENKEN); await p.click('.nv-plan .x'); await p.click('[data-act=loc]'); await p.waitForSelector('.me:not(.vaag)'); assert.deepEqual(errors, []); await p.context().close();
});
test('opname zonder gps en opname van niets', async () => {
  const id = String(NOW - 600e3), s = await start({ native: { tracks: [{ id, csv: '' }], recording: id } }), p = s.page;
  await p.click('.side [data-kaal]'); await until(p, /Opname, geen gps/, '#kaal'); await p.click('#kaal button'); await go(p, 'opnemen'); await until(p, /Nog geen plek gevonden\. Ga naar buiten/, '#l-now');
  await p.click('[data-act=ask]'); await p.click('[data-act=stop]'); await until(p, /De opname stopte voordat de gps je plek goed wist/i, '#body'); await s.ctx.close();
  const rows = n => [...Array(n)].map((_, i) => `${NOW - 36e5 + i * 1000},47.1705,11.8006,1800,,0.2,5,`).join('\n') + '\n', k = await start({ native: { tracks: [{ id: String(NOW - 36e5), csv: rows(6) }], recording: null }, hash: '#dagen' }), q = k.page;
  await until(q, /Geen lift of afdaling in deze opname/, '.hit'); assert.doesNotMatch(await q.innerText('.hit'), /0 km|afdalingen/); await q.click('.hit'); await until(q, /duurt maar 5 s/, '#body'); assert.equal(await q.locator('[data-act=play], [data-act=deel]').count(), 0); assert.deepEqual([...s.errors, ...k.errors], []); await k.ctx.close();
  // thuis in Nederland geprobeerd
  const nl = await start({ native: { tracks: [{ id: String(NOW - 36e5), csv: [...Array(400)].map((_, i) => `${NOW - 36e5 + i * 1000},51.28,${(6.05 + i * 2e-5).toFixed(5)},60,,1.4,5,`).join('\n') + '\n' }], recording: null }, hash: '#dag/' + (NOW - 36e5) }); await until(nl.page, /BUITEN HET ZILLERTAL/, '#body'); assert.match(await nl.page.innerText('#body'), /400 metingen/); await nl.page.click('[data-act=insta]'); assert.match(await nl.page.innerText('#modal'), /Hele dag/); await nl.ctx.close();
});
test('sluitingstijd gaat voorbij terwijl de app open staat', async () => {
  const { page: p, errors } = await start({ now: T('2026-12-25T16:58:00+01:00') }); await until(p, /^Nagekeken 16:5\d/);
  const open = () => p.evaluate(() => import('/js/data.js').then(d => d.D.lifts.filter(f => f.properties.a === 'mayrhofen' && f.properties.st === 'open').length)); assert.ok(await open() > 20);
  await p.evaluate(() => window.__shift(5 * 60e3)); await p.waitForFunction(() => /^Liften dicht/.test(document.querySelector('[data-act=fresh]').innerText), null, { timeout: 70000 }); assert.equal(await open(), 0, 'de kaart toont niets meer als open'); assert.deepEqual(errors, []); await p.context().close();
});

// Richting bij de stip: rekenen en schermen. Draaien: node --test tests/richting.test.mjs
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, DEVICE, NOW } from './lib/app.mjs';
import { Richting, norm, diff, tilt, fromEvent } from '../web/js/richting.js';

const near = (a, b, m = 1) => assert.ok(a != null && Math.abs(diff(a, b)) <= m, `${a} hoort ${b} te zijn`);
/** Eén gps-meting per seconde, v m/s richting dir. */
const drive = (R, t0, n, v, dir, extra = {}) => { let t = t0; for (let i = 0; i < n; i++, t += 1000) R.gps({ t, lat: 47.17, lon: 11.8, speed: v, acc: 5, dir, ...extra }, t); return t - 1000; };

// ---------- rekenen ----------
test('hoeken rond het noorden', () => {
  assert.equal(norm(370), 10); assert.equal(norm(-5), 355); assert.equal(norm(720), 0);
  assert.equal(diff(10, 350), 20); assert.equal(diff(350, 10), -20); assert.equal(Math.abs(diff(180, 0)), 180);
  const R = new Richting(); let t = 0;
  for (const h of [358, 2, 358, 2, 358, 2]) R.compass(h, 10, t += 66);
  near(R.at(t).h, 0, 3); // niet 180, het gemiddelde van de getallen
  const G = new Richting(); let a = drive(G, 0, 3, 8, 355); a = drive(G, a + 1000, 4, 8, 5); near(G.at(a).h, 5, 2);
});
test('kijkrichting: telefoon plat, schuin en rechtop, en met gedraaid scherm', () => {
  for (let h = 0; h < 360; h += 15) for (const beta of [0, 30, 60, 85]) near(tilt(360 - h, beta, 0), h, .01);
  near(tilt(0, 0, 0, 90), 90, .01); near(tilt(0, 0, 0, 270), 270, .01);
  assert.equal(fromEvent({ type: 'deviceorientation', alpha: 20, beta: 0, gamma: 0, absolute: false }), null, 'zonder noorden geen richting');
  assert.equal(fromEvent({ type: 'deviceorientationabsolute', alpha: null }), null);
  near(fromEvent({ type: 'deviceorientationabsolute', alpha: 270, beta: 10, gamma: 0 }).h, 90, .01);
  assert.deepEqual(fromEvent({ type: 'deviceorientation', webkitCompassHeading: 350, webkitCompassAccuracy: 15 }, 90), { h: 80, acc: 15 });
});
test('van kompas naar gps en terug, zonder heen en weer springen', () => {
  const R = new Richting(); let t = 0; const comp = () => R.compass(200, 10, t);
  comp(); assert.equal(R.at(t).k, 'kompas');
  t = drive(R, 1000, 4, 1.4, 90); assert.deepEqual([R.at(t).k, R.steady(t)], ['koers', false], 'wandelen zonder kompas: de gps, maar het kompas blijft gevraagd');
  comp(); assert.equal(R.at(t).k, 'kompas', 'wandelen: kijkrichting');
  t = drive(R, t + 1000, 2, 9, 90); assert.deepEqual([R.at(t).k, R.at(t).h, R.steady(t)], ['koers', 90, true]);
  t = drive(R, t + 1000, 3, 1.5, 90); assert.equal(R.at(t).k, 'koers', 'tussen de grenzen blijft het wat het was');
  t = drive(R, t + 1000, 1, .3, 10); comp(); assert.deepEqual([R.at(t).k, R.steady(t)], ['koers', false], 'kort stil: nog de rijrichting, het kompas mag vast aan');
  near(R.at(t).h, 90); // koers van een stilstaande gps telt niet
  t = drive(R, t + 1000, 3, .2, 10); comp(); assert.deepEqual([R.at(t).k, Math.round(R.at(t).h)], ['kompas', 200]);
});
test('geen richting is geen richting', () => {
  const R = new Richting();
  assert.equal(R.at(0), null);
  assert.equal(R.at(drive(R, 0, 10, 0, 45)), null, 'stil zonder kompas');
  const one = new Richting(); one.gps({ t: 5e6, lat: 47, lon: 11, speed: 20, acc: 5, dir: 90 }, 5e6); assert.equal(one.at(5e6), null, 'één losse meting');
  const poor = new Richting(); assert.equal(poor.at(drive(poor, 0, 5, 9, 90, { acc: 80 })), null, 'plek te onnauwkeurig');
  const wild = new Richting(); assert.equal(wild.at(drive(wild, 0, 5, 9, 90, { dirAcc: 90 })), null, 'koers onbekend en plek schuift niet');
  const lost = new Richting(), t = drive(lost, 0, 5, 9, 90); assert.equal(lost.at(t + 5000).k, 'koers'); assert.equal(lost.at(t + 6500), null, 'tunnel');
  const quiet = new Richting(); quiet.compass(90, 10, 0); assert.equal(quiet.at(2000).k, 'kompas'); assert.equal(quiet.at(3000), null, 'kompas zwijgt');
});
test('koers uit de plekken als de gps hem niet geeft', () => {
  const R = new Richting(); let t = 0;
  for (let i = 0; i < 8; i++) R.gps({ t: t = i * 1000, lat: 47.17, lon: 11.8 + i * 6 / 75700, speed: 6, acc: 5 }, t);
  near(R.at(t).h, 90, 1);
  const N = new Richting(); for (let i = 0; i < 8; i++) N.gps({ t: t = i * 1000, lat: 47.17 - i * 6 / 111195, lon: 11.8, acc: 5 }, t); // ook geen snelheid
  near(N.at(t).h, 180, 1);
  const S = new Richting(); for (let i = 0; i < 20; i++) S.gps({ t: t = i * 1000, lat: 47.17 + (i % 2) * 3e-5, lon: 11.8, acc: 5 }, t); assert.equal(S.at(t), null, 'ruis op de plaats is geen rit');
});
test('hoe slechter het kompas, hoe breder, en daarna weg', () => {
  const R = new Richting(); let t = 0; const at = acc => { for (let i = 0; i < 3; i++) R.compass(90, acc, t += 66); const w = R.at(t); return w ? (w.wide ? 'breed' : 'smal') + (w.sure ? '' : ' onzeker') : null; };
  assert.deepEqual([12, 30, 40, 60].map(at), ['smal', 'breed', 'breed onzeker', null]); assert.equal(R.poor(t), true);
  assert.equal(at(48), null, 'pas terug als het echt beter is'); assert.equal(at(44), 'breed onzeker'); assert.equal(at(48), 'breed onzeker'); assert.equal(at(12), 'smal'); assert.equal(at(24), 'smal');
  const B = new Richting(); t = 0; for (let i = 0; i < 12; i++) B.compass(90, null, t += 66); assert.equal(B.at(t).wide, true, 'browser zegt niet hoe goed'); for (let i = 0; i < 12; i++) B.compass(i % 2 ? 40 : 140, null, t += 66); assert.equal(B.at(t), null, 'wild heen en weer');
});

// ---------- schermen ----------
let b; before(async () => { b = await launch(); }); after(async () => b.close()); afterEach(async () => { for (const c of b?.contexts() || []) await c.close(); }); // open pagina's blijven tekenen en maken de volgende test traag
const PEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 }, cam = { cam: { center: [11.8006, 47.1705], zoom: 14, bearing: 0 } };
const start = async (o = {}) => { const s = await open(b, { geo: PEN, ls: cam, ...o, native: o.native === null ? null : { tracks: [], recording: null, compass: { h: 60, err: 10 }, ...o.native } }); await ready(s.page); return s; };
const till = async (p, f, a, ms = 15000) => { for (const end = Date.now() + ms; ;) { const v = await p.evaluate(f, a); if (v) return v; assert.ok(Date.now() < end, `duurt te lang: ${f}`); await p.waitForTimeout(80); } };
const map = (p, f) => p.evaluate(`import('/js/app.js').then(x => (${f})(x._map()))`);
/** Hoek op het scherm van de kegel of pijl, gemeten uit wat er echt staat. */
const angle = p => p.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('.me .wijs')).transform); return Math.atan2(-m.c, m.d) * 180 / Math.PI; });
const settled = async (p, h, m = 2) => { for (const end = Date.now() + 8000; ;) { const a = await angle(p); if (Math.abs(diff(a, h)) <= m) return; assert.ok(Date.now() < end, `hoek ${a}, hoort ${h}`); await p.waitForTimeout(80); } };
const calls = p => p.evaluate(() => window.__log.filter(x => x[0] === 'compass').map(x => x[1]));

test('kegel op de kaart: draait mee, klopt op een gedraaide kaart en in 3D', async () => {
  const { page: p, errors } = await start(); assert.deepEqual(await calls(p), [], 'zonder stip geen kompas');
  await p.click('[data-act=loc]'); await p.waitForSelector('.me.kijkt'); await settled(p, 60);
  assert.equal(await p.locator('.me.breed, .me.rijdt').count(), 0);
  const l = await p.evaluate(() => window.__log.find(x => x[0] === 'compass')); assert.ok(Math.abs(l[2] - 47.17) < .1 && Math.abs(l[3] - 11.8) < .1, 'plek voor het echte noorden');
  await p.evaluate(() => window.__kompas(350)); await settled(p, 350); // via het noorden, niet de lange weg
  await map(p, 'm => { m.jumpTo({ bearing: 100 }); }'); await settled(p, 250);
  // schuin: vergelijk met waar een punt 100 m verderop echt op het scherm komt
  await p.evaluate(() => window.__kompas(40)); await map(p, 'm => { m.jumpTo({ bearing: 0, pitch: 60 }); }');
  const real = await map(p, `m => { const c = [11.8006, 47.1705], r = 40 * Math.PI / 180, a = m.project(c), q = m.project([c[0] + 30 * Math.sin(r) / 75700, c[1] + 30 * Math.cos(r) / 111195]); return Math.atan2(q.x - a.x, a.y - q.y) * 180 / Math.PI; }`);
  assert.ok(real > 50, 'schuin ligt de hoek platter'); await settled(p, real, 5); assert.deepEqual(errors, []);
});
test('kompas matig, in de war en weer goed; uitleg hooguit één keer', async () => {
  const { page: p } = await start({ native: { compass: { h: 60, err: 30 } } });
  await p.click('[data-act=loc]'); await p.waitForSelector('.me.kijkt.breed');
  await p.evaluate(() => window.__kompas(60, 80)); await p.waitForSelector('.me:not(.kijkt):not(.rijdt)');
  await p.waitForFunction(() => /Draai een paar keer een 8/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
  await p.evaluate(() => { document.querySelector('#toast').textContent = ''; window.__kompas(60, 10); }); await p.waitForSelector('.me.kijkt:not(.breed)');
  await p.evaluate(() => window.__kompas(60, 80)); await p.waitForSelector('.me:not(.kijkt)'); await p.waitForTimeout(6500); assert.equal(await p.textContent('#toast'), '');
});
test('zonder kompas blijft het een gewone stip', async () => {
  const { page: p, errors } = await start({ native: { compass: null } });
  await p.click('[data-act=loc]'); await p.waitForSelector('.me'); await p.waitForTimeout(1500);
  assert.equal(await p.locator('.me.kijkt, .me.rijdt').count(), 0); assert.equal(await p.locator('.me .wijs g').first().isVisible(), false); assert.deepEqual(errors, []);
});
test('kompas uit: ander tabblad, scherm uit, stip uit beeld, volgen uit', async () => {
  const { page: p } = await start(), last = async v => till(p, v => window.__log.filter(x => x[0] === 'compass').at(-1)[1] === v, v);
  const hide = h => p.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await p.click('[data-act=loc]'); await p.waitForSelector('.me.kijkt'); await last(true);
  await p.click('[data-go=sneeuw]'); await last(false); await p.click('[data-go=kaart]'); await p.waitForSelector('[data-act=loc]');
  if (!await p.locator('.me').count()) await p.click('[data-act=loc]');
  await last(true); await hide(true); await last(false); await hide(false); await last(true); await p.waitForSelector('.me.kijkt');
  await map(p, 'm => { m.fire("dragstart"); m.jumpTo({ center: [11.86, 47.24] }); }'); await last(false);
  await map(p, 'm => { m.jumpTo({ center: [11.8006, 47.1705] }); }'); await last(true);
  await p.click('[data-act=loc]'); if (await p.locator('.me').count()) await p.click('[data-act=loc]');
  await last(false); assert.equal(await p.locator('.me').count(), 0);
});
test('hooguit 15 keer per seconde tekenen, en stil als er niets verandert', async () => {
  const { page: p } = await start(); await p.click('[data-act=loc]'); await p.waitForSelector('.me.kijkt'); await settled(p, 60); await p.waitForTimeout(1200);
  const count = (spin, ms) => p.evaluate(([spin, ms]) => new Promise(ok => { let n = 0, h = 60; const o = new MutationObserver(() => n++); o.observe(document.querySelector('.me .wijs'), { attributes: true, attributeFilter: ['style'] }); const t = spin && setInterval(() => window.__kompas(h = (h + 7) % 360), 10); setTimeout(() => { clearInterval(t); o.disconnect(); ok(n); }, ms); }), [spin, ms]);
  assert.equal(await count(false, 2000), 0); const n = await count(true, 3000); assert.ok(n > 5 && n <= 48, `${n} keer in 3 s`);
});
test('tijdens een opname: pijl in de rijrichting, kompas uit', async () => {
  const T = await tracks(), rows = T.today.csv.split('\n').map(l => l.split(',')), i = rows.findIndex((r, i) => +r[0] > NOW + 3600e3 && rows.slice(i, i + 20).every(q => +q[5] > 12 && +q[6] < 8));
  const { page: p } = await start({ now: +rows[i][0] + 3000, native: { tracks: [T.today], recording: T.today.id } });
  await p.waitForSelector('.me.rijdt', { timeout: 30000 }); assert.equal((await calls(p)).at(-1), false, 'in je zak telt alleen de gps');
  assert.equal(await p.locator('.me.kijkt').count(), 0); assert.equal(await p.locator('.me .koers').isVisible(), true);
});
test('browser: deviceorientationabsolute, met een brede kegel', async () => {
  const { page: p, errors } = await start({ native: null }); await p.click('[data-act=loc]'); await p.waitForSelector('.me');
  await p.evaluate(() => { window.__t = setInterval(() => dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: 270, beta: 20, gamma: 0, absolute: true })), 70); });
  await p.waitForSelector('.me.kijkt.breed'); await settled(p, 94.7); await p.evaluate(() => clearInterval(window.__t)); await p.waitForSelector('.me:not(.kijkt)', { timeout: 8000 }); assert.deepEqual(errors, []);
});
test('aanloop: pijl vanaf jou bij een goed kompas, anders de kaartpijl met N', async () => {
  const { page: p, errors } = await start({ geo: { latitude: 47.22, longitude: 11.87, accuracy: 5 }, native: { compass: { h: 0, err: 10 } } });
  await p.waitForFunction(() => /stand \d/.test(document.querySelector('.low').textContent));
  await p.evaluate(() => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D.lifts.find(f => f.properties.n === '6er Knorren').properties.id, true)));
  await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const c = await p.evaluate("import('/js/nav.js').then(n => n._s.way.c)");
  await p.evaluate(c => window.onFirnFix({ t: Date.now(), lat: c[1] - 400 / 111195, lon: c[0], alt: 600, speed: 0, acc: 5 }), c); // het begin ligt recht in het noorden
  const turn = () => p.evaluate(() => +/-?\d+/.exec(document.querySelector('.nv-ico [data-wijs]')?.getAttribute('transform') || 'geen 999')[0]), is = async d => { for (const end = Date.now() + 8000; ;) { const a = await turn(); if (Math.abs(diff(a, d)) <= 2) return; assert.ok(Date.now() < end, `pijl ${a}, hoort ${d}`); await p.waitForTimeout(80); } };
  await p.waitForSelector('.nv-ico [data-wijs]'); await is(0); assert.match(await p.textContent('.nv-ico'), /Vanaf jou/); assert.equal(await p.locator('.nv-ico text').count(), 0, 'geen N');
  await p.evaluate(() => window.__kompas(90)); await is(-90); // kijk je naar het oosten, dan ligt het links van je
  await p.evaluate(() => window.__kompas(90, 60)); await p.waitForFunction(() => /Op de kaart/.test(document.querySelector('.nv-ico').textContent)); assert.equal(await p.textContent('.nv-ico text'), 'N');
  await p.evaluate(() => window.__kompas(180)); await is(180);
  await p.click('.nv [data-do=ask]'); await p.locator('[data-do=stop], [data-do=close]').first().click(); await p.waitForFunction(() => !document.querySelector('.nv-top')); assert.deepEqual(errors, []);
});
test('Toestelcheck: rij Kompas', async () => {
  const text = async (device, st) => { const { page: p, ctx } = await start({ hash: '#toestel', native: { device: { ...DEVICE, ...device } } }); await p.waitForSelector(`[data-row=Kompas][data-st=${st}]`, { state: 'attached', timeout: 15000 }); const t = await p.locator('[data-row=Kompas]').textContent(); await ctx.close(); return t; };
  assert.match(await text({}, 'ok'), /noordoost, 47°, ± 12°, 47 µT/); assert.match(await text({ compass: { heading: 359, error: 70 } }, 'todo'), /noord, 359°.*een 8 met je telefoon/); assert.match(await text({ compass: null }, 'none'), /alleen je rijrichting/);
});

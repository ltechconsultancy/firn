// Weergave: volg telefoon, licht of donker. Draaien: node --test tests/weergave.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, ready, tracks, NOON } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
let b, T;
before(async () => { b = await launch(); T = await tracks(); });
after(() => b?.close());
const cam = { cam: { center: [11.803, 47.168], zoom: 13.2, bearing: 0 } }, PENKEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 };
const start = async (o = {}) => { const s = await open(b, { native: { tracks: [...T.old], recording: null }, ls: cam, ...o }); await ready(s.page); return s; };
/** Alles wat de keuze moet volgen, in één keer: css, kleur van de browser, balkkleur en de kaart. */
const kleur = p => p.evaluate(() => import('/js/app.js').then(a => { const r = document.documentElement; return [r.dataset.thema, getComputedStyle(document.body).backgroundColor === 'rgb(10, 10, 10)' ? 'donker' : 'licht', getComputedStyle(r).colorScheme.includes('dark') ? 'donker' : 'licht', document.querySelector('meta[name=theme-color]').content === '#0A0A0A' ? 'donker' : 'licht', a._map().firnTheme === 'dark' ? 'donker' : 'licht'].join(); }));
const alles = w => Array(5).fill(w).join(), is = async (p, w, m) => assert.equal(await kleur(p), alles(w), m);
const kies = async (p, v) => { await p.click(`[data-act=thema][data-v=${v}]`); assert.equal(await p.getAttribute(`[data-act=thema][data-v=${v}]`, 'aria-pressed'), 'true'); assert.equal(await p.locator('[data-act=thema][aria-pressed=true]').count(), 1); };
/** Wacht tot fn (mag een belofte geven) waar is; waitForFunction is met een belofte meteen tevreden. */
const tot = async (p, fn, ms = 60000) => { for (const t = Date.now(); !await p.evaluate(fn);) { if (Date.now() - t > ms) throw new Error('duurt te lang: ' + fn); await p.waitForTimeout(150); } };
const klaar = p => p.evaluate(() => import('/js/app.js').then(a => new Promise(r => { const m = a._map(), k = () => (m.isStyleLoaded() && m.getLayer('run') ? r() : setTimeout(k, 100)); k(); })));
const item = (p, k, n) => p.evaluate(([k, n]) => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D[k].find(f => f.properties.n === n).properties.id, true)), [k, n]);
const merk = p => p.evaluate(() => { window.__zelfde = 1; }), zelfde = p => p.evaluate(() => window.__zelfde === 1);

for (const [tel, keuze, w] of [['donker', 'light', 'licht'], ['licht', 'dark', 'donker']]) test(`telefoon ${tel}, keuze ${w}: meteen, zonder herladen, en na een herstart vanaf het eerste moment`, async () => {
  const { page: p, ctx, errors } = await start({ dark: tel === 'donker' }); await is(p, tel); await merk(p);
  await p.click('[data-act=layers]'); assert.equal(await p.getAttribute('[data-act=thema][data-v=auto]', 'aria-pressed'), 'true', 'standaard volgt hij de telefoon');
  for (const q of await p.locator('[data-act=thema]').all()) assert.ok((await q.boundingBox()).height >= 48);
  const plek = () => p.evaluate(() => import('/js/app.js').then(a => a._map().getCenter().toArray().map(x => x.toFixed(5)).join())), was = await plek();
  await kies(p, keuze); await is(p, w); await klaar(p); assert.equal(await plek(), was, 'plek op de kaart blijft'); assert.ok(await zelfde(p), 'niet herladen'); assert.ok(await p.isVisible('.lagen'), 'Kaartlagen blijft open');
  // herstart: kijk per beeld welke kleur er stond, al vóór de app zelf geladen is
  await ctx.addInitScript(() => { window.__zag = new Set(); const k = () => { if (document.body) window.__zag.add(getComputedStyle(document.body).backgroundColor); requestAnimationFrame(k); }; requestAnimationFrame(k); });
  await p.reload(); await ready(p); await is(p, w, 'na herstart'); assert.deepEqual(await p.evaluate(() => [...window.__zag]), [w === 'donker' ? 'rgb(10, 10, 10)' : 'rgb(250, 250, 250)'], 'geen flits');
  // de telefoon wisselt: een eigen keuze blijft staan
  await p.emulateMedia({ colorScheme: tel === 'donker' ? 'light' : 'dark' }); await p.waitForTimeout(200); await p.emulateMedia({ colorScheme: tel === 'donker' ? 'dark' : 'light' }); await p.waitForTimeout(200); await is(p, w);
  // ook in de legenda, en terug naar de telefoon
  await p.evaluate(() => { location.hash = 'info'; }); await p.waitForSelector('.weergave'); assert.equal(await p.getAttribute(`[data-act=thema][data-v=${keuze}]`, 'aria-pressed'), 'true');
  await kies(p, 'auto'); await p.waitForFunction(t => document.documentElement.dataset.thema === t, tel); await klaar(p); await is(p, tel); assert.deepEqual(errors, []); await ctx.close();
});
test('volg telefoon: wisselt mee zonder herladen, ook als de WebView zijn media query niet bijwerkt', async () => {
  const { page: p, ctx, errors } = await start(); await merk(p); await is(p, 'licht');
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForFunction(() => document.documentElement.dataset.thema === 'donker'); await klaar(p); await is(p, 'donker');
  await p.evaluate(() => window.__telefoon(false)); await klaar(p); await is(p, 'licht', 'Android zegt licht, de media query staat nog op donker');
  await p.reload(); await ready(p); await p.emulateMedia({ colorScheme: 'light' }); assert.deepEqual(errors, []); await ctx.close();
});
test('eigen ondergrond blijft staan, hoogtelijnen en sneeuwkaart gaan mee', async () => {
  const { page: p, ctx, errors } = await start({ now: NOON, ls: { ...cam, lagen: { base: 'nacht' } } }), thema = () => p.evaluate(() => import('/js/app.js').then(a => a._map().firnTheme));
  await p.click('[data-act=layers]'); assert.match(await p.innerText('.lagen'), /De kaart blijft op Nacht/); await kies(p, 'dark'); await kies(p, 'light'); assert.equal(await thema(), 'dark', 'zelf gekozen');
  await p.click('[data-act=base][data-v=lijnen]'); await tot(p, () => import('/js/app.js').then(a => a._map().firnTheme === 'light' && !!a._map().getLayer('hl'))); await kies(p, 'dark'); await klaar(p); assert.equal(await thema(), 'dark'); assert.ok(await p.evaluate(() => import('/js/app.js').then(a => !!a._map().getLayer('hl'))));
  await p.click('[data-act=base][data-v=auto]'); await klaar(p); await p.click('.lagen [data-act=snow]'); await p.waitForSelector('.snw'); await tot(p, () => import('/js/app.js').then(x => !!x._map().getLayer('snow'))); const verf = () => p.evaluate(() => getComputedStyle(document.querySelector('.snw')).backgroundColor), a = await verf();
  await p.evaluate(() => window.firnThema.set('light')); await klaar(p); assert.notEqual(await verf(), a); await tot(p, () => import('/js/app.js').then(x => !!x._map().getLayer('snow')));
  assert.deepEqual(errors, []); await ctx.close();
});
test('wisselen tijdens navigeren en opnemen: alles loopt door', async () => {
  const { page: p, ctx, errors } = await start({ native: { tracks: [], recording: null }, geo: PENKEN }); await merk(p);
  await p.waitForFunction(() => /stand \d/.test(document.querySelector('.low').textContent)); await item(p, 'lifts', 'Eggalmbahn'); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start', { timeout: 30000 }); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const st = () => p.evaluate(() => import('/js/nav.js').then(n => JSON.stringify([n._s.mode, n._s.dest?.id ?? n._s.dest?.n, JSON.parse(FirnNative.state()).recording, JSON.parse(FirnNative.state()).navigating]))), was = await st(), zei = await p.evaluate(() => window.__log.filter(x => x[0] === 'say').length); assert.match(was, /^\["go".*true,true\]$/);
  for (const [v, w] of [['dark', 'donker'], ['light', 'licht'], ['dark', 'donker']]) {
    await p.evaluate(v => window.firnThema.set(v), v); await klaar(p); await is(p, w);
    await tot(p, () => import('/js/app.js').then(a => { const m = a._map(); return !!m.getLayer('nav-1') && m.getSource('nav').serialize().data.features.length > 0; })); // de route ligt er weer op
  }
  assert.equal(await st(), was); assert.ok(await zelfde(p)); assert.ok(await p.isVisible('.nv-top')); assert.equal(await p.evaluate(() => window.__log.filter(x => x[0] === 'say').length), zei, 'niets opnieuw voorgelezen');
  assert.deepEqual(errors, []); await ctx.close();
});
test('wisselen tijdens terugkijken, en Delen neemt de keuze over', async () => {
  const { page: p, ctx, errors } = await start({ hash: '#terug/' + T.old[0].id + '/3' }); await merk(p); const S = f => p.evaluate(`import('/js/terugkijk.js').then(x => { const S = x._t(); return ${f}; })`);
  await tot(p, () => import('/js/terugkijk.js').then(x => x._t()?.playing)); const f = await S('S.f');
  await p.evaluate(() => window.firnThema.set('dark')); await tot(p, () => import('/js/terugkijk.js').then(x => { const S = x._t(); return S.map.firnTheme === 'dark' && !!S.map.getLayer('spoor') && !!S.map.terrain && S.lay.map !== null; }));
  assert.ok(await S('S.playing || S.ended') && await S('S.f') >= f, 'de film loopt door'); assert.ok(await zelfde(p));
  await p.evaluate(h => { location.hash = h; }, 'deel/' + T.old[0].id + '/dag'); await tot(p, () => import('/js/delen.js').then(m => !!m._u()?.cv));
  const hoek = () => p.evaluate(() => import('/js/delen.js').then(m => [...m._u().cv.getContext('2d').getImageData(4, m._u().cv.height - 4, 1, 1).data].slice(0, 3).reduce((a, c) => a + c) < 200 ? 'donker' : 'licht')), stand = () => p.textContent('[data-k=dark][aria-pressed=true]');
  assert.equal(await stand(), 'Donker'); assert.equal(await hoek(), 'donker');
  await p.evaluate(() => import('/js/delen.js').then(m => { window.__cv = m._u().cv; window.firnThema.set('light'); })); await tot(p, () => import('/js/delen.js').then(m => m._u().cv !== window.__cv)); assert.equal(await stand(), 'Licht'); assert.equal(await hoek(), 'licht');
  await p.click('[data-k=dark][data-v=true]'); await p.evaluate(() => window.firnThema.set('dark')); await p.evaluate(() => window.firnThema.set('light')); assert.equal(await stand(), 'Donker', 'zelf gekozen voor dit beeld'); assert.deepEqual(errors, []); await ctx.close();
});
test('gewone browser: de keuze is er ook en wordt onthouden', async () => {
  const { page: p, ctx, errors } = await start({ native: null, dark: true, hash: '#info' }); await is(p, 'donker'); await kies(p, 'light'); await klaar(p); await is(p, 'licht'); await p.reload(); await ready(p); await is(p, 'licht');
  await kies(p, 'auto'); await klaar(p); await is(p, 'donker'); await p.emulateMedia({ colorScheme: 'light' }); await p.waitForFunction(() => document.documentElement.dataset.thema === 'licht'); await klaar(p); await is(p, 'licht'); assert.deepEqual(errors, []); await ctx.close();
});
test('geen losse media query: die zou de keuze omzeilen', () => {
  for (const f of ['app.css', 'delen.css', 'index.html', ...fs.readdirSync(path.join(ROOT, 'web/js')).map(n => 'js/' + n)]) if (f !== 'js/thema.js') assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'web', f), 'utf8'), /[(]prefers-color-scheme/, f);
});

// Rookproef in Chromium: alle schermen, offline, oude status en de meetbare KPI's. Draaien: node --test tests/
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, tracks, DEVICE, BARO, NOW } from './lib/app.mjs';
import { meet } from './lib/env.mjs';
let b, T;
before(async () => { [b, T] = await Promise.all([launch(), tracks()]); });
after(() => b?.close());
const rec = () => ({ tracks: [T.today, ...T.old], recording: T.today.id }), idle = () => ({ tracks: T.old, recording: null });
const log = p => p.evaluate(() => window.__log);
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
const map = (p, f) => p.evaluate(`import('/js/app.js').then(x => { const m = x._map(); return (${f}); })`);
const still = p => map(p, 'new Promise(r => { m.once("idle", r); m.triggerRepaint(); }).then(() => 1)');
const box = p => p.evaluate(() => { // niets buiten beeld of onder de balken
  const bad = [];
  for (const e of document.querySelectorAll('button, h1, .card, .chip, #sheet')) { const r = e.getBoundingClientRect(); if (!r.width || getComputedStyle(e).visibility === 'hidden') continue; if (r.left < -1 || r.right > innerWidth + 1) bad.push(`${e.className || e.tagName} ${Math.round(r.left)}..${Math.round(r.right)}`); }
  for (const e of document.querySelectorAll('.over .btn, #nav, #sheet:not([hidden])')) { const r = e.getBoundingClientRect(); if (r.width && (r.top < 40 || r.bottom > innerHeight - 24)) bad.push('onder balk ' + (e.className || e.id)); }
  for (const e of document.querySelectorAll('b, h1, h2, h3, .num span, .tag, .btn > span')) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).textOverflow !== 'ellipsis' && getComputedStyle(e).display !== 'inline') bad.push('afgekapt ' + e.textContent.slice(0, 30));
  for (const e of document.querySelectorAll('button:not(.osm)')) { const r = e.getBoundingClientRect(); if (r.width && r.height < 47.5) bad.push(`tikdoel ${Math.round(r.height)} ${e.textContent.slice(0, 20)}`); }
  return bad;
});

test('P1: app openen tot bruikbare kaart', async () => {
  const t = [];
  for (let i = 0; i < 3; i++) { const s = await open(b, { native: idle() }); await ready(s.page); t.push(await s.page.evaluate(() => performance.getEntriesByName('firn-kaart')[0].startTime)); assert.deepEqual(s.errors, []); await s.ctx.close(); }
  const v = Math.round(med(t));
  meet({ P1: { wat: 'Openen tot kaart volledig getekend, headless Chromium zonder videokaart', waarde: v, eenheid: 'ms', doel: '<= 2000 ms', gehaald: v <= 2000, opmerking: 'relatief getal; toestel nog meten' } });
  assert.ok(v < 15000);
});

test('P2 P3 P4 P5: kaart, schermen, tik en zoeken', async () => {
  const { page: p, errors, ctx } = await open(b, { native: idle(), ls: { cam: { center: [11.803, 47.163], zoom: 13 } } });
  await ready(p); await still(p);
  const fps = await map(p, `new Promise(done => { let n = 0; const t0 = performance.now(), f = () => n++; m.on('render', f); m.easeTo({ center: [11.79, 47.175], zoom: 13.6, bearing: 40, duration: 3000 }); m.once('moveend', () => { m.off('render', f); done(n / (performance.now() - t0) * 1000); }); })`);
  await still(p);
  const quiet = await map(p, `new Promise(done => { let n = 0; const f = () => n++; m.on('render', f); setTimeout(() => { m.off('render', f); done(n); }, 2000); })`);
  // schermwissel: van tik tot het nieuwe scherm er staat, tweede keer (code al geladen) en eerste keer
  const sw = {}, first = {};
  for (const r of [first, sw]) for (const k of ['sneeuw', 'dagen', 'opnemen', 'kaart']) r[k] = await p.evaluate(k => new Promise(done => { const t = performance.now(), v = document.querySelector('#view'), o = new MutationObserver(() => { const ok = k === 'kaart' ? v.querySelector('.top') : v.querySelector('.page h1'); if (ok && location.hash === '#' + k) { o.disconnect(); requestAnimationFrame(() => done(performance.now() - t)); } }); o.observe(v, { childList: true, subtree: true }); document.querySelector(`[data-go=${k}]`).click(); }), k);
  // tik op een piste en op een lift
  await map(p, 'm.jumpTo({ center: [11.8085, 47.1690], zoom: 14, bearing: 0 })'); await still(p);
  const taps = [];
  for (const [kind, name] of [['runs', 'Harakiri'], ['lifts', '6er Knorren']]) for (let i = 0; i < 3; i++) {
    const q = await p.evaluate(([k, n]) => Promise.all([import('/js/data.js'), import('/js/app.js')]).then(([d, a]) => { const c = d.D[k].find(f => f.properties.n === n).geometry.coordinates, u = c[c.length >> 1], v = c[(c.length >> 1) - 1], q = a._map().project([(u[0] * .7 + v[0] * .3), (u[1] * .7 + v[1] * .3)]); return [q.x, q.y]; }), [kind, name]);
    await p.evaluate(() => { document.querySelector('#sheet').hidden = true; window.__tap = new Promise(r => { let t; addEventListener('click', () => { t = performance.now(); }, { capture: true, once: true }); new MutationObserver((_, o) => { if (!document.querySelector('#sheet').hidden) { o.disconnect(); r(performance.now() - t); } }).observe(document.querySelector('#sheet'), { attributes: true, childList: true }); }); });
    await p.mouse.click(...q);
    taps.push(await p.evaluate(() => window.__tap));
    assert.match(await p.textContent('#sheet h2'), new RegExp(name));
    assert.deepEqual(await box(p), []);
    await p.click('#sheet .x'); await still(p);
  }
  await p.click('[data-act=search]');
  await p.waitForSelector('#res p');
  const keys = [];
  for (const w of ['gerent', '34', 'penken', 'sommerberg']) { await p.fill('#q', ''); for (let i = 1; i <= w.length; i++) keys.push(await p.evaluate(v => { const q = document.querySelector('#q'), t = performance.now(); q.value = v; q.dispatchEvent(new Event('input')); document.querySelector('#res').getBoundingClientRect(); return performance.now() - t; }, w.slice(0, i))); assert.match(await p.textContent('#res'), new RegExp(w === '34' ? 'Harakiri' : w, 'i')); }
  await p.fill('#q', 'harakiri'); await p.click('#res button'); await p.waitForSelector('#sheet:not([hidden])');
  assert.match(await p.textContent('#sheet'), /34.*Harakiri.*Zwart.*Open.*09:42/s);
  const m = o => Math.round(Math.max(...Object.values(o)));
  meet({
    P2: { wat: 'Schuiven, zoomen en draaien, headless Chromium zonder videokaart', waarde: +fps.toFixed(1), eenheid: 'beelden per s', stilstaand_getekend_in_2_s: quiet, doel: '>= 50', gehaald: fps >= 50, opmerking: 'software-tekenen op 1x; alleen relatief bruikbaar, toestel nog meten' },
    P3: { wat: 'Wisselen van scherm, langzaamste', waarde: m(sw), eerste_keer: m(first), eenheid: 'ms', doel: '<= 200 ms', gehaald: m(sw) <= 200 && m(first) <= 200 },
    P4: { wat: 'Tik op piste of lift tot info, langzaamste van 6', waarde: Math.round(Math.max(...taps)), eenheid: 'ms', doel: '<= 100 ms', gehaald: Math.max(...taps) <= 100 },
    P5: { wat: 'Zoeken per toetsaanslag, langzaamste', waarde: +Math.max(...keys).toFixed(1), eenheid: 'ms', doel: '<= 50 ms', gehaald: Math.max(...keys) <= 50 },
  });
  assert.deepEqual(errors, []);
  assert.equal(quiet, 0);
  await ctx.close();
});

test('opnemen: starten, live cijfers, stoppen met bevestiging', async () => {
  const s = await open(b, { native: rec(), hash: '#opnemen' }), p = s.page;
  await p.waitForFunction(() => /\d/.test(document.querySelector('#l-n')?.children[1]?.textContent || '') && document.querySelector('#l-now h3'), null, { timeout: 20000 });
  assert.match(await p.textContent('#l-t'), /^1:55:/);
  assert.ok(+(await p.textContent('#l-n .num:nth-child(2) b')) >= 5);
  assert.deepEqual(await box(p), []);
  await p.click('[data-act=ask]');
  assert.ok(!(await log(p)).some(l => l[0] === 'stop'), 'stopt niet zonder bevestiging');
  await p.click('#modal [data-act=close]');
  await p.click('[data-act=ask]'); await p.click('[data-act=stop]');
  await p.waitForSelector('#body .card');
  assert.ok((await log(p)).some(l => l[0] === 'stop'));
  assert.match(await p.evaluate(() => location.hash), /^#dag\//);
  await p.click('[data-go=opnemen]'); await p.click('.start');
  await p.waitForSelector('#l-v');
  assert.deepEqual(s.errors, []); await s.ctx.close();
  const n = await open(b, { native: { ...idle(), device: { ...DEVICE, perm: { location: false, notify: false }, battery: { ...DEVICE.battery, unrestricted: false } } }, hash: '#opnemen' });
  await n.page.click('.start');
  assert.match(await n.page.textContent('#toast'), /toestemming/);
  await n.page.click('[data-w=battery]');
  assert.ok((await log(n.page)).some(l => l[0] === 'settings' && l[1] === 'battery'));
  assert.deepEqual(await box(n.page), []);
  await n.ctx.close();
});

test('dagen: cijfers, tijdlijn, profiel en GPX met correctie', async () => {
  const s = await open(b, { native: idle(), hash: '#dagen' }), p = s.page;
  await p.waitForFunction(() => document.querySelectorAll('.nums.c4').length === 3, null, { timeout: 30000 });
  assert.match(await p.textContent('.page'), /Do 24 dec.*Mayrhofen.*28.*afdalingen/s);
  assert.deepEqual(await box(p), []);
  await p.click('.hit'); await p.waitForSelector('#prof svg');
  assert.match(await p.textContent('#body'), /Penkenbahn.*Harakiri|Harakiri|Knorren/s);
  assert.deepEqual(await box(p), []);
  await p.locator('#prof').scrollIntoViewIfNeeded();
  const r = await p.locator('#prof').boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + 60);
  assert.match(await p.textContent('#p-read'), /\d\d:\d\d\s+[\d.]+ m/);
  await p.click('[data-act=insta]'); for (let i = 0; i < 3; i++) await p.click('[data-n="1"]');
  assert.equal(await p.textContent('.step output'), '+3 s');
  await p.click('[data-act=gpx]'); await p.waitForFunction(() => window.__log.some(l => l[0] === 'share'));
  await p.click('[data-act=pickrun]'); await p.click('[data-act=run][data-n="2"]'); await p.click('#pickdone'); await p.click('[data-act=gpx]');
  await p.waitForFunction(() => window.__log.filter(l => l[0] === 'share').length === 2);
  const [a, c] = (await log(p)).filter(l => l[0] === 'share');
  assert.equal(a[1], 'firn-2026-12-24.gpx'); assert.equal(a[2], 'application/gpx+xml'); assert.match(c[1], /afdaling-02/); assert.ok(a[3].length > c[3].length * 10);
  assert.ok(Date.parse(/<trkpt.*?<time>(.*?)<\/time>/.exec(a[3])[1]) - +T.old[0].id >= 3000);
  await p.click('#modal [data-act=close]'); await p.click('[data-act=del]'); assert.ok(!(await log(p)).some(l => l[0] === 'delete')); await p.click('[data-act=delyes]');
  await p.waitForFunction(() => document.querySelectorAll('.hit').length === 2);
  // terugknop van Android
  await p.evaluate(() => { location.hash = 'kaart'; }); await p.waitForSelector('.top'); await p.click('[data-act=areas]');
  assert.deepEqual(await p.evaluate(() => [window.onFirnBack(), window.onFirnBack()]), [true, false]);
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('toestelcheck: gemeten, met en zonder barometer', async () => {
  const st = (p, n) => p.getAttribute(`[data-row="${n}"]`, 'data-st');
  const s = await open(b, { native: idle(), hash: '#toestel' }), p = s.page;
  await p.waitForSelector('[data-row=Gps][data-st=ok]', { timeout: 8000 });
  assert.equal(await st(p, 'Barometer'), 'none'); assert.equal(await st(p, 'Stappenteller'), 'wait'); assert.equal(await st(p, 'Laatste opname'), 'ok');
  assert.match(await p.textContent('[data-row="Batterij tijdens opname"]'), /5,2% per uur.*286 mAh/);
  assert.deepEqual(await box(p), []);
  await p.click('[data-act=back]'); await p.waitForSelector('.start');
  assert.deepEqual((await log(p)).filter(l => l[0] === 'deviceTest').map(l => l[1]), [true, false]);
  assert.deepEqual(s.errors, []); await s.ctx.close();
  const q = await open(b, { native: { ...idle(), device: BARO }, hash: '#toestel' });
  await q.page.waitForSelector('[data-row=Barometer][data-st=ok]', { timeout: 8000 });
  assert.match(await q.page.textContent('[data-row=Barometer]'), /801,4 hPa/);
  assert.equal(await st(q.page, 'Batterijbeperking'), 'todo'); assert.equal(await st(q.page, 'Laatste opname'), 'bad');
  await q.ctx.close();
  const z = await open(b, { native: { ...idle(), device: { ...BARO, sensors: { ...BARO.sensors, pressure: { name: 'x', value: null } } } }, hash: '#toestel' });
  await z.page.waitForSelector('[data-row=Barometer][data-st=bad]', { timeout: 12000 }); // aanwezig, maar levert niets
  await z.ctx.close();
});

test('F9: zonder internet, nooit eerder verbinding gehad', async () => {
  const s = await open(b, { native: rec(), live: false }), p = s.page, ok = {};
  await s.ctx.setOffline(false); await ready(p);
  await map(p, '(m.jumpTo({ center: [11.86, 47.18], zoom: 11 }), 1)'); await still(p); // tijdens een opname volgt de kaart je plek: eerst terug naar het hele dal
  ok.kaart = await map(p, 'm.queryRenderedFeatures({ layers: ["run"] }).length > 0');
  await s.ctx.setOffline(true);
  assert.match(await p.textContent('.low'), /Nog geen liftstatus/);
  await p.click('[data-act=search]'); await p.fill('#q', 'gerent'); await p.waitForSelector('#res button'); await p.click('#res button'); await p.waitForSelector('#sheet:not([hidden])'); ok.zoeken = /Geen status/.test(await p.textContent('#sheet'));
  await p.click('#sheet .x'); await p.click('[data-go=opnemen]'); await p.waitForFunction(() => document.querySelector('#l-now h3'), null, { timeout: 20000 }); ok.opname = true;
  await p.click('[data-go=dagen]'); await p.waitForFunction(() => document.querySelectorAll('.nums.c4').length === 4, null, { timeout: 40000 }); await p.click('.hit >> nth=1'); await p.waitForFunction(() => window.firnDay, null, { timeout: 60000 }); ok.dagen = true;
  await p.click('[data-go=sneeuw]'); await p.waitForSelector('h1:has-text("Sneeuw")'); ok.sneeuw = /Geen internet/.test(await p.textContent('.page'));
  const n = Object.values(ok).filter(Boolean).length;
  meet({ F9: { wat: 'Werkt zonder internet', waarde: n / 5 * 100, eenheid: '%', onderdelen: ok, doel: '100 %', gehaald: n === 5 } });
  assert.equal(n, 5, JSON.stringify(ok)); assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('F11: status met tijdstip, oude status herkenbaar, hooguit één keer per uur ophalen', async () => {
  const s = await open(b, { native: idle() }), p = s.page, c = [], seen = s.seen;
  await ready(p); await p.waitForFunction(() => /Nagekeken 10:2\d.*stand 09:41/.test(document.querySelector('.low')?.textContent));
  const shut = () => p.evaluate(() => import('/js/data.js').then(d => [...d.D.runs, ...d.D.lifts].filter(f => f.properties.st === 'shut').length));
  c.push(await shut() > 50);
  await p.click('[data-go=sneeuw]'); await p.waitForSelector('.dl'); await p.waitForTimeout(300);
  for (const k of ['mayrhofen', 'hochzillertal', 'arena', 'spieljoch']) await p.click(`.fold[data-k=${k}][aria-expanded=false]`); // dicht = alleen de naam, dus eerst openen
  const blocks = await p.evaluate(() => [...document.querySelectorAll('.card')].filter(x => x.querySelector('.num')).map(x => x.querySelectorAll('.when').length)); c.push(blocks.length === 5 && blocks.every(x => x >= 2));
  assert.deepEqual(await box(p), []);
  for (const k of ['kaart', 'sneeuw', 'kaart']) { await p.click(`[data-go=${k}]`); await p.waitForTimeout(150); }
  await p.waitForFunction(() => Object.keys(localStorage).filter(k => k.startsWith('live:')).length === 15); // alles binnen en bewaard
  const eerste = seen.length;
  await p.reload(); await ready(p); await p.waitForTimeout(500);
  assert.equal(eerste, 15, seen.join('\n'));
  c.push(seen.length === 15 && new Set(seen).size === 15);
  assert.ok(seen.every(u => !/@|user|email/i.test(u)));
  // de volgende ochtend, zonder bereik
  await s.ctx.setOffline(true);
  await p.evaluate(() => { window.__shift(22 * 3600e3); document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(400);
  c.push(await shut() === 0, /Nagekeken gisteren 10:2\d, stand gisteren 09:41/.test(await p.textContent('.low')));
  await p.evaluate(() => import('/js/kaart.js').then(k => import('/js/data.js').then(d => k.openItem(d.D.runs.find(f => f.properties.n === 'Harakiri').properties.id))));
  c.push(/Was open.*gisteren 09:42/s.test(await p.textContent('#sheet')) && !await p.locator('#sheet .tag.ok').count());
  await p.click('#sheet .x'); await p.click('[data-go=sneeuw]'); await p.waitForSelector('.card .num');
  const t = await p.textContent('.page'); c.push(/verouderd: gisteren 09:41/.test(t) && /geldt niet meer/.test(t) && !/9van 22/.test(t));
  const n = c.filter(Boolean).length;
  meet({ F11: { wat: 'Controles op tijdstip en oude status', waarde: Math.round(n / c.length * 100), eenheid: '%', controles: c.length, verzoeken_eerste_uur: seen.length, doel: '100 %', gehaald: n === c.length } });
  assert.equal(n, c.length, JSON.stringify(c)); await s.ctx.close();
});

test('F12: alleen-lezen in een gewone browser, en alle functies uit het plan', async () => {
  const s = await open(b, { geo: { latitude: 47.1656, longitude: 11.8145 } }), p = s.page, f = {};
  await ready(p);
  assert.equal(await p.locator('#nav button').count(), 2);
  await p.evaluate(() => { location.hash = 'opnemen'; }); await p.waitForTimeout(200); f.alleen_lezen = !await p.locator('.start').count();
  const until = e => map(p, `new Promise(r => { const t = Date.now(), k = () => (${e}) ? r(true) : Date.now() - t > 15000 ? r(false) : setTimeout(k, 100); k(); })`);
  await p.click('[data-act=d3]'); f.kaart_3d = await until('m.getPitch() > 59 && !!m.getTerrain()'); await p.click('[data-act=d3]'); f.kaart_2d = await until('m.getPitch() < 1 && !m.getTerrain()');
  await p.click('[data-act=loc]'); await p.waitForSelector('.me', { timeout: 8000 }); f.mijn_plek = true;
  await p.click('[data-act=areas]'); await p.click('[data-id=hintertux]'); f.gebied = await until('m.getCenter().lat < 47.11 && /Hintertux/.test(document.querySelector(".areabtn").textContent)');
  f.lagen = await map(p, '["run","runx","numb-blauw","numb-rood","numb-zwart","lift","liftx","liftn","food","wc","hill","shutx"].every(l => m.getLayer(l))');
  await p.click('.side [data-act=info]'); await p.waitForSelector('h1'); const t = await p.textContent('.page'); f.bronnen = ['OpenStreetMap', 'ODbL', 'OpenSkiMap', 'LiftRadar', 'intermaps', 'avalanche.report', 'Open-Meteo', 'Mapterhorn', 'BEV', 'MapLibre'].every(x => t.includes(x));
  await p.click('[data-act=toestel]'); await p.waitForSelector('[data-row=Opnemen]'); f.toestel_browser = !await p.locator('[data-row=Barometer]').count();
  assert.deepEqual(await box(p), []);
  const n = Object.values(f).filter(Boolean).length, all = Object.keys(f).length;
  meet({ F12: { wat: 'Functies uit het plan aanwezig (opnemen, dagen, export en status zitten in de andere proeven)', waarde: Math.round(n / all * 100), eenheid: '%', onderdelen: f, doel: '100 %', gehaald: n === all } });
  assert.equal(n, all, JSON.stringify(f)); assert.deepEqual(s.errors, []); await s.ctx.close();
});
void NOW;

test('opname op de kaart: plek, spoor van vandaag en volgen', async () => {
  const s = await open(b, { native: rec(), ls: { cam: { center: [11.99, 47.24], zoom: 12 } } }), p = s.page;
  await ready(p); await p.waitForSelector('.me', { timeout: 15000 });
  const n = await p.waitForFunction("import('/js/app.js').then(x => x._map().getSource('track') && x._map().querySourceFeatures('track').length > 3)", null, { timeout: 30000 }); assert.ok(n);
  const off = () => p.evaluate("import('/js/app.js').then(x => { const m = x._map(), f = JSON.parse(FirnNative.state()).lastFix, q = m.project([f.lon, f.lat]); return Math.hypot(q.x - innerWidth / 2, q.y - innerHeight / 2); })");
  await p.waitForTimeout(1500); assert.ok(await off() < 60, 'kaart volgt vanzelf'); assert.equal(await p.getAttribute('[data-act=loc]', 'aria-pressed'), 'true');
  assert.doesNotMatch(await p.textContent('.areabtn'), /Hele dal|Arena/);
  await p.mouse.move(150, 500); await p.mouse.down(); await p.mouse.move(150, 250, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(3000);
  assert.equal(await p.getAttribute('[data-act=loc]', 'aria-pressed'), 'false'); assert.ok(await off() > 100, 'zelf schuiven stopt het volgen');
  await p.click('[data-act=loc]'); await p.waitForTimeout(1800); assert.ok(await off() < 60);
  assert.deepEqual(s.errors, []); await s.ctx.close();
});

test('kaartje dat al open staat krijgt de status zodra die binnen is', async () => {
  const s = await open(b, { native: idle(), live: false }), p = s.page; await ready(p);
  await p.evaluate(() => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([k, d]) => k.openItem(d.D.runs.find(f => f.properties.n === 'Harakiri').properties.id)));
  assert.match(await p.textContent('#sheet'), /Geen status bekend/);
  await p.evaluate(() => import('/js/live.js').then(l => { const e = { at: Date.now(), data: { t: Date.now() - 6e5, lifts: {}, slopes: { R_70484: ['open', '34 Harakiri', null] } } }; localStorage.setItem('live:lrd_mayrhofen', JSON.stringify(e)); return l.saved('lrd_mayrhofen'); }).then(() => import('/js/data.js')).then(d => { d.applyStatus(); return import('/js/kaart.js'); }).then(k => k.refreshItem()));
  assert.match(await p.textContent('#sheet'), /Zwart, moeilijk, deels rood.*Open/s); await s.ctx.close();
});

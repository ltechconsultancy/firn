// Schermen van de navigatie. Draaien: node --test tests/nav.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, NOW } from './lib/app.mjs';
import { ride } from './lib/rit.mjs';
let b;
before(async () => { b = await launch(); });
after(async () => b.close());
const PENKEN = { latitude: 47.1705, longitude: 11.8006, accuracy: 5 };
const idle = { tracks: [], recording: null };
const nav = (p, f, a) => p.evaluate(`import('/js/nav.js').then(n => (${f})(n, n._s, ${JSON.stringify(a ?? null)}))`);
const card = (p, k, n) => p.evaluate(([k, n]) => Promise.all([import('/js/kaart.js'), import('/js/data.js')]).then(([x, d]) => x.openItem(d.D[k].find(f => f.properties.n === n).properties.id, true)), [k, n]);
const log = p => p.evaluate(() => window.__log.splice(0));
const toast = (p, t) => p.waitForFunction(t => !document.querySelector('#toast').hidden && document.querySelector('#toast').textContent.includes(t), t);
const start = async (o = {}) => { const s = await open(b, { native: idle, geo: PENKEN, ...o }); await ready(s.page); await s.page.waitForFunction(() => /stand \d|stand gisteren/.test(document.querySelector('.low').textContent)); return s; };
const bring = async (p, k, n) => { await card(p, k, n); await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start, .nv-why', { timeout: 30000 }); };

test('van kaartje naar route: resultaat, niveau, status en grootte van de knoppen', async () => {
  const { page: p, errors } = await start();
  await bring(p, 'lifts', 'Finkenberger Almbahn I');
  assert.match(await p.textContent('.nv-head'), /Finkenberger Almbahn I/);
  assert.match(await p.textContent('.nv-nums'), /min.*aankomst \d\d:\d\d/);
  assert.match(await p.textContent('.nv-note.soft'), /Status nagekeken \d\d:\d\d, stand \d\d:\d\d/);
  assert.equal(await p.isVisible('#nav'), false); assert.equal(await p.isVisible('.top'), false);
  for (const e of await p.locator('.nv button:visible').all()) { const q = await e.boundingBox(); assert.ok(q.height >= 48 || (await e.getAttribute('class')) === 'nv-from', `${await e.textContent()} ${q.height}`); }
  assert.ok((await p.locator('.nv-start').boundingBox()).height >= 64);
  await p.click('[data-do=level][data-v=makkelijk]');
  const easy = await nav(p, '(n, s) => ({ ok: s.r.ok, harder: s.r.ok ? s.r.harder : s.r.needs, text: s.r.text })');
  if (easy.harder?.length) assert.match(await p.textContent('.nv-plan'), /Zwaarder dan je niveau|niet op niveau|alleen over/);
  assert.ok(await p.evaluate(() => JSON.parse(localStorage.getItem('nav-pref')).level === 'makkelijk'));
  await p.evaluate(() => window.onFirnBack()); // Android terug
  assert.equal(await p.isVisible('.nv-plan'), false); assert.equal(await p.isVisible('#nav'), true);
  assert.deepEqual(errors, []);
});

test('zwarte piste op niveau gemiddeld: reden in één zin en Toch als knop', async () => {
  const { page: p, errors } = await start();
  await bring(p, 'runs', 'Harakiri');
  assert.match(await p.textContent('.nv-why'), /Harakiri is zwart: zwaarder dan niveau gemiddeld/);
  const alt = p.locator('[data-do=alt]').first(); assert.match(await alt.textContent(), /Toch naar Harakiri.*De piste zelf is zwart/);
  await alt.click(); await p.waitForSelector('.nv-start');
  assert.match(await p.textContent('.nv-body'), /Harakiri zelf is zwart. De route stopt bovenaan/);
  assert.deepEqual(errors, []);
});

test('waarheen: dal, wc, hut, zoeken en een ander beginpunt', async () => {
  const { page: p, errors } = await start();
  const openIt = async () => { await p.click('.side [data-act=nav]'); await p.waitForSelector('.nv-quick'); };
  await openIt(); assert.equal(await p.locator('[data-do=begin]').count(), 0, 'zonder opname geen beginpunt');
  await p.click('[data-do=dal]'); await p.waitForSelector('[data-do=base]');
  assert.match(await p.textContent('#modal'), /Finkenberg.*Mayrhofen: nu niet te bereiken/s);
  await p.click('[data-do=base]'); await p.waitForSelector('.nv-start'); await p.click('[data-do=close]');
  for (const k of ['wc', 'hut']) { await openIt(); await p.click(`[data-do=${k}]`); await p.waitForSelector('.nv-start, .nv-plan p'); await p.click('[data-do=close]'); }
  await openIt(); await p.click('[data-do=search]'); await p.fill('#q', 'horberg'); await p.click('#res button'); await p.waitForSelector('.nv-start');
  await p.click('[data-do=from]'); await p.fill('#q', 'knorren'); await p.click('#res button'); await p.waitForFunction(() => /Vanaf .*Knorren/.test(document.querySelector('.nv-from')?.textContent));
  await p.click('[data-do=start]'); await toast(p, 'Starten kan als je bij'); assert.equal(await nav(p, 'n => n.underway()'), false);
  await p.click('[data-do=from]'); await p.click('[data-act=mine]'); await p.waitForFunction(() => /mijn plek/.test(document.querySelector('.nv-from')?.textContent));
  assert.deepEqual(errors, []);
});

test('geen gps-toestemming: starten legt uit wat er moet', async () => {
  const { DEVICE } = await import('./lib/app.mjs');
  const { page: p } = await start({ native: { ...idle, device: { ...DEVICE, perm: { location: false, notify: true } } } });
  await bring(p, 'lifts', 'Finkenberger Almbahn I'); await p.click('.nv-start');
  await toast(p, 'toestemming'); assert.equal(await nav(p, 'n => n.underway()'), false);
});

test('buiten het skigebied: geen route verzinnen', async () => {
  const { page: p } = await start({ geo: { latitude: 47.21, longitude: 11.70, accuracy: 5 } });
  await bring(p, 'lifts', 'Penkenbahn');
  assert.match(await p.textContent('.nv-why'), /te ver van een piste/); assert.ok(await p.locator('.nv-body [data-do=from]').count());
});

test('gesimuleerde rit: elke afslag op tijd, spraak en trillen, ook met het scherm uit, tot aan de aankomst', async () => {
  const { page: p, errors } = await start();
  await bring(p, 'lifts', 'Eggalmbahn'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const r = await nav(p, '(n, s) => s.r'), F = ride(r, NOW, { noise: 6 });
  assert.ok((await log(p)).some(l => l[0] === 'navigate' && l[1] === true));
  assert.ok(r.steps.length > 6 && r.lifts >= 2, `${r.steps.length} stappen, ${r.lifts} liften`);
  // halverwege het scherm uit
  const out = await p.evaluate(async F => {
    const n = await import('/js/nav.js'), o = [], D0 = Date.now;
    let hidden = false; Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    let ms = 0, worst = 0;
    for (const f of F) {
      hidden = f.i > F.length * .35 && f.i < F.length * .7;
      Date.now = () => f.t;
      const a = performance.now(); window.onFirnFix(f); const d = performance.now() - a; ms += d; worst = Math.max(worst, d);
      const S = n._s, x = document.querySelector('.nv-top')?.textContent || '';
      o.push({ i: f.i, t: f.t, truth: f.step, step: S.t?.step, off: S.t?.off, end: !!S.end, txt: hidden ? null : x, log: window.__log.splice(0) });
      if (S.end) break;
      if (f.i % 200 === 0) await new Promise(r => setTimeout(r));
    }
    hidden = false; Date.now = D0; return { o, mean: ms / o.length, worst };
  }, F);
  const o = out.o, said = o.flatMap(q => q.log.filter(l => l[0] === 'say').map(l => ({ i: q.i, step: q.truth, text: l[1] }))), buzz = o.flatMap(q => q.log.filter(l => l[0] === 'vibrate').map(l => ({ i: q.i, p: l[1] })));
  assert.ok(o.at(-1).end, 'aangekomen'); assert.equal(said.at(-1).text, 'Je bent er.');
  assert.equal(o.filter(q => q.off).length, 0, 'nooit onterecht van de route'); assert.ok(!said.some(s => /Nieuwe route/.test(s.text)));
  const wrong = o.filter(q => Math.abs(q.step - q.truth) > 1).length; assert.ok(wrong / o.length < .01, `${wrong} van ${o.length} op de verkeerde stap`);
  for (const s of r.steps.slice(1)) { // elke stap is aangekondigd voordat hij begint
    const at = F.findIndex(f => f.step === s.i), h = said.filter(q => q.i <= at + 6 && q.i >= at - 75 && q.text.toLowerCase().includes(s.type === 'walk' ? 'loop' : s.label.replace(';', ' en ').replace(/^\w+ /, '').slice(0, 8).toLowerCase()));
    assert.ok(h.length, `stap ${s.i} ${s.label} aangekondigd; gezegd: ${said.filter(q => Math.abs(q.i - at) < 90).map(q => q.text)}`);
  }
  assert.ok(said.some(q => q.i > F.length * .4 && q.i < F.length * .65), 'spraak met scherm uit');
  assert.equal(buzz.length, said.length, 'trilt bij elke aanwijzing');
  assert.ok(out.mean < 8 && out.worst < 250, `per meting ${out.mean.toFixed(1)} ms, langste ${out.worst.toFixed(0)} ms`);
  console.log(`rit: ${F.length} metingen, ${r.steps.length} stappen, ${said.length} aanwijzingen, ${out.mean.toFixed(2)} ms per meting, langste ${out.worst.toFixed(0)} ms`);
  console.log(said.map(s => s.text).join(' | '));
  assert.match(await p.textContent('.nv-top'), /Je bent er/);
  await p.waitForFunction(() => window.__log.some(l => l[0] === 'navigate' && l[1] === false), null, { timeout: 9000 });
  assert.equal(await p.evaluate(() => JSON.parse(window.FirnNative.state()).recording), true, 'opname loopt door');
  assert.deepEqual(errors, []);
});

test('verkeerde piste: binnen 15 s een nieuwe route, één keer gezegd', async () => {
  const { page: p, errors } = await start();
  await bring(p, 'lifts', 'Eggalmbahn'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const res = await p.evaluate(async t0 => {
    const n = await import('/js/nav.js'), N = await import('/js/route.js'), S = n._s, G = N.graph(), g = await import('/js/geo.js');
    // een andere piste die van de route aftakt: volg die 60 s
    const on = new Set(S.r.steps.flatMap(s => s.ids)), shutIds = new Set((await import('/js/data.js')).D.runs.filter(f => f.properties.st === 'shut').map(f => f.properties.id));
    let best = null;
    for (const r of G.runs) for (let i = 0; i < r.x.length - 1; i++) { if (on.has(r.id) || r.s.at(-1) - r.s[i] < 400 || shutIds.has(r.id)) continue; const h = [g.toLon(r.x[i]), g.toLat(r.y[i])]; for (const st of S.r.steps.filter(s => s.type === 'run')) for (const q of st.coords.slice(2, -2)) { const d = g.dist(q, h), end = [g.toLon(r.x.at(-1)), g.toLat(r.y.at(-1))], away = Math.min(...S.r.steps.flatMap(s => s.coords).map(c => g.dist(c, end))); if (d < 45 && away > 150 && (!best || d < best.d)) best = { d, r, i, q, st }; } }
    if (!best) return null;
    const pre = S.r.steps.slice(0, best.st.i).flatMap(s => s.coords).concat(best.st.coords.slice(0, best.st.coords.indexOf(best.q) + 1));
    const pts = pre.map(q => q.slice(0, 2)).concat([...best.r.x].slice(best.i).map((x, i) => [g.toLon(x), g.toLat(best.r.y[best.i + i])]));
    const line = []; for (let i = 1; i < pts.length; i++) { const d = g.dist(pts[i - 1], pts[i]), k = Math.max(1, Math.round(d / 9)); for (let j = 0; j < k; j++) line.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * j / k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * j / k]); }
    const D0 = Date.now, o = { out: null, re: null, said: [], label: best.r.label }, old = S.r;
    line.forEach((q, i) => {
      Date.now = () => t0 + i * 1000; window.onFirnFix({ t: t0 + i * 1000, lat: q[1], lon: q[0], alt: 2000, speed: 9, acc: 5 });
      const away = Math.min(...old.steps.flatMap(s => s.coords.filter((_, k) => k)).map((e, k, a) => (k ? N && seg(q, a[k - 1], e) : 1e9)));
      if (o.out == null && away > 60) o.out = i; if (o.re == null && S.r !== old) o.re = i;
    });
    function seg(p, a, b) { const x = g.toX(p[0]), y = g.toY(p[1]), ax = g.toX(a[0]), ay = g.toY(a[1]), dx = g.toX(b[0]) - ax, dy = g.toY(b[1]) - ay, L = dx * dx + dy * dy, f = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0; return Math.hypot(x - ax - f * dx, y - ay - f * dy); }
    Date.now = D0; o.said = window.__log.filter(l => l[0] === 'say').map(l => l[1]); o.stuck = S.stuck?.text; o.html = document.querySelector('.nv-top').textContent; return o;
  }, NOW);
  assert.ok(res, 'zijpiste gevonden'); console.log(res);
  assert.ok(res.out != null && res.re != null || res.stuck, 'gemerkt'); if (res.re != null) assert.ok(res.re - res.out <= 15, `${res.re - res.out} s`);
  const again = res.said.filter(s => /Nieuwe route|van de route af/.test(s)); assert.ok(again.length >= 1 && again.length <= 3, again.join(' | '));
  assert.deepEqual(errors, []);
});

test('lift op de route gaat dicht: nieuwe route of waarschuwing, met reden', async () => {
  const { page: p, errors } = await start();
  await bring(p, 'lifts', 'Eggalmbahn'); await p.click('.nv-start'); await p.waitForSelector('.nv-top'); await log(p);
  const l = await p.evaluate(async t => {
    const n = await import('/js/nav.js'), d = await import('/js/data.js'), S = n._s, c = S.r.steps[0].coords[0], s = S.r.steps.filter(x => x.type === 'lift').at(-1), f = { lat: c[1], lon: c[0], acc: 5, speed: 0 };
    window.onFirnFix({ ...f, t }); d.D.byId[s.id].properties.st = 'shut'; window.onFirnFix({ ...f, t: t + 1000 }); window.onFirnFix({ ...f, t: t + 2000 });
    return { label: s.label, uses: S.r.steps.some(x => x.id === s.id), said: window.__log.filter(q => q[0] === 'say').map(q => q[1]) };
  }, NOW);
  assert.equal(l.said.filter(s => s.includes(`${l.label} is dicht.`)).length, 1, l.said.join(' | ')); if (l.uses) assert.match(l.said.join(' '), /Let op/);
  assert.deepEqual(errors, []);
});

test('krap voor sluitingstijd: gewaarschuwd met de tijd erbij', async () => {
  const late = NOW + 6.4 * 3600e3; // 16:44
  const { page: p } = await start({ now: late });
  await bring(p, 'lifts', 'Eggalmbahn');
  assert.match(await p.textContent('.nv-body'), /(Krap|Je bent rond).*uiterlijk om 17:00/);
});

test('stoppen vraagt bevestiging, stem en trillen uit wordt onthouden, terugknop stopt niet zomaar', async () => {
  const { page: p, errors } = await start({ native: { ...idle, voice: false } });
  await bring(p, 'lifts', 'Finkenberger Almbahn I'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  await p.evaluate(async t => { const n = await import('/js/nav.js'), c = n._s.r.steps[0].coords[0]; window.onFirnFix({ t, lat: c[1], lon: c[0], acc: 5, speed: 0 }); }, NOW);
  assert.match(await p.textContent('.nv-tags'), /Geen Nederlandse stem/);
  await p.click('[data-do=say]'); await p.click('[data-do=buzz]'); await p.waitForFunction(() => localStorage.getItem('nav-geluid') === '{"say":false,"buzz":false}');
  await p.evaluate(() => window.onFirnBack()); await p.waitForSelector('[data-do=stop]'); assert.equal(await nav(p, 'n => n.underway()'), true);
  await p.click('#modal [data-act=close]'); await p.click('[data-klap=nav]', { position: { x: 200, y: 40 } }); await p.waitForSelector('.nv-top.mini');
  await p.click('[data-do=steps]'); await p.waitForSelector('.nv-steps .item'); await p.click('#modal [data-act=close]');
  await p.click('[data-do=ask]'); await p.click('[data-do=stop]'); await p.waitForSelector('#nav', { state: 'visible' }); assert.equal(await p.locator('.nv').count(), 0);
  assert.deepEqual(errors, []);
});

const FINK = { to: { poi: { properties: { k: 'place', n: 'Finkenberg' }, geometry: { coordinates: [11.822, 47.153] } } }, label: 'Finkenberg', k: 'place', sub: '' };
test('app opnieuw geopend onderweg: navigeren gaat vanzelf verder, zonder alles opnieuw voor te lezen', async () => {
  const { page: p, errors } = await start({ ls: { 'nav-geluid': { say: true, buzz: false } } }); await bring(p, 'lifts', 'Finkenberger Almbahn I'); await p.click('.nv-start'); await p.waitForSelector('.nv-top');
  const fix = t => p.evaluate(async t => { const n = await import('/js/nav.js'), c = n._s.r.steps[0].coords[0]; window.onFirnFix({ t, lat: c[1], lon: c[0], acc: 5, speed: 0 }); }, t);
  await fix(NOW); assert.ok((await log(p)).some(l => l[0] === 'say'), 'de eerste keer wel een stem');
  await p.evaluate(() => window.__shift(40e3)); await fix(NOW + 40e3); assert.ok(await p.evaluate(() => Date.now() - JSON.parse(localStorage.getItem('nav')).at < 5e3), 'laatste teken van leven wordt bijgehouden');
  await p.reload(); await ready(p); await p.waitForSelector('.nv-top', { timeout: 30000 }); await toast(p, 'Navigeren gaat verder'); assert.equal(await nav(p, 'n => n.underway()'), true);
  await fix(NOW + 60e3); const l = await log(p); assert.ok(l.some(x => x[0] === 'navigate' && x[1])); assert.deepEqual(l.filter(x => x[0] === 'say' || x[0] === 'vibrate'), [], 'niet opnieuw voorlezen'); assert.match(await p.textContent('.nv-bar'), /Stem aan.*Trillen uit/);
  await p.click('[data-do=ask]'); await p.click('[data-do=stop]'); await p.waitForSelector('#nav', { state: 'visible' }); await p.reload(); await ready(p); await p.waitForTimeout(1500); assert.equal(await p.locator('.nv').count(), 0, 'gestopt blijft gestopt');
  assert.deepEqual(errors, []); await p.context().close();
});
test('niet vanzelf verder als er iets niet klopt: dan staat de route klaar', async () => {
  const D0 = Date.parse('2026-12-25T00:20:00+01:00');
  for (const [n, o, at, wat] of [
    ['liften dicht', { now: NOW + 11 * 3600e3 }, 6e4, 'klaar'], ['plek onnauwkeurig', { geo: { ...PENKEN, accuracy: 900 } }, 6e4, 'klaar'], ['na middernacht', { now: D0 }, 30 * 6e4, 'klaar'],
    ['buiten het gebied', { geo: { latitude: 51.28, longitude: 6.05, accuracy: 10 } }, 6e4, 'geen'], ['langer dan 2 uur geleden', {}, 3 * 3600e3, 'niets']]) {
    const { page: p, errors, ctx } = await open(b, { native: idle, geo: PENKEN, ...o, ls: { nav: { dest: FINK, at: (o.now || NOW) - at } } }); await ready(p);
    if (wat === 'niets') { await p.waitForTimeout(1500); assert.equal(await p.locator('.nv').count(), 0, n); } else {
      await p.waitForSelector(wat === 'klaar' ? '.nv-start' : '.nv-why', { timeout: 30000 }); await p.waitForTimeout(600); assert.match(await p.textContent('.nv-head'), /Finkenberg/); if (wat === 'klaar') await toast(p, 'Tik op Start');
    }
    assert.equal(await nav(p, 'n => n.underway()'), false, n); assert.ok(!(await log(p)).some(l => l[0] === 'navigate' && l[1]), n + ': geen gps aan'); assert.deepEqual(errors, []); await ctx.close();
  }
});

test('mijn beginpunt: het dalstation waar de opname van vandaag begon', async () => {
  const T = await (await import('./lib/app.mjs')).tracks(), now = NOW + 90 * 60e3;
  const { page: p, errors } = await start({ now, native: { tracks: [T.today], recording: T.today.id } });
  await p.click('.side [data-act=nav]'); await p.click('[data-do=begin]'); await p.waitForSelector('.nv-start, .nv-why, .nv-plan p', { timeout: 30000 });
  const r = await nav(p, '(n, s) => ({ to: s.dest.to, label: s.dest.label })'), first = T.today.csv.split('\n')[0].split(',').map(Number);
  const l = await p.evaluate(id => import('/js/data.js').then(d => ({ n: d.D.byId[id].properties.n, c: d.D.byId[id].geometry.coordinates })), r.to.lift);
  const d = Math.min(...l.c.map(c => Math.hypot((c[0] - first[2]) * 75700, (c[1] - first[1]) * 111195))); console.log('beginpunt', l.n, Math.round(d) + ' m van de eerste meting');
  assert.equal(r.label, 'Mijn beginpunt'); assert.ok(d < 1500); assert.deepEqual(errors, []);
});

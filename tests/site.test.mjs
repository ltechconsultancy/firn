// De website: gebouwd met site/bouw.sh, achter een kleine server met de CSP uit site/LEESMIJ.md en een slot met een cookie.
// Draaien: node --test tests/site.test.mjs    (SCHERMEN=1 bewaart ook schermafbeeldingen)
import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { launch, NOW, ready } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
import { ride } from './lib/rit.mjs';

const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', geojson: 'application/json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', ttf: 'font/ttf', pbf: 'application/x-protobuf', webmanifest: 'application/manifest+json' };
const CSP = /^Content-Security-Policy: (.+)$/m.exec(fs.readFileSync(path.join(ROOT, 'site/LEESMIJ.md'), 'utf8'))[1];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'firn-site-')), WEB = path.join(tmp, 'web'), DOEL = path.join(tmp, 'doel');
const bouw = () => execFileSync('sh', [path.join(ROOT, 'site/bouw.sh'), WEB, DOEL, 'https://voorbeeld.test'], { encoding: 'utf8' });
const versie = () => /data-site="(\w+)"/.exec(fs.readFileSync(path.join(DOEL, 'index.html'), 'utf8'))[1];
let b, srv, poort = 0, slot = false, log = [];
const start = () => new Promise(ok => {
  srv = http.createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(DOEL, p === '/' ? 'index.html' : p), dir = !fs.existsSync(f) || fs.statSync(f).isDirectory();
    const toe = !slot && /toegang=ja/.test(q.headers.cookie || ''), s = !toe ? 401 : dir ? 404 : 200; log.push([s, p]);
    r.writeHead(s, { 'Content-Type': s === 200 ? MIME[f.split('.').pop()] || 'text/plain' : MIME.html, 'Content-Security-Policy': CSP, 'Cache-Control': p.startsWith('/v/') && s === 200 ? 'private, max-age=31536000, immutable' : 'no-cache' });
    r.end(s === 200 ? fs.readFileSync(f) : s === 401 ? '<h1>Alleen met uitnodiging</h1>' : 'niets');
  }).listen(poort, '127.0.0.1', () => { poort = srv.address().port; ok(); });
});
const stop = () => new Promise(ok => { srv.closeAllConnections(); srv.close(ok); });
before(async () => { fs.cpSync(path.join(ROOT, 'web'), WEB, { recursive: true }); bouw(); await start(); b = await launch(); });
after(async () => { await b?.close(); await stop().catch(() => {}); fs.rmSync(tmp, { recursive: true, force: true }); });
afterEach(async () => { for (const c of b?.contexts() || []) await c.close(); });

const TEL = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, PC = { viewport: { width: 1440, height: 900 } }, TABLET = { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true };
async function open(o = TEL, { hash = '', ls = {}, now = NOW, plek = [11.8006, 47.1705] } = {}) {
  const ctx = await b.newContext({ ...o, locale: 'nl-NL', timezoneId: 'Europe/Vienna', permissions: ['clipboard-read', 'clipboard-write'] }), url = `http://127.0.0.1:${poort}/`, errors = [];
  await ctx.addCookies([{ name: 'toegang', value: 'ja', url, httpOnly: true, sameSite: 'Lax' }]);
  await ctx.route(u => u.hostname !== '127.0.0.1', r => {
    const u = new URL(r.request().url()), m = /json\/at\/(.+?)(\.details)?\.json$/.exec(u.pathname), n = m ? `${m[2] ? 'lrd' : 'lr'}_${m[1]}.json` : u.pathname.includes('CAAML') ? 'avalanche.json' : u.pathname.includes('stations') ? 'stations.geojson' : u.host === 'api.open-meteo.com' && !/sunshine|hourly=snowfall&/.test(u.search) ? 'meteo.json' : null;
    return n ? r.fulfill({ body: fs.readFileSync(path.join(ROOT, 'tests/live', n)), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } }) : r.abort();
  });
  await ctx.addInitScript(({ now, ls, plek }) => {
    const D0 = Date, off = now - D0.now(); let meer = 0;
    window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(D0.now() + off + meer); } static now() { return D0.now() + off + meer; } };
    if (!localStorage.getItem('__init')) { localStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, JSON.stringify(v)); }
    // nagebootste gps, stem, trillen en schermslot
    const W = new Map(); let nr = 0, last = { lon: plek[0], lat: plek[1], speed: 0, acc: 5 };
    const pos = f => ({ timestamp: Date.now(), coords: { latitude: f.lat, longitude: f.lon, altitude: f.alt ?? null, accuracy: f.acc, speed: f.speed ?? null, heading: f.speed ? f.dir ?? null : NaN } });
    Object.defineProperty(navigator, 'geolocation', { value: { watchPosition(ok) { W.set(++nr, ok); setTimeout(() => W.get(nr)?.(pos(last)), 20); return nr; }, clearWatch(i) { W.delete(i); }, getCurrentPosition(ok) { setTimeout(() => ok(pos(last)), 20); } } });
    window.__gps = W; window.__rij = l => { for (const f of l) { meer += 1000; last = f; for (const ok of W.values()) ok(pos(f)); } };
    window.__zei = []; window.__tril = []; window.__wakker = 0;
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'en-US', localService: true }, { lang: 'nl-NL', localService: false }, { lang: 'nl_NL', localService: true, name: 'eigen' }], cancel() {}, speak(u) { if (u.volume !== 0) window.__zei.push([u.text, u.voice?.name, u.lang]); }, addEventListener() {} } });
    navigator.vibrate = p => { window.__tril.push(p); return true; };
    Object.defineProperty(navigator, 'wakeLock', { value: { async request() { window.__wakker++; return { release: async () => { window.__wakker--; }, addEventListener() {} }; } } });
  }, { now, ls, plek });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load|net::/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() === 404) errors.push('404 ' + r.url()); });
  await page.goto(url + hash, { timeout: 90000 }); await ready(page);
  return { ctx, page, errors, url };
}
const mod = (p, n, f, a) => p.evaluate(`import('/v/${versie()}/js/${n}.js').then(m => (${f})(m, ${JSON.stringify(a ?? null)}))`); // als tekst: de CSP laat eval terecht niet toe
const plaat = async (p, n) => { if (process.env.SCHERMEN) { await p.waitForTimeout(1500); await p.screenshot({ path: path.join(ROOT, 'screenshots', n) }); } };
const bewaard = p => p.waitForFunction(v => caches.open('firn-site').then(c => c.keys()).then(k => k.some(q => q.url.endsWith('blad-' + v))), versie(), { timeout: 60000, polling: 300 });
/** Zichtbare blokken die over elkaar heen liggen. */
const botst = (p, l) => p.evaluate(l => { const R = l.map(s => [s, [...document.querySelectorAll(s)].find(e => e.checkVisibility())]).filter(x => x[1]).map(([s, e]) => [s, e.getBoundingClientRect()]), o = []; R.forEach(([a, x], i) => R.slice(i + 1).forEach(([c, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2) o.push(a + ' ' + c); })); return o; }, l);

test('navigeren in de browser: van Start tot aankomst, stem staat uit en gaat aan met een tik', async () => {
  const { page: p, errors } = await open(TEL, { hash: '#kaart/lift-' + JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/lifts.geojson'))).features.find(f => f.properties.n === 'Finkenberger Almbahn I').properties.id });
  await p.waitForSelector('#sheet [data-do=here]'); assert.match(await p.textContent('#sheet h2'), /Finkenberger Almbahn I/); await plaat(p, '240-site-telefoon-kaartje.png');
  await p.click('#sheet [data-do=here]'); await p.waitForSelector('.nv-start');
  assert.match(await p.textContent('.nv-plan'), /scherm uit.*stopt navigeren in een browser.*Android-app/s); await plaat(p, '241-site-telefoon-route.png');
  const steps = await mod(p, 'nav', 'n => n._s.r'), rit = ride(steps, 0);
  await p.click('.nv-start'); await p.waitForFunction(() => __wakker === 1 && __gps.size === 1);
  const half = Math.floor(rit.length / 3); for (let i = 0; i < half; i += 20) await p.evaluate(l => __rij(l), rit.slice(i, Math.min(half, i + 20)));
  assert.deepEqual(await p.evaluate(() => __zei), [], 'stem staat standaard uit'); assert.match(await p.textContent('.nv-bar'), /Stem uit/); await plaat(p, '242-site-telefoon-onderweg.png');
  await p.click('.nv-bar [data-do=say]'); await p.waitForFunction(() => __zei.length === 1); assert.deepEqual(await p.evaluate(() => __zei[0]), ['Stem aan.', 'eigen', 'nl-NL'], 'alleen een stem op het toestel zelf');
  for (let i = half; i < rit.length; i += 20) await p.evaluate(l => __rij(l), rit.slice(i, i + 20));
  await p.waitForFunction(() => /Je bent er/.test(document.querySelector('.nv-top')?.textContent || ''));
  const zei = await p.evaluate(() => __zei.map(x => x[0]).join(' ')); assert.match(zei, /Je bent er|bestemming/i); assert.ok(await p.evaluate(() => __tril.length > 1));
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('nav-geluid')).say), true, 'onthouden');
  await p.click('[data-do=close]'); await p.waitForFunction(() => __wakker === 0 && __gps.size === 0); // gps en scherm weer vrij
  assert.deepEqual(errors, []);
});

test('van de route af: melding, nieuwe route en geen dode knoppen', async () => {
  const { page: p, errors } = await open(TEL, { ls: { 'nav-geluid': { say: true, buzz: true } } });
  await mod(p, 'kaart', "(k, n) => k.acts.nav({ dataset: { do: 'open' } })"); await p.click('[data-do=search]'); await p.fill('#q', 'horberg'); await p.click('#res button'); await p.waitForSelector('.nv-start');
  const r = await mod(p, 'nav', 'n => n._s.r'), rit = ride(r, 0); await p.click('.nv-start'); await p.waitForFunction(() => __gps.size === 1);
  const k = rit.findIndex(x => r.steps[x.step].type === 'run'), l = rit.slice(0, k + 25); for (let i = 0; i < l.length; i += 25) await p.evaluate(q => __rij(q), l.slice(i, i + 25));
  const e = l.at(-1); await p.evaluate(q => __rij(q), Array.from({ length: 25 }, (_, i) => ({ ...e, lon: e.lon + .00012 * i, lat: e.lat + .0001 * i })));
  assert.match(await p.evaluate(() => __zei.map(x => x[0]).join(' ')), /van de route af|Nieuwe route/); assert.equal(await mod(p, 'nav', 'n => n.underway()'), true);
  assert.deepEqual(errors, []);
});

test('geen opnameknoppen, wel de app en eerlijke uitleg', async () => {
  const { page: p, errors } = await open();
  assert.deepEqual(await p.locator('#nav button').allTextContents(), ['Kaart', 'Sneeuw']);
  for (const h of ['opnemen', 'dagen', 'melding', 'volgen']) { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(80); assert.ok(await p.isVisible('.top'), h); }
  await p.evaluate(() => { location.hash = 'info'; }); await p.waitForSelector('#sitevak h2');
  assert.equal(await p.getAttribute('a[href$="/firn/releases/latest"]', 'href'), 'https://github.com/ltechconsultancy/firn/releases/latest');
  const kop = await p.evaluate(() => ({ t: document.title, og: document.querySelector('meta[property="og:image"]').content, m: document.querySelector('link[rel=manifest]').crossOrigin }));
  assert.deepEqual(kop, { t: 'Firn, skikaart Zillertal', og: 'https://voorbeeld.test/og.jpg', m: 'use-credentials' });
  await bewaard(p); await p.waitForFunction(() => /Bewaar voor offline/.test(document.querySelector('#sitevak').textContent) || (dispatchEvent(new Event('firn.legenda')), false), null, { polling: 500 }); await plaat(p, '243-site-telefoon-legenda.png');
  assert.deepEqual(errors, []);
});

test('offline: de app, de kaart en een route zonder server', async () => {
  const { page: p, errors, url } = await open(); await bewaard(p); await p.waitForTimeout(1500); await stop();
  try {
    await p.goto(url + '#kaart'); await ready(p); await p.waitForFunction(() => document.querySelector('.low')?.textContent.includes('OpenStreetMap'));
    assert.ok(await mod(p, 'app', 'a => a._map().queryRenderedFeatures({ layers: ["run"] }).length') > 20, 'pisten op de kaart');
    await mod(p, 'kaart', "k => k.acts.nav({ dataset: { do: 'open' } })"); await p.waitForSelector('.nv-quick');
    assert.ok(await mod(p, 'bus', 'm => m.load().then(x => x.haltes.length)') > 10); assert.deepEqual(errors, []);
  } finally { await start(); }
});

test('nieuwe versie staat er meteen na herladen, en oude bestanden gaan weg', async () => {
  const { page: p, errors } = await open(); await bewaard(p); const oud = versie();
  fs.appendFileSync(path.join(WEB, 'js/ui.js'), '\nexport const PROEF = 2;\n'); bouw(); assert.notEqual(versie(), oud); log = [];
  await p.reload(); await ready(p);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.site), versie()); assert.equal(await mod(p, 'ui', 'm => m.PROEF'), 2);
  await bewaard(p); assert.ok(!log.some(x => x[1].includes('runs.geojson')), 'wat gelijk bleef komt niet opnieuw van internet'); assert.deepEqual(errors, []);
});

test('toegang ingetrokken: niets van 401 bewaard, en de bewaarde app opent niet meer', async () => {
  const { page: p, ctx } = await open(); await bewaard(p); await p.waitForFunction(() => navigator.serviceWorker.controller);
  slot = true;
  try {
    await p.goto(p.url().split('#')[0]); assert.match(await p.textContent('body'), /Alleen met uitnodiging/);
    assert.deepEqual(await p.evaluate(() => caches.keys()), []);
    await stop(); await assert.rejects(p.goto(`http://127.0.0.1:${poort}/`), /ERR_/, 'ook daarna offline niet meer'); await start();
  } finally { slot = false; }
  const q = await ctx.newPage(); await q.goto(`http://127.0.0.1:${poort}/`); await ready(q); await bewaard(q); await ctx.close(); // weer uitgenodigd: alles komt terug
});

test('computer en tablet: paneel naast de kaart, niets over elkaar, toetsen en deelbare link', async () => {
  const { page: p, errors } = await open(PC), blok = ['#map', '#nav', '.top', '#sheet', '#zijvak', '.nv-plan', '.nv-top', '.nv-low', '.page', '#modal'], over = ['.side', '.low .osm', '.low .chip', '#zoomknop'];
  const goed = async w => { assert.deepEqual(await botst(p, blok), [], w); assert.deepEqual(await botst(p, over), [], w); };
  await p.waitForSelector('#zijvak .item'); await goed('kaart'); await plaat(p, '244-site-computer-kaart.png');
  await p.keyboard.press('/'); await p.waitForSelector('#q'); await p.keyboard.type('harakiri'); await p.waitForSelector('#res .item'); await p.keyboard.press('Enter'); await p.waitForSelector('#sheet h2'); await goed('kaartje');
  await p.waitForTimeout(900); await plaat(p, '245-site-computer-kaartje.png');
  await p.click('#sheet [data-act=deellink]'); await p.waitForFunction(() => /gekopieerd/.test(document.querySelector('#toast').textContent)); const link = await p.evaluate(() => navigator.clipboard.readText()); assert.match(link, /#kaart\/piste-\w{10}$/);
  await p.keyboard.press('Escape'); assert.equal(await p.isVisible('#sheet'), false);
  const z = await mod(p, 'app', 'a => a._map().getZoom()'); await p.mouse.move(900, 450); await p.mouse.wheel(0, -400); await p.waitForTimeout(700); assert.ok(await mod(p, 'app', 'a => a._map().getZoom()') > z, 'scrollen zoomt');
  await p.click('.side [data-act=layers]'); await p.waitForSelector('.lagen'); await goed('lagen'); await plaat(p, '246-site-computer-lagen.png'); await p.keyboard.press('Escape');
  await p.click('[data-go=sneeuw]'); await p.waitForSelector('.page .card'); assert.ok(await p.isVisible('#map canvas')); await goed('sneeuw'); await plaat(p, '247-site-computer-sneeuw.png');
  await p.goto(link.split('#')[0] + `#kaart/naar~${/piste-(\w+)/.exec(link)[1]}~${await mod(p, 'data', "d => d.D.lifts.find(f => f.properties.n === '6er Knorren' || f.properties.n === 'Horbergbahn').properties.id")}_bottom~alles`);
  await p.waitForSelector('.nv-start'); await goed('route'); await p.waitForTimeout(900); await plaat(p, '248-site-computer-route.png');
  assert.deepEqual(errors, []);
  const t = await open(TABLET); assert.deepEqual(await botst(t.page, ['.top', '.side', '.low', '#nav']), []); await plaat(t.page, '249-site-tablet.png');
});

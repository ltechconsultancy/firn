// Start de app zoals de WebView dat doet: https://firn.local uit web/, live bronnen uit tests/live.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { env, ROOT } from './env.mjs';
import { skidag, DAGEN } from './skidag.mjs';
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', geojson: 'application/json', json: 'application/json', webp: 'image/webp', ttf: 'font/ttf', pbf: 'application/x-protobuf' };
// zelfde CSP als android/.../Assets.java
const CSP = "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'self'";
export const NOW = Date.parse('2026-12-25T10:20:00+01:00'); // vlak na de bewaarde live data
export const NOON = Date.parse('2026-12-25T12:32:00+01:00'); // bij de middagdata: sneeuwkaart, weer per uur, stations
// meteo.json (ook in middag/): 15 weerplekken, op 27-12-2026 opgehaald voor 25 t/m 28 december; 'current' is daar het uur 10 en 12 uit dezelfde reeks.
export const DEVICE = {
  model: 'Xiaomi 15T', android: '15', perm: { location: true, notify: true }, battery: { pct: 78, charging: false, unrestricted: true }, storageFreeMb: 143360,
  recorder: { mode: 'gewoon', why: 'scherm', proven: true, off: false, bundledPct: 82 },
  compass: { heading: 47, error: 12 },
  gnss: { enabled: true, satsSeen: 34, satsUsed: 21, dualFreq: true, acc: 3.8 },
  sensors: { pressure: null, accelerometer: { name: 'bmi3xy', value: 9.8 }, gyroscope: { name: 'bmi3xy', value: 0.02 }, magnetometer: { name: 'ak0991x', value: 47 }, stepCounter: { name: 'step', value: null, needsPermission: true } },
  lastRecording: { id: '1', points: 23391, expected: 23410, longestGapS: 3, battery: { pctPerHour: 5.2, mAhPerHour: 286, awakePct: 41, screenOnMin: 34, tempMinC: -4, charged: false } },
};
export const BARO = { ...DEVICE, model: 'Testtoestel met barometer', sensors: { ...DEVICE.sensors, pressure: { name: 'bmp5xy', value: 801.4 } }, recorder: { mode: 'gewoon', why: 'los', proven: false, off: true, bundledPct: 0 }, lastRecording: { ...DEVICE.lastRecording, longestGapS: 412, points: 20110 }, battery: { pct: 78, charging: false, unrestricted: false } };

let E;
export async function tracks() {
  E ||= await env();
  const day = (d, h, m) => Date.UTC(2026, 11, d, h, m);
  const mk = (k, start, extra) => ({ id: String(start), csv: skidag(E, { ...DAGEN[k], start, ...extra }).csv });
  return { today: mk('mayrhofen', day(25, 7, 25), { seed: 11 }), old: [mk('mayrhofen', day(24, 7, 42)), mk('hintertux', day(23, 7, 55)), mk('arena', day(22, 8, 5))] };
}
export async function launch() { return chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); }

/** tz: tijdzone van de telefoon. geo: null = plek geweigerd. net(url): 'hang' = komt nooit aan, een getal = foutcode, een tekst = dat antwoord; anders het bewaarde antwoord.
 * opt: { dark, native: {tracks, recording, device} | null, live: true|false, now, bars, scale, ls, seen: [], bron: { sleutel: tekst } } (bron: pagina's van skigebieden, mag tijdens de test veranderen) */
export async function open(browser, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 394, height: 853 }, deviceScaleFactor: opt.scale || 1, isMobile: true, hasTouch: true, colorScheme: opt.dark ? 'dark' : 'light', locale: 'nl-NL', timezoneId: opt.tz || 'Europe/Vienna', geolocation: opt.geo || { latitude: 47.1656, longitude: 11.8145, accuracy: 5 }, permissions: opt.geo === null ? [] : ['geolocation'] });
  const page = await ctx.newPage(), seen = opt.seen || [], errors = [];
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET|ERR_FAILED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.protocol === 'blob:' || u.protocol === 'data:') return r.continue();
    if (u.host === 'firn.local') {
      if (u.pathname.startsWith('/bron/')) return r.fulfill({ body: opt.bron[u.pathname.slice(6)], contentType: 'text/plain; charset=utf-8' });
      const f = path.join(ROOT, 'web', decodeURIComponent(u.pathname));
      if (!f.startsWith(path.join(ROOT, 'web')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { errors.push('404 ' + u.pathname); return r.fulfill({ status: 404 }); }
      const ext = f.split('.').pop();
      return r.fulfill({ body: fs.readFileSync(f), contentType: MIME[ext] || 'application/octet-stream', headers: ext === 'html' ? { 'Content-Security-Policy': CSP } : {} });
    }
    seen.push(r.request().url());
    if (opt.live === false) return r.abort('internetdisconnected');
    const x = opt.net?.(r.request().url());
    if (x === 'hang') return;
    if (typeof x === 'number') return r.fulfill({ status: x, headers: { 'access-control-allow-origin': '*' } });
    if (typeof x === 'string') return r.fulfill({ body: x, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
    const noon = n => ((opt.now || NOW) >= NOON - 6e5 && fs.existsSync(path.join(ROOT, 'tests/live/middag', n)) ? 'middag/' + n : n); // antwoorden van 12:10 tot 12:30
    const live = n => r.fulfill({ body: fs.readFileSync(path.join(ROOT, 'tests/live', noon(n))), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
    const m = /json\/at\/(.+?)(\.details)?\.json$/.exec(u.pathname);
    if (m) return live(`${m[2] ? 'lrd' : 'lr'}_${m[1]}.json`);
    if (u.pathname.includes('CAAML')) return live('avalanche.json');
    if (u.pathname.includes('stations')) return live('stations.geojson');
    if (u.host === 'ensemble-api.open-meteo.com') return live('middag/vooruit.json');
    if (u.host === 'api.open-meteo.com') return live(u.searchParams.get('daily') === 'sunshine_duration' ? 'middag/zon.json' : u.searchParams.get('hourly') === 'snowfall' ? 'middag/grof.json' : 'meteo.json');
    if (u.host === 'dataset.api.hub.geosphere.at') { if (opt.geoFail) return r.fulfill({ status: 503 }); return live(u.pathname.includes('nwp') ? 'middag/nwp.json' : u.pathname.includes('nowcast') ? 'middag/nowcast.json' : 'middag/snowgrid.json'); }
    if (u.host === 'mapsneu.wien.gv.at') { const f = path.join(ROOT, 'tests/.cache/sat', u.pathname.split('/').slice(-3).join('_')); if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); const a = await fetch(u.href); if (!a.ok) return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } }); fs.writeFileSync(f, Buffer.from(await a.arrayBuffer())); } return r.fulfill({ body: fs.readFileSync(f), contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' } }); } // elke tegel één keer echt opgehaald
    errors.push('onbekend adres ' + u.href);
    return r.abort();
  });
  await page.addInitScript(({ now, bars, ls }) => { // klok verzetten (loopt gewoon door) en balken zoals Android ze doorgeeft
    const D0 = Date, off = now - D0.now();
    window.Date = class extends D0 { constructor(...a) { if (a.length) super(...a); else super(D0.now() + off); } static now() { return D0.now() + off; } };
    window.__shift = ms => { const o = window.Date.now; window.Date.now = () => o() + ms; };
    if (ls && !localStorage.getItem('__init')) { localStorage.setItem('__init', '1'); for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, JSON.stringify(v)); }
    if (bars) document.addEventListener('DOMContentLoaded', () => { const s = document.documentElement.style; s.setProperty('--sat', '40px'); s.setProperty('--sab', bars === 'knoppen' ? '48px' : '24px'); });
  }, { now: opt.now || NOW, bars: opt.bars ?? true, ls: opt.ls });
  if (opt.native) { await page.addInitScript(o => { window.__firn = o; }, { device: DEVICE, tracks: [], bron: Object.keys(opt.bron || {}), ...opt.native }); await page.addInitScript({ path: path.join(ROOT, 'tests/lib/nep_native.js') }); }
  await page.goto('https://firn.local/index.html' + (opt.hash || ''));
  return { ctx, page, errors, seen };
}
export const ready = p => p.waitForFunction(() => window.firnReady, null, { timeout: 90000 });
/** Statusbalk met camera-gaatje en navigatiebalk van Android, alleen voor de schermafbeelding. */
export async function shot(page, file, dark) {
  await page.evaluate(d => {
    const c = d ? '#fff' : '#000', b = document.createElement('div');
    b.id = '__bars'; b.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;font:600 14px system-ui,Roboto,sans-serif;color:' + c;
    b.innerHTML = `<div style="position:absolute;top:0;left:0;right:0;height:40px;display:flex;align-items:center;justify-content:space-between;padding:0 24px"><span>${new Date().toTimeString().slice(0, 5)}</span><span style="display:flex;gap:7px;align-items:center"><svg width="16" height="13" viewBox="0 0 16 13" fill="${c}"><path d="M0 9h3v4H0zM4.300 6h3v7h-3zM8.600 3h3v10h-3zM13 0h3v13h-3z"/></svg><span style="border:1.5px solid ${c};border-radius:3px;font-size:10px;padding:0 4px;line-height:13px">78</span></span></div><div style="position:absolute;top:9px;left:50%;margin-left:-11px;width:22px;height:22px;border-radius:50%;background:#000"></div>${getComputedStyle(document.documentElement).getPropertyValue('--sab').trim() === '48px' ? `<svg style="position:absolute;bottom:0;left:0" width="100%" height="48" viewBox="0 0 394 48" fill="#999"><rect x="108" y="17" width="14" height="14" rx="2"/><circle cx="197" cy="24" r="8"/><circle cx="197" cy="24" r="10.5" fill="none" stroke="#999" stroke-width="1.5"/><path d="M286 16v16l-14-8z"/></svg>` : `<div style="position:absolute;bottom:9px;left:50%;margin-left:-62px;width:124px;height:5px;border-radius:3px;background:${c}"></div>`}`;
    document.body.append(b);
  }, dark);
  await page.screenshot({ path: file, timeout: 120000 });
  await page.evaluate(() => document.getElementById('__bars').remove());
}

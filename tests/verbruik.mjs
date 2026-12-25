// Meetmiddel, geen KPI: hoeveel werk doet het webdeel tijdens een opname? Vergelijk twee mappen met hetzelfde script:
//   node tests/verbruik.mjs [map van het project]
// Geeft tellingen (beelden, bestanden naar de kaart, aanroepen, rekentijd), geen batterijverbruik.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2] || path.join(import.meta.dirname, '..'));
const { launch, open, ready, tracks, NOW } = await import(pathToFileURL(path.join(root, 'tests/lib/app.mjs')));
const b = await launch(), T = await tracks(), out = {};
const rows = T.today.csv.split('\n').map(l => l.split(','));
// een moment in de middag, met een afdaling bezig; en een lange stop
const find = (from, ok) => { for (let i = rows.findIndex(r => +r[0] > from); i < rows.length - 40; i++) if (rows.slice(i, i + 40).every(ok)) return +rows[i][0]; };
const ski = find(NOW + 4 * 3600e3, r => +r[5] > 4), still = find(NOW + 3600e3, r => +r[5] < 0.6);
const SECS = 24;
async function measure(name, opt, before) {
  const { page: p, ctx } = await open(b, { native: { tracks: [T.today, ...T.old], recording: T.today.id }, ...opt });
  await ready(p); await p.waitForTimeout(6000);
  if (before) await before(p, ctx);
  const cdp = await ctx.newCDPSession(p); await cdp.send('Performance.enable');
  const cpu = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await p.evaluate(async () => {
    const m = (await import('/js/app.js'))._map(), c = window.__n = { beelden: 0, naar_de_kaart_kB: 0, aanroepen: 0, dom: 0 };
    m.on('render', () => c.beelden++);
    for (const id of ['track', 'track-live', 'track-now']) { const s = m.getSource(id); if (s) { const o = s.setData.bind(s); s.setData = d => { c.naar_de_kaart_kB += JSON.stringify(d).length / 1024; return o(d); }; } }
    for (const k of ['state', 'readTrack']) { const o = FirnNative[k]; FirnNative[k] = (...a) => { c.aanroepen++; return o(...a); }; }
    new MutationObserver(l => { c.dom += l.length; }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const a = await cpu(); await p.waitForTimeout(SECS * 1000); const z = await cpu(), n = await p.evaluate(() => window.__n), per = 60 / SECS;
  out[name] = { ...Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Math.round(v * per)])), rekentijd_ms: Math.round((z.TaskDuration - a.TaskDuration) * 1000 * per) };
  await ctx.close();
}
const cam = { cam: { center: [11.8, 47.168], zoom: 13 } };
await measure('kaart, skiën', { now: ski, ls: cam });
await measure('kaart, stil', { now: still, ls: cam });
await measure('opnemen, skiën', { now: ski, hash: '#opnemen' });
await measure('scherm uit', { now: ski, ls: cam }, p => p.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }));
await b.close();
console.log(root, '(per minuut)'); console.table(out);

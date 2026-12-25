// Filmpje van één afdaling, beeld voor beeld getekend. Bewijst dus niet hoe snel het op het toestel loopt. Gebruik: node tests/filmpje.mjs [stuk] [snelheid] [uitvoer] [stap]
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, open, ready, tracks } from './lib/app.mjs';
import { ROOT } from './lib/env.mjs';
const [what = '37', speed = '4', out = path.join(ROOT, 'overzicht/terugkijken.mp4'), step = '1'] = process.argv.slice(2), FPS = 30, END = 3;
const b = await launch(), T = await tracks(), s = await open(b, { scale: 720 / 394, bars: false, native: { tracks: T.old, recording: null }, hash: `#terug/${T.old[0].id}/${what}` }), p = s.page;
await ready(p);
while (!await p.evaluate(() => import('/js/terugkijk.js').then(x => x._t()?.playing))) await p.waitForTimeout(200);
if (await p.evaluate(() => import('/js/terugkijk.js').then(x => x._t().speed)) !== +speed) await p.click(`[data-act=speed][data-n="${speed}"]`);
const dur = await p.evaluate(() => import('/js/terugkijk.js').then(async x => { const S = x._t(); x._hold(); S.mix = null; document.querySelector('#tk-play').innerHTML = (await import('/js/ui.js')).I.pause; S.map._fadeDuration = 0; const go = S.map.triggerRepaint, stil = () => {}; window.__f = async (f, end) => { S.map.triggerRepaint = go; if (end) { x._finish(); } x._frame(f, 1 / 30, !end && Math.round(f * 30) % 3 > 0); for (let i = 0; i < 40; i++) { await new Promise(r => { S.map.once('render', r); S.map.triggerRepaint(); }); if (S.map.areTilesLoaded()) break; } S.map.triggerRepaint = stil; S.map._frameRequest?.abort(); S.map._frameRequest = null; }; return S.R.dur; }));
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-vf', 'scale=720:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const n = Math.ceil(dur * FPS), all = n + END * FPS, t0 = Date.now();
for (let i = 0; i < all; i += +step) {
  await p.evaluate(([f, e]) => __f(f, e).then(() => 1), [i / FPS, i >= n && i - step < n]);
  const im = await p.screenshot({ timeout: 120000 });
  if (!ff.stdin.write(im)) await new Promise(r => ff.stdin.once('drain', r));
  if (i % 30 < +step) console.log(i, 'van', all, Math.round((Date.now() - t0) / 1000), 's');
}
ff.stdin.end(); await new Promise(r => ff.on('close', r));
console.log('klaar', out, s.errors); await b.close();

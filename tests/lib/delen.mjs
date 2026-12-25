// Hulp voor alles rond delen: testclips maken en bestanden uit de pagina halen.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { ROOT } from './env.mjs';
const DIR = path.join(ROOT, 'tests/.cache/clips');
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
/** Neutrale testvideo: vlak landschap in grijs, met klok en een piepje per seconde. made: tijd in de kop (ISO) of niets. */
export function clip(name, { w = 1920, h = 1080, s = 8, fps = 30, made = null, rot = 0, codec = 'libx264', sound = true } = {}) {
  const dir = path.join(DIR, [w, h, s, fps, rot, codec, +sound, (made || '').replace(/\W/g, '')].join('-')), out = path.join(dir, name); fs.mkdirSync(dir, { recursive: true }); if (fs.existsSync(out)) return out;
  const v = `gradients=s=${w}x${h}:r=${fps}:d=${s}:c0=0x8FA3B3:c1=0xDCE5EC:c2=0x6F808D:nb_colors=3:x0=0:y0=0:x1=${w}:y1=${h}:speed=0.02:seed=7`, m = Math.min(w, h) / 1080;
  const f = `drawbox=y=ih*0.62:h=ih*0.38:color=0xEFF4F8:t=fill,drawgrid=w=${Math.round(160 * m)}:h=${Math.round(160 * m)}:t=2:color=0x5E7488@0.35,drawtext=text='TESTVIDEO %{pts\\:hms}':fontsize=${Math.round(52 * m)}:fontcolor=0x3F4C59:x=(w-tw)/2:y=h*0.5`;
  const tmp = out + '.tmp.mp4';
  ff('-f', 'lavfi', '-i', v, ...(sound ? ['-f', 'lavfi', '-i', `sine=f=660:b=4:d=${s}:r=48000`] : []), '-vf', f, '-c:v', codec, ...(codec === 'libx264' ? ['-profile:v', 'high', '-bf', '2', '-g', '45'] : ['-tag:v', 'hvc1']), '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'veryfast', ...(sound ? ['-c:a', 'aac', '-b:a', '128k'] : []), ...(made ? ['-metadata', `creation_time=${made}`] : []), '-t', String(s), tmp);
  if (rot) { ff('-display_rotation', String(rot), '-i', tmp, '-c', 'copy', out); fs.unlinkSync(tmp); } else fs.renameSync(tmp, out);
  return out;
}
/** Haalt een Blob uit de pagina (expr is code die hem teruggeeft) en schrijft hem weg. */
export async function pull(page, expr, file) {
  const n = await page.evaluate(`(async () => { window.__pull = await (${expr}); return __pull.size; })()`), out = [];
  for (let a = 0; a < n; a += 3e6) out.push(Buffer.from(await page.evaluate(a => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(__pull.slice(a, a + 3e6)); }), a), 'base64'));
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.concat(out)); return n;
}
export const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', f]));
/** Decodeert alles; geeft de foutmeldingen terug (leeg = goed). */
export const decode = f => spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-']).stderr.toString();

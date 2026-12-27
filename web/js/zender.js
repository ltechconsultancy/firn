// Je plek delen met de groep vanuit de browser, zolang deze pagina open is. In de Android-app doet Volg.java dit, ook met het scherm uit.
import { D } from './data.js';
import { toX, toY } from './geo.js';
import { seal } from './volg-code.js';

const BAK = 'firn-deelt';
let on = null, watch = null, timer = null, last = null, slot = null;
/** null, of { until, name, eyes, failing, made }. */
export const state = () => (on ? { until: on.until, name: on.name, eyes: on.eyes, failing: on.fails > 0, made: on.made, web: true } : null);
const tell = () => dispatchEvent(new CustomEvent('firn.zender'));

/** Piste of lift binnen 25 m. */
function spot(lat, lon) {
  const x = toX(lon), y = toY(lat); let best = 25, f = null;
  for (const g of [...D.lifts, ...D.runs]) {
    if (g.geometry.type !== 'LineString') continue;
    const c = g.geometry.coordinates; let a = toX(c[0][0]), b = toY(c[0][1]);
    for (let i = 1; i < c.length; i++) {
      const u = toX(c[i][0]), v = toY(c[i][1]), dx = u - a, dy = v - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - a - t * dx, y - b - t * dy);
      if (d < best) { best = d; f = g; }
      a = u; b = v;
    }
  }
  const p = f?.properties;
  return p ? { l: p.k === 'lift', n: p.num || '', m: p.label, k: p.k === 'lift' ? p.t : p.c } : undefined;
}
function fix(p) {
  const c = p.coords, now = Date.now(), t = Math.abs(p.timestamp - now) > 3600e3 ? now : p.timestamp;
  if (!on || last && t < last.t || c.accuracy > 200 && last) return;
  last = { t, la: c.latitude, lo: c.longitude, ac: c.accuracy, al: c.altitude, h: c.speed > 1 && Number.isFinite(c.heading) ? c.heading : last?.h, v: Number.isFinite(c.speed) ? c.speed : null };
  const A = Math.round(c.latitude * 1e5), O = Math.round(c.longitude * 1e5), q = on.tail;
  if (!q || Math.hypot((A - q.A) * 1.11, (O - q.O) * .75) > 40) on.still = now;
  if (on.o.track && c.accuracy <= 60 && (!q || t - q.t >= 4000 && Math.hypot((A - q.A) * 1.11, (O - q.O) * .75) >= 10)) {
    let k = on.chunks.at(-1);
    if (!k || k.a.length >= 300) { on.chunks.push(k = { i: on.n++, t, a: [], new: true }); on.A = on.O = 0; }
    k.a.push(Math.round((t - k.t) / 1000), A - on.A, O - on.O, Number.isFinite(c.altitude) ? Math.round(c.altitude) : -999, on.o.speed && Number.isFinite(c.speed) ? Math.round(c.speed * 3.6) : -1);
    k.new = true; on.A = A; on.O = O; on.tail = { t, A, O };
  }
  if (!on.made || on.first) send();
}
const post = (what, b) => fetch(`${on.link.server}/api/${what}`, { method: 'POST', body: JSON.stringify(b), credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
async function send() {
  const my = on;
  clearTimeout(timer);
  if (!my || my.busy) return;
  if (Date.now() >= my.until) return stop('De gekozen tijd is om. Je plek is gewist.');
  my.busy = true;
  let ok = false, still = Date.now() - my.still > 180e3, every = my.eyes ? (still ? 30 : 7) : still ? 180 : 60;
  try {
    if (!my.made) {
      const r = await post('start', { life: my.until - Date.now(), web: true });
      if (r.status === 403) return stop('Je hebt geen toegang meer.');
      if (r.ok) { my.made = my.first = true; tell(); }
      ok = r.ok;
    }
    if (my.made && last && on === my) {
      const now = Date.now(), n = { s: now, t: last.t, la: +last.la.toFixed(5), lo: +last.lo.toFixed(5), ac: Math.round(last.ac), w: my.name, e: every, on: spot(last.la, last.lo) };
      if (Number.isFinite(last.al)) n.al = Math.round(last.al);
      if (Number.isFinite(last.h)) n.h = Math.round(last.h);
      if (my.o.speed && last.v != null && now - last.t < 30e3) n.v = Math.round(last.v * 3.6);
      if (still) n.st = 's';
      const todo = my.chunks.filter(k => k.new).slice(0, 20), t = [];
      for (const k of todo) { k.new = false; t.push([k.i, await seal(my.link, my.me, 't' + k.i, { t: k.t, a: k.a })]); }
      let r = null;
      try { r = await post('send', { n: await seal(my.link, my.me, 'n', n), t }); } finally { if (!r?.ok) for (const k of todo) k.new = true; }
      if (r.status === 404 || r.status === 403) return stop(r.status === 403 ? 'Je hebt geen toegang meer.' : 'Delen is gestopt, omdat Firn een tijd niet open was.');
      ok = r.ok;
      if (ok) { my.first = false; const b = await r.json(), was = my.eyes; my.eyes = b.eyes; my.chunks = my.chunks.filter((k, i) => k.new || i === my.chunks.length - 1); if (b.eyes !== was) tell(); }
    }
  } catch { ok = false; } finally { my.busy = false; }
  if (on !== my) return;
  const bad = my.fails > 0; my.fails = ok ? 0 : my.fails + 1;
  if (bad !== my.fails > 0) tell();
  every = my.eyes ? (still ? 30 : 7) : still ? 180 : 60;
  timer = setTimeout(send, my.fails ? Math.min(120e3, 8000 * 2 ** Math.min(4, my.fails)) : my.first ? 2000 : every * 1000);
}
async function awake() { try { const s = await navigator.wakeLock.request('screen'); if (on) slot = s; else s.release(); } catch { /* mag niet, of kan niet */ } }

/** link: { server, id, key } van de groep, me: id van dit toestel. deny() = geen toestemming voor de plek. */
export function start(link, me, name, until, o, deny) {
  if (!navigator.geolocation) return false;
  stop();
  on = { link, me, name, until, o, eyes: 0, fails: 0, made: false, first: true, busy: false, chunks: [], n: 0, A: 0, O: 0, still: Date.now(), tail: null }; last = null;
  sessionStorage.setItem(BAK, JSON.stringify({ name, until, o }));
  watch = navigator.geolocation.watchPosition(fix, e => { if (e.code === 1) { stop(); deny?.(); } }, { enableHighAccuracy: true, maximumAge: 5000 });
  awake(); send(); tell();
  return true;
}
/** Zelfde tabblad opnieuw geladen: gewoon verder, de balk laat het zien. */
export function resume(link, me) {
  let b; try { b = JSON.parse(sessionStorage.getItem(BAK)); } catch { return; }
  if (b && b.until > Date.now() + 60e3 && !on) start(link, me, b.name, b.until, b.o);
}
/** Stopt en wist op de server. why = waarom het vanzelf ging. */
export function stop(why) {
  const was = on;
  clearTimeout(timer); on = null; last = null;
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null; slot?.release?.().catch(() => {}); slot = null;
  sessionStorage.removeItem(BAK);
  if (!was) return;
  const go = (n = 0) => fetch(`${was.link.server}/api/stop`, { method: 'POST', body: '{}', credentials: 'same-origin', keepalive: true }).then(r => { if (r.status >= 500) throw 0; }).catch(() => n < 5 && !on && setTimeout(go, 5000 * 2 ** n, n + 1));
  go(); tell();
  if (why) dispatchEvent(new CustomEvent('firn.zender.uit', { detail: why }));
}
document.addEventListener('visibilitychange', () => { if (on && !document.hidden) { awake(); send(); } });

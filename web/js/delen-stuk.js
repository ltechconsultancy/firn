// Wat deel je? Alles over één dag, afdaling of race bij elkaar, en het tekenen van een afbeelding daarvan.
import { analyser } from './data.js';
import { hm, day as dayName } from './live.js';
import * as native from './native.js';
import * as L from './lagen.js';
import * as F from './film.js';
import * as dagen from './dagen.js';
import * as B from './delen-beeld.js';
import { Scene, ground, cables } from './delen-kaart.js';

/** what: 'dag', '13' (stuk van de dag) of '13~<dag>~<stuk>' (race tegen een andere rit). */
export async function piece(id, what = 'dag') {
  const T = await analyser(), { A } = await dagen.load(id), [i, id2, i2] = what.split('~');
  let c = F.clip(A, i === 'dag' ? 'dag' : +i) || F.clip(A, 'dag');
  if (!c) return null;
  const P = A.points;
  await ground(T, P);
  const d = { id, what, A, T, c, day: !c.seg };
  // sjablonen over één afdaling werken ook vanaf de dag: dan met de snelste
  const runs = A.segments.filter(s => s.type === 'run'), s = c.seg?.type === 'run' ? c.seg : runs.reduce((a, b) => (!a || b.top > a.top ? b : a), null);
  choose(d, s);
  if (id2 && s) {
    const O = id2 === id ? A : await T.run(T.parse(native.readTrack(id2, 0)), T), o = O.segments[+i2], g = o && F.race({ A, s }, { A: O, s: o });
    if (g) { await ground(T, O.points, o.i0, o.i1); const n = `${dayName(o.t0).replace(/^\S+ /, '')}, ${hm(o.t0)}`; d.race = { g, s: o, A: O, label: n, path: new F.Path(O, o.t0, o.t1).ground(T.dem) }; d.c = { ...c, a: Math.max(P.t[0], g.a0 - F.LEAD), b: g.a1 }; }
  }
  return d;
}
/** De afdaling waar het over gaat. */
export const choose = (d, s) => { d.seg = s; d.facts = s && F.facts(d.A, s); d.shot = null; };
/** Welke sjablonen kunnen bij dit stuk? */
export const kinds = d => ['dag', 'afdaling', 'top', 'hoogte', 'race', 'week'].filter(k => (k === 'race' ? !!d.race : k === 'afdaling' || k === 'top' ? !!d.seg : k === 'dag' || k === 'hoogte' || k === 'week' ? !d.race : true));

/** Skidagen rond deze dag, zolang er niet meer dan twee dagen tussen zit. Hooguit acht, met deze dag erbij. */
export async function week(id, step = () => {}) {
  const l = native.listTracks().filter(t => native.state().id !== t.id).sort((a, b) => a.id - b.id), at = l.findIndex(t => t.id === id), near = (a, b) => l[b].startedAt - l[a].startedAt < 3.2 * 864e5;
  let a = at, b = at; while (a > 0 && near(a - 1, a) && b - a < 7) a--; while (b < l.length - 1 && near(b, b + 1) && b - a < 7) b++;
  const days = [];
  for (let i = a; i <= b; i++) { const s = await dagen.daySum(l[i]); step(i - a, b - a + 1); if (s.runs) days.push({ id: l[i].id, t: l[i].startedAt, ...s, area: s.areas[0] || '' }); }
  const add = k => days.reduce((x, y) => x + y[k], 0);
  return days.length ? { days, sum: { drop: add('drop'), runs: add('runs'), dist: add('dist'), top: Math.max(...days.map(x => x.top)) } } : null;
}

const range = (A, a, b) => new F.Path(A, a, b, cables(A));
/** Kaart voor een afbeelding of video van dit stuk. all = de hele dag. */
export async function scene(d, all, w, h, dark, stop) {
  const c = d.race && !all ? { ...d.c } : all ? F.clip(d.A, 'dag') : F.clip(d.A, d.A.segments.indexOf(d.seg));
  const path = range(d.A, c.a, c.b).ground(d.T.dem);
  const s = await Scene.make({ A: d.A, T: d.T, seg: all ? null : d.seg, path, ghost: !all && d.race ? d.race.path : null, w, h, dark, stop });
  s.c = c; return s;
}
export const look = o => B.theme(o.dark, L.speeds().map(x => x[1]), L.purple());
/** Ruimte die de blokken innemen, in eenheden van 1080 breed. */
export const PAD = { '9:16': { t: 460, b: 1100 }, '4:5': { t: 214, b: 735 }, '1:1': { t: 214, b: 556 } };
/** Eén afbeelding als canvas. o: { kind, format, dark, name, mark } */
export async function still(d, o, stop = () => false) {
  const [w, h] = B.FORMATS[o.format], cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d'), c = look(o), x = { ...d, name: o.name || '', mark: o.mark !== false };
  await B.fonts();
  if (o.kind === 'week') { x.week = d.week ||= await week(d.id); if (!x.week) return null; }
  if (B.HASMAP[o.kind]) {
    const all = o.kind === 'dag', key = [all ? 'dag' : 'stuk', o.format, o.dark, L.look().route].join();
    if (d.shot?.key !== key) { // naam of merk aanpassen kost geen nieuwe kaart
      const s = await scene(d, all, w, h, o.dark, stop);
      try {
        if (stop()) return null;
        const m = Object.assign(document.createElement('canvas'), { width: w, height: h }), top = all ? null : s.path.at(d.A.points.t[d.seg.topI]);
        await s.shoot(s.fit(PAD[o.format]), m.getContext('2d'), w, h, 12000);
        d.shot = { key, m, pin: top && s.spot(top) };
      } finally { s.close(); }
    }
    x.map = d.shot.m; x.pin = d.shot.pin;
  }
  if (stop()) return null;
  B.draw(g, o.kind, w, h, c, x);
  return cv;
}

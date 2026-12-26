// De melding op de telefoon: wat de app weet doorgeven aan Android (Bridge.java), dat tekent en bewaart. Regels en namen: Area.java en Nav.java.
// Wordt ook geladen door ververs.html (knop Ververs in de melding), dus hier niets van het scherm of de kaart.
import { AREAS } from './names.js';
import * as live from './live.js';
import * as native from './native.js';

const cell = v => (v == null || v === false || Number.isNaN(v) ? '' : v === true ? '1' : String(v).replace(/[\t\n]/g, ' '));
/** Wat we van één skigebied weten, als regel met tabs. Elk getal met de tijd erbij: Android zegt niets wat te oud is. */
export function areaLine(a) {
  const r = live.resort(a), d = live.saved('lr_' + AREAS[a].lr)?.data, m = live.saved('meteo'), s = live.saved('stations')?.data[a], w = m?.data?.[a];
  const snow = s?.d24 != null ? [s.d24, s.t] : [d?.snow?.fresh, d?.t]; // gemeten door het meetstation, anders wat het skigebied zelf zegt
  return [a, AREAS[a].n, r?.lifts?.open, r?.lifts?.total, r?.slopes?.open, r?.slopes?.total, r?.lt, Math.max(r?.at || 0, live.look(a).at || 0) || null, r?.src, r?.stand, d?.hours?.[0], d?.hours?.[1], d?.season?.[0], d?.season?.[1], !!d?.odd,
    snow[0], snow[0] == null ? null : snow[1], d?.snow?.top, w?.temp == null ? null : Math.round(w.temp), w?.temp == null ? null : m.at].map(cell).join('\t');
}
let sent = null;
/** Na elke ophaalronde, en bij het openen. */
export function areas() {
  if (!native.canNote()) return;
  let mine = null; try { mine = JSON.parse(localStorage.getItem('area')); } catch { /* nog niet gekozen */ }
  const t = Object.keys(AREAS).sort((a, b) => (b === mine) - (a === mine)).map(areaLine).join('\n');
  if (t !== sent) { sent = t; native.noteAreas(t); }
}

/** Sneeuw en temperatuur haalt de app anders pas op bij Sneeuw. Zelfde grens: hooguit één keer per uur per bron. */
export async function weather() {
  if (!native.canNote()) return;
  await live.loadAll(['meteo', 'stations']); areas();
}

let on = false, line = null;
/** Navigatie: o = { k, t, m, ... } of null als er niet (meer) genavigeerd wordt. Lege waarden gaan niet mee. */
export function nav(o) {
  if (!native.canNote() || !o && !on) return;
  on = !!o;
  if (!o) { line = null; native.noteRoute(''); }
  native.note(o ? Object.entries(o).filter(([, v]) => v != null && v !== '' && !Number.isNaN(v)).map(([k, v]) => `${k}=${cell(v)}`).join('\n') : '');
}
/** De lijn van de hele route voor de kaartstrook, één keer per route (route.js). -> lengte in meters. */
export function route(r) {
  if (line?.r === r) return line.m;
  const pts = r.steps.flatMap(s => s.coords.map(c => [Math.round(c[1] * 1e5), Math.round(c[0] * 1e5)]));
  let m = 0; for (let i = 1; i < pts.length; i++) m += Math.hypot((pts[i][1] - pts[i - 1][1]) * .7555, (pts[i][0] - pts[i - 1][0]) * 1.11195);
  line = { r, m };
  if (native.canNote()) native.noteRoute(pts.map(p => p.join(',')).join(';'));
  return m;
}

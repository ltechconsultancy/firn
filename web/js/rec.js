// Lopende opname: leest het spoor bij en rekent af en toe de stand uit.
import * as native from './native.js';
import { analyser } from './data.js';

export const R = { id: null, byte: 0, A: null, stand: null, busy: false, at: 0, state: {} };
const reset = id => Object.assign(R, { id, byte: 0, A: null, stand: null, at: 0 });
export function pull() {
  const s = R.state = native.state();
  if (!s.recording) { if (R.id) reset(null); return s; }
  if (s.id !== R.id) reset(s.id);
  return s;
}
/** Nieuwe regels bijlezen en verwerken, hooguit elke 6 s. Geeft true als er een nieuwe stand is. */
export async function tick(force) {
  const s = pull();
  if (!s.recording || R.busy || !force && Date.now() - R.at < 6000) return false;
  R.busy = true;
  try {
    const T = await analyser(), id = R.id, stand = R.stand ||= new T.Stand(), txt = id ? native.readTrack(id, R.byte) : '';
    R.at = Date.now();
    if (!txt) return false; // niets nieuws, niets te rekenen
    R.byte += txt.length; // het spoorbestand is gewone ASCII: tekens = bytes
    const A = await stand.add(T.parse(txt), rows => T.run(rows, T));
    if (R.id !== id) return false;
    R.A = A;
    return true;
  } finally { R.busy = false; }
}
/** Hoogte op zeeniveau op de plek van de laatste meting. */
export async function altitude(fix) {
  if (!fix) return null;
  const { dem } = await analyser();
  await dem.load([fix.lon, fix.lat, fix.lon, fix.lat]);
  const z = dem.at(fix.lon, fix.lat), g = fix.alt == null ? NaN : fix.alt - (R.A?.points.geoid || 50);
  // in een lift hang je boven de grond, dan klopt de gps beter dan het hoogtemodel
  const last = R.A?.segments[R.A.segments.length - 1];
  return z === z && !(last?.type === 'lift' && g > z + 6) ? z : g === g ? g : null;
}

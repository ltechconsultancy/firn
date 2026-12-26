// Welke kant wijst de stip op? Alleen rekenen, geen scherm en geen sensoren (die staan in kompas.js).
// Rijd je, dan telt de koers van de gps: de telefoon kan in je zak zitten. Sta je stil of loop je, dan telt het kompas.
const rad = Math.PI / 180;
export const norm = d => ((d % 360) + 360) % 360;
/** a - b, tussen -180 en 180. */
export const diff = (a, b) => norm(a - b + 180) - 180;

const ON = 1.8, WALK = 1.3, OFF = 1.2; // m/s: vanaf ON rijd je en telt de gps, tot je onder OFF komt. Bij stevig lopen telt de gps alleen als er geen bruikbaar kompas is
const STAY = 3000; // zo lang langzaam voordat het kompas het overneemt: een korte stop of een bocht is geen stilstand
const OLD = 6000, OLD_COMPASS = 2500; // ms zonder nieuwe meting: dan weten we het niet meer
/** Zoveel graden mag het kompas ernaast zitten: smalle kegel, brede kegel (en pijl vanaf jou), alleen brede kegel, daarna niets. */
const BANDS = [20, 32, 45], MARGIN = 6;

/** Kijkrichting uit alpha, beta en gamma van de browser; plat, schuin en rechtop, zonder sprong ertussen. angle = schermrotatie. Zelfde regel als Heading.java. */
export function tilt(alpha, beta, gamma, angle = 0) {
  const cA = Math.cos(alpha * rad), sA = Math.sin(alpha * rad), cB = Math.cos(beta * rad), sB = Math.sin(beta * rad), cG = Math.cos(gamma * rad), sG = Math.sin(gamma * rad);
  const turn = ([a, b, c]) => { const x = cG * a + sG * c, z = -sG * a + cG * c, y = cB * b - sB * z; return [cA * x - sA * y, sA * x + cA * y]; };
  const up = turn([Math.sin(angle * rad), Math.cos(angle * rad), 0]), back = turn([0, 0, -1]), e = up[0] + back[0], n = up[1] + back[1];
  return Math.hypot(e, n) < .15 ? null : norm(Math.atan2(e, n) / rad);
}
/** Meting van de browser: { h, acc } vanaf het magnetische noorden, of null als hij het noorden niet kent. acc null = zegt de browser niet. */
export function fromEvent(e, angle = 0) {
  if (e.webkitCompassHeading >= 0) return { h: norm(e.webkitCompassHeading + angle), acc: e.webkitCompassAccuracy < 0 ? 180 : e.webkitCompassAccuracy ?? null };
  if (e.type !== 'deviceorientationabsolute' && !e.absolute || e.alpha == null) return null;
  const h = tilt(e.alpha, e.beta || 0, e.gamma || 0, angle);
  return h == null ? null : { h, acc: null };
}
const metres = (a, b) => [(b.lon - a.lon) * 111320 * Math.cos(a.lat * rad), (b.lat - a.lat) * 111195];
const ok = v => v != null && Number.isFinite(v);

export class Richting {
  constructor() { this.clear(); }
  clear() { Object.assign(this, { comp: null, raw: [], band: 3, pts: [], last: null, seen: -1e9, course: null, moving: false, fast: false, slow: null }); }

  /** Kijkrichting vanaf het echte noorden. acc = hoeveel graden hij ernaast kan zitten; null = onbekend, dan letten we op trillen. */
  compass(h, acc, t) {
    if (!ok(h)) return;
    if (acc == null) {
      this.raw.push(h); if (this.raw.length > 12) this.raw.shift();
      const shake = this.raw.length < 7 ? 0 : this.raw.slice(1).reduce((s, v, i) => s + Math.abs(diff(v, this.raw[i])), 0) / (this.raw.length - 1);
      acc = shake > 25 ? 90 : 28; // onbekend is nooit een smalle kegel
    }
    const old = this.comp, was = old && t - old.t < OLD_COMPASS ? this.band : 3;
    this.comp = { h: old && t - old.t < OLD_COMPASS ? norm(old.h + .5 * diff(h, old.h)) : norm(h), acc, t };
    const b = m => { const i = BANDS.findIndex(x => acc <= x + m); return i < 0 ? 3 : i; };
    this.band = b(0) <= was ? b(0) : Math.max(was, b(MARGIN)); // beter mag meteen, slechter pas als het echt slechter is
  }

  /** Eén gps-meting { t, lat, lon, speed, acc, dir, dirAcc }; at = wanneer hij binnenkwam. */
  gps(f, at) {
    if (f?.lat == null || f.t != null && f.t === this.last) return;
    this.last = f.t ?? null;
    const p = { t: f.t ?? at, lat: f.lat, lon: f.lon }, acc = f.acc || 0;
    if (acc > 50) return; // te onnauwkeurig: de oude koers loopt vanzelf af
    this.pts = this.pts.filter(q => p.t - q.t <= 12000 && q.t < p.t);
    // zonder koers of snelheid van de gps: uit de vorige plekken, als je ver genoeg verder bent
    const from = [...this.pts].reverse().find(q => Math.hypot(...metres(q, p)) >= Math.max(10, acc)), first = this.pts.find(q => p.t - q.t <= 8000);
    this.pts.push(p);
    let v = ok(f.speed) ? f.speed : first && p.t - first.t >= 2000 ? Math.hypot(...metres(first, p)) / (p.t - first.t) * 1000 : null;
    if (v == null) return;
    if (!ok(f.speed) && !from) v = 0; // gps-ruis op de plaats
    const [e, n] = from ? metres(from, p) : [], dir = ok(f.dir) && !(f.dirAcc > 45) ? f.dir : from ? Math.atan2(e, n) / rad : null;
    const live = this.riding(at), again = at - this.seen < OLD + 2000;
    this.seen = at;
    if (!again) return; // één losse meting (ver weg meet de telefoon om de paar minuten) is nog geen rit
    if (v >= (live ? OFF : WALK)) {
      if (dir == null) { if (!live) return; } else this.course = live ? norm(this.course + .7 * diff(dir, this.course)) : norm(dir);
      this.fast = live && this.fast || v >= ON; this.moving = true; this.slow = null;
    } else if (live) this.slow ??= at; else this.moving = false;
  }
  riding(t) { return this.moving && t - this.seen < OLD && (this.slow == null || t - this.slow < STAY); }
  /** Rijd je en gaat dat gewoon door? Dan mag het kompas uit. */
  steady(t) { return this.riding(t) && this.fast && this.slow == null; }
  usable(t) { return !!this.comp && t - this.comp.t < OLD_COMPASS && this.band < 3; }
  /** Er is een kompas, maar het klopt niet. */
  poor(t) { return !!this.comp && t - this.comp.t < OLD_COMPASS && this.band === 3; }

  /** { k: 'koers' | 'kompas', h: graden vanaf het noorden, wide: brede kegel, sure: goed genoeg voor een pijl vanaf jou }, of null: dan weten we het niet. */
  at(t) {
    if (this.riding(t) && (this.fast || !this.usable(t))) return { k: 'koers', h: this.course, wide: false, sure: true };
    if (this.usable(t)) return { k: 'kompas', h: this.comp.h, wide: this.band > 0, sure: this.band < 2 };
    return null;
  }
}

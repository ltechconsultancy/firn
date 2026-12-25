// Verborgen 3D-kaart op de maat van het beeld dat je deelt. Tekent beeld voor beeld, niet op de klok.
import { D } from './data.js';
import * as M from './map.js';
import * as F from './film.js';
import { idsOf } from './analyse.js';
import { TrackLayer } from './spoorlaag.js';
import { toLon, toLat } from './geo.js';

const CSS = 432; // zo breed is de kaart in css-px; tekst en lijnen zijn dan even groot als op je telefoon
const nap = ms => new Promise(r => setTimeout(r, ms));
export const cables = A => { const o = {}; for (const s of A.segments) if (s.type === 'lift' && D.byId[s.id]) o[s.id] = D.byId[s.id].geometry.coordinates; return o; };

export class Scene {
  /** w, h: beeldpunten. seg: het stuk waarvan de piste zijn kleur houdt, null = hele dag. path, ghost: F.Path met hoogte. */
  static async make({ A, T, seg = null, path, ghost = null, w, h, dark, stop = () => false }) {
    const s = new Scene(); Object.assign(s, { A, T, seg, path, w, h, H: CSS * h / w });
    const el = s.el = document.createElement('div');
    el.style.cssText = `position:fixed;left:-3000px;top:0;width:${CSS}px;height:${s.H}px;pointer-events:none`; el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
    const m = s.map = M.createMap(el, { camera: { center: [toLon(path.x[0]), toLat(path.y[0])], zoom: 13 }, padding: 0 });
    m.setPixelRatio(.25); m.setCenterClampedToGround(false); m._fadeDuration = 0;
    m.firnLook = { base: dark ? 'nacht' : 'winter' }; // het beeld heeft zijn eigen licht of donker, los van de telefoon
    M.restyle(m);
    await new Promise(r => m.once('style.load', r));
    if (stop()) return s;
    m.setTerrain({ source: 'dem3', exaggeration: F.EXAG }); if (m.terrain) m.terrain.meshSize = 64;
    s.focus(seg);
    if (ghost) { s.old = new TrackLayer(ghost, dark, true); m.addLayer(s.old); s.old.now = 1e9; }
    s.lay = new TrackLayer(path, dark, false, seg ? 1 : Math.max(1, Math.round(path.n / 5000))); m.addLayer(s.lay); s.lay.now = 1e9;
    return s;
  }
  focus(seg) { if (this.kept === seg && seg !== null) return; this.kept = seg; M.dim(this.map, idsOf(seg, D.runs)); }
  /** Camera neerzetten, wachten tot de kaart er helemaal is, en meteen op g tekenen. Verder dan `wait` ms wacht hij niet. */
  async shoot(c, g, w, h, wait = 4000) {
    const m = this.map, t0 = performance.now();
    this.place(c);
    if (!this.warm) { // eerste beeld: klein tekenen tot alles geladen is en de namen geplaatst zijn, dan pas groot
      for (let ok = 0; ok < 3 && performance.now() - t0 < wait; await nap(40)) { m.redraw(); ok = m.areTilesLoaded() && m.isStyleLoaded() !== false ? ok + 1 : 0; }
      m.setPixelRatio(this.w / CSS); this.warm = true;
    }
    for (;;) { m.redraw(); if (m.areTilesLoaded() || performance.now() - t0 > wait) break; await nap(6); }
    g.drawImage(m.getCanvas(), 0, 0, w, h); // in dezelfde tik als het tekenen, daarna is het beeld weg
    m._frameRequest?.abort(); m._frameRequest = null; // geen beelden tussendoor, dat kost alleen tijd
  }
  /** Overzicht: het hele stuk zo groot mogelijk tussen de blokken, schuin van achteren. pad in eenheden van 1080 breed, fixed = vaste kijkrichting. */
  over(pad = {}, fixed = null) {
    const p = this.path, k = CSS / 1080, n = p.n - 1; let z = 0, c = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < p.n; i += 3) { x0 = Math.min(x0, p.x[i]); x1 = Math.max(x1, p.x[i]); y0 = Math.min(y0, p.y[i]); y1 = Math.max(y1, p.y[i]); z += p.h[i]; c++; }
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2, B = fixed ?? this.turn(this.seg ? Math.atan2(p.x[n] - p.x[0], p.y[n] - p.y[0]) * 180 / Math.PI : (this.up ??= M.uphill(this.map)), this.H - ((pad.t || 0) + (pad.b || 0)) * k);
    const zoom = Math.min(15.6, Math.log2(40075016 * .68 / 512 / Math.max(Math.hypot(x1 - x0, y1 - y0) / 300, 1))), up = F.climb(this.T.dem, x, y, z / c, B, zoom, this.H);
    return { x, y, z: z / c, bearing: B, zoom, pitch: Math.max(18, Math.min(50, 82 - up)), pt: (pad.t || 0) * k, pb: (pad.b || 0) * k, pl: 0, pr: 0 };
  }
  /** Een stukje draaien als het spoor dan groter in beeld past: een lang spoor ligt in een laag vak liever dwars. */
  turn(B, room) {
    const p = this.path, st = Math.max(1, p.n >> 9), lim = this.seg ? 60 : 90; let best = [0, 0];
    for (let d = -lim; d <= lim; d += 10) {
      const a = (B + d) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (let i = 0; i < p.n; i += st) { const u = p.x[i] * c - p.y[i] * s, v = p.x[i] * s + p.y[i] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const q = Math.min((CSS - 60) / (u1 - u0 + 1), room / ((v1 - v0) * .7 + 1)) * (1 - Math.abs(d) * .003); if (q > best[0]) best = [q, d];
    }
    return B + best[1];
  }
  /** Vooraf, zolang er klein getekend wordt. Zoom en plek bijstellen op wat er echt op het scherm staat: door de schuine blik en de bergen klopt een som op de platte kaart niet. */
  fit(pad = {}, fixed = null) {
    const c = this.over(pad, fixed), p = this.path, H = this.H, box = [30, c.pt + 34, CSS - 30, H - c.pb - 22]; let sx = CSS / 2, sy = (box[1] + box[3]) / 2;
    for (let r = 0; r < 6; r++) {
      Object.assign(c, { pl: Math.max(0, 2 * sx - CSS), pr: Math.max(0, CSS - 2 * sx), pt: Math.max(0, 2 * sy - H), pb: Math.max(0, H - 2 * sy) });
      this.place(c); this.map.redraw();
      let a = Infinity, b = -Infinity, u = Infinity, v = -Infinity;
      for (let i = 0; i < p.n; i += 2) { const q = this.lay.project(p.x[i], p.y[i], p.h[i]); if (!q || q.near) continue; a = Math.min(a, q.x); b = Math.max(b, q.x); u = Math.min(u, q.y); v = Math.max(v, q.y); }
      if (!(b > a)) break;
      const k = Math.min((box[2] - box[0]) / (b - a), (box[3] - box[1]) / Math.max(8, v - u)), nz = Math.min(15.6, c.zoom + Math.log2(k) * .92), f = 2 ** (nz - c.zoom), sx0 = sx, sy0 = sy;
      sx += (box[0] + box[2]) / 2 - (sx0 + ((a + b) / 2 - sx0) * f); sy += (box[1] + box[3]) / 2 - (sy0 + ((u + v) / 2 - sy0) * f); c.zoom = nz;
      sx = Math.max(CSS * .06, Math.min(CSS * .94, sx)); sy = Math.max(H * .1, Math.min(H * .9, sy));
    }
    return Object.assign(c, { pl: Math.max(0, 2 * sx - CSS), pr: Math.max(0, CSS - 2 * sx), pt: Math.max(0, 2 * sy - H), pb: Math.max(0, H - 2 * sy) });
  }
  place(c) { this.map.jumpTo({ center: [toLon(c.x), toLat(c.y)], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, elevation: c.z * F.EXAG, padding: { top: c.pt || 0, bottom: c.pb || 0, left: c.pl || 0, right: c.pr || 0 } }); }
  /** Plek van een spoorpunt in eenheden van 1080 breed, of null als het achter je ligt. */
  spot(q) { const p = this.lay.project(q.x, q.y, q.h), k = 1080 / CSS; return p && !p.near && p.x > 0 && p.x < CSS && p.y > 0 && p.y < this.H ? { x: p.x * k, y: p.y * k } : null; }
  close() { this.map?.remove(); this.el.remove(); }
}
/** Hoogtemodel rond een spoor klaarzetten; ruim, want de camera hangt achter je. */
export function ground(T, P, i0 = 0, i1 = P.n - 1) {
  const b = [180, 90, -180, -90];
  for (let i = i0; i <= i1; i += 10) { b[0] = Math.min(b[0], P.lon[i]); b[1] = Math.min(b[1], P.lat[i]); b[2] = Math.max(b[2], P.lon[i]); b[3] = Math.max(b[3], P.lat[i]); }
  return T.dem.load([b[0] - .025, b[1] - .018, b[2] + .025, b[3] + .018]);
}

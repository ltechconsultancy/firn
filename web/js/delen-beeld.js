// Tekenaar voor alles wat je deelt: afbeeldingen, de cijfers in een video en de overlay op je eigen clip.
// Werkt op een gewoon 2D-canvas in eenheden van 1080 breed, dus elk formaat komt scherp uit. Geen DOM, geen kaart.
import { num, km, dur, kmh } from './ui.js';
import { bare, AREAS } from './names.js';
import { hm } from './live.js';

export const FORMATS = { '9:16': [1080, 1920, 'Story en Reel'], '4:5': [1080, 1350, 'Post'], '1:1': [1080, 1080, 'Vierkant'] };
/** Vrij van de knoppen van Reels, TikTok en Stories: boven 270, onder 390 en rechtsonder 130 van 1080 x 1920. Bij een post staat er niets overheen. */
export const zone = H => (H > 1500 ? { t: 270, b: H - 390, l: 60, r: 1012, rb: 944 } : { t: 54, b: H - 50, l: 54, r: 1014, rb: 1014 });
const HEAD = '"Space Grotesk", sans-serif', MONO = '"JetBrains Mono", monospace';
export const fonts = () => Promise.all(['700 20px "Space Grotesk"', '500 20px "Space Grotesk"', '700 20px "JetBrains Mono"'].map(f => document.fonts.load(f)));
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const DAY = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'], MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export const date = (t, year = true) => { const d = new Date(t); return `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`; };

/** Kleuren van een beeld. ramp: de vijf kleuren van Mijn route; de accentkleur hoort daarbij. */
export function theme(dark, ramp, purple) {
  const base = dark ? { bg: '#0A0A0A', paper: '#121212', ink: '#FAFAFA', muted: '#B4B4B4', soft: '#333333' } : { bg: '#FAFAFA', paper: '#FFFFFF', ink: '#0A0A0A', muted: '#4A4A4A', soft: '#DCDCDC' };
  return { ...base, dark, ramp, accent: purple ? '#C9A4FF' : '#CAFC03', on: '#0A0A0A', blauw: '#0B6BD3', rood: '#DB1F26', zwart: '#0A0A0A', route: purple ? '#00808A' : '#6B4FA0' };
}

export class Pen {
  constructor(g, W, H, c) { this.g = g; this.W = W; this.H = H; this.c = c; }
  /** Blok met volledige rand en harde schaduw, zoals in de app. */
  box(x, y, w, h, { fill = this.c.paper, line = this.c.ink, bw = 6, sh = 12 } = {}) {
    const g = this.g;
    if (sh) { g.fillStyle = line; g.fillRect(x + sh, y + sh, w, h); }
    g.fillStyle = line; g.fillRect(x, y, w, h); g.fillStyle = fill; g.fillRect(x + bw, y + bw, w - 2 * bw, h - 2 * bw);
  }
  font(size, mono, weight = 700) { return `${weight} ${size}px ${mono ? MONO : HEAD}`; }
  width(s, size, { mono, weight, track = 0 } = {}) { const g = this.g; g.font = this.font(size, mono, weight); g.letterSpacing = track * size + 'px'; return g.measureText(s).width; }
  /** Tekst op de basislijn y. max: krimpt eerst tot 62 %, daarna puntjes. Geeft de breedte terug. */
  text(s, x, y, size, { mono, weight = 700, color = this.c.ink, align = 'left', max = 0, track = mono ? 0.04 : -0.015, halo = 0 } = {}) {
    const g = this.g; s = String(s);
    let w = this.width(s, size, { mono, weight, track });
    if (max && w > max) { size = Math.max(size * .6, size * max / w * .985); w = this.width(s, size, { mono, weight, track }); while (w > max && s.length > 2) { s = s.replace(/.…?$/, '…'); w = this.width(s, size, { mono, weight, track }); } }
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; const l = x - (align === 'right' ? w : align === 'center' ? w / 2 : 0);
    if (halo) { g.lineJoin = 'round'; g.lineWidth = halo; g.strokeStyle = '#0A0A0A'; g.strokeText(s, l, y); }
    g.fillStyle = color; g.fillText(s, l, y);
    return w;
  }
  /** Getal met eenheid erachter en omschrijving eronder. y is de bovenkant. */
  stat(v, unit, label, x, y, w, size, { color = this.c.ink, sub = this.c.muted, lab = Math.max(27, size * .36) } = {}) {
    const u = unit ? this.width(unit, size * .5) + size * .1 : 0, max = w - u;
    const k = Math.min(1, max / this.width(v, size, { track: -.02 })), q = this.text(v, x, y + size * .74, size * k, { color, track: -.02 });
    if (unit) this.text(unit, x + q + size * .1, y + size * .74, size * .5, { color });
    this.text(label, x, y + size * .74 + lab * 1.28, lab, { weight: 500, color: sub, max: w, track: 0 });
  }
  /** Bordje met pistenummer. Geeft de breedte terug. */
  shield(s, x, y, h) {
    const lift = s.type === 'lift', n = lift ? '' : s.main?.r || '', w = Math.max(h * 1.12, n ? this.width(n, h * .62) + h * .5 : 0), g = this.g;
    this.box(x, y, w, h, { fill: lift ? this.c.paper : this.c[s.main?.diff || 'route'], line: this.c.ink, bw: Math.max(3, h * .07), sh: 0 });
    if (n) this.text(n, x + w / 2, y + h * .72, h * .62, { color: '#FFFFFF', align: 'center' });
    else if (lift) { g.strokeStyle = this.c.ink; g.lineWidth = h * .075; g.beginPath(); for (const [a, b, c, d] of [[.22, .36, .9, .22], [.56, .3, .56, .44], [.34, .44, .78, .44], [.34, .74, .78, .74], [.34, .44, .34, .74], [.78, .44, .78, .74]]) { g.moveTo(x + a * h, y + b * h); g.lineTo(x + c * h, y + d * h); } g.stroke(); }
    else this.peak(x + w / 2, y + h * .74, h * .5, '#FFFFFF');
    return w;
  }
  peak(cx, base, w, color) { const g = this.g; g.fillStyle = color; g.beginPath(); g.moveTo(cx - w / 2, base); g.lineTo(cx, base - w * .92); g.lineTo(cx + w / 2, base); g.fill(); }
  /** Regel onderaan: bronvermelding (verplicht bij elke kaart) en het Firn-merk. */
  credit(l, r, y, { map = true, mark = true } = {}) {
    const h = 44, g = this.g;
    if (map) { const s = '© OpenStreetMap', w = this.width(s, 25, { weight: 500 }) + 26; g.fillStyle = this.c.paper; g.fillRect(l, y, w, h); this.text(s, l + 13, y + 31, 25, { weight: 500, track: 0 }); l += w + 10; }
    if (mark) { const w = this.width('FIRN', 27, { track: .06 }) + 68; g.fillStyle = '#0A0A0A'; g.fillRect(r - w, y, w, h); this.peak(r - w + 30, y + 32, 26, this.c.accent); this.text('FIRN', r - w + 52, y + 32, 27, { color: '#FFFFFF', track: .06 }); }
  }
  /** Kleine legenda van de routekleur. */
  legend(x, y, w) {
    const g = this.g, n = this.c.ramp.length, q = w / n;
    this.c.ramp.forEach((c, i) => { g.fillStyle = c; g.fillRect(x + i * q, y, q + 1, 14); }); g.strokeStyle = this.c.ink; g.lineWidth = 3; g.strokeRect(x, y, w, 14);
    this.c.ramp.forEach((c, i) => this.text(i * 20 + (i === n - 1 ? '+' : ''), x + i * q + 2, y + 42, 23, { mono: true, color: this.c.muted, track: 0 }));
    this.text('km/u', x + w + 12, y + 42, 23, { mono: true, color: this.c.muted, track: 0 });
  }
  /** Lijn met vlak eronder. f(0..1) geeft 0..1 of NaN. */
  curve(f, x, y, w, h, { fill, line, lw = 6, from = 0, to = 1, base = true } = {}) {
    const g = this.g, n = Math.max(2, Math.round(w / 3 * (to - from))); let on = false;
    const run = () => { on = false; for (let i = 0; i <= n; i++) { const k = from + (to - from) * i / n, v = f(k); if (v !== v) continue; g[on ? 'lineTo' : 'moveTo'](x + k * w, y + h - v * h); on = true; } };
    if (fill) { g.beginPath(); run(); g.lineTo(x + to * w, y + h); g.lineTo(x + from * w, y + h); g.fillStyle = fill; g.fill(); }
    if (line) { g.beginPath(); run(); g.lineWidth = lw; g.strokeStyle = line; g.lineJoin = 'round'; g.stroke(); }
    if (base && line) { g.fillStyle = line; g.fillRect(x, y + h - lw / 2, w, lw); }
  }
}
/** Arcering voor liften in het hoogteprofiel. */
function hatch(g, color) {
  const c = new OffscreenCanvas(18, 18), q = c.getContext('2d'); q.strokeStyle = color; q.lineWidth = 4; q.beginPath(); for (const o of [-18, 0, 18]) { q.moveTo(o - 2, 20); q.lineTo(o + 20, -2); } q.stroke();
  return g.createPattern(c, 'repeat');
}

// ---------- afbeeldingen ----------
export const TEMPLATES = { dag: 'Dagkaart', afdaling: 'Afdaling', top: 'Topsnelheid', hoogte: 'Hoogte', race: 'Race', week: 'Week' };
export const HASMAP = { dag: true, afdaling: true, race: true };
export const areaOf = A => { const n = {}; for (const s of A.segments) { const a = s.p?.a || s.main?.a; if (a) n[a] = (n[a] || 0) + 1; } const k = Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 2); return k.length ? k.map(a => AREAS[a].n).join(' + ') : 'Skidag'; };
export const title = s => (s.type === 'lift' ? s.name : bare(s.name, s.main?.r));

/** Kop links boven: datum, titel en eventueel je naam. */
function head(p, z, kick, name, seg, who) {
  const big = p.H > 1500, h = big ? 176 : 148, sz = big ? 78 : 66, max = z.r - z.l, sw = seg ? (big ? 84 : 72) * 1.12 + 20 : 0;
  const w1 = p.width(name.toUpperCase(), sz, { track: -.02 }) + sw + 66, w2 = p.width(kick.toUpperCase(), 28, { mono: true, track: .06 }) + 66, w = Math.min(max, Math.max(w1, w2, 420));
  p.box(z.l, z.t, w, h);
  p.text(kick.toUpperCase(), z.l + 32, z.t + (big ? 58 : 50), 28, { mono: true, color: p.c.muted, track: .06, max: w - 60 });
  const y = z.t + h - (big ? 36 : 30); let x = z.l + 32;
  if (seg) x += p.shield(seg, x, y - sz * .87, sz * 1.02) + 20;
  p.text(name.toUpperCase(), x, y, sz, { track: -.02, max: z.l + w - 30 - x });
  if (who) { const q = p.width(who, 36) + 40; p.box(z.l, z.t + h + 22, q, 58, { fill: p.c.accent, line: '#0A0A0A', bw: 5, sh: 0 }); p.text(who, z.l + 20, z.t + h + 22 + 42, 36, { color: p.c.on }); }
  return z.t + h + 12;
}
/** Het ene grote getal op een blok in de accentkleur. Staat op de bovenrand van het paneel. */
function hero(p, x, y, v, unit, label, size) {
  const g = p.g, w = p.width(v, size, { track: -.04 }) + p.width(unit, size * .38) + 84, h = size * .76 + 108;
  p.box(x, y - h, w, h, { fill: p.c.accent, line: p.c.dark ? '#FAFAFA' : '#0A0A0A' });
  const q = p.text(v, x + 32, y - h + 34 + size * .72, size, { color: p.c.on, track: -.04 }); p.text(unit, x + 32 + q + 14, y - h + 34 + size * .72, size * .38, { color: p.c.on });
  p.text(label, x + 34, y - 26, 34, { color: p.c.on, weight: 500, track: 0 }); g.fillStyle = p.c.ink;
  return h;
}
function grid(p, list, x, y, w, cols, size, rowH) { const q = w / cols; list.forEach((s, i) => p.stat(...s, x + (i % cols) * q, y + Math.floor(i / cols) * rowH, q - 22, size)); }
const plural = (n, a, b) => (n === 1 ? a : b);

/** Paneel onderaan met cijfers, legenda en bronregel. Geeft de bovenkant terug. */
function foot(p, z, d, big, list) {
  const tall = p.H > 1500, sq = p.H < 1200, r = z.rb, w = r - z.l, cols = 3, rows = sq ? 1 : 2, l = sq ? list.slice(0, 3) : list, size = sq ? 62 : 72, rowH = size + 76, lg = 74;
  const h = 40 + rows * rowH + lg, y = z.b - 66 - h;
  p.box(z.l, y, w, h);
  grid(p, l, z.l + 34, y + 38, w - 48, cols, size, rowH);
  p.legend(z.l + 34, y + h - 70, Math.min(430, w - 170));
  p.credit(z.l, r, z.b - 44, { mark: d.mark });
  return y - hero(p, z.l, y + 6, ...big, tall ? 168 : sq ? 112 : 138);
}

const T = {
  dag(p, d) {
    const z = zone(p.H), S = d.A.stats;
    if (d.map) p.g.drawImage(d.map, 0, 0, p.W, p.H);
    head(p, z, date(S.t0), areaOf(d.A), null, d.name);
    foot(p, z, d, [num(S.drop), 'm', 'gedaald'], [[num(S.dist / 1000, 1), 'km', 'op de ski\'s'], [kmh(S.top), 'km/u', 'top'], [num(S.maxAlt), 'm', 'hoogste punt'], [num(S.runs), '', plural(S.runs, 'afdaling', 'afdalingen')], [num(S.lifts), '', plural(S.lifts, 'lift', 'liften')], [dur(S.tSki), '', 'aan het skiën']].slice(0, p.H < 1200 ? 6 : 6));
  },
  afdaling(p, d) {
    const z = zone(p.H), s = d.seg, f = d.facts;
    if (d.map) p.g.drawImage(d.map, 0, 0, p.W, p.H);
    if (d.pin) { dot(p.g, d.pin.x, d.pin.y, 17, p.c.accent); pin(p, `${kmh(f.top)} km/u`, d.pin.x, d.pin.y); }
    head(p, z, `${date(s.t0)}  ${hm(s.t0)}`, title(s), s, d.name);
    foot(p, z, d, [kmh(f.top), 'km/u', 'topsnelheid'], [[num(f.drop), 'm', 'gedaald'], [num(f.dist / 1000, 1), 'km', 'afstand'], [mmss(f.dur), '', 'duur'], [kmh(f.avg), 'km/u', 'gemiddeld'], [f.steep ? num(f.steep.pct) : '–', f.steep ? '%' : '', 'steilste 100 m'], [num(d.A.points.alt[s.i0]), 'm', 'start']]);
  },
  top(p, d) {
    const { g, c } = p, z = zone(p.H), s = d.seg, P = d.A.points, tall = p.H > 1500, sq = p.H < 1200, B = '#0A0A0A';
    g.fillStyle = c.accent; g.fillRect(0, 0, p.W, p.H);
    const cut = tall ? 1010 : sq ? 610 : 790; g.fillStyle = B; g.fillRect(0, cut, p.W, p.H - cut);
    p.text(`${date(s.t0)}  ${hm(P.t[s.topI])}`.toUpperCase(), z.l, z.t + 34, 34, { mono: true, color: B, track: .06 });
    if (d.name) p.text(d.name, z.r, z.t + 34, 38, { color: B, align: 'right' });
    const v = kmh(s.top), box = cut - z.t - 150; let size = 1000; g.font = p.font(size); g.letterSpacing = -.06 * size + 'px';
    const m = g.measureText(v); size = Math.min(size * (z.r - z.l) / m.width, box / .72);
    p.text(v, z.l - size * .03, cut - 88, size, { color: B, track: -.06 });
    p.text('KM/U', z.l, cut - 24, 58, { color: B }); p.text('TOPSNELHEID', z.r, cut - 24, 58, { color: B, align: 'right' });
    // snelheid over de hele afdaling
    const x = z.l, r = z.rb, w = r - x, ty = cut + (sq ? 34 : 54), nh = sq ? 62 : 78, k = p.shield(s, x, ty, nh);
    p.text(title(s).toUpperCase(), x + k + 22, ty + nh * .77, nh * .82, { color: '#FFFFFF', max: w - k - 22 });
    const cy = ty + nh + (sq ? 62 : 96), ch = z.b - 66 - (sq ? 34 : 46) - cy, vmax = s.top * 1.02, at = q => { const i = s.i0 + q * (s.i1 - s.i0), a = Math.floor(i), b = Math.min(s.i1, a + 1); return Math.min(1, Math.min(s.top, P.v[a] + (P.v[b] - P.v[a]) * (i - a)) / vmax); };
    p.curve(at, x, cy, w, ch, { fill: c.ramp[2], line: '#FFFFFF', lw: 5 });
    const tq = (s.topI - s.i0) / (s.i1 - s.i0), tx = x + tq * w, tw = p.width(`${v} km/u`, 32) + 28, lx = Math.max(x, Math.min(r - tw, tx - tw / 2));
    g.fillStyle = '#FFFFFF'; g.fillRect(tx - 2.5, cy - 14, 5, ch + 14); g.fillStyle = '#FFFFFF'; g.fillRect(lx, cy - 58, tw, 46); p.text(`${v} km/u`, lx + 14, cy - 24, 32, { color: B });
    p.text(hm(s.t0), x, cy + ch + (sq ? 32 : 38), 28, { mono: true, color: '#B4B4B4', track: 0 }); p.text(hm(s.t1), r, cy + ch + (sq ? 32 : 38), 28, { mono: true, color: '#B4B4B4', align: 'right', track: 0 });
    p.credit(x, r, z.b - 44, { map: false, mark: d.mark });
    if (d.mark) { /* zwart merk op zwart: dunne rand */ const q = p.width('FIRN', 27, { track: .06 }) + 68; g.strokeStyle = '#FFFFFF'; g.lineWidth = 3; g.strokeRect(r - q, z.b - 44, q, 44); }
  },
  hoogte(p, d) {
    const { g, c } = p, z = zone(p.H), A = d.A, S = A.stats, P = A.points, tall = p.H > 1500, sq = p.H < 1200;
    g.fillStyle = c.bg; g.fillRect(0, 0, p.W, p.H);
    const top = head(p, z, date(S.t0), areaOf(A), null, null);
    if (d.name) p.text(d.name, z.r, z.t + 44, 40, { align: 'right' });
    const lo = Math.floor((S.minAlt - 60) / 100) * 100, hi = Math.ceil((S.maxAlt + 60) / 100) * 100, move = A.segments.filter(s => s.type !== 'still'), T0 = move[0].t0, T1 = move[move.length - 1].t1, dT = T1 - T0 || 1, size = sq ? 62 : 80, rows = sq ? 1 : 2, rowH = size + 82, sy = z.b - 60 - rows * rowH + 14;
    const y = top + (tall ? 90 : 60), h = sy - (sq ? 84 : 104) - y, x = 150, w = p.W - 150, Y = v => y + h - (v - lo) / (hi - lo) * h, step = hi - lo > 1500 ? 500 : hi - lo > 700 ? 250 : 100;
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) { g.fillStyle = c.soft; g.fillRect(x, Y(v) - 1.5, w, 3); }
    let j = 0; const alt = t => { while (j < P.n - 2 && P.t[j + 1] < t) j++; while (j && P.t[j] > t) j--; const f = Math.max(0, Math.min(1, (t - P.t[j]) / (P.t[j + 1] - P.t[j] || 1))); return P.alt[j] + (P.alt[j + 1] - P.alt[j]) * f; };
    const f = k => (alt(T0 + k * dT) - lo) / (hi - lo), pat = hatch(g, c.muted);
    for (const s of A.segments) if (s.type !== 'still') p.curve(f, x, y, w, h, { fill: s.type === 'run' ? c.accent : pat, from: (s.t0 - T0) / dT, to: (s.t1 - T0) / dT });
    p.curve(f, x, y, w, h, { line: c.ink, lw: 8 });
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) { p.text(num(v), x - 18, Y(v) + 9, 27, { mono: true, align: 'right', color: c.muted, track: 0 }); }
    const hr = new Date(T0); hr.setMinutes(0, 0, 0); for (let t = hr.getTime() + 3600e3; t < T1; t += 3600e3) if (dT < 5 * 3600e3 || new Date(t).getHours() % 2 === 0) { const q = (t - T0) / dT * w; if (q > 60 && q < w - 60) p.text(`${new Date(t).getHours()}:00`, x + q, y + h + 44, 28, { mono: true, color: c.muted, align: 'center', track: 0 }); }
    let mi = move[0].i0; for (let i = mi; i <= move[move.length - 1].i1; i++) if (P.alt[i] > P.alt[mi]) mi = i;
    const mx = x + (P.t[mi] - T0) / dT * w, my = Y(P.alt[mi]), tw = p.width(`${num(S.maxAlt)} m`, 38) + 36, lx = Math.max(z.l, Math.min(z.r - tw, mx - tw / 2)), by = Math.max(top + 18, my - 84);
    g.fillStyle = c.ink; g.fillRect(mx - 2.5, by + 40, 5, my - by - 40); g.beginPath(); g.arc(mx, my, 14, 0, 7); g.fill(); g.fillRect(lx, by, tw, 56); p.text(`${num(S.maxAlt)} m`, lx + 18, by + 41, 38, { color: c.bg });
    grid(p, [[num(S.drop), 'm', 'gedaald'], [num(S.runs), '', plural(S.runs, 'afdaling', 'afdalingen')], [num(S.lifts), '', plural(S.lifts, 'lift', 'liften')], [num(S.dist / 1000, 1), 'km', 'op de ski\'s'], [kmh(S.top), 'km/u', 'top'], [dur(S.tSki), '', 'aan het skiën']].slice(0, rows * 3), z.l, sy, z.rb - z.l, 3, size, rowH);
    p.credit(z.l, z.rb, z.b - 44, { map: false, mark: d.mark });
  },
  race(p, d) {
    const { g, c } = p, z = zone(p.H), { g: R, s: o, label } = d.race, s = d.seg, diff = R.tb - R.ta, eq = Math.abs(diff) < .5, sq = p.H < 1200, tall = p.H > 1500, r = z.rb, w = r - z.l;
    if (d.map) g.drawImage(d.map, 0, 0, p.W, p.H);
    head(p, z, 'Race tegen jezelf', title(s), s, d.name);
    const ch = sq ? 120 : 190, h = 52 + ch + (sq ? 150 : 190), y = z.b - 66 - h, x = z.l + 34, iw = w - 68;
    p.box(z.l, y, w, h); p.credit(z.l, r, z.b - 44, { mark: d.mark });
    gapChart(p, R, x, y + 34, iw, ch, 1);
    const ty = y + ch + 66, q = iw / 2;
    [['Nu', hm(s.t0), R.ta, s.top, c.accent], ['Toen', label, R.tb, o.top, '#FFFFFF']].forEach(([n, l, t, v, f], i) => {
      const lx = x + i * q; dot(g, lx + 17, ty + 15, 17, f);
      p.text(`${n}, ${l}`, lx + 46, ty + 26, 30, { weight: 500, color: c.muted, max: q - 60, track: 0 });
      p.text(mmss(Math.round(t)), lx, ty + (sq ? 92 : 112), sq ? 62 : 76); p.text(`top ${kmh(v)}`, lx + q - 26, ty + (sq ? 92 : 112), 34, { weight: 500, align: 'right', color: c.muted });
    });
    hero(p, z.l, y + 6, eq ? '0,0' : num(Math.abs(diff), 1), 's', eq ? 'even snel' : diff > 0 ? 'sneller dan toen' : 'langzamer dan toen', tall ? 168 : sq ? 112 : 138);
  },
  week(p, d) {
    const { g, c } = p, z = zone(p.H), W = d.week, sq = p.H < 1200, tall = p.H > 1500, S = W.sum, n = W.days.length;
    g.fillStyle = c.bg; g.fillRect(0, 0, p.W, p.H);
    const a = W.days[0].t, b = W.days[n - 1].t, top = head(p, z, n > 1 ? `${date(a, false)} tot ${date(b)}` : date(a), n > 1 ? `${n} skidagen` : W.days[0].area, null, null);
    if (d.name) p.text(d.name, z.r, z.t + 44, 40, { align: 'right' });
    const size = sq ? 62 : 80, rowH = size + 82, sy = z.b - 60 - rowH + 14, hs = tall ? 210 : sq ? 120 : 160;
    const hy = top + (tall ? 60 : 38); p.text(num(S.drop), z.l - 6, hy + hs * .76, hs, { track: -.045 }); const q = p.width(num(S.drop), hs, { track: -.045 }); p.text('m', z.l + q + 12, hy + hs * .76, hs * .4); p.text('gedaald', z.l + q + 12 + hs * .42, hy + hs * .76, hs * .24, { weight: 500, color: c.muted });
    const y = hy + hs * .76 + (sq ? 64 : 96), by = sy - (sq ? 84 : 112), h = by - y, r = z.rb, gap = n > 5 ? 16 : 26, bw = Math.min(260, (r - z.l - gap * (n - 1)) / n), max = Math.max(...W.days.map(x => x.drop), 1);
    W.days.forEach((x, i) => {
      const lx = z.l + i * (bw + gap), hh = Math.max(16, h * x.drop / max), me = x.id === d.id;
      p.box(lx, by - hh, bw, hh, { fill: c.accent, sh: 0 });
      p.text(num(x.drop), lx + bw / 2, by - hh - 16, Math.min(40, bw * .28), { align: 'center', max: bw + gap });
      p.text(date(x.t, false).split(' ').slice(0, 2).join(' '), lx + bw / 2, by + 42, 30, { mono: true, align: 'center', color: me ? c.ink : c.muted, track: 0, max: bw + gap });
      if (hh > 110) p.text(`${num(x.runs)}x`, lx + bw / 2, by - 24, 32, { align: 'center', color: c.on });
    });
    g.fillStyle = c.ink; g.fillRect(z.l, by - 3, r - z.l, 6);
    grid(p, [[num(S.runs), '', 'afdalingen'], [num(S.dist / 1000), 'km', 'op de ski\'s'], [kmh(S.top), 'km/u', 'top']], z.l, sy, r - z.l, 3, size, rowH);
    p.credit(z.l, r, z.b - 44, { map: false, mark: d.mark });
  },
};
export const dot = (g, x, y, r, fill, line = '#0A0A0A') => { for (const [q, c] of [[r, '#FFFFFF'], [r * .88, line], [r * .56, fill]]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); } };
/** Voorsprong over de rit: boven de lijn lig je voor. to = tot hoever (0..1). */
export function gapChart(p, R, x, y, w, h, to) {
  const { g, c } = p, n = 120, v = []; let hi = .5, lo = -.5;
  for (let i = 0; i <= n; i++) { const t = R.a0 + (R.a1 - R.a0) * i / n; v.push(R.blind(t) ? NaN : R.gap(t)); if (v[i] === v[i]) { hi = Math.max(hi, v[i]); lo = Math.min(lo, v[i]); } }
  hi = Math.max(hi, -lo * .45); lo = Math.min(lo, -hi * .45); // altijd plek voor beide woorden
  const X = i => x + i / n * w, Y = q => y + 6 + (hi - q) / (hi - lo) * (h - 12), mid = Y(0), e = Math.round(n * to);
  g.save(); g.beginPath(); let on = false;
  for (let i = 0; i <= e; i++) if (v[i] === v[i]) { if (!on) g.moveTo(X(i), mid); g.lineTo(X(i), Y(v[i])); on = true; }
  g.lineTo(X(e), mid); g.closePath(); g.clip(); g.fillStyle = c.accent; g.fillRect(x, y, w, mid - y); g.fillStyle = c.soft; g.fillRect(x, mid, w, y + h - mid); g.restore();
  g.beginPath(); on = false; for (let i = 0; i <= e; i++) { if (v[i] !== v[i]) { on = false; continue; } g[on ? 'lineTo' : 'moveTo'](X(i), Y(v[i])); on = true; } g.strokeStyle = c.ink; g.lineWidth = 6; g.lineJoin = 'round'; g.stroke();
  g.fillStyle = c.ink; g.fillRect(x, mid - 1.5, w, 3);
  p.text('voor', x, mid - 16, 26, { weight: 500, color: c.muted, track: 0 }); p.text('achter', x, mid + 36, 26, { weight: 500, color: c.muted, track: 0 });
}

/** Eindkaart van een video: het sjabloon zelf, met het laatste kaartbeeld er al onder. */
export const finale = (p, k, d) => T[k](p, { ...d, map: null, pin: null });
/** Tekent sjabloon k op canvas-context g van w x h echte beeldpunten. */
export function draw(g, k, w, h, c, d) {
  g.save(); g.setTransform(w / 1080, 0, 0, w / 1080, 0, 0);
  T[k](new Pen(g, 1080, 1080 * h / w, c), d);
  g.restore();
}

// ---------- cijfers over de video ----------
/** Vaste delen en cijfers van één videobeeld. o: { v, z, d, t }, k = voortgang 0..1, prof(k) = hoogte 0..1. */
export function hud(p, d, s, o, k) {
  const { g, c } = p, z = zone(p.H), tall = p.H > 1500, sq = p.H < 1200, r = z.rb, w = r - z.l, h = tall ? 330 : sq ? 236 : 290, y = z.b - 60 - h;
  head(p, z, s.kick, s.name, s.seg, s.who);
  if (s.note) { const q = p.width(s.note, 40) + 44, ny = z.t + (tall ? 176 : 148) + 34 + (s.who ? 70 : 0); p.box(z.l, ny, q, 68, { fill: s.good ? c.accent : c.paper, bw: 5, sh: 0, line: s.good ? '#0A0A0A' : c.ink }); p.text(s.note, z.l + 22, ny + 48, 40, { color: s.good ? c.on : c.ink }); }
  p.box(z.l, y, w, h);
  const ph = tall ? 110 : sq ? 70 : 96, big = tall ? 176 : sq ? 132 : 156, bw = big * 1.28;
  const v = p.text(o.v, z.l + 34, y + 34 + big * .74, big, { track: -.04 }); p.text('km/u', z.l + 34 + Math.max(v, 0) + 12, y + 34 + big * .74, big * .27);
  const x = z.l + 34 + bw + big * .72, q = (r - 26 - x) / s.list.length, vs = sq ? 46 : 54;
  s.list.forEach(([a, l], i) => { const fit = p.text(a(o), x + i * q, y + 40 + vs * .9, vs, { max: q - 14 }); p.text(l, x + i * q, y + 40 + vs * .9 + 42, 30, { weight: 500, color: c.muted, track: 0 }); return fit; });
  const py = y + h - ph - 30, pw = w - 68;
  p.curve(s.prof, z.l + 34, py, pw, ph, { fill: c.soft }); p.curve(s.prof, z.l + 34, py, pw, ph, { fill: c.accent, to: Math.max(.002, k) }); p.curve(s.prof, z.l + 34, py, pw, ph, { line: c.ink, lw: 5 });
  dot(g, z.l + 34 + k * pw, py + ph - s.prof(k) * ph, 17, c.accent);
  p.credit(z.l, r, z.b - 44, { mark: d.mark });
}
/** Labeltje bij een punt op de kaart. */
export function pin(p, s, x, y, { fill = p.c.paper, color = p.c.ink, below = false } = {}) {
  const w = p.width(s, 34) + 34, h = 54, l = Math.max(8, Math.min(p.W - w - 8, x - w / 2)), t = below ? y + 34 : y - h - 34;
  p.box(l, t, w, h, { fill, bw: 4, sh: 0 }); p.text(s, l + 17, t + 39, 34, { color });
}

// Kleine hulpen voor de schermen.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = [0, 1, 2].map(d => new Intl.NumberFormat('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const num = (x, d = 0) => (x == null || !isFinite(x) ? '–' : nf[d].format(x).replace(/^-(?=0(,0+)?$)/, '').replace('-', '−'));
export const km = m => (m == null ? '–' : m < 1000 ? `${num(m)} m` : `${num(m / 1000, 1)} km`);
export const dur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} u ${String(m % 60).padStart(2, '0')}`; };
export const clock = s => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
export const kmh = v => num(v * 3.6);
/** Getal met eenheid en omschrijving. */
export const fig = (v, unit, label) => `<div class="num"><b>${v}${unit ? `<i>${unit}</i>` : ''}</b><span>${label}</span></div>`;

const S = (d, o = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" ${o} aria-hidden="true">${d}</svg>`;
export const I = {
  map: S('<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16"/>'),
  rec: S('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>'),
  days: S('<path d="M2 19l6-11 4 6 3-4 7 9z"/>'),
  snow: S('<path d="M12 2v20 M3.3 7l17.4 10 M20.7 7L3.3 17 M9 3.5l3 2.5 3-2.5 M9 20.5l3-2.5 3 2.5"/>'),
  search: S('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  x: S('<path d="M5 5l14 14 M19 5L5 19"/>', 'stroke-width="3"'),
  check: S('<path d="M4 12.5l5.5 5.5L20 7"/>', 'stroke-width="3.4"'),
  loc: S('<circle cx="12" cy="12" r="6"/><path d="M12 1.5v5 M12 17.5v5 M1.5 12h5 M17.5 12h5"/>'),
  info: S('<path d="M12 10v9 M12 4.5v1"/>', 'stroke-width="3.6"'),
  down: S('<path d="M5 9l7 7 7-7"/>', 'stroke-width="3"'),
  back: S('<path d="M14 5l-7 7 7 7"/>', 'stroke-width="3"'),
  next: S('<path d="M9 5l7 7-7 7"/>', 'stroke-width="3"'),
  lift: S('<path d="M2 7L22 3 M12 5v4 M5 9h14v8H5z M12 9v8"/>'),
  chair: S('<path d="M2 6L22 3 M14 4.5V14 M7 9v7h10 M7 20h10"/>'),
  drag: S('<path d="M2 6L22 3 M13 4.5V17 M7 17h12"/>'),
  food: S('<path d="M7 3v18 M4 3v5h6V3 M17 3v18 M17 3c-4 3-4 8 0 9"/>'),
  peak: S('<path d="M3 20L12 5l9 15z" fill="currentColor"/>'),
  place: S('<path d="M4 21V10l8-6 8 6v11z M10 21v-6h4v6"/>'),
  wc: S('<path d="M7 9v12 M4 13h6 M17 9v12 M14 9h6"/><circle cx="7" cy="5" r="1.6"/><circle cx="17" cy="5" r="1.6"/>'),
  time: S('<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3"/>'),
  prep: S('<path d="M4 12h2 M11 12h2 M18 12h2"/>', 'stroke-width="4"'),
  help: S('<path d="M8 8c0-5 8-5 8 0 0 3-4 3-4 6 M12 19v.5"/>', 'stroke-width="3"'),
  warn: S('<path d="M12 4v11 M12 20v.5"/>', 'stroke-width="4"'),
  still: S('<path d="M8 5v14 M16 5v14"/>', 'stroke-width="4"'),
  share: S('<path d="M12 15V3 M7 7l5-5 5 5 M4 12v9h16v-9"/>'),
  trash: S('<path d="M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15"/>'),
  play: S('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  pause: S('<path d="M8 5v14 M16 5v14"/>', 'stroke-width="4.5"'),
  prev: S('<path d="M19 5l-10 7 10 7z" fill="currentColor"/><path d="M5 5v14"/>', 'stroke-width="3"'),
  skip: S('<path d="M5 5l10 7-10 7z" fill="currentColor"/><path d="M19 5v14"/>', 'stroke-width="3"'),
  again: S('<path d="M5 12a7.500 7.500 0 107.500-7.500H6 M10 .8L6 4.500l4 3.700"/>'),
  flag: S('<path d="M5 22V3h14l-4 5 4 5H5"/>'),
  behind: S('<circle cx="12" cy="12" r="8.500"/><path d="M12 7v10 M8 11l4-4 4 4"/>'),
  bus: S('<path d="M4 4h16v14H4z M4 12h16 M7 18v3 M17 18v3 M7.500 15h.1 M16.500 15h.1"/>'),
  trein: S('<path d="M6 3h12v14H6z M6 10h12 M9.500 13.500h.1 M14.500 13.500h.1 M8 17l-3 4 M16 17l3 4"/>'),
  phone: S('<path d="M6 2h12v20H6z M10.5 18.5h3"/>'),
  sun: S('<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3 M12 19.5v3 M1.5 12h3 M19.5 12h3 M4.6 4.6l2 2 M17.4 17.4l2 2 M19.4 4.6l-2 2 M6.6 17.4l-2 2"/>'),
  moon: S('<path d="M20 14.5A8.500 8.500 0 119.500 4 7 7 0 0020 14.500z"/>'),
  part: S('<circle cx="8" cy="8" r="3.5"/><path d="M8 1.5v1 M1.5 8h1 M3.4 3.4l.8.8 M12.6 3.4l-.8.8"/><path d="M7 20h11a3.5 3.5 0 000-7 5 5 0 00-9.6 1A3 3 0 007 20z"/>'),
  cloud: S('<path d="M7 19h11a4 4 0 000-8 6 6 0 00-11.5 1.5A3.3 3.3 0 007 19z"/>'),
  fog: S('<path d="M3 8h18 M5 13h14 M3 18h18"/>'),
  rain: S('<path d="M7 13h11a3.5 3.5 0 000-7 5.5 5.5 0 00-10.6 1A3 3 0 007 13z M8 17l-1 4 M13 17l-1 4 M18 17l-1 4"/>'),
  snowy: S('<path d="M7 13h11a3.5 3.5 0 000-7 5.5 5.5 0 00-10.6 1A3 3 0 007 13z M7 18v.1 M12 18v.1 M17 18v.1 M9.500 22v.1 M14.500 22v.1"/>', 'stroke-width="2.6"'),
  storm: S('<path d="M7 13h11a3.5 3.5 0 000-7 5.5 5.5 0 00-10.6 1A3 3 0 007 13z M13 14l-3 4h4l-3 4"/>'),
};
export const liftIcon = t => (['t-bar', 'platter', 'j-bar', 'drag_lift', 'rope_tow', 'magic_carpet'].includes(t) ? I.drag : t === 'chair_lift' ? I.chair : I.lift);

/** Status altijd met teken en woord, nooit alleen met kleur. */
export const STATUS = {
  open: ['Open', 'ok', I.check], closed: ['Dicht', 'no', I.x], preparation: ['In voorbereiding', 'warn', I.prep], unknown: ['Onbekend', 'soft', I.help],
};
export function statusTag(s, fresh = true) {
  const [w, c, i] = STATUS[s] || STATUS.unknown;
  return fresh ? `<span class="tag ${c}">${i}${w}</span>` : `<span class="tag soft">${I.time}Was ${w.toLowerCase()}</span>`;
}
/** Verversknop: wat we nu weten, wanneer er gekeken is, en (note) waarom er deze keer niets gehaald is. */
export const againBtn = (act, kop, sub, { busy = false, warn = false, note = '', cls = '' } = {}) => `<button class="chip knop ${warn ? 'warn' : ''} ${cls}" data-act="${act}" aria-busy="${busy}" aria-label="${esc([busy ? 'Ophalen' : kop, sub, note].flat().filter(Boolean).join('. '))}. Tik om te verversen">${warn && !busy ? I.warn : I.again}<span class="g"><b>${busy ? 'Ophalen' : esc(kop)}</b>${(Array.isArray(sub) ? sub : [sub]).filter(Boolean).map(x => `<small>${esc(x)}</small>`).join('')}${note && !busy ? `<small class="nb">${esc(note)}</small>` : ''}</span></button>`;
/** Timer die echt uit staat zolang de app niet in beeld is. Geeft een functie terug om hem te stoppen. */
export function every(ms, fn) {
  let t = null;
  const set = () => { clearInterval(t); t = document.hidden ? null : setInterval(fn, ms); };
  document.addEventListener('visibilitychange', set);
  set();
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', set); };
}
/** Alleen opnieuw tekenen als er echt iets veranderd is. */
const shown = new WeakMap();
export function put(el, html) {
  if (!el || shown.get(el) === html) return false;
  shown.set(el, html);
  el.innerHTML = html;
  return true;
}
let tt;
export function toast(m) {
  const t = $('#toast');
  t.textContent = m; t.hidden = false;
  clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, Math.max(3500, m.length * 60)); // lange zin, meer leestijd
}
/** Is de app nu donker? Beslist in thema.js, volgens de keuze bij Weergave. */
export const isDark = () => document.documentElement.dataset.thema === 'donker';
/** Keuze Weergave, bij Kaartlagen en in de legenda. De tik (data-act=thema) wordt in app.js afgehandeld. */
export const themeRow = () => `<div class="seg4 weer3" role="group" aria-label="Weergave">${[['auto', 'Volg telefoon', I.phone], ['light', 'Licht', I.sun], ['dark', 'Donker', I.moon]].map(([k, n, i]) => `<button data-act="thema" data-v="${k}" aria-pressed="${window.firnThema.mode === k}">${i}${n}</button>`).join('')}</div>`;
export const store = {
  get(k, d = null) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* vol */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* niets */ } },
};

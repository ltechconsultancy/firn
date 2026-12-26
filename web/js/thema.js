// Weergave: volg telefoon, licht of donker. Alleen hier wordt beslist of het donker is; de rest leest data-thema op <html>
// (app.css) of isDark() (ui.js) en luistert naar 'firn.thema'. Bewust geen media query en geen module: dit is een gewoon
// script vóór de css, zodat het eerste beeld al de goede kleur heeft. Waarom zo: het plan, 'Weergave'.
(() => {
  const root = document.documentElement, N = window.FirnNative, app = !!N?.theme, mq = matchMedia('(prefers-color-scheme: dark)');
  const MODES = ['auto', 'light', 'dark'], KEY = 'weergave';
  let mode = 'auto', phone = mq.matches, dark = null;
  /** In de app bewaart Android de keuze (die heeft hem al nodig vóór deze pagina er is) en zegt hij wat de telefoon doet. */
  const ask = () => {
    let t = {};
    try { t = app ? JSON.parse(N.theme()) : { mode: JSON.parse(localStorage.getItem(KEY)), dark: mq.matches }; } catch { /* dan volgt hij de telefoon */ }
    if (MODES.includes(t.mode)) mode = t.mode;
    if (typeof t.dark === 'boolean') phone = t.dark;
  };
  const apply = () => {
    const d = mode === 'dark' || mode === 'auto' && phone;
    if (d === dark) return;
    const first = dark === null; dark = d;
    root.dataset.thema = d ? 'donker' : 'licht';
    root.style.colorScheme = d ? 'only dark' : 'only light'; // 'only': de WebView of telefoon mag er zelf niets donker overheen doen
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', d ? '#0A0A0A' : '#FAFAFA');
    if (!first) dispatchEvent(new Event('firn.thema'));
  };
  window.firnThema = {
    get mode() { return mode; },
    set(m) {
      if (!MODES.includes(m)) return;
      mode = m;
      try { if (app) { N.setTheme(m); ask(); } else localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* dan geldt het tot de app dicht gaat */ }
      apply();
    },
  };
  if (app) {
    window.onFirnTheme = d => { phone = !!d; apply(); }; // van Android, als licht of donker van de telefoon wisselt
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { ask(); apply(); } });
  } else mq.addEventListener('change', () => { phone = mq.matches; apply(); });
  ask(); apply();
})();

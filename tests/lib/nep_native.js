// Nep-FirnNative volgens het contract in het plan. Draait in de pagina; Playwright zet window.__firn vóór dit script.
(() => {
  const F = window.__firn, S = JSON.stringify, tracks = F.tracks, log = (window.__log = []);
  let rec = F.recording || null, test = 0, nav = 0, goal = null;
  const A = { on: false, state: null, since: null, rest: null, day: null, sensor: true, ...F.auto };
  const now = () => Date.now();
  const rows = t => t.rows ||= t.csv.split('\n').filter(Boolean);
  const cut = t => { if (t.id !== rec) return t.csv; const l = rows(t), n = now(); let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; +l[m].slice(0, 13) <= n ? (a = m + 1) : (b = m); } t.n = a; return l.slice(0, a).join('\n') + (a ? '\n' : ''); };
  const sens = (o, slow) => { if (!o) return { present: false, name: null, value: null, ageMs: null }; const on = test && now() - test > 700 && o.value != null && !slow; return { present: true, name: o.name, value: on ? o.value : null, ageMs: on ? 40 : null, ...(o.needsPermission ? { needsPermission: true } : {}) }; };
  const d = F.device; let beat = 0;
  const turn = () => beat && window.onFirnCompass?.(F.compass.h, F.compass.err);
  window.__kompas = (h, err = 10) => { F.compass = { h, err }; turn(); };
  // ---- weergave (Theme.java). De telefoon = colorScheme van de browser, of window.__telefoon(donker) als de WebView zijn media query niet bijwerkt.
  // Zoals Android 12+: na setTheme verandert de stand pas even later, met window.onFirnTheme. De keuze blijft bewaard na herladen.
  const mq = matchMedia('(prefers-color-scheme: dark)'), M = { get: () => localStorage.getItem('__nep_weergave') || F.theme || 'auto', set: m => localStorage.setItem('__nep_weergave', m) };
  const night = () => (M.get() === 'auto' ? F.phone ?? mq.matches : M.get() === 'dark'); let held = null;
  const turned = () => { const n = night(); if (n === held) return; held = n; window.onFirnTheme?.(n); };
  mq.addEventListener('change', turned); window.__telefoon = d => { F.phone = d; turned(); };
  window.FirnNative = {
    theme: () => { held ??= night(); return S({ mode: M.get(), dark: held }); },
    setTheme: m => { log.push(['setTheme', m]); M.set(m); setTimeout(turned, 60); return S({ ok: true }); },
    state: () => { const t = rec && tracks.find(x => x.id === rec); let f = null; if (t) { cut(t); const r = t.n && rows(t)[t.n - 1].split(','); if (r) f = { t: +r[0], lat: +r[1], lon: +r[2], alt: +r[3], speed: r[5] ? +r[5] : null, acc: +r[6] }; }
      return S({ recording: !!rec, id: rec, startedAt: rec ? +rec : null, points: t ? t.n : 0, lastFix: f, baro: !!d.sensors.pressure, perm: { ...d.perm, battery: d.battery.unrestricted }, gps: d.gnss.enabled, version: '0.3.0', auto: { on: A.on, state: rec ? (A.state === 'pauze' ? 'pauze' : 'opnemen') : A.on ? 'wacht' : 'uit', since: A.since || (rec ? +rec : now()), rest: A.on && !rec ? A.rest : null, day: A.day, sensor: A.sensor }, navigating: !!nav || !!goal, approach: !!goal, voice: nav ? (F.voice === false ? 'geen' : 'ok') : 'uit' }); },
    start: () => { log.push(['start']); if (!d.perm.location) return S({ ok: false, reason: 'permission' }); if (!d.gnss.enabled) return S({ ok: false, reason: 'gps_off' }); rec = String(now()); tracks.unshift({ id: rec, csv: '' }); setTimeout(() => window.onFirnEvent?.({ type: 'state' })); return S({ ok: true }); },
    stop: () => { log.push(['stop']); const t = tracks.find(x => x.id === rec); if (t) { t.csv = cut(t); t.rows = null; } rec = null; A.state = null; if (A.on) A.rest = now() + 12 * 3600e3; return S({ ok: true }); },
    listTracks: () => S([...tracks].sort((a, b) => b.id - a.id).map(t => { const c = cut(t), l = c.lastIndexOf('\n', c.length - 2); return { id: t.id, startedAt: +t.id, endedAt: +c.slice(l + 1, l + 14) || +t.id, points: rows(t).length, bytes: c.length }; })),
    readTrack: (id, from) => { const t = tracks.find(x => x.id === id); return t ? cut(t).slice(from) : ''; },
    deleteTrack: id => { log.push(['delete', id]); const i = tracks.findIndex(x => x.id === id); if (i < 0 || id === rec) return S({ ok: false }); tracks.splice(i, 1); return S({ ok: true }); },
    share: (name, mime, text) => { log.push(['share', name, mime, text]); return S({ ok: true }); },
    openSettings: w => { log.push(['settings', w]); return S({ ok: true }); }, keepScreenOn: on => { log.push(['screen', on]); return S({ ok: true }); },
    // kompas (Compass.java). native: { compass: { h, err } } of later window.__kompas(h, err); null = geen kompas. err loopt mee zoals Android hem geeft.
    compass: (on, lat, lon) => { log.push(['compass', on, lat, lon]); clearInterval(beat); beat = 0; if (!F.compass) return S({ ok: false, reason: 'none' }); if (on) { beat = setInterval(turn, 400); setTimeout(turn, 20); } return S({ ok: true }); },
    deviceTest: on => { log.push(['deviceTest', on]); test = on ? now() : 0; return S({ ok: true }); },
    device: () => { const g = d.gnss, on = test && now() - test > 900 && g.enabled && d.perm.location && g.acc != null; return S({ model: d.model, android: d.android, compass: { present: !!d.compass, heading: null, error: null, ageMs: null, ...(d.compass && test && now() - test > 700 ? { ...d.compass, ageMs: 40 } : {}) }, sensors: Object.fromEntries(['pressure', 'accelerometer', 'gyroscope', 'magnetometer', 'stepCounter'].map(k => [k, sens(d.sensors[k], k === 'stepCounter' && !d.walk)])), gnss: { enabled: g.enabled, satsSeen: on ? g.satsSeen : 0, satsUsed: on ? g.satsUsed : 0, dualFreq: on ? g.dualFreq : null, acc: on ? g.acc : null, ageMs: on ? 300 : null }, battery: d.battery, perm: d.perm, storageFreeMb: d.storageFreeMb, recorder: d.recorder ? { ...d.recorder, active: !!rec } : null, lastRecording: d.lastRecording }); },
    // ---- automatisch opnemen (AUTO). Een test zet de stand met auto: { on, state, since, rest, day, sensor }.
    auto: on => { log.push(['auto', on]); if (on && !d.perm.location) return S({ ok: false, reason: 'permission' }); if (on && !d.gnss.enabled) return S({ ok: false, reason: 'gps_off' }); A.on = on; A.rest = null; return S({ ok: true }); },
    goOn: () => { log.push(['goOn']); const t = tracks.find(x => x.id === A.day); if (!t) return S({ ok: false, reason: 'gone' }); rec = A.day; A.day = null; A.state = 'opnemen'; return S({ ok: true }); },
    // ---- liftstatus vaker (Bron.java). bron: { sleutel: tekst } in open(); de tekst zelf komt van /bron/<sleutel>, zie app.mjs
    page: key => { log.push(['page', key]); setTimeout(() => window.onFirnPage?.({ key, ok: !!F.bron?.includes(key), status: F.bron?.includes(key) ? 200 : 0 }), 30); return S({ ok: true }); },
    // ---- de melding (Rec.java, Board.java). native: { note: { style, small, secret, live, canLive, allowed, channel, lock, ... } }
    note: text => { log.push(['note', text]); return S({ ok: true }); }, noteRoute: text => { log.push(['noteRoute', text]); return S({ ok: true }); }, noteAreas: text => { log.push(['noteAreas', text]); return S({ ok: true }); },
    // ---- volgen (Volgen.java). native: { volg: { server, fixed, on, ... } }; zonder volg kan deze app het niet. window.__volg = de stand, aan te passen in de test
    ...(F.volg ? { volg: () => S(window.__volg ||= { server: '', fixed: true, ended: '', erasing: false, ...F.volg }), volgSeen: () => { window.__volg.ended = ''; return S({ ok: true }); }, shareText: t => { log.push(['shareText', t]); return S({ ok: true }); },
      volgStart: j => { const o = JSON.parse(j), v = window.__volg; log.push(['volgStart', o]); const nu = { me: 'ikzelf00001', owner: !o.link, name: o.name, until: o.until, made: false, eyes: 0, people: 1, failing: false }; if (o.groep) { v.deel = nu; setTimeout(() => { nu.made = true; window.onFirnEvent?.({ type: 'state' }); }, 300); return S({ ok: true }); } v.on = { link: o.link || v.server + '/volg/#1.AAECAwQFBgcICQoLDA0ODw.EBESExQVFhcYGRobHB0eHw', me: 'ikzelf00001', owner: !o.link, name: o.name, until: o.until, made: false, eyes: 0, people: 1, failing: false }; setTimeout(() => { v.on.made = true; v.on.people = o.link ? 2 : 1; window.onFirnEvent?.({ type: 'state' }); }, 300); return S({ ok: true }); },
      volgStop: k => { log.push(['volgStop', k]); if (k !== 'groep') delete window.__volg.on; if (k !== 'link') delete window.__volg.deel; return S({ ok: true }); },
      groepIn: j => { window.__volg.groep = JSON.parse(j); log.push(['groepIn', JSON.parse(j)]); return S({ ok: true }); }, groepUit: () => { log.push(['groepUit']); delete window.__volg.groep; delete window.__volg.deel; return S({ ok: true }); }, groepLink: () => { const l = F.volg.invite || ''; F.volg.invite = ''; return l; }, volgOn: () => { window.__volg.on.asleep = false; return S({ ok: true }); }, volgServer: u => { log.push(['volgServer', u]); if (!/^https:/.test(u)) return S({ ok: false }); window.__volg.server = u; return S({ ok: true }); } } : {}),
    noteState: () => S({ style: 'zwart', small: false, secret: false, live: false, canLive: false, liveNo: false, allowed: d.perm.notify, channel: true, quiet: false, channelLock: true, lock: null, demo: false, ...F.note }),
    setNote: (k, v) => { log.push(['setNote', k, v]); F.note = { ...F.note, [k]: v === 'true' ? true : v === 'false' ? false : v }; return S({ ok: true }); },
    noteDemo: on => { log.push(['noteDemo', on]); if (on && !d.perm.notify) return S({ ok: false, reason: 'notify' }); F.note = { ...F.note, demo: on }; return S({ ok: true }); },
    done: text => { log.push(['done', text]); }, // alleen in ververs.html (Refresher.java)
    // ---- navigeren (AUTO). Metingen komen uit het lopende spoor; een test kan ook zelf window.onFirnFix({...}) aanroepen.
    say: text => { log.push(['say', text]); return S(F.voice === false ? { ok: false, reason: 'voice' } : { ok: true }); },
    vibrate: p => { log.push(['vibrate', JSON.parse(p)]); return S({ ok: true }); },
    // aanloop (Way.java): wel metingen, geen opname. De test geeft ze zelf met window.onFirnFix.
    approach: o => { const g = JSON.parse(o); log.push(['approach', g]); if (!d.perm.location) return S({ ok: false, reason: 'permission' }); if (!d.gnss.enabled) return S({ ok: false, reason: 'gps_off' }); goal = g; return S({ ok: true }); },
    navigate: on => {
      log.push(['navigate', on]); goal = null;
      if (on && !rec) { const r = JSON.parse(window.FirnNative.start()); if (!r.ok) return S(r); }
      clearInterval(nav); nav = 0;
      let last = 0;
      if (on) nav = setInterval(() => { const f = JSON.parse(window.FirnNative.state()).lastFix; if (f && f.t !== last) { last = f.t; window.onFirnFix?.(f); } }, 1000);
      return S({ ok: true });
    },
  };
  // ---- updateknop: window.FirnUpdate, zie Updater.java. Alleen met update: { release, ... } in de opties.
  // release = wat er te vinden is (null = niets nieuws), known = al eerder gevonden, fail = reden na het downloaden,
  // allowed: false = apps installeren staat uit (zet het aan en roep window.__updateResume()), install: 'cancelled' | 'ok'.
  if (F.update) {
    const C = F.update, u = { status: 'idle', msg: null, release: C.known ? C.release : null, done: 0 };
    let timer = 0, lastAuto = 0, lastManual = 0;
    const tell = () => setTimeout(() => window.onFirnUpdate?.());
    const set = (status, msg = null) => { u.status = status; u.msg = msg; tell(); };
    const ok = reason => { tell(); return S(reason ? { ok: false, reason } : { ok: true }); };
    const install = () => {
      if (rec) { u.msg = 'recording'; return ok('recording'); }
      if (C.allowed === false) { set('permission'); return S({ ok: false, reason: 'permission' }); }
      set('confirm');
      if (C.install === 'cancelled') setTimeout(() => set('ready', 'cancelled'), 150);
      return ok();
    };
    window.__updateResume = () => { if (u.status === 'permission') { if (C.allowed === false) { u.msg = 'permission_off'; tell(); } else install(); } };
    window.FirnUpdate = {
      info: () => S({ version: '0.3.0', ...u, metered: !!C.metered, recording: !!rec, auto: A.on }),
      check: manual => {
        log.push(['updateCheck', manual]);
        const t = now(), before = u.status;
        if (['checking', 'downloading', 'installing', 'confirm', 'permission'].includes(before)) return S({ ok: false, reason: 'busy' });
        if (manual ? t - lastManual < 60e3 : t - Math.max(lastAuto, lastManual) < 86400e3) return S({ ok: false, reason: 'wacht' });
        if (C.online === false) { if (manual) set(u.status, 'offline'); return S({ ok: false, reason: 'offline' }); }
        manual ? (lastManual = t) : (lastAuto = t);
        const kept = manual ? null : u.msg;
        set('checking', kept);
        setTimeout(() => { u.release = C.release || null; set(C.release && before === 'ready' ? 'ready' : 'idle', manual ? (C.release ? null : 'none') : kept); }, 100);
        return S({ ok: true });
      },
      download: () => {
        log.push(['updateDownload']);
        if (rec) { set(u.status, 'recording'); return S({ ok: false, reason: 'recording' }); }
        u.done = 0; set('downloading');
        let n = 0;
        timer = setInterval(() => {
          u.done = Math.round(u.release.size * Math.min(1, ++n / (C.steps || 4))); tell();
          if (n < (C.steps || 4)) return;
          clearInterval(timer);
          if (C.fail) return set('idle', C.fail);
          u.status = 'ready'; install();
        }, C.stepMs || 100);
        return S({ ok: true });
      },
      cancel: () => { log.push(['updateCancel']); clearInterval(timer); set('idle', 'stopped'); return S({ ok: true }); },
      install: () => { log.push(['updateInstall']); return install(); },
      allow: () => { log.push(['updateAllow']); return S({ ok: true }); },
    };
  }
  // ---- delen: window.FirnDeel, zie MediaBridge.java. __files: wat er naar Android ging; __enc: nep-encoder voor de terugval (zie tests/delen.test.mjs)
  if (!F.noDeel) {
    const files = (window.__files = []), bin = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
    window.FirnDeel = {
      open: (name, mime) => { if (F.full) return S({ ok: false, reason: 'vol' }); files.push({ name, mime, parts: [] }); return S({ ok: true, id: files.length }); },
      write: (id, b) => { files[id - 1].parts.push(bin(b)); return S({ ok: true }); },
      close: id => { const f = files[id - 1]; f.blob = new Blob(f.parts, { type: f.mime }); f.parts = null; return S({ ok: true, bytes: f.blob.size }); },
      drop: id => { files[id - 1].dropped = true; return S({ ok: true }); },
      share: ids => { log.push(['deel', JSON.parse(ids).map(i => files[i - 1].name)]); return S({ ok: true }); }, save: id => { log.push(['bewaar', files[id - 1].name]); return S({ ok: true }); },
      picked: () => S(F.picked || {}),
    };
  }
})();

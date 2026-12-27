// De Android-schil (window.FirnNative). In een gewone browser bestaat hij niet: dan is alles alleen-lezen.
const N = () => globalThis.window?.FirnNative;
export const has = () => !!N();
const J = (f, d) => { try { return JSON.parse(f()) ?? d; } catch { return d; } };
export const state = () => (has() ? J(() => N().state(), {}) : {});
export const start = () => J(() => N().start(), { ok: false, reason: 'fout' });
export const stop = () => J(() => N().stop(), { ok: false });
export const listTracks = () => (has() ? J(() => N().listTracks(), []) : []);
export const readTrack = (id, from = 0) => { try { return N().readTrack(id, from) || ''; } catch { return ''; } };
export const deleteTrack = id => J(() => N().deleteTrack(id), { ok: false });
export const share = (name, mime, text) => J(() => N().share(name, mime, text), { ok: false });
export const openSettings = w => { try { N().openSettings(w); } catch { /* geen schil */ } };
export const keepScreenOn = on => { try { N().keepScreenOn(on); } catch { /* geen schil */ } };
export const device = () => (has() && N().device ? J(() => N().device(), {}) : null);
export const deviceTest = on => { try { N().deviceTest(on); } catch { /* geen schil */ } };

/** Kijkrichting aan of uit; daarna komt window.onFirnCompass(graden vanaf het echte noorden, hoeveel graden hij ernaast kan zitten). */
export const compass = (on, lat, lon) => J(() => N().compass(!!on, lat, lon), { ok: false, reason: 'none' });

// Automatisch opnemen. state().auto: { on, state: uit|wacht|opnemen|pauze|stil, since, rest, day, sensor }.
export const auto = on => J(() => N().auto(!!on), { ok: false, reason: 'fout' });
/** De dag die vanzelf klaar was (auto.day) weer openen en doorgaan met opnemen. */
export const goOn = () => J(() => N().goOn(), { ok: false, reason: 'fout' });

// Navigeren. Zolang navigate(true) aan staat roept Android elke seconde window.onFirnFix({t,lat,lon,alt,speed,acc,dir,dirAcc}) aan (dir = koers in graden),
// ook met het scherm uit; de opname start zo nodig mee (reden bij ok:false: permission | gps_off | storage | service).
export const navigate = on => J(() => N().navigate(!!on), { ok: false, reason: 'fout' });
/** Op weg naar het begin: { lat, lon, label, until }. Ook metingen via onFirnFix (ver weg om de paar minuten), maar geen opname; die start pas met navigate(true). */
export const approach = o => J(() => N().approach(JSON.stringify(o)), { ok: false, reason: 'fout' });
/** Nederlandse stem; een nieuwe tekst vervangt de vorige. reason: voice (geen Nederlandse stem: openSettings('voice')) | tts. */
export const say = text => J(() => N().say(String(text)), { ok: false, reason: 'fout' });
/** Zoals navigator.vibrate: 200 of [aan, uit, aan]. */
export const vibrate = p => J(() => N().vibrate(JSON.stringify(p)), { ok: false });

// Volgen (volgen.js, Volgen.java). volg(): { server, fixed, ended, erasing, on: { link, me, owner, name, until, made, eyes, people, failing, ok, asleep, ... } }.
export const canVolg = () => has() && !!N().volg;
export const volg = () => (canVolg() ? J(() => N().volg(), {}) : {});
/** reason: server | link | name | time | permission | gps_off | service. */
export const volgStart = o => J(() => N().volgStart(JSON.stringify(o)), { ok: false, reason: 'fout' });
/** k: link | groep, leeg = allebei. */
export const volgStop = (k = '') => J(() => N().volgStop(k), { ok: false });
export const groepIn = o => J(() => N().groepIn(JSON.stringify(o)), { ok: false });
export const groepUit = () => J(() => N().groepUit(), { ok: false });
/** Uitnodiging waarmee de app geopend is; één keer. */
export const groepLink = () => { try { return (canVolg() && N().groepLink()) || ''; } catch { return ''; } };
export const volgOn = () => J(() => N().volgOn(), { ok: false, reason: 'fout' });
export const volgSeen = () => J(() => N().volgSeen(), { ok: false });
export const volgServer = url => J(() => N().volgServer(String(url)), { ok: false });
export const shareText = t => J(() => N().shareText(String(t)), { ok: false });

// De doorlopende melding (melding.js, meldkeuze.js). Android tekent hem, ook met de app dicht.
export const canNote = () => has() && !!N().noteAreas;
export const note = text => J(() => N().note(text), { ok: false });
export const noteRoute = text => J(() => N().noteRoute(text), { ok: false });
export const noteAreas = text => J(() => N().noteAreas(text), { ok: false });
/** { style, small, secret, live, canLive, liveNo, allowed, channel, quiet, channelLock, lock, demo } */
export const noteState = () => (has() && N().noteState ? J(() => N().noteState(), {}) : {});
export const setNote = (k, v) => J(() => N().setNote(k, String(v)), { ok: false });
export const noteDemo = on => J(() => N().noteDemo(!!on), { ok: false, reason: 'service' });
/** Alleen in ververs.html. */
export const noteDone = text => { try { N().done(text); } catch { /* gewone browser */ } };

// Pagina van een skigebied ophalen (lijst van toegestane adressen staat in Bron.java). Geeft de tekst van de pagina; mislukt = fout.
const waiting = {};
export const canPage = () => has() && !!N().page;
export function page(key) {
  if (waiting[key]) return waiting[key].p;
  const w = waiting[key] = {};
  w.p = new Promise((yes, no) => {
    const timer = setTimeout(() => w.done({ ok: false, reason: 'tijd' }), 40000);
    w.done = r => {
      clearTimeout(timer); delete waiting[key];
      if (r.ok) fetch('/bron/' + key).then(q => (q.ok ? q.text() : Promise.reject(new Error('weg')))).then(yes, no); else no(new Error(r.reason || 'mislukt'));
    };
    const r = J(() => N().page(key), { ok: false });
    if (!r.ok) w.done(r);
  });
  return w.p;
}
if (globalThis.window) window.onFirnPage = r => waiting[r.key]?.done(r);

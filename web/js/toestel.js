// Toestelcheck: niets aannemen, meten. Aanwezig is niet hetzelfde als werkend.
import { $, I, num, esc, dur, every, put } from './ui.js';
import * as native from './native.js';
import { D } from './data.js';
import * as live from './live.js';
import { AREAS } from './names.js';
import { go } from './app.js';
import * as K from './klap.js';
import { demo } from './meldkeuze.js';
import * as Web from './browser.js';

let el, t0, net = null;
const V = { ok: ['Werkt', 'ok', I.check], bad: ['Werkt niet', 'no', I.x], none: ['Niet aanwezig', 'soft', I.x], wait: ['Nog niet getest', 'soft', I.help], todo: ['Regelen', 'warn', I.warn] };
export function show(root) {
  el = root; t0 = Date.now(); net = null;
  if (native.has()) native.deviceTest(true);
  ping();
  el.innerHTML = '<div class="page"></div>';
  draw();
  const stop = every(1000, draw);
  return () => { stop(); native.deviceTest(false); el = null; };
}
async function ping() { // internet testen met een bestand dat we toch al ophalen: hooguit één keer per uur
  if (!navigator.onLine) { net = false; return; }
  const k = 'lr_' + AREAS.hintertux.lr, e = await live.load(k);
  net = navigator.onLine && e ? (Date.now() - e.at < 3600e3 ? true : false) : navigator.onLine ? null : false;
  if (el) draw();
}
const row = (st, name, val, txt, btn) => `<div class="check tall" data-row="${esc(name)}" data-st="${st}"><div class="row"><b class="g">${name}</b><span class="tag ${V[st][1]}">${V[st][2]}${V[st][0]}</span></div>${val ? `<p class="mono val">${val}</p>` : ''}<p class="small">${txt}</p>${btn ? `<button class="btn pri" data-act="settings" data-w="${btn[0]}">${btn[1]}</button>` : ''}</div>`;

/** Oordeel over een sensor: bestaat hij, en levert hij verse metingen? */
export function judge(s, waited, slow) {
  if (!s || !s.present) return 'none';
  if (s.value != null && s.ageMs != null && s.ageMs < (slow ? 60000 : 5000)) return 'ok';
  if (s.needsPermission || slow || waited < 6000) return 'wait';
  return 'bad';
}
/** Hoe neemt Firn op met het scherm uit, en waarom? Zie BatchGate.java. */
const WHY = {
  start: 'Firn test dit vanzelf als het scherm een paar minuten uit is.', scherm: 'Firn test dit vanzelf als het scherm een paar minuten uit is.', proef: 'Firn is het nu aan het testen.', ok: '',
  los: 'De gps levert elke meting los. De chip kan niet opsparen, of een andere app gebruikt de gps ook.', stil: 'Er kwam even niets binnen.', gat: 'Bij het opsparen vielen er metingen weg.',
  laat: 'De metingen kwamen te laat binnen.', tijd: 'De tijden klopten niet.', wissel: 'Het wisselen kostte te veel metingen.', oud: 'Dat kan pas vanaf Android 12.', accu: 'Zet eerst de batterijbeperking uit.',
  baro: 'De barometer kan niet mee opsparen.', wekker: 'Android geeft Firn geen wekker als vangnet.', eerder: 'Bij de vorige opnames ging het opsparen mis. Na een update probeert Firn het opnieuw.',
};
export function mode(r) {
  const same = 'Elke seconde een punt, dat blijft gelijk.';
  if (!r) return ['wait', '', `Nog geen opname gemaakt. Dan kijkt Firn of de gps-chip metingen kan opsparen, zodat de processor vaker slaapt. ${same}`];
  if (r.bundledPct > 0 && !r.off) return ['ok', `Gebundeld met het scherm uit, ${num(r.bundledPct)}% van de metingen`, `De gps-chip spaart steeds 7 seconden op en de processor slaapt ertussen. Met de app open komt elke meting meteen. ${same}`];
  if (r.off) return ['ok', 'Gewoon', `De processor blijft wakker. ${WHY[r.why] || ''} ${same}`];
  return ['wait', 'Gewoon', `${WHY[r.why] || ''} ${r.active && !['start', 'scherm', 'proef'].includes(r.why) ? 'Straks probeert Firn het nog eens. ' : ''}${same}`];
}
/** Mag de melding er zijn, en staat hij ook op het vergrendelscherm? n: native.noteState(). */
export function noteRow(d, n) {
  const xiaomi = /xiaomi|redmi|poco/i.test(d.model || ''), hidden = n.lock === false || n.channelLock === false;
  const [st, txt, btn] = !d.perm?.notify ? ['todo', 'Zonder toestemming zie je geen melding: geen afslagen, geen snelheid.', ['note', 'Regel']]
    : n.channel === false ? ['todo', 'De soort "Navigatie en opname" staat uit bij Android.', ['note', 'Zet aan']]
      : hidden ? ['todo', 'Hij staat niet op je vergrendelscherm. Dat zet je aan bij de meldingen van Android.', ['note', 'Regel']]
        : ['ok', `Navigatie, opname en open liften, in de balk en op je vergrendelscherm.${xiaomi ? ' Staat hij niet op je vergrendelscherm? Zet dan bij Instellingen "Op vergrendelscherm tonen" aan.' : ''}`, xiaomi ? ['note', 'Instellingen'] : null];
  const more = d.perm?.notify && n.style ? `<div class="twee"><button class="btn" data-act="demo" data-on="${!n.demo}">${n.demo ? 'Stop voorbeeld' : 'Voorbeeld tonen'}</button><button class="btn" data-act="melding">Stijl kiezen</button></div>` : '';
  return row(st, 'Melding', '', txt, btn).replace(/<\/div>$/, `${more}</div>`);
}
const WIND = ['noord', 'noordoost', 'oost', 'zuidoost', 'zuid', 'zuidwest', 'west', 'noordwest'];
/** Werkt het kompas, en hoe ver kan het ernaast zitten? Boven de 45 graden toont de kaart geen kijkrichting (richting.js). */
export function compassRow(k, field, waited) {
  const j = judge(k && { ...k, value: k.heading }, waited), off = j === 'ok' && k.error > 45;
  return row(off ? 'todo' : j, 'Kompas', j === 'ok' ? `${WIND[Math.round(k.heading / 45) % 8]}, ${num(k.heading)}°, ± ${num(k.error)}°${field?.value != null ? `, ${num(field.value)} µT` : ''}` : '',
    off ? 'Het kompas is in de war. Draai een paar keer een 8 met je telefoon, weg van metaal. Een magneet in je hoesje stoort ook.'
      : { ok: k?.error > 20 ? 'Voor de kijkrichting bij je stip op de kaart. Een paar keer een 8 draaien met je telefoon maakt hem nauwkeuriger.' : 'Voor de kijkrichting bij je stip op de kaart.', none: 'De stip op de kaart wijst dan alleen je rijrichting.', bad: 'De sensor bestaat, maar geeft geen metingen. De stip op de kaart wijst dan alleen je rijrichting.', wait: 'De sensor bestaat. Wacht op de eerste meting.' }[j]);
}
function draw() {
  if (!el) return;
  const d = native.device(), w = Date.now() - t0, page = $('.page', el), sc = page.scrollTop, R = { rec: [], sens: [], data: [] };
  if (d && d.sensors) {
    const g = d.gnss || {}, s = d.sensors, fix = g.acc != null && g.ageMs != null && g.ageMs < 5000;
    R.rec.push(!d.perm?.location ? row('todo', 'Locatie', '', 'Zonder toestemming kan Firn niet opnemen.', ['location', 'Regel'])
      : !g.enabled ? row('todo', 'Gps', '', 'Locatie staat uit op de telefoon.', ['location', 'Zet aan'])
        : row(fix ? 'ok' : w < 45000 ? 'wait' : 'bad', 'Gps', fix ? `± ${num(g.acc)} m, ${g.satsUsed} van ${g.satsSeen} satellieten` : g.satsSeen ? `${g.satsSeen} satellieten in zicht` : '',
          fix ? (g.dualFreq === true ? 'Ontvangt twee frequenties. Dat helpt tussen de bergen.' : g.dualFreq === false ? 'Ontvangt één frequentie. Goed genoeg voor pisten en liften.' : 'Of hij twee frequenties ontvangt, is nog niet te zien.') : w < 45000 ? 'Zoekt nog. Binnen duurt dit lang, ga naar buiten.' : 'Nog geen plek gevonden. Probeer het buiten, met vrij zicht.'));
    const p = s.pressure, pj = judge(p, w);
    R.rec.push(row(pj, 'Barometer', pj === 'ok' ? `${num(p.value, 1)} hPa` : '', {
      ok: 'Firn gebruikt hem voor hoogteverschil, geijkt met het hoogtemodel.', none: 'Geen probleem: de hoogte komt uit gps en het hoogtemodel.',
      bad: 'De sensor bestaat, maar geeft geen metingen. De hoogte komt uit gps en het hoogtemodel.', wait: 'De sensor bestaat. Wacht op de eerste meting.' }[pj]));
    R.rec.push(d.battery?.unrestricted ? row('ok', 'Geen batterijbeperking', '', 'Android laat de opname doorlopen met het scherm uit.') : row('todo', 'Batterijbeperking', '', 'Android kan de opname stoppen als het scherm uit is.', ['battery', 'Regel']));
    R.rec.push(noteRow(d, native.noteState()));
    { const a = native.state().auto; if (a) R.rec.push(a.sensor ? row('ok', 'Seintje bij beweging', '', 'Daardoor kan de gps uit in de hut en voor de eerste lift.') : row('none', 'Seintje bij beweging', '', 'Automatisch opnemen werkt, maar Firn kijkt vaker met de gps en pauzeert niet.')); }
    const L = d.lastRecording, gap = L?.longestGapS, pct = L?.expected ? Math.min(100, L.points / L.expected * 100) : null, bt = L?.battery;
    R.rec.push(!L ? row('wait', 'Opname met scherm uit', '', 'Maak een opname van een paar minuten met het scherm uit. Daarna staat hier of Android hem onderbrak.')
      : row(gap <= 5 && pct >= 99 ? 'ok' : 'bad', 'Laatste opname', `langste gat ${gap < 90 ? num(gap) + ' s' : dur(gap)}${pct != null ? `, ${num(pct, pct > 99 && pct < 100 ? 1 : 0)}% compleet` : ''}`,
        gap <= 5 ? 'Niet onderbroken.' : gap < 60 ? 'Korte gaten. Dat kan door slechte ontvangst komen, bijvoorbeeld in een liftstation.' : 'Lang gat. Android heeft de opname waarschijnlijk stilgezet, of er was lang geen ontvangst.', gap >= 60 ? ['autostart', 'Autostart'] : null));
    { const [st, val, txt] = mode(d.recorder); R.rec.push(row(st, 'Manier van opnemen', val, txt.replace(/ +/g, ' ').trim())); }
    if (bt) R.rec.push(`<div class="check tall" data-row="Batterij tijdens opname"><b>Batterij bij de laatste opname</b><p class="mono val">${bt.charged ? 'Lag aan de lader' : bt.pctPerHour == null ? 'Opname te kort om te meten' : `${num(bt.pctPerHour, 1)}% per uur${bt.mAhPerHour != null ? `, ${num(bt.mAhPerHour)} mAh` : ''}`}</p><p class="small">${[bt.screenOnMin != null && `Scherm ${num(bt.screenOnMin)} min aan`, bt.awakePct != null && `processor ${num(bt.awakePct)}% wakker`, bt.tempMinC != null && `koudste ${num(bt.tempMinC)}°`].filter(Boolean).join(', ')}. Alleen ter informatie.</p></div>`);
    const S = (k, n, f, use, slow, hint) => { const j = judge(s[k], w, slow); R.sens.push(row(j, n, j === 'ok' ? f(s[k].value) : '', s[k]?.needsPermission ? 'Alleen te testen met toestemming voor beweging. Firn heeft hem niet nodig en vraagt die dus niet.' : j === 'wait' && hint ? hint : use)); };
    S('accelerometer', 'Versnelling', v => `${num(v, 1)} m/s²`, 'Firn gebruikt hem nog niet.');
    S('gyroscope', 'Draaiing', v => `${num(v, 2)} rad/s`, 'Firn gebruikt hem nog niet.');
    R.sens.push(compassRow(d.compass, s.magnetometer, w));
    S('stepCounter', 'Stappenteller', v => `${num(v)} stappen`, 'Firn gebruikt hem nog niet.', true, 'Loop een paar stappen om te testen.');
    R.data.push(row(d.storageFreeMb > 200 ? 'ok' : 'bad', 'Opslag', `${d.storageFreeMb > 2000 ? num(d.storageFreeMb / 1024) + ' GB' : num(d.storageFreeMb) + ' MB'} vrij`, 'Een skidag kost ongeveer 2 MB.'));
  } else {
    R.rec.push(row(navigator.geolocation ? 'wait' : 'none', 'Plek op de kaart', '', navigator.geolocation ? 'Tik op de kaart op Mijn plek om dit te testen.' : 'Deze browser geeft geen plek door.'));
    R.rec.push(...Web.rijen(row), row('none', 'Opnemen', '', 'Dat kan alleen in de Android-app.'));
  }
  const n = D.runs.length + D.lifts.length, z = live.look();
  R.data.push(row(n > 100 ? 'ok' : 'bad', 'Kaart zonder internet', n ? `${num(D.runs.length)} pistestukken, ${num(D.lifts.length)} liften` : '', native.has() ? 'De hele kaart en het hoogtemodel zitten in de app.' : Web.SITE ? 'Wat er bewaard is, staat in de legenda bij Op dit toestel.' : 'De kaart komt van deze pagina.'));
  R.data.push(row(net === null ? 'wait' : net ? 'ok' : 'bad', 'Internet', '', net === false ? native.has() ? 'Geen verbinding. Kaart, zoeken, opnemen en dagen werken gewoon door.' : 'Geen verbinding. Kaart, zoeken en routes werken door als ze bewaard zijn.' : 'Alleen nodig voor liftstatus, sneeuw en weer.'));
  R.data.push(row(z.k === 'leeg' ? 'wait' : z.k === 'oud' ? 'bad' : 'ok', 'Liftstatus', z.at ? `nagekeken ${live.when(z.at)}, stand ${live.when(z.stand)}` : '', { leeg: 'Nog niet opgehaald.', nu: 'Van vandaag. De kaart toont wat dicht is.', oud: 'Te oud. De kaart toont daarom niet wat dicht is.' }[z.k] || `${z.kop}. ${z.next ? z.next + '.' : ''}`));
  const todo = (R.rec.join('').match(/data-st="(todo|bad)"/g) || []).length;
  const same = !put(page, `<div class="head"><div class="row"><button class="btn sq" data-act="back" aria-label="Terug">${I.back}</button><div><h1 style="font-size:26px">Toestelcheck</h1><p class="kick" style="margin-top:3px;letter-spacing:.02em;text-transform:none">${d?.model ? `${esc(d.model)}, Android ${esc(d.android)}` : 'Browser'}</p></div></div></div>
    ${d?.sensors ? `<section class="card" style="${todo ? 'background:var(--yellow);color:#0A0A0A' : ''}"><h2>${todo ? `Nog ${todo} ${todo === 1 ? 'punt' : 'punten'}` : 'Klaar om op te nemen'}</h2><p style="margin-top:4px">${todo ? 'Kijk hieronder wat er te doen is.' : 'Alles wat nodig is, werkt of is niet nodig.'}</p></section>` : ''}
    ${K.fold('check-opname', native.has() ? 'Voor de opname' : 'Deze browser', R.rec.join(''), { val: todo ? `Nog ${todo}` : '' })}
    ${R.sens.length ? K.fold('check-sensoren', 'Andere sensoren', R.sens.join('')) : ''}
    ${K.fold('check-app', 'App en gegevens', R.data.join(''))}
    ${d?.battery ? `<p class="small">Batterij nu ${num(d.battery.pct)}%${d.battery.charging ? ', laadt op' : ''}. Sensoren en gps staan alleen aan zolang dit scherm open is${native.state().recording ? ', en tijdens de opname' : ''}.</p>` : ''}`);
  if (!same) page.scrollTop = sc;
}
export const acts = { back: () => go(native.has() ? 'opnemen' : 'info'), melding: () => go('melding'), demo(b) { demo(b.dataset.on === 'true'); draw(); }, settings: b => native.openSettings(b.dataset.w) };

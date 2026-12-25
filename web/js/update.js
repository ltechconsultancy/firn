// Updateknop. Alleen in de Android-app (window.FirnUpdate); in een gewone browser bestaat dit niet.
// Android doet het kijken, downloaden, controleren en installeren (Update.java, Updater.java); hier staan alleen het beeld en de zinnen.
// Niets komt vanzelf in beeld tijdens een opname, navigeren of terugkijken.
import { $, I, num, esc, every, put, store } from './ui.js';
import * as native from './native.js';

const U = () => globalThis.window?.FirnUpdate;
export const has = () => !!U();
const J = (f, d) => { try { return JSON.parse(f()) ?? d; } catch { return d; } };
const info = () => J(() => U().info(), {});

const MSG = {
  none: 'Je hebt de nieuwste versie.',
  offline: 'Geen internet. Probeer het later nog eens.',
  net: 'De server is niet bereikbaar. Probeer het later nog eens.',
  rate: 'GitHub vraagt om even te wachten. Probeer het over een uur.',
  http: 'De server geeft een fout. Probeer het later nog eens.',
  bad: 'Het antwoord van de server klopt niet. Er is niets gedaan.',
  insecure: 'De server stuurde naar een onveilig adres. Gestopt.',
  wacht: 'Net al gekeken. Wacht een minuut en probeer het dan.',
  stopped: 'Download gestopt. Er is niets veranderd.',
  storage: 'Het bestand opslaan is niet gelukt.',
  size: 'Het bestand is niet compleet. Het is weggegooid.',
  sha: 'Het bestand klopt niet met het controlegetal. Het is weggegooid.',
  pkg: 'Dit bestand is niet van Firn. Het is weggegooid.',
  signer: 'Het bestand is niet door dezelfde maker ondertekend. Het is weggegooid.',
  code: 'Dit is geen nieuwere versie. Het bestand is weggegooid.',
  recording: 'Stop eerst je opname.',
  permission_off: 'Installeren staat nog uit voor Firn.',
  cancelled: 'Je hebt de installatie afgebroken. Er is niets veranderd.',
  blocked: 'De telefoon houdt de installatie tegen. Kijk of de beveiliging van je telefoon iets meldt.',
  conflict: 'Android weigert: deze versie past niet bij de app die erop staat.',
  incompatible: 'Deze versie werkt niet op deze telefoon.',
  invalid: 'Android vindt het bestand niet goed. Het is weggegooid.',
  failed: 'Installeren is niet gelukt. Probeer het nog eens.',
  noconfirm: 'Het venster van Android ging niet open. Tik op Installeren.',
  installed: 'Firn is bijgewerkt.',
};
export const mb = b => `${num(b / 1e6, b < 10e6 ? 1 : 0)} MB`;
const text = (m, size) => (m === 'space' ? `Te weinig ruimte. Maak ongeveer ${mb((size || 25e6) * 3 + 50e6)} vrij en probeer het weer.` : MSG[m] || '');

let asking = false, local = null, stopPoll = null;

/** Zelf kijken: alleen met de app in beeld en internet. Android houdt het op 1x per dag. */
function auto() { if (!document.hidden && navigator.onLine !== false) U().check(false); }

export function init() {
  if (!has()) return;
  window.onFirnUpdate = sync;
  addEventListener('hashchange', () => { asking = false; local = null; sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { sync(); auto(); } });
  addEventListener('online', auto);
  addEventListener('firn.klap', sync);
  document.addEventListener('click', click);
  setTimeout(auto, 3000);
  sync();
}

function click(e) {
  const b = e.target.closest('[data-upd]');
  if (!b) { setTimeout(mark, 0); return; } // een paneel dat open- of dichtgaat
  const what = b.dataset.upd, s = info();
  local = null;
  if (what === 'weg') store.set('updweg', s.release?.version);
  else if (what === 'bekijk') location.hash = 'info';
  else if (what === 'zoek') { const r = J(() => U().check(true), {}); if (r.reason === 'wacht') local = 'wacht'; }
  else if (what === 'haal') { if (s.metered && !asking) asking = true; else { asking = false; U().download(); } }
  else if (what === 'nee') asking = false;
  else if (what === 'stop') U().cancel();
  else if (what === 'zet') U().install();
  else if (what === 'mag') U().allow();
  sync();
  if (what === 'bekijk') setTimeout(() => $('#upd')?.scrollIntoView({ block: 'center' }), 60);
}

/** Plek onderaan de Legenda. In een browser niets. */
export const slot = () => (has() ? '<section class="card upd" id="upd"></section>' : '');

export function sync() { if (!has()) return; draw(); mark(); }

const btn = (act, label, cls = '') => `<button class="btn big ${cls}" data-upd="${act}">${label}</button>`;
const p = (t, cls = '') => `<p class="${cls}" style="margin:0 0 10px">${t}</p>`;

export function draw() {
  const el = $('#upd');
  if (!el || !has()) return;
  const s = info(), r = s.release, st = s.status, msg = local || s.msg;
  const k = r && st === 'downloading' ? Math.min(100, Math.round((s.done / r.size) * 100)) : 0;
  const got = () => `${num(s.done / 1e6, 0)} van ${mb(r.size)}`;
  // tijdens het downloaden alleen de voortgang bijwerken: anders verdwijnt de knop Stop onder je vinger en springt de tekst terug
  const run = st === 'downloading' && r && $('.upd-run', el);
  if (run) {
    $('b', run).textContent = `Downloaden ${k}%`;
    $('span', run).textContent = got();
    $('.bar', el).setAttribute('aria-valuenow', k);
    $('.bar i', el).style.width = `${k}%`;
    return;
  }
  const note = msg && !(msg === 'recording' && s.recording) ? `<p class="upd-msg" role="status">${text(msg, r?.size)}</p>` : '';
  let body = '';
  if (r) {
    let act;
    if (st === 'downloading') {
      act = `${p(`<b>Downloaden ${k}%</b> <span class="muted">${got()}</span>`, 'upd-run')}<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${k}" aria-label="Downloaden"><i style="width:${k}%"></i></div><button class="btn big" data-upd="stop" style="margin-top:14px">Stop</button>`;
    } else if (s.recording) act = `${p('<b>Stop eerst je opname.</b>')}<button class="btn big pri" disabled>Bijwerken</button>`;
    else if (st === 'installing') act = p('<b>Klaarzetten om te installeren…</b>');
    else if (st === 'confirm') act = `${p('<b>Android vraagt of je Firn wilt bijwerken.</b> Kies bijwerken of installeren. Daarna sluit Firn even: open hem weer. Je dagen en instellingen blijven staan.')}${s.auto ? p('Automatisch opnemen staat aan. Na het bijwerken komt een melding: tik daarop, dan gaat het weer door.', 'small') : ''}${btn('zet', 'Opnieuw vragen')}`;
    else if (st === 'permission') act = `${p('<b>Firn mag nog geen apps installeren.</b> Tik op Open instelling, zet de schakelaar bij Firn aan en ga terug. Daarna gaat het vanzelf verder.')}${p('Op een Xiaomi kan eerst een waarschuwing komen. Lees die en geef toestemming.', 'small')}${btn('mag', 'Open instelling', 'pri')}`;
    else if (asking) act = `${p(`<b>Je zit op mobiel internet.</b> De download is ${mb(r.size)}.`)}${btn('haal', 'Toch downloaden', 'pri')}<button class="btn big" data-upd="nee" style="margin-top:8px">Niet nu</button>`;
    else act = `${p(`Download: ${mb(r.size)}. Je dagen en instellingen blijven staan.`, 'small')}${s.auto ? p('Automatisch opnemen staat aan. Na het bijwerken komt een melding: tik daarop, dan gaat het weer door.', 'small') : ''}${st === 'ready' ? btn('zet', 'Installeren', 'pri') : btn('haal', 'Bijwerken', 'pri')}`;
    body = `<div class="upd-new"><h3>Versie ${esc(r.version)} staat klaar</h3><p class="kick" style="margin:10px 0 4px">Wat is er nieuw</p><div class="upd-notes"></div>${act}</div>`;
  }
  const busy = st === 'checking';
  const changed = put(el, `<div class="row upd-top"><div class="g"><h2>Update</h2><p class="small">Nu: Firn ${esc(s.version || '')}</p></div><button class="btn" data-upd="zoek" ${busy || st === 'downloading' || st === 'installing' ? 'disabled' : ''}>${busy ? 'Zoeken…' : 'Zoek update'}</button></div>${note}${body}<!--${esc(r?.notes || '')}-->`);
  if (changed && r) {
    // nooit als HTML: wat van het net komt gaat er als platte tekst in
    $('.upd-notes', el).textContent = plain(r.notes) || 'Geen beschrijving.';
  }
}
/** Een release-tekst is Markdown: de tekens eromheen weg, de woorden blijven. */
export const plain = t => String(t || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^#{1,6}\s+/gm, '').replace(/\*\*|__|`/g, '').replace(/^\s*[*+]\s+/gm, '- ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\n{3,}/g, '\n\n').trim();

/** Stipje op de i-knop en één melding op de kaart. */
export function mark() {
  if (!has()) return;
  const s = info(), r = s.release;
  if (r && !stopPoll) stopPoll = every(2000, mark); // opname of navigatie kan beginnen zonder dat iemand iets meldt
  else if (!r && stopPoll) { stopPoll(); stopPoll = null; }
  const n = r ? native.state() : {}, quiet = !r || s.recording || n.recording || n.navigating || location.hash.startsWith('#terug');
  document.body.classList.toggle('upd-nieuw', !quiet);
  const onMap = !location.hash || location.hash === '#kaart' || location.hash === '#';
  const free = onMap && !document.body.classList.contains('schoon') && $('#modal')?.hidden && $('#sheet')?.hidden && !document.querySelector('.nv-top, .nv-plan, .nv-fin');
  let el = $('#updmelding');
  if (quiet || !free || store.get('updweg') === r.version) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'updmelding';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  put(el, `<b class="g">Versie ${esc(r.version)} staat klaar</b><button class="btn" data-upd="bekijk">Bekijk</button><button class="btn sq" data-upd="weg" aria-label="Melding sluiten">${I.x}</button>`);
}

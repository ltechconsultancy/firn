// Beheer: mensen uitnodigen en weer intrekken. De beheerlink bevat een geheim achter #. De server krijgt alleen een afgeleide daarvan,
// en de sleutel van de groep wordt hier uitgerekend: die ziet de server nooit.
const S = location.hash.slice(1), $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), sha = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
let a, key, last = null, sure = null;
async function ask(what, o = {}) {
  let r; try { r = await fetch('/beheer/api/' + what, { method: 'POST', body: JSON.stringify({ a, ...o }), headers: { 'Content-Type': 'application/json' } }); } catch { throw new Error('Geen verbinding. Probeer het nog een keer.'); }
  if (r.status === 403) throw new Error('Deze beheerlink klopt niet.');
  if (!r.ok) throw new Error(r.status === 429 ? 'Het is even druk, of de lijst is vol.' : 'Dat lukte niet.');
  return r.json();
}
const ago = (t, now) => { if (!t) return 'nog niet binnen'; const s = (now - t) / 1000; return s < 180 ? 'nu net gezien' : s < 3600 ? `${Math.round(s / 60)} min geleden gezien` : s < 86400 ? `${Math.round(s / 3600)} uur geleden gezien` : 'gezien op ' + new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }); };
const day = t => new Date(t).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const pick = (id, n, l, on) => `<label for="${id}">${n}</label><select id="${id}">${l.map(([v, t]) => `<option value="${v}"${v === on ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
function form(error = '') {
  $('#nieuw').innerHTML = `<span class="logo">FIRN</span><h1>Beheer</h1>${last ? `<h2>Link voor ${esc(last.name)}</h2><p>Stuur hem alleen naar ${esc(last.name)}. Hij is maar één keer te zien en werkt op ${last.max} ${last.max === 1 ? 'toestel' : 'toestellen'}${last.until ? `, tot ${day(last.until)}` : ''}.</p><input id="link" readonly value="${esc(last.link)}"><button class="btn pri" id="deel">${navigator.share ? 'Deel de link' : 'Kopieer de link'}</button><button class="btn" id="klaar">Klaar</button>`
    : `<p>Maak voor iedereen een eigen link. Dan kun je hem per persoon intrekken.</p><label for="naam">Naam</label><input id="naam" maxlength="24" autocomplete="off">${pick('duur', 'Hoe lang?', [[7, '7 dagen'], [30, '30 dagen'], [0, 'Tot ik intrek']], 0)}${pick('aantal', 'Hoeveel toestellen?', [[5, '5'], [10, '10'], [20, '20']], 5)}<p class="muted">5 is voor één persoon. Kies 10 of 20 voor een groepje op dezelfde link: ieder staat dan apart op de kaart.</p><button class="btn pri" id="maak">Maak een uitnodiging</button>`}${error ? `<p class="fout">${esc(error)}</p>` : ''}<p class="muted foot">Je ziet hier wie toegang heeft. Waar iemand is zie je alleen op de kaart, en alleen van wie dat zelf aanzet.</p>`;
}
async function list() {
  const r = await ask('lijst'), box = $('#lijst');
  box.hidden = false;
  box.innerHTML = `<h2>Wie heeft toegang</h2>${r.members.length ? r.members.map(m => `<div class="lid"><div><b>${esc(m.name)}</b><span>${esc(ago(m.seen, r.time))}${m.devices ? `, ${m.devices} van ${m.max} toestellen` : ''}${m.until ? `, tot ${esc(day(m.until))}` : ''}</span></div><button data-weg="${esc(m.id)}" class="${sure === m.id ? 'zeker' : ''}">${sure === m.id ? 'Zeker weten?' : 'Intrekken'}</button></div>`).join('') : '<p>Nog niemand. Maak ook een link voor jezelf.</p>'}`;
}
const run = async f => { try { await f(); } catch (e) { form(e.message); } };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'maak') run(async () => { const name = $('#naam').value.trim(); if (!name) return $('#naam').focus(); b.disabled = true; const days = +$('#duur').value, r = await ask('maak', { name, max: +$('#aantal').value, ...(days ? { days } : {}) }); last = { name: r.name, max: r.max, until: r.until, link: `${location.origin}/in#${r.t}.${key}` }; form(); await list(); });
  if (b.id === 'klaar') { last = null; form(); }
  if (b.id === 'deel') { const text = `Uitnodiging voor Firn, de skikaart: ${last.link}`; if (navigator.share) navigator.share({ text }).catch(() => {}); else navigator.clipboard.writeText(last.link).then(() => { b.textContent = 'Gekopieerd'; }, () => $('#link').select()); }
  if (b.dataset.weg) run(async () => { if (sure !== b.dataset.weg) { sure = b.dataset.weg; await list(); setTimeout(() => { if (sure) { sure = null; run(list); } }, 6000); return; } sure = null; await ask('weg', { id: b.dataset.weg }); await list(); });
});
addEventListener('hashchange', () => location.reload());
if (!/^[\w-]{32}$/.test(S)) $('#stand').textContent = 'Deze beheerlink is niet compleet. Kopieer hem helemaal, ook het stuk achter het hekje (#).';
else run(async () => { a = b64(await sha('firn-beheer ' + S)); key = b64((await sha('firn-groep ' + S)).slice(0, 16)); await list(); form(); });

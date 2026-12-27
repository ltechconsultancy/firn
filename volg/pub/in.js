// Uitnodiging: #<geheim van de link>.<sleutel van de groep>. Pas na een tik wordt hij gebruikt, dus een voorbeeld in een chat kost geen toestel.
const box = document.querySelector('#in'), m = /^#([\w-]{22})\.([\w-]{22})$/.exec(location.hash), logo = '<span class="logo">FIRN</span>';
const say = (h, ...p) => { box.innerHTML = `${logo}<h1>${h}</h1>${p.map(x => `<p>${x}</p>`).join('')}`; };
const WHY = { toegang: 'Deze uitnodiging werkt niet meer. Vraag om een nieuwe.', toestellen: 'Deze uitnodiging is al op alle toestellen gebruikt. Vraag om een nieuwe.', druk: 'Het is even druk. Probeer het zo nog een keer.' };
if (!m) say('Deze link is niet compleet', 'Kopieer de hele link, ook het stuk achter het hekje (#).');
else {
  say('Je bent uitgenodigd', 'Firn is een skikaart voor het Zillertal, met pisten, liften, bussen en sneeuw.', '<b>Niemand ziet waar jij bent.</b> Dat kan pas als je zelf "Deel mijn plek met de groep" aanzet. Jij kiest hoe lang, en stoppen kan altijd. Ook wie jou uitnodigde ziet je anders niet.', 'Stuur deze link niet door buiten je groep.');
  box.insertAdjacentHTML('beforeend', '<button class="btn pri" id="web">Open de website</button><a class="btn" id="app">Ik heb de Firn-app</a><p class="fout" id="fout" hidden></p><div id="hulp" hidden><h2>Ging Firn niet open?</h2><p>Deze knop werkt vanaf versie 0.3.7. Werk Firn bij: open de app en tik op de updateknop bij Info. Kom dan terug.</p><p>Of plak de link zelf in de app: op de kaart de knop met het oog, bij "Ik kreeg een link".</p><button class="btn" id="kopie">Kopieer de link</button></div>');
  const app = box.querySelector('#app'), web = box.querySelector('#web'), no = box.querySelector('#fout');
  app.href = 'firn://in?l=' + encodeURIComponent(location.href); app.hidden = !/Android/i.test(navigator.userAgent);
  // Opent er niets, dan zegt de telefoon dat niet. Is de pagina na de tik nog in beeld, dan leggen we het uit.
  app.onclick = () => setTimeout(() => { if (document.visibilityState === 'visible') { const h = box.querySelector('#hulp'); h.hidden = false; h.scrollIntoView({ block: 'nearest' }); } }, 1500);
  box.querySelector('#kopie').onclick = async e => { try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Gekopieerd'; } catch { prompt('Kopieer deze link', location.href); } };
  web.onclick = async () => {
    web.disabled = true; no.hidden = true;
    let r, b;
    try { r = await fetch('/toegang/api/in', { method: 'POST', body: JSON.stringify({ t: m[1] }), headers: { 'Content-Type': 'application/json' } }); b = await r.json(); } catch { /* geen internet */ }
    if (r?.ok) {
      try { localStorage.setItem('firn-groep', JSON.stringify({ id: b.id, key: m[2], p: b.p, name: b.name })); } catch { /* privévenster: de kaart werkt, de groep niet */ }
      return location.replace('/');
    }
    web.disabled = false; no.hidden = false; no.textContent = WHY[b?.fout] || 'Geen verbinding. Probeer het nog een keer.';
  };
}
addEventListener('hashchange', () => location.reload());

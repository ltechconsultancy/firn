// Een gemaakt bestand naar het deelmenu of de galerij van Android brengen. In stukken over de brug, want die kent alleen tekst.
const J = f => { try { return JSON.parse(f()) || { ok: false }; } catch { return { ok: false, reason: 'fout' }; } };
const N = () => window.FirnDeel;
export const has = () => !!N();
const PIECE = 3 * 256 * 1024; // deelbaar door 3, dan is elk stuk op zichzelf geldige base64
async function put(blob, name) {
  const o = J(() => N().open(name, blob.type)); if (!o.ok) return o;
  for (let a = 0; a < blob.size; a += PIECE) {
    const r = new FileReader(); await new Promise((y, n) => { r.onload = y; r.onerror = () => n(r.error); r.readAsDataURL(blob.slice(a, a + PIECE)); });
    const w = J(() => N().write(o.id, r.result.slice(r.result.indexOf(',') + 1))); if (!w.ok) { J(() => N().drop(o.id)); return w; }
  }
  const c = J(() => N().close(o.id)); return c.ok && c.bytes === blob.size ? { ok: true, id: o.id } : (J(() => N().drop(o.id)), { ok: false, reason: 'onvolledig' });
}
/** files: [{ blob, name }]. how: 'deel' of 'bewaar'. */
export async function hand(files, how) {
  if (!has()) { // gewone browser: downloaden
    for (const f of files) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f.blob), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); } return { ok: true };
  }
  const ids = [];
  try { for (const f of files) { const r = await put(f.blob, f.name); if (!r.ok) return r; ids.push(r.id); } } catch (e) { return { ok: false, reason: String(e) }; }
  if (how === 'deel') return J(() => N().share(JSON.stringify(ids)));
  for (const id of ids) { const r = J(() => N().save(id)); if (!r.ok) return r; } return { ok: true };
}
/** Extra gegevens van het net gekozen bestand: { name, taken, modified }. De WebView geeft de opnametijd uit de galerij zelf niet door. */
export const picked = () => (has() && N().picked ? J(() => N().picked()) : {});
export const WHY = { vol: 'Er is te weinig ruimte op je telefoon.', onvolledig: 'Het bestand kwam niet heel over. Probeer het nog een keer.' };

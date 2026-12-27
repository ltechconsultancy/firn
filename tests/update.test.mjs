// Updateknop in de echte app met de nep-schil (window.FirnUpdate in nep_native.js). Beelden 110 en hoger met SHOTS=<map>.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, ready, shot, NOW } from './lib/app.mjs';

const OUT = process.env.SHOTS;
const NOTES = '## Nieuw\r\n\r\n- **Updateknop** in de app: geen APK meer zoeken.\r\n- Sneeuwkaart opent sneller.\r\n- Kleine fouten opgelost.\r\n<img src=x onerror="window.__stuk=1">';
const RELEASE = { version: '0.3.3', size: 22_400_000, notes: NOTES };
const csv = Array.from({ length: 20 }, (_, i) => `${NOW - (20 - i) * 1000},47.1656000,11.8145000,2100.0,,1.20,5.0,90.0`).join('\n') + '\n';
const REC = String(NOW - 20_000);

let b;
before(async () => { b = await launch(); });
after(async () => { await b?.close(); });

async function app(update, opt = {}) {
  const x = await open(b, { ...opt, native: { ...opt.native, update: { release: RELEASE, ...update } } });
  await ready(x.page);
  return x;
}
const notice = p => p.locator('#updmelding');
const card = p => p.locator('#upd');
const log = (p, k) => p.evaluate(k => window.__log.filter(l => l[0] === k).length, k);
const dot = p => p.evaluate(() => document.body.classList.contains('upd-nieuw'));
const info = async p => { await p.evaluate(() => { location.hash = 'info'; }); await card(p).waitFor(); await card(p).evaluate(e => e.scrollIntoView({ block: 'center' })); };
const sees = (p, re) => p.waitForFunction(s => new RegExp(s).test(document.querySelector('#upd')?.innerText || ''), re.source, { timeout: 15000 });
const pic = async (p, name, dark) => { if (OUT) await shot(p, `${OUT}/${name}${dark ? '-donker' : ''}.png`, dark); };
/** Zelfde stand in donker: het thema volgt de telefoon. */
const both = async (p, name) => { await pic(p, name); if (!OUT) return; await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(500); await pic(p, name, true); await p.emulateMedia({ colorScheme: 'light' }); await p.waitForTimeout(300); };
async function targets(p) {
  for (const h of await p.locator('#upd button, #updmelding button').evaluateAll(l => l.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), e.textContent]; }))) {
    assert.ok(h[0] >= 48 && h[1] >= 48, `tikdoel ${h}`);
  }
}

test('gewone browser: geen updateknop', async () => {
  const { ctx, page: p, errors, seen } = await open(b, { hash: '#info' });
  try {
    await p.waitForFunction(() => /Zonder account en zonder statistiek/.test(document.querySelector('#view').innerText));
    await p.waitForTimeout(4000);
    assert.equal(await card(p).count(), 0); assert.equal(await notice(p).count(), 0);
    assert.equal(await p.getByText('Zoek update').count(), 0);
    assert.ok(!seen.some(u => u.includes('github')));
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('nieuwe versie: melding, stipje, tekst als tekst, downloaden en Android vraagt', async () => {
  const { ctx, page: p, errors } = await app({ stepMs: 700 });
  try {
    await notice(p).waitFor({ timeout: 20000 });
    assert.match(await notice(p).innerText(), /Versie 0\.3\.3 staat klaar/);
    assert.equal(await dot(p), true);
    assert.equal(await log(p, 'updateCheck'), 1, 'vanzelf één keer');
    assert.equal(await p.locator('button.btn[data-act=info]').evaluate(e => getComputedStyle(e, '::after').width), '16px', 'stipje op de i-knop');
    await targets(p);
    const n = await notice(p).boundingBox(), side = await p.locator('.side').boundingBox();
    assert.ok(n.x + n.width <= side.x + 1, 'melding dekt de knoppen niet af');
    await both(p, '110-update-melding');

    await notice(p).getByText('Bekijk').click();
    await sees(p, /Versie 0\.3\.3 staat klaar/);
    assert.equal(await notice(p).count(), 0, 'geen melding op de Legenda');
    const t = await card(p).innerText();
    assert.match(t, /Nu: Firn 0\.3\.0/); assert.match(t, /22 MB/); assert.match(t, /Updateknop in de app/); assert.doesNotMatch(t, /\*\*|##/);
    assert.match(t, /<img src=x/, 'html blijft gewone tekst');
    assert.equal(await card(p).locator('img').count(), 0); assert.equal(await p.evaluate(() => window.__stuk), undefined);
    await targets(p);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await both(p, '111-update-nieuw');
    assert.equal(await log(p, 'updateDownload'), 0, 'niets zonder tik');
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await sees(p, /Downloaden \d+%/);
    await targets(p);
    const stop = await card(p).getByRole('button', { name: 'Stop', exact: true }).elementHandle();
    await p.waitForFunction(() => /Downloaden (25|50)%/.test(document.querySelector('#upd').innerText));
    assert.equal(await stop.evaluate(e => e.isConnected), true, 'de knop Stop blijft staan terwijl de voortgang loopt');
    await p.waitForFunction(() => /Downloaden (25|50)%/.test(document.querySelector('#upd').innerText));
    await pic(p, '112-update-download');
    await sees(p, /Android vraagt of je Firn wilt bijwerken/);
    await pic(p, '113-update-android-vraagt');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('melding wegklikken: blijft weg voor die versie, komt terug bij een volgende', async () => {
  const { ctx, page: p, errors } = await app({ known: true });
  try {
    await notice(p).waitFor({ timeout: 20000 });
    await notice(p).getByLabel('Melding sluiten').click();
    assert.equal(await notice(p).count(), 0);
    await p.reload(); await ready(p); await p.waitForTimeout(3500);
    assert.equal(await notice(p).count(), 0); assert.equal(await dot(p), true, 'het stipje blijft');
    await p.evaluate(() => localStorage.setItem('updweg', JSON.stringify('0.3.2')));
    await p.evaluate(() => { location.hash = 'sneeuw'; }); await p.evaluate(() => { location.hash = 'kaart'; });
    await notice(p).waitFor();
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('geen nieuwe versie: eerlijk zeggen, en hooguit één keer per minuut', async () => {
  const { ctx, page: p, errors } = await app({ release: null });
  try {
    await p.waitForTimeout(3500);
    assert.equal(await notice(p).count(), 0); assert.equal(await dot(p), false);
    await info(p);
    assert.doesNotMatch(await card(p).innerText(), /nieuwste/, 'vanzelf kijken zegt niets');
    await card(p).getByRole('button', { name: 'Zoek update' }).click();
    await sees(p, /Je hebt de nieuwste versie/);
    await targets(p);
    await pic(p, '114-update-geen');
    await card(p).getByRole('button', { name: 'Zoek update' }).click();
    await sees(p, /Wacht een minuut/);
    await p.evaluate(() => window.__shift(61e3));
    await card(p).getByRole('button', { name: 'Zoek update' }).click();
    await sees(p, /Je hebt de nieuwste versie/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('geen internet: vanzelf stil, met de hand een zin', async () => {
  const { ctx, page: p, errors } = await app({ online: false });
  try {
    await p.waitForTimeout(3500);
    await info(p);
    assert.doesNotMatch(await card(p).innerText(), /Geen internet/);
    await card(p).getByRole('button', { name: 'Zoek update' }).click();
    await sees(p, /Geen internet\. Probeer het later nog eens/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('mobiel internet: eerst de grootte, dan stoppen halverwege', async () => {
  const { ctx, page: p, errors } = await app({ known: true, metered: true, steps: 60, stepMs: 150 });
  try {
    await info(p);
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await sees(p, /mobiel internet\. De download is 22 MB/);
    assert.equal(await log(p, 'updateDownload'), 0);
    await targets(p);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await pic(p, '115-update-mobiel');
    await card(p).getByRole('button', { name: 'Niet nu' }).click();
    assert.equal(await log(p, 'updateDownload'), 0);
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await card(p).getByRole('button', { name: 'Toch downloaden' }).click();
    await sees(p, /Downloaden/);
    await card(p).getByRole('button', { name: 'Stop', exact: true }).click();
    await sees(p, /Download gestopt\. Er is niets veranderd/);
    await p.waitForTimeout(500);
    assert.doesNotMatch(await card(p).innerText(), /Downloaden \d/);
    assert.equal(await card(p).getByRole('button', { name: 'Bijwerken' }).count(), 1);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('foute hash: weggegooid en gemeld', async () => {
  const { ctx, page: p, errors } = await app({ known: true, fail: 'sha' });
  try {
    await info(p);
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await sees(p, /klopt niet met het controlegetal\. Het is weggegooid/);
    assert.equal(await card(p).getByRole('button', { name: 'Installeren' }).count(), 0);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await pic(p, '116-update-fout');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('tijdens een opname: niets in beeld en bijwerken kan niet; na stoppen wel', async () => {
  const { ctx, page: p, errors } = await app({ known: true }, { native: { recording: REC, tracks: [{ id: REC, csv }] } });
  try {
    await p.waitForTimeout(3500);
    assert.equal(await notice(p).count(), 0); assert.equal(await dot(p), false);
    await info(p);
    assert.match(await card(p).innerText(), /Stop eerst je opname/);
    assert.equal(await card(p).getByRole('button', { name: 'Bijwerken' }).isDisabled(), true);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await both(p, '117-update-opname');
    await p.evaluate(() => { window.FirnNative.stop(); window.onFirnEvent({ type: 'state' }); location.hash = 'kaart'; });
    await notice(p).waitFor();
    // een opname die begint terwijl de melding er staat: binnen een paar tellen weg
    await p.evaluate(() => window.FirnNative.start());
    await notice(p).waitFor({ state: 'detached', timeout: 6000 });
    assert.equal(await dot(p), false);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('navigeren: geen melding en geen stipje', async () => {
  const { ctx, page: p, errors } = await app({ known: true });
  try {
    await notice(p).waitFor({ timeout: 20000 });
    await p.evaluate(() => { const s = window.FirnNative.state; window.FirnNative.state = () => JSON.stringify({ ...JSON.parse(s()), navigating: true }); });
    await notice(p).waitFor({ state: 'detached', timeout: 6000 });
    assert.equal(await dot(p), false);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('apps installeren staat uit: uitleg, instelling, en na terugkomst verder', async () => {
  const { ctx, page: p, errors } = await app({ known: true, allowed: false });
  try {
    await info(p);
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await sees(p, /Firn mag nog geen apps installeren/);
    await targets(p);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await both(p, '118-update-toestemming');
    await card(p).getByRole('button', { name: 'Open instelling' }).click();
    assert.equal(await log(p, 'updateAllow'), 1);
    await p.evaluate(() => window.__updateResume());
    await sees(p, /Installeren staat nog uit/);
    await p.evaluate(() => { window.__firn.update.allowed = true; window.__updateResume(); });
    await sees(p, /Android vraagt of je Firn wilt bijwerken/);
    assert.equal(await log(p, 'updateDownload'), 1, 'niet opnieuw downloaden');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('installatie geannuleerd: zin, en nog eens kan zonder opnieuw downloaden; automatisch aan wordt uitgelegd', async () => {
  const { ctx, page: p, errors } = await app({ known: true, install: 'cancelled' }, { native: { auto: { on: true } } });
  try {
    await info(p);
    assert.match(await card(p).innerText(), /Automatisch opnemen staat aan\. Na het bijwerken komt een melding/);
    await card(p).getByRole('button', { name: 'Bijwerken' }).click();
    await sees(p, /Je hebt de installatie afgebroken/);
    await card(p).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await pic(p, '119-update-geannuleerd');
    await card(p).getByRole('button', { name: 'Installeren' }).click();
    await p.waitForTimeout(400);
    assert.equal(await log(p, 'updateInstall'), 1); assert.equal(await log(p, 'updateDownload'), 1);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

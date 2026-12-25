// Namen en soorten in gewoon Nederlands.
export const AREAS = {
  hintertux: { n: 'Hintertux', long: 'Hintertuxer Gletscher', lr: 'hintertux' },
  mayrhofen: { n: 'Mayrhofen', long: 'Mayrhofen, Finkenberg, Eggalm, Rastkogel', lr: 'mayrhofen' },
  hochzillertal: { n: 'Hochzillertal', long: 'Hochzillertal, Hochfügen', lr: 'hochzillertal-hochfuegen' },
  arena: { n: 'Zillertal Arena', long: 'Zell, Gerlos, Königsleiten, Krimml', lr: 'zillertal-arena' },
  spieljoch: { n: 'Spieljoch', long: 'Spieljoch, Fügen', lr: 'spieljochbahn-fuegen' },
};
export const DIFF = {
  novice: ['blauw', 'Blauw, heel makkelijk'], easy: ['blauw', 'Blauw, makkelijk'],
  intermediate: ['rood', 'Rood, gemiddeld'], advanced: ['zwart', 'Zwart, moeilijk'], expert: ['zwart', 'Zwart, heel moeilijk'],
  freeride: ['route', 'Skiroute'], other: ['route', 'Skiroute of overig'],
};
export const LIFT = {
  gondola: 'Gondel', cable_car: 'Kabelbaan', chair_lift: 'Stoeltjeslift', 't-bar': 'Ankerlift', platter: 'Schotellift',
  'j-bar': 'Sleeplift', drag_lift: 'Sleeplift', rope_tow: 'Touwlift', magic_carpet: 'Lopende band', mixed_lift: 'Stoel en gondel',
};
export const diffOf = p => (DIFF[p.d] || DIFF.other)[0];

/** Nummer en naam van een piste. Het nummer staat soms in de naam ("54", "1 Schwarze Pfanne"). */
export function runName(p) {
  let r = p.r ? String(p.r).trim() : '', n = (p.n || '').trim();
  const m = n.match(/^(\d{1,3}[a-z]?)(?:\s+(.*))?$/i);
  if (m) { r = r || m[1]; n = (m[2] || '').trim(); }
  const e = !m && n.match(/^(.*?),\s*(\d{1,3}[a-z]?)$/i); // "Gerlosstein, 1"
  if (e && (!r || r === e[2])) { r = e[2]; n = e[1]; }
  n = n.replace(/_/g, ', ');
  if (n.length > 42 && n.includes(',')) n = n.slice(0, n.indexOf(','));
  return { r, n };
}
/** Naam in een lijst: "10 Gerent", "Piste 54", of "Blauwe piste". */
export function runLabel(p) {
  const { r, n } = runName(p);
  if (r && n) return `${r} ${n}`;
  if (n) return n;
  if (r) return `Piste ${r}`;
  return { blauw: 'Blauwe piste', rood: 'Rode piste', zwart: 'Zwarte piste', route: 'Skiroute' }[diffOf(p)];
}
/** Naam zonder nummer, voor naast het bordje met het nummer. */
export const bare = (label, num) => (num && label.startsWith(num + ' ') ? label.slice(num.length + 1) : label);
export const liftLabel = p => p.n || LIFT[p.t] || 'Lift';

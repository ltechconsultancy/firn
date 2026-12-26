// Zie ververs.html. #hand/<gebied> = de knop in de melding, #<gebied> = vanzelf (scherm aan in een pauze of bij het wachten).
import { AREAS } from './names.js';
import * as live from './live.js';
import * as melding from './melding.js';
import * as native from './native.js';

const p = location.hash.slice(1).split('/'), hand = p[0] === 'hand', a = AREAS[p[hand ? 1 : 0]] ? p[hand ? 1 : 0] : null;
let text = '';
try {
  if (hand) text = (await live.refresh(a)).note;
  else await live.loadAll([...live.liftKeys(), 'meteo', 'stations']);
} catch { text = hand ? 'Ophalen lukte niet.' : ''; }
melding.areas();
native.noteDone(text);

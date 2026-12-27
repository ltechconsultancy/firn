// Maakt een beheerlink: node beheer.mjs https://jouw.adres
// De hash gaat in BEHEER_HASH van de server. De link bewaar je zelf: hij staat nergens anders. Een nieuwe beheerlink maakt ook een nieuwe groepssleutel, dus dan moet iedereen opnieuw uitgenodigd worden.
import { createHash, randomBytes } from 'node:crypto';
const to = (process.argv[2] || 'https://jouw.adres').replace(/\/+$/, ''), S = randomBytes(24).toString('base64url'), sha = t => createHash('sha256').update(t).digest();
console.log(`BEHEER_HASH=${sha(sha('firn-beheer ' + S).toString('base64url')).toString('hex')}\nBeheerlink: ${to}/beheer#${S}`);

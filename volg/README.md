# Firn, de server

Eén server voor alles op één adres:

| Pad | Wat | Wie |
|---|---|---|
| `/` | de skikaart als website | alleen met toegang, anders "Firn is besloten" |
| `/in#...` | uitnodiging openen | wie de link heeft |
| `/beheer#...` | mensen uitnodigen en intrekken | wie de beheerlink heeft |
| `/groep/api` | plekken van de groep | alleen met toegang |
| `/volg/` | losse volglink, voor wie Firn niet heeft | wie de link heeft |

Niemand is te zien zonder dat hij het zelf aanzet, ook niet voor de beheerder. Plekken zijn versleuteld van telefoon tot kijker. De server kan ze niet lezen.

## Zelf draaien

Nodig: Docker, een eigen (sub)domein en https. Zonder https werkt het niet.

```sh
sh site/bouw.sh web volg/site
cd volg
mkdir -p open
node beheer.mjs https://jouw.adres     # geeft BEHEER_HASH en de beheerlink
echo "BEHEER_HASH=..." > .env
docker compose up -d --build
```

De server luistert op poort 8080 in de container. Zet er een proxy met https voor (Caddy, Traefik, nginx) die `X-Forwarded-For` invult. Open de beheerlink, maak voor iedereen een eigen uitnodiging, ook voor jezelf. Bewaar de beheerlink goed: hij staat nergens anders, en de sleutel van de groep komt eruit voort. Een nieuwe beheerlink betekent iedereen opnieuw uitnodigen.

In de app: open of plak de uitnodiging bij Legenda, Volgen. Bouw je de app zelf, dan kan het adres vast mee in `android/signing/volg-url`.

| Variabele | Standaard | Wat |
|---|---|---|
| `PORT` | 8080 | poort in de container |
| `DATA` | /data | map voor toegang en plekken, zet hier een volume op |
| `PROXY` | 1 | 1 = het adres van de bezoeker komt uit `X-Forwarded-For` (de laatste). Zonder proxy: 0 |
| `SITE_DIR` | leeg | map met de website, gemaakt door `site/bouw.sh` |
| `OPEN_DIR` | leeg | map die zonder toegang bereikbaar is, bijvoorbeeld updates van de app. Alleen wat daarin in een map met een naam van minstens 20 tekens staat |
| `BEHEER_HASH` | leeg | uit `beheer.mjs`. Leeg = geen beheer |

`GET /gezond` geeft `ok`. Zonder Docker: `PROXY=0 DATA=./data node server.mjs` met Node 22 of nieuwer. Er zijn geen andere pakketten nodig. Zet in je proxy geen toegangslogboek aan. De server zelf schrijft geen adressen of plekken op.

Na een wijziging aan de kaart of aan `web/js/volg-code.js`: `node volg/bouw.mjs`. Dat vult `pub/kaart`, `pub/vendor` en `pub/volg-code.js`. Testen: `node --test tests/volg.test.mjs`.

## Toegang en groep

Een uitnodiging is `https://adres/in#<geheim>.<sleutel van de groep>`. Pas na een tik wordt het geheim ingewisseld voor een koekje (website, 180 dagen, niet leesbaar voor scripts) of een geheim op de telefoon (app). Hooguit 5 toestellen per uitnodiging. Uitnodigingen en toestellen staan alleen als hash op de server, de naam die de beheerder invulde wel gewoon. Intrekken werkt meteen: de website gaat dicht en de plek van die persoon is weg.

`/toegang/api/in` `{t, app}`, `/ik`, `/uit`. `/beheer/api/lijst`, `/maak`, `/weg`. `/groep/api/start` `{life}`, `/send`, `/read`, `/stop`: zelfde blokken als hieronder, met het id van de groep. De app stuurt `p` en `s` mee, de website zijn koekje.

## Wat de server weet

Wie er toegang heeft en wanneer die voor het laatst keek. Per losse link: een willekeurig id, wanneer hij verloopt, en per persoon een willekeurig id, een hash van het schrijfgeheim, het moment van het laatste bericht en versleutelde blokken. Dus niet: namen, plekken, snelheden, de sleutel. Wel te zien voor wie de server beheert: dat er een sessie loopt, hoeveel mensen erop zitten en hoe vaak er iets binnenkomt. Adressen staan alleen kort in het geheugen, voor de limieten.

De sleutel staat achter `#` in de link. Een browser stuurt dat deel nooit mee. Iedereen met de hele link kan meekijken, en ook meedoen als de maker dat toestaat.

## Protocol, versie 1

Losse link: `https://adres/volg/#1.<id>.<sleutel>`, allebei 16 willekeurige bytes in base64url (22 tekens).

Slot: AES-128-GCM. Een blok is base64url van nonce (12 bytes, elke keer nieuw) + tekst + tag (16 bytes). Vastgeklonken gegevens: `firn1|<id>|<persoon>|<plek>`, met plek `n` voor de laatste stand en `t0`, `t1`, ... voor stukken spoor. Blokken omwisselen kan dus niet. De tekst is JSON, met spaties aangevuld tot een veelvoud van 64 bytes.

Elk verzoek is `POST /volg/api/<wat>` met JSON. Er staat nooit een id in een adres.

| Wat | Erin | Eruit |
|---|---|---|
| `make` | `id`, `p` (persoon, 8 bytes), `s` (geheim, 24 bytes), `life` (ms), `open` (mag een ander meedoen) | `time`, `until` |
| `join` | `id`, `p`, `s` | `time`, `until` |
| `send` | `id`, `p`, `s`, `n` (blok), `t`: `[[nummer, blok], ...]` | `time`, `until`, `eyes`, `people` |
| `read` | `id`, `v` (kijker, willekeurig per keer), `p` (als je zelf meedoet), `after` | `time`, `until`, `rev`, `eyes`, `people`: `[{p, c (kleur), at, n, t}]`, alleen wat nieuwer is dan `after` |
| `stop` | `id`, `p`, `s` | niets. De maker wist alles, een ander alleen zichzelf |

Fouten: 404 `weg` (onbekend, gestopt of verlopen, altijd hetzelfde), 403 `geheim` of `dicht`, 400, 413, 429.

Laatste stand: `s` verstuurd, `t` moment van de plek, `la`, `lo`, `ac` nauwkeurigheid, `al` hoogte, `h` richting, `v` km/u, `w` naam, `e` seconden tot het volgende bericht, `st` = `s` bij stilstand, `on` piste of lift `{l, n, m, k}`, `d` cijfers `{r, l, m, a}`.
Stuk spoor: `{t, a}`, met per punt vijf getallen: seconden na `t`, breedte en lengte in 1e-5 graad als verschil met het vorige punt, hoogte (-999 = onbekend), km/u (-1 = niet gedeeld). Een stuk telt hooguit 60 punten en mag opnieuw gestuurd worden.

Limieten staan bovenin `server.mjs`: 7 dagen, 500 sessies, 12 mensen per sessie, 96 kB per verzoek.

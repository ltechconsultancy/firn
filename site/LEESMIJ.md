# De website van Firn

`site/` maakt van de openbare webmap een website: dezelfde app, zonder opnemen, met navigatie, offline en een indeling voor een computer.

```
sh site/bouw.sh <webmap> <doelmap> [https://adres-van-de-site/]
```

Het adres is alleen nodig voor het plaatje bij een gedeelde link. Het script zet niets online. In de doelmap raakt het alleen de bestanden hieronder aan; andere mappen en bestanden op dezelfde host blijven staan.

## Mapindeling (dit serveert de server)

| Pad | Wat | Cache-Control |
|---|---|---|
| `/` en `/index.html` | de pagina | `no-cache` |
| `/sw.js` | service worker | `no-cache` |
| `/manifest.webmanifest` | voor installeren | `no-cache` |
| `/icoon-180.png`, `/icoon-192.png`, `/icoon-512.png`, `/icoon-masker-512.png`, `/og.jpg` | iconen en deelplaatje | `max-age=86400` |
| `/v/<12 tekens>/...` | alles van één versie: js, css, data, lettertypen | `private, max-age=31536000, immutable` |

- Een pad dat niet bestaat geeft **404**, nooit de pagina zelf. Serveer geen mappenlijst.
- Bij een nieuwe versie: eerst `v/`, dan `index.html`, dan `sw.js`. Het script doet dat in deze volgorde. De vorige versie blijft staan voor wie de pagina nog open heeft; oudere ruimt het op.
- Soorten bestanden: `.js` en `.mjs` als `text/javascript`, `.geojson` en `.json` als `application/json`, `.webmanifest` als `application/manifest+json`, `.webp`, `.ttf` en `.pbf` zoals ze heten.
- Zet gzip of brotli aan voor js, css, json, geojson, ttf en pbf. Dat scheelt ongeveer driekwart.
- Https is verplicht: zonder https geen plek, geen service worker en geen scherm aan.

## Met een slot (uitnodiging en cookie)

- Zonder geldige cookie: status **401** met een eigen pagina, op elk pad. Ook 403 telt als dicht. Gebruik geen 200 of een doorverwijzing: daaraan ziet Firn niet dat de toegang weg is.
- De cookie: `HttpOnly; Secure; SameSite=Lax; Path=/`, met een lange `Max-Age`. Een sessiecookie is op een telefoon na een dag weg.
- Het manifest wordt met de cookie opgehaald (`crossorigin="use-credentials"`), de service worker en zijn bestanden ook.
- De service worker bewaart nooit een 401. Krijgt hij er een, dan gooit hij alles weg wat bewaard was, meldt zich af en laadt open pagina's opnieuw. Wie offline is houdt de bewaarde app tot hij weer online komt. Is iemand aan het navigeren, dan wacht het tot dat klaar is.
- Mogen zonder cookie open: de iconen, `og.jpg` en het manifest. Er staat niets geheims in, en dan werken een icoon op het beginscherm en een plaatje bij een gedeelde link zeker. Het plaatje bij een link verschijnt alleen als de 401-pagina zelf ook de `og:`-regels uit `kop.html` heeft.
- **iPhone:** een app op het beginscherm heeft een eigen koekjestrommel, los van Safari. De eerste keer kan hij dus om toegang vragen terwijl Safari al mag. Zet daarom op de 401-pagina een veld waar je de uitnodigingslink of code kunt plakken: zo'n app heeft geen adresbalk. De uitnodiging moet dan ook een tweede keer werken.

## Regels voor nginx

Zet de regels op alle antwoorden van de site, ook op `/v/`. In nginx: `add_header Naam "waarde" always;`.

```
Content-Security-Policy: default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; manifest-src 'self'; connect-src 'self' https://liftradar.eu https://static.avalanche.report https://api.open-meteo.com https://ensemble-api.open-meteo.com https://dataset.api.hub.geosphere.at https://mapsneu.wien.gv.at; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'
Permissions-Policy: geolocation=(self), accelerometer=(self), gyroscope=(self), magnetometer=(self), screen-wake-lock=(self), camera=(), microphone=()
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

`style-src 'unsafe-inline'` is nodig omdat de app maten en kleuren in `style="..."` zet. Scripts mogen alleen van de site zelf komen.

Plaatst de site ook de volgfunctie, dan hoort het adres van die server bij `connect-src`; op de website zelf staat die knop niet.

## Wat een browser niet kan

Opnemen, dagen, terugkijken, de melding, en navigeren met het scherm uit. Dat kan alleen in de Android-app.

## Testen

`node --test tests/site.test.mjs` bouwt de site, zet er een slot voor en leest de CSP uit dit bestand.

# Firn: Android-schil

WebView op `https://firn.local/` met de app uit `../web`, plus gps-opname, delen en de Toestelcheck.
Geen Gradle, geen libraries. minSdk 29, targetSdk 35.

## Bouwen en testen

```sh
./test.sh     # JVM-tests: spoorbestand, batterijlog, MIME, en de echte RecorderService op een nep-Android (F1, F2, F3)
sh test/beeld.sh /tmp/beeld   # de melding als plaatje, getekend door layoutlib (haalt eenmalig 480 MB naar FIRN_LL)
./build.sh    # -> dist/firn-v0.1.1.apk
```

- `build.sh` kopieert `../web` naar de assets (webp, pbf, png en woff2 worden niet nog eens gecomprimeerd).
  Ontbreekt `web/index.html`, dan gaat `testpage/index.html` mee.
- Signing: maak eerst een eigen sleutel in `signing/` en bewaar die, anders installeert een update niet
  over de vorige heen: `keytool -genkeypair -keystore signing/firn.p12 -storetype PKCS12 -alias firn -keyalg RSA -keysize 4096 -validity 10000 -dname CN=Firn`.
  Bouw daarna met `KS_PASS=<wachtwoord> ./build.sh`.
- Versie: `VERSION_NAME` / `VERSION_CODE` bovenin `build.sh`.

## Werking

| Bestand | Wat |
|---|---|
| `MainActivity` | WebView, bestanden uit de APK, insets (`--sat`, `--sab`, ook `--sar`, `--sal`), terugknop, toestemmingen, instellingen, delen |
| `Bridge` | `window.FirnNative` |
| `MediaBridge`, `Chooser` | `window.FirnDeel`: beelden en video's delen of in de galerij zetten, foto of video kiezen |
| `Codec`, `Yuv` | Terugval voor video maken: H.264-encoder van het toestel. Kleuromzetting is pure Java, getest op de JVM |
| `RecorderService` | Foreground service (location): 1 meting per seconde, barometer als die er is, wakelock, melding |
| `Auto`, `Terrain` | Automatisch opnemen: wacht, neemt op, pauze, dag klaar. Pure Java. `Terrain` leest `web/data/terrein.txt` (liften, pisten, wegen; `node tools/terrein.mjs` na nieuwe kaartdata) |
| `Speak` | Nederlandse stem (muziek even zachter) en trillen, voor navigeren |
| `BatchGate`, `Baro` | Mag de gps-chip opsparen? En luchtdruk bij de goede seconde. Pure Java, getest op de JVM |
| `Rec` | Opnamestand, start/stop, meldingen, waakhond, batterijlog |
| `Note`, `Board`, `Day`, `Area`, `Nav`, `Strip`, `NoteClock`, `Names`, `Look` | Wat er in de melding staat, hoe vaak en in welke kleuren. Pure Java |
| `NoteView`, `NoteArt` | Tekent de melding (`res/layout/note_*.xml`) |
| `NoteReceiver`, `Refresher`, `DemoService` | Knoppen in de melding, verversen zonder de app, Voorbeeld tonen |
| `ResumeReceiver` | Na herstart of als Android de service stopte: melding "Opname onderbroken" |
| `TrackStore`, `TrackWriter`, `BattLog`, `Assets` | Pure Java, getest op de JVM |
| `DeviceCheck` | `device()` en `deviceTest(on)` |
| `ShareProvider` | Alleen-lezen `content://` voor gedeelde bestanden, niet exported, alleen met grant |

**Gewoon of gebundeld.** Een opname begint altijd gewoon: elke seconde een levering, wakelock vast. Is de app
niet in beeld en is de ontvangst een minuut goed, dan probeert Firn of de chip 7 s kan opsparen
(`setMaxUpdateDelayMillis`), eerst met wakelock. Gaan 12 bundels goed, dan gaat de wakelock los en mag de
processor tussendoor slapen. Een app kan niet vragen of de chip dit kan (`getGnssBatchSize` is niet publiek),
dus telt alleen wat er gemeten wordt. Terug naar gewoon bij: een gat, levering na meer dan 9 s, foute tijden, losse
leveringen, 10 s stilte (wekker) of de app in beeld. Drie missers: deze opname niet meer. Twee opnames mislukt:
niet meer tot een update van Android of Firn. Het blijft altijd 1 punt per seconde.
Voorwaarden: Android 12, geen batterijbeperking, en een barometer (als die er is) met eigen buffer.
De Toestelcheck toont de stand en de reden, `adb logcat -s firn` elke wissel.

**Opslag.** Elke geleverde meting gaat direct naar Android (een crash kost niets). Gewoon: fsync na 7,5 tot
8,5 s, ook als de gps wegvalt. Gebundeld: fsync bij elke bundel. Een lege batterij kost zo hooguit zo'n 9 s; een
crash kost gebundeld ook wat er nog in de chip zat (hooguit 7 s). Een halve regel wordt bij het
hervatten weggehaald. Onnauwkeurige metingen blijven staan, met `acc`.

**Onderbroken opname.** De actieve opname staat in de voorkeuren. Stopt Android het proces, dan probeert
de service opnieuw (`START_STICKY`) en schrijft hij door in hetzelfde bestand. Mag dat niet vanuit de
achtergrond, of komt er binnen 60 s geen locatie, dan verschijnt "Opname onderbroken, tik om door te gaan".
Elke 10 minuten kijkt een waakhond (met Automatisch in de wacht elk kwartier, 's nachts niet); dan of na een herstart
staat er "Automatisch opnemen staat stil, tik om verder te gaan". De app openen hervat vanzelf.
Ligt de laatste meting meer dan 8 uur terug, dan wordt de opname afgesloten in plaats van hervat.

**Automatisch opnemen.** De service blijft draaien vanaf het moment dat de schakelaar aangaat (app in beeld, dus
geen locatie "altijd" nodig).
- *Wacht*: gps uit. Een seintje van de sensor voor echt verplaatsen (`TYPE_SIGNIFICANT_MOTION`) geeft een controlepunt,
  ver weg met een grove plek, dichterbij met gps, vaker naarmate een lift dichterbij komt. Binnen 150 m van een lift of piste
  kijkt de gps mee zolang je beweegt. 's Nachts (22:30 tot 6:00) niets.
- *Neemt op*: na 130 m langs een liftkabel of 150 m omlaag over een piste, niet over een weg. De metingen van
  3 minuten ervoor komen mee, dus de eerste lift staat er helemaal op.
- *Pauze*: 5 minuten op dezelfde plek (45 minuten op de kabel van een lift, bij met de hand opnemen en bij navigeren), of
  10 minuten geen ontvangst. Gps uit, sensoren aan, elke 2 tot 10 minuten een controlepunt. Bij hervatten vult de service de
  pauze met 1 punt per seconde op dezelfde plek. Die regels hebben **geen nauwkeurigheid** (leeg veld): zo zijn ze te
  herkennen als niet gemeten. Zonder bewegingssensor pauzeert Firn niet.
- *Dag klaar*: na 17:30 een uur geen lift of afdaling, of weg uit het gebied (10 minuten, voor 15:00 een half uur). Alles tot
  3 minuten voor de eerste en vanaf 3 minuten na de laatste keer gaat eraf; het volledige spoor blijft als `<id>.raw.csv`.
- Met de hand stoppen: Automatisch begint pas de volgende ochtend weer.

**Navigeren** (`navigate(true)`): elke meting gaat naar `window.onFirnFix`, de WebView loopt door met het scherm uit en er
wordt niet gebundeld.

**Stoppen.** In de melding twee keer tikken binnen 6 seconden, ook op het vergrendelscherm. In de app blijft de vraag.

**Zonder opname en zonder Automatisch** draait er niets: geen service, wakelock, alarm of netwerk.

**Scherm uit.** De WebView staat stil (`onPause`, `pauseTimers`), haalt niets op en vraagt geen plek. De melding
wordt alleen bijgewerkt met het scherm aan, en meteen als het aangaat.

**Meten hoeveel werk het webdeel doet:** `node ../tests/verbruik.mjs [projectmap]` (tellingen, geen verbruik).

**Web.** Alleen `firn.local` komt uit de APK en alleen die pagina kan bij `FirnNative` (andere links
openen in de browser; frames en scripts van buiten zijn geblokkeerd met een CSP). Gewoon http wordt
geweigerd. Wisselt licht en donker, dan blijft de pagina staan: `Theme.java` kleurt achtergrond en balken en
meldt het met `window.onFirnTheme(dark)`. De keuze Weergave staat in de voorkeuren `ui` (`theme`).

**Toestelcheck.** `lastRecording.longestGapS` telt ook het stuk tussen de laatste meting en stoppen mee,
niet het wachten op de eerste fix. `expected` is 1 punt per seconde over diezelfde periode.
De batterijlog geeft pas een percentage per uur na 15 minuten en niet als er geladen is. De stappenteller
levert zonder de toestemming "lichamelijke activiteit" niets; die vraagt de app bewust niet
(`needsPermission: true` in `device()`).

## Xiaomi / HyperOS (eenmalig)

1. App-info: **Autostart** aan (nodig voor de melding na een herstart).
2. App-info > Batterij: **Geen beperkingen**.
3. Recente apps: **slotje** op Firn. Zonder slotje kan wegvegen de app helemaal stoppen.
4. Nooit "Gedwongen stoppen" tijdens een skidag.
5. Toestelcheck > Melding > Instellingen: **Op vergrendelscherm tonen** aan, en de vorm op uitgebreid als die keuze er is.

Sideloaden: waarschuwt Play Protect, kies "toch installeren".

## Testlijst voor de Xiaomi 15T

Er is geen emulator: alles hieronder is **alleen op de telefoon** te testen. Buiten, met zicht op de lucht.

1. **Installeren en openen.** Kaart zichtbaar, ook in vliegtuigstand. Niets achter het camera-gaatje of
   de navigatiebalk. Noteer of openen tot kaart onder 2 s blijft.
2. **Weergave** (Kaartlagen, of de i-knop). Bij *Volg telefoon* licht/donker omzetten in het snelmenu: de app
   wisselt mee, ook tijdens navigeren of terugkijken, en laadt niet opnieuw. Daarna telefoon donker + keuze Licht, en
   andersom: klok en balkpictogrammen leesbaar, app helemaal sluiten en openen zonder flits en met het goede opstartscherm,
   en de vraag "Opname stoppen?" in de gekozen kleur. Ook met de donkere modus van HyperOS voor alle apps aan, en
   met automatisch donker op een tijdstip terwijl de app dicht is.
2b. **Navigeren vanaf het hotel.** Kies een lift en tik op Start. De melding zegt "Navigatie staat klaar", er loopt geen opname.
   Telefoon op slot in je zak, lopen of rijden naar de lift: daar begint de opname vanzelf en hoor je de eerste aanwijzing.
   Kijk daarna bij Dagen of de rit erheen er niet in zit. Probeer "Route erheen" (opent Google Maps op het liftstation; terug
   naar Firn loopt de aanloop nog). Doe het ook met Automatisch aan, en noteer het accuverbruik over een uur in het hotel.
2c. **Richting bij je stip.** Kaart open, *Mijn plek* aan, buiten en weg van auto's. Draai rond met de telefoon plat en daarna rechtop:
   de kegel hoort naar een bekende top of lift te wijzen (vergelijk met een ander kompas, verschil hooguit 20 graden) en
   vloeiend te draaien, ook met een gedraaide kaart en in 3D. Houd er een magneet of metaal bij: kegel breder of weg, en
   hooguit één keer de uitleg over de 8. Met en zonder hoesje. In een stoeltjeslift en een gondel: pijl in de rijrichting.
   Rijdend met de telefoon in je zak en dan pakken: pijl klopt meteen; stop je, dan komt na 3 s de kegel zonder sprong.
   In de aanloop: *Vanaf jou* wijst echt naar het liftstation. Ander tabblad of scherm uit: kompas uit
   (`adb shell dumpsys sensorservice | grep -i firn` toont dan niets).
3. **Terugknop/veeg:** sluit eerst een paneel, daarna pas de app.
4. **Toestelcheck:** versnellingsmeter, gyroscoop, kompas en gps geven waarden; barometer "niet aanwezig".
   Ga terug: het gps-icoon in de statusbalk verdwijnt.
5. **Opname starten:** vraagt exacte locatie en meldingen. Binnen 1 s loopt de opname. Melding toont snelheid,
   cijfers en duur.
6. **Scherm uit, 20 minuten lopen met de telefoon in je zak.** Daarna: live scherm binnen 2 s actueel,
   langste gat <= 5 s, punten bijna gelijk aan verwacht (>= 99 %).
   **Kijk in de Toestelcheck bij "Manier van opnemen"** en noteer wat er staat: gebundeld met een percentage, of
   gewoon met een reden. Beide zijn goed. Sluit andere apps die gps gebruiken, anders blijft het gewoon.
7. **Stoppen in de melding** op het vergrendelscherm: na één tik staat er "Nog een tik". Wacht 6 s: de knop is weer gewoon
   en de opname loopt. Twee tikken achter elkaar: gestopt, de dag staat bij Dagen.
8. **Onderbreken:** tijdens een opname de app wegvegen uit Recente (met en zonder slotje). Loopt de
   melding door? Zo niet: openen, de opname gaat in hetzelfde spoor verder.
9. **Herstart** tijdens een opname: melding "Opname onderbroken"; tikken gaat door in hetzelfde spoor.
10. **Gps uit** tijdens een opname: melding zegt "Gps staat uit"; weer aan: metingen komen terug.
11. **Delen:** "Naar Insta360" opent het deelmenu, de GPX komt aan in de Insta360-app en de tijd klopt.
12. **Instellingen-knoppen:** batterij, autostart, locatie openen het juiste scherm op HyperOS.
13. **Mijn locatie** op de kaart werkt na toestemming.
14. **Hele skidag:** kijk in de Toestelcheck naar langste gat en batterij per uur (nulmeting).
15. **Bundelen en wisselen:** doe tijdens een opname 5 keer het scherm een paar minuten uit en dan de app open.
    Langste gat blijft <= 5 s. Staat er bij de Toestelcheck "wisselen", dan herstart de chip te traag en neemt
    Firn vanzelf gewoon op.
16. **Klopt er iets niet met gebundeld opnemen?** Zet de batterijbeperking weer aan: dan bundelt Firn niet. Meld het.
17. **Melding:** scherm uit, 500 m lopen, scherm aan: de afstand op het vergrendelscherm is meteen bij.
18. **Mijn plek zonder opname:** knop aan en weer uit, of naar een ander scherm, of scherm uit: het gps-icoon
    verdwijnt uit de statusbalk.
19. **App open zonder opname, dan scherm uit:** Instellingen > Batterij toont Firn niet als verbruiker op de
    achtergrond.

### Delen (v0.3)

Alles hieronder kan alleen op het toestel zelf: op de pc is er geen echte WebView, videochip, galerij of deelmenu.

D1. **Video maken:** Dag > Delen > Video > 10 s, 9:16. Lukt het, hoe lang duurt het, en speelt hij in de galerij? Zie je rare
    kleuren, een groene rand of een scheef beeld: meld het met een schermafbeelding.
D2. **Bewaar:** het bestand staat in de galerij onder Films/Firn of Afbeeldingen/Firn.
D3. **Deel** naar Instagram (Story en Reel), WhatsApp en TikTok: komt het heel aan, en staan de cijfers vrij van de knoppen?
D4. **Eigen clip:** kies een platte clip uit de Insta360-app. Vindt Firn de tijd vanzelf (en staat erbij waar die vandaan komt)?
    Schuif door de clip: het beeld loopt mee. Maak de video en controleer het geluid.
D5. **Clip van de telefoon** (ook HEVC) en een **staande** clip: niet gedraaid, geluid gelijk.
D6. **Scherm uit of andere app** tijdens het maken: hij wacht, en gaat verder als je terugkomt.
D7. **Annuleren** halverwege, daarna nog een keer maken.
D8. **Losse overlay:** doorzichtige afbeelding en video op blauw in CapCut, kleur weghalen met Chroma-key.
D9. **Drie afdalingen naar Insta360:** drie losse GPX-bestanden tegelijk. Neemt de Insta360-app ze alle drie aan, of maar één?
20. **Automatisch aan** op Opnemen, scherm uit, naar de lift lopen. In de lift: melding "Opname loopt". Kijk later bij
    Dagen of de eerste lift er helemaal op staat.
21. **Hut:** na ruim 5 minuten zitten zegt de melding "Pauze" en verdwijnt het gps-icoon. Vertrek met de telefoon in je zak:
    hoeveel seconden tot "Opname loopt"? In de simulatie hooguit 15; de echte sensor kan trager zijn. Noteer het.
22. **'s Avonds:** melding "Dag opgeslagen" tussen 17:30 en een uur na je laatste afdaling. Probeer ook "Toch doorgaan".
23. **Herstart** met Automatisch aan: melding "Automatisch opnemen staat stil". Tikken zet hem weer aan.
24. **Door het dal rijden, wandelen in het dorp:** er mag geen dag bijkomen.
25. **Navigeren met het scherm uit:** aanwijzingen klinken door, muziek gaat alleen even zachter.

### Melding (0.3.5, eerst thuis)
M1. **Voorbeeld tonen** (Toestelcheck of i-knop > Melding), in Zwart, Lime en Kaart. Balk open: klopt het met beelden 150 tot 161? Is het hele vlak
    gekleurd of alleen ons blok? Wordt er onderaan niets afgesneden? Ingeklapt en uitgeklapt.
M2. Zelfde op het **vergrendelscherm**, ook met het scherm uit en weer aan. Staat hij er niet: Instellingen, Op vergrendelscherm tonen.
    Klapt HyperOS hem daar uit, of moet je eraan trekken?
M3. Letters van de telefoon op grootst: niets afgesneden, knoppen heel.
M4. **Wisselen** van stijl terwijl een opname loopt: de melding verandert meteen. Compact en Privé ook. Privé: op slot alleen "Opname loopt",
    na ontgrendelen weer alles.
M5. **Stil:** geen geluid, trilling of geflikker bij het bijwerken. Kijk een minuut mee tijdens navigeren.
M6. **Navigeren op slot:** afstand telt af, pijl of lift klopt, Stem uit en Stop (twee tikken) werken zonder te ontgrendelen.
M7. **Pauze** in de melding, naar binnen lopen: blijft pauze. Vertrekken: gaat vanzelf verder.
M8. **Ververs** op slot, met de app weggeveegd uit beeld: "Even kijken...", daarna een nieuwe tijd of "Net al nagekeken, weer vanaf ...".
M9. **Android 16:** staat er bij Melding "Live in de statusbalk"? Zet hem aan en navigeer: komt de afstand naast de klok? Zo niet, dan zegt Firn dat
    en zie je weer je eigen stijl.
M10. Hele dag: batterij per uur in de Toestelcheck niet hoger dan bij 0.3.4.

## Updateknop

Legenda onderaan: versie en **Zoek update**. Bij een nieuwe versie ook een stipje op de i-knop en één melding
op de kaart (weg te klikken per versie). Niet tijdens een opname, navigeren of terugkijken.

| Bestand | Wat |
|---|---|
| `Update.java` | Pure Java: versies als getallen, antwoord van GitHub, ophalen en downloaden (alleen https), weigerregels |
| `Updater.java` | `window.FirnUpdate`, controle van pakket en ondertekenaar, PackageInstaller |
| `UpdateReceiver.java` | Uitkomst van de installatie |
| `../web/js/update.js` | Beeld en zinnen |

- **Adres:** `build.sh` zet `signing/update-url` (één regel, https) in `BuildInfo`. Zonder dat bestand:
  `releases/latest` van de openbare repo op GitHub. Heb je een eigen variant met extra's, vul dan dat bestand,
  anders biedt de app de openbare versie aan en die overschrijft je variant (zelfde sleutel).
- Het antwoord heeft de vorm van GitHub: `tag_name`, `body`, `assets[]` met `name`, `size`,
  `browser_download_url` en `digest` (`sha256:...`). Zonder digest wordt de versie geweigerd.
- Voor het installeren moeten kloppen: grootte, sha256, pakketnaam, ondertekenaar en een hogere `versionCode`.
  Elke release heeft dus een hogere `VERSION_CODE` nodig, en `tag_name` moet gelijk zijn aan `VERSION_NAME`.
- Vanzelf kijken: hooguit 1x per dag en alleen met de app in beeld. Met de hand: hooguit 1x per minuut.

### Testlijst updateknop (alleen op de telefoon)

Nodig: een build met dit onderdeel erop, en een release (of eigen update-adres) met een hogere versie.

1. **U1** Zoek update zonder en met een nieuwe versie. Vliegtuigstand: "Geen internet".
2. **U2** Bijwerken op wifi: voortgang, daarna "Firn mag nog geen apps installeren". Open instelling,
   aanzetten, terug: het gaat vanzelf verder (ook als HyperOS de app intussen sloot: dan na openen).
3. **U3** Het venster van Android/HyperOS (soms eerst een scanscherm). Kies **annuleren**: er staat een zin en
   **Installeren** werkt nog, zonder opnieuw te downloaden.
4. **U4** Installeren: de app sluit, er komt "Firn is bijgewerkt" (op HyperOS alleen zeker met Autostart aan).
   Na openen: versie nieuw, dagen en instellingen er nog.
5. **U5** Met Automatisch aan: na het bijwerken "Tik om automatisch opnemen weer te starten"; tikken: wacht weer.
6. **U6** Mobiel internet: eerst de grootte. Stop halverwege. Daarna opnieuw.
7. **U7** Tijdens een opname (ook gepauzeerd): geen melding, geen stipje, "Stop eerst je opname".

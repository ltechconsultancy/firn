# Firn

Ski-app voor Android, voor het Zillertal in Oostenrijk. Zonder account, zonder reclame, en grotendeels zonder internet te gebruiken.

*Firn is a free Android ski app for the Zillertal (Austria): offline piste map, automatic recording, 3D replay, navigation over lifts and pistes, snow maps and video sharing. The app and docs are in Dutch. Source available, noncommercial use only.*

| | | |
|---|---|---|
| ![Kaart](docs/kaart.png) | ![Terugkijken](docs/terugkijken.png) | ![Navigatie](docs/navigatie.png) |

## Wat kan hij?

- **Kaart** van alle pisten en liften in 2D en 3D, met kaartlagen. Werkt offline.
- **Opnemen**, ook automatisch: begint bij de lift, pauzeert in de hut, sluit de dag af.
- **Terugkijken** in 3D, per afdaling of de hele dag, en racen tegen jezelf.
- **Navigatie** over pisten en liften, op jouw niveau, met stem en trillen.
- **Sneeuw en weer**: verwachting, radar, lawinebericht, 14 dagen vooruit.
- **Delen** als afbeelding, mp4 of overlay op je eigen video, en GPX voor Insta360.

Gebieden: Hintertux, Mayrhofen, Zillertal Arena, Hochzillertal-Hochfügen en Spieljoch.

## Installeren

Download de nieuwste APK bij [Releases](../../releases) en open hem op je telefoon (Android 10 of nieuwer). Android vraagt één keer of je apps uit deze bron wilt toestaan.

Je sporen blijven op je telefoon. Firn stuurt ze nergens heen.

**Bijwerken:** de app vraagt GitHub hooguit één keer per dag (alleen als hij open is) of er een nieuwe versie is. Daarbij gaat niets over jou of je telefoon mee, alleen de versie van Firn. GitHub ziet wel je IP-adres, zoals elke website. Zelf kijken kan via de i-knop, onderaan bij **Zoek update**. Downloaden gebeurt pas na je tik en Android vraagt zelf om bevestiging.

## Let op

Firn is een hulpmiddel, geen veiligheidsuitrusting. Kaart, liftstatus, route, steilheid en lawine-informatie kunnen verouderd of fout zijn. **Borden, afsluitingen en personeel ter plekke gaan altijd voor.** Gebruik op eigen risico, zonder garantie.

## Zelf bouwen

Geen Gradle nodig: alleen de Android SDK (platform en build-tools 35) en JDK 17.

```sh
sh android/build.sh     # maakt android/dist/firn-v<versie>.apk
sh android/test.sh      # tests van de opnameservice
node --test tests/      # overige tests (Playwright en Chromium nodig)
```

`build.sh` heeft een eigen ondertekensleutel nodig, zie `android/README.md`. Een zelf gebouwde APK installeert daarom niet over de officiële heen.

## Licentie

**Code:** [PolyForm Noncommercial 1.0.0](LICENSE.md). Je mag de code bekijken, gebruiken, aanpassen en delen, **maar niet commercieel**. Dat is dus "source available" en geen open source volgens de definitie van de OSI. Iets anders nodig? Open een issue.

**Data en onderdelen van anderen** houden hun eigen licentie, zie [LICENTIES-DATA.md](LICENTIES-DATA.md). De kaartdata van OpenStreetMap valt niet onder de regel hierboven.

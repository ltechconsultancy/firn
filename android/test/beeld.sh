#!/bin/sh
# Beelden van de melding zonder telefoon: de echte RemoteViews, getekend door layoutlib (Android 16). Zie test/beeld/Beeld.java.
# Gebruik: sh test/beeld.sh <uitvoermap> [standen of nummers, met komma's]. LETTER=1.3 voor grote letters, STIJL=lime voor één stijl, COMPACT=true, KAAL=true (telefoon negeert de kleur van het vlak).
set -eu
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:=$HOME/android-sdk}" "${JAVA21:=$HOME/jdk-21}" "${FIRN_LL:=/tmp/firn-ll}"
OUT=$(mkdir -p "$1" && cd "$1" && pwd); W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
[ -d "$FIRN_LL/rt/data" ] || python3 -I test/beeld/haal.py "$FIRN_LL"
BT="$ANDROID_HOME/build-tools/36.0.0"; P="$ANDROID_HOME/platforms/android-36/android.jar"; S=src/nl/ltechconsultancy/firn
mkdir -p "$W/gen" "$W/cls"
"$BT/aapt2" compile --dir res -o "$W/r.zip"; "$BT/aapt2" link -I "$P" --manifest AndroidManifest.xml --min-sdk-version 29 --target-sdk-version 35 --java "$W/gen" -o "$W/u.apk" "$W/r.zip"
CP=$(ls "$FIRN_LL"/jars/*.jar | tr '\n' ':')
# layoutlib mist android.os.Build (Android Studio vult dat zelf aan): die klassen uit het SDK, met de versie van Android 16
mkdir -p "$W/gen/android/os"
printf 'package android.os;\npublic class Build { public static final String MANUFACTURER = "Xiaomi", FINGERPRINT = "x"; public static class VERSION { public static final int SDK_INT = 36; } }\n' > "$W/gen/android/os/Build.java"
printf 'package nl.ltechconsultancy.firn;\nfinal class Rec { static final String TAG = "firn"; }\n' > "$W/gen/Rec.java"
"$JAVA21/bin/javac" -nowarn -d "$W/cls" -cp "$CP" $S/Note.java $S/NoteArt.java $S/NoteView.java $S/NoteDemo.java $S/Nav.java $S/Area.java $S/Day.java $S/Names.java $S/Terrain.java $S/Look.java $S/Strip.java test/beeld/Beeld.java $(find "$W/gen" -name '*.java') 2> "$W/javac.txt" || { grep -A3 error "$W/javac.txt"; exit 1; }
"$JAVA21/bin/java" -Xmx1200m -Dletter="${LETTER:-1}" -Dstijl="${STIJL:-zwart,lime,kaart}" -Dcompact="${COMPACT:-false}" -Dkaal="${KAAL:-false}" -Ddata="$(cd ../web/data && pwd)" -Dfonts="$(cd ../web/vendor/fonts && pwd)" -Dpaparazzi.layoutlib.runtime.root="$FIRN_LL/rt" -Dpaparazzi.layoutlib.resources.root="$FIRN_LL/res" -Djava.awt.headless=true \
  --add-opens java.base/java.lang=ALL-UNNAMED --add-opens java.base/java.lang.reflect=ALL-UNNAMED --add-opens java.base/java.util=ALL-UNNAMED -XX:+EnableDynamicAgentLoading -cp "$W/cls:$CP" nl.ltechconsultancy.firn.Beeld "$PWD/res" "$OUT" "${2:-}" > "$W/log.txt" 2>&1 || true
grep "^OK\|^HOOG" "$W/log.txt" || true
grep -v "INFO\|PaparazziLogger\|BasicStyle\|^OK\|^HOOG" "$W/log.txt" | grep -A14 "SEVERE\|^Exception\|^Caused\|W/firn\|melding tekenen" | head -40 || true

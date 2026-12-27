#!/bin/sh
# Bouwt de APK met alleen de Android SDK-tools (aapt2, javac, d8, zipalign, apksigner).
# Geen Gradle en geen libraries. Zelfde aanpak als bt-autostart.
set -eu
cd "$(dirname "$0")"

VERSION_NAME="0.3.10"
VERSION_CODE="14"
MIN_SDK=29
TARGET_SDK=35
COMPILE_SDK=36   # voor Live Updates; de regels van Android 15 (TARGET_SDK) blijven gelden

: "${ANDROID_HOME:=$HOME/android-sdk}"
: "${JAVA_HOME:=$HOME/jdk-17}"
BT="$ANDROID_HOME/build-tools/36.0.0"
export PATH="$JAVA_HOME/bin:$PATH"
PLATFORM="$ANDROID_HOME/platforms/android-$COMPILE_SDK/android.jar"
KEYSTORE="${KEYSTORE:-signing/firn.p12}"
KS_PASS="${KS_PASS:?zet KS_PASS, zie README.md}"
WEB="${WEB:-../web}"

rm -rf build && mkdir -p build/gen/nl/ltechconsultancy/firn build/classes build/dex build/assets/web dist
OUT="${OUT:-dist/firn-v$VERSION_NAME.apk}"

# Waar de updateknop kijkt. signing/ gaat niet mee naar de openbare versie: daar geldt altijd GitHub.
UPDATE_URL="https://api.github.com/repos/ltechconsultancy/firn/releases/latest"
if [ -f signing/update-url ]; then
  UPDATE_URL=$(tr -d ' \t\r\n' < signing/update-url)
elif [ -f signing/firn.p12 ]; then
  echo "LET OP: signing/update-url ontbreekt. Deze APK haalt updates van GitHub." >&2
  echo "LET OP: heb je een eigen variant met extra's, zet daar dan eerst het eigen adres in." >&2
  echo "LET OP: anders overschrijft de openbare versie die variant." >&2
fi
case "$UPDATE_URL" in
  *[\"\\]*) echo "STOP: vreemde tekens in het update-adres" >&2; exit 1 ;;
  https://?*) ;;
  *) echo "STOP: het update-adres moet met https:// beginnen" >&2; exit 1 ;;
esac

# De server voor volgen en de groep (volg/), alleen het adres zelf. Ontbreekt dit bestand, dan heeft de app geen vaste server en kan de gebruiker er zelf een invullen.
VOLG_URL=""
if [ -f signing/volg-url ]; then VOLG_URL=$(tr -d ' \t\r\n' < signing/volg-url); VOLG_URL=${VOLG_URL%/}; VOLG_URL=${VOLG_URL%/volg}; fi
case "$VOLG_URL" in
  *[\"\\#?]*) echo "STOP: vreemde tekens in het volgadres" >&2; exit 1 ;;
  ""|https://?*) ;;
  *) echo "STOP: het volgadres moet met https:// beginnen" >&2; exit 1 ;;
esac

cat > build/gen/nl/ltechconsultancy/firn/BuildInfo.java <<JAVA
package nl.ltechconsultancy.firn;
final class BuildInfo { static final String VERSION = "$VERSION_NAME"; static final String UPDATE_URL = "$UPDATE_URL"; static final String VOLG_URL = "$VOLG_URL"; }
JAVA

echo "== web"
cp -r "$WEB"/. build/assets/web/
if [ ! -f build/assets/web/index.html ]; then
  echo "LET OP: $WEB/index.html bestaat niet, de testpagina gaat mee"
  cp testpage/index.html build/assets/web/index.html
fi

echo "== resources"
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -I "$PLATFORM" --manifest AndroidManifest.xml \
  --min-sdk-version $MIN_SDK --target-sdk-version $TARGET_SDK \
  --version-code $VERSION_CODE --version-name $VERSION_NAME \
  --java build/gen -o build/unsigned.apk build/res.zip

echo "== java"
find src build/gen -name '*.java' > build/sources.txt
"$JAVA_HOME/bin/javac" -source 8 -target 8 -bootclasspath "$PLATFORM:$BT/core-lambda-stubs.jar" -Xlint:-options \
  -encoding UTF-8 -d build/classes @build/sources.txt

echo "== dex"
"$BT/d8" --release --min-api $MIN_SDK --lib "$PLATFORM" --output build/dex \
  $(find build/classes -name '*.class')

echo "== package"
python3 -I - <<'PY'
import os, zipfile
STORED = ('.webp', '.pbf', '.png', '.jpg', '.woff2')   # al gecomprimeerd
with zipfile.ZipFile('build/unsigned.apk', 'a') as z:
    z.write('build/dex/classes.dex', 'classes.dex', compress_type=zipfile.ZIP_DEFLATED)
    for root, dirs, files in os.walk('build/assets'):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.'))
        for f in sorted(files):
            if f.startswith('.') or f.endswith('.map'):
                continue
            path = os.path.join(root, f)
            z.write(path, os.path.relpath(path, 'build').replace(os.sep, '/'),
                    compress_type=zipfile.ZIP_STORED if f.lower().endswith(STORED) else zipfile.ZIP_DEFLATED)
PY
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk

echo "== sign"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --ks-key-alias firn \
  --v4-signing-enabled false --out "$OUT" build/aligned.apk
"$BT/apksigner" verify --print-certs "$OUT" | head -2
ls -la "$OUT"

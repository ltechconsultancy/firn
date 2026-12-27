#!/bin/sh
# Maakt van de webmap een kant-en-klare website. Zet niets online en raakt in de doelmap alleen zijn eigen bestanden aan.
# Gebruik: sh site/bouw.sh <webmap> <doelmap> [https://adres-van-de-site/]   (adres alleen voor het plaatje bij een gedeelde link)
set -eu
S=$(cd "$(dirname "$0")" && pwd)
W=$(cd "${1:?geef de webmap}" && pwd); mkdir -p "${2:?geef de doelmap}"; D=$(cd "$2" && pwd)
A=${3:-}; [ -z "$A" ] || A="${A%/}/"
[ "$W" != "$D" ] && [ -f "$W/js/app.js" ] || { echo 'STOP: dat is geen webmap'; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -R "$W/." "$T/"
rm -f "$T/ververs.html" "$T/js/ververs.js" "$T/data/namen.txt" # alleen voor Android
cp "$S/site.css" "$T/"; cp "$S/site.js" "$T/js/"
cd "$T"
V=$({ find . -type f | LC_ALL=C sort | xargs -d '\n' sha256sum; cat "$S/kop.html" "$S/sw.js" "$S/manifest.webmanifest"; echo "$A"; } | sha256sum | cut -c1-12)

# Paden met de versie erin. In de js staan ze vanaf de pagina gerekend, niet vanaf het bestand.
sed -i -E "s#(fetch\(|abs\()(['\`])(data|vendor)/#\1\2v/$V/\3/#g" js/*.js
rest=$(grep -nE "['\"\`](data|vendor)/" js/*.js || true)
[ -z "$rest" ] || { echo 'STOP: pad zonder versie, pas bouw.sh aan:'; echo "$rest" | cut -c1-200; exit 1; }
sed -E -e "s#<html lang=\"nl\"#<html lang=\"nl\" data-site=\"$V\"#" -e "s#(src|href)=\"(js/|vendor/|app\.css|delen\.css)#\1=\"v/$V/\2#g" \
  -e "s#</head>#<link rel=\"stylesheet\" href=\"v/$V/site.css\">\n</head>#" -e "s#</body>#<script type=\"module\" src=\"v/$V/js/site.js\"></script>\n</body>#" index.html > "$T.html"
sed "s#@ADRES@#$A#g" "$S/kop.html" > "$T.kop"
sed -i -e "/<title>/{r $T.kop" -e 'd}' "$T.html"
rm index.html
for x in 'data-site=' 'site.js"' 'site.css"' 'rel="manifest"'; do grep -q -- "$x" "$T.html" || { echo "STOP: $x ontbreekt in index.html"; exit 1; }; done

# Lijst van alle bestanden: kern (meteen bewaren), groot (hoogtemodel en extra lagen, pas op verzoek) en los (alleen als het gebruikt wordt)
rij() { while IFS= read -r p; do printf '["%s","%s",%s]\n' "$p" "$(sha256sum "$p" | cut -c1-16)" "$(wc -c < "$p" | tr -d ' ')"; done | paste -sd, -; }
find . -type f | sed 's#^\./##' | LC_ALL=C sort > "$T.alle"
G='^data/(dem|steil)/|^data/lijnen\.json$'; L='^js/(opnemen|dagen|terugkijk|film|delen[^/]*)\.js$|LICENSE'
{ printf '{"v":"%s","kern":[' "$V"; grep -vE "$G|$L" "$T.alle" | rij; printf '],"groot":['; grep -E "$G" "$T.alle" | rij; printf '],"los":['; grep -E "$L" "$T.alle" | rij || true; printf ']}'; } | tr -d '\n' > lijst.json
cd "$D"

# Eerst de bestanden, dan de pagina, dan de service worker: zo is er nooit een halve versie te zien
mkdir -p v; if [ ! -d "v/$V" ]; then cp -R "$T" "v/.$V"; chmod -R a+rX "v/.$V"; mv "v/.$V" "v/$V"; fi
touch "v/$V"
cp "$S/manifest.webmanifest" "$S/og.jpg" "$S"/icoon-*.png .
cp "$T.html" .index.nieuw; chmod a+r .index.nieuw; mv .index.nieuw index.html
sed "s#@V@#$V#g" "$S/sw.js" > .sw.nieuw; chmod a+r .sw.nieuw; mv .sw.nieuw sw.js
rm -f "$T.html" "$T.kop" "$T.alle"
ls -1t v | tail -n +3 | while IFS= read -r o; do case "$o" in [0-9a-f]*) [ "${#o}" = 12 ] && rm -rf "v/$o";; esac; done # deze en de vorige blijven
echo "Firn-website $V klaar in $D ($(du -sh "v/$V" | cut -f1))"

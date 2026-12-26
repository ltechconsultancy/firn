#!/bin/sh
# JVM-tests: eerst de pure Java (spoorbestand, bundelen, batterijlog, MIME), dan de echte RecorderService op
# een nep-Android met virtuele tijd (test/sim). Geen Android nodig.
set -eu
cd "$(dirname "$0")"
: "${JAVA_HOME:=$HOME/jdk-17}"
S=src/nl/ltechconsultancy/firn
rm -rf build/test && mkdir -p build/test
"$JAVA_HOME/bin/javac" -encoding UTF-8 -Xlint:-options -d build/test \
  $S/TrackStore.java $S/TrackWriter.java $S/BattLog.java $S/Assets.java $S/BatchGate.java $S/Baro.java $S/Auto.java $S/Way.java $S/Heading.java $S/Terrain.java $S/Yuv.java $S/Bron.java $S/Update.java \
  $S/RecorderService.java $(find test/sim -name '*.java') test/FirnTest.java test/RecorderTest.java test/AutoTest.java test/YuvTest.java test/BronTest.java test/UpdateTest.java
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.FirnTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.YuvTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.BronTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.UpdateTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.RecorderTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.AutoTest ../web/data/terrein.txt
rm -rf /dev/shm/firn[0-9]*

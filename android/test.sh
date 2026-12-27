#!/bin/sh
# JVM-tests: eerst de pure Java (spoorbestand, bundelen, batterijlog, MIME), dan de echte RecorderService op
# een nep-Android met virtuele tijd (test/sim). Geen Android nodig.
set -eu
cd "$(dirname "$0")"
: "${JAVA_HOME:=$HOME/jdk-17}"
S=src/nl/ltechconsultancy/firn
rm -rf build/test && mkdir -p build/test/tmp
export JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$PWD/build/test/tmp" # proefsporen niet in /tmp laten liggen
"$JAVA_HOME/bin/javac" -encoding UTF-8 -Xlint:-options -d build/test \
  $S/TrackStore.java $S/TrackWriter.java $S/BattLog.java $S/Assets.java $S/BatchGate.java $S/Baro.java $S/Auto.java $S/Way.java $S/Heading.java $S/Terrain.java $S/Names.java $S/Day.java $S/Area.java $S/Nav.java $S/Strip.java $S/Note.java $S/NoteClock.java $S/NoteDemo.java $S/Look.java $S/VolgCode.java $S/Volg.java $S/Board.java $S/Yuv.java $S/Bron.java $S/Update.java \
  $S/RecorderService.java $(find test/sim -name '*.java') test/FirnTest.java test/RecorderTest.java test/AutoTest.java test/YuvTest.java test/BronTest.java test/UpdateTest.java test/NoteTest.java test/VolgTest.java
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.FirnTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.YuvTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.BronTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.UpdateTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.RecorderTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.VolgTest
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.AutoTest ../web/data/terrein.txt
"$JAVA_HOME/bin/java" -cp build/test nl.ltechconsultancy.firn.NoteTest ../web/data/terrein.txt ../web/data/namen.txt
rm -rf /dev/shm/firn[0-9]*
rm -rf build/test/tmp

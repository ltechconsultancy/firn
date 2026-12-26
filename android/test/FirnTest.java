package nl.ltechconsultancy.firn;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;

public class FirnTest {
    static int checks, failed;

    static void eq(Object expected, Object actual, String what) {
        checks++;
        if (expected == null ? actual != null : !expected.equals(actual)) {
            failed++;
            System.out.println("FOUT " + what + ": verwacht " + expected + ", kreeg " + actual);
        }
    }

    static void ok(boolean b, String what) {
        eq(true, b, what);
    }

    static final double NAN = Double.NaN;
    static final long T0 = 1766650000000L;

    static TrackStore store() throws IOException {
        return new TrackStore(Files.createTempDirectory("firn").toFile());
    }

    static boolean add(TrackWriter w, long t, long now) throws IOException {
        return w.add(t, 47.1234567, 11.87, 2150.25, NAN, 12.5, 4.2, 180, now);
    }

    static void append(File f, String s) throws IOException {
        try (FileOutputStream o = new FileOutputStream(f, true)) {
            o.write(s.getBytes(StandardCharsets.US_ASCII));
        }
    }

    static int lines(String s) {
        int n = 0;
        for (char c : s.toCharArray()) if (c == '\n') n++;
        return n;
    }

    static void format() {
        eq(T0 + ",47.1234567,11.8700000,2150.3,,12.50,4.2,180.0\n",
                TrackWriter.line(T0, 47.1234567, 11.87, 2150.25, NAN, 12.5, 4.2, 180), "regel");
        eq(T0 + ",47.0000000,11.0000000,,,,900.0,\n",
                TrackWriter.line(T0, 47, 11, NAN, NAN, NAN, 900, NAN), "lege velden, slechte meting blijft staan");
    }

    /** F1: een uur lang 1 meting per seconde, met trillende tijdstempels en slechte metingen: niets weg. */
    static void f1() throws IOException {
        TrackStore s = store();
        TrackWriter w = new TrackWriter(s, "" + T0);
        Random r = new Random(1);
        int n = 3600;
        for (int i = 0; i < n; i++) {
            long t = T0 + i * 1000L + r.nextInt(201) - 100;
            double acc = i % 100 == 0 ? 250 : 4;
            w.add(t, 47.2 + i * 1e-5, 11.8, i % 50 == 0 ? NAN : 2000, NAN, i % 7 == 0 ? NAN : 8, acc, NAN, i * 1000L);
        }
        ok(!w.add(T0 + (n - 1) * 1000L - 200, 47, 11, NAN, NAN, NAN, 5, NAN, n * 1000L), "dubbele meting overgeslagen");
        w.close();
        int got = lines(s.read("" + T0, 0));
        ok(got >= n * 0.99, "F1 >= 99 % (" + got + "/" + n + ")");
        eq(n, got, "F1 alle metingen");
        eq(n, w.points(), "teller");
        TrackStore.Stats st = s.stats("" + T0);
        ok(st.maxGapMs <= 1300, "gat " + st.maxGapMs);
    }

    /** F3: verlies bij crash of lege batterij <= 10 s. */
    static void f3() throws IOException {
        // crash van het proces: writer niet gesloten, alles staat al bij het besturingssysteem
        TrackStore s = store();
        TrackWriter w = new TrackWriter(s, "" + T0);
        for (int i = 0; i < 137; i++) add(w, T0 + i * 1000L, i * 1000L);
        eq(137, lines(s.read("" + T0, 0)), "crash: 0 s kwijt");

        // lege batterij: alleen wat ge-fsynct is blijft zeker staan; controleer na elke seconde en elke tik
        s = store();
        w = new TrackWriter(s, "" + T0);
        long worst = 0;
        for (int i = 0; i < 600; i++) {
            long now = i * 1000L + 17;
            add(w, T0 + i * 1000L, now);
            int lineLen = TrackWriter.line(T0, 47.1234567, 11.87, 2150.25, NAN, 12.5, 4.2, 180).length();
            long unsynced = w.points() - w.syncedBytes / lineLen;
            worst = Math.max(worst, unsynced);
        }
        ok(worst <= 10, "1 Hz: hooguit " + worst + " s niet op de opslag");

        // gps valt weg na een regel: de service vraagt met syncIn() wanneer het uiterlijk moet
        for (int before = 1; before < 30; before++) {
            TrackStore s2 = store();
            TrackWriter w2 = new TrackWriter(s2, "" + T0);
            long now = 10_000;
            for (int i = 0; i < before; i++) add(w2, T0 + i * 1000L, now = 10_000 + i * 1000L);
            long lineLen = s2.file("" + T0).length() / before, firstOpen = 10_000 + w2.syncedBytes / lineLen * 1000;
            long in = w2.syncIn(now);
            if (in >= 0) {
                now += in;
                w2.syncIfDue(now);
                ok(now - firstOpen <= 9000, "zonder nieuwe metingen binnen 9 s gesynct, na " + before);
            }
            eq(s2.file("" + T0).length(), w2.syncedBytes, "alles vast, na " + before);
            eq(-1L, w2.syncIn(now), "daarna niets meer te doen");
        }

        // stroomuitval: halve regel plus nullen aan het eind, opname gaat in hetzelfde bestand door
        s = store();
        w = new TrackWriter(s, "" + T0);
        for (int i = 0; i < 20; i++) add(w, T0 + i * 1000L, i * 1000L);
        w.close();
        String id = "" + T0;
        long good = s.file(id).length();
        append(s.file(id), T0 + 20000 + ",47.12");
        eq(20, lines(s.read(id, 0)), "halve regel niet uitgelezen");
        eq((int) good, s.read(id, 0).length(), "read geeft alleen hele regels");
        append(s.file(id), "\0\0\0\0\0\0\n\0\0\0");
        TrackWriter again = new TrackWriter(s, id);
        eq(good, s.file(id).length(), "rommel weggehaald");
        eq(20, again.points(), "hervat met telling");
        add(again, T0 + 30_000, 0);
        again.close();
        eq(21, lines(s.read(id, 0)), "hervat in hetzelfde bestand");
        eq(1, s.ids().size(), "geen tweede bestand");
        ok(!s.read(id, 0).contains("\0"), "geen nullen meer");

        // leeg bestand en bestand met alleen een halve regel
        s = store();
        append(s.file(id), "176665");
        new TrackWriter(s, id).close();
        eq(0L, s.file(id).length(), "alleen halve regel");
    }

    static void readFrom() throws IOException {
        TrackStore s = store();
        TrackWriter w = new TrackWriter(s, "" + T0);
        add(w, T0, 0);
        String first = s.read("" + T0, 0);
        add(w, T0 + 1000, 1000);
        String rest = s.read("" + T0, first.length());
        ok(rest.startsWith(T0 + 1000 + ",") && rest.endsWith("\n") && lines(rest) == 1, "bijlezen vanaf byte");
        eq("", s.read("" + T0, 100000), "voorbij het eind");
        eq(2, lines(s.read("" + T0, -5)), "negatief = begin");
        eq("", s.read("123", 0), "onbekend spoor");
        w.close();
    }

    static void order() throws IOException {
        TrackStore s = store();
        for (String id : new String[]{"999999999999", "1766650000000", "1766736400000"}) {
            TrackWriter w = new TrackWriter(s, id);
            add(w, Long.parseLong(id) + 5000, 0);
            w.close();
        }
        s.file("1766800000000").createNewFile();
        append(s.battFile("1766736400000"), "x\n");
        append(new File(s.dir(), "notitie.csv"), "x\n");
        append(new File(s.dir(), "1.csv.tmp"), "x\n");
        eq(Arrays.asList("1766800000000", "1766736400000", "1766650000000", "999999999999"), s.ids(),
                "nieuwste eerst, numeriek, zonder batt en rommel");
        List<TrackStore.Info> l = s.list();
        eq(0, l.get(0).points, "leeg spoor");
        eq(1766800000000L, l.get(0).endedAt, "leeg: eind = start");
        eq(1766736405000L, l.get(1).endedAt, "eind = laatste meting");
        eq(1, l.get(1).points, "punten");
        eq(s.file("1766736400000").length(), l.get(1).bytes, "bytes");
        ok(s.delete("1766736400000"), "verwijderen");
        ok(!s.battFile("1766736400000").exists(), "batterijlog mee weg");
        eq(3, s.ids().size(), "nog drie");
    }

    static void ids() {
        eq("1766650000000", TrackStore.cleanId("1766650000000"), "id");
        eq("1766650000000", TrackStore.cleanId("1.76665E12"), "id als JS-getal");
        eq(null, TrackStore.cleanId("../shared_prefs/rec"), "pad");
        eq(null, TrackStore.cleanId("1.5"), "breuk");
        eq(null, TrackStore.cleanId(null), "null");
        eq(null, TrackStore.cleanId("1e99"), "te groot");
    }

    static void gaps() throws IOException {
        TrackStore s = store();
        TrackWriter w = new TrackWriter(s, "" + T0);
        for (int i = 0; i < 10; i++) add(w, T0 + 30_000 + i * 1000L, i);
        add(w, T0 + 30_000 + 100_000, 11);
        w.close();
        TrackStore.Stats st = s.stats("" + T0);
        TrackStore.Gap g = TrackStore.gap(st, T0, T0 + 131_000);
        eq(91L, g.longestS, "langste gat, wachten op fix telt niet");
        eq(102L, g.expected, "verwacht aantal (30 s t/m 131 s)");
        g = TrackStore.gap(st, T0, T0 + 430_000);
        eq(300L, g.longestS, "afgebroken opname: gat tot stoppen");
        g = TrackStore.gap(new TrackStore.Stats(), T0, T0 + 60_000);
        eq(60L, g.longestS, "geen enkele meting");
        eq(60L, g.expected, "geen enkele meting, verwacht");
    }

    static BattLog.Line bl(long minutes, int pct, long uah, double temp, boolean chg, long screen, long awakeMin) {
        BattLog.Line l = new BattLog.Line();
        l.t = T0 + minutes * 60_000;
        l.pct = pct;
        l.chargeUah = uah;
        l.tempC = temp;
        l.charging = chg;
        l.screenOnS = screen;
        l.elapsed = 1_000_000 + minutes * 60_000;
        l.uptime = 500_000 + awakeMin * 60_000;
        return l;
    }

    static void battery() throws IOException {
        ok(BattLog.summarize(new ArrayList<>()) == null, "leeg");
        List<BattLog.Line> l = new ArrayList<>();
        l.add(bl(0, 80, 4_000_000, 21, false, 0, 0));
        ok(BattLog.summarize(l) == null, "een regel");
        l.add(bl(60, 74, 3_700_000, -3.5, false, 600, 30));
        BattLog.Summary s = BattLog.summarize(l);
        eq(6.0, s.pctPerHour, "pct per uur");
        eq(300.0, s.mAhPerHour, "mAh per uur");
        eq(50.0, s.awakePct, "wakker");
        eq(10.0, s.screenOnMin, "scherm aan");
        eq(-3.5, s.tempMinC, "koudst");
        eq(false, s.charged, "niet geladen");
        l.add(bl(90, 90, 4_500_000, 10, true, 600, 60));
        s = BattLog.summarize(l);
        ok(s.charged && s.pctPerHour == null && s.mAhPerHour == null, "geladen: geen verbruik");

        List<BattLog.Line> kort = Arrays.asList(bl(0, 80, BattLog.UNKNOWN, NAN, false, 0, 0),
                bl(5, 79, BattLog.UNKNOWN, NAN, false, 0, 5));
        s = BattLog.summarize(kort);
        ok(s.pctPerHour == null && s.mAhPerHour == null && s.tempMinC == null, "te kort en onbekend");

        File f = File.createTempFile("batt", ".csv");
        f.delete();
        BattLog.append(f, bl(0, 80, 4_000_000, 21, false, 0, 0));
        BattLog.append(f, bl(10, 79, BattLog.UNKNOWN, NAN, true, 12, 10));
        try (RandomAccessFile r = new RandomAccessFile(f, "rw")) {
            r.seek(r.length());
            r.writeBytes("17666,5");
        }
        List<BattLog.Line> back = BattLog.read(f);
        eq(2, back.size(), "heen en terug, halve regel genegeerd");
        eq(BattLog.UNKNOWN, back.get(1).chargeUah, "onbekende lading");
        eq(true, back.get(1).charging, "laden");
    }

    static void assets() {
        eq("web/index.html", Assets.assetFor("/"), "wortel");
        eq("web/index.html", Assets.assetFor(""), "leeg");
        eq("web/js/app.js", Assets.assetFor("/js/app.js"), "js");
        eq("web/vendor/fonts/Noto Sans Medium/0-255.pbf", Assets.assetFor("/vendor/fonts/Noto Sans Medium/0-255.pbf"), "spaties");
        eq("web/data/dem/12/2180/1440.webp", Assets.assetFor("//data/./dem/12/2180/1440.webp"), "schoon");
        eq(null, Assets.assetFor("/../AndroidManifest.xml"), "omhoog");
        eq(null, Assets.assetFor("/js/..\\x"), "backslash");
        String[][] m = {{"a.mjs", "text/javascript"}, {"a.js", "text/javascript"}, {"a.webp", "image/webp"},
                {"a.pbf", "application/x-protobuf"}, {"a.geojson", "application/geo+json"}, {"a.ttf", "font/ttf"},
                {"a.html", "text/html"}, {"a.css", "text/css"}, {"a.json", "application/json"}, {"A.PNG", "image/png"},
                {"a", "application/octet-stream"}};
        for (String[] p : m) eq(p[1], Assets.mime(p[0]), "mime " + p[0]);
        eq("utf-8", Assets.charset("text/javascript"), "charset tekst");
        eq(null, Assets.charset("image/webp"), "charset binair");
    }

    /** Draaimatrix van een telefoon die naar h wijst en tilt graden overeind staat (0 plat, 90 rechtop, scherm naar je toe). Kolommen = assen van de telefoon. */
    static float[] pose(double h, double tilt) {
        double a = Math.toRadians(h), b = Math.toRadians(tilt), s = Math.sin(a), c = Math.cos(a);
        double[] x = {c, -s, 0}, y = {s * Math.cos(b), c * Math.cos(b), Math.sin(b)}, z = {-s * Math.sin(b), -c * Math.sin(b), Math.cos(b)};
        return new float[]{(float) x[0], (float) y[0], (float) z[0], (float) x[1], (float) y[1], (float) z[1], (float) x[2], (float) y[2], (float) z[2]};
    }

    static void heading() {
        int bad = 0;
        for (int h = 0; h < 360; h += 5) for (int tilt = 0; tilt <= 100; tilt += 10) if (Math.abs(Heading.diff(Heading.of(pose(h, tilt), 0), h)) > 0.01) bad++;
        eq(0, bad, "kijkrichting plat, schuin en rechtop, alle kanten op");
        // liggend scherm: de rechterkant van de telefoon is de bovenkant van het scherm
        eq(90L, Math.round(Heading.of(pose(0, 0), 90)), "scherm kwartslag");
        eq(270L, Math.round(Heading.of(pose(0, 0), 270)), "scherm andere kwartslag");
        eq(180L, Math.round(Heading.of(pose(0, 0), 180)), "scherm op zijn kop");
        eq(true, Double.isNaN(Heading.of(new float[9], 0)), "geen meting is geen richting");
        eq(-20.0, Heading.diff(350, 10), "over het noorden terug");
        eq(20.0, Heading.diff(10, 350), "over het noorden heen");
        eq(10.0, Heading.norm(370), "rond");
        eq(355.0, Heading.norm(-5), "rond onder nul");
        eq(12, Heading.error(0, 3, 48, 48), "goed geijkt");
        eq(17, Heading.error(0.3f, 3, 48, 48), "eigen schatting van de sensor");
        eq(40, Heading.error(0.1f, 1, 48, 48), "slecht geijkt wint van een mooie schatting");
        eq(90, Heading.error(0.1f, 0, 48, 48), "onbetrouwbaar");
        eq(20, Heading.error(-1, -1, 0, 48), "nog niets bekend");
        eq(35, Heading.error(0.1f, 3, 60, 48), "metaal in de buurt");
        eq(70, Heading.error(0.1f, 3, 90, 48), "magneet of liftmast");
        eq(70, Heading.error(0.1f, 3, 25, 48), "veld weg");
    }

    public static void main(String[] args) throws Exception {
        format();
        f1();
        f3();
        readFrom();
        order();
        ids();
        gaps();
        battery();
        assets();
        heading();
        System.out.println(checks + " controles, " + failed + " fout");
        if (failed > 0) System.exit(1);
    }
}

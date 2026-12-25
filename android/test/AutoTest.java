package nl.ltechconsultancy.firn;

import android.content.Intent;
import android.location.Location;
import sim.Sim;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.PrintWriter;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.TimeZone;

/**
 * Automatisch opnemen: de echte RecorderService beleeft een hele week (tests/lib/week.mjs) in virtuele tijd.
 * java AutoTest <map> [snel] [bundelt] : schrijft sporen, dagen en tellingen in de map; tests/auto.test.mjs kijkt ze na.
 */
public class AutoTest {
    static final class Week implements Sim.World {
        final List<double[]> r = new ArrayList<>();
        final Random rnd = new Random(4);
        int i;
        double nx, ny;
        boolean gap, fidget;

        Week(File f) throws Exception {
            try (BufferedReader in = Files.newBufferedReader(f.toPath())) {
                for (String l; (l = in.readLine()) != null; ) {
                    String[] p = l.split(",");
                    double[] d = new double[8];
                    for (int k = 0; k < 8; k++) d[k] = Double.parseDouble(p[k]);
                    r.add(d);
                }
            }
        }

        @Override public Location at(long t) {
            while (i + 1 < r.size() && r.get(i + 1)[0] <= t) i++;
            double[] d = r.get(i);
            gap = t - d[0] >= 1000;
            boolean in = d[6] == 1;
            fidget = in && rnd.nextInt(240) == 0;
            if (!gap) return new Location(t, d[1], d[2], d[3], (float) d[4], (float) d[5]);
            double s = in ? 20 : 3, a = Math.exp(-1 / 60.0); // stil: de plek zweeft wat, binnen veel meer dan buiten
            nx = nx * a + rnd.nextGaussian() * s * Math.sqrt(1 - a * a);
            ny = ny * a + rnd.nextGaussian() * s * Math.sqrt(1 - a * a);
            return new Location(t, d[1] + nx / 111195, d[2] + ny / 75500, d[3], (float) Math.abs(rnd.nextGaussian() * (in ? 0.7 : 0.1)),
                    (float) (in ? 25 + Math.abs(rnd.nextGaussian()) * 20 : 5));
        }
        @Override public boolean moving() { return !gap && r.get(i)[7] == 1; }
        @Override public boolean fidget() { return fidget; }
        @Override public int cover() { return (int) r.get(i)[6]; }
    }

    static RecorderService s;
    static long[] gpsIn = new long[3], in = new long[3];
    static StringBuilder states = new StringBuilder();
    static int was = -1;

    static void run(long until) {
        long g = Sim.gpsMs, t = Sim.elapsed;
        while (Rec.now() < until) {
            Sim.leap();
            if (Sim.elapsed % 1000 != 0) continue;
            int st = s.autoState();
            gpsIn[st] += Sim.gpsMs - g;
            in[st] += Sim.elapsed - t;
            g = Sim.gpsMs;
            t = Sim.elapsed;
            if (st != was) states.append(Rec.now()).append(',').append(st).append('\n');
            was = st;
        }
    }

    // ------------------------------------------------------------------ losse gevallen, zonder week.csv

    /** de skiër op een rechte lijn: staan, of met v m/s verder langs de lift (of terug). */
    static final class Simple implements Sim.World {
        double x, y, v, s;
        final double[] a, b;
        boolean smooth;
        int cover;
        Simple(double[] a, double[] b) { this.a = a; this.b = b; }
        @Override public Location at(long t) {
            s += v;
            double len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            return new Location(t, Terrain.lat(a[1] + (b[1] - a[1]) * s / len), Terrain.lon(a[0] + (b[0] - a[0]) * s / len),
                    1500 + s * 0.3, (float) Math.abs(v), 5);
        }
        @Override public boolean moving() { return v != 0 && !smooth; }
        @Override public boolean fidget() { return false; }
        @Override public int cover() { return cover; }
    }

    static Simple w;

    static void phone(boolean auto, int hour) throws Exception {
        Sim.reset();
        Sim.UTC = 1798441200000L + hour * 3600_000L - Sim.elapsed; // 28-12-2026, Oostenrijkse tijd
        Sim.motion = true;
        // Sonnwendkopfbahn, van dal naar berg
        Sim.world = w = new Simple(new double[]{Terrain.x(12.11496), Terrain.y(47.2417)}, new double[]{Terrain.x(12.10825), Terrain.y(47.25564)});
        Rec.active = null;
        Rec.auto = auto;
        Rec.rest = 0;
        Rec.navigating = false;
        Rec.broken = Rec.sent = 0;
        Rec.days.clear();
        Rec.store = new TrackStore(Files.createTempDirectory("firn").toFile());
        s = new RecorderService();
        if (!auto) Rec.active = "" + Rec.now();
        s.onStartCommand(new Intent("x"), 0, 1);
    }

    static void sec(long n) {
        for (long end = Sim.elapsed + n * 1000; Sim.elapsed < end; ) Sim.leap();
    }

    static void go(double v, long n) {
        w.v = v;
        sec(n);
        w.v = 0;
    }

    static int points() throws Exception { return Rec.store.stats(Rec.active).points; }

    static void small() throws Exception {
        // met de hand: pas na 45 minuten pauze, en vanzelf verder
        phone(false, 9);
        go(4, 60);
        sec(30 * 60);
        FirnTest.eq(Auto.OPNEMEN, s.autoState(), "met de hand: na 30 minuten nog geen pauze");
        sec(20 * 60);
        FirnTest.eq(Auto.PAUZE, s.autoState(), "met de hand: na 45 minuten pauze");
        sec(15);
        FirnTest.ok(!Sim.registered() && !Sim.awake(), "in de pauze staat de gps uit");
        long g = Sim.gpsMs;
        sec(3600);
        FirnTest.ok(Sim.gpsMs - g < 3600_000 * 0.08, "een uur pauze: gps alleen voor controlepunten, " + (Sim.gpsMs - g) / 1000 + " s");
        go(-4, 60);
        FirnTest.eq(Auto.OPNEMEN, s.autoState(), "beweging: weer opnemen");
        TrackStore.Stats st = Rec.store.stats(Rec.active);
        FirnTest.ok(st.maxGapMs <= 2000, "pauze staat als 1 punt per seconde in het spoor, langste gat " + st.maxGapMs);
        sec(12 * 3600);
        FirnTest.ok(Rec.active != null && Rec.days.isEmpty(), "zonder Automatisch stopt niets vanzelf");
        Rec.active = null;
        s.shutdown();

        // automatisch: beginnen bij de lift, met de hand stoppen, vandaag niet opnieuw, morgen wel
        phone(true, 8);
        sec(120);
        w.smooth = true; // de sensor merkt niets van de lift
        go(5, 240);
        FirnTest.ok(Rec.active != null && s.autoState() == Auto.OPNEMEN, "begint in de lift, ook zonder seintje");
        FirnTest.ok(points() > 200, "ook het stuk ervoor staat erin: " + points());
        String id = Rec.active;
        Rec.active = null;
        Rec.rest = Auto.nextMorning(Rec.now());
        s.autoChanged(true);
        w.smooth = false;
        go(-5, 200);
        go(5, 200);
        FirnTest.ok(Rec.active == null && !Sim.registered(), "na stoppen vandaag rust");
        FirnTest.ok(Rec.store.stats(id).points > 200, "spoor bewaard");
        sec(24 * 3600);
        go(-5, 200);
        FirnTest.ok(Rec.active != null, "de volgende dag begint het weer vanzelf");
        // de avond: dag klaar, toch doorgaan
        String day = Rec.active;
        sec(10 * 3600);
        FirnTest.ok(Rec.active == null && Rec.days.size() == 1, "'s avonds is de dag klaar");
        int cut = Rec.store.stats(day).points;
        Rec.store.untrim(day);
        FirnTest.ok(Rec.store.stats(day).points > cut, "het volledige spoor is bewaard: " + cut);
        Rec.active = day;
        s.onStartCommand(new Intent("x"), 0, 1);
        sec(60);
        FirnTest.eq(Auto.OPNEMEN, s.autoState(), "toch doorgaan");
        sec(3 * 3600);
        FirnTest.eq(null, Rec.active, "daarna is hij vanzelf weer klaar");
        Rec.auto = false;
        s.shutdown();
        FirnTest.ok(!Sim.awake() && !Sim.registered() && Sim.alarms.isEmpty() && Sim.triggers.isEmpty() && Sim.timers.isEmpty(), "uit is echt uit");

        // navigeren: elke meting door, niet bundelen, geen pauze binnen 45 minuten, dag niet afsluiten
        phone(true, 16);
        Sim.canBatch = true;
        Rec.active = "" + Rec.now();
        s.onStartCommand(new Intent("x"), 0, 1);
        Rec.navigating = true;
        s.visible(false);
        go(4, 300);
        FirnTest.ok(Rec.sent >= 285, "navigeren: elke seconde een meting naar de pagina, " + Rec.sent);
        FirnTest.ok(s.modeJson().contains("gewoon"), "navigeren: niet bundelen " + s.modeJson());
        go(-4, 300); // terug naar het dalstation, op de lift zelf is stilstaan geen pauze
        sec(20 * 60);
        FirnTest.eq(Auto.OPNEMEN, s.autoState(), "navigeren: geen pauze na 20 minuten");
        Rec.navigating = false;
        s.visible(false);
        sec(7 * 60);
        FirnTest.eq(Auto.PAUZE, s.autoState(), "na navigeren gewoon pauze");
        Rec.auto = false;
        Rec.active = null;
        s.shutdown();

        // geen bewegingssensor: geen pauze, wel beginnen
        phone(true, 9);
        Rec.auto = false;
        s.shutdown();
        phone(true, 9);
        s.shutdown();
        Sim.reset();
        FirnTest.eq(0, Sim.errors, "fouten");
        System.out.println(FirnTest.checks + " controles op automatisch, " + FirnTest.failed + " fout");
        if (FirnTest.failed > 0) System.exit(1);
    }

    public static void main(String[] a) throws Exception {
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Vienna"));
        if (a.length == 1) {
            Rec.terrain = Terrain.read(new FileInputStream(a[0]));
            small();
            return;
        }
        File dir = new File(a[0]), out = new File(dir, "sporen");
        String how = String.join(" ", a);
        Week w = new Week(new File(dir, "week.csv"));
        Rec.terrain = Terrain.read(new FileInputStream(a[1]));
        Sim.reset();
        Sim.UTC = (long) w.r.get(0)[0] - Sim.elapsed;
        Sim.world = w;
        Sim.motion = !how.contains("geensensor");
        Sim.quick = how.contains("snel");
        Sim.canBatch = how.contains("bundelt");
        if (out.exists()) for (File f : out.listFiles()) f.delete();
        out.mkdirs();
        Rec.store = new TrackStore(out);
        Rec.auto = true;
        s = new RecorderService();
        s.onStartCommand(new Intent("x"), 0, 1);
        long restart = Long.parseLong(a[2]), end = Long.parseLong(a[3]);
        run(restart);
        // telefoon start opnieuw: alles weg, 4 minuten later tikt de skiër op de melding
        String before = Rec.active;
        Sim.timers.clear();
        Sim.alarms.clear();
        Sim.triggers.clear();
        Sim.locks.clear();
        Sim.wake = null;
        Sim.request(null, 0);
        run(restart + 240_000);
        s = new RecorderService();
        s.onStartCommand(new Intent("x"), 0, 1);
        FirnTest.eq(before, Rec.active, "na herstart hetzelfde spoor");
        run(end);
        FirnTest.eq(Auto.WACHT, s.autoState(), "aan het eind weer in de wachtstand");
        Rec.auto = false;
        s.shutdown();
        FirnTest.ok(!Sim.awake() && !Sim.registered() && Sim.alarms.isEmpty() && Sim.triggers.isEmpty() && Sim.timers.isEmpty(), "na uitzetten staat er niets meer aan");
        FirnTest.eq(0, Sim.errors, "fouten");
        try (PrintWriter p = new PrintWriter(new File(dir, "uitkomst.txt"))) {
            for (String d : Rec.days) p.println("dag," + d);
            for (int k = 0; k < 3; k++) p.println("gps," + k + "," + gpsIn[k] / 1000 + "," + in[k] / 1000);
            p.println("wakker," + Sim.wakeups);
            for (String l : states.toString().split("\n")) p.println("stand," + l);
        }
        System.out.println(FirnTest.checks + " controles, " + FirnTest.failed + " fout");
        if (FirnTest.failed > 0) System.exit(1);
    }
}

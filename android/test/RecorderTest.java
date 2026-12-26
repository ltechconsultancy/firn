package nl.ltechconsultancy.firn;

import android.content.Intent;
import sim.Sim;

import java.io.File;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/** De echte RecorderService op een nep-Android met virtuele tijd: gewoon, gebundeld en alles wat daarbij mis kan gaan. */
public class RecorderTest {
    static RecorderService s;
    static long worst, syncedAt, bytes, awakeMs, start;
    static TrackWriter w;

    static void begin(boolean visible) throws Exception {
        Rec.active = "" + (Sim.UTC + Sim.elapsed);
        Rec.visible = visible;
        Rec.broken = Rec.battLines = 0;
        Rec.never = Rec.result = null;
        Rec.auto = Rec.navigating = false;
        File shm = new File("/dev/shm");
        Rec.store = new TrackStore((shm.canWrite() ? Files.createTempDirectory(shm.toPath(), "firn") : Files.createTempDirectory("firn")).toFile());
        s = new RecorderService();
        s.onStartCommand(new Intent("x"), 0, 1);
        Field f = RecorderService.class.getDeclaredField("writer");
        f.setAccessible(true);
        w = (TrackWriter) f.get(s);
        worst = awakeMs = 0;
        bytes = 0;
        start = syncedAt = Sim.elapsed;
    }

    static void run(long seconds) {
        for (long end = Sim.elapsed + seconds * 1000; Sim.elapsed < end; ) {
            Sim.step();
            if (Sim.awake()) awakeMs += 20;
            if (w.syncedBytes != bytes) {
                bytes = w.syncedBytes;
                syncedAt = w.lastT() - Sim.UTC;
            }
            worst = Math.max(worst, Sim.unsafe(syncedAt)); // F3
        }
    }

    static void screen(boolean on) {
        Sim.screenOn = on;
        Sim.receiver.onReceive(s, new Intent(on ? Intent.ACTION_SCREEN_ON : Intent.ACTION_SCREEN_OFF));
    }

    static void app(boolean v) {
        if (v) screen(true);
        Rec.visible = v;
        s.visible(v);
        if (!v) screen(false);
    }

    static String mode() { return s.modeJson(); }
    static boolean is(String x) { return mode().contains("\"" + x + "\""); }

    /** Stoppen, en dan alles wat altijd moet kloppen. */
    static double end(String what, double minPct, long maxGapMs) throws Exception {
        app(true);
        run(3);
        long fixes = Sim.fixes;
        s.shutdown();
        FirnTest.ok(!Sim.wake.isHeld() && !Sim.registered() && Sim.alarms.isEmpty() && Sim.triggers.isEmpty() && Sim.sensorL == null && Sim.timers.isEmpty(), what + ": na stoppen staat er niets meer aan");
        TrackStore.Stats st = Rec.store.stats(Rec.active);
        double pct = 100.0 * st.points / fixes;
        FirnTest.ok(pct >= minPct, what + ": compleet " + pct + " %");
        FirnTest.ok(st.maxGapMs <= maxGapMs, what + ": langste gat " + st.maxGapMs);
        FirnTest.ok(worst <= 10_000, what + ": F3 hooguit " + worst + " ms niet op de opslag");
        FirnTest.eq(0, Sim.errors, what + ": fouten");
        long prev = 0;
        boolean sorted = true;
        for (String l : Rec.store.read(Rec.active, 0).split("\n")) {
            long t = TrackStore.timeOf(l);
            if (t <= prev) sorted = false;
            prev = t;
        }
        FirnTest.ok(sorted, what + ": tijden lopen op");
        System.out.printf("%-34s %5.1f %% compleet, gat %4.1f s, F3 %4.1f s, processor wakker %5.1f %%, wakker geworden %d, meldingen %d%n", what, pct,
                st.maxGapMs / 1000.0, worst / 1000.0, 100.0 * awakeMs / (Sim.elapsed - start), Sim.wakeups, Sim.notifications);
        return pct;
    }

    static void hours(int h) {
        for (int i = 0; i < h * 6; i++) { // elke 10 minuten een halve minuut op de telefoon kijken
            app(false);
            run(570);
            app(true);
            run(30);
        }
    }

    static void normal() throws Exception {
        Sim.reset();
        begin(true);
        hours(2);
        FirnTest.ok(is("los") && s.modeJson().contains("\"off\":true"), "zonder bundelen: gewoon, met reden " + mode());
        end("chip kan niet bundelen", 100, 1000);
        FirnTest.ok(Rec.failed && !Rec.proven, "mislukking onthouden");
        FirnTest.ok(100.0 * awakeMs / (Sim.elapsed - start) > 99.9, "gewoon: wakelock blijft vast");
    }

    static void batched() throws Exception {
        Sim.reset();
        Sim.canBatch = true;
        Sim.switchGap = 1500;
        begin(true);
        app(false);
        run(20);
        FirnTest.ok(is("gewoon"), "eerst gewoon");
        run(100);
        FirnTest.ok(is("proef") && Sim.wake.isHeld(), "dan een proef met wakelock " + mode());
        run(120);
        FirnTest.ok(is("gebundeld") && !Sim.wake.isHeld(), "dan gebundeld zonder wakelock " + mode());
        // P8: app openen, binnen 2 s een verse plek
        app(true);
        run(2);
        FirnTest.ok(Sim.UTC + Sim.elapsed - s.lastFix().getTime() <= 2000, "P8: vers na openen");
        FirnTest.ok(is("gewoon") && Sim.wake.isHeld(), "in beeld: gewoon");
        run(30);
        hours(6);
        FirnTest.ok(s.modeJson().contains("\"proven\":true,\"off\":false"), "hele dag goed " + mode());
        end("gebundeld, hele dag", 99, 5000);
        FirnTest.ok(!Rec.failed && Rec.proven, "gelukt onthouden");
        FirnTest.ok(100.0 * awakeMs / (Sim.elapsed - start) < 40, "processor slaapt meestal");
    }

    static void broken() throws Exception {
        String[] what = {"levert te laat", "alle tijden gelijk", "valt stil in slaap", "gaten in slaap", "wisselen kost 7 s", "geen wekker", "flush werkt niet"};
        for (int k = 0; k < what.length; k++) {
            Sim.reset();
            Sim.canBatch = true;
            if (k == 0) Sim.flushEvery = 15_000;
            if (k == 1) Sim.sameTime = true;
            if (k == 2) Sim.deadAsleep = true;
            if (k == 3) Sim.lossyAsleep = true;
            if (k == 4) Sim.switchGap = 7000;
            if (k == 5) Sim.noAlarm = true;
            if (k == 6) Sim.noFlush = true;
            begin(true);
            if (k == 5) {
                app(false);
                run(200);
                FirnTest.ok(is("wekker") && Sim.errors == 1, "geen wekker: gewoon " + mode());
                Sim.errors = 0;
            }
            long f3 = 0;
            if (k == 0 || k == 1 || k == 2 || k == 6) { // k 1 en 6: de chip gooit zelf metingen weg, dat is niet te redden
                app(false);
                run(3600);
                f3 = worst;
                System.out.println(what[k] + ": F3 tijdens de fout zelf eenmalig " + f3 / 1000.0 + " s");
                FirnTest.ok(f3 <= (k == 1 || k == 6 ? 18_500 : 10_000), what[k] + ": hooguit even te laat " + f3);
                worst = 0;
            }
            hours(2);
            FirnTest.ok(s.modeJson().contains("\"off\":true"), what[k] + ": bundelen gestopt " + mode());
            end(what[k], 98.5, k == 6 ? 14_000 : 8_000);
        }
    }

    static void reception() throws Exception {
        Sim.reset();
        Sim.canBatch = true;
        begin(true);
        app(false);
        run(300);
        FirnTest.ok(is("gebundeld"), "gebundeld voor de lunch");
        Sim.noFixFrom = Sim.elapsed;
        Sim.noFixTo = Sim.elapsed + 2700_000;
        run(60);
        FirnTest.ok(is("gewoon") && is("stil") && Sim.wake.isHeld(), "geen ontvangst: terug naar gewoon");
        run(2640 + 200);
        FirnTest.ok(is("gebundeld"), "na de lunch weer gebundeld " + mode());
        // andere app vraagt elke seconde gps: Android levert dan los
        Sim.otherApp = true;
        s.visible(true);
        run(5);
        s.visible(false);
        run(120);
        FirnTest.ok(is("gewoon") && is("los") && s.modeJson().contains("\"off\":false"), "andere app: gewoon " + mode());
        Sim.otherApp = false;
        run(700);
        FirnTest.ok(is("gebundeld"), "later weer gebundeld " + mode());
        end("lunch binnen, andere app", 99, 2_800_000);
    }

    static void baro() throws Exception {
        Sim.reset();
        Sim.canBatch = Sim.baro = true;
        begin(true);
        app(false);
        for (int i = 0; i < 1200; i++) {
            run(1);
            if (!is("gebundeld") && !Sim.wake.isHeld()) {
                FirnTest.ok(false, "wakelock kwijt voordat bundelen bewezen is, na " + i + " s " + mode());
                break;
            }
        }
        run(600);
        FirnTest.ok(is("gebundeld"), "gebundeld met barometer");
        end("met barometer", 99, 2000);
        int bad = 0, none = 0;
        for (String l : Rec.store.read(Rec.active, 0).split("\n")) {
            String[] p = l.split(",", -1);
            if (p[4].isEmpty()) {
                none++;
                continue;
            }
            long at = Long.parseLong(p[0]) - Sim.UTC;
            double hPa = 800 - (at % 3_600_000) / 60_000f;
            if (Math.abs(Double.parseDouble(p[4]) - android.hardware.SensorManager.getAltitude(1013.25f, (float) hPa)) > 0.6) bad++;
        }
        FirnTest.eq(0, bad, "luchtdruk bij de goede seconde");
        FirnTest.ok(none <= 3, "luchtdruk compleet, leeg " + none);
        android.hardware.Sensor.fifo = 0;
        Sim.reset();
        Sim.canBatch = Sim.baro = true;
        begin(true);
        app(false);
        run(600);
        FirnTest.ok(is("gewoon") && is("baro"), "barometer zonder buffer: gewoon");
        end("barometer zonder buffer", 100, 1000);
        android.hardware.Sensor.fifo = 100;
    }

    static void small() throws Exception {
        Sim.reset();
        begin(true);
        app(false);
        int n = Sim.notifications;
        run(600);
        FirnTest.eq(n, Sim.notifications, "scherm uit: geen meldingen");
        screen(true);
        run(1);
        FirnTest.eq(n + 1, Sim.notifications, "scherm aan: melding meteen bij");
        FirnTest.ok(Sim.timers.size() <= 2, "alleen het vangnet en, met het scherm aan, de melding: " + Sim.timers.size());
        Sim.speed = true;
        n = Sim.notifications;
        run(60);
        FirnTest.ok(Sim.notifications - n >= 10 && Sim.notifications - n <= 21, "scherm aan: hooguit elke 3 s een andere melding, " + (Sim.notifications - n));
        FirnTest.eq(Note.REC, Rec.shown.kind, "opname in beeld");
        FirnTest.ok(!Rec.shown.big.equals("–") && Rec.shown.stats.size() == 4, "snelheid en cijfers staan erin: " + Rec.shown.big);
        Sim.noFixFrom = Sim.elapsed;
        Sim.noFixTo = Sim.elapsed + 30_000;
        run(20);
        FirnTest.eq("–", Rec.shown.big, "geen gps: geen oude snelheid");
        FirnTest.ok(Rec.shown.r2.startsWith("Geen gps sinds"), Rec.shown.r2);
        run(15);
        // navigeren gaat voor, en een afstand die stilvalt blijft niet staan
        Rec.board.nav = Nav.parse("k=nav\nt=" + Rec.now() + "\nm=250\nico=links\nlead=Links naar\nname=Gerent");
        s.note(false);
        run(2);
        FirnTest.eq("250 m", Rec.shown.big + " " + Rec.shown.unit, "navigatie gaat voor");
        run(25);
        FirnTest.eq(Note.SEEK, Rec.shown.kind, "geen nieuwe afstand: gps zoeken");
        Rec.board.nav = null;
        // privé: bij scherm uit meteen verbergen, en daarna weer stil
        Rec.secret = true;
        Rec.face = "dicht";
        n = Sim.notifications;
        screen(false);
        run(300);
        FirnTest.eq(n + 1, Sim.notifications, "privé: één keer bij scherm uit");
        Rec.secret = false;
        Rec.face = "";
        screen(true);
        run(1);
        // stoppen midden in het wisselen: daarna gebeurt er niets meer
        Sim.canBatch = true;
        app(false);
        for (int i = 0; i < 400 && !is("proef"); i++) run(1);
        s.visible(true);
        s.shutdown();
        run(60);
        FirnTest.ok(!Sim.wake.isHeld() && !Sim.registered() && Sim.alarms.isEmpty(), "stoppen tijdens wisselen");
        // stand van de schrijver is gelijk aan die van het bestand
        Sim.reset();
        begin(true);
        Sim.noFixFrom = Sim.elapsed + 20_000;
        Sim.noFixTo = Sim.elapsed + 50_000;
        run(120);
        TrackStore.Stats a = s.stats(), b = Rec.store.stats(Rec.active);
        FirnTest.ok(a.points == b.points && a.firstT == b.firstT && a.lastT == b.lastT && a.maxGapMs == b.maxGapMs && b.maxGapMs > 29_000, "cijfers zonder het bestand te lezen");
        s.shutdown();
    }

    public static void main(String[] a) throws Exception {
        normal();
        batched();
        broken();
        reception();
        baro();
        small();
        System.out.println(FirnTest.checks + " controles op de service, " + FirnTest.failed + " fout");
        if (FirnTest.failed > 0) System.exit(1);
    }
}

package nl.ltechconsultancy.firn;

import android.content.Intent;
import sim.Sim;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Volgen: het slot, en de zender in de echte RecorderService op de nep-Android met virtuele tijd. */
public class VolgTest {
    static final VolgCode.Link L = new VolgCode.Link("https://volg.example.org", "AAECAwQFBgcICQoLDA0ODw", "EBESExQVFhcYGRobHB0eHw");

    /** De andere kant: bewaart wat er binnenkomt, zoals volg/server.mjs. */
    static class Server implements Rec.Net {
        boolean up = true, gone;
        int eyes, busy, most;
        final List<String> log = new ArrayList<>();
        final List<Long> at = new ArrayList<>();
        final Map<Integer, String> track = new TreeMap<>();
        String now = "";

        @Override public String[] post(String what, String body) {
            if (!up) return null;
            FirnTest.ok(!body.contains(L.key), "de sleutel gaat nooit naar de server");
            log.add(what);
            at.add(Sim.elapsed);
            if (gone) return new String[]{"404", "{\"fout\":\"weg\"}"};
            try {
                Matcher n = Pattern.compile("\"n\":\"([^\"]+)\"").matcher(body), t = Pattern.compile("\\[(\\d+),\"([^\"]+)\"\\]").matcher(body), p = Pattern.compile("\"p\":\"([^\"]+)\"").matcher(body);
                p.find();
                if (n.find()) now = VolgCode.open(L, p.group(1), "n", n.group(1));
                while (t.find()) track.put(Integer.parseInt(t.group(1)), VolgCode.open(L, p.group(1), "t" + t.group(1), t.group(2)));
            } catch (java.security.GeneralSecurityException e) {
                throw new AssertionError(e);
            }
            return new String[]{"200", "{\"time\":1,\"until\":2,\"eyes\":" + eyes + ",\"people\":1}"};
        }

        int points() {
            int n = 0;
            for (String s : track.values()) n += (s.replaceAll("[^,]", "").length() - 1 + 1) / 5;
            return n;
        }
        /** Langste tijd tussen twee berichten vanaf 'from'. */
        long gap(long from) {
            long g = 0, last = from;
            for (long a : at) if (a >= from) { g = Math.max(g, a - last); last = a; }
            return Math.max(g, Sim.elapsed - last);
        }
        int since(long from) { int n = 0; for (long a : at) if (a >= from) n++; return n; }
    }

    static void slot() throws Exception {
        List<String> out = new ArrayList<>();
        File f = new File("test/volg-slot.txt");
        for (String l : Files.readAllLines(f.toPath(), StandardCharsets.UTF_8)) {
            if (l.startsWith("#")) continue;
            String[] p = l.split("\t");
            VolgCode.Link k = new VolgCode.Link("https://volg.example.org", p[1], p[0]);
            FirnTest.eq(p[6], VolgCode.seal(k, p[2], p[3], p[5], Base64.getUrlDecoder().decode(p[4])), "slot: zelfde blok als in de browser");
            FirnTest.eq(p[5], VolgCode.open(k, p[2], p[3], p[6]), "slot: weer open");
            for (String[] w : new String[][]{{"anders12345", p[3]}, {p[2], "t9"}}) {
                boolean no = false;
                try { VolgCode.open(k, w[0], w[1], p[6]); } catch (java.security.GeneralSecurityException e) { no = true; }
                FirnTest.ok(no, "slot: niet om te wisselen met een andere persoon of plek");
            }
            out.add(l);
        }
        FirnTest.ok(out.size() >= 2, "er zijn testgegevens");
        FirnTest.ok(!VolgCode.seal(L, "p", "n", "{}").equals(VolgCode.seal(L, "p", "n", "{}")), "elke keer een nieuwe nonce");
        VolgCode.Link r = VolgCode.read("Kijk maar: " + L + " tot zo");
        FirnTest.eq(L.toString(), r == null ? "" : r.toString(), "link uit een bericht");
        for (String bad : new String[]{"http://volg.example.org/#1." + L.id + "." + L.key, "https://a:b@volg.example.org/#1." + L.id + "." + L.key, "https://volg.example.org/#1." + L.id, "", L + "x"}) FirnTest.ok(VolgCode.read(bad) == null, "geen goede link: " + bad);
        FirnTest.eq("https://a.example/volg", VolgCode.server(" https://A.example/volg/ "), "serveradres");
    }

    static Server net;
    static RecorderService s;

    static void share(long hours) {
        Rec.net = net = new Server();
        Rec.ended = "";
        Rec.boom = false;
        Rec.volg = new Volg(L, true, "Sanne", Rec.now() + hours * 3600_000, true, true, true, true);
    }

    static void alone() throws Exception { // alleen delen, geen opname
        Volg v = Rec.volg, g = Rec.volg2;
        Rec.volg = Rec.volg2 = null;
        RecorderTest.begin(false);
        s = RecorderTest.s;
        s.shutdown();
        Rec.active = null;
        Rec.volg = v;
        Rec.volg2 = g;
        s = new RecorderService();
        s.onStartCommand(new Intent("x"), 0, 1);
        RecorderTest.s = s;
    }

    static void run(long sec) { for (long end = Sim.elapsed + sec * 1000; Sim.elapsed < end; ) Sim.step(); }

    static void clean(String what) {
        FirnTest.ok(!Sim.registered() && Sim.alarms.isEmpty() && Sim.timers.isEmpty() && !Sim.held(), what + ": er staat niets meer aan");
        FirnTest.eq(0, Sim.errors, what + ": fouten");
    }

    static void only() throws Exception {
        Sim.reset();
        Sim.speed = true;
        share(4);
        alone();
        run(5);
        FirnTest.ok(net.log.size() >= 2 && net.log.get(0).equals("make") && net.log.get(1).equals("send"), "eerst aanmelden, dan meteen de plek " + net.log);
        FirnTest.ok(net.now.contains("\"w\":\"Sanne\"") && net.now.contains("\"v\":") && net.now.contains("\"la\":47."), "de kijker kan het lezen: " + net.now);
        FirnTest.ok(Rec.active == null, "delen start geen skidag");
        FirnTest.eq("Wordt gevolgd", Rec.shown.head, "melding");
        FirnTest.eq("unshare", Rec.shown.buttons.get(0).act, "knop om te stoppen");
        long t = Sim.elapsed;
        run(600);
        int n = net.since(t);
        FirnTest.ok(n >= 9 && n <= 12, "niemand kijkt: eens per minuut, " + n + " in 10 min");
        net.eyes = 2;
        run(65);
        t = Sim.elapsed;
        run(300);
        n = net.since(t);
        FirnTest.ok(n >= 30 && n <= 60 && net.gap(t) <= 10_500, "iemand kijkt: elke 5 tot 10 s, " + n + " in 5 min, gat " + net.gap(t));
        RecorderTest.app(true);
        run(6);
        FirnTest.ok(Rec.shown.foot.get(0).equals("2 kijken nu"), "aantal kijkers in de melding: " + Rec.shown.foot);
        RecorderTest.app(false);
        // geen bereik: steeds langer wachten, en daarna alles in een paar keer
        int had = net.points();
        net.up = false;
        int tries = Rec.tries;
        run(1800);
        FirnTest.ok(Rec.tries - tries <= 20, "geen gestapelde pogingen: " + (Rec.tries - tries) + " in een half uur");
        net.up = true;
        t = Sim.elapsed;
        run(150);
        FirnTest.ok(net.points() - had > 300, "daarna het hele stuk: " + (net.points() - had) + " punten erbij");
        FirnTest.ok(net.since(t) <= 25, "in weinig berichten: " + net.since(t));
        // bewaren en weer lezen
        Volg v = Volg.load(Rec.volg.save());
        FirnTest.eq(Rec.volg.save(), v == null ? "" : v.save(), "na herstart van het proces dezelfde stand");
        // de tijd is om
        run(4 * 3600);
        FirnTest.eq("tijd", Rec.ended, "vanzelf gestopt");
        FirnTest.ok(!Sim.registered(), "gps uit na afloop");
        s.shutdown();
        clean("alleen delen");
    }

    static void groups() throws Exception { // voor de groep: zelfde zender, vast id en geheim, en de tijd erbij
        Sim.reset();
        share(4);
        Rec.volg = null;
        Rec.volg2 = Volg.group(new VolgCode.Link("https://firn.example.org/groep", L.id, L.key), "persoon0009", "g".repeat(32), "Tom", Rec.now() + 3600_000, false, true, false);
        Volg v = Volg.load(Rec.volg2.save());
        FirnTest.ok(v != null && v.group && v.link.server.equals("https://firn.example.org/groep"), "groep blijft groep na bewaren");
        alone();
        Rec.volg = null;
        run(5);
        FirnTest.ok(net.log.get(0).equals("start") && net.log.contains("send"), "groep begint met start: " + net.log);
        FirnTest.ok(!net.now.contains("\"v\":") && net.now.contains("Tom"), "snelheid staat uit: " + net.now);
        run(3700);
        FirnTest.eq("tijd", Rec.ended, "groep: vanzelf gestopt");
        s.shutdown();
        clean("groep");
    }

    static void gone() throws Exception {
        Sim.reset();
        share(4);
        alone();
        run(30);
        net.gone = true;
        run(70);
        FirnTest.eq("weg", Rec.ended, "maker gestopt: dan stopt het hier ook");
        run(300);
        int n = net.log.size();
        run(300);
        FirnTest.eq(n, net.log.size(), "daarna geen verkeer meer");
        s.shutdown();
        clean("gestopt door een ander");
    }

    static String record(int kind) throws Exception { // 0 = niet delen, 1 = delen met kijkers, 2 = geen bereik, 3 = delen gaat stuk
        Sim.reset();
        Sim.canBatch = true;
        Sim.speed = true;
        Rec.volg = null;
        Rec.boom = false;
        if (kind > 0) share(8);
        if (kind == 1) net.eyes = 1;
        if (kind == 1) Rec.volg2 = Volg.group(L, "persoon0009", "g".repeat(32), "Sanne", Rec.now() + 8 * 3600_000, true, true, true); // allebei tegelijk
        if (kind == 2) net.up = false;
        RecorderTest.begin(true);
        s = RecorderTest.s;
        if (kind == 3) Rec.boom = true;
        RecorderTest.app(false);
        RecorderTest.run(3600);
        if (kind == 0 || kind == 1) FirnTest.ok(s.modeJson().contains("gebundeld"), "bundelen gaat door: " + s.modeJson());
        if (kind == 1) {
            long t = Sim.elapsed - 600_000;
            FirnTest.ok(net.gap(t) <= 15_000, "gebundeld en iemand kijkt: hooguit " + net.gap(t) + " ms ertussen");
            FirnTest.ok(net.now.contains("\"d\":{\"r\":"), "cijfers van de dag: " + net.now);
        }
        if (kind == 3) Sim.errors = 0; // één regel in het logboek, en verder niets
        double awake = 100.0 * RecorderTest.awakeMs / (Sim.elapsed - RecorderTest.start);
        RecorderTest.end("opname, delen " + new String[]{"uit", "aan", "zonder bereik", "stuk"}[kind], 99, 5000);
        System.out.printf("   processor wakker %.0f %%%n", awake);
        String id = Rec.active;
        Rec.boom = false;
        Rec.volg = null;
        Rec.volg2 = null;
        return Rec.store.read(id, 0).replaceAll("(?m)^#.*$", "");
    }

    static void same() throws Exception {
        String[] r = new String[4];
        for (int i = 0; i < 4; i++) r[i] = record(i);
        for (int i = 1; i < 4; i++) FirnTest.eq(r[0].split("\n").length, r[i].split("\n").length, "evenveel punten, " + i);
        String[] a = r[0].split("\n"), b = r[1].split("\n");
        FirnTest.eq(a[1000], b[1000], "zelfde punt");
        FirnTest.ok(Arrays.equals(a, b), "de opname is precies gelijk met en zonder delen");
        FirnTest.eq(r[0], r[3], "ook als delen stukgaat");
    }

    /** Een kapotte of oude stand mag de opname nooit tegenhouden. */
    static void bad() {
        for (String x : new String[]{"", "firn-volg 1", "firn-volg 1\n1\n2", "iets\nanders"}) FirnTest.ok(Volg.load(x) == null, "kapot bestand: " + x.length());
    }

    public static void main(String[] args) throws Exception {
        slot();
        bad();
        only();
        gone();
        groups();
        same();
        System.out.println("VolgTest: " + FirnTest.checks + " controles, " + FirnTest.failed + " fout");
        if (FirnTest.failed > 0) System.exit(1);
    }
}

package nl.ltechconsultancy.firn;

import java.io.FileInputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

/** Wat staat er in de melding, per stand. En vooral: nooit een oud getal alsof het nieuw is. */
public class NoteTest {
    static final long NOW = 1798278120000L; // 26-12-2026, 10:42 in Oostenrijk
    static final long MIN = 60_000, H = 60 * MIN;

    static Nav nav(String... kv) { return Nav.parse("t=" + (NOW - 500) + "\nsay=1\n" + String.join("\n", kv)); }

    static Area area(long t, String from, String to) {
        return Area.parse("mayrhofen\tMayrhofen\t47\t54\t61\t70\t" + t + '\t' + (NOW - 4 * MIN) + "\tLiftRadar\t\t" + from + '\t' + to + "\t\t\t\t52\t" + (NOW - H) + "\t145\t-6\t" + (NOW - 15 * MIN)).get("mayrhofen");
    }

    static String buttons(Note n) {
        StringBuilder b = new StringBuilder();
        for (Note.Button x : n.buttons) b.append(x.text).append('|');
        return b.toString();
    }

    static String stats(Note n) {
        StringBuilder b = new StringBuilder();
        for (String[] x : n.stats) b.append(x[0]).append(' ').append(x[1]).append('|');
        return b.toString();
    }

    public static void main(String[] a) throws Exception {
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Amsterdam"));
        Area open = area(NOW - 18 * MIN, "08:30", "16:30");

        // ---- navigatie
        Note n = Note.nav(nav("k=nav", "ico=links", "m=172", "lead=Links naar", "c=rood", "num=66", "name=Rastkogel Panoramaabfahrt", "then.c=lift:chair_lift", "then.name=8er Horbergjoch", "then.st=open", "left=4140", "dist=12100", "done=0.38"), open, false, NOW);
        FirnTest.eq("170 m", n.big + " " + n.unit, "afstand");
        FirnTest.eq("11:51 aankomst", n.r1 + " " + n.r2, "aankomst");
        FirnTest.eq("[Nog 1 u 09, 12,1 km, 47/54 liften open]", n.foot.toString(), "onderste regel");
        FirnTest.eq("Daarna lift:chair_lift  8er Horbergjoch, open", n.then.toString(), "daarna");
        FirnTest.eq("Links, aankomst 11:51", n.s2, "ingeklapt");
        FirnTest.eq("170 m. Links naar", n.title, "gewone titel");
        FirnTest.eq("Stem uit|Stop|", buttons(n), "knoppen");
        FirnTest.eq("Stem uit|Nog een tik|", buttons(Note.nav(nav("k=nav", "m=100", "name=X"), open, true, NOW)), "stoppen met twee tikken");
        n = Note.nav(nav("k=nav", "m=100", "name=X", "warn=Krap: lift dicht om 16:00"), open, false, NOW);
        FirnTest.eq("Dicht om 16:00", n.s2, "waarschuwing ook ingeklapt");
        n = Note.nav(nav("k=lift", "ico=gondola", "min=4", "lead=Na de lift rechts naar", "name=Gerent"), open, false, NOW);
        FirnTest.eq("4 min", n.big + " " + n.unit, "in de lift: minuten");
        FirnTest.eq("Na de lift rechts naar", n.lead, "in de lift staat voluit waarheen");
        n = Note.nav(nav("k=nav", "t=" + (NOW - 16_000), "m=170", "lead=Links naar", "name=X"), open, false, NOW);
        FirnTest.eq(Note.SEEK, n.kind, "afstand van 16 s oud: niet meer tonen");
        FirnTest.ok(!n.plain().contains("170") && !n.title.contains("170") && !n.chip.contains("170") && !n.sBig.contains("170"), "de oude afstand staat nergens meer");
        FirnTest.eq(Note.LIFT, Note.nav(nav("k=lift", "t=" + (NOW - 40_000), "min=3", "name=X"), open, false, NOW).kind, "in de lift mag het een minuut stil zijn");
        n = Note.nav(nav("k=way", "m=3240", "deg=203", "name=Horbergbahn", "left=1320"), open, false, NOW);
        FirnTest.eq("3,2 km", n.big + " " + n.unit, "aanloop");
        FirnTest.eq(205.0, n.turn, "pijl op 5 graden");
        n = Note.nav(nav("k=way", "t=" + (NOW - 8 * MIN), "m=3240", "deg=203", "name=Horbergbahn"), open, false, NOW);
        FirnTest.ok(n.big.equals("Begin") && n.turn != n.turn, "aanloop zonder verse plek: geen afstand en geen pijl");
        // bus of trein in de aanloop en aan het eind: staat erbij tot hij weg is
        n = Note.nav(nav("k=way", "m=3240", "deg=203", "name=Hochzillertal I", "bus=Bus 4 om 08:55, aan 09:00", "bus.t=" + (NOW + 9 * MIN)), open, false, NOW);
        FirnTest.eq("Bus 4 om 08:55, aan 09:00", n.foot.get(0), "bus in de aanloop");
        FirnTest.eq("Bus 4 om 08:55, aan 09:00", n.s2, "ook ingeklapt");
        FirnTest.eq("Naar het begin", Note.nav(nav("k=way", "m=3240", "name=X", "bus=Bus 4 om 08:55", "bus.t=" + (NOW - 2 * MIN)), open, false, NOW).s2, "bus al weg: niet meer noemen");
        FirnTest.eq("Bus 4 om 16:20, aan 16:25", Note.nav(nav("k=end", "name=Kaltenbach", "bus=Bus 4 om 16:20, aan 16:25", "bus.t=" + (NOW + 5 * MIN)), open, false, NOW).s2, "bus naar huis");
        n = Note.nav(nav("k=off", "m=120", "name=Ga terug naar de piste"), open, false, NOW);
        FirnTest.eq("Van de route af", n.lead, "van de route af");
        FirnTest.eq("Je bent er", Note.nav(nav("k=end", "name=Finkenberg"), open, false, NOW).big, "er");

        // ---- skigebied: eerlijk over hoe oud het is
        n = Note.waiting(open, 0, true, "", NOW);
        FirnTest.eq("47/54 liften open|61/70 pisten open|+52 cm in 24 uur|−6° op de berg|", stats(n), "wacht");
        FirnTest.eq("[Open tot 16:30, Nagekeken 10:38, stand 10:24]", n.foot.toString(), "nagekeken en stand");
        FirnTest.eq("47/54 open", n.sBig + " " + n.sUnit, "ingeklapt de liften");
        FirnTest.eq("Verversen|Open Firn|", buttons(n), "knoppen wacht");
        n = Note.waiting(area(NOW - 24 * H, "08:30", "16:30"), 0, true, "", NOW);
        FirnTest.ok(!stats(n).contains("liften") && n.bar < 0 && n.lead2.equals("Geen liftstatus van vandaag"), "stand van gisteren: geen aantallen, " + stats(n) + n.lead2);
        FirnTest.ok(!n.plain().contains("47") && !n.sBig.contains("47"), "ook nergens anders");
        n = Note.waiting(area(NOW - 7 * H, "08:30", "10:00"), NOW + 10 * H, true, "", NOW);
        FirnTest.eq("Liften dicht. Morgen open om 08:30", n.lead2, "dicht");
        FirnTest.eq("Dicht", n.sBig, "dicht, ingeklapt");
        FirnTest.eq("Even kijken...", Note.waiting(open, 0, true, "Even kijken...", NOW).foot.get(1), "tijdens verversen");
        n = Note.waiting(null, 0, true, "", NOW);
        FirnTest.eq("Wacht op de lift", n.big, "nog nooit iets gehoord");
        FirnTest.ok(n.stats.isEmpty() && n.foot.get(0).equals("Nog geen liftstatus"), "en dat staat er ook");
        FirnTest.eq("Gps staat uit. Zet locatie aan.", Note.waiting(open, 0, false, "", NOW).warn, "gps uit");
        FirnTest.eq("", Note.brief(area(NOW - 7 * H, "00:10", "23:50"), true, NOW), "ouder dan 6 uur: niet klein onderaan");

        // ---- opname en pauze
        Terrain ter = Terrain.read(new FileInputStream(a[0]));
        Names names = Names.read(new FileInputStream(a[1]));
        Day d = NoteDemo.day(NOW);
        d.state = Day.PISTE;
        d.on = new Names.Name(false, "mayrhofen", "blauw", "65", "Piste 65");
        d.speed = 15.6;
        d.at = NOW - 1000;
        n = Note.rec(d, open, NOW - 176 * MIN, true, true, false, NOW);
        FirnTest.eq("56 km/u", n.big + " " + n.unit, "snelheid");
        FirnTest.eq("Piste 65, Mayrhofen", n.r1 + ", " + n.r2, "waar");
        FirnTest.eq("12 afdalingen|4.512 m gedaald|22,6 km afstand|72 top km/u|", stats(n), "cijfers");
        FirnTest.eq("[Duur 2:56, Mayrhofen 47/54 open]", n.foot.toString(), "duur en liften");
        FirnTest.eq("Pauze|Stoppen|", buttons(n), "knoppen opname");
        FirnTest.eq("Open Firn|Nog een tik|", buttons(Note.rec(d, open, NOW - H, true, false, true, NOW)), "geen pauze mogelijk, en één keer op Stoppen getikt");
        d.at = NOW - 9000;
        n = Note.rec(d, open, NOW - H, true, true, false, NOW);
        FirnTest.ok(n.big.equals("–") && n.r2.equals("Geen gps sinds 10:41") && !n.title.contains("56"), "9 s geen meting: geen snelheid");
        FirnTest.eq("Liften dicht om 11:00", Note.rec(d, area(NOW - H, "08:30", "11:00"), NOW - H, true, true, false, NOW).warn, "half uur voor sluiten");
        n = Note.rec(null, open, NOW - H, true, true, false, NOW);
        FirnTest.ok(n.stats.isEmpty() && !n.text.contains("0"), "cijfers nog niet gelezen: geen nullen");
        n = Note.pause(d, open, NOW - H, NOW - 25 * MIN, true, false, "", NOW);
        FirnTest.eq("Verder|Ververs|Stoppen|", buttons(n), "knoppen pauze");
        FirnTest.eq("Mayrhofen sinds 10:17", n.r1 + " " + n.r2, "pauze");

        // ---- privé
        Note hid = Note.hidden(n);
        FirnTest.ok(hid.buttons.isEmpty() && hid.stats.isEmpty() && !(hid.title + hid.text).contains("Mayrhofen"), "privé zegt niets over waar je bent");

        // ---- wat gaat voor
        Board b = new Board();
        Map<String, Area> two = new HashMap<>();
        two.put("mayrhofen", open);
        b.areas = two;
        b.place = "mayrhofen";
        Board.Now w = new Board.Now();
        FirnTest.eq(Note.WAIT, b.note(w, null, false, NOW).kind, "niets aan de hand: wacht");
        FirnTest.eq(Note.WAY, b.note(w, "Horbergbahn", false, NOW).kind, "aanloop voordat de pagina iets zegt");
        w.startedAt = NOW - H;
        w.day = d;
        FirnTest.eq(Note.REC, b.note(w, null, false, NOW).kind, "opname");
        w.pause = true;
        FirnTest.eq(Note.PAUSE, b.note(w, null, false, NOW).kind, "pauze");
        b.nav = nav("k=nav", "m=100", "name=X");
        FirnTest.eq(Note.NAV, b.note(w, null, false, NOW).kind, "navigatie gaat voor");
        FirnTest.ok(!b.tap("stop", NOW), "eerste tik");
        FirnTest.ok(!b.tap("stop", NOW + 7000), "tweede tik te laat");
        FirnTest.ok(!b.tap("navstop", NOW + 8000), "andere knop telt niet");
        FirnTest.ok(b.tap("navstop", NOW + 9000), "tweede tik op tijd");
        FirnTest.ok(!b.tap("navstop", NOW + 9500), "daarna begint het opnieuw");

        // ---- kaartstrook: jij links, de afslag rechts van je
        int id = -1;
        for (int i = 0; i < ter.length.size(); i++) if (names.get(i) != null && names.get(i).name.equals("Rastkogel Panoramaabfahrt") && (id < 0 || ter.length.get(i) > ter.length.get(id))) id = i;
        List<String> pts = new ArrayList<>();
        for (double[] p : ter.points(id)) pts.add(Math.round(Terrain.lat(p[1]) * 1e5) + "," + Math.round(Terrain.lon(p[0]) * 1e5));
        Strip.Line line = new Strip.Line(String.join(";", pts));
        Strip s = Strip.route(line, Double.NaN, Double.NaN, 300, 400, "rood", "66");
        double[] turn = s.at(s.turn[0], s.turn[1]);
        FirnTest.ok(turn[0] > 200 && turn[0] < s.span * 0.78 && Math.abs(turn[1]) < 80, "afslag in beeld, rechts van je: " + turn[0] + ", " + turn[1]);
        FirnTest.eq(null, Strip.route(null, 0, 0, 0, 0, "", ""), "geen route, geen strook");
        FirnTest.eq(null, Strip.trail(new ArrayList<>()), "geen spoor, geen strook");

        // ---- hoe vaak
        NoteClock c = new NoteClock();
        FirnTest.ok(!c.ask("a", true, false, 0) && c.ask("a", true, true, 0), "scherm uit: alleen als het moet");
        c.screen = true;
        FirnTest.ok(!c.ask("a", true, true, 5000), "zelfde inhoud: nooit");
        FirnTest.ok(!c.ask("b", true, false, 900) && c.ask("b", true, false, 1000), "navigatie: hooguit elke seconde");
        FirnTest.ok(!c.ask("c", false, false, 3900) && c.ask("c", false, false, 4000), "opname: hooguit elke 3 seconden");

        // ---- alle voorbeelden: tekst zonder rommel
        for (Map.Entry<String, Note> e : NoteDemo.all(ter, names, NOW).entrySet()) {
            Note x = e.getValue();
            String all = x.plain() + "|" + x.title + "|" + x.s1 + "|" + x.s2 + "|" + x.r1 + "|" + x.r2 + "|" + x.foot;
            FirnTest.ok(!all.contains("NaN") && !all.contains("—") && !x.title.isEmpty() && x.chip.length() <= 7 && x.buttons.size() >= 2, e.getKey() + ": " + all);
        }
        System.out.println(FirnTest.checks + " controles op de melding, " + FirnTest.failed + " fout");
        if (FirnTest.failed > 0) System.exit(1);
    }
}

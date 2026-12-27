package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;

/**
 * Wat staat er in de melding? Alle keuzes en teksten per stand, zonder Android: NoteView tekent het. Pure Java, getest op de JVM.
 * Regel: nooit een oud getal alsof het nieuw is. Is iets niet (meer) bekend, dan staat dat er.
 */
final class Note {
    static final int NAV = 1, LIFT = 2, OFF = 3, SEEK = 4, WAY = 5, END = 6, REC = 10, PAUSE = 11, WAIT = 12, HIDDEN = 13;
    /** Zo oud mag een meting zijn voordat 'nu' niet meer klopt. */
    static final long QUIET = 15_000, QUIET_LIFT = 60_000, QUIET_WAY = 60_000, LOST_WAY = 7 * 60_000, REC_QUIET = 8_000;

    static final class Row {
        final String label, color, num, name;

        Row(String label, String color, String num, String name) {
            this.label = label;
            this.color = color;
            this.num = num;
            this.name = name;
        }

        @Override public String toString() { return label + ' ' + color + ' ' + num + ' ' + name; }
    }

    static final class Button {
        final String act, text;

        Button(String act, String text) {
            this.act = act;
            this.text = text;
        }
    }

    int kind;
    String head = "";              // naast de naam van de app: "Navigatie", "Opname loopt"
    String icon = "";              // de tegel (zie NoteView.icon), leeg = geen tegel
    double turn = Double.NaN;      // graden, voor de pijl naar het begin
    String big = "", unit = "";    // het grote getal, of een kop
    String r1 = "", r2 = "", rColor = "", rNum = ""; // rechts naast het grote getal
    String color = "", num = "", name = "";          // bordje en naam
    String lead = "", lead2 = "";  // gewone regels
    Row then;                      // "Daarna"
    String warn = "";
    double bar = -1;               // 0..1, deel van de route of van de liften
    String barSays = "";
    final List<String> foot = new ArrayList<>();     // hooguit drie, links, midden, rechts
    final List<String[]> stats = new ArrayList<>();  // getal met eenheid, omschrijving
    List<float[]> profile = new ArrayList<>();
    Strip strip;                   // kaartstrook, alleen in de stijl Kaart
    final List<Button> buttons = new ArrayList<>();
    String sBig = "", sUnit = "", s1 = "", s2 = "";  // ingeklapt
    List<Nav.Seg> route = new ArrayList<>();         // Live Update
    String chip = "";              // hooguit 7 tekens, naast het icoon in de statusbalk
    String title = "", text = "";  // dezelfde boodschap als gewone zin: Android-sjabloon, horloge en TalkBack
    long when;                     // aankomst
    boolean example;               // Toestelcheck, Voorbeeld tonen
    String count = "";             // "3 van 12"

    boolean nav() { return kind <= END; }

    /** Alles wat te zien is. Verandert dit niet, dan hoeft er niets bijgewerkt. */
    String key() {
        StringBuilder b = new StringBuilder();
        for (Object o : new Object[]{kind, head, icon, turn, big, unit, r1, r2, rColor, rNum, color, num, name, lead, lead2, then, warn, Math.round(bar * 100), foot, profile.size() / 3, strip == null ? "" : strip.key(),
                sBig, sUnit, s1, s2, title, text}) b.append(o).append('|');
        for (String[] s : stats) b.append(s[0]).append('|');
        for (Button x : buttons) b.append(x.text).append('|');
        return b.toString();
    }

    /** Alles wat in de uitgeklapte melding staat, als gewone tekst. */
    String plain() {
        StringBuilder s = new StringBuilder(text);
        List<String> l = new ArrayList<>();
        l.add(warn);
        if (then != null) l.add(then.label + ' ' + full(then.num, then.name));
        if (!nav() || kind == SEEK) l.add(lead);
        l.add(lead2);
        for (String[] x : stats) l.add(x[0] + ' ' + x[1]);
        l.addAll(foot);
        for (String x : l) if (!x.isEmpty()) s.append(s.length() == 0 ? "" : ". ").append(x);
        return s.toString();
    }

    // ------------------------------------------------------------------ getallen en tijden

    private static final Locale NL = new Locale("nl", "NL");

    static String num(double v, int d) {
        return String.format(NL, "%,." + d + "f", v == 0 ? 0.0 : v).replace('-', '−');
    }

    /** Afstand zoals de navigatie hem toont: {getal, eenheid}. */
    static String[] far(double m) {
        if (m >= 995) return new String[]{num(m / 1000, m < 20_000 ? 1 : 0), "km"};
        double r = m >= 300 ? 50 : 10;
        return new String[]{num(Math.round(m / r) * r, 0), "m"};
    }

    static String dur(double s) {
        long m = Math.max(0, Math.round(s / 60));
        return m < 60 ? m + " min" : m / 60 + " u " + String.format(Locale.ROOT, "%02d", m % 60);
    }

    static String clock(long t) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(t);
        return String.format(Locale.ROOT, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
    }

    private static final String[] DAYS = {"zo", "ma", "di", "wo", "do", "vr", "za"};

    /** "09:41", "gisteren 13:40" of "za 13:40". */
    static String when(long t, long now) {
        Calendar a = Calendar.getInstance(), b = Calendar.getInstance();
        a.setTimeInMillis(t);
        b.setTimeInMillis(now);
        int d = 0;
        while (d < 8 && (a.get(Calendar.DAY_OF_YEAR) != b.get(Calendar.DAY_OF_YEAR) || a.get(Calendar.YEAR) != b.get(Calendar.YEAR))) {
            b.add(Calendar.DAY_OF_MONTH, -1);
            d++;
        }
        return d == 0 ? clock(t) : d == 1 ? "gisteren " + clock(t) : d < 7 ? DAYS[a.get(Calendar.DAY_OF_WEEK) - 1] + ' ' + clock(t) : "meer dan een week geleden";
    }

    /** "66 Rastkogel", maar niet "12 Piste 12". */
    static String full(String num, String name) { return num.isEmpty() || name.equals("Piste " + num) ? name : num + ' ' + name; }

    private static String join(String sep, String... p) {
        StringBuilder b = new StringBuilder();
        for (String s : p) if (s != null && !s.isEmpty()) b.append(b.length() == 0 ? "" : sep).append(s);
        return b.toString();
    }

    // ------------------------------------------------------------------ het skigebied

    /** Klein, onder navigatie en opname. Alleen als het nu geldt. */
    static String brief(Area a, boolean named, long now) {
        if (a == null || a.state(now) != Area.NU || a.liftsAll == 0) return "";
        return (named ? a.name + ' ' : "") + a.lifts + '/' + a.liftsAll + (named ? " open" : " liften open");
    }

    /** Het laatste half uur voor sluiting. */
    private static String closing(Area a, long now) {
        long c = a == null ? 0 : a.closes(now);
        return c > now && c - now <= 30 * 60_000 ? "Liften dicht om " + clock(c) : "";
    }

    /** Groot, in een pauze en bij wachten. */
    private void area(Area a, long now, String busy) {
        if (a == null || a.state(now) == Area.LEEG) {
            foot.add(busy.isEmpty() ? "Nog geen liftstatus" : busy);
            return;
        }
        int s = a.state(now);
        long c = a.closes(now), o = a.opens(now);
        if (s == Area.NU) {
            stats.add(new String[]{a.lifts + "/" + a.liftsAll, "liften open"});
            if (a.runs >= 0 && a.runsAll > 0) stats.add(new String[]{a.runs + "/" + a.runsAll, "pisten open"});
            bar = a.lifts / (double) Math.max(1, a.liftsAll);
            barSays = a.lifts + " van " + a.liftsAll + " liften open";
        }
        if (a.freshSnow(now)) stats.add(new String[]{(a.fresh > 0 ? "+" : "") + num(a.fresh, 0) + " cm", "in 24 uur"});
        if (a.freshTemp(now)) stats.add(new String[]{num(a.temp, 0) + "°", "op de berg"});
        String open = o > now ? (Area.sameDay(o, now) ? "Open om " : "Morgen open om ") + clock(o) : "";
        String hours = s == Area.NU ? c > now ? "Open tot " + clock(c) : "" : s == Area.DICHT ? join(". ", "Liften dicht", open) : s == Area.VROEG ? open.isEmpty() ? "Liften nog dicht" : open : "Geen liftstatus van vandaag";
        if (s == Area.NU) {
            if (!hours.isEmpty()) foot.add(hours);
        } else {
            lead2 = hours;
            sBig = s == Area.DICHT || s == Area.VROEG ? "Dicht" : "";
            s2 = open;
            if (stats.size() == 1) foot.add(stats.remove(0)[0] + " op de berg"); // één los getal staat er verdwaald bij
        }
        long stand = a.stand > 0 ? a.stand : a.t;
        foot.add(busy.isEmpty() ? s == Area.NU || s == Area.VROEG ? "Nagekeken " + when(a.at, now) + ", stand " + when(stand, now) : "Nagekeken " + when(a.at, now) : busy);
    }

    // ------------------------------------------------------------------ navigatie

    private static String low(String s) { return s.isEmpty() ? "" : s.substring(0, 1).toLowerCase(NL) + s.substring(1); }

    static Note nav(Nav n, Area a, boolean armed, long now) {
        Note o = new Note();
        String k = n.get("k");
        long t = n.time("t"), age = now - t;
        boolean lift = k.equals("lift");
        String[] d;
        o.head = "Navigatie";
        o.color = n.get("c");
        o.num = n.get("num");
        o.name = n.get("name");
        o.warn = n.get("warn");
        o.route = n.route;
        String lead = n.get("lead"), brief = brief(a, false, now);
        double left = n.num("left"), dist = n.num("dist");
        String bus = n.time("bus.t") > 0 && now > n.time("bus.t") + 60_000 ? "" : n.get("bus"); // de volgende bus of trein, tot hij weg is
        if (k.equals("way")) {
            o.kind = WAY;
            double m = n.num("m");
            boolean known = m == m && t > 0 && age < LOST_WAY;
            d = known ? far(m) : new String[]{"Begin", ""};
            o.icon = "vlag";
            o.turn = known && n.num("deg") == n.num("deg") ? Math.round(n.num("deg") / 5) * 5 : Double.NaN;
            o.lead = known ? "Naar het begin, hemelsbreed" : "Navigatie staat klaar bij het begin";
            if (known && age > QUIET_WAY) o.foot.add("Plek van " + clock(t));
            if (!bus.isEmpty()) o.foot.add(bus);
            if (left > 0) o.foot.add("Daarna " + dur(left));
            o.text = o.name + (bus.isEmpty() ? ". Bij de lift start de aanwijzing vanzelf" : ". " + bus);
            o.s2 = !bus.isEmpty() ? bus : known ? "Naar het begin" : "Navigatie staat klaar";
        } else if (k.equals("end")) {
            o.kind = END;
            d = new String[]{"Je bent er", ""};
            o.icon = "vlag";
            o.bar = 1;
            if (!bus.isEmpty()) o.foot.add(bus);
            o.text = bus.isEmpty() ? o.name : o.name + ". " + bus;
            o.s2 = bus.isEmpty() ? "Je bent er" : bus;
        } else if (t <= 0 || age > (lift ? QUIET_LIFT : QUIET)) {
            o.kind = SEEK;
            d = new String[]{"Gps zoeken", ""};
            o.icon = "gps";
            o.lead = lead.isEmpty() ? "Eerst naar" : "Straks " + low(lead);
            o.foot.add(t > 0 ? "Laatste plek van " + clock(t) : "Ga naar buiten, met vrij zicht");
            o.text = full(o.num, o.name);
            o.s2 = t > 0 ? "Gps zoekt sinds " + clock(t) : "Gps zoekt";
        } else if (k.equals("off")) {
            o.kind = OFF;
            d = far(n.num("m"));
            o.icon = "let op";
            o.lead = "Van de route af";
            o.color = o.num = "";
            o.text = o.name;
            o.s2 = "Van de route af";
        } else {
            o.kind = lift ? LIFT : NAV;
            d = lift ? new String[]{num(Math.max(1, n.num("min")), 0), "min"} : far(n.num("m"));
            o.icon = n.get("ico");
            o.bar = n.num("done") == n.num("done") ? n.num("done") : -1;
            o.barSays = Math.round(o.bar * 100) + " procent van de route";
            String then = n.get("then.name");
            // de tegel zegt links of rechts; in de lift staat daar de lift, dus dan voluit
            if (lift || !o.icon.equals("links") && !o.icon.equals("rechts")) o.lead = lead;
            else if (!then.isEmpty()) o.then = new Row("Daarna", n.get("then.c"), n.get("then.num"), join(", ", then, n.get("then.st")));
            o.when = left == left ? now + (long) (left * 1000) : 0;
            if (o.when > 0) {
                o.r1 = clock(o.when);
                o.r2 = "aankomst";
                o.foot.add("Nog " + dur(Math.max(60, left)));
            }
            if (dist == dist) o.foot.add(join(" ", far(dist)));
            o.text = full(o.num, o.name);
            o.s2 = join(", ", lift ? "In de lift" : o.icon.equals("links") ? "Links" : o.icon.equals("rechts") ? "Rechts" : lead, o.when > 0 ? "aankomst " + o.r1 : "");
        }
        if (!brief.isEmpty() && o.foot.size() < 3) o.foot.add(brief);
        o.big = d[0];
        o.unit = d[1];
        o.sBig = o.kind == SEEK ? "Gps" : o.kind == END ? "Klaar" : o.big;
        o.sUnit = o.unit;
        o.s1 = o.name;
        if (!o.warn.isEmpty()) o.s2 = o.warn.replace("Krap: lift dicht om", "Dicht om");
        o.chip = o.kind == SEEK ? "Gps" : o.kind == OFF ? "Van af" : o.kind == END ? "Er" : (d[0] + ' ' + d[1]).trim();
        if (o.chip.length() > 7) o.chip = o.chip.replace(" ", "");
        o.title = o.kind == SEEK || o.kind == END ? d[0] : join(". ", (d[0] + ' ' + d[1]).trim(), o.kind == NAV || o.kind == LIFT ? lead : o.lead);
        String say = n.get("say");
        if (o.kind == END) o.buttons.add(new Button("open", "Open Firn"));
        else if (say.equals("1")) o.buttons.add(new Button("say", "Stem uit"));
        else if (say.equals("0")) o.buttons.add(new Button("say", "Stem aan"));
        else o.buttons.add(new Button("open", "Open Firn"));
        o.buttons.add(armed ? new Button("navstop", "Nog een tik") : new Button("navstop", o.kind == END ? "Klaar" : "Stop"));
        return o;
    }

    // ------------------------------------------------------------------ opname

    private void stop(boolean armed) {
        buttons.add(armed ? new Button("stop", "Nog een tik") : new Button("stop", "Stoppen"));
    }

    private static String runs(Day d) { return d.runs() + (d.runs() == 1 ? " afdaling" : " afdalingen"); }

    /** d == null: de cijfers van vandaag worden nog uit het spoor gelezen, dat duurt even na een herstart. */
    static Note rec(Day d, Area a, long startedAt, boolean gpsOn, boolean canPause, boolean armed, long now) {
        boolean blank = d == null;
        if (blank) d = new Day(null, null);
        Note o = new Note();
        o.kind = REC;
        boolean live = gpsOn && d.at > 0 && now - d.at < REC_QUIET;
        double v = d.speed;
        long m = Math.max(0, now - startedAt) / 60_000;
        String dur = m / 60 + ":" + String.format(Locale.ROOT, "%02d", m % 60);
        o.head = "Opname loopt " + dur;
        o.big = live && v == v ? num(v < 0.6 ? 0 : v * 3.6, 0) : "–";
        o.unit = "km/u";
        Names.Name on = d.on;
        if (!gpsOn) o.warn = "Gps staat uit. Zet locatie aan.";
        else if (d.at == 0) o.r2 = now - startedAt > 60_000 ? "Gps zoekt. Ga naar buiten." : "Gps zoekt";
        else if (!live) o.r2 = "Geen gps sinds " + clock(d.at);
        else if (d.state == Day.LIFT) o.r2 = "In de lift sinds " + clock(d.since);
        else if (d.state == Day.PISTE) o.r2 = on == null ? "Naast de piste" : a != null && a.key.equals(on.area) ? a.name : "Op de piste";
        else o.r2 = "Staat stil";
        if (on == null && d.state == Day.STIL) on = d.last;
        if (on != null) {
            o.rColor = on.lift ? "lift:" + on.kind : on.kind;
            o.rNum = on.num;
            o.r1 = on.name;
        }
        if (!blank) o.stats.add(new String[]{"" + d.runs(), d.runs() == 1 ? "afdaling" : "afdalingen"});
        if (!blank) o.stats.add(new String[]{num(d.drop(), 0) + " m", "gedaald"});
        if (!blank) o.stats.add(new String[]{num(d.dist() / 1000, 1) + " km", "afstand"});
        if (!blank) o.stats.add(new String[]{num(d.top() * 3.6, 0), "top km/u"});
        o.profile = d.profile;
        if (o.warn.isEmpty()) o.warn = closing(a, now);
        String brief = brief(a, true, now);
        o.foot.add("Duur " + dur);
        if (!brief.isEmpty()) o.foot.add(brief);
        o.title = live && v == v ? o.big + " km/u" + (on == null ? "" : ". " + full(on.num, on.name)) : join(". ", "Opname loopt", o.r2);
        o.text = blank ? "" : runs(d) + ", " + num(d.drop(), 0) + " m gedaald";
        o.sBig = o.big;
        o.sUnit = o.unit;
        o.s1 = blank ? "Opname loopt" : runs(d);
        o.s2 = o.warn.isEmpty() ? join(", ", live && on != null ? on.num.isEmpty() ? on.name : "Piste " + on.num : o.r2, blank ? "" : num(d.dist() / 1000, 1) + " km") : o.warn;
        o.buttons.add(canPause ? new Button("pause", "Pauze") : new Button("open", "Open Firn"));
        o.stop(armed);
        return o;
    }

    static Note pause(Day d, Area a, long startedAt, long since, boolean gpsOn, boolean armed, String busy, long now) {
        Note o = new Note();
        o.kind = PAUSE;
        o.head = "Pauze";
        o.big = "Pauze";
        o.r1 = a == null ? "" : a.name;
        o.r2 = "sinds " + clock(since);
        if (!gpsOn) o.warn = "Gps staat uit. Zet locatie aan.";
        else o.warn = closing(a, now);
        if (d != null) o.lead = join(", ", runs(d), num(d.drop(), 0) + " m gedaald", num(d.dist() / 1000, 1) + " km");
        o.area(a, now, busy);
        o.title = "Pauze sinds " + clock(since);
        o.text = "Gaat vanzelf verder als je vertrekt";
        o.small(a, now);
        o.buttons.add(new Button("resume", "Verder"));
        o.buttons.add(new Button("again", "Ververs"));
        o.stop(armed);
        return o;
    }

    private void small(Area a, long now) {
        String b = brief(a, false, now), open = s2;
        boolean shut = !sBig.isEmpty() && kind == WAIT;
        sBig = !b.isEmpty() ? a.lifts + "/" + a.liftsAll : shut ? sBig : kind == PAUSE ? "Pauze" : r1.equals("Klaar") ? "Klaar" : "Wacht";
        sUnit = b.isEmpty() ? "" : "open";
        s1 = a == null || a.name.isEmpty() ? "Firn" : a.name;
        s2 = !warn.isEmpty() ? warn : kind == PAUSE ? b.isEmpty() ? r2.substring(0, 1).toUpperCase(NL) + r2.substring(1) : "Pauze " + r2 : shut && !open.isEmpty() ? open : head;
    }

    // ------------------------------------------------------------------ automatisch, wacht

    static Note waiting(Area a, long rest, boolean gpsOn, String busy, long now) {
        Note o = new Note();
        o.kind = WAIT;
        boolean over = rest > now;
        o.head = !gpsOn ? "Gps staat uit" : over ? "Klaar voor vandaag" : "Wacht op de lift";
        o.big = a == null || a.name.isEmpty() ? o.head : a.name;
        if (!o.big.equals(o.head)) {
            o.r1 = !gpsOn ? "" : over ? "Klaar" : "Wacht";
            o.r2 = !gpsOn ? "" : over ? "voor vandaag" : "op de lift";
        }
        if (!gpsOn) o.warn = "Gps staat uit. Zet locatie aan.";
        else o.warn = over ? "" : closing(a, now);
        o.area(a, now, busy);
        if (o.stats.size() < 2) o.lead = !gpsOn ? "Automatisch opnemen kan zo niet beginnen" : over ? "Morgen begint Firn weer vanzelf" : "Opnemen begint vanzelf bij de lift";
        o.title = o.head;
        o.text = !gpsOn ? "Automatisch opnemen kan zo niet beginnen" : over ? "Morgen begint Firn weer vanzelf" : "Opnemen begint vanzelf bij de lift";
        o.small(a, now);
        o.buttons.add(new Button("again", "Verversen"));
        o.buttons.add(new Button("open", "Open Firn"));
        return o;
    }

    // ------------------------------------------------------------------ volgen

    private static String eyes(int n) { return n == 0 ? "nu kijkt niemand" : n == 1 ? "1 kijkt nu" : n + " kijken nu"; }

    private void unshare(boolean armed) { buttons.add(armed ? new Button("unshare", "Nog een tik") : new Button("unshare", "Volgen uit")); }

    /** Er loopt niets anders: de service draait alleen om je plek te delen. */
    static Note shared(int eyes, long until, boolean gpsOn, boolean armed, long now) {
        Note o = new Note();
        o.kind = WAIT;
        o.head = "Wordt gevolgd";
        o.big = "Wordt gevolgd";
        if (!gpsOn) o.warn = "Gps staat uit. Zet locatie aan.";
        o.lead = "Te zien voor wie jij het aanzette";
        o.foot.add(eyes == 0 ? "Nu kijkt niemand" : eyes(eyes));
        o.foot.add("Tot " + (Area.sameDay(until, now) ? clock(until) : DAYS[day(until)] + ' ' + clock(until)));
        o.title = "Wordt gevolgd";
        o.text = join(". ", o.warn, eyes == 0 ? "Nu kijkt niemand" : eyes(eyes), o.lead);
        o.sBig = "Volgen";
        o.s1 = "Wordt gevolgd";
        o.s2 = o.warn.isEmpty() ? o.foot.get(0) : o.warn;
        o.unshare(armed);
        o.buttons.add(new Button("open", "Open Firn"));
        return o;
    }

    private static int day(long t) {
        Calendar c = Calendar.getInstance();
        c.setTimeInMillis(t);
        return c.get(Calendar.DAY_OF_WEEK) - 1;
    }

    /** Erbij, in elke andere melding: altijd te zien dat iemand mee kan kijken, en altijd uit te zetten. */
    Note sharing(int eyes, boolean armed) {
        String s = "Wordt gevolgd, " + eyes(eyes);
        foot.add(0, s);
        while (foot.size() > 2) foot.remove(foot.size() - 1); // deze regel is langer
        head = head.isEmpty() ? "Wordt gevolgd" : head + ", wordt gevolgd";
        text = join(". ", text, s);
        if (buttons.size() > 2) buttons.remove(1); // in een pauze: Ververs kan ook in de app
        unshare(armed);
        return this;
    }

    /** Privé op het vergrendelscherm: alleen dat Firn loopt. */
    static Note hidden(Note n) {
        Note o = new Note();
        o.kind = HIDDEN;
        o.icon = n.nav() ? "vlag" : "opname";
        o.title = n.nav() ? "Navigatie loopt" : n.kind == REC ? "Opname loopt" : n.kind == PAUSE ? "Pauze" : "Firn staat klaar";
        o.text = "Ontgrendel voor meer";
        o.example = n.example;
        return o;
    }
}

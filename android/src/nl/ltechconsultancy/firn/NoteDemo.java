package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Alle standen van de melding met testgegevens, voor 'Voorbeeld tonen' in de Toestelcheck en voor de beelden op de server. Pure Java. */
final class NoteDemo {
    private NoteDemo() {}

    private static final String ROUTE = "320:rood,540:lift,260:rood,180:blauw,150:zwart,420:lift,380:rood,240:blauw";

    static Area area(long now) {
        return Area.parse("mayrhofen\tMayrhofen\t47\t54\t61\t70\t" + (now - 1080_000) + '\t' + (now - 240_000) + "\tLiftRadar\t\t00:01\t" + (Area.sameDay(now, now + 20_880_000) ? Note.clock(now + 20_880_000) : "23:59") + "\t\t\t\t52\t" + (now - 3600_000) + "\t145\t-6\t" + (now - 900_000)).get("mayrhofen");
    }

    static Day day(long now) {
        Day d = new Day(new Terrain(), new Names());
        d.sample(now);
        return d;
    }

    private static Nav nav(long now, String... kv) {
        StringBuilder b = new StringBuilder("t=" + (now - 500) + "\nsay=1\n");
        for (String s : kv) b.append(s).append('\n');
        return Nav.parse(b.toString());
    }

    /** Naam van de stand -> melding. De kaartstrook staat op echte pisten bij Mayrhofen. */
    static Map<String, Note> all(Terrain ter, Names names, long now) {
        Map<String, Note> m = new LinkedHashMap<>();
        Area a = area(now);
        Names.Name piste = new Names.Name(false, "mayrhofen", "rood", "66", "Rastkogel Panoramaabfahrt"), lift = new Names.Name(true, "mayrhofen", "gondola", "", "Horbergbahn");
        List<double[]> line = new ArrayList<>();
        for (int i = 0; i < ter.length.size(); i++) { // het langste stuk van deze piste
            Names.Name x = names.get(i);
            if (x != null && piste.same(x)) {
                List<double[]> p = ter.points(i);
                if (p.size() > line.size()) line = p;
            }
        }
        StringBuilder s = new StringBuilder();
        for (double[] p : line) s.append(s.length() == 0 ? "" : ";").append(Math.round(Terrain.lat(p[1]) * 1e5)).append(',').append(Math.round(Terrain.lon(p[0]) * 1e5));
        Strip.Line route = new Strip.Line(s.toString());
        Strip strip = Strip.route(route, Double.NaN, Double.NaN, 500, 170, "rood", "66"), trail = line.size() < 5 ? null : Strip.trail(line.subList(0, line.size() * 2 / 3));

        put(m, "afslag", Note.nav(nav(now, "k=nav", "ico=links", "m=170", "lead=Links naar", "c=rood", "num=66", "name=Rastkogel Panoramaabfahrt", "then.c=lift:chair_lift",
                "then.name=8er Horbergjoch", "then.st=open", "left=4140", "dist=12100", "done=0.38", "route=" + ROUTE), a, false, now), strip);
        put(m, "lift", Note.nav(nav(now, "k=lift", "ico=gondola", "min=4", "lead=Na de lift rechts naar", "c=blauw", "num=13", "name=Gerent", "left=1320", "dist=3100", "done=0.62", "route=" + ROUTE), a, false, now), strip);
        put(m, "lift-sluit", Note.nav(nav(now, "k=nav", "ico=chair_lift", "m=640", "lead=Neem de lift", "c=lift:chair_lift", "name=8er Horbergjoch", "warn=Krap: lift dicht om " + Note.clock(now + 14 * 60_000),
                "left=1500", "dist=4400", "done=0.46", "route=" + ROUTE), a, false, now), strip);
        put(m, "van-de-route", Note.nav(nav(now, "k=off", "m=120", "name=Ga terug naar de piste", "say=0"), a, false, now), strip);
        put(m, "begin", Note.nav(nav(now, "k=way", "m=3200", "deg=205", "name=Horbergbahn", "c=lift:gondola", "left=1320"), a, false, now), null);
        put(m, "gps-zoeken", Note.nav(nav(now, "k=nav", "t=" + (now - 70_000), "ico=links", "m=250", "lead=Links naar", "c=rood", "num=66", "name=Rastkogel Panoramaabfahrt"), a, false, now), null);
        put(m, "er", Note.nav(nav(now, "k=end", "name=Finkenberg"), a, false, now), null);
        Day d = day(now);
        d.state = Day.PISTE;
        d.on = new Names.Name(false, "mayrhofen", "blauw", "65", "Piste 65");
        d.speed = 15.6;
        d.at = now;
        put(m, "opname", Note.rec(d, a, now - 10_560_000, true, true, false, now), trail);
        Day e = day(now);
        e.state = Day.LIFT;
        e.on = lift;
        e.since = now - 240_000;
        e.speed = 6.1;
        e.at = now;
        put(m, "opname-stoppen", Note.rec(e, a, now - 10_560_000, true, true, true, now), null);
        put(m, "pauze", Note.pause(e, a, now - 10_560_000, now - 1500_000, true, false, "", now), null);
        put(m, "wacht", Note.waiting(a, 0, true, "", now), null);
        Area shut = Area.parse("arena\tZillertal Arena\t50\t52\t88\t92\t" + (now - 7 * 3600_000) + '\t' + (now - 7 * 3600_000) + "\tLiftRadar\t\t08:30\t00:01\t\t\t\t\t\t\t-9\t" + (now - 900_000)).get("arena");
        put(m, "wacht-dicht", Note.waiting(shut, now + 9 * 3600_000, true, "", now), null);
        return m;
    }

    private static void put(Map<String, Note> m, String name, Note n, Strip s) {
        n.example = true;
        n.strip = s;
        m.put(name, n);
    }
}

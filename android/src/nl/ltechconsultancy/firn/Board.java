package nl.ltechconsultancy.firn;

import java.util.Collections;
import java.util.Map;

/** Alles waar de melding uit bestaat, bij elkaar: wat de pagina doorgaf (navigatie, route, skigebieden) en wat de opname weet. Pure Java. */
final class Board {
    /** Zo lang geldt de eerste tik op Stop. */
    static final long ARMED_MS = 6000;

    /** Stand van de opname op dit moment, gevuld door RecorderService. */
    static final class Now {
        Day day;
        boolean pause, canPause, gpsOn = true;
        long startedAt;              // 0 = er loopt geen opname
        long since, rest;            // begin van de pauze; tot dan rust Automatisch
        boolean auto = true;         // staat Automatisch aan? Zo niet, en loopt er niets, dan loopt de service alleen om je plek te delen
        Volg[] share = {};           // leeg = niemand kan je volgen
        double lat = Double.NaN, lon = Double.NaN;
    }

    volatile Nav nav;                // null = er wordt niet genavigeerd
    volatile Strip.Line route;
    volatile Map<String, Area> areas = Collections.emptyMap();
    volatile String place = "";      // skigebied waar je bent of het laatst was
    volatile String busy = "";       // "Even kijken..." tijdens verversen
    private String armed = "";
    private long armedAt;

    /** Tik op Stop. true = dit was de tweede tik, dus echt stoppen. */
    synchronized boolean tap(String act, long now) {
        boolean sure = armed(act, now);
        armed = sure ? "" : act;
        armedAt = now;
        return sure;
    }

    synchronized boolean armed(String act, long now) {
        return armed.equals(act) && now >= armedAt && now - armedAt < ARMED_MS;
    }

    Area area(String key) {
        Area a = areas.get(key);
        if (a == null) a = areas.get(place);
        return a != null || areas.isEmpty() ? a : areas.values().iterator().next();
    }

    /** Welke stand is het, en wat staat er dan in. goal = begin van de route waar je heen onderweg bent, of null. */
    Note note(Now n, String goal, boolean map, long now) {
        if (n.share.length == 0) return plain(n, goal, map, now);
        boolean sure = armed("unshare", now);
        int eyes = 0;
        long until = 0;
        for (Volg v : n.share) {
            eyes += v.eyes;
            until = Math.max(until, v.until);
        }
        if (nav == null && goal == null && n.startedAt == 0 && !n.auto) return Note.shared(eyes, until, n.gpsOn, sure, now);
        return plain(n, goal, map, now).sharing(eyes, sure);
    }

    private Note plain(Now n, String goal, boolean map, long now) {
        Nav v = nav;
        if (v == null && goal != null) v = Nav.waiting(goal);
        Day d = n.day;
        if (v != null) {
            Note o = Note.nav(v, area(v.get("area")), armed("navstop", now), now);
            boolean moves = o.kind == Note.NAV || o.kind == Note.LIFT || o.kind == Note.OFF;
            if (map && moves) o.strip = Strip.route(route, v.num("lat"), v.num("lon"), v.num("along"), o.kind == Note.NAV ? v.num("m") : Double.NaN, o.color, o.num);
            return o;
        }
        if (n.startedAt == 0) return Note.waiting(area(place), n.rest, n.gpsOn, busy, now);
        Area a = area(d != null && d.on != null ? d.on.area : place);
        if (n.pause) return Note.pause(d, a, n.startedAt, n.since, n.gpsOn, armed("stop", now), busy, now);
        Note o = Note.rec(d, a, n.startedAt, n.gpsOn, n.canPause, armed("stop", now), now);
        if (map && d != null && now - d.at < Note.REC_QUIET) o.strip = Strip.trail(d.trail());
        return o;
    }
}

package nl.ltechconsultancy.firn;

import android.hardware.Sensor;
import android.hardware.SensorManager;
import android.location.Location;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;

/** window.FirnNative. Alle methodes synchroon, altijd een String (contract in het plan). */
final class Bridge {
    private static final String OK = "{\"ok\":true}";
    private static final String FAIL = "{\"ok\":false}";

    private final MainActivity a;
    private final DeviceCheck device;

    Bridge(MainActivity a, DeviceCheck device) {
        this.a = a;
        this.device = device;
    }

    private static Object n(Object o) {
        return o == null ? JSONObject.NULL : o;
    }

    @JavascriptInterface public String state() {
        if (!a.pageOk) return "{}";
        try {
            String id = Rec.activeId(a);
            RecorderService s = RecorderService.instance;
            int points = 0;
            Location l = null;
            if (id != null) {
                points = s == null ? -1 : s.points();
                if (points < 0) points = Rec.store(a).info(id).points;
                if (s != null) l = s.lastFix();
            }
            JSONObject o = new JSONObject();
            o.put("recording", id != null);
            o.put("id", n(id));
            o.put("startedAt", n(id == null ? null : Long.parseLong(id)));
            o.put("points", points);
            o.put("lastFix", l == null ? JSONObject.NULL : new JSONObject()
                    .put("t", l.getTime()).put("lat", l.getLatitude()).put("lon", l.getLongitude())
                    .put("alt", n(l.hasAltitude() ? l.getAltitude() : null))
                    .put("speed", n(l.hasSpeed() ? (double) l.getSpeed() : null))
                    .put("acc", n(l.hasAccuracy() ? (double) l.getAccuracy() : null))
                    .put("dir", n(l.hasBearing() ? (double) l.getBearing() : null))
                    .put("dirAcc", n(l.hasBearingAccuracy() ? (double) l.getBearingAccuracyDegrees() : null)));
            SensorManager sm = a.getSystemService(SensorManager.class);
            o.put("baro", sm != null && sm.getDefaultSensor(Sensor.TYPE_PRESSURE) != null);
            o.put("perm", new JSONObject().put("location", Rec.fine(a)).put("notify", Rec.notifyOk(a))
                    .put("battery", Rec.unrestricted(a)));
            o.put("gps", Rec.gpsOn(a));
            boolean auto = Rec.auto(a);
            int st = s != null ? s.autoState() : id != null ? Auto.OPNEMEN : Auto.WACHT;
            o.put("auto", new JSONObject().put("on", auto)
                    .put("state", id == null && !auto ? "uit" : s == null ? "stil" : st == Auto.PAUZE ? "pauze" : id != null ? "opnemen" : "wacht")
                    .put("since", s == null ? JSONObject.NULL : (Object) s.autoSince())
                    .put("rest", auto && id == null && Rec.rest(a) > System.currentTimeMillis() ? (Object) Rec.rest(a) : JSONObject.NULL)
                    .put("day", n(Rec.day(a)))
                    .put("sensor", sm != null && sm.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION) != null));
            o.put("navigating", Rec.navigating);
            o.put("approach", Rec.goal != null);
            o.put("voice", Speak.get(a).voice());
            o.put("version", BuildInfo.VERSION);
            return o.toString();
        } catch (JSONException | IOException | RuntimeException e) {
            Log.w(Rec.TAG, "state", e);
            return "{}";
        }
    }

    @JavascriptInterface public String start() {
        if (!a.pageOk) return FAIL;
        String reason = Rec.start(a);
        if ("permission".equals(reason)) a.runOnUiThread(a::requestStart);
        if (reason == null) {
            a.runOnUiThread(a::askNotificationsOnce);
            return OK;
        }
        return "{\"ok\":false,\"reason\":\"" + reason + "\"}";
    }

    @JavascriptInterface public String stop() {
        if (!a.pageOk) return FAIL;
        Rec.stop(a);
        return OK;
    }

    @JavascriptInterface public String listTracks() {
        if (!a.pageOk) return "[]";
        JSONArray out = new JSONArray();
        try {
            for (TrackStore.Info i : Rec.store(a).list()) {
                out.put(new JSONObject().put("id", i.id).put("startedAt", i.startedAt).put("endedAt", i.endedAt)
                        .put("points", i.points).put("bytes", i.bytes));
            }
        } catch (JSONException | RuntimeException e) {
            Log.w(Rec.TAG, "listTracks", e);
        }
        return out.toString();
    }

    @JavascriptInterface public String readTrack(String id, double fromByte) {
        String clean = TrackStore.cleanId(id);
        if (!a.pageOk || clean == null) return "";
        try {
            return Rec.store(a).read(clean, (long) fromByte);
        } catch (IOException | RuntimeException e) {
            Log.w(Rec.TAG, "readTrack", e);
            return "";
        }
    }

    @JavascriptInterface public String deleteTrack(String id) {
        String clean = TrackStore.cleanId(id);
        if (!a.pageOk || clean == null) return FAIL;
        if (clean.equals(Rec.activeId(a))) return "{\"ok\":false,\"reason\":\"recording\"}";
        boolean ok = Rec.store(a).delete(clean);
        Rec.changed();
        return ok ? OK : FAIL;
    }

    @JavascriptInterface public String share(String filename, String mime, String text) {
        return a.pageOk && a.share(filename, mime, text) ? OK : FAIL;
    }

    @JavascriptInterface public String openSettings(String what) {
        if (!a.pageOk) return FAIL;
        a.runOnUiThread(() -> a.openSettings(what));
        return OK;
    }

    @JavascriptInterface public String keepScreenOn(boolean on) {
        if (!a.pageOk) return FAIL;
        a.runOnUiThread(() -> a.keepScreenOn(on));
        return OK;
    }

    /**
     * Kijkrichting aan of uit. Aan: window.onFirnCompass(graden vanaf het echte noorden, hoeveel graden het ernaast kan zitten), hooguit 15 keer
     * per seconde en minstens elke seconde. Scherm uit = vanzelf stil. reason: none (geen kompas in deze telefoon).
     */
    @JavascriptInterface public String compass(boolean on, double lat, double lon) {
        if (!a.pageOk) return FAIL;
        if (on && Compass.sensor(a.getSystemService(SensorManager.class)) == null) return result("none");
        a.runOnUiThread(() -> a.compass(on, lat, lon));
        return OK;
    }

    // ------------------------------------------------------------------ weergave

    /** {"mode":"auto|light|dark","dark":bool}. dark = wat Android nu aanhoudt; bij auto is dat de telefoon. Daarna window.onFirnTheme(dark) bij elke wissel. */
    @JavascriptInterface public String theme() {
        return a.pageOk ? "{\"mode\":\"" + Theme.mode(a) + "\",\"dark\":" + Theme.night(a) + "}" : "{}";
    }

    @JavascriptInterface public String setTheme(String mode) {
        if (!a.pageOk || !Theme.save(a, mode)) return FAIL;
        a.runOnUiThread(a::theme);
        return OK;
    }

    // ------------------------------------------------------------------ automatisch opnemen

    @JavascriptInterface public String auto(boolean on) {
        if (!a.pageOk) return FAIL;
        String reason = Rec.setAuto(a, on);
        if ("permission".equals(reason)) a.runOnUiThread(a::requestAuto);
        else if (reason == null && on) a.runOnUiThread(a::askNotificationsOnce);
        return result(reason);
    }

    /** De laatste dag die vanzelf klaar was weer openen. reason: gone | permission | gps_off | service. */
    @JavascriptInterface public String goOn() {
        return a.pageOk ? result(Rec.goOn(a)) : FAIL;
    }

    // ------------------------------------------------------------------ navigeren

    private static String result(String reason) {
        return reason == null ? OK : "{\"ok\":false,\"reason\":\"" + reason + "\"}";
    }

    /** Zegt de tekst in het Nederlands; een nieuwe vervangt de vorige. reason: voice (geen Nederlandse stem) | tts | empty. */
    @JavascriptInterface public String say(String text) {
        return a.pageOk ? result(Speak.get(a).say(text)) : FAIL;
    }

    /** JSON zoals bij navigator.vibrate: 200 of [200,100,200] (aan, uit, aan). */
    @JavascriptInterface public String vibrate(String pattern) {
        if (!a.pageOk || pattern == null) return FAIL;
        try {
            JSONArray p = new JSONArray(pattern.trim().startsWith("[") ? pattern : "[" + pattern + "]");
            long[] ms = new long[Math.min(p.length(), 40)];
            for (int i = 0; i < ms.length; i++) ms[i] = p.getLong(i);
            return Speak.vibrate(a, ms) ? OK : FAIL;
        } catch (JSONException e) {
            return FAIL;
        }
    }

    /** Aan: elke seconde window.onFirnFix, ook met het scherm uit. Start zo nodig de opname. */
    @JavascriptInterface public String navigate(boolean on) {
        if (!a.pageOk) return FAIL;
        String reason = on && Rec.activeId(a) == null ? Rec.start(a) : null;
        if ("permission".equals(reason)) a.runOnUiThread(a::requestStart);
        if (reason != null) return result(reason);
        if (on) Speak.get(a).warm();
        else Speak.get(a).stop();
        Rec.navigate(a, on);
        a.runOnUiThread(a::navigating);
        return OK;
    }

    /**
     * Op weg naar het begin: {"lat","lon","label","until"} (until = ms, daarna stopt het vanzelf). Metingen via window.onFirnFix, ver weg
     * om de paar minuten en dichtbij elke seconde, ook met het scherm uit. Start geen opname; dat doet navigate(true) bij het begin.
     */
    @JavascriptInterface public String approach(String json) {
        if (!a.pageOk || json == null) return FAIL;
        try {
            JSONObject o = new JSONObject(json);
            String reason = Rec.approach(a, new Way.Goal(o.getDouble("lat"), o.getDouble("lon"), o.optString("label"), o.getLong("until")));
            if ("permission".equals(reason)) a.runOnUiThread(a::askLocation); // zonder daarna op te nemen
            if (reason != null) return result(reason);
        } catch (JSONException e) {
            return FAIL;
        }
        Speak.get(a).warm();
        a.runOnUiThread(() -> {
            a.navigating();
            a.askNotificationsOnce();
        });
        return OK;
    }

    // ------------------------------------------------------------------ volgen

    /** {server, fixed, ended, erasing, groep: {base, id, key, p, s, name}, deel: {...}, on: {link, me, owner, name, until, made, eyes, people, failing, ok, asleep, speed, stats, track}}. deel = je plek voor de groep, on = de losse link. */
    @JavascriptInterface public String volg() {
        if (!a.pageOk) return "{}";
        try {
            return Volgen.json(a).toString();
        } catch (JSONException | RuntimeException e) {
            Log.w(Rec.TAG, "volg", e);
            return "{}";
        }
    }

    /** {name, until, speed, stats, track, open, link, groep}. link = meedoen met die van een ander, groep = voor de groep. reason: server | link | toegang | asleep | name | time | permission | gps_off | service. */
    @JavascriptInterface public String volgStart(String json) {
        if (!a.pageOk || json == null) return FAIL;
        String reason;
        try {
            reason = Volgen.start(a, new JSONObject(json));
        } catch (JSONException | RuntimeException e) {
            return FAIL;
        }
        if ("permission".equals(reason)) a.runOnUiThread(a::askLocation);
        if (reason == null) a.runOnUiThread(a::askNotificationsOnce);
        return result(reason);
    }

    /** which: link | groep, leeg = allebei. */
    @JavascriptInterface public String volgStop(String which) {
        if (!a.pageOk) return FAIL;
        Volgen.stop(a, which);
        return OK;
    }

    /** {base, id, key, p, s, name}: dit toestel zit in de groep. Zet het delen niet aan. */
    @JavascriptInterface public String groepIn(String json) {
        try {
            return a.pageOk && json != null && Volgen.groupIn(a, new JSONObject(json)) ? OK : FAIL;
        } catch (JSONException e) {
            return FAIL;
        }
    }

    @JavascriptInterface public String groepUit() {
        if (!a.pageOk) return FAIL;
        Volgen.groupOut(a);
        return OK;
    }

    /** Uitnodiging waarmee de app geopend is, één keer. De pagina vraagt eerst of het mag. */
    @JavascriptInterface public String groepLink() { return a.pageOk ? a.invite() : ""; }

    /** Verder met delen na een herstart van de telefoon. */
    @JavascriptInterface public String volgOn() { return a.pageOk ? result(Volgen.wake(a)) : FAIL; }

    /** Gelezen dat het delen klaar is. */
    @JavascriptInterface public String volgSeen() {
        if (a.pageOk) Volgen.seen(a);
        return OK;
    }

    /** Eigen server, alleen als deze build er geen heeft. Leeg = weg. */
    @JavascriptInterface public String volgServer(String url) { return a.pageOk && Volgen.setServer(a, url) ? OK : FAIL; }

    /** Gewone tekst naar het deelmenu. */
    @JavascriptInterface public String shareText(String text) { return a.pageOk && a.shareText(text) ? OK : FAIL; }

    // ------------------------------------------------------------------ liftstatus vaker

    /** Openbare liftpagina ophalen (lijst in Bron). Daarna window.onFirnPage({key,ok,status}); de tekst staat dan op /bron/<key>. reason: key | wacht. */
    @JavascriptInterface public String page(String key) {
        if (!a.pageOk) return FAIL;
        return result(Bron.start(key, BuildInfo.VERSION, android.os.SystemClock.elapsedRealtime(), (k, ok, status) -> a.runOnUiThread(() -> a.fetched(k, ok, status))));
    }

    // ------------------------------------------------------------------ de melding

    /** Wat de navigatie nu weet, regels sleutel=waarde (web/js/melding.js, Nav.java). Leeg = er wordt niet genavigeerd. */
    @JavascriptInterface public String note(String text) {
        if (!a.pageOk) return FAIL;
        Rec.noteNav(text);
        return OK;
    }

    /** De lijn van de route, voor de kaartstrook: "lat,lon;lat,lon" in graden x 1e5. Eén keer per route. */
    @JavascriptInterface public String noteRoute(String text) {
        if (!a.pageOk || text == null) return FAIL;
        try {
            Rec.board.route = text.isEmpty() ? null : new Strip.Line(text);
            return OK;
        } catch (RuntimeException e) {
            return FAIL;
        }
    }

    /** Stand van de skigebieden, één regel per gebied (Area.java). Blijft bewaard. */
    @JavascriptInterface public String noteAreas(String text) {
        if (!a.pageOk || text == null) return FAIL;
        Rec.noteAreas(a, text);
        return OK;
    }

    /** {style: zwart|lime|kaart, small, secret, live, canLive, liveNo, allowed, channel, quiet, channelLock, lock, demo}. */
    @JavascriptInterface public String noteState() {
        if (!a.pageOk) return "{}";
        try {
            return Rec.noteJson(a).toString();
        } catch (JSONException | RuntimeException e) {
            Log.w(Rec.TAG, "noteState", e);
            return "{}";
        }
    }

    /** key: style | small | secret | live. Werkt meteen door in de melding die er staat. */
    @JavascriptInterface public String setNote(String key, String value) {
        if (!a.pageOk || key == null || value == null) return FAIL;
        Rec.setNote(a, key, value);
        return OK;
    }

    /** Alle standen na elkaar als echte melding, met testgegevens. reason: notify (geen toestemming) | service. */
    @JavascriptInterface public String noteDemo(boolean on) {
        if (!a.pageOk) return FAIL;
        if (!on) {
            a.runOnUiThread(() -> {
                DemoService d = DemoService.instance;
                if (d != null) d.end();
            });
            return OK;
        }
        if (!Rec.notifyOk(a)) {
            a.runOnUiThread(a::askNotifications);
            return result("notify");
        }
        return DemoService.start(a) ? OK : result("service");
    }

    @JavascriptInterface public String device() {
        if (!a.pageOk) return "{}";
        try {
            return device.json();
        } catch (JSONException | RuntimeException e) {
            Log.w(Rec.TAG, "device", e);
            return "{}";
        }
    }

    @JavascriptInterface public String deviceTest(boolean on) {
        if (!a.pageOk) return FAIL;
        a.runOnUiThread(() -> device.set(on));
        return OK;
    }
}

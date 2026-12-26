package nl.ltechconsultancy.firn;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

/**
 * Van Note naar een echte melding. Twee vormen:
 * - eigen opmaak binnen het Android-sjabloon (DecoratedCustomViewStyle), op elke versie;
 * - Live Update (Android 16, alleen navigatie): bovenaan, op het vergrendelscherm en als chip in de statusbalk. Daar mag geen eigen opmaak in,
 *   dus dat is het sjabloon van Android met onze tegel, onze zinnen en de route in pistekleuren.
 * Lukt het tekenen niet, dan blijft de gewone titel en tekst over.
 */
final class NoteView {
    interface Taps {
        PendingIntent open();
        PendingIntent act(String act);
    }

    private NoteView() {}

    static int icon(String name) {
        if (name.startsWith("lift:")) name = name.substring(5);
        switch (name) {
            case "links": return R.drawable.n_links;
            case "rechts": return R.drawable.n_rechts;
            case "rechtdoor": return R.drawable.n_rechtdoor;
            case "omkeren": return R.drawable.n_omkeren;
            case "chair_lift": return R.drawable.n_chair;
            case "t-bar": case "platter": case "j-bar": case "drag_lift": case "rope_tow": case "magic_carpet": return R.drawable.n_drag;
            case "lift": case "gondola": case "cable_car": case "mixed_lift": return R.drawable.n_lift;
            case "lopen": return R.drawable.n_lopen;
            case "vlag": return R.drawable.n_vlag;
            case "gps": return R.drawable.n_gps;
            case "let op": return R.drawable.n_letop;
            case "pauze": return R.drawable.n_pauze;
            case "wacht": return R.drawable.n_wacht;
            case "klaar": return R.drawable.n_klaar;
            case "opname": return R.drawable.ic_stat;
            default: return R.drawable.ic_stat;
        }
    }

    /** Hoogste eigen opmaak in dp, zonder de kop van Android (samen hooguit 358 vanaf Android 12, daarvoor 294). */
    static final float MAX = 320, MAX_OLD = 258;

    /** big: Uitgebreid. Anders alleen de smalle vorm, met de knoppen van Android zelf eronder. */
    static Notification.Builder builder(Context c, String channel, Note n, Look look, Terrain ter, Names names, boolean big, boolean live, Taps taps) {
        Notification.Builder b = new Notification.Builder(c, channel)
                .setSmallIcon(n.icon.isEmpty() ? R.drawable.ic_stat : icon(n.icon))
                .setContentTitle((n.example ? "Voorbeeld. " : "") + n.title)
                .setContentText(n.text)
                .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setLocalOnly(true)
                .setCategory(n.nav() ? Notification.CATEGORY_NAVIGATION : Build.VERSION.SDK_INT >= 31 && n.kind == Note.REC ? Notification.CATEGORY_WORKOUT : Notification.CATEGORY_SERVICE)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(taps.open());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        String head = n.example ? ("Voorbeeld " + n.count).trim() + (n.head.isEmpty() ? "" : ", " + n.head.substring(0, 1).toLowerCase() + n.head.substring(1)) : n.head;
        if (!head.isEmpty()) b.setSubText(head);
        if (n.kind == Note.HIDDEN) return b.setColor(Look.LIME);
        if (live && Build.VERSION.SDK_INT >= 36) return live(c, keys(b, n, taps), n);
        try {
            NoteArt art = new NoteArt(c);
            float width = Math.max(200, Math.min(330, c.getResources().getConfiguration().screenWidthDp - 144)); // schatting: passen de plaatjes net niet, dan schalen ze mee
            b.setCustomContentView(small(c, art, n, look, width - 14)); // ingeklapt staat het pijltje ernaast
            if (big) {
                // Android knipt af wat te hoog is, en onderaan staan de knoppen. Past het niet (grote letters, waarschuwing), dan eerst zonder plaatje, dan zonder onderste regel
                float[] high = new float[1];
                RemoteViews v = null;
                for (int less = 0; less < 3 && (v == null || high[0] > (Build.VERSION.SDK_INT >= 31 ? MAX : MAX_OLD)); less++) v = big(c, art, n, look, ter, names, width, taps, less, high);
                b.setCustomBigContentView(v);
            }
            else keys(b, n, taps);
            // het hele vlak van de melding in de kleur van de stijl: dat mag een melding van een lopende dienst
            b.setColor(look.bg).setColorized(true).setStyle(new Notification.DecoratedCustomViewStyle());
        } catch (RuntimeException | OutOfMemoryError e) { // liever een gewone melding dan geen
            Log.w(Rec.TAG, "melding tekenen", e);
            keys(b, n, taps).setColor(Look.LIME).setColorized(false).setCustomContentView(null).setCustomBigContentView(null).setStyle(new Notification.BigTextStyle().bigText(n.plain()));
        }
        return b;
    }

    private static Notification.Builder keys(Notification.Builder b, Note n, Taps taps) {
        b.setActions();
        for (Note.Button x : n.buttons) b.addAction(new Notification.Action.Builder(null, x.text, tap(x, taps)).build());
        return b;
    }

    private static PendingIntent tap(Note.Button x, Taps taps) { return x.act.equals("open") ? taps.open() : taps.act(x.act); }

    // ------------------------------------------------------------------ Live Update

    private static Notification.Builder live(Context c, Notification.Builder b, Note n) {
        b.setColor(Look.LIME).setLargeIcon(tile(c, n));
        b.setContentTitle((n.example ? "Voorbeeld. " : "") + n.title + (n.num.isEmpty() || n.kind != Note.NAV && n.kind != Note.LIFT ? "" : " " + n.num));
        b.setContentText(n.name.isEmpty() ? n.text : n.name);
        b.setSubText(n.warn.isEmpty() ? n.when > 0 ? "aankomst " + Note.clock(n.when) : n.head : n.warn);
        b.setShortCriticalText(n.chip);
        b.getExtras().putBoolean("android.requestPromotedOngoing", true); // setRequestPromotedOngoing bestaat pas vanaf 36.1, dit doet hetzelfde
        if (n.route.isEmpty() || n.bar < 0) return b.setStyle(new Notification.BigTextStyle().bigText(n.plain()));
        double all = 0;
        for (Nav.Seg s : n.route) all += s.size;
        Notification.ProgressStyle p = new Notification.ProgressStyle().setStyledByProgress(true).setProgressTrackerIcon(Icon.createWithBitmap(dot(c)));
        int max = 0;
        for (Nav.Seg s : n.route) {
            int len = Math.max(1, (int) Math.round(s.size / all * 1000));
            p.addProgressSegment(new Notification.ProgressStyle.Segment(len).setColor(s.color.equals("zwart") ? 0xFF4A4A4A : NoteArt.color(s.color)));
            max += len;
        }
        return b.setStyle(p.setProgress((int) Math.round(Math.max(0, Math.min(1, n.bar)) * max)));
    }

    /** De tegel als los plaatje: zwart op limegroen, geel als er iets is. */
    static Bitmap tile(Context c, Note n) {
        float d = Math.min(3.25f, c.getResources().getDisplayMetrics().density);
        int s = Math.round(48 * d), m = Math.round(9 * d);
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        k.drawColor(warns(n) ? Look.YELLOW : Look.LIME);
        if (n.turn == n.turn) k.drawBitmap(new NoteArt(c).compass(n.turn, 40), 4 * d, 4 * d, black());
        else {
            android.graphics.drawable.Drawable i = c.getDrawable(icon(n.icon)).mutate();
            i.setTint(Look.BLACK);
            i.setBounds(m, m, s - m, s - m);
            i.draw(k);
        }
        return b;
    }

    private static Paint black() {
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
        p.setColor(Look.BLACK);
        return p;
    }

    private static Bitmap dot(Context c) {
        float d = Math.min(3.25f, c.getResources().getDisplayMetrics().density), r = 10 * d;
        Bitmap b = Bitmap.createBitmap(Math.round(2 * r), Math.round(2 * r), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        int[] col = {0xFFFFFFFF, Look.BLACK, Look.LIME};
        for (int i = 0; i < 3; i++) {
            p.setColor(col[i]);
            k.drawCircle(r, r, r - i * 2.6f * d, p);
        }
        return b;
    }

    // ------------------------------------------------------------------ eigen opmaak

    private static boolean warns(Note n) { return n.icon.equals("let op"); }

    private static void show(RemoteViews v, int id, Bitmap b, String say) {
        v.setImageViewBitmap(id, b);
        v.setViewVisibility(id, View.VISIBLE);
        if (say != null) v.setContentDescription(id, say);
    }

    /** Een masker in een kleur van de stijl. */
    private static void ink(RemoteViews v, int id, Bitmap mask, int color, String say) {
        show(v, id, mask, say);
        v.setInt(id, "setColorFilter", color);
    }

    private static void block(RemoteViews v, int edge, int in, int edgeColor, int color) {
        v.setInt(edge, "setBackgroundColor", edgeColor);
        v.setInt(in, "setBackgroundColor", color);
    }

    private static void tile(RemoteViews v, NoteArt art, Note n, Look l, float size) {
        if (n.icon.isEmpty()) return;
        v.setViewVisibility(R.id.tile, View.VISIBLE);
        boolean w = warns(n);
        block(v, R.id.tile, R.id.tileIn, w ? l.warnEdge : l.tileEdge, w ? l.warn : l.tile);
        if (n.turn == n.turn) v.setImageViewBitmap(R.id.icon, art.compass(n.turn, size));
        else v.setImageViewResource(R.id.icon, icon(n.icon));
        v.setInt(R.id.icon, "setColorFilter", w ? l.warnInk : l.tileInk);
        v.setContentDescription(R.id.icon, n.turn == n.turn ? "Pijl naar het begin, noord is boven" : n.icon.equals("links") || n.icon.equals("rechts") || n.icon.equals("omkeren") ? n.icon : null);
    }

    private static float wide(NoteArt art, Bitmap b) { return art.dp(b.getWidth()); }

    static RemoteViews small(Context c, NoteArt art, Note n, Look l, float width) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.note_small);
        v.setContentDescription(R.id.root, n.title + ". " + n.text);
        v.setInt(R.id.card, "setColorFilter", l.bg);
        tile(v, art, n, l, 27);
        float w = width - 15 - (n.icon.isEmpty() ? 0 : 44), left;
        Bitmap b = art.number(n.sBig, n.sUnit, 28, w * 0.45f);
        ink(v, R.id.big, b, l.ink, null);
        left = w - wide(art, b) - 9;
        if (n.kind == Note.REC && n.profile.size() > 3 && left > 130) {
            v.setViewVisibility(R.id.chartBox, View.VISIBLE);
            Bitmap[] p = art.profile(n.profile, 46, 30);
            ink(v, R.id.chart, p[0], l.area, null);
            ink(v, R.id.chartLine, p[1], l.line, null);
            left -= 52;
        }
        float name = left;
        if (n.nav() && !n.color.isEmpty() && (!n.color.startsWith("lift") || icon(n.color) != icon(n.icon))) {
            Bitmap g = art.badge(c, n.color, n.num, 18);
            show(v, R.id.badge, g, null);
            name -= wide(art, g) + 5;
        }
        float calm = Math.max(1, art.scale() / 1.12f); // 48 dp is 48 dp, ook met grote letters
        ink(v, R.id.name, art.text(n.nav() ? art.brief(n.s1, 14 / calm, name) : n.s1, 14 / calm, true, name, 1), l.ink, null);
        ink(v, R.id.sub, art.text(n.s2, 11.5f / calm, false, left, 1), l.muted, null);
        return v;
    }

    static RemoteViews big(Context c, NoteArt art, Note n, Look l, Terrain ter, Names names, float width, Taps taps, int less, float[] high) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.note_big);
        float h = 9 + 51 + (n.icon.isEmpty() ? 38 : 50);
        v.setInt(R.id.card, "setColorFilter", l.bg);
        tile(v, art, n, l, 36);
        boolean word = n.unit.isEmpty() && n.big.length() > 3;
        // eerst rechts, dan weten we hoe groot het getal mag
        float right = 0, row = width - (n.icon.isEmpty() ? 0 : 61);
        if (!n.rColor.isEmpty()) {
            Bitmap g = art.badge(c, n.rColor, n.rNum, 25);
            show(v, R.id.rBadge, g, null);
            right += wide(art, g) + 8;
        }
        float most = Math.max(60, row - right - (word ? Math.min(row * 0.62f, art.wide(n.big, 25)) : 96 * art.big()) - 14);
        float col = 0;
        if (!n.r1.isEmpty()) {
            Bitmap g = art.text(n.r1, n.nav() ? 20 : 15.5f, true, most, n.r2.length() > 14 ? 1 : 2);
            ink(v, R.id.r1, g, l.ink, n.r1);
            col = wide(art, g);
        }
        if (!n.r2.isEmpty()) {
            Bitmap g = art.text(n.r2, 12, false, most, 2);
            ink(v, R.id.r2, g, l.muted, n.r2);
            col = Math.max(col, wide(art, g));
        }
        right += col == 0 ? 0 : col + 8;
        ink(v, R.id.big, word ? art.text(n.big, 25, true, row - right, 2) : art.number(n.big, n.unit, 46, row - right), l.ink, (n.big + " " + n.unit).trim());

        if (!n.lead.isEmpty()) {
            Bitmap g = art.text(n.lead, 13.5f, false, width, 2);
            ink(v, R.id.lead, g, l.muted, n.lead);
            h += 7 + art.dp(g.getHeight());
        }
        if (n.nav() && !n.name.isEmpty()) {
            v.setViewVisibility(R.id.goal, View.VISIBLE);
            float w = width;
            if (!n.color.isEmpty()) {
                Bitmap g = art.badge(c, n.color, n.num, 25);
                show(v, R.id.badge, g, n.num);
                w -= wide(art, g) + 8;
            }
            Bitmap g = art.text(n.name, 18, true, w, 2);
            ink(v, R.id.name, g, l.ink, n.name);
            h += 6 + Math.max(n.color.isEmpty() ? 0 : 28, art.dp(g.getHeight()));
        }
        Bitmap map = null;
        if (less == 0 && l.map && n.strip != null && ter != null) map = art.map(n.strip, ter, names, width - 4, 50);
        if (n.warn.isEmpty() && map == null && n.then != null) {
            v.setViewVisibility(R.id.then, View.VISIBLE);
            Bitmap a = art.text(n.then.label, 13.5f, false, width, 1);
            ink(v, R.id.thenLabel, a, l.muted, n.then.label);
            h += 5 + Math.max(19, art.dp(a.getHeight()));
            float w = width - wide(art, a) - 6;
            if (!n.then.color.isEmpty()) {
                Bitmap g = art.badge(c, n.then.color, n.then.num, 17);
                show(v, R.id.thenBadge, g, n.then.num);
                w -= wide(art, g) + 6;
            }
            ink(v, R.id.thenName, art.text(n.then.name, 13.5f, false, w, 1), l.muted, n.then.name);
        }
        if (!n.stats.isEmpty()) {
            v.setViewVisibility(R.id.statsBox, View.VISIBLE);
            Bitmap[] s = art.stats(n.stats, width);
            StringBuilder say = new StringBuilder();
            for (String[] x : n.stats) say.append(x[0]).append(' ').append(x[1]).append(". ");
            ink(v, R.id.stats, s[0], l.ink, say.toString());
            ink(v, R.id.statsLabel, s[1], l.muted, null);
            h += 8 + art.dp(s[0].getHeight());
        }
        if (!n.lead2.isEmpty()) {
            Bitmap g = art.text(n.lead2, 13.5f, false, width, 2);
            ink(v, R.id.lead2, g, l.muted, n.lead2);
            h += 7 + art.dp(g.getHeight());
        }
        if (map != null) {
            v.setViewVisibility(R.id.mapBox, View.VISIBLE);
            v.setInt(R.id.mapBox, "setBackgroundColor", Look.BLACK);
            show(v, R.id.map, map, n.nav() ? "Kaartje met de route. Kaart: OpenStreetMap" : "Kaartje met je spoor. Kaart: OpenStreetMap");
            h += 61;
        } else if (n.profile.size() > 3 && less == 0) {
            v.setViewVisibility(R.id.chartBox, View.VISIBLE);
            Bitmap[] p = art.profile(n.profile, width, n.warn.isEmpty() ? 38 : 26);
            h += 7 + art.dp(p[0].getHeight());
            ink(v, R.id.chart, p[0], l.area, "Hoogteprofiel van vandaag");
            ink(v, R.id.chartLine, p[1], l.line, null);
        }
        if (n.bar >= 0 && map == null) {
            v.setViewVisibility(R.id.barBox, View.VISIBLE);
            Bitmap[] r = art.bar(n.bar, width);
            h += 16;
            ink(v, R.id.bar, r[0], l.track, n.barSays);
            ink(v, R.id.barFill, r[1], l.fill, null);
        }
        if (!n.warn.isEmpty()) {
            v.setViewVisibility(R.id.warnBox, View.VISIBLE);
            block(v, R.id.warnBox, R.id.warnIn, l.warnEdge, l.warn);
            Bitmap g = art.text(n.warn, 13, true, width - 17, 2);
            ink(v, R.id.warn, g, l.warnInk, n.warn);
            h += 18 + art.dp(g.getHeight());
        }
        if (!n.foot.isEmpty() && less < 2) {
            Bitmap g = art.foot(n.foot, width);
            ink(v, R.id.foot, g, l.muted, String.join(". ", n.foot));
            h += 6 + art.dp(g.getHeight());
        }
        high[0] = h;

        int[][] keys = {{R.id.k1, R.id.k1edge, R.id.k1in, R.id.k1t}, {R.id.k2, R.id.k2edge, R.id.k2in, R.id.k2t}, {R.id.k3, R.id.k3edge, R.id.k3in, R.id.k3t}};
        float each = (width + 8) / n.buttons.size() - 16;
        for (int i = 0; i < n.buttons.size() && i < 3; i++) {
            Note.Button x = n.buttons.get(i);
            boolean armed = x.text.startsWith("Nog een");
            v.setViewVisibility(keys[i][0], View.VISIBLE);
            block(v, keys[i][1], keys[i][2], armed ? l.warnEdge : i == 0 ? l.goEdge : l.stopEdge, armed ? l.warn : i == 0 ? l.go : l.bg);
            ink(v, keys[i][3], art.text(x.text, 14, true, each, 1), armed ? l.warnInk : i == 0 ? l.goInk : l.ink, null);
            v.setContentDescription(keys[i][0], x.text);
            v.setOnClickPendingIntent(keys[i][0], tap(x, taps));
        }
        return v;
    }
}

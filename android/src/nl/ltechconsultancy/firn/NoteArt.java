package nl.ltechconsultancy.firn;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.util.Log;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Tekent de plaatjes in de melding. Een melding mag geen eigen lettertype gebruiken, dus tekst in Space Grotesk is een plaatje.
 * Het meeste is een masker (alleen doorzichtigheid, 1 byte per punt): de kleur komt uit de layout, zodat licht en donker altijd kloppen.
 */
final class NoteArt {
    private static Typeface bold, medium;

    private final float d;   // punten per dp
    private final float fs;  // lettergrootte van de telefoon

    NoteArt(Context c) {
        d = Math.min(3.25f, c.getResources().getDisplayMetrics().density);
        fs = Math.max(0.9f, Math.min(1.35f, c.getResources().getConfiguration().fontScale));
        if (bold == null) {
            bold = face(c, "web/vendor/fonts/space_grotesk_bold.ttf");
            medium = face(c, "web/vendor/fonts/space_grotesk_medium.ttf");
        }
    }

    private static Typeface face(Context c, String path) {
        try {
            return Typeface.createFromAsset(c.getAssets(), path);
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "lettertype", e);
            return Typeface.DEFAULT_BOLD;
        }
    }

    static void faces(Typeface b, Typeface m) {
        bold = b;
        medium = m;
    }

    float scale() { return fs; }
    float dp(int px) { return px / d; }
    /** Hoeveel het grote getal meegroeit met de letters van de telefoon. */
    float big() { return sp(46) / d / 46; }
    float wide(String s, float size) { return pen(true, sp(size)).measureText(s) / d + 2; }

    /** Voor de smalle melding: past de naam niet, dan alleen de eerste woorden. "Rastkogel Panoramaabfahrt" wordt "Rastkogel". */
    String brief(String s, float size, float width) {
        Paint p = pen(true, sp(size) * 0.8f);
        if (s.isEmpty()) return s;
        String[] w = s.split(" ");
        int n = w.length;
        while (n > 1 && p.measureText(String.join(" ", java.util.Arrays.copyOf(w, n))) > width * d) n--;
        if (n == 1 && Character.isDigit(s.charAt(0))) return s; // "8er" zegt niets
        while (n > 1 && w[n - 1].length() < 3) n--; // niet eindigen op "am" of "6"
        return String.join(" ", java.util.Arrays.copyOf(w, n)).replaceAll(",$", "");
    }

    /** Hoe groter de letters van de telefoon, hoe minder we ze nog vergroten als ze al groot zijn. */
    private float sp(float size) { return size * (size > 20 ? 1 + (fs - 1) * 0.3f : fs) * d; }

    private Paint pen(boolean b, float px) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        p.setTypeface(b ? bold : medium);
        p.setTextSize(px);
        p.setColor(Color.BLACK);
        return p;
    }

    private Bitmap mask(float w, float h) {
        return Bitmap.createBitmap(Math.max(1, (int) Math.ceil(w)), Math.max(1, (int) Math.ceil(h)), Bitmap.Config.ALPHA_8);
    }

    // ------------------------------------------------------------------ tekst

    /** Tekst die altijd past: eerst over meer regels, dan tot 75% kleiner, en pas als dat niet helpt met een puntje. */
    Bitmap text(String s, float size, boolean b, float width, int lines) {
        float w = width * d, px = sp(size);
        Paint p = pen(b, px);
        List<String> l = wrap(s, p, w);
        for (float f = 0.96f; l.size() == 2 && lines > 1 && f > 0.83f; f -= 0.04f) { // iets kleiner op één regel is rustiger dan twee regels
            p.setTextSize(px * f);
            if (wrap(s, p, w).size() == 1) l = wrap(s, p, w);
        }
        if (l.size() > 1) p.setTextSize(px);
        for (float f = 0.95f; l.size() > lines && f > 0.74f; f -= 0.05f) {
            p.setTextSize(px * f);
            l = wrap(s, p, w);
        }
        if (l.size() > lines) {
            StringBuilder rest = new StringBuilder();
            for (int i = lines - 1; i < l.size(); i++) rest.append(rest.length() == 0 ? "" : " ").append(l.get(i));
            l = new ArrayList<>(l.subList(0, lines - 1));
            while (rest.length() > 1 && p.measureText(rest + "…") > w) rest.setLength(rest.length() - 1);
            l.add(rest.toString().trim() + "…");
        }
        float max = 1, h = p.getTextSize() * 1.18f;
        for (String x : l) max = Math.max(max, Math.min(w, p.measureText(x)));
        Bitmap m = mask(max + d, h * l.size() + 0.08f * p.getTextSize());
        Canvas c = new Canvas(m);
        for (int i = 0; i < l.size(); i++) c.drawText(l.get(i), 0, h * i + p.getTextSize() * 0.94f, p);
        return m;
    }

    private static List<String> wrap(String s, Paint p, float w) {
        List<String> out = new ArrayList<>();
        String line = "";
        for (String word : s.split(" ")) {
            String next = line.isEmpty() ? word : line + ' ' + word;
            if (p.measureText(next) <= w) {
                line = next;
                continue;
            }
            if (!line.isEmpty()) out.add(line);
            while (p.measureText(word) > w && word.length() > 4) { // lange Duitse naam: afbreken, liefst voor -abfahrt of -bahn
                int cut = p.breakText(word, true, w - p.measureText("-"), null);
                for (String t : new String[]{"abfahrt", "sesselbahn", "bahn", "express", "lift"}) {
                    int i = word.toLowerCase().lastIndexOf(t);
                    if (i > 3 && i <= cut) {
                        cut = i;
                        break;
                    }
                }
                out.add(word.substring(0, Math.max(1, cut)) + "-");
                word = word.substring(Math.max(1, cut));
            }
            line = word;
        }
        if (!line.isEmpty() || out.isEmpty()) out.add(line);
        return out;
    }

    /** Groot getal met kleine eenheid erachter, bijgesneden op de letters zelf. */
    Bitmap number(String big, String unit, float size, float width) {
        Paint p = pen(true, sp(size)), u = pen(true, sp(size * 0.46f));
        p.setLetterSpacing(-0.03f);
        float gap = unit.isEmpty() ? 0 : size * 0.1f * d, w = p.measureText(big) + gap + u.measureText(unit);
        if (w > width * d) {
            float f = width * d / w;
            p.setTextSize(p.getTextSize() * f);
            u.setTextSize(u.getTextSize() * f);
            gap *= f;
            w = width * d;
        }
        float cap = p.getTextSize() * 0.72f, below = p.getTextSize() * 0.14f; // ruimte voor een komma, g of j
        Bitmap m = mask(w + d, cap + below + d);
        Canvas c = new Canvas(m);
        c.drawText(big, 0, cap + d / 2, p);
        c.drawText(unit, p.measureText(big) + gap, cap + d / 2, u);
        return m;
    }

    // ------------------------------------------------------------------ bordje, pijl, balk

    static int color(String c) {
        switch (c) {
            case "blauw": return 0xFF0B6BD3;
            case "rood": return 0xFFDB1F26;
            case "zwart": return Look.BLACK;
            case "route": return 0xFF6B4FA0;
            default: return c.startsWith("lift") ? 0xFFBDBDBD : 0xFF8A8A8A;
        }
    }

    /** Pistebordje: nummer op de kleur van de piste, wit randje, zwarte lijn eromheen. Zonder nummer een bergtop, bij een lift zijn icoon. */
    Bitmap badge(Context x, String color, String num, float height) {
        float h = height * d * Math.min(1.15f, fs), in = 1.2f * d, wh = 1.8f * d;
        boolean lift = color.startsWith("lift");
        Paint p = pen(true, h * 0.62f);
        float w = lift || num.isEmpty() ? h * 1.25f : Math.max(h * 1.2f, p.measureText(num) + h * 0.52f);
        Bitmap b = Bitmap.createBitmap((int) Math.ceil(w), (int) Math.ceil(h), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.drawColor(Look.BLACK);
        p.setColor(Color.WHITE);
        c.drawRect(in, in, w - in, h - in, p);
        if (lift) {
            android.graphics.drawable.Drawable i = x.getDrawable(NoteView.icon(color)).mutate();
            i.setTint(Look.BLACK);
            float s = h - 2 * in - 2 * d;
            i.setBounds(Math.round((w - s) / 2), Math.round((h - s) / 2), Math.round((w + s) / 2), Math.round((h + s) / 2));
            i.draw(c);
            return b;
        }
        p.setColor(color(color));
        c.drawRect(in + wh, in + wh, w - in - wh, h - in - wh, p);
        p.setColor(Color.WHITE);
        if (num.isEmpty()) {
            Path t = new Path();
            t.moveTo(w / 2, h * 0.27f);
            t.lineTo(w / 2 + h * 0.28f, h * 0.73f);
            t.lineTo(w / 2 - h * 0.28f, h * 0.73f);
            t.close();
            c.drawPath(t, p);
        } else c.drawText(num, (w - p.measureText(num)) / 2, h * 0.722f, p);
        return b;
    }

    /** Pijl naar het begin, op de kaart: het noorden is boven, met een streepje N. */
    Bitmap compass(double deg, float size) {
        float s = size * d, k = s / 48;
        Bitmap m = mask(s, s);
        Canvas c = new Canvas(m);
        Paint t = pen(true, 10 * k);
        t.setTextAlign(Paint.Align.CENTER);
        c.drawText("N", s / 2, 8 * k, t);
        c.rotate((float) deg, s / 2, s / 2 + 3 * k);
        Paint p = line(5.5f * k);
        Path a = new Path();
        a.moveTo(24 * k, 42 * k);
        a.lineTo(24 * k, 16 * k);
        a.moveTo(14 * k, 25 * k);
        a.lineTo(24 * k, 15 * k);
        a.lineTo(34 * k, 25 * k);
        c.drawPath(a, p);
        return m;
    }

    private Paint line(float w) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(w);
        p.setStrokeCap(Paint.Cap.SQUARE);
        p.setStrokeJoin(Paint.Join.MITER);
        p.setColor(Color.BLACK);
        return p;
    }

    /** Balk over de volle breedte. {baan, vulling} */
    Bitmap[] bar(double part, float width) {
        float w = width * d, h = 8 * d;
        Bitmap a = mask(w, h), b = mask(w, h);
        Paint p = new Paint();
        new Canvas(a).drawRect(0, 0, w, h, p);
        new Canvas(b).drawRect(0, 0, (float) Math.max(0.01, Math.min(1, part)) * w, h, p);
        return new Bitmap[]{a, b};
    }

    /** Hooguit drie korte teksten: links, midden, rechts. Past het niet naast elkaar, dan iets kleiner of op twee regels. */
    Bitmap foot(List<String> l, float width) {
        float w = width * d, gap = 8 * d;
        Paint p = pen(false, sp(12.5f));
        float need = 0;
        for (float f = 1; f > 0.8f; f -= 0.04f) {
            p.setTextSize(sp(12.5f) * f);
            need = gap * (l.size() - 1);
            for (String s : l) need += p.measureText(s);
            if (need <= w) break;
        }
        float h = p.getTextSize() * 1.22f;
        if (need > w) {
            p.setTextSize(sp(12.5f));
            h = p.getTextSize() * 1.22f;
            List<String> rows = new ArrayList<>();
            for (String s : l) { // zoveel mogelijk op één regel
                String was = rows.isEmpty() ? "" : rows.get(rows.size() - 1), both = was + ", " + s;
                if (!was.isEmpty() && p.measureText(both) <= w) rows.set(rows.size() - 1, both);
                else rows.addAll(wrap(s, p, w));
            }
            Bitmap m = mask(w, h * rows.size());
            for (int i = 0; i < rows.size(); i++) new Canvas(m).drawText(rows.get(i), 0, h * i + p.getTextSize() * 0.96f, p);
            return m;
        }
        Bitmap m = mask(w, h);
        Canvas c = new Canvas(m);
        float x = 0, space = l.size() < 2 ? 0 : (w - need) / (l.size() - 1) + gap;
        for (String s : l) {
            c.drawText(s, x, p.getTextSize() * 0.96f, p);
            x += p.measureText(s) + space;
        }
        return m;
    }

    // ------------------------------------------------------------------ cijfers en hoogteprofiel

    /** Cijfers naast elkaar, omschrijving eronder. {getallen, omschrijvingen} */
    Bitmap[] stats(List<String[]> l, float width) {
        float w = width * d, gap = 9 * d;
        Paint p = pen(true, sp(20)), t = pen(false, sp(12));
        p.setLetterSpacing(-0.03f);
        float need = 0;
        float[] cell = new float[l.size()];
        for (int shrink = 0; shrink < 34; shrink++) { // samen op één regel, desnoods iets kleiner
            need = -gap;
            for (int i = 0; i < cell.length; i++) need += (cell[i] = Math.max(p.measureText(l.get(i)[0]), t.measureText(l.get(i)[1]))) + gap;
            if (need <= w) break;
            p.setTextSize(p.getTextSize() * 0.97f);
            t.setTextSize(t.getTextSize() * 0.97f);
            gap *= 0.97f;
        }
        gap += cell.length < 2 ? 0 : Math.max(0, w - need) / (cell.length - 1);
        if (cell.length < 4) gap = Math.min(gap, 36 * d);
        float base = p.getTextSize() * 0.76f, low = base + t.getTextSize() * 1.3f, h = low + t.getTextSize() * 0.3f, x = 0;
        Bitmap a = mask(w, h), b = mask(w, h);
        Canvas ca = new Canvas(a), cb = new Canvas(b);
        for (int i = 0; i < cell.length; i++) {
            ca.drawText(l.get(i)[0], x, base, p);
            cb.drawText(l.get(i)[1], x, low, t);
            x += cell[i] + gap;
        }
        return new Bitmap[]{a, b};
    }

    /** Hoogteprofiel van vandaag, tot nu. {vlak, lijn} */
    Bitmap[] profile(List<float[]> l, float width, float height) {
        float w = width * d, h = height * d, pad = 1.5f * d;
        float lo = 1e9f, hi = -1e9f, end = l.get(l.size() - 1)[0], from = l.get(0)[0];
        for (float[] q : l) {
            lo = Math.min(lo, q[1]);
            hi = Math.max(hi, q[1]);
        }
        float span = Math.max(150, hi - lo);
        Path area = new Path(), line = new Path();
        for (int i = 0; i < l.size(); i++) {
            float[] q = l.get(i);
            float x = pad + (q[0] - from) / Math.max(1, end - from) * (w - 2 * pad), y = h - 4 * d - (q[1] - lo) / span * (h - 4 * d - 2 * pad);
            if (i == 0) {
                area.moveTo(x, h);
                line.moveTo(x, y);
            } else line.lineTo(x, y);
            area.lineTo(x, y);
        }
        area.lineTo(w - pad, h);
        area.close();
        Bitmap a = mask(w, h), b = mask(w, h);
        Paint s = line(1.7f * d);
        s.setStrokeJoin(Paint.Join.ROUND);
        new Canvas(a).drawPath(area, new Paint(Paint.ANTI_ALIAS_FLAG));
        new Canvas(b).drawPath(line, s);
        return new Bitmap[]{a, b};
    }

    // ------------------------------------------------------------------ kaartstrook

    /** Pisten, liften, de route of je spoor, en jij. Rijrichting naar rechts. Kleur zonder doorzichtigheid: 2 bytes per punt. */
    Bitmap map(Strip s, Terrain ter, Names names, float width, float height) {
        int w = Math.round(width * d), h = Math.round(height * d);
        float k = (float) (w / s.span), cx = (float) (s.me * w), cy = h / 2f;
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.RGB_565);
        Canvas c = new Canvas(b);
        c.drawColor(0xFFE4EBF1);
        Paint p = line(3.2f * d);
        p.setStrokeCap(Paint.Cap.ROUND);
        double r = s.span * Math.max(s.me, 1 - s.me) + 50;
        ter.each(s.x, s.y, r, Terrain.RUN, (line, x1, y1, x2, y2) -> {
            Names.Name n = names.get(line);
            p.setColor(color(n == null ? "" : n.kind));
            seg(c, p, s, k, cx, cy, x1, y1, x2, y2);
        });
        p.setColor(0xFF333333);
        p.setStrokeWidth(1.6f * d);
        p.setStrokeCap(Paint.Cap.BUTT);
        Map<Integer, Path> lifts = new HashMap<>();
        ter.each(s.x, s.y, r, Terrain.LIFT, (line, x1, y1, x2, y2) -> {
            Path q = lifts.get(line);
            if (q == null) lifts.put(line, q = new Path());
            double[] u = s.at(x1, y1), v = s.at(x2, y2);
            q.moveTo(cx + (float) u[0] * k, cy - (float) u[1] * k);
            q.lineTo(cx + (float) v[0] * k, cy - (float) v[1] * k);
        });
        p.setPathEffect(new DashPathEffect(new float[]{6 * d, 3.5f * d}, 0));
        for (Path q : lifts.values()) c.drawPath(q, p);
        Path way = new Path();
        for (int i = 0; i < s.line.size(); i++) {
            double[] u = s.at(s.line.get(i)[0], s.line.get(i)[1]);
            if (i == 0) way.moveTo(cx + (float) u[0] * k, cy - (float) u[1] * k);
            else way.lineTo(cx + (float) u[0] * k, cy - (float) u[1] * k);
        }
        Paint q = line(8.5f * d);
        q.setStrokeJoin(Paint.Join.ROUND);
        q.setStrokeCap(Paint.Cap.ROUND);
        q.setColor(Look.BLACK);
        c.drawPath(way, q);
        q.setStrokeWidth(5.2f * d);
        q.setColor(Look.LIME);
        c.drawPath(way, q);
        if (s.turn != null) {
            double[] u = s.at(s.turn[0], s.turn[1]);
            float x = cx + (float) u[0] * k, y = Math.max(4 * d, Math.min(h - 4 * d, cy - (float) u[1] * k));
            Paint f = new Paint(Paint.ANTI_ALIAS_FLAG);
            f.setColor(Look.BLACK);
            c.drawCircle(x, y, 6.5f * d, f);
            f.setColor(Color.WHITE);
            c.drawCircle(x, y, 3.8f * d, f);
        }
        Path me = new Path();
        me.moveTo(cx + 13 * d, cy);
        me.lineTo(cx - 9 * d, cy - 9 * d);
        me.lineTo(cx - 4.5f * d, cy);
        me.lineTo(cx - 9 * d, cy + 9 * d);
        me.close();
        q.setStrokeWidth(4 * d);
        q.setStrokeJoin(Paint.Join.MITER);
        q.setColor(Look.BLACK);
        c.drawPath(me, q);
        Paint f = new Paint(Paint.ANTI_ALIAS_FLAG);
        f.setColor(Look.LIME);
        c.drawPath(me, f);
        Paint t = pen(false, 9 * d);
        String by = "© OpenStreetMap";
        float tw = t.measureText(by);
        f.setColor(0xFFFFFFFF);
        c.drawRect(w - tw - 6 * d, h - 12.5f * d, w, h, f);
        c.drawText(by, w - tw - 3 * d, h - 3.2f * d, t);
        return b;
    }

    private static void seg(Canvas c, Paint p, Strip s, float k, float cx, float cy, float x1, float y1, float x2, float y2) {
        double[] u = s.at(x1, y1), v = s.at(x2, y2);
        c.drawLine(cx + (float) u[0] * k, cy - (float) u[1] * k, cx + (float) v[0] * k, cy - (float) v[1] * k, p);
    }
}

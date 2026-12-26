package nl.ltechconsultancy.firn;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RemoteViews;
import android.widget.TextView;

import app.cash.paparazzi.*;
import com.android.ide.common.rendering.api.SessionParams;
import com.android.resources.*;
import net.bytebuddy.ByteBuddy;
import net.bytebuddy.agent.ByteBuddyAgent;
import net.bytebuddy.asm.Advice;
import net.bytebuddy.dynamic.loading.ClassReloadingStrategy;
import net.bytebuddy.matcher.ElementMatchers;

import java.io.File;
import java.util.*;

/**
 * De echte melding, getekend door layoutlib van Android 16: onze NoteView, het echte sjabloon van Android en echte RemoteViews.
 * Nagemaakt is alleen de kaart eromheen, de achtergrond en de klok. HyperOS tekent zijn eigen kaart, dus daar wijken randen en knoppen af.
 */
public class Beeld {
    static final float FONT = Float.parseFloat(System.getProperty("letter", "1"));
    static String out, only;
    static boolean live;

    public static Drawable icon(Icon i, Context c) { return i == null ? null : i.getType() == Icon.TYPE_RESOURCE ? c.getDrawable(i.getResId()) : i.loadDrawable(c); }
    public static class Font { @Advice.OnMethodEnter static void in(@Advice.Argument(value = 0, readOnly = false) String n) { if (n != null && n.startsWith("variable-")) n = n.contains("emphasized") || n.contains("title") ? "sans-serif-medium" : "sans-serif"; } }
    public static class Pic {
        @Advice.OnMethodEnter(skipOn = Advice.OnNonDefaultValue.class) static Drawable in(@Advice.Argument(0) Icon i, @Advice.Argument(1) Context c) { return Beeld.icon(i, c); }
        @Advice.OnMethodExit static void out(@Advice.Enter Drawable d, @Advice.Return(readOnly = false) Drawable r) { if (d != null) r = d; }
    }
    public static class PicId {
        @Advice.OnMethodEnter(skipOn = Advice.OnNonDefaultValue.class) static Drawable in(@Advice.Argument(0) int i, @Advice.Argument(1) Context c) { return i == 0 ? null : c.getDrawable(i); }
        @Advice.OnMethodExit static void out(@Advice.Enter Drawable d, @Advice.Return(readOnly = false) Drawable r) { if (d != null) r = d; }
    }

    /** Een kopie van RemoteViews gaat via Parcel, en die is in layoutlib leeg: de opdrachten gewoon overnemen. */
    public static class Copy {
        @SuppressWarnings({"unchecked", "rawtypes"})
        @Advice.OnMethodExit static void out(@Advice.Argument(0) RemoteViews src, @Advice.FieldValue(value = "mActions", readOnly = false) ArrayList mine) {
            try {
                java.lang.reflect.Field f = RemoteViews.class.getDeclaredField("mActions");
                f.setAccessible(true);
                ArrayList a = (ArrayList) f.get(src);
                mine = a == null ? null : new ArrayList(a);
            } catch (ReflectiveOperationException e) { throw new RuntimeException(e); }
        }
    }

    /** Vier dingen die layoutlib buiten Android Studio niet kan: twee manieren om een icoon te laden, en de nieuwe namen van lettertypen, en RemoteViews kopiëren. */
    static void patch() {
        ByteBuddyAgent.install();
        ClassReloadingStrategy how = ClassReloadingStrategy.fromInstalledAgent();
        ClassLoader l = Beeld.class.getClassLoader();
        new ByteBuddy().redefine(RemoteViews.class).visit(Advice.to(Copy.class).on(ElementMatchers.isConstructor().and(ElementMatchers.takesArguments(RemoteViews.class)))).make().load(l, how);
        new ByteBuddy().redefine(com.android.layoutlib.bridge.impl.ResourceHelper.class).visit(Advice.to(Font.class).on(ElementMatchers.named("getFont").and(ElementMatchers.takesArgument(0, String.class)))).make().load(l, how);
        new ByteBuddy().redefine(com.android.internal.widget.LocalImageResolver.class).visit(Advice.to(Pic.class).on(ElementMatchers.named("resolveImage").and(ElementMatchers.takesArgument(0, Icon.class))))
                .visit(Advice.to(PicId.class).on(ElementMatchers.named("resolveImage").and(ElementMatchers.takesArguments(int.class, Context.class, int.class, int.class)))).make().load(l, how);
    }

    static final NoteView.Taps TAPS = new NoteView.Taps() {
        public PendingIntent open() { return tap(); }
        public PendingIntent act(String a) { return tap(); }
    };
    static PendingIntent tap() {
        try {
            Object s = java.lang.reflect.Proxy.newProxyInstance(Beeld.class.getClassLoader(), new Class[]{Class.forName("android.content.IIntentSender")}, (p, m, a) -> m.getName().equals("asBinder") ? new android.os.Binder() : m.getName().equals("equals") ? p == a[0] : m.getName().equals("hashCode") ? 1 : null);
            for (java.lang.reflect.Constructor<?> k : PendingIntent.class.getDeclaredConstructors()) if (k.getParameterCount() == 1 && k.getParameterTypes()[0].getSimpleName().equals("IIntentSender")) { k.setAccessible(true); return (PendingIntent) k.newInstance(s); }
        } catch (ReflectiveOperationException e) { throw new RuntimeException(e); }
        return null;
    }

    static View card(Context c, RemoteViews v, boolean dark, float d) {
        boolean plain = Boolean.getBoolean("kaal"); // een telefoon die de kleur van het vlak negeert

        FrameLayout f = new FrameLayout(c);
        GradientDrawable g = new GradientDrawable();
        g.setColor(plain || live ? dark ? 0xFF1E1F22 : 0xFFFDFDFE : look.bg);
        g.setCornerRadius(26 * d);
        f.setBackground(g);
        f.setClipToOutline(true);
        View in = v.apply(c, f);
        in.measure(View.MeasureSpec.makeMeasureSpec((int) (362 * d), View.MeasureSpec.EXACTLY), 0);
        System.out.println("HOOG " + Math.round(in.getMeasuredHeight() / d) + " dp");
        f.addView(in);
        return f;
    }

    static TextView label(Context c, String s, float size, int color, boolean light) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(size / FONT);
        t.setTextColor(color);
        t.setTypeface(Typeface.create(light ? "sans-serif-light" : "sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    static void shot(Environment env, boolean dark, String name, java.util.function.Function<Context, View> make) {
        SnapshotHandler h = new SnapshotHandler() {
            public FrameHandler newFrameHandler(Snapshot s, int n, int f) {
                return new FrameHandler() {
                    public void handle(java.awt.image.BufferedImage i) { try { javax.imageio.ImageIO.write(i, "png", new File(out, name + (dark ? "-donker" : "") + ".png")); } catch (java.io.IOException e) { throw new RuntimeException(e); } }
                    public void close() {}
                };
            }
            public void close() {}
        };
        DeviceConfig p6 = DeviceConfig.PIXEL_6; // maten van de Xiaomi 15T: 1280 x 2772 op 3,25
        DeviceConfig dev = new DeviceConfig(2772, 1280, 520, 520, p6.getOrientation(), p6.getUiMode(), dark ? NightMode.NIGHT : NightMode.NOTNIGHT, Density.create(520), FONT, p6.getLayoutDirection(), "nl", p6.getRatio(), p6.getSize(),
                p6.getKeyboard(), p6.getTouchScreen(), p6.getKeyboardState(), p6.getSoftButtons(), p6.getNavigation(), p6.getScreenRound(), p6.getReleased());
        Paparazzi p = new Paparazzi(env, dev, dark ? "android:Theme.DeviceDefault" : "android:Theme.DeviceDefault.Light", SessionParams.RenderingMode.SHRINK, false, 0.0, h);
        p.setup(new TestName("x", "S", "t"));
        try { p.snapshot(make.apply(p.getContext()), name, 0L); } finally { p.teardown(); p.close(); }
    }

    static View column(Context c, boolean dark, boolean lock, List<View> cards, List<String> names) {
        float d = c.getResources().getDisplayMetrics().density;
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding((int) (16 * d), (int) (18 * d), (int) (16 * d), (int) (18 * d));
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, lock ? dark ? new int[]{0xFF05070A, 0xFF10202E, 0xFF0B0D10} : new int[]{0xFF6E8CA3, 0xFFB9C7D2, 0xFFF3F6F8} : dark ? new int[]{0xFF0C0D0F, 0xFF0C0D0F} : new int[]{0xFFD9DEE4, 0xFFD9DEE4});
        l.setBackground(bg);
        if (lock) {
            TextView k = label(c, "10:42", 78, Color.WHITE, true), day = label(c, "zaterdag 26 december", 17, Color.WHITE, false);
            for (TextView t : new TextView[]{k, day}) { t.setGravity(Gravity.CENTER); l.addView(t, new LinearLayout.LayoutParams(-1, -2)); }
            l.addView(new View(c), new LinearLayout.LayoutParams(-1, (int) (26 * d)));
        }
        for (int i = 0; i < cards.size(); i++) {
            if (names != null) l.addView(label(c, names.get(i), 12, dark ? 0xFF8E9299 : 0xFF5E656E, false));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
            p.topMargin = (int) (4 * d);
            p.bottomMargin = (int) (12 * d);
            l.addView(cards.get(i), p);
        }
        l.setLayoutParams(new ViewGroup.LayoutParams(c.getResources().getDisplayMetrics().widthPixels, -2));
        l.setMinimumWidth(c.getResources().getDisplayMetrics().widthPixels);
        return l;
    }

    static Terrain ter;
    static Names names;
    static Look look;

    static Notification.Builder make(Context c, Note n, boolean live) {
        NoteArt.faces(Typeface.createFromFile(System.getProperty("fonts") + "/space_grotesk_bold.ttf"), Typeface.createFromFile(System.getProperty("fonts") + "/space_grotesk_medium.ttf"));
        n.example = false;
        Notification.Builder b = NoteView.builder(c, "x", n, look, ter, names, !Boolean.getBoolean("compact"), live, TAPS);
        b.setFlag(Notification.FLAG_FOREGROUND_SERVICE, true); // zo plaatst Android hem ook: dan mag het hele vlak in kleur
        return b;
    }

    public static void main(String[] a) throws Exception {
        String res = a[0];
        out = a[1];
        only = a.length > 2 ? a[2] : "";
        patch();
        Environment env = new Environment(out, "nl.ltechconsultancy.firn", 36, List.of("nl.ltechconsultancy.firn"), List.of(res), List.of(), List.of(), List.of(), List.of());
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Vienna"));
        long now = Long.parseLong(System.getProperty("nu", "1798278120000"));
        ter = Terrain.read(new java.io.FileInputStream(System.getProperty("data") + "/terrein.txt"));
        names = Names.read(new java.io.FileInputStream(System.getProperty("data") + "/namen.txt"));
        List<String> want = only.isEmpty() ? null : Arrays.asList(only.split(","));
        List<String> looks = Arrays.asList(System.getProperty("stijl", "zwart,lime,kaart").split(","));
        for (Look l : Look.ALL) if (looks.contains(l.key)) for (boolean dark : new boolean[]{false, true}) {
            look = l;
            int nr = 150;
            for (Map.Entry<String, Note> e : NoteDemo.all(ter, names, now).entrySet()) {
                Note n = e.getValue();
                String name = nr++ + "-melding-" + e.getKey();
                if (want != null && !want.contains(e.getKey())) continue;
                shot(env, dark, name + "-" + l.key, c -> { float d = c.getResources().getDisplayMetrics().density; Notification.Builder b = make(c, n, false); return column(c, dark, true, List.of(card(c, b.createBigContentView(), dark, d), card(c, b.createContentView(), dark, d)), null); });
                if (n.nav() && l == Look.ZWART) {
                    live = true;
                    shot(env, dark, name + "-live", c -> { float d = c.getResources().getDisplayMetrics().density; return column(c, dark, false, List.of(card(c, make(c, n, true).createBigContentView(), dark, d)), List.of("Live Update, Android 16. In de statusbalk: " + n.chip)); });
                    live = false;
                }
                System.out.println("OK " + name + " " + l.key + (dark ? " donker" : ""));
            }
        }
        System.exit(0);
    }
}

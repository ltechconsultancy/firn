package nl.ltechconsultancy.firn;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.util.Log;
import android.view.View;
import android.view.WindowInsetsController;
import android.webkit.WebView;

/**
 * Weergave: volg telefoon, licht of donker. De keuze staat hier, want achtergrond en balken zijn er eerder dan de pagina.
 * De pagina beslist zelf over haar kleuren (web/js/thema.js) en hangt niet af van prefers-color-scheme in de WebView.
 */
final class Theme {
    static final String AUTO = "auto", LIGHT = "light", DARK = "dark";
    private static final String KEY = "theme";

    private Theme() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("ui", Context.MODE_PRIVATE);
    }

    static String mode(Context c) {
        String m = prefs(c).getString(KEY, AUTO);
        return LIGHT.equals(m) || DARK.equals(m) ? m : AUTO;
    }

    static boolean save(Context c, String mode) {
        if (!AUTO.equals(mode) && !LIGHT.equals(mode) && !DARK.equals(mode)) return false;
        prefs(c).edit().putString(KEY, mode).apply();
        return true;
    }

    /** Wat Android nu voor deze app aanhoudt. Bij 'volg telefoon' is dat de stand van de telefoon. */
    static boolean night(Context c) {
        return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    static boolean dark(Context c) {
        String m = mode(c);
        return DARK.equals(m) || AUTO.equals(m) && night(c);
    }

    /** Vanaf Android 12 onthoudt het systeem de keuze ook: nodig voor het opstartscherm. Op 10 en 11 volgt alleen dat scherm de telefoon. */
    static void tell(Context c) {
        if (Build.VERSION.SDK_INT < 31 || !prefs(c).contains(KEY)) return;
        String m = mode(c);
        try {
            c.getSystemService(UiModeManager.class).setApplicationNightMode(DARK.equals(m) ? UiModeManager.MODE_NIGHT_YES
                    : LIGHT.equals(m) ? UiModeManager.MODE_NIGHT_NO : UiModeManager.MODE_NIGHT_AUTO); // AUTO = weer de telefoon volgen
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "weergave", e);
        }
    }

    /** Achtergrond en pictogrammen in de balken. Met vaste kleuren, los van welke resources Android net geladen heeft. */
    @SuppressWarnings("deprecation")
    static void paint(Activity a, View root, WebView web) {
        boolean dark = dark(a);
        int bg = dark ? 0xFF0A0A0A : 0xFFFAFAFA;
        a.getWindow().setBackgroundDrawable(new ColorDrawable(bg));
        root.setBackgroundColor(bg);
        if (web != null) web.setBackgroundColor(bg);
        View decor = a.getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController i = a.getWindow().getInsetsController();
            int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (i != null) i.setSystemBarsAppearance(dark ? 0 : bars, bars);
        } else {
            int bars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR, f = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(dark ? f & ~bars : f | bars);
        }
    }

    static int dialog(Context c) {
        return dark(c) ? R.style.DialogDark : R.style.DialogLight;
    }
}

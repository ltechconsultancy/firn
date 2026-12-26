package nl.ltechconsultancy.firn;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Knop Ververs in de melding: de liftstatus ophalen zonder de app te openen. Een onzichtbare pagina (web/ververs.html) draait dezelfde code als de
 * knop in de app en deelt de opslag, dus ook dezelfde grenzen: LiftRadar één keer per uur per bestand, een pagina van een skigebied één keer per minuut.
 * Alleen main thread, hooguit één tegelijk, na afloop meteen weer weg.
 */
final class Refresher {
    private static final long LIMIT_MS = 45_000;
    private static Refresher busy;

    private final Context c;
    private WebView web;
    private final Runnable late = () -> end("");

    private Refresher(Context c) { this.c = c; }

    static void start(Context c, String area, boolean hand) {
        Rec.MAIN.post(() -> {
            if (busy != null) return;
            busy = new Refresher(c.getApplicationContext());
            if (hand) say("Even kijken...");
            try {
                busy.open(area, hand);
            } catch (RuntimeException e) { // WebView wordt net bijgewerkt
                Log.w(Rec.TAG, "ververs", e);
                busy.end(hand ? "Ophalen lukte niet" : "");
            }
        });
    }

    private static void say(String s) {
        Rec.board.busy = s;
        Rec.note(true);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open(String area, boolean hand) {
        web = new WebView(c);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Js(), "FirnNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return MainActivity.serve(c, r); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                end("");
                return true;
            }
        });
        web.resumeTimers(); // de app zet ze voor alle pagina's stil als hij uit beeld gaat
        web.loadUrl(Assets.ORIGIN + "/ververs.html#" + (hand ? "hand/" : "") + area.replaceAll("[^a-z]", ""));
        Rec.MAIN.postDelayed(late, LIMIT_MS);
    }

    private void end(String text) {
        if (busy != this) return;
        busy = null;
        Rec.MAIN.removeCallbacks(late);
        if (web != null) {
            if (!Rec.visible && !Rec.navigating) web.pauseTimers();
            web.destroy();
            web = null;
        }
        say(text);
        if (!text.isEmpty()) Rec.MAIN.postDelayed(() -> {
            if (busy == null) say("");
        }, 8000);
    }

    /** Wat live.js en melding.js nodig hebben, meer niet. */
    private final class Js {
        @JavascriptInterface public String page(String key) {
            String no = Bron.start(key, BuildInfo.VERSION, SystemClock.elapsedRealtime(), (k, ok, status) -> Rec.MAIN.post(() -> {
                if (web != null) web.evaluateJavascript("window.onFirnPage&&window.onFirnPage({key:'" + k + "',ok:" + ok + ",status:" + status + "})", null);
            }));
            return no == null ? "{\"ok\":true}" : "{\"ok\":false,\"reason\":\"" + no + "\"}";
        }

        @JavascriptInterface public String noteAreas(String text) {
            Rec.noteAreas(c, String.valueOf(text));
            return "{\"ok\":true}";
        }

        /** Klaar. text = kort waarom er niets nieuws is, of leeg. */
        @JavascriptInterface public void done(String text) {
            Rec.MAIN.post(() -> end(String.valueOf(text)));
        }
    }
}

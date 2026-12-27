package nl.ltechconsultancy.firn;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Eén WebView op https://firn.local/, alles uit de APK. */
public class MainActivity extends Activity {
    static final String EXTRA_STOP = "stop", EXTRA_DAY = "dag", EXTRA_GO_ON = "doorgaan";
    private static final int REQ_START = 1, REQ_GEO = 2, REQ_SETTINGS = 3, REQ_NOTIFY = 4;

    private static long crashWindow;
    private static int crashes;

    /** Alleen onze eigen pagina mag bij FirnNative (er wordt nooit ergens anders heen genavigeerd). */
    volatile boolean pageOk = true;

    private FrameLayout root;
    private WebView web;
    private DeviceCheck device;
    private Compass compass;
    private final Runnable onChange = () -> {
        Updater.get(this).recordingChanged(); // geen installatie zolang er opgenomen wordt
        event("state");
        if (Rec.fixes != null && !Rec.navigating) navigating(); // aanloop vanzelf afgelopen
    };
    private final Rec.Acts onAct = act -> js("window.onFirnNote&&window.onFirnNote('" + act + "')"); // vaste woorden uit NoteView
    private final Runnable onUpdate = () -> js("window.onFirnUpdate&&window.onFirnUpdate()");
    private int[] insets = new int[4]; // boven, rechts, onder, links in px
    private String perms = "";
    private boolean pendingStart, pendingAuto, askStop, askGoOn;
    private String openDay;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private AlertDialog stopDialog;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        edgeToEdge();

        root = new FrameLayout(this);
        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        root.addView(web);
        setContentView(root);
        Theme.paint(this, root, web);
        Theme.tell(this); // herstelt zichzelf als het systeem de keuze kwijt is
        root.setOnApplyWindowInsetsListener((v, in) -> {
            insets(in);
            // zelf verwerkt (--sat/--sab en padding): niet nog eens door de WebView
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets();
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        root.setForceDarkAllowed(false); // geen eigen donkere laag van de telefoon over onze kleuren
        web.setForceDarkAllowed(false);
        if (Build.VERSION.SDK_INT >= 33) s.setAlgorithmicDarkeningAllowed(false);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);

        compass = new Compass(this, (h, err) -> js(String.format(Locale.ROOT, "window.onFirnCompass&&window.onFirnCompass(%.1f,%d)", h, err)));
        device = new DeviceCheck(this, compass);
        web.addJavascriptInterface(new Bridge(this, device), "FirnNative");
        web.addJavascriptInterface(new MediaBridge(this), "FirnDeel"); // foto's en video's delen
        web.addJavascriptInterface(new Updater.Js(this), "FirnUpdate");
        web.setWebViewClient(client());
        Rec.acts = onAct;
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                geolocation(origin, cb);
            }

            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                return Chooser.show(MainActivity.this, cb);
            }
        });

        final Context app = getApplicationContext();
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                return serve(app, r);
            }
        });

        String url = saved == null ? null : saved.getString("url");
        if (saved == null) stopRequest(getIntent());
        web.loadUrl(url != null && url.startsWith(Assets.ORIGIN + "/") ? url
                : Assets.ORIGIN + "/index.html" + (openDay != null ? "#dag/" + openDay : ""));
        openDay = null;
    }

    // ------------------------------------------------------------------ pagina's

    private WebViewClient client() {
        return new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(MainActivity.this.getApplicationContext(), r);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (own(u)) return false;
                String scheme = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT);
                if (r.isForMainFrame() && (scheme.equals("https") || scheme.equals("http") || scheme.equals("mailto")
                        || scheme.equals("tel") || scheme.equals("geo"))) {
                    startSafely(new Intent(Intent.ACTION_VIEW, u));
                }
                return true;
            }

            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap favicon) {
                pageOk = own(Uri.parse(url));
                if (!pageOk) v.stopLoading();
                device.set(false);
                compass.want(Compass.MAP, false);
                endNavigation(); // de nieuwe pagina vraagt er zelf weer om
            }

            @Override public void onPageCommitVisible(WebView v, String url) {
                applyInsets();
            }

            @Override public void onPageFinished(WebView v, String url) {
                applyInsets();
            }

            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // zonder dit stopt de hele app, en daarmee de opname
                endNavigation();
                long now = System.currentTimeMillis();
                if (now - crashWindow > 60_000) {
                    crashWindow = now;
                    crashes = 0;
                }
                root.removeView(web);
                web.destroy();
                web = null;
                if (++crashes <= 3) {
                    recreate();
                } else {
                    Toast.makeText(MainActivity.this, "Het scherm blijft vastlopen. Open de app opnieuw.", Toast.LENGTH_LONG).show();
                    finish();
                }
                return true;
            }
        };
    }

    private static boolean own(Uri u) {
        return "https".equalsIgnoreCase(u.getScheme()) && Assets.HOST.equalsIgnoreCase(u.getHost());
    }

    /** firn.local komt uit de APK (nooit van het net); gewoon http wordt geweigerd. */
    static WebResourceResponse serve(Context app, WebResourceRequest r) {
        Uri u = r.getUrl();
        if ("http".equalsIgnoreCase(u.getScheme())) return error(403, "Forbidden");
        if (!Assets.HOST.equalsIgnoreCase(u.getHost())) return null;
        String path = own(u) ? u.getPath() : null;
        if (path != null && path.startsWith("/bron/")) { // pagina van een skigebied, als platte tekst: nooit als eigen pagina te openen
            byte[] b = Bron.take(path.substring(6));
            if (b == null) return error(404, "Not Found");
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-store");
            h.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse("text/plain", "utf-8", 200, "OK", h, new ByteArrayInputStream(b));
        }
        String asset = own(u) ? Assets.assetFor(u.getPath()) : null;
        if (asset == null) return error(404, "Not Found");
        try {
            InputStream in = app.getAssets().open(asset, AssetManager.ACCESS_STREAMING);
            String mime = Assets.mime(asset);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            if (mime.equals("text/html")) h.put("Content-Security-Policy", Assets.CSP);
            return new WebResourceResponse(mime, Assets.charset(mime), 200, "OK", h, in);
        } catch (IOException e) {
            return error(404, "Not Found");
        }
    }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, new HashMap<>(),
                new ByteArrayInputStream(new byte[0]));
    }

    private void js(String code) {
        if (web != null) web.evaluateJavascript(code, null);
    }

    private void event(String type) {
        js("window.onFirnEvent&&window.onFirnEvent({type:'" + type + "'})");
    }

    /** key komt uit de vaste lijst in Bron. */
    void fetched(String key, boolean ok, int status) {
        js("window.onFirnPage&&window.onFirnPage({key:'" + key + "',ok:" + ok + ",status:" + status + "})");
    }

    // ------------------------------------------------------------------ scherm

    @SuppressWarnings("deprecation")
    private void edgeToEdge() {
        Window w = getWindow();
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        w.setNavigationBarContrastEnforced(false);
        w.setStatusBarContrastEnforced(false);
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION); // licht of donker: Theme.paint
        }
    }

    /** Keuze Weergave gewijzigd in de pagina. */
    void theme() {
        Theme.paint(this, root, web);
        Theme.tell(this);
    }

    /** Licht of donker gewisseld, door de telefoon of door Theme.tell. De pagina blijft staan en krijgt het te horen. */
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        Theme.paint(this, root, web);
        js("window.onFirnTheme&&window.onFirnTheme(" + Theme.night(this) + ")");
    }

    @SuppressWarnings("deprecation")
    private void insets(WindowInsets in) {
        int top, right, bottom, left, keyboard = 0;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            top = i.top;
            right = i.right;
            bottom = i.bottom;
            left = i.left;
            if (in.isVisible(WindowInsets.Type.ime())) keyboard = in.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            top = in.getStableInsetTop();
            right = in.getStableInsetRight();
            bottom = in.getStableInsetBottom();
            left = in.getStableInsetLeft();
            if (in.getSystemWindowInsetBottom() > bottom) keyboard = in.getSystemWindowInsetBottom();
        }
        // toetsenbord open: WebView korter maken, dan is er onder niets meer vrij te houden
        root.setPadding(0, 0, 0, keyboard);
        insets = new int[]{top, right, keyboard > 0 ? 0 : bottom, left};
        applyInsets();
    }

    private void applyInsets() {
        float d = getResources().getDisplayMetrics().density;
        js(String.format(Locale.ROOT, "(function(s){s.setProperty('--sat','%.1fpx');s.setProperty('--sar','%.1fpx');"
                        + "s.setProperty('--sab','%.1fpx');s.setProperty('--sal','%.1fpx')})(document.documentElement.style)",
                insets[0] / d, insets[1] / d, insets[2] / d, insets[3] / d));
    }

    /** Kijkrichting voor de stip op de kaart: aan of uit, met de plek voor het echte noorden. */
    void compass(boolean on, double lat, double lon) {
        compass.place(lat, lon);
        compass.want(Compass.MAP, on);
    }

    void keepScreenOn(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override protected void onStart() {
        super.onStart();
        if (web != null) {
            web.resumeTimers();
            web.onResume();
        }
        Rec.visible(true); // de opname gaat weer elke seconde leveren
        Rec.listener = onChange;
        Updater.get(this).listener = onUpdate;
        device.visible(true);
        compass.visible(true);
        shown = true;
    }

    @Override protected void onResume() {
        super.onResume();
        Rec.resume(this);
        String p = "" + Rec.fine(this) + Rec.notifyOk(this) + Rec.unrestricted(this);
        if (!perms.isEmpty() && !perms.equals(p)) {
            event("permission");
            device.visible(true);
        }
        perms = p;
        if (askGoOn) {
            askGoOn = false;
            if (Rec.goOn(this) != null) Toast.makeText(this, "Doorgaan lukt niet. Start de opname zelf.", Toast.LENGTH_LONG).show();
        }
        event("state");
        if (openDay != null) js("location.hash='dag/" + openDay + "'");
        openDay = null;
        if (askStop) confirmStop();
        Updater.get(this).resumed(); // na "apps installeren" aanzetten: verder
    }

    @Override protected void onStop() {
        shown = false;
        device.visible(false);
        compass.visible(false);
        Rec.visible(false);
        if (!Rec.navigating) sleep();
        super.onStop();
    }

    /** Kaart, locatie en timers stil zolang niemand kijkt. */
    private void sleep() {
        if (Rec.listener == onChange) Rec.listener = null;
        if (web == null) return;
        web.onPause();
        web.pauseTimers(); // geldt voor alle WebViews, onStart zet ze altijd weer aan
    }

    // ------------------------------------------------------------------ navigeren

    private boolean shown;
    private final Rec.Fixes onFix = l -> {
        // tijd en plek van de meting zelf, op de main thread
        js(String.format(Locale.ROOT, "window.onFirnFix&&window.onFirnFix({t:%d,lat:%.7f,lon:%.7f,alt:%s,speed:%s,acc:%s,dir:%s,dirAcc:%s})",
                l.getTime(), l.getLatitude(), l.getLongitude(),
                l.hasAltitude() ? String.format(Locale.ROOT, "%.1f", l.getAltitude()) : "null",
                l.hasSpeed() ? String.format(Locale.ROOT, "%.2f", l.getSpeed()) : "null",
                l.hasAccuracy() ? String.format(Locale.ROOT, "%.1f", l.getAccuracy()) : "null",
                l.hasBearing() ? String.format(Locale.ROOT, "%.1f", l.getBearing()) : "null",
                l.hasBearingAccuracy() ? String.format(Locale.ROOT, "%.0f", l.getBearingAccuracyDegrees()) : "null"));
    };

    /** Bij aan- of uitzetten. Aan: de pagina loopt door met het scherm uit, dus ook haar proces niet laten opruimen. */
    void navigating() {
        boolean on = Rec.navigating && web != null;
        Rec.fixes = on ? onFix : null;
        if (web == null) return;
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !on);
        if (!on && !shown) sleep();
    }

    private void endNavigation() {
        if (!Rec.navigating) return;
        Rec.navigate(this, false);
        Speak.get(this).stop();
        navigating();
    }

    @Override protected void onDestroy() {
        if (stopDialog != null) stopDialog.dismiss();
        if (Rec.fixes == onFix) endNavigation();
        if (Rec.acts == onAct) Rec.acts = null;
        if (Rec.listener == onChange) Rec.listener = null;
        if (Updater.get(this).listener == onUpdate) Updater.get(this).listener = null;
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null && web.getUrl() != null) out.putString("url", web.getUrl());
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (web == null) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("!!(window.onFirnBack&&window.onFirnBack()===true)", r -> {
            if (!"true".equals(r)) moveTaskToBack(true);
        });
    }

    @Override protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request, code, data);
        if (request == Chooser.REQUEST) Chooser.result(this, code, data);
    }

    // ------------------------------------------------------------------ stoppen uit de melding

    private volatile String invite;

    /** De uitnodiging waarmee de app geopend is, één keer. */
    String invite() {
        String s = invite;
        invite = null;
        return s == null || s.length() > 500 ? "" : s;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        stopRequest(intent);
    }

    private void stopRequest(Intent i) {
        if (i == null) return;
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null && "firn".equals(i.getData().getScheme()) && "in".equals(i.getData().getHost())) {
            invite = i.getData().getQueryParameter("l"); // van buiten: de pagina controleert hem en vraagt of het mag
            i.setData(null);
            Rec.changed();
        }
        askStop |= i.getBooleanExtra(EXTRA_STOP, false);
        askGoOn |= i.getBooleanExtra(EXTRA_GO_ON, false);
        if (i.getBooleanExtra(EXTRA_DAY, false)) openDay = Rec.day(this);
        i.removeExtra(EXTRA_STOP);
        i.removeExtra(EXTRA_GO_ON);
        i.removeExtra(EXTRA_DAY);
    }

    private void confirmStop() {
        askStop = false;
        if (Rec.activeId(this) == null || (stopDialog != null && stopDialog.isShowing())) return;
        stopDialog = new AlertDialog.Builder(this, Theme.dialog(this))
                .setTitle("Opname stoppen?")
                .setMessage("Wat tot nu toe is opgenomen blijft bewaard.")
                .setPositiveButton("Stoppen", (d, w) -> Rec.stop(this))
                .setNegativeButton("Doorgaan", null)
                .create();
        stopDialog.setCanceledOnTouchOutside(false);
        stopDialog.show();
    }

    // ------------------------------------------------------------------ toestemmingen

    private SharedPreferences prefs() {
        return getSharedPreferences("ui", MODE_PRIVATE);
    }

    void requestAuto() {
        pendingAuto = true;
        askLocation();
    }

    void requestStart() {
        pendingStart = true;
        askLocation();
    }

    void askLocation() {
        List<String> p = new ArrayList<>();
        p.add(Manifest.permission.ACCESS_FINE_LOCATION);
        p.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        if (Build.VERSION.SDK_INT >= 33 && !Rec.notifyOk(this)) p.add(Manifest.permission.POST_NOTIFICATIONS);
        prefs().edit().putBoolean("askedLocation", true).putBoolean("askedNotify", true).apply();
        requestPermissions(p.toArray(new String[0]), REQ_START);
    }

    void askNotificationsOnce() {
        if (Build.VERSION.SDK_INT < 33 || Rec.notifyOk(this) || prefs().getBoolean("askedNotify", false)) return;
        prefs().edit().putBoolean("askedNotify", true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
    }

    /** Voorbeeld tonen zonder toestemming: eerst vragen, en na "niet meer vragen" naar de instellingen. */
    void askNotifications() {
        if (Build.VERSION.SDK_INT < 33 || prefs().getBoolean("askedNotify", false) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) openSettings("note");
        else {
            prefs().edit().putBoolean("askedNotify", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFY);
        }
    }

    private void geolocation(String origin, GeolocationPermissions.Callback cb) {
        if (!own(Uri.parse(origin))) {
            cb.invoke(origin, false, false);
        } else if (Rec.fine(this) || Rec.coarse(this)) {
            cb.invoke(origin, true, false);
        } else {
            geoOrigin = origin;
            geoCallback = cb;
            prefs().edit().putBoolean("askedLocation", true).apply();
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (geoCallback != null && (code == REQ_GEO || Rec.fine(this))) {
            geoCallback.invoke(geoOrigin, Rec.fine(this) || Rec.coarse(this), false);
            geoCallback = null;
        }
        // na onResume pas starten: een locatieservice mag alleen vanuit een zichtbare app
        Rec.MAIN.post(() -> {
            if (code == REQ_START && pendingStart) {
                pendingStart = false;
                if (Rec.fine(this)) Rec.start(this);
            }
            if (code == REQ_START && pendingAuto) {
                pendingAuto = false;
                if (Rec.fine(this)) Rec.setAuto(this, true);
            }
            event("permission");
            event("state");
            device.visible(true);
        });
    }

    // ------------------------------------------------------------------ instellingen

    private static boolean isXiaomi() {
        String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase(Locale.ROOT);
        return m.contains("xiaomi") || m.contains("poco") || m.contains("redmi");
    }

    boolean startSafely(Intent i) {
        try {
            startActivity(i);
            return true;
        } catch (RuntimeException e) { // geen app, of scherm niet toegankelijk
            Log.w(Rec.TAG, "openen", e);
            return false;
        }
    }

    private void appDetails() {
        startSafely(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    /** what = battery | autostart | location | voice | note | live | app */
    @SuppressLint("BatteryLife")
    void openSettings(String what) {
        switch (String.valueOf(what)) {
            case "battery":
                if (!Rec.unrestricted(this)) {
                    if (!startSafely(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + getPackageName())))) appDetails();
                } else if (!isXiaomi() || !startSafely(new Intent("miui.intent.action.HIDDEN_APPS_CONFIG_ACTIVITY")
                        .setComponent(new ComponentName("com.miui.powerkeeper",
                                "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
                        .putExtra("package_name", getPackageName())
                        .putExtra("package_label", getString(R.string.app_name)))) {
                    appDetails();
                }
                break;
            case "autostart":
                if (!isXiaomi() || !startSafely(new Intent().setComponent(new ComponentName("com.miui.securitycenter",
                        "com.miui.permcenter.autostart.AutoStartManagementActivity")))) appDetails();
                break;
            case "location":
                if (Rec.gpsOn(this) && !Rec.fine(this)) {
                    // eerst gewoon vragen; na "niet meer vragen" kan het alleen nog via de app-instellingen
                    if (prefs().getBoolean("askedLocation", false)
                            && !shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)) {
                        appDetails();
                    } else {
                        prefs().edit().putBoolean("askedLocation", true).apply();
                        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_SETTINGS);
                    }
                } else if (!startSafely(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))) {
                    appDetails();
                }
                break;
            case "voice": // Nederlandse stem kiezen of downloaden
                if (!startSafely(new Intent("com.android.settings.TTS_SETTINGS"))) startSafely(new Intent(Settings.ACTION_SETTINGS));
                break;
            case "note": { // op HyperOS staan hier ook "op vergrendelscherm tonen" en de vorm van de melding
                Intent app = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                if (!startSafely(app)) appDetails();
                break;
            }
            case "live":
                if (!startSafely(new Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS").putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()))) openSettings("note");
                break;
            default:
                appDetails();
        }
    }

    // ------------------------------------------------------------------ delen

    /** Bridge-thread: bestand klaarzetten, dan het deelmenu openen. */
    boolean share(String filename, String mime, String text) {
        if (filename == null || text == null) return false;
        String name = filename.replaceAll("[^A-Za-z0-9._ -]", "_").replaceAll("^\\.+", "");
        if (name.isEmpty()) name = "firn.txt";
        File dir = ShareProvider.dir(this);
        File[] old = dir.listFiles();
        if (old != null) {
            for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 24 * 3600_000L) f.delete();
        }
        try (FileOutputStream out = new FileOutputStream(new File(dir, name))) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w(Rec.TAG, "delen", e);
            return false;
        }
        Uri uri = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).appendPath(name).build();
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mime == null || mime.isEmpty() ? ShareProvider.mimeFor(name) : mime)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(name, uri));
        Intent chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        runOnUiThread(() -> startSafely(chooser));
        return true;
    }

    /** Tekst (de volglink) via het gewone deelmenu. */
    boolean shareText(String text) {
        if (text == null || text.isEmpty()) return false;
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        runOnUiThread(() -> startSafely(Intent.createChooser(send, null)));
        return true;
    }
}

package nl.ltechconsultancy.firn;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.webkit.ValueCallback;

import org.json.JSONException;
import org.json.JSONObject;

/** Foto of video kiezen voor <input type=file>. Firn leest alleen het gekozen bestand en vraagt geen toegang tot de galerij. */
final class Chooser {
    static final int REQUEST = 71;
    private static ValueCallback<Uri[]> waiting;
    private static volatile String last = "{}";

    private Chooser() {}

    static boolean show(Activity a, ValueCallback<Uri[]> cb) {
        give(null);
        waiting = cb;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*", "image/*"});
        try {
            a.startActivityForResult(i, REQUEST);
        } catch (ActivityNotFoundException e) {
            give(null);
        }
        return true;
    }

    static void result(Activity a, int code, Intent data) {
        Uri u = code == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (u == null || !"content".equals(u.getScheme())) {
            give(null);
            return;
        }
        last = about(a, u);
        give(new Uri[]{u});
    }

    /** Naam en tijden zoals de galerij ze kent; de WebView geeft alleen de naam door. */
    static String last() {
        return last;
    }

    private static String about(Activity a, Uri u) {
        JSONObject o = new JSONObject();
        try (Cursor c = a.getContentResolver().query(u, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                put(o, c, "name", "_display_name", 0);
                put(o, c, "taken", "datetaken", 1);
                put(o, c, "modified", "last_modified", 1);
                if (!o.has("modified")) put(o, c, "modified", "date_modified", 1000); // seconden
            }
        } catch (Exception e) { /* zonder deze gegevens werkt kiezen ook */ }
        return o.toString();
    }

    private static void put(JSONObject o, Cursor c, String k, String column, long times) throws JSONException {
        int i = c.getColumnIndex(column);
        if (i < 0 || c.isNull(i)) return;
        if (times == 0) o.put(k, c.getString(i));
        else if (c.getLong(i) > 0) o.put(k, c.getLong(i) * times);
    }

    private static void give(Uri[] u) {
        ValueCallback<Uri[]> cb = waiting;
        waiting = null;
        if (cb != null) cb.onReceiveValue(u);
    }
}

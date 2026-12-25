package nl.ltechconsultancy.firn;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/** window.FirnDeel: afbeeldingen en video's uit de pagina delen of bewaren, en de encoder van het toestel. Contract in het plan. */
final class MediaBridge {
    private static final String OK = "{\"ok\":true}", FAIL = "{\"ok\":false}";
    private static final long OLD = 24 * 3600_000L, FREE = 40L << 20;
    private final MainActivity a;
    private final Map<Integer, Item> items = new HashMap<>();
    private int next = 1;
    private Codec codec;

    private static final class Item {
        File f;
        String mime;
        OutputStream out;
    }

    MediaBridge(MainActivity a) {
        this.a = a;
    }

    // ------------------------------------------------------------------ bestanden

    @JavascriptInterface public String open(String name, String mime) {
        if (!a.pageOk || name == null) return FAIL;
        String n = name.replaceAll("[^A-Za-z0-9._-]", "-").replaceAll("^\\.+", "");
        if (!n.matches(".{1,120}\\.(png|jpg|mp4|gpx)")) return FAIL;
        File dir = ShareProvider.dir(a);
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > OLD) f.delete();
        if (dir.getUsableSpace() < FREE) return why("vol");
        try {
            Item i = new Item();
            i.f = new File(dir, n);
            i.mime = ShareProvider.mimeFor(n);
            i.out = new FileOutputStream(i.f);
            items.put(next, i);
            return "{\"ok\":true,\"id\":" + next++ + "}";
        } catch (IOException e) {
            return FAIL;
        }
    }

    @JavascriptInterface public String write(int id, String base64) {
        Item i = items.get(id);
        if (!a.pageOk || i == null || i.out == null) return FAIL;
        try {
            i.out.write(Base64.decode(base64, Base64.DEFAULT));
            return OK;
        } catch (IOException e) {
            return why(i.f.getUsableSpace() < FREE ? "vol" : "schrijven");
        } catch (IllegalArgumentException e) {
            return FAIL;
        }
    }

    @JavascriptInterface public String close(int id) {
        Item i = items.get(id);
        if (!a.pageOk || i == null || i.out == null) return FAIL;
        try {
            i.out.close();
            i.out = null;
            return "{\"ok\":true,\"bytes\":" + i.f.length() + "}";
        } catch (IOException e) {
            return FAIL;
        }
    }

    @JavascriptInterface public String drop(int id) {
        Item i = items.remove(id);
        if (i == null) return FAIL;
        try {
            if (i.out != null) i.out.close();
        } catch (IOException e) { /* toch weg */ }
        i.f.delete();
        return OK;
    }

    /** ids: JSON-lijst. De andere app krijgt alleen leesrecht op precies deze bestanden. */
    @JavascriptInterface public String share(String ids) {
        if (!a.pageOk) return FAIL;
        try {
            JSONArray l = new JSONArray(ids);
            ArrayList<Uri> uris = new ArrayList<>();
            String mime = null;
            ClipData clip = null;
            for (int k = 0; k < l.length(); k++) {
                Item i = items.get(l.getInt(k));
                if (i == null || i.out != null) return FAIL;
                Uri u = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).appendPath(i.f.getName()).build();
                uris.add(u);
                mime = mime == null || mime.equals(i.mime) ? i.mime : "*/*";
                if (clip == null) clip = ClipData.newRawUri("", u);
                else clip.addItem(new ClipData.Item(u));
            }
            if (uris.isEmpty()) return FAIL;
            Intent s = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE).setType(mime);
            if (uris.size() == 1) s.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            else s.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            s.setClipData(clip);
            s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent c = Intent.createChooser(s, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.runOnUiThread(() -> a.startSafely(c));
            return OK;
        } catch (JSONException e) {
            return FAIL;
        }
    }

    /** Kopie in de galerij: Films/Firn of Afbeeldingen/Firn. Daar is geen toestemming voor nodig. */
    @JavascriptInterface public String save(int id) {
        Item i = items.get(id);
        if (!a.pageOk || i == null || i.out != null) return FAIL;
        boolean video = i.mime.startsWith("video/");
        if (!video && !i.mime.startsWith("image/")) return FAIL;
        ContentResolver r = a.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, i.f.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, i.mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/Firn");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = null;
        try {
            u = r.insert(video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (u == null) return FAIL;
            try (InputStream in = new FileInputStream(i.f); OutputStream out = r.openOutputStream(u)) {
                if (out == null) throw new IOException("geen uitvoer");
                byte[] b = new byte[1 << 16];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            r.update(u, done, null, null);
            return OK;
        } catch (IOException | RuntimeException e) {
            Log.w("Firn", "bewaren", e);
            if (u != null) r.delete(u, null, null);
            return why(i.f.getUsableSpace() < i.f.length() + FREE ? "vol" : "bewaren");
        }
    }

    /** Naam en opnametijd van het bestand dat net gekozen is. */
    @JavascriptInterface public String picked() {
        return a.pageOk ? Chooser.last() : "{}";
    }

    // ------------------------------------------------------------------ encoder

    @JavascriptInterface public String encOpen(int w, int h, int fps, int rate) {
        if (!a.pageOk || w < 16 || h < 16 || w > 4096 || h > 4096) return FAIL;
        free();
        try {
            codec = new Codec(w, h, fps, rate);
            return OK;
        } catch (Exception e) {
            return why(String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface public String encFrame(String jpeg, double us, boolean key) {
        if (!a.pageOk || codec == null) return FAIL;
        try {
            return out(codec.frame(jpeg, (long) us, key));
        } catch (Exception | OutOfMemoryError e) {
            free();
            return why(String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface public String encEnd() {
        if (codec == null) return FAIL;
        try {
            return out(codec.end());
        } catch (Exception e) {
            return why(String.valueOf(e.getMessage()));
        } finally {
            free();
        }
    }

    private void free() {
        if (codec != null) codec.release();
        codec = null;
    }

    private static String out(JSONArray l) throws JSONException {
        return new JSONObject().put("ok", true).put("out", l).toString();
    }

    private static String why(String reason) {
        try {
            return new JSONObject().put("ok", false).put("reason", reason).toString();
        } catch (JSONException e) {
            return FAIL;
        }
    }
}

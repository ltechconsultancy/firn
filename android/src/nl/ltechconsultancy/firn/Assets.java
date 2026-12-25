package nl.ltechconsultancy.firn;

import java.util.Locale;

/** URL-pad op https://firn.local naar een bestand in de APK, met MIME-type. Pure Java. */
final class Assets {
    static final String HOST = "firn.local";
    static final String ORIGIN = "https://" + HOST;

    /** Alleen eigen scripts, geen frames: niets van buiten kan bij FirnNative. */
    static final String CSP = "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; "
            + "worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'self'";

    /** Gedecodeerd URL-pad ('/vendor/fonts/Noto Sans Medium/0-255.pbf') naar 'web/...', of null. */
    static String assetFor(String path) {
        if (path == null || path.isEmpty()) path = "/";
        if (path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0) return null;
        StringBuilder out = new StringBuilder("web");
        for (String seg : path.split("/")) {
            if (seg.isEmpty() || seg.equals(".")) continue;
            if (seg.equals("..")) return null;
            out.append('/').append(seg);
        }
        if (path.endsWith("/") || out.length() == 3) out.append("/index.html");
        return out.toString();
    }

    static String mime(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "js":
            case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "geojson": return "application/geo+json";
            case "webmanifest": return "application/manifest+json";
            case "webp": return "image/webp";
            case "png": return "image/png";
            case "mp4": return "video/mp4";
            case "jpg":
            case "jpeg": return "image/jpeg";
            case "svg": return "image/svg+xml";
            case "ico": return "image/x-icon";
            case "pbf": return "application/x-protobuf";
            case "ttf": return "font/ttf";
            case "woff2": return "font/woff2";
            case "wasm": return "application/wasm";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    static String charset(String mime) {
        return mime.startsWith("text/") || mime.endsWith("json") || mime.endsWith("+xml") ? "utf-8" : null;
    }
}

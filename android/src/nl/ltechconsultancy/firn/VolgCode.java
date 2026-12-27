package nl.ltechconsultancy.firn;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Volgen: de link en het slot. Dezelfde regels als web/js/volg-code.js; uitleg van het protocol in volg/README.md. Pure Java. */
final class VolgCode {
    static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern LINK = Pattern.compile("(https://[^\\s#]+)#1\\.([A-Za-z0-9_-]{22})\\.([A-Za-z0-9_-]{22})(?![A-Za-z0-9_-])");

    /** server zonder / aan het eind, id van de sessie, sleutel. */
    static final class Link {
        final String server, id, key;

        Link(String server, String id, String key) {
            this.server = server;
            this.id = id;
            this.key = key;
        }

        @Override public String toString() { return server + "/#1." + id + '.' + key; }
    }

    static String b64(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }

    static String random(int bytes) {
        byte[] b = new byte[bytes];
        RANDOM.nextBytes(b);
        return b64(b);
    }

    static Link make(String server) { return new Link(server, random(16), random(16)); }

    static Link read(String text) {
        Matcher m = LINK.matcher(text == null ? "" : text);
        String s = m.find() ? server(m.group(1)) : null;
        return s == null ? null : new Link(s, m.group(2), m.group(3));
    }

    /** Alleen https, zonder naam, wachtwoord of vraag erin. null = niet goed. */
    static String server(String url) {
        try {
            URI u = new URI(url == null ? "" : url.trim());
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getUserInfo() != null || u.getQuery() != null || u.getFragment() != null) return null;
            return "https://" + u.getHost().toLowerCase(java.util.Locale.ROOT) + (u.getPort() < 0 ? "" : ":" + u.getPort()) + (u.getPath() == null ? "" : u.getPath().replaceAll("/+$", ""));
        } catch (java.net.URISyntaxException e) {
            return null;
        }
    }

    private static Cipher cipher(int mode, Link l, String person, String what, byte[] iv) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, new SecretKeySpec(Base64.getUrlDecoder().decode(l.key), "AES"), new GCMParameterSpec(128, iv));
        c.updateAAD(("firn1|" + l.id + '|' + person + '|' + what).getBytes(StandardCharsets.UTF_8));
        return c;
    }

    static String seal(Link l, String person, String what, String json) throws GeneralSecurityException {
        byte[] iv = new byte[12];
        RANDOM.nextBytes(iv); // elke keer nieuw
        return seal(l, person, what, json, iv);
    }

    static String seal(Link l, String person, String what, String json, byte[] iv) throws GeneralSecurityException {
        byte[] in = json.getBytes(StandardCharsets.UTF_8);
        int n = in.length;
        in = Arrays.copyOf(in, (n + 63) / 64 * 64); // aangevuld met spaties: de lengte zegt niets over de inhoud
        Arrays.fill(in, n, in.length, (byte) ' ');
        byte[] body = cipher(Cipher.ENCRYPT_MODE, l, person, what, iv).doFinal(in), out = Arrays.copyOf(iv, 12 + body.length);
        System.arraycopy(body, 0, out, 12, body.length);
        return b64(out);
    }

    static String open(Link l, String person, String what, String block) throws GeneralSecurityException {
        byte[] b = Base64.getUrlDecoder().decode(block);
        return new String(cipher(Cipher.DECRYPT_MODE, l, person, what, Arrays.copyOf(b, 12)).doFinal(b, 12, b.length - 12), StandardCharsets.UTF_8).trim();
    }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 32 || c == 0x2028 || c == 0x2029) b.append(String.format("\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }
}

package nl.ltechconsultancy.firn;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Wat de navigatie nu weet, doorgegeven door de pagina (web/js/melding.js) als regels sleutel=waarde. Pure Java. */
final class Nav {
    static final class Seg {
        final double size;
        final String color;

        Seg(double size, String color) {
            this.size = size;
            this.color = color;
        }
    }

    private final Map<String, String> v = new HashMap<>();
    final List<Seg> route = new ArrayList<>();

    static Nav parse(String text) {
        Nav n = new Nav();
        for (String l : text.split("\n")) {
            int i = l.indexOf('=');
            if (i > 0) n.v.put(l.substring(0, i), l.substring(i + 1));
        }
        for (String s : n.get("route").split(",")) {
            int i = s.indexOf(':');
            double d = i < 0 ? 0 : num(s.substring(0, i), 0);
            if (d > 0) n.route.add(new Seg(d, s.substring(i + 1)));
        }
        return n;
    }

    /** Aanloop waarvan de pagina nog niets doorgaf. */
    static Nav waiting(String label) {
        Nav n = new Nav();
        n.v.put("k", "way");
        n.v.put("name", label);
        return n;
    }

    String get(String k) {
        String s = v.get(k);
        return s == null ? "" : s;
    }

    double num(String k) { return num(get(k), Double.NaN); }
    long time(String k) { return (long) num(get(k), 0); }

    private static double num(String s, double none) {
        try {
            return s.isEmpty() ? none : Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return none;
        }
    }
}

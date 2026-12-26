package nl.ltechconsultancy.firn;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Hoe heten de liften en pisten uit Terrain (web/data/namen.txt, zelfde volgorde). Pure Java. */
final class Names {
    static final class Name {
        final boolean lift;
        final String area, kind, num, name; // kind: soort lift, of kleur van de piste (blauw, rood, zwart, route)

        Name(boolean lift, String area, String kind, String num, String name) {
            this.lift = lift;
            this.area = area;
            this.kind = kind;
            this.num = num;
            this.name = name;
        }

        /** Stukken van dezelfde piste horen bij elkaar. */
        boolean same(Name o) {
            return o != null && lift == o.lift && area.equals(o.area) && num.equals(o.num) && name.equals(o.name) && (!num.isEmpty() || kind.equals(o.kind));
        }
    }

    private final List<Name> all = new ArrayList<>();

    static Names read(InputStream in) throws IOException {
        Names n = new Names();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            for (String l; (l = r.readLine()) != null; ) {
                String[] p = l.split("\\|", -1);
                if (p.length == 5) n.all.add(new Name(p[0].equals("L"), p[1], p[2], p[3], p[4]));
            }
        }
        return n;
    }

    /** Regel met deze naam, of -1. */
    int find(String area, String num, String name) {
        for (int i = 0; i < all.size(); i++) {
            Name n = all.get(i);
            if (n.area.equals(area) && n.num.equals(num) && n.name.equals(name)) return i;
        }
        return -1;
    }

    Name get(int line) {
        return line >= 0 && line < all.size() ? all.get(line) : null;
    }
}

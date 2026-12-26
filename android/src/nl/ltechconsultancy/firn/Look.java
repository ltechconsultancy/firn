package nl.ltechconsultancy.firn;

/** De drie stijlen van de melding. Alle kleuren staan hier en nergens anders; ze gelden los van licht of donker op de telefoon. Pure Java. */
final class Look {
    static final int LIME = 0xFFCAFC03, BLACK = 0xFF0A0A0A, WHITE = 0xFFFAFAFA, YELLOW = 0xFFFFD400;

    final String key;
    int bg, ink, muted;                 // blok, tekst, kleine tekst
    int tile, tileInk, tileEdge;        // tegel met pijl of lift
    int track, fill;                    // voortgangsbalk
    int go, goInk, goEdge, stopEdge;    // eerste knop, en de rand van de andere
    int area, line;                     // hoogteprofiel: vlak en lijn
    int warn, warnInk, warnEdge;
    boolean map;                        // kaartstrook bij navigatie en opname

    private Look(String key) { this.key = key; }

    static final Look ZWART = new Look("zwart"), LIMOEN = new Look("lime"), KAART = new Look("kaart");
    static final Look[] ALL = {ZWART, LIMOEN, KAART};

    static {
        Look l = ZWART;
        l.bg = BLACK;
        l.ink = WHITE;
        l.muted = 0xFFB5B5B5;
        l.tile = l.tileEdge = l.fill = l.go = l.goEdge = l.line = LIME;
        l.tileInk = l.goInk = BLACK;
        l.track = 0xFF3A3A3A;
        l.stopEdge = WHITE;
        l.area = 0xFF43520A;
        l.warn = l.warnEdge = YELLOW;
        l.warnInk = BLACK;
        l = LIMOEN;
        l.bg = LIME;
        l.ink = BLACK;
        l.muted = 0xFF2C3300;
        l.tile = l.tileEdge = l.fill = l.go = l.goEdge = l.stopEdge = l.line = BLACK;
        l.tileInk = l.goInk = LIME;
        l.track = 0xFFA2CA02;
        l.area = 0xFFA2CA02;
        l.warn = l.warnEdge = BLACK;
        l.warnInk = YELLOW;
        l = KAART;
        l.bg = WHITE;
        l.ink = BLACK;
        l.muted = 0xFF555555;
        l.tile = l.go = l.area = LIME;
        l.tileInk = l.tileEdge = l.goInk = l.goEdge = l.stopEdge = l.fill = l.line = BLACK;
        l.track = 0xFFDDDDDD;
        l.warn = YELLOW;
        l.warnInk = l.warnEdge = BLACK;
        l.map = true;
    }

    static Look of(String key) {
        for (Look l : ALL) if (l.key.equals(key)) return l;
        return ZWART;
    }
}

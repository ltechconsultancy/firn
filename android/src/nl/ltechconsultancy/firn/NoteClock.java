package nl.ltechconsultancy.firn;

/** Hoe vaak mag de melding bijgewerkt worden? Alleen als er iets anders in staat, met het scherm aan, en niet te vlug achter elkaar. Pure Java. */
final class NoteClock {
    /** Android gooit updates weg boven een paar per seconde; de cijfers van een opname leest niemand sneller dan dit. */
    static final long NAV_MS = 1000, REC_MS = 3000;

    boolean screen;
    private String last = "";
    private long at = Long.MIN_VALUE / 2;

    /** Mag deze inhoud nu geplaatst worden? force: na een tik, een andere stand, of het scherm gaat aan. */
    boolean ask(String key, boolean nav, boolean force, long now) {
        if (key.equals(last)) return false;
        if (!force && (!screen || now - at < (nav ? NAV_MS : REC_MS))) return false;
        last = key;
        at = now;
        return true;
    }

    /** Heeft het zin om te kijken of er iets veranderd is? Scheelt rekenen bij elke meting. */
    boolean due(boolean nav, long now) { return now - at >= (nav ? NAV_MS : REC_MS); }

    void forget() { last = ""; }
}

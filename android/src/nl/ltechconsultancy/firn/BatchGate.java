package nl.ltechconsultancy.firn;

/**
 * Beslist of de gps-chip metingen mag bundelen. Pure Java, getest op de JVM.
 *
 * Een app kan niet opvragen of de chip kan bundelen, dus wordt het gemeten: eerst gewoon opnemen, dan een proef
 * met de processor nog wakker, en pas als die goed gaat echt gebundeld. Bij een gat, te late levering of foute
 * tijden gaat hij terug naar gewoon. 'now' = elapsedRealtime in ms, 't' = tijd van de meting (UTC, ms).
 */
final class BatchGate {
    static final int GEWOON = 0, PROEF = 1, GEBUNDELD = 2;

    /** Zo lang mag de chip opsparen. Met levering en fsync erbij blijft het verlies onder 10 s (F3). */
    static final long BATCH_MS = 7000;
    static final long MAX_AGE_MS = 9000;
    /** Zo lang mag het stil zijn voor de wekker gaat. */
    static final long GUARD_MS = 10_000;
    static final long GAP_MS = 2500;
    /** Boven deze onnauwkeurigheid ligt een gat aan de ontvangst, niet aan het bundelen. */
    static final float GOOD_ACC = 25;
    static final int CLEAN_FIRST = 60, CLEAN_AGAIN = 15, GOOD_BATCHES = 12, SINGLES = 8, STRIKES = 3;
    static final long HIDDEN_MS = 30_000, RETRY_MS = 10 * 60_000L, MAX_LOST_MS = 20_000;

    private int mode = GEWOON;
    private String why = "start";
    private boolean visible, off;
    private boolean trial, proven;  // proef gehaald; ook in de slaapstand goed bevonden
    private long hiddenSince, retryAt = Long.MIN_VALUE / 2, silentAt = Long.MIN_VALUE / 2;

    private long lastT = Long.MIN_VALUE;
    private float lastAcc = 999;
    private int clean, good, single, strikes, loose;
    private long offset;            // t - now bij de snelste levering: rekent t om naar elapsedRealtime
    private boolean known;          // offset is geijkt
    private boolean switched;       // eerste levering na het wisselen
    private long switchedAt = Long.MIN_VALUE / 2;
    private long lostMs;            // kwijt door het wisselen
    private long total, bundled;

    /** never = reden om het deze opname niet te proberen, of null. */
    BatchGate(boolean visible, String never, long now) {
        this.visible = visible;
        hiddenSince = now;
        if (never != null) {
            off = true;
            why = never;
        }
    }

    int mode() { return mode; }
    String why() { return why; }
    boolean off() { return off; }
    boolean proven() { return proven; }
    int bundledPct() { return total == 0 ? 0 : (int) Math.round(100.0 * bundled / total); }

    /** Tijd van een meting als elapsedRealtime. Pas zinvol na de eerste gewone metingen. */
    long elapsed(long t) { return t - offset; }

    /** Met de app in beeld elke seconde een verse meting (P8). */
    void visible(boolean v, long now) {
        if (v == visible) return;
        visible = v;
        if (!v) hiddenSince = now;
        else if (mode != GEWOON) to(GEWOON, "scherm", now);
    }

    /** Er kwam te lang niets binnen: geen ontvangst, of het bundelen hapert. */
    void silent(long now) {
        if (mode == GEWOON) return;
        silentAt = now;
        to(GEWOON, "stil", now);
    }

    /** Vaststellen dat het hier niet kan of niet veilig is. */
    void forbid(String reason) {
        if (!off) quit(reason, switchedAt);
    }

    /** De gps ging met opzet uit (pauze): het gat erna is geen fout. */
    void paused() {
        mode = GEWOON;
        why = "pauze";
        clean = good = single = 0;
        switched = false;
        lastT = Long.MIN_VALUE;
        lastAcc = 999;
    }

    /** Opnieuw begonnen met gewone metingen (service opnieuw aangeroepen). */
    void restart() {
        if (mode != GEWOON) to(GEWOON, "start", switchedAt);
    }

    /** Eén levering, op tijd gesorteerd. */
    void report(long[] t, float[] acc, long now) {
        if (t.length == 0) return;
        if (mode == GEWOON) normal(t, acc, now);
        else batch(t, acc, now);
    }

    private void normal(long[] t, float[] acc, long now) {
        for (int i = 0; i < t.length; i++) {
            boolean first = lastT == Long.MIN_VALUE;
            long d = first ? 0 : t[i] - lastT;
            if (!first && d <= 0 && d > -10_000) continue; // nog uit de laatste bundel
            boolean ok = acc[i] <= GOOD_ACC && lastAcc <= GOOD_ACC;
            long age = now - elapsed(t[i]);
            boolean left = known && now - switchedAt < 4000 && age > 1500; // had de chip nog liggen
            if (silentAt >= switchedAt) {
                // De wekker ging, en de chip had wel metingen: hij levert niet als de processor slaapt.
                if (left && age > BATCH_MS) quit("stil", now);
                // Meteen weer metingen: het lag aan het bundelen. Later pas: er was geen ontvangst.
                else if (switched && ok && d > GAP_MS && now - silentAt < 4000) strike("stil", now);
            } else if (switched && ok && d > GAP_MS) {
                lost(d, now);
            }
            switched = false;
            if (left) {
                lastT = t[i];
                lastAcc = acc[i];
                total++;
                continue;
            }
            if (d > 0 && d <= GAP_MS && acc[i] <= GOOD_ACC && clean > 0) {
                clean++;
                offset = Math.max(offset, t[i] - now);
            } else {
                clean = acc[i] <= GOOD_ACC ? 1 : 0;
                offset = t[i] - now;
                known = true;
            }
            lastT = t[i];
            lastAcc = acc[i];
            total++;
        }
        if (!off && !visible && now - hiddenSince >= HIDDEN_MS && now >= retryAt
                && clean >= (proven ? CLEAN_AGAIN : CLEAN_FIRST)) {
            to(trial ? GEBUNDELD : PROEF, trial ? "ok" : "proef", now);
        }
    }

    private void batch(long[] t, float[] acc, long now) {
        int fresh = 0;
        for (int i = 0; i < t.length; i++) {
            if (i > 0 && t[i] - t[i - 1] < 400) {
                quit("tijd", now); // allemaal dezelfde tijd, of terug in de tijd
                return;
            }
            long d = t[i] - lastT;
            if (d <= 0) {
                if (d < -10_000) {
                    quit("tijd", now);
                    return;
                }
                continue; // staat al in het spoor
            }
            if (fresh++ == 0 && now - elapsed(t[i]) > MAX_AGE_MS) strike("laat", now);
            boolean ok = acc[i] <= GOOD_ACC && lastAcc <= GOOD_ACC;
            if (d > GAP_MS && ok && mode != GEWOON) {
                if (switched) lost(d, now);
                else strike("gat", now);
            }
            if (mode != GEWOON) switched = false;
            lastT = t[i];
            lastAcc = acc[i];
            total++;
            if (mode == GEBUNDELD) bundled++;
        }
        if (now - elapsed(t[t.length - 1]) < -1500) {
            quit("tijd", now); // meting uit de toekomst
            return;
        }
        if (mode == GEWOON || fresh == 0) return;
        if (t.length == 1 && now - elapsed(t[0]) < 1500) {
            if (++single >= SINGLES) { // Android spaart niets op: de chip kan het niet, of een andere app wil gps nu
                retryAt = now + RETRY_MS;
                if (++loose >= STRIKES && !trial) off = true;
                to(GEWOON, "los", now);
            }
            return;
        }
        single = 0;
        if (t.length < 3 || ++good < GOOD_BATCHES) return;
        if (mode == GEBUNDELD) {
            proven = true;
        } else {
            trial = true;
            to(GEBUNDELD, "ok", now);
            switched = false; // zelfde aanvraag, er wisselt niets bij de chip
        }
    }

    /** Gat bij het wisselen: de chip stopt en start dan even. */
    private void lost(long d, long now) {
        lostMs += Math.min(d, 6000) - 1000;
        if (lostMs > MAX_LOST_MS) {
            quit("wissel", now);
        } else if (d > 5000) {
            strike("wissel", now);
        }
    }

    private void strike(String reason, long now) {
        if (++strikes >= STRIKES) off = true;
        retryAt = now + RETRY_MS;
        to(GEWOON, reason, now);
    }

    private void quit(String reason, long now) {
        off = true;
        to(GEWOON, reason, now);
    }

    private void to(int m, String reason, long now) {
        if (off && m != GEWOON) return;
        why = reason;
        if (m == mode) return;
        mode = m;
        clean = good = single = 0;
        switched = true;
        switchedAt = now;
    }
}

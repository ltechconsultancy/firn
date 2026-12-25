package nl.ltechconsultancy.firn;

/** Laatste luchtdrukmetingen met hun tijd, zodat ook gebundelde metingen bij de goede plek komen. Pure Java. */
final class Baro {
    private static final int N = 64;
    private final long[] at = new long[N];
    private final float[] p = new float[N];
    private int n;

    synchronized void add(long ms, float hPa) {
        at[n % N] = ms;
        p[n % N] = hPa;
        n++;
    }

    /** Gemiddelde van de seconde tot 'ms', anders de dichtstbijzijnde binnen 3 s, anders NaN. */
    synchronized float near(long ms) {
        double sum = 0;
        int c = 0;
        long best = 3000;
        float v = Float.NaN;
        for (int i = Math.max(0, n - N); i < n; i++) {
            long d = ms - at[i % N];
            if (d >= 0 && d < 1000) {
                sum += p[i % N];
                c++;
            }
            if (Math.abs(d) < best) {
                best = Math.abs(d);
                v = p[i % N];
            }
        }
        return c > 0 ? (float) (sum / c) : v;
    }
}

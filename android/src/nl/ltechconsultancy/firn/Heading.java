package nl.ltechconsultancy.firn;

/** Rekenwerk van het kompas, zonder Android: waar kijk je heen, en hoeveel graden kan dat ernaast zitten? */
final class Heading {
    private Heading() {}

    static double norm(double d) {
        return ((d % 360) + 360) % 360;
    }

    /** a - b, tussen -180 en 180. */
    static double diff(double a, double b) {
        return norm(a - b + 180) - 180;
    }

    /**
     * Kijkrichting vanaf het magnetische noorden. m = draaimatrix van SensorManager (9 getallen, x oost, y noord, z omhoog), turned = schermrotatie in graden.
     * Telt de bovenkant van het scherm (telefoon plat) en de achterkant (telefoon rechtop) bij elkaar op: daartussen gaat het zonder sprong over.
     * NaN = niet te zeggen.
     */
    static double of(float[] m, int turned) {
        double a = Math.toRadians(turned), x = Math.sin(a), y = Math.cos(a);
        double e = m[0] * x + m[1] * y - m[2], n = m[3] * x + m[4] * y - m[5];
        return Math.hypot(e, n) < 0.15 ? Double.NaN : norm(Math.toDegrees(Math.atan2(e, n)));
    }

    /**
     * Hoeveel graden het kompas ernaast kan zitten. est = schatting van de sensor zelf in radialen (0 of minder = geeft hij niet),
     * status = SENSOR_STATUS van de magneetsensor (0 onbetrouwbaar tot 3 goed, -1 onbekend), field en normal = gemeten en verwacht veld in µT (0 = onbekend).
     * Een liftmast, een hoesje met magneet of een speaker maakt het veld veel sterker of zwakker dan het hoort te zijn.
     */
    static int error(float est, int status, double field, double normal) {
        double d = est > 0 ? Math.toDegrees(est) : status == 3 ? 12 : status == 1 ? 40 : 20;
        if (status == 1) d = Math.max(d, 40);
        if (status == 0) d = Math.max(d, 90);
        if (field > 0 && normal > 0) {
            double off = Math.abs(field / normal - 1);
            if (off > 0.35) d = Math.max(d, 70);
            else if (off > 0.2) d = Math.max(d, 35);
        }
        return (int) Math.round(Math.min(d, 180));
    }
}

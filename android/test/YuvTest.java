package nl.ltechconsultancy.firn;

import java.nio.ByteBuffer;

/** Kleuromzetting voor de terugval-encoder: bekende BT.709-waarden, en netjes binnen de marges van de chip. */
public class YuvTest {
    public static void main(String[] a) {
        int[][] want = { // rgb, y, cb, cr volgens BT.709 beperkt bereik
                {0xFFFFFFFF, 235, 128, 128}, {0xFF000000, 16, 128, 128}, {0xFFFF0000, 63, 102, 240}, {0xFF00FF00, 173, 42, 26}, {0xFF0000FF, 32, 240, 118}};
        for (int[] t : want) for (int pix = 1; pix <= 2; pix++) {
            int w = 6, h = 4, ys = 16, cs = 16;
            int[] px = new int[w * h];
            java.util.Arrays.fill(px, t[0]);
            ByteBuffer y = ByteBuffer.allocateDirect(ys * h), u = ByteBuffer.allocateDirect(cs * h), v = ByteBuffer.allocateDirect(cs * h);
            Yuv.fill(px, w, h, y, ys, 1, u, v, cs, pix);
            near(y.get(3 * ys + 5), t[1]);
            near(u.get(cs + 2 * pix), t[2]);
            near(v.get(cs + 2 * pix), t[3]);
            if (y.get(6) != 0 || u.get(cs * 2) != 0) throw new AssertionError("buiten het beeld geschreven");
        }
        System.out.println("YuvTest: goed");
    }

    private static void near(byte b, int want) {
        if (Math.abs((b & 255) - want) > 1) throw new AssertionError((b & 255) + " in plaats van " + want);
    }
}

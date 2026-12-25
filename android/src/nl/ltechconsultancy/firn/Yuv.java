package nl.ltechconsultancy.firn;

import java.nio.ByteBuffer;

/** Van RGB naar YUV 4:2:0, BT.709 met beperkt bereik (zo staat het ook in de video). Zonder Android, dus te testen op een pc. */
final class Yuv {
    private Yuv() {}

    /** px: ARGB, rij voor rij. De randen van de chip (stride, pixelstride) staan los van de beeldmaat. */
    static void fill(int[] px, int w, int h, ByteBuffer y, int yStride, int yPixel,
                     ByteBuffer u, ByteBuffer v, int uvStride, int uvPixel) {
        int y0 = y.position(), u0 = u.position(), v0 = v.position();
        for (int r = 0; r < h; r++) {
            int o = r * w, q = y0 + r * yStride;
            for (int c = 0; c < w; c++, q += yPixel) {
                int p = px[o + c];
                y.put(q, (byte) (16 + ((11966 * (p >> 16 & 255) + 40254 * (p >> 8 & 255) + 4064 * (p & 255) + 32768) >> 16)));
            }
        }
        for (int r = 0; r < h / 2; r++) {
            int a = 2 * r * w, b = a + w;
            for (int c = 0; c < w / 2; c++) {
                int i = 2 * c, p = px[a + i], q = px[a + i + 1], s = px[b + i], t = px[b + i + 1];
                int R = (p >> 16 & 255) + (q >> 16 & 255) + (s >> 16 & 255) + (t >> 16 & 255);
                int G = (p >> 8 & 255) + (q >> 8 & 255) + (s >> 8 & 255) + (t >> 8 & 255);
                int B = (p & 255) + (q & 255) + (s & 255) + (t & 255);
                int at = r * uvStride + c * uvPixel;
                u.put(u0 + at, (byte) (128 + ((-6596 * R - 22189 * G + 28784 * B + 131072) >> 18)));
                v.put(v0 + at, (byte) (128 + ((28784 * R - 26145 * G - 2639 * B + 131072) >> 18)));
            }
        }
    }
}

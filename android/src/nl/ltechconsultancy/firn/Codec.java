package nl.ltechconsultancy.firn;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.ByteBuffer;

/**
 * Terugval voor het maken van video: de H.264-encoder van het toestel, voor als WebCodecs in de WebView niet werkt.
 * Krijgt losse beelden als JPEG en geeft kale H.264 terug (met startcodes). De mp4 zelf wordt in JavaScript gemaakt.
 * Alles loopt op de thread van de JavaScript-brug.
 */
final class Codec {
    private static final long WAIT = 8000; // ms, daarna geldt de encoder als vastgelopen
    private final int w, h;
    private final int[] px;
    private final MediaCodec c;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private boolean first = true;

    Codec(int w, int h, int fps, int rate) throws Exception {
        this.w = w;
        this.h = h;
        px = new int[w * h];
        c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
        try {
            MediaFormat f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h);
            f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
            f.setInteger(MediaFormat.KEY_BIT_RATE, rate);
            f.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
            f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
            f.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
            f.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
            f.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED);
            c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            c.start();
        } catch (Exception e) {
            c.release();
            throw e;
        }
    }

    JSONArray frame(String jpeg, long us, boolean key) throws Exception {
        byte[] b = Base64.decode(jpeg, Base64.DEFAULT);
        Bitmap m = BitmapFactory.decodeByteArray(b, 0, b.length);
        if (m == null || m.getWidth() != w || m.getHeight() != h) throw new IllegalArgumentException("beeld");
        m.getPixels(px, 0, w, 0, 0, w, h);
        m.recycle();
        if (key && !first) {
            Bundle p = new Bundle();
            p.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
            c.setParameters(p);
        }
        first = false;
        JSONArray out = new JSONArray();
        int i = input(out);
        Image im = c.getInputImage(i);
        if (im == null) throw new IllegalStateException("kleurformaat");
        Image.Plane[] q = im.getPlanes();
        Yuv.fill(px, w, h, q[0].getBuffer(), q[0].getRowStride(), q[0].getPixelStride(),
                q[1].getBuffer(), q[2].getBuffer(), q[1].getRowStride(), q[1].getPixelStride());
        ByteBuffer raw = c.getInputBuffer(i);
        c.queueInputBuffer(i, 0, raw != null ? raw.capacity() : w * h * 3 / 2, us, 0);
        drain(out, 0);
        return out;
    }

    JSONArray end() throws Exception {
        JSONArray out = new JSONArray();
        c.queueInputBuffer(input(out), 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
        long until = SystemClock.elapsedRealtime() + WAIT;
        while (!drain(out, 10_000)) if (SystemClock.elapsedRealtime() > until) throw new IllegalStateException("staat stil");
        return out;
    }

    void release() {
        try {
            c.stop();
        } catch (IllegalStateException e) { /* al gestopt */ }
        c.release();
    }

    private int input(JSONArray out) throws Exception {
        long until = SystemClock.elapsedRealtime() + WAIT;
        while (true) {
            int i = c.dequeueInputBuffer(10_000);
            if (i >= 0) return i;
            drain(out, 0);
            if (SystemClock.elapsedRealtime() > until) throw new IllegalStateException("staat stil");
        }
    }

    /** Haalt alles op wat klaar is. true = dit was het laatste. */
    private boolean drain(JSONArray out, long wait) throws JSONException {
        while (true) {
            int i = c.dequeueOutputBuffer(info, wait);
            if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                for (String k : new String[]{"csd-0", "csd-1"}) {
                    ByteBuffer b = c.getOutputFormat().getByteBuffer(k);
                    if (b != null) add(out, b.duplicate(), 0);
                }
                continue;
            }
            if (i < 0) return false;
            ByteBuffer b = c.getOutputBuffer(i);
            if (b != null && info.size > 0) {
                b.position(info.offset);
                b.limit(info.offset + info.size);
                add(out, b, info.presentationTimeUs);
            }
            c.releaseOutputBuffer(i, false);
            if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return true;
        }
    }

    private static void add(JSONArray out, ByteBuffer b, long us) throws JSONException {
        byte[] d = new byte[b.remaining()];
        b.get(d);
        out.put(new JSONObject().put("t", us).put("data", Base64.encodeToString(d, Base64.NO_WRAP)));
    }
}

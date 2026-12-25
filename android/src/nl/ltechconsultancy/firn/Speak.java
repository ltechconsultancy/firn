package nl.ltechconsultancy.firn;

import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;

import java.util.Locale;
import java.util.Set;

/**
 * Aanwijzingen hardop, met de Nederlandse stem van de telefoon (offline als die er is), en trillen.
 * Muziek gaat tijdens het praten even zachter en stopt nooit. Een nieuwe aanwijzing vervangt de vorige.
 */
final class Speak extends UtteranceProgressListener {
    private static final int UIT = 0, START = 1, KLAAR = 2, GEEN_STEM = 3, GEEN_TTS = 4;
    private static final long LATE_MS = 6000; // een aanwijzing die zo lang moest wachten klopt niet meer

    private static Speak one;

    static synchronized Speak get(Context c) {
        if (one == null) one = new Speak(c.getApplicationContext());
        return one;
    }

    private final Context c;
    private final AudioAttributes attr = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(attr).build();
    private TextToSpeech tts;
    private int state = UIT, n;
    private String waiting;
    private long waitingAt;

    private Speak(Context c) {
        this.c = c;
    }

    /** Stem alvast laden: de eerste keer duurt dat een paar seconden. */
    synchronized void warm() {
        if (tts != null) return;
        state = START;
        tts = new TextToSpeech(c, this::ready);
    }

    private synchronized void ready(int status) {
        if (tts == null) return;
        if (status != TextToSpeech.SUCCESS) {
            state = GEEN_TTS;
        } else {
            tts.setAudioAttributes(attr);
            tts.setOnUtteranceProgressListener(this);
            state = dutch() ? KLAAR : GEEN_STEM;
        }
        String w = waiting;
        waiting = null;
        if (state == KLAAR && w != null && SystemClock.elapsedRealtime() - waitingAt < LATE_MS) say(w);
        Rec.changed();
    }

    private boolean dutch() {
        try {
            if (tts.setLanguage(new Locale("nl", "NL")) < TextToSpeech.LANG_AVAILABLE) return false;
            Voice best = null;
            Set<Voice> all = tts.getVoices();
            if (all != null) for (Voice v : all) {
                if (v == null || !"nl".equals(v.getLocale().getLanguage()) || v.isNetworkConnectionRequired()
                        || v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (best == null || score(v) > score(best)) best = v;
            }
            if (best != null) tts.setVoice(best);
            return true;
        } catch (RuntimeException e) { // spraakdiensten van fabrikanten
            Log.w(Rec.TAG, "stem", e);
            return false;
        }
    }

    private static int score(Voice v) {
        return v.getQuality() + ("NL".equals(v.getLocale().getCountry()) ? 1000 : 0);
    }

    /** null = wordt uitgesproken (of zodra de stem geladen is), anders de reden. */
    synchronized String say(String text) {
        if (text == null || text.trim().isEmpty()) return "empty";
        if (state == GEEN_STEM || state == GEEN_TTS) {
            String why = state == GEEN_TTS ? "tts" : "voice";
            stop(); // volgende keer opnieuw kijken: de stem kan intussen gedownload zijn
            state = "tts".equals(why) ? GEEN_TTS : GEEN_STEM;
            return why;
        }
        warm();
        if (state != KLAAR) {
            waiting = text;
            waitingAt = SystemClock.elapsedRealtime();
            return null;
        }
        c.getSystemService(AudioManager.class).requestAudioFocus(focus);
        String t = text.length() > 500 ? text.substring(0, 500) : text;
        if (tts.speak(t, TextToSpeech.QUEUE_FLUSH, null, "firn" + ++n) == TextToSpeech.SUCCESS) return null;
        quiet();
        stop(); // de spraakdienst is weg; volgende keer opnieuw verbinden
        return "tts";
    }

    private void quiet() {
        c.getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
    }

    private synchronized void done(String id) {
        if (("firn" + n).equals(id)) quiet(); // een vervangen aanwijzing laat de nieuwe met rust
    }

    @Override public void onStart(String id) {}
    @Override public void onDone(String id) { done(id); }
    @Override public void onError(String id) { done(id); }
    @Override public void onStop(String id, boolean interrupted) { done(id); }

    synchronized void stop() {
        waiting = null;
        state = UIT;
        if (tts == null) return;
        try {
            tts.stop();
            tts.shutdown();
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "stem", e);
        }
        tts = null;
        quiet();
    }

    /** Voor state(): uit | start | ok | geen. */
    synchronized String voice() {
        return state == UIT ? "uit" : state == START ? "start" : state == KLAAR ? "ok" : "geen";
    }

    // ------------------------------------------------------------------ trillen

    /** Zoals navigator.vibrate: aan, uit, aan, ... in ms. Ook met de telefoon op stil. */
    static boolean vibrate(Context c, long[] onOff) {
        Vibrator v = c.getSystemService(Vibrator.class);
        if (v == null || !v.hasVibrator() || onOff.length == 0
                || c.checkSelfPermission(android.Manifest.permission.VIBRATE) != PackageManager.PERMISSION_GRANTED) return false;
        long[] p = new long[onOff.length + 1];
        for (int i = 0; i < onOff.length; i++) p[i + 1] = Math.max(0, Math.min(3000, onOff[i]));
        try {
            v.vibrate(VibrationEffect.createWaveform(p, -1),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            return true;
        } catch (RuntimeException e) {
            Log.w(Rec.TAG, "trillen", e);
            return false;
        }
    }
}

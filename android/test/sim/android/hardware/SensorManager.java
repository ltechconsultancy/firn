package android.hardware;
public class SensorManager {
    public static final float PRESSURE_STANDARD_ATMOSPHERE = 1013.25f;
    public static float getAltitude(float p0, float p) { return 44330f * (1 - (float) Math.pow(p / p0, 1 / 5.255)); }
    public Sensor getDefaultSensor(int t) { return t == Sensor.TYPE_SIGNIFICANT_MOTION ? sim.Sim.motion ? sim.Sim.STILL : null : t == Sensor.TYPE_MOTION_DETECT ? sim.Sim.quick ? sim.Sim.MOVING : null : sim.Sim.baro ? sim.Sim.sensor : null; }
    public boolean requestTriggerSensor(TriggerEventListener l, Sensor s) { sim.Sim.triggers.put(s, l); return true; }
    public boolean cancelTriggerSensor(TriggerEventListener l, Sensor s) { sim.Sim.triggers.remove(s); return true; }
    public boolean registerListener(SensorEventListener l, Sensor s, int us, android.os.Handler h) { return registerListener(l, s, us, 0, h); }
    public boolean registerListener(SensorEventListener l, Sensor s, int us, int latency, android.os.Handler h) { sim.Sim.sensorL = (SensorEventListener2) l; sim.Sim.sensorBatch = latency > 0; return true; }
    public void unregisterListener(SensorEventListener l) { sim.Sim.sensorL = null; sim.Sim.fifo.clear(); }
    public boolean flush(SensorEventListener l) { sim.Sim.flushSensor(); return true; }
}

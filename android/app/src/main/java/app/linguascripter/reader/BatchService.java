package app.linguascripter.reader;

import android.app.*;
import android.content.*;
import android.os.*;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;

public class BatchService extends Service {
    private static volatile boolean running, cancelled;
    private static volatile HttpsURLConnection pending;
    private static JSONObject job;
    private static String message = "";
    private static final String CHANNEL = "translations";
    private static SharedPreferences results(Context c) { return c.getSharedPreferences("completed", 0); }
    static synchronized void start(Context c, JSONObject data) throws Exception {
        if (running || !results(c).getAll().isEmpty() || data.getJSONArray("rows").length() > 20 ||
            ReaderPlugin.loadKey(c, data.getString("provider")).isEmpty()) throw new Exception();
        running = true; cancelled = false; job = data; message = "Starting batch";
        try { ContextCompat.startForegroundService(c, new Intent(c, BatchService.class)); }
        catch(Exception e) { running = false; job = null; throw e; }
    }
    static synchronized JSObject status(Context c, String ack, boolean stop) throws Exception {
        if (stop) cancel();
        SharedPreferences prefs = results(c);
        if (ack != null) prefs.edit().remove(ack).commit();
        JSObject out = new JSObject();
        out.put("running", running); out.put("message", message);
        for (String id : prefs.getAll().keySet()) {
            out.put("result", new JSONObject(prefs.getString(id, ""))); break;
        }
        return out;
    }
    private static void cancel() {
        cancelled = true;
        HttpsURLConnection connection = pending;
        if (connection != null) new Thread(connection::disconnect).start();
    }
    private void progress(String text) {
        synchronized (BatchService.class) { message = text; }
        PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, BatchService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        startForeground(62, new NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_edit)
            .setContentTitle("Lingua Scripter").setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(open).addAction(android.R.drawable.ic_delete, "Stop", stop).build());
    }
    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if ("stop".equals(intent.getAction())) { cancel(); if (!running) stopSelf(); return START_NOT_STICKY; }
        if (job == null) { stopSelf(); return START_NOT_STICKY; }
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "Chapter translation", NotificationManager.IMPORTANCE_LOW));
        progress("Preparing chapters");
        new Thread(this::process).start();
        return START_NOT_STICKY;
    }
    private void process() {
        int done = 0;
        String outcome = "Batch complete";
        try {
            JSONArray rows = job.getJSONArray("rows");
            String provider = job.getString("provider"), key = ReaderPlugin.loadKey(this, provider);
            for (; done < rows.length() && !cancelled; done++) {
                progress("Translating " + (done+1) + " of " + rows.length());
                JSONObject row = rows.getJSONObject(done);
                String text = request(provider, key, job.getString("model"), row.getString("prompt"));
                row.remove("prompt"); row.put("text", text);
                if (!results(this).edit().putString(row.getString("id"), row.toString()).commit()) throw new IOException();
            }
        } catch(Exception e) { outcome = "Stopped: check network, model, quota and key"; }
        finally {
            synchronized (BatchService.class) {
                message = (cancelled ? "Cancelled" : outcome) + " · " + done + " completed";
                job = null; stopForeground(true); stopSelf(); running = false;
            }
        }
    }
    private static String request(String provider, String key, String model, String prompt) throws Exception {
        boolean gemini = provider.equals("Gemini");
        String endpoint = switch(provider) {
            case "Gemini" -> "https://generativelanguage.googleapis.com/v1beta/models/" + android.net.Uri.encode(model) + ":generateContent";
            case "OpenAI" -> "https://api.openai.com/v1/chat/completions";
            case "DeepSeek" -> "https://api.deepseek.com/chat/completions";
            case "OpenRouter" -> "https://openrouter.ai/api/v1/chat/completions";
            default -> throw new IOException();
        };
        HttpsURLConnection conn = (HttpsURLConnection)new URL(endpoint).openConnection();
        pending = conn;
        try {
            conn.setConnectTimeout(15000); conn.setReadTimeout(180000); conn.setInstanceFollowRedirects(false);
            conn.setDoOutput(true); conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty(gemini ? "x-goog-api-key" : "Authorization", gemini ? key : "Bearer " + key);
            JSONObject body = new JSONObject();
            if (gemini) body.put("contents", new JSONArray().put(new JSONObject().put("parts", new JSONArray().put(new JSONObject().put("text", prompt)))));
            else body.put("model", model).put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", prompt)));
            if (cancelled) throw new IOException();
            try (OutputStream out = conn.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            JSONObject answer = Wireless.read(conn).getJSONArray(gemini ? "candidates" : "choices").getJSONObject(0);
            if (!(gemini ? "STOP".equals(answer.optString("finishReason")) : "stop".equals(answer.optString("finish_reason")))) throw new IOException();
            StringBuilder text = new StringBuilder();
            if (gemini) {
                JSONArray parts = answer.getJSONObject("content").getJSONArray("parts");
                for (int i=0; i<parts.length(); i++) if (!parts.getJSONObject(i).optBoolean("thought")) text.append(parts.getJSONObject(i).optString("text"));
            } else text.append(answer.getJSONObject("message").getString("content"));
            if (text.toString().trim().isEmpty()) throw new IOException();
            return text.toString();
        } finally { pending = null; conn.disconnect(); }
    }
    @Override public void onTimeout(int id, int type) { cancel(); stopSelf(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}

package app.linguascripter.reader;

import com.getcapacitor.JSObject;
import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import android.util.Base64;
import org.json.JSONObject;

final class Wireless {
    static JSONObject read(HttpsURLConnection conn) throws Exception {
        if (conn.getResponseCode() != 200) throw new IOException();
        try (Reader in = new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)) {
            StringBuilder body = new StringBuilder(); char[] buf = new char[8192];
            for (int n; (n = in.read(buf)) != -1;) {
                if (body.length()+n > 50000000) throw new IOException();
                body.append(buf, 0, n);
            }
            return new JSONObject(body.toString());
        }
    }
    static JSObject exchange(JSONObject args) throws Exception {
        String[] pair = args.getString("pair").split("/");
        if (pair.length != 3 || !pair[0].matches("[0-9.]{7,15}") || !InetAddress.getByName(pair[0]).isSiteLocalAddress() ||
            !pair[2].matches("[A-Za-z0-9_-]{32}")) throw new IOException();
        byte[] pin = Base64.decode(pair[1], Base64.URL_SAFE | Base64.NO_WRAP);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[]{new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            public void checkClientTrusted(X509Certificate[] chain, String auth) throws CertificateException { throw new CertificateException(); }
            public void checkServerTrusted(X509Certificate[] chain, String auth) throws CertificateException {
                try {
                    chain[0].checkValidity();
                    if (!MessageDigest.isEqual(pin, MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded()))) throw new CertificateException();
                } catch(GeneralSecurityException e) { throw new CertificateException(e); }
            }
        }}, null);
        HttpsURLConnection conn = (HttpsURLConnection)new URL("https://"+pair[0]+":39471/book").openConnection();
        try {
            conn.setSSLSocketFactory(context.getSocketFactory()); conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(7000); conn.setReadTimeout(60000);
            conn.setRequestProperty("Authorization", "Bearer " + pair[2]);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            byte[] payload = args.getJSONObject("data").toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(payload);
            }
            return new JSObject(read(conn).toString());
        } finally {
            conn.disconnect();
        }
    }
}

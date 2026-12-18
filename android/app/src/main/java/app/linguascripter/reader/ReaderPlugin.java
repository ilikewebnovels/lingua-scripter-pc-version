package app.linguascripter.reader;

import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import org.json.*;

@CapacitorPlugin(name="Reader")
public class ReaderPlugin extends Plugin {
    private static final String ALIAS = "lingua.provider.v1";
    private static synchronized SecretKey master() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS, null);
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
        return gen.generateKey();
    }
    static String loadKey(Context ctx, String provider) throws Exception {
        String value = ctx.getSharedPreferences("vault", 0).getString(provider, null);
        if (value == null) return "";
        String[] pair = value.split(":");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, master(), new GCMParameterSpec(128, Base64.decode(pair[0], 2)));
        cipher.updateAAD(provider.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(pair[1], 2)), StandardCharsets.UTF_8);
    }
    @PluginMethod public void vault(PluginCall call) {
        try {
            String provider = call.getString("provider");
            String key = call.getString("key");
            if (key != null) {
                SharedPreferences.Editor edit = getContext().getSharedPreferences("vault", 0).edit();
                if (key.isEmpty()) edit.remove(provider);
                else {
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.ENCRYPT_MODE, master());
                    cipher.updateAAD(provider.getBytes(StandardCharsets.UTF_8));
                    edit.putString(provider, Base64.encodeToString(cipher.getIV(), 2) + ":" +
                        Base64.encodeToString(cipher.doFinal(key.getBytes(StandardCharsets.UTF_8)), 2));
                }
                if (!edit.commit()) throw new Exception();
            }
            JSObject out = new JSObject();
            out.put("key", loadKey(getContext(), provider));
            call.resolve(out);
        } catch(Exception e) { call.reject("Key unavailable. Forget and save it again."); }
    }
    @PluginMethod public void start(PluginCall call) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33 && getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
                getActivity().requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 652);
            BatchService.start(getContext(), call.getData());
            call.resolve();
        } catch(Exception e) { call.reject("Unable to start batch. Check saved key and pending results."); }
    }
    @PluginMethod public void status(PluginCall call) {
        try { call.resolve(BatchService.status(getContext(), call.getString("ack"), call.getBoolean("stop", false))); }
        catch(Exception e) { call.reject("Cannot read batch results."); }
    }
    @PluginMethod public void exchange(PluginCall call) {
        new Thread(() -> {
            try { call.resolve(Wireless.exchange(call.getData())); }
            catch(Exception e) { call.reject("Sync failed. Check pairing, network and book versions."); }
        }).start();
    }
}

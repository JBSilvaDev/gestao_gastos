package com.inteligenciadebolso.app;

import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SecureSessionStorage")
public class SecureSessionStoragePlugin extends Plugin {
    private static final String PREFS_NAME = "secure_session";
    private static final String KEY_ALIAS = "com.inteligenciadebolso.app.session";
    private static final String SESSION_KEY = "google_session";
    private static final int IV_LENGTH_BYTES = 12;

    @PluginMethod
    public void get(PluginCall call) {
        if (!isSessionKey(call)) return;
        try {
            String encrypted = preferences().getString(SESSION_KEY, null);
            JSObject result = new JSObject();
            result.put("value", encrypted == null ? JSONObject.NULL : decrypt(encrypted));
            call.resolve(result);
        } catch (Exception ignored) {
            call.reject("Secure session storage is unavailable.");
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        if (!isSessionKey(call)) return;
        String value = call.getString("value");
        if (value == null || value.isEmpty() || value.length() > 8192) {
            call.reject("Invalid secure session value.");
            return;
        }
        try {
            if (!preferences().edit().putString(SESSION_KEY, encrypt(value)).commit()) {
                throw new IllegalStateException("Could not persist secure session.");
            }
            call.resolve();
        } catch (Exception ignored) {
            call.reject("Secure session storage is unavailable.");
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        if (!isSessionKey(call)) return;
        if (preferences().edit().remove(SESSION_KEY).commit()) {
            call.resolve();
        } else {
            call.reject("Secure session storage is unavailable.");
        }
    }

    private boolean isSessionKey(PluginCall call) {
        if (SESSION_KEY.equals(call.getString("key"))) return true;
        call.reject("Invalid secure session key.");
        return false;
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFS_NAME, 0);
    }

    private SecretKey getSecretKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
        }

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }

    private String encrypt(String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getSecretKey());
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        ByteBuffer packed = ByteBuffer.allocate(iv.length + ciphertext.length);
        packed.put(iv).put(ciphertext);
        return Base64.encodeToString(packed.array(), Base64.NO_WRAP);
    }

    private String decrypt(String encrypted) throws Exception {
        byte[] packed = Base64.decode(encrypted, Base64.NO_WRAP);
        if (packed.length <= IV_LENGTH_BYTES) throw new IllegalArgumentException("Invalid secure session data.");
        ByteBuffer buffer = ByteBuffer.wrap(packed);
        byte[] iv = new byte[IV_LENGTH_BYTES];
        buffer.get(iv);
        byte[] ciphertext = new byte[buffer.remaining()];
        buffer.get(ciphertext);

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getSecretKey(), new GCMParameterSpec(128, iv));
        return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
    }
}

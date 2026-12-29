package app.gravilog.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

final class OneDriveAuth {
    static final String REDIRECT = "app.gravilog.mobile://oauth2redirect";
    private static final String ENDPOINT = "https://login.microsoftonline.com/consumers/oauth2/v2.0/";
    private static final String SCOPES = "offline_access https://graph.microsoft.com/Files.ReadWrite";
    private static final String KEY_ALIAS = "gravilog-onedrive-refresh";
    private final SharedPreferences settings;
    private String clientId;
    private final boolean bundled;
    private final SecureRandom random = new SecureRandom();
    private String verifier;
    private String state;
    private long startedAt;
    private String accessToken;
    private long expiresAt;

    OneDriveAuth(Context context, SharedPreferences settings) {
        this.settings = settings;
        String id = "";
        try (InputStream input = context.getAssets().open("onedrive-client-id")) {
            byte[] bytes = new byte[36];
            int length = 0;
            while (length < bytes.length) {
                int count = input.read(bytes, length, bytes.length - length);
                if (count == -1) break;
                length += count;
            }
            id = UUID.fromString(new String(bytes, 0, length, StandardCharsets.US_ASCII)).toString();
        } catch (IOException | IllegalArgumentException ignored) {
            // Builds without a registration keep using the local Android storage options.
        }
        bundled = !id.isEmpty();
        clientId = !bundled ? settings.getString("custom-client", "") : id;
    }

    boolean configured() { return bundled || settings.contains("custom-client"); }

    Uri begin(String registration) throws Exception {
        if (!configured()) {
            if (!registration.matches("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")) {
                throw new OneDriveHttp.Problem("请输入微软应用程序的客户端 ID（UUID）。");
            }
            clientId = UUID.fromString(registration).toString();
        }
        byte[] entropy = new byte[32];
        random.nextBytes(entropy);
        verifier = base64Url(entropy);
        random.nextBytes(entropy);
        state = base64Url(entropy);
        startedAt = android.os.SystemClock.elapsedRealtime();
        String challenge = base64Url(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        return Uri.parse(ENDPOINT + "authorize").buildUpon()
                .appendQueryParameter("client_id", clientId)
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("redirect_uri", REDIRECT)
                .appendQueryParameter("scope", SCOPES)
                .appendQueryParameter("prompt", "select_account")
                .appendQueryParameter("state", state)
                .appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256")
                .build();
    }

    static boolean isCallback(Uri uri) {
        if (uri == null || !uri.isHierarchical()) return false;
        // login.live.com may normalize the empty callback path to a single slash.
        String target = uri.buildUpon().clearQuery().fragment(null).build().toString();
        return REDIRECT.equals(target) || (REDIRECT + "/").equals(target);
    }

    boolean finish(Uri uri, String expectedDrive) throws Exception {
        String returnedState = uri.getQueryParameter("state");
        if (state == null || returnedState == null || !MessageDigest.isEqual(
                state.getBytes(StandardCharsets.US_ASCII), returnedState.getBytes(StandardCharsets.UTF_8))) return false;
        String proof = verifier;
        verifier = null;
        state = null;
        if (android.os.SystemClock.elapsedRealtime() - startedAt > 15 * 60 * 1000L) {
            throw new OneDriveHttp.Problem("登录已超时，请重新连接 OneDrive。");
        }
        String code = uri.getQueryParameter("code");
        if (code == null || code.isEmpty()) throw new OneDriveHttp.Problem("OneDrive 登录未完成，请重试。");
        requestToken(Map.of("grant_type", "authorization_code", "code", code,
                "redirect_uri", REDIRECT, "code_verifier", proof), null, expectedDrive);
        return true;
    }

    void expireAccessToken() {
        accessToken = null;
    }

    String token() throws Exception {
        requireConfiguration();
        if (accessToken != null && android.os.SystemClock.elapsedRealtime() < expiresAt) return accessToken;
        String refresh = loadRefresh();
        if (refresh == null) throw new OneDriveHttp.Problem("请在设置中重新连接 OneDrive。");
        requestToken(Map.of("grant_type", "refresh_token", "refresh_token", refresh), refresh, null);
        return accessToken;
    }

    private void requireConfiguration() throws IOException {
        if (!configured()) throw new OneDriveHttp.Problem("此安装包尚未配置 Gravilog 的微软应用，暂时无法登录 OneDrive。");
    }

    private void requestToken(Map<String, String> credentials, String previousRefresh, String expectedDrive) throws Exception {
        Map<String, String> fields = new LinkedHashMap<>(credentials);
        fields.put("client_id", clientId);
        fields.put("scope", SCOPES);
        StringBuilder form = new StringBuilder();
        for (Map.Entry<String, String> entry : fields.entrySet()) {
            if (form.length() != 0) form.append('&');
            form.append(entry.getKey()).append('=').append(URLEncoder.encode(entry.getValue(), "UTF-8"));
        }
        OneDriveHttp.Reply reply = OneDriveHttp.send("POST", ENDPOINT + "token",
                Map.of("Content-Type", "application/x-www-form-urlencoded"),
                form.toString().getBytes(StandardCharsets.UTF_8), 1024 * 1024);
        if (reply.code == 400 || reply.code == 401) throw new OneDriveHttp.Problem("微软未完成授权，请重新连接 OneDrive。");
        reply.require(200);
        JSONObject result = reply.json();
        String access = result.getString("access_token");
        String refresh = result.optString("refresh_token", previousRefresh);
        if (access.isEmpty() || refresh == null || refresh.isEmpty()) throw new OneDriveHttp.Problem("微软未授予持续同步权限。");
        if (expectedDrive != null && !expectedDrive.equals(new OneDriveGraph(OneDriveHttp::send, access).driveId())) {
            throw new OneDriveHttp.Problem("请使用此前连接此日记目录的个人 OneDrive 帐户。");
        }
        if (!refresh.equals(previousRefresh)) saveRefresh(refresh);
        accessToken = access;
        expiresAt = android.os.SystemClock.elapsedRealtime() + Math.max(0L, result.optInt("expires_in") - 90L) * 1000L;
    }

    private String refreshPreference() { return "refresh-" + clientId; }

    private String loadRefresh() throws IOException {
        String value = settings.getString(refreshPreference(), "");
        if (value.isEmpty()) return null;
        try {
            String[] parts = value.split(":", 2);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception error) {
            throw new OneDriveHttp.Problem("OneDrive 登录信息无法恢复，请重新连接。");
        }
    }

    private void saveRefresh(String token) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, secretKey());
        String encrypted = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" +
                Base64.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        SharedPreferences.Editor editor = settings.edit().putString(refreshPreference(), encrypted);
        if (!bundled) editor.putString("custom-client", clientId);
        if (!editor.commit()) {
            throw new OneDriveHttp.Problem("无法在本机保存 OneDrive 登录信息。");
        }
    }

    void disconnect() throws IOException {
        verifier = null;
        state = null;
        accessToken = null;
        expiresAt = 0;
        if (!settings.edit().remove(refreshPreference()).remove("custom-client").remove("folder").commit()) {
            throw new OneDriveHttp.Problem("无法清除本机的 OneDrive 连接。");
        }
    }

    private static SecretKey secretKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return (SecretKey) store.getKey(KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private static String base64Url(byte[] data) {
        return Base64.encodeToString(data, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }
}

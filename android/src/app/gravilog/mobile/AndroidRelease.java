package app.gravilog.mobile;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Set;
import java.util.function.LongConsumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

final class AndroidRelease {
    private static final String REPO = "luxinglong/gravilog";
    private static final Set<String> HOSTS = Set.of("github.com", "objects.githubusercontent.com",
            "release-assets.githubusercontent.com");
    final String version, url, digest;
    final long size, code;

    private AndroidRelease(String version, String url, JSONObject asset, long code) throws Exception {
        this.version = version;
        this.url = url;
        this.code = code;
        size = asset.getLong("size");
        digest = asset.getString("digest");
        if (size <= 0 || size > 512L * 1024 * 1024 || !digest.matches("sha256:[0-9a-f]{64}"))
            throw new IOException("Invalid release metadata");
    }

    static AndroidRelease check(long installed) throws Exception {
        URL api = new URL("https://api.github.com/repos/" + REPO + "/releases?per_page=30");
        HttpsURLConnection request = connect(api);
        try {
            if (request.getResponseCode() != 200) throw new IOException("Release lookup failed");
            try (InputStream in = request.getInputStream()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                for (int n; (n = in.read(buffer)) != -1;) {
                    if (data.size() + n > 4 * 1024 * 1024) throw new IOException("Release list too large");
                    data.write(buffer, 0, n);
                }
                return select(new JSONArray(data.toString("UTF-8")), installed);
            }
        } finally {
            request.disconnect();
        }
    }

    static AndroidRelease select(JSONArray list, long installed) throws Exception {
        AndroidRelease best = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject release = list.getJSONObject(i);
            String tag = release.optString("tag_name");
            if (release.optBoolean("draft") || release.optBoolean("prerelease")
                    || !tag.matches("v[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}(-android)?")) continue;
            String version = tag.substring(1).replace("-android", "");
            long code = 0;
            for (String part : version.split("[.]")) code = code * 1000 + Integer.parseInt(part);
            if (code <= (best == null ? installed : best.code)) continue;
            String name = "Gravilog-" + version + "-android.apk";
            String url = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + name;
            JSONArray assets = release.getJSONArray("assets");
            for (int j = 0; j < assets.length(); j++) {
                JSONObject asset = assets.getJSONObject(j);
                if (name.equals(asset.optString("name")) && url.equals(asset.optString("browser_download_url"))
                        && "uploaded".equals(asset.optString("state"))) {
                    best = new AndroidRelease(version, url, asset, code);
                    break;
                }
            }
        }
        return best;
    }

    private static HttpsURLConnection connect(URL url) throws IOException {
        HttpsURLConnection request = (HttpsURLConnection) url.openConnection();
        request.setRequestProperty("User-Agent", "Gravilog-Android");
        request.setInstanceFollowRedirects(false);
        request.setUseCaches(false);
        request.setConnectTimeout(15000);
        request.setReadTimeout(30000);
        return request;
    }

    void download(File file, LongConsumer progress) throws Exception {
        URL next = new URL(url);
        for (int hop = 0; hop <= 5; hop++) {
            if (!"https".equals(next.getProtocol()) || !HOSTS.contains(next.getHost())
                    || next.getPort() != -1 || next.getUserInfo() != null) throw new IOException("Unexpected address");
            HttpsURLConnection request = connect(next);
            try {
                int status = request.getResponseCode();
                if (status >= 300 && status < 400 && request.getHeaderField("Location") != null) {
                    next = new URL(next, request.getHeaderField("Location"));
                    continue;
                }
                if (status != 200) throw new IOException("Download failed");
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                long bytes = 0, last = 0;
                try (InputStream in = request.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) != -1;) {
                        bytes += n;
                        if (bytes > size || Thread.currentThread().isInterrupted()) throw new IOException();
                        hash.update(buffer, 0, n);
                        out.write(buffer, 0, n);
                        long now = System.nanoTime();
                        if (bytes == size || now - last > 120000000) {
                            progress.accept(bytes);
                            last = now;
                        }
                    }
                }
                StringBuilder actual = new StringBuilder("sha256:");
                for (byte b : hash.digest()) actual.append(Integer.toHexString(256 + (b & 255)).substring(1));
                if (bytes != size || !digest.contentEquals(actual)) throw new SecurityException();
                return;
            } finally {
                request.disconnect();
            }
        }
        throw new IOException("Too many redirects");
    }
}

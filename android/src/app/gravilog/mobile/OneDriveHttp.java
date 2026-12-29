package app.gravilog.mobile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class OneDriveHttp {
    static final class Problem extends IOException {
        final boolean retryable;
        final long retryAfterMs;

        Problem(String message) { this(message, false, 0); }

        Problem(String message, boolean retryable, long retryAfterMs) {
            super(message);
            this.retryable = retryable;
            this.retryAfterMs = retryAfterMs;
        }
    }

    interface Transport {
        Reply send(String method, String url, Map<String, String> headers, byte[] body, int limit) throws IOException;
    }

    static final class Reply {
        final int code;
        final String location;
        final byte[] body;
        final long retryAfterMs;

        Reply(int code, String location, byte[] body) {
            this(code, location, body, 0);
        }

        Reply(int code, String location, byte[] body, long retryAfterMs) {
            this.retryAfterMs = retryAfterMs;
            this.code = code;
            this.location = location;
            this.body = body;
        }

        JSONObject json() throws Exception {
            return new JSONObject(new String(body, StandardCharsets.UTF_8));
        }

        void require(int... allowed) throws IOException {
            for (int value : allowed) if (code == value) return;
            if (code == 401 || code == 403) throw new OneDriveHttp.Problem("OneDrive 授权已失效或权限不足，请重新连接。");
            if (code == 507) throw new OneDriveHttp.Problem("OneDrive 空间不足。");
            if (code == 429 || code == 408 || code == 500 || code == 502 || code == 503 || code == 504) {
                long delay = code == 429 && retryAfterMs == 0 ? 5000 : retryAfterMs;
                throw new Problem(code == 429 ? "OneDrive 请求受限，稍后自动重试。" : "OneDrive 暂时不可用，稍后自动重试。", true, delay);
            }
            throw new OneDriveHttp.Problem("OneDrive 无法完成当前操作（HTTP " + code + "）。");
        }
    }

    static long retryDelay(String value) {
        if (value == null) return 0;
        try {
            // Graph specifies seconds. Stay within the WebView timer range.
            return Math.min(2147483, Math.max(0, Long.parseLong(value.trim()))) * 1000;
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    static Reply send(String method, String address, Map<String, String> headers, byte[] body, int limit) throws IOException {
        return send(method, address, headers, body, limit, false);
    }

    static Reply send(String method, String address, Map<String, String> headers, byte[] body, int limit,
                      boolean quickProbe) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        connection.setRequestMethod(method);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        // Fail fast only on the first revision probe. Let slow but working
        // routes finish on the retry and allow full time for file transfers.
        connection.setConnectTimeout(quickProbe ? 3500 : 12000);
        connection.setReadTimeout(quickProbe ? 5000 : 15000);
        headers.forEach(connection::setRequestProperty);
        boolean complete = false;
        try {
            if (body != null) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }
            int code = connection.getResponseCode();
            if (code == -1) throw new java.io.EOFException();
            byte[] data = new byte[0];
            if (code >= 200 && code < 300 && code != 204) {
                long length = connection.getContentLengthLong();
                if (length > limit) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
                try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[16384];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (count > limit - output.size()) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
                        output.write(buffer, 0, count);
                    }
                    if (length >= 0 && output.size() != length && connection.getContentEncoding() == null) {
                        throw new java.io.EOFException();
                    }
                    data = output.toByteArray();
                }
            }
            // Closing a fully consumed stream allows the next check to reuse
            // the TLS connection. Never pool a partially read response.
            complete = (code >= 200 && code < 300) || code == 304;
            return new Reply(code, connection.getHeaderField("Location"), data,
                    retryDelay(connection.getHeaderField("Retry-After")));
        } catch (java.net.SocketTimeoutException | java.net.SocketException | java.net.UnknownHostException
                | java.io.EOFException | java.net.ProtocolException interrupted) {
            String stage = address.startsWith("https://login.microsoftonline.com/") ? "微软登录服务"
                    : headers.containsKey("Authorization") ? "OneDrive 接口" : "OneDrive 文件传输";
            String cause = interrupted instanceof java.net.UnknownHostException ? "域名解析失败"
                    : interrupted instanceof java.net.SocketTimeoutException ? "连接超时" : "连接中断";
            throw new Problem(stage + cause + "，请检查网络。", true, 0);
        } finally {
            if (!complete) connection.disconnect();
        }
    }

    private OneDriveHttp() {}
}

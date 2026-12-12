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
        Problem(String message) { super(message); }
    }

    interface Transport {
        Reply send(String method, String url, Map<String, String> headers, byte[] body, int limit) throws IOException;
    }

    static final class Reply {
        final int code;
        final String location;
        final byte[] body;

        Reply(int code, String location, byte[] body) {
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
            if (code == 429 || code >= 500) throw new OneDriveHttp.Problem("OneDrive 暂时不可用，请稍后重试。");
            if (code == 507) throw new OneDriveHttp.Problem("OneDrive 空间不足。");
            throw new OneDriveHttp.Problem("OneDrive 无法完成当前操作（HTTP " + code + "）。");
        }
    }

    static Reply send(String method, String address, Map<String, String> headers, byte[] body, int limit) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        connection.setRequestMethod(method);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(15000);
        headers.forEach(connection::setRequestProperty);
        try {
            if (body != null) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }
            int code = connection.getResponseCode();
            byte[] data = new byte[0];
            if (code >= 200 && code < 300 && code != 204) {
                if (connection.getContentLengthLong() > limit) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
                try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[16384];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (count > limit - output.size()) throw new OneDriveHttp.Problem("OneDrive 文件过大。");
                        output.write(buffer, 0, count);
                    }
                    data = output.toByteArray();
                }
            }
            return new Reply(code, connection.getHeaderField("Location"), data);
        } finally {
            connection.disconnect();
        }
    }

    private OneDriveHttp() {}
}

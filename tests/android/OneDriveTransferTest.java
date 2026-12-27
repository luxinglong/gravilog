package app.gravilog.mobile;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import org.json.JSONObject;

// Run on the JVM with an Android implementation jar (android-all) on the classpath.
// Simulated Graph replies only. No real credentials or network requests.
public final class OneDriveTransferTest {
    private static final String GRAPH = "https://graph.microsoft.com/v1.0/me/drive/";
    private static final String PERSONAL = "https://my.microsoftpersonalcontent.com/personal/example/";
    private static final String SIGNED = "?UniqueId={abc}&tempauth=mock-secret%2B%2F%3D";
    private static final byte[] DATA = {42, 0, 7};

    private static OneDriveHttp.Reply json(String body) {
        return new OneDriveHttp.Reply(200, null, body.getBytes(StandardCharsets.UTF_8));
    }

    private static void check(boolean condition) {
        if (!condition) throw new AssertionError("Unexpected OneDrive transfer");
    }

    private static void download(String first, String next, boolean allowed) throws Exception {
        int[] requests = {0};
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            check(method.equals("GET") && body == null);
            int step = requests[0]++;
            if (step == 0) {
                check(url.equals(GRAPH + "items/file/content") && "Bearer mock".equals(headers.get("Authorization")));
                return new OneDriveHttp.Reply(302, first, null);
            }
            check(headers.isEmpty());
            if (step == 1 && next != null) {
                check(url.equals(first));
                return new OneDriveHttp.Reply(307, next, null);
            }
            check(allowed && url.equals(next == null ? first : next));
            return new OneDriveHttp.Reply(200, null, DATA);
        }, "mock");
        try {
            check(Arrays.equals(DATA, graph.download(new JSONObject().put("id", "file"))));
            check(allowed);
        } catch (OneDriveHttp.Problem error) {
            if (allowed) throw error;
            check(!error.getMessage().contains("mock-secret") && !error.getMessage().contains("https://"));
            check(requests[0] == (next == null ? 1 : 2));
        }
    }

    private static void upload(String destination, boolean allowed) throws Exception {
        int[] requests = {0};
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            int step = requests[0]++;
            if (step <= 3) {
                check(url.startsWith(GRAPH) && "Bearer mock".equals(headers.get("Authorization")));
                if (step <= 1) return json("{\"id\":\"folder\",\"folder\":{}}");
                if (step == 2) return new OneDriveHttp.Reply(404, null, null);
                check(method.equals("POST") && url.endsWith(":/createUploadSession"));
                return json("{\"uploadUrl\":" + JSONObject.quote(destination) + "}");
            }
            check(allowed && method.equals("PUT") && url.equals(destination));
            check(!headers.containsKey("Authorization") && Arrays.equals(DATA, body));
            return json("{\"id\":\"preview\"}");
        }, "mock");
        try {
            graph.writeResource("folder", "resources/canvas/preview.png", DATA);
            check(allowed && requests[0] == 5);
        } catch (OneDriveHttp.Problem error) {
            if (allowed) throw error;
            check(requests[0] == 4 && !error.getMessage().contains("mock-secret"));
        }
    }

    public static void main(String[] args) throws Exception {
        download(PERSONAL + "_layouts/15/download.aspx?tempauth=mock-secret", null, true);
        download(PERSONAL + "download.aspx" + SIGNED, "https://abc.files.1drv.com/path" + SIGNED, true);
        download("https://a.storage.live.com:443/doc", null, true);
        download("https://storage.live.com/doc", null, true);
        download("https://ONEDRIVE.LIVE.COM/download", null, true);
        download("https://cdn.onedrive.com/path", null, true);
        upload(PERSONAL + "_api/upload" + SIGNED, true);
        upload("https://sn3302.up.1drv.com/up/test", true);
        String foreign = "https://my.microsoftpersonalcontent.com.example.org/path" + SIGNED;
        download(PERSONAL + "download", foreign, false);
        download(null, null, false);
        for (String rejected : new String[]{foreign, "http://my.microsoftpersonalcontent.com/path",
                "https://example.org@a.1drv.com/test", "https://a.1drv.com@example.org/test",
                "https://a.1drv.com:8443/path", "https://evilonedrive.live.com/path",
                "https://evil.live.com/path", "https://127.0.0.1/file", "/relative/path",
                "https://abc.files.1drv.com/path\r\nHeader: value", "https://a.1drv.com\\@else.example/path"}) {
            download(rejected, null, false);
            upload(rejected, false);
        }
        System.out.println("OneDrive download, redirect and upload checks passed.");
    }
}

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

    private static void publishPart() throws Exception {
        String file = DiaryFiles.revision(DATA) + ".json";
        int[] calls = {0};
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            if (calls[0]++ == 0) {
                check(method.equals("POST") && url.equals(GRAPH + "items/folder:/parts/" + file + ":/createUploadSession"));
                String request = new String(body, StandardCharsets.UTF_8);
                check(request.contains(file) && request.contains("fail") && !request.contains("parts/"));
                return json("{\"uploadUrl\":\"https://test.1drv.com/up\"}");
            }
            check(method.equals("PUT") && !headers.containsKey("Authorization") && Arrays.equals(DATA, body));
            return json("{\"id\":\"part\"}");
        }, "mock");
        graph.writePart("folder", "parts/" + file, DATA);
        try {
            graph.writePart("folder", "parts/" + file, new byte[]{0});
            throw new AssertionError("Accepted corrupted part");
        } catch (OneDriveHttp.Problem expected) { check(calls[0] == 2); }
    }

    private static void conditionalCheck() throws Exception {
        String known = "file\n\"{abc},7\"";
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            check(url.startsWith(GRAPH + "items/folder:/diary.json?"));
            check("\"{abc},7\"".equals(headers.get("If-None-Match")));
            return new OneDriveHttp.Reply(304, null, null);
        }, "mock");
        check(graph.checkDiary("folder", known) == null);
        for (String tag : new String[]{"*", "\"old\", \"new\"", "\"x\"\r\nX: evil"}) {
            OneDriveGraph invalid = new OneDriveGraph((method, url, headers, body, limit) -> {
                check(!headers.containsKey("If-None-Match"));
                return new OneDriveHttp.Reply(404, null, null);
            }, "mock");
            try {
                invalid.checkDiary("folder", "file\n" + tag);
                throw new AssertionError("Missing diary was treated as unchanged");
            } catch (OneDriveHttp.Problem expected) {
                check(expected.retryable);
            }
        }
    }

    private static void directDownload(boolean expired, boolean race) throws Exception {
        int[] calls = {0};
        String signed = PERSONAL + "download" + SIGNED;
        String metadata = new JSONObject().put("id", "file").put("file", new JSONObject()).put("eTag", "\"2\"")
                .put("@microsoft.graph.downloadUrl", signed).toString();
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            int step = calls[0]++;
            if (url.equals(signed)) {
                check(step == 1 && headers.isEmpty());
                return new OneDriveHttp.Reply(expired ? 403 : 200, null, DATA);
            }
            if (url.equals(PERSONAL + "fresh")) {
                check(step == 3 && headers.isEmpty());
                return new OneDriveHttp.Reply(200, null, DATA);
            }
            check("Bearer mock".equals(headers.get("Authorization")));
            if (step == 0) {
                check(url.contains("@microsoft.graph.downloadUrl") && "\"1\"".equals(headers.get("If-None-Match")));
                return json(metadata);
            }
            if (expired && step == 2) {
                check(url.equals(GRAPH + "items/file/content"));
                return new OneDriveHttp.Reply(302, PERSONAL + "fresh", null);
            }
            check(url.startsWith(GRAPH + "items/folder:/diary.json?") && !headers.containsKey("If-None-Match"));
            return json(race ? "{\"file\":{},\"id\":\"file\",\"eTag\":\"3\"}" : metadata);
        }, "mock");
        JSONObject file = graph.checkDiary("folder", "file\n\"1\"");
        try {
            check(Arrays.equals(DATA, graph.downloadDiary("folder", file)) && !race);
        } catch (OneDriveHttp.Problem changed) {
            check(race && changed.retryable);
        }
        check(calls[0] == (expired ? 5 : 3));
    }

    private static void metadataFallback() throws Exception {
        int[] calls = {0};
        OneDriveGraph graph = new OneDriveGraph((method, url, headers, body, limit) -> {
            check(url.startsWith(GRAPH) && headers.containsKey("Authorization"));
            if (calls[0]++ == 0) {
                check(url.contains("@microsoft.graph.downloadUrl"));
                return new OneDriveHttp.Reply(400, null, null);
            }
            check(!url.contains("@microsoft.graph.downloadUrl"));
            return json("{\"id\":\"file\",\"file\":{},\"eTag\":\"v1\"}");
        }, "mock");
        check("file\nv1".equals(OneDriveGraph.revision(graph.checkDiary("folder", ""))));
        try {
            graph.download(new JSONObject().put("id", "file").put("@microsoft.graph.downloadUrl",
                    "https://a.1drv.com.example.org/doc" + SIGNED));
            throw new AssertionError("Untrusted download URL accepted");
        } catch (OneDriveHttp.Problem rejected) {
            check(!rejected.retryable && !rejected.getMessage().contains("mock-secret"));
        }
        check(calls[0] == 2);
    }

    private static void parallelParts() throws Exception {
        org.json.JSONArray refs = new org.json.JSONArray();
        Map<String,Integer> files = new java.util.HashMap<>();
        for (int i=0;i<4;i++) {
            String hash = DiaryFiles.revision(new byte[]{(byte)i});
            files.put(hash,i);
            refs.put(new JSONObject().put("hash",hash).put("size",1));
        }
        java.util.concurrent.CountDownLatch concurrent = new java.util.concurrent.CountDownLatch(4);
        OneDriveGraph graph = new OneDriveGraph((method,url,headers,body,limit) -> {
            check(method.equals("GET") && body == null);
            if (url.startsWith(GRAPH)) {
                check("Bearer mock".equals(headers.get("Authorization")));
                concurrent.countDown();
                try { check(concurrent.await(5, java.util.concurrent.TimeUnit.SECONDS)); }
                catch (InterruptedException e) { throw new java.io.IOException(e); }
                int start = url.indexOf("parts/")+6;
                int n = files.get(url.substring(start,start+64));
                if(n==2)return new OneDriveHttp.Reply(429,null,new byte[0],12000);
                return json("{\"id\":\"f\",\"file\":{},\"@microsoft.graph.downloadUrl\":\"" + PERSONAL + n + "\"}");
            }
            check(url.startsWith(PERSONAL) && headers.isEmpty() && limit==1);
            int n=Integer.parseInt(url.substring(PERSONAL.length()));
            return new OneDriveHttp.Reply(200,null,new byte[]{(byte)(n==3 ? 9 : n)});
        }, "mock");
        java.util.concurrent.ExecutorService pool=java.util.concurrent.Executors.newFixedThreadPool(4);
        try {
            Object[] results=graph.readParts("folder",refs,pool);
            check(Arrays.equals((byte[])results[0],new byte[]{0}));
            check(Arrays.equals((byte[])results[1],new byte[]{1}));
            check(((OneDriveHttp.Problem)results[2]).retryAfterMs==12000);
            check(!((OneDriveHttp.Problem)results[3]).retryable);
            refs.put(refs.getJSONObject(0));
            try { graph.readParts("folder",refs,pool); throw new AssertionError("Unbounded batch"); }
            catch(OneDriveHttp.Problem expected) { check(!expected.retryable); }
        } finally { pool.shutdownNow(); }
    }

    private static void transientErrors() throws Exception {
        check(OneDriveHttp.retryDelay(" 17 ") == 17000);
        check(OneDriveHttp.retryDelay("-1") == 0 && OneDriveHttp.retryDelay("invalid") == 0);
        for (int status : new int[]{401, 403, 412, 429, 500, 502, 503, 504, 507}) {
            try {
                new OneDriveHttp.Reply(status, null, null, 17000).require(200);
                throw new AssertionError("Accepted failed Graph request");
            } catch (OneDriveHttp.Problem problem) {
                boolean retry = status == 429 || (status >= 500 && status < 507);
                check(problem.retryable == retry && problem.retryAfterMs == (retry ? 17000 : 0));
            }
        }
    }

    public static void main(String[] args) throws Exception {
        parallelParts();
        publishPart();
        conditionalCheck();
        metadataFallback();
        directDownload(false, false);
        directDownload(true, false);
        directDownload(false, true);
        transientErrors();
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

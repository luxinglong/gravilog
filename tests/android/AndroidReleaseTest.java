package app.gravilog.mobile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.json.JSONArray;
import org.json.JSONObject;

// Run on JDK 17 with org.json on the test classpath. Optional argument is the
// GitHub releases JSON for a smoke check against the published 0.2.16 package.
public final class AndroidReleaseTest {
    private static JSONObject release(String tag) {
        String version = tag.substring(1).replace("-android", "");
        String name = "Gravilog-" + version + "-android.apk";
        JSONObject asset = new JSONObject().put("state", "uploaded").put("name", name)
                .put("digest", "sha256:" + "3".repeat(64)).put("size", 10485760)
                .put("browser_download_url", "https://github.com/luxinglong/gravilog/releases/download/" + tag + "/" + name);
        return new JSONObject().put("tag_name", tag).put("assets", new JSONArray().put(asset));
    }

    public static void main(String[] args) throws Exception {
        JSONObject foreign = release("v0.3.0");
        foreign.getJSONArray("assets").getJSONObject(0).put("browser_download_url", "https://example.org/a.apk");
        JSONArray list = new JSONArray().put(release("v0.2.9")).put(release("v0.2.10-android"))
                .put(release("v0.2.11").put("prerelease", true)).put(release("v0.2.12").put("draft", true))
                .put(release("v0.2.15-windows")).put(foreign);
        if (!"0.2.10".equals(AndroidRelease.select(list, 2008).version)) throw new AssertionError();
        if (AndroidRelease.select(list, 2010) != null) throw new AssertionError();
        for (String key : new String[] {"digest", "size"}) {
            JSONObject invalid = release("v0.2.16");
            invalid.getJSONArray("assets").getJSONObject(0).put(key, key.equals("digest") ? "invalid" : 0);
            try {
                AndroidRelease.select(new JSONArray().put(invalid), 2015);
                throw new AssertionError("Accepted invalid " + key);
            } catch (IOException expected) {}
        }
        if (args.length > 0) {
            JSONArray published = new JSONArray(Files.readString(Path.of(args[0])));
            for (int i = 0; i < published.length(); i++) {
                JSONObject item = published.getJSONObject(i);
                if (!"v0.2.16".equals(item.getString("tag_name"))) continue;
                AndroidRelease found = AndroidRelease.select(new JSONArray().put(item), 2015);
                if (found.code != 2016 || found.size != 16982915) throw new AssertionError();
                return;
            }
            throw new AssertionError("Missing fixture release");
        }
    }
}

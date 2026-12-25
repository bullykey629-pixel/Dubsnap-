package app.dubsnap.studio;

import android.content.ContentResolver;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class ApiClient {

    private static volatile String activeBaseUrl = trimSlash(BuildConfig.DUBSNAP_APP_URL);

    private static String trimSlash(String raw) {
        if (raw == null) return "";
        return raw.endsWith("/") ? raw.substring(0, raw.length() - 1) : raw;
    }

    public static String baseUrl() {
        return activeBaseUrl;
    }

    /**
     * Checks primary DUBSNAP_APP_URL (/api/status) and automatically switches to FALLBACK_APP_URL
     * if primary is unreachable or not returning JSON API responses.
     */
    public static void ensureReachableBackend() {
        if (checkStatus(trimSlash(BuildConfig.DUBSNAP_APP_URL))) {
            activeBaseUrl = trimSlash(BuildConfig.DUBSNAP_APP_URL);
            return;
        }
        String fallback = trimSlash(BuildConfig.FALLBACK_APP_URL);
        if (!fallback.isEmpty() && checkStatus(fallback)) {
            activeBaseUrl = fallback;
        }
    }

    private static boolean checkStatus(String origin) {
        if (origin.isEmpty()) return false;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(origin + "/api/status");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(4500);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                String body = readStream(conn.getInputStream());
                JSONObject obj = new JSONObject(body);
                return obj.has("ffmpegAvailable") || obj.has("geminiConfigured");
            }
        } catch (Exception ignored) {
            // unreachable or non-JSON
        } finally {
            if (conn != null) conn.disconnect();
        }
        return false;
    }

    public static String resolveUrl(String pathOrUrl) {
        if (pathOrUrl == null || pathOrUrl.isEmpty()) return "";
        if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl;
        return baseUrl() + (pathOrUrl.startsWith("/") ? pathOrUrl : "/" + pathOrUrl);
    }

    private static String readStream(InputStream in) throws IOException {
        if (in == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private static JSONObject postJson(String path, JSONObject body, int timeoutMs) throws Exception {
        URL url = new URL(resolveUrl(path));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(timeoutMs);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        conn.setFixedLengthStreamingMode(payload.length);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
        }

        int code = conn.getResponseCode();
        String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
        conn.disconnect();

        JSONObject json = resp.isEmpty() ? new JSONObject() : new JSONObject(resp);
        if (code < 200 || code >= 300) {
            throw new IOException(json.optString("error", "Server error HTTP " + code));
        }
        return json;
    }

    public static JSONObject fetchStatus() throws Exception {
        URL url = new URL(resolveUrl("/api/status"));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        int code = conn.getResponseCode();
        String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
        conn.disconnect();
        if (code < 200 || code >= 300) {
            throw new IOException("Status error HTTP " + code);
        }
        return new JSONObject(resp);
    }

    public static File downloadRemoteVideoToCache(Context ctx, String remoteVideoUrl) throws Exception {
        String proxyUrl = resolveUrl("/api/video/proxy?url=" + URLEncoder.encode(remoteVideoUrl, "UTF-8"));
        URL url = new URL(proxyUrl);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(60000);

        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            String err = readStream(conn.getErrorStream());
            conn.disconnect();
            String msg = "Could not load remote video.";
            try {
                msg = new JSONObject(err).optString("error", msg);
            } catch (Exception ignored) {}
            throw new IOException(msg);
        }

        File outFile = new File(ctx.getCacheDir(), "remote_" + System.currentTimeMillis() + ".mp4");
        try (InputStream is = conn.getInputStream();
             FileOutputStream fos = new FileOutputStream(outFile)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) {
                fos.write(buf, 0, n);
            }
        } finally {
            conn.disconnect();
        }
        return outFile;
    }

    public static String uploadVideo(ContentResolver resolver, Uri videoUri, String ext, long fileSizeBytes) throws Exception {
        String safeExt = (ext == null || ext.isEmpty()) ? "mp4" : ext.replaceAll("[^a-zA-Z0-9]", "").toLowerCase();

        if (fileSizeBytes <= 0) {
            try (AssetFileDescriptor afd = resolver.openAssetFileDescriptor(videoUri, "r")) {
                if (afd != null && afd.getLength() > 0) {
                    fileSizeBytes = afd.getLength();
                }
            } catch (Exception ignored) {}
        }

        // Single request for <= 4 MB
        if (fileSizeBytes > 0 && fileSizeBytes <= 4L * 1024L * 1024L) {
            URL url = new URL(resolveUrl("/api/video/upload?ext=" + URLEncoder.encode(safeExt, "UTF-8")));
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(60000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/octet-stream");
            conn.setFixedLengthStreamingMode(fileSizeBytes);

            try (InputStream is = resolver.openInputStream(videoUri);
                 OutputStream os = conn.getOutputStream()) {
                if (is == null) throw new IOException("Could not open selected video file.");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = is.read(buf)) != -1) {
                    os.write(buf, 0, n);
                }
            }

            int code = conn.getResponseCode();
            String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            conn.disconnect();
            JSONObject json = new JSONObject(resp);
            if (code < 200 || code >= 300) {
                throw new IOException(json.optString("error", "Video upload failed."));
            }
            return json.getString("videoId");
        }

        // Chunked upload (4 MB chunks) for large videos or unknown size
        long totalBytes = Math.max(fileSizeBytes, 1L);
        JSONObject initBody = new JSONObject();
        initBody.put("ext", safeExt);
        initBody.put("totalBytes", totalBytes);
        String videoId = postJson("/api/video/upload/init", initBody, 20000).getString("videoId");

        long written = 0L;
        int chunkIndex = 0;
        final int chunkSize = 4 * 1024 * 1024;
        try (InputStream is = resolver.openInputStream(videoUri)) {
            if (is == null) throw new IOException("Could not open selected video file.");
            byte[] buf = new byte[64 * 1024];
            while (true) {
                ByteArrayOutputStream chunkBuf = new ByteArrayOutputStream();
                int n;
                while (chunkBuf.size() < chunkSize && (n = is.read(buf)) != -1) {
                    chunkBuf.write(buf, 0, n);
                }
                if (chunkBuf.size() == 0) break;

                byte[] bytes = chunkBuf.toByteArray();
                URL chunkUrl = new URL(resolveUrl("/api/video/upload/chunk?videoId="
                        + URLEncoder.encode(videoId, "UTF-8") + "&index=" + chunkIndex));
                HttpURLConnection conn = (HttpURLConnection) chunkUrl.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/octet-stream");
                conn.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                int code = conn.getResponseCode();
                String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
                conn.disconnect();
                if (code < 200 || code >= 300) {
                    throw new IOException("Upload chunk failed: " + resp);
                }
                written += bytes.length;
                chunkIndex++;
            }
        }

        JSONObject doneBody = new JSONObject();
        doneBody.put("videoId", videoId);
        doneBody.put("expectedBytes", written);
        postJson("/api/video/upload/complete", doneBody, 20000);
        return videoId;
    }

    public static JSONObject transcribeAudio(
            String audioBase64,
            String mimeType,
            String sourceLang,
            String engineMode
    ) throws Exception {
        JSONObject body = new JSONObject();
        body.put("audioBase64", audioBase64);
        body.put("mimeType", (mimeType == null || mimeType.isEmpty()) ? "audio/wav" : mimeType);
        body.put("sourceLang", sourceLang);
        body.put("engineMode", engineMode);
        return postJson("/api/dub/transcribe", body, 90000);
    }

    public static JSONObject transcribeVideo(
            String videoId,
            String sourceLang,
            String engineMode
    ) throws Exception {
        JSONObject body = new JSONObject();
        body.put("videoId", videoId);
        body.put("sourceLang", sourceLang);
        body.put("engineMode", engineMode);
        return postJson("/api/dub/transcribe", body, 60000);
    }

    public interface ProgressCallback {
        void onProgress(int percent, long downloadedBytes, long totalBytes);
    }

    public static void downloadToFile(String pathOrUrl, File outFile, ProgressCallback cb) throws Exception {
        URL url = new URL(resolveUrl(pathOrUrl));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("GET");
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(120000);

        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            String err = readStream(conn.getErrorStream());
            conn.disconnect();
            String msg = "Download failed (HTTP " + code + ")";
            try {
                msg = new JSONObject(err).optString("error", msg);
            } catch (Exception ignored) {}
            throw new IOException(msg);
        }

        long total = conn.getContentLengthLong();
        long downloaded = 0L;
        try (InputStream is = conn.getInputStream();
             FileOutputStream fos = new FileOutputStream(outFile)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) {
                fos.write(buf, 0, n);
                downloaded += n;
                if (cb != null && total > 0) {
                    int pct = (int) Math.min(100L, (downloaded * 100L) / total);
                    cb.onProgress(pct, downloaded, total);
                }
            }
            fos.flush();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
            throw e;
        } finally {
            conn.disconnect();
        }

        if (!outFile.exists() || outFile.length() == 0) {
            throw new IOException("Downloaded file was empty.");
        }
    }

    public static Map<String, String> translateSegments(
            List<Models.DubSegment> segments,
            String sourceLang,
            String targetLang,
            String engineMode
    ) throws Exception {
        JSONArray arr = new JSONArray();
        for (Models.DubSegment s : segments) {
            JSONObject obj = new JSONObject();
            obj.put("id", s.id);
            obj.put("start", s.start);
            obj.put("end", s.end);
            obj.put("originalText", s.originalText == null ? "" : s.originalText);
            arr.put(obj);
        }

        JSONObject body = new JSONObject();
        body.put("segments", arr);
        body.put("sourceLang", sourceLang);
        body.put("targetLang", targetLang);
        body.put("engineMode", engineMode);

        JSONObject resp = postJson("/api/dub/translate", body, 45000);
        JSONArray list = resp.optJSONArray("translations");
        Map<String, String> result = new HashMap<>();
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject item = list.getJSONObject(i);
                result.put(item.getString("id"), item.optString("translatedText", ""));
            }
        }
        return result;
    }

    public static JSONObject synthesizeTts(
            String text,
            String targetLang,
            String voice,
            String engineMode
    ) throws Exception {
        JSONObject body = new JSONObject();
        body.put("text", text);
        body.put("targetLang", targetLang);
        body.put("voice", voice);
        body.put("engineMode", engineMode);
        return postJson("/api/dub/tts", body, 45000);
    }

    public static Models.MuxResult muxVideo(
            String videoId,
            boolean isDemo,
            String fileName,
            String targetLang,
            double originalVolume,
            List<Models.DubSegment> readySegments
    ) throws Exception {
        JSONArray arr = new JSONArray();
        for (Models.DubSegment s : readySegments) {
            if (s.audioBase64 == null || s.audioBase64.isEmpty()) continue;
            JSONObject obj = new JSONObject();
            obj.put("start", s.start);
            obj.put("end", s.end);
            obj.put("audioBase64", s.audioBase64);
            obj.put("mimeType", s.audioMimeType == null ? "audio/mpeg" : s.audioMimeType);
            arr.put(obj);
        }

        JSONObject body = new JSONObject();
        body.put("videoId", videoId == null ? "" : videoId);
        body.put("isDemo", isDemo);
        body.put("fileName", fileName == null || fileName.isEmpty() ? "video.mp4" : fileName);
        body.put("targetLang", targetLang);
        body.put("originalVolume", originalVolume);
        body.put("segments", arr);

        JSONObject resp = postJson("/api/video/mux", body, 120000);
        Models.MuxResult result = new Models.MuxResult();
        result.jobId = resp.getString("jobId");
        result.downloadUrl = resolveUrl(resp.getString("downloadUrl"));
        result.fileName = resp.optString("fileName", "dubbed_video.mp4");
        result.sizeBytes = resp.optLong("sizeBytes", 0L);
        return result;
    }

    public static byte[] exportCombinedWav(double durationSec, List<Models.DubSegment> readySegments) throws Exception {
        JSONArray arr = new JSONArray();
        for (Models.DubSegment s : readySegments) {
            if (s.audioBase64 == null || s.audioBase64.isEmpty()) continue;
            JSONObject obj = new JSONObject();
            obj.put("start", s.start);
            obj.put("end", s.end);
            obj.put("audioBase64", s.audioBase64);
            obj.put("mimeType", s.audioMimeType == null ? "audio/mpeg" : s.audioMimeType);
            arr.put(obj);
        }

        JSONObject body = new JSONObject();
        body.put("durationSec", durationSec);
        body.put("segments", arr);

        URL url = new URL(resolveUrl("/api/audio/export-wav"));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(60000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

        byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
        conn.setFixedLengthStreamingMode(payload.length);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(payload);
        }

        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
            String err = readStream(conn.getErrorStream());
            conn.disconnect();
            throw new IOException("WAV export failed: " + err);
        }

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (InputStream is = conn.getInputStream()) {
            byte[] buf = new byte[32 * 1024];
            int n;
            while ((n = is.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
        } finally {
            conn.disconnect();
        }
        return baos.toByteArray();
    }
}

package app.dubsnap.studio;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

public class Models {

    public static class LanguageOption {
        public final String code;
        public final String label;
        public final String nativeLabel;
        public final String region;

        public LanguageOption(String code, String label, String nativeLabel, String region) {
            this.code = code;
            this.label = label;
            this.nativeLabel = nativeLabel;
            this.region = region;
        }

        public String displayName() {
            return label + " (" + nativeLabel + ")";
        }

        @Override
        public String toString() {
            return displayName();
        }
    }

    public static class VoiceOption {
        public final String id;
        public final String label;
        public final String tone;

        public VoiceOption(String id, String label, String tone) {
            this.id = id;
            this.label = label;
            this.tone = tone;
        }

        @Override
        public String toString() {
            return label + " — " + tone;
        }
    }

    public static class DubSegment {
        public String id;
        public double start;
        public double end;
        public String originalText;
        public String translatedText;
        public String audioBase64;
        public String audioMimeType;
        public String audioEngine; // "gemini", "backup-tts", etc.
        public String status; // "idle", "pending", "ready", "error"

        public DubSegment(String id, double start, double end, String originalText) {
            this.id = id;
            this.start = start;
            this.end = end;
            this.originalText = originalText;
            this.translatedText = "";
            this.audioBase64 = "";
            this.audioMimeType = "audio/mpeg";
            this.audioEngine = "";
            this.status = "idle";
        }
    }

    public static class DubHistoryItem {
        public String id;
        public String fileName;
        public String sourceLang;
        public String targetLang;
        public String voice;
        public String engineUsed;
        public double durationSec;
        public int segmentCount;
        public String createdAt;
        public List<DubSegment> segments = new ArrayList<>();
    }

    public static class MuxResult {
        public String jobId;
        public String downloadUrl;
        public String fileName;
        public long sizeBytes;
    }

    public static final List<LanguageOption> LANGUAGES = Arrays.asList(
            new LanguageOption("hi", "Hindi", "हिन्दी", "South Asia"),
            new LanguageOption("en", "English", "English", "Global"),
            new LanguageOption("ur", "Urdu", "اردو", "South Asia"),
            new LanguageOption("bn", "Bengali", "বাংলা", "South Asia"),
            new LanguageOption("ta", "Tamil", "தமிழ்", "South Asia"),
            new LanguageOption("te", "Telugu", "తెలుగు", "South Asia"),
            new LanguageOption("mr", "Marathi", "मराठी", "South Asia"),
            new LanguageOption("gu", "Gujarati", "ગુજરાતી", "South Asia"),
            new LanguageOption("pa", "Punjabi", "ਪੰਜਾਬੀ", "South Asia"),
            new LanguageOption("es", "Spanish", "Español", "Europe & Americas"),
            new LanguageOption("fr", "French", "Français", "Europe & Americas"),
            new LanguageOption("de", "German", "Deutsch", "Europe & Americas"),
            new LanguageOption("pt", "Portuguese", "Português", "Europe & Americas"),
            new LanguageOption("it", "Italian", "Italiano", "Europe & Americas"),
            new LanguageOption("ru", "Russian", "Русский", "Europe & Eurasia"),
            new LanguageOption("ar", "Arabic", "العربية", "Middle East"),
            new LanguageOption("tr", "Turkish", "Türkçe", "Middle East & Europe"),
            new LanguageOption("ja", "Japanese", "日本語", "East Asia"),
            new LanguageOption("ko", "Korean", "한국어", "East Asia"),
            new LanguageOption("zh", "Chinese", "中文", "East Asia"),
            new LanguageOption("id", "Indonesian", "Bahasa Indonesia", "Southeast Asia"),
            new LanguageOption("vi", "Vietnamese", "Tiếng Việt", "Southeast Asia")
    );

    public static final List<VoiceOption> VOICES = Arrays.asList(
            new VoiceOption("Kore", "Kore", "Warm & Clear"),
            new VoiceOption("Puck", "Puck", "Energetic & Crisp"),
            new VoiceOption("Charon", "Charon", "Deep & Calm"),
            new VoiceOption("Fenrir", "Fenrir", "Bold & Direct"),
            new VoiceOption("Zephyr", "Zephyr", "Bright & Natural")
    );

    public static List<DubSegment> createDemoSegments() {
        List<DubSegment> list = new ArrayList<>();
        list.add(new DubSegment("demo-1", 0.3, 3.9,
                "Welcome to our quick walkthrough on turning any video into a global story."));
        list.add(new DubSegment("demo-2", 4.1, 8.1,
                "Select your target language, press dub, and your synced soundtrack is ready in seconds."));
        list.add(new DubSegment("demo-3", 8.3, 11.7,
                "Even during high traffic limits, the built-in backup engine keeps every video moving."));
        return list;
    }

    public static String getLanguageLabel(String code) {
        if ("auto".equalsIgnoreCase(code)) return "Auto Detect";
        for (LanguageOption l : LANGUAGES) {
            if (l.code.equalsIgnoreCase(code)) return l.displayName();
        }
        return code == null ? "" : code.toUpperCase(Locale.US);
    }

    public static String formatTimecode(double sec) {
        if (sec < 0) sec = 0;
        int totalTenths = (int) Math.round(sec * 10.0);
        int mins = totalTenths / 600;
        int rem = totalTenths % 600;
        int secs = rem / 10;
        int tenths = rem % 10;
        return String.format(Locale.US, "%02d:%02d.%d", mins, secs, tenths);
    }

    public static String formatSrtTime(double sec) {
        if (sec < 0) sec = 0;
        long totalMs = Math.round(sec * 1000.0);
        long hours = totalMs / 3600000L;
        long mins = (totalMs % 3600000L) / 60000L;
        long secs = (totalMs % 60000L) / 1000L;
        long ms = totalMs % 1000L;
        return String.format(Locale.US, "%02d:%02d:%02d,%03d", hours, mins, secs, ms);
    }

    public static String formatFileSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        double kb = bytes / 1024.0;
        if (kb < 1024) return String.format(Locale.US, "%.0f KB", kb);
        return String.format(Locale.US, "%.2f MB", kb / 1024.0);
    }

    public static String generateSrt(List<DubSegment> segments) {
        StringBuilder sb = new StringBuilder();
        int idx = 1;
        for (DubSegment s : segments) {
            String text = (s.translatedText != null && !s.translatedText.trim().isEmpty())
                    ? s.translatedText.trim()
                    : (s.originalText != null ? s.originalText.trim() : "");
            if (text.isEmpty()) continue;
            sb.append(idx++).append("\n")
                    .append(formatSrtTime(s.start)).append(" --> ").append(formatSrtTime(s.end)).append("\n")
                    .append(text).append("\n\n");
        }
        return sb.toString().trim();
    }

    public static List<DubSegment> splitTranscript(String rawText, double totalDurationSec) {
        List<DubSegment> out = new ArrayList<>();
        if (rawText == null || rawText.trim().isEmpty()) return out;
        String[] parts = rawText.trim().split("(?<=[.!?।])\\s+|\\n+");
        List<String> lines = new ArrayList<>();
        for (String p : parts) {
            String t = p.trim();
            if (!t.isEmpty()) lines.add(t);
        }
        if (lines.isEmpty()) return out;
        double safeDur = Math.max(lines.size() * 2.5, totalDurationSec);
        double slot = safeDur / lines.size();
        for (int i = 0; i < lines.size(); i++) {
            double start = i * slot;
            double end = Math.max(start + 1.0, (i + 1) * slot - 0.1);
            out.add(new DubSegment("seg_" + System.currentTimeMillis() + "_" + i, start, end, lines.get(i)));
        }
        return out;
    }
}

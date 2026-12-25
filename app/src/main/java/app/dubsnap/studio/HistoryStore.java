package app.dubsnap.studio;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class HistoryStore {
    private static final String PREF_NAME = "dubsnap_history_prefs";
    private static final String KEY_ITEMS = "history_json";

    public static List<Models.DubHistoryItem> load(Context ctx) {
        List<Models.DubHistoryItem> items = new ArrayList<>();
        SharedPreferences prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_ITEMS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                Models.DubHistoryItem item = new Models.DubHistoryItem();
                item.id = o.optString("id");
                item.fileName = o.optString("fileName", "video.mp4");
                item.sourceLang = o.optString("sourceLang", "auto");
                item.targetLang = o.optString("targetLang", "hi");
                item.voice = o.optString("voice", "Kore");
                item.engineUsed = o.optString("engineUsed", "Auto");
                item.durationSec = o.optDouble("durationSec", 12.0);
                item.segmentCount = o.optInt("segmentCount", 0);
                item.createdAt = o.optString("createdAt", "");
                JSONArray segs = o.optJSONArray("segments");
                if (segs != null) {
                    for (int j = 0; j < segs.length(); j++) {
                        JSONObject s = segs.getJSONObject(j);
                        Models.DubSegment seg = new Models.DubSegment(
                                s.optString("id", "seg_" + j),
                                s.optDouble("start", 0),
                                s.optDouble("end", 2),
                                s.optString("originalText", "")
                        );
                        seg.translatedText = s.optString("translatedText", "");
                        item.segments.add(seg);
                    }
                }
                items.add(item);
            }
        } catch (Exception ignored) {
            // return empty on corrupt storage
        }
        return items;
    }

    public static void save(Context ctx, List<Models.DubHistoryItem> items) {
        JSONArray arr = new JSONArray();
        int limit = Math.min(items.size(), 30);
        try {
            for (int i = 0; i < limit; i++) {
                Models.DubHistoryItem item = items.get(i);
                JSONObject o = new JSONObject();
                o.put("id", item.id);
                o.put("fileName", item.fileName);
                o.put("sourceLang", item.sourceLang);
                o.put("targetLang", item.targetLang);
                o.put("voice", item.voice);
                o.put("engineUsed", item.engineUsed);
                o.put("durationSec", item.durationSec);
                o.put("segmentCount", item.segmentCount);
                o.put("createdAt", item.createdAt);
                JSONArray segs = new JSONArray();
                for (Models.DubSegment seg : item.segments) {
                    JSONObject s = new JSONObject();
                    s.put("id", seg.id);
                    s.put("start", seg.start);
                    s.put("end", seg.end);
                    s.put("originalText", seg.originalText);
                    s.put("translatedText", seg.translatedText);
                    segs.put(s);
                }
                o.put("segments", segs);
                arr.put(o);
            }
        } catch (Exception ignored) {
            // ignore serialization failure
        }
        ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_ITEMS, arr.toString())
                .apply();
    }
}

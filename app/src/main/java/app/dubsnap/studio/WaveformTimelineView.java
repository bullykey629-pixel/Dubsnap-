package app.dubsnap.studio;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.View;

import androidx.annotation.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Custom interactive Multi-Track Timeline View matching WaveformTimeline.tsx:
 * - Time ruler with major + minor graduation ticks
 * - Top lane: dual-color Original waveform bars (Indigo played vs lavender unplayed)
 * - Bottom lane: color-coded Dubbed segment blocks (Teal / Amber / Slate)
 * - Live Rose playhead needle with diamond cap & touch-to-seek scrubbing
 */
public class WaveformTimelineView extends View {

    public interface OnSeekListener {
        void onSeek(double timeSec);
    }

    private float[] peaks = defaultPeaks();
    private final List<Models.DubSegment> segments = new ArrayList<>();
    private double durationSec = 12.0;
    private double currentTimeSec = 0.0;
    private OnSeekListener seekListener;

    private final Paint rulerTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint tickMajorPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint tickMinorPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint trackBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint trackBorderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dividerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wavePlayedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint waveUnplayedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint blockPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint blockTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint playheadPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF tempRect = new RectF();
    private final Path diamondPath = new Path();

    public WaveformTimelineView(Context context) {
        super(context);
        init();
    }

    public WaveformTimelineView(Context context, @Nullable AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public WaveformTimelineView(Context context, @Nullable AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        float d = getResources().getDisplayMetrics().density;

        rulerTextPaint.setColor(0xFF64748B);
        rulerTextPaint.setTextSize(10f * d);
        rulerTextPaint.setTypeface(android.graphics.Typeface.MONOSPACE);

        tickMajorPaint.setColor(0xFF94A3B8);
        tickMajorPaint.setStrokeWidth(1f * d);

        tickMinorPaint.setColor(0xFFCBD5E1);
        tickMinorPaint.setStrokeWidth(1f * d);

        trackBgPaint.setColor(0xFFF5F7FF);
        trackBorderPaint.setColor(0xFFDDE4F0);
        trackBorderPaint.setStyle(Paint.Style.STROKE);
        trackBorderPaint.setStrokeWidth(1f * d);

        dividerPaint.setColor(0xFFDDE4F0);
        dividerPaint.setStrokeWidth(1f * d);

        wavePlayedPaint.setColor(0xFF4F46E5);
        waveUnplayedPaint.setColor(0xFFC7D2FE);

        blockTextPaint.setColor(0xFFFFFFFF);
        blockTextPaint.setTextSize(10f * d);
        blockTextPaint.setFakeBoldText(true);
        blockTextPaint.setTypeface(android.graphics.Typeface.MONOSPACE);

        playheadPaint.setColor(0xFFE11D48);
        playheadPaint.setStrokeWidth(2f * d);
    }

    private static float[] defaultPeaks() {
        float[] p = new float[84];
        for (int i = 0; i < p.length; i++) {
            p[i] = 0.18f + 0.18f * (float) Math.abs(Math.sin(i * 0.45));
        }
        return p;
    }

    public static float[] buildDemoPeaks() {
        float[] p = new float[96];
        List<Models.DubSegment> demo = Models.createDemoSegments();
        for (int i = 0; i < p.length; i++) {
            double t = (i / (double) p.length) * 12.0;
            boolean active = false;
            for (Models.DubSegment s : demo) {
                if (t >= s.start && t <= s.end) {
                    active = true;
                    break;
                }
            }
            p[i] = active ? (0.35f + (float) Math.abs(Math.sin(i * 0.65)) * 0.60f) : 0.10f;
        }
        return p;
    }

    public void setOnSeekListener(OnSeekListener listener) {
        this.seekListener = listener;
    }

    public void setTimelineData(float[] newPeaks, List<Models.DubSegment> segs, double durationSec) {
        this.peaks = (newPeaks != null && newPeaks.length > 0) ? newPeaks : defaultPeaks();
        this.segments.clear();
        if (segs != null) this.segments.addAll(segs);
        this.durationSec = Math.max(1.0, durationSec);
        invalidate();
    }

    public void setCurrentTimeSec(double currentTimeSec) {
        this.currentTimeSec = Math.max(0.0, currentTimeSec);
        invalidate();
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE) {
            if (getParent() != null) {
                getParent().requestDisallowInterceptTouchEvent(true);
            }
            float w = Math.max(1f, getWidth());
            float pct = Math.max(0f, Math.min(1f, event.getX() / w));
            double seekTo = pct * Math.max(1.0, durationSec);
            if (seekListener != null) seekListener.onSeek(seekTo);
            return true;
        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            if (getParent() != null) {
                getParent().requestDisallowInterceptTouchEvent(false);
            }
            return true;
        }
        return super.onTouchEvent(event);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float d = getResources().getDisplayMetrics().density;
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float rulerH = 22f * d;
        float trackTop = rulerH;
        float trackBottom = h - 2f * d;
        float trackH = Math.max(40f * d, trackBottom - trackTop);
        float dividerY = trackTop + trackH * 0.52f;
        float radius = 12f * d;

        double safeDur = Math.max(1.0, durationSec);
        float playPct = (float) Math.max(0.0, Math.min(1.0, currentTimeSec / safeDur));

        // 1. Time ruler labels (5 labels across width) + major/minor ticks
        int majorCount = 4;
        for (int i = 0; i <= majorCount; i++) {
            float pct = i / (float) majorCount;
            float x = pct * w;
            String lbl = Models.formatTimecode(pct * safeDur);
            if (lbl.length() > 5) lbl = lbl.substring(0, 5);
            if (i == 0) {
                rulerTextPaint.setTextAlign(Paint.Align.LEFT);
            } else if (i == majorCount) {
                rulerTextPaint.setTextAlign(Paint.Align.RIGHT);
            } else {
                rulerTextPaint.setTextAlign(Paint.Align.CENTER);
            }
            canvas.drawText(lbl, x, 11f * d, rulerTextPaint);
        }

        int minorCount = 20;
        for (int i = 0; i <= minorCount; i++) {
            float x = (i / (float) minorCount) * w;
            boolean isMaj = (i % 5 == 0);
            float tickTop = rulerH - (isMaj ? 7f * d : 4f * d);
            canvas.drawLine(x, tickTop, x, rulerH - 1f * d, isMaj ? tickMajorPaint : tickMinorPaint);
        }

        // 2. Track container background + gradient
        tempRect.set(0f, trackTop, w, trackBottom);
        trackBgPaint.setShader(new LinearGradient(
                0f, trackTop, 0f, trackBottom,
                0xFFF5F7FF, 0xFFF0FDFA, Shader.TileMode.CLAMP));
        canvas.drawRoundRect(tempRect, radius, radius, trackBgPaint);
        canvas.drawRoundRect(tempRect, radius, radius, trackBorderPaint);

        // Divider line between Original waveform lane and Dubbed clip lane
        canvas.drawLine(1f * d, dividerY, w - 1f * d, dividerY, dividerPaint);

        // 3. Original waveform bars in top lane
        float wavePadX = 6f * d;
        float waveAvailW = Math.max(10f, w - wavePadX * 2f);
        float laneTop = trackTop + 5f * d;
        float laneBot = dividerY - 5f * d;
        float laneCenter = (laneTop + laneBot) * 0.5f;
        float laneMaxHalf = Math.max(4f * d, (laneBot - laneTop) * 0.48f);

        int nBars = peaks.length;
        float step = waveAvailW / Math.max(1, nBars);
        float barW = Math.max(1.5f * d, step * 0.58f);
        for (int i = 0; i < nBars; i++) {
            float barPct = (i + 0.5f) / nBars;
            float cx = wavePadX + i * step + step * 0.5f;
            float halfH = Math.max(2f * d, peaks[i] * laneMaxHalf);
            tempRect.set(cx - barW * 0.5f, laneCenter - halfH, cx + barW * 0.5f, laneCenter + halfH);
            canvas.drawRoundRect(tempRect, barW * 0.5f, barW * 0.5f,
                    barPct <= playPct ? wavePlayedPaint : waveUnplayedPaint);
        }

        // 4. Dubbed clip blocks in bottom lane
        float clipTop = dividerY + 5f * d;
        float clipBot = trackBottom - 5f * d;
        float clipRad = 6f * d;
        for (int i = 0; i < segments.size(); i++) {
            Models.DubSegment seg = segments.get(i);
            float left = (float) Math.max(2f * d, (seg.start / safeDur) * w);
            float right = (float) Math.min(w - 2f * d, (seg.end / safeDur) * w);
            if (right - left < 12f * d) right = Math.min(w - 2f * d, left + 12f * d);

            boolean isReady = "ready".equals(seg.status) && seg.audioBase64 != null && !seg.audioBase64.isEmpty();
            boolean isBackup = seg.audioEngine != null && seg.audioEngine.contains("backup");
            if (isReady) {
                int cStart = isBackup ? 0xFFF59E0B : 0xFF0D9488;
                int cEnd = isBackup ? 0xFFEA580C : 0xFF0284C7;
                blockPaint.setShader(new LinearGradient(left, clipTop, right, clipTop, cStart, cEnd, Shader.TileMode.CLAMP));
                blockTextPaint.setColor(0xFFFFFFFF);
            } else {
                blockPaint.setShader(null);
                blockPaint.setColor(0xFFE2E8F0);
                blockTextPaint.setColor(0xFF475569);
            }

            tempRect.set(left, clipTop, right, clipBot);
            canvas.drawRoundRect(tempRect, clipRad, clipRad, blockPaint);

            if (right - left >= 16f * d) {
                String idxLabel = String.format(Locale.US, "%02d", i + 1);
                float textY = (clipTop + clipBot) * 0.5f + 3.5f * d;
                canvas.drawText(idxLabel, left + 5f * d, textY, blockTextPaint);
            }
        }

        // 5. Rose playhead needle + diamond cap
        float px = Math.max(2f * d, Math.min(w - 2f * d, playPct * w));
        canvas.drawLine(px, trackTop - 2f * d, px, trackBottom, playheadPaint);

        float cap = 4f * d;
        diamondPath.reset();
        diamondPath.moveTo(px, trackTop - 2f * d - cap);
        diamondPath.lineTo(px + cap, trackTop - 2f * d);
        diamondPath.lineTo(px, trackTop - 2f * d + cap);
        diamondPath.lineTo(px - cap, trackTop - 2f * d);
        diamondPath.close();
        canvas.drawPath(diamondPath, playheadPaint);
    }
}

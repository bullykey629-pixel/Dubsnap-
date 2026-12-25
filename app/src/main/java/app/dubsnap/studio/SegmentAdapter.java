package app.dubsnap.studio;

import android.text.Editable;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextWatcher;
import android.text.style.ForegroundColorSpan;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.button.MaterialButton;

import java.util.List;
import java.util.Locale;

public class SegmentAdapter extends RecyclerView.Adapter<SegmentAdapter.VH> {

    public interface Listener {
        void onSeekToSegment(double startSec);
        void onPlayClip(Models.DubSegment segment);
        void onRedubSegment(Models.DubSegment segment, int position);
        void onDeleteSegment(int position);
    }

    private final List<Models.DubSegment> items;
    private final Listener listener;
    private String activeSegmentId = null;

    public SegmentAdapter(List<Models.DubSegment> items, Listener listener) {
        this.items = items;
        this.listener = listener;
    }

    public void setActiveSegmentId(String segId) {
        if ((activeSegmentId == null && segId == null)
                || (activeSegmentId != null && activeSegmentId.equals(segId))) {
            return;
        }
        activeSegmentId = segId;
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_segment, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.DubSegment seg = items.get(position);
        boolean isActive = activeSegmentId != null && activeSegmentId.equals(seg.id);

        if (isActive) {
            h.layoutRoot.setBackgroundResource(R.drawable.bg_seg_active);
        } else {
            h.layoutRoot.setBackgroundColor(0xFFFFFFFF);
        }

        String num = String.format(Locale.US, "%02d", position + 1);
        String range = Models.formatTimecode(seg.start) + "–" + Models.formatTimecode(seg.end);
        String statusWord;
        int statusColor;
        if ("ready".equals(seg.status)) {
            boolean isBackup = seg.audioEngine != null && seg.audioEngine.contains("backup");
            statusWord = isBackup ? "Backup" : "Gemini";
            statusColor = isBackup ? 0xFFD97706 : 0xFF0D9488;
        } else if ("pending".equals(seg.status)) {
            statusWord = "Working...";
            statusColor = 0xFF4F46E5;
        } else if ("error".equals(seg.status)) {
            statusWord = "Error";
            statusColor = 0xFFE11D48;
        } else {
            statusWord = "";
            statusColor = 0xFF64748B;
        }

        String fullMeta = num + " · " + range + (statusWord.isEmpty() ? "" : " · " + statusWord);
        SpannableString span = new SpannableString(fullMeta);
        span.setSpan(new ForegroundColorSpan(isActive ? 0xFF4F46E5 : 0xFF1E1B4B),
                0, num.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (!statusWord.isEmpty()) {
            int sIdx = fullMeta.lastIndexOf(statusWord);
            if (sIdx >= 0) {
                span.setSpan(new ForegroundColorSpan(statusColor),
                        sIdx, sIdx + statusWord.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
        }
        h.tvTime.setText(span);
        h.tvTime.setOnClickListener(v -> listener.onSeekToSegment(seg.start));

        if (h.origWatcher != null) h.etOriginal.removeTextChangedListener(h.origWatcher);
        if (h.transWatcher != null) h.etTranslated.removeTextChangedListener(h.transWatcher);

        h.etOriginal.setText(seg.originalText);
        h.etTranslated.setText(seg.translatedText);

        h.origWatcher = new SimpleWatcher(text -> seg.originalText = text);
        h.transWatcher = new SimpleWatcher(text -> seg.translatedText = text);
        h.etOriginal.addTextChangedListener(h.origWatcher);
        h.etTranslated.addTextChangedListener(h.transWatcher);

        boolean hasAudio = seg.audioBase64 != null && !seg.audioBase64.isEmpty();
        h.btnPlay.setVisibility(hasAudio ? View.VISIBLE : View.GONE);
        h.btnRedub.setEnabled(!"pending".equals(seg.status));

        h.btnPlay.setOnClickListener(v -> listener.onPlayClip(seg));
        h.btnRedub.setOnClickListener(v -> {
            int idx = h.getBindingAdapterPosition();
            if (idx != RecyclerView.NO_POSITION) listener.onRedubSegment(items.get(idx), idx);
        });
        h.btnDelete.setOnClickListener(v -> {
            int idx = h.getBindingAdapterPosition();
            if (idx != RecyclerView.NO_POSITION) listener.onDeleteSegment(idx);
        });
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        final LinearLayout layoutRoot;
        final TextView tvTime;
        final EditText etOriginal, etTranslated;
        final MaterialButton btnPlay, btnRedub, btnDelete;
        TextWatcher origWatcher, transWatcher;

        VH(@NonNull View itemView) {
            super(itemView);
            layoutRoot = itemView.findViewById(R.id.layoutSegRoot);
            tvTime = itemView.findViewById(R.id.tvSegTime);
            etOriginal = itemView.findViewById(R.id.etOriginalText);
            etTranslated = itemView.findViewById(R.id.etTranslatedText);
            btnPlay = itemView.findViewById(R.id.btnPlaySeg);
            btnRedub = itemView.findViewById(R.id.btnRedubSeg);
            btnDelete = itemView.findViewById(R.id.btnDeleteSeg);
        }
    }

    private static class SimpleWatcher implements TextWatcher {
        interface OnText {
            void changed(String s);
        }

        private final OnText cb;

        SimpleWatcher(OnText cb) {
            this.cb = cb;
        }

        @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
        @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}

        @Override
        public void afterTextChanged(Editable s) {
            cb.changed(s == null ? "" : s.toString());
        }
    }
}

package app.dubsnap.studio;

import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.button.MaterialButton;

import java.util.List;
import java.util.Locale;

public class SegmentAdapter extends RecyclerView.Adapter<SegmentAdapter.VH> {

    public interface Listener {
        void onPlayClip(Models.DubSegment segment);
        void onRedubSegment(Models.DubSegment segment, int position);
        void onDeleteSegment(int position);
    }

    private final List<Models.DubSegment> items;
    private final Listener listener;

    public SegmentAdapter(List<Models.DubSegment> items, Listener listener) {
        this.items = items;
        this.listener = listener;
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
        h.tvTime.setText(String.format(Locale.US, "#%02d · %s - %s",
                position + 1, Models.formatTimecode(seg.start), Models.formatTimecode(seg.end)));

        if ("ready".equals(seg.status)) {
            h.tvStatus.setText("Ready");
            h.tvStatus.setTextColor(0xFF059669);
        } else if ("pending".equals(seg.status)) {
            h.tvStatus.setText("Working...");
            h.tvStatus.setTextColor(0xFF4F46E5);
        } else if ("error".equals(seg.status)) {
            h.tvStatus.setText("Error");
            h.tvStatus.setTextColor(0xFFE11D48);
        } else {
            h.tvStatus.setText("Idle");
            h.tvStatus.setTextColor(0xFF64748B);
        }

        if (h.origWatcher != null) h.etOriginal.removeTextChangedListener(h.origWatcher);
        if (h.transWatcher != null) h.etTranslated.removeTextChangedListener(h.transWatcher);

        h.etOriginal.setText(seg.originalText);
        h.etTranslated.setText(seg.translatedText);

        h.origWatcher = new SimpleWatcher(text -> seg.originalText = text);
        h.transWatcher = new SimpleWatcher(text -> seg.translatedText = text);
        h.etOriginal.addTextChangedListener(h.origWatcher);
        h.etTranslated.addTextChangedListener(h.transWatcher);

        boolean hasAudio = seg.audioBase64 != null && !seg.audioBase64.isEmpty();
        h.btnPlay.setEnabled(hasAudio);
        h.btnPlay.setAlpha(hasAudio ? 1f : 0.4f);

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
        final TextView tvTime, tvStatus;
        final EditText etOriginal, etTranslated;
        final MaterialButton btnPlay, btnRedub, btnDelete;
        TextWatcher origWatcher, transWatcher;

        VH(@NonNull View itemView) {
            super(itemView);
            tvTime = itemView.findViewById(R.id.tvSegTime);
            tvStatus = itemView.findViewById(R.id.tvSegStatus);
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

        @Override
        public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

        @Override
        public void onTextChanged(CharSequence s, int start, int before, int count) {}

        @Override
        public void afterTextChanged(Editable s) {
            cb.changed(s == null ? "" : s.toString());
        }
    }
}

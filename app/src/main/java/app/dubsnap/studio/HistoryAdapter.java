package app.dubsnap.studio;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.button.MaterialButton;

import java.util.List;

public class HistoryAdapter extends RecyclerView.Adapter<HistoryAdapter.VH> {

    public interface Listener {
        void onReopen(Models.DubHistoryItem item);
        void onExportSrt(Models.DubHistoryItem item);
        void onDelete(Models.DubHistoryItem item);
    }

    private final List<Models.DubHistoryItem> items;
    private final Listener listener;

    public HistoryAdapter(List<Models.DubHistoryItem> items, Listener listener) {
        this.items = items;
        this.listener = listener;
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_history, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.DubHistoryItem item = items.get(position);
        h.tvTitle.setText(item.fileName);
        double dur = item.durationSec > 0 ? item.durationSec : 12.0;
        h.tvMeta.setText(Models.getLanguageLabel(item.sourceLang)
                + " → " + Models.getLanguageLabel(item.targetLang)
                + " · " + Models.formatTimecode(dur)
                + " · " + item.segmentCount + " lines");

        String engine = item.engineUsed == null || item.engineUsed.isEmpty() ? "Auto" : item.engineUsed;
        h.tvEngine.setText(engine);
        h.tvEngine.setTextColor(engine.toLowerCase().contains("backup") ? 0xFFD97706 : 0xFF0D9488);

        h.btnReopen.setOnClickListener(v -> listener.onReopen(item));
        h.btnExportSrt.setOnClickListener(v -> listener.onExportSrt(item));
        h.btnDelete.setOnClickListener(v -> listener.onDelete(item));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        final TextView tvTitle, tvMeta, tvEngine;
        final MaterialButton btnReopen, btnExportSrt, btnDelete;

        VH(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvHistoryTitle);
            tvMeta = itemView.findViewById(R.id.tvHistoryMeta);
            tvEngine = itemView.findViewById(R.id.tvHistoryEngine);
            btnReopen = itemView.findViewById(R.id.btnReopenHistory);
            btnExportSrt = itemView.findViewById(R.id.btnExportHistorySrt);
            btnDelete = itemView.findViewById(R.id.btnDeleteHistory);
        }
    }
}

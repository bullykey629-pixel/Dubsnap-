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
        void onDelete(int position);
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
        h.tvMeta.setText(Models.getLanguageLabel(item.sourceLang)
                + " → " + Models.getLanguageLabel(item.targetLang)
                + " · " + item.segmentCount + " lines · " + item.engineUsed);
        h.btnReopen.setOnClickListener(v -> listener.onReopen(item));
        h.btnDelete.setOnClickListener(v -> {
            int idx = h.getBindingAdapterPosition();
            if (idx != RecyclerView.NO_POSITION) listener.onDelete(idx);
        });
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        final TextView tvTitle, tvMeta;
        final MaterialButton btnReopen, btnDelete;

        VH(@NonNull View itemView) {
            super(itemView);
            tvTitle = itemView.findViewById(R.id.tvHistoryTitle);
            tvMeta = itemView.findViewById(R.id.tvHistoryMeta);
            btnReopen = itemView.findViewById(R.id.btnReopenHistory);
            btnDelete = itemView.findViewById(R.id.btnDeleteHistory);
        }
    }
}

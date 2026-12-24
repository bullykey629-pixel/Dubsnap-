package app.dubsnap.studio;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.material.button.MaterialButton;

import java.util.List;

public class LanguageAdapter extends RecyclerView.Adapter<LanguageAdapter.VH> {

    public interface Listener {
        void onSelectLanguage(Models.LanguageOption option);
    }

    private final List<Models.LanguageOption> items;
    private final Listener listener;
    private String selectedCode = "hi";

    public LanguageAdapter(List<Models.LanguageOption> items, Listener listener) {
        this.items = items;
        this.listener = listener;
    }

    public void setSelectedCode(String code) {
        this.selectedCode = code;
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_language, parent, false);
        return new VH(v);
    }

    @Override
    public void onBindViewHolder(@NonNull VH h, int position) {
        Models.LanguageOption opt = items.get(position);
        h.tvName.setText(opt.displayName());
        h.tvRegion.setText(opt.region + " · Gemini AI + Unlimited Backup");
        boolean isSelected = opt.code.equalsIgnoreCase(selectedCode);
        h.btnSelect.setText(isSelected ? "Selected" : "Use Target");
        h.btnSelect.setEnabled(!isSelected);
        h.btnSelect.setOnClickListener(v -> listener.onSelectLanguage(opt));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        final TextView tvName, tvRegion;
        final MaterialButton btnSelect;

        VH(@NonNull View itemView) {
            super(itemView);
            tvName = itemView.findViewById(R.id.tvLangName);
            tvRegion = itemView.findViewById(R.id.tvLangRegion);
            btnSelect = itemView.findViewById(R.id.btnSelectLang);
        }
    }
}

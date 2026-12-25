package app.dubsnap.studio;

import android.content.res.ColorStateList;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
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
        h.tvName.setText(opt.label + " · " + opt.nativeLabel);
        h.tvRegion.setText(opt.region + " · ✓ Gemini AI · ✓ No Limit");
        boolean isSelected = opt.code.equalsIgnoreCase(selectedCode);

        if (isSelected) {
            h.layoutRow.setBackgroundResource(R.drawable.bg_chip_indigo);
            h.btnSelect.setText("Selected ✓");
            h.btnSelect.setBackgroundTintList(ColorStateList.valueOf(0xFF4F46E5));
            h.btnSelect.setTextColor(0xFFFFFFFF);
            h.btnSelect.setEnabled(false);
        } else {
            h.layoutRow.setBackgroundResource(R.drawable.bg_card);
            h.btnSelect.setText("Use Target →");
            h.btnSelect.setBackgroundTintList(ColorStateList.valueOf(0xFFEEF2FF));
            h.btnSelect.setTextColor(0xFF4338CA);
            h.btnSelect.setEnabled(true);
        }
        h.btnSelect.setOnClickListener(v -> listener.onSelectLanguage(opt));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class VH extends RecyclerView.ViewHolder {
        final LinearLayout layoutRow;
        final TextView tvName, tvRegion;
        final MaterialButton btnSelect;

        VH(@NonNull View itemView) {
            super(itemView);
            layoutRow = itemView.findViewById(R.id.layoutLangRow);
            tvName = itemView.findViewById(R.id.tvLangName);
            tvRegion = itemView.findViewById(R.id.tvLangRegion);
            btnSelect = itemView.findViewById(R.id.btnSelectLang);
        }
    }
}

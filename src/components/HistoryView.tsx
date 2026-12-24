import { useState } from 'react';
import { Clock, FileText, RotateCcw, Search, Trash2 } from 'lucide-react';
import type { DubHistoryItem } from '../types';
import { buildOutputFileName, formatTimecode, generateSrt } from '../utils/dubUtils';
import { getLanguageLabel } from '../utils/languages';
import { triggerBlobDownload } from '../utils/audioClient';

interface HistoryViewProps {
  items: DubHistoryItem[];
  onReopen: (item: DubHistoryItem) => void;
  onDelete: (id: string) => void;
  onGoToStudio: () => void;
}

export function HistoryView({ items, onReopen, onDelete, onGoToStudio }: HistoryViewProps) {
  const [query, setQuery] = useState('');

  const filtered = items.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.fileName.toLowerCase().includes(q) ||
      getLanguageLabel(item.targetLang).toLowerCase().includes(q) ||
      item.engineUsed.toLowerCase().includes(q)
    );
  });

  const handleDownloadSrt = (item: DubHistoryItem) => {
    const srt = generateSrt(item.segments, true);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, buildOutputFileName(item.fileName, item.targetLang, 'srt'));
  };

  return (
    <div className="space-y-5 py-1">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-[#1E1B4B]">
            Recent Dubs
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Saved scripts and export records stored locally in your browser.
          </p>
        </div>

        {items.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-[#6366F1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search file or language..."
              aria-label="Search dubbing history"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#C7D2FE] rounded-xl focus:border-[#4F46E5] focus:outline-none transition-colors shadow-xs"
            />
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="bg-gradient-to-br from-[#FFFBEB] via-white to-[#EEF2FF] border border-[#DDE4F0] rounded-3xl px-6 py-16 text-center shadow-[0_6px_24px_rgba(30,27,75,0.05)]">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#F59E0B] to-[#EA580C] flex items-center justify-center text-white mx-auto mb-4 shadow-[0_4px_12px_rgba(245,158,11,0.3)]">
            <Clock className="w-6 h-6" aria-hidden="true" />
          </div>
          <p className="font-display text-lg font-bold text-[#1E1B4B]">No dubbed videos yet</p>
          <p className="mt-1.5 text-sm text-[#475569] max-w-sm mx-auto leading-relaxed">
            Dub a video or try the demo clip in the Studio. Completed scripts and language settings are saved here automatically.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:opacity-95 rounded-xl transition-opacity cursor-pointer shadow-[0_4px_14px_rgba(79,70,229,0.3)]"
          >
            Dub First Video
          </button>
        </div>
      ) : (
        <>
          {/* Mobile app card list */}
          <div className="sm:hidden space-y-2.5">
            {filtered.length === 0 ? (
              <div className="bg-white border border-[#DDE4F0] rounded-2xl py-10 px-4 text-center text-sm text-[#64748B]">
                No matches for “{query}”.
              </div>
            ) : (
              filtered.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-[#DDE4F0] rounded-2xl p-4 space-y-3 shadow-[0_3px_12px_rgba(30,27,75,0.04)]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1E1B4B] truncate">
                      {item.fileName}
                    </p>
                    <p className="text-xs text-[#475569] mt-0.5 tabular-nums">
                      {getLanguageLabel(item.sourceLang)} → {getLanguageLabel(item.targetLang)} · {formatTimecode(item.durationSec)} · {item.segmentCount} lines
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EBF0F9]">
                    <span
                      className={`text-xs font-semibold ${
                        item.engineUsed.toLowerCase().includes('backup')
                          ? 'text-[#D97706]'
                          : 'text-[#0D9488]'
                      }`}
                    >
                      {item.engineUsed}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onReopen(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSrt(item)}
                        aria-label={`Download SRT for ${item.fileName}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] bg-[#F0FDFA] border border-[#99F6E4] rounded-lg cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        SRT
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(item.id)}
                        aria-label={`Delete history record for ${item.fileName}`}
                        className="p-1.5 text-[#94A3B8] hover:text-[#E11D48] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop colorful precision table */}
          <div className="hidden sm:block bg-white border border-[#DDE4F0] rounded-3xl overflow-x-auto shadow-[0_6px_24px_rgba(30,27,75,0.05)]">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#DDE4F0] bg-gradient-to-r from-[#EEF2FF] via-[#F8FAFF] to-[#F0FDFA] text-xs font-semibold text-[#4338CA]">
                  <th className="py-3.5 px-4">Video File</th>
                  <th className="py-3.5 px-4">Languages</th>
                  <th className="py-3.5 px-4">Engine</th>
                  <th className="py-3.5 px-4 text-right">Duration</th>
                  <th className="py-3.5 px-4 text-right">Lines</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBF0F9] text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                      No matches for “{query}”.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F5F7FF] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1E1B4B] truncate max-w-[260px]">
                          {item.fileName}
                        </div>
                        <div className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                          {new Date(item.createdAt).toLocaleDateString()} · {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#475569]">
                        {getLanguageLabel(item.sourceLang)} → <span className="font-medium text-[#0F766E]">{getLanguageLabel(item.targetLang)}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            item.engineUsed.toLowerCase().includes('backup')
                              ? 'text-[#D97706]'
                              : 'text-[#0D9488]'
                          }`}
                        >
                          {item.engineUsed}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#475569]">
                        {formatTimecode(item.durationSec)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#475569]">
                        {item.segmentCount}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onReopen(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#4F46E5] bg-[#EEF2FF] hover:bg-[#E0E7FF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadSrt(item)}
                            aria-label={`Download SRT for ${item.fileName}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0F766E] bg-[#F0FDFA] hover:bg-[#CCFBF1] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>SRT</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(item.id)}
                            aria-label={`Delete history record for ${item.fileName}`}
                            className="p-1.5 text-[#94A3B8] hover:text-[#E11D48] hover:bg-[#FFF1F2] rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

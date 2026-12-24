import { useMemo, useState } from 'react';
import { ArrowRight, Check, Search } from 'lucide-react';
import { LANGUAGES } from '../utils/languages';

interface LanguagesViewProps {
  selectedTargetLang: string;
  onSelectTargetLang: (code: string) => void;
}

export function LanguagesView({ selectedTargetLang, onSelectTargetLang }: LanguagesViewProps) {
  const [region, setRegion] = useState<string>('All');
  const [search, setSearch] = useState('');

  const regions = useMemo(
    () => ['All', ...Array.from(new Set(LANGUAGES.map((l) => l.region)))],
    []
  );

  const filtered = LANGUAGES.filter((l) => {
    const matchesRegion = region === 'All' || l.region === region;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      l.label.toLowerCase().includes(q) ||
      l.nativeLabel.toLowerCase().includes(q) ||
      l.code.toLowerCase().includes(q);
    return matchesRegion && matchesQuery;
  });

  return (
    <div className="space-y-5 py-1">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-[#1E1B4B]">
            Supported Languages
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            All {LANGUAGES.length} languages work across Gemini AI and the unlimited Backup Engine.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-4 h-4 text-[#0D9488] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter languages..."
            aria-label="Filter languages"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#99F6E4] rounded-xl focus:border-[#0D9488] focus:outline-none transition-colors shadow-xs"
          />
        </div>
      </div>

      {/* Colorful Region Segmented Filter */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-white rounded-2xl w-fit border border-[#DDE4F0] shadow-xs">
        {regions.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              region === r
                ? 'bg-gradient-to-r from-[#4F46E5] to-[#0D9488] text-white shadow-xs'
                : 'text-[#475569] hover:text-[#1E1B4B] hover:bg-[#EEF2FF]'
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="bg-white border border-[#DDE4F0] rounded-3xl overflow-x-auto shadow-[0_6px_24px_rgba(30,27,75,0.05)]">
        <table className="w-full text-left border-collapse min-w-[600px]">
          <thead>
            <tr className="border-b border-[#DDE4F0] bg-gradient-to-r from-[#EEF2FF] via-[#F8FAFF] to-[#F0FDFA] text-xs font-semibold text-[#0F766E]">
              <th className="py-3.5 px-4">Language</th>
              <th className="py-3.5 px-4">Region</th>
              <th className="py-3.5 px-4">Gemini AI</th>
              <th className="py-3.5 px-4">Backup Engine</th>
              <th className="py-3.5 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EBF0F9] text-sm">
            {filtered.map((lang) => {
              const isSelected = lang.code === selectedTargetLang;
              return (
                <tr
                  key={lang.code}
                  className={`transition-colors ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#EEF2FF] via-white to-[#F0FDFA]'
                      : 'hover:bg-[#F8FAFF]'
                  }`}
                >
                  <td className="py-3 px-4">
                    <span className="font-semibold text-[#1E1B4B]">{lang.label}</span>
                    <span className="mx-2 text-[#CBD5E1]" aria-hidden="true">·</span>
                    <span className="text-[#475569]">{lang.nativeLabel}</span>
                  </td>
                  <td className="py-3 px-4 text-[#64748B]">{lang.region}</td>
                  <td className="py-3 px-4 text-[#0D9488] text-xs font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Supported
                    </span>
                  </td>
                  <td className="py-3 px-4 text-[#059669] text-xs font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      No Limit
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectTargetLang(lang.code)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-gradient-to-r from-[#4F46E5] to-[#0D9488] text-white shadow-xs'
                          : 'text-[#4338CA] bg-[#EEF2FF] hover:bg-[#E0E7FF]'
                      }`}
                    >
                      <span>{isSelected ? 'Selected' : 'Use Target'}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

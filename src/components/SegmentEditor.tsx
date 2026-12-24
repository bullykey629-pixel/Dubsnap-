import { useState } from 'react';
import {
  FileEdit,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DubSegment, EngineUsed } from '../types';
import { findActiveSegment, formatTimecode } from '../utils/dubUtils';

interface SegmentEditorProps {
  segments: DubSegment[];
  currentTime: number;
  durationSec: number;
  activeEngineLabel: string;
  targetLangLabel: string;
  hasVideo: boolean;
  onUpdateSegment: (id: string, field: 'originalText' | 'translatedText' | 'start' | 'end', value: string | number) => void;
  onAddSegment: () => void;
  onDeleteSegment: (id: string) => void;
  onPlaySegment: (seg: DubSegment) => void;
  onRedubSegment: (seg: DubSegment) => void;
  onSeek: (timeSec: number) => void;
  onApplyRawTranscript: (rawText: string) => void;
}

function engineText(engine?: EngineUsed): string {
  if (engine === 'gemini') return 'Gemini AI';
  if (engine === 'backup-tts' || engine === 'backup-free') return 'Backup Engine';
  if (engine === 'browser-tts') return 'Browser Voice';
  return '';
}

const STEP_BADGES = [
  'bg-gradient-to-br from-[#4F46E5] to-[#7C3AED] text-white shadow-[0_3px_10px_rgba(79,70,229,0.28)]',
  'bg-gradient-to-br from-[#0D9488] to-[#0284C7] text-white shadow-[0_3px_10px_rgba(13,148,136,0.28)]',
  'bg-gradient-to-br from-[#059669] to-[#10B981] text-white shadow-[0_3px_10px_rgba(5,150,105,0.28)]',
];

export function SegmentEditor({
  segments,
  currentTime,
  durationSec,
  activeEngineLabel,
  targetLangLabel,
  hasVideo,
  onUpdateSegment,
  onAddSegment,
  onDeleteSegment,
  onPlaySegment,
  onRedubSegment,
  onSeek,
  onApplyRawTranscript,
}: SegmentEditorProps) {
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [rawInput, setRawInput] = useState('');
  const activeSegId = findActiveSegment(segments, currentTime)?.id;

  const handleApplyRaw = () => {
    if (!rawInput.trim()) return;
    onApplyRawTranscript(rawInput.trim());
    setRawInput('');
    setShowPasteBox(false);
  };

  return (
    <section
      aria-label="Synced script and translation editor"
      className="bg-white border border-[#DDE4F0] rounded-3xl flex flex-col flex-1 overflow-hidden min-h-[380px] lg:max-h-[584px] shadow-[0_6px_24px_rgba(30,27,75,0.06)]"
    >
      {/* Tinted App Header Strip */}
      <div className="px-4 py-3 border-b border-[#DDE4F0] bg-gradient-to-r from-[#EEF2FF] via-white to-[#F0FDFA] flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-bold tracking-[-0.01em] text-[#1E1B4B] truncate">
            Script &amp; Dubbed Lines
          </h2>
          <p className="text-xs text-[#64748B] truncate mt-0.5 tabular-nums">
            <span className="hidden sm:inline">{activeEngineLabel} · </span>
            {segments.length} {segments.length === 1 ? 'line' : 'lines'} ·{' '}
            <span className="font-medium text-[#0F766E]">{targetLangLabel}</span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showPasteBox
                ? 'bg-[#4F46E5] text-white'
                : 'text-[#4338CA] bg-white border border-[#C7D2FE] hover:bg-[#EEF2FF]'
            }`}
          >
            <FileEdit className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Paste</span>
          </button>
          <button
            type="button"
            onClick={onAddSegment}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#0D9488] to-[#0284C7] hover:opacity-95 rounded-xl transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Add Line</span>
          </button>
        </div>
      </div>

      {/* Paste Full Transcript Drawer */}
      {showPasteBox && (
        <div className="px-4 py-3 border-b border-[#DDE4F0] bg-[#EEF2FF]/70 space-y-2.5">
          <label htmlFor="raw-transcript-input" className="block text-xs font-semibold text-[#1E1B4B]">
            Paste full transcript in any language (auto-split to {formatTimecode(durationSec)})
          </label>
          <textarea
            id="raw-transcript-input"
            rows={3}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Paste or type what is spoken in the video..."
            className="w-full p-2.5 text-sm bg-white border border-[#C7D2FE] rounded-xl focus:border-[#4F46E5] focus:outline-none resize-y leading-relaxed"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyRaw}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#4338CA] rounded-xl cursor-pointer"
            >
              Split Into Lines
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-[#EBF0F9]">
        {segments.length === 0 ? (
          hasVideo ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 bg-gradient-to-b from-white to-[#F5F7FF]/60">
              <p className="font-display text-base font-bold text-[#1E1B4B]">
                Ready to transcribe
              </p>
              <p className="mt-1.5 text-xs sm:text-[13px] text-[#64748B] max-w-xs leading-relaxed">
                Click Dub Video Now to automatically detect spoken lines, or paste your own script to generate a dubbed voiceover.
              </p>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAddSegment}
                  className="px-3.5 py-2 text-xs font-semibold text-[#1E1B4B] bg-white border border-[#C7D2FE] hover:bg-[#EEF2FF] rounded-xl cursor-pointer transition-colors"
                >
                  Add Line
                </button>
                <button
                  type="button"
                  onClick={() => setShowPasteBox(true)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#4F46E5] to-[#2563EB] hover:opacity-95 rounded-xl cursor-pointer transition-opacity"
                >
                  Paste Script
                </button>
              </div>
            </div>
          ) : (
            /* Colorful Jewel-Tone 3-Step Workflow Guide */
            <div className="h-full flex flex-col justify-between px-6 py-7">
              <div className="my-auto">
                <h3 className="font-display text-sm font-bold tracking-[-0.01em] text-[#1E1B4B] mb-6">
                  How it works
                </h3>
                <ol className="space-y-6">
                  {[
                    {
                      num: '01',
                      title: 'Upload any video or load the demo',
                      desc: 'Supports MP4, WebM, MOV, and MKV up to 150 MB with fast chunked upload.',
                    },
                    {
                      num: '02',
                      title: 'Choose language, voice, and engine',
                      desc: 'Pick from 22+ languages. Auto Failover switches to the unlimited Backup Engine if Gemini hits a rate limit.',
                    },
                    {
                      num: '03',
                      title: 'Preview & download full MP4',
                      desc: 'Edit any dubbed line, compare Original vs Dubbed audio live, and export full-size MP4, WAV, or SRT.',
                    },
                  ].map((stepItem, i) => (
                    <li key={stepItem.num} className="flex items-start gap-4">
                      <span
                        className={`font-mono tabular-nums text-[11px] font-bold rounded-xl w-8 h-8 flex items-center justify-center shrink-0 mt-0.5 ${STEP_BADGES[i]}`}
                      >
                        {stepItem.num}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] leading-snug">
                          {stepItem.title}
                        </p>
                        <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                          {stepItem.desc}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="mt-8 pt-4 border-t border-[#EBF0F9] flex items-center justify-between gap-3">
                <span className="text-xs text-[#64748B]">Have a script ready?</span>
                <button
                  type="button"
                  onClick={() => setShowPasteBox(true)}
                  className="text-xs font-semibold text-[#4F46E5] hover:text-[#3730A3] cursor-pointer transition-colors"
                >
                  Paste script manually →
                </button>
              </div>
            </div>
          )
        ) : (
          segments.map((seg, index) => {
            const isActive = seg.id === activeSegId;
            const label = engineText(seg.audioEngine);
            return (
              <div
                key={seg.id}
                className={`group px-4 py-3.5 transition-colors ${
                  isActive
                    ? 'bg-gradient-to-r from-[#EEF2FF] via-[#F5F3FF]/60 to-[#F0FDFA]/70'
                    : 'bg-white hover:bg-[#F8FAFF]'
                }`}
              >
                {/* Clean single-line metadata row */}
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSeek(seg.start)}
                    className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#64748B] hover:text-[#4F46E5] transition-colors whitespace-nowrap min-w-0 truncate cursor-pointer"
                  >
                    <span
                      className={`font-bold shrink-0 ${
                        isActive ? 'text-[#4F46E5]' : 'text-[#1E1B4B]'
                      }`}
                    >
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span aria-hidden="true" className="text-[#CBD5E1] shrink-0">·</span>
                    <span className="shrink-0">
                      {formatTimecode(seg.start)}–{formatTimecode(seg.end)}
                    </span>
                    {label && (
                      <>
                        <span aria-hidden="true" className="text-[#CBD5E1] shrink-0">·</span>
                        <span
                          className={`font-sans font-semibold truncate ${
                            seg.audioEngine === 'gemini' ? 'text-[#0D9488]' : 'text-[#D97706]'
                          }`}
                        >
                          <span className="sm:hidden">
                            {label === 'Backup Engine' ? 'Backup' : label === 'Gemini AI' ? 'Gemini' : 'Voice'}
                          </span>
                          <span className="hidden sm:inline">{label}</span>
                        </span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {seg.audioBase64 && (
                      <button
                        type="button"
                        onClick={() => onPlaySegment(seg)}
                        aria-label={`Play dubbed line ${index + 1}`}
                        title="Play dubbed line"
                        className="p-1.5 text-[#4F46E5] hover:bg-[#E0E7FF] rounded-lg transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRedubSegment(seg)}
                      disabled={seg.status === 'pending'}
                      aria-label={`Re-dub line ${index + 1}`}
                      title="Re-dub this line"
                      className="p-1.5 text-[#0D9488] hover:bg-[#CCFBF1] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {seg.status === 'pending' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSegment(seg.id)}
                      aria-label={`Delete line ${index + 1}`}
                      title="Delete line"
                      className="p-1.5 text-[#94A3B8] hover:text-[#E11D48] hover:bg-[#FFF1F2] rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Color-coded Original / Dubbed fields */}
                <div className="space-y-1.5">
                  <div>
                    <label
                      htmlFor={`orig-${seg.id}`}
                      className="block text-[10px] font-semibold text-[#6366F1] mb-0.5"
                    >
                      Original
                    </label>
                    <textarea
                      id={`orig-${seg.id}`}
                      rows={2}
                      value={seg.originalText}
                      onChange={(e) => onUpdateSegment(seg.id, 'originalText', e.target.value)}
                      placeholder="Spoken line from video..."
                      className="w-full px-2.5 py-1.5 text-xs text-[#475569] bg-[#F5F7FF] border border-[#E0E7FF] rounded-xl focus:bg-white focus:border-[#4F46E5] focus:outline-none resize-none leading-relaxed transition-colors"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`trans-${seg.id}`}
                      className="block text-[10px] font-semibold text-[#0D9488] mb-0.5"
                    >
                      Dubbed
                    </label>
                    <textarea
                      id={`trans-${seg.id}`}
                      rows={2}
                      value={seg.translatedText}
                      onChange={(e) => onUpdateSegment(seg.id, 'translatedText', e.target.value)}
                      placeholder="Auto-translated dubbed line..."
                      className="w-full px-2.5 py-1.5 text-[13px] font-medium text-[#0F172A] bg-white border border-[#99F6E4] hover:border-[#2DD4BF] rounded-xl focus:border-[#0D9488] focus:outline-none resize-none leading-[1.6] transition-colors"
                    />
                  </div>
                </div>

                {seg.errorMessage && (
                  <p className="mt-1.5 text-xs text-[#E11D48]">{seg.errorMessage}</p>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

import { useMemo, useRef } from 'react';
import type { DubSegment } from '../types';
import { formatTimecode } from '../utils/dubUtils';

interface WaveformTimelineProps {
  peaks: number[];
  segments: DubSegment[];
  durationSec: number;
  currentTime: number;
  onSeek: (timeSec: number) => void;
}

export function WaveformTimeline({
  peaks,
  segments,
  durationSec,
  currentTime,
  onSeek,
}: WaveformTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const safeDuration = Math.max(1, durationSec);
  const playheadPct = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const majorTicks = useMemo(() => {
    const count = 6;
    return Array.from({ length: count + 1 }, (_, i) => {
      const pct = (i / count) * 100;
      const t = (i / count) * safeDuration;
      return { pct, label: formatTimecode(t).slice(0, 5) };
    });
  }, [safeDuration]);

  const minorTicks = useMemo(() => {
    const count = 24;
    return Array.from({ length: count + 1 }, (_, i) => ({
      pct: (i / count) * 100,
      isMajor: i % 4 === 0,
    }));
  }, []);

  const waveformData = peaks.length > 0 ? peaks : Array(84).fill(0.18);

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(pct * safeDuration);
  };

  return (
    <section
      aria-label="Audio waveform and segment timeline"
      className="bg-white border border-[#DDE4F0] rounded-2xl px-4 py-3 shadow-[0_2px_10px_rgba(30,27,75,0.04)]"
    >
      <div className="flex items-center justify-between text-xs mb-2">
        <div className="flex items-center gap-3">
          <span className="font-display font-semibold text-[#1E1B4B]">Timeline</span>
          <span className="text-[#64748B] hidden sm:inline">
            Click anywhere to jump
          </span>
        </div>
        <span className="font-mono tabular-nums text-[#64748B]">
          <span className="text-[#4F46E5] font-semibold">{formatTimecode(currentTime)}</span> / {formatTimecode(safeDuration)}
        </span>
      </div>

      <div className="flex gap-3">
        {/* Color-coded track labels */}
        <div className="hidden sm:flex flex-col justify-between pt-[26px] pb-1.5 text-[11px] font-semibold w-16 shrink-0 select-none">
          <span className="h-7 flex items-center text-[#4F46E5]">Original</span>
          <span className="h-6 flex items-center text-[#0D9488]">Dubbed</span>
        </div>

        {/* Interactive multi-track ruler + lanes */}
        <div className="flex-1 min-w-0 relative">
          {/* Classic pro Rose/Coral Playhead needle (below timestamp numbers so labels stay readable) */}
          <div
            aria-hidden="true"
            className="absolute top-[18px] bottom-0 w-[2px] bg-[#E11D48] pointer-events-none z-20"
            style={{ left: `${playheadPct}%` }}
          >
            <span className="absolute -top-[3px] left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-[2px] bg-[#E11D48] rotate-45 scale-[0.76] shadow-xs" />
          </div>

          {/* Time ruler with major + minor graduation ticks */}
          <div className="relative h-6 select-none" aria-hidden="true">
            {majorTicks.map((tick, idx) => (
              <span
                key={idx}
                className="absolute top-0 text-[10px] font-mono tabular-nums text-[#64748B]"
                style={{
                  left: `${tick.pct}%`,
                  transform:
                    idx === 0
                      ? 'translateX(0)'
                      : idx === majorTicks.length - 1
                        ? 'translateX(-100%)'
                        : 'translateX(-50%)',
                }}
              >
                {tick.label}
              </span>
            ))}
            {minorTicks.map((tick, idx) => (
              <span
                key={idx}
                className={`absolute bottom-0 w-px ${
                  tick.isMajor ? 'h-2 bg-[#94A3B8]' : 'h-1 bg-[#CBD5E1]'
                }`}
                style={{ left: `${tick.pct}%` }}
              />
            ))}
          </div>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Scrub audio timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(safeDuration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleTrackClick}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') onSeek(Math.min(safeDuration, currentTime + 1));
              if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 1));
            }}
            className="relative h-[68px] bg-gradient-to-b from-[#F5F7FF] to-[#F0FDFA]/50 border border-[#DDE4F0] rounded-xl overflow-hidden cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {/* Track divider */}
            <div aria-hidden="true" className="absolute inset-x-0 top-[36px] h-px bg-[#DDE4F0]" />

            {/* Dual-color Original waveform bars (vivid Indigo played vs lavender-slate unplayed) */}
            <div className="absolute inset-x-0 top-1.5 h-7 flex items-center gap-[2px] px-1.5 pointer-events-none">
              {waveformData.map((peak, idx) => {
                const barPct = ((idx + 0.5) / waveformData.length) * 100;
                const isPlayed = barPct <= playheadPct;
                return (
                  <span
                    key={idx}
                    className={`flex-1 rounded-full transition-colors duration-100 ${
                      isPlayed ? 'bg-[#4F46E5]' : 'bg-[#C7D2FE]'
                    }`}
                    style={{ height: `${Math.max(16, Math.round(peak * 100))}%` }}
                  />
                );
              })}
            </div>

            {/* Colorful Dubbed clip blocks */}
            <div className="absolute inset-x-0 bottom-1.5 h-6 pointer-events-none px-0.5">
              {segments.map((seg, i) => {
                const left = Math.max(0, (seg.start / safeDuration) * 100);
                const width = Math.max(2, ((seg.end - seg.start) / safeDuration) * 100);
                const isReady = seg.status === 'ready' && Boolean(seg.audioBase64);
                const isBackup = seg.audioEngine === 'backup-tts' || seg.audioEngine === 'backup-free';
                const barClass = isReady
                  ? isBackup
                    ? 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C] text-white shadow-xs'
                    : 'bg-gradient-to-r from-[#0D9488] to-[#0284C7] text-white shadow-xs'
                  : 'bg-[#E2E8F0] text-[#475569]';

                return (
                  <div
                    key={seg.id}
                    title={seg.translatedText || seg.originalText}
                    className={`absolute top-0 h-6 rounded-md px-2 flex items-center text-[10px] font-mono tabular-nums font-semibold truncate ${barClass}`}
                    style={{ left: `${left}%`, width: `${Math.min(100 - left, width)}%` }}
                  >
                    {String(i + 1).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

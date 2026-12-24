import { useRef, useState } from 'react';
import {
  Captions,
  ChevronDown,
  Download,
  FileAudio,
  FileText,
  Film,
  Link2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Upload,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { DubSegment, DubStep } from '../types';
import { findActiveSegment, formatFileSize, formatTimecode, isSafeVideoUrl } from '../utils/dubUtils';

interface VideoStageProps {
  videoUrl: string | null;
  posterUrl?: string;
  fileName: string;
  sourceSizeBytes?: number;
  durationSec: number;
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  audioTrackMode: 'original' | 'dubbed';
  showSubtitles: boolean;
  isMuted: boolean;
  hasDubbedAudio: boolean;
  step: DubStep;
  progressLabel: string;
  progressPercent: number;
  elapsedSec: number;
  muxDownloadUrl: string | null;
  muxFileName: string | null;
  muxSizeBytes: number;
  isMuxing: boolean;
  isDownloading: boolean;
  downloadLoadedBytes: number;
  downloadTotalBytes: number;
  isDemo: boolean;
  segments: DubSegment[];
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onFileSelected: (file: File) => void;
  onLoadDemo: () => void;
  onLoadUrl: (url: string) => void;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onPlaybackRateChange: (rate: number) => void;
  onAudioTrackModeChange: (mode: 'original' | 'dubbed') => void;
  onToggleSubtitles: () => void;
  onToggleMute: () => void;
  onStartDubbing: () => void;
  onDownloadMp4: () => void;
  onDownloadWav: () => void;
  onDownloadSrt: () => void;
  onTimeUpdate: (timeSec: number) => void;
  onDurationChange: (duration: number) => void;
  onVideoEnded: () => void;
  onPlayingChange: (playing: boolean) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

const WAVE_BARS = [
  { h: 12, color: 'bg-[#818CF8]' },
  { h: 20, color: 'bg-[#6366F1]' },
  { h: 28, color: 'bg-[#4F46E5]' },
  { h: 16, color: 'bg-[#7C3AED]' },
  { h: 32, color: 'bg-[#0EA5E9]' },
  { h: 24, color: 'bg-[#0D9488]' },
  { h: 30, color: 'bg-[#10B981]' },
  { h: 18, color: 'bg-[#F59E0B]' },
  { h: 26, color: 'bg-[#F97316]' },
  { h: 14, color: 'bg-[#EC4899]' },
  { h: 10, color: 'bg-[#A855F7]' },
];

export function VideoStage({
  videoUrl,
  posterUrl,
  fileName,
  sourceSizeBytes = 0,
  durationSec,
  currentTime,
  isPlaying,
  playbackRate,
  audioTrackMode,
  showSubtitles,
  isMuted,
  hasDubbedAudio,
  step,
  progressLabel,
  progressPercent,
  elapsedSec,
  muxDownloadUrl,
  muxFileName,
  muxSizeBytes,
  isMuxing,
  isDownloading,
  downloadLoadedBytes,
  downloadTotalBytes,
  isDemo,
  segments,
  videoRef,
  onFileSelected,
  onLoadDemo,
  onLoadUrl,
  onTogglePlay,
  onSeek,
  onPlaybackRateChange,
  onAudioTrackModeChange,
  onToggleSubtitles,
  onToggleMute,
  onStartDubbing,
  onDownloadMp4,
  onDownloadWav,
  onDownloadSrt,
  onTimeUpdate,
  onDurationChange,
  onVideoEnded,
  onPlayingChange,
}: VideoStageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);

  const isBusy =
    step === 'extracting' ||
    step === 'transcribing' ||
    step === 'translating' ||
    step === 'synthesizing' ||
    step === 'muxing';

  const safeDuration = Math.max(1, durationSec);
  const progressPct = Math.max(0, Math.min(100, (currentTime / safeDuration) * 100));

  const activeSeg = findActiveSegment(segments, currentTime);
  const captionText =
    audioTrackMode === 'dubbed'
      ? activeSeg?.translatedText || activeSeg?.originalText
      : activeSeg?.originalText;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('video/') || file.type.startsWith('audio/'))) {
      onFileSelected(file);
    }
  };

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = isSafeVideoUrl(urlInput);
    if (!check.valid) {
      setUrlError(check.reason || 'Invalid URL');
      return;
    }
    setUrlError(null);
    onLoadUrl(urlInput.trim());
  };

  return (
    <section
      aria-label="Video preview and export"
      className="bg-white border border-[#DDE4F0] rounded-3xl overflow-hidden flex flex-col flex-1 shadow-[0_6px_24px_rgba(30,27,75,0.06)]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*"
        className="sr-only"
        aria-label="Upload video file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFileSelected(file);
          e.target.value = '';
        }}
      />

      {!videoUrl ? (
        /* Vibrant App-Like Empty Stage */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex-1 flex flex-col justify-between p-4 sm:p-5 transition-colors ${
            isDragging ? 'bg-[#EEF2FF]' : 'bg-white'
          }`}
        >
          {/* Lush Indigo → Violet → Teal Dropzone Canvas */}
          <div
            className={`relative flex-1 flex flex-col items-center justify-center text-center py-8 sm:py-11 px-5 rounded-2xl border-2 border-dashed transition-all ${
              isDragging
                ? 'border-[#4F46E5] bg-[#E0E7FF]'
                : 'border-[#C7D2FE] bg-gradient-to-br from-[#EEF2FF] via-[#F5F3FF] to-[#ECFEFF] studio-app-grid'
            }`}
          >
            {/* Colorful Studio Waveform Mark */}
            <div
              aria-hidden="true"
              className="flex items-center justify-center gap-[3.5px] h-12 px-4 rounded-2xl bg-white border border-[#E0E7FF] shadow-[0_6px_18px_rgba(79,70,229,0.12)] mb-5"
            >
              {WAVE_BARS.map((bar, i) => (
                <span
                  key={i}
                  className={`w-[3.5px] rounded-full ${bar.color}`}
                  style={{ height: `${bar.h}px` }}
                />
              ))}
            </div>

            <h1 className="font-display text-2xl sm:text-[32px] font-bold tracking-[-0.03em] text-[#0F172A] text-balance max-w-md leading-[1.14]">
              Dub any video into another language
            </h1>
            <p className="mt-3 text-sm sm:text-[15px] text-[#475569] leading-relaxed max-w-[420px]">
              Translate speech, generate natural voiceovers, and export full MP4 videos — with an unlimited backup engine whenever Gemini hits a limit.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#4F46E5] via-[#4338CA] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] active:scale-[0.98] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_14px_rgba(79,70,229,0.34)]"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Upload Video</span>
              </button>
              <button
                type="button"
                onClick={() => setShowUrlForm((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showUrlForm
                    ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                    : 'border-[#CBD5E1] bg-white text-[#1E1B4B] hover:border-[#818CF8] hover:bg-[#EEF2FF]'
                }`}
              >
                <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Paste URL</span>
              </button>
            </div>

            <p className="mt-3.5 text-xs font-medium text-[#64748B] text-balance">
              MP4 · WebM · MOV · MKV · <span className="whitespace-nowrap">Up to 150 MB</span>
            </p>

            {/* Expandable URL Loader */}
            {showUrlForm && (
              <form onSubmit={handleUrlSubmit} className="mt-5 w-full max-w-md text-left">
                <label htmlFor="video-url-input" className="sr-only">
                  Direct video URL (.mp4 or .webm)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="video-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (urlError) setUrlError(null);
                    }}
                    placeholder="https://example.com/clip.mp4"
                    autoFocus
                    className="flex-1 px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#99F6E4] rounded-xl focus:border-[#0D9488] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold text-white bg-gradient-to-r from-[#0D9488] to-[#0284C7] hover:opacity-95 rounded-xl transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Load Video
                  </button>
                </div>
                {urlError && (
                  <p role="alert" className="mt-1.5 text-xs text-[#B91C1C]">
                    {urlError}
                  </p>
                )}
              </form>
            )}
          </div>

          {/* Warm App-Style Demo Preview Bar */}
          <div className="mt-3.5 p-3 rounded-2xl bg-gradient-to-r from-[#F0FDFA] via-white to-[#FFFBEB] border border-[#CCFBF1] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={onLoadDemo}
              className="group flex items-center gap-3.5 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 rounded-xl"
            >
              <div className="relative w-28 aspect-video rounded-xl overflow-hidden bg-[#0F172A] shrink-0 border border-[#99F6E4]">
                {posterUrl && !posterFailed ? (
                  <img
                    src={posterUrl}
                    alt="Sample studio presenter clip"
                    referrerPolicy="no-referrer"
                    onError={() => setPosterFailed(true)}
                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/80">
                    <Film className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-indigo-950/25 group-hover:bg-indigo-950/40 transition-colors flex items-center justify-center"
                >
                  <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white flex items-center justify-center shadow-md transition-transform duration-150 group-hover:scale-110">
                    <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />
                  </span>
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#0F172A] group-hover:text-[#0F766E] transition-colors truncate">
                  Studio walkthrough demo
                </p>
                <p className="text-xs text-[#475569] font-mono tabular-nums mt-0.5">
                  00:12.0 · English · 3 lines
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onLoadDemo}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs sm:text-[13px] font-semibold text-[#0F766E] bg-[#CCFBF1] hover:bg-[#99F6E4] active:scale-[0.98] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
              <span>Try Demo Video</span>
            </button>
          </div>
        </div>
      ) : (
        /* Vibrant Loaded App Cinema Monitor State */
        <>
          {/* Midnight Indigo Monitor Bezel */}
          <div className="px-4 py-2 bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#172554] border-b border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2 text-xs text-indigo-200">
              <Film className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-white truncate">{fileName}</span>
              <span aria-hidden="true" className="text-indigo-400">·</span>
              <span className="font-mono tabular-nums shrink-0 text-sky-200">
                {formatTimecode(durationSec)}
              </span>
              {sourceSizeBytes > 0 && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline text-indigo-400">·</span>
                  <span className="font-mono tabular-nums shrink-0 hidden sm:inline text-indigo-200">
                    {formatFileSize(sourceSizeBytes)}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs font-semibold text-[#FDE68A] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Replace
            </button>
          </div>

          {/* Cinema Video Stage */}
          <div className="relative bg-[#0B1020] aspect-video max-h-[386px] w-full overflow-hidden flex items-center justify-center">
            <video
              ref={videoRef}
              src={videoUrl}
              poster={isDemo && !posterFailed ? posterUrl : undefined}
              preload="metadata"
              playsInline
              className="w-full h-full object-contain cursor-pointer"
              onClick={onTogglePlay}
              onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                  onDurationChange(e.currentTarget.duration);
                }
              }}
              onPlay={() => onPlayingChange(true)}
              onPause={() => onPlayingChange(false)}
              onEnded={onVideoEnded}
            />

            {/* Measured scrim captions */}
            {showSubtitles && captionText && (
              <div className="pointer-events-none absolute inset-x-4 bottom-3.5 flex justify-center">
                <div className="max-w-[92%] rounded-xl bg-slate-950/85 backdrop-blur-[2px] border border-white/15 px-4 py-1.5 text-center text-sm sm:text-[15px] font-medium text-white leading-snug shadow-md">
                  {captionText}
                </div>
              </div>
            )}
          </div>

          {/* Colorful Transport Deck */}
          <div className="px-4 py-2.5 border-t border-[#DDE4F0] bg-white space-y-2">
            {/* Indigo-to-Sky progress scrubber */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono tabular-nums font-semibold text-[#4F46E5] w-12 shrink-0">
                {formatTimecode(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={safeDuration}
                step={0.05}
                value={Math.min(currentTime, safeDuration)}
                aria-label="Seek video timeline"
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                className="studio-range flex-1"
                style={{ '--range-pct': `${progressPct}%` } as React.CSSProperties}
              />
              <span className="text-[11px] font-mono tabular-nums text-[#64748B] w-12 text-right shrink-0">
                {formatTimecode(durationSec)}
              </span>
            </div>

            {/* Transport controls & A/B track switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSeek(Math.max(0, currentTime - 2))}
                  aria-label="Skip back 2 seconds"
                  title="Back 2s (Left Arrow)"
                  className="hidden sm:inline-flex items-center justify-center w-8 h-9 rounded-xl text-[#4F46E5] hover:bg-[#EEF2FF] transition-colors shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  title="Play / Pause (Space)"
                  className="inline-flex items-center justify-center w-10 h-9 rounded-xl bg-gradient-to-br from-[#4F46E5] to-[#7C3AED] hover:from-[#4338CA] hover:to-[#6D28D9] active:scale-[0.96] text-white transition-all shrink-0 cursor-pointer shadow-[0_3px_10px_rgba(79,70,229,0.34)]"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5 fill-current" />}
                </button>
                <button
                  type="button"
                  onClick={() => onSeek(Math.min(safeDuration, currentTime + 2))}
                  aria-label="Skip forward 2 seconds"
                  title="Forward 2s (Right Arrow)"
                  className="hidden sm:inline-flex items-center justify-center w-8 h-9 rounded-xl text-[#4F46E5] hover:bg-[#EEF2FF] transition-colors shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-[#DDE4F0] mx-0.5" />

                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                  title="Mute / Unmute (M)"
                  className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border transition-colors shrink-0 cursor-pointer ${
                    isMuted
                      ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48]'
                      : 'border-[#DDE4F0] hover:bg-[#F5F3FF] text-[#475569] hover:text-[#4F46E5]'
                  }`}
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onToggleSubtitles}
                  aria-label={showSubtitles ? 'Hide subtitles' : 'Show subtitles'}
                  aria-pressed={showSubtitles}
                  className={`inline-flex items-center gap-1.5 px-2.5 h-9 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showSubtitles
                      ? 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]'
                      : 'border-[#DDE4F0] text-[#475569] hover:bg-[#F5F3FF]'
                  }`}
                >
                  <Captions className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Captions</span>
                </button>

                <div className="relative">
                  <select
                    aria-label="Playback speed"
                    value={playbackRate}
                    onChange={(e) => onPlaybackRateChange(parseFloat(e.target.value))}
                    className="appearance-none h-9 pl-2.5 pr-6 text-xs font-mono tabular-nums font-semibold text-[#1E1B4B] bg-[#F5F7FF] border border-[#DDE4F0] rounded-xl hover:border-[#818CF8] focus:border-[#4F46E5] focus:outline-none cursor-pointer"
                  >
                    {SPEED_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[#4F46E5] pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>

              {/* A/B Audio monitor segmented switch */}
              <div
                role="group"
                aria-label="Audio track preview"
                className="flex items-center p-0.5 bg-[#EEF2FF] rounded-xl border border-[#C7D2FE]"
              >
                <button
                  type="button"
                  onClick={() => onAudioTrackModeChange('original')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    audioTrackMode === 'original'
                      ? 'bg-[#4F46E5] text-white shadow-xs'
                      : 'text-[#4338CA] hover:bg-white/60'
                  }`}
                >
                  Original Audio
                </button>
                <button
                  type="button"
                  onClick={() => onAudioTrackModeChange('dubbed')}
                  disabled={!hasDubbedAudio}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    !hasDubbedAudio
                      ? 'text-[#94A3B8] cursor-not-allowed'
                      : audioTrackMode === 'dubbed'
                        ? 'bg-[#0D9488] text-white shadow-xs cursor-pointer'
                        : 'text-[#0F766E] hover:bg-white/60 cursor-pointer'
                  }`}
                >
                  Dubbed Audio
                </button>
              </div>
            </div>
          </div>

          {/* Colorful Action & Export Footer */}
          <div className="px-4 py-3 border-t border-[#DDE4F0] bg-gradient-to-r from-[#F8FAFF] via-white to-[#F0FDFA]/60 space-y-2">
            {isBusy && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1E1B4B] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4F46E5]" aria-hidden="true" />
                    {progressLabel}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-[#4F46E5]">
                    {Math.round(progressPercent)}% · {elapsedSec.toFixed(1)}s
                  </span>
                </div>
                <div className="w-full h-2 bg-[#E0E7FF] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#4F46E5] via-[#0EA5E9] to-[#10B981] transition-[width] duration-200 rounded-full"
                    style={{ width: `${Math.max(4, Math.min(100, progressPercent))}%` }}
                  />
                </div>
              </div>
            )}

            {isDownloading && downloadTotalBytes > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#047857] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Downloading full MP4 video...
                  </span>
                  <span className="font-mono tabular-nums text-[#047857]">
                    {formatFileSize(downloadLoadedBytes)} / {formatFileSize(downloadTotalBytes)}
                  </span>
                </div>
                <div className="w-full h-2 bg-[#D1FAE5] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#059669] to-[#14B8A6] transition-[width] duration-150 rounded-full"
                    style={{
                      width: `${Math.max(4, Math.min(100, (downloadLoadedBytes / downloadTotalBytes) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
              {!hasDubbedAudio ? (
                <>
                  <p className="hidden sm:flex items-center gap-2 text-xs text-[#475569]">
                    <span>Auto-switches to backup engine if Gemini hits a rate limit</span>
                  </p>
                  <button
                    type="button"
                    onClick={onStartDubbing}
                    disabled={isBusy}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#4F46E5] via-[#6366F1] to-[#2563EB] hover:from-[#4338CA] hover:to-[#1D4ED8] active:scale-[0.98] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed shadow-[0_4px_14px_rgba(79,70,229,0.34)]"
                  >
                    {isBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <Zap className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>Dub Video Now</span>
                  </button>
                </>
              ) : (
                <>
                  {/* Secondary color-coded exports */}
                  <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onStartDubbing}
                      disabled={isBusy || isDownloading}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] hover:bg-[#E0E7FF] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>Re-dub</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDownloadWav}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileAudio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>WAV</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDownloadSrt}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F766E] bg-[#F0FDFA] border border-[#99F6E4] hover:bg-[#CCFBF1] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>SRT</span>
                    </button>
                  </div>

                  {/* Single dominant vivid Emerald MP4 download action (native <a> on standalone/mobile so OS download manager never gets blocked) */}
                  {muxDownloadUrl && muxFileName && !isMuxing && !isDownloading && (() => {
                    const isEmbeddedDesktop = (() => {
                      try {
                        const inFrame = window.self !== window.top;
                        const isMobile = /Android|iPhone|iPad|iPod|Mobile|wv/i.test(navigator.userAgent);
                        return inFrame && !isMobile;
                      } catch {
                        return false;
                      }
                    })();
                    if (!isEmbeddedDesktop) {
                      return (
                        <a
                          href={muxDownloadUrl}
                          download={muxFileName}
                          rel="noopener"
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#059669] to-[#10B981] hover:from-[#047857] hover:to-[#059669] active:scale-[0.98] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_14px_rgba(5,150,105,0.34)]"
                        >
                          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {`Download MP4${muxSizeBytes > 0 ? ` (${formatFileSize(muxSizeBytes)})` : ''}`}
                          </span>
                        </a>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={onDownloadMp4}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#059669] to-[#10B981] hover:from-[#047857] hover:to-[#059669] active:scale-[0.98] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_14px_rgba(5,150,105,0.34)]"
                      >
                        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          {`Download MP4${muxSizeBytes > 0 ? ` (${formatFileSize(muxSizeBytes)})` : ''}`}
                        </span>
                      </button>
                    );
                  })()}
                  {(!muxDownloadUrl || !muxFileName || isMuxing || isDownloading) && (
                    <button
                      type="button"
                      onClick={onDownloadMp4}
                      disabled={isMuxing || isDownloading}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#059669] to-[#10B981] hover:from-[#047857] hover:to-[#059669] active:scale-[0.98] disabled:opacity-60 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed shadow-[0_4px_14px_rgba(5,150,105,0.34)]"
                    >
                      {isMuxing || isDownloading ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      ) : (
                        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {isDownloading
                          ? 'Downloading...'
                          : isMuxing
                            ? 'Building MP4...'
                            : 'Export MP4'}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>

            {muxDownloadUrl && muxFileName && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  <span className="truncate max-w-full">
                    Ready: <span className="font-mono font-medium text-[#1E1B4B]">{muxFileName}</span>
                  </span>
                  {muxSizeBytes > 0 && (
                    <span className="font-mono tabular-nums font-semibold whitespace-nowrap text-[#059669]">
                      {formatFileSize(muxSizeBytes)}
                    </span>
                  )}
                  <a
                    href={muxDownloadUrl}
                    download={muxFileName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#4F46E5] hover:text-[#3730A3] underline underline-offset-2 whitespace-nowrap"
                  >
                    Direct Link
                  </a>
                </p>
                <div className="hidden xl:flex items-center gap-1.5 shrink-0 text-[11px] text-[#64748B]">
                  <span className="kbd-key">Space</span>
                  <span>Play</span>
                  <span className="kbd-key ml-1">← →</span>
                  <span>Seek</span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeftRight, CheckCircle2, ChevronDown, Info, X } from 'lucide-react';
import { Header } from './components/Header';
import { VideoStage } from './components/VideoStage';
import { SegmentEditor } from './components/SegmentEditor';
import { WaveformTimeline } from './components/WaveformTimeline';
import { HistoryView } from './components/HistoryView';
import { LanguagesView } from './components/LanguagesView';
import { AdMobOverlay } from './components/AdMobOverlay';
import type {
  AppView,
  DubHistoryItem,
  DubSegment,
  DubStep,
  EngineMode,
  EngineStatus,
  EngineUsed,
} from './types';
import { DEMO_SCRIPT, LANGUAGES, VOICES, getLanguageLabel } from './utils/languages';
import {
  buildOutputFileName,
  calculateFitRate,
  formatFileSize,
  generateSrt,
  segmentTranscript,
} from './utils/dubUtils';
import {
  base64ToArrayBuffer,
  buildCombinedWavBlob,
  downloadMp4Verified,
  extractAudioFromFile,
  measureAudioDuration,
  triggerBlobDownload,
  uploadVideoChunked,
} from './utils/audioClient';
import { apiUrl } from './utils/apiConfig';

const HISTORY_STORAGE_KEY = 'bhashadub_history_v1';
const DEMO_POSTER_URL = '/src/assets/images/demo_presenter_studio_1797780379140.jpg';

function loadHistory(): DubHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('studio');

  // Engine & Settings
  const [engineStatus, setEngineStatus] = useState<EngineStatus>({
    geminiConfigured: true,
    geminiQuotaExhausted: false,
    ffmpegAvailable: true,
  });
  const [engineMode, setEngineMode] = useState<EngineMode>('auto');
  const [sourceLang, setSourceLang] = useState<string>('auto');
  const [targetLang, setTargetLang] = useState<string>('hi');
  const [voice, setVoice] = useState<string>('Kore');
  const [bgVolume, setBgVolume] = useState<number>(0.1);

  // Media State
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [serverVideoId, setServerVideoId] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [fileName, setFileName] = useState('');
  const [durationSec, setDurationSec] = useState(12);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [extractedWavBase64, setExtractedWavBase64] = useState<string>('');

  // Playback State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const playedSegIdsRef = useRef<Set<string>>(new Set());
  const playbackSessionRef = useRef(0);
  const scheduledFromToggleRef = useRef(false);
  const uploadPromiseRef = useRef<Promise<string | null> | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [audioTrackMode, setAudioTrackMode] = useState<'original' | 'dubbed'>('original');
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [isMuted, setIsMuted] = useState(false);

  // Dubbing Pipeline State
  const [segments, setSegments] = useState<DubSegment[]>([]);
  const [step, setStep] = useState<DubStep>('idle');
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastEngineUsed, setLastEngineUsed] = useState<string>('');
  const [notice, setNotice] = useState<{ type: 'info' | 'success' | 'error'; message: string } | null>(null);

  // Export State
  const [muxJobId, setMuxJobId] = useState<string | null>(null);
  const [muxDownloadUrl, setMuxDownloadUrl] = useState<string | null>(null);
  const [muxFileName, setMuxFileName] = useState<string | null>(null);
  const [muxSizeBytes, setMuxSizeBytes] = useState<number>(0);
  const [isMuxing, setIsMuxing] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadLoadedBytes, setDownloadLoadedBytes] = useState(0);
  const [downloadTotalBytes, setDownloadTotalBytes] = useState(0);

  // History State
  const [history, setHistory] = useState<DubHistoryItem[]>(loadHistory);

  // Fetch initial server status
  useEffect(() => {
    fetch(apiUrl('/api/status'))
      .then((r) => r.json())
      .then((data: EngineStatus) => {
        setEngineStatus(data);
        if (data.geminiQuotaExhausted) {
          setNotice({
            type: 'info',
            message: 'Gemini API limit is active — Auto Backup Engine is ready so dubbing continues without interruption.',
          });
        }
      })
      .catch(() => {});
  }, []);

  // Persist history
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  // Revoke object URLs on unmount/change
  useEffect(() => {
    return () => {
      if (videoUrl && videoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  // Sync video element playback rate
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, videoUrl]);

  // Auto-dismiss non-error toast notices after 6 seconds so layout stays serene
  useEffect(() => {
    if (!notice || notice.type === 'error') return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // Elapsed timer while dubbing
  useEffect(() => {
    const busy =
      step === 'extracting' ||
      step === 'transcribing' ||
      step === 'translating' ||
      step === 'synthesizing' ||
      step === 'muxing';
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - start) / 1000);
    }, 100);
    return () => clearInterval(timer);
  }, [step]);

  const stopActiveDubAudio = useCallback(() => {
    playbackSessionRef.current += 1;
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const ensureAudioCtx = useCallback((): AudioContext => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const decodeSegmentBuffer = useCallback(
    async (seg: DubSegment): Promise<AudioBuffer | null> => {
      if (!seg.audioBase64) return null;
      const cacheKey = `${seg.id}_${seg.audioBase64.length}_${seg.audioBase64.slice(0, 24)}`;
      const cached = decodedCacheRef.current.get(cacheKey);
      if (cached) return cached;
      try {
        const ctx = ensureAudioCtx();
        const buf = await ctx.decodeAudioData(base64ToArrayBuffer(seg.audioBase64).slice(0));
        decodedCacheRef.current.set(cacheKey, buf);
        return buf;
      } catch {
        return null;
      }
    },
    [ensureAudioCtx]
  );

  // Sync video element volume based on Original vs Dubbed mode
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (isMuted) {
      vid.volume = 0;
    } else if (audioTrackMode === 'dubbed') {
      vid.volume = Math.max(0, Math.min(0.4, bgVolume));
    } else {
      vid.volume = 1;
    }
  }, [audioTrackMode, bgVolume, isMuted]);

  const scheduleDubbedPlayback = useCallback(
    async (fromTime?: number) => {
      stopActiveDubAudio();
      if (audioTrackMode !== 'dubbed' || isMuted) return;

      const sessionId = playbackSessionRef.current;
      const vid = videoRef.current;
      const initialTime = typeof fromTime === 'number' ? fromTime : (vid?.currentTime ?? 0);
      const speed = Math.max(0.5, Math.min(2, vid?.playbackRate || playbackRate || 1));
      const ctx = ensureAudioCtx();
      playedSegIdsRef.current.clear();

      // Pre-decode all relevant segments FIRST so scheduling anchors to live video.currentTime
      const candidateSegs = segments.filter((s) => s.audioBase64 && s.end >= initialTime);
      const decodedPairs = await Promise.all(
        candidateSegs.map(async (seg) => ({
          seg,
          buf: await decodeSegmentBuffer(seg),
        }))
      );

      // Abort if user paused, seeked, muted, or switched to Original while decoding
      if (sessionId !== playbackSessionRef.current) return;
      if (vid && vid.paused) return;

      const liveTime = vid ? vid.currentTime : initialTime;
      const baseWhen = ctx.currentTime + 0.03;

      for (const { seg, buf } of decodedPairs) {
        if (!buf || seg.end < liveTime) continue;
        const offsetInVideo = seg.start - liveTime;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const slot = Math.max(0.8, seg.end - seg.start);
        const fitRate = calculateFitRate(buf.duration, slot);
        src.playbackRate.value = fitRate * speed;
        src.connect(ctx.destination);

        if (offsetInVideo >= -0.05) {
          src.start(baseWhen + Math.max(0, offsetInVideo / speed));
          activeSourcesRef.current.push(src);
        } else {
          const skip = Math.abs(offsetInVideo) * fitRate;
          if (skip < buf.duration - 0.1) {
            src.start(baseWhen, skip);
            activeSourcesRef.current.push(src);
          }
        }
      }
    },
    [audioTrackMode, decodeSegmentBuffer, ensureAudioCtx, isMuted, playbackRate, segments, stopActiveDubAudio]
  );

  // Re-sync dubbed playback rate immediately when user changes speed while playing
  useEffect(() => {
    const vid = videoRef.current;
    if (vid && !vid.paused && audioTrackMode === 'dubbed' && !isMuted) {
      scheduleDubbedPlayback(vid.currentTime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackRate]);

  const hasDubbedAudio = useMemo(
    () => segments.some((s) => s.status === 'ready' && Boolean(s.audioBase64)),
    [segments]
  );

  const activeEngineLabel = useMemo(() => {
    if (lastEngineUsed) return lastEngineUsed;
    if (engineMode === 'backup') return 'Backup Engine (No Limit)';
    if (engineMode === 'gemini') return 'Gemini AI';
    return engineStatus.geminiQuotaExhausted
      ? 'Auto (Backup Ready)'
      : 'Auto (Gemini + Backup)';
  }, [engineMode, engineStatus.geminiQuotaExhausted, lastEngineUsed]);

  // Reset studio for a new video
  const handleNewVideo = useCallback(() => {
    stopActiveDubAudio();
    if (videoUrl && videoUrl.startsWith('blob:')) URL.revokeObjectURL(videoUrl);
    setVideoFile(null);
    setVideoUrl(null);
    setServerVideoId(null);
    setIsDemo(false);
    setFileName('');
    setDurationSec(12);
    setCurrentTime(0);
    setIsPlaying(false);
    setPeaks([]);
    setExtractedWavBase64('');
    setSegments([]);
    setAudioTrackMode('original');
    setStep('idle');
    setProgressLabel('');
    setProgressPercent(0);
    setMuxJobId(null);
    setMuxDownloadUrl(null);
    setMuxFileName(null);
    setMuxSizeBytes(0);
    setIsDownloading(false);
    setDownloadLoadedBytes(0);
    setDownloadTotalBytes(0);
    setLastEngineUsed('');
    setNotice(null);
    decodedCacheRef.current.clear();
    setActiveView('studio');
  }, [stopActiveDubAudio, videoUrl]);

  // Upload binary video reliably in 4 MB chunks for ultra-fast FFmpeg MP4 muxing
  const uploadVideoToServer = useCallback((file: File): Promise<string | null> => {
    const p = uploadVideoChunked(file)
      .then((id) => {
        setServerVideoId(id);
        return id;
      })
      .catch((err) => {
        setNotice({
          type: 'error',
          message: `Video upload issue: ${(err as Error).message || 'Could not upload video for MP4 export.'}`,
        });
        return null;
      })
      .finally(() => {
        if (uploadPromiseRef.current === p) {
          uploadPromiseRef.current = null;
        }
      });
    uploadPromiseRef.current = p;
    return p;
  }, []);

  // Load user-uploaded file
  const handleFileSelected = useCallback(
    async (file: File) => {
      handleNewVideo();
      const objUrl = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoUrl(objUrl);
      setFileName(file.name);
      setIsDemo(false);
      setNotice({ type: 'info', message: 'Analyzing video audio track...' });

      // Run fast upload & audio extraction in parallel!
      const [extracted] = await Promise.all([
        extractAudioFromFile(file),
        uploadVideoToServer(file),
      ]);

      setExtractedWavBase64(extracted.wavBase64);
      setPeaks(extracted.peaks);
      if (extracted.durationSec > 0) setDurationSec(extracted.durationSec);
      setNotice({
        type: 'success',
        message: extracted.hasAudio
          ? 'Video loaded and ready. Pick a target language and press Dub Video Now.'
          : 'Video loaded (silent or unsupported audio track). Paste or add script lines to dub.',
      });
    },
    [handleNewVideo, uploadVideoToServer]
  );

  // Load 1-click real MP4 demo video
  const handleLoadDemo = useCallback(async () => {
    handleNewVideo();
    setFileName('studio_walkthrough_demo.mp4');
    setVideoUrl(apiUrl('/api/sample-video'));
    setIsDemo(true);
    setDurationSec(12);
    setSourceLang('en');
    setSegments(
      DEMO_SCRIPT.map((d, i) => ({
        id: `demo-${i + 1}`,
        start: d.start,
        end: d.end,
        originalText: d.text,
        translatedText: '',
        status: 'idle',
      }))
    );
    setPeaks(
      Array.from({ length: 120 }, (_, i) => {
        const t = (i / 120) * 12;
        const active = DEMO_SCRIPT.some((s) => t >= s.start && t <= s.end);
        return active ? 0.35 + Math.abs(Math.sin(i * 0.65)) * 0.6 : 0.08;
      })
    );
    setNotice({
      type: 'info',
      message: 'Demo video loaded with 3 English lines. Pick any target language and press Dub Video Now.',
    });
  }, [handleNewVideo]);

  // Load direct public URL via SSRF-safe proxy
  const handleLoadUrl = useCallback(
    async (rawUrl: string) => {
      handleNewVideo();
      setNotice({ type: 'info', message: 'Loading video from URL...' });
      try {
        const proxyUrl = apiUrl(`/api/video/proxy?url=${encodeURIComponent(rawUrl)}`);
        const res = await fetch(proxyUrl);
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `Failed to load URL (${res.status})`);
        }
        const blob = await res.blob();
        const urlName = rawUrl.split('/').pop()?.split('?')[0] || 'remote_video.mp4';
        const file = new File([blob], urlName, { type: blob.type || 'video/mp4' });
        await handleFileSelected(file);
      } catch (err) {
        setNotice({ type: 'error', message: (err as Error).message || 'Could not load video URL.' });
      }
    },
    [handleFileSelected, handleNewVideo]
  );

  // Fast batched TTS helper (3x concurrency for speed)
  const synthesizeSegment = useCallback(
    async (seg: DubSegment, lang: string, voiceName: string, mode: EngineMode): Promise<DubSegment> => {
      const text = (seg.translatedText || seg.originalText).trim();
      if (!text) return { ...seg, status: 'idle' };

      const res = await fetch(apiUrl('/api/dub/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLang: lang, voice: voiceName, engineMode: mode }),
      });

      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        engine?: EngineUsed;
        quotaExhausted?: boolean;
        fallbackReason?: string;
        error?: string;
      };

      if (!res.ok) {
        return {
          ...seg,
          status: 'error',
          errorMessage: data.error || 'Voice generation failed.',
        };
      }

      if (data.quotaExhausted) {
        setEngineStatus((prev) => ({
          ...prev,
          geminiQuotaExhausted: true,
          lastFallbackReason: data.fallbackReason,
        }));
      }

      const dur = data.audioBase64 ? await measureAudioDuration(data.audioBase64) : undefined;
      return {
        ...seg,
        audioBase64: data.audioBase64 || undefined,
        audioMimeType: data.mimeType || 'audio/mpeg',
        audioDuration: dur,
        audioEngine: data.engine || 'backup-tts',
        status: data.audioBase64 ? 'ready' : 'idle',
        errorMessage: undefined,
      };
    },
    []
  );

  // Full Fast Dubbing Pipeline
  const handleStartDubbing = useCallback(async () => {
    if (!videoUrl) return;
    stopActiveDubAudio();
    setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
    setMuxFileName(null);
    setNotice(null);
    const startedAt = Date.now();

    try {
      let workingSegments: DubSegment[] = segments.map((s) => ({ ...s }));
      let usedGemini = false;
      let usedBackup = false;
      let fallbackNotice = '';

      // Step 1: Ensure we have source script (transcribe via Gemini or prompt manual/paste)
      if (workingSegments.length === 0 || workingSegments.every((s) => !s.originalText.trim())) {
        setStep('transcribing');
        setProgressLabel('Transcribing original speech...');
        setProgressPercent(18);

        let wav = extractedWavBase64;
        if (!wav && videoFile) {
          const ext = await extractAudioFromFile(videoFile);
          wav = ext.wavBase64;
          setExtractedWavBase64(wav);
          setPeaks(ext.peaks);
        }

        if (!wav) {
          setStep('idle');
          setNotice({
            type: 'info',
            message: 'No audio track detected. Click Paste Script or Add Line on the right to enter lines and dub instantly.',
          });
          return;
        }

        const transRes = await fetch(apiUrl('/api/dub/transcribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: wav,
            mimeType: 'audio/wav',
            sourceLang,
            engineMode,
          }),
        });
        const transData = (await transRes.json()) as {
          text?: string;
          engine?: string;
          quotaExhausted?: boolean;
          message?: string;
          error?: string;
        };

        if (!transRes.ok) {
          throw new Error(transData.error || 'Transcription failed.');
        }

        if (transData.quotaExhausted) {
          setEngineStatus((prev) => ({ ...prev, geminiQuotaExhausted: true }));
          fallbackNotice = transData.message || 'Gemini limit reached — switched to Backup Engine.';
        }

        if (!transData.text?.trim()) {
          setStep('idle');
          setNotice({
            type: 'info',
            message:
              transData.message ||
              'In Backup mode without Gemini transcription, paste or type your script lines on the right, then click Dub Video Now for instant unlimited dubbing.',
          });
          return;
        }

        const segmented = segmentTranscript(transData.text, durationSec);
        workingSegments = segmented.map((s) => ({
          ...s,
          translatedText: '',
          status: 'idle',
        }));
        setSegments(workingSegments);
      }

      // Step 2: Translate all segments in one fast call (with automatic backup failover!)
      setStep('translating');
      setProgressLabel(`Translating to ${getLanguageLabel(targetLang)}...`);
      setProgressPercent(40);

      const tRes = await fetch(apiUrl('/api/dub/translate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          segments: workingSegments.map((s) => ({
            id: s.id,
            start: s.start,
            end: s.end,
            originalText: s.originalText,
          })),
          sourceLang,
          targetLang,
          engineMode,
        }),
      });
      const tData = (await tRes.json()) as {
        translations?: Array<{ id: string; translatedText: string }>;
        engine?: EngineUsed;
        quotaExhausted?: boolean;
        fallbackReason?: string;
        error?: string;
      };

      if (!tRes.ok) throw new Error(tData.error || 'Translation failed.');
      if (tData.engine === 'gemini') usedGemini = true;
      else usedBackup = true;
      if (tData.fallbackReason) fallbackNotice = tData.fallbackReason;

      const tMap = new Map(
        (tData.translations || []).map((t) => [t.id, t.translatedText])
      );
      workingSegments = workingSegments.map((seg) => ({
        ...seg,
        translatedText: tMap.get(seg.id) || seg.translatedText || seg.originalText,
        status: 'pending',
      }));
      setSegments(workingSegments);

      // Step 3: Synthesize dubbed voice in parallel batches (3 concurrent for speed!)
      setStep('synthesizing');
      setProgressLabel('Generating dubbed voice clips...');
      setProgressPercent(55);

      const results: DubSegment[] = [...workingSegments];
      const concurrency = 3;
      let completed = 0;

      for (let i = 0; i < workingSegments.length; i += concurrency) {
        const batch = workingSegments.slice(i, i + concurrency);
        const batchOut = await Promise.all(
          batch.map((seg) => synthesizeSegment(seg, targetLang, voice, engineMode))
        );
        batchOut.forEach((updated, idx) => {
          results[i + idx] = updated;
          if (updated.audioEngine === 'gemini') usedGemini = true;
          else if (updated.audioEngine === 'backup-tts' || updated.audioEngine === 'browser-tts') usedBackup = true;
          completed++;
        });
        setSegments([...results]);
        setProgressPercent(55 + Math.round((completed / workingSegments.length) * 32));
      }

      const engineLabel = usedGemini && !usedBackup
        ? 'Gemini AI'
        : usedBackup && !usedGemini
          ? 'Backup Engine (No Limit)'
          : 'Auto (Gemini + Backup)';
      setLastEngineUsed(engineLabel);

      // Step 4: Fast FFmpeg MP4 mux right away so Download MP4 is 1-click instant in full MB!
      const readyClips = results.filter((r) => r.status === 'ready' && r.audioBase64);
      let activeVideoId = serverVideoId;
      let muxErrorMsg = '';
      if (readyClips.length > 0 && engineStatus.ffmpegAvailable && !isDemo && !activeVideoId && uploadPromiseRef.current) {
        setStep('muxing');
        setProgressLabel('Finishing video upload...');
        setProgressPercent(88);
        activeVideoId = await uploadPromiseRef.current;
      }
      if (readyClips.length > 0 && engineStatus.ffmpegAvailable && !isDemo && !activeVideoId && videoFile) {
        setStep('muxing');
        setProgressLabel('Uploading video for MP4 export...');
        setProgressPercent(88);
        activeVideoId = await uploadVideoToServer(videoFile);
      }

      if (readyClips.length > 0 && engineStatus.ffmpegAvailable && (isDemo || activeVideoId)) {
        setStep('muxing');
        setProgressLabel('Building full MP4 video...');
        setProgressPercent(92);

        const muxRes = await fetch(apiUrl('/api/video/mux'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: activeVideoId,
            isDemo,
            fileName: fileName || 'video',
            targetLang,
            originalVolume: bgVolume,
            segments: readyClips.map((s) => ({
              start: s.start,
              end: s.end,
              audioBase64: s.audioBase64,
              mimeType: s.audioMimeType,
            })),
          }),
        });
        if (muxRes.ok) {
          const muxData = (await muxRes.json()) as {
            jobId: string;
            downloadUrl: string;
            fileName: string;
            sizeBytes: number;
          };
          setMuxJobId(muxData.jobId);
          setMuxDownloadUrl(apiUrl(muxData.downloadUrl));
          setMuxFileName(muxData.fileName);
          setMuxSizeBytes(muxData.sizeBytes || 0);
        } else {
          const muxErr = (await muxRes.json().catch(() => ({}))) as { error?: string };
          muxErrorMsg = muxErr.error || 'Could not build downloadable MP4 file.';
        }
      }

      const totalElapsed = Date.now() - startedAt;
      setStep('done');
      setProgressPercent(100);
      setAudioTrackMode(readyClips.length > 0 ? 'dubbed' : 'original');

      // Warm AudioBuffer cache so first Play in Dubbed mode starts with zero lag
      if (readyClips.length > 0) {
        Promise.all(readyClips.map((clip) => decodeSegmentBuffer(clip))).catch(() => {});
      }

      // Save to history
      const newRecord: DubHistoryItem = {
        id: `job_${Date.now()}`,
        fileName: fileName || 'video.mp4',
        sourceLang,
        targetLang,
        voice,
        engineUsed: engineLabel,
        durationSec,
        segmentCount: results.length,
        createdAt: new Date().toISOString(),
        elapsedMs: totalElapsed,
        segments: results.map((s) => ({
          id: s.id,
          start: s.start,
          end: s.end,
          originalText: s.originalText,
          translatedText: s.translatedText,
        })),
      };
      setHistory((prev) => [newRecord, ...prev.slice(0, 29)]);

      setNotice({
        type: muxErrorMsg ? 'error' : fallbackNotice ? 'info' : 'success',
        message: muxErrorMsg
          ? `Audio dubbed, but MP4 export failed: ${muxErrorMsg} Click Export MP4 to retry.`
          : fallbackNotice
            ? `${fallbackNotice} Completed in ${(totalElapsed / 1000).toFixed(1)}s.`
            : `Dubbed in ${(totalElapsed / 1000).toFixed(1)}s using ${engineLabel}. Ready to preview and download MP4.`,
      });
    } catch (err) {
      setStep('error');
      setNotice({ type: 'error', message: (err as Error).message || 'Dubbing failed.' });
    }
  }, [
    bgVolume,
    decodeSegmentBuffer,
    durationSec,
    engineMode,
    engineStatus.ffmpegAvailable,
    extractedWavBase64,
    fileName,
    isDemo,
    segments,
    serverVideoId,
    sourceLang,
    stopActiveDubAudio,
    synthesizeSegment,
    targetLang,
    uploadVideoToServer,
    videoFile,
    videoUrl,
    voice,
  ]);

  // Verified chunked Range download so browser always saves the complete full-MB MP4 video
  const handleDownloadMp4 = useCallback(async () => {
    const readyClips = segments.filter((r) => r.status === 'ready' && r.audioBase64);
    const runMuxAndGetJob = async (): Promise<{ jobId: string; fileName: string; sizeBytes: number; downloadUrl: string }> => {
      setIsMuxing(true);
      try {
        let activeVideoId = serverVideoId;
        if (!isDemo && !activeVideoId && videoFile) {
          activeVideoId = await uploadVideoToServer(videoFile);
        }
        const res = await fetch(apiUrl('/api/video/mux'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: activeVideoId,
            isDemo,
            fileName: fileName || 'video',
            targetLang,
            originalVolume: bgVolume,
            segments: readyClips.map((s) => ({
              start: s.start,
              end: s.end,
              audioBase64: s.audioBase64,
              mimeType: s.audioMimeType,
            })),
          }),
        });
        if (!res.ok) {
          const d = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(d.error || 'MP4 export failed.');
        }
        const data = (await res.json()) as {
          jobId: string;
          downloadUrl: string;
          fileName: string;
          sizeBytes: number;
        };
        setMuxJobId(data.jobId);
        setMuxDownloadUrl(apiUrl(data.downloadUrl));
        setMuxFileName(data.fileName);
        setMuxSizeBytes(data.sizeBytes || 0);
        return data;
      } finally {
        setIsMuxing(false);
      }
    };

    try {
      let targetJobId = muxJobId;
      let targetName = muxFileName || buildOutputFileName(fileName, targetLang, 'mp4');
      let targetSize = muxSizeBytes;

      if (!targetJobId) {
        if (readyClips.length === 0) return;
        const fresh = await runMuxAndGetJob();
        targetJobId = fresh.jobId;
        targetName = fresh.fileName;
        targetSize = fresh.sizeBytes;
      }

      setIsDownloading(true);
      setDownloadLoadedBytes(0);
      setDownloadTotalBytes(targetSize);

      try {
        const res = await downloadMp4Verified(
          targetJobId,
          targetName,
          targetSize,
          (loaded, total) => {
            setDownloadLoadedBytes(loaded);
            setDownloadTotalBytes(total);
          }
        );
        setNotice({
          type: 'success',
          message: `Downloaded complete MP4 video: ${targetName} (${formatFileSize(res.sizeBytes)}).`,
        });
      } catch (dlErr) {
        if ((dlErr as Error).message === 'EXPORT_EXPIRED' && readyClips.length > 0) {
          // Server export expired or restarted — re-mux and download automatically!
          const fresh = await runMuxAndGetJob();
          setDownloadLoadedBytes(0);
          setDownloadTotalBytes(fresh.sizeBytes);
          const res = await downloadMp4Verified(
            fresh.jobId,
            fresh.fileName,
            fresh.sizeBytes,
            (loaded, total) => {
              setDownloadLoadedBytes(loaded);
              setDownloadTotalBytes(total);
            }
          );
          setNotice({
            type: 'success',
            message: `Downloaded complete MP4 video: ${fresh.fileName} (${formatFileSize(res.sizeBytes)}).`,
          });
        } else {
          throw dlErr;
        }
      }
    } catch (err) {
      setNotice({
        type: 'error',
        message: `${(err as Error).message} Please retry Download MP4.`,
      });
    } finally {
      setIsDownloading(false);
    }
  }, [
    bgVolume,
    fileName,
    isDemo,
    muxFileName,
    muxJobId,
    muxSizeBytes,
    segments,
    serverVideoId,
    targetLang,
    uploadVideoToServer,
    videoFile,
  ]);

  const handleDownloadWav = useCallback(async () => {
    try {
      const blob = await buildCombinedWavBlob(segments, durationSec);
      triggerBlobDownload(blob, buildOutputFileName(fileName, targetLang, 'wav'));
      setNotice({ type: 'success', message: 'Downloaded dubbed WAV soundtrack.' });
    } catch {
      setNotice({ type: 'error', message: 'Could not build WAV file.' });
    }
  }, [durationSec, fileName, segments, targetLang]);

  const handleDownloadSrt = useCallback(() => {
    const srt = generateSrt(segments, true);
    if (!srt) return;
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, buildOutputFileName(fileName, targetLang, 'srt'));
  }, [fileName, segments, targetLang]);

  // Playback handlers
  const handleTogglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      if (vid.ended || (vid.duration > 0 && vid.currentTime >= vid.duration - 0.05)) {
        vid.currentTime = 0;
        setCurrentTime(0);
      }
      scheduledFromToggleRef.current = true;
      vid.play().catch(() => {
        scheduledFromToggleRef.current = false;
      });
      if (audioTrackMode === 'dubbed') {
        scheduleDubbedPlayback(vid.currentTime);
      }
    } else {
      vid.pause();
      stopActiveDubAudio();
    }
  }, [audioTrackMode, scheduleDubbedPlayback, stopActiveDubAudio]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(durationSec, timeSec));
      setCurrentTime(clamped);
      if (videoRef.current) {
        videoRef.current.currentTime = clamped;
        if (!videoRef.current.paused && audioTrackMode === 'dubbed') {
          scheduleDubbedPlayback(clamped);
        }
      }
    },
    [audioTrackMode, durationSec, scheduleDubbedPlayback]
  );

  const handleAudioTrackModeChange = useCallback(
    (mode: 'original' | 'dubbed') => {
      setAudioTrackMode(mode);
      const vid = videoRef.current;
      if (mode === 'dubbed' && vid && !vid.paused) {
        scheduleDubbedPlayback(vid.currentTime);
      } else {
        stopActiveDubAudio();
      }
    },
    [scheduleDubbedPlayback, stopActiveDubAudio]
  );

  // Single segment actions
  const handleUpdateSegment = useCallback(
    (id: string, field: 'originalText' | 'translatedText' | 'start' | 'end', value: string | number) => {
      setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
      setSegments((prev) =>
        prev.map((s) => (s.id === id ? { ...s, [field]: value } : s))
      );
    },
    []
  );

  const handleAddSegment = useCallback(() => {
    setSegments((prev) => {
      const lastEnd = prev.length > 0 ? prev[prev.length - 1].end : 0;
      const start = Number(Math.min(Math.max(0, durationSec - 1), lastEnd + 0.2).toFixed(2));
      const end = Number(Math.min(durationSec, start + 3).toFixed(2));
      return [
        ...prev,
        {
          id: `seg_${Date.now()}`,
          start,
          end: Math.max(start + 0.5, end),
          originalText: '',
          translatedText: '',
          status: 'idle',
        },
      ];
    });
  }, [durationSec]);

  const handleDeleteSegment = useCallback((id: string) => {
    setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
    setSegments((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handlePlaySegment = useCallback(
    async (seg: DubSegment) => {
      if (!seg.audioBase64) return;
      stopActiveDubAudio();
      const buf = await decodeSegmentBuffer(seg);
      if (!buf) return;
      const ctx = ensureAudioCtx();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
      activeSourcesRef.current.push(src);
    },
    [decodeSegmentBuffer, ensureAudioCtx, stopActiveDubAudio]
  );

  const handleRedubSegment = useCallback(
    async (seg: DubSegment) => {
      setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
      setSegments((prev) =>
        prev.map((s) => (s.id === seg.id ? { ...s, status: 'pending' } : s))
      );
      let working = seg;
      if (!working.translatedText.trim() && working.originalText.trim()) {
        const res = await fetch(apiUrl('/api/dub/translate'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            segments: [{ id: seg.id, start: seg.start, end: seg.end, originalText: seg.originalText }],
            sourceLang,
            targetLang,
            engineMode,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { translations?: Array<{ translatedText: string }> };
          const tText = data.translations?.[0]?.translatedText;
          if (tText) working = { ...working, translatedText: tText };
        }
      }
      const updated = await synthesizeSegment(working, targetLang, voice, engineMode);
      setSegments((prev) => prev.map((s) => (s.id === seg.id ? updated : s)));
    },
    [engineMode, sourceLang, synthesizeSegment, targetLang, voice]
  );

  const handleApplyRawTranscript = useCallback(
    (rawText: string) => {
      const segs = segmentTranscript(rawText, durationSec);
      setSegments(segs.map((s) => ({ ...s, translatedText: '', status: 'idle' })));
      setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
      setNotice({
        type: 'success',
        message: `Split into ${segs.length} timed lines. Click Dub Video Now to translate and synthesize.`,
      });
    },
    [durationSec]
  );

  const handleReopenHistory = useCallback((item: DubHistoryItem) => {
    setSourceLang(item.sourceLang);
    setTargetLang(item.targetLang);
    setVoice(item.voice);
    setFileName(item.fileName);
    setDurationSec(item.durationSec);
    setSegments(
      item.segments.map((s) => ({
        ...s,
        status: 'idle',
      }))
    );
    setActiveView('studio');
    setNotice({
      type: 'info',
      message: `Loaded saved script for "${item.fileName}". Upload the video or click Demo Video to re-export.`,
    });
  }, []);

  const handleSwapLanguages = useCallback(() => {
    if (sourceLang === 'auto') {
      setSourceLang(targetLang);
      setTargetLang(targetLang === 'en' ? 'hi' : 'en');
    } else {
      const prevSource = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(prevSource);
    }
    setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
  }, [sourceLang, targetLang]);

  // Pro studio keyboard shortcuts (ignored while typing inside inputs)
  useEffect(() => {
    if (!videoUrl || activeView !== 'studio') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSeek(Math.max(0, currentTime - 2));
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSeek(Math.min(Math.max(1, durationSec), currentTime + 2));
      } else if ((e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setIsMuted((prev) => {
          const next = !prev;
          if (next) stopActiveDubAudio();
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoUrl, activeView, currentTime, durationSec, handleTogglePlay, handleSeek, stopActiveDubAudio]);

  const bgSliderPct = Math.max(0, Math.min(100, (bgVolume / 0.4) * 100));
  const isBusy =
    step === 'extracting' ||
    step === 'transcribing' ||
    step === 'translating' ||
    step === 'synthesizing' ||
    step === 'muxing';
  const isAdActive = isBusy || isDownloading || isMuxing;
  const adActivityType = isDownloading || isMuxing ? 'downloading' : 'dubbing';

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#0F172A]">
      <AdMobOverlay isVisible={isAdActive} activityType={adActivityType} />
      <Header
        activeView={activeView}
        historyCount={history.length}
        onNavigate={setActiveView}
        onNewVideo={handleNewVideo}
      />

      {/* Colorful App Studio Control Strip */}
      {activeView === 'studio' && (
        <div className="bg-white/90 backdrop-blur-md border-b border-[#DDE4F0]">
          <section
            aria-label="Dubbing language and engine settings"
            className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-7 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5"
          >
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3">
              {/* Language Pair with colorful Swap button */}
              <div className="grid grid-cols-[1fr_auto_1fr] sm:flex sm:items-center gap-1.5 min-w-0">
                <label htmlFor="source-lang" className="sr-only">
                  Original Language
                </label>
                <div className="relative min-w-0">
                  <select
                    id="source-lang"
                    value={sourceLang}
                    onChange={(e) => setSourceLang(e.target.value)}
                    className="appearance-none w-full sm:w-auto h-9 min-w-0 pl-3 pr-7 text-xs sm:text-[13px] font-semibold text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] hover:border-[#818CF8] rounded-xl focus:border-[#4F46E5] focus:outline-none cursor-pointer truncate transition-colors"
                  >
                    <option value="auto">Auto Detect</option>
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label} ({l.nativeLabel})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[#4F46E5] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSwapLanguages}
                  aria-label="Swap original and target languages"
                  title="Swap languages"
                  className="group inline-flex items-center justify-center w-8 h-9 rounded-xl bg-gradient-to-br from-[#EEF2FF] to-[#F0FDFA] text-[#4F46E5] border border-[#C7D2FE] hover:from-[#4F46E5] hover:to-[#0D9488] hover:text-white hover:border-transparent transition-all shrink-0 cursor-pointer"
                >
                  <ArrowLeftRight
                    className="w-3.5 h-3.5 transition-transform duration-150 group-hover:scale-110"
                    aria-hidden="true"
                  />
                </button>

                <label htmlFor="target-lang" className="sr-only">
                  Dub Into
                </label>
                <div className="relative min-w-0">
                  <select
                    id="target-lang"
                    value={targetLang}
                    onChange={(e) => {
                      setTargetLang(e.target.value);
                      setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
                    }}
                    className="appearance-none w-full sm:w-auto h-9 min-w-0 pl-3 pr-7 text-xs sm:text-[13px] font-semibold text-[#0F766E] bg-[#F0FDFA] border border-[#99F6E4] hover:border-[#2DD4BF] rounded-xl focus:border-[#0D9488] focus:outline-none cursor-pointer truncate transition-colors"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label} ({l.nativeLabel})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[#0D9488] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>

              <span aria-hidden="true" className="hidden lg:block h-5 w-px bg-[#DDE4F0]" />

              {/* Voice & Background Audio */}
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-3 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <label htmlFor="voice-select" className="text-xs font-semibold text-[#64748B] hidden xl:inline shrink-0">
                    Voice
                  </label>
                  <div className="relative w-full sm:w-auto min-w-0">
                    <select
                      id="voice-select"
                      aria-label="Voice Style"
                      value={voice}
                      onChange={(e) => setVoice(e.target.value)}
                      className="appearance-none w-full sm:w-auto h-9 pl-3 pr-7 text-xs sm:text-[13px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] hover:border-[#FBBF24] rounded-xl focus:border-[#D97706] focus:outline-none cursor-pointer truncate transition-colors"
                    >
                      {VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} — {v.tone}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="w-3.5 h-3.5 text-[#D97706] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <label htmlFor="bg-vol" className="text-[11px] sm:text-xs font-semibold text-[#4338CA] tabular-nums whitespace-nowrap shrink-0">
                    BG {Math.round(bgVolume * 100)}%
                  </label>
                  <input
                    id="bg-vol"
                    type="range"
                    min={0}
                    max={0.4}
                    step={0.02}
                    value={bgVolume}
                    onChange={(e) => {
                      setBgVolume(parseFloat(e.target.value));
                      setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
                    }}
                    className="studio-range w-full sm:w-20"
                    style={{ '--range-pct': `${bgSliderPct}%` } as React.CSSProperties}
                  />
                </div>
              </div>
            </div>

            {/* Color-Coded Engine Mode Segmented Control */}
            <div
              role="group"
              aria-label="Dubbing engine mode"
              className="grid grid-cols-3 sm:flex sm:items-center p-0.5 h-9 bg-[#EBF0F9] border border-[#DDE4F0] rounded-xl shrink-0"
            >
              {(
                [
                  { id: 'auto', label: 'Auto Failover', shortLabel: 'Auto', activeClass: 'bg-gradient-to-r from-[#4F46E5] to-[#6366F1] text-white shadow-xs' },
                  { id: 'gemini', label: 'Gemini AI', shortLabel: 'Gemini', activeClass: 'bg-gradient-to-r from-[#0D9488] to-[#0284C7] text-white shadow-xs' },
                  { id: 'backup', label: 'Backup (No Limit)', shortLabel: 'Backup', activeClass: 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C] text-white shadow-xs' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setEngineMode(opt.id);
                    setLastEngineUsed('');
                  }}
                  className={`px-2.5 sm:px-3 h-full text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    engineMode === opt.id
                      ? opt.activeClass
                      : 'text-[#475569] hover:text-[#1E1B4B]'
                  }`}
                >
                  <span className="sm:hidden">{opt.shortLabel}</span>
                  <span className="hidden sm:inline">{opt.label}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3.5 sm:px-6 lg:px-7 py-3.5 sm:py-4 pb-20 md:pb-4 space-y-3.5">
        {activeView === 'studio' && (
          <>
            {/* Main 2-Column Studio Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-7 flex flex-col">
                <VideoStage
                  videoUrl={videoUrl}
                  posterUrl={DEMO_POSTER_URL}
                  fileName={fileName}
                  sourceSizeBytes={videoFile?.size || 0}
                  durationSec={durationSec}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  playbackRate={playbackRate}
                  audioTrackMode={audioTrackMode}
                  showSubtitles={showSubtitles}
                  isMuted={isMuted}
                  hasDubbedAudio={hasDubbedAudio}
                  step={step}
                  progressLabel={progressLabel}
                  progressPercent={progressPercent}
                  elapsedSec={elapsedSec}
                  muxDownloadUrl={muxDownloadUrl}
                  muxFileName={muxFileName}
                  muxSizeBytes={muxSizeBytes}
                  isMuxing={isMuxing}
                  isDownloading={isDownloading}
                  downloadLoadedBytes={downloadLoadedBytes}
                  downloadTotalBytes={downloadTotalBytes}
                  isDemo={isDemo}
                  segments={segments}
                  videoRef={videoRef}
                  onFileSelected={handleFileSelected}
                  onLoadDemo={handleLoadDemo}
                  onLoadUrl={handleLoadUrl}
                  onTogglePlay={handleTogglePlay}
                  onSeek={handleSeek}
                  onPlaybackRateChange={setPlaybackRate}
                  onAudioTrackModeChange={handleAudioTrackModeChange}
                  onToggleSubtitles={() => setShowSubtitles((v) => !v)}
                  onToggleMute={() => {
                    setIsMuted((prev) => {
                      const next = !prev;
                      if (next) stopActiveDubAudio();
                      return next;
                    });
                  }}
                  onStartDubbing={handleStartDubbing}
                  onDownloadMp4={handleDownloadMp4}
                  onDownloadWav={handleDownloadWav}
                  onDownloadSrt={handleDownloadSrt}
                  onTimeUpdate={setCurrentTime}
                  onDurationChange={(d) => setDurationSec(d)}
                  onVideoEnded={() => {
                    setIsPlaying(false);
                    stopActiveDubAudio();
                  }}
                  onPlayingChange={(playing) => {
                    setIsPlaying(playing);
                    if (playing) {
                      if (scheduledFromToggleRef.current) {
                        scheduledFromToggleRef.current = false;
                      } else if (audioTrackMode === 'dubbed' && videoRef.current) {
                        scheduleDubbedPlayback(videoRef.current.currentTime);
                      }
                    } else {
                      scheduledFromToggleRef.current = false;
                      stopActiveDubAudio();
                    }
                  }}
                />
              </div>

              <div className="lg:col-span-5 flex flex-col">
                <SegmentEditor
                  segments={segments}
                  currentTime={currentTime}
                  durationSec={durationSec}
                  activeEngineLabel={activeEngineLabel}
                  targetLangLabel={getLanguageLabel(targetLang)}
                  hasVideo={Boolean(videoUrl)}
                  onUpdateSegment={handleUpdateSegment}
                  onAddSegment={handleAddSegment}
                  onDeleteSegment={handleDeleteSegment}
                  onPlaySegment={handlePlaySegment}
                  onRedubSegment={handleRedubSegment}
                  onSeek={handleSeek}
                  onApplyRawTranscript={handleApplyRawTranscript}
                />
              </div>
            </div>

            {/* Bottom Pro Multi-Track Timeline Strip */}
            {videoUrl && (
              <WaveformTimeline
                peaks={peaks}
                segments={segments}
                durationSec={durationSec}
                currentTime={currentTime}
                onSeek={handleSeek}
              />
            )}
          </>
        )}

        {activeView === 'history' && (
          <HistoryView
            items={history}
            onReopen={handleReopenHistory}
            onDelete={(id) => setHistory((prev) => prev.filter((item) => item.id !== id))}
            onGoToStudio={() => setActiveView('studio')}
          />
        )}

        {activeView === 'languages' && (
          <LanguagesView
            selectedTargetLang={targetLang}
            onSelectTargetLang={(code) => {
              setTargetLang(code);
              setMuxDownloadUrl(null); setMuxJobId(null); setMuxSizeBytes(0);
              setActiveView('studio');
            }}
          />
        )}
      </main>

      {/* Zero-layout-shift floating status toast (lifted above mobile bottom app bar) */}
      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`studio-toast-enter fixed bottom-[72px] md:bottom-5 left-3 right-3 sm:left-auto sm:right-6 z-50 sm:w-full sm:max-w-sm px-4 py-2.5 rounded-2xl border shadow-lg text-xs sm:text-[13px] flex items-center justify-between gap-3 ${
            notice.type === 'error'
              ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#9F1239]'
              : notice.type === 'success'
                ? 'bg-gradient-to-r from-[#0F172A] to-[#1E1B4B] border-indigo-900/60 text-white'
                : 'bg-white border-[#C7D2FE] text-[#1E1B4B]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {notice.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-[#E11D48]" aria-hidden="true" />
            ) : notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#34D399]" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 shrink-0 text-[#4F46E5]" aria-hidden="true" />
            )}
            <span className="leading-snug">{notice.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-md opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <footer className="hidden md:block border-t border-[#DDE4F0] bg-white/80 backdrop-blur-sm mt-auto">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-7 py-3 flex flex-col sm:flex-row items-center justify-between gap-1.5 text-xs text-[#64748B]">
          <span>DubSnap · Multilingual video dubbing with Gemini AI and automatic backup failover</span>
          <span>22+ languages · Full MP4, WAV &amp; SRT exports</span>
        </div>
      </footer>
    </div>
  );
}

export type EngineMode = 'auto' | 'gemini' | 'backup';

export type EngineUsed =
  | 'gemini'
  | 'backup-free'
  | 'backup-tts'
  | 'browser-tts'
  | 'manual'
  | 'demo';

export type AppView = 'studio' | 'history' | 'languages';

export type DubStep =
  | 'idle'
  | 'extracting'
  | 'transcribing'
  | 'translating'
  | 'synthesizing'
  | 'muxing'
  | 'done'
  | 'error';

export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  ttsCode: string;
  bcp47: string;
  translateCode: string;
  region: string;
  geminiSupported: boolean;
  backupSupported: boolean;
}

export interface VoiceOption {
  id: string;
  label: string;
  tone: string;
  gender: 'female' | 'male';
}

export interface DubSegment {
  id: string;
  start: number;
  end: number;
  originalText: string;
  translatedText: string;
  audioBase64?: string;
  audioMimeType?: string;
  audioDuration?: number;
  audioEngine?: EngineUsed;
  status: 'idle' | 'pending' | 'ready' | 'error';
  errorMessage?: string;
}

export interface DubHistoryItem {
  id: string;
  fileName: string;
  sourceLang: string;
  targetLang: string;
  voice: string;
  engineUsed: string;
  durationSec: number;
  segmentCount: number;
  createdAt: string;
  segments: Array<{
    id: string;
    start: number;
    end: number;
    originalText: string;
    translatedText: string;
  }>;
  elapsedMs?: number;
}

export interface EngineStatus {
  geminiConfigured: boolean;
  geminiQuotaExhausted: boolean;
  ffmpegAvailable: boolean;
  lastFallbackReason?: string;
}

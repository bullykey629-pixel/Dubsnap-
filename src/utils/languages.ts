import type { LanguageOption, VoiceOption } from '../types';

export const LANGUAGES: LanguageOption[] = [
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', ttsCode: 'hi', bcp47: 'hi-IN', translateCode: 'hi', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'en', label: 'English', nativeLabel: 'English', ttsCode: 'en', bcp47: 'en-US', translateCode: 'en', region: 'Global', geminiSupported: true, backupSupported: true },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو', ttsCode: 'ur', bcp47: 'ur-PK', translateCode: 'ur', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা', ttsCode: 'bn', bcp47: 'bn-IN', translateCode: 'bn', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', ttsCode: 'ta', bcp47: 'ta-IN', translateCode: 'ta', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', ttsCode: 'te', bcp47: 'te-IN', translateCode: 'te', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी', ttsCode: 'mr', bcp47: 'mr-IN', translateCode: 'mr', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી', ttsCode: 'gu', bcp47: 'gu-IN', translateCode: 'gu', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', ttsCode: 'pa', bcp47: 'pa-IN', translateCode: 'pa', region: 'South Asia', geminiSupported: true, backupSupported: true },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', ttsCode: 'es', bcp47: 'es-ES', translateCode: 'es', region: 'Europe & Americas', geminiSupported: true, backupSupported: true },
  { code: 'fr', label: 'French', nativeLabel: 'Français', ttsCode: 'fr', bcp47: 'fr-FR', translateCode: 'fr', region: 'Europe & Americas', geminiSupported: true, backupSupported: true },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', ttsCode: 'de', bcp47: 'de-DE', translateCode: 'de', region: 'Europe & Americas', geminiSupported: true, backupSupported: true },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', ttsCode: 'pt', bcp47: 'pt-BR', translateCode: 'pt', region: 'Europe & Americas', geminiSupported: true, backupSupported: true },
  { code: 'it', label: 'Italian', nativeLabel: 'Italiano', ttsCode: 'it', bcp47: 'it-IT', translateCode: 'it', region: 'Europe & Americas', geminiSupported: true, backupSupported: true },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский', ttsCode: 'ru', bcp47: 'ru-RU', translateCode: 'ru', region: 'Europe & Eurasia', geminiSupported: true, backupSupported: true },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', ttsCode: 'ar', bcp47: 'ar-SA', translateCode: 'ar', region: 'Middle East', geminiSupported: true, backupSupported: true },
  { code: 'tr', label: 'Turkish', nativeLabel: 'Türkçe', ttsCode: 'tr', bcp47: 'tr-TR', translateCode: 'tr', region: 'Middle East & Europe', geminiSupported: true, backupSupported: true },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', ttsCode: 'ja', bcp47: 'ja-JP', translateCode: 'ja', region: 'East Asia', geminiSupported: true, backupSupported: true },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어', ttsCode: 'ko', bcp47: 'ko-KR', translateCode: 'ko', region: 'East Asia', geminiSupported: true, backupSupported: true },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文', ttsCode: 'zh-CN', bcp47: 'zh-CN', translateCode: 'zh-CN', region: 'East Asia', geminiSupported: true, backupSupported: true },
  { code: 'id', label: 'Indonesian', nativeLabel: 'Bahasa Indonesia', ttsCode: 'id', bcp47: 'id-ID', translateCode: 'id', region: 'Southeast Asia', geminiSupported: true, backupSupported: true },
  { code: 'vi', label: 'Vietnamese', nativeLabel: 'Tiếng Việt', ttsCode: 'vi', bcp47: 'vi-VN', translateCode: 'vi', region: 'Southeast Asia', geminiSupported: true, backupSupported: true },
];

export const VOICES: VoiceOption[] = [
  { id: 'Kore', label: 'Kore', tone: 'Warm & Clear', gender: 'female' },
  { id: 'Puck', label: 'Puck', tone: 'Energetic & Crisp', gender: 'male' },
  { id: 'Charon', label: 'Charon', tone: 'Deep & Calm', gender: 'male' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Bold & Direct', gender: 'male' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright & Natural', gender: 'female' },
];

export function getLanguageByCode(code: string): LanguageOption | undefined {
  if (!code) return undefined;
  const normalized = code.toLowerCase().split('-')[0];
  return LANGUAGES.find(
    (l) => l.code === code.toLowerCase() || l.code === normalized
  );
}

export function getLanguageLabel(code: string): string {
  if (code === 'auto') return 'Auto Detect';
  const match = getLanguageByCode(code);
  return match ? `${match.label} (${match.nativeLabel})` : code.toUpperCase();
}

export const DEMO_SCRIPT: Array<{ start: number; end: number; text: string }> = [
  {
    start: 0.3,
    end: 3.9,
    text: 'Welcome to our quick walkthrough on turning any video into a global story.',
  },
  {
    start: 4.1,
    end: 8.1,
    text: 'Select your target language, press dub, and your synced soundtrack is ready in seconds.',
  },
  {
    start: 8.3,
    end: 11.7,
    text: 'Even during high traffic limits, the built-in backup engine keeps every video moving.',
  },
];

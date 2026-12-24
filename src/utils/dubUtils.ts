import type { DubSegment } from '../types';

/**
 * Format seconds into MM:SS.t (e.g. 01:04.2) for studio timecode displays.
 */
export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

/**
 * Format seconds into SRT timestamp format HH:MM:SS,mmm.
 */
export function formatSrtTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Format seconds into WebVTT timestamp format HH:MM:SS.mmm.
 */
export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

/**
 * Generate a standard .srt subtitle string from dubbing segments.
 */
export function generateSrt(
  segments: Pick<DubSegment, 'start' | 'end' | 'originalText' | 'translatedText'>[],
  useTranslated = true
): string {
  return segments
    .map((seg, idx) => {
      const text = (useTranslated ? seg.translatedText || seg.originalText : seg.originalText).trim();
      return `${idx + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${text}`;
    })
    .filter((block) => block.split('\n')[2]?.length > 0)
    .join('\n\n');
}

/**
 * Generate a standard WebVTT subtitle string.
 */
export function generateVtt(
  segments: Pick<DubSegment, 'start' | 'end' | 'originalText' | 'translatedText'>[],
  useTranslated = true
): string {
  const body = segments
    .map((seg) => {
      const text = (useTranslated ? seg.translatedText || seg.originalText : seg.originalText).trim();
      return `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n${text}`;
    })
    .filter((block) => block.split('\n')[1]?.length > 0)
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

/**
 * Split long text into natural sentence/phrase chunks under maxLen characters
 * so backup TTS endpoints stay fast and never truncate.
 */
export function splitTextForTts(text: string, maxLen = 175): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const sentenceParts = cleaned.split(/(?<=[.!?।॥;,\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const part of sentenceParts) {
    if (!part) continue;
    if (part.length > maxLen) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      const words = part.split(' ');
      let wordBuf = '';
      for (const word of words) {
        if ((wordBuf + ' ' + word).trim().length <= maxLen) {
          wordBuf = (wordBuf + ' ' + word).trim();
        } else {
          if (wordBuf) chunks.push(wordBuf);
          wordBuf = word.length > maxLen ? word.slice(0, maxLen) : word;
        }
      }
      if (wordBuf) chunks.push(wordBuf);
    } else if ((current + ' ' + part).trim().length <= maxLen) {
      current = (current + ' ' + part).trim();
    } else {
      if (current) chunks.push(current.trim());
      current = part;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/**
 * Split raw transcript text into evenly-weighted timed segments aligned to total video duration.
 */
export function segmentTranscript(
  rawText: string,
  totalDurationSec: number
): Array<{ id: string; start: number; end: number; originalText: string }> {
  const safeDuration = Math.max(2, Number.isFinite(totalDurationSec) ? totalDurationSec : 12);
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?।॥])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const grouped: string[] = [];
  for (const s of sentences) {
    if (s.length > 140) {
      const subParts = splitTextForTts(s, 110);
      grouped.push(...subParts);
    } else {
      grouped.push(s);
    }
  }

  const totalChars = grouped.reduce((acc, s) => acc + Math.max(s.length, 6), 0);
  const usableDuration = Math.max(1, safeDuration - 0.3);
  let cursor = 0.15;

  return grouped.map((text, idx) => {
    const weight = Math.max(text.length, 6) / totalChars;
    const dur = Math.max(0.8, usableDuration * weight);
    const start = Number(cursor.toFixed(2));
    const end = Number(Math.min(safeDuration, idx === grouped.length - 1 ? safeDuration - 0.1 : cursor + dur - 0.12).toFixed(2));
    cursor = Math.min(safeDuration, start + dur);
    return {
      id: `seg-${idx + 1}`,
      start,
      end: Math.max(start + 0.5, end),
      originalText: text,
    };
  });
}

/**
 * Compute playback rate needed to fit a dubbed audio clip naturally inside a segment slot.
 * Clamps between 0.92x and 1.38x so speech stays natural and intelligible.
 */
export function calculateFitRate(audioDurationSec: number, slotDurationSec: number): number {
  if (!Number.isFinite(audioDurationSec) || !Number.isFinite(slotDurationSec)) return 1;
  if (audioDurationSec <= 0 || slotDurationSec <= 0) return 1;
  const ratio = audioDurationSec / slotDurationSec;
  if (ratio <= 1.04) return 1;
  return Number(Math.min(1.38, Math.max(0.92, ratio)).toFixed(2));
}

/**
 * Validate a user-supplied video URL on the client or server (scheme + non-private host).
 */
export function isSafeVideoUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { valid: false, reason: 'Please enter a video URL.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Only http and https URLs are supported.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { valid: false, reason: 'Local or private network URLs are not allowed.' };
  }
  return { valid: true };
}

/**
 * Sanitize a file base name for safe downloads.
 */
export function buildOutputFileName(sourceName: string, targetLang: string, ext: string): string {
  const leaf = (sourceName || 'video').split(/[\\/]/).pop() || 'video';
  const base = leaf
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'video';
  const safeLang = (targetLang || 'dub').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
  const safeExt = ext.replace(/^\./, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return `${base}_${safeLang}_dubbed.${safeExt}`;
}

/**
 * Find the currently active subtitle/dub segment for a given playback timestamp.
 */
export function findActiveSegment<T extends { start: number; end: number }>(
  segments: T[],
  timeSec: number
): T | undefined {
  return segments.find((seg) => timeSec >= seg.start && timeSec <= seg.end);
}

/**
 * Detect whether an upstream Gemini error represents rate limit / quota exhaustion.
 */
export function isQuotaError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? '').toLowerCase();
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  return (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('rate_limit') ||
    msg.includes('exceeded')
  );
}

/**
 * Format byte counts into human-readable KB / MB / GB strings.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) {
    return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  }
  return `${(mb / 1024).toFixed(2)} GB`;
}

/**
 * Compute inclusive HTTP byte ranges for reliable chunked uploads/downloads.
 */
export function computeChunkRanges(
  totalBytes: number,
  chunkSize = 4 * 1024 * 1024
): Array<{ start: number; end: number }> {
  const safeTotal = Math.max(0, Math.floor(totalBytes));
  const safeChunk = Math.max(1, Math.floor(chunkSize));
  if (safeTotal === 0) return [];
  const ranges: Array<{ start: number; end: number }> = [];
  for (let start = 0; start < safeTotal; start += safeChunk) {
    ranges.push({ start, end: Math.min(safeTotal - 1, start + safeChunk - 1) });
  }
  return ranges;
}

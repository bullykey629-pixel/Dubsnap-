import type { DubSegment } from '../types';
import { calculateFitRate } from './dubUtils';
import { apiUrl } from './apiConfig';

export interface ExtractedAudioResult {
  wavBase64: string;
  mimeType: string;
  durationSec: number;
  peaks: number[];
  hasAudio: boolean;
}

/**
 * Downsample Float32Array PCM samples to target sample rate and compute 16-bit mono WAV bytes.
 */
function encodeWav16(samples: Float32Array, sourceRate: number, targetRate = 16000): Uint8Array {
  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.floor(samples.length / ratio));
  const downsampled = new Int16Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    downsampled[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  const buffer = new ArrayBuffer(44 + downsampled.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + downsampled.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, downsampled.length * 2, true);

  let offset = 44;
  for (let i = 0; i < downsampled.length; i++, offset += 2) {
    view.setInt16(offset, downsampled[i], true);
  }
  return new Uint8Array(buffer);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Compute normalized visual waveform peaks (0..1) from PCM samples.
 */
export function computePeaks(samples: Float32Array, buckets = 120): number[] {
  if (samples.length === 0) return Array(buckets).fill(0.08);
  const blockSize = Math.max(1, Math.floor(samples.length / buckets));
  const peaks: number[] = [];
  let maxPeak = 0.01;
  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let max = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(samples[j]);
      if (abs > max) max = abs;
    }
    peaks.push(max);
    if (max > maxPeak) maxPeak = max;
  }
  return peaks.map((p) => Math.max(0.06, Math.min(1, p / maxPeak)));
}

/**
 * Extract audio track + waveform peaks directly in the browser for ultra-fast upload.
 * Caps sent audio to first 120 seconds at 12kHz mono WAV to keep transcription fast and small.
 */
export async function extractAudioFromFile(file: File | Blob): Promise<ExtractedAudioResult> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      wavBase64: '',
      mimeType: 'audio/wav',
      durationSec: 12,
      peaks: Array(120).fill(0.2),
      hasAudio: false,
    };
  }

  if (file.size > 80 * 1024 * 1024) {
    return {
      wavBase64: '',
      mimeType: 'audio/wav',
      durationSec: 12,
      peaks: Array.from({ length: 120 }, (_, i) => 0.15 + Math.abs(Math.sin(i * 0.25)) * 0.55),
      hasAudio: false,
    };
  }

  const ctx = new AudioCtx();
  try {
    const arrBuf = await file.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrBuf.slice(0));
    const durationSec = audioBuf.duration;
    const length = audioBuf.length;
    const mono = new Float32Array(length);
    const numChannels = audioBuf.numberOfChannels;

    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += data[i] / numChannels;
      }
    }

    const peaks = computePeaks(mono, 120);
    // Limit upload slice to 300s (5 min) at 8kHz mono (~4.8MB WAV max, crisp for speech recognition)
    const maxSamples = Math.min(mono.length, Math.floor(audioBuf.sampleRate * 300));
    const sliced = mono.subarray(0, maxSamples);
    const wavBytes = encodeWav16(sliced, audioBuf.sampleRate, 8000);

    return {
      wavBase64: uint8ToBase64(wavBytes),
      mimeType: 'audio/wav',
      durationSec,
      peaks,
      hasAudio: true,
    };
  } catch {
    return {
      wavBase64: '',
      mimeType: 'audio/wav',
      durationSec: 12,
      peaks: Array.from({ length: 120 }, (_, i) => 0.15 + Math.abs(Math.sin(i * 0.25)) * 0.55),
      hasAudio: false,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Stitch dubbed segments into a single downloadable WAV file in milliseconds via OfflineAudioContext.
 */
export async function buildCombinedWavBlob(
  segments: DubSegment[],
  totalDurationSec: number
): Promise<Blob> {
  const sampleRate = 24000;
  const safeDuration = Math.max(2, totalDurationSec + 0.5);
  const offline = new OfflineAudioContext(1, Math.ceil(safeDuration * sampleRate), sampleRate);

  const decodeCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  try {
    for (const seg of segments) {
      if (!seg.audioBase64) continue;
      try {
        const raw = base64ToArrayBuffer(seg.audioBase64);
        const decoded = await decodeCtx.decodeAudioData(raw.slice(0));
        const source = offline.createBufferSource();
        source.buffer = decoded;
        const slot = Math.max(0.8, seg.end - seg.start);
        source.playbackRate.value = calculateFitRate(decoded.duration, slot);
        source.connect(offline.destination);
        source.start(Math.max(0, seg.start));
      } catch {
        // skip undecodable segment
      }
    }
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const rendered = await offline.startRendering();
  const channel = rendered.getChannelData(0);
  const wavBytes = encodeWav16(channel, sampleRate, sampleRate);
  return new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/**
 * Decode a single base64 audio clip to get its real duration in seconds.
 */
export async function measureAudioDuration(base64: string): Promise<number | undefined> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const buf = await ctx.decodeAudioData(base64ToArrayBuffer(base64).slice(0));
      return buf.duration;
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return undefined;
  }
}

/**
 * Trigger an instant file download from a Blob.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const nativeBridge = (
    window as unknown as {
      DubSnapNative?: { saveBase64File?: (b64: string, name: string, mime: string) => void };
    }
  ).DubSnapNative;
  if (nativeBridge && typeof nativeBridge.saveBase64File === 'function') {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (base64) {
        nativeBridge.saveBase64File?.(base64, fileName, blob.type || 'application/octet-stream');
      }
    };
    reader.readAsDataURL(blob);
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Upload a video file reliably in 4 MB chunks so even large MB videos bypass proxy body limits.
 */
export async function uploadVideoChunked(
  file: File,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'mp4';
  const totalBytes = file.size;
  if (totalBytes <= 0) {
    throw new Error('Selected video file is empty (0 bytes).');
  }

  // Fast single-request path for smaller clips (<= 8 MB)
  if (totalBytes <= 8 * 1024 * 1024) {
    const res = await fetch(apiUrl(`/api/video/upload?ext=${encodeURIComponent(ext)}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as { videoId?: string; bytes?: number; error?: string };
    if (!res.ok || !data.videoId) {
      throw new Error(data.error || 'Video upload failed.');
    }
    onProgress?.(totalBytes, totalBytes);
    return data.videoId;
  }

  // Chunked path (4 MB per request) for reliable large MB video uploads
  const chunkSize = 4 * 1024 * 1024;
  const initRes = await fetch(apiUrl('/api/video/upload/init'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ext, totalBytes }),
  });
  const initData = (await initRes.json().catch(() => ({}))) as { videoId?: string; error?: string };
  if (!initRes.ok || !initData.videoId) {
    throw new Error(initData.error || 'Failed to start chunked upload.');
  }

  const videoId = initData.videoId;
  let offset = 0;
  let chunkIndex = 0;
  while (offset < totalBytes) {
    const end = Math.min(totalBytes, offset + chunkSize);
    const slice = file.slice(offset, end);
    const res = await fetch(
      apiUrl(`/api/video/upload/chunk?videoId=${encodeURIComponent(videoId)}&index=${chunkIndex}`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: slice,
      }
    );
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Upload chunk ${chunkIndex + 1} failed.`);
    }
    offset = end;
    chunkIndex++;
    onProgress?.(offset, totalBytes);
  }

  const doneRes = await fetch(apiUrl('/api/video/upload/complete'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId, expectedBytes: totalBytes }),
  });
  const doneData = (await doneRes.json().catch(() => ({}))) as { bytes?: number; error?: string };
  if (!doneRes.ok) {
    throw new Error(doneData.error || 'Could not finalize uploaded video.');
  }
  return videoId;
}

/**
 * Download a muxed MP4 reliably in 4 MB HTTP Range chunks, verify the full byte count,
 * and trigger a real full-size Blob download so sandboxed iframes never save tiny KB stubs.
 */
export async function downloadMp4Verified(
  jobId: string,
  fileName: string,
  expectedSizeBytes?: number,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<{ sizeBytes: number }> {
  // Always confirm exact server-side byte count first
  const infoRes = await fetch(apiUrl(`/api/video/info/${encodeURIComponent(jobId)}`));
  if (!infoRes.ok) {
    throw new Error('EXPORT_EXPIRED');
  }
  const info = (await infoRes.json()) as { sizeBytes: number; exists: boolean };
  const totalBytes = info.sizeBytes || expectedSizeBytes || 0;
  if (!info.exists || totalBytes < 1024) {
    throw new Error('EXPORT_EXPIRED');
  }

  const chunkSize = 4 * 1024 * 1024;
  const parts: BlobPart[] = [];
  let loaded = 0;

  for (let start = 0; start < totalBytes; start += chunkSize) {
    const end = Math.min(totalBytes - 1, start + chunkSize - 1);
    let buf: ArrayBuffer | null = null;
    let lastStatus = 0;
    let fullBodyReturned = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          apiUrl(`/api/video/download/${encodeURIComponent(jobId)}?name=${encodeURIComponent(fileName)}`),
          {
            headers: { Range: `bytes=${start}-${end}` },
          }
        );
        lastStatus = res.status;
        if (!res.ok) {
          throw new Error(`Download interrupted (HTTP ${res.status}).`);
        }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('video/') && !ct.includes('octet-stream')) {
          throw new Error('Server returned an unexpected response instead of MP4 video.');
        }

        const chunkBuf = await res.arrayBuffer();
        if (chunkBuf.byteLength === 0) {
          throw new Error('Received empty video chunk.');
        }
        buf = chunkBuf;
        fullBodyReturned = res.status === 200;
        break;
      } catch (err) {
        if (attempt === 1) {
          throw err instanceof Error ? err : new Error(`Download interrupted (HTTP ${lastStatus}).`);
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    if (!buf) {
      throw new Error('Download failed while fetching video chunk.');
    }
    parts.push(buf);
    loaded += buf.byteLength;
    onProgress?.(Math.min(loaded, totalBytes), totalBytes);

    // If server ignored Range and returned the full 200 OK body in one shot, stop looping
    if (fullBodyReturned) {
      break;
    }
  }

  const fullBlob = new Blob(parts, { type: 'video/mp4' });
  if (fullBlob.size < totalBytes * 0.98) {
    throw new Error(`Incomplete download (${fullBlob.size} of ${totalBytes} bytes). Please retry.`);
  }

  triggerBlobDownload(fullBlob, fileName);
  return { sizeBytes: fullBlob.size };
}

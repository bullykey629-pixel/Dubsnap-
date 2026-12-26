import express from 'express';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  buildOutputFileName,
  calculateFitRate,
  isQuotaError,
  isSafeVideoUrl,
  splitTextForTts,
} from './src/utils/dubUtils.ts';
import { DEMO_SCRIPT, getLanguageByCode } from './src/utils/languages.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TMP_DIR = path.resolve(os.tmpdir(), 'bhashadub_studio');
const DEMO_VIDEO_PATH = path.resolve(TMP_DIR, 'demo_presenter.mp4');

fs.mkdirSync(TMP_DIR, { recursive: true });

// Module-scope Gemini clients (per SDK guidelines)
const geminiApiKey = (process.env.GEMINI_API_KEY || '').trim();
const ai = new GoogleGenAI({
  apiKey: geminiApiKey,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription and TTS require v1beta
const audioAi = new GoogleGenAI({
  apiKey: geminiApiKey,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Track Gemini quota exhaustion cooldown so fallback is instant when limit is reached
let geminiQuotaCooldownUntil = 0;
let lastFallbackReason = '';
let ffmpegBin = 'ffmpeg';
let ffprobeBin = 'ffprobe';
let ffmpegSource: 'system' | 'bundled' | 'none' = 'none';
let ffmpegAvailable = false;

async function testBinary(bin: string): Promise<boolean> {
  try {
    if (bin !== 'ffmpeg' && bin !== 'ffprobe' && fs.existsSync(bin)) {
      try {
        fs.chmodSync(bin, 0o755);
      } catch {
        // ignore chmod error on read-only fs
      }
    }
    await execFileAsync(bin, ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function resolveMediaBinaries(): Promise<boolean> {
  // 1. Prefer system ffmpeg if installed
  if (await testBinary('ffmpeg')) {
    ffmpegBin = 'ffmpeg';
    ffmpegSource = 'system';
    ffmpegAvailable = true;
  } else {
    // 2. Fallback to bundled ffmpeg-static binary (guarantees Cloud Run / shared deployments work!)
    try {
      const staticMod = await import('ffmpeg-static');
      const staticPath = typeof staticMod.default === 'string' ? staticMod.default : '';
      if (staticPath && (await testBinary(staticPath))) {
        ffmpegBin = staticPath;
        ffmpegSource = 'bundled';
        ffmpegAvailable = true;
      } else {
        ffmpegSource = 'none';
        ffmpegAvailable = false;
      }
    } catch {
      ffmpegSource = 'none';
      ffmpegAvailable = false;
    }
  }

  // Resolve ffprobe similarly
  if (await testBinary('ffprobe')) {
    ffprobeBin = 'ffprobe';
  } else {
    try {
      const probeMod = await import('ffprobe-static');
      const probePath = probeMod.default && typeof probeMod.default.path === 'string' ? probeMod.default.path : '';
      if (probePath && (await testBinary(probePath))) {
        ffprobeBin = probePath;
      }
    } catch {
      // keep default 'ffprobe'; mux code handles ffprobe errors gracefully
    }
  }

  return ffmpegAvailable;
}

function isGeminiUsable(): boolean {
  if (!geminiApiKey) return false;
  return Date.now() > geminiQuotaCooldownUntil;
}

function markQuotaExhausted(reason: string): void {
  // Cooldown 2 minutes so users get blazing-fast automatic backup dubbing without waiting on 429 retries
  geminiQuotaCooldownUntil = Date.now() + 2 * 60 * 1000;
  lastFallbackReason = reason || 'Gemini API rate limit or quota reached';
}

function safeResolveTmp(fileName: string): string | null {
  const sanitized = path.basename(fileName);
  if (!/^[a-zA-Z0-9._-]+$/.test(sanitized)) return null;
  const resolved = path.resolve(TMP_DIR, sanitized);
  if (!resolved.startsWith(TMP_DIR + path.sep)) return null;
  return resolved;
}

// Cleanup temp files older than 30 minutes (preserving demo video)
function cleanupOldTempFiles(): void {
  try {
    const now = Date.now();
    for (const entry of fs.readdirSync(TMP_DIR)) {
      if (entry === 'demo_presenter.mp4') continue;
      const fullPath = safeResolveTmp(entry);
      if (!fullPath) continue;
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > 30 * 60 * 1000) {
        fs.rmSync(fullPath, { force: true });
      }
    }
  } catch {
    // ignore cleanup error
  }
}
setInterval(cleanupOldTempFiles, 10 * 60 * 1000);

// --- Backup Translation Engines (No Gemini quota required) ---
async function translateWithGoogleGtx(text: string, sourceLang: string, targetLang: string): Promise<string> {
  const sl = sourceLang === 'auto' ? 'auto' : (getLanguageByCode(sourceLang)?.translateCode || sourceLang);
  const tl = getLanguageByCode(targetLang)?.translateCode || targetLang;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Backup GTX HTTP ${res.status}`);
  const data = (await res.json()) as unknown[];
  const sentences = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
  const translated = sentences
    .map((part) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
    .join('')
    .trim();
  if (!translated) throw new Error('Empty backup translation');
  return translated;
}

async function translateWithMyMemory(text: string, sourceLang: string, targetLang: string): Promise<string> {
  const sl = sourceLang === 'auto' ? 'en' : (getLanguageByCode(sourceLang)?.code || sourceLang);
  const tl = getLanguageByCode(targetLang)?.code || targetLang;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`${sl}|${tl}`)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = (await res.json()) as { responseData?: { translatedText?: string } };
  const translated = data?.responseData?.translatedText?.trim();
  if (!translated) throw new Error('Empty MyMemory translation');
  return translated;
}

async function translateSingleBackup(text: string, sourceLang: string, targetLang: string): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) return '';
  try {
    return await translateWithGoogleGtx(trimmed, sourceLang, targetLang);
  } catch {
    try {
      return await translateWithMyMemory(trimmed, sourceLang, targetLang);
    } catch {
      return trimmed;
    }
  }
}

// --- Backup TTS Engine (Unlimited free fallback, no Gemini quota needed) ---
async function synthesizeWithBackupTts(text: string, targetLang: string): Promise<Buffer> {
  const lang = getLanguageByCode(targetLang)?.ttsCode || targetLang || 'en';
  const chunks = splitTextForTts(text, 170);
  if (chunks.length === 0) throw new Error('Empty text for TTS');

  const buffers = await Promise.all(
    chunks.map(async (chunk) => {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${encodeURIComponent(lang)}&client=tw-ob&ttsspeed=1`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://translate.google.com/',
        },
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) throw new Error(`Backup TTS HTTP ${res.status}`);
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    })
  );

  return Buffer.concat(buffers);
}

// --- Demo Video Builder (creates a crisp 12s real MP4 using the generated studio frame + spoken English audio) ---
function findDemoImagePath(): string | null {
  const candidates = [
    path.resolve(__dirname, 'src/assets/images'),
    path.resolve(__dirname, '../src/assets/images'),
    path.resolve(process.cwd(), 'dist/src/assets/images'),
    path.resolve(process.cwd(), 'src/assets/images'),
  ];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => f.startsWith('demo_presenter_studio') && /\.(jpg|jpeg|png)$/i.test(f));
    if (files.length > 0) return path.resolve(dir, files[0]);
  }
  return null;
}

let demoBuildPromise: Promise<string | null> | null = null;

async function isValidMp4(filePath: string): Promise<boolean> {
  try {
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size < 20000) return false;
    const { stderr } = await execFileAsync(
      ffprobeBin,
      ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', filePath],
      { timeout: 5000 }
    );
    return !stderr || !stderr.toLowerCase().includes('invalid nal');
  } catch {
    return false;
  }
}

async function buildDemoVideoAtomic(): Promise<string | null> {
  if (!ffmpegAvailable) return null;

  const imgPath = findDemoImagePath();
  if (!imgPath) return null;

  const tempAudioPaths: string[] = [];
  const tempWorkId = crypto.randomBytes(6).toString('hex');
  const tempOutPath = safeResolveTmp(`demo_build_${tempWorkId}.mp4`);
  if (!tempOutPath) return null;

  try {
    // Try generating spoken English audio via backup TTS (doesn't consume Gemini quota)
    const clipEntries: Array<{ file: string; startMs: number }> = [];
    for (let i = 0; i < DEMO_SCRIPT.length; i++) {
      try {
        const mp3 = await synthesizeWithBackupTts(DEMO_SCRIPT[i].text, 'en');
        const clipPath = safeResolveTmp(`demo_clip_${tempWorkId}_${i}.mp3`);
        if (clipPath) {
          fs.writeFileSync(clipPath, mp3);
          tempAudioPaths.push(clipPath);
          clipEntries.push({ file: clipPath, startMs: Math.round(DEMO_SCRIPT[i].start * 1000) });
        }
      } catch {
        // Fallback below if offline
      }
    }

    const args: string[] = [
      '-y',
      '-loop', '1',
      '-i', imgPath,
    ];

    if (clipEntries.length > 0) {
      for (const c of clipEntries) {
        args.push('-i', c.file);
      }
      const delayFilters = clipEntries.map((c, idx) => `[${idx + 1}:a]adelay=${c.startMs}|${c.startMs},volume=1.0[a${idx}]`);
      const mixInputs = clipEntries.map((_, idx) => `[a${idx}]`).join('');
      const filterComplex = `${delayFilters.join(';')};${mixInputs}amix=inputs=${clipEntries.length}:duration=longest:normalize=0,apad=whole_dur=12[aout]`;

      args.push(
        '-filter_complex', filterComplex,
        '-map', '0:v',
        '-map', '[aout]',
        '-vf', 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,format=yuv420p',
        '-t', '12',
        '-r', '24',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-profile:v', 'baseline',
        '-level', '3.1',
        '-crf', '26',
        '-c:a', 'aac',
        '-ar', '44100',
        '-ac', '2',
        '-b:a', '128k',
        '-movflags', '+faststart',
        tempOutPath
      );
    } else {
      args.push(
        '-f', 'lavfi',
        '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-vf', 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,format=yuv420p',
        '-t', '12',
        '-r', '24',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-profile:v', 'baseline',
        '-level', '3.1',
        '-crf', '26',
        '-c:a', 'aac',
        '-ar', '44100',
        '-ac', '2',
        '-shortest',
        '-movflags', '+faststart',
        tempOutPath
      );
    }

    await execFileAsync(ffmpegBin, args, { timeout: 25000 });
    fs.renameSync(tempOutPath, DEMO_VIDEO_PATH);
    return DEMO_VIDEO_PATH;
  } catch (err) {
    console.error('Failed to build demo video:', err);
    fs.rmSync(tempOutPath, { force: true });
    return null;
  } finally {
    for (const p of tempAudioPaths) {
      fs.rmSync(p, { force: true });
    }
  }
}

async function ensureDemoVideo(): Promise<string | null> {
  if (demoBuildPromise) {
    return demoBuildPromise;
  }
  if (await isValidMp4(DEMO_VIDEO_PATH)) {
    return DEMO_VIDEO_PATH;
  }
  fs.rmSync(DEMO_VIDEO_PATH, { force: true });
  demoBuildPromise = buildDemoVideoAtomic().finally(() => {
    demoBuildPromise = null;
  });
  return demoBuildPromise;
}

// Helper to verify IP isn't private/loopback/link-local for SSRF safety
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  return false;
}

const app = express();
app.set('trust proxy', 1);

const ALLOWED_APK_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://localhost:5173',
  'capacitor://localhost',
  'ionic://localhost',
  'https://dubsnap-1.ai.studio',
  ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/+$/, '')] : []),
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (ALLOWED_APK_ORIGINS.has(origin) || origin.endsWith('.run.app') || origin.endsWith('.ai.studio'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, Authorization');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Range, Content-Length, Accept-Ranges, Content-Disposition'
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '25mb' }));

// Return clean JSON errors for malformed JSON payloads instead of HTML pages
app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    res.status(err.status || 400).json({ error: err.type === 'entity.too.large' ? 'Request payload is too large.' : 'Invalid JSON request body.' });
    return;
  }
  next(err);
});

// --- Routes ---

app.get('/api/status', (_req, res) => {
  res.json({
    geminiConfigured: Boolean(geminiApiKey),
    geminiQuotaExhausted: Date.now() <= geminiQuotaCooldownUntil,
    ffmpegAvailable,
    lastFallbackReason: Date.now() <= geminiQuotaCooldownUntil ? lastFallbackReason : undefined,
  });
});

app.get('/api/sample-video', async (_req, res) => {
  const filePath = await ensureDemoVideo();
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(503).json({ error: 'Sample video is unavailable right now.' });
    return;
  }
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(filePath, (err) => {
    if (err && !res.headersSent) {
      res.status(500).json({ error: 'Could not stream sample video.' });
    }
  });
});

// Safe SSRF-checked video URL proxy (for direct public MP4/WebM links)
app.get('/api/video/proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const check = isSafeVideoUrl(rawUrl);
  if (!check.valid) {
    res.status(400).json({ error: check.reason || 'Invalid video URL' });
    return;
  }

  try {
    const parsed = new URL(rawUrl);
    const addresses = await dns.lookup(parsed.hostname, { all: true });
    if (addresses.some((a) => isPrivateIp(a.address))) {
      res.status(403).json({ error: 'Access to private or local hosts is blocked.' });
      return;
    }

    const upstream = await fetch(parsed.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      res.status(400).json({ error: 'Redirects are not followed. Paste a direct video file URL.' });
      return;
    }
    if (!upstream.ok) {
      res.status(502).json({ error: `Remote video returned HTTP ${upstream.status}` });
      return;
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.startsWith('video/') && !contentType.includes('octet-stream')) {
      res.status(400).json({ error: 'URL does not point directly to a playable video file (.mp4 / .webm).' });
      return;
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > 100 * 1024 * 1024) {
      res.status(413).json({ error: 'Remote video exceeds 100 MB limit.' });
      return;
    }

    res.setHeader('Content-Type', contentType.startsWith('video/') ? contentType : 'video/mp4');
    if (upstream.body) {
      const reader = upstream.body.getReader();
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 100 * 1024 * 1024) {
          reader.cancel().catch(() => {});
          res.destroy();
          return;
        }
        res.write(Buffer.from(value));
      }
      res.end();
    } else {
      res.end();
    }
  } catch (err) {
    res.status(502).json({ error: (err as Error).message || 'Could not load video URL.' });
  }
});

// Stream raw video binary directly to disk (ultra-fast, no base64 overhead)
app.post('/api/video/upload', (req, res) => {
  const rawExt = String(req.query.ext || 'mp4').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const ext = ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogg'].includes(rawExt) ? rawExt : 'mp4';
  const videoId = `src_${crypto.randomBytes(10).toString('hex')}.${ext}`;
  const targetPath = safeResolveTmp(videoId);
  if (!targetPath) {
    res.status(400).json({ error: 'Invalid upload path' });
    return;
  }

  const maxBytes = 150 * 1024 * 1024;
  let bytesWritten = 0;
  const ws = fs.createWriteStream(targetPath);

  req.on('data', (chunk: Buffer) => {
    bytesWritten += chunk.length;
    if (bytesWritten > maxBytes) {
      ws.destroy();
      fs.rmSync(targetPath, { force: true });
      if (!res.headersSent) {
        res.status(413).json({ error: 'Video file exceeds 150 MB limit.' });
      }
      req.destroy();
    }
  });

  req.pipe(ws);
  ws.on('finish', () => {
    if (res.headersSent) return;
    if (bytesWritten <= 0) {
      fs.rmSync(targetPath, { force: true });
      res.status(400).json({ error: 'Uploaded video was empty (0 bytes).' });
      return;
    }
    res.json({ videoId, bytes: bytesWritten });
  });
  ws.on('error', () => {
    fs.rmSync(targetPath, { force: true });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to save uploaded video.' });
    }
  });
});

// Chunked video upload (4 MB chunks) so large MB files never hit single-request proxy limits
app.post('/api/video/upload/init', (req, res) => {
  const rawExt = String(req.body?.ext || 'mp4').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const ext = ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogg'].includes(rawExt) ? rawExt : 'mp4';
  const totalBytes = Number(req.body?.totalBytes || 0);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    res.status(400).json({ error: 'Invalid total file size.' });
    return;
  }
  if (totalBytes > 150 * 1024 * 1024) {
    res.status(413).json({ error: 'Video file exceeds 150 MB limit.' });
    return;
  }
  const videoId = `src_${crypto.randomBytes(10).toString('hex')}.${ext}`;
  const targetPath = safeResolveTmp(videoId);
  if (!targetPath) {
    res.status(400).json({ error: 'Invalid upload path.' });
    return;
  }
  fs.writeFileSync(targetPath, Buffer.alloc(0));
  res.json({ videoId });
});

app.post('/api/video/upload/chunk', (req, res) => {
  const videoId = String(req.query.videoId || '');
  if (!/^src_[a-f0-9]+\.(mp4|webm|mov|mkv|m4v|ogg)$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid upload session ID.' });
    return;
  }
  const targetPath = safeResolveTmp(videoId);
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Upload session not found.' });
    return;
  }
  const maxBytes = 150 * 1024 * 1024;
  const currentSize = fs.statSync(targetPath).size;
  let chunkBytes = 0;
  const ws = fs.createWriteStream(targetPath, { flags: 'a' });

  req.on('data', (chunk: Buffer) => {
    chunkBytes += chunk.length;
    if (currentSize + chunkBytes > maxBytes) {
      ws.destroy();
      fs.rmSync(targetPath, { force: true });
      if (!res.headersSent) {
        res.status(413).json({ error: 'Video file exceeds 150 MB limit.' });
      }
      req.destroy();
    }
  });

  req.pipe(ws);
  ws.on('finish', () => {
    if (!res.headersSent) {
      res.json({ received: chunkBytes, totalWritten: currentSize + chunkBytes });
    }
  });
  ws.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to append video chunk.' });
    }
  });
});

app.post('/api/video/upload/complete', (req, res) => {
  const videoId = String(req.body?.videoId || '');
  const expectedBytes = Number(req.body?.expectedBytes || 0);
  if (!/^src_[a-f0-9]+\.(mp4|webm|mov|mkv|m4v|ogg)$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid upload session ID.' });
    return;
  }
  const targetPath = safeResolveTmp(videoId);
  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Uploaded video not found.' });
    return;
  }
  const actualBytes = fs.statSync(targetPath).size;
  if (actualBytes <= 0 || (expectedBytes > 0 && actualBytes < expectedBytes * 0.99)) {
    fs.rmSync(targetPath, { force: true });
    res.status(400).json({ error: 'Upload was incomplete. Please try uploading again.' });
    return;
  }
  res.json({ videoId, bytes: actualBytes });
});

// 1. Transcribe audio via Gemini 3.5 Transcribe (with clean quota failover signal)
app.post('/api/dub/transcribe', async (req, res) => {
  const {
    audioBase64: rawAudioBase64,
    videoId,
    mimeType = 'audio/wav',
    sourceLang = 'auto',
    engineMode = 'auto',
  } = req.body ?? {};

  let audioBase64 = typeof rawAudioBase64 === 'string' ? rawAudioBase64 : '';

  if (!audioBase64 && typeof videoId === 'string' && videoId) {
    const srcPath = safeResolveTmp(videoId);
    if (!srcPath || !fs.existsSync(srcPath)) {
      res.status(404).json({ error: 'Uploaded video not found for transcription.' });
      return;
    }
    if (!ffmpegAvailable) {
      await resolveMediaBinaries();
    }
    if (ffmpegAvailable) {
      const tmpWav = safeResolveTmp(`trans_${crypto.randomBytes(6).toString('hex')}.wav`);
      if (tmpWav) {
        try {
          await execFileAsync(
            ffmpegBin,
            ['-y', '-i', srcPath, '-t', '300', '-vn', '-ac', '1', '-ar', '8000', '-f', 'wav', tmpWav],
            { timeout: 25000 }
          );
          if (fs.existsSync(tmpWav) && fs.statSync(tmpWav).size > 64) {
            audioBase64 = fs.readFileSync(tmpWav).toString('base64');
          }
        } catch {
          audioBase64 = '';
        } finally {
          fs.rmSync(tmpWav, { force: true });
        }
      }
    }
  }

  if (!audioBase64) {
    res.status(400).json({ error: 'Audio data is required for transcription.' });
    return;
  }

  if (engineMode === 'backup') {
    res.json({
      text: '',
      engine: 'backup-manual',
      quotaExhausted: false,
      message: 'Backup mode active: edit or paste script lines below, or use browser voice input.',
    });
    return;
  }

  if (!isGeminiUsable()) {
    res.json({
      text: '',
      engine: 'backup-manual',
      quotaExhausted: true,
      fallbackReason: lastFallbackReason || 'Gemini API key unavailable or limit reached',
      message: 'Gemini limit active — switched to Backup Engine. Review or edit script lines to dub instantly.',
    });
    return;
  }

  try {
    const langHint = sourceLang && sourceLang !== 'auto'
      ? `The spoken language is ${getLanguageByCode(sourceLang)?.label || sourceLang}.`
      : 'Detect the spoken language automatically.';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: `${langHint} Transcribe accurately with proper punctuation and natural sentences. Return only the transcript text.`,
        },
      ],
      store: false,
    });

    const text = (interaction.output_text || '').trim();
    res.json({ text, engine: 'gemini', quotaExhausted: false });
  } catch (err) {
    if (isQuotaError(err)) {
      markQuotaExhausted('Gemini transcription quota reached — switched automatically to Backup Engine.');
      res.json({
        text: '',
        engine: 'backup-manual',
        quotaExhausted: true,
        fallbackReason: lastFallbackReason,
        message: lastFallbackReason,
      });
      return;
    }
    res.status(502).json({
      error: (err as Error).message || 'Transcription failed.',
      quotaExhausted: false,
    });
  }
});

// 2. Translate segments (Gemini Helium fast -> automatic free backup failover)
app.post('/api/dub/translate', async (req, res) => {
  const { segments, sourceLang = 'auto', targetLang = 'hi', engineMode = 'auto' } = req.body ?? {};

  if (!Array.isArray(segments) || segments.length === 0) {
    res.status(400).json({ error: 'At least one transcript segment is required.' });
    return;
  }

  const targetMeta = getLanguageByCode(targetLang);
  const targetName = targetMeta ? `${targetMeta.label} (${targetMeta.nativeLabel})` : targetLang;
  const sourceName = sourceLang === 'auto' ? 'the original language' : (getLanguageByCode(sourceLang)?.label || sourceLang);

  // Fast Backup Translation function
  const runBackupTranslation = async (fallbackReason?: string) => {
    const translated = await Promise.all(
      segments.map(async (seg: { id: string; originalText: string }) => {
        const text = await translateSingleBackup(String(seg.originalText || ''), sourceLang, targetLang);
        return { id: seg.id, translatedText: text };
      })
    );
    res.json({
      translations: translated,
      engine: 'backup-free',
      quotaExhausted: Boolean(fallbackReason),
      fallbackReason,
    });
  };

  if (engineMode === 'backup' || (engineMode === 'auto' && !isGeminiUsable())) {
    const reason = engineMode === 'backup'
      ? undefined
      : (lastFallbackReason || 'Gemini API unavailable or quota reached');
    await runBackupTranslation(reason);
    return;
  }

  try {
    const payload = segments.map((s: { id: string; originalText: string; start: number; end: number }) => ({
      id: s.id,
      durationSec: Number(Math.max(0.5, (s.end || 2) - (s.start || 0)).toFixed(1)),
      text: String(s.originalText || ''),
    }));

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are a fast, natural video dubbing translator. Translate each line from ${sourceName} into conversational, spoken ${targetName}. Keep phrasing concise so it fits naturally within durationSec for voice dubbing. Never add notes or explanations.`,
      input: JSON.stringify(payload),
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            translations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  translatedText: { type: 'string' },
                },
                required: ['id', 'translatedText'],
              },
            },
          },
          required: ['translations'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"translations":[]}') as {
      translations: Array<{ id: string; translatedText: string }>;
    };

    if (!parsed.translations || parsed.translations.length === 0) {
      throw new Error('Empty translation response from Gemini.');
    }

    res.json({
      translations: parsed.translations,
      engine: 'gemini',
      quotaExhausted: false,
    });
  } catch (err) {
    if (isQuotaError(err)) {
      markQuotaExhausted('Gemini translation limit hit — completed automatically using Backup Engine.');
      if (engineMode === 'gemini') {
        res.status(429).json({
          error: 'Gemini API quota exhausted. Switch to Auto or Backup Engine to keep dubbing with zero limit.',
          quotaExhausted: true,
        });
        return;
      }
      await runBackupTranslation(lastFallbackReason);
      return;
    }

    if (engineMode === 'auto') {
      await runBackupTranslation('Primary translator unavailable — completed with Backup Engine.');
      return;
    }
    res.status(502).json({ error: (err as Error).message || 'Translation failed.' });
  }
});

// 3. Synthesize dubbed voice (Gemini 3.8 Flash Lite TTS -> automatic unlimited Backup TTS failover)
app.post('/api/dub/tts', async (req, res) => {
  const { text, targetLang = 'hi', voice = 'Kore', engineMode = 'auto' } = req.body ?? {};
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    res.status(400).json({ error: 'Text is required for speech synthesis.' });
    return;
  }

  const runBackupTts = async (fallbackReason?: string) => {
    try {
      const mp3Buf = await synthesizeWithBackupTts(cleanText, targetLang);
      res.json({
        audioBase64: mp3Buf.toString('base64'),
        mimeType: 'audio/mpeg',
        engine: 'backup-tts',
        quotaExhausted: Boolean(fallbackReason),
        fallbackReason,
      });
    } catch (backupErr) {
      res.json({
        audioBase64: '',
        mimeType: '',
        engine: 'browser-tts',
        quotaExhausted: Boolean(fallbackReason),
        fallbackReason: (backupErr as Error).message || fallbackReason,
      });
    }
  };

  if (engineMode === 'backup' || (engineMode === 'auto' && !isGeminiUsable())) {
    const reason = engineMode === 'backup'
      ? undefined
      : (lastFallbackReason || 'Gemini API unavailable or quota reached');
    await runBackupTts(reason);
    return;
  }

  try {
    const langMeta = getLanguageByCode(targetLang);
    const bcp47 = langMeta?.bcp47 || 'en-US';
    const validVoice = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(voice) ? voice : 'Kore';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Natural, clear, expressive video dubbing voiceover',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: bcp47,
            voice: validVoice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new Error('Gemini returned empty audio output.');
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      engine: 'gemini',
      quotaExhausted: false,
    });
  } catch (err) {
    if (isQuotaError(err)) {
      markQuotaExhausted('Gemini voice limit hit — dubbed automatically using Backup Voice Engine.');
      if (engineMode === 'gemini') {
        res.status(429).json({
          error: 'Gemini TTS quota exhausted. Switch to Auto or Backup Engine to keep dubbing.',
          quotaExhausted: true,
        });
        return;
      }
      await runBackupTts(lastFallbackReason);
      return;
    }

    if (engineMode === 'auto') {
      await runBackupTts('Primary voice engine unavailable — used Backup Voice Engine.');
      return;
    }
    res.status(502).json({ error: (err as Error).message || 'Speech synthesis failed.' });
  }
});

// Helper to ensure raw PCM audio or unlabeled buffers get valid container headers for FFmpeg
function writeAudioClipForFfmpeg(jobId: string, idx: number, base64: string, mimeType: string): string | null {
  const buf = Buffer.from(base64, 'base64');
  if (buf.length < 32) return null;
  const mime = String(mimeType || '').toLowerCase();

  // Raw PCM (audio/L16 or audio/pcm) from TTS needs a proper WAV header
  if (mime.includes('l16') || mime.includes('pcm')) {
    const rateMatch = /rate=(\d+)/.exec(mime);
    const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]))) : 24000;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + buf.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(buf.length, 40);
    const clipPath = safeResolveTmp(`${jobId}_seg_${idx}.wav`);
    if (!clipPath) return null;
    fs.writeFileSync(clipPath, Buffer.concat([header, buf]));
    return clipPath;
  }

  let ext = 'mp3';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' || mime.includes('wav')) ext = 'wav';
  else if (buf.subarray(0, 4).toString('ascii') === 'OggS' || mime.includes('ogg')) ext = 'ogg';
  else if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) ext = 'm4a';

  const clipPath = safeResolveTmp(`${jobId}_seg_${idx}.${ext}`);
  if (!clipPath) return null;
  fs.writeFileSync(clipPath, buf);
  return clipPath;
}

// 4. Ultra-fast FFmpeg MP4 Muxer (stream-copies original video for near-instant download!)
app.post('/api/video/mux', async (req, res) => {
  if (!ffmpegAvailable) {
    await resolveMediaBinaries();
  }
  if (!ffmpegAvailable) {
    res.status(503).json({ error: 'Video encoder is temporarily unavailable. Please try again in a moment.' });
    return;
  }

  const {
    videoId,
    isDemo = false,
    fileName = 'video',
    targetLang = 'hi',
    originalVolume = 0.08,
    segments = [],
  } = req.body ?? {};

  let sourceVideoPath: string | null = null;
  if (isDemo) {
    sourceVideoPath = await ensureDemoVideo();
  } else if (typeof videoId === 'string' && videoId) {
    sourceVideoPath = safeResolveTmp(videoId);
  }

  if (!sourceVideoPath || !fs.existsSync(sourceVideoPath)) {
    res.status(404).json({ error: 'Source video not found. Please re-upload or reload demo.' });
    return;
  }

  const validSegments = Array.isArray(segments)
    ? segments.filter((s) => s && typeof s.audioBase64 === 'string' && s.audioBase64.length > 50)
    : [];

  if (validSegments.length === 0) {
    res.status(400).json({ error: 'No dubbed audio clips available to merge.' });
    return;
  }

  const jobId = `dub_${crypto.randomBytes(8).toString('hex')}`;
  const outName = `${jobId}.mp4`;
  const tmpOutName = `${jobId}_tmp.mp4`;
  const outPath = safeResolveTmp(outName);
  const tmpOutPath = safeResolveTmp(tmpOutName);
  if (!outPath || !tmpOutPath) {
    res.status(500).json({ error: 'Failed to allocate export path.' });
    return;
  }

  const tempAudioFiles: string[] = [];
  const startWall = Date.now();

  try {
    // Write dubbed audio clips to temp files and inspect duration via ffprobe
    const clipMeta: Array<{ file: string; startMs: number; tempo: number }> = [];
    for (let i = 0; i < validSegments.length; i++) {
      const seg = validSegments[i];
      const clipPath = writeAudioClipForFfmpeg(jobId, i, String(seg.audioBase64), String(seg.mimeType || ''));
      if (!clipPath) continue;
      tempAudioFiles.push(clipPath);

      let tempo = 1;
      try {
        const { stdout } = await execFileAsync(
          ffprobeBin,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', clipPath],
          { timeout: 5000 }
        );
        const clipDur = parseFloat(stdout.trim());
        const slotDur = Math.max(0.8, Number(seg.end || 0) - Number(seg.start || 0));
        if (Number.isFinite(clipDur) && clipDur > 0) {
          tempo = calculateFitRate(clipDur, slotDur);
        }
      } catch {
        tempo = 1;
      }

      clipMeta.push({
        file: clipPath,
        startMs: Math.max(0, Math.round(Number(seg.start || 0) * 1000)),
        tempo,
      });
    }

    // Check if source video has an audio stream and measure exact duration (needed so FFmpeg 7.x bounded apad finishes instantly)
    let sourceHasAudio = false;
    let sourceDurationSec = 0;
    try {
      const [aOut, dOut] = await Promise.all([
        execFileAsync(
          ffprobeBin,
          ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', sourceVideoPath],
          { timeout: 5000 }
        ).catch(() => ({ stdout: '' })),
        execFileAsync(
          ffprobeBin,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', sourceVideoPath],
          { timeout: 5000 }
        ).catch(() => ({ stdout: '' })),
      ]);
      sourceHasAudio = aOut.stdout.trim().includes('audio');
      const parsedDur = parseFloat(dOut.stdout.trim());
      if (Number.isFinite(parsedDur) && parsedDur > 0.2) {
        sourceDurationSec = parsedDur;
      }
    } catch {
      sourceHasAudio = false;
      sourceDurationSec = 0;
    }

    const clampedBgVol = Math.max(0, Math.min(0.6, Number(originalVolume) || 0));
    const args: string[] = ['-y', '-i', sourceVideoPath];
    for (const c of clipMeta) {
      args.push('-i', c.file);
    }

    const filters: string[] = [];
    const mixLabels: string[] = [];

    if (clipMeta.length === 0) {
      throw new Error('Could not decode any dubbed audio clips for export.');
    }

    if (sourceHasAudio && clampedBgVol > 0.01) {
      filters.push(`[0:a]aresample=44100,aformat=channel_layouts=stereo,volume=${clampedBgVol.toFixed(2)}[bg]`);
      mixLabels.push('[bg]');
    }

    clipMeta.forEach((c, idx) => {
      const tempoFilter = c.tempo > 1.03 ? `atempo=${c.tempo.toFixed(2)},` : '';
      filters.push(`[${idx + 1}:a]${tempoFilter}aresample=44100,aformat=channel_layouts=stereo,adelay=${c.startMs}|${c.startMs},volume=1.15[d${idx}]`);
      mixLabels.push(`[d${idx}]`);
    });

    const maxSegEnd = validSegments.reduce((m, s) => Math.max(m, Number(s.end) || 0), 0);
    const targetDur = sourceDurationSec > 0 ? sourceDurationSec : Math.max(1, maxSegEnd + 0.5);
    const padFilter = sourceDurationSec > 0 ? `apad=whole_dur=${targetDur.toFixed(3)}` : 'apad=pad_dur=0.5';
    filters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,${padFilter}[aout]`);

    args.push(
      '-filter_complex', filters.join(';'),
      '-map', '0:v:0',
      '-map', '[aout]',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-ar', '44100',
      '-ac', '2',
      '-b:a', '128k',
      ...(sourceDurationSec > 0 ? ['-t', targetDur.toFixed(3)] : ['-shortest']),
      '-movflags', '+faststart',
      tmpOutPath
    );

    try {
      await execFileAsync(ffmpegBin, args, { timeout: 60000 });
    } catch {
      // Fallback for WebM/VP9/MOV containers that cannot stream-copy into MP4 container
      const reencodeArgs = args.map((a) => (a === 'copy' ? 'libx264' : a));
      const cIdx = reencodeArgs.indexOf('libx264');
      if (cIdx !== -1) {
        reencodeArgs.splice(cIdx + 1, 0, '-preset', 'ultrafast', '-profile:v', 'baseline', '-level', '3.1', '-crf', '26', '-pix_fmt', 'yuv420p');
      }
      await execFileAsync(ffmpegBin, reencodeArgs, { timeout: 90000 });
    }

    const sizeBytes = fs.existsSync(tmpOutPath) ? fs.statSync(tmpOutPath).size : 0;
    if (sizeBytes < 1024) {
      fs.rmSync(tmpOutPath, { force: true });
      throw new Error('Exported MP4 file was empty. Please try again.');
    }
    fs.renameSync(tmpOutPath, outPath);

    const downloadName = buildOutputFileName(String(fileName), String(targetLang), 'mp4');
    res.json({
      jobId,
      downloadUrl: `/api/video/download/${jobId}?name=${encodeURIComponent(downloadName)}`,
      fileName: downloadName,
      muxMs: Date.now() - startWall,
      sizeBytes,
    });
  } catch (err) {
    console.error('FFmpeg mux error:', err);
    fs.rmSync(tmpOutPath, { force: true });
    res.status(500).json({ error: (err as Error).message || 'Fast video muxing failed.' });
  } finally {
    for (const f of tempAudioFiles) {
      fs.rmSync(f, { force: true });
    }
  }
});

// 4b. Combined dubbed WAV soundtrack export (for native APK parity with browser WAV export)
app.post('/api/audio/export-wav', async (req, res) => {
  if (!ffmpegAvailable) {
    await resolveMediaBinaries();
  }
  if (!ffmpegAvailable) {
    res.status(503).json({ error: 'Audio encoder is temporarily unavailable.' });
    return;
  }

  const { durationSec = 12, segments = [] } = req.body ?? {};
  const validSegments = Array.isArray(segments)
    ? segments.filter((s) => s && typeof s.audioBase64 === 'string' && s.audioBase64.length > 50)
    : [];

  if (validSegments.length === 0) {
    res.status(400).json({ error: 'No dubbed audio clips available for WAV export.' });
    return;
  }

  const jobId = `wav_${crypto.randomBytes(8).toString('hex')}`;
  const outPath = safeResolveTmp(`${jobId}.wav`);
  if (!outPath) {
    res.status(500).json({ error: 'Failed to allocate WAV export path.' });
    return;
  }

  const tempAudioFiles: string[] = [];
  try {
    const clipMeta: Array<{ file: string; startMs: number; tempo: number }> = [];
    for (let i = 0; i < validSegments.length; i++) {
      const seg = validSegments[i];
      const clipPath = writeAudioClipForFfmpeg(jobId, i, String(seg.audioBase64), String(seg.mimeType || ''));
      if (!clipPath) continue;
      tempAudioFiles.push(clipPath);

      let tempo = 1;
      try {
        const { stdout } = await execFileAsync(
          ffprobeBin,
          ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', clipPath],
          { timeout: 5000 }
        );
        const clipDur = parseFloat(stdout.trim());
        const slotDur = Math.max(0.8, Number(seg.end || 0) - Number(seg.start || 0));
        if (Number.isFinite(clipDur) && clipDur > 0) {
          tempo = calculateFitRate(clipDur, slotDur);
        }
      } catch {
        tempo = 1;
      }

      clipMeta.push({
        file: clipPath,
        startMs: Math.max(0, Math.round(Number(seg.start || 0) * 1000)),
        tempo,
      });
    }

    if (clipMeta.length === 0) {
      throw new Error('Could not decode any dubbed audio clips.');
    }

    const args: string[] = ['-y'];
    for (const c of clipMeta) args.push('-i', c.file);

    const filters: string[] = [];
    const mixLabels: string[] = [];
    clipMeta.forEach((c, idx) => {
      const tempoFilter = c.tempo > 1.03 ? `atempo=${c.tempo.toFixed(2)},` : '';
      filters.push(`[${idx}:a]${tempoFilter}aresample=24000,aformat=channel_layouts=mono,adelay=${c.startMs}|${c.startMs}[w${idx}]`);
      mixLabels.push(`[w${idx}]`);
    });

    const maxSegEnd = validSegments.reduce((m, s) => Math.max(m, Number(s.end) || 0), 0);
    const targetDur = Math.max(2, Number(durationSec) || 0, maxSegEnd + 0.5);
    filters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,apad=whole_dur=${targetDur.toFixed(3)}[aout]`);

    args.push('-filter_complex', filters.join(';'), '-map', '[aout]', '-t', targetDur.toFixed(3), '-c:a', 'pcm_s16le', '-ar', '24000', '-ac', '1', outPath);
    await execFileAsync(ffmpegBin, args, { timeout: 30000 });

    const wavBytes = fs.readFileSync(outPath);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wavBytes.length));
    res.send(wavBytes);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message || 'WAV export failed.' });
  } finally {
    fs.rmSync(outPath, { force: true });
    for (const f of tempAudioFiles) {
      fs.rmSync(f, { force: true });
    }
  }
});

// Check exact server-side size before starting chunked download
app.get('/api/video/info/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!/^dub_[a-f0-9]+$/.test(jobId)) {
    res.status(400).json({ error: 'Invalid download ID.' });
    return;
  }
  const filePath = safeResolveTmp(`${jobId}.mp4`);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ exists: false, sizeBytes: 0 });
    return;
  }
  const sizeBytes = fs.statSync(filePath).size;
  res.json({ exists: sizeBytes > 0, sizeBytes });
});

app.get('/api/video/download/:jobId', (req, res) => {
  const jobId = String(req.params.jobId || '');
  if (!/^dub_[a-f0-9]+$/.test(jobId)) {
    res.status(400).json({ error: 'Invalid download ID.' });
    return;
  }
  const filePath = safeResolveTmp(`${jobId}.mp4`);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Export expired or not found.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  if (totalSize <= 0) {
    res.status(404).json({ error: 'Exported video file is empty.' });
    return;
  }

  const rawName = String(req.query.name || 'dubbed_video.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeName = rawName.endsWith('.mp4') ? rawName : `${rawName}.mp4`;

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Disposition');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    const chunkLen = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkLen));
    const rangeStream = fs.createReadStream(filePath, { start, end });
    rangeStream.on('error', () => {
      if (!res.headersSent) res.status(500).json({ error: 'Failed to read video chunk.' });
      else res.end();
    });
    rangeStream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(totalSize));
  const fullStream = fs.createReadStream(filePath);
  fullStream.on('error', () => {
    if (!res.headersSent) res.status(500).json({ error: 'Failed to read video file.' });
    else res.end();
  });
  fullStream.pipe(res);
});

async function startServer() {
  ffmpegAvailable = await resolveMediaBinaries();
  // Warm up demo MP4 in background so clicking "Try Demo Video" is instantaneous
  if (ffmpegAvailable) {
    ensureDemoVideo().catch(() => {});
  }

  // Ensure unknown /api/* routes always return JSON 404 instead of SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built static files whenever running compiled dist/server.js OR NODE_ENV=production
  const isRunningCompiled = path.basename(__filename) === 'server.js';
  const useProdStatic = process.env.NODE_ENV === 'production' || isRunningCompiled;

  const httpServer = http.createServer(app);

  if (!useProdStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });

    // When HMR is disabled, prevent Vite's dev client from opening a WebSocket
    // that Cloud Run / preview proxies immediately close with an unhandled error.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed) {
          next();
          return;
        }
        const safeCode = transformed.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(safeCode);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const candidates = [
      path.resolve(__dirname),
      path.resolve(__dirname, '../dist'),
      path.resolve(process.cwd(), 'dist'),
    ];
    const staticDir = candidates.find((dir) => fs.existsSync(path.resolve(dir, 'index.html'))) || path.resolve(__dirname);
    app.use(express.static(staticDir));
    app.get('*', (req, res) => {
      // Do not mask missing static assets as HTML 200
      if (/\.(js|mjs|css|map|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf|mp4|webm|mp3|wav)$/i.test(req.path)) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.resolve(staticDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DubSnap server running on http://localhost:${PORT} (mode: ${useProdStatic ? 'production' : 'dev'}, ffmpeg: ${ffmpegAvailable} [${ffmpegSource}], gemini: ${Boolean(geminiApiKey)})`);
  });
}

startServer();

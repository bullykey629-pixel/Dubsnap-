import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutputFileName,
  calculateFitRate,
  computeChunkRanges,
  findActiveSegment,
  formatFileSize,
  formatSrtTime,
  formatTimecode,
  generateSrt,
  generateVtt,
  isQuotaError,
  isSafeVideoUrl,
  segmentTranscript,
  splitTextForTts,
} from './dubUtils';

test('formatTimecode formats MM:SS.t accurately', () => {
  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(4.26), '00:04.2');
  assert.equal(formatTimecode(65.9), '01:05.9');
  assert.equal(formatTimecode(-3), '00:00.0');
});

test('formatSrtTime formats HH:MM:SS,mmm accurately', () => {
  assert.equal(formatSrtTime(0), '00:00:00,000');
  assert.equal(formatSrtTime(3.456), '00:00:03,456');
  assert.equal(formatSrtTime(3661.2), '01:01:01,200');
});

test('generateSrt and generateVtt emit valid subtitle files', () => {
  const segs = [
    { start: 0.5, end: 2.5, originalText: 'Hello world.', translatedText: 'नमस्ते दुनिया।' },
    { start: 3.0, end: 5.0, originalText: 'Welcome back.', translatedText: 'वापस स्वागत है।' },
  ];
  const srt = generateSrt(segs, true);
  assert.match(srt, /^1\n00:00:00,500 --> 00:00:02,500\nनमस्ते दुनिया।/);
  assert.match(srt, /2\n00:00:03,000 --> 00:00:05,000\nवापस स्वागत है।/);

  const vtt = generateVtt(segs, false);
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.500 --> 00:00:02\.500\nHello world\./);
});

test('splitTextForTts breaks long text under maxLen on natural boundaries', () => {
  const short = 'This is short.';
  assert.deepEqual(splitTextForTts(short, 175), ['This is short.']);

  const long = 'Sentence one is quite clear. Sentence two adds important context for viewers. Sentence three explains the fast backup engine that keeps dubbing running without any interruption at all!';
  const chunks = splitTextForTts(long, 80);
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 80, `chunk too long: ${chunk.length}`);
  }
});

test('segmentTranscript maps sentences proportionally within duration', () => {
  const segs = segmentTranscript('Hello everyone. Welcome to this fast video dubbing demo.', 10);
  assert.equal(segs.length, 2);
  assert.ok(segs[0].start >= 0);
  assert.ok(segs[0].end > segs[0].start);
  assert.ok(segs[1].start >= segs[0].end);
  assert.ok(segs[1].end <= 10);
});

test('calculateFitRate clamps cleanly for natural speech timing', () => {
  assert.equal(calculateFitRate(3.0, 3.0), 1);
  assert.equal(calculateFitRate(2.0, 4.0), 1);
  assert.equal(calculateFitRate(3.6, 3.0), 1.2);
  assert.equal(calculateFitRate(10.0, 3.0), 1.38);
});

test('isSafeVideoUrl allows https/http public URLs and blocks unsafe schemes and private hosts', () => {
  assert.equal(isSafeVideoUrl('https://cdn.example.com/clip.mp4').valid, true);
  assert.equal(isSafeVideoUrl('javascript:alert(1)').valid, false);
  assert.equal(isSafeVideoUrl('data:text/html,hi').valid, false);
  assert.equal(isSafeVideoUrl('http://localhost:3000/a.mp4').valid, false);
  assert.equal(isSafeVideoUrl('http://127.0.0.1/a.mp4').valid, false);
  assert.equal(isSafeVideoUrl('http://169.254.169.254/latest/meta-data').valid, false);
  assert.equal(isSafeVideoUrl('http://192.168.1.5/video.mp4').valid, false);
  assert.equal(isSafeVideoUrl('http://10.0.0.2/video.mp4').valid, false);
  assert.equal(isSafeVideoUrl('http://172.16.0.4/video.mp4').valid, false);
});

test('buildOutputFileName sanitizes file names', () => {
  assert.equal(buildOutputFileName('My Cool Video!.mp4', 'hi', 'mp4'), 'My_Cool_Video_hi_dubbed.mp4');
  assert.equal(buildOutputFileName('../../../etc/passwd', 'es', '.srt'), 'passwd_es_dubbed.srt');
});

test('findActiveSegment matches current timestamp', () => {
  const segs = [
    { start: 0.2, end: 2.0, id: '1' },
    { start: 2.5, end: 5.0, id: '2' },
  ];
  assert.equal(findActiveSegment(segs, 1.0)?.id, '1');
  assert.equal(findActiveSegment(segs, 2.2), undefined);
  assert.equal(findActiveSegment(segs, 4.9)?.id, '2');
});

test('isQuotaError detects HTTP 429 and quota messages', () => {
  assert.equal(isQuotaError({ status: 429, message: 'Too Many Requests' }), true);
  assert.equal(isQuotaError(new Error('RESOURCE_EXHAUSTED: quota exceeded')), true);
  assert.equal(isQuotaError(new Error('Rate limit hit')), true);
  assert.equal(isQuotaError(new Error('Invalid audio format')), false);
});

test('formatFileSize formats KB, MB, and GB cleanly', () => {
  assert.equal(formatFileSize(0), '0 KB');
  assert.equal(formatFileSize(554 * 1024), '554 KB');
  assert.equal(formatFileSize(32310618), '30.8 MB');
  assert.equal(formatFileSize(120 * 1024 * 1024), '120 MB');
  assert.equal(formatFileSize(2 * 1024 * 1024 * 1024), '2.00 GB');
});

test('computeChunkRanges splits byte totals without gaps or overlaps', () => {
  assert.deepEqual(computeChunkRanges(0, 100), []);
  assert.deepEqual(computeChunkRanges(250, 100), [
    { start: 0, end: 99 },
    { start: 100, end: 199 },
    { start: 200, end: 249 },
  ]);
});

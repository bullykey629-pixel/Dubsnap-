import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRODUCTION_API_ORIGIN,
  apiUrl,
  normalizeApiBase,
  resolveApiBaseUrl,
} from './apiConfig';

test('normalizeApiBase strips trailing slashes and whitespace', () => {
  assert.equal(normalizeApiBase('  https://example.com///  '), 'https://example.com');
  assert.equal(normalizeApiBase(''), '');
});

test('resolveApiBaseUrl keeps relative paths on normal web origins', () => {
  const base = resolveApiBaseUrl({
    configuredBase: '',
    protocol: 'https:',
    hostname: 'dubsnap-1.ai.studio',
    isCapacitorNative: false,
  });
  assert.equal(base, '');
  assert.equal(
    apiUrl('/api/status', { protocol: 'https:', hostname: 'localhost', isCapacitorNative: false }),
    '/api/status'
  );
});

test('resolveApiBaseUrl falls back to production API origin inside native APK WebViews', () => {
  assert.equal(
    resolveApiBaseUrl({ protocol: 'capacitor:', isCapacitorNative: false }),
    DEFAULT_PRODUCTION_API_ORIGIN
  );
  assert.equal(
    resolveApiBaseUrl({ protocol: 'https:', isCapacitorNative: true }),
    DEFAULT_PRODUCTION_API_ORIGIN
  );
  assert.equal(
    apiUrl('/api/video/mux', { protocol: 'file:', isCapacitorNative: false }),
    `${DEFAULT_PRODUCTION_API_ORIGIN}/api/video/mux`
  );
});

test('resolveApiBaseUrl respects explicit VITE_API_BASE_URL override', () => {
  assert.equal(
    apiUrl('api/sample-video', { configuredBase: 'https://my-api.example.com/' }),
    'https://my-api.example.com/api/sample-video'
  );
});

test('apiUrl leaves absolute, blob, and data URLs untouched', () => {
  assert.equal(apiUrl('https://cdn.example.com/video.mp4'), 'https://cdn.example.com/video.mp4');
  assert.equal(apiUrl('blob:https://example.com/123'), 'blob:https://example.com/123');
  assert.equal(apiUrl('data:audio/wav;base64,AAAA'), 'data:audio/wav;base64,AAAA');
});

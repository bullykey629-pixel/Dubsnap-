import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PACKAGE_ID,
  buildAssetLinksJson,
  buildTwaManifestJson,
  buildWebManifestJson,
  isValidAndroidPackageId,
  normalizeSha256Fingerprint,
  parseSha256List,
} from './storeUtils';

test('isValidAndroidPackageId accepts standard reverse-DNS IDs and rejects invalid ones', () => {
  assert.equal(isValidAndroidPackageId('app.dubsnap.studio'), true);
  assert.equal(isValidAndroidPackageId('com.example.my_app2'), true);
  assert.equal(isValidAndroidPackageId('dubsnap'), false);
  assert.equal(isValidAndroidPackageId('123.invalid.pkg'), false);
  assert.equal(isValidAndroidPackageId('com.bad-dash.app'), false);
});

test('normalizeSha256Fingerprint normalizes 64 hex chars with or without colons', () => {
  const raw = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
  const expected =
    'FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C';
  assert.equal(normalizeSha256Fingerprint(raw), expected);
  assert.equal(normalizeSha256Fingerprint(expected.toLowerCase()), expected);
  assert.equal(normalizeSha256Fingerprint('too-short'), null);
});

test('parseSha256List extracts multiple valid fingerprints', () => {
  const fp1 = 'AA'.repeat(32);
  const fp2 = 'BB'.repeat(32);
  const parsed = parseSha256List(`${fp1}\ninvalid\n${fp2}`);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].startsWith('AA:AA:'), true);
  assert.equal(parsed[1].startsWith('BB:BB:'), true);
});

test('buildAssetLinksJson produces valid Google Play TWA statement', () => {
  const fp = 'AA'.repeat(32);
  const links = buildAssetLinksJson('com.studio.dubsnap', [fp]);
  assert.equal(links.length, 1);
  assert.deepEqual(links[0].relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(links[0].target.namespace, 'android_app');
  assert.equal(links[0].target.package_name, 'com.studio.dubsnap');
  assert.equal(links[0].target.sha256_cert_fingerprints[0].length, 95);
});

test('buildWebManifestJson satisfies PWA and Play Store icon/screenshot rules', () => {
  const manifest = buildWebManifestJson();
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.short_name.length <= 12);
  const any192 = manifest.icons.find((i) => i.sizes === '192x192' && i.purpose === 'any');
  const any512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
  const maskable512 = manifest.icons.find((i) => i.sizes === '512x512' && i.purpose === 'maskable');
  assert.ok(any192);
  assert.ok(any512);
  assert.ok(maskable512);
  assert.equal(manifest.screenshots.length >= 2, true);
});

test('buildTwaManifestJson outputs Bubblewrap AAB config with valid host and icons', () => {
  const twa = buildTwaManifestJson({
    hostOrigin: 'https://ais-pre-example.asia-southeast1.run.app/studio',
    packageId: 'invalid',
  });
  assert.equal(twa.packageId, DEFAULT_PACKAGE_ID);
  assert.equal(twa.host, 'ais-pre-example.asia-southeast1.run.app');
  assert.equal(twa.webManifestUrl, 'https://ais-pre-example.asia-southeast1.run.app/manifest.webmanifest');
  assert.equal(twa.minSdkVersion, 21);
});

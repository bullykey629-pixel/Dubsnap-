export interface StorePackagingConfig {
  appName: string;
  shortName: string;
  packageId: string;
  hostOrigin: string;
  sha256Fingerprints: string[];
  versionName: string;
  versionCode: number;
}

export const DEFAULT_PACKAGE_ID = 'app.dubsnap.studio';
export const DEFAULT_SHA256_PLACEHOLDER =
  'FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C';

/**
 * Validate an Android / Play Store applicationId (reverse-DNS format, e.g. app.dubsnap.studio).
 */
export function isValidAndroidPackageId(packageId: string): boolean {
  const trimmed = (packageId || '').trim();
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*){1,}$/.test(trimmed);
}

/**
 * Normalize and validate a SHA-256 certificate fingerprint (64 hex chars, with or without colons).
 * Returns uppercase colon-separated format (AA:BB:...) or null if invalid.
 */
export function normalizeSha256Fingerprint(raw: string): string | null {
  const hex = (raw || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (hex.length !== 64) return null;
  const pairs: string[] = [];
  for (let i = 0; i < 64; i += 2) {
    pairs.push(hex.slice(i, i + 2));
  }
  return pairs.join(':');
}

/**
 * Parse a comma/newline-separated list of SHA-256 fingerprints into normalized strings.
 */
export function parseSha256List(rawList: string): string[] {
  return (rawList || '')
    .split(/[\n,;]+/)
    .map((item) => normalizeSha256Fingerprint(item))
    .filter((item): item is string => Boolean(item));
}

/**
 * Build Google Play Digital Asset Links JSON (`/.well-known/assetlinks.json`)
 * required for Trusted Web Activity (.aab) full-screen verification without URL bar.
 */
export function buildAssetLinksJson(
  packageId: string,
  fingerprints: string[]
): Array<{
  relation: string[];
  target: {
    namespace: string;
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}> {
  const safePkg = isValidAndroidPackageId(packageId) ? packageId.trim() : DEFAULT_PACKAGE_ID;
  const normalized = fingerprints
    .map((fp) => normalizeSha256Fingerprint(fp))
    .filter((fp): fp is string => Boolean(fp));
  const finalPrints = normalized.length > 0 ? normalized : [DEFAULT_SHA256_PLACEHOLDER];

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: safePkg,
        sha256_cert_fingerprints: finalPrints,
      },
    },
  ];
}

/**
 * Build canonical Web App Manifest JSON shared by VitePWA and `/manifest.json`.
 */
export function buildWebManifestJson() {
  return {
    id: '/',
    name: 'DubSnap — Video Dubbing Studio',
    short_name: 'DubSnap',
    description:
      'Fast multilingual video dubbing studio with Gemini AI, unlimited backup engine, instant MP4 export, and subtitle editor.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    theme_color: '#1E1B4B',
    background_color: '#0F172A',
    lang: 'en',
    dir: 'ltr',
    categories: ['multimedia', 'video', 'productivity', 'utilities'],
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    screenshots: [
      {
        src: '/screenshots/studio-wide.png',
        sizes: '1280x720',
        type: 'image/png',
        form_factor: 'wide',
        label: 'DubSnap Multilingual Video Dubbing Studio',
      },
      {
        src: '/screenshots/studio-mobile.png',
        sizes: '540x960',
        type: 'image/png',
        form_factor: 'narrow',
        label: 'DubSnap Mobile Video Dubbing Workspace',
      },
    ],
  };
}

/**
 * Build Bubblewrap (`twa-manifest.json`) configuration for generating a Google Play Store `.aab` bundle.
 */
export function buildTwaManifestJson(config: Partial<StorePackagingConfig> & { hostOrigin: string }) {
  let cleanHost = (config.hostOrigin || 'https://dubsnap-1.ai.studio').trim();
  try {
    cleanHost = new URL(cleanHost.startsWith('http') ? cleanHost : `https://${cleanHost}`).host;
  } catch {
    cleanHost = cleanHost.replace(/^https?:\/\//, '').split('/')[0] || 'localhost';
  }

  const pkg = isValidAndroidPackageId(config.packageId || '')
    ? (config.packageId as string).trim()
    : DEFAULT_PACKAGE_ID;
  const fingerprints = (config.sha256Fingerprints || [])
    .map((fp) => normalizeSha256Fingerprint(fp))
    .filter((fp): fp is string => Boolean(fp));

  return {
    packageId: pkg,
    host: cleanHost,
    name: config.appName || 'DubSnap — Video Dubbing Studio',
    launcherName: (config.shortName || 'DubSnap').slice(0, 12),
    display: 'standalone',
    themeColor: '#1E1B4B',
    themeColorDark: '#0F172A',
    navigationColor: '#0F172A',
    navigationColorDark: '#0F172A',
    navigationDividerColor: '#1E1B4B',
    navigationDividerColorDark: '#1E1B4B',
    backgroundColor: '#0F172A',
    enableNotifications: false,
    startUrl: '/',
    iconUrl: `https://${cleanHost}/pwa-512x512.png`,
    maskableIconUrl: `https://${cleanHost}/pwa-maskable-512x512.png`,
    monochromeIconUrl: `https://${cleanHost}/pwa-192x192.png`,
    splashScreenFadeOutDuration: 300,
    signingKey: {
      path: './android.keystore',
      alias: 'dubsnap',
    },
    appVersionName: config.versionName || '1.0.0',
    appVersionCode: config.versionCode || 1,
    shortcuts: [],
    generatorApp: 'bubblewrap-cli',
    webManifestUrl: `https://${cleanHost}/manifest.webmanifest`,
    fallbackType: 'customtabs',
    features: {},
    alphaDependencies: {
      enabled: false,
    },
    enableSiteSettingsShortcut: true,
    isChromeOSOnly: false,
    isMetaQuest: false,
    fullScopeUrl: `https://${cleanHost}/`,
    minSdkVersion: 21,
    orientation: 'default',
    fingerprints: fingerprints.map((value) => ({ value })),
    additionalTrustedOrigins: [],
    retainedBundles: [],
    appVersion: config.versionName || '1.0.0',
  };
}

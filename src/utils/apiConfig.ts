/**
 * API base URL resolver so the same DubSnap codebase works seamlessly on:
 * 1. Standard web browsers (relative `/api/...` same-origin requests)
 * 2. Bundled APK / Capacitor WebView (`capacitor://`, `file://`, or `localhost` inside native shell)
 * 3. Custom backend overrides via `VITE_API_BASE_URL`
 */

export const DEFAULT_PRODUCTION_API_ORIGIN =
  'https://dubsnap-1.ai.studio';

export interface ApiOriginEnv {
  configuredBase?: string;
  protocol?: string;
  hostname?: string;
  isCapacitorNative?: boolean;
}

/**
 * Remove trailing slashes from an origin URL safely.
 */
export function normalizeApiBase(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

/**
 * Detect whether the app is running inside a packaged native WebView shell
 * where relative `/api/...` paths would NOT reach the hosted Express server.
 */
export function shouldUseProductionFallback(env: ApiOriginEnv): boolean {
  if (env.isCapacitorNative) return true;
  const proto = (env.protocol || '').toLowerCase();
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') {
    return true;
  }
  return false;
}

/**
 * Resolve the API base origin for the given runtime environment.
 */
export function resolveApiBaseUrl(env?: ApiOriginEnv): string {
  const runtimeEnv: ApiOriginEnv = env ?? detectRuntimeEnv();
  const configured = normalizeApiBase(runtimeEnv.configuredBase);
  if (configured) return configured;
  if (shouldUseProductionFallback(runtimeEnv)) {
    return DEFAULT_PRODUCTION_API_ORIGIN;
  }
  return '';
}

function detectRuntimeEnv(): ApiOriginEnv {
  const configuredBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_API_BASE_URL || '')
      : '';

  if (typeof window === 'undefined') {
    return { configuredBase };
  }

  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isCapacitorNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  return {
    configuredBase,
    protocol: window.location?.protocol || '',
    hostname: window.location?.hostname || '',
    isCapacitorNative,
  };
}

/**
 * Resolve a relative API route (e.g. `/api/status`) or already-absolute URL.
 */
export function apiUrl(pathOrUrl: string, env?: ApiOriginEnv): string {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('blob:') || pathOrUrl.startsWith('data:')) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  const base = resolveApiBaseUrl(env);
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

/**
 * Detect whether the app is currently running inside the DubSnap native Android APK shell.
 */
export function isAndroidApkRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    DubSnapNative?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (win.DubSnapNative) return true;
  if (win.Capacitor && typeof win.Capacitor.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
    return true;
  }
  return false;
}

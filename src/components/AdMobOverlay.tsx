/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { Sparkles } from 'lucide-react';
import { isAndroidApkRuntime } from '../utils/apiConfig';

interface AdMobOverlayProps {
  isVisible: boolean;
  activityType: 'dubbing' | 'downloading';
}

export const ADMOB_IDS = {
  appId: 'ca-app-pub-7281786492717514~2778604248',
  bannerId: 'ca-app-pub-7281786492717514/9890148369',
  interstitialId: 'ca-app-pub-7281786492717514/8385495005',
  rewardedId: 'ca-app-pub-7281786492717514/5750121373',
} as const;

interface NativeAdBridge {
  showBannerAd?: (unitId: string) => void;
  hideBannerAd?: () => void;
  showInterstitialAd?: (unitId: string) => void;
}

export function AdMobOverlay({ isVisible, activityType }: AdMobOverlayProps) {
  useEffect(() => {
    const bridge = (window as unknown as { DubSnapNative?: NativeAdBridge }).DubSnapNative;
    if (!bridge) return;

    if (isVisible) {
      if (activityType === 'downloading') {
        bridge.showInterstitialAd?.(ADMOB_IDS.interstitialId);
      } else {
        bridge.showBannerAd?.(ADMOB_IDS.bannerId);
      }
    } else {
      bridge.hideBannerAd?.();
    }
  }, [isVisible, activityType]);

  // Inside the native Android APK, the real Google Mobile Ads SDK renders native banner/interstitial ads.
  if (!isVisible || isAndroidApkRuntime()) return null;

  const adUnitId =
    activityType === 'downloading'
      ? ADMOB_IDS.interstitialId
      : ADMOB_IDS.bannerId;

  const adTypeLabel =
    activityType === 'downloading'
      ? 'Interstitial Ad (Download Boost)'
      : 'AdMob Banner (Dubbing Sponsored)';

  return (
    <div
      role="region"
      aria-label="Google AdMob sponsored advertisement"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[92%] max-w-lg bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#312E81] text-white p-3.5 rounded-2xl shadow-2xl border border-indigo-500/40 backdrop-blur-md animate-fade-in flex items-center gap-3.5"
    >
      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shrink-0 shadow-md">
        <Sparkles className="w-5 h-5 text-slate-950 fill-current" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
            Google AdMob · {adTypeLabel}
          </span>
          <span className="text-[10px] font-mono text-indigo-300 bg-white/10 px-2 py-0.5 rounded-full">
            Active
          </span>
        </div>
        <p className="text-xs text-indigo-100 font-medium truncate mt-0.5">
          Unit: <span className="font-mono text-amber-200">{adUnitId}</span>
        </p>
      </div>
    </div>
  );
}

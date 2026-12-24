import { Clock, Globe2, Plus, Video } from 'lucide-react';
import type { AppView } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activeView: AppView;
  historyCount: number;
  onNavigate: (view: AppView) => void;
  onNewVideo: () => void;
}

export function Header({ activeView, historyCount, onNavigate, onNewVideo }: HeaderProps) {
  const navItems: Array<{ id: AppView; label: string; shortLabel: string }> = [
    { id: 'studio', label: 'Studio', shortLabel: 'Studio' },
    { id: 'history', label: historyCount > 0 ? `History (${historyCount})` : 'History', shortLabel: 'History' },
    { id: 'languages', label: 'Languages', shortLabel: 'Languages' },
  ];

  return (
    <>
      {/* Rich Deep Indigo App Top Bar */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-[#0F172A] via-[#1E1B4B] to-[#312E81] border-b border-white/10 shadow-[0_2px_12px_rgba(30,27,75,0.18)]">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-7 h-14 flex items-center justify-between gap-2 sm:gap-8">
          {/* Zone 1: Single-line app wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-2 font-display text-[17px] sm:text-[18px] font-bold tracking-[-0.025em] text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-300 rounded"
          >
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-lg overflow-hidden bg-black border border-white/15 flex items-center justify-center shrink-0 shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
            >
              <img
                src="/assets/aistudio/Untitled16_20261220094942_4a53e88c.png"
                alt=""
                className="w-full h-full object-cover"
              />
            </span>
            <span>DubSnap</span>
          </button>

          {/* Zone 2: Desktop single-line navigation links */}
          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-8 h-full">
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative h-full inline-flex items-center text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-sky-300 rounded-sm ${
                    isActive
                      ? 'font-semibold text-white'
                      : 'font-medium text-indigo-200 hover:text-white'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="tabular-nums">{item.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-[#38BDF8] to-[#34D399]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Install prompt (when eligible) + single bright primary app action */}
          <div className="shrink-0 flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onNewVideo}
              aria-label="New Video"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 sm:px-4 text-xs sm:text-[13px] font-semibold text-[#0F172A] bg-gradient-to-r from-[#FDE68A] to-[#FBBF24] hover:from-[#FEF08A] hover:to-[#F59E0B] active:scale-[0.97] rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_8px_rgba(251,191,36,0.3)]"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">New Video</span>
            </button>
          </div>
        </div>
      </header>

      {/* Native-feeling Mobile Bottom App Navigation Bar (<= 15% sticky height combined with header) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DDE4F0] shadow-[0_-4px_16px_rgba(15,23,42,0.06)] h-[60px] grid grid-cols-3"
      >
        {(
          [
            { id: 'studio', label: 'Studio', icon: Video, color: 'text-[#4F46E5]', bg: 'bg-[#EEF2FF]' },
            { id: 'history', label: historyCount > 0 ? `History (${historyCount})` : 'History', icon: Clock, color: 'text-[#D97706]', bg: 'bg-[#FFFBEB]' },
            { id: 'languages', label: 'Languages', icon: Globe2, color: 'text-[#0D9488]', bg: 'bg-[#F0FDFA]' },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                isActive ? tab.color : 'text-[#64748B]'
              }`}
            >
              <span
                className={`w-10 h-6 rounded-full flex items-center justify-center transition-colors ${
                  isActive ? tab.bg : 'bg-transparent'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className={`text-[11px] leading-none whitespace-nowrap ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {tab.id === 'history' && historyCount > 0 ? 'History' : tab.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}

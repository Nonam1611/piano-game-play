import React from 'react';
import {
  Home,
  Piano,
  AudioWaveform,
  Library,
  Target,
  BarChart3,
  Settings,
} from 'lucide-react';
import { NavTab } from '../types/piano';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  recordingBadge?: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Trang chủ', shortLabel: 'Home', icon: Home },
  { id: 'piano', label: 'Đàn Piano', shortLabel: 'Piano', icon: Piano },
  { id: 'analyzer', label: 'Phân tích nhạc', shortLabel: 'Phân tích', icon: AudioWaveform },
  { id: 'library', label: 'Thư viện bài hát', shortLabel: 'Thư viện', icon: Library },
  { id: 'practice', label: 'Luyện tập', shortLabel: 'Luyện tập', icon: Target },
  { id: 'statistics', label: 'Thống kê & Ghi âm', shortLabel: 'Thống kê', icon: BarChart3 },
  { id: 'settings', label: 'Cài đặt', shortLabel: 'Cài đặt', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  recordingBadge,
}) => {
  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex flex-col w-56 lg:w-60 shrink-0 bg-[#0D1019] border-r border-white/10 select-none">
        <div className="h-14 px-5 flex items-center border-b border-white/10">
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            AI Piano Studio
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Điều hướng chính">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#8B5CF6]/15 text-white border border-[#8B5CF6]/35'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#06B6D4]' : 'text-slate-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'piano' && recordingBadge && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" title="Đang ghi âm" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-[11px] text-slate-500 leading-relaxed">
          Lưu trữ cục bộ IndexedDB · Web Audio 25–61 phím (C2–C7)
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (compact <= 15% height) */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#0D1019]/95 backdrop-blur-md border-t border-white/10 flex items-center justify-around px-1"
        aria-label="Điều hướng di động"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-md text-[10px] font-medium transition-colors ${
                active ? 'text-[#06B6D4]' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[48px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};

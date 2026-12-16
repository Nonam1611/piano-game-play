import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Usb, Check } from 'lucide-react';
import { KeyboardRangeId, UserSettings } from '../types/piano';
import {
  CLASSIC_AWSE_KEY_MAPPING,
  DEFAULT_KEY_MAPPING,
  formatKeyCodeLabel,
  getKeyboardLayout,
  KEYBOARD_RANGES,
} from '../utils/musicTheory';
import { DEFAULT_SETTINGS } from '../utils/storageDb';
import { MidiDeviceInfo, WebMidiStatus } from '../utils/webMidi';

interface SettingsViewProps {
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
  midiStatus: WebMidiStatus;
  midiDevices: MidiDeviceInfo[];
  onRescanMidi: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  midiStatus,
  midiDevices,
  onRescanMidi,
}) => {
  const [capturingPitch, setCapturingPitch] = useState<number | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);

  const activeLayout = useMemo(
    () => getKeyboardLayout(settings.keyboardRange),
    [settings.keyboardRange]
  );

  const flashSaved = () => {
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 1400);
  };

  useEffect(() => {
    if (capturingPitch === null) return;

    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapturingPitch(null);
        return;
      }
      if (e.code === 'Space') return; // reserved for play/pause

      const updatedMapping = { ...settings.keyMapping };
      // Clear any other pitch currently using this code so mapping remains 1-to-1
      const previousCode = updatedMapping[capturingPitch];
      for (const [pStr, code] of Object.entries(updatedMapping)) {
        if (code === e.code && Number(pStr) !== capturingPitch) {
          updatedMapping[Number(pStr)] = previousCode || '';
        }
      }
      updatedMapping[capturingPitch] = e.code;

      onUpdateSettings({
        ...settings,
        keyMapping: updatedMapping,
      });
      setCapturingPitch(null);
      flashSaved();
    };

    window.addEventListener('keydown', handleKey, { capture: true });
    return () => window.removeEventListener('keydown', handleKey, { capture: true });
  }, [capturingPitch, onUpdateSettings, settings]);

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-6 max-w-5xl w-full mx-auto pb-20 md:pb-8">
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-white">Cài đặt Studio</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Tùy chỉnh phạm vi bàn phím (từ 25 đến 61 phím), gán phím (Key Mapping), ngưỡng xếp hạng S–D và kết nối Web MIDI.
          </p>
        </div>
        {savedFlag && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <Check className="w-4 h-4" />
            Đã lưu cài đặt
          </span>
        )}
      </div>

      {/* Section 0: Keyboard Range & Octave Shift */}
      <section className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Phạm vi Bàn phím Piano &amp; Dịch Quãng Tám
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Chọn 4 hoặc 5 quãng tám (C2–C7 · 61 phím) để chơi đầy đủ nhạc cổ điển, hợp âm tay trái và giai điệu quãng cao.
            </p>
          </div>
          <span className="font-mono text-xs text-[#06B6D4] shrink-0">
            {activeLayout.config.label}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {(Object.keys(KEYBOARD_RANGES) as KeyboardRangeId[]).map((rid) => {
            const cfg = KEYBOARD_RANGES[rid];
            const active = settings.keyboardRange === rid;
            return (
              <button
                key={rid}
                type="button"
                onClick={() => {
                  const nextMin = cfg.minMidi <= 36 ? -2 : cfg.minMidi <= 48 ? -1 : 0;
                  const nextMax = cfg.maxMidi >= 96 ? 1 : 0;
                  onUpdateSettings({
                    ...settings,
                    keyboardRange: rid,
                    keyboardOctaveShift: Math.max(
                      nextMin,
                      Math.min(nextMax, settings.keyboardOctaveShift)
                    ),
                  });
                  flashSaved();
                }}
                className={`p-3 rounded-lg border text-left transition-colors ${
                  active
                    ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-white'
                    : 'bg-[#171C2A] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <div className="text-xs font-semibold">{cfg.shortLabel}</div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                  {cfg.totalKeys} phím ({cfg.whiteCount} trắng)
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 1: Key Mapping */}
      <section className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Tùy chỉnh gán phím máy tính (Key Mapping)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Bấm vào một nốt bất kỳ bên dưới rồi nhấn phím trên bàn phím máy tính để gán lại (ESC để hủy). Dùng phím mũi tên ← / → trong Phòng đàn để dịch vùng phím sang quãng trầm hoặc cao.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ ...settings, keyMapping: { ...DEFAULT_KEY_MAPPING } });
                flashSaved();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44] whitespace-nowrap"
            >
              Mặc định 2 tầng (Z–M / Q–P)
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdateSettings({ ...settings, keyMapping: { ...CLASSIC_AWSE_KEY_MAPPING } });
                flashSaved();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44] whitespace-nowrap"
            >
              Kiểu A–W–S–E–D–F
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-9 gap-2">
          {activeLayout.keys.map((key) => {
            const isCapturing = capturingPitch === key.pitch;
            const code = settings.keyMapping[key.pitch] || '';
            const label = formatKeyCodeLabel(code);
            return (
              <button
                key={key.pitch}
                type="button"
                onClick={() => setCapturingPitch(isCapturing ? null : key.pitch)}
                className={`p-2 rounded-lg border text-left transition-colors ${
                  isCapturing
                    ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-white'
                    : key.isBlack
                    ? 'bg-[#090B12] border-white/10 hover:border-[#06B6D4]/50'
                    : 'bg-[#171C2A] border-white/10 hover:border-[#8B5CF6]/50'
                }`}
              >
                <div className="flex items-center justify-between text-xs gap-1">
                  <span className={key.isBlack ? 'text-[#06B6D4] font-semibold' : 'text-slate-300 font-semibold'}>
                    {key.noteName}
                  </span>
                  <span className="font-mono font-bold text-white px-1.5 py-0.5 rounded bg-black/40">
                    {isCapturing ? '...' : label || '—'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Scoring Thresholds & Timing Windows */}
      <section className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              Ngưỡng xếp hạng (S–D) &amp; Sai số thời gian cho phép
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Điều chỉnh mức điểm tối thiểu để đạt từng hạng và cửa sổ dung sai (ms) khi chấm nhịp.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onUpdateSettings({
                ...settings,
                gradeThresholds: { ...DEFAULT_SETTINGS.gradeThresholds },
                tolerances: { ...DEFAULT_SETTINGS.tolerances },
              });
              flashSaved();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Khôi phục mặc định
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          {(['S', 'A', 'B', 'C'] as const).map((tier) => (
            <label key={tier} className="block space-y-1">
              <span className="text-slate-400">Ngưỡng Hạng {tier} (&ge; điểm)</span>
              <input
                type="number"
                min={10}
                max={100}
                value={settings.gradeThresholds[tier]}
                onChange={(e) => {
                  onUpdateSettings({
                    ...settings,
                    gradeThresholds: {
                      ...settings.gradeThresholds,
                      [tier]: Math.max(10, Math.min(100, Number(e.target.value) || 50)),
                    },
                  });
                  flashSaved();
                }}
                className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
              />
            </label>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2 border-t border-white/10">
          <label className="block space-y-1">
            <span className="text-emerald-400">Cửa sổ Tuyệt hảo (±ms)</span>
            <input
              type="number"
              min={30}
              max={200}
              value={settings.tolerances.perfectMs}
              onChange={(e) => {
                onUpdateSettings({
                  ...settings,
                  tolerances: {
                    ...settings.tolerances,
                    perfectMs: Math.max(30, Math.min(200, Number(e.target.value) || 95)),
                  },
                });
                flashSaved();
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[#06B6D4]">Cửa sổ Tốt (±ms)</span>
            <input
              type="number"
              min={80}
              max={350}
              value={settings.tolerances.goodMs}
              onChange={(e) => {
                onUpdateSettings({
                  ...settings,
                  tolerances: {
                    ...settings.tolerances,
                    goodMs: Math.max(80, Math.min(350, Number(e.target.value) || 185)),
                  },
                });
                flashSaved();
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-amber-400">Cửa sổ Chấp nhận tối đa (±ms)</span>
            <input
              type="number"
              min={150}
              max={500}
              value={settings.tolerances.okMs}
              onChange={(e) => {
                onUpdateSettings({
                  ...settings,
                  tolerances: {
                    ...settings.tolerances,
                    okMs: Math.max(150, Math.min(500, Number(e.target.value) || 280)),
                  },
                });
                flashSaved();
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            />
          </label>
        </div>
      </section>

      {/* Section 3: Web MIDI Hardware Keyboard */}
      <section className="p-5 rounded-xl bg-[#121621] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Usb className="w-4 h-4 text-[#06B6D4]" />
            Kết nối Đàn MIDI Vật lý (Web MIDI API)
          </h2>
          <p className="text-xs text-slate-400">
            {midiStatus === 'unsupported'
              ? 'Trình duyệt hiện tại chưa hỗ trợ Web MIDI API (khuyên dùng Chrome / Edge trên Desktop).'
              : midiStatus === 'denied'
              ? 'Trình duyệt đã từ chối quyền truy cập thiết bị MIDI.'
              : midiDevices.length > 0
              ? `Đã kết nối: ${midiDevices.map((d) => d.name).join(', ')}`
              : 'Chưa phát hiện thiết bị MIDI nào. Cắm đàn qua cổng USB và bấm Quét lại.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRescanMidi}
          className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1B2132] text-white hover:bg-[#252D44] transition-colors whitespace-nowrap shrink-0"
        >
          Quét thiết bị MIDI
        </button>
      </section>
    </div>
  );
};

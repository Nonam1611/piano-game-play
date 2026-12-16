import React, { useMemo, useRef } from 'react';
import { KeyboardRangeId, KeyConfig, KeyMapping } from '../types/piano';
import { formatKeyCodeLabel, getKeyboardLayout } from '../utils/musicTheory';

interface PianoKeyboardProps {
  rangeId: KeyboardRangeId;
  activeKeys: Set<number>;
  targetKeys: Set<number>;
  wrongFlashKeys?: Set<number>;
  keyMapping: KeyMapping;
  showKeyLabels: boolean;
  onKeyDown: (key: KeyConfig) => void;
  onKeyUp: (key: KeyConfig) => void;
}

export const PianoKeyboard: React.FC<PianoKeyboardProps> = ({
  rangeId,
  activeKeys,
  targetKeys,
  wrongFlashKeys,
  keyMapping,
  showKeyLabels,
  onKeyDown,
  onKeyUp,
}) => {
  const pointerMapRef = useRef<Map<number, KeyConfig>>(new Map());
  const layout = useMemo(() => getKeyboardLayout(rangeId), [rangeId]);
  const isDense = layout.whiteKeys.length >= 29;

  const handlePointerDown = (e: React.PointerEvent, key: KeyConfig) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    const prev = pointerMapRef.current.get(e.pointerId);
    if (prev && prev.pitch !== key.pitch) {
      onKeyUp(prev);
    }
    pointerMapRef.current.set(e.pointerId, key);
    onKeyDown(key);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent, key: KeyConfig) => {
    e.preventDefault();
    const mapped = pointerMapRef.current.get(e.pointerId);
    if (mapped) {
      onKeyUp(mapped);
      pointerMapRef.current.delete(e.pointerId);
    } else {
      onKeyUp(key);
    }
  };

  const handlePointerLeave = (e: React.PointerEvent, key: KeyConfig) => {
    const mapped = pointerMapRef.current.get(e.pointerId);
    if (mapped && mapped.pitch === key.pitch) {
      onKeyUp(key);
      pointerMapRef.current.delete(e.pointerId);
    }
  };

  return (
    <div
      className="relative w-full h-40 sm:h-44 md:h-48 bg-[#0C0F18] border-t border-white/10 select-none touch-none"
      aria-label={`Bàn phím Piano ảo ${layout.config.shortLabel}`}
    >
      {/* Studio violet/cyan accent rail */}
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#8B5CF6] via-[#06B6D4] to-[#8B5CF6] z-20 pointer-events-none opacity-80" />

      {/* White Keys */}
      <div className="relative flex w-full h-full">
        {layout.whiteKeys.map((key) => {
          const isActive = activeKeys.has(key.pitch);
          const isTarget = targetKeys.has(key.pitch);
          const isWrong = wrongFlashKeys?.has(key.pitch) ?? false;
          const isC = key.pitch % 12 === 0;
          const isMiddleC = key.pitch === 60;
          const shortcut = formatKeyCodeLabel(keyMapping[key.pitch] || '');

          return (
            <button
              key={key.pitch}
              type="button"
              onPointerDown={(e) => handlePointerDown(e, key)}
              onPointerUp={(e) => handlePointerUpOrCancel(e, key)}
              onPointerCancel={(e) => handlePointerUpOrCancel(e, key)}
              onPointerLeave={(e) => handlePointerLeave(e, key)}
              className={`relative flex-1 h-full border-r border-slate-300/80 last:border-r-0 rounded-b-md transition-transform duration-75 flex flex-col justify-end items-center pb-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6] ${
                isWrong
                  ? 'bg-gradient-to-b from-rose-200 to-rose-300 translate-y-[2px]'
                  : isActive
                  ? 'bg-gradient-to-b from-[#EDE9FE] to-[#C4B5FD] translate-y-[3px] shadow-[inset_0_-4px_12px_rgba(139,92,246,0.45)]'
                  : isTarget
                  ? 'bg-gradient-to-b from-[#F5F3FF] via-[#DDD6FE] to-[#A78BFA]/70 shadow-[inset_0_-4px_12px_rgba(139,92,246,0.35)]'
                  : 'bg-gradient-to-b from-[#FAF8F5] to-[#E5E7EB] hover:from-white hover:to-[#F1F5F9] shadow-[inset_0_-4px_6px_rgba(15,23,42,0.12)]'
              }`}
              aria-label={`Phím ${key.noteName}${shortcut ? ` (${shortcut})` : ''}`}
            >
              {isTarget && !isActive && (
                <span className="absolute top-2.5 w-2 h-2 rounded-full bg-[#8B5CF6]" />
              )}

              <span
                className={`leading-none mb-1 ${
                  isDense ? 'text-[9px]' : 'text-[10px]'
                } ${
                  isMiddleC
                    ? 'font-bold text-[#6D28D9]'
                    : isC
                    ? 'font-bold text-slate-800'
                    : 'font-medium text-slate-500'
                }`}
              >
                {key.noteName}
              </span>
              {showKeyLabels && shortcut && (
                <span
                  className={`font-mono font-bold leading-none rounded ${
                    isDense ? 'text-[10px] px-1 py-0.5' : 'text-xs px-1.5 py-0.5'
                  } ${
                    isActive
                      ? 'bg-[#6D28D9] text-white'
                      : isTarget
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-slate-200/95 text-slate-700'
                  }`}
                >
                  {shortcut}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Black Keys */}
      {layout.blackKeys.map((key) => {
        const isActive = activeKeys.has(key.pitch);
        const isTarget = targetKeys.has(key.pitch);
        const isWrong = wrongFlashKeys?.has(key.pitch) ?? false;
        const shortcut = formatKeyCodeLabel(keyMapping[key.pitch] || '');

        return (
          <button
            key={key.pitch}
            type="button"
            style={{
              left: `${key.xPercent}%`,
              width: `${key.widthPercent}%`,
            }}
            onPointerDown={(e) => handlePointerDown(e, key)}
            onPointerUp={(e) => handlePointerUpOrCancel(e, key)}
            onPointerCancel={(e) => handlePointerUpOrCancel(e, key)}
            onPointerLeave={(e) => handlePointerLeave(e, key)}
            className={`absolute top-0 h-[62%] z-10 rounded-b-md border border-black/80 transition-transform duration-75 flex flex-col justify-end items-center pb-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06B6D4] ${
              isWrong
                ? 'bg-gradient-to-b from-rose-500 to-rose-700 translate-y-[2px]'
                : isActive
                ? 'bg-gradient-to-b from-[#0891B2] to-[#0E7490] translate-y-[2px] shadow-[0_2px_10px_rgba(6,182,212,0.55)]'
                : isTarget
                ? 'bg-gradient-to-b from-[#06B6D4] to-[#0E7490] shadow-[0_4px_14px_rgba(6,182,212,0.55)]'
                : 'bg-gradient-to-b from-[#2A303D] via-[#171A23] to-[#0B0D12] hover:from-[#363E4F] shadow-[0_5px_8px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)]'
            }`}
            aria-label={`Phím ${key.noteName}${shortcut ? ` (${shortcut})` : ''}`}
          >
            {showKeyLabels && shortcut && (
              <span
                className={`font-mono font-bold leading-none px-0.5 py-0.5 rounded ${
                  isDense ? 'text-[9px]' : 'text-[10px]'
                } ${
                  isActive || isTarget ? 'bg-white text-[#090B12]' : 'text-slate-300'
                }`}
              >
                {shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

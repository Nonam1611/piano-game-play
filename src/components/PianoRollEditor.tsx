import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, Trash2, Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { NoteEvent } from '../types/piano';
import { audioEngine } from '../utils/audioEngine';
import { FULL_MAX_MIDI, FULL_MIN_MIDI, midiToName } from '../utils/musicTheory';

interface PianoRollEditorProps {
  notes: NoteEvent[];
  duration: number;
  bpm: number;
  onChangeNotes: (nextNotes: NoteEvent[]) => void;
}

const ROW_HEIGHT = 18;
const PITCH_ROWS = Array.from(
  { length: FULL_MAX_MIDI - FULL_MIN_MIDI + 1 },
  (_, i) => FULL_MAX_MIDI - i
); // C7 down to C2
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const PianoRollEditor: React.FC<PianoRollEditorProps> = ({
  notes,
  duration,
  bpm,
  onChangeNotes,
}) => {
  const [pxPerSec, setPxPerSec] = useState<number>(85);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [playheadTime, setPlayheadTime] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const previewRafRef = useRef<number>(0);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedId) ?? null,
    [notes, selectedId]
  );

  // Auto-scroll vertically so analyzed notes are centered in the 61-key Piano Roll
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const avgPitch =
      notes.length > 0
        ? notes.reduce((sum, n) => sum + n.pitch, 0) / notes.length
        : 66;
    const targetRow = FULL_MAX_MIDI - avgPitch;
    const targetTop = Math.max(0, targetRow * ROW_HEIGHT - el.clientHeight / 2);
    el.scrollTop = targetTop;
  }, [notes.length]);

  const totalWidth = Math.max(680, Math.ceil((duration + 1) * pxPerSec));
  const beatSec = 60 / Math.max(40, bpm || 110);

  const stopPreview = () => {
    if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
    audioEngine.stopAllNotes();
    setIsPlayingPreview(false);
    setPlayheadTime(0);
  };

  useEffect(() => {
    return () => {
      if (previewRafRef.current) cancelAnimationFrame(previewRafRef.current);
    };
  }, []);

  const startPreview = () => {
    if (isPlayingPreview) {
      stopPreview();
      return;
    }
    if (notes.length === 0) return;
    void audioEngine.unlock();
    setIsPlayingPreview(true);

    const sorted = [...notes].sort((a, b) => a.startTime - b.startTime);
    const startOffset = Math.max(0, sorted[0].startTime - 0.25);
    const triggered = new Set<string>();
    const startPerf = performance.now();

    const tick = (now: number) => {
      const elapsed = startOffset + (now - startPerf) / 1000;
      setPlayheadTime(elapsed);

      for (const n of sorted) {
        if (!triggered.has(n.id) && n.startTime <= elapsed) {
          triggered.add(n.id);
          audioEngine.playNoteForDuration(n.pitch, n.duration, n.velocity);
        }
      }

      if (elapsed >= duration + 0.3) {
        stopPreview();
        return;
      }
      previewRafRef.current = requestAnimationFrame(tick);
    };

    previewRafRef.current = requestAnimationFrame(tick);
  };

  const handleGridDoubleClickOrAdd = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).dataset.noteBar === 'true') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const rowIdx = Math.max(0, Math.min(PITCH_ROWS.length - 1, Math.floor(y / ROW_HEIGHT)));
    const pitch = PITCH_ROWS[rowIdx];
    const rawTime = Math.max(0.2, x / pxPerSec);
    const startTime = Number((Math.round(rawTime * 20) / 20).toFixed(3));

    const newNote: NoteEvent = {
      id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pitch,
      noteName: midiToName(pitch),
      startTime,
      duration: 0.35,
      velocity: 0.85,
      confidence: 1.0,
    };
    audioEngine.playNoteForDuration(pitch, 0.3, 0.85);
    const next = [...notes, newNote].sort((a, b) => a.startTime - b.startTime || a.pitch - b.pitch);
    onChangeNotes(next);
    setSelectedId(newNote.id);
  };

  const updateSelected = (patch: Partial<NoteEvent>) => {
    if (!selectedNote) return;
    const nextPitch = patch.pitch ?? selectedNote.pitch;
    const next = notes
      .map((n) =>
        n.id === selectedNote.id
          ? {
              ...n,
              ...patch,
              pitch: nextPitch,
              noteName: midiToName(nextPitch),
              confidence: 1.0,
            }
          : n
      )
      .sort((a, b) => a.startTime - b.startTime || a.pitch - b.pitch);
    onChangeNotes(next);
  };

  const deleteSelected = () => {
    if (!selectedNote) return;
    onChangeNotes(notes.filter((n) => n.id !== selectedNote.id));
    setSelectedId(null);
  };

  return (
    <div className="rounded-xl border border-white/10 bg-[#0E1118] overflow-hidden flex flex-col">
      {/* Piano Roll Toolbar */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-[#121621] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={startPreview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
          >
            {isPlayingPreview ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Dừng nghe
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Nghe Piano Roll
              </>
            )}
          </button>

          <span className="text-xs text-slate-400">
            Bấm trực tiếp vào ô trống trên lưới để thêm nốt mới, hoặc chọn nốt để chỉnh sửa
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPxPerSec((z) => Math.max(45, z - 20))}
            className="p-1.5 rounded-lg bg-[#1A202E] text-slate-300 hover:text-white transition-colors"
            title="Thu nhỏ trục thời gian"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-400 w-14 text-center">
            {pxPerSec}px/s
          </span>
          <button
            type="button"
            onClick={() => setPxPerSec((z) => Math.min(180, z + 20))}
            className="p-1.5 rounded-lg bg-[#1A202E] text-slate-300 hover:text-white transition-colors"
            title="Phóng to trục thời gian"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Note Inspector Bar when a note is selected */}
      {selectedNote && (
        <div className="px-4 py-2 border-b border-white/10 bg-[#161B28] flex flex-wrap items-center gap-4 text-xs">
          <span className="font-semibold text-[#06B6D4] flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 rotate-45 hidden" />
            Đang chọn: <span className="font-mono text-white">{selectedNote.noteName}</span>
          </span>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span>Cao độ</span>
            <select
              value={selectedNote.pitch}
              onChange={(e) => {
                const p = Number(e.target.value);
                audioEngine.playNoteForDuration(p, 0.28, 0.85);
                updateSelected({ pitch: p });
              }}
              className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 font-mono text-white"
            >
              {PITCH_ROWS.map((p) => (
                <option key={p} value={p}>
                  {midiToName(p)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span>Bắt đầu (s)</span>
            <input
              type="number"
              step={0.05}
              min={0}
              value={selectedNote.startTime}
              onChange={(e) =>
                updateSelected({ startTime: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-20 px-2 py-1 rounded bg-[#0B0D12] border border-white/10 font-mono text-white"
            />
          </label>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span>Trường độ (s)</span>
            <input
              type="number"
              step={0.05}
              min={0.08}
              max={4}
              value={selectedNote.duration}
              onChange={(e) =>
                updateSelected({ duration: Math.max(0.08, Number(e.target.value) || 0.2) })
              }
              className="w-20 px-2 py-1 rounded bg-[#0B0D12] border border-white/10 font-mono text-white"
            />
          </label>

          <span className="font-mono text-slate-400">
            Tin cậy: {Math.round(selectedNote.confidence * 100)}%
          </span>

          <button
            type="button"
            onClick={deleteSelected}
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Xóa nốt
          </button>
        </div>
      )}

      {/* Scrollable Piano Roll Viewport */}
      <div
        ref={scrollContainerRef}
        className="flex overflow-auto max-h-[380px] relative select-none"
      >
        {/* Sticky Left Pitch Ruler */}
        <div className="sticky left-0 z-20 w-14 shrink-0 bg-[#121621] border-r border-white/10">
          <div className="h-6 border-b border-white/10 bg-[#0E1118]" />
          {PITCH_ROWS.map((pitch) => {
            const isBlack = BLACK_SEMITONES.has(pitch % 12);
            const isC = pitch % 12 === 0;
            return (
              <button
                key={pitch}
                type="button"
                onClick={() => audioEngine.playNoteForDuration(pitch, 0.35, 0.85)}
                style={{ height: ROW_HEIGHT }}
                className={`w-full px-2 flex items-center justify-between text-[10px] font-mono border-b border-white/5 transition-colors ${
                  isBlack
                    ? 'bg-[#0C0F16] text-slate-500 hover:text-cyan-300'
                    : isC
                    ? 'bg-[#191F2E] text-white font-semibold hover:text-[#8B5CF6]'
                    : 'bg-[#141925] text-slate-400 hover:text-white'
                }`}
              >
                <span>{midiToName(pitch)}</span>
              </button>
            );
          })}
        </div>

        {/* Time Grid + Notes */}
        <div
          ref={gridRef}
          style={{ width: totalWidth }}
          className="relative shrink-0"
        >
          {/* Time Ruler */}
          <div className="h-6 border-b border-white/10 bg-[#0E1118] relative">
            {Array.from({ length: Math.ceil(duration + 1) }).map((_, sec) => (
              <div
                key={sec}
                style={{ left: sec * pxPerSec }}
                className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[10px] font-mono text-slate-500 leading-6"
              >
                {sec}s
              </div>
            ))}
          </div>

          {/* Pitch Grid Rows */}
          <div
            onClick={handleGridDoubleClickOrAdd}
            style={{ height: PITCH_ROWS.length * ROW_HEIGHT }}
            className="relative cursor-crosshair"
          >
            {PITCH_ROWS.map((pitch, idx) => {
              const isBlack = BLACK_SEMITONES.has(pitch % 12);
              return (
                <div
                  key={pitch}
                  style={{ top: idx * ROW_HEIGHT, height: ROW_HEIGHT }}
                  className={`absolute inset-x-0 border-b border-white/[0.04] pointer-events-none ${
                    isBlack ? 'bg-[#090B10]' : 'bg-[#0E121C]'
                  }`}
                />
              );
            })}

            {/* Beat Vertical Lines */}
            {Array.from({ length: Math.ceil((duration + 1) / beatSec) }).map((_, b) => (
              <div
                key={b}
                style={{ left: b * beatSec * pxPerSec }}
                className={`absolute top-0 bottom-0 pointer-events-none border-l ${
                  b % 4 === 0 ? 'border-white/10' : 'border-white/[0.035]'
                }`}
              />
            ))}

            {/* Note Bars */}
            {notes.map((n) => {
              const rowIdx = FULL_MAX_MIDI - n.pitch;
              if (rowIdx < 0 || rowIdx >= PITCH_ROWS.length) return null;
              const isSelected = n.id === selectedId;
              const lowConfidence = n.confidence < 0.68;
              const isBlack = BLACK_SEMITONES.has(n.pitch % 12);
              const w = Math.max(12, n.duration * pxPerSec);

              return (
                <button
                  key={n.id}
                  type="button"
                  data-note-bar="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(n.id);
                    audioEngine.playNoteForDuration(n.pitch, Math.min(0.5, n.duration), n.velocity);
                  }}
                  style={{
                    left: n.startTime * pxPerSec,
                    top: rowIdx * ROW_HEIGHT + 2,
                    width: w,
                    height: ROW_HEIGHT - 4,
                  }}
                  title={`${n.noteName} · ${n.startTime}s · ${n.duration}s · Tin cậy ${Math.round(
                    n.confidence * 100
                  )}%`}
                  className={`absolute rounded text-[9px] font-mono font-bold flex items-center px-1 overflow-hidden transition-shadow ${
                    isSelected
                      ? 'bg-white text-[#090B12] ring-2 ring-[#06B6D4] z-10'
                      : lowConfidence
                      ? 'bg-amber-500/80 text-[#090B12] border border-amber-300'
                      : isBlack
                      ? 'bg-[#06B6D4] text-[#090B12]'
                      : 'bg-[#8B5CF6] text-white'
                  }`}
                >
                  {w >= 26 && <span className="truncate pointer-events-none">{n.noteName}</span>}
                </button>
              );
            })}

            {/* Moving Playhead */}
            {isPlayingPreview && (
              <div
                style={{ left: playheadTime * pxPerSec }}
                className="absolute top-0 bottom-0 w-0.5 bg-[#06B6D4] shadow-[0_0_10px_#06B6D4] pointer-events-none z-20"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

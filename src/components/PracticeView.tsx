import React, { useState } from 'react';
import { Play, Repeat } from 'lucide-react';
import { PlayMode, SongRecord } from '../types/piano';

interface PracticeViewProps {
  songs: SongRecord[];
  selectedSong: SongRecord;
  onSelectSong: (id: string) => void;
  onLaunchPractice: (
    song: SongRecord,
    mode: PlayMode,
    options?: {
      speed?: number;
      waitForKey?: boolean;
      loopStart?: number;
      loopEnd?: number;
      loopEnabled?: boolean;
    }
  ) => void;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  songs,
  selectedSong,
  onSelectSong,
  onLaunchPractice,
}) => {
  const [speed, setSpeed] = useState<number>(0.75);
  const [waitForKey, setWaitForKey] = useState<boolean>(true);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(true);
  const [loopStart, setLoopStart] = useState<number>(0);
  const [loopEnd, setLoopEnd] = useState<number>(
    Math.min(Math.round(selectedSong.duration), 12)
  );

  const handleSongChange = (id: string) => {
    onSelectSong(id);
    const found = songs.find((s) => s.id === id);
    if (found) {
      setLoopStart(0);
      setLoopEnd(Math.min(Math.round(found.duration), 12));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-6 max-w-5xl w-full mx-auto pb-20 md:pb-8">
      <div className="border-b border-white/10 pb-4">
        <h1 className="text-xl lg:text-2xl font-bold text-white">
          Trung tâm Chế độ Luyện tập &amp; Auto-Play
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Chọn bài hát, chế độ rèn luyện hoặc nghe máy tính tự động trình diễn, và tùy chỉnh vùng lặp A–B.
        </p>
      </div>

      {/* Song Selector */}
      <div className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-3">
        <label className="block text-xs font-medium text-slate-300">
          Bài hát đang chọn để luyện tập
        </label>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <select
            value={selectedSong.id}
            onChange={(e) => handleSongChange(e.target.value)}
            className="flex-1 px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6]"
          >
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.bpm} BPM · {s.noteCount} nốt)
              </option>
            ))}
          </select>
          <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
            Thời lượng: {Math.round(selectedSong.duration)}s · Độ khó: {selectedSong.difficulty}
          </span>
        </div>
      </div>

      {/* Mode 3 Detailed Section Drill Config */}
      <div className="p-5 rounded-xl bg-[#121621] border border-[#06B6D4]/30 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Repeat className="w-4 h-4 text-[#06B6D4]" />
              Cấu hình Mode 3 — Luyện tập từng đoạn (Practice A–B Loop)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Giảm tốc độ, tạm dừng chờ đúng phím và lặp lại đoạn nhạc bạn muốn tập trung.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onLaunchPractice(selectedSong, 'practice', {
                speed,
                waitForKey,
                loopEnabled,
                loopStart,
                loopEnd: Math.max(loopStart + 2, loopEnd),
              })
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#06B6D4] text-[#090B12] hover:bg-[#22D3EE] transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Bắt đầu Luyện tập
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-white/10 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Tốc độ luyện tập</label>
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            >
              <option value={0.5}>0.5x (Rất chậm)</option>
              <option value={0.75}>0.75x (Chậm vừa)</option>
              <option value={1}>1.0x (Chuẩn)</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Điểm A (Giây bắt đầu)</label>
            <input
              type="number"
              min={0}
              max={Math.max(0, Math.floor(selectedSong.duration) - 2)}
              value={loopStart}
              onChange={(e) => setLoopStart(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Điểm B (Giây kết thúc)</label>
            <input
              type="number"
              min={loopStart + 2}
              max={Math.ceil(selectedSong.duration)}
              value={loopEnd}
              onChange={(e) =>
                setLoopEnd(
                  Math.min(Math.ceil(selectedSong.duration), Math.max(loopStart + 2, Number(e.target.value) || 10))
                )
              }
              className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 font-mono text-white"
            />
          </div>

          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={waitForKey}
                onChange={(e) => setWaitForKey(e.target.checked)}
                className="accent-[#06B6D4] w-4 h-4"
              />
              <span>Chờ bấm đúng phím mới chạy</span>
            </label>
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={loopEnabled}
                onChange={(e) => setLoopEnabled(e.target.checked)}
                className="accent-[#06B6D4] w-4 h-4"
              />
              <span>Tự động lặp lại đoạn A–B</span>
            </label>
          </div>
        </div>
      </div>

      {/* Other Modes Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">Mode 1 — Free Play (Tự do)</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Không chấm điểm, không giới hạn thời gian. Thích hợp thử hợp âm, bật nhạc nền và thu âm tự do.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchPractice(selectedSong, 'free')}
            className="w-full py-2 rounded-lg text-xs font-semibold bg-[#1B2132] text-white hover:bg-[#252D44] transition-colors"
          >
            Mở Tự do
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">Mode 2 — Falling Notes (Nốt rơi)</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Chơi trọn bài với thanh nốt rơi, giữ gợi ý phím và chấm điểm 5 tiêu chí kèm tốc độ linh hoạt.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchPractice(selectedSong, 'falling', { speed: 1 })}
            className="w-full py-2 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors"
          >
            Chơi Falling Notes
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">Mode 4 — Challenge (Thử thách)</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Tốc độ chuẩn 1.0x, ẩn ký hiệu chữ cái trên phím đàn để kiểm tra trí nhớ và ghi nhận thành tích.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchPractice(selectedSong, 'challenge', { speed: 1 })}
            className="w-full py-2 rounded-lg text-xs font-semibold bg-amber-500 text-[#090B12] hover:bg-amber-400 transition-colors"
          >
            Nhận Thử thách
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#121621] border border-[#06B6D4]/25 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-white">Mode 5 — Auto-Play (Tự chơi)</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Máy tính tự động đánh các phím đàn theo nốt nhạc và nhạc nền ở tốc độ bạn chọn để nghe mẫu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchPractice(selectedSong, 'autoplay', { speed })}
            className="w-full py-2 rounded-lg text-xs font-semibold bg-[#06B6D4] text-[#090B12] hover:bg-[#22D3EE] transition-colors"
          >
            Chạy Auto-Play
          </button>
        </div>
      </div>
    </div>
  );
};

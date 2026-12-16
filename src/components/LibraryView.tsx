import React, { useMemo, useState } from 'react';
import { Play, Edit3, Trash2, Upload, Search, Target, Bot } from 'lucide-react';
import { SongRecord } from '../types/piano';

interface LibraryViewProps {
  songs: SongRecord[];
  onPlaySong: (song: SongRecord) => void;
  onAutoPlaySong: (song: SongRecord) => void;
  onPracticeSong: (song: SongRecord) => void;
  onEditSong: (song: SongRecord) => void;
  onDeleteSong: (id: string) => void;
  onGoToUpload: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  songs,
  onPlaySong,
  onAutoPlaySong,
  onPracticeSong,
  onEditSong,
  onDeleteSong,
  onGoToUpload,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return songs.filter((s) => {
      if (difficultyFilter !== 'all' && s.difficulty !== difficultyFilter) return false;
      if (q && !s.title.toLowerCase().includes(q) && !s.author.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [songs, searchQuery, difficultyFilter]);

  const statusLabel = (st: SongRecord['analysisStatus']) => {
    switch (st) {
      case 'builtin':
        return 'Bài mẫu chuẩn';
      case 'midi_ready':
        return 'MIDI chuẩn';
      case 'dsp_ready':
        return 'Phân tích DSP';
      case 'edited':
        return 'Đã chỉnh nốt';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-6 max-w-6xl w-full mx-auto pb-20 md:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-white">Thư viện Bài hát</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Lưu trữ cục bộ bằng IndexedDB · Gồm bài tập mẫu hợp lệ và các bản nhạc bạn đã tải lên phân tích.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToUpload}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-4 h-4" />
          Tải nhạc mới
        </button>
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên bài hát hoặc tác giả..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#121621] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#8B5CF6]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121621] border border-white/10">
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'Cơ bản', label: 'Cơ bản' },
            { id: 'Trung bình', label: 'Trung bình' },
            { id: 'Nâng cao', label: 'Nâng cao' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDifficultyFilter(opt.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                difficultyFilter === opt.id
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Song Rows */}
      {filtered.length === 0 ? (
        <div className="p-12 rounded-xl bg-[#121621] border border-white/10 text-center space-y-3">
          <p className="text-sm font-medium text-white">Không tìm thấy bài hát phù hợp</p>
          <p className="text-xs text-slate-400">
            Thử đổi bộ lọc độ khó hoặc tải lên file MP3 / WAV / MIDI mới.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#121621] overflow-hidden divide-y divide-white/5">
          {filtered.map((song) => {
            const isBuiltin = song.id.startsWith('builtin-');
            return (
              <div
                key={song.id}
                className="p-4 lg:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-3">
                    <h3 className="text-sm font-semibold text-white truncate">{song.title}</h3>
                    {song.bestGrade && (
                      <span className="text-xs font-mono font-bold text-[#06B6D4] shrink-0">
                        Hạng {song.bestGrade} ({song.bestScore}/100)
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                    <span className="font-sans text-slate-300">{song.author}</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.bpm} BPM</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.noteCount} nốt</span>
                    <span aria-hidden="true">·</span>
                    <span>{Math.round(song.duration)}s</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{song.difficulty}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-slate-300">{statusLabel(song.analysisStatus)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Tin cậy {Math.round(song.avgConfidence * 100)}%</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlaySong(song)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Chơi
                  </button>
                  <button
                    type="button"
                    onClick={() => onAutoPlaySong(song)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#06B6D4]/15 text-[#06B6D4] border border-[#06B6D4]/30 hover:bg-[#06B6D4]/25 transition-colors whitespace-nowrap"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    Auto-Play
                  </button>
                  <button
                    type="button"
                    onClick={() => onPracticeSong(song)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44] transition-colors whitespace-nowrap"
                  >
                    <Target className="w-3.5 h-3.5 text-[#06B6D4]" />
                    Luyện đoạn
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditSong(song)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44] transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Chỉnh nốt
                  </button>
                  {!isBuiltin && (
                    <button
                      type="button"
                      onClick={() => onDeleteSong(song.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      aria-label={`Xóa ${song.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

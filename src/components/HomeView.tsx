import React from 'react';
import { Play, Upload, Library, BarChart3, Piano } from 'lucide-react';
import { NavTab, PerformanceSession, PlayMode, SongRecord } from '../types/piano';

interface HomeViewProps {
  songs: SongRecord[];
  sessions: PerformanceSession[];
  onNavigate: (tab: NavTab) => void;
  onStartMode: (song: SongRecord, mode: PlayMode) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  songs,
  sessions,
  onNavigate,
  onStartMode,
}) => {
  const scoredSessions = sessions.filter((s) => s.report);
  const avgScore =
    scoredSessions.length > 0
      ? Math.round(
          scoredSessions.reduce((acc, s) => acc + (s.report?.overallScore ?? 0), 0) /
            scoredSessions.length
        )
      : 0;
  const totalPlayMinutes = Math.round(
    sessions.reduce((acc, s) => acc + s.duration, 0) / 60
  );
  const defaultSong = songs[0];

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-8 max-w-6xl w-full mx-auto pb-20 md:pb-8">
      {/* Hero Studio Intro */}
      <section className="p-6 lg:p-8 rounded-xl bg-[#121621] border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl lg:text-3xl font-bold text-white tracking-tight text-balance">
            Không gian Luyện Đàn Piano Tương Tác &amp; Phân Tích Nhạc
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Chơi đàn trực tiếp trên bàn phím ảo mở rộng tới 5 quãng tám (61 phím C2–C7), tải nhạc lên để tách giai điệu cổ điển và hiện đại thành nốt trên Piano Roll, luyện tập theo nốt rơi đồng bộ và nhận báo cáo chấm điểm 5 tiêu chí.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('analyzer')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-[#1B2132] text-white hover:bg-[#252D44] border border-white/10 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4 text-[#06B6D4]" />
            Tải nhạc &amp; Phân tích
          </button>
          <button
            type="button"
            onClick={() => onNavigate('piano')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
          >
            <Piano className="w-4 h-4" />
            Vào phòng đàn ngay
          </button>
        </div>
      </section>

      {/* Real Usage Metrics from IndexedDB */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Bài hát trong thư viện</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {songs.length}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Lượt chơi &amp; ghi âm</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#06B6D4] mt-1">
            {sessions.length}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Điểm trung bình</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#8B5CF6] mt-1">
            {scoredSessions.length > 0 ? `${avgScore}/100` : '—'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Thời gian luyện tập</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {totalPlayMinutes} phút
          </p>
        </div>
      </section>

      {/* Quick Launch Modes */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">5 Chế độ Chơi &amp; Luyện đàn</h2>
          <button
            type="button"
            onClick={() => onNavigate('practice')}
            className="text-xs font-medium text-[#06B6D4] hover:underline"
          >
            Tùy chỉnh đoạn tập →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {(
            [
              {
                mode: 'free' as PlayMode,
                title: '1. Tự do (Free Play)',
                desc: 'Chơi hợp âm đa âm, bật nhạc nền Studio Chill và ghi âm tự do.',
              },
              {
                mode: 'falling' as PlayMode,
                title: '2. Nốt rơi (Falling Notes)',
                desc: 'Đánh đúng phím khi nốt chạm đường đánh dấu, chấm điểm trực tiếp.',
              },
              {
                mode: 'practice' as PlayMode,
                title: '3. Luyện tập (Practice)',
                desc: 'Giảm tốc độ, lặp đoạn A–B hoặc chờ đúng phím để tập đoạn khó.',
              },
              {
                mode: 'challenge' as PlayMode,
                title: '4. Thử thách (Challenge)',
                desc: 'Tốc độ chuẩn 1.0x, ẩn gợi ý phím và lưu xếp hạng S–D.',
              },
              {
                mode: 'autoplay' as PlayMode,
                title: '5. Auto-Play (Tự chơi)',
                desc: 'Máy tính tự động đánh phím theo giai điệu kết hợp nhạc nền.',
              },
            ]
          ).map((item) => (
            <button
              key={item.mode}
              type="button"
              onClick={() => defaultSong && onStartMode(defaultSong, item.mode)}
              className="text-left p-4 rounded-xl bg-[#121621] border border-white/10 hover:border-[#8B5CF6]/50 transition-colors flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06B6D4]">
                <Play className="w-3.5 h-3.5" />
                Mở chế độ này
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Quick Shortcuts */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Thư viện bài hát đã phân tích</h3>
            <p className="text-xs text-slate-400 mt-1">
              Quản lý bài tập, chỉnh sửa nốt sai trên Piano Roll hoặc phân tích lại file nhạc.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('library')}
            className="p-2.5 rounded-lg bg-[#1B2132] text-[#06B6D4] hover:bg-[#252D44] shrink-0"
            aria-label="Mở thư viện"
          >
            <Library className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Thống kê &amp; Bản ghi âm</h3>
            <p className="text-xs text-slate-400 mt-1">
              Nghe lại các bản thu WAV, xem biểu đồ đoạn mắc lỗi và tải xuống thiết bị.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('statistics')}
            className="p-2.5 rounded-lg bg-[#1B2132] text-[#8B5CF6] hover:bg-[#252D44] shrink-0"
            aria-label="Mở thống kê"
          >
            <BarChart3 className="w-5 h-5" />
          </button>
        </div>
      </section>
    </div>
  );
};

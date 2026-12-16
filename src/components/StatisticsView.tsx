import React, { useEffect, useMemo, useState } from 'react';
import { Download, Play, Trash2, FileJson, ChevronDown, ChevronUp } from 'lucide-react';
import { PerformanceSession } from '../types/piano';

interface StatisticsViewProps {
  sessions: PerformanceSession[];
  onReplayNotesOnPiano: (session: PerformanceSession) => void;
  onDeleteSession: (id: string) => void;
}

export const StatisticsView: React.FC<StatisticsViewProps> = ({
  sessions,
  onReplayNotesOnPiano,
  onDeleteSession,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create and revoke Blob URLs safely
  const audioUrlMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      if (s.audioBlob) {
        map.set(s.id, URL.createObjectURL(s.audioBlob));
      }
    }
    return map;
  }, [sessions]);

  useEffect(() => {
    return () => {
      audioUrlMap.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [audioUrlMap]);

  const scoredSessions = useMemo(
    () => sessions.filter((s) => s.report),
    [sessions]
  );

  const avgPitch = useMemo(() => {
    if (scoredSessions.length === 0) return 0;
    return Math.round(
      scoredSessions.reduce((a, s) => a + (s.report?.pitchAccuracy ?? 0), 0) /
        scoredSessions.length
    );
  }, [scoredSessions]);

  const avgTiming = useMemo(() => {
    if (scoredSessions.length === 0) return 0;
    return Math.round(
      scoredSessions.reduce((a, s) => a + (s.report?.timingAccuracy ?? 0), 0) /
        scoredSessions.length
    );
  }, [scoredSessions]);

  const avgRhythm = useMemo(() => {
    if (scoredSessions.length === 0) return 0;
    return Math.round(
      scoredSessions.reduce((a, s) => a + (s.report?.rhythmAccuracy ?? 0), 0) /
        scoredSessions.length
    );
  }, [scoredSessions]);

  const handleDownloadWav = (session: PerformanceSession) => {
    const url = audioUrlMap.get(session.id);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    const ext = session.audioBlob?.type.includes('wav') ? 'wav' : 'webm';
    a.download = `${session.songTitle.replace(/[^a-zA-Z0-9\u00C0-\u024F\s-_]/g, '').trim() || 'piano-session'}.${ext}`;
    a.click();
  };

  const handleDownloadMidiJson = (session: PerformanceSession) => {
    const blob = new Blob([JSON.stringify(session.playedNotes, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.songTitle.replace(/[^a-zA-Z0-9\u00C0-\u024F\s-_]/g, '').trim() || 'piano-notes'}-midi.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatDate = (ts: number) =>
    new Date(ts).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-6 max-w-6xl w-full mx-auto pb-20 md:pb-8">
      <div className="border-b border-white/10 pb-4">
        <h1 className="text-xl lg:text-2xl font-bold text-white">
          Thống kê &amp; Quản lý Bản ghi âm
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Theo dõi độ chính xác Pitch / Timing / Rhythm qua từng buổi tập, nghe lại bản ghi WAV và xuất dữ liệu nốt MIDI.
        </p>
      </div>

      {/* Aggregate KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Tổng số phiên đã lưu</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
            {sessions.length}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Pitch Accuracy TB</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {scoredSessions.length > 0 ? `${avgPitch}%` : '—'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Timing Accuracy TB</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#06B6D4] mt-1">
            {scoredSessions.length > 0 ? `${avgTiming}%` : '—'}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-[#121621] border border-white/10">
          <p className="text-xs text-slate-400">Rhythm Accuracy TB</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#8B5CF6] mt-1">
            {scoredSessions.length > 0 ? `${avgRhythm}%` : '—'}
          </p>
        </div>
      </div>

      {/* Score Trend Bar Chart */}
      {scoredSessions.length > 0 && (
        <div className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-white">
            Xu hướng điểm tổng thể gần đây (Overall Score /100)
          </h2>
          <div className="flex items-end gap-2.5 h-32 pt-2">
            {scoredSessions
              .slice(0, 14)
              .reverse()
              .map((s) => {
                const score = s.report?.overallScore ?? 0;
                return (
                  <div
                    key={s.id}
                    className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                    title={`${s.songTitle}: ${score}/100 (Hạng ${s.report?.grade})`}
                  >
                    <span className="text-[10px] font-mono tabular-nums text-slate-300">
                      {score}
                    </span>
                    <div className="w-full flex-1 flex items-end bg-[#090B12] rounded-t overflow-hidden">
                      <div
                        style={{ height: `${Math.max(8, score)}%` }}
                        className="w-full bg-gradient-to-t from-[#8B5CF6] to-[#06B6D4] rounded-t"
                      />
                    </div>
                    <span className="text-[10px] font-mono text-slate-500">
                      {s.report?.grade}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Sessions & Recordings List */}
      {sessions.length === 0 ? (
        <div className="p-12 rounded-xl bg-[#121621] border border-white/10 text-center space-y-2">
          <p className="text-sm font-medium text-white">Chưa có dữ liệu chơi đàn hoặc bản ghi âm nào</p>
          <p className="text-xs text-slate-400">
            Hãy chơi thử một bài hát ở chế độ Nốt rơi / Thử thách hoặc nhấn Ghi âm trong phòng tập để lưu kết quả.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => {
            const url = audioUrlMap.get(s.id);
            const isExpanded = expandedId === s.id;
            return (
              <div
                key={s.id}
                className="p-4 lg:p-5 rounded-xl bg-[#121621] border border-white/10 space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-3">
                      <h3 className="text-sm font-semibold text-white truncate">
                        {s.songTitle}
                      </h3>
                      {s.report && (
                        <span className="text-xs font-mono font-bold text-[#06B6D4] shrink-0">
                          Hạng {s.report.grade} · {s.report.overallScore}/100
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                      <span>{formatDate(s.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans capitalize">Chế độ: {s.mode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{s.duration}s</span>
                      <span aria-hidden="true">·</span>
                      <span>{s.playedNotes.length} nốt đã nhấn</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {s.playedNotes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onReplayNotesOnPiano(s)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-white hover:bg-[#252D44] transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 text-[#06B6D4]" />
                        Phát lại trên đàn
                      </button>
                    )}

                    {url && (
                      <button
                        type="button"
                        onClick={() => handleDownloadWav(s)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Tải WAV
                      </button>
                    )}

                    {s.playedNotes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleDownloadMidiJson(s)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B2132] text-slate-200 hover:bg-[#252D44] transition-colors whitespace-nowrap"
                      >
                        <FileJson className="w-3.5 h-3.5" />
                        Dữ liệu MIDI
                      </button>
                    )}

                    {s.report && (
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#090B12] text-slate-300 hover:text-white border border-white/10"
                      >
                        Chi tiết
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteSession(s.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      aria-label={`Xóa phiên ${s.songTitle}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {url && <audio controls src={url} className="w-full h-9 opacity-90" />}

                {isExpanded && s.report && (
                  <div className="pt-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-[#090B12]">
                      <p className="text-slate-400">Pitch Accuracy</p>
                      <p className="font-mono font-bold text-emerald-400 text-sm mt-0.5">
                        {s.report.pitchAccuracy}%
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#090B12]">
                      <p className="text-slate-400">Timing Accuracy</p>
                      <p className="font-mono font-bold text-[#06B6D4] text-sm mt-0.5">
                        {s.report.timingAccuracy}%
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#090B12]">
                      <p className="text-slate-400">Rhythm Accuracy</p>
                      <p className="font-mono font-bold text-[#8B5CF6] text-sm mt-0.5">
                        {s.report.rhythmAccuracy}%
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#090B12]">
                      <p className="text-slate-400">Hoàn thành</p>
                      <p className="font-mono font-bold text-white text-sm mt-0.5">
                        {s.report.correctNotes}/{s.report.totalNotes} ({s.report.noteCompletion}%)
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#090B12]">
                      <p className="text-slate-400">Consistency</p>
                      <p className="font-mono font-bold text-white text-sm mt-0.5">
                        {s.report.consistency}%
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

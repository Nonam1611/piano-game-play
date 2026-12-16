import React from 'react';
import { RotateCcw, Target, X } from 'lucide-react';
import { EvaluationReport, SongRecord } from '../types/piano';

interface ResultModalProps {
  isOpen: boolean;
  song: SongRecord;
  report: EvaluationReport | null;
  onReplay: () => void;
  onPracticeWeakSegment: (startSec: number, endSec: number) => void;
  onClose: () => void;
}

export const ResultModal: React.FC<ResultModalProps> = ({
  isOpen,
  song,
  report,
  onReplay,
  onPracticeWeakSegment,
  onClose,
}) => {
  if (!isOpen || !report) return null;

  const gradeColor =
    report.grade === 'S'
      ? 'text-[#06B6D4]'
      : report.grade === 'A'
      ? 'text-emerald-400'
      : report.grade === 'B'
      ? 'text-[#8B5CF6]'
      : report.grade === 'C'
      ? 'text-amber-400'
      : 'text-rose-400';

  const timingTendency =
    Math.abs(report.avgTimingOffsetMs) < 12
      ? 'Chuẩn nhịp'
      : report.avgTimingOffsetMs < 0
      ? `Hơi sớm (${report.avgTimingOffsetMs}ms)`
      : `Hơi trễ (+${report.avgTimingOffsetMs}ms)`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-modal-title"
    >
      <div className="w-full max-w-2xl bg-[#121621] border border-white/10 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-400">Báo cáo Chấm điểm 5 Tiêu chí</p>
            <h2 id="result-modal-title" className="text-lg font-bold text-white truncate">
              {song.title}
            </h2>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <span className={`text-4xl font-bold font-mono ${gradeColor}`}>{report.grade}</span>
              <p className="text-xs font-mono text-slate-300 tabular-nums">
                {report.overallScore}/100 điểm
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              aria-label="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Summary Table (exact spec breakdown) */}
          <div className="rounded-lg border border-white/10 bg-[#090B12] overflow-hidden">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-white/5">
                <tr>
                  <td className="px-4 py-2.5 text-slate-400">Tổng số nốt tham chiếu</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-white">
                    {report.totalNotes}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 border-l border-white/5">
                    Pitch Accuracy (Cao độ)
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-400">
                    {report.pitchAccuracy}%
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-slate-400">Nốt chính xác</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-400">
                    {report.correctNotes}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 border-l border-white/5">
                    Timing Accuracy (Thời điểm)
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#06B6D4]">
                    {report.timingAccuracy}% · {timingTendency}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-slate-400">Nốt nhấn sai</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-amber-400">
                    {report.wrongNotes}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 border-l border-white/5">
                    Rhythm Accuracy (Trường độ)
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#8B5CF6]">
                    {report.rhythmAccuracy}%
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-slate-400">Nốt bỏ lỡ</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-400">
                    {report.missedNotes}
                  </td>
                  <td className="px-4 py-2.5 text-slate-400 border-l border-white/5">
                    Consistency (Độ ổn định)
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-white">
                    {report.consistency}% · Combo {report.maxCombo}x
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Segment Error Distribution Chart */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Biểu đồ độ chính xác &amp; đoạn hay mắc lỗi
              </span>
              <span className="text-slate-400">
                Độ hoàn thành bài: <strong className="font-mono text-white">{report.noteCompletion}%</strong>
              </span>
            </div>

            <div className="p-4 rounded-lg bg-[#090B12] border border-white/10">
              <div className="flex items-end gap-2 h-28">
                {report.segments.map((seg) => {
                  const isWeak =
                    report.weakestSegment?.segmentIndex === seg.segmentIndex;
                  return (
                    <div
                      key={seg.segmentIndex}
                      className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
                      title={`Đoạn ${seg.startTime}s–${seg.endTime}s: ${seg.accuracy}% (${seg.errorCount} lỗi)`}
                    >
                      <span className="text-[10px] font-mono tabular-nums text-slate-400">
                        {seg.accuracy}%
                      </span>
                      <div className="w-full flex-1 flex items-end bg-white/[0.03] rounded-t overflow-hidden">
                        <div
                          style={{ height: `${Math.max(8, seg.accuracy)}%` }}
                          className={`w-full rounded-t transition-all ${
                            isWeak
                              ? 'bg-rose-500'
                              : seg.accuracy >= 85
                              ? 'bg-emerald-500/80'
                              : seg.accuracy >= 65
                              ? 'bg-[#06B6D4]/80'
                              : 'bg-amber-500/80'
                          }`}
                        />
                      </div>
                      <span className="text-[9px] font-mono text-slate-500">
                        {Math.round(seg.startTime)}s
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {report.weakestSegment && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs">
                <span className="text-rose-200">
                  Đề xuất luyện lại đoạn{' '}
                  <strong className="font-mono text-white">
                    {report.weakestSegment.startTime}s – {report.weakestSegment.endTime}s
                  </strong>{' '}
                  ({report.weakestSegment.errorCount} lỗi · {report.weakestSegment.accuracy}% chính xác)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onPracticeWeakSegment(
                      Math.max(0, report.weakestSegment!.startTime - 0.5),
                      report.weakestSegment!.endTime + 0.5
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-rose-500 text-white hover:bg-rose-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <Target className="w-3.5 h-3.5" />
                  Luyện lại đoạn này
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#090B12] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={onReplay}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Chơi lại
          </button>
        </div>
      </div>
    </div>
  );
};

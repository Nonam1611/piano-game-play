import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Sliders,
  AlertCircle,
  Save,
  Play,
  Cpu,
  RefreshCw,
} from 'lucide-react';
import { AnalysisSensitivity, NoteEvent, SongRecord } from '../types/piano';
import {
  analyzeUploadedFile,
  decodeAudioBlob,
  estimateDifficulty,
  extractSongFromAudioBuffer,
  inferChordsFromNotes,
} from '../utils/melodyAnalyzer';
import { getAiAmtCapabilities } from '../utils/aiAmtAdapter';
import { audioEngine } from '../utils/audioEngine';
import { PianoRollEditor } from './PianoRollEditor';

interface AnalyzerViewProps {
  activeDraftSong: SongRecord | null;
  onSaveToLibrary: (song: SongRecord) => Promise<void>;
  onStartPlayingSong: (song: SongRecord) => Promise<void>;
}

export const AnalyzerView: React.FC<AnalyzerViewProps> = ({
  activeDraftSong,
  onSaveToLibrary,
  onStartPlayingSong,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<AnalysisSensitivity>('balanced');
  const [draftSong, setDraftSong] = useState<SongRecord | null>(activeDraftSong);
  const [cachedBuffer, setCachedBuffer] = useState<AudioBuffer | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const aiAmt = useMemo(() => getAiAmtCapabilities(), []);

  // Sync when opening a song from Library to edit/re-analyze
  React.useEffect(() => {
    if (activeDraftSong) {
      setDraftSong(activeDraftSong);
      setCachedBuffer(null);
      setSavedNotice(false);
    }
  }, [activeDraftSong]);

  const handleFile = async (file: File) => {
    void audioEngine.unlock();
    setErrorMsg(null);
    setSavedNotice(false);
    setIsAnalyzing(true);
    try {
      const { song, audioBuffer } = await analyzeUploadedFile(file, sensitivity);
      setDraftSong(song);
      setCachedBuffer(audioBuffer ?? null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể giải mã file này. Hỗ trợ MP3, WAV, M4A, FLAC, OGG và MIDI.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleReAnalyze = async (nextSens: AnalysisSensitivity) => {
    void audioEngine.unlock();
    setSensitivity(nextSens);
    if (!draftSong) return;
    if (!cachedBuffer && !draftSong.audioBlob) return;

    setIsAnalyzing(true);
    setErrorMsg(null);
    try {
      const buf = cachedBuffer ?? (await decodeAudioBlob(draftSong.audioBlob!));
      if (!cachedBuffer) setCachedBuffer(buf);
      const updated = await extractSongFromAudioBuffer(
        buf,
        draftSong.title,
        nextSens,
        draftSong.audioBlob
      );
      setDraftSong({
        ...updated,
        id: draftSong.id,
        author: draftSong.author,
        bestScore: draftSong.bestScore,
        bestGrade: draftSong.bestGrade,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi khi phân tích lại.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleNotesEdited = (nextNotes: NoteEvent[]) => {
    if (!draftSong) return;
    const lastEnd =
      nextNotes.length > 0
        ? Math.max(...nextNotes.map((n) => n.startTime + n.duration)) + 1.5
        : draftSong.duration;
    const avgConf =
      nextNotes.length > 0
        ? Number(
            (nextNotes.reduce((s, n) => s + n.confidence, 0) / nextNotes.length).toFixed(2)
          )
        : 0;
    setDraftSong({
      ...draftSong,
      notes: nextNotes,
      noteCount: nextNotes.length,
      duration: Number(Math.max(draftSong.duration, lastEnd).toFixed(2)),
      difficulty: estimateDifficulty(nextNotes, lastEnd),
      analysisStatus: 'edited',
      avgConfidence: avgConf,
      chords: inferChordsFromNotes(nextNotes),
    });
    setSavedNotice(false);
  };

  const handleSave = async () => {
    if (!draftSong) return;
    await onSaveToLibrary(draftSong);
    setSavedNotice(true);
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 lg:p-8 space-y-6 max-w-6xl w-full mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-white">
            Phân tích Nhạc &amp; Biên tập Piano Roll
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Tải file âm thanh hoặc MIDI để chuyển đổi thành nốt Piano, kiểm tra độ tin cậy và chỉnh sửa trước khi tập.
          </p>
        </div>

        {/* Honest AI AMT Boundary Status */}
        <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-[#121621] border border-white/10 text-xs text-slate-300 max-w-md">
          <Cpu className="w-4 h-4 text-[#8B5CF6] shrink-0" />
          <span>
            <strong className="text-white">{aiAmt.providerName}:</strong> Dùng Web Audio DSP &amp; MIDI cục bộ
          </span>
        </div>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-xl border border-dashed p-7 text-center transition-colors ${
          isDragging
            ? 'border-[#8B5CF6] bg-[#8B5CF6]/10'
            : 'border-white/15 bg-[#121621] hover:border-white/30'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.flac,.ogg,.mid,.midi,audio/*,audio/midi"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = '';
          }}
        />
        <div className="mx-auto w-11 h-11 rounded-lg bg-[#1B2132] flex items-center justify-center text-[#06B6D4] mb-3">
          {isAnalyzing ? <Sliders className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
        </div>
        <p className="text-sm font-semibold text-white">
          {isAnalyzing
            ? 'Đang giải mã sóng âm, lọc dải giai điệu và ước lượng cao độ...'
            : 'Kéo thả file nhạc vào đây hoặc bấm để chọn file'}
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Hỗ trợ MP3, WAV, M4A, FLAC, OGG và MIDI (.mid) · Xử lý trực tiếp trên trình duyệt
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Analyzed Result & Piano Roll Editor */}
      {draftSong && (
        <div className="space-y-5">
          {/* Metadata & Controls Row */}
          <div className="p-5 rounded-xl bg-[#121621] border border-white/10 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tên bài hát</label>
                <input
                  type="text"
                  value={draftSong.title}
                  onChange={(e) => setDraftSong({ ...draftSong, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tác giả / Nguồn</label>
                <input
                  type="text"
                  value={draftSong.author}
                  onChange={(e) => setDraftSong({ ...draftSong, author: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 text-sm text-white focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nhịp độ (BPM)</label>
                <input
                  type="number"
                  min={40}
                  max={220}
                  value={draftSong.bpm}
                  onChange={(e) =>
                    setDraftSong({ ...draftSong, bpm: Math.max(40, Math.min(220, Number(e.target.value) || 110)) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#090B12] border border-white/10 text-sm font-mono text-white focus:outline-none focus:border-[#8B5CF6]"
                />
              </div>
            </div>

            {/* Clean unboxed metrics */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/10 text-xs">
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-300">
                <span>{draftSong.noteCount} nốt</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>{Math.round(draftSong.duration)}s</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>Độ khó: {draftSong.difficulty}</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span
                  className={
                    draftSong.avgConfidence >= 0.78
                      ? 'text-emerald-400'
                      : draftSong.avgConfidence >= 0.62
                      ? 'text-cyan-400'
                      : 'text-amber-400'
                  }
                >
                  Độ tin cậy TB: {Math.round(draftSong.avgConfidence * 100)}%
                </span>
                {draftSong.chords && draftSong.chords.length > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-slate-400 font-sans">
                      Hợp âm gợi ý:{' '}
                      <span className="font-mono text-white">
                        {draftSong.chords.slice(0, 6).map((c) => c.label).join(' → ')}
                      </span>
                    </span>
                  </>
                )}
              </div>

              {(cachedBuffer || draftSong.audioBlob) && (
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090B12] border border-white/10">
                  <RefreshCw className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-1" />
                  {(
                    [
                      { id: 'melody', label: 'Giai điệu chính' },
                      { id: 'balanced', label: 'Cân bằng' },
                      { id: 'detailed', label: 'Chi tiết' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleReAnalyze(opt.id)}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                        sensitivity === opt.id
                          ? 'bg-[#8B5CF6] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Interactive Piano Roll */}
          <PianoRollEditor
            notes={draftSong.notes}
            duration={draftSong.duration}
            bpm={draftSong.bpm}
            onChangeNotes={handleNotesEdited}
          />

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-400">
              Các thanh màu vàng hổ phách là nốt có độ tin cậy thấp (&lt;68%), bạn có thể xóa hoặc chỉnh lại vị trí ngay trên Piano Roll.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#1B2132] text-white hover:bg-[#252D44] border border-white/10 transition-colors whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5 text-[#06B6D4]" />
                {savedNotice ? 'Đã lưu vào Thư viện' : 'Lưu vào Thư viện'}
              </button>
              <button
                type="button"
                onClick={() => void onStartPlayingSong(draftSong)}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                START — Chơi bài này
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

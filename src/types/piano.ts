export type NavTab =
  | 'home'
  | 'piano'
  | 'analyzer'
  | 'library'
  | 'practice'
  | 'statistics'
  | 'settings';

export type KeyboardRangeId = '2oct' | '3oct' | '4oct' | '5oct';

export type InstrumentType = 'grand' | 'electric' | 'musicbox';

export type PlayMode = 'free' | 'falling' | 'practice' | 'challenge' | 'autoplay';

export type BackgroundMusicMode = 'off' | 'accompaniment' | 'ambient' | 'original';

export type GamePhase = 'idle' | 'playing' | 'paused' | 'finished';

export type RecordingState = 'idle' | 'recording' | 'paused';

export type JudgmentTier = 'perfect' | 'good' | 'ok' | 'miss' | 'wrong';

export type AnalysisSensitivity = 'melody' | 'balanced' | 'detailed';

export type AnalysisStatus = 'builtin' | 'dsp_ready' | 'midi_ready' | 'edited';

export type DifficultyLevel = 'Cơ bản' | 'Trung bình' | 'Nâng cao';

export interface KeyConfig {
  pitch: number; // MIDI 36..96
  noteName: string; // e.g., "C2", "C#4", "C7"
  isBlack: boolean;
  frequency: number;
  whiteIndex: number;
  xPercent: number;
  widthPercent: number;
}

export interface KeyboardRangeConfig {
  id: KeyboardRangeId;
  label: string;
  shortLabel: string;
  minMidi: number;
  maxMidi: number;
  totalKeys: number;
  whiteCount: number;
}

/** Map from base MIDI pitch (e.g. 60..88) -> KeyboardEvent.code (e.g. "KeyZ", "Digit2") */
export type KeyMapping = Record<number, string>;

export interface NoteEvent {
  id: string;
  pitch: number; // MIDI pitch 36..96
  noteName: string; // e.g., "C4"
  startTime: number; // seconds
  duration: number; // seconds
  velocity: number; // 0..1
  confidence: number; // 0..1
  // Runtime falling-note playback state (not persisted)
  hit?: boolean;
  missed?: boolean;
  judgment?: JudgmentTier;
}

export interface ChordAnnotation {
  time: number;
  label: string;
}

export interface SongRecord {
  id: string;
  title: string;
  author: string;
  duration: number;
  bpm: number;
  noteCount: number;
  difficulty: DifficultyLevel;
  createdAt: number;
  analysisStatus: AnalysisStatus;
  avgConfidence: number; // 0..1
  notes: NoteEvent[];
  chords?: ChordAnnotation[];
  audioBlob?: Blob;
  audioLeadOffset?: number;
  waveformPeaks?: number[];
  bestScore?: number;
  bestGrade?: 'S' | 'A' | 'B' | 'C' | 'D';
}

export interface PlayedNote {
  id: string;
  pitch: number;
  noteName: string;
  startTime: number; // seconds relative to song or recording start
  endTime: number;
  duration: number;
  velocity: number;
  matchedNoteId?: string;
  timingErrorMs?: number;
  judgment?: JudgmentTier;
}

export interface SegmentErrorStat {
  segmentIndex: number;
  startTime: number;
  endTime: number;
  totalNotes: number;
  correctNotes: number;
  errorCount: number;
  accuracy: number; // 0..100
}

export interface EvaluationReport {
  totalNotes: number;
  correctNotes: number;
  wrongNotes: number;
  missedNotes: number;
  pitchAccuracy: number; // 0..100
  timingAccuracy: number; // 0..100
  rhythmAccuracy: number; // 0..100
  noteCompletion: number; // 0..100
  consistency: number; // 0..100
  overallScore: number; // 0..100
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  avgTimingOffsetMs: number;
  maxCombo: number;
  segments: SegmentErrorStat[];
  weakestSegment?: SegmentErrorStat;
}

export interface PerformanceSession {
  id: string;
  songId: string;
  songTitle: string;
  mode: PlayMode;
  createdAt: number;
  duration: number;
  playedNotes: PlayedNote[];
  audioBlob?: Blob;
  report?: EvaluationReport;
}

export interface GradeThresholds {
  S: number;
  A: number;
  B: number;
  C: number;
}

export interface TimingTolerances {
  perfectMs: number;
  goodMs: number;
  okMs: number;
}

export interface UserSettings {
  id: 'default';
  keyboardRange: KeyboardRangeId;
  keyboardOctaveShift: number;
  keyMapping: KeyMapping;
  gradeThresholds: GradeThresholds;
  tolerances: TimingTolerances;
  instrument: InstrumentType;
  volume: number;
  metronomeEnabled: boolean;
  showKeyLabels: boolean;
}

export interface LiveScoreState {
  points: number;
  combo: number;
  maxCombo: number;
  perfect: number;
  good: number;
  ok: number;
  miss: number;
  wrongKey: number;
  totalNotes: number;
}

export interface JudgmentFeedback {
  id: string;
  tier: JudgmentTier;
  label: string;
  points: number;
  xPercent: number;
  createdAt: number;
}

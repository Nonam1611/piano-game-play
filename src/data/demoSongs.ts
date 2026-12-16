import { DifficultyLevel, NoteEvent, SongRecord } from '../types/piano';
import { midiToName } from '../utils/musicTheory';
import { estimateDifficulty, inferChordsFromNotes } from '../utils/melodyAnalyzer';

interface RawTuple {
  pitch: number;
  beat: number;
  len: number;
}

function buildPublicDomainSong(
  id: string,
  title: string,
  author: string,
  bpm: number,
  tuples: RawTuple[],
  overrideDifficulty?: DifficultyLevel
): SongRecord {
  const secPerBeat = 60 / bpm;
  const leadIn = 1.4;
  const notes: NoteEvent[] = tuples.map((t, idx) => ({
    id: `${id}-${idx}`,
    pitch: t.pitch,
    noteName: midiToName(t.pitch),
    startTime: Number((leadIn + t.beat * secPerBeat).toFixed(3)),
    duration: Number(Math.max(0.15, t.len * secPerBeat * 0.88).toFixed(3)),
    velocity: 0.84,
    confidence: 1.0,
  }));

  const last = notes[notes.length - 1];
  const duration = last ? Number((last.startTime + last.duration + 1.5).toFixed(2)) : 10;

  return {
    id,
    title,
    author,
    duration,
    bpm,
    noteCount: notes.length,
    difficulty: overrideDifficulty ?? estimateDifficulty(notes, duration),
    createdAt: 1700000000000 + tuples.length,
    analysisStatus: 'builtin',
    avgConfidence: 1.0,
    notes,
    chords: inferChordsFromNotes(notes),
  };
}

/**
 * Curated public-domain classical works and original finger-training exercises
 * (no copyrighted commercial music).
 */
export const STARTER_SONGS: SongRecord[] = [
  buildPublicDomainSong(
    'builtin-c-major-warmup',
    'Khởi động Gam Đô Trưởng & Hợp âm rải',
    'Bài tập kỹ thuật cơ bản',
    100,
    [
      { pitch: 60, beat: 0, len: 1 }, { pitch: 62, beat: 1, len: 1 },
      { pitch: 64, beat: 2, len: 1 }, { pitch: 65, beat: 3, len: 1 },
      { pitch: 67, beat: 4, len: 1 }, { pitch: 69, beat: 5, len: 1 },
      { pitch: 71, beat: 6, len: 1 }, { pitch: 72, beat: 7, len: 1.5 },
      // C Major chord simultaneous
      { pitch: 60, beat: 9, len: 2 }, { pitch: 64, beat: 9, len: 2 }, { pitch: 67, beat: 9, len: 2 },
      // Descending scale
      { pitch: 72, beat: 12, len: 1 }, { pitch: 71, beat: 13, len: 1 },
      { pitch: 69, beat: 14, len: 1 }, { pitch: 67, beat: 15, len: 1 },
      { pitch: 65, beat: 16, len: 1 }, { pitch: 64, beat: 17, len: 1 },
      { pitch: 62, beat: 18, len: 1 }, { pitch: 60, beat: 19, len: 2 },
      // F Major & G Major arpeggios
      { pitch: 65, beat: 21, len: 1 }, { pitch: 69, beat: 22, len: 1 }, { pitch: 72, beat: 23, len: 1 },
      { pitch: 67, beat: 24, len: 1 }, { pitch: 71, beat: 25, len: 1 }, { pitch: 74, beat: 26, len: 1 },
      { pitch: 72, beat: 27, len: 2 }, { pitch: 60, beat: 27, len: 2 },
    ],
    'Cơ bản'
  ),
  buildPublicDomainSong(
    'builtin-twinkle',
    'Twinkle Twinkle Little Star',
    'Dân ca cổ điển (Public Domain)',
    104,
    [
      { pitch: 60, beat: 0, len: 1 }, { pitch: 60, beat: 1, len: 1 },
      { pitch: 67, beat: 2, len: 1 }, { pitch: 67, beat: 3, len: 1 },
      { pitch: 69, beat: 4, len: 1 }, { pitch: 69, beat: 5, len: 1 },
      { pitch: 67, beat: 6, len: 2 },
      { pitch: 65, beat: 8, len: 1 }, { pitch: 65, beat: 9, len: 1 },
      { pitch: 64, beat: 10, len: 1 }, { pitch: 64, beat: 11, len: 1 },
      { pitch: 62, beat: 12, len: 1 }, { pitch: 62, beat: 13, len: 1 },
      { pitch: 60, beat: 14, len: 2 },

      { pitch: 67, beat: 16, len: 1 }, { pitch: 67, beat: 17, len: 1 },
      { pitch: 65, beat: 18, len: 1 }, { pitch: 65, beat: 19, len: 1 },
      { pitch: 64, beat: 20, len: 1 }, { pitch: 64, beat: 21, len: 1 },
      { pitch: 62, beat: 22, len: 2 },
      { pitch: 67, beat: 24, len: 1 }, { pitch: 67, beat: 25, len: 1 },
      { pitch: 65, beat: 26, len: 1 }, { pitch: 65, beat: 27, len: 1 },
      { pitch: 64, beat: 28, len: 1 }, { pitch: 64, beat: 29, len: 1 },
      { pitch: 62, beat: 30, len: 2 },

      { pitch: 60, beat: 32, len: 1 }, { pitch: 60, beat: 33, len: 1 },
      { pitch: 67, beat: 34, len: 1 }, { pitch: 67, beat: 35, len: 1 },
      { pitch: 69, beat: 36, len: 1 }, { pitch: 69, beat: 37, len: 1 },
      { pitch: 67, beat: 38, len: 2 },
      { pitch: 65, beat: 40, len: 1 }, { pitch: 65, beat: 41, len: 1 },
      { pitch: 64, beat: 42, len: 1 }, { pitch: 64, beat: 43, len: 1 },
      { pitch: 62, beat: 44, len: 1 }, { pitch: 62, beat: 45, len: 1 },
      { pitch: 60, beat: 46, len: 2 },
    ],
    'Cơ bản'
  ),
  buildPublicDomainSong(
    'builtin-fur-elise',
    'Für Elise (Piano 2 tay mở đầu)',
    'Ludwig van Beethoven (Public Domain)',
    118,
    [
      { pitch: 76, beat: 0, len: 0.5 }, { pitch: 75, beat: 0.5, len: 0.5 },
      { pitch: 76, beat: 1, len: 0.5 }, { pitch: 75, beat: 1.5, len: 0.5 },
      { pitch: 76, beat: 2, len: 0.5 }, { pitch: 71, beat: 2.5, len: 0.5 },
      { pitch: 74, beat: 3, len: 0.5 }, { pitch: 72, beat: 3.5, len: 0.5 },
      // Bar 1 Am bass + melody
      { pitch: 45, beat: 4, len: 0.5 }, { pitch: 69, beat: 4, len: 1.5 },
      { pitch: 52, beat: 4.5, len: 0.5 }, { pitch: 57, beat: 5, len: 0.5 },
      { pitch: 60, beat: 5.5, len: 0.5 }, { pitch: 64, beat: 6, len: 0.5 },
      { pitch: 69, beat: 6.5, len: 0.5 },
      // Bar 2 E7 bass + melody
      { pitch: 40, beat: 7, len: 0.5 }, { pitch: 71, beat: 7, len: 1.5 },
      { pitch: 52, beat: 7.5, len: 0.5 }, { pitch: 56, beat: 8, len: 0.5 },
      { pitch: 64, beat: 8.5, len: 0.5 }, { pitch: 68, beat: 9, len: 0.5 },
      { pitch: 71, beat: 9.5, len: 0.5 },
      // Bar 3 Am bass + melody
      { pitch: 45, beat: 10, len: 0.5 }, { pitch: 72, beat: 10, len: 1.5 },
      { pitch: 52, beat: 10.5, len: 0.5 }, { pitch: 57, beat: 11, len: 0.5 },

      { pitch: 64, beat: 11.5, len: 0.5 },
      { pitch: 76, beat: 12, len: 0.5 }, { pitch: 75, beat: 12.5, len: 0.5 },
      { pitch: 76, beat: 13, len: 0.5 }, { pitch: 75, beat: 13.5, len: 0.5 },
      { pitch: 76, beat: 14, len: 0.5 }, { pitch: 71, beat: 14.5, len: 0.5 },
      { pitch: 74, beat: 15, len: 0.5 }, { pitch: 72, beat: 15.5, len: 0.5 },
      // Repeat cadence with left hand
      { pitch: 45, beat: 16, len: 0.5 }, { pitch: 69, beat: 16, len: 1.5 },
      { pitch: 52, beat: 16.5, len: 0.5 }, { pitch: 57, beat: 17, len: 0.5 },
      { pitch: 60, beat: 17.5, len: 0.5 }, { pitch: 64, beat: 18, len: 0.5 },
      { pitch: 69, beat: 18.5, len: 0.5 },
      { pitch: 40, beat: 19, len: 0.5 }, { pitch: 71, beat: 19, len: 1.5 },
      { pitch: 52, beat: 19.5, len: 0.5 }, { pitch: 56, beat: 20, len: 0.5 },
      { pitch: 64, beat: 20.5, len: 0.5 }, { pitch: 72, beat: 21, len: 0.5 },
      { pitch: 71, beat: 21.5, len: 0.5 },
      { pitch: 45, beat: 22, len: 2 }, { pitch: 57, beat: 22, len: 2 }, { pitch: 69, beat: 22, len: 2 },
    ],
    'Trung bình'
  ),
  buildPublicDomainSong(
    'builtin-canon-d',
    'Canon in D (Cổ điển 2 tay)',
    'Johann Pachelbel (Public Domain)',
    92,
    [
      // Measure 1-4: Treble theme + Iconic Pachelbel bass D3-A2-B2-F#2-G2-D2-G2-A2
      { pitch: 50, beat: 0, len: 2 }, { pitch: 78, beat: 0, len: 2 },
      { pitch: 45, beat: 2, len: 2 }, { pitch: 76, beat: 2, len: 2 },
      { pitch: 47, beat: 4, len: 2 }, { pitch: 74, beat: 4, len: 2 },
      { pitch: 42, beat: 6, len: 2 }, { pitch: 73, beat: 6, len: 2 },
      { pitch: 43, beat: 8, len: 2 }, { pitch: 71, beat: 8, len: 2 },
      { pitch: 38, beat: 10, len: 2 }, { pitch: 69, beat: 10, len: 2 },
      { pitch: 43, beat: 12, len: 2 }, { pitch: 71, beat: 12, len: 2 },
      { pitch: 45, beat: 14, len: 2 }, { pitch: 73, beat: 14, len: 2 },

      // Flowing arpeggiated continuation with bass roots
      { pitch: 50, beat: 16, len: 2 },
      { pitch: 74, beat: 16, len: 1 }, { pitch: 78, beat: 17, len: 1 },
      { pitch: 45, beat: 18, len: 2 },
      { pitch: 81, beat: 18, len: 1 }, { pitch: 79, beat: 19, len: 1 },
      { pitch: 47, beat: 20, len: 2 },
      { pitch: 78, beat: 20, len: 1 }, { pitch: 74, beat: 21, len: 1 },
      { pitch: 42, beat: 22, len: 2 },
      { pitch: 78, beat: 22, len: 1 }, { pitch: 76, beat: 23, len: 1 },

      { pitch: 43, beat: 24, len: 2 },
      { pitch: 74, beat: 24, len: 1 }, { pitch: 71, beat: 25, len: 1 },
      { pitch: 38, beat: 26, len: 2 },
      { pitch: 74, beat: 26, len: 1 }, { pitch: 73, beat: 27, len: 1 },
      { pitch: 43, beat: 28, len: 2 },
      { pitch: 71, beat: 28, len: 1 }, { pitch: 67, beat: 29, len: 1 },
      { pitch: 45, beat: 30, len: 2 },
      { pitch: 69, beat: 30, len: 1 }, { pitch: 76, beat: 31, len: 1 },
      { pitch: 50, beat: 32, len: 2 }, { pitch: 74, beat: 32, len: 2 },
    ],
    'Trung bình'
  ),
];

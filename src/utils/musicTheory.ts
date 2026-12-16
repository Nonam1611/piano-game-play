import { KeyConfig, KeyMapping } from '../types/piano';

export const MIN_MIDI = 60; // C4
export const MAX_MIDI = 84; // C6
export const WHITE_KEY_COUNT = 15;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const DEFAULT_KEY_MAPPING: KeyMapping = {
  // Lower Octave C4..B4
  60: 'KeyZ',
  61: 'KeyS',
  62: 'KeyX',
  63: 'KeyD',
  64: 'KeyC',
  65: 'KeyV',
  66: 'KeyG',
  67: 'KeyB',
  68: 'KeyH',
  69: 'KeyN',
  70: 'KeyJ',
  71: 'KeyM',
  // Upper Octave C5..C6
  72: 'KeyQ',
  73: 'Digit2',
  74: 'KeyW',
  75: 'Digit3',
  76: 'KeyE',
  77: 'KeyR',
  78: 'Digit5',
  79: 'KeyT',
  80: 'Digit6',
  81: 'KeyY',
  82: 'Digit7',
  83: 'KeyU',
  84: 'KeyI',
};

export const CLASSIC_AWSE_KEY_MAPPING: KeyMapping = {
  // C4..F5 classic A-W-S-E-D-F-T-G-Y-H-U-J-K layout + remaining upper keys
  60: 'KeyA',
  61: 'KeyW',
  62: 'KeyS',
  63: 'KeyE',
  64: 'KeyD',
  65: 'KeyF',
  66: 'KeyT',
  67: 'KeyG',
  68: 'KeyY',
  69: 'KeyH',
  70: 'KeyU',
  71: 'KeyJ',
  72: 'KeyK',
  73: 'KeyO',
  74: 'KeyL',
  75: 'KeyP',
  76: 'Semicolon',
  77: 'Quote',
  78: 'BracketRight',
  79: 'KeyZ',
  80: 'KeyX',
  81: 'KeyC',
  82: 'KeyV',
  83: 'KeyB',
  84: 'KeyN',
};

export function formatKeyCodeLabel(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Semicolon') return ';';
  if (code === 'Quote') return "'";
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  if (code === 'BracketLeft') return '[';
  if (code === 'BracketRight') return ']';
  return code.slice(0, 3).toUpperCase();
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${note}${octave}`;
}

export function freqToMidi(freq: number): number {
  return Math.round(69 + 12 * Math.log2(freq / 440));
}

export function foldMidiToPlayableRange(midi: number): number {
  let m = Math.round(midi);
  while (m < MIN_MIDI) m += 12;
  while (m > MAX_MIDI) m -= 12;
  return m;
}

function buildPianoKeys(): KeyConfig[] {
  const whiteW = 100 / WHITE_KEY_COUNT;
  const blackW = whiteW * 0.6;
  const keys: KeyConfig[] = [];
  let whiteCounter = 0;

  for (let pitch = MIN_MIDI; pitch <= MAX_MIDI; pitch++) {
    const semitone = pitch % 12;
    const isBlack = BLACK_SEMITONES.has(semitone);
    const noteName = midiToName(pitch);

    if (!isBlack) {
      keys.push({
        pitch,
        noteName,
        isBlack: false,
        frequency: midiToFreq(pitch),
        whiteIndex: whiteCounter,
        xPercent: whiteCounter * whiteW,
        widthPercent: whiteW,
      });
      whiteCounter++;
    } else {
      const seamX = whiteCounter * whiteW;
      keys.push({
        pitch,
        noteName,
        isBlack: true,
        frequency: midiToFreq(pitch),
        whiteIndex: whiteCounter - 0.5,
        xPercent: seamX - blackW / 2,
        widthPercent: blackW,
      });
    }
  }

  return keys;
}

export const PIANO_KEYS: KeyConfig[] = buildPianoKeys();
export const WHITE_KEYS: KeyConfig[] = PIANO_KEYS.filter((k) => !k.isBlack);
export const BLACK_KEYS: KeyConfig[] = PIANO_KEYS.filter((k) => k.isBlack);

export const KEY_BY_PITCH: Map<number, KeyConfig> = new Map(
  PIANO_KEYS.map((k) => [k.pitch, k])
);

export function invertKeyMapping(mapping: KeyMapping): Map<string, KeyConfig> {
  const map = new Map<string, KeyConfig>();
  for (const [pitchStr, code] of Object.entries(mapping)) {
    const pitch = Number(pitchStr);
    const key = KEY_BY_PITCH.get(pitch);
    if (key && code) {
      map.set(code, key);
    }
  }
  return map;
}

import {
  KeyboardRangeConfig,
  KeyboardRangeId,
  KeyConfig,
  KeyMapping,
} from '../types/piano';

export const FULL_MIN_MIDI = 36; // C2
export const FULL_MAX_MIDI = 96; // C7

// Legacy default 2-octave bounds (kept for compatibility)
export const MIN_MIDI = 60; // C4
export const MAX_MIDI = 84; // C6
export const WHITE_KEY_COUNT = 15;

export const KEYBOARD_RANGES: Record<KeyboardRangeId, KeyboardRangeConfig> = {
  '2oct': {
    id: '2oct',
    label: '2 quãng (C4–C6 · 25 phím)',
    shortLabel: '2 quãng (C4–C6)',
    minMidi: 60,
    maxMidi: 84,
    totalKeys: 25,
    whiteCount: 15,
  },
  '3oct': {
    id: '3oct',
    label: '3 quãng (C3–C6 · 37 phím)',
    shortLabel: '3 quãng (C3–C6)',
    minMidi: 48,
    maxMidi: 84,
    totalKeys: 37,
    whiteCount: 22,
  },
  '4oct': {
    id: '4oct',
    label: '4 quãng (C2–C6 · 49 phím)',
    shortLabel: '4 quãng (C2–C6)',
    minMidi: 36,
    maxMidi: 84,
    totalKeys: 49,
    whiteCount: 29,
  },
  '5oct': {
    id: '5oct',
    label: '5 quãng · Cổ điển (C2–C7 · 61 phím)',
    shortLabel: '5 quãng (C2–C7)',
    minMidi: 36,
    maxMidi: 96,
    totalKeys: 61,
    whiteCount: 36,
  },
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const DEFAULT_KEY_MAPPING: KeyMapping = {
  // Lower Octave C4..B4 (Z..M row)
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
  // Upper Octave C5..E6 (Q..P + number row)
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
  85: 'Digit9',
  86: 'KeyO',
  87: 'Digit0',
  88: 'KeyP',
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
  if (!code) return '';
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

export function foldMidiToPlayableRange(
  midi: number,
  minMidi = FULL_MIN_MIDI,
  maxMidi = FULL_MAX_MIDI
): number {
  let m = Math.round(midi);
  while (m < minMidi) m += 12;
  while (m > maxMidi) m -= 12;
  return Math.max(minMidi, Math.min(maxMidi, m));
}

export function buildPianoKeys(minMidi: number, maxMidi: number): {
  keys: KeyConfig[];
  whiteKeys: KeyConfig[];
  blackKeys: KeyConfig[];
  keyByPitch: Map<number, KeyConfig>;
} {
  let whiteTotal = 0;
  for (let p = minMidi; p <= maxMidi; p++) {
    if (!BLACK_SEMITONES.has(((p % 12) + 12) % 12)) {
      whiteTotal++;
    }
  }

  const whiteW = 100 / Math.max(1, whiteTotal);
  const blackW = whiteW * 0.62;
  const keys: KeyConfig[] = [];
  let whiteCounter = 0;

  for (let pitch = minMidi; pitch <= maxMidi; pitch++) {
    const semitone = ((pitch % 12) + 12) % 12;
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

  const whiteKeys = keys.filter((k) => !k.isBlack);
  const blackKeys = keys.filter((k) => k.isBlack);
  const keyByPitch = new Map(keys.map((k) => [k.pitch, k]));
  return { keys, whiteKeys, blackKeys, keyByPitch };
}

export interface KeyboardLayoutData {
  config: KeyboardRangeConfig;
  keys: KeyConfig[];
  whiteKeys: KeyConfig[];
  blackKeys: KeyConfig[];
  keyByPitch: Map<number, KeyConfig>;
}

const LAYOUT_CACHE: Partial<Record<KeyboardRangeId, KeyboardLayoutData>> = {};

export function getKeyboardLayout(rangeId: KeyboardRangeId): KeyboardLayoutData {
  const existing = LAYOUT_CACHE[rangeId];
  if (existing) return existing;
  const config = KEYBOARD_RANGES[rangeId] ?? KEYBOARD_RANGES['5oct'];
  const built = buildPianoKeys(config.minMidi, config.maxMidi);
  const layout: KeyboardLayoutData = {
    config,
    ...built,
  };
  LAYOUT_CACHE[rangeId] = layout;
  return layout;
}

// Default 2-octave layout aliases
const legacyLayout = getKeyboardLayout('2oct');
export const PIANO_KEYS: KeyConfig[] = legacyLayout.keys;
export const WHITE_KEYS: KeyConfig[] = legacyLayout.whiteKeys;
export const BLACK_KEYS: KeyConfig[] = legacyLayout.blackKeys;
export const KEY_BY_PITCH: Map<number, KeyConfig> = legacyLayout.keyByPitch;

/**
 * Applies the active octave shift (-2..+1) to a KeyMapping and returns
 * a mapping keyed by actual MIDI pitch within [minMidi, maxMidi].
 */
export function getEffectiveKeyMapping(
  baseMapping: KeyMapping,
  octaveShift: number,
  minMidi: number,
  maxMidi: number
): KeyMapping {
  const shiftSemis = octaveShift * 12;
  const effective: KeyMapping = {};
  for (const [pitchStr, code] of Object.entries(baseMapping)) {
    if (!code) continue;
    const shiftedPitch = Number(pitchStr) + shiftSemis;
    if (shiftedPitch >= minMidi && shiftedPitch <= maxMidi) {
      effective[shiftedPitch] = code;
    }
  }
  return effective;
}

export function invertKeyMapping(
  mapping: KeyMapping,
  keyByPitch: Map<number, KeyConfig> = KEY_BY_PITCH
): Map<string, KeyConfig> {
  const map = new Map<string, KeyConfig>();
  for (const [pitchStr, code] of Object.entries(mapping)) {
    const pitch = Number(pitchStr);
    const key = keyByPitch.get(pitch);
    if (key && code) {
      map.set(code, key);
    }
  }
  return map;
}

export function parseChordLabelToVoicing(label: string): {
  rootMidi: number;
  chordMidis: number[];
} {
  const clean = label.trim();
  const match = /^([A-G]#?)(m|maj7|m7|7)?$/i.exec(clean);
  if (!match) {
    return { rootMidi: 48, chordMidis: [48, 52, 55] };
  }
  const rootName = match[1].toUpperCase();
  const quality = (match[2] || '').toLowerCase();
  const pc = NOTE_NAMES.indexOf(rootName);
  const safePc = pc >= 0 ? pc : 0;

  const bassRoot = 36 + safePc;
  const padRoot = 48 + safePc;

  if (quality === 'm') {
    return { rootMidi: bassRoot, chordMidis: [padRoot, padRoot + 3, padRoot + 7] };
  }
  if (quality === 'm7') {
    return { rootMidi: bassRoot, chordMidis: [padRoot, padRoot + 3, padRoot + 7, padRoot + 10] };
  }
  if (quality === 'maj7') {
    return { rootMidi: bassRoot, chordMidis: [padRoot, padRoot + 4, padRoot + 7, padRoot + 11] };
  }
  if (quality === '7') {
    return { rootMidi: bassRoot, chordMidis: [padRoot, padRoot + 4, padRoot + 7, padRoot + 10] };
  }
  return { rootMidi: bassRoot, chordMidis: [padRoot, padRoot + 4, padRoot + 7] };
}

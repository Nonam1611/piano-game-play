import { PerformanceSession, SongRecord, UserSettings } from '../types/piano';
import { DEFAULT_KEY_MAPPING } from './musicTheory';

const DB_NAME = 'ai_piano_studio_db';
const DB_VERSION = 1;
const STORE_SONGS = 'songs';
const STORE_SESSIONS = 'sessions';
const STORE_SETTINGS = 'settings';

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'default',
  keyboardRange: '5oct',
  keyboardOctaveShift: 0,
  keyMapping: { ...DEFAULT_KEY_MAPPING },
  gradeThresholds: {
    S: 95,
    A: 85,
    B: 70,
    C: 50,
  },
  tolerances: {
    perfectMs: 95,
    goodMs: 185,
    okMs: 280,
  },
  instrument: 'grand',
  volume: 0.85,
  metronomeEnabled: false,
  showKeyLabels: true,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SONGS)) {
        db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllSongs(): Promise<SongRecord[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SONGS, 'readonly');
      const store = tx.objectStore(STORE_SONGS);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as SongRecord[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveSongRecord(song: SongRecord): Promise<void> {
  const db = await openDb();
  // Strip runtime-only flags before saving
  const cleanSong: SongRecord = {
    ...song,
    notes: song.notes.map(({ id, pitch, noteName, startTime, duration, velocity, confidence }) => ({
      id,
      pitch,
      noteName,
      startTime,
      duration,
      velocity,
      confidence,
    })),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).put(cleanSong);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSongRecord(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SONGS, 'readwrite');
    tx.objectStore(STORE_SONGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllSessions(): Promise<PerformanceSession[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => {
        const list = (req.result as PerformanceSession[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function savePerformanceSession(session: PerformanceSession): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).put(session);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePerformanceSession(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SESSIONS, 'readwrite');
    tx.objectStore(STORE_SESSIONS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadUserSettings(): Promise<UserSettings> {
  try {
    const db = await openDb();
    const saved = await new Promise<UserSettings | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get('default');
      req.onsuccess = () => resolve(req.result as UserSettings | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!saved) return { ...DEFAULT_SETTINGS };
    const validRanges = new Set(['2oct', '3oct', '4oct', '5oct']);
    const loadedRange = validRanges.has(saved.keyboardRange)
      ? saved.keyboardRange
      : DEFAULT_SETTINGS.keyboardRange;
    const loadedShift = Number.isFinite(saved.keyboardOctaveShift)
      ? Math.max(-2, Math.min(1, Math.round(saved.keyboardOctaveShift)))
      : 0;
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      keyboardRange: loadedRange,
      keyboardOctaveShift: loadedShift,
      keyMapping: { ...DEFAULT_KEY_MAPPING, ...(saved.keyMapping || {}) },
      gradeThresholds: { ...DEFAULT_SETTINGS.gradeThresholds, ...(saved.gradeThresholds || {}) },
      tolerances: { ...DEFAULT_SETTINGS.tolerances, ...(saved.tolerances || {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveUserSettings(settings: UserSettings): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.objectStore(STORE_SETTINGS).put({ ...settings, id: 'default' });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

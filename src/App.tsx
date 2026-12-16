import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Mic,
  Square,
  Volume2,
  Eye,
  EyeOff,
  Timer,
  Repeat,
  Upload,
} from 'lucide-react';
import { STARTER_SONGS } from './data/demoSongs';
import {
  EvaluationReport,
  GamePhase,
  InstrumentType,
  JudgmentFeedback,
  JudgmentTier,
  KeyConfig,
  LiveScoreState,
  NavTab,
  NoteEvent,
  PerformanceSession,
  PlayedNote,
  PlayMode,
  RecordingState,
  SongRecord,
  UserSettings,
} from './types/piano';
import { audioEngine } from './utils/audioEngine';
import {
  invertKeyMapping,
  KEY_BY_PITCH,
  midiToName,
} from './utils/musicTheory';
import {
  DEFAULT_SETTINGS,
  deletePerformanceSession,
  deleteSongRecord,
  getAllSessions,
  getAllSongs,
  loadUserSettings,
  savePerformanceSession,
  saveSongRecord,
  saveUserSettings,
} from './utils/storageDb';
import { decodeAudioBlob } from './utils/melodyAnalyzer';
import { evaluatePerformance } from './utils/scoringEngine';
import { MidiDeviceInfo, webMidiManager, WebMidiStatus } from './utils/webMidi';

import { Sidebar } from './components/Sidebar';
import { FallingNotesCanvas } from './components/FallingNotesCanvas';
import { PianoKeyboard } from './components/PianoKeyboard';
import { ResultModal } from './components/ResultModal';
import { HomeView } from './components/HomeView';
import { AnalyzerView } from './components/AnalyzerView';
import { LibraryView } from './components/LibraryView';
import { PracticeView } from './components/PracticeView';
import { StatisticsView } from './components/StatisticsView';
import { SettingsView } from './components/SettingsView';

const INITIAL_LIVE_SCORE: LiveScoreState = {
  points: 0,
  combo: 0,
  maxCombo: 0,
  perfect: 0,
  good: 0,
  ok: 0,
  miss: 0,
  wrongKey: 0,
  totalNotes: 0,
};

function cloneNotesForPlay(notes: NoteEvent[]): NoteEvent[] {
  return notes.map((n) => ({
    ...n,
    hit: false,
    missed: false,
    judgment: undefined,
  }));
}

export default function App() {
  // Navigation (starts directly in Studio Piano view per Phase 1 decision)
  const [activeTab, setActiveTab] = useState<NavTab>('piano');

  // Persisted IndexedDB Data
  const [songs, setSongs] = useState<SongRecord[]>(STARTER_SONGS);
  const [sessions, setSessions] = useState<PerformanceSession[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [selectedSongId, setSelectedSongId] = useState<string>(STARTER_SONGS[0].id);

  // Selected Song & Cached Decoded AudioBuffer for backing track
  const selectedSong = useMemo(
    () => songs.find((s) => s.id === selectedSongId) ?? songs[0],
    [songs, selectedSongId]
  );
  const backingBufferRef = useRef<AudioBuffer | null>(null);
  const [hasBackingAudio, setHasBackingAudio] = useState(false);

  // Analyzer Draft Song (when editing/analyzing)
  const [analyzerDraftSong, setAnalyzerDraftSong] = useState<SongRecord | null>(null);

  // Playback & Mode State
  const [phase, setPhase] = useState<GamePhase>('idle');
  const [playMode, setPlayMode] = useState<PlayMode>('falling');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [backingVolume, setBackingVolume] = useState<number>(0);

  // Practice A-B Loop & Wait-for-key
  const [waitForKey, setWaitForKey] = useState<boolean>(true);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(false);
  const [loopStart, setLoopStart] = useState<number>(0);
  const [loopEnd, setLoopEnd] = useState<number>(12);

  // Notes & High-Precision AudioContext Time Ref
  const [notesState, setNotesState] = useState<NoteEvent[]>(() =>
    cloneNotesForPlay(STARTER_SONGS[0].notes)
  );
  const notesRef = useRef<NoteEvent[]>(notesState);
  notesRef.current = notesState;

  const songTimeRef = useRef<number>(0);
  const [displayTime, setDisplayTime] = useState<number>(0);

  // Visual Keyboard State
  const [activeKeys, setActiveKeys] = useState<Set<number>>(new Set());
  const [targetKeys, setTargetKeys] = useState<Set<number>>(new Set());
  const [wrongFlashKeys, setWrongFlashKeys] = useState<Set<number>>(new Set());

  // Live Score & Judgments
  const [liveScore, setLiveScore] = useState<LiveScoreState>({
    ...INITIAL_LIVE_SCORE,
    totalNotes: STARTER_SONGS[0].notes.length,
  });
  const liveScoreRef = useRef<LiveScoreState>(liveScore);
  liveScoreRef.current = liveScore;
  const [judgments, setJudgments] = useState<JudgmentFeedback[]>([]);

  // Played Notes Log during Song Play (for 5-criterion evaluation)
  const songActivePlayedRef = useRef<
    Map<number, { startTime: number; velocity: number; matchedNoteId?: string; timingErrorMs?: number; judgment?: JudgmentTier }>
  >(new Map());
  const songPlayedLogRef = useRef<PlayedNote[]>([]);

  // Evaluation Report Modal
  const [latestReport, setLatestReport] = useState<EvaluationReport | null>(null);
  const [isResultOpen, setIsResultOpen] = useState<boolean>(false);

  // Recording System State (Start / Pause / Resume / Stop + Optional Mic)
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [includeMic, setIncludeMic] = useState<boolean>(false);
  const [recordingElapsed, setRecordingElapsed] = useState<number>(0);
  const [recordingNotice, setRecordingNotice] = useState<string | null>(null);

  const recActiveNotesRef = useRef<Map<number, { startOffset: number; velocity: number }>>(
    new Map()
  );
  const recFinishedNotesRef = useRef<PlayedNote[]>([]);
  const recAccumulatedSecRef = useRef<number>(0);
  const recSegmentStartPerfRef = useRef<number>(0);

  // Web MIDI State
  const [midiStatus, setMidiStatus] = useState<WebMidiStatus>('no-devices');
  const [midiDevices, setMidiDevices] = useState<MidiDeviceInfo[]>([]);

  // Dynamic inverted keymap
  const codeToKeyMap = useMemo(
    () => invertKeyMapping(settings.keyMapping),
    [settings.keyMapping]
  );

  // Hydrate IndexedDB on boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [dbSongs, dbSessions, dbSettings] = await Promise.all([
        getAllSongs(),
        getAllSessions(),
        loadUserSettings(),
      ]);

      if (cancelled) return;

      if (dbSongs.length === 0) {
        for (const s of STARTER_SONGS) {
          await saveSongRecord(s);
        }
        setSongs(STARTER_SONGS);
        setSelectedSongId(STARTER_SONGS[0].id);
      } else {
        setSongs(dbSongs);
        setSelectedSongId(dbSongs[0].id);
        setNotesState(cloneNotesForPlay(dbSongs[0].notes));
        setLiveScore({ ...INITIAL_LIVE_SCORE, totalNotes: dbSongs[0].notes.length });
      }

      setSessions(dbSessions);
      setSettings(dbSettings);
      audioEngine.setInstrument(dbSettings.instrument);
      audioEngine.setVolume(dbSettings.volume);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Decode selected song's audioBlob if present for optional backing track
  useEffect(() => {
    let cancelled = false;
    backingBufferRef.current = null;
    setHasBackingAudio(false);

    if (selectedSong?.audioBlob) {
      decodeAudioBlob(selectedSong.audioBlob)
        .then((buf) => {
          if (!cancelled) {
            backingBufferRef.current = buf;
            setHasBackingAudio(true);
          }
        })
        .catch(() => {
          if (!cancelled) {
            backingBufferRef.current = null;
            setHasBackingAudio(false);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedSong?.id, selectedSong?.audioBlob]);

  // Sync audioEngine parameters with settings & metronome
  useEffect(() => {
    audioEngine.setInstrument(settings.instrument);
    audioEngine.setVolume(settings.volume);
  }, [settings.instrument, settings.volume]);

  useEffect(() => {
    audioEngine.setMetronome(
      settings.metronomeEnabled && activeTab === 'piano',
      Math.round((selectedSong?.bpm || 110) * playbackSpeed)
    );
    return () => {
      audioEngine.setMetronome(false, 110);
    };
  }, [settings.metronomeEnabled, selectedSong?.bpm, playbackSpeed, activeTab]);

  useEffect(() => {
    audioEngine.setBackingVolume(backingVolume);
  }, [backingVolume]);

  // Recording Timer Ticker
  useEffect(() => {
    if (recordingState !== 'recording') return;
    const id = window.setInterval(() => {
      const liveSeg = (performance.now() - recSegmentStartPerfRef.current) / 1000;
      setRecordingElapsed(recAccumulatedSecRef.current + liveSeg);
    }, 150);
    return () => window.clearInterval(id);
  }, [recordingState]);

  const updateSettings = useCallback((next: UserSettings) => {
    setSettings(next);
    void saveUserSettings(next);
  }, []);

  const spawnJudgment = useCallback(
    (tier: JudgmentTier, label: string, points: number, pitch: number) => {
      const key = KEY_BY_PITCH.get(pitch);
      const xPercent = key ? key.xPercent + key.widthPercent / 2 : 50;
      const item: JudgmentFeedback = {
        id: `${Date.now()}-${Math.random()}`,
        tier,
        label,
        points,
        xPercent,
        createdAt: performance.now(),
      };
      setJudgments((prev) => [...prev.slice(-10), item]);
    },
    []
  );

  const flashWrongKey = useCallback((pitch: number) => {
    setWrongFlashKeys((prev) => {
      const next = new Set(prev);
      next.add(pitch);
      return next;
    });
    window.setTimeout(() => {
      setWrongFlashKeys((prev) => {
        if (!prev.has(pitch)) return prev;
        const next = new Set(prev);
        next.delete(pitch);
        return next;
      });
    }, 240);
  }, []);

  const startBackingIfEnabled = useCallback(
    (song: SongRecord, atSongSec: number, speed: number, mode: PlayMode) => {
      const buf = backingBufferRef.current;
      if (!buf || backingVolume <= 0 || mode === 'practice') return;
      const lead = song.audioLeadOffset ?? 0;
      const delta = atSongSec - lead;
      audioEngine.startBackingAudio(
        buf,
        Math.max(0, delta),
        speed,
        delta < 0 ? -delta / speed : 0
      );
    },
    [backingVolume]
  );

  const resetSongState = useCallback(
    (
      song: SongRecord,
      nextPhase: GamePhase = 'idle',
      startOffsetSec = 0,
      overrideSpeed?: number,
      overrideMode?: PlayMode
    ) => {
      audioEngine.stopBackingAudio();
      audioEngine.stopAllNotes();

      const effMode = overrideMode ?? playMode;
      const effSpeed = overrideSpeed ?? playbackSpeed;

      songTimeRef.current = startOffsetSec;
      setDisplayTime(startOffsetSec);

      const fresh = cloneNotesForPlay(song.notes).map((n) =>
        n.startTime < startOffsetSec ? { ...n, hit: true } : n
      );
      notesRef.current = fresh;
      setNotesState(fresh);

      const relevantTotal = fresh.filter((n) => n.startTime >= startOffsetSec).length;
      const initScore: LiveScoreState = {
        ...INITIAL_LIVE_SCORE,
        totalNotes: relevantTotal,
      };
      liveScoreRef.current = initScore;
      setLiveScore(initScore);
      setJudgments([]);
      setTargetKeys(new Set());
      songActivePlayedRef.current.clear();
      songPlayedLogRef.current = [];
      setIsResultOpen(false);
      setPhase(nextPhase);

      if (nextPhase === 'playing') {
        startBackingIfEnabled(song, startOffsetSec, effSpeed, effMode);
      }
    },
    [playMode, playbackSpeed, startBackingIfEnabled]
  );

  const handleTogglePlay = useCallback(() => {
    if (playMode === 'free') return;
    audioEngine.ensureContext();
    if (phase === 'idle' || phase === 'finished') {
      const startAt = playMode === 'practice' && loopEnabled ? loopStart : 0;
      resetSongState(selectedSong, 'playing', startAt);
      return;
    }
    if (phase === 'playing') {
      audioEngine.stopBackingAudio();
      setPhase('paused');
      return;
    }
    if (phase === 'paused') {
      startBackingIfEnabled(selectedSong, songTimeRef.current, playbackSpeed, playMode);
      setPhase('playing');
    }
  }, [
    loopEnabled,
    loopStart,
    phase,
    playMode,
    playbackSpeed,
    resetSongState,
    selectedSong,
    startBackingIfEnabled,
  ]);

  // Complete song & compute 5-criterion evaluation + save to IndexedDB
  const completeSongAndEvaluate = useCallback(async () => {
    audioEngine.stopBackingAudio();
    setPhase('finished');
    setTargetKeys(new Set());

    // Close any held notes
    const endT = songTimeRef.current;
    songActivePlayedRef.current.forEach((info, pitch) => {
      songPlayedLogRef.current.push({
        id: `pl-${Date.now()}-${pitch}`,
        pitch,
        noteName: midiToName(pitch),
        startTime: info.startTime,
        endTime: endT,
        duration: Math.max(0.08, endT - info.startTime),
        velocity: info.velocity,
        matchedNoteId: info.matchedNoteId,
        timingErrorMs: info.timingErrorMs,
        judgment: info.judgment,
      });
    });
    songActivePlayedRef.current.clear();

    if (playMode === 'free') return;

    const report = evaluatePerformance(
      selectedSong.notes,
      songPlayedLogRef.current,
      selectedSong.duration,
      liveScoreRef.current.maxCombo,
      settings.tolerances,
      settings.gradeThresholds
    );

    setLatestReport(report);
    setIsResultOpen(true);

    // Save performance session to IndexedDB
    const session: PerformanceSession = {
      id: `sess-${Date.now()}`,
      songId: selectedSong.id,
      songTitle: selectedSong.title,
      mode: playMode,
      createdAt: Date.now(),
      duration: Math.round(selectedSong.duration),
      playedNotes: [...songPlayedLogRef.current],
      report,
    };
    await savePerformanceSession(session);
    setSessions((prev) => [session, ...prev]);

    // Update song bestScore / bestGrade if beaten
    if (
      selectedSong.bestScore === undefined ||
      report.overallScore > selectedSong.bestScore
    ) {
      const updatedSong: SongRecord = {
        ...selectedSong,
        bestScore: report.overallScore,
        bestGrade: report.grade,
      };
      await saveSongRecord(updatedSong);
      setSongs((prev) =>
        prev.map((s) => (s.id === updatedSong.id ? updatedSong : s))
      );
    }
  }, [playMode, selectedSong, settings.gradeThresholds, settings.tolerances]);

  // AudioContext-locked Falling Notes Playback Loop
  useEffect(() => {
    if (phase !== 'playing' || playMode === 'free') return;

    let rafId = 0;
    let lastAudioCtxTime = audioEngine.getCurrentTime();
    let lastUiSync = 0;

    const step = (perfTs: number) => {
      const currentAudioTime = audioEngine.getCurrentTime();
      const rawDt = Math.max(0, Math.min(0.06, currentAudioTime - lastAudioCtxTime));
      lastAudioCtxTime = currentAudioTime;

      const dt = rawDt * playbackSpeed;
      const currentNotes = notesRef.current;
      let nextTime = songTimeRef.current + dt;
      let waitingInPractice = false;

      if (playMode === 'practice' && waitForKey) {
        const blockingNote = currentNotes.find(
          (n) => !n.hit && !n.missed && n.startTime <= nextTime && n.startTime >= loopStart
        );
        if (blockingNote) {
          nextTime = blockingNote.startTime;
          waitingInPractice = true;
        }
      }

      // Handle A-B Loop in Practice mode
      if (playMode === 'practice' && loopEnabled && nextTime >= loopEnd) {
        songTimeRef.current = loopStart;
        const resetNotes = cloneNotesForPlay(selectedSong.notes).map((n) =>
          n.startTime < loopStart ? { ...n, hit: true } : n
        );
        notesRef.current = resetNotes;
        setNotesState(resetNotes);
        setDisplayTime(loopStart);
        rafId = requestAnimationFrame(step);
        return;
      }

      songTimeRef.current = nextTime;

      let mutated = false;
      const activeTargets = new Set<number>();
      const missWindowSec = settings.tolerances.okMs / 1000;

      for (let i = 0; i < currentNotes.length; i++) {
        const n = currentNotes[i];
        if (n.hit || n.missed) continue;

        const diff = n.startTime - nextTime;
        if (diff <= 0.16 && diff >= -missWindowSec) {
          activeTargets.add(n.pitch);
        }

        if ((playMode === 'falling' || playMode === 'challenge') && nextTime - n.startTime > missWindowSec) {
          n.missed = true;
          n.judgment = 'miss';
          mutated = true;
          liveScoreRef.current = {
            ...liveScoreRef.current,
            combo: 0,
            miss: liveScoreRef.current.miss + 1,
          };
          spawnJudgment('miss', 'Hụt', 0, n.pitch);
        }
      }

      if (mutated) {
        setNotesState([...currentNotes]);
        setLiveScore({ ...liveScoreRef.current });
      }

      if (perfTs - lastUiSync > 60 || waitingInPractice) {
        lastUiSync = perfTs;
        setDisplayTime(nextTime);
        setTargetKeys(activeTargets);
      }

      if (nextTime >= selectedSong.duration) {
        void completeSongAndEvaluate();
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
    completeSongAndEvaluate,
    loopEnabled,
    loopEnd,
    loopStart,
    phase,
    playMode,
    playbackSpeed,
    selectedSong.duration,
    selectedSong.notes,
    settings.tolerances.okMs,
    spawnJudgment,
    waitForKey,
  ]);

  // Evaluate User Note Hit
  const evaluateKeyHit = useCallback(
    (pitch: number): { matchedNoteId?: string; timingErrorMs?: number; judgment?: JudgmentTier } => {
      if (phase !== 'playing' || playMode === 'free') return {};

      const nowTime = songTimeRef.current;
      const currentNotes = notesRef.current;
      const okSec = settings.tolerances.okMs / 1000;
      const goodSec = settings.tolerances.goodMs / 1000;
      const perfectSec = settings.tolerances.perfectMs / 1000;
      const windowSec = playMode === 'practice' && waitForKey ? Math.max(0.45, okSec) : okSec;

      let bestIdx = -1;
      let bestAbsDiff = Infinity;

      for (let i = 0; i < currentNotes.length; i++) {
        const n = currentNotes[i];
        if (n.hit || n.missed || n.pitch !== pitch) continue;
        const absDiff = Math.abs(n.startTime - nowTime);
        if (absDiff <= windowSec && absDiff < bestAbsDiff) {
          bestAbsDiff = absDiff;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        const target = currentNotes[bestIdx];
        let tier: JudgmentTier = 'ok';
        let label = 'Chớm';
        let basePts = 30;

        if ((playMode === 'practice' && waitForKey) || bestAbsDiff <= perfectSec) {
          tier = 'perfect';
          label = 'Tuyệt hảo';
          basePts = 100;
        } else if (bestAbsDiff <= goodSec) {
          tier = 'good';
          label = 'Tốt';
          basePts = 60;
        }

        target.hit = true;
        target.judgment = tier;

        const nextCombo = tier === 'ok' ? liveScoreRef.current.combo : liveScoreRef.current.combo + 1;
        const comboBonus = Math.min(50, Math.floor(nextCombo / 5) * 10);
        const earned = basePts + comboBonus;

        const nextScore: LiveScoreState = {
          ...liveScoreRef.current,
          points: liveScoreRef.current.points + earned,
          combo: nextCombo,
          maxCombo: Math.max(liveScoreRef.current.maxCombo, nextCombo),
          perfect: liveScoreRef.current.perfect + (tier === 'perfect' ? 1 : 0),
          good: liveScoreRef.current.good + (tier === 'good' ? 1 : 0),
          ok: liveScoreRef.current.ok + (tier === 'ok' ? 1 : 0),
        };
        liveScoreRef.current = nextScore;
        setNotesState([...currentNotes]);
        setLiveScore(nextScore);
        spawnJudgment(tier, label, earned, pitch);

        return {
          matchedNoteId: target.id,
          timingErrorMs: Math.round((nowTime - target.startTime) * 1000),
          judgment: tier,
        };
      } else {
        const hasOtherWaiting = currentNotes.some(
          (n) => !n.hit && !n.missed && n.pitch !== pitch && Math.abs(n.startTime - nowTime) <= 0.18
        );
        if (hasOtherWaiting) {
          liveScoreRef.current = {
            ...liveScoreRef.current,
            combo: 0,
            wrongKey: liveScoreRef.current.wrongKey + 1,
          };
          setLiveScore({ ...liveScoreRef.current });
          flashWrongKey(pitch);
          spawnJudgment('wrong', 'Sai phím', 0, pitch);
        }
        return { judgment: 'wrong' };
      }
    },
    [
      flashWrongKey,
      phase,
      playMode,
      settings.tolerances.goodMs,
      settings.tolerances.okMs,
      settings.tolerances.perfectMs,
      spawnJudgment,
      waitForKey,
    ]
  );

  // Unified NoteOn / NoteOff for Mouse, Touch, Computer Keyboard, and Web MIDI
  const handleUserNoteOn = useCallback(
    (pitch: number, velocity = 0.85) => {
      audioEngine.noteOn(pitch, velocity);
      setActiveKeys((prev) => {
        if (prev.has(pitch)) return prev;
        const next = new Set(prev);
        next.add(pitch);
        return next;
      });

      const matchInfo = evaluateKeyHit(pitch);

      if (phase === 'playing' && playMode !== 'free' && !songActivePlayedRef.current.has(pitch)) {
        songActivePlayedRef.current.set(pitch, {
          startTime: songTimeRef.current,
          velocity,
          ...matchInfo,
        });
      }

      if (recordingState === 'recording' && !recActiveNotesRef.current.has(pitch)) {
        const liveOffset =
          recAccumulatedSecRef.current +
          (performance.now() - recSegmentStartPerfRef.current) / 1000;
        recActiveNotesRef.current.set(pitch, {
          startOffset: liveOffset,
          velocity,
        });
      }
    },
    [evaluateKeyHit, phase, playMode, recordingState]
  );

  const handleUserNoteOff = useCallback(
    (pitch: number) => {
      audioEngine.noteOff(pitch);
      setActiveKeys((prev) => {
        if (!prev.has(pitch)) return prev;
        const next = new Set(prev);
        next.delete(pitch);
        return next;
      });

      if (phase === 'playing' && playMode !== 'free') {
        const started = songActivePlayedRef.current.get(pitch);
        if (started) {
          const endT = songTimeRef.current;
          songPlayedLogRef.current.push({
            id: `pl-${Date.now()}-${Math.random()}`,
            pitch,
            noteName: midiToName(pitch),
            startTime: started.startTime,
            endTime: endT,
            duration: Math.max(0.08, endT - started.startTime),
            velocity: started.velocity,
            matchedNoteId: started.matchedNoteId,
            timingErrorMs: started.timingErrorMs,
            judgment: started.judgment,
          });
          songActivePlayedRef.current.delete(pitch);
        }
      }

      if (recordingState === 'recording') {
        const started = recActiveNotesRef.current.get(pitch);
        if (started) {
          const liveOffset =
            recAccumulatedSecRef.current +
            (performance.now() - recSegmentStartPerfRef.current) / 1000;
          recFinishedNotesRef.current.push({
            id: `rn-${Date.now()}-${Math.random()}`,
            pitch,
            noteName: midiToName(pitch),
            startTime: Number(started.startOffset.toFixed(3)),
            endTime: Number(liveOffset.toFixed(3)),
            duration: Number(Math.max(0.08, liveOffset - started.startOffset).toFixed(3)),
            velocity: started.velocity,
          });
          recActiveNotesRef.current.delete(pitch);
        }
      }
    },
    [phase, playMode, recordingState]
  );

  // Computer Keyboard Handler (dynamic custom KeyMapping)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'piano') return;
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (isResultOpen) return;

      if (e.code === 'Space' && playMode !== 'free') {
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      const key = codeToKeyMap.get(e.code);
      if (key) {
        e.preventDefault();
        handleUserNoteOn(key.pitch, 0.86);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = codeToKeyMap.get(e.code);
      if (key) {
        handleUserNoteOff(key.pitch);
      }
    };

    const onBlur = () => {
      audioEngine.stopAllNotes();
      setActiveKeys(new Set());
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    activeTab,
    codeToKeyMap,
    handleTogglePlay,
    handleUserNoteOff,
    handleUserNoteOn,
    isResultOpen,
    playMode,
  ]);

  // Web MIDI Listener
  const scanMidiDevices = useCallback(async () => {
    const res = await webMidiManager.init({
      onNoteOn: (pitch, vel) => handleUserNoteOn(pitch, vel),
      onNoteOff: (pitch) => handleUserNoteOff(pitch),
      onDevicesChange: (devices, status) => {
        setMidiDevices(devices);
        setMidiStatus(status);
      },
    });
    setMidiDevices(res.devices);
    setMidiStatus(res.status);
  }, [handleUserNoteOff, handleUserNoteOn]);

  useEffect(() => {
    void scanMidiDevices();
  }, [scanMidiDevices]);

  // Recording Controls: Start -> Pause -> Resume -> Stop
  const handleStartRecording = async () => {
    setRecordingNotice(null);
    recActiveNotesRef.current.clear();
    recFinishedNotesRef.current = [];
    recAccumulatedSecRef.current = 0;
    recSegmentStartPerfRef.current = performance.now();
    setRecordingElapsed(0);

    const res = await audioEngine.startRecording(includeMic);
    if (res.micError) setRecordingNotice(res.micError);
    if (res.started) {
      setRecordingState('recording');
    }
  };

  const handlePauseRecording = () => {
    if (recordingState !== 'recording') return;
    const segDur = (performance.now() - recSegmentStartPerfRef.current) / 1000;
    const endOffset = recAccumulatedSecRef.current + segDur;

    // Close held notes cleanly at pause boundary
    recActiveNotesRef.current.forEach((info, pitch) => {
      recFinishedNotesRef.current.push({
        id: `rn-${Date.now()}-${pitch}`,
        pitch,
        noteName: midiToName(pitch),
        startTime: Number(info.startOffset.toFixed(3)),
        endTime: Number(endOffset.toFixed(3)),
        duration: Number(Math.max(0.08, endOffset - info.startOffset).toFixed(3)),
        velocity: info.velocity,
      });
    });
    recActiveNotesRef.current.clear();
    recAccumulatedSecRef.current = endOffset;

    audioEngine.pauseRecording();
    setRecordingState('paused');
  };

  const handleResumeRecording = () => {
    if (recordingState !== 'paused') return;
    recSegmentStartPerfRef.current = performance.now();
    audioEngine.resumeRecording();
    setRecordingState('recording');
  };

  const handleStopRecording = async () => {
    let totalDur = recAccumulatedSecRef.current;
    if (recordingState === 'recording') {
      totalDur += (performance.now() - recSegmentStartPerfRef.current) / 1000;
    }

    recActiveNotesRef.current.forEach((info, pitch) => {
      recFinishedNotesRef.current.push({
        id: `rn-${Date.now()}-${pitch}`,
        pitch,
        noteName: midiToName(pitch),
        startTime: Number(info.startOffset.toFixed(3)),
        endTime: Number(totalDur.toFixed(3)),
        duration: Number(Math.max(0.08, totalDur - info.startOffset).toFixed(3)),
        velocity: info.velocity,
      });
    });
    recActiveNotesRef.current.clear();
    setRecordingState('idle');

    const audioBlob = await audioEngine.stopRecording();
    const playedNotes = [...recFinishedNotesRef.current].sort(
      (a, b) => a.startTime - b.startTime
    );

    const report =
      playMode !== 'free' && phase === 'playing' && playedNotes.length > 0
        ? evaluatePerformance(
            selectedSong.notes,
            playedNotes,
            selectedSong.duration,
            liveScoreRef.current.maxCombo,
            settings.tolerances,
            settings.gradeThresholds
          )
        : undefined;

    const session: PerformanceSession = {
      id: `rec-${Date.now()}`,
      songId: selectedSong.id,
      songTitle:
        playMode === 'free'
          ? `Ghi âm tự do (${playedNotes.length} nốt)`
          : `Ghi âm · ${selectedSong.title}`,
      mode: playMode,
      createdAt: Date.now(),
      duration: Math.max(1, Math.round(totalDur)),
      playedNotes,
      audioBlob,
      report,
    };

    await savePerformanceSession(session);
    setSessions((prev) => [session, ...prev]);
    setRecordingNotice('Đã lưu bản ghi WAV + dữ liệu MIDI vào mục Thống kê.');
    window.setTimeout(() => setRecordingNotice(null), 3500);
  };

  // Song & Session Actions
  const handleSaveAnalyzedSong = async (song: SongRecord) => {
    await saveSongRecord(song);
    setSongs((prev) => {
      const exists = prev.some((s) => s.id === song.id);
      return exists ? prev.map((s) => (s.id === song.id ? song : s)) : [song, ...prev];
    });
  };

  const handleStartPlayingSong = async (
    song: SongRecord,
    mode: PlayMode = 'falling',
    opts?: {
      speed?: number;
      waitForKey?: boolean;
      loopStart?: number;
      loopEnd?: number;
      loopEnabled?: boolean;
    }
  ) => {
    await handleSaveAnalyzedSong(song);
    setSelectedSongId(song.id);
    setPlayMode(mode);

    const nextSpeed = mode === 'challenge' ? 1 : opts?.speed ?? 1;
    setPlaybackSpeed(nextSpeed);

    if (mode === 'practice') {
      setWaitForKey(opts?.waitForKey ?? true);
      setLoopEnabled(opts?.loopEnabled ?? false);
      setLoopStart(opts?.loopStart ?? 0);
      setLoopEnd(opts?.loopEnd ?? Math.min(Math.round(song.duration), 14));
    }

    setActiveTab('piano');
    const startAt = mode === 'practice' && opts?.loopEnabled ? opts.loopStart ?? 0 : 0;
    resetSongState(
      song,
      mode === 'free' ? 'idle' : 'playing',
      startAt,
      nextSpeed,
      mode
    );
  };

  const handleReplaySessionOnPiano = (session: PerformanceSession) => {
    const notes: NoteEvent[] = session.playedNotes.map((pn, idx) => ({
      id: `replay-${idx}`,
      pitch: pn.pitch,
      noteName: pn.noteName,
      startTime: Number((pn.startTime + 1.2).toFixed(3)),
      duration: pn.duration,
      velocity: pn.velocity,
      confidence: 1.0,
    }));
    const last = notes[notes.length - 1];
    const tempSong: SongRecord = {
      id: `replay-${session.id}`,
      title: session.songTitle,
      author: 'Phát lại bản ghi',
      duration: last ? last.startTime + last.duration + 1.5 : 8,
      bpm: 110,
      noteCount: notes.length,
      difficulty: 'Cơ bản',
      createdAt: session.createdAt,
      analysisStatus: 'edited',
      avgConfidence: 1.0,
      notes,
    };
    setSongs((prev) => [tempSong, ...prev.filter((s) => s.id !== tempSong.id)]);
    setSelectedSongId(tempSong.id);
    setPlayMode('falling');
    setActiveTab('piano');
    resetSongState(tempSong, 'playing', 0, 1, 'falling');
  };

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
  };

  const totalJudged =
    liveScore.perfect + liveScore.good + liveScore.ok + liveScore.miss;
  const liveAccuracy =
    totalJudged > 0
      ? Math.round(
          ((liveScore.perfect + liveScore.good * 0.75 + liveScore.ok * 0.45) /
            totalJudged) *
            100
        )
      : 100;
  const progressPct = Math.min(
    100,
    Math.max(0, (displayTime / Math.max(1, selectedSong.duration)) * 100)
  );

  // In Challenge mode during play, hide shortcut hints to test memory
  const effectiveShowLabels =
    playMode === 'challenge' && phase === 'playing' ? false : settings.showKeyLabels;

  return (
    <div className="h-screen w-screen flex bg-[#090B12] text-[#F1F5F9] overflow-hidden">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab !== 'piano' && phase === 'playing') {
            audioEngine.stopBackingAudio();
            setPhase('paused');
          }
          setActiveTab(tab);
        }}
        recordingBadge={recordingState === 'recording'}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {activeTab === 'home' && (
          <HomeView
            songs={songs}
            sessions={sessions}
            onNavigate={setActiveTab}
            onStartMode={(song, mode) => void handleStartPlayingSong(song, mode)}
          />
        )}

        {activeTab === 'analyzer' && (
          <AnalyzerView
            activeDraftSong={analyzerDraftSong}
            onSaveToLibrary={handleSaveAnalyzedSong}
            onStartPlayingSong={(song) => handleStartPlayingSong(song, 'falling')}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            songs={songs}
            onPlaySong={(song) => void handleStartPlayingSong(song, 'falling')}
            onPracticeSong={(song) =>
              void handleStartPlayingSong(song, 'practice', {
                speed: 0.75,
                waitForKey: true,
                loopEnabled: false,
              })
            }
            onEditSong={(song) => {
              setAnalyzerDraftSong(song);
              setActiveTab('analyzer');
            }}
            onDeleteSong={async (id) => {
              await deleteSongRecord(id);
              setSongs((prev) => {
                const next = prev.filter((s) => s.id !== id);
                if (selectedSongId === id && next.length > 0) {
                  setSelectedSongId(next[0].id);
                  resetSongState(next[0], 'idle');
                }
                return next;
              });
            }}
            onGoToUpload={() => {
              setAnalyzerDraftSong(null);
              setActiveTab('analyzer');
            }}
          />
        )}

        {activeTab === 'practice' && (
          <PracticeView
            songs={songs}
            selectedSong={selectedSong}
            onSelectSong={(id) => {
              const found = songs.find((s) => s.id === id);
              if (found) {
                setSelectedSongId(id);
                resetSongState(found, 'idle');
              }
            }}
            onLaunchPractice={(song, mode, opts) =>
              void handleStartPlayingSong(song, mode, opts)
            }
          />
        )}

        {activeTab === 'statistics' && (
          <StatisticsView
            sessions={sessions}
            onReplayNotesOnPiano={handleReplaySessionOnPiano}
            onDeleteSession={async (id) => {
              await deletePerformanceSession(id);
              setSessions((prev) => prev.filter((s) => s.id !== id));
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={updateSettings}
            midiStatus={midiStatus}
            midiDevices={midiDevices}
            onRescanMidi={() => void scanMidiDevices()}
          />
        )}

        {/* Active Studio Piano Stage */}
        {activeTab === 'piano' && (
          <div className="flex-1 min-h-0 flex flex-col pb-14 md:pb-0">
            {/* Top Studio Header & Transport Bar */}
            <header className="shrink-0 px-4 lg:px-6 py-2.5 border-b border-white/10 bg-[#0E111A] flex flex-wrap items-center justify-between gap-3">
              {/* Song Info + Transport */}
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Chọn bài hát"
                  value={selectedSong.id}
                  onChange={(e) => {
                    const found = songs.find((s) => s.id === e.target.value);
                    if (found) {
                      setSelectedSongId(found.id);
                      resetSongState(found, 'idle');
                    }
                  }}
                  className="max-w-[200px] truncate px-3 py-1.5 rounded-lg bg-[#161B28] border border-white/10 text-xs font-medium text-white focus:outline-none focus:border-[#8B5CF6]"
                >
                  {songs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>

                <span className="hidden xl:inline text-xs font-mono text-slate-400 tabular-nums">
                  {selectedSong.bpm} BPM · {selectedSong.noteCount} nốt
                </span>

                {playMode !== 'free' && (
                  <>
                    <button
                      type="button"
                      onClick={handleTogglePlay}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#8B5CF6] text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap"
                    >
                      {phase === 'playing' ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          Tạm dừng
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          {phase === 'paused' ? 'Tiếp tục' : 'START'}
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => resetSongState(selectedSong, 'idle')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#161B28] text-slate-200 hover:bg-[#1E2536] transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Đặt lại
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setAnalyzerDraftSong(null);
                    setActiveTab('analyzer');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#161B28] text-[#06B6D4] hover:bg-[#1E2536] border border-[#06B6D4]/25 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Tải nhạc
                </button>
              </div>

              {/* Mode, Speed, Sound, Metronome, Recording */}
              <div className="flex flex-wrap items-center gap-2">
                {/* 4 Modes Selector */}
                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161B28] border border-white/10">
                  {(
                    [
                      { id: 'free', label: 'Tự do' },
                      { id: 'falling', label: 'Nốt rơi' },
                      { id: 'practice', label: 'Luyện tập' },
                      { id: 'challenge', label: 'Thử thách' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPlayMode(m.id);
                        if (m.id === 'challenge') setPlaybackSpeed(1);
                        resetSongState(selectedSong, 'idle', 0, m.id === 'challenge' ? 1 : playbackSpeed, m.id);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        playMode === m.id
                          ? 'bg-[#8B5CF6] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Speed Selector (0.5x, 0.75x, 1x, 1.25x, 1.5x) */}
                {playMode !== 'free' && (
                  <select
                    aria-label="Tốc độ"
                    disabled={playMode === 'challenge'}
                    value={playMode === 'challenge' ? 1 : playbackSpeed}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="px-2 py-1.5 rounded-lg bg-[#161B28] border border-white/10 text-xs font-mono text-white disabled:opacity-50"
                  >
                    <option value={0.5}>0.5x</option>
                    <option value={0.75}>0.75x</option>
                    <option value={1}>1.0x</option>
                    <option value={1.25}>1.25x</option>
                    <option value={1.5}>1.5x</option>
                  </select>
                )}

                {/* Instrument */}
                <select
                  aria-label="Âm sắc"
                  value={settings.instrument}
                  onChange={(e) =>
                    updateSettings({
                      ...settings,
                      instrument: e.target.value as InstrumentType,
                    })
                  }
                  className="px-2 py-1.5 rounded-lg bg-[#161B28] border border-white/10 text-xs text-slate-200"
                >
                  <option value="grand">Grand Piano</option>
                  <option value="electric">Electric Piano</option>
                  <option value="musicbox">Hộp nhạc</option>
                </select>

                {/* Backing Audio Toggle (only if uploaded song has audio) */}
                {hasBackingAudio && playMode !== 'free' && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = backingVolume > 0 ? 0 : 0.22;
                      setBackingVolume(next);
                      if (next > 0 && phase === 'playing') {
                        startBackingIfEnabled(selectedSong, songTimeRef.current, playbackSpeed, playMode);
                      } else if (next === 0) {
                        audioEngine.stopBackingAudio();
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      backingVolume > 0
                        ? 'bg-[#06B6D4]/15 border-[#06B6D4]/40 text-[#06B6D4]'
                        : 'bg-[#161B28] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {backingVolume > 0 ? 'Nhạc gốc: Bật' : 'Nhạc gốc: Tắt'}
                  </button>
                )}

                {/* Metronome */}
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      ...settings,
                      metronomeEnabled: !settings.metronomeEnabled,
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                    settings.metronomeEnabled
                      ? 'bg-[#06B6D4]/15 border-[#06B6D4]/40 text-[#06B6D4]'
                      : 'bg-[#161B28] border-white/10 text-slate-400 hover:text-white'
                  }`}
                  title="Bật/tắt máy đếm nhịp Metronome"
                >
                  <Timer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Nhịp</span>
                </button>

                {/* Volume */}
                <label className="hidden xl:flex items-center gap-1.5 px-1 text-xs text-slate-300">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    aria-label="Âm lượng"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.volume}
                    onChange={(e) =>
                      updateSettings({ ...settings, volume: Number(e.target.value) })
                    }
                    className="w-14 accent-[#8B5CF6]"
                  />
                </label>

                {/* Key Labels Toggle */}
                <button
                  type="button"
                  disabled={playMode === 'challenge' && phase === 'playing'}
                  onClick={() =>
                    updateSettings({ ...settings, showKeyLabels: !settings.showKeyLabels })
                  }
                  className="p-1.5 rounded-lg bg-[#161B28] text-slate-300 hover:text-white disabled:opacity-40"
                  title="Ẩn/hiện chữ cái trên phím"
                >
                  {effectiveShowLabels ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                </button>

                {/* Recording Controls: Start / Pause / Resume / Stop + Mic toggle */}
                <div className="flex items-center gap-1.5 pl-1 border-l border-white/10">
                  {recordingState === 'idle' && (
                    <>
                      <label
                        className="hidden sm:flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer pr-1"
                        title="Chỉ xin quyền micro nếu bạn muốn thu thêm nhạc cụ bên ngoài"
                      >
                        <input
                          type="checkbox"
                          checked={includeMic}
                          onChange={(e) => setIncludeMic(e.target.checked)}
                          className="accent-rose-500"
                        />
                        <span>Mic</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleStartRecording()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#161B28] text-rose-300 hover:bg-[#1E2536] border border-rose-500/30 transition-colors whitespace-nowrap"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        Ghi âm
                      </button>
                    </>
                  )}

                  {recordingState !== 'idle' && (
                    <>
                      <span className="font-mono text-xs tabular-nums text-rose-400 px-1.5">
                        {recordingState === 'paused' ? 'Tạm dừng' : 'Đang ghi'}{' '}
                        {formatTime(recordingElapsed)}
                      </span>
                      <button
                        type="button"
                        onClick={
                          recordingState === 'recording'
                            ? handlePauseRecording
                            : handleResumeRecording
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#161B28] text-white hover:bg-[#1E2536] border border-white/10 whitespace-nowrap"
                      >
                        {recordingState === 'recording' ? 'Tạm dừng' : 'Tiếp tục'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStopRecording()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 whitespace-nowrap"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        Lưu
                      </button>
                    </>
                  )}
                </div>
              </div>
            </header>

            {/* Practice Section Bar (only when Mode === practice) */}
            {playMode === 'practice' && (
              <div className="shrink-0 px-4 lg:px-6 py-1.5 bg-[#121622] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={waitForKey}
                      onChange={(e) => setWaitForKey(e.target.checked)}
                      className="accent-[#06B6D4]"
                    />
                    <span>Chờ đúng phím mới chạy tiếp</span>
                  </label>

                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={loopEnabled}
                      onChange={(e) => setLoopEnabled(e.target.checked)}
                      className="accent-[#06B6D4]"
                    />
                    <Repeat className="w-3.5 h-3.5 text-[#06B6D4]" />
                    <span>Lặp đoạn A–B</span>
                  </label>
                </div>

                {loopEnabled && (
                  <div className="flex items-center gap-3 font-mono">
                    <label className="flex items-center gap-1.5 text-slate-400">
                      <span>A:</span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, Math.floor(selectedSong.duration) - 2)}
                        value={loopStart}
                        onChange={(e) => setLoopStart(Math.max(0, Number(e.target.value) || 0))}
                        className="w-14 px-1.5 py-0.5 rounded bg-[#090B12] border border-white/10 text-white"
                      />
                      <span>s</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-400">
                      <span>B:</span>
                      <input
                        type="number"
                        min={loopStart + 2}
                        max={Math.ceil(selectedSong.duration)}
                        value={loopEnd}
                        onChange={(e) =>
                          setLoopEnd(Math.max(loopStart + 2, Number(e.target.value) || 10))
                        }
                        className="w-14 px-1.5 py-0.5 rounded bg-[#090B12] border border-white/10 text-white"
                      />
                      <span>s</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* Live Score & Progress HUD */}
            {playMode !== 'free' && (
              <div className="shrink-0 px-4 lg:px-6 py-2 bg-[#090B12] border-b border-white/5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3 flex-1 min-w-0 max-w-md">
                  <span className="font-mono tabular-nums text-slate-400 shrink-0">
                    {formatTime(displayTime)} / {formatTime(selectedSong.duration)}
                  </span>
                  <div className="flex-1 h-1.5 bg-[#161B28] rounded-full overflow-hidden">
                    <div
                      style={{ width: `${progressPct}%` }}
                      className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-5 font-mono tabular-nums shrink-0">
                  <div>
                    <span className="text-slate-400 mr-1.5 font-sans">Điểm:</span>
                    <span className="text-white font-bold text-sm">
                      {liveScore.points.toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1.5 font-sans">Chính xác:</span>
                    <span className="text-[#06B6D4] font-bold text-sm">{liveAccuracy}%</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1.5 font-sans">Combo:</span>
                    <span className="text-[#8B5CF6] font-bold text-sm">{liveScore.combo}x</span>
                  </div>
                </div>
              </div>
            )}

            {/* Recording notice toast if any */}
            {recordingNotice && (
              <div className="shrink-0 px-4 py-1.5 bg-emerald-500/15 border-b border-emerald-500/30 text-xs text-emerald-300 text-center">
                {recordingNotice}
              </div>
            )}

            {/* Main Falling Notes + Virtual Piano Stage */}
            <div className="flex-1 min-h-0 flex flex-col">
              {playMode === 'free' ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-[#07090F] to-[#101524] space-y-3">
                  <p className="text-sm font-semibold text-white">
                    Chế độ Chơi Tự do (Free Play)
                  </p>
                  <p className="text-xs text-slate-400 max-w-md leading-relaxed">
                    Nhấn phím bất kỳ bằng chuột, cảm ứng đa điểm, bàn phím máy tính hoặc đàn MIDI ngoài. Hỗ trợ giữ phím ngân tự nhiên và đánh hợp âm nhiều nốt cùng lúc.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1 text-xs font-mono text-slate-300">
                    <span>Đang nhấn:</span>
                    <span className="text-[#06B6D4]">
                      {activeKeys.size > 0
                        ? Array.from(activeKeys)
                            .sort((a, b) => a - b)
                            .map(midiToName)
                            .join(' · ')
                        : '—'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="relative flex-1 min-h-0">
                  <FallingNotesCanvas
                    notes={notesState}
                    currentTimeRef={songTimeRef}
                    phase={phase}
                    activeKeys={activeKeys}
                    judgments={judgments}
                    keyMapping={settings.keyMapping}
                    showKeyLabels={effectiveShowLabels}
                  />

                  {phase === 'idle' && (
                    <div className="pointer-events-none absolute inset-x-0 top-5 flex justify-center px-4">
                      <div className="pointer-events-auto flex flex-wrap items-center gap-3 px-4 py-2 rounded-xl bg-[#121621]/90 border border-white/10 backdrop-blur-sm text-xs text-slate-200 shadow-lg">
                        <strong className="text-white">{selectedSong.title}</strong>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-400">
                          Nhấn <strong className="font-mono text-white">Space</strong> hoặc bấm{' '}
                          <strong className="text-[#06B6D4]">START</strong> để bắt đầu
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <PianoKeyboard
                activeKeys={activeKeys}
                targetKeys={targetKeys}
                wrongFlashKeys={wrongFlashKeys}
                keyMapping={settings.keyMapping}
                showKeyLabels={effectiveShowLabels}
                onKeyDown={(key: KeyConfig) => handleUserNoteOn(key.pitch, 0.88)}
                onKeyUp={(key: KeyConfig) => handleUserNoteOff(key.pitch)}
              />
            </div>
          </div>
        )}
      </div>

      <ResultModal
        isOpen={isResultOpen}
        song={selectedSong}
        report={latestReport}
        onReplay={() => resetSongState(selectedSong, 'playing')}
        onPracticeWeakSegment={(startSec, endSec) => {
          setIsResultOpen(false);
          setPlayMode('practice');
          setWaitForKey(true);
          setLoopEnabled(true);
          setLoopStart(Math.floor(startSec));
          setLoopEnd(Math.ceil(endSec));
          setPlaybackSpeed(0.75);
          resetSongState(selectedSong, 'playing', Math.floor(startSec), 0.75, 'practice');
        }}
        onClose={() => setIsResultOpen(false)}
      />
    </div>
  );
}

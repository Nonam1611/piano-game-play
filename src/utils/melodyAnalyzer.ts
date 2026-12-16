import {
  AnalysisSensitivity,
  ChordAnnotation,
  DifficultyLevel,
  NoteEvent,
  SongRecord,
} from '../types/piano';
import { audioEngine } from './audioEngine';
import {
  foldMidiToPlayableRange,
  freqToMidi,
  MAX_MIDI,
  midiToName,
  MIN_MIDI,
} from './musicTheory';

export function computeWaveformPeaks(buffer: AudioBuffer, bars = 100): number[] {
  const ch0 = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch0.length / bars));
  const peaks: number[] = [];
  let globalMax = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * step;
    const end = Math.min(ch0.length, start + step);
    let maxVal = 0;
    for (let j = start; j < end; j += Math.max(1, Math.floor(step / 64))) {
      const v = Math.abs(ch0[j]);
      if (v > maxVal) maxVal = v;
    }
    peaks.push(maxVal);
    if (maxVal > globalMax) globalMax = maxVal;
  }

  return peaks.map((p) => Math.max(0.05, p / globalMax));
}

export function estimateDifficulty(notes: NoteEvent[], duration: number): DifficultyLevel {
  if (notes.length === 0 || duration <= 0) return 'Cơ bản';
  const notesPerSec = notes.length / Math.max(1, duration);
  if (notesPerSec >= 2.6) return 'Nâng cao';
  if (notesPerSec >= 1.45) return 'Trung bình';
  return 'Cơ bản';
}

const CHORD_NOTE_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function inferChordsFromNotes(notes: NoteEvent[]): ChordAnnotation[] {
  if (notes.length < 3) return [];
  const chords: ChordAnnotation[] = [];
  const windowSec = 1.6;
  const maxTime = notes[notes.length - 1].startTime;

  for (let t = 1.0; t < maxTime; t += windowSec) {
    const slice = notes.filter((n) => n.startTime >= t && n.startTime < t + windowSec);
    if (slice.length === 0) continue;
    const pcCounts = new Map<number, number>();
    for (const n of slice) {
      const pc = ((n.pitch % 12) + 12) % 12;
      pcCounts.set(pc, (pcCounts.get(pc) ?? 0) + n.duration);
    }
    const sorted = Array.from(pcCounts.entries()).sort((a, b) => b[1] - a[1]);
    if (sorted.length >= 2) {
      const root = sorted[0][0];
      const hasMinorThird = pcCounts.has((root + 3) % 12);
      const hasMajorThird = pcCounts.has((root + 4) % 12);
      const label = hasMinorThird && !hasMajorThird
        ? `${CHORD_NOTE_CLASSES[root]}m`
        : CHORD_NOTE_CLASSES[root];
      if (chords.length === 0 || chords[chords.length - 1].label !== label) {
        chords.push({ time: Number(t.toFixed(2)), label });
      }
    }
  }
  return chords;
}

async function prepareMelodyBandMono(buffer: AudioBuffer, targetRate = 16000): Promise<Float32Array> {
  const targetLen = Math.max(1, Math.floor(buffer.duration * targetRate));
  try {
    const offline = new OfflineAudioContext(1, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = buffer;

    const hp1 = offline.createBiquadFilter();
    hp1.type = 'highpass';
    hp1.frequency.value = 220;
    hp1.Q.value = 0.7;

    const hp2 = offline.createBiquadFilter();
    hp2.type = 'highpass';
    hp2.frequency.value = 220;
    hp2.Q.value = 0.7;

    const lp1 = offline.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = 1650;
    lp1.Q.value = 0.7;

    const lp2 = offline.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = 1650;
    lp2.Q.value = 0.7;

    src.connect(hp1);
    hp1.connect(hp2);
    hp2.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(offline.destination);

    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } catch {
    const origRate = buffer.sampleRate;
    const numCh = buffer.numberOfChannels;
    const origLen = buffer.length;
    const ratio = origRate / targetRate;
    const dsLen = Math.floor(origLen / ratio);
    const out = new Float32Array(dsLen);
    for (let i = 0; i < dsLen; i++) {
      const idx = Math.floor(i * ratio);
      let s = 0;
      for (let c = 0; c < numCh; c++) s += buffer.getChannelData(c)[idx];
      out[i] = s / numCh;
    }
    return out;
  }
}

function detectPitchYIN(
  frame: Float32Array,
  sampleRate: number,
  yinThreshold: number
): { freq: number; confidence: number } | null {
  const len = frame.length;
  const halfLen = Math.floor(len / 2);
  const minTau = Math.max(4, Math.floor(sampleRate / 1350));
  const maxTau = Math.min(halfLen - 2, Math.floor(sampleRate / 180));

  if (maxTau <= minTau) return null;

  const diff = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = frame[i] - frame[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  let tauEstimate = -1;
  for (let tau = minTau; tau < maxTau; tau++) {
    if (cmndf[tau] < yinThreshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) return null;

  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxTau) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / betterTau;
  const confidence = Math.max(0, Math.min(1, 1 - cmndf[tauEstimate]));
  return { freq, confidence };
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_SCALE_INTERVALS = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE_INTERVALS = new Set([0, 2, 3, 5, 7, 8, 10]);

function detectDominantScale(pitchWeights: number[]): Set<number> {
  let bestScore = -Infinity;
  let bestSet = new Set<number>([0, 2, 4, 5, 7, 9, 11]);

  for (let root = 0; root < 12; root++) {
    let majScore = 0;
    let minScore = 0;
    for (let i = 0; i < 12; i++) {
      const pc = (root + i) % 12;
      majScore += pitchWeights[pc] * MAJOR_PROFILE[i];
      minScore += pitchWeights[pc] * MINOR_PROFILE[i];
    }
    if (majScore > bestScore) {
      bestScore = majScore;
      bestSet = new Set(Array.from(MAJOR_SCALE_INTERVALS).map((d) => (root + d) % 12));
    }
    if (minScore > bestScore) {
      bestScore = minScore;
      bestSet = new Set(Array.from(MINOR_SCALE_INTERVALS).map((d) => (root + d) % 12));
    }
  }
  return bestSet;
}

function snapMidiToScale(midi: number, scale: Set<number>): number {
  const pc = ((midi % 12) + 12) % 12;
  if (scale.has(pc)) return midi;
  if (scale.has((pc + 1) % 12)) return midi + 1;
  if (scale.has((pc + 11) % 12)) return midi - 1;
  return midi;
}

function foldSmoothly(rawMidi: number, prevMidi: number | null): number {
  const base = foldMidiToPlayableRange(rawMidi);
  if (prevMidi === null) return base;

  const candidates = [base];
  if (base - 12 >= MIN_MIDI) candidates.push(base - 12);
  if (base + 12 <= MAX_MIDI) candidates.push(base + 12);

  let best = base;
  let bestDist = Math.abs(base - prevMidi);
  for (const c of candidates) {
    const dist = Math.abs(c - prevMidi);
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

function estimateBpmFromNotes(notes: NoteEvent[]): number {
  if (notes.length < 4) return 110;
  const intervals: number[] = [];
  for (let i = 1; i < notes.length; i++) {
    const dt = notes[i].startTime - notes[i - 1].startTime;
    if (dt >= 0.16 && dt <= 1.2) {
      intervals.push(dt);
    }
  }
  if (intervals.length === 0) return 110;

  let bestBpm = 110;
  let bestScore = -1;
  for (let bpm = 72; bpm <= 156; bpm += 2) {
    const beat = 60 / bpm;
    let score = 0;
    for (const dt of intervals) {
      const ratio = dt / beat;
      const nearestSub = Math.round(ratio * 2) / 2;
      if (nearestSub > 0) {
        const err = Math.abs(ratio - nearestSub);
        if (err < 0.12) score += 1 - err * 4;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }
  return bestBpm;
}

export async function extractSongFromAudioBuffer(
  buffer: AudioBuffer,
  title: string,
  sensitivity: AnalysisSensitivity = 'melody',
  audioBlob?: Blob
): Promise<SongRecord> {
  const targetRate = 16000;
  const mono = await prepareMelodyBandMono(buffer, targetRate);

  const presets: Record<
    AnalysisSensitivity,
    {
      minDuration: number;
      minGap: number;
      energyFactor: number;
      yinThresh: number;
      medianWin: number;
      snapToScale: boolean;
      gridDiv: number;
    }
  > = {
    melody: {
      minDuration: 0.18,
      minGap: 0.22,
      energyFactor: 0.24,
      yinThresh: 0.14,
      medianWin: 7,
      snapToScale: true,
      gridDiv: 2,
    },
    balanced: {
      minDuration: 0.13,
      minGap: 0.15,
      energyFactor: 0.18,
      yinThresh: 0.18,
      medianWin: 5,
      snapToScale: true,
      gridDiv: 4,
    },
    detailed: {
      minDuration: 0.09,
      minGap: 0.1,
      energyFactor: 0.12,
      yinThresh: 0.23,
      medianWin: 3,
      snapToScale: false,
      gridDiv: 4,
    },
  };
  const cfg = presets[sensitivity];

  const frameSize = 1536;
  const hopSize = 320;
  const hopSec = hopSize / targetRate;

  interface FrameAnalysis {
    time: number;
    rms: number;
    midi: number | null;
    confidence: number;
  }

  const frames: FrameAnalysis[] = [];
  let maxRms = 0.0001;

  for (let pos = 0; pos + frameSize <= mono.length; pos += hopSize) {
    const slice = mono.subarray(pos, pos + frameSize);
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) sumSq += slice[i] * slice[i];
    const rms = Math.sqrt(sumSq / frameSize);
    if (rms > maxRms) maxRms = rms;
    frames.push({ time: pos / targetRate, rms, midi: null, confidence: 0 });
  }

  const energyGate = Math.max(0.006, maxRms * cfg.energyFactor);
  const pitchWeights = new Array<number>(12).fill(0);

  for (let f = 0; f < frames.length; f++) {
    if (frames[f].rms < energyGate) continue;
    const slice = mono.subarray(f * hopSize, f * hopSize + frameSize);
    const res = detectPitchYIN(slice, targetRate, cfg.yinThresh);
    if (res && res.confidence >= 0.72) {
      const m = freqToMidi(res.freq);
      frames[f].midi = m;
      frames[f].confidence = res.confidence;
      pitchWeights[((m % 12) + 12) % 12] += frames[f].rms * res.confidence;
    }
  }

  const detectedScale = detectDominantScale(pitchWeights);
  const halfWin = Math.floor(cfg.medianWin / 2);

  const smoothed: ({ midi: number; confidence: number } | null)[] = frames.map((_, idx) => {
    const vals: number[] = [];
    let confSum = 0;
    for (let k = -halfWin; k <= halfWin; k++) {
      const target = frames[idx + k];
      if (target && target.midi !== null) {
        vals.push(target.midi);
        confSum += target.confidence;
      }
    }
    if (vals.length < Math.ceil(cfg.medianWin * 0.6)) return null;
    vals.sort((a, b) => a - b);
    const med = vals[Math.floor(vals.length / 2)];
    return {
      midi: cfg.snapToScale ? snapMidiToScale(med, detectedScale) : med,
      confidence: Math.min(1, confSum / vals.length),
    };
  });

  const rawNotes: NoteEvent[] = [];
  let curMidi: number | null = null;
  let curStart = 0;
  let curRmsPeak = 0;
  let curConfSum = 0;
  let curConfCount = 0;
  let prevPlayableMidi: number | null = null;

  const flushNote = (endTime: number) => {
    if (curMidi === null) return;
    const dur = endTime - curStart;
    if (dur >= cfg.minDuration) {
      const folded = foldSmoothly(curMidi, prevPlayableMidi);
      prevPlayableMidi = folded;
      const velocity = Math.max(0.55, Math.min(1, curRmsPeak / Math.max(0.01, maxRms)));
      const avgConf = curConfCount > 0 ? curConfSum / curConfCount : 0.75;
      rawNotes.push({
        id: `a-${rawNotes.length}`,
        pitch: folded,
        noteName: midiToName(folded),
        startTime: Number(curStart.toFixed(3)),
        duration: Number(Math.min(2.0, dur).toFixed(3)),
        velocity: Number(velocity.toFixed(2)),
        confidence: Number(avgConf.toFixed(2)),
      });
    }
    curMidi = null;
  };

  for (let i = 0; i < frames.length; i++) {
    const sm = smoothed[i];
    const t = frames[i].time;
    const rms = frames[i].rms;
    const prevRms = i > 0 ? frames[i - 1].rms : rms;

    if (!sm) {
      flushNote(t);
      continue;
    }

    const isStrongOnset = rms > prevRms * 1.85 && rms > energyGate * 1.5;

    if (curMidi === null) {
      curMidi = sm.midi;
      curStart = t;
      curRmsPeak = rms;
      curConfSum = sm.confidence;
      curConfCount = 1;
    } else if (sm.midi !== curMidi || (isStrongOnset && t - curStart >= cfg.minGap)) {
      flushNote(t);
      curMidi = sm.midi;
      curStart = t;
      curRmsPeak = rms;
      curConfSum = sm.confidence;
      curConfCount = 1;
    } else {
      if (rms > curRmsPeak) curRmsPeak = rms;
      curConfSum += sm.confidence;
      curConfCount++;
    }
  }
  flushNote(frames.length * hopSec);

  const bpm = estimateBpmFromNotes(rawNotes);
  const gridStep = 60 / bpm / cfg.gridDiv;

  const quantizedNotes: NoteEvent[] = [];
  for (const n of rawNotes) {
    const snappedTime = Math.round(n.startTime / gridStep) * gridStep;
    const last = quantizedNotes[quantizedNotes.length - 1];
    if (last) {
      if (snappedTime - last.startTime < cfg.minGap) continue;
      if (last.startTime + last.duration > snappedTime - 0.03) {
        last.duration = Number(Math.max(0.1, snappedTime - last.startTime - 0.03).toFixed(3));
      }
    }
    quantizedNotes.push({
      ...n,
      startTime: Number(snappedTime.toFixed(3)),
    });
  }

  const firstNoteTime = quantizedNotes.length > 0 ? quantizedNotes[0].startTime : 0;
  const leadPad = firstNoteTime < 1.4 ? 1.4 - firstNoteTime : 0;
  const finalNotes = quantizedNotes.map((n, idx) => ({
    ...n,
    id: `audio-${Date.now()}-${idx}`,
    startTime: Number((n.startTime + leadPad).toFixed(3)),
  }));

  const avgConfidence =
    finalNotes.length > 0
      ? Number(
          (finalNotes.reduce((acc, n) => acc + n.confidence, 0) / finalNotes.length).toFixed(2)
        )
      : 0;

  const waveformPeaks = computeWaveformPeaks(buffer, 100);
  const lastEnd =
    finalNotes.length > 0
      ? finalNotes[finalNotes.length - 1].startTime + finalNotes[finalNotes.length - 1].duration + 1.5
      : buffer.duration;
  const totalDuration = Math.max(buffer.duration + leadPad, lastEnd);

  return {
    id: `song-${Date.now()}`,
    title: title.replace(/\.[^/.]+$/, ''),
    author: 'Phân tích từ âm thanh',
    duration: Number(totalDuration.toFixed(2)),
    bpm,
    noteCount: finalNotes.length,
    difficulty: estimateDifficulty(finalNotes, totalDuration),
    createdAt: Date.now(),
    analysisStatus: 'dsp_ready',
    avgConfidence,
    notes: finalNotes,
    chords: inferChordsFromNotes(finalNotes),
    audioBlob,
    audioLeadOffset: leadPad,
    waveformPeaks,
  };
}

export function parseMidiArrayBuffer(arrayBuffer: ArrayBuffer, title: string): SongRecord {
  const bytes = new Uint8Array(arrayBuffer);
  let pos = 0;

  const readStr = (len: number) => {
    let s = '';
    for (let i = 0; i < len && pos < bytes.length; i++) {
      s += String.fromCharCode(bytes[pos++]);
    }
    return s;
  };
  const readUint32 = () => {
    const val =
      ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    pos += 4;
    return val;
  };
  const readUint16 = () => {
    const val = (bytes[pos] << 8) | bytes[pos + 1];
    pos += 2;
    return val;
  };
  const readVarLen = () => {
    let value = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      value = (value << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return value;
  };

  if (readStr(4) !== 'MThd') {
    throw new Error('File MIDI không hợp lệ (thiếu header MThd).');
  }
  const headerLen = readUint32();
  readUint16(); // format
  const numTracks = readUint16();
  const division = readUint16();
  if (headerLen > 6) pos += headerLen - 6;

  const tpqn = (division & 0x8000) === 0 ? division : 480;

  interface RawMidiEvt {
    tick: number;
    type: 'tempo' | 'noteOn' | 'noteOff';
    tempoUs?: number;
    note?: number;
    velocity?: number;
    channel?: number;
  }

  const allEvents: RawMidiEvt[] = [];

  for (let t = 0; t < numTracks && pos < bytes.length; t++) {
    const chunkId = readStr(4);
    const chunkLen = readUint32();
    const trackEnd = Math.min(bytes.length, pos + chunkLen);
    if (chunkId !== 'MTrk') {
      pos = trackEnd;
      continue;
    }

    let absTick = 0;
    let runningStatus = 0;

    while (pos < trackEnd) {
      const delta = readVarLen();
      absTick += delta;
      if (pos >= trackEnd) break;

      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        const metaType = bytes[pos++];
        const len = readVarLen();
        if (metaType === 0x51 && len === 3 && pos + 3 <= trackEnd) {
          const tempoUs = (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
          allEvents.push({ tick: absTick, type: 'tempo', tempoUs });
        }
        pos += len;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen();
        pos += len;
      } else {
        const eventType = status & 0xf0;
        const channel = status & 0x0f;
        const d1 = bytes[pos++];
        const d2 = eventType !== 0xc0 && eventType !== 0xd0 ? bytes[pos++] : 0;

        if (channel !== 9) {
          if (eventType === 0x90 && d2 > 0) {
            allEvents.push({ tick: absTick, type: 'noteOn', note: d1, velocity: d2 / 127, channel });
          } else if (eventType === 0x80 || (eventType === 0x90 && d2 === 0)) {
            allEvents.push({ tick: absTick, type: 'noteOff', note: d1, channel });
          }
        }
      }
    }
    pos = trackEnd;
  }

  allEvents.sort((a, b) => a.tick - b.tick);

  let currentTick = 0;
  let currentTime = 0;
  let usPerQuarter = 500000;
  let initialBpm = 120;
  let capturedBpm = false;

  const activeMap = new Map<string, { startTime: number; velocity: number; midi: number }>();
  const rawNotes: NoteEvent[] = [];

  for (const ev of allEvents) {
    const dtTicks = ev.tick - currentTick;
    if (dtTicks > 0) {
      currentTime += (dtTicks / tpqn) * (usPerQuarter / 1_000_000);
      currentTick = ev.tick;
    }

    if (ev.type === 'tempo' && ev.tempoUs) {
      usPerQuarter = ev.tempoUs;
      if (!capturedBpm) {
        initialBpm = Math.round(60_000_000 / usPerQuarter);
        capturedBpm = true;
      }
    } else if (ev.type === 'noteOn' && ev.note !== undefined) {
      const key = `${ev.channel}-${ev.note}`;
      activeMap.set(key, {
        startTime: currentTime,
        velocity: ev.velocity ?? 0.8,
        midi: ev.note,
      });
    } else if (ev.type === 'noteOff' && ev.note !== undefined) {
      const key = `${ev.channel}-${ev.note}`;
      const started = activeMap.get(key);
      if (started) {
        const pitch = foldMidiToPlayableRange(started.midi);
        const dur = Math.max(0.1, Math.min(2.4, currentTime - started.startTime));
        rawNotes.push({
          id: `m-${rawNotes.length}`,
          pitch,
          noteName: midiToName(pitch),
          startTime: started.startTime,
          duration: dur,
          velocity: started.velocity,
          confidence: 1.0,
        });
        activeMap.delete(key);
      }
    }
  }

  rawNotes.sort((a, b) => a.startTime - b.startTime || a.pitch - b.pitch);
  const deduped: NoteEvent[] = [];
  for (const n of rawNotes) {
    const duplicate = deduped.find(
      (prev) => prev.pitch === n.pitch && Math.abs(prev.startTime - n.startTime) < 0.05
    );
    if (!duplicate) {
      deduped.push({
        ...n,
        id: `midi-${Date.now()}-${deduped.length}`,
        startTime: Number((n.startTime + 1.4).toFixed(3)),
        duration: Number(n.duration.toFixed(3)),
      });
    }
  }

  if (deduped.length === 0) {
    throw new Error('Không tìm thấy nốt giai điệu hợp lệ trong file MIDI.');
  }

  const endTime = Math.max(...deduped.map((n) => n.startTime + n.duration)) + 1.5;

  return {
    id: `song-${Date.now()}`,
    title: title.replace(/\.[^/.]+$/, ''),
    author: 'File MIDI chuẩn',
    duration: Number(endTime.toFixed(2)),
    bpm: Math.max(40, Math.min(220, initialBpm)),
    noteCount: deduped.length,
    difficulty: estimateDifficulty(deduped, endTime),
    createdAt: Date.now(),
    analysisStatus: 'midi_ready',
    avgConfidence: 1.0,
    notes: deduped,
    chords: inferChordsFromNotes(deduped),
  };
}

export async function analyzeUploadedFile(
  file: File,
  sensitivity: AnalysisSensitivity = 'melody'
): Promise<{ song: SongRecord; audioBuffer?: AudioBuffer }> {
  const lower = file.name.toLowerCase();
  const arrayBuffer = await file.arrayBuffer();

  if (lower.endsWith('.mid') || lower.endsWith('.midi')) {
    return { song: parseMidiArrayBuffer(arrayBuffer, file.name) };
  }

  const ctx = audioEngine.ensureContext();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
  const song = await extractSongFromAudioBuffer(audioBuffer, file.name, sensitivity, file);
  if (song.notes.length === 0) {
    throw new Error(
      'Không tách được nốt rõ ràng. Hãy thử chuyển sang chế độ Cân bằng hoặc Chi tiết.'
    );
  }
  return { song, audioBuffer };
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const ctx = audioEngine.ensureContext();
  const buf = await blob.arrayBuffer();
  return ctx.decodeAudioData(buf);
}

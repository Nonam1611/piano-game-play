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
  FULL_MAX_MIDI,
  FULL_MIN_MIDI,
  midiToFreq,
  midiToName,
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
  if (notesPerSec >= 3.2) return 'Nâng cao';
  if (notesPerSec >= 1.6) return 'Trung bình';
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
      const label =
        hasMinorThird && !hasMajorThird
          ? `${CHORD_NOTE_CLASSES[root]}m`
          : CHORD_NOTE_CLASSES[root];
      if (chords.length === 0 || chords[chords.length - 1].label !== label) {
        chords.push({ time: Number(t.toFixed(2)), label });
      }
    }
  }
  return chords;
}

/**
 * Prepares 16 kHz mono signal with wide musical bandpass (55 Hz - 4200 Hz)
 * preserving C2-C7 classical piano fundamentals and harmonics.
 */
async function prepareMusicalMono(buffer: AudioBuffer, targetRate = 16000): Promise<Float32Array> {
  const targetLen = Math.max(1, Math.floor(buffer.duration * targetRate));
  try {
    const offline = new OfflineAudioContext(1, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = buffer;

    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 55;
    hp.Q.value = 0.7;

    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200;
    lp.Q.value = 0.7;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(offline.destination);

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

/**
 * Fast in-place Radix-2 Cooley-Tukey FFT
 */
function fftInPlace(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wCos = Math.cos(angle);
    const wSin = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let curCos = 1;
      let curSin = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tRe = curCos * real[oddIdx] - curSin * imag[oddIdx];
        const tIm = curCos * imag[oddIdx] + curSin * real[oddIdx];
        real[oddIdx] = real[evenIdx] - tRe;
        imag[oddIdx] = imag[evenIdx] - tIm;
        real[evenIdx] += tRe;
        imag[evenIdx] += tIm;

        const nextCos = curCos * wCos - curSin * wSin;
        curSin = curCos * wSin + curSin * wCos;
        curCos = nextCos;
      }
    }
  }
}

function clampToFullPianoRange(rawMidi: number): number {
  return foldMidiToPlayableRange(rawMidi, FULL_MIN_MIDI, FULL_MAX_MIDI);
}

function estimateBpmFromOnsets(times: number[]): number {
  if (times.length < 4) return 110;
  const intervals: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const dt = times[i] - times[i - 1];
    if (dt >= 0.14 && dt <= 1.2) {
      intervals.push(dt);
    }
  }
  if (intervals.length === 0) return 110;

  let bestBpm = 110;
  let bestScore = -1;
  for (let bpm = 72; bpm <= 160; bpm += 2) {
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
  sensitivity: AnalysisSensitivity = 'balanced',
  audioBlob?: Blob
): Promise<SongRecord> {
  const sampleRate = 16000;
  const mono = await prepareMusicalMono(buffer, sampleRate);

  const fftSize = 2048;
  const hopSize = 256; // 16ms resolution
  const hopSec = hopSize / sampleRate;
  const binHz = sampleRate / fftSize; // 7.8125 Hz
  const maxBin = Math.min(fftSize / 2 - 1, Math.ceil(4200 / binHz));
  const fluxMinBin = Math.max(2, Math.floor(65 / binHz));
  const fluxMaxBin = Math.min(maxBin, Math.ceil(3400 / binHz));

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  // Candidate pitches: C2 (36) to C7 (96) -> 61 pitches covering classical bass & treble
  const CAND_MIN = FULL_MIN_MIDI;
  const CAND_MAX = FULL_MAX_MIDI;
  const CAND_COUNT = CAND_MAX - CAND_MIN + 1;
  const harmonicWeights = [1.0, 0.62, 0.36, 0.2];

  // Precompute bin ranges for each candidate pitch & harmonic
  const pitchHarmonicBins: { binLow: number; binHigh: number; weight: number }[][] = [];
  const pitchSubBins: { binLow: number; binHigh: number }[] = [];

  for (let m = CAND_MIN; m <= CAND_MAX; m++) {
    const f0 = midiToFreq(m);
    const harmonics: { binLow: number; binHigh: number; weight: number }[] = [];
    for (let h = 1; h <= 4; h++) {
      const fh = f0 * h;
      if (fh > 4150) break;
      const bw = Math.max(1.0, fh * 0.029); // ~half semitone tolerance
      harmonics.push({
        binLow: Math.max(1, Math.floor((fh - bw) / binHz)),
        binHigh: Math.min(maxBin, Math.ceil((fh + bw) / binHz)),
        weight: harmonicWeights[h - 1],
      });
    }
    pitchHarmonicBins.push(harmonics);

    const subF = f0 * 0.5;
    const subBw = Math.max(1.0, subF * 0.029);
    pitchSubBins.push({
      binLow: Math.max(1, Math.floor((subF - subBw) / binHz)),
      binHigh: Math.min(maxBin, Math.ceil((subF + subBw) / binHz)),
    });
  }

  const numFrames = Math.max(0, Math.floor((mono.length - fftSize) / hopSize) + 1);
  const frameRms = new Float32Array(numFrames);
  const frameFlux = new Float32Array(numFrames);
  const frameSalience = new Array<Float32Array>(numFrames);

  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  const prevMag = new Float32Array(maxBin + 1);
  const curMag = new Float32Array(maxBin + 1);

  for (let f = 0; f < numFrames; f++) {
    const offset = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = mono[offset + i];
      sumSq += s * s;
      real[i] = s * hann[i];
      imag[i] = 0;
    }
    frameRms[f] = Math.sqrt(sumSq / fftSize);

    fftInPlace(real, imag);

    let flux = 0;
    for (let k = 1; k <= maxBin; k++) {
      const m = Math.sqrt(real[k] * real[k] + imag[k] * imag[k]);
      curMag[k] = m;
      if (k >= fluxMinBin && k <= fluxMaxBin) {
        const diff = m - prevMag[k];
        if (diff > 0) flux += diff;
      }
      prevMag[k] = m;
    }
    frameFlux[f] = flux;

    // Harmonic salience vector for this frame
    const sal = new Float32Array(CAND_COUNT);
    for (let pIdx = 0; pIdx < CAND_COUNT; pIdx++) {
      let score = 0;
      const harms = pitchHarmonicBins[pIdx];
      for (let h = 0; h < harms.length; h++) {
        const { binLow, binHigh, weight } = harms[h];
        let peak = 0;
        for (let b = binLow; b <= binHigh; b++) {
          if (curMag[b] > peak) peak = curMag[b];
        }
        score += weight * peak;
      }
      // Sub-harmonic suppression so 2nd harmonic doesn't overpower true root
      const sub = pitchSubBins[pIdx];
      let subPeak = 0;
      for (let b = sub.binLow; b <= sub.binHigh; b++) {
        if (curMag[b] > subPeak) subPeak = curMag[b];
      }
      sal[pIdx] = Math.max(0, score - 0.32 * subPeak);
    }
    frameSalience[f] = sal;
  }

  // Preset parameters tuned so ALL presets extract rich, complete songs
  const presets: Record<
    AnalysisSensitivity,
    {
      fluxMult: number;
      minOnsetFrames: number;
      allowPolyphony: boolean;
      polyRatio: number;
      silenceFloor: number;
      localRmsRatio: number;
    }
  > = {
    melody: {
      fluxMult: 1.48,
      minOnsetFrames: 10, // ~160ms min gap between onsets
      allowPolyphony: false,
      polyRatio: 0.9,
      silenceFloor: 0.004,
      localRmsRatio: 0.25,
    },
    balanced: {
      fluxMult: 1.28,
      minOnsetFrames: 7, // ~112ms
      allowPolyphony: true,
      polyRatio: 0.72,
      silenceFloor: 0.003,
      localRmsRatio: 0.2,
    },
    detailed: {
      fluxMult: 1.12,
      minOnsetFrames: 5, // ~80ms
      allowPolyphony: true,
      polyRatio: 0.58,
      silenceFloor: 0.002,
      localRmsRatio: 0.15,
    },
  };
  const cfg = presets[sensitivity];

  // Adaptive local RMS & adaptive Spectral Flux onset peak picking
  const rmsWin = 62; // ~1s each side
  const fluxWin = 18; // ~0.29s each side
  const onsetFrames: number[] = [];

  for (let f = 2; f < numFrames - 2; f++) {
    // Local RMS gate
    const rStart = Math.max(0, f - rmsWin);
    const rEnd = Math.min(numFrames - 1, f + rmsWin);
    let rSum = 0;
    for (let k = rStart; k <= rEnd; k++) rSum += frameRms[k];
    const localRms = rSum / (rEnd - rStart + 1);
    if (frameRms[f] < Math.max(cfg.silenceFloor, localRms * cfg.localRmsRatio)) {
      continue;
    }

    // Local Flux baseline
    const fStart = Math.max(0, f - fluxWin);
    const fEnd = Math.min(numFrames - 1, f + fluxWin);
    let fSum = 0;
    for (let k = fStart; k <= fEnd; k++) fSum += frameFlux[k];
    const localMeanFlux = fSum / (fEnd - fStart + 1);

    const curF = frameFlux[f];
    const isLocalPeak =
      curF >= frameFlux[f - 1] &&
      curF >= frameFlux[f - 2] &&
      curF > frameFlux[f + 1] &&
      curF >= frameFlux[f + 2];

    if (isLocalPeak && curF > localMeanFlux * cfg.fluxMult) {
      const last = onsetFrames[onsetFrames.length - 1];
      if (last === undefined || f - last >= cfg.minOnsetFrames) {
        onsetFrames.push(f);
      } else if (curF > frameFlux[last]) {
        onsetFrames[onsetFrames.length - 1] = f;
      }
    }
  }

  // Ensure sustained melodic sections without sharp percussive attacks also get segmented
  const allBoundaries: number[] = [];
  if (onsetFrames.length === 0 && numFrames > 10) {
    for (let f = 0; f < numFrames; f += 18) {
      if (frameRms[f] >= cfg.silenceFloor) allBoundaries.push(f);
    }
  } else {
    for (let i = 0; i < onsetFrames.length; i++) {
      const cur = onsetFrames[i];
      allBoundaries.push(cur);
      const next = i + 1 < onsetFrames.length ? onsetFrames[i + 1] : numFrames - 1;
      const gapFrames = next - cur;
      // Subdivide long sustained phrases > 0.55s if energy stays active
      if (gapFrames > 34) {
        for (let sub = cur + 22; sub < next - 12; sub += 22) {
          if (frameRms[sub] >= cfg.silenceFloor * 1.5) {
            allBoundaries.push(sub);
          }
        }
      }
    }
  }

  // Extract notes from each onset segment
  const rawNotes: NoteEvent[] = [];

  for (let b = 0; b < allBoundaries.length; b++) {
    const segStart = allBoundaries[b];
    const segEnd =
      b + 1 < allBoundaries.length ? allBoundaries[b + 1] : Math.min(numFrames - 1, segStart + 36);
    const bodyEnd = Math.min(segEnd, segStart + 10); // ~160ms attack+body window

    if (bodyEnd <= segStart) continue;

    // Average salience and RMS over segment body
    const avgSal = new Float32Array(CAND_COUNT);
    let rmsSum = 0;
    let count = 0;

    for (let f = segStart; f < bodyEnd; f++) {
      rmsSum += frameRms[f];
      const sal = frameSalience[f];
      for (let p = 0; p < CAND_COUNT; p++) {
        avgSal[p] += sal[p];
      }
      count++;
    }
    if (count === 0) continue;

    const avgRms = rmsSum / count;
    if (avgRms < cfg.silenceFloor) continue;

    // Find median salience to compute confidence
    const sortedSal = Array.from(avgSal).sort((a, bVal) => a - bVal);
    const medianSal = sortedSal[Math.floor(sortedSal.length / 2)] + 1e-6;

    // Rank candidate pitches
    const ranked = Array.from({ length: CAND_COUNT }, (_, idx) => ({
      midi: CAND_MIN + idx,
      score: avgSal[idx] / count,
    })).sort((a, bVal) => bVal.score - a.score);

    const top = ranked[0];
    if (!top || top.score <= 0) continue;

    const prominence = top.score / (medianSal / count);
    if (prominence < 1.35) continue; // skip pure white noise

    const startTime = segStart * hopSec;
    const rawDuration = Math.max(0.12, Math.min(1.8, (segEnd - segStart) * hopSec * 0.92));
    const velocity = Math.max(0.55, Math.min(1, avgRms * 4.2));
    const confidence = Math.max(0.5, Math.min(0.98, 0.48 + (prominence - 1.35) * 0.18));

    const primaryPitch = clampToFullPianoRange(top.midi);
    const pickedPitches = [primaryPitch];

    rawNotes.push({
      id: `n-${rawNotes.length}`,
      pitch: primaryPitch,
      noteName: midiToName(primaryPitch),
      startTime: Number(startTime.toFixed(3)),
      duration: Number(rawDuration.toFixed(3)),
      velocity: Number(velocity.toFixed(2)),
      confidence: Number(confidence.toFixed(2)),
    });

    // Optional polyphonic harmony / bass voices for chords & classical arpeggios
    if (cfg.allowPolyphony) {
      const maxExtraVoices = sensitivity === 'detailed' ? 2 : 1;
      let addedVoices = 0;
      for (let r = 1; r < ranked.length && addedVoices < maxExtraVoices; r++) {
        const cand = ranked[r];
        if (cand.score < top.score * cfg.polyRatio) break;
        const p2 = clampToFullPianoRange(cand.midi);
        const isDistinct = pickedPitches.every(
          (prevP) => Math.abs(p2 - prevP) >= 3 && Math.abs(p2 - prevP) !== 12
        );
        if (isDistinct) {
          pickedPitches.push(p2);
          addedVoices++;
          rawNotes.push({
            id: `n-${rawNotes.length}`,
            pitch: p2,
            noteName: midiToName(p2),
            startTime: Number(startTime.toFixed(3)),
            duration: Number(rawDuration.toFixed(3)),
            velocity: Number((velocity * 0.85).toFixed(2)),
            confidence: Number(Math.max(0.5, confidence * 0.9).toFixed(2)),
          });
        }
      }
    }
  }

  // Lead-in padding (+1.4s) so the first note falls comfortably from the top
  const firstNoteTime = rawNotes.length > 0 ? rawNotes[0].startTime : 0;
  const leadPad = firstNoteTime < 1.4 ? 1.4 - firstNoteTime : 0;
  const finalNotes = rawNotes.map((n, idx) => ({
    ...n,
    id: `audio-${Date.now()}-${idx}`,
    startTime: Number((n.startTime + leadPad).toFixed(3)),
  }));

  const bpm = estimateBpmFromOnsets(onsetFrames.map((f) => f * hopSec));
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
    author: 'Phân tích STFT + Harmonic Salience',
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
  readUint16();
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
        const pitch = foldMidiToPlayableRange(started.midi, FULL_MIN_MIDI, FULL_MAX_MIDI);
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
  sensitivity: AnalysisSensitivity = 'balanced'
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
      'Không tách được nốt rõ ràng từ file này. Hãy thử chuyển sang chế độ Chi tiết.'
    );
  }
  return { song, audioBuffer };
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const ctx = audioEngine.ensureContext();
  const buf = await blob.arrayBuffer();
  return ctx.decodeAudioData(buf);
}

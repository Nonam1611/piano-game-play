import { InstrumentType } from '../types/piano';
import { midiToFreq, parseChordLabelToVoicing } from './musicTheory';

interface ActiveVoice {
  stop: (immediate?: boolean) => void;
}

function createReverbImpulse(ctx: AudioContext, duration = 1.1, decay = 3.4): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const n = length - i;
      channelData[i] = (Math.random() * 2 - 1) * Math.pow(n / length, decay);
    }
  }
  return impulse;
}

export function encodeWavFromBuffer(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

class PianoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;

  private activeVoices: Map<number, ActiveVoice> = new Map();
  private autoDurationTimers: Map<number, number> = new Map();
  private backingSource: AudioBufferSourceNode | null = null;
  private backingGain: GainNode | null = null;
  private bgGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: BlobPart[] = [];
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private metronomeTimer: number | null = null;
  private metronomeEnabled = false;
  private metronomeBpm = 110;
  private metronomeNextTime = 0;
  private metronomeBeat = 0;

  private ambientTimer: number | null = null;
  private ambientEnabled = false;
  private ambientBpm = 76;
  private ambientNextTime = 0;
  private ambientStep = 0;

  private instrument: InstrumentType = 'grand';
  private volume = 0.85;
  private backingVolume = 0.25;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.95;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.14;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createReverbImpulse(this.ctx, 1.1, 3.2);

      this.backingGain = this.ctx.createGain();
      this.backingGain.gain.value = this.backingVolume;

      this.bgGain = this.ctx.createGain();
      this.bgGain.gain.value = this.backingVolume;

      // Soft noise buffer for subtle brushed percussion
      const noiseLen = Math.floor(this.ctx.sampleRate * 0.2);
      const nBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
      const nData = nBuf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        nData[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nBuf;

      this.dryGain.connect(this.masterGain);
      this.wetGain.connect(this.reverbNode);
      this.reverbNode.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);

      try {
        this.recordDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.recordDest);
      } catch {
        this.recordDest = null;
      }

      // Separate buses for background music & uploaded original audio
      this.backingGain.connect(this.ctx.destination);
      this.bgGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // ignore
      }
    }
  }

  public getCurrentTime(): number {
    return this.ensureContext().currentTime;
  }

  public setInstrument(inst: InstrumentType) {
    this.instrument = inst;
  }

  public setVolume(val: number) {
    const safe = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0.85;
    this.volume = safe;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
  }

  public setBackingVolume(val: number) {
    const safe = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0.25;
    this.backingVolume = safe;
    if (this.ctx) {
      if (this.backingGain) {
        this.backingGain.gain.setValueAtTime(this.backingVolume, this.ctx.currentTime);
      }
      if (this.bgGain) {
        this.bgGain.gain.setValueAtTime(this.backingVolume, this.ctx.currentTime);
      }
    }
  }

  public setMetronome(enabled: boolean, bpm: number) {
    this.metronomeEnabled = enabled;
    this.metronomeBpm = Math.max(40, Math.min(240, bpm || 110));

    if (!enabled) {
      if (this.metronomeTimer !== null) {
        window.clearInterval(this.metronomeTimer);
        this.metronomeTimer = null;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (this.metronomeTimer === null) {
      this.metronomeBeat = 0;
      this.metronomeNextTime = ctx.currentTime + 0.05;
      this.metronomeTimer = window.setInterval(() => {
        this.scheduleMetronomeTicks();
      }, 30);
    }
  }

  private scheduleMetronomeTicks() {
    if (!this.metronomeEnabled || !this.ctx) return;
    if (this.ctx.state === 'suspended') return;
    const lookAhead = 0.12;
    while (this.metronomeNextTime < this.ctx.currentTime + lookAhead) {
      const isAccent = this.metronomeBeat % 4 === 0;
      this.playMetronomeClick(this.metronomeNextTime, isAccent);
      const secPerBeat = 60 / this.metronomeBpm;
      this.metronomeNextTime += secPerBeat;
      this.metronomeBeat = (this.metronomeBeat + 1) % 4;
    }
  }

  private playMetronomeClick(when: number, isAccent: boolean) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isAccent ? 1280 : 880, when);
    osc.frequency.exponentialRampToValueAtTime(isAccent ? 600 : 420, when + 0.035);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(isAccent ? 0.24 : 0.15, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(when);
    osc.stop(when + 0.055);
  }

  public noteOn(pitch: number, velocity = 0.9): void {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        this.spawnVoice(ctx, pitch, velocity);
      });
      return;
    }
    this.spawnVoice(ctx, pitch, velocity);
  }

  private spawnVoice(ctx: AudioContext, pitch: number, velocity: number): void {
    if (!this.dryGain || !this.wetGain) return;

    const existing = this.activeVoices.get(pitch);
    if (existing) {
      existing.stop(true);
      this.activeVoices.delete(pitch);
    }

    const freq = midiToFreq(pitch);
    const now = ctx.currentTime;
    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    const oscs: OscillatorNode[] = [];
    const subGains: GainNode[] = [];

    if (this.instrument === 'grand') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(14000, freq * 11), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(650, freq * 3.0), now + 1.5);

      const partials = [
        { ratio: 1, type: 'triangle' as OscillatorType, amp: 0.82, detune: 0 },
        { ratio: 2, type: 'sine' as OscillatorType, amp: 0.36, detune: 1.2 },
        { ratio: 3, type: 'sine' as OscillatorType, amp: 0.16, detune: -1.0 },
        { ratio: 4, type: 'sine' as OscillatorType, amp: 0.08, detune: 0 },
      ];

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(freq * p.ratio, now);
        osc.detune.value = p.detune;
        g.gain.setValueAtTime(p.amp, now);
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        oscs.push(osc);
        subGains.push(g);
      });

      const peak = 0.55 * velocity;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.005);
      voiceGain.gain.exponentialRampToValueAtTime(peak * 0.48, now + 0.24);
      voiceGain.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    } else if (this.instrument === 'electric') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(9500, freq * 6.5), now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(450, freq * 1.8), now + 1.0);

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, now);
      g1.gain.setValueAtTime(0.84, now);

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, now);
      g2.gain.setValueAtTime(0.28, now);
      g2.gain.exponentialRampToValueAtTime(0.01, now + 0.32);

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(filter);
      g2.connect(filter);
      osc1.start(now);
      osc2.start(now);
      oscs.push(osc1, osc2);
      subGains.push(g1, g2);

      const peak = 0.52 * velocity;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.004);
      voiceGain.gain.exponentialRampToValueAtTime(peak * 0.55, now + 0.2);
      voiceGain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
    } else {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(14000, now);

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, now);
      g1.gain.setValueAtTime(0.8, now);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 3, now);
      g2.gain.setValueAtTime(0.26, now);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(filter);
      g2.connect(filter);
      osc1.start(now);
      osc2.start(now);
      oscs.push(osc1, osc2);
      subGains.push(g1, g2);

      const peak = 0.48 * velocity;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.003);
      voiceGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    }

    filter.connect(voiceGain);
    voiceGain.connect(this.dryGain);
    voiceGain.connect(this.wetGain);

    let stopped = false;
    const stop = (immediate = false) => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      const release = immediate ? 0.035 : 0.24;
      try {
        voiceGain.gain.cancelScheduledValues(t);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), t);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, t + release);
        window.setTimeout(() => {
          oscs.forEach((o) => {
            try {
              o.stop();
              o.disconnect();
            } catch {
              // ignore
            }
          });
          subGains.forEach((g) => g.disconnect());
          filter.disconnect();
          voiceGain.disconnect();
        }, release * 1000 + 35);
      } catch {
        // ignore
      }
    };

    this.activeVoices.set(pitch, { stop });
  }

  public noteOff(pitch: number): void {
    const voice = this.activeVoices.get(pitch);
    if (voice) {
      voice.stop(false);
      this.activeVoices.delete(pitch);
    }
  }

  public stopAllNotes(): void {
    this.autoDurationTimers.forEach((tid) => window.clearTimeout(tid));
    this.autoDurationTimers.clear();
    this.activeVoices.forEach((voice) => voice.stop(true));
    this.activeVoices.clear();
  }

  public playNoteForDuration(pitch: number, durationSec: number, velocity = 0.88): void {
    const prevTimer = this.autoDurationTimers.get(pitch);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      this.autoDurationTimers.delete(pitch);
    }
    this.noteOn(pitch, velocity);
    const tid = window.setTimeout(() => {
      this.autoDurationTimers.delete(pitch);
      this.noteOff(pitch);
    }, Math.max(95, durationSec * 1000));
    this.autoDurationTimers.set(pitch, tid);
  }

  private scheduleWarmPadChord(
    when: number,
    rootMidi: number,
    chordMidis: number[],
    durationSec: number,
    intensity = 1.0
  ) {
    if (!this.ctx || !this.bgGain) return;
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, when);
    filter.Q.value = 0.6;
    filter.connect(this.bgGain);

    // Warm Bass Root
    const bassOsc = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = 'sine';
    bassOsc.frequency.setValueAtTime(midiToFreq(rootMidi), when);
    bassGain.gain.setValueAtTime(0.0001, when);
    bassGain.gain.linearRampToValueAtTime(0.42 * intensity, when + 0.03);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.35, durationSec * 0.95));
    bassOsc.connect(bassGain);
    bassGain.connect(filter);
    bassOsc.start(when);
    bassOsc.stop(when + durationSec + 0.08);

    // Soft Pad Triad
    const perNoteAmp = (0.24 * intensity) / Math.max(1, chordMidis.length);
    chordMidis.forEach((m) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(m), when);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(perNoteAmp, when + 0.05);
      g.gain.exponentialRampToValueAtTime(perNoteAmp * 0.65, when + durationSec * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.4, durationSec * 0.98));
      osc.connect(g);
      g.connect(filter);
      osc.start(when);
      osc.stop(when + durationSec + 0.08);
    });
  }

  private scheduleSoftPercussion(when: number, type: 'kick' | 'brush') {
    if (!this.ctx || !this.bgGain) return;
    const ctx = this.ctx;
    if (type === 'kick') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, when);
      osc.frequency.exponentialRampToValueAtTime(38, when + 0.11);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.28, when + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
      osc.connect(g);
      g.connect(this.bgGain);
      osc.start(when);
      osc.stop(when + 0.16);
    } else if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3600, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.06, when + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.bgGain);
      src.start(when);
      src.stop(when + 0.07);
    }
  }

  public playAccompanimentBeat(
    chordLabel: string,
    beatIndex: number,
    beatDurationSec: number
  ): void {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended' || this.backingVolume <= 0) return;

    const when = ctx.currentTime + 0.01;
    const { rootMidi, chordMidis } = parseChordLabelToVoicing(chordLabel);
    const barBeat = ((beatIndex % 4) + 4) % 4;
    const safeBeatDur = Math.max(0.22, Math.min(1.5, beatDurationSec));

    if (barBeat === 0) {
      this.scheduleWarmPadChord(when, rootMidi, chordMidis, safeBeatDur * 2.2, 1.0);
      this.scheduleSoftPercussion(when, 'kick');
    } else if (barBeat === 2) {
      this.scheduleWarmPadChord(when, rootMidi + 7, chordMidis, safeBeatDur * 1.8, 0.72);
      this.scheduleSoftPercussion(when, 'kick');
    } else {
      this.scheduleSoftPercussion(when, 'brush');
      // Gentle arpeggiated harmonic touch on off-beats
      const arpPitch = chordMidis[barBeat % chordMidis.length];
      if (arpPitch && this.bgGain) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(midiToFreq(arpPitch + 12), when);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.linearRampToValueAtTime(0.08, when + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, when + safeBeatDur * 0.85);
        osc.connect(g);
        g.connect(this.bgGain);
        osc.start(when);
        osc.stop(when + safeBeatDur);
      }
    }
  }

  public setAmbientBg(enabled: boolean, bpm = 76): void {
    this.ambientEnabled = enabled;
    this.ambientBpm = Math.max(55, Math.min(140, bpm || 76));

    if (!enabled) {
      if (this.ambientTimer !== null) {
        window.clearInterval(this.ambientTimer);
        this.ambientTimer = null;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (this.ambientTimer === null) {
      this.ambientStep = 0;
      this.ambientNextTime = ctx.currentTime + 0.06;
      this.ambientTimer = window.setInterval(() => {
        this.scheduleAmbientTicks();
      }, 45);
    }
  }

  private scheduleAmbientTicks() {
    if (!this.ambientEnabled || !this.ctx || this.ctx.state === 'suspended') return;
    if (this.backingVolume <= 0) return;

    const progression = ['Cmaj7', 'Am7', 'Fmaj7', 'G6'];
    const secPerBeat = 60 / this.ambientBpm;
    const lookAhead = 0.2;

    while (this.ambientNextTime < this.ctx.currentTime + lookAhead) {
      const barIdx = Math.floor(this.ambientStep / 4) % progression.length;
      const barBeat = this.ambientStep % 4;
      const chordLabel = progression[barIdx];
      const { rootMidi, chordMidis } = parseChordLabelToVoicing(
        chordLabel === 'G6' ? 'G' : chordLabel
      );

      if (barBeat === 0) {
        this.scheduleWarmPadChord(
          this.ambientNextTime,
          rootMidi,
          chordMidis,
          secPerBeat * 3.8,
          0.9
        );
        this.scheduleSoftPercussion(this.ambientNextTime, 'kick');
      } else if (barBeat === 2) {
        this.scheduleSoftPercussion(this.ambientNextTime, 'brush');
      } else {
        this.scheduleSoftPercussion(this.ambientNextTime, 'brush');
      }

      this.ambientNextTime += secPerBeat;
      this.ambientStep++;
    }
  }

  public startBackingAudio(
    buffer: AudioBuffer,
    offsetSec = 0,
    playbackRate = 1,
    delaySec = 0
  ): void {
    this.stopBackingAudio();
    const ctx = this.ensureContext();
    if (!this.backingGain) return;

    const startSource = () => {
      if (!this.backingGain) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(this.backingGain);
      const safeOffset = Math.max(0, Math.min(buffer.duration - 0.05, offsetSec));
      const startWhen = ctx.currentTime + Math.max(0, delaySec);
      source.start(startWhen, safeOffset);
      this.backingSource = source;
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(startSource);
    } else {
      startSource();
    }
  }

  public stopBackingAudio(): void {
    if (this.backingSource) {
      try {
        this.backingSource.stop();
        this.backingSource.disconnect();
      } catch {
        // ignore
      }
      this.backingSource = null;
    }
  }

  public async startRecording(includeMic = false): Promise<{ started: boolean; micError?: string }> {
    const ctx = this.ensureContext();
    await this.unlock();
    if (!this.recordDest || typeof MediaRecorder === 'undefined') {
      return { started: false };
    }

    let micError: string | undefined;
    if (includeMic) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.micSource = ctx.createMediaStreamSource(this.micStream);
        this.micSource.connect(this.recordDest);
      } catch {
        micError = 'Không được cấp quyền Micro; hệ thống chỉ thu âm thanh đàn Piano ảo.';
      }
    }

    this.recordedChunks = [];
    const mimeTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', ''];
    let selectedMime = '';
    for (const mime of mimeTypes) {
      if (!mime || MediaRecorder.isTypeSupported(mime)) {
        selectedMime = mime;
        break;
      }
    }

    try {
      this.mediaRecorder = selectedMime
        ? new MediaRecorder(this.recordDest.stream, { mimeType: selectedMime })
        : new MediaRecorder(this.recordDest.stream);

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          this.recordedChunks.push(e.data);
        }
      };
      this.mediaRecorder.start(200);
      return { started: true, micError };
    } catch {
      this.cleanupMic();
      return { started: false, micError };
    }
  }

  public pauseRecording(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      try {
        this.mediaRecorder.pause();
      } catch {
        // ignore
      }
    }
  }

  public resumeRecording(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      try {
        this.mediaRecorder.resume();
      } catch {
        // ignore
      }
    }
  }

  private cleanupMic(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  public async stopRecording(): Promise<Blob | undefined> {
    const recorder = this.mediaRecorder;
    if (!recorder || recorder.state === 'inactive') {
      this.cleanupMic();
      return undefined;
    }

    const rawBlob: Blob = await new Promise((resolve) => {
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.recordedChunks, { type: mime }));
      };
      recorder.stop();
    });

    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.cleanupMic();

    if (rawBlob.size === 0) return undefined;

    try {
      const ctx = this.ensureContext();
      const arrayBuf = await rawBlob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      return encodeWavFromBuffer(decoded);
    } catch {
      return rawBlob;
    }
  }
}

export const audioEngine = new PianoAudioEngine();

import { InstrumentType } from '../types/piano';
import { midiToFreq } from './musicTheory';

interface ActiveVoice {
  stop: (immediate?: boolean) => void;
}

function createReverbImpulse(ctx: AudioContext, duration = 1.15, decay = 3.2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * duration);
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
  private pianoBus: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private presenceEq: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;

  private activeVoices: Map<number, ActiveVoice> = new Map();
  private backingSource: AudioBufferSourceNode | null = null;
  private backingGain: GainNode | null = null;
  private backingEq: BiquadFilterNode | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: BlobPart[] = [];
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  // Metronome scheduler state
  private metronomeTimer: number | null = null;
  private metronomeEnabled = false;
  private metronomeBpm = 110;
  private metronomeNextTime = 0;
  private metronomeBeat = 0;

  private instrument: InstrumentType = 'grand';
  private volume = 0.85;
  private backingVolume = 0;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.pianoBus = this.ctx.createGain();
      this.pianoBus.gain.value = 1.0;

      this.presenceEq = this.ctx.createBiquadFilter();
      this.presenceEq.type = 'highshelf';
      this.presenceEq.frequency.value = 2200;
      this.presenceEq.gain.value = 3.5;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.15;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.92;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.14;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createReverbImpulse(this.ctx, 1.15, 3.2);

      this.backingEq = this.ctx.createBiquadFilter();
      this.backingEq.type = 'peaking';
      this.backingEq.frequency.value = 700;
      this.backingEq.Q.value = 0.8;
      this.backingEq.gain.value = -5;

      this.backingGain = this.ctx.createGain();
      this.backingGain.gain.value = this.backingVolume;

      this.recordDest = this.ctx.createMediaStreamDestination();

      this.dryGain.connect(this.presenceEq);
      this.wetGain.connect(this.reverbNode);
      this.reverbNode.connect(this.presenceEq);

      this.presenceEq.connect(this.compressor);
      this.compressor.connect(this.pianoBus);
      this.pianoBus.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);
      this.masterGain.connect(this.recordDest);

      this.backingEq.connect(this.backingGain);
      this.backingGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getCurrentTime(): number {
    return this.ensureContext().currentTime;
  }

  public setInstrument(inst: InstrumentType) {
    this.instrument = inst;
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setBackingVolume(val: number) {
    this.backingVolume = Math.max(0, Math.min(1, val));
    if (this.backingGain && this.ctx) {
      this.backingGain.gain.setTargetAtTime(this.backingVolume, this.ctx.currentTime, 0.02);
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
    g.gain.linearRampToValueAtTime(isAccent ? 0.22 : 0.14, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(when);
    osc.stop(when + 0.055);
  }

  public noteOn(pitch: number, velocity = 0.88): void {
    const ctx = this.ensureContext();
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
        { ratio: 1, type: 'triangle' as OscillatorType, amp: 0.78, detune: 0 },
        { ratio: 2, type: 'sine' as OscillatorType, amp: 0.34, detune: 1.2 },
        { ratio: 3, type: 'sine' as OscillatorType, amp: 0.14, detune: -1.0 },
        { ratio: 4, type: 'sine' as OscillatorType, amp: 0.07, detune: 0 },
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

      const peak = 0.56 * velocity;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.004);
      voiceGain.gain.exponentialRampToValueAtTime(peak * 0.45, now + 0.25);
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
      g1.gain.setValueAtTime(0.8, now);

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
      g1.gain.setValueAtTime(0.75, now);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 3, now);
      g2.gain.setValueAtTime(0.24, now);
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
        setTimeout(() => {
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
        }, release * 1000 + 30);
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
    this.activeVoices.forEach((voice) => voice.stop(true));
    this.activeVoices.clear();
  }

  public playNoteForDuration(pitch: number, durationSec: number, velocity = 0.85): void {
    this.noteOn(pitch, velocity);
    window.setTimeout(() => {
      this.noteOff(pitch);
    }, Math.max(90, durationSec * 1000));
  }

  public startBackingAudio(
    buffer: AudioBuffer,
    offsetSec = 0,
    playbackRate = 1,
    delaySec = 0
  ): void {
    this.stopBackingAudio();
    const ctx = this.ensureContext();
    if (!this.backingEq) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    source.connect(this.backingEq);
    const safeOffset = Math.max(0, Math.min(buffer.duration - 0.05, offsetSec));
    const startWhen = ctx.currentTime + Math.max(0, delaySec);
    source.start(startWhen, safeOffset);
    this.backingSource = source;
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
      if (ctx.state === 'suspended') void ctx.resume();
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

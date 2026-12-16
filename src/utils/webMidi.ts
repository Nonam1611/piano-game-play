import { foldMidiToPlayableRange } from './musicTheory';

export type WebMidiStatus = 'unsupported' | 'ready' | 'no-devices' | 'denied';

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export interface WebMidiCallbacks {
  onNoteOn: (pitch: number, velocity: number) => void;
  onNoteOff: (pitch: number) => void;
  onDevicesChange?: (devices: MidiDeviceInfo[], status: WebMidiStatus) => void;
}

class WebMidiManager {
  private midiAccess: MIDIAccess | null = null;
  private callbacks: WebMidiCallbacks | null = null;

  public async init(callbacks: WebMidiCallbacks): Promise<{
    status: WebMidiStatus;
    devices: MidiDeviceInfo[];
  }> {
    this.callbacks = callbacks;

    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      return { status: 'unsupported', devices: [] };
    }

    try {
      this.midiAccess = await navigator.requestMIDIAccess();
      this.bindInputs();
      this.midiAccess.onstatechange = () => {
        this.bindInputs();
      };
      const devices = this.getConnectedDevices();
      const status: WebMidiStatus = devices.length > 0 ? 'ready' : 'no-devices';
      return { status, devices };
    } catch {
      return { status: 'denied', devices: [] };
    }
  }

  public getConnectedDevices(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const list: MidiDeviceInfo[] = [];
    this.midiAccess.inputs.forEach((input) => {
      if (input.state === 'connected') {
        list.push({
          id: input.id,
          name: input.name || 'Thiết bị MIDI',
          manufacturer: input.manufacturer || 'Không rõ',
        });
      }
    });
    return list;
  }

  private bindInputs() {
    if (!this.midiAccess) return;
    this.midiAccess.inputs.forEach((input) => {
      input.onmidimessage = (event: MIDIMessageEvent) => {
        if (!event.data || event.data.length < 2 || !this.callbacks) return;
        const status = event.data[0] & 0xf0;
        const rawPitch = event.data[1];
        const vel = event.data.length > 2 ? event.data[2] : 0;
        const pitch = foldMidiToPlayableRange(rawPitch);

        if (status === 0x90 && vel > 0) {
          this.callbacks.onNoteOn(pitch, vel / 127);
        } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
          this.callbacks.onNoteOff(pitch);
        }
      };
    });

    if (this.callbacks?.onDevicesChange) {
      const devices = this.getConnectedDevices();
      this.callbacks.onDevicesChange(devices, devices.length > 0 ? 'ready' : 'no-devices');
    }
  }
}

export const webMidiManager = new WebMidiManager();

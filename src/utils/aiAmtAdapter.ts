import { NoteEvent } from '../types/piano';

export interface AiAmtCapabilities {
  available: boolean;
  providerName: string;
  supportsPolyphonicTranscription: boolean;
  statusMessage: string;
}

export interface AiAmtResult {
  notes: NoteEvent[];
  bpm?: number;
  modelVersion: string;
}

/**
 * Adapter interface reserved for future deployment of a dedicated AI Automatic Music
 * Transcription (AMT) model such as Spotify Basic Pitch or a backend inference service.
 * Never returns fabricated/mock transcription data.
 */
export function getAiAmtCapabilities(): AiAmtCapabilities {
  return {
    available: false,
    providerName: 'Basic Pitch / Neural AMT (Chờ triển khai)',
    supportsPolyphonicTranscription: false,
    statusMessage:
      'Mô-đun AI đa âm chuyên sâu chưa được kết nối (sẽ triển khai ở giai đoạn sau). Hệ thống hiện đang sử dụng bộ phân tích tín hiệu Web Audio DSP & MIDI chuẩn thực tế.',
  };
}

export async function transcribeWithAiAmt(
  _audioBuffer: AudioBuffer
): Promise<AiAmtResult> {
  throw new Error(
    'Dịch vụ AI AMT chưa được kích hoạt. Vui lòng sử dụng bộ phân tích Web Audio DSP hoặc file MIDI.'
  );
}

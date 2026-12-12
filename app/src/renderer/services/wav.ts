// A recorded question as 16 kHz mono 16-bit WAV. Speech-to-text over OpenDev (whisper-1) refused
// the recorder's webm/opus with "429 upstream overloaded" 4 of 4 times (Dec 12), while the same
// question as WAV read right 9 of 9, so the app sends WAV.

/** The sample rate questions are sent at: plenty for speech, and a small upload (32 kB/s). */
export const SPEECH_RATE = 16000;

/** PCM samples (-1..1) as a WAV file (RIFF, 16-bit little-endian, mono). */
export function encodeWav(samples: Float32Array, sampleRate = SPEECH_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

/** Bytes as base64 (in chunks: a whole recording overflows String.fromCharCode's arguments). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * A recording (any format Chromium decodes, e.g. webm/opus) as 16 kHz mono WAV, or null if it
 * cannot be decoded here (the caller then sends the original).
 */
export async function toSpeechWav(encoded: ArrayBuffer): Promise<Uint8Array | null> {
  try {
    const context = new AudioContext();
    let decoded: AudioBuffer;
    try {
      decoded = await context.decodeAudioData(encoded);
    } finally {
      void context.close().catch(() => undefined);
    }
    const length = Math.max(1, Math.ceil(decoded.duration * SPEECH_RATE));
    const offline = new OfflineAudioContext(1, length, SPEECH_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination); // several channels are mixed down to one
    source.start();
    const rendered = await offline.startRendering();
    return encodeWav(rendered.getChannelData(0), SPEECH_RATE);
  } catch (error) {
    console.warn("[voice] the recording could not be turned into WAV", error);
    return null;
  }
}

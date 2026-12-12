// Microphone recording for push-to-talk (hold to talk, or the talk key to start and stop). Audio
// stays in memory; it is sent as 16 kHz mono WAV (see wav.ts for why not webm).
import { toBase64, toSpeechWav } from "./wav";

export interface Recording {
  base64: string;
  mimeType: string;
}

/** How many bars the toolbar's listening waveform has. */
export const MIC_BARS = 30;

export class Recorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  // A meter on the same stream, so the toolbar can show the voice's real level.
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  async start(): Promise<void> {
    if (this.recording) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
    this.chunks = [];
    this.recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (event) => event.data.size > 0 && this.chunks.push(event.data);
    this.recorder.start();
    try {
      this.context = new AudioContext();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.5;
      // Quiet rooms read near zero; speech fills the range.
      this.analyser.minDecibels = -80;
      this.analyser.maxDecibels = -20;
      this.context.createMediaStreamSource(stream).connect(this.analyser);
      this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    } catch {
      this.closeMeter(); // The meter is only for show: recording works without it.
    }
  }

  /**
   * The voice now as the waveform's bar levels (0..1), loudest in the middle: each bar reads a
   * band of the speech range (low bands in the middle, higher toward the ends). Null when not
   * recording.
   */
  levels(count = MIC_BARS): number[] | null {
    if (!this.analyser || !this.bins || !this.recording) return null;
    this.analyser.getByteFrequencyData(this.bins);
    const mid = (count - 1) / 2;
    return Array.from({ length: count }, (_, i) => {
      const edge = Math.abs(i - mid) / mid; // 0 in the middle, 1 at the ends
      const band = (this.bins![2 + Math.round(edge * 34)] ?? 0) / 255;
      return Math.round(Math.min(1, band ** 1.3 * 1.4 * (1 - edge * 0.3)) * 100) / 100;
    });
  }

  private closeMeter(): void {
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.analyser = null;
    this.bins = null;
  }

  /** Stops and returns the audio, or null if nothing was recorded. */
  stop(): Promise<Recording | null> {
    const recorder = this.recorder;
    if (!recorder || recorder.state !== "recording") return Promise.resolve(null);
    return new Promise((resolve) => {
      recorder.onstop = async () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        this.closeMeter();
        this.recorder = null;
        const blob = new Blob(this.chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return resolve(null);
        const encoded = await blob.arrayBuffer();
        const wav = await toSpeechWav(encoded.slice(0));
        console.info(`[voice] recorded ${blob.size} bytes of ${blob.type}; as WAV: ${wav ? wav.length : "failed"}`);
        if (wav) return resolve({ base64: toBase64(wav), mimeType: "audio/wav" });
        resolve({ base64: toBase64(new Uint8Array(encoded)), mimeType: blob.type.split(";")[0] ?? "audio/webm" });
      };
      recorder.stop();
    });
  }
}

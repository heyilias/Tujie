// Asking by voice, like push-to-talk: hold the mic (or press the talk key once to start, once to
// stop), and on release the question is written into the question box. It is not sent: the user
// reads it, may fix it, and presses Ask. The recorder and the speech-to-text are injected, so the
// flow is tested without a microphone.
import type { Recording } from "./Recorder";

export type VoiceStatus = "idle" | "listening" | "transcribing";

export interface VoiceRecorder {
  readonly recording: boolean;
  start(): Promise<void>;
  stop(): Promise<Recording | null>;
}

export interface VoiceState {
  status: VoiceStatus;
  /** The last question heard, written into the question box; `id` changes with each new one. */
  draft: { id: number; text: string } | null;
  /** Why the last attempt gave no text (null: it did, or nothing was tried). */
  problem: "unavailable" | "unheard" | null;
}

/** A press shorter than this is a tap (it only opens the question box): nothing is sent. */
export const MIN_HOLD_MS = 350;

export class VoiceQuestion {
  private state: VoiceState = { status: "idle", draft: null, problem: null };
  private starting: Promise<boolean> | null = null;
  private startedAt = 0;
  private drafts = 0;

  constructor(
    private readonly recorder: VoiceRecorder,
    private readonly transcribe: (recording: Recording) => Promise<string>,
    private readonly onChange: (state: VoiceState) => void,
    private readonly now: () => number = Date.now,
  ) {}

  get current(): VoiceState {
    return this.state;
  }

  /** Starts listening (the mic is pressed). True once the microphone records. */
  start(): Promise<boolean> {
    if (this.state.status === "transcribing") return Promise.resolve(false);
    if (this.starting) return this.starting;
    if (this.recorder.recording) return Promise.resolve(true);
    this.startedAt = this.now();
    this.set({ status: "listening", problem: null });
    this.starting = this.recorder.start().then(
      () => true,
      (error: unknown) => {
        console.error("[voice] the microphone did not open", error);
        this.set({ status: "idle", problem: "unavailable" });
        return false;
      },
    );
    return this.starting;
  }

  /** Stops listening (the mic is released): the question, as text, goes into the box. */
  async stop(): Promise<void> {
    const starting = this.starting;
    if (!starting) return;
    const started = await starting;
    this.starting = null;
    if (!started) return;
    const held = this.now() - this.startedAt;
    this.set({ status: "transcribing" });
    try {
      const recording = await this.recorder.stop();
      if (held < MIN_HOLD_MS || !recording) return this.set({ status: "idle" });
      const text = (await this.transcribe(recording)).trim();
      if (!text) return this.set({ status: "idle", problem: "unheard" });
      this.drafts += 1;
      this.set({ status: "idle", draft: { id: this.drafts, text } });
    } catch (error) {
      console.error("[voice] the question could not be read", error);
      this.set({ status: "idle", problem: "unavailable" });
    }
  }

  /** The talk key (it cannot see a release): the first press starts, the next one stops. */
  toggle(): Promise<unknown> {
    return this.starting ? this.stop() : this.start();
  }

  private set(patch: Partial<VoiceState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }
}

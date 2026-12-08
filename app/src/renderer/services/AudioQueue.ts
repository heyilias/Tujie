// Plays narration clips one after another, says which element is being spoken, and where the
// playback is (clip and time), the clock the glass follows. The player is injected so the queue
// logic is tested without real audio.
import type { Playhead } from "../state/conductor";

export interface Clip {
  elementId: string;
  url: string;
}

export interface Player {
  play(url: string, onEnded: () => void): void;
  stop(): void;
  pause(): void;
  resume(): void;
  /** Milliseconds into the clip being played. */
  position(): number;
}

export class HtmlAudioPlayer implements Player {
  private audio: HTMLAudioElement | null = null;

  play(url: string, onEnded: () => void): void {
    this.stop();
    const audio = new Audio(url);
    audio.onended = onEnded;
    audio.onerror = onEnded; // a broken clip must not block the rest
    this.audio = audio;
    void audio.play().catch(onEnded);
  }

  stop(): void {
    if (!this.audio) return;
    this.audio.onended = null;
    this.audio.onerror = null;
    this.audio.pause();
    this.audio = null;
  }

  pause(): void {
    this.audio?.pause();
  }

  resume(): void {
    void this.audio?.play().catch(() => undefined);
  }

  position(): number {
    return (this.audio?.currentTime ?? 0) * 1000;
  }
}

export class AudioQueue {
  private readonly pending: Clip[] = [];
  private current: Clip | null = null;
  /** Clips enqueued since the last clear: the current clip's index is counted from here. */
  private enqueued = 0;
  private muted = false;
  private paused = false;

  constructor(
    private readonly player: Player,
    private readonly onSpeaking: (elementId: string | null) => void,
  ) {}

  enqueue(clip: Clip): void {
    if (this.muted) return;
    this.pending.push(clip);
    this.enqueued += 1;
    if (!this.current && !this.paused) this.next();
  }

  /** Stops playback and forgets queued clips (new explanation, or the panel was hidden). */
  clear(): void {
    this.pending.length = 0;
    this.enqueued = 0;
    this.paused = false;
    this.player.stop();
    if (this.current) {
      this.current = null;
      this.onSpeaking(null);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.clear();
  }

  pause(): void {
    this.paused = true;
    this.player.pause();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.current) this.player.resume();
    else this.next();
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** True while a clip is playing or paused, or clips wait their turn. */
  isBusy(): boolean {
    return this.current !== null || this.pending.length > 0;
  }

  /** The clip being played (its index among the clips enqueued since the last clear) and
   * how far into it; null when nothing is playing. */
  now(): Playhead | null {
    if (!this.current) return null;
    return { clip: this.enqueued - this.pending.length - 1, ms: this.player.position() };
  }

  private next(): void {
    const clip = this.pending.shift() ?? null;
    this.current = clip;
    this.onSpeaking(clip?.elementId ?? null);
    if (clip) this.player.play(clip.url, () => this.next());
  }
}

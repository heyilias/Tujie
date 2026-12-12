import { describe, expect, it } from "vitest";
import type { Recording } from "@renderer/services/Recorder";
import { MIN_HOLD_MS, VoiceQuestion, type VoiceRecorder, type VoiceState } from "@renderer/services/VoiceQuestion";
import { encodeWav } from "@renderer/services/wav";

/** A microphone that records nothing real: it opens after `openMs` (or fails to). */
class FakeMic implements VoiceRecorder {
  recording = false;
  starts = 0;
  constructor(private readonly fails = false) {}
  async start() {
    this.starts += 1;
    await Promise.resolve();
    if (this.fails) throw new Error("NotAllowedError");
    this.recording = true;
  }
  async stop(): Promise<Recording | null> {
    if (!this.recording) return null;
    this.recording = false;
    return { base64: "UklGRg==", mimeType: "audio/wav" };
  }
}

function setup(options: { fails?: boolean; text?: string | Error } = {}) {
  const mic = new FakeMic(options.fails);
  const states: VoiceState[] = [];
  const sent: Recording[] = [];
  let clock = 1000;
  const voice = new VoiceQuestion(
    mic,
    async (recording) => {
      sent.push(recording);
      if (options.text instanceof Error) throw options.text;
      return options.text ?? " What does attention mean? ";
    },
    (state) => states.push(state),
    () => clock,
  );
  return { mic, voice, states, sent, wait: (ms: number) => (clock += ms) };
}

describe("asking by voice (hold to talk)", () => {
  it("listens while held, and on release writes the question in the box without sending it", async () => {
    const { voice, states, sent, wait } = setup();
    await voice.start();
    expect(voice.current.status).toBe("listening");
    wait(1500);
    await voice.stop();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.mimeType).toBe("audio/wav");
    expect(states.map((s) => s.status)).toEqual(["listening", "transcribing", "idle"]);
    expect(voice.current.draft).toEqual({ id: 1, text: "What does attention mean?" });
    // The next question replaces it with a new id (the boxes take a new one only).
    await voice.start();
    wait(900);
    await voice.stop();
    expect(voice.current.draft?.id).toBe(2);
  });

  it("handles a release that comes before the microphone has opened", async () => {
    const { mic, voice, wait } = setup();
    void voice.start();
    wait(800);
    await voice.stop(); // released while getUserMedia was still opening
    expect(mic.recording).toBe(false);
    expect(voice.current.draft?.text).toBe("What does attention mean?");
  });

  it("treats a tap as no question: nothing is sent", async () => {
    const { voice, sent, wait } = setup();
    await voice.start();
    wait(MIN_HOLD_MS - 100);
    await voice.stop();
    expect(sent).toHaveLength(0);
    expect(voice.current).toMatchObject({ status: "idle", draft: null, problem: null });
  });

  it("says so when the microphone or the speech-to-text fails, or nothing was heard", async () => {
    const noMic = setup({ fails: true });
    await noMic.voice.start();
    await noMic.voice.stop();
    expect(noMic.voice.current).toMatchObject({ status: "idle", problem: "unavailable", draft: null });

    const down = setup({ text: new Error("HTTP 502") });
    await down.voice.start();
    down.wait(1000);
    await down.voice.stop();
    expect(down.voice.current).toMatchObject({ status: "idle", problem: "unavailable" });

    const silent = setup({ text: "  " });
    await silent.voice.start();
    silent.wait(1000);
    await silent.voice.stop();
    expect(silent.voice.current).toMatchObject({ status: "idle", problem: "unheard", draft: null });
  });

  it("toggles with the talk key (press to start, press again to stop)", async () => {
    const { voice, wait } = setup();
    await voice.toggle();
    expect(voice.current.status).toBe("listening");
    wait(1200);
    await voice.toggle();
    expect(voice.current.draft?.text).toBe("What does attention mean?");
  });
});

describe("the recording sent for speech-to-text", () => {
  it("is 16 kHz mono 16-bit WAV", () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
    const view = new DataView(wav.buffer);
    const text = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect(wav.length).toBe(44 + 8);
    expect([view.getInt16(46, true), view.getInt16(48, true)]).toEqual([32767, -32768]);
  });
});

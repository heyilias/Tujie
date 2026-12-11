// The board's toolbar, keys, theme choice and the panel → board hand-off.
import { describe, expect, it } from "vitest";
import {
  TOOLBAR_IDLE_MS,
  initialToolbar,
  keyAction,
  reduceToolbar,
  toolbarButtons,
  toolbarVisible,
} from "@renderer/board/toolbar";
import { defaultTheme, otherTheme } from "@renderer/board/theme";
import { BOARD_END_MS, boardContentOf, clockChanged, isVoiced } from "@renderer/state/boardFeed";
import { initialPanelState, type PanelState } from "@renderer/state/panelState";

describe("the toolbar", () => {
  it("shows on hover, hides after a still moment, and when the pointer leaves", () => {
    let state = reduceToolbar(initialToolbar, { type: "enter", now: 1000 });
    expect(toolbarVisible(state, 1000, false)).toBe(true);
    expect(toolbarVisible(state, 1000 + TOOLBAR_IDLE_MS + 1, false)).toBe(false);
    state = reduceToolbar(state, { type: "move", now: 5000 });
    expect(toolbarVisible(state, 5100, false)).toBe(true);
    state = reduceToolbar(state, { type: "leave" });
    expect(toolbarVisible(state, 5100, false)).toBe(false);
  });

  it("stays while paused (under the pointer) or while the Ask box is open", () => {
    const inside = reduceToolbar(initialToolbar, { type: "enter", now: 0 });
    expect(toolbarVisible(inside, 99999, true)).toBe(true);
    const asking = reduceToolbar(initialToolbar, { type: "ask-open" });
    expect(toolbarVisible(asking, 99999, false)).toBe(true);
    expect(toolbarVisible(reduceToolbar(asking, { type: "ask-close" }), 99999, false)).toBe(false);
  });

  it("offers follow-ups only when the agent can answer them", () => {
    const enabled = (o: Parameters<typeof toolbarButtons>[0]) =>
      toolbarButtons(o).filter((b) => b.enabled).map((b) => b.action);
    expect(enabled({ hasSpec: true, busy: false, canFollowUp: true })).toContain("ask");
    expect(enabled({ hasSpec: true, busy: false, canFollowUp: false })).not.toContain("example");
    expect(enabled({ hasSpec: true, busy: true, canFollowUp: true })).not.toContain("ask");
    expect(enabled({ hasSpec: false, busy: true, canFollowUp: true })).toEqual(["panel", "theme", "close"]);
  });
});

describe("keys", () => {
  it("maps Space, R, Esc, P (and E, A, T) to actions", () => {
    expect(keyAction(" ", false)).toBe("toggle-pause");
    expect(keyAction("r", false)).toBe("replay");
    expect(keyAction("R", false)).toBe("replay");
    expect(keyAction("Escape", false)).toBe("close");
    expect(keyAction("p", false)).toBe("panel");
    expect(keyAction("e", false)).toBe("example");
    expect(keyAction("a", false)).toBe("ask");
    expect(keyAction("t", false)).toBe("theme");
    expect(keyAction("x", false)).toBeNull();
  });

  it("D draws the card again, only once it is drawn and idle", () => {
    expect(keyAction("d", false)).toBe("redraw");
    const enabled = (o: Parameters<typeof toolbarButtons>[0]) =>
      toolbarButtons(o).filter((b) => b.enabled).map((b) => b.action);
    expect(enabled({ hasSpec: true, busy: false, canFollowUp: true })).toContain("redraw");
    expect(enabled({ hasSpec: true, busy: true, canFollowUp: true })).not.toContain("redraw");
  });

  it("leaves typing alone (only Esc still closes)", () => {
    expect(keyAction(" ", true)).toBeNull();
    expect(keyAction("r", true)).toBeNull();
    expect(keyAction("Escape", true)).toBe("close");
  });
});

describe("the theme", () => {
  it("is the poster's card unless the user chose the lightboard (the old frosted glass is gone)", () => {
    expect(defaultTheme(null)).toBe("card");
    expect(defaultTheme("glass")).toBe("card");
    expect(defaultTheme("lightboard")).toBe("lightboard");
    expect(defaultTheme("nonsense")).toBe("card");
    expect(otherTheme("card")).toBe("lightboard");
    expect(otherTheme("lightboard")).toBe("card");
  });
});

describe("the panel → board feed", () => {
  const state: PanelState = {
    ...initialPanelState,
    status: "done",
    requestId: "r1",
    narration: [{ elementId: "e1", url: "/a.wav", durationMs: 900, part: "read", marks: [] }],
  };

  it("sends the answer without the voice's URLs", () => {
    const content = boardContentOf(state, { uiLanguage: null, voiced: true, hoveredId: "e1", demo: false });
    expect(content.narration).toEqual([{ elementId: "e1", durationMs: 900, part: "read", marks: [] }]);
    expect(content.uiLanguage).toBe("en");
    expect(content.canFollowUp).toBe(true);
    expect(content.hoveredId).toBe("e1");
    expect(boardContentOf({ ...state, requestId: "demo-x" }, { uiLanguage: "zh", voiced: false, hoveredId: null, demo: true }).canFollowUp).toBe(false);
  });

  it("is voiced only when the voice is on and the answer has one", () => {
    expect(isVoiced(state, true)).toBe(true);
    expect(isVoiced(state, false)).toBe(false);
    expect(isVoiced({ status: "done", narration: [] }, true)).toBe(false);
    expect(isVoiced({ status: "drawing", narration: [] }, true)).toBe(true);
  });

  it("sends a clock while it runs, and a stopped one only when it changed", () => {
    const stopped = { ms: BOARD_END_MS, playing: false, at: 1, voice: null };
    expect(clockChanged(null, stopped)).toBe(true);
    expect(clockChanged(stopped, { ...stopped, at: 2 })).toBe(false);
    expect(clockChanged(stopped, { ms: 5, playing: true, at: 3, voice: null })).toBe(true);
    // The voice starting (or moving) is a change too.
    expect(clockChanged(stopped, { ...stopped, voice: { ms: 0, playing: false } })).toBe(true);
    expect(clockChanged(stopped, { ...stopped, voice: { ms: 10, playing: true } })).toBe(true);
  });
});

describe("the listening waveform", () => {
  const still = { ms: 100, playing: false, at: 0, voice: null };
  it("sends every frame while the microphone records, and once more when it stops", () => {
    expect(clockChanged(still, { ...still, mic: [0.2, 0.5] })).toBe(true);
    expect(clockChanged({ ...still, mic: [0.2, 0.5] }, still)).toBe(true);
    expect(clockChanged(still, { ...still })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { StreamEvent } from "@shared/contracts";
import { HOOK_CLIP, initialPanelState, reducePanel, type PanelAction } from "@renderer/state/panelState";
import { readJsonLines } from "./helpers";

describe("panel reducer", () => {
  it("replays a recorded explanation to a finished panel", () => {
    const events = readJsonLines<StreamEvent>("fixtures", "events", "explain_flow.jsonl");
    const actions: PanelAction[] = [{ event: "local_request_started" }, ...events];
    const state = actions.reduce(reducePanel, initialPanelState);

    expect(state.status).toBe("done");
    expect(state.visualType).toBe("flow");
    expect(state.spec?.elements).toHaveLength(4);
    expect(state.partialSpec).toBeNull();
    expect(state.trace.map((step) => step.step)).toEqual(["route", "fill"]);
    expect(state.totalCostCny).toBeCloseTo(0.0502);
  });

  it("shows the partial spec while drawing", () => {
    const events = readJsonLines<StreamEvent>("fixtures", "events", "explain_flow.jsonl");
    const upToPartial = events.slice(0, events.findIndex((e) => e.event === "spec_partial") + 1);
    const state = upToPartial.reduce(reducePanel, initialPanelState);
    expect(state.status).toBe("drawing");
    expect(state.partialSpec?.elements).toHaveLength(2);
  });

  it("keeps the error and its fallback", () => {
    const state = reducePanel(initialPanelState, {
      event: "error",
      request_id: "r",
      code: "model_timeout",
      message: "The model took too long.",
      fallback: "text_card",
    });
    expect(state.status).toBe("error");
    expect(state.error).toEqual({ code: "model_timeout", message: "The model took too long.", fallback: "text_card" });
  });

  it("keeps the drawing during a follow-up and queues narration", () => {
    const events = readJsonLines<StreamEvent>("fixtures", "events", "explain_flow.jsonl");
    const done = events.reduce(reducePanel, initialPanelState);
    const asking = reducePanel(done, { event: "local_followup_started", question: "why scale?" });
    expect(asking.status).toBe("waiting");
    expect(asking.spec).toBe(done.spec);
    expect(asking.question).toBe("why scale?");
    const spoken = reducePanel(asking, { event: "audio", request_id: "r", element_id: "e1", url: "/a.mp3", duration_ms: 900 });
    expect(spoken.narration).toEqual([{ elementId: "e1", url: "/a.mp3", durationMs: 900, part: null, marks: [], text: "" }]);
    const read = reducePanel(spoken, {
      event: "audio",
      request_id: "r",
      element_id: "e2",
      url: "/b.wav",
      duration_ms: 1200,
      part: "read",
      marks: [{ ms: 100, start: 0, end: 8, words: [0] }],
    });
    expect(read.narration[1]).toMatchObject({ part: "read", marks: [{ ms: 100, words: [0] }] });
  });

  it("keeps the narration script and clears it for a new request or follow-up", () => {
    const segment = {
      element_id: "e1",
      read: "dot product of the query with each key",
      read_language: "en" as const,
      say: "Each query is compared with every key.",
      note: "compare q·k",
      words: [{ text: "dot", box: [10, 20, 30, 14] as [number, number, number, number] }],
    };
    const scripted = reducePanel(initialPanelState, {
      event: "script",
      request_id: "r",
      language: "en",
      segments: [segment],
    });
    expect(scripted.script).toEqual([segment]);
    expect(reducePanel(scripted, { event: "local_followup_started", question: null }).script).toEqual([]);
    expect(reducePanel(scripted, { event: "local_request_started" }).script).toEqual([]);
  });
});


describe("the hook (the first sentence, before the drawing)", () => {
  const start = reducePanel(initialPanelState, { event: "local_request_started" });
  const hook = (url: string | null) => ({ event: "hook" as const, request_id: "r", language: "en" as const, text: " Errors flow backwards. ", url, duration_ms: 1500, marks: [{ ms: 0, start: 0, end: 6 }] });

  it("is shown at once, and its voice opens the narration", () => {
    const shown = reducePanel(start, hook(null));
    expect(shown.hook).toBe("Errors flow backwards.");
    expect(shown.narration).toEqual([]);
    const spoken = reducePanel(shown, hook("/audio/h"));
    expect(spoken.narration).toEqual([{ elementId: HOOK_CLIP, url: "/audio/h", durationMs: 1500, part: null, marks: [{ ms: 0, start: 0, end: 6 }], text: "Errors flow backwards." }]);
  });

  it("is only shown when its voice comes after the first clip", () => {
    const first = reducePanel(start, { event: "audio", request_id: "r", element_id: "e1", url: "/a", duration_ms: 900 });
    const late = reducePanel(first, hook("/audio/h"));
    expect(late.hook).toBe("Errors flow backwards.");
    expect(late.narration.map((c) => c.elementId)).toEqual(["e1"]);
  });

  it("is forgotten by a follow-up", () => {
    const spoken = reducePanel(reducePanel(start, hook(null)), { event: "local_followup_started", question: null });
    expect(spoken.hook).toBeNull();
  });
});

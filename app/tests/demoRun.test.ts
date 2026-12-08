import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StreamEvent } from "@shared/contracts";
import { recordedEvents, shiftRun } from "@shared/demoRun";
import { initialPanelState, reducePanel } from "@renderer/state/panelState";
import { glassSceneAt } from "@renderer/state/conductor";

const run = JSON.parse(
  readFileSync(new URL("../../contracts/fixtures/recordings/photosynthesis_en/run.json", import.meta.url), "utf8"),
) as { width: number; height: number; events: StreamEvent[] };

describe("a recorded demo run", () => {
  it("moves every screen box with the page, and nothing else", () => {
    const moved = shiftRun(
      { screen_rect: [0, 0, 10, 10], words: [{ text: "a", box: [1, 2, 3, 4] }], boxes: [[5, 5, 6, 6]], ms: [1, 2, 3, 4] },
      100,
      50,
    );
    expect(moved).toEqual({
      screen_rect: [100, 50, 110, 60],
      words: [{ text: "a", box: [101, 52, 103, 54] }],
      boxes: [[105, 55, 106, 56]],
      ms: [1, 2, 3, 4],
    });
  });

  it("ships a full run: drawing, script, voice clips, all inside its page", () => {
    const names = run.events.map((e) => e.event);
    expect(names).toContain("spec_final");
    expect(names).toContain("script");
    expect(names.filter((n) => n === "audio").length).toBeGreaterThan(1);
    expect(names).not.toContain("trace");
    const scene = glassSceneAt(replayed(0, 0), null);
    expect(scene?.notes.length).toBeGreaterThan(0);
    for (const u of scene?.underlines ?? [])
      for (const [x0, y0, x1, y1] of u.boxes) {
        expect(x0).toBeGreaterThanOrEqual(0);
        expect(y0).toBeGreaterThanOrEqual(0);
        expect(x1).toBeLessThanOrEqual(run.width);
        expect(y1).toBeLessThanOrEqual(run.height);
      }
  });

  it("replays through the reducer under the demo's request id, drawn where the page is", () => {
    const state = replayed(300, 200);
    expect(state.requestId).toBe("demo-photosynthesis_en");
    expect(state.status).toBe("done");
    expect(state.narration.length).toBe(run.events.filter((e) => e.event === "audio").length);
    expect(state.source?.screen_rect.slice(0, 2)).toEqual([300, 200]);
  });
});

function replayed(dx: number, dy: number) {
  const events = recordedEvents(shiftRun(run.events, dx, dy), "demo-photosynthesis_en");
  let state = reducePanel(initialPanelState, { event: "local_request_started" });
  for (const event of events) state = reducePanel(state, event);
  return state;
}

import { describe, expect, it, vi } from "vitest";
import { alive, safeSend, type SendTarget } from "../src/main/safeSend";

function fakeWindow(state: { win?: boolean; page?: boolean; throws?: boolean } = {}) {
  const send = vi.fn(() => {
    if (state.throws) throw new TypeError("Object has been destroyed");
  });
  const win: SendTarget = {
    isDestroyed: () => state.win ?? false,
    webContents: { isDestroyed: () => state.page ?? false, send },
  };
  return { win, send };
}

describe("sending to a window from main", () => {
  it("sends to a live window", () => {
    const { win, send } = fakeWindow();
    expect(safeSend(win, "board:state", { open: false })).toBe(true);
    expect(send).toHaveBeenCalledWith("board:state", { open: false });
  });

  it("never throws for a destroyed window or page (no error dialog while quitting)", () => {
    for (const state of [{ win: true }, { page: true }, { throws: true }]) {
      const { win } = fakeWindow(state);
      expect(() => safeSend(win, "board:state", { open: false })).not.toThrow();
      expect(safeSend(win, "board:state")).toBe(false);
    }
    expect(safeSend(null, "x")).toBe(false);
    expect(alive(undefined)).toBe(false);
  });
});

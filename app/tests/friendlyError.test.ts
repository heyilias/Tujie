// What the user is told when an explanation fails: a plain sentence and, when it can help, Retry.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../src/renderer/i18n/en.json";
import zh from "../src/renderer/i18n/zh.json";
import { describeFailure, FALLBACK_SUMMARIES, isFallbackCard } from "../src/renderer/state/friendlyError";
import { boardContentOf } from "../src/renderer/state/boardFeed";
import { initialPanelState, reducePanel } from "../src/renderer/state/panelState";

describe("describeFailure", () => {
  it.each([
    ["ocr_empty", "No text found.", "noText", false],
    ["unsupported_content", "no vision model", "noVision", false],
    ["model_timeout", "took too long", "slow", true],
    ["model_unavailable", "HTTP 502", "service", true],
    ["stream_closed", "The connection to the agent closed early.", "connection", true],
    ["internal", "Something went wrong. Please try again.", "generic", true],
  ])("agent code %s → %s", (code, message, kind, retry) => {
    expect(describeFailure(code, message)).toMatchObject({ kind, retry });
  });

  it.each([
    ["Failed to fetch", "starting"],
    ["TypeError: fetch failed", "starting"],
    ["net::ERR_CONNECTION_REFUSED", "starting"],
    ["agent refused the request: HTTP 429", "busy"],
    ["agent refused the request: HTTP 503", "service"],
    ["agent refused the request: HTTP 401", "generic"],
    ["request timed out", "slow"],
    ["something odd", "generic"],
  ])("a local error %j → %s", (message, kind) => {
    expect(describeFailure("local", message).kind).toBe(kind);
  });

  it("says offline first, whatever the error was", () => {
    expect(describeFailure("local", "Failed to fetch", false)).toMatchObject({ kind: "offline", retry: true });
    expect(describeFailure("model_unavailable", "HTTP 502", false).kind).toBe("offline");
  });

  it("never shows the technical message itself", () => {
    const failure = describeFailure("local", "TypeError: fetch failed ECONNREFUSED 127.0.0.1:8765");
    expect(en[failure.message]).not.toMatch(/fetch|ECONN|127\.0\.0\.1|HTTP/);
  });

  it("has every message in English and Chinese", () => {
    const kinds = ["ocr_empty", "unsupported_content", "model_timeout", "model_unavailable", "stream_closed", "internal"];
    const keys = new Set([
      ...kinds.map((code) => describeFailure(code, "").message),
      describeFailure("local", "Failed to fetch").message,
      describeFailure("local", "HTTP 429").message,
      describeFailure("local", "", false).message,
    ]);
    for (const key of keys) {
      expect(en[key]).toBeTruthy();
      expect(zh[key]).toMatch(/[一-鿿]/);
    }
    expect(zh.selectAgain).toContain("{hotkey}");
  });
});

describe("the board's failure", () => {
  const options = { uiLanguage: "en" as const, voiced: false, hoveredId: null, demo: false };

  it("is null while the explanation is fine", () => {
    const state = reducePanel(initialPanelState, { event: "local_request_started" });
    expect(boardContentOf(state, options).failure).toBeNull();
  });

  it("carries the plain message and Retry when the agent could not be reached", () => {
    const state = reducePanel(initialPanelState, { event: "local_failed", message: "Failed to fetch" });
    const content = boardContentOf(state, options);
    expect(content.failure).toMatchObject({ message: "failStarting", retry: true });
    expect(content.error).toBe("Failed to fetch"); // kept for the tooltip and the log
  });

  it("asks to select again when nothing could be read", () => {
    const state = reducePanel(initialPanelState, {
      event: "error",
      request_id: "r1",
      code: "ocr_empty",
      message: "No text found. Try selecting a larger or clearer area.",
      fallback: null,
    });
    expect(boardContentOf(state, options).failure).toMatchObject({ message: "failNoText", retry: false });
  });

  it("says offline when the computer has no network", () => {
    const state = reducePanel(initialPanelState, { event: "local_failed", message: "Failed to fetch" });
    expect(boardContentOf(state, { ...options, online: false }).failure?.message).toBe("failOffline");
  });
});

describe("the fallback card", () => {
  it("is recognised in both languages, and only it", () => {
    for (const summary of FALLBACK_SUMMARIES) expect(isFallbackCard({ type: "text_card", summary })).toBe(true);
    expect(isFallbackCard({ type: "text_card", summary: "A post about attention." })).toBe(false);
    expect(isFallbackCard({ type: "flow", summary: FALLBACK_SUMMARIES[0] ?? "" })).toBe(false);
    expect(isFallbackCard(null)).toBe(false);
  });

  it("matches the sentences the agent writes", () => {
    const agent = readFileSync(new URL("../../agent/src/tujie_agent/pipeline/fallback_card.py", import.meta.url), "utf-8");
    for (const summary of FALLBACK_SUMMARIES) expect(agent).toContain(summary);
  });

  it("offers Retry on the board once it is the answer", () => {
    const spec = { version: 1, type: "text_card", language: "en", title: "Key points", summary: FALLBACK_SUMMARIES[0], elements: [], glossary: [], body: { points: [] } };
    const state = { ...initialPanelState, status: "done" as const, requestId: "r1", spec } as unknown as Parameters<typeof boardContentOf>[0];
    const options = { uiLanguage: "en" as const, voiced: false, hoveredId: null, demo: false };
    expect(boardContentOf(state, options).fallback).toBe(true);
    expect(boardContentOf({ ...state, status: "drawing" }, options).fallback).toBe(false);
  });
});

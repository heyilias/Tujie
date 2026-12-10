import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pill } from "@renderer/board/Pill";

const render = (captions: boolean, language: "en" | "zh" = "en") =>
  renderToStaticMarkup(
    createElement(Pill, {
      rect: { x: 0, y: 0, width: 640, height: 50 },
      language,
      hotkey: "Ctrl+Shift+E",
      status: "speaking",
      canAsk: true,
      captions,
      onCaptions: () => undefined,
      onIntent: () => undefined,
    }),
  );

describe("the command pill", () => {
  it("has a CC button that shows whether captions are on", () => {
    expect(render(true)).toMatch(/aria-label="Captions" aria-pressed="true"/);
    expect(render(false)).toMatch(/aria-label="Captions" aria-pressed="false"/);
    expect(render(true, "zh")).toContain('aria-label="字幕"');
  });

  it("shows the language choices themselves, Auto chosen at first", () => {
    const html = render(true);
    expect(html).toContain('role="radiogroup" aria-label="Language"');
    for (const label of ["Auto", "中", "EN"]) expect(html).toContain(`>${label}</button>`);
    expect(html).toMatch(/aria-checked="true"[^>]*>Auto</);
  });
});

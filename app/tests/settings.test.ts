import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pill } from "@renderer/board/Pill";
import { runtimeBody } from "../src/main/agentRuntime";
import type { ModelSettings } from "@shared/ipc/channels";

const model: ModelSettings = {
  mode: "default",
  provider: "dashscope",
  baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  textModel: "qwen-plus",
  visionModel: "qwen-vl-max",
  localUrl: "http://127.0.0.1:11434/v1",
  localModel: "qwen2.5:7b",
};

describe("the Settings window's model choice", () => {
  it("leaves the agent on its own models by default", () => {
    expect(runtimeBody(model, "sk-1234")).toEqual({ mode: "default" });
  });

  it("sends a cloud choice with its key, and falls back to the default without one", () => {
    expect(runtimeBody({ ...model, mode: "cloud" }, "sk-1234")).toEqual({
      mode: "cloud",
      base_url: model.baseUrl,
      api_key: "sk-1234",
      text_model: "qwen-plus",
      vision_model: "qwen-vl-max",
    });
    expect(runtimeBody({ ...model, mode: "cloud" }, null)).toEqual({ mode: "default" });
  });

  it("sends a local choice without a key", () => {
    expect(runtimeBody({ ...model, mode: "local" }, "sk-1234")).toEqual({
      mode: "local",
      base_url: "http://127.0.0.1:11434/v1",
      text_model: "qwen2.5:7b",
    });
  });
});

describe("the pill's gear", () => {
  it("is there, labelled Settings", () => {
    const html = renderToStaticMarkup(
      createElement(Pill, {
        rect: { x: 0, y: 0, width: 640, height: 50 },
        language: "en",
        hotkey: "Ctrl+Shift+E",
        status: "speaking",
        canAsk: true,
        captions: true,
        onCaptions: () => undefined,
        onIntent: () => undefined,
      }),
    );
    expect(html).toContain('aria-label="Settings"');
  });
});

// English by default: the first-run picker preselects it, and the settings fall back to it.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WELCOME_COPY, Welcome } from "@renderer/panel/Welcome";

const userData = vi.hoisted(() => ({ dir: "" }));
vi.mock("electron", () => ({ app: { getPath: () => userData.dir } }));

import { DEFAULT_LANGUAGE, SettingsStore } from "../src/main/settings";

type ButtonProps = { onClick: () => void; autoFocus?: boolean; children: ReactNode };

/** The <button> elements Welcome returns, in order (it is a plain function of its props). */
function buttons(onChoose: (language: "en" | "zh") => void): ButtonProps[] {
  const found: ButtonProps[] = [];
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as ReactElement<{ children?: ReactNode }>;
    if (element.type === "button") found.push(element.props as unknown as ButtonProps);
    walk(element.props.children);
  };
  walk(Welcome({ onChoose }));
  return found;
}

describe("Welcome", () => {
  it("puts English first and focused, so Enter accepts it", () => {
    const chosen: string[] = [];
    const [english, chinese] = buttons((language) => chosen.push(language));
    expect(english?.autoFocus).toBe(true);
    expect(english?.children).toBe(WELCOME_COPY.en.choose);
    expect(chinese?.autoFocus).toBeFalsy();
    english?.onClick();
    chinese?.onClick();
    expect(chosen).toEqual(["en", "zh"]);
  });

  it("says that explanations follow the language you ask in, in both languages", () => {
    const html = renderToStaticMarkup(createElement(Welcome, { onChoose: () => undefined }));
    expect(html).toContain("follow the language you ask in");
    expect(html).toContain("跟随你提问的语言");
    expect(html.indexOf(WELCOME_COPY.en.choose)).toBeLessThan(html.indexOf(WELCOME_COPY.zh.choose));
  });
});

describe("SettingsStore language", () => {
  beforeEach(() => {
    userData.dir = mkdtempSync(join(tmpdir(), "tujie-settings-"));
  });

  it("is English until the user chooses, while the picker still shows once", () => {
    const store = new SettingsStore();
    expect(DEFAULT_LANGUAGE).toBe("en");
    expect(store.get().language).toBeNull();
    expect(store.language()).toBe("en");
  });

  it("keeps the user's choice of Chinese, and saves it", () => {
    const store = new SettingsStore();
    store.set({ language: "zh" });
    expect(store.language()).toBe("zh");
    expect(JSON.parse(readFileSync(join(userData.dir, "settings.json"), "utf8"))).toMatchObject({ language: "zh" });
    expect(new SettingsStore().language()).toBe("zh");
  });

  it("ignores an invalid saved language", () => {
    writeFileSync(join(userData.dir, "settings.json"), JSON.stringify({ language: "fr" }), "utf8");
    const store = new SettingsStore();
    expect(store.get().language).toBeNull();
    expect(store.language()).toBe("en");
  });
});

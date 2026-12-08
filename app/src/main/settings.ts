import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import type { Settings, UiLanguage } from "@shared/ipc/channels";

/**
 * English until the user picks another language. `language` stays null until the first-run
 * picker is answered (so it is shown once), but everything that needs a language before then
 * uses this one. Explanations still follow the language a question is asked in.
 */
export const DEFAULT_LANGUAGE: UiLanguage = "en";

const DEFAULTS: Settings = { language: null, voiceOutput: true };

/** User settings, saved as JSON in the app's user-data folder. */
export class SettingsStore {
  private settings: Settings;
  private readonly path = join(app.getPath("userData"), "settings.json");
  private readonly listeners = new Set<(settings: Settings) => void>();

  constructor() {
    this.settings = { ...DEFAULTS, ...this.read() };
  }

  get(): Settings {
    return { ...this.settings };
  }

  /** The language to use now: the user's choice, or English before they have chosen. */
  language(): UiLanguage {
    return this.settings.language ?? DEFAULT_LANGUAGE;
  }

  set(patch: Partial<Settings>): Settings {
    this.settings = { ...this.settings, ...pick(patch) };
    writeFileSync(this.path, JSON.stringify(this.settings, null, 2), "utf8");
    for (const listener of this.listeners) listener(this.get());
    return this.get();
  }

  onChange(listener: (settings: Settings) => void): void {
    this.listeners.add(listener);
  }

  private read(): Partial<Settings> {
    try {
      return existsSync(this.path) ? pick(JSON.parse(readFileSync(this.path, "utf8")) as Partial<Settings>) : {};
    } catch {
      return {};
    }
  }
}

/** Only known keys with valid values get through (the renderer is not trusted blindly). */
function pick(patch: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (patch.language === "zh" || patch.language === "en" || patch.language === null) out.language = patch.language;
  if (typeof patch.voiceOutput === "boolean") out.voiceOutput = patch.voiceOutput;
  return out;
}

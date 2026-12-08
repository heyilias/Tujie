import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import type { Settings } from "@shared/ipc/channels";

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

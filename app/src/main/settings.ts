import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import type { ModelSettings, Settings, UiLanguage } from "@shared/ipc/channels";
import { LOCAL_SERVERS, PROVIDERS } from "@shared/providers";

/**
 * English until the user picks another language. `language` stays null until the first-run
 * picker is answered (so it is shown once), but everything that needs a language before then
 * uses this one. Explanations still follow the language a question is asked in.
 */
export const DEFAULT_LANGUAGE: UiLanguage = "en";

/** TuJie's own models (the agent's config.yaml) until the user saves another choice. */
export const DEFAULT_MODEL: ModelSettings = {
  mode: "default",
  provider: PROVIDERS[0]!.id,
  baseUrl: PROVIDERS[0]!.baseUrl,
  textModel: PROVIDERS[0]!.textModel,
  visionModel: PROVIDERS[0]!.visionModel,
  localUrl: LOCAL_SERVERS[0].baseUrl,
  localModel: LOCAL_SERVERS[0].example,
};

type Stored = Omit<Settings, "apiKey"> & { apiKeyEncrypted: string | null };

const DEFAULTS: Stored = { language: null, voiceOutput: true, model: DEFAULT_MODEL, apiKeyEncrypted: null };

/** User settings, saved as JSON in the app's user-data folder. The API key is encrypted with
 * the system's keychain (DPAPI on Windows) and never sent to a renderer: only whether one is
 * set and its last characters. */
export class SettingsStore {
  private stored: Stored;
  private readonly path = join(app.getPath("userData"), "settings.json");
  private readonly listeners = new Set<(settings: Settings) => void>();

  constructor() {
    const read = this.read();
    this.stored = { ...DEFAULTS, ...read, model: { ...DEFAULT_MODEL, ...(read.model ?? {}) } };
  }

  get(): Settings {
    const { language, voiceOutput, model } = this.stored;
    const key = this.apiKey();
    return { language, voiceOutput, model: { ...model }, apiKey: { set: key !== null, hint: key ? key.slice(-4) : "" } };
  }

  /** The language to use now: the user's choice, or English before they have chosen. */
  language(): UiLanguage {
    return this.stored.language ?? DEFAULT_LANGUAGE;
  }

  set(patch: Partial<Omit<Settings, "apiKey">>): Settings {
    const clean = pick(patch);
    this.stored = { ...this.stored, ...clean, model: { ...this.stored.model, ...(clean.model ?? {}) } };
    return this.save();
  }

  /** The decrypted key, for main only (the call to the agent on 127.0.0.1). */
  apiKey(): string | null {
    const encrypted = this.stored.apiKeyEncrypted;
    if (!encrypted) return null;
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
      return null;
    }
  }

  setApiKey(key: string | null): Settings {
    const value = key?.trim() ?? "";
    if (!value) this.stored.apiKeyEncrypted = null;
    else if (safeStorage.isEncryptionAvailable())
      this.stored.apiKeyEncrypted = safeStorage.encryptString(value.slice(0, 500)).toString("base64");
    else throw new Error("The system cannot encrypt the key on this computer.");
    return this.save();
  }

  onChange(listener: (settings: Settings) => void): void {
    this.listeners.add(listener);
  }

  private save(): Settings {
    writeFileSync(this.path, JSON.stringify(this.stored, null, 2), "utf8");
    const current = this.get();
    for (const listener of this.listeners) listener(current);
    return current;
  }

  private read(): Partial<Stored> {
    try {
      if (!existsSync(this.path)) return {};
      const raw = JSON.parse(readFileSync(this.path, "utf8")) as Partial<Stored>;
      const encrypted = typeof raw.apiKeyEncrypted === "string" ? raw.apiKeyEncrypted : null;
      return { ...pick(raw), apiKeyEncrypted: encrypted };
    } catch {
      return {};
    }
  }
}

const text = (value: unknown, max = 500): string | undefined => (typeof value === "string" ? value.trim().slice(0, max) : undefined);

/** Only known keys with valid values get through (the renderer is not trusted blindly). */
function pick(patch: Partial<Omit<Settings, "apiKey">>): Partial<Stored> {
  const out: Partial<Stored> = {};
  if (patch.language === "zh" || patch.language === "en" || patch.language === null) out.language = patch.language;
  if (typeof patch.voiceOutput === "boolean") out.voiceOutput = patch.voiceOutput;
  const model = patch.model as Partial<ModelSettings> | undefined;
  if (model && typeof model === "object") {
    const m: Partial<ModelSettings> = {};
    if (model.mode === "default" || model.mode === "cloud" || model.mode === "local") m.mode = model.mode;
    for (const key of ["provider", "baseUrl", "textModel", "visionModel", "localUrl", "localModel"] as const) {
      const value = text(model[key]);
      if (value !== undefined) m[key] = value;
    }
    out.model = m as ModelSettings;
  }
  return out;
}

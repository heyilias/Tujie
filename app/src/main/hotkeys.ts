import { globalShortcut } from "electron";

export interface HotkeyConfig {
  explain: string;
  talk: string;
}

export interface HotkeyHandlers {
  explain: () => void | Promise<void>;
  talk: () => void | Promise<void>;
}

/** Registers the global shortcuts from config.json. Changing a hotkey is a config change. */
export function registerHotkeys(config: HotkeyConfig, handlers: HotkeyHandlers): void {
  for (const name of Object.keys(handlers) as (keyof HotkeyHandlers)[]) {
    const accelerator = config[name];
    const ok = globalShortcut.register(accelerator, () => void handlers[name]());
    if (!ok) console.warn(`[hotkeys] ${accelerator} is taken by another app; change it in config.json`);
  }
}

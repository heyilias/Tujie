// Typed access to app/config.json (hotkeys, panel size, UI feature flags).
// Turning a feature off at the cut line is a change to config.json, not to code.
import raw from "../../config.json";

export interface AppConfig {
  hotkeys: { explain: string; talk: string };
  panel: { width: number; height: number };
  agent: { defaultBaseUrl: string };
  clipboardProbe: {
    enabled: boolean;
    timeoutMs: number;
    /**
     * Processes (name without ".exe", any case) where Ctrl+C is not "copy": terminals, IDEs with a
     * terminal pane, remote desktops. The probe skips them and the crop is OCR'd instead.
     */
    skipProcesses: string[];
  };
  features: {
    voiceInput: boolean;
    voiceOutput: boolean;
    exampleButton: boolean;
    glossary: boolean;
    tracePanel: boolean;
  };
}

export const appConfig: AppConfig = raw;

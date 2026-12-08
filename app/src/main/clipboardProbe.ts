// Clipboard probe: copy the user's current text selection, read it, then put the clipboard back.
// Exact text from PDFs and web pages is better than OCR of the screenshot.
//
// Pressing Ctrl+C is only safe where Ctrl+C means "copy". In a terminal it interrupts the running
// program (a training run, a server), and in a remote-desktop window it goes to the remote machine.
// So the probe first asks which process owns the window in front, and skips the listed ones
// (`clipboardProbe.skipProcesses` in config.json). Skipping loses nothing: the crop is still OCR'd.
import { clipboard, type NativeImage } from "electron";
import { appConfig } from "@shared/appConfig";
import type { ForegroundWindow, WindowsHelper } from "./windowsHelper";

export type ProbeDecision =
  | { probe: true; process: string; handle: string }
  /** `unknown`: the window or its process couldn't be read, so pressing keys isn't known to be safe. */
  | { probe: false; reason: "listed" | "unknown"; process: string | null };

/** "WindowsTerminal.exe " → "windowsterminal". Process names on Windows are case-insensitive. */
export function normalizeProcessName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\.exe$/, "");
}

/** Whether pressing Ctrl+C in this window is safe. Pure, so it is unit-tested. */
export function decideProbe(window: ForegroundWindow | null, skipProcesses: readonly string[]): ProbeDecision {
  const process = window?.process ? normalizeProcessName(window.process) : "";
  if (!window || !process) return { probe: false, reason: "unknown", process: null };
  const skipped = skipProcesses.some((name) => normalizeProcessName(name) === process);
  return skipped ? { probe: false, reason: "listed", process } : { probe: true, process, handle: window.handle };
}

interface SavedClipboard {
  text: string;
  html: string;
  rtf: string;
  image: NativeImage | null;
}

function save(): SavedClipboard {
  const image = clipboard.readImage();
  return {
    text: clipboard.readText(),
    html: clipboard.readHTML(),
    rtf: clipboard.readRTF(),
    image: image.isEmpty() ? null : image,
  };
}

function restore(saved: SavedClipboard): void {
  clipboard.clear();
  const data: Electron.Data = {};
  if (saved.text) data.text = saved.text;
  if (saved.html) data.html = saved.html;
  if (saved.rtf) data.rtf = saved.rtf;
  if (saved.image) data.image = saved.image;
  if (Object.keys(data).length > 0) clipboard.write(data);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Returns the selected text in the app in front, or null if nothing was selected or the app is
 * one where Ctrl+C isn't safe to press (then the clipboard is not touched at all).
 */
export async function probeSelectedText(
  helper: Pick<WindowsHelper, "foreground" | "pressCopy">,
  timeoutMs: number,
  skipProcesses: readonly string[] = appConfig.clipboardProbe.skipProcesses,
): Promise<string | null> {
  const decision = decideProbe(await helper.foreground(), skipProcesses);
  if (!decision.probe) {
    console.info(`[probe] skipped (${decision.reason}: ${decision.process ?? "?"}); the crop will be OCR'd`);
    return null;
  }

  const saved = save();
  clipboard.clear();
  try {
    if (!(await helper.pressCopy(decision.handle, timeoutMs))) return null;
    const deadline = Date.now() + 400;
    while (Date.now() < deadline) {
      const text = clipboard.readText();
      if (text.trim().length > 0) return text.trim();
      await sleep(30);
    }
    return null;
  } finally {
    restore(saved);
  }
}

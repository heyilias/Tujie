// The explain hotkey: probe the selected text, freeze the screen, let the user drag a box,
// then open the board on that display (the highlight on the selection, the explanation card
// beside it, the command pill) and hand the selection to the panel, which conducts it hidden:
// it comes out only when the user asks for it from the pill. One run at a time.
import { Notification, screen, type BrowserWindow, type Display } from "electron";
import type { AppConfig } from "@shared/appConfig";
import { isUsableSelection } from "@shared/geometry";
import { Channels, type OverlayRect, type SelectionCaptured, type UiLanguage } from "@shared/ipc/channels";
import type { Board } from "./board";
import { captureDisplay, cropSelection } from "./capture";
import { probeSelectedText } from "./clipboardProbe";
import { safeSend } from "./safeSend";
import type { Highlighter } from "./highlighter";
import { displayMapOf, displayRectToPhysical } from "./screenCoords";
import type { SettingsStore } from "./settings";
import type { WindowsHelper } from "./windowsHelper";
import { selectRegion } from "./windows";

export interface ExplainFlowDeps {
  panel: BrowserWindow;
  board: Board;
  helper: WindowsHelper;
  highlighter: Highlighter;
  settings: SettingsStore;
  config: AppConfig;
}

/** A run with no drag (the self-test): this box on this display, and no clipboard probe. */
export interface PresetSelection {
  display: Display;
  rect: OverlayRect;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What a failed run before the board opens tells the user (the board has its own messages). */
export const CAPTURE_FAILED: Record<UiLanguage, { title: string; body: string }> = {
  en: { title: "TuJie couldn't start", body: "Something went wrong while capturing the screen. Press the shortcut to try again." },
  zh: { title: "图解没能开始", body: "截取屏幕时出了点问题。请再按一次快捷键重试。" },
};

function notifyFailure(language: UiLanguage): void {
  try {
    if (!Notification.isSupported()) return;
    const { title, body } = CAPTURE_FAILED[language] ?? CAPTURE_FAILED.en;
    new Notification({ title, body, silent: true }).show();
  } catch (error) {
    console.error("[explain] notification", error);
  }
}

/** "CommandOrControl+Shift+E" → "Ctrl+Shift+E", as the pill shows it. */
export function hotkeyLabel(accelerator: string): string {
  return accelerator.replace(/CommandOrControl|CmdOrCtrl|Control/g, "Ctrl");
}

export class ExplainFlow {
  private busy = false;

  constructor(private readonly deps: ExplainFlowDeps) {}

  /** Resolves with the time the board was opened (ms, Date.now()), or null if nothing was selected. */
  async run(preset?: PresetSelection): Promise<number | null> {
    if (this.busy) return null;
    this.busy = true;
    try {
      return await this.explain(preset);
    } catch (error) {
      // Before the board opens there is nowhere to show a failure, so say it in a notification
      // rather than doing nothing (the user would think the hotkey is broken).
      console.error("[explain]", error);
      notifyFailure(this.deps.settings.language());
      return null;
    } finally {
      this.busy = false;
    }
  }

  private async explain(preset?: PresetSelection): Promise<number | null> {
    const { panel, board, helper, highlighter, settings, config } = this.deps;
    const display = preset?.display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const panelWasVisible = panel.isVisible();
    const boardWasOpen = board.isOpen();

    // Keep TuJie itself out of the probe and the screenshot.
    highlighter.clear();
    if (boardWasOpen) board.hide();
    if (panelWasVisible) panel.hide();
    if (panelWasVisible || boardWasOpen) await wait(80);

    const documentHint = await helper.foregroundTitle();
    const clipboardText =
      config.clipboardProbe.enabled && !preset ? await probeSelectedText(helper, config.clipboardProbe.timeoutMs) : null;
    const screenshot = await captureDisplay(display);

    const rect = preset?.rect ?? (await selectRegion(display, screenshot.toDataURL(), settings.language()));
    if (!rect || !isUsableSelection(rect)) {
      if (panelWasVisible) panel.show();
      return null;
    }
    const selectedAt = Date.now();

    const crop = cropSelection(screenshot, rect, display);
    const cropPngBase64 = crop.toPNG().toString("base64");
    const screenRect = displayRectToPhysical(rect, display);
    const selection: SelectionCaptured = { clipboardText, cropPngBase64, screenRect, documentHint };

    // The board lies over the whole display: the user's page shows through it untouched, the
    // selection is outlined in place, and the card docks beside it.
    const bounds = { ...display.bounds };
    board.show({
      bounds,
      workArea: { ...display.workArea },
      hotkey: hotkeyLabel(config.hotkeys.explain),
      display: displayMapOf(display),
      backdrop: { blur: null, sharp: null, paper: "transparent" },
      selection: screenRect,
      demo: false,
    });
    const onScreen = { x: display.bounds.x + rect.x, y: display.bounds.y + rect.y, width: rect.width, height: rect.height };
    console.log("[board] placed", JSON.stringify({ selection: onScreen, bounds, scale: display.scaleFactor, afterMs: Date.now() - selectedAt }));
    safeSend(panel, Channels.selectionCaptured, selection);
    return selectedAt;
  }
}

// The explain hotkey: probe the selected text, freeze the screen, let the user drag a box,
// then open the glass board over it and hand the selection to the panel (which stays hidden
// unless the user had it open). One run at a time.
import { screen, type BrowserWindow } from "electron";
import type { AppConfig } from "@shared/appConfig";
import { placeBoard } from "@shared/board";
import { isUsableSelection, placePanel } from "@shared/geometry";
import { Channels, type SelectionCaptured } from "@shared/ipc/channels";
import type { Board } from "./board";
import { captureDisplay, cropSelection } from "./capture";
import { probeSelectedText } from "./clipboardProbe";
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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The frozen screen for the frosted glass: JPEG is plenty under a 26 px blur, and fast to send. */
const BACKDROP_JPEG_QUALITY = 82;
/** The blurred backdrop's width at most (px): it is blurred 26 px, so detail is wasted on it. */
const BACKDROP_MAX_WIDTH = 1280;

function backdropOf(screenshot: Electron.NativeImage): Electron.NativeImage {
  const { width } = screenshot.getSize();
  return width > BACKDROP_MAX_WIDTH ? screenshot.resize({ width: BACKDROP_MAX_WIDTH, quality: "good" }) : screenshot;
}

export class ExplainFlow {
  private busy = false;

  constructor(private readonly deps: ExplainFlowDeps) {}

  async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.explain();
    } catch (error) {
      console.error("[explain]", error);
    } finally {
      this.busy = false;
    }
  }

  private async explain(): Promise<void> {
    const { panel, board, helper, highlighter, settings, config } = this.deps;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const panelWasVisible = panel.isVisible();
    const boardWasOpen = board.isOpen();

    // Keep TuJie itself out of the probe and the screenshot.
    highlighter.clear();
    if (boardWasOpen) board.hide();
    if (panelWasVisible) panel.hide();
    if (panelWasVisible || boardWasOpen) await wait(80);

    const documentHint = await helper.foregroundTitle();
    const clipboardText = config.clipboardProbe.enabled
      ? await probeSelectedText(helper, config.clipboardProbe.timeoutMs)
      : null;
    const screenshot = await captureDisplay(display);

    const rect = await selectRegion(display, screenshot.toDataURL(), settings.language());
    if (!rect || !isUsableSelection(rect)) {
      if (panelWasVisible) panel.show();
      return;
    }
    const selectedAt = Date.now();

    const crop = cropSelection(screenshot, rect, display);
    const cropPngBase64 = crop.toPNG().toString("base64");
    const screenRect = displayRectToPhysical(rect, display);
    const selection: SelectionCaptured = { clipboardText, cropPngBase64, screenRect, documentHint };

    // The board, exactly over the selection (grown to a useful size, kept on screen).
    const onScreen = { x: display.bounds.x + rect.x, y: display.bounds.y + rect.y, width: rect.width, height: rect.height };
    const bounds = placeBoard(onScreen, display.workArea);
    const wholeDisplay = displayRectToPhysical({ x: 0, y: 0, width: display.bounds.width, height: display.bounds.height }, display);
    board.show({
      bounds,
      display: displayMapOf(display),
      backdrop: {
        // Blurred under the glass anyway: fewer pixels encode several times faster, and the
        // board must open within ~100 ms of the box being drawn.
        blur: { url: `data:image/jpeg;base64,${backdropOf(screenshot).toJPEG(BACKDROP_JPEG_QUALITY).toString("base64")}`, box: wholeDisplay },
        sharp: { url: `data:image/png;base64,${cropPngBase64}`, box: screenRect },
        paper: "#ffffff",
      },
      selection: screenRect,
      demo: false,
    });
    console.log("[board] placed", JSON.stringify({ selection: onScreen, bounds, scale: display.scaleFactor, afterMs: Date.now() - selectedAt }));
    panel.webContents.send(Channels.selectionCaptured, selection);
    // The panel is optional: it comes back only if the user had it out, beside the board.
    if (panelWasVisible) {
      const [width, height] = panel.getSize() as [number, number];
      panel.setBounds(placePanel(bounds, { width, height }, display.workArea));
      panel.showInactive();
    }
  }
}

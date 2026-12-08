// The explain hotkey: probe the selected text, freeze the screen, let the user drag a box,
// then hand the selection to the panel. One run at a time.
import { screen, type BrowserWindow } from "electron";
import type { AppConfig } from "@shared/appConfig";
import { isUsableSelection, placePanel } from "@shared/geometry";
import { Channels, type SelectionCaptured } from "@shared/ipc/channels";
import { captureDisplay, cropSelection } from "./capture";
import { probeSelectedText } from "./clipboardProbe";
import type { Highlighter } from "./highlighter";
import { displayRectToPhysical } from "./screenCoords";
import type { SettingsStore } from "./settings";
import type { WindowsHelper } from "./windowsHelper";
import { selectRegion } from "./windows";

export interface ExplainFlowDeps {
  panel: BrowserWindow;
  helper: WindowsHelper;
  highlighter: Highlighter;
  settings: SettingsStore;
  config: AppConfig;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const { panel, helper, highlighter, settings, config } = this.deps;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const panelWasVisible = panel.isVisible();

    // Keep TuJie itself out of the probe and the screenshot.
    highlighter.clear();
    if (panelWasVisible) {
      panel.hide();
      await wait(80);
    }

    const documentHint = await helper.foregroundTitle();
    const clipboardText = config.clipboardProbe.enabled
      ? await probeSelectedText(helper, config.clipboardProbe.timeoutMs)
      : null;
    const screenshot = await captureDisplay(display);

    const rect = await selectRegion(display, screenshot.toDataURL(), settings.get().language ?? "zh");
    if (!rect || !isUsableSelection(rect)) {
      if (panelWasVisible) panel.show();
      return;
    }

    const crop = cropSelection(screenshot, rect, display);
    const selection: SelectionCaptured = {
      clipboardText,
      cropPngBase64: crop.toPNG().toString("base64"),
      screenRect: displayRectToPhysical(rect, display),
      documentHint,
    };

    const onScreen = { x: display.bounds.x + rect.x, y: display.bounds.y + rect.y, width: rect.width, height: rect.height };
    const [width, height] = panel.getSize() as [number, number];
    panel.setBounds(placePanel(onScreen, { width, height }, display.workArea));
    panel.webContents.send(Channels.selectionCaptured, selection);
    panel.show();
  }
}

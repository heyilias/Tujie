import { join } from "node:path";
import { BrowserWindow, ipcMain, type Display } from "electron";
import { Channels, type OverlayRect, type UiLanguage, type WindowKind } from "@shared/ipc/channels";
import { windowIconPath } from "./appIcon";

const PRELOAD = join(__dirname, "../preload/index.js");

function loadPage(win: BrowserWindow, page: "index" | "overlay" | "highlighter" | "board" | "settings"): Promise<void> {
  if (process.env.ELECTRON_RENDERER_URL) {
    return win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${page}.html`);
  }
  return win.loadFile(join(__dirname, `../renderer/${page}.html`));
}

function secure(kind: WindowKind): Electron.WebPreferences {
  return {
    preload: PRELOAD,
    additionalArguments: [`--tujie-window=${kind}`],
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
  };
}

/** The explanation panel: small, frameless, always on top, hidden until the first selection. */
export function createPanelWindow(size: { width: number; height: number }): BrowserWindow {
  const win = new BrowserWindow({
    width: size.width,
    height: size.height,
    minWidth: 360,
    minHeight: 320,
    frame: false,
    alwaysOnTop: true,
    show: false,
    skipTaskbar: false,
    title: "图解 TuJie",
    icon: windowIconPath(),
    // The panel's deep navy (panel/chrome.ts), so it never flashes white while loading.
    backgroundColor: "#0B0F1A",
    // Hidden by default (the board shows the answer), but it still conducts: its clock and
    // voice must not be throttled while hidden.
    webPreferences: { ...secure("panel"), backgroundThrottling: false },
  });
  void loadPage(win, "index");
  win.on("close", (event) => {
    // Closing the panel hides it; the app keeps running in the tray.
    if (!(globalThis as { tujieQuitting?: boolean }).tujieQuitting) {
      event.preventDefault();
      win.hide();
    }
  });
  return win;
}

/**
 * Shows the frozen screenshot full-screen and lets the user drag a box.
 * Resolves with the box (CSS px relative to the display), or null if cancelled.
 */
export function selectRegion(display: Display, screenshotDataUrl: string, language: UiLanguage): Promise<OverlayRect | null> {
  return new Promise((resolve) => {
    const { x, y, width, height } = display.bounds;
    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      show: false,
      backgroundColor: "#000000",
      icon: windowIconPath(),
      webPreferences: secure("overlay"),
    });
    win.setAlwaysOnTop(true, "screen-saver");

    let settled = false;
    const finish = (rect: OverlayRect | null) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener(Channels.overlayDone, onDone);
      if (!win.isDestroyed()) win.close();
      resolve(rect);
    };
    const onDone = (event: Electron.IpcMainEvent, rect: OverlayRect | null) => {
      if (event.sender === win.webContents) finish(rect);
    };
    ipcMain.on(Channels.overlayDone, onDone);
    win.on("closed", () => finish(null));
    win.on("blur", () => finish(null));

    void loadPage(win, "overlay").then(() => {
      win.webContents.send(Channels.overlayInit, { screenshotDataUrl, language });
      win.setBounds(display.bounds);
      win.show();
      win.focus();
    });
  });
}

/** A transparent, click-through window over one display that draws highlight boxes. */
export function createHighlighterWindow(display: Display): BrowserWindow {
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    show: false,
    hasShadow: false,
    icon: windowIconPath(),
    webPreferences: secure("highlighter"),
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, "screen-saver");
  void loadPage(win, "highlighter");
  return win;
}

/**
 * The board: a transparent, frameless layer over the whole display, holding the highlight on
 * the selection, the explanation card beside it and the command pill. Clicks pass through to
 * the user's app except over the card and the pill (the board says where: Board.setInteractive).
 * Topmost at the "screen-saver" level, so a maximised or full-screen browser cannot cover it.
 * Shown without focus (showInactive); it takes focus only when the user clicks it, and never
 * closes on losing it. Created once and reused, so it opens the moment the selection is made.
 */
export function createBoardWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 480,
    height: 320,
    frame: false,
    transparent: true,
    movable: false,
    enableLargerThanScreen: true,
    backgroundColor: "#00000000",
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    title: "TuJie board",
    icon: windowIconPath(),
    webPreferences: { ...secure("board"), backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setIgnoreMouseEvents(true, { forward: true });
  void loadPage(win, "board");
  return win;
}

/** Settings: a normal (movable, resizable) dark window, frameless with its own title bar, in the
 * taskbar while open. */
export function createSettingsWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 860,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    frame: false,
    show: false,
    backgroundColor: "#0B0F1A",
    title: "TuJie Settings",
    icon: windowIconPath(),
    webPreferences: secure("settings"),
  });
  void loadPage(win, "settings");
  win.once("ready-to-show", () => win.show());
  return win;
}

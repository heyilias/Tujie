import { join } from "node:path";
import { BrowserWindow, ipcMain, type Display } from "electron";
import { Channels, type OverlayRect, type UiLanguage, type WindowKind } from "@shared/ipc/channels";

const PRELOAD = join(__dirname, "../preload/index.js");

function loadPage(win: BrowserWindow, page: "index" | "overlay" | "highlighter" | "board"): Promise<void> {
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
    backgroundColor: "#ffffff",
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
    webPreferences: secure("highlighter"),
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, "screen-saver");
  void loadPage(win, "highlighter");
  return win;
}

/**
 * The glass board: transparent, frameless, always on top, over the selection. It is shown
 * without taking focus (showInactive) and only takes it when the user clicks it. Created once
 * and reused, so it opens the moment the selection is made.
 */
export function createBoardWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 480,
    height: 320,
    frame: false,
    transparent: true,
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
    webPreferences: secure("board"),
  });
  win.setAlwaysOnTop(true, "floating");
  void loadPage(win, "board");
  return win;
}

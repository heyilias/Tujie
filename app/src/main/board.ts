// The board's window, seen from main: open it over the selection's display, forward the panel's
// answer and clock to it, let clicks through except over its card and pill, and close it (only
// on its close button or Esc: never on losing focus). The window is created once and reused, so
// the board appears the moment the box is drawn (well inside the Doherty threshold).
import { screen, type BrowserWindow, type Rectangle } from "electron";
import { fitInside, type BoardClock, type BoardContent, type BoardInit, type BoardIntent } from "@shared/board";
import type { Rect } from "@shared/geometry";
import { Channels } from "@shared/ipc/channels";
import { holdEscape } from "./escapeKey";
import { alive, safeSend } from "./safeSend";
import { createBoardWindow } from "./windows";

export interface BoardHooks {
  /** The board opened or closed (the panel switches between board and glass). */
  onState: (open: boolean) => void;
  /** Esc, or the board's close button. */
  onClose: () => void;
}

const sameBounds = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;

export class Board {
  private win: BrowserWindow | null = null;
  private open = false;
  private ready = false;
  private init: BoardInit | null = null;
  /** The latest content, held until the board has its init (the page may still be loading). */
  private content: BoardContent | null = null;

  constructor(private readonly hooks: BoardHooks) {}

  /** Creates the window ahead of time, parked (see park()). */
  prepare(): void {
    const win = this.window();
    win.webContents.once("did-finish-load", () => {
      if (!this.open) this.park();
    });
  }

  /**
   * Out of sight without hiding: Windows animates every show of a window (a zoom and fade of
   * ~300 ms), and growing a transparent window to full screen costs a re-raster, so the board is
   * never hidden, shown or resized to open. It stays shown, parked over the display it was last
   * on: fully transparent, click-through, drawing nothing. Opening it on the same display is an
   * opacity change, which Windows does not animate.
   */
  private park(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    if (this.ready) safeSend(win, Channels.boardInit, null);
    this.setInteractive(false);
    win.setOpacity(0);
    const display = this.init ? screen.getDisplayMatching(this.init.bounds) : screen.getPrimaryDisplay();
    if (!sameBounds(win.getBounds(), display.bounds)) win.setBounds(display.bounds);
    if (!win.isVisible()) win.showInactive();
    win.setAlwaysOnTop(true, "screen-saver");
  }

  isOpen(): boolean {
    return this.open;
  }

  webContents(): Electron.WebContents | null {
    return alive(this.win) ? this.win.webContents : null;
  }

  bounds(): Rectangle | null {
    return this.open && this.win && !this.win.isDestroyed() ? this.win.getBounds() : null;
  }

  show(init: BoardInit): void {
    const win = this.window();
    this.init = init;
    this.content = null;
    if (!sameBounds(win.getBounds(), init.bounds)) win.setBounds(init.bounds);
    this.setInteractive(false);
    const send = () => {
      if (!this.init || win.isDestroyed()) return;
      safeSend(win, Channels.boardInit, this.init);
      if (this.content) safeSend(win, Channels.boardContent, this.content);
      // Shown without focus (the user's app keeps the keyboard until they touch the board), and
      // without the open animation: it is usually shown already, parked at opacity 0.
      if (!win.isVisible()) win.showInactive();
      win.setOpacity(1);
      win.setAlwaysOnTop(true, "screen-saver");
      // Windows with display scaling: bounds set on a hidden window that last sat on another
      // display are scaled by that display's factor, so the board can open the wrong size or
      // off the selection. Set them again once it is shown, on the display it is now on.
      const wanted = this.init.bounds;
      if (!sameBounds(win.getBounds(), wanted)) win.setBounds(wanted);
      if (!sameBounds(win.getBounds(), wanted)) win.setBounds(wanted);
      const shown = win.getBounds();
      console.log(
        "[board] open",
        JSON.stringify({
          bounds: shown,
          wanted: sameBounds(shown, wanted) ? undefined : wanted,
          selection: this.init.selection,
          scale: screen.getDisplayMatching(shown).scaleFactor,
          visible: win.isVisible(),
          afterMs: Date.now() - asked,
        }),
      );
    };
    const asked = Date.now();
    if (this.ready) send();
    else win.webContents.once("did-finish-load", send);
    if (!this.open) {
      this.open = true;
      this.hooks.onState(true);
    }
    holdEscape("board", () => this.hooks.onClose());
  }

  private interactive: boolean | null = null;

  /** Clicks go to the board (over its card or pill) or through it to the app beneath. */
  setInteractive(on: boolean): void {
    const win = this.win;
    if (!win || win.isDestroyed() || on === this.interactive) return;
    this.interactive = on;
    if (on) win.setIgnoreMouseEvents(false);
    else win.setIgnoreMouseEvents(true, { forward: true });
  }

  /** Takes it away (for a screenshot, or when closed): parked, kept for next time. */
  hide(): void {
    holdEscape("board", null);
    this.park();
    if (this.open) {
      this.open = false;
      this.hooks.onState(false);
    }
  }

  /** The drawing asked for another size: given it, kept on its display's work area. */
  fit(want: Rect): void {
    const win = this.win;
    if (!this.open || !this.init || !win || win.isDestroyed()) return;
    const values = [want.x, want.y, want.width, want.height];
    if (!values.every((n) => typeof n === "number" && Number.isFinite(n))) return;
    const bounds = fitInside(want, screen.getDisplayMatching(win.getBounds()).workArea);
    win.setBounds(bounds);
    this.init = { ...this.init, bounds };
    safeSend(win, Channels.boardBounds, bounds);
  }

  sendContent(content: BoardContent): void {
    this.content = content;
    if (this.open && this.ready) safeSend(this.win, Channels.boardContent, content);
  }

  sendClock(clock: BoardClock): void {
    if (this.open && this.ready) safeSend(this.win, Channels.boardClock, clock);
  }

  isBoard(sender: Electron.WebContents): boolean {
    return sender === this.webContents();
  }

  /** The board's own intents handled here; the rest go to the panel. */
  static handledInMain(intent: BoardIntent): boolean {
    return intent.kind === "close" || intent.kind === "panel" || intent.kind === "fit";
  }

  destroy(): void {
    holdEscape("board", null);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }

  private window(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = createBoardWindow();
    this.ready = false;
    this.interactive = false; // created click-through
    win.webContents.once("did-finish-load", () => (this.ready = true));
    // Dragged by its edge: the frozen backdrop slides with it, so the glass stays true. (The
    // display map stays the one the screenshot was taken on: its pixels map through it.)
    win.on("move", () => {
      if (!this.open || !this.init) return;
      const bounds = win.getBounds();
      this.init = { ...this.init, bounds };
      safeSend(win, Channels.boardBounds, bounds);
    });
    win.on("closed", () => {
      this.win = null;
      this.ready = false;
      if (this.open) {
        this.open = false;
        holdEscape("board", null);
        this.hooks.onState(false);
      }
    });
    this.win = win;
    return win;
  }
}

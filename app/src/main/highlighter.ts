import type { BrowserWindow, Display, Rectangle } from "electron";
import { holdEscape } from "./escapeKey";
import { safeSend } from "./safeSend";
import type { GlassScene, GlassSceneDraw } from "@shared/glass";
import { Channels, type Box, type HighlightDraw, type OverlayRect } from "@shared/ipc/channels";
import { physicalToDisplayRect } from "./screenCoords";
import { createHighlighterWindow } from "./windows";

export interface GlassOptions {
  /** Screen areas (DIP) the notes must not cover: the panel, when it is shown. */
  avoid: () => Rectangle[];
  /** Called when the user wipes the glass with Esc. */
  onEscape: () => void;
}

/** The glass: a click-through window over the real screen, on the display of the selection.
 * It shows the hover boxes (where an element came from) and the glass scene (notes, underlines,
 * word marks). While the scene is shown, Esc wipes it. */
export class Highlighter {
  private win: BrowserWindow | null = null;
  private displayId: number | null = null;
  private hover: Box[] = [];
  private scene: GlassScene | null = null;
  private escapeHeld = false;

  constructor(private readonly options: GlassOptions = { avoid: () => [], onEscape: () => undefined }) {}

  show(boxes: Box[]): void {
    this.hover = boxes;
    this.render();
  }

  clearHover(): void {
    this.hover = [];
    this.render();
  }

  showScene(scene: GlassScene): void {
    this.scene = scene;
    this.render();
  }

  clearScene(): void {
    this.scene = null;
    this.render();
  }

  /** Wipes everything (a new selection, the panel hidden). */
  clear(): void {
    this.hover = [];
    this.scene = null;
    this.render();
  }

  destroy(): void {
    this.setEscape(false);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }

  private render(): void {
    this.setEscape(this.scene !== null);
    const anchor = this.scene?.selection ?? this.hover[0];
    if (!anchor) {
      if (this.win && !this.win.isDestroyed()) {
        safeSend(this.win, Channels.highlightDraw, { rects: [], scene: null } satisfies HighlightDraw);
        this.win.hide();
      }
      return;
    }
    // Everything is drawn on the display of the selection (or of the first hover box).
    const display = physicalToDisplayRect(anchor).display;
    const win = this.windowFor(display);
    const local = (box: Box): OverlayRect | null => {
      const placed = physicalToDisplayRect(box);
      return placed.display.id === display.id ? placed.rect : null;
    };
    const rects = this.hover.map(local).filter((r): r is OverlayRect => r !== null);
    const draw: HighlightDraw = { rects, scene: this.scene ? this.sceneDraw(this.scene, display, local) : null };
    const send = () => {
      if (!safeSend(win, Channels.highlightDraw, draw)) return;
      win.showInactive();
    };
    if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send);
    else send();
  }

  private sceneDraw(scene: GlassScene, display: Display, local: (box: Box) => OverlayRect | null): GlassSceneDraw {
    const many = (boxes: Box[]) => boxes.map(local).filter((r): r is OverlayRect => r !== null);
    const selection = local(scene.selection)!;
    return {
      selection,
      underlines: scene.underlines.map((u) => ({ id: u.id, rects: many(u.boxes) })),
      marks: scene.marks.flatMap((m) => {
        const rect = local(m.box);
        return rect ? [{ rect, current: m.current }] : [];
      }),
      notes: scene.notes.map((n) => ({ id: n.id, text: n.text, anchor: local(n.anchor) ?? selection, active: n.active })),
      avoid: this.options
        .avoid()
        .map((r) => ({ x: r.x - display.bounds.x, y: r.y - display.bounds.y, width: r.width, height: r.height })),
      viewport: { width: display.bounds.width, height: display.bounds.height },
    };
  }

  /** Esc is taken only while there is something on the glass, then given back. */
  private setEscape(wanted: boolean): void {
    if (wanted === this.escapeHeld) return;
    this.escapeHeld = wanted;
    holdEscape(
      "glass",
      wanted
        ? () => {
            this.clear();
            this.options.onEscape();
          }
        : null,
    );
  }

  private windowFor(display: Display): BrowserWindow {
    if (!this.win || this.win.isDestroyed() || this.displayId !== display.id) {
      if (this.win && !this.win.isDestroyed()) this.win.destroy();
      this.win = createHighlighterWindow(display);
      this.displayId = display.id;
    }
    return this.win;
  }
}

// The board's floating toolbar and keyboard, as pure state: it shows while the pointer is over
// the board (and fades after a few still seconds, like a video player's controls), stays while
// the inline Ask box is open or the narration is paused, and maps keys to actions.
// Keys are Linear/Raycast style: single letters, no modifiers, ignored while typing.

export type BoardAction = "toggle-pause" | "replay" | "redraw" | "example" | "ask" | "panel" | "theme" | "close";

export interface ToolbarState {
  /** The pointer is over the board. */
  inside: boolean;
  /** Wall time of the last pointer movement over the board. */
  lastMove: number;
  /** The inline question box is open. */
  askOpen: boolean;
}

export type ToolbarEvent =
  | { type: "enter"; now: number }
  | { type: "move"; now: number }
  | { type: "leave" }
  | { type: "ask-open" }
  | { type: "ask-close" };

export const initialToolbar: ToolbarState = { inside: false, lastMove: 0, askOpen: false };

/** A still pointer hides the controls after this long (they come back on the next move). */
export const TOOLBAR_IDLE_MS = 2600;

export function reduceToolbar(state: ToolbarState, event: ToolbarEvent): ToolbarState {
  switch (event.type) {
    case "enter":
    case "move":
      return { ...state, inside: true, lastMove: event.now };
    case "leave":
      return { ...state, inside: false };
    case "ask-open":
      return { ...state, askOpen: true };
    case "ask-close":
      return { ...state, askOpen: false };
  }
}

export function toolbarVisible(state: ToolbarState, now: number, paused: boolean): boolean {
  if (state.askOpen) return true;
  if (!state.inside) return false;
  return paused || now - state.lastMove < TOOLBAR_IDLE_MS;
}

/** The action for a key press on the board, or null. `typing`: focus is in a text box. */
export function keyAction(key: string, typing: boolean): BoardAction | null {
  if (key === "Escape") return "close";
  if (typing) return null;
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case " ":
      return "toggle-pause";
    case "r":
      return "replay";
    case "d":
      return "redraw";
    case "p":
      return "panel";
    case "e":
      return "example";
    case "a":
    case "/":
      return "ask";
    case "t":
      return "theme";
    default:
      return null;
  }
}

/** The keyboard hint shown in each button's tooltip. */
export const KEY_HINT: Record<BoardAction, string> = {
  "toggle-pause": "Space",
  replay: "R",
  redraw: "D",
  example: "E",
  ask: "A",
  panel: "P",
  theme: "T",
  close: "Esc",
};

export interface ToolbarButton {
  action: BoardAction;
  enabled: boolean;
}

/** Which buttons the toolbar offers now, in order. */
export function toolbarButtons(options: { hasSpec: boolean; busy: boolean; canFollowUp: boolean }): ToolbarButton[] {
  const { hasSpec, busy, canFollowUp } = options;
  return [
    { action: "toggle-pause", enabled: hasSpec },
    { action: "replay", enabled: hasSpec },
    // A fresh drawing that replaces the cached one (a wrong drawing would otherwise come back).
    { action: "redraw", enabled: hasSpec && !busy },
    { action: "example", enabled: hasSpec && !busy && canFollowUp },
    { action: "ask", enabled: hasSpec && !busy && canFollowUp },
    { action: "panel", enabled: true },
    { action: "theme", enabled: true },
    { action: "close", enabled: true },
  ];
}

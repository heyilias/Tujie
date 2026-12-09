// Every IPC channel between the Electron main process and the renderers is declared here, once.
// Main, preloads and renderers import these names and types; nobody uses raw channel strings.
import type { Source, Spec, StreamEvent } from "../contracts";
import type { BoardClock, BoardContent, BoardInit, BoardIntent, BoardState } from "../board";
import type { Rect } from "../geometry";
import type { GlassScene, GlassSceneDraw } from "../glass";

/** [x1, y1, x2, y2] */
export type Box = [number, number, number, number];

export type UiLanguage = "zh" | "en";

/** Which TuJie window a renderer is; the preload exposes only that window's bridge. */
export type WindowKind = "panel" | "overlay" | "highlighter" | "board";

export interface Settings {
  /** null until the user picks a language on first launch. */
  language: UiLanguage | null;
  /** Speak explanations aloud. */
  voiceOutput: boolean;
}

export interface SelectionCaptured {
  /** Exact text copied from the selected app, if any. */
  clipboardText: string | null;
  /** The selected box, as a PNG (base64, no data: prefix). */
  cropPngBase64: string | null;
  /** The selected box in physical screen pixels. */
  screenRect: Box;
  /** Title of the window the user was reading. */
  documentHint: string | null;
}

/** Demo mode: a recorded drawing and the source it was drawn from, replayed with no agent. */
export interface DemoReplay {
  /** Fixture file name, e.g. "flow_attention.json". */
  name: string;
  spec: Spec;
  source: Source;
  /** A recorded live run: its events (voice, script, words) replayed instead of just the drawing. */
  events?: StreamEvent[];
  /** The run's voice clips (WAV bytes); its audio events point at them as `demo-clip:<n>`. */
  clips?: Uint8Array[];
}

export interface GlossaryExportRequest {
  /** The finished Markdown notes. */
  markdown: string;
  /** File name offered in the save dialog (no folder). */
  suggestedName: string;
}

export interface GlossaryExportResult {
  /** False when the user cancelled the dialog. */
  saved: boolean;
  path: string | null;
}

export interface AgentInfo {
  baseUrl: string;
  token: string;
}

/** A rectangle in the overlay window, in CSS pixels relative to its display. */
export interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OverlayInit {
  screenshotDataUrl: string;
  language: UiLanguage;
}

export interface HighlightRequest {
  /** Boxes in physical screen pixels (as the agent sends them). */
  boxes: Box[];
}

export interface HighlightDraw {
  /** Hover boxes in CSS pixels relative to the highlighter (glass) window. */
  rects: OverlayRect[];
  /** The glass drawing (notes, underlines, word marks), if any. */
  scene: GlassSceneDraw | null;
}

export const Channels = {
  // panel
  selectionCaptured: "selection:captured", // main → panel
  voiceToggle: "voice:toggle", // main → panel
  settingsChanged: "settings:changed", // main → panel
  agentInfo: "agent:info", // panel → main (invoke)
  settingsGet: "settings:get", // panel → main (invoke)
  settingsSet: "settings:set", // panel → main (invoke)
  highlightShow: "highlight:show", // panel → main
  highlightClear: "highlight:clear", // panel → main
  glassShow: "glass:show", // panel → main
  glassClear: "glass:clear", // panel → main
  glassCleared: "glass:cleared", // main → panel (the user pressed Esc)
  panelHide: "panel:hide", // panel → main
  demoReplay: "demo:replay", // main → panel
  glossaryExport: "glossary:export", // panel → main (invoke)
  // overlay
  overlayInit: "overlay:init", // main → overlay
  overlayDone: "overlay:done", // overlay → main
  // highlighter
  highlightDraw: "highlight:draw", // main → highlighter
  // the glass board
  boardInit: "board:init", // main → board
  boardBounds: "board:bounds", // main → board (it was moved)
  boardContent: "board:content", // panel → main → board
  boardClock: "board:clock", // panel → main → board
  boardIntent: "board:intent", // board → main (→ panel)
  boardHit: "board:hit", // board → main (the pointer is over the card or the pill, or not)
  boardState: "board:state", // main → panel (opened / closed)
} as const;

/** `window.tujie` in the panel. */
export interface PanelBridge {
  getAgentInfo(): Promise<AgentInfo>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  showHighlight(request: HighlightRequest): void;
  clearHighlight(): void;
  /** Draws on the real screen; replaces the previous scene. */
  showGlass(scene: GlassScene): void;
  clearGlass(): void;
  hide(): void;
  /** Shows a save dialog and writes the glossary notes. */
  exportGlossary(request: GlossaryExportRequest): Promise<GlossaryExportResult>;
  /** Each returns an unsubscribe function. */
  onSelection(callback: (selection: SelectionCaptured) => void): () => void;
  onVoiceToggle(callback: () => void): () => void;
  onSettingsChanged(callback: (settings: Settings) => void): () => void;
  onDemo(callback: (replay: DemoReplay) => void): () => void;
  /** The glass was wiped by the user (Esc). */
  onGlassCleared(callback: () => void): () => void;
  /** The board draws what the panel knows; these stream it there (ignored while it is closed). */
  sendBoardContent(content: BoardContent): void;
  sendBoardClock(clock: BoardClock): void;
  /** What the user asked for on the board (pause, replay, a follow-up, hover, close). */
  onBoardIntent(callback: (intent: BoardIntent) => void): () => void;
  onBoardState(callback: (state: BoardState) => void): () => void;
}

/** `window.tujieBoard` in the glass board. */
export interface BoardBridge {
  /** A new explanation, or null: the board was put away (draw nothing). */
  onInit(callback: (init: BoardInit | null) => void): () => void;
  onBounds(callback: (bounds: Rect) => void): () => void;
  onContent(callback: (content: BoardContent) => void): () => void;
  onClock(callback: (clock: BoardClock) => void): () => void;
  intent(intent: BoardIntent): void;
  /** The board covers the display and lets clicks through, except over its card and pill. */
  setInteractive(on: boolean): void;
}

/** `window.tujieOverlay` in the selection overlay. */
export interface OverlayBridge {
  onInit(callback: (init: OverlayInit) => void): () => void;
  done(rect: OverlayRect | null): void;
}

/** `window.tujieHighlighter` in the screen highlighter. */
export interface HighlighterBridge {
  onDraw(callback: (draw: HighlightDraw) => void): () => void;
}

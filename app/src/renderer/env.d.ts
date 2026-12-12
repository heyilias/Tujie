import type { BoardBridge, HighlighterBridge, OverlayBridge, PanelBridge, SettingsBridge } from "@shared/ipc/channels";

declare global {
  interface Window {
    tujie: PanelBridge;
    tujieOverlay: OverlayBridge;
    tujieHighlighter: HighlighterBridge;
    tujieBoard: BoardBridge;
    tujieSettings: SettingsBridge;
  }
}

export {};

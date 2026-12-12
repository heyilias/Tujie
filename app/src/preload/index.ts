// One preload for every TuJie window. Sandboxed preloads must be a single file (they cannot load
// chunks), so the bridges live here and each window gets only its own, chosen by the
// --tujie-window argument that windows.ts passes. Main still checks every IPC sender.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { BoardClock, BoardContent, BoardInit, BoardIntent, BoardState } from "@shared/board";
import type { Rect } from "@shared/geometry";
import {
  Channels,
  type BoardBridge,
  type DemoReplay,
  type HighlightDraw,
  type HighlighterBridge,
  type OverlayBridge,
  type OverlayInit,
  type PanelBridge,
  type SelectionCaptured,
  type SettingsBridge,
  type Settings,
  type WindowKind,
} from "@shared/ipc/channels";

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const panel: PanelBridge = {
  getAgentInfo: () => ipcRenderer.invoke(Channels.agentInfo),
  getSettings: () => ipcRenderer.invoke(Channels.settingsGet),
  setSettings: (patch) => ipcRenderer.invoke(Channels.settingsSet, patch),
  showHighlight: (request) => ipcRenderer.send(Channels.highlightShow, request),
  clearHighlight: () => ipcRenderer.send(Channels.highlightClear),
  showGlass: (scene) => ipcRenderer.send(Channels.glassShow, scene),
  clearGlass: () => ipcRenderer.send(Channels.glassClear),
  hide: () => ipcRenderer.send(Channels.panelHide),
  exportGlossary: (request) => ipcRenderer.invoke(Channels.glossaryExport, request),
  onSelection: (callback) => subscribe<SelectionCaptured>(Channels.selectionCaptured, callback),
  onVoiceToggle: (callback) => subscribe<void>(Channels.voiceToggle, () => callback()),
  onSettingsChanged: (callback) => subscribe<Settings>(Channels.settingsChanged, callback),
  onDemo: (callback) => subscribe<DemoReplay>(Channels.demoReplay, callback),
  onGlassCleared: (callback) => subscribe<void>(Channels.glassCleared, () => callback()),
  sendBoardContent: (content) => ipcRenderer.send(Channels.boardContent, content),
  sendBoardClock: (clock) => ipcRenderer.send(Channels.boardClock, clock),
  onBoardIntent: (callback) => subscribe<BoardIntent>(Channels.boardIntent, callback),
  onBoardState: (callback) => subscribe<BoardState>(Channels.boardState, callback),
};

const board: BoardBridge = {
  onInit: (callback) => subscribe<BoardInit | null>(Channels.boardInit, callback),
  onBounds: (callback) => subscribe<Rect>(Channels.boardBounds, callback),
  onContent: (callback) => subscribe<BoardContent>(Channels.boardContent, callback),
  onClock: (callback) => subscribe<BoardClock>(Channels.boardClock, callback),
  intent: (intent) => ipcRenderer.send(Channels.boardIntent, intent),
  setInteractive: (on) => ipcRenderer.send(Channels.boardHit, on === true),
};

const overlay: OverlayBridge = {
  onInit: (callback) => subscribe<OverlayInit>(Channels.overlayInit, callback),
  done: (rect) => ipcRenderer.send(Channels.overlayDone, rect),
};

const highlighter: HighlighterBridge = {
  onDraw: (callback) => subscribe<HighlightDraw>(Channels.highlightDraw, callback),
};

const settingsWindow: SettingsBridge = {
  getSettings: () => ipcRenderer.invoke(Channels.settingsGet),
  setSettings: (patch) => ipcRenderer.invoke(Channels.settingsSet, patch),
  setApiKey: (key) => ipcRenderer.invoke(Channels.apiKeySet, key),
  checkModel: (check) => ipcRenderer.invoke(Channels.modelCheck, check),
  close: () => ipcRenderer.send(Channels.settingsClose),
  minimize: () => ipcRenderer.send(Channels.settingsMinimize),
  onSettingsChanged: (callback) => subscribe<Settings>(Channels.settingsChanged, callback),
};

const kind = process.argv.find((arg) => arg.startsWith("--tujie-window="))?.split("=")[1] as WindowKind | undefined;

if (kind === "panel") contextBridge.exposeInMainWorld("tujie", panel);
else if (kind === "overlay") contextBridge.exposeInMainWorld("tujieOverlay", overlay);
else if (kind === "highlighter") contextBridge.exposeInMainWorld("tujieHighlighter", highlighter);
else if (kind === "board") contextBridge.exposeInMainWorld("tujieBoard", board);
else if (kind === "settings") contextBridge.exposeInMainWorld("tujieSettings", settingsWindow);

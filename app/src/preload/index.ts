// One preload for every TuJie window. Sandboxed preloads must be a single file (they cannot load
// chunks), so the three bridges live here and each window gets only its own, chosen by the
// --tujie-window argument that windows.ts passes. Main still checks every IPC sender.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import {
  Channels,
  type DemoReplay,
  type HighlightDraw,
  type HighlighterBridge,
  type OverlayBridge,
  type OverlayInit,
  type PanelBridge,
  type SelectionCaptured,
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
};

const overlay: OverlayBridge = {
  onInit: (callback) => subscribe<OverlayInit>(Channels.overlayInit, callback),
  done: (rect) => ipcRenderer.send(Channels.overlayDone, rect),
};

const highlighter: HighlighterBridge = {
  onDraw: (callback) => subscribe<HighlightDraw>(Channels.highlightDraw, callback),
};

const kind = process.argv.find((arg) => arg.startsWith("--tujie-window="))?.split("=")[1] as WindowKind | undefined;

if (kind === "panel") contextBridge.exposeInMainWorld("tujie", panel);
else if (kind === "overlay") contextBridge.exposeInMainWorld("tujieOverlay", overlay);
else if (kind === "highlighter") contextBridge.exposeInMainWorld("tujieHighlighter", highlighter);

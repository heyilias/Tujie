// Composition root of the main process: builds the windows and services, then wires hotkeys,
// tray and IPC to them. The explain flow itself lives in explainFlow.ts.
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, globalShortcut, ipcMain, screen, session, type BrowserWindow } from "electron";
import { config as loadEnv } from "dotenv";
import { appConfig } from "@shared/appConfig";
import type { BoardClock, BoardContent, BoardInit, BoardIntent } from "@shared/board";
import type { GlassScene } from "@shared/glass";
import {
  Channels,
  type AgentInfo,
  type GlossaryExportRequest,
  type HighlightRequest,
  type ModelCheck,
  type Settings,
} from "@shared/ipc/channels";
import { AgentRuntime } from "./agentRuntime";
import { allowAgentCors } from "./agentCors";
import { APP_USER_MODEL_ID } from "./appIcon";
import { Board } from "./board";
import { listDemos, loadDemo } from "./demo";
import { closeDemoPage, showDemoPage } from "./demoPage";
import { shiftRun } from "@shared/demoRun";
import { ExplainFlow, hotkeyLabel } from "./explainFlow";
import { safeSend } from "./safeSend";
import { prepareSelfTest, runSelfTest, selfTestOptions } from "./selfTest";
import { exportGlossary } from "./glossaryExport";
import { Highlighter } from "./highlighter";
import { registerHotkeys } from "./hotkeys";
import { SettingsStore } from "./settings";
import { displayMapOf, physicalToDisplayRect } from "./screenCoords";
import { createTray } from "./tray";
import { WindowsHelper } from "./windowsHelper";
import { createPanelWindow, createSettingsWindow } from "./windows";

/**
 * .env holds TUJIE_TOKEN (shared with the agent). Packaged, it is read from next to the exe
 * (for the portable build, next to the portable .exe the user launched); in dev, from the repo root.
 */
function envPath(): string {
  if (!app.isPackaged) return join(__dirname, "../../../.env");
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR ?? dirname(process.execPath);
  return join(exeDir, ".env");
}

// TUJIE_DOTENV points at another .env (a worktree, a self-test run); the file is only read.
const env = process.env.TUJIE_DOTENV ?? envPath();
if (existsSync(env)) loadEnv({ path: env });

// The self-test (TUJIE_SELFTEST=<png>) runs in its own profile, so it never meets a running
// TuJie (the single-instance lock and the settings live in the profile).
const selfTest = selfTestOptions();
if (selfTest) prepareSelfTest(selfTest);

function agentInfo(): AgentInfo {
  const token = process.env.TUJIE_TOKEN;
  if (!token) throw new Error(`TUJIE_TOKEN is not set: put a .env with TUJIE_TOKEN at ${env}`);
  return { baseUrl: process.env.TUJIE_AGENT_URL ?? appConfig.agent.defaultBaseUrl, token };
}

if (!app.requestSingleInstanceLock()) app.quit();

// Windows groups the taskbar button under this id and shows TuJie's icon, not Electron's.
if (process.platform === "win32") app.setAppUserModelId(APP_USER_MODEL_ID);

void app.whenReady().then(() => {
  const settings = new SettingsStore();
  const helper = new WindowsHelper();
  helper.start();
  const panel = createPanelWindow(appConfig.panel);
  const highlighter = new Highlighter({
    avoid: () => (panel.isVisible() ? [panel.getBounds()] : []),
    onEscape: () => safeSend(panel, Channels.glassCleared),
  });
  const board = new Board({
    onState: (open) => safeSend(panel, Channels.boardState, { open }),
    onClose: () => closeBoard(),
  });
  board.prepare();
  const flow = new ExplainFlow({ panel, board, helper, highlighter, settings, config: appConfig });

  /** The board closes: the voice stops (the panel is told), a demo's page goes with it. */
  const closeBoard = () => {
    if (!board.isOpen()) return;
    safeSend(panel, Channels.boardIntent, { kind: "close" } satisfies BoardIntent);
    board.hide();
    highlighter.clear();
    closeDemoPage();
  };
  /** The panel, asked for from the pill: at the top right of the board's work area, or back in. */
  const togglePanel = () => {
    if (panel.isVisible()) return panel.hide();
    const anchor = board.bounds();
    if (anchor) {
      const [width, height] = panel.getSize() as [number, number];
      const area = screen.getDisplayMatching(anchor).workArea;
      panel.setBounds({ x: area.x + area.width - width - 16, y: area.y + 16, width, height });
    }
    // Over the board (both are topmost; the panel was asked for last).
    panel.setAlwaysOnTop(true, "screen-saver");
    panel.show();
  };

  // The model choice (Settings → AI model) goes to the agent at start and whenever it is saved.
  const runtime = new AgentRuntime(agentInfo);
  runtime.push(settings.get().model, settings.apiKey());

  // Settings: one window, opened from the pill's gear or the tray.
  let settingsWindow: BrowserWindow | null = null;
  const openSettings = () => {
    if (!settingsWindow || settingsWindow.isDestroyed()) {
      settingsWindow = createSettingsWindow();
      settingsWindow.on("closed", () => (settingsWindow = null));
    } else {
      if (settingsWindow.isMinimized()) settingsWindow.restore();
      settingsWindow.show();
      settingsWindow.focus();
    }
  };

  // Only the panel may use the microphone (push-to-talk); every other permission is refused.
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === "media" && webContents === panel.webContents && appConfig.features.voiceInput);
  });

  allowAgentCors(session.defaultSession, process.env.TUJIE_AGENT_URL ?? appConfig.agent.defaultBaseUrl);

  // IPC: only the panel's own webContents is answered.
  const fromPanel = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => event.sender === panel.webContents;
  ipcMain.handle(Channels.agentInfo, (event) => (fromPanel(event) ? agentInfo() : null));
  const fromSettings = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    settingsWindow !== null && !settingsWindow.isDestroyed() && event.sender === settingsWindow.webContents;
  const trusted = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => fromPanel(event) || fromSettings(event);
  ipcMain.handle(Channels.settingsGet, (event) => (trusted(event) ? settings.get() : null));
  ipcMain.handle(Channels.settingsSet, (event, patch: Partial<Settings>) => (trusted(event) ? settings.set(patch) : null));
  // The API key only ever goes renderer → main, never back (Settings holds its last 4 characters).
  ipcMain.handle(Channels.apiKeySet, (event, key: unknown) =>
    fromSettings(event) ? settings.setApiKey(typeof key === "string" ? key : null) : null,
  );
  ipcMain.handle(Channels.modelCheck, (event, check: ModelCheck) =>
    fromSettings(event) && check?.model ? runtime.check(check, settings.apiKey()) : null,
  );
  ipcMain.on(Channels.settingsClose, (event) => fromSettings(event) && settingsWindow?.close());
  ipcMain.on(Channels.settingsMinimize, (event) => fromSettings(event) && settingsWindow?.minimize());
  ipcMain.on(Channels.highlightShow, (event, request: HighlightRequest) => {
    if (fromPanel(event) && Array.isArray(request?.boxes)) highlighter.show(request.boxes);
  });
  ipcMain.on(Channels.highlightClear, (event) => fromPanel(event) && highlighter.clearHover());
  ipcMain.on(Channels.glassShow, (event, scene: GlassScene) => {
    if (fromPanel(event) && Array.isArray(scene?.selection) && Array.isArray(scene.notes)) highlighter.showScene(scene);
  });
  ipcMain.on(Channels.glassClear, (event) => fromPanel(event) && highlighter.clearScene());
  ipcMain.handle(Channels.glossaryExport, (event, request: GlossaryExportRequest) =>
    fromPanel(event) ? exportGlossary(panel, request) : null,
  );
  ipcMain.on(Channels.panelHide, (event) => {
    if (!fromPanel(event)) return;
    // With the board open the panel only steps aside.
    if (!board.isOpen()) {
      highlighter.clear();
      closeDemoPage();
    }
    panel.hide();
  });
  // The board: the panel streams the answer and the clock to it; it sends back what the user asks.
  ipcMain.on(Channels.boardContent, (event, content: BoardContent) => {
    if (fromPanel(event) && content && typeof content === "object") board.sendContent(content);
  });
  ipcMain.on(Channels.boardClock, (event, clock: BoardClock) => {
    if (fromPanel(event) && typeof clock?.ms === "number") board.sendClock(clock);
  });
  ipcMain.on(Channels.boardHit, (event, on: unknown) => {
    if (board.isBoard(event.sender)) board.setInteractive(on === true);
  });
  ipcMain.on(Channels.boardIntent, (event, intent: BoardIntent) => {
    if (!board.isBoard(event.sender) || typeof intent?.kind !== "string") return;
    if (intent.kind === "close") return closeBoard();
    if (intent.kind === "panel") return togglePanel();
    if (intent.kind === "settings") return openSettings();
    if (intent.kind === "fit") return intent.bounds && typeof intent.bounds === "object" ? board.fit(intent.bounds) : undefined;
    safeSend(panel, Channels.boardIntent, intent);
  });

  // Demo mode: replay a recorded drawing with no agent, on the board. A recording (a whole live
  // run, with voice) also shows its page, and the board lies over the recorded selection; a
  // fixture drawing opens the board in the middle of the screen over a faux page of its source.
  const hotkey = hotkeyLabel(appConfig.hotkeys.explain);
  const playDemo = (name: string) => {
    const loaded = loadDemo(name);
    if (!loaded) return;
    closeDemoPage();
    board.hide();
    highlighter.clear();
    let replay = loaded.replay;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    let init: BoardInit;
    if (loaded.page) {
      const shown = showDemoPage(loaded.page, "Sample page · TuJie demo (recorded, offline)");
      replay = shiftRun(replay, shown.origin.x, shown.origin.y);
      const { x, y } = shown.origin;
      const page = {
        url: `data:image/png;base64,${loaded.page.png.toString("base64")}`,
        box: [x, y, x + loaded.page.width, y + loaded.page.height] as [number, number, number, number],
      };
      const selection = replay.source.screen_rect as [number, number, number, number];
      const placed = physicalToDisplayRect(selection);
      init = {
        bounds: { ...placed.display.bounds },
        workArea: { ...placed.display.workArea },
        hotkey,
        display: displayMapOf(placed.display),
        backdrop: { blur: null, sharp: page, paper: "transparent" },
        selection,
        demo: true,
      };
    } else {
      // A fixture drawing has no page: the card opens in the middle of the screen.
      init = {
        bounds: { ...display.bounds },
        workArea: { ...display.workArea },
        hotkey,
        display: displayMapOf(display),
        backdrop: { blur: null, sharp: null, paper: "transparent" },
        selection: null,
        demo: true,
      };
    }
    const send = () => {
      board.show(init);
      safeSend(panel, Channels.demoReplay, replay);
    };
    if (panel.webContents.isLoading()) panel.webContents.once("did-finish-load", send);
    else send();
  };

  const tray = createTray(
    {
      explain: () => {
        closeDemoPage();
        void flow.run();
      },
      showPanel: () => panel.show(),
      hidePanel: () => {
        closeBoard();
        highlighter.clear();
        closeDemoPage();
        panel.hide();
      },
      demos: listDemos(),
      playDemo,
      setLanguage: (language) => settings.set({ language }),
      openSettings,
      quit: () => app.quit(),
    },
    () => settings.get().language,
    appConfig.hotkeys.explain,
  );

  // (The key itself is compared here, in main: two keys can end in the same 4 characters.)
  const modelChoice = (model: Settings["model"]) => JSON.stringify(model) + (settings.apiKey() ?? "");
  let lastModel = modelChoice(settings.get().model);
  settings.onChange((current) => {
    safeSend(panel, Channels.settingsChanged, current);
    if (settingsWindow && !settingsWindow.isDestroyed()) safeSend(settingsWindow, Channels.settingsChanged, current);
    tray.refresh();
    // Only a saved change of model (or key) is sent to the agent.
    const model = modelChoice(current.model);
    if (model !== lastModel) {
      lastModel = model;
      runtime.push(current.model, settings.apiKey());
    }
  });

  registerHotkeys(appConfig.hotkeys, {
    explain: async () => {
      closeDemoPage();
      await flow.run();
    },
    talk: () => {
      if (!appConfig.features.voiceInput) return;
      // globalShortcut cannot see key release, so push-to-talk is a toggle: press to start, press to stop.
      if (!panel.isVisible()) panel.show();
      safeSend(panel, Channels.voiceToggle);
    },
  });

  // `--demo=flow_attention.json` (or TUJIE_DEMO) opens straight into a recorded drawing:
  // handy as a presenter's desktop shortcut when the network is gone.
  const startDemo = process.argv.find((arg) => arg.startsWith("--demo="))?.slice(7) ?? process.env.TUJIE_DEMO;
  if (startDemo) panel.webContents.once("did-finish-load", () => setTimeout(() => playDemo(startDemo), 300));

  if (selfTest) {
    // A fresh profile has no language yet: English, and no first-launch panel.
    if (settings.get().language === null) settings.set({ language: "en" });
    // What the renderers say goes to the run's log.
    const echo = (name: string) => (_event: unknown, _level: number, message: string) => console.log(`[${name}]`, message);
    panel.webContents.on("console-message", echo("panel"));
    board.webContents()?.on("console-message", echo("board"));
    const state = () => ({ boardOpen: board.isOpen(), board: board.bounds(), panelVisible: panel.isVisible() });
    const start = () => void runSelfTest(selfTest, flow, state, () => board.webContents());
    if (panel.webContents.isLoading()) panel.webContents.once("did-finish-load", start);
    else start();
    // TUJIE_SELFTEST_PANEL=<seconds>: open the panel too (it is hidden by default), as the pill's
    // panel button does, so its look shows in the screenshots.
    const panelAt = Number(process.env.TUJIE_SELFTEST_PANEL);
    if (panelAt > 0) setTimeout(() => !panel.isVisible() && togglePanel(), panelAt * 1000);
    // TUJIE_SELFTEST_SETTINGS=<seconds>: open the Settings window, as the pill's gear does;
    // TUJIE_SELFTEST_SETTINGS_JS=<js> then runs in it once loaded (e.g. to press a button).
    const settingsAt = Number(process.env.TUJIE_SELFTEST_SETTINGS);
    if (settingsAt > 0)
      setTimeout(() => {
        openSettings();
        const script = process.env.TUJIE_SELFTEST_SETTINGS_JS;
        settingsWindow?.webContents.on("console-message", echo("settings"));
        // The windows' own pictures too (a locked screen captures black): Settings every 2 s,
        // the board (the pill with its gear) once.
        const out = selfTest.out;
        let n = 0;
        const shoot = setInterval(() => {
          if (!settingsWindow || settingsWindow.isDestroyed()) return clearInterval(shoot);
          const file = join(out, `settings-${String(++n).padStart(2, "0")}.png`);
          void settingsWindow.webContents.capturePage().then((image) => writeFileSync(file, image.toPNG()));
        }, 2000);
        void board
          .webContents()
          ?.capturePage()
          .then((image) => writeFileSync(join(out, "board.png"), image.toPNG()));
        if (script)
          settingsWindow?.webContents.once("did-finish-load", () =>
            setTimeout(() => void settingsWindow?.webContents.executeJavaScript(script).then((r: unknown) => console.log("[selftest] settings js", r)), 1200),
          );
      }, settingsAt * 1000);
  } else if (settings.get().language === null) {
    // First launch: show the panel so the user can choose a language.
    panel.once("ready-to-show", () => panel.show());
  }

  app.on("second-instance", () => panel.show());
  app.on("before-quit", () => {
    (globalThis as { tujieQuitting?: boolean }).tujieQuitting = true;
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    helper.stop();
    highlighter.destroy();
    board.destroy();
  });
});

// The app lives in the tray: closing windows does not quit it.
app.on("window-all-closed", () => undefined);

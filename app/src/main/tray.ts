import { Menu, Tray, nativeImage } from "electron";
import type { UiLanguage } from "@shared/ipc/channels";
import { iconPngPath } from "./appIcon";
import type { DemoItem } from "./demo";

export interface TrayActions {
  explain: () => void;
  showPanel: () => void;
  hidePanel: () => void;
  /** Recorded drawings that can be replayed without the agent. */
  demos: DemoItem[];
  playDemo: (name: string) => void;
  setLanguage: (language: UiLanguage) => void;
  openSettings: () => void;
  quit: () => void;
}

export interface TrayHandle {
  tray: Tray;
  /** Rebuilds the menu, e.g. after the language changed. */
  refresh: () => void;
}


export function createTray(actions: TrayActions, language: () => UiLanguage | null, hotkey: string): TrayHandle {
  const icon = nativeImage.createFromPath(iconPngPath());
  const tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("图解 TuJie");

  const rebuild = () => {
    const current = language();
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `Explain a selection (${hotkey.replace("CommandOrControl", "Ctrl")})`, click: actions.explain },
        { label: "Show panel", click: actions.showPanel },
        { label: "Hide panel", click: actions.hidePanel },
        {
          label: "Demo (no agent needed) / 演示",
          enabled: actions.demos.length > 0,
          submenu: actions.demos.map((demo) => ({ label: demo.title, click: () => actions.playDemo(demo.name) })),
        },
        { type: "separator" },
        { label: "Settings / 设置", click: actions.openSettings },
        {
          label: "Language / 语言",
          submenu: [
            { label: "中文", type: "radio", checked: current === "zh", click: () => actions.setLanguage("zh") },
            { label: "English", type: "radio", checked: current === "en", click: () => actions.setLanguage("en") },
          ],
        },
        { type: "separator" },
        { label: "Quit TuJie", click: actions.quit },
      ]),
    );
  };
  rebuild();
  tray.on("click", actions.showPanel);
  return { tray, refresh: rebuild };
}

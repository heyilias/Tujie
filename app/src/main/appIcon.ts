// The app's icon (the gradient "T" mark): on every window, so the title bar, the taskbar and
// Alt+Tab show TuJie's mark rather than Electron's. resources/ ships next to app.asar when
// packaged (electron-builder extraResources); in dev it is app/resources.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

/** The Windows taskbar groups windows by this id (and shows its icon); matches electron-builder's appId. */
export const APP_USER_MODEL_ID = "ai.tujie.app";

function resourcesDir(): string {
  return app.isPackaged ? process.resourcesPath : join(__dirname, "../../resources");
}

/** The 512 px PNG (the tray scales it down). */
export function iconPngPath(): string {
  return join(resourcesDir(), "icon.png");
}

/** The window icon: the multi-size .ico on Windows when it is there (crisp at 16-256 px), else the PNG. */
export function windowIconPath(): string {
  const ico = join(resourcesDir(), "icon.ico");
  return process.platform === "win32" && existsSync(ico) ? ico : iconPngPath();
}

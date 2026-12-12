// The page a recorded demo was made on, shown in a plain window so the glass can draw over it
// exactly as it did over the real document. The image keeps its physical size (one image pixel
// per screen pixel), so the recording's word boxes still land on its words.
import { BrowserWindow, screen, type Rectangle } from "electron";
import { windowIconPath } from "./appIcon";
import type { DemoPage } from "./demo";

const PAD = 36; // white margin around the page, like paper (DIP)
const CAPTION = 30;

let window: BrowserWindow | null = null;

export function closeDemoPage(): void {
  if (window && !window.isDestroyed()) window.close();
  window = null;
}

/**
 * Opens the page near the top left of the display under the cursor. Returns the window's bounds
 * (DIP, for placing the panel) and where the image's top-left pixel is on screen (physical, for
 * moving the recording's boxes).
 */
export function showDemoPage(page: DemoPage, caption: string): { bounds: Rectangle; origin: { x: number; y: number } } {
  closeDemoPage();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const scale = display.scaleFactor;
  const width = page.width / scale;
  const height = page.height / scale;
  const bounds: Rectangle = {
    x: display.workArea.x + 48,
    y: display.workArea.y + 96,
    width: Math.ceil(width + PAD * 2),
    height: Math.ceil(height + PAD * 2 + CAPTION),
  };
  const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>TuJie demo page</title></head>
<body style="margin:0;background:#fff;overflow:hidden;font:13px Segoe UI,sans-serif;color:#888">
<img src="data:image/png;base64,${page.png.toString("base64")}" style="position:absolute;left:${PAD}px;top:${PAD}px;width:${width}px;height:${height}px">
<div style="position:absolute;left:${PAD}px;bottom:10px">${caption}</div>
</body></html>`;
  window = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#ffffff",
    icon: windowIconPath(),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  window.setMenu(null);
  void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  window.once("ready-to-show", () => window?.showInactive());
  const origin = screen.dipToScreenPoint({ x: bounds.x + PAD, y: bounds.y + PAD });
  return { bounds, origin };
}

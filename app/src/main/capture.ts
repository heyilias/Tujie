// One screenshot of one display, taken only when the hotkey fires. Kept in memory, never on disk.
import { desktopCapturer, type Display, type NativeImage } from "electron";
import type { OverlayRect } from "@shared/ipc/channels";

export async function captureDisplay(display: Display): Promise<NativeImage> {
  const thumbnailSize = {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
  };
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize });
  const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
  if (!source) throw new Error("No screen available to capture");
  return source.thumbnail;
}

/** Crops the screenshot to the selected rectangle (given in CSS px relative to the display). */
export function cropSelection(screenshot: NativeImage, rect: OverlayRect, display: Display): NativeImage {
  const size = screenshot.getSize();
  const scaleX = size.width / display.size.width;
  const scaleY = size.height / display.size.height;
  return screenshot.crop({
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    width: Math.max(1, Math.round(rect.width * scaleX)),
    height: Math.max(1, Math.round(rect.height * scaleY)),
  });
}

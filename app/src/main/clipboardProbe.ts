// Clipboard probe: copy the user's current text selection, read it, then put the clipboard back.
// Exact text from PDFs and web pages is better than OCR of the screenshot.
import { clipboard, type NativeImage } from "electron";
import type { WindowsHelper } from "./windowsHelper";

interface SavedClipboard {
  text: string;
  html: string;
  rtf: string;
  image: NativeImage | null;
}

function save(): SavedClipboard {
  const image = clipboard.readImage();
  return {
    text: clipboard.readText(),
    html: clipboard.readHTML(),
    rtf: clipboard.readRTF(),
    image: image.isEmpty() ? null : image,
  };
}

function restore(saved: SavedClipboard): void {
  clipboard.clear();
  const data: Electron.Data = {};
  if (saved.text) data.text = saved.text;
  if (saved.html) data.html = saved.html;
  if (saved.rtf) data.rtf = saved.rtf;
  if (saved.image) data.image = saved.image;
  if (Object.keys(data).length > 0) clipboard.write(data);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Returns the selected text in the app in front, or null if nothing was selected. */
export async function probeSelectedText(helper: WindowsHelper, timeoutMs: number): Promise<string | null> {
  const saved = save();
  clipboard.clear();
  try {
    if (!(await helper.pressCopy(timeoutMs))) return null;
    const deadline = Date.now() + 400;
    while (Date.now() < deadline) {
      const text = clipboard.readText();
      if (text.trim().length > 0) return text.trim();
      await sleep(30);
    }
    return null;
  } finally {
    restore(saved);
  }
}

// Saves the Glossary tab as Markdown notes. The panel builds the text; main owns the file dialog
// and the disk write, so the sandboxed renderer never touches the file system.
import { writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { app, dialog, type BrowserWindow } from "electron";
import type { GlossaryExportRequest, GlossaryExportResult } from "@shared/ipc/channels";

const MAX_BYTES = 1_000_000;

export async function exportGlossary(parent: BrowserWindow, request: GlossaryExportRequest): Promise<GlossaryExportResult> {
  if (typeof request?.markdown !== "string" || request.markdown.length > MAX_BYTES) return { saved: false, path: null };
  // Only a bare file name is accepted from the renderer; the folder is the user's choice.
  const name = basename(String(request.suggestedName || "glossary.md")).replace(/[<>:"/\\|?*]/g, "_");
  const { canceled, filePath } = await dialog
    .showSaveDialog(parent, {
      defaultPath: join(app.getPath("documents"), name.endsWith(".md") ? name : `${name}.md`),
      filters: [{ name: "Markdown", extensions: ["md"] }],
    })
    .finally(() => {
      // Seen on Windows 11: closing a modal dialog drops the panel's topmost flag, and it falls
      // behind the document. Toggle it so Electron really re-applies HWND_TOPMOST.
      if (parent.isDestroyed()) return;
      parent.setAlwaysOnTop(false);
      parent.setAlwaysOnTop(true);
    });
  if (canceled || !filePath) return { saved: false, path: null };
  await writeFile(filePath, request.markdown, "utf8");
  return { saved: true, path: filePath };
}

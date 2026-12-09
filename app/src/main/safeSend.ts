// Sending to a window that is gone throws ("Object has been destroyed"), and in the main process
// an uncaught throw is a modal error dialog. Windows go while the app quits, while a self-test
// ends, or when the user closes one: every send from main goes through here.

/** The part of a BrowserWindow this needs (so it is tested without Electron). */
export interface SendTarget {
  isDestroyed(): boolean;
  webContents: { isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void };
}

/** Whether `win` and its page are still there to talk to. */
export function alive(win: SendTarget | null | undefined): win is SendTarget {
  return !!win && !win.isDestroyed() && !win.webContents.isDestroyed();
}

/** Sends if the window and its page are still there; true if it was sent. */
export function safeSend(win: SendTarget | null | undefined, channel: string, ...args: unknown[]): boolean {
  if (!alive(win)) return false;
  try {
    win.webContents.send(channel, ...args);
    return true;
  } catch (error) {
    // Destroyed between the check and the send (quitting): nothing to tell it any more.
    console.warn("[send]", channel, error instanceof Error ? error.message : error);
    return false;
  }
}

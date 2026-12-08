// Esc is taken from the system only while TuJie shows something to wipe (the glass, the board),
// then given back. Several holders share the one registration: the newest holder gets the key.
import { globalShortcut } from "electron";

const holders: { name: string; onEscape: () => void }[] = [];
let registered = false;

function sync(): void {
  const wanted = holders.length > 0;
  if (wanted === registered) return;
  if (wanted) {
    registered = globalShortcut.register("Escape", () => holders[holders.length - 1]?.onEscape());
  } else {
    globalShortcut.unregister("Escape");
    registered = false;
  }
}

/** `name` wants Esc (or, with `onEscape` null, gives it back). */
export function holdEscape(name: string, onEscape: (() => void) | null): void {
  const at = holders.findIndex((h) => h.name === name);
  if (at >= 0) holders.splice(at, 1);
  if (onEscape) holders.push({ name, onEscape });
  sync();
}

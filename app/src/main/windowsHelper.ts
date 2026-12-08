// A long-lived PowerShell process for the things Electron can't do on Windows: read the
// foreground window (its title and the process that owns it), and press Ctrl+C in the app the
// user is reading. It starts once (compiling the Win32 bindings takes about a second), then
// answers each command in a few milliseconds.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

const SCRIPT = [
  'Add-Type @"',
  "using System; using System.Runtime.InteropServices; using System.Text;",
  "public static class TjWin {",
  '  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
  '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
  "}",
  '"@',
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
  "function Test-Down($vk) { return (([TjWin]::GetAsyncKeyState($vk) -band 0x8000) -ne 0) }",
  "function Get-Title($h) {",
  "  $sb = New-Object Text.StringBuilder 512",
  "  [void][TjWin]::GetWindowText($h, $sb, 512)",
  "  return $sb.ToString().Replace([Environment]::NewLine, ' ').Replace([string][char]9, ' ')",
  "}",
  "function Get-ProcName($h) {",
  "  [uint32]$procId = 0",
  "  [void][TjWin]::GetWindowThreadProcessId($h, [ref]$procId)",
  "  if ($procId -eq 0) { return '' }",
  "  try { return [Diagnostics.Process]::GetProcessById([int]$procId).ProcessName } catch { return '' }",
  "}",
  "[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()",
  "while ($true) {",
  "  $cmd = [Console]::In.ReadLine()",
  "  if ($cmd -eq $null) { break }",
  "  if ($cmd -eq 'title') {",
  "    [Console]::Out.WriteLine('title ' + (Get-Title ([TjWin]::GetForegroundWindow())))",
  "  } elseif ($cmd -eq 'fg') {",
  "    # The window in front: its handle, the name of the process that owns it, and its title.",
  "    $h = [TjWin]::GetForegroundWindow()",
  "    [Console]::Out.WriteLine('fg ' + $h.ToInt64() + [char]9 + (Get-ProcName $h) + [char]9 + (Get-Title $h))",
  "  } elseif ($cmd.StartsWith('copy ')) {",
  "    # Wait until Shift/Ctrl/Alt from the hotkey are released, or Ctrl+C would become Ctrl+Shift+C.",
  "    $deadline = (Get-Date).AddMilliseconds(1200)",
  "    while ((Get-Date) -lt $deadline -and ((Test-Down 0x10) -or (Test-Down 0x11) -or (Test-Down 0x12))) { Start-Sleep -Milliseconds 15 }",
  "    # Press only if the window that was checked is still the one in front.",
  "    if ([TjWin]::GetForegroundWindow().ToInt64() -ne [int64]$cmd.Substring(5)) { [Console]::Out.WriteLine('moved') }",
  "    else {",
  "      [TjWin]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)",
  "      [TjWin]::keybd_event(0x43, 0, 0, [UIntPtr]::Zero)",
  "      [TjWin]::keybd_event(0x43, 0, 2, [UIntPtr]::Zero)",
  "      [TjWin]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)",
  "      [Console]::Out.WriteLine('copied')",
  "    }",
  "  } else { [Console]::Out.WriteLine('unknown') }",
  "  [Console]::Out.Flush()",
  "}",
].join("\n");

/** The window in front, as the helper sees it. */
export interface ForegroundWindow {
  /** The window handle as a decimal string; pass it back to `pressCopy`. */
  handle: string;
  /** Name of the owning process without ".exe" (e.g. "WindowsTerminal"); null if it couldn't be read. */
  process: string | null;
  title: string | null;
}

const HANDLE = /^-?\d+$/;

/** Parses the helper's `fg <handle>\t<process>\t<title>` reply. Null for anything else. */
export function parseForeground(line: string | null): ForegroundWindow | null {
  if (!line?.startsWith("fg ")) return null;
  const [handle = "", process = "", ...title] = line.slice(3).split("\t");
  if (!HANDLE.test(handle) || handle === "0") return null;
  return { handle, process: process.trim() || null, title: title.join(" ").trim() || null };
}

const READY_TIMEOUT_MS = 8000;

export class WindowsHelper {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private readonly lines: string[] = [];
  private waiter: ((line: string | null) => void) | null = null;
  private ready: Promise<boolean> = Promise.resolve(false);
  private markReady: (ok: boolean) => void = () => undefined;
  private queue: Promise<unknown> = Promise.resolve();

  /** Starts the helper. Does nothing outside Windows. */
  start(): void {
    if (process.platform !== "win32" || this.child) return;
    this.ready = new Promise((resolve) => {
      this.markReady = resolve;
      setTimeout(() => resolve(false), READY_TIMEOUT_MS);
    });
    const encoded = Buffer.from(SCRIPT, "utf16le").toString("base64");
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true },
    );
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.onData(chunk));
    child.on("exit", () => {
      this.child = null;
      this.markReady(false);
      this.waiter?.(null);
    });
    this.child = child;
  }

  stop(): void {
    this.child?.kill();
    this.child = null;
  }

  /** Title of the window in front, or null if unknown. */
  async foregroundTitle(timeoutMs = 500): Promise<string | null> {
    const line = await this.command("title", timeoutMs);
    return line?.startsWith("title ") ? line.slice(6).trim() || null : null;
  }

  /** The window in front (handle, owning process, title), or null if unknown. */
  async foreground(timeoutMs = 500): Promise<ForegroundWindow | null> {
    return parseForeground(await this.command("fg", timeoutMs));
  }

  /**
   * Presses Ctrl+C, but only if the window `handle` (from `foreground()`) is still in front.
   * Resolves true once the keys were sent.
   */
  async pressCopy(handle: string, timeoutMs = 1500): Promise<boolean> {
    if (!HANDLE.test(handle)) return false;
    return (await this.command(`copy ${handle}`, timeoutMs)) === "copied";
  }

  /** Commands run one at a time, in order. */
  private command(cmd: string, timeoutMs: number): Promise<string | null> {
    const run = async (): Promise<string | null> => {
      if (!this.child || !(await this.ready)) return null;
      this.lines.length = 0;
      this.child.stdin.write(`${cmd}\n`);
      return this.nextLine(timeoutMs);
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => null);
    return result;
  }

  private nextLine(timeoutMs: number): Promise<string | null> {
    const queued = this.lines.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        resolve(null);
      }, timeoutMs);
      this.waiter = (line) => {
        clearTimeout(timer);
        this.waiter = null;
        resolve(line);
      };
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      if (line === "ready") this.markReady(true);
      else if (this.waiter) this.waiter(line);
      else this.lines.push(line);
    }
  }
}

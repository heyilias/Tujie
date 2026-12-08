// A long-lived PowerShell process for the two things Electron can't do on Windows:
// read the foreground window's title, and press Ctrl+C in the app the user is reading.
// It starts once (compiling the Win32 bindings takes about a second), then answers each
// command in a few milliseconds.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

const SCRIPT = [
  'Add-Type @"',
  "using System; using System.Runtime.InteropServices; using System.Text;",
  "public static class TjWin {",
  '  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);',
  '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
  '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
  '  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
  "}",
  '"@',
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
  "function Test-Down($vk) { return (([TjWin]::GetAsyncKeyState($vk) -band 0x8000) -ne 0) }",
  "[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()",
  "while ($true) {",
  "  $cmd = [Console]::In.ReadLine()",
  "  if ($cmd -eq $null) { break }",
  "  if ($cmd -eq 'title') {",
  "    $sb = New-Object Text.StringBuilder 512",
  "    [void][TjWin]::GetWindowText([TjWin]::GetForegroundWindow(), $sb, 512)",
  "    [Console]::Out.WriteLine('title ' + $sb.ToString().Replace([Environment]::NewLine, ' '))",
  "  } elseif ($cmd -eq 'copy') {",
  "    # Wait until Shift/Ctrl/Alt from the hotkey are released, or Ctrl+C would become Ctrl+Shift+C.",
  "    $deadline = (Get-Date).AddMilliseconds(1200)",
  "    while ((Get-Date) -lt $deadline -and ((Test-Down 0x10) -or (Test-Down 0x11) -or (Test-Down 0x12))) { Start-Sleep -Milliseconds 15 }",
  "    [TjWin]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)",
  "    [TjWin]::keybd_event(0x43, 0, 0, [UIntPtr]::Zero)",
  "    [TjWin]::keybd_event(0x43, 0, 2, [UIntPtr]::Zero)",
  "    [TjWin]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)",
  "    [Console]::Out.WriteLine('copied')",
  "  } else { [Console]::Out.WriteLine('unknown') }",
  "  [Console]::Out.Flush()",
  "}",
].join("\n");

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

  /** Presses Ctrl+C in the window in front. Resolves true once the keys were sent. */
  async pressCopy(timeoutMs = 1500): Promise<boolean> {
    return (await this.command("copy", timeoutMs)) === "copied";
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

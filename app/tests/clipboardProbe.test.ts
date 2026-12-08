// The clipboard probe must never press Ctrl+C where it would interrupt the user's program.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@shared/appConfig";
import { decideProbe, normalizeProcessName, probeSelectedText } from "../src/main/clipboardProbe";
import { parseForeground, type ForegroundWindow } from "../src/main/windowsHelper";

// A fake system clipboard: Ctrl+C (pressCopy) puts `selection` on it.
const board = vi.hoisted(() => ({ text: "", html: "", selection: "" }));
vi.mock("electron", () => ({
  clipboard: {
    readText: () => board.text,
    readHTML: () => board.html,
    readRTF: () => "",
    readImage: () => ({ isEmpty: () => true }),
    clear: () => {
      board.text = "";
      board.html = "";
    },
    write: (data: { text?: string; html?: string }) => {
      board.text = data.text ?? "";
      board.html = data.html ?? "";
    },
  },
}));

const win = (process: string | null, handle = "131330"): ForegroundWindow => ({ handle, process, title: "t" });

function fakeHelper(window: ForegroundWindow | null) {
  return {
    foreground: vi.fn(async () => window),
    pressCopy: vi.fn(async () => {
      board.text = board.selection;
      return true;
    }),
  };
}

beforeEach(() => {
  board.text = "what the user had copied";
  board.html = "";
  board.selection = "Attention is all you need";
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

describe("decideProbe", () => {
  const skip = appConfig.clipboardProbe.skipProcesses;

  it.each([
    "WindowsTerminal",
    "OpenConsole",
    "conhost",
    "cmd",
    "powershell",
    "pwsh",
    "mintty",
    "wezterm-gui",
    "alacritty",
    "Code",
    "Cursor",
    "mstsc",
    "msrdc",
    "vmconnect",
  ])("skips %s by default", (process) => {
    expect(decideProbe(win(process), skip)).toEqual({ probe: false, reason: "listed", process: process.toLowerCase() });
  });

  it.each(["AcroRd32", "Acrobat", "SumatraPDF", "chrome", "msedge", "firefox", "WINWORD", "Zotero", "Obsidian"])(
    "probes %s (Ctrl+C is copy there)",
    (process) => {
      expect(decideProbe(win(process), skip)).toMatchObject({ probe: true, handle: "131330" });
    },
  );

  it("matches names regardless of case, spaces and a .exe suffix", () => {
    expect(decideProbe(win("WINDOWSTERMINAL"), ["windowsterminal"]).probe).toBe(false);
    expect(decideProbe(win("pwsh"), [" PWSH.EXE "]).probe).toBe(false);
    expect(decideProbe(win("Code - Insiders"), ["code - insiders"]).probe).toBe(false);
    expect(normalizeProcessName(" WezTerm-GUI.exe ")).toBe("wezterm-gui");
  });

  it("matches whole names only", () => {
    expect(decideProbe(win("cmdlet-viewer"), ["cmd"]).probe).toBe(true);
    expect(decideProbe(win("Codex"), ["Code"]).probe).toBe(true);
  });

  it("does not press keys when the window or its process is unknown", () => {
    expect(decideProbe(null, skip)).toEqual({ probe: false, reason: "unknown", process: null });
    expect(decideProbe(win(null), skip)).toEqual({ probe: false, reason: "unknown", process: null });
    expect(decideProbe(win("  "), skip)).toMatchObject({ probe: false, reason: "unknown" });
  });

  it("follows the configured list (an empty list probes everywhere known)", () => {
    expect(decideProbe(win("WindowsTerminal"), []).probe).toBe(true);
    expect(decideProbe(win("chrome"), ["chrome"]).probe).toBe(false);
  });
});

describe("probeSelectedText", () => {
  it("copies the selection in a reader and puts the user's clipboard back", async () => {
    const helper = fakeHelper(win("SumatraPDF", "4242"));
    await expect(probeSelectedText(helper, 1500)).resolves.toBe("Attention is all you need");
    expect(helper.pressCopy).toHaveBeenCalledWith("4242", 1500);
    expect(board.text).toBe("what the user had copied");
  });

  it("never presses Ctrl+C in a terminal, and leaves the clipboard alone", async () => {
    const helper = fakeHelper(win("WindowsTerminal"));
    board.html = "<b>kept</b>";
    await expect(probeSelectedText(helper, 1500)).resolves.toBeNull();
    expect(helper.pressCopy).not.toHaveBeenCalled();
    expect(board).toMatchObject({ text: "what the user had copied", html: "<b>kept</b>" });
  });

  it("never presses Ctrl+C when the helper can't say what is in front", async () => {
    const helper = fakeHelper(null);
    await expect(probeSelectedText(helper, 1500)).resolves.toBeNull();
    expect(helper.pressCopy).not.toHaveBeenCalled();
  });

  it("uses a custom list when given one", async () => {
    const helper = fakeHelper(win("chrome"));
    await expect(probeSelectedText(helper, 1500, ["chrome"])).resolves.toBeNull();
    expect(helper.pressCopy).not.toHaveBeenCalled();
  });

  it("returns null and restores the clipboard when the window moved before the keys were sent", async () => {
    const helper = fakeHelper(win("chrome"));
    helper.pressCopy.mockResolvedValueOnce(false);
    await expect(probeSelectedText(helper, 1500)).resolves.toBeNull();
    expect(board.text).toBe("what the user had copied");
  });
});

describe("parseForeground", () => {
  it("reads the handle, process name and title", () => {
    expect(parseForeground("fg 131330\tWindowsTerminal\tpython train.py")).toEqual({
      handle: "131330",
      process: "WindowsTerminal",
      title: "python train.py",
    });
  });

  it("keeps a missing process or title as null", () => {
    expect(parseForeground("fg 42\t\t")).toEqual({ handle: "42", process: null, title: null });
    expect(parseForeground("fg 42\tchrome")).toEqual({ handle: "42", process: "chrome", title: null });
  });

  it("rejects other replies, a null window and bad handles", () => {
    expect(parseForeground(null)).toBeNull();
    expect(parseForeground("title x")).toBeNull();
    expect(parseForeground("fg 0\t\t")).toBeNull();
    expect(parseForeground("fg abc\tchrome\tx")).toBeNull();
  });
});

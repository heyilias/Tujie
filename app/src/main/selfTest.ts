// Dev-only self-test: TUJIE_SELFTEST=<png> runs the real explain flow on a paper image with no
// mouse, and saves real screenshots of the whole display while it explains. It is how the board
// is checked on a real desktop (layering, scaling, what the user actually sees), by people and
// agents that cannot drive the window by hand.
//
//   TUJIE_SELFTEST=…/eval/dataset/para-backprop.png   the page to explain (shown at 1:1)
//   TUJIE_SELFTEST_OUT=<folder>                         where the screenshots go (default: temp)
//   TUJIE_SELFTEST_RECT=x,y,w,h                         the selection, in image pixels (default: all of it)
//   TUJIE_SELFTEST_TIMES=0.3,3,10,25                    seconds after the selection
//   TUJIE_SELFTEST_SCALE=1                              force a display scale (e.g. 1 or 1.25)
//   TUJIE_SELFTEST_RETRY=8                              press the card's Try again button at this second
//   TUJIE_SELFTEST_PROBE=<js expression>                evaluated in the board at each screenshot, logged (layout checks)
//   TUJIE_SELFTEST_LANG=4:zh                            press the bar's language button (auto, zh, en) at this second
//   TUJIE_SELFTEST_AGAIN=30                             make the same selection again at this second
//   TUJIE_SELFTEST_PANEL=6                              open the panel at this second after launch (index.ts)
//   TUJIE_SELFTEST_SETTINGS=6                           open the Settings window at this second (index.ts)
//   TUJIE_SELFTEST_SETTINGS_JS=<js>                     run in the Settings window once it is loaded (index.ts)
//
// It runs in its own profile (so a running TuJie is not disturbed), asks the real agent (each run
// costs model calls), and quits when the last screenshot is saved.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { app, BrowserWindow, nativeImage, screen } from "electron";
import { windowIconPath } from "./appIcon";
import { captureDisplay } from "./capture";
import type { ExplainFlow } from "./explainFlow";

export interface SelfTestOptions {
  image: string;
  out: string;
  /** The selection inside the image (image px), or null for all of it. */
  rect: [number, number, number, number] | null;
  times: number[];
  scale: number | null;
  /** Press Try again on the card this many seconds after the selection (null: never). */
  retryAt: number | null;
  /** Press the bar's language button at this second. */
  languageAt: { t: number; language: "auto" | "zh" | "en" } | null;
  /** Make the same selection again this many seconds after the first (null: never). */
  againAt: number | null;
  /** A JS expression evaluated in the board at each screenshot; its JSON result is logged. */
  probe: string | null;
}

const DEFAULT_TIMES = [0.3, 3, 10, 25];
/** The page's margin around the paper (DIP). */
const MARGIN = 24;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

function numbers(value: string | undefined): number[] {
  return (value ?? "")
    .split(",")
    .filter((n) => n.trim() !== "")
    .map((n) => Number(n.trim()))
    .filter((n) => Number.isFinite(n));
}

export function selfTestOptions(env: NodeJS.ProcessEnv = process.env): SelfTestOptions | null {
  const image = env.TUJIE_SELFTEST;
  if (!image) return null;
  const rect = numbers(env.TUJIE_SELFTEST_RECT);
  const times = numbers(env.TUJIE_SELFTEST_TIMES).filter((t) => t >= 0);
  const scale = Number(env.TUJIE_SELFTEST_SCALE);
  const retryAt = Number(env.TUJIE_SELFTEST_RETRY);
  const againAt = Number(env.TUJIE_SELFTEST_AGAIN);
  const [langT, lang] = (env.TUJIE_SELFTEST_LANG ?? "").split(":");
  return {
    image,
    out: env.TUJIE_SELFTEST_OUT ?? join(app.getPath("temp"), "tujie-selftest"),
    rect: rect.length === 4 ? (rect as [number, number, number, number]) : null,
    times: times.length > 0 ? times.sort((a, b) => a - b) : DEFAULT_TIMES,
    scale: Number.isFinite(scale) && scale > 0 ? scale : null,
    probe: env.TUJIE_SELFTEST_PROBE?.trim() || null,
    retryAt: env.TUJIE_SELFTEST_RETRY && Number.isFinite(retryAt) && retryAt >= 0 ? retryAt : null,
    languageAt:
      (lang === "auto" || lang === "zh" || lang === "en") && Number.isFinite(Number(langT)) ? { t: Number(langT), language: lang } : null,
    againAt: env.TUJIE_SELFTEST_AGAIN && Number.isFinite(againAt) && againAt > 0 ? againAt : null,
  };
}

/** Before app ready: its own profile, and the forced scale if asked for. */
export function prepareSelfTest(options: SelfTestOptions): void {
  mkdirSync(options.out, { recursive: true });
  app.setPath("userData", join(options.out, "profile"));
  // A failure is logged, never shown as a modal dialog on the user's screen.
  process.on("uncaughtException", (error) => console.error("[selftest] uncaught:", error));
  process.on("unhandledRejection", (error) => console.error("[selftest] unhandled rejection:", error));
  if (options.scale) app.commandLine.appendSwitch("force-device-scale-factor", String(options.scale));
}

export async function runSelfTest(
  options: SelfTestOptions,
  flow: ExplainFlow,
  state: () => unknown = () => null,
  board: () => Electron.WebContents | null = () => null,
): Promise<void> {
  const log = (...args: unknown[]) => console.log("[selftest]", ...args);
  let page: BrowserWindow | null = null;
  try {
    const display = screen.getPrimaryDisplay();
    const scale = display.scaleFactor;
    const png = readFileSync(options.image);
    const size = nativeImage.createFromBuffer(png).getSize();
    log("display", JSON.stringify({ bounds: display.bounds, workArea: display.workArea, scale }), "image", size);

    // The page: the paper at 1:1 (one image pixel per screen pixel), like a PDF in a browser.
    const area = display.workArea;
    page = new BrowserWindow({
      ...area,
      show: false,
      title: `TuJie self-test · ${basename(options.image)}`,
      backgroundColor: "#ffffff",
      icon: windowIconPath(),
      autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    await page.loadURL("about:blank");
    const url = `data:image/png;base64,${png.toString("base64")}`;
    await page.webContents.executeJavaScript(
      `document.body.style.cssText = "margin:0;background:#f4f4f2";` +
        `const img = new Image(); img.src = ${JSON.stringify(url)};` +
        `img.style.cssText = "display:block;margin:${MARGIN}px;width:${size.width / scale}px;height:${size.height / scale}px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.2)";` +
        `document.body.appendChild(img); new Promise((resolve) => (img.onload = resolve));`,
    );
    // Shown without taking focus: the user keeps typing wherever they were.
    page.showInactive();
    await wait(700);

    // The selection: the paper (or the asked part of it), relative to the display, in DIP.
    const content = page.getContentBounds();
    const [rx, ry, rw, rh] = options.rect ?? [0, 0, size.width, size.height];
    const x = content.x - display.bounds.x + MARGIN + rx / scale;
    const y = content.y - display.bounds.y + MARGIN + ry / scale;
    const rect = {
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(Math.min(rw / scale, display.bounds.width - x)),
      height: Math.round(Math.min(rh / scale, display.bounds.height - y)),
    };
    log("selection", JSON.stringify(rect));

    const opened = await flow.run({ display, rect });
    if (opened === null) throw new Error("the explain flow did not open the board");
    // The moments to act on, in order: each screenshot, and the Retry press if asked for.
    type Step = { t: number; retry?: boolean; language?: "auto" | "zh" | "en"; again?: boolean };
    const steps: Step[] = [
      ...options.times.map((t) => ({ t })),
      ...(options.retryAt === null ? [] : [{ t: options.retryAt, retry: true }]),
      ...(options.languageAt === null ? [] : [{ t: options.languageAt.t, language: options.languageAt.language }]),
      ...(options.againAt === null ? [] : [{ t: options.againAt, again: true }]),
    ];
    steps.sort((a, b) => a.t - b.t);
    const order = ["auto", "zh", "en"];
    for (const { t, retry, language, again } of steps) {
      await wait(opened + t * 1000 - Date.now());
      if (language) {
        const index = order.indexOf(language);
        const pressed = await board()?.executeJavaScript(
          `(() => { const b = document.querySelectorAll(".tjb-langopt")[${index}]; b?.click(); return !!b; })()`,
        );
        log("language", language, pressed ? "pressed" : "no language button");
        continue;
      }
      if (again) {
        await flow.run({ display, rect });
        log("again", "the same selection made again");
        continue;
      }
      if (retry) {
        // Clicks the real button, so the whole path runs: board → main → panel → agent.
        const pressed = await board()?.executeJavaScript(`(() => { const b = document.querySelector(".tjb-retry"); b?.click(); return !!b; })()`);
        log("retry", pressed ? "pressed" : "no Try again button on the card");
        continue;
      }
      const shot = await captureDisplay(display);
      const tag = String(t).replace(".", "_");
      const file = join(options.out, `selftest-x${scale}-${tag}s.png`);
      writeFileSync(file, shot.toPNG());
      if (options.probe) {
        const result: unknown = await board()
          ?.executeJavaScript(`(() => { try { return JSON.stringify(${options.probe}); } catch (e) { return "probe failed: " + e; } })()`)
          .catch((error: unknown) => `probe failed: ${String(error)}`);
        log("probe", `${t}s`, result);
      }
      log("saved", file, `(${((Date.now() - opened) / 1000).toFixed(2)} s after the selection)`, JSON.stringify(state()));
    }
  } catch (error) {
    console.error("[selftest] failed:", error);
  } finally {
    log("done");
    if (page && !page.isDestroyed()) page.close();
    app.quit();
    // If something still holds the app open, the run ends anyway (quietly).
    setTimeout(() => app.exit(0), 4000);
  }
}

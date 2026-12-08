// Demo mode: replays the recorded drawings in contracts/fixtures with their paired sources, so a
// live demo works with no agent and no network. The fixtures ship inside the packaged app
// (electron-builder copies them to resources/fixtures).
// Recordings (fixtures/recordings/<name>/: run.json, page.png, clips/) are whole live runs:
// voice, words and notes on the glass, shown over the recorded page in a window of its own.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import type { Source, Spec, SpecFinalEvent, StreamEvent } from "@shared/contracts";
import { DEMO_CLIP } from "@shared/demoRun";
import type { DemoReplay } from "@shared/ipc/channels";

export interface DemoItem {
  name: string;
  title: string;
}

/** A recording's page: the PNG the run was made on, in physical pixels. */
export interface DemoPage {
  png: Buffer;
  width: number;
  height: number;
}

const RECORDING = "recording:";

/** Where the fixtures live: bundled next to the app when packaged, the repo's contracts/ in dev. */
export function fixturesDir(): string {
  return app.isPackaged ? join(process.resourcesPath, "fixtures") : join(app.getAppPath(), "../contracts/fixtures");
}

function readJson<T>(...parts: string[]): T {
  return JSON.parse(readFileSync(join(fixturesDir(), ...parts), "utf8")) as T;
}

function pairs(): Record<string, string> {
  if (!existsSync(join(fixturesDir(), "pairs.json"))) return {};
  return readJson<{ pairs: Record<string, string> }>("pairs.json").pairs;
}

interface RunFile {
  width: number;
  height: number;
  events: StreamEvent[];
}

function recordings(): string[] {
  const dir = join(fixturesDir(), "recordings");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => existsSync(join(dir, name, "run.json")));
}

const finalOf = (run: RunFile) => run.events.find((e): e is SpecFinalEvent => e.event === "spec_final");

/** The demo menu: recordings (with voice) first, then one item per spec fixture with a paired source. */
export function listDemos(): DemoItem[] {
  const items: DemoItem[] = [];
  for (const name of recordings()) {
    try {
      const title = finalOf(readJson<RunFile>("recordings", name, "run.json"))?.spec.title;
      if (title) items.push({ name: RECORDING + name, title: `🔊 ${title}` });
    } catch (error) {
      console.error("[demo]", name, error);
    }
  }
  try {
    for (const name of Object.keys(pairs())) items.push({ name, title: readJson<Spec>("specs", name).title });
  } catch (error) {
    console.error("[demo]", error);
  }
  return items;
}

export function loadDemo(name: string): { replay: DemoReplay; page: DemoPage | null } | null {
  if (name.startsWith(RECORDING)) return loadRecording(name.slice(RECORDING.length));
  const sourceName = pairs()[name];
  if (!sourceName) return null;
  return { replay: { name, spec: readJson<Spec>("specs", name), source: readJson<Source>("sources", sourceName) }, page: null };
}

function loadRecording(name: string): { replay: DemoReplay; page: DemoPage } | null {
  if (!recordings().includes(name)) return null;
  const dir = join(fixturesDir(), "recordings", name);
  const run = readJson<RunFile>("recordings", name, "run.json");
  const final = finalOf(run);
  if (!final?.source) return null;
  const clips: Uint8Array[] = [];
  const events = run.events.map((event) => {
    if (event.event !== "audio") return event;
    clips.push(new Uint8Array(readFileSync(join(dir, event.url))));
    return { ...event, url: `${DEMO_CLIP}${clips.length - 1}` };
  });
  return {
    replay: { name, spec: final.spec, source: final.source, events, clips },
    page: { png: readFileSync(join(dir, "page.png")), width: run.width, height: run.height },
  };
}

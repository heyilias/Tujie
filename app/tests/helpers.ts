import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const contractsDir = resolve(__dirname, "../../contracts");

export function readJson<T = unknown>(...parts: string[]): T {
  return JSON.parse(readFileSync(join(contractsDir, ...parts), "utf8")) as T;
}

export function readJsonLines<T = unknown>(...parts: string[]): T[] {
  return readFileSync(join(contractsDir, ...parts), "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as T);
}

export function listJson(...parts: string[]): string[] {
  return readdirSync(join(contractsDir, ...parts)).filter((name) => name.endsWith(".json"));
}

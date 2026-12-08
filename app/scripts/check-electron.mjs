// Checks that the Electron binary really got installed, and says what to do if not.
// No dependencies, so it runs even when the install half-failed.
//
//   npm run doctor                 exits 1 if something is wrong
//   (runs after npm install/ci)    with --postinstall: only warns, never fails the install
//
// Why: Electron 33's installer can't unpack its zip on Node 26. It extracts one file, exits 0,
// and leaves no electron.exe, so `npm run dev` fails later with a confusing error.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const postinstall = process.argv.includes("--postinstall");
const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const electronDir = join(appDir, "node_modules", "electron");
const nodeMajor = Number(process.versions.node.split(".")[0]);
const SUPPORTED_NODE = 22;

const problems = [];
const notes = [];

function platformPath() {
  if (process.platform === "win32") return "electron.exe";
  if (process.platform === "darwin") return "Electron.app/Contents/MacOS/Electron";
  return "electron";
}

if (nodeMajor !== SUPPORTED_NODE) {
  notes.push(`Node ${process.versions.node} is in use; TuJie is built and tested on Node ${SUPPORTED_NODE} LTS (see .nvmrc).`);
}

if (postinstall && process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) {
  // CI installs without the binary on purpose: lint, typecheck and tests don't need it.
  notes.push("ELECTRON_SKIP_BINARY_DOWNLOAD is set, so the Electron binary was not installed (fine for lint and tests).");
} else if (!existsSync(join(electronDir, "package.json"))) {
  problems.push("The electron package is not installed (run `npm ci` in app/).");
} else {
  const expected = process.env.ELECTRON_OVERRIDE_DIST_PATH
    ? join(process.env.ELECTRON_OVERRIDE_DIST_PATH, platformPath())
    : join(electronDir, "dist", platformPath());
  const pathTxt = join(electronDir, "path.txt");
  if (!existsSync(pathTxt) || !existsSync(expected)) {
    problems.push(`The Electron binary is missing: ${expected} does not exist.`);
  } else if (readFileSync(pathTxt, "utf8").trim() !== platformPath()) {
    problems.push(`node_modules/electron/path.txt does not point at ${platformPath()}; reinstall Electron.`);
  }
}

const say = (line = "") => console.log(line ? `[check-electron] ${line}` : "");

if (problems.length === 0) {
  for (const note of notes) say(note);
  if (!postinstall) say("OK: the Electron binary is installed.");
  process.exit(0);
}

say();
for (const line of [...problems, ...notes]) say(line);
if (nodeMajor > SUPPORTED_NODE) say("Electron 33's installer can't unpack on newer Node: it exits without error but leaves no binary.");
say();
say("To fix it (PowerShell, in app/):");
say(`  1. Use Node ${SUPPORTED_NODE} LTS:  nvm install ${SUPPORTED_NODE}; nvm use ${SUPPORTED_NODE}   (nvm-windows, fnm or Volta all work)`);
say("  2. Reinstall the binary:  Remove-Item -Recurse -Force node_modules\\electron\\dist; node node_modules\\electron\\install.js");
say("     (or delete node_modules and run `npm ci` again)");
say("  If the download is slow or times out (e.g. in mainland China), use the npmmirror copy first:");
say('     $env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"');
say("Then check again with `npm run doctor`.");
say();

// After an install, warn but don't fail it: lint, typecheck and tests still work without the binary.
process.exit(postinstall ? 0 : 1);

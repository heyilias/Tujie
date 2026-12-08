// `npm run dist`: build with electron-vite, then package for Windows with electron-builder.
// Downloads (the Electron zip, NSIS, winCodeSign) default to the npmmirror mirrors, which are
// fast from mainland China; set ELECTRON_MIRROR / ELECTRON_BUILDER_BINARIES_MIRROR to override.
import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  ELECTRON_MIRROR: process.env.ELECTRON_MIRROR ?? "https://npmmirror.com/mirrors/electron/",
  ELECTRON_BUILDER_BINARIES_MIRROR:
    process.env.ELECTRON_BUILDER_BINARIES_MIRROR ?? "https://cdn.npmmirror.com/binaries/electron-builder-binaries/",
};

function run(command, args) {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { stdio: "inherit", env, shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("npx", ["electron-vite", "build"]);
run("npx", ["electron-builder", "--win", ...process.argv.slice(2)]);

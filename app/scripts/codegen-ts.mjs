// Generates TypeScript types from ../contracts into src/generated. Do not edit the output.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = resolve(here, "../../contracts");
const outDir = resolve(here, "../src/generated");

async function listSchemas(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "fixtures") out.push(...(await listSchemas(full)));
    } else if (entry.name.endsWith(".json")) {
      out.push(full);
    }
  }
  return out.sort();
}

const banner = "/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */";

for (const file of await listSchemas(contractsDir)) {
  const schema = JSON.parse(await readFile(file, "utf8"));
  const rel = relative(contractsDir, file).replace(/\\/g, "/");
  const ts = await compile(schema, schema.title ?? rel, {
    cwd: dirname(file),
    bannerComment: banner,
    additionalProperties: false,
    unreachableDefinitions: true,
    declareExternallyReferenced: true,
    style: { singleQuote: false },
  });
  const target = join(outDir, rel.replace(/\.json$/, ".ts"));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, ts.replace(/\r\n/g, "\n"));
  console.log(`generated ${relative(resolve(here, ".."), target)}`);
}

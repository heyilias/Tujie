import { describe, expect, it } from "vitest";
import { renderers } from "@renderer/renderers/registry";
import { readJson } from "./helpers";

describe("renderer registry", () => {
  it("has a renderer for every visual type in the contract", () => {
    const common = readJson<{ $defs: { VisualTypeName: { enum: string[] } } }>("common.json");
    expect(Object.keys(renderers).sort()).toEqual([...common.$defs.VisualTypeName.enum].sort());
  });
});

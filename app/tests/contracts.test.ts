// Contract tests: the fixtures the agent produces must validate in the app too.
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { listJson, readJson, readJsonLines } from "./helpers";

function buildValidator() {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  for (const name of ["common.json", "source.json", "spec.json", "events.json", "api.json"]) {
    ajv.addSchema(readJson(name), name);
  }
  for (const name of listJson("visuals")) {
    ajv.addSchema(readJson("visuals", name), `visuals/${name}`);
  }
  return ajv;
}

describe("contracts", () => {
  const ajv = buildValidator();

  it.each(listJson("fixtures", "specs"))("spec fixture %s is valid, body included", (name) => {
    const spec = readJson<{ type: string; body: unknown }>("fixtures", "specs", name);
    expect(ajv.validate("spec.json", spec), JSON.stringify(ajv.errors)).toBe(true);
    expect(ajv.validate(`visuals/${spec.type}.json`, spec.body), JSON.stringify(ajv.errors)).toBe(true);
  });

  it.each(listJson("fixtures", "sources"))("source fixture %s is valid", (name) => {
    expect(ajv.validate("source.json", readJson("fixtures", "sources", name)), JSON.stringify(ajv.errors)).toBe(true);
  });

  it("every recorded stream event is valid", () => {
    for (const event of readJsonLines("fixtures", "events", "explain_flow.jsonl")) {
      expect(ajv.validate("events.json", event), JSON.stringify(ajv.errors)).toBe(true);
    }
  });
});

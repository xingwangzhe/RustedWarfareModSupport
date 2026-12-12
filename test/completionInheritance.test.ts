import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type * as vscode from "vscode";
import { memoryManager } from "@/memory/MemoryManager";

const host = vi.hoisted(() => ({ textDocuments: [] as vscode.TextDocument[] }));
vi.mock("vscode", () => ({ workspace: host }));

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "rw-inherit-"));
});
afterEach(async () => {
  host.textDocuments.length = 0;
  memoryManager.dispose();
  await fs.rm(root, { recursive: true, force: true });
});
function doc(text: string, filename = "active.ini", version = 1) {
  return {
    fileName: path.join(root, filename),
    version,
    uri: { scheme: "file" },
    getText: () => text,
  } as vscode.TextDocument;
}
async function write(name: string, text: string) {
  return fs.writeFile(path.join(root, name), text);
}
describe("effective unit symbols", () => {
  it("resolves file and section diamonds, preserving right-parent inherited values", async () => {
    await write(
      "base.template",
      "[template_seed]\n@memory health: number\n[template_override]\n@memory health: unit",
    );
    await write(
      "left.template",
      "[core]\ncopyFrom: base.template\n[template_side]\n@copyFromSection: template_override",
    );
    await write(
      "right.template",
      "[core]\ncopyFrom: base.template\n[template_side]\n@copyFromSection: template_seed",
    );
    const result = await memoryManager.getUnitSymbols(
      doc("[core]\ncopyFrom: left.template, right.template\n@copyFromSection: template_side"),
    );
    expect(result.variables.get("health")?.type).toBe("number");
  });
  it("terminates file/section cycles, retains reachable declarations, and observes unsaved parents", async () => {
    await write("a.template", "[core]\ncopyFrom: b.template\n@memory a: unit");
    await write("b.template", "[core]\ncopyFrom: a.template\n@memory b: bool");
    const current = doc(
      "[core]\ncopyFrom: a.template\n@copyFromSection: template_loop\n[template_loop]\n@copyFromSection: core\n@memory local: float",
    );
    expect([...(await memoryManager.getUnitSymbols(current)).variables.keys()].sort()).toEqual([
      "a",
      "b",
      "local",
    ]);
    host.textDocuments.push(doc("[core]\n@memory unsaved: unit", "b.template", 2));
    expect([...(await memoryManager.getUnitSymbols(current)).variables.keys()].sort()).toEqual([
      "a",
      "local",
      "unsaved",
    ]);
  });
  it("applies section reset and concatenates multiline inherited declarations", async () => {
    await write(
      "base.template",
      "[core]\n@copyFromSection: template_values\n[template_values]\n@memory obsolete: unit",
    );
    const current = doc(
      '[core]\ncopyFrom: """\nbase.template\n"""\n[template_values]\n@copyFrom_skipThisSection: true\ndefineUnitMemory: """\nboolean enabled,\nunit[] visible\n"""',
    );
    const variables = (await memoryManager.getUnitSymbols(current)).variables;
    expect([...variables.keys()].sort()).toEqual(["enabled", "visible"]);
    expect(variables.get("visible")?.type).toBe("unit[]");
  });
  it("invalidates resolved symbols when a missing implicit file appears or a parent is rewritten", async () => {
    await write("mod-info.txt", "[mod]");
    await fs.mkdir(path.join(root, "units"));
    await write("base.template", "[core]\n@memory disk: float");
    const current = doc("[core]\ncopyFrom: ROOT:base.template", "units/tank.ini");
    const [first, concurrent] = await Promise.all([
      memoryManager.getUnitSymbols(current),
      memoryManager.getUnitSymbols(current),
    ]);
    expect(concurrent).toBe(first);
    expect(await memoryManager.getUnitSymbols(current)).toBe(first);
    await write("units/all-units.template", "[core]\n@memory implicit: bool");
    await write("base.template", "[core]\n@memory disk: string");
    const second = await memoryManager.getUnitSymbols(current);
    expect(second.variables.get("implicit")?.type).toBe("bool");
    expect(second.variables.get("disk")?.type).toBe("string");
    await fs.unlink(path.join(root, "base.template"));
    expect((await memoryManager.getUnitSymbols(current)).variables.has("disk")).toBe(false);
  });
  it("handles repeated diamond levels in an implicit + explicit template chain", async () => {
    await write("mod-info.txt", "[mod]");
    await write("all-units.template", "[core]\n@memory implicit: float");
    const chain = ["[template_seed]\n@memory seed: float"];
    let parents = "template_seed";
    for (let i = 0; i < 13; i++) {
      const names = ["left", "right"].map((side) => "template_" + side + i);
      for (const name of names) {
        chain.push("[" + name + "]\n@copyFromSection: " + parents);
      }
      parents = names.join(", ");
    }
    await write("base.template", chain.join("\n"));
    for (const [child, parent] of [
      ["tier1", "base"],
      ["tier2", "tier1"],
      ["tier3", "tier2"],
    ]) {
      await write(child + ".template", "[core]\ncopyFrom: " + parent + ".template");
    }
    const current = doc("[core]\ncopyFrom: tier3.template\n@copyFromSection: " + parents);
    const start = performance.now();
    const cold = await memoryManager.getUnitSymbols(current);
    expect([...cold.variables.keys()].sort()).toEqual(["implicit", "seed"]);
    const coldMs = performance.now() - start;
    const warm = performance.now();
    for (let i = 0; i < 20; i++) {
      expect((await memoryManager.getUnitSymbols(current)).variables.size).toBe(2);
    }
    if (process.env.RW_COMPLETION_BENCH) {
      console.info(
        "13 diamond levels, 4 explicit files + implicit: cold",
        coldMs.toFixed(2),
        "ms; 20 warm",
        (performance.now() - warm).toFixed(2),
        "ms",
      );
    }
  });
});

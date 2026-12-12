import { describe, expect, it, vi } from "vitest";
import type { CancellationToken, Position, TextDocument } from "vscode";

vi.mock("vscode", () => ({
  env: { language: "en" },
  extensions: { getExtension: () => ({ extensionPath: process.cwd() }) },
  MarkdownString: class {
    constructor(public value = "") {}
    appendMarkdown(text: string) {
      this.value += text;
      return this;
    }
    appendCodeblock(text: string) {
      this.value += text;
      return this;
    }
    appendText(text: string) {
      this.value += text;
      return this;
    }
  },
  Position: class {
    constructor(
      public line: number,
      public character: number,
    ) {}
  },
  Hover: class {
    constructor(public contents: { value: string }) {}
  },
}));

import { RustedWarfareHoverProvider } from "@/hoverProvider/hoverProvider";
import { lookupHoverProperty } from "@/hoverProvider/propertyLookup";

async function hover(lines: string[], index: number, token: string, fileName = "example.ini") {
  const document = {
    fileName,
    version: 1,
    lineCount: lines.length,
    lineAt: (i: number) => ({ text: lines[i] }),
  } as unknown as TextDocument;
  const position = { line: index, character: lines[index].indexOf(token) } as Position;
  expect(position.character).toBeGreaterThanOrEqual(0);
  const hit = await new RustedWarfareHoverProvider().provideHover(
    document,
    position,
    {} as CancellationToken,
  );
  return (hit?.contents as unknown as { value: string } | undefined)?.value;
}

describe("hover reads the section schema and editor context", () => {
  it("resolves mod-info and dynamic schema keys", async () => {
    expect(await hover(["[mod]", "title= Demo"], 1, "title", "mod-info.txt")).toContain("title");
    expect(await hover(["[mod]", "title= Demo"], 1, "title")).toBeUndefined();
    expect(lookupHoverProperty("core", "builtFrom_7_name")?.name).toBe("builtFrom_{NUM}_name");
    expect(lookupHoverProperty("projectile_1", "mutator2_ifUnitWithTags")?.name).toBe(
      "mutatorX_ifUnitWithTags",
    );
  });

  it("keeps reference categories, strings and disabled sections out of section hover", async () => {
    for (const section of [
      "spawnUnits:LIST",
      "spawnProjectiles:LIST",
      "Prices/Resources",
      "logicBoolean_",
    ]) {
      expect(await hover(["[" + section + "]"], 0, section)).toBeUndefined();
    }
    expect(
      await hover(["[core]", '"""', "[hiddenAction_old_logic]", '"""'], 2, "old"),
    ).toBeUndefined();
    expect(await hover(["[core]", "text: [hiddenAction_old_logic]"], 1, "old")).toBeUndefined();
  });

  it("resolves the exact section reference in comma-separated inheritance", async () => {
    const text = [
      "[template_a]",
      "[template_b]",
      "[action_use]",
      "@copyFromSection: template_a, template_b",
    ];
    expect(await hover(text, 3, "template_b")).toContain("[template_b]");
  });

  it("uses event catalogs, color literals, and runtime expression context", async () => {
    expect(
      await hover(["[hiddenAction_start]", "autoTriggerOnEvent: created"], 1, "created"),
    ).toContain("created");
    expect(await hover(["[turret_1]", "shoot_light= #80ff0000"], 1, "80ff")).toContain("#80FF0000");
    const lines = [
      "[action_ui]",
      'text_zh: %{select(self.hp(), "Blue", "Red")}',
      'text: ${select(self.hp(), "Blue", "Red")}',
    ];
    expect(await hover(lines, 1, "select")).toContain("LogicBoolean");
    expect(await hover(lines, 1, "Blue")).toBeUndefined();
    expect(await hover(lines, 2, "select")).toBeUndefined();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { GenericCompletionProvider, SectionNameCompletionProvider } from "@/completionProvider";
import { MemoryDefinitionCompletionProvider } from "@/memory/MemoryDefinitionCompletionProvider";
import { MemoryValueCompletionProvider } from "@/memory/MemoryValueCompletionProvider";
import { ValueCompletionProvider } from "@/valueComple/valueCompletionProvider";

vi.mock("vscode", () => {
  class Position {
    constructor(
      public line: number,
      public character: number,
    ) {}
  }
  class Range {
    start: Position;
    end: Position;
    constructor(l: number, c: number, el: number, ec: number) {
      this.start = new Position(l, c);
      this.end = new Position(el, ec);
    }
  }
  class SnippetString {
    constructor(public value = "") {}
    appendText(s: string) {
      this.value += s;
      return this;
    }
    appendPlaceholder(s: string) {
      this.value += "<" + s + ">";
      return this;
    }
    appendChoice(s: string[]) {
      return this.appendPlaceholder(s.join("|"));
    }
  }
  class MarkdownString {
    constructor(public value = "") {}
    appendMarkdown(s: string) {
      this.value += s;
      return this;
    }
  }
  return {
    Position,
    Range,
    SnippetString,
    MarkdownString,
    Uri: { file: (file: string) => ({ toString: () => file }) },
    CompletionItem: class {
      constructor(
        public label: string,
        public kind: number,
      ) {}
    },
    CompletionItemKind: { Value: 1, Property: 2, Method: 3, Reference: 4 },
    env: { language: "en" },
    workspace: { textDocuments: [] },
  };
});
vi.mock("@/common/extensionPaths", () => ({ getExtensionPath: () => process.cwd() }));
vi.mock("@/translationManager", () => ({ t: (text: string) => text }));

const sections = new SectionNameCompletionProvider();
const props = new GenericCompletionProvider();
const values = new ValueCompletionProvider();
const declarations = new MemoryDefinitionCompletionProvider();
const memory = new MemoryValueCompletionProvider();
const labels = (items: vscode.CompletionItem[]) => items.map((item) => item.label);
const token = { isCancellationRequested: false } as vscode.CancellationToken;
let directory: string;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "rw-complete-"));
});
afterEach(async () => {
  await fs.rm(directory, { recursive: true, force: true });
});

function cursor(fixture: string, file = "test.ini"): [vscode.TextDocument, vscode.Position] {
  const lines = fixture.split("\n");
  const at = lines.findIndex((line) => line.includes("|"));
  if (at < 0) {
    throw Error("Missing cursor");
  }
  const column = lines[at].indexOf("|");
  lines[at] = lines[at].replace("|", "");
  const fileName = path.join(directory, file);
  const doc = {
    version: 1,
    fileName,
    uri: { scheme: "file", fsPath: fileName },
    lineCount: lines.length,
    lineAt: (n: number) => ({ text: lines[n] }),
    getText: () => lines.join("\n"),
  } as vscode.TextDocument;
  return [doc, new vscode.Position(at, column)];
}
async function value(fixture: string, file?: string) {
  const result = await values.provideCompletionItems(...cursor(fixture, file), token);
  return Array.isArray(result) ? result : (result?.items ?? []);
}

describe("section and property completion", () => {
  it("separates manifest sections, named unit sections and documentation-only entries", () => {
    expect(labels(sections.provideCompletionItems(...cursor("[|", "mod-info.txt")))).toEqual([
      "mod",
      "music",
    ]);
    const actual = labels(sections.provideCompletionItems(...cursor("[|")));
    expect(actual).toEqual(
      expect.arrayContaining(["core", "comment_", "hiddenAction_", "turret_"]),
    );
    for (const invalid of ["logicBoolean", "prices", "spawnUnits", "mod", "music"]) {
      expect(actual).not.toContain(invalid);
    }
  });
  it("completes a typed header once, preserving an existing closer", () => {
    const [item] = sections.provideCompletionItems(...cursor("  [tur|]"));
    expect(item.label).toBe("turret_");
    expect(item.insertText?.toString()).toBeDefined();
    expect((item.insertText as vscode.SnippetString).value).toBe("turret_<name>");
    expect((item.range as vscode.Range).start.character).toBe(3);
    expect(
      (sections.provideCompletionItems(...cursor("[co|"))[0].insertText as vscode.SnippetString)
        .value,
    ).toBe("core]");
  });
  it("keeps mod and music keys in their own sections", () => {
    expect(labels(props.provideCompletionItems(...cursor("[music]\n|", "mod-info.txt")))).toContain(
      "sourceFolder",
    );
    expect(
      labels(props.provideCompletionItems(...cursor("[mod]\n|", "mod-info.txt"))),
    ).not.toContain("sourceFolder");
    expect(props.provideCompletionItems(...cursor("[music]\n|"))).toEqual([]);
    expect(props.provideCompletionItems(...cursor("[core]\n|", "mod-info.txt"))).toEqual([]);
  });
  it("preserves the existing value while replacing a key", () => {
    const item = props
      .provideCompletionItems(...cursor("[action_x]\ntextPo|stFix = abc"))
      .find((x) => x.label === "textPostFix");
    expect((item!.insertText as vscode.SnippetString).value).toBe("textPostFix");
    expect((item!.range as vscode.Range).end.character).toBe("textPostFix".length);
  });
  it("silences pseudo sections, comment blocks and hidden-action visibility", () => {
    expect(props.provideCompletionItems(...cursor("[canBuildGarbage]\n|"))).toEqual([]);
    expect(props.provideCompletionItems(...cursor("[comment_notes]\n|"))).toEqual([]);
    expect(props.provideCompletionItems(...cursor('[core]\n"""\n[fake]\n|\n"""'))).toEqual([]);
    expect(labels(props.provideCompletionItems(...cursor("[hiddenAction_fire]\n|")))).not.toContain(
      "isVisible",
    );
  });
});

describe("value dispatch and expressions", () => {
  it("handles equals and preserves event identity in argument snippets", async () => {
    const items = await value("[hiddenAction_tick]\nautoTriggerOnEvent = created, queue|");
    const item = items.find((item) => String(item.label).startsWith("queueItemCancelled("));
    expect((item!.insertText as vscode.SnippetString).value).toBe(
      'queueItemCancelled(withActionTag="$1")',
    );
    expect(labels(await value("[hiddenAction_tick]\nisVisible: |"))).toEqual(["false"]);
  });
  it("completes the receiver at the cursor, including after a previous dotted operand", async () => {
    const member = labels(
      await value("[action_x]\nrequireConditional: if self.hp > 2 and self.is|"),
    );
    expect(member).toContain("isMoving()");
    expect(member).not.toContain("and");
    expect(labels(await value("[action_x]\nrequireConditional: if self.hp > 2 and |"))).toContain(
      "if",
    );
    expect(labels(await value("[action_x]\nrequireConditional: if game.ma|"))).toContain(
      "mapWidth()",
    );
    expect(await value("[action_x]\nrequireConditional: if memory.|")).toEqual([]);
    expect(await value("[action_x]\nrequireConditional: if self.hp > 1.2|")).toEqual([]);
  });
  it("only evaluates runtime expressions inside display text", async () => {
    expect(labels(await value("[action_x]\ntext_zh: HP %{self.h|}"))).toContain("hp()");
    expect(await value("[action_x]\ntext_zh: HP ${self.h|}")).toEqual([]);
    expect(await value("[action_x]\ntext: self.h|")).toEqual([]);
    expect(await value('[action_x]\nrequireConditional: if self.tags(includes="self.h|")')).toEqual(
      [],
    );
  });
  it("uses real document and inherited symbols for references", async () => {
    await fs.writeFile(
      path.join(directory, "base.template"),
      "[hiddenAction_doWork]\n[template_shared]\n",
    );
    const ini = "[core]\ncopyFrom: base.template\n[action_button]\n";
    expect(labels(await value(ini + "alsoTriggerAction: do|"))).toEqual(["doWork"]);
    expect(labels(await value(ini + "@copyFromSection: tem|"))).toEqual(["template_shared"]);
  });
  it("uses projectile parameters for projectile spawn properties", async () => {
    const items = await value("[projectile_shell]\nspawnProjectilesOnExplode = shell(offsetD|");
    expect(labels(items)).toContain("offsetDir=");
    expect(labels(items)).not.toContain("neutralTeam=");
  });
  it("resolves ROOT images relative to this mod and replaces the whole path", async () => {
    await fs.mkdir(path.join(directory, "units"));
    await fs.mkdir(path.join(directory, "icons"));
    await fs.writeFile(path.join(directory, "mod-info.txt"), "[mod]");
    await fs.writeFile(path.join(directory, "icons", "tank.png"), "");
    const items = await value("[graphics]\nimage = ROOT:icons/ta|", "units/unit.ini");
    expect(labels(items)).toEqual(["ROOT:icons/tank.png"]);
    expect((items[0].range as vscode.Range).start.character).toBe("image = ".length);
  });
});

describe("typed memory", () => {
  it("offers valid declarations only at a core directive", () => {
    expect(
      labels(declarations.provideCompletionItems(...cursor("[core]\n@memory 名: |"))),
    ).toContain("unit[]");
    expect(
      labels(declarations.provideCompletionItems(...cursor("[core]\n@memory 名: |"))),
    ).not.toContain("logic");
    expect(
      declarations.provideCompletionItems(...cursor("[core]\ndisplayText: @memory foo: |")),
    ).toEqual([]);
  });
  it("reads Unicode, legacy lists and rejects invalid inline type text", async () => {
    const ini =
      "[core]\n@memory 状态: bool\n@memory invalid: float # comment\ndefineUnitMemory: unit[] squad, float count\n[action_x]\n";
    const actual = labels(
      await memory.provideCompletionItems(...cursor(ini + "requireConditional: if memory.|")),
    );
    expect(actual.sort()).toEqual(["count", "squad", "状态"].sort());
    expect(
      labels(await memory.provideCompletionItems(...cursor(ini + "setUnitMemory: co|"))),
    ).toEqual(["count"]);
    expect(await memory.provideCompletionItems(...cursor(ini + "text: memory.|"))).toEqual([]);
    expect(
      labels(
        await memory.provideCompletionItems(
          ...cursor(ini + 'setUnitMemory: """\nsquad[0]=memory.状|\n"""'),
        ),
      ),
    ).toEqual(["状态"]);
  });
  it("resolves arrays, scalars and unit-valued memory distinctly", async () => {
    const ini =
      "[core]\n@memory units: unit[]\n@memory count: number\n[action_x]\nautoTrigger: if memory.";
    expect(labels(await memory.provideCompletionItems(...cursor(ini + "units.|")))).toEqual([
      "size",
      "get",
      "contains",
    ]);
    expect(labels(await memory.provideCompletionItems(...cursor(ini + "units[0].h|")))).toContain(
      "hp()",
    );
    expect(await memory.provideCompletionItems(...cursor(ini + "count.|"))).toEqual([]);
  });
  it("honors nearest implicit template, ordered parents and local overrides", async () => {
    await fs.mkdir(path.join(directory, "units"));
    for (const [file, data] of [
      ["mod-info.txt", "[mod]"],
      ["all-units.template", "[core]\n@memory rootOnly: bool"],
      ["units/all-units.template", "[core]\n@memory nearby: unit"],
      ["a.template", "[core]\n@memory common: unit\ndefineUnitMemory: unit replaced"],
      ["b.template", "[core]\ncopyFrom: ROOT:a.template\n@memory common: string"],
    ]) {
      await fs.writeFile(path.join(directory, file), data);
    }
    const ini =
      "[core]\ncopyFrom: ROOT:a.template, ROOT:b.template\ndefineUnitMemory: float own\n[action_x]\nautoTrigger: if memory.|";
    const items = await memory.provideCompletionItems(...cursor(ini, "units/tank.ini"));
    expect(labels(items).sort()).toEqual(["nearby", "common", "own"].sort());
    expect(items.find((item) => item.label === "common")?.detail).toBe("string");
  });
});

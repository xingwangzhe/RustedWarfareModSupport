import type { Position, TextDocument } from "vscode";
import { describe, expect, it, vi } from "vitest";
import { parseKvLine, parseKvLineWithOffsets } from "@/common/kvLine";
import {
  buildSectionIndex,
  findNearestSection,
  getDocumentSectionCache,
} from "@/common/sectionCache";
import { HoverDetectors } from "@/hoverProvider/detectors";
import { conservativeFormatIni } from "@/format/iniFormatter";
import { getSectionType, matchBaseSection } from "@/common/matchRules";

const asPosition = (line: number) => ({ line, character: 0 }) as Position;

function makeDocument(lines: string[]) {
  const lineAt = vi.fn((index: number) => ({ text: lines[index] }));
  const source = {
    get lineCount() {
      return lines.length;
    },
    version: 1,
    lineAt,
  };
  return { source, document: source as unknown as TextDocument };
}

describe("RW physical-line context", () => {
  it("retains engine values and offsets in directives, hex colors, tags and paths", () => {
    for (const [text, key, value] of [
      ["  @memory a: float   # trailing", "@memory a", "float   # trailing"],
      ["@global SLOTS: 4 # slots", "@global SLOTS", "4 # slots"],
      ["displayColor = #80ff0000", "displayColor", "#80ff0000"],
      ["text: tags #alpha;beta", "text", "tags #alpha;beta"],
      ["copyFrom: ROOT:units/base.template", "copyFrom", "ROOT:units/base.template"],
      ["@define d= 0", "@define d", "0"],
    ]) {
      const parsed = parseKvLineWithOffsets(text)!;
      expect(parsed.kv).toMatchObject({ key, value, comment: "" });
      expect(text.slice(parsed.valueStart, parsed.valueEnd)).toBe(value);
    }
    expect(parseKvLine("# no: key")).toBeNull();
    expect(parseKvLine("[spawnUnits:LIST]")).toBeNull();
  });

  it("indexes physical headers once, ignores literal bodies and invalidates on edit", () => {
    const lines = [
      '# """ ignored',
      "[core]",
      'copyFrom: """',
      "[text, not a header]",
      '"""',
      '"""',
      "[hiddenAction_old_logic]",
      "autoTriggerOnEvent: tookDamage",
      '"""',
      "[template_]",
      "@define d= 0",
      "[comment_notes]",
      "name: ignored",
      "[action_run]",
    ];
    const { document, source } = makeDocument(lines);
    expect([...buildSectionIndex(document)]).toEqual([
      [1, "core"],
      [9, "template_"],
      [11, "comment_notes"],
      [13, "action_run"],
    ]);
    expect([...getDocumentSectionCache(document).multilineValueStarts]).toEqual([
      [3, 2],
      [4, 2],
    ]);
    expect(findNearestSection(document, asPosition(6))).toBeNull();
    expect(findNearestSection(document, asPosition(12))).toBeNull();
    expect(findNearestSection(document, asPosition(13))).toBe("action_run");
    expect(source.lineAt).toHaveBeenCalledTimes(lines.length);
    lines[13] = "[hiddenAction_run]";
    source.version++;
    expect(findNearestSection(document, asPosition(13))).toBe("hiddenAction_run");
  });

  it("caches empty indexes and preserves an unclosed block through EOF", () => {
    const { document, source } = makeDocument(['"""', "[core]", "name: still comment"]);
    expect(buildSectionIndex(document).size).toBe(0);
    expect([...getDocumentSectionCache(document).literalLines]).toEqual([0, 1, 2]);
    expect(source.lineAt).toHaveBeenCalledTimes(3);
  });

  it("formats only assignment spacing and retains literal text, mixed EOLs and blank lines", () => {
    const input =
      '[core]\r\n\r\ncopyFrom: """\r\nbase.template,\n  ROOT:units/base.template\r\n"""\r\n\n[action_a]\nrequireConditional:if self.hp() > max(2,3)\ntext:  %{select(self.isMoving(), "A #1", "B;2")}  \n';
    const expected = input
      .replace("Conditional:if", "Conditional: if")
      .replace("text:  %", "text: %");
    expect(conservativeFormatIni(input)).toBe(expected);
    expect(conservativeFormatIni(expected)).toBe(expected);
  });

  it("preserves the reference dialect's section families", () => {
    expect(getSectionType("hiddenAction_run")).toBe("hiddenAction");
    expect(matchBaseSection("hiddenAction_run")).toBe("action");
    expect(getSectionType("global_resource_gold")).toBe("global_resource");
    expect(getSectionType("template_")).toBe("template");
    expect(matchBaseSection("canBuildAnything")).toBe("canBuildAnything");
  });

  it("only hovers actual headers, key spans and the pointed-to nested identifier", () => {
    expect(HoverDetectors.checkHoverOnSectionName("# [core]", 4)).toBeNull();
    expect(HoverDetectors.checkHoverOnSectionName("text: memory.items[2]", 19)).toBeNull();
    expect(HoverDetectors.checkHoverOnPropertyName("  text_zh = demo", 0)).toBeNull();
    expect(HoverDetectors.checkHoverOnPropertyName("  text_zh = demo", 3)?.originalName).toBe(
      "text",
    );
    const expr = "requireConditional= if self.hp() > max(self.energy(),2)";
    expect(HoverDetectors.checkHoverOnPropertyValue(expr, expr.indexOf("energy"))?.value).toBe(
      "self.energy",
    );
    const inherits = "@copyFromSection: template_一, template_二";
    expect(HoverDetectors.checkHoverOnPropertyValue(inherits, inherits.indexOf("二"))?.value).toBe(
      "template_二",
    );
  });
});

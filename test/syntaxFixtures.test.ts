import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { IGrammar } from "vscode-textmate";
import textmate from "vscode-textmate";
import oniguruma from "vscode-oniguruma";

const grammarPath = fileURLToPath(import.meta.resolve("../syntaxes/ini.tmLanguage.json"));
const grammarJSON = readFileSync(grammarPath, "utf8");
let grammar: IGrammar;

beforeAll(async () => {
  const wasm = new URL(import.meta.resolve("vscode-oniguruma/release/onig.wasm"));
  await oniguruma.loadWASM(readFileSync(wasm));
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (line) => new oniguruma.OnigString(line),
    }),
    loadGrammar: async (name) =>
      name === "source.ini" ? textmate.parseRawGrammar(grammarJSON, grammarPath) : null,
  });
  const loaded = await registry.loadGrammar("source.ini");
  if (!loaded) {
    throw new Error("Could not load Rusted Warfare grammar");
  }
  grammar = loaded;
});

// A TextMate stack must survive between physical lines, as it does in VS Code.
function tokenize(...lines: string[]) {
  let state = textmate.INITIAL;
  return lines.map((line) => {
    const result = grammar.tokenizeLine(line, state);
    state = result.ruleStack;
    return result.tokens.map((token) => ({
      text: line.slice(token.startIndex, token.endIndex),
      scopes: token.scopes,
    }));
  });
}

type Tokens = ReturnType<typeof tokenize>[number];

function hasToken(tokens: Tokens, text: string, ...scopes: string[]) {
  expect(tokens).toContainEqual({ text, scopes: expect.arrayContaining(scopes) });
}

function lacksScope(tokens: Tokens, scope: string) {
  expect(tokens.flatMap((token) => token.scopes)).not.toContain(scope);
}

describe("shipped Rusted Warfare TextMate grammar", () => {
  it("matches the generator output", async () => {
    const { default: Generator } = await import(
      import.meta.resolve("../scripts/generateSyntax.js")
    );
    expect(JSON.parse(grammarJSON)).toEqual(new Generator().generateCompleteSyntax());
  });

  it("scopes the section family and name without swallowing indentation or brackets", () => {
    const [action, leg, music, malformed] = tokenize(
      "  [hiddenAction_测试]",
      "[leg_1]",
      "[music]",
      "[core] stray",
    );
    hasToken(action, "hiddenAction", "keyword.control.section.hiddenAction.ini");
    hasToken(action, "测试", "variable.parameter.section.hiddenAction.ini");
    hasToken(action, "[", "punctuation.definition.section.begin.ini");
    expect(action[0]).toEqual({ text: "  ", scopes: ["source.ini"] });
    hasToken(leg, "_", "punctuation.separator.section.ini");
    hasToken(leg, "1", "variable.parameter.section.leg.ini");
    hasToken(music, "music", "keyword.control.section.standard.ini");
    lacksScope(malformed, "entity.name.section.core.ini");
  });

  it("leaves custom headers and reference-table labels generic", () => {
    const names = [
      "spawnUnits:tank",
      "spawnProjectiles:list",
      "Prices/Resources",
      "logicBoolean_if",
      "leg_left",
      "mod-info",
    ];
    for (const name of names) {
      hasToken(tokenize(`[${name}]`)[0], name, "variable.other.section.generic.ini");
    }
    const [template, core] = tokenize("[template_]", "[ core ]");
    hasToken(template, "template", "keyword.control.section.template.ini");
    hasToken(core, "core", "keyword.control.section.core.ini");
  });

  it("recognizes both separators, decimals, signed time, and whole hex colors", () => {
    const [color, time, zero, float] = tokenize(
      "  color = #80FF0000",
      "delay: -0.25s",
      "mass: 0",
      "speed: .25",
    );
    hasToken(color, "color", "variable.other.key.ini");
    hasToken(color, "=", "punctuation.separator.keyvalue.ini");
    hasToken(color, "#80FF0000", "constant.other.color.hex.ini");
    hasToken(time, "-0.25s", "constant.numeric.time.ini");
    hasToken(zero, "0", "constant.numeric.ini");
    hasToken(float, ".25", "constant.numeric.ini");
  });

  it("tokenizes global, local, copy and memory directives", () => {
    const [global, define, copy, memory, list] = tokenize(
      "@global SLOTS = 4",
      "@define n: 6",
      "@copyFromSection: template_base",
      "@memory buf: text[]",
      "defineUnitMemory: float[] arr, unit target",
    );
    hasToken(global, "@global", "keyword.control.template.ini");
    hasToken(global, "SLOTS", "variable.other.definition.ini");
    hasToken(global, "4", "constant.numeric.ini");
    hasToken(define, "n", "variable.other.definition.ini");
    hasToken(copy, "template_base", "variable.parameter.template.ini");
    hasToken(memory, "@memory", "keyword.control.template.ini");
    hasToken(memory, "buf", "variable.other.memory.name.ini");
    hasToken(memory, "text", "storage.type.memory.type.ini");
    hasToken(memory, "[]", "storage.modifier.memory.array.ini");
    hasToken(list, "arr", "variable.other.memory.name.ini");
    hasToken(list, "target", "variable.other.memory.name.ini");
  });

  it("distinguishes inherited section references, skip booleans and the entire IGNORE value", () => {
    const [copy, skip, ignore, lower, prose] = tokenize(
      "@copyFromSection: template_, projectile_1",
      "@copyFrom_skipThisSection: true",
      "spawnUnits: IGNORE",
      "spawnUnits: ignore",
      "description: To IGNORE a unit",
    );
    hasToken(copy, "template_", "variable.parameter.template.ini");
    hasToken(copy, "projectile_1", "variable.parameter.template.ini");
    hasToken(skip, "true", "constant.language.boolean.ini");
    hasToken(ignore, "IGNORE", "constant.language.ignore.ini");
    lacksScope(lower, "constant.language.ignore.ini");
    lacksScope(prose, "constant.language.ignore.ini");
  });

  it("separates compile-time math and names from LogicBoolean calls", () => {
    const [math, staticRef, runtime] = tokenize(
      "areaRadius: ${int(sqrt((size / 2) ^ 2))}",
      "text: ${memory.kills}",
      "showMessageToPlayer: %{squareRoot(memory.kills)}",
    );
    hasToken(math, "sqrt", "support.function.math.logic.ini");
    hasToken(math, "^", "keyword.operator.arithmetic.logic.ini");
    hasToken(staticRef, "memory.kills", "variable.other.template.ini");
    lacksScope(staticRef, "variable.language.logic.ini");
    hasToken(runtime, "memory.kills", "variable.language.logic.ini");
    hasToken(runtime, "squareRoot", "support.function.logic.ini");
  });

  it("distinguishes nested load-time and runtime expressions in localized prose", () => {
    const [text] = tokenize(
      'text_zh: 基地 %{select(memory.arr[${section.i}], "}", "否")} true and LAND',
    );
    hasToken(text, "%{", "meta.interpolation.runtime.ini");
    hasToken(text, "select", "support.function.logic.ini");
    hasToken(text, "memory.arr", "variable.language.logic.ini");
    hasToken(text, "section.i", "variable.other.placeholder.ini", "meta.interpolation.runtime.ini");
    hasToken(text, "}", "string.quoted.double.ini", "meta.interpolation.runtime.ini");
    expect(text.at(-1)).toEqual({
      text: " true and LAND",
      scopes: ["source.ini", "meta.key-value.ini"],
    });
  });

  it("ends unfinished quotes and interpolation at a single-line value boundary", () => {
    const [, next, , last] = tokenize(
      'setUnitMemory: x = "unfinished',
      "mass: 1",
      "text: %{memory.i",
      "[core]",
    );
    hasToken(next, "mass", "variable.other.key.ini");
    lacksScope(next, "string.quoted.double.ini");
    hasToken(last, "core", "keyword.control.section.core.ini");
    lacksScope(last, "meta.interpolation.runtime.ini");
  });

  it("continues split interpolation inside triple quotes and recovers at the block delimiter", () => {
    const [, , middle, last, , , , recovered] = tokenize(
      'text: """',
      "%{select(",
      "memory.hp, ${section.hp},",
      '"ok")} end',
      '"""',
      'text: """%{select("unfinished',
      '"""',
      "[core]",
    );
    hasToken(middle, "memory.hp", "meta.interpolation.runtime.ini", "variable.language.logic.ini");
    hasToken(
      middle,
      "section.hp",
      "meta.interpolation.runtime.ini",
      "variable.other.placeholder.ini",
    );
    hasToken(last, "ok", "string.quoted.double.ini");
    hasToken(recovered, "core", "keyword.control.section.core.ini");
    lacksScope(recovered, "string.quoted.triple.ini");
  });

  it("limits built-in resource names to resource lists", () => {
    const [price, text] = tokenize("price: credits=100, energy=20", "description: credits=100");
    hasToken(price, "credits", "constant.language.enum.Prices_Resources.ini");
    hasToken(price, "energy", "constant.language.enum.Prices_Resources.ini");
    lacksScope(text, "constant.language.enum.Prices_Resources.ini");
  });

  it("preserves references, operators and strings in multiline memory assignments", () => {
    const [open, assignment, expression, close, next] = tokenize(
      'setUnitMemory: """',
      "arr[memory.i]= memory.i,",
      "i= self.readUnitMemory('index', type='float') + 1",
      '"""',
      "[action_next]",
    );
    hasToken(open, '"""', "string.quoted.triple.ini");
    hasToken(assignment, "memory.i", "string.quoted.triple.ini", "variable.language.logic.ini");
    hasToken(expression, "readUnitMemory", "support.function.logic.ini");
    hasToken(expression, "index", "string.quoted.single.ini");
    hasToken(expression, "+", "keyword.operator.arithmetic.logic.ini");
    hasToken(close, '"""', "string.quoted.triple.ini");
    hasToken(next, "next", "variable.parameter.section.action.ini");
    lacksScope(next, "string.quoted.triple.ini");
  });

  it("limits comments to standalone lines, standalone blocks and comment sections", () => {
    const [hash, inline, , inside, , , fake, header] = tokenize(
      "  # [core]",
      "alsoTriggerAction: done # text",
      '"""',
      "x: %{memory.i}",
      '"""',
      "[comment_notes]",
      "[core] extra",
      "[core]",
    );
    hasToken(hash, "# [core]", "comment.line.number-sign.ini");
    lacksScope(inline, "comment.line.number-sign.ini");
    hasToken(inside, "x: %{memory.i}", "comment.block.ini");
    hasToken(fake, "[core] extra", "comment.block.content.ini");
    hasToken(header, "core", "keyword.control.section.core.ini");
  });

  it("keeps enum values, spawn parameters and paths in their own scopes", () => {
    const [enumeration, prose, spawn, paths, event] = tokenize(
      "movementType: LAND",
      "text: LAND",
      "spawnUnits: tank*3(neutralTeam=true)",
      "copyFrom: ROOT:units/base.template, ../common.ini",
      "autoTriggerOnEvent: newMessage(withTag='ping')",
    );
    hasToken(enumeration, "LAND", "constant.language.enum.movementType.ini");
    lacksScope(prose, "constant.language.enum.movementType.ini");
    hasToken(spawn, "neutralTeam", "variable.parameter.spawn.ini");
    hasToken(spawn, "true", "constant.language.boolean.ini");
    hasToken(paths, "ROOT:units/base.template", "string.other.filepath.ini");
    hasToken(paths, "../common.ini", "string.other.filepath.ini");
    hasToken(event, "newMessage", "constant.language.enum.autoTriggerOnEvent.ini");
  });

  it("ignores header-looking content inside a triple-quoted comment-section value", () => {
    const [, , , fake, , real] = tokenize(
      "[comment_notes]",
      '# """',
      'notes: """',
      "[core]",
      '"""',
      "[graphics]",
    );
    hasToken(fake, "[core]", "comment.block.content.ini");
    lacksScope(fake, "keyword.control.section.core.ini");
    hasToken(real, "graphics", "keyword.control.section.standard.ini");
  });
});

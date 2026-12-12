// Usage: bun run scripts/checkMcp.ts /path/to/rw-modding-mcp
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { IGrammar } from "vscode-textmate";
import textmate from "vscode-textmate";
import oniguruma from "vscode-oniguruma";
import { conservativeFormatIni } from "../src/format/iniFormatter.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const enumKeys = { displaytype: "displayType", movementtype: "movementType", layer: "layer" };

interface McpReference {
  events: string[];
  functions: string[];
  enums: Record<string, string[]>;
}

interface LintReport {
  files: number;
  errors: number;
  warnings: number;
  issues: unknown[];
}

interface ParsedUnit {
  sections: string[];
  entries: [key: string, value: string, section: string][];
  directive_counts: Record<string, number>;
  directives: string[][];
}

function pythonJson<T>(checkout: string, args: string[]): T {
  const result = spawnSync("python3", ["-I", "-B", ...args], { cwd: checkout, encoding: "utf8" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Original MCP exited ${result.status ?? result.signal}: ${result.stderr}\n${result.stdout}`,
    );
  }
  return JSON.parse(result.stdout) as T;
}

// The original CLI renders --ref as human-readable text even with --json.
const readReference = `
import json, sys
sys.path.insert(0, sys.argv[1])
import rw_lint
print(json.dumps(rw_lint.ref_payload()))
`;

const readSemantics = `
import json, re, sys
sys.path.insert(0, sys.argv[1])
import rw_lint
def snapshot(path):
    sections, entries, lines, _, counts, _ = rw_lint.parse_file(path, use_cache=False)
    # parse_file records directive counts, not their assigned values.
    directives = [re.split(r"\\s*([:=])\\s*", line.strip(), maxsplit=1)
                  for _, line in rw_lint.iter_config_lines(lines)
                  if line.strip().startswith(rw_lint.DIRECTIVE)]
    return {"sections": [name for _, name in sections],
            "entries": [row[1:] for row in entries],
            "directive_counts": counts, "directives": directives}
print(json.dumps([snapshot(path) for path in sys.argv[2:]]))
`;

async function loadGrammar() {
  const wasm = new URL(import.meta.resolve("vscode-oniguruma/release/onig.wasm"));
  await oniguruma.loadWASM(await readFile(wasm));
  const path = join(root, "syntaxes/ini.tmLanguage.json");
  const raw = textmate.parseRawGrammar(await readFile(path, "utf8"), path);
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (line) => new oniguruma.OnigString(line),
    }),
    loadGrammar: async (name) => (name === raw.scopeName ? raw : null),
  });
  const grammar = await registry.loadGrammar("source.ini");
  assert.ok(grammar, "Could not load the shipped grammar");
  return grammar;
}

async function catalog(key: string): Promise<string[]> {
  const { data }: { data: { name: string }[] } = JSON.parse(
    await readFile(join(root, "data/value", key + ".json"), "utf8"),
  );
  return data.map((entry) => entry.name);
}

function functionName(label: string): string | undefined {
  // Accept memory.NAME shorthand and self-qualified calls such as self.playerName().
  if (label === "memory.NAME") {
    return "memory";
  }
  const match = /^(?:self\.)?([A-Za-z_]\w*)(?:\([^()]*\))?$/.exec(label);
  return match?.[1].toLowerCase();
}

function checkRecognition(
  grammar: IGrammar,
  key: string,
  names: string[],
  catalogNames: Set<string>,
  scopePrefix: string,
  problems: string[],
  isFunction = false,
) {
  for (const name of names) {
    if (!catalogNames.has(isFunction ? name.toLowerCase() : name)) {
      problems.push(`${key} catalog missing ${name}`);
    }
    const prefix = key + ": ";
    const line = prefix + name + (isFunction ? "()" : "");
    const { tokens } = grammar.tokenizeLine(line, textmate.INITIAL);
    if (
      !tokens.some(
        (t) =>
          t.startIndex === prefix.length &&
          t.endIndex === prefix.length + name.length &&
          t.scopes.some((s) => s.startsWith(scopePrefix)),
      )
    ) {
      problems.push(`${key} tokenizer did not recognize ${name}`);
    }
  }
}

async function checkReference(checkout: string) {
  const ref = pythonJson<McpReference>(checkout, ["-c", readReference, join(checkout, "tools")]);
  const grammar = await loadGrammar();
  const problems: string[] = [];
  assert.ok(
    new Set(ref.events).size >= 18 && new Set(ref.functions).size >= 27,
    "Incomplete MCP reference",
  );
  const events = (await catalog("autoTriggerOnEvent")).map((label) =>
    label.replace(/\([^()]*\)$/, ""),
  );
  checkRecognition(
    grammar,
    "autoTriggerOnEvent",
    ref.events,
    new Set(events),
    "constant.language.enum.",
    problems,
  );
  const funcs = (await catalog("logicboolean"))
    .map(functionName)
    .filter((name) => name !== undefined);
  checkRecognition(
    grammar,
    "autoTrigger",
    ref.functions,
    new Set(funcs),
    "support.function.",
    problems,
    true,
  );
  const counts = [];
  for (const [refKey, key] of Object.entries(enumKeys)) {
    const values = ref.enums[refKey];
    assert.ok(Array.isArray(values) && values.length > 0, `Missing upstream enum ${refKey}`);
    checkRecognition(
      grammar,
      key,
      values,
      new Set(await catalog(key)),
      "constant.language.enum.",
      problems,
    );
    counts.push(key + "=" + values.length);
  }
  assert.equal(problems.length, 0, problems.join("\n"));
  console.log(
    `MCP catalogs and TextMate: events=${ref.events.length} functions=${ref.functions.length} ${counts.join(" ")}`,
  );
}

async function checkFormat(checkout: string) {
  const source = await readFile(join(root, "test/fixtures/mcp-format.ini.fixture"), "utf8");
  const formatted = conservativeFormatIni(source);
  assert.notEqual(formatted, source, "Fixture must exercise a formatting edit");
  assert.equal(conservativeFormatIni(formatted), formatted, "Formatter must be idempotent");
  const temp = await mkdtemp(join(tmpdir(), "rw-mcp-format-"));
  try {
    const input = join(temp, "original.ini");
    const output = join(temp, "formatted.ini");
    await writeFile(input, source);
    await writeFile(output, formatted);
    for (const file of [input, output]) {
      const lint = pythonJson<LintReport>(checkout, [
        "tools/rw_lint.py",
        "--json",
        "--no-cache",
        file,
      ]);
      assert.equal(lint.files, 1, `Original lint did not scan ${file}`);
      assert.deepEqual([lint.errors, lint.warnings], [0, 0], JSON.stringify(lint.issues));
    }
    const [before, after] = pythonJson<[ParsedUnit, ParsedUnit]>(checkout, [
      "-c",
      readSemantics,
      join(checkout, "tools"),
      input,
      output,
    ]);
    assert.deepEqual(after, before, "Original MCP parser observed a change after formatting");
    console.log(
      `Formatter: idempotent; original lint clean before/after; ${after.sections.length} sections, ${after.entries.length} values, ${after.directives.length} directives preserved`,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: bun run scripts/checkMcp.ts /path/to/rw-modding-mcp");
    return;
  }
  assert.equal(args.length, 1, "Pass the path to an rw-modding-mcp checkout");
  const checkout = resolve(args[0]);
  assert.ok(
    (await stat(join(checkout, "tools/rw_lint.py"), { throwIfNoEntry: false }))?.isFile(),
    `Missing tools/rw_lint.py in ${checkout}`,
  );
  await checkReference(checkout);
  await checkFormat(checkout);
}

await main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

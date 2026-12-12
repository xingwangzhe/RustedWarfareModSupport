import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as vscode from "vscode";
import { IniLineScanner, parseKvLine } from "@/common/kvLine";
import { findNearestModRoot } from "@/common/imagePathResolver";

const scalarTypes = ["boolean", "bool", "float", "number", "unit", "string", "text"];
const supportedTypes = [...scalarTypes, "boolean[]", "bool[]", "number[]", "float[]", "unit[]"];
const identifier = /^[\p{L}_][\p{L}\p{M}\p{N}_]*$/u;

interface Entry {
  value: string;
  file: string;
  line: number;
}
type Fields = Map<string, Entry>;
type Sections = Map<string, Fields>;

function parseSymbols(text: string, file: string): Sections {
  const sections: Sections = new Map();
  const scanner = new IniLineScanner();
  let fields: Fields | undefined;
  let block: { key: string; line: number; chunks: string[] } | undefined;
  for (const [line, raw] of text.split(/\r?\n/).entries()) {
    const state = scanner.scan(raw, line);
    if (state.section !== null) {
      fields = sections.get(state.section) ?? new Map<string, Entry>();
      sections.set(state.section, fields);
      continue;
    }
    if (!fields) {
      continue;
    }
    if (block) {
      block.chunks.push(raw.replaceAll('"""', ""));
      if ((raw.split('"""').length - 1) % 2) {
        fields.set(block.key, { value: block.chunks.join(""), line: block.line, file });
        block = undefined;
      }
      continue;
    }
    if (
      state.literal ||
      !/^\s*(?:@memory\s|(?:copyFrom|@copyFromSection|@copyFrom_skipThisSection|defineUnitMemory)\s*[:=])/.test(
        raw,
      )
    ) {
      continue;
    }
    const kv = parseKvLine(raw);
    if (!kv) {
      continue;
    }
    const key = kv.key.trim();
    if (/^@memory\s/.test(key)) {
      // Inline text after a directive is part of its type (MCP E15).
      const name = key.slice(7).trim();
      const type = kv.value.trim().toLowerCase();
      if (identifier.test(name) && supportedTypes.includes(type)) {
        fields.set("@memory " + name.toLowerCase(), { value: name + ":" + type, line, file });
      }
    } else {
      const rawValue = raw.slice(raw.search(/[:=]/) + 1);
      const value = rawValue.replaceAll('"""', "");
      if ((rawValue.split('"""').length - 1) % 2) {
        block = { key, line, chunks: [value] };
      } else {
        fields.set(key, { value: value.trim(), line, file });
      }
    }
  }
  return sections;
}

/** Edits to ordinary unit values do not change the inheritance graph or declaration locations. */
function sameDeclarations(previous: Sections, next: Sections): boolean {
  if (previous.size !== next.size) {
    return false;
  }
  for (const [name, fields] of previous) {
    const other = next.get(name);
    if (other?.size !== fields.size) {
      return false;
    }
    for (const [key, entry] of fields) {
      const candidate = other.get(key);
      if (candidate?.line !== entry.line || candidate.value !== entry.value) {
        return false;
      }
    }
  }
  return true;
}

const sources = (fields?: Fields, key = "copyFrom") =>
  fields
    ?.get(key)
    ?.value.split(",")
    .map((name) => name.trim())
    .filter(Boolean) ?? [];

function mergeSections(target: Sections, source: Sections) {
  for (const [name, fields] of source) {
    const previous = target.get(name);
    const skipPrevious = fields.get("@copyFrom_skipThisSection")?.value.toLowerCase() === "true";
    if (!previous || skipPrevious) {
      target.set(name, fields);
    } else {
      const merged = new Map(previous);
      for (const [key, entry] of fields) {
        merged.set(key, entry);
      }
      target.set(name, merged);
    }
  }
}

interface UnitSymbols {
  sections: Sections;
  variables: Map<string, { name: string; type: string; file: string; line: number }>;
}

interface SourceFile {
  canonical: string;
  sections: Sections;
}

interface CachedUnit {
  local: Sections;
  modRoot: string | null;
  boundary: string;
  dependencies: Map<string, SourceFile | undefined>;
  symbols: UnitSymbols;
}

class MemoryManager {
  private units = new WeakMap<vscode.TextDocument, CachedUnit>();
  private pending = new WeakMap<
    vscode.TextDocument,
    { version: number; result: Promise<UnitSymbols> }
  >();
  private open = new WeakMap<vscode.TextDocument, { version: number; sections: Sections }>();
  private files = new Map<string, { stamp: string; sections: Sections }>();

  getSupportedTypes() {
    return supportedTypes;
  }

  private documentSections(document: vscode.TextDocument): Sections {
    const cached = this.open.get(document);
    if (cached?.version === document.version) {
      return cached.sections;
    }
    const parsed = parseSymbols(document.getText(), document.fileName);
    const sections = cached && sameDeclarations(cached.sections, parsed) ? cached.sections : parsed;
    this.open.set(document, { version: document.version, sections });
    return sections;
  }

  private async read(
    file: string,
    boundary: string,
    openFiles: ReadonlyMap<string, vscode.TextDocument>,
  ): Promise<SourceFile | undefined> {
    // Follow aliases for cycle detection and reject references outside the current mod.
    const canonical = await fs.realpath(file).catch(() => file);
    const relative = path.relative(boundary, canonical);
    if (relative.startsWith(".." + path.sep) || relative === ".." || path.isAbsolute(relative)) {
      return;
    }
    const open = openFiles.get(file) ?? openFiles.get(canonical);
    if (open) {
      return { canonical, sections: this.documentSections(open) };
    }
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) {
        return;
      }
      const stamp = [stat.ino, stat.ctimeMs, stat.mtimeMs, stat.size].join(":");
      const cached = this.files.get(canonical);
      if (cached?.stamp === stamp) {
        return { canonical, sections: cached.sections };
      }
      const sections = parseSymbols(await fs.readFile(canonical, "utf8"), canonical);
      if (this.files.size >= 128) {
        this.files.delete(this.files.keys().next().value!);
      }
      this.files.set(canonical, { stamp, sections });
      return { canonical, sections };
    } catch {
      return;
    }
  }

  getUnitSymbols(document: vscode.TextDocument): Promise<UnitSymbols> {
    const running = this.pending.get(document);
    if (running?.version === document.version) {
      return running.result;
    }
    const version = document.version;
    const result = this.resolve(document, version).finally(() => {
      if (this.pending.get(document)?.result === result) {
        this.pending.delete(document);
      }
    });
    this.pending.set(document, { version, result });
    return result;
  }

  private async resolve(document: vscode.TextDocument, version: number): Promise<UnitSymbols> {
    const local = this.documentSections(document);
    const directory = path.dirname(document.fileName);
    const isFile = document.uri.scheme === "file";
    const modRoot = isFile ? findNearestModRoot(directory) : null;
    const boundary =
      modRoot ??
      (isFile ? vscode.workspace.getWorkspaceFolder?.(document.uri)?.uri.fsPath : undefined) ??
      directory;
    const realBoundary = isFile ? await fs.realpath(boundary).catch(() => boundary) : boundary;
    const openFiles = new Map<string, vscode.TextDocument>();
    for (const open of vscode.workspace.textDocuments) {
      if (open.uri.scheme === "file") {
        openFiles.set(open.fileName, open);
      }
    }
    const dependencies = new Map<string, SourceFile | undefined>();
    const read = async (file: string) => {
      if (!dependencies.has(file)) {
        dependencies.set(file, await this.read(file, realBoundary, openFiles));
      }
      return dependencies.get(file);
    };
    const cached = this.units.get(document);
    if (cached?.local === local && cached.modRoot === modRoot && cached.boundary === boundary) {
      // Track missing nearer all-units.template as well: creating one changes the winning layer.
      const unchanged = await Promise.all(
        Array.from(cached.dependencies, async ([file, previous]) => {
          const current = await read(file);
          return (
            current?.canonical === previous?.canonical && current?.sections === previous?.sections
          );
        }),
      );
      if (unchanged.every(Boolean)) {
        return cached.symbols;
      }
      dependencies.clear();
    }
    const resolved = new Map<string, Sections>();
    const active = new Set<string>([
      isFile
        ? await fs.realpath(document.fileName).catch(() => document.fileName)
        : document.fileName,
    ]);

    const inherit = async (file: string, data: Sections): Promise<Sections> => {
      const merged: Sections = new Map();
      for (const source of sources(data.get("core"))) {
        if (!isFile || /^(?!ROOT:)[a-z]+:|^[/\\]/i.test(source)) {
          continue;
        }
        const rooted = /^ROOT:/i.test(source);
        if (rooted && !modRoot) {
          continue;
        }
        const filename = rooted ? source.slice(5).replace(/^[/\\]+/, "") : source;
        const requested = path.resolve(
          rooted ? boundary : path.dirname(file),
          filename.replaceAll("\\", "/"),
        );
        const parsed = await read(requested);
        if (!parsed || active.has(parsed.canonical)) {
          continue;
        }
        const next = parsed.canonical;
        let parent = resolved.get(next);
        if (!parent) {
          active.add(next);
          parent = await inherit(next, parsed.sections);
          active.delete(next);
          resolved.set(next, parent);
        }
        mergeSections(merged, parent);
      }
      mergeSections(merged, data);
      return merged;
    };

    const sections: Sections = new Map();
    if (isFile && path.basename(document.fileName) !== "all-units.template") {
      let current = directory;
      while (true) {
        const candidate = path.join(current, "all-units.template");
        const parsed = await read(candidate);
        if (parsed) {
          active.add(parsed.canonical);
          mergeSections(sections, await inherit(parsed.canonical, parsed.sections));
          active.delete(parsed.canonical);
          break;
        }
        if (current === boundary || current === path.dirname(current)) {
          break;
        }
        current = path.dirname(current);
      }
    }
    mergeSections(sections, await inherit(document.fileName, local));
    const core = new Map<string, Entry>();
    // Visit highest-precedence sources first: own keys, then the rightmost parent and its ancestors.
    // On a diamond the first visit already has the greatest priority. Back-edges contribute no keys.
    const visited = new Set<string>();
    const stack = ["core"];
    while (stack.length) {
      const name = stack.pop()!;
      if (visited.has(name)) {
        continue;
      }
      visited.add(name);
      const fields = sections.get(name);
      if (!fields) {
        continue;
      }
      for (const [key, entry] of fields) {
        if (!core.has(key)) {
          core.set(key, entry);
        }
      }
      for (const source of sources(fields, "@copyFromSection")) {
        stack.push(source);
      }
    }
    const variables: UnitSymbols["variables"] = new Map();
    const add = (name: string, type: string, entry: Entry) => {
      if (identifier.test(name) && supportedTypes.includes(type)) {
        variables.set(name.toLowerCase(), { name, type, file: entry.file, line: entry.line });
      }
    };
    const group = core.get("defineUnitMemory");
    if (group) {
      for (const declaration of group.value.split(",")) {
        const match = /^(\w+(?:\[\])?)\s+(\S+?)(\[\])?$/.exec(declaration.trim());
        if (match) {
          add(match[2], match[1].toLowerCase() + (match[3] ?? ""), group);
        }
      }
    }
    for (const [key, entry] of core) {
      if (!key.startsWith("@memory ")) {
        continue;
      }
      const [name, type] = entry.value.split(":");
      add(name, type, entry);
    }
    const symbols = { sections, variables };
    if (document.version === version) {
      this.units.set(document, { local, modRoot, boundary, dependencies, symbols });
    }
    return symbols;
  }
  dispose() {
    this.files.clear();
    this.units = new WeakMap();
    this.pending = new WeakMap();
    this.open = new WeakMap();
  }
}

export const memoryManager = new MemoryManager();

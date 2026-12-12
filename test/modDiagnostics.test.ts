import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { registerModDiagnostics } from "@/common/modDiagnostics";

function event<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    on(listener: (value: T) => void) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    emit(value: T) {
      for (const listener of listeners) {
        listener(value);
      }
    },
  };
}

function documentAt(fileName: string, text: string) {
  const lines = text.split("\n");
  return {
    fileName,
    uri: { scheme: "file", toString: () => fileName },
    languageId: "ini",
    isClosed: false,
    lineCount: lines.length,
    lineAt: vi.fn((index: number) => ({ text: lines[index] })),
  };
}
type Document = ReturnType<typeof documentAt>;
const open = event<Document>(),
  close = event<Document>();
const change = event<{ document: Document; contentChanges: unknown[] }>();
const config = event<{ affectsConfiguration: (name: string) => boolean }>();
const collection = { set: vi.fn(), delete: vi.fn(), dispose: vi.fn() };
const workspace = {
  textDocuments: [] as Document[],
  getConfiguration: () => ({ get: () => [".unit"] }),
  onDidOpenTextDocument: open.on,
  onDidCloseTextDocument: close.on,
  onDidChangeTextDocument: change.on,
  onDidChangeConfiguration: config.on,
};
vi.mock("vscode", () => ({
  get workspace() {
    return workspace;
  },
  languages: { createDiagnosticCollection: () => collection },
  DiagnosticSeverity: { Error: 0 },
  Disposable: class {
    constructor(public dispose: () => void) {}
  },
  Diagnostic: class {
    constructor(
      public range: unknown,
      public message: string,
      public severity: number,
    ) {}
  },
  Range: class {
    constructor(
      public line: number,
      public start: number,
      public endLine: number,
      public end: number,
    ) {}
  },
}));
vi.mock("@/common/extensionPaths", () => ({
  getExtensionPath: () => fileURLToPath(new URL("..", import.meta.url)),
}));

describe("RW mod diagnostics", () => {
  let dir: string;
  let subscription: vscode.Disposable;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    workspace.textDocuments = [];
    dir = mkdtempSync(path.join(tmpdir(), "rw-diagnostics-"));
    mkdirSync(path.join(dir, "mod", "units"), { recursive: true });
    writeFileSync(path.join(dir, "mod", "mod-info.txt"), "[mod]");
  });
  afterEach(() => {
    subscription?.dispose();
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  function diagnose(text: string, name = "example.template") {
    workspace.textDocuments = [documentAt(path.join(dir, name), text)];
    subscription = registerModDiagnostics();
    vi.runAllTimers();
    return collection.set.mock.lastCall?.[1] as {
      code: string;
      range: { line: number; start: number; end: number };
    }[];
  }

  it("locates bad separators, static enums and the opening delimiter", () => {
    const result = diagnose(
      [
        "[movement]",
        "  movementType ：LAND",
        "movementType: space",
        "[hiddenAction_sell]",
        "displayType=unknown",
        "[decal_x]",
        "layer: higher",
        'text: """',
        "layer: hidden",
      ].join("\n"),
    );
    expect(result.map((d) => [d.code, d.range.line, d.range.start, d.range.end])).toEqual([
      ["E02", 1, 15, 16],
      ["E08", 2, 14, 19],
      ["E08", 4, 12, 19],
      ["E08", 6, 7, 13],
      ["E03", 7, 6, 9],
    ]);
  });

  it("checks logical enum values, skipping macros, unrelated sections and comments", () => {
    const result = diagnose(
      [
        "[movement]",
        "movementType: LaNd",
        'movementType: """OVER_',
        'CLIFF_WATER"""',
        "movementType: ${mode}",
        "movementType: IGNORE",
        "layer: unknown",
        "[action_show]",
        "displayType: if memory.flag",
        "displayType: %{memory.mode}",
        "text: 提示：返回",
        '# fake: """',
        '"""',
        "field：noise",
        '"""',
        "[comment_notes]",
        'note: """',
        "key：bad",
        "[decal_sprite]",
        'description: """',
        "ignored：text",
        '"""',
        "layer: ONTOP",
        'layer: """in',
        'valid"""',
      ].join("\n"),
    );
    expect(result.map((d) => [d.code, d.range.line])).toEqual([["E08", 23]]);
  });

  it("limits scans by URI, file type and nearest mod manifest", () => {
    const names = [
      "general.ini",
      "outside.unit",
      "mod/units/other.cfg",
      "mod/units/test.ini",
      "mod/units/test.unit",
      "base.template",
      "mod/mod-info.txt",
      "remote.template",
    ];
    workspace.textDocuments = names.map((name) =>
      documentAt(path.join(dir, name), "[movement]\nmovementType: invalid"),
    );
    workspace.textDocuments[7].uri.scheme = "untitled";
    subscription = registerModDiagnostics();
    vi.runAllTimers();
    expect(workspace.textDocuments.map((doc) => doc.lineAt.mock.calls.length)).toEqual([
      0, 0, 0, 2, 2, 2, 2, 0,
    ]);
    expect(collection.set.mock.lastCall?.[1]).toEqual([]); // Manifest cannot contain unit movement keys.
  });

  it("debounces edits and cancels pending diagnostics on close and disposal", () => {
    subscription = registerModDiagnostics();
    const doc = documentAt(path.join(dir, "example.template"), '"""');
    open.emit(doc);
    change.emit({ document: doc, contentChanges: [{}] });
    vi.runAllTimers();
    expect(collection.set).toHaveBeenCalledTimes(1);
    expect(collection.set.mock.lastCall?.[1][0].code).toBe("E03");
    change.emit({ document: doc, contentChanges: [{}] });
    close.emit(doc);
    vi.runAllTimers();
    expect(collection.set).toHaveBeenCalledTimes(1);
    expect(collection.delete).toHaveBeenCalledWith(doc.uri);
    open.emit(doc);
    subscription.dispose();
    vi.runAllTimers();
    expect(collection.set).toHaveBeenCalledTimes(1);
    expect(collection.dispose).toHaveBeenCalled();
  });
});

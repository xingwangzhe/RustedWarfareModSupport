import * as path from "node:path";
import * as vscode from "vscode";
import { loadJsonCached } from "@/common/dataCache";
import { getExtensionPath } from "@/common/extensionPaths";
import { findNearestModRoot } from "@/common/imagePathResolver";
import { parseKvLineWithOffsets, parseSectionHeader } from "@/common/kvLine";
import type { ValueDataFile } from "@/common/types";

const enumTables = ["displayType", "movementType", "layer"] as const;
type EnumName = (typeof enumTables)[number];
type Enums = Map<EnumName, string[]>;

function loadEnums(): Enums {
  const result: Enums = new Map();
  const root = getExtensionPath();
  if (root) {
    for (const key of enumTables) {
      const table = loadJsonCached<ValueDataFile>(path.join(root, "data", "value", key + ".json"));
      result.set(
        key,
        table.data.map((item) => item.name),
      );
    }
  }
  return result;
}

function enumInSection(section: string, key: string): EnumName | undefined {
  switch (key.toLowerCase()) {
    case "movementtype":
      return section === "movement" ? "movementType" : undefined;
    case "displaytype":
      return /^(?:hiddenAction|action)_.+/.test(section) ? "displayType" : undefined;
    case "layer":
      return /^decal_.+/.test(section) ? "layer" : undefined;
    default:
      return undefined;
  }
}

function isModDocument(document: vscode.TextDocument): boolean {
  if (document.uri.scheme !== "file" || document.languageId !== "ini") {
    return false;
  }
  const file = document.fileName.toLowerCase();
  if (path.basename(file) === "mod-info.txt" || file.endsWith(".template")) {
    return true;
  }
  if (!file.endsWith(".ini")) {
    const extensions = vscode.workspace
      .getConfiguration("rustedwarfaremodsupport", document.uri)
      .get<string[]>("customFileExtensions", []);
    if (!extensions.some((ext) => ext.startsWith(".") && file.endsWith(ext.toLowerCase()))) {
      return false;
    }
  }
  return findNearestModRoot(path.dirname(document.fileName)) !== null;
}

function scan(document: vscode.TextDocument, enums: Enums): vscode.Diagnostic[] {
  const diagnostics: vscode.Diagnostic[] = [];
  let section = "";
  const manifest = path.basename(document.fileName).toLowerCase() === "mod-info.txt";
  let open: { line: number; column: number } | undefined;
  let pending: { key: EnumName; line: number; start: number; value: string } | undefined;

  function report(
    code: string,
    message: string,
    line: number,
    start: number,
    endLine: number,
    end: number,
  ) {
    const diagnostic = new vscode.Diagnostic(
      new vscode.Range(line, start, endLine, end),
      message,
      vscode.DiagnosticSeverity.Error,
    );
    diagnostic.source = "Rusted Warfare";
    diagnostic.code = code;
    diagnostics.push(diagnostic);
  }

  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    if (!open) {
      const header = parseSectionHeader(text);
      if (header !== null) {
        section = header;
        continue;
      }
      if (/^\s*#/.test(text) || section === "comment" || section.startsWith("comment_")) {
        continue;
      }
      const wrongColon = /^\s*[A-Za-z_@][\w@]*\s*：/u.exec(text);
      if (wrongColon) {
        const end = wrongColon[0].length;
        report("E02", "属性分隔符应使用半角冒号 :。", line, end - 1, line, end);
      }
      const parsed = !manifest && parseKvLineWithOffsets(text);
      const key = parsed && enumInSection(section, parsed.kv.key);
      if (parsed && key) {
        pending = { key, line, start: parsed.valueStart, value: "" };
      }
    }

    if (pending) {
      pending.value += (pending.line === line ? text.slice(pending.start) : text).replaceAll(
        '"""',
        "",
      );
    }
    for (let quote = text.indexOf('"""'); quote !== -1; quote = text.indexOf('"""', quote + 3)) {
      open = open ? undefined : { line, column: quote };
    }

    if (open || !pending) {
      continue;
    }
    const { key, line: startLine, start, value } = pending;
    pending = undefined;
    const literal = value.trim();
    if (!literal || literal === "IGNORE" || /^(?:if\s)|[$%]\{/i.test(literal)) {
      continue;
    }
    const allowed = enums.get(key);
    if (allowed && !allowed.some((name) => name.toLowerCase() === literal.toLowerCase())) {
      report(
        "E08",
        key + " 的可选值为 " + allowed.join(", ") + "。",
        startLine,
        start,
        line,
        text.trimEnd().length,
      );
    }
  }
  if (open) {
    report("E03", '缺少配对的三引号 """。', open.line, open.column, open.line, open.column + 3);
  }
  return diagnostics;
}

export function registerModDiagnostics(): vscode.Disposable {
  const collection = vscode.languages.createDiagnosticCollection("rustedwarfaremodsupport");
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const enums = loadEnums();

  function cancel(document: vscode.TextDocument) {
    const id = document.uri.toString();
    clearTimeout(timers.get(id));
    timers.delete(id);
  }

  function schedule(document: vscode.TextDocument) {
    if (document.uri.scheme !== "file" || document.languageId !== "ini") {
      return;
    }
    cancel(document);
    const id = document.uri.toString();
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        if (!document.isClosed && isModDocument(document)) {
          collection.set(document.uri, scan(document, enums));
        } else {
          collection.delete(document.uri);
        }
      }, 180),
    );
  }

  const subscriptions = [
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length) {
        schedule(document);
      }
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      cancel(document);
      collection.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("rustedwarfaremodsupport.customFileExtensions")) {
        vscode.workspace.textDocuments.forEach(schedule);
      }
    }),
  ];
  vscode.workspace.textDocuments.forEach(schedule);
  return new vscode.Disposable(() => {
    subscriptions.forEach((item) => item.dispose());
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
    collection.dispose();
  });
}

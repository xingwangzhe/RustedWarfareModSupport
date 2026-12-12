import * as vscode from "vscode";
import { parseKvLineWithOffsets } from "@/common/kvLine";
import { findNearestSection, getDocumentSectionCache } from "@/common/sectionCache";
import { matchBaseSection } from "@/common/matchRules";
import { getSectionPropertyMap } from "@/dataProcessor";

export const namedSections = new Set([
  "action",
  "hiddenAction",
  "animation",
  "arm",
  "attachment",
  "canBuild",
  "decal",
  "effect",
  "global_resource",
  "leg",
  "placementRule",
  "projectile",
  "resource",
  "comment",
  "template",
  "turret",
]);

const unitSections = new Set(["core", "graphics", "attack", "movement", "ai"]);

export function isModInfo(document: vscode.TextDocument): boolean {
  return /(?:^|[/\\])mod-info\.txt$/i.test(document.fileName);
}

export function allowsSection(document: vscode.TextDocument, name: string): boolean {
  if (isModInfo(document)) {
    return name === "mod" || name === "music";
  }
  return namedSections.has(name) || unitSections.has(name);
}

export function sectionSchema(document: vscode.TextDocument, section: string): string | undefined {
  if (isModInfo(document)) {
    return allowsSection(document, section) ? section : undefined;
  }
  if (unitSections.has(section)) {
    return section;
  }
  for (const prefix of namedSections) {
    if (section.startsWith(prefix + "_")) {
      return matchBaseSection(section);
    }
  }
  return undefined;
}

export function tokenRange(
  document: vscode.TextDocument,
  position: vscode.Position,
  start: number,
  suffix: RegExp = /^[\p{L}\p{N}_]*/u,
): vscode.Range {
  const tail = document.lineAt(position.line).text.slice(position.character);
  return new vscode.Range(
    position.line,
    Math.max(0, start),
    position.line,
    position.character + (tail.match(suffix)?.[0].length ?? 0),
  );
}

export interface ValueContext {
  section: string;
  property: string;
  type: string;
  value: string;
}

export function getValueContext(
  document: vscode.TextDocument,
  position: vscode.Position,
): ValueContext | undefined {
  const text = document.lineAt(position.line).text.slice(0, position.character);
  let parsed = parseKvLineWithOffsets(text);
  let section = findNearestSection(document, position);
  let value = parsed ? text.slice(parsed.valueStart) : "";

  // A multiline assignment continues the opening property even when a physical line contains "=".
  if (section === null && getDocumentSectionCache(document).literalLines.has(position.line)) {
    const opening = getDocumentSectionCache(document).multilineValueStarts.get(position.line);
    if (opening === undefined) {
      return;
    }
    const opener = document.lineAt(opening).text;
    parsed = parseKvLineWithOffsets(opener);
    if (!parsed || !parsed.kv.value.trimStart().startsWith('"""') || text.includes('"""')) {
      return;
    }
    section = findNearestSection(document, new vscode.Position(opening, 0));
    const chunks = [parsed.kv.value.replace('"""', "")];
    for (let line = opening + 1; line < position.line; line++) {
      const part = document.lineAt(line).text;
      if (part.includes('"""')) {
        return;
      }
      chunks.push(part);
    }
    value = chunks.join("") + text;
  }
  if (!parsed || !section) {
    return;
  }
  const schema = sectionSchema(document, section);
  if (!schema) {
    return;
  }
  const property = parsed.kv.key.trim();
  const properties = getSectionPropertyMap(schema);
  const entry =
    properties?.get(property) ??
    properties?.get(property.replace(/_\d+_/g, "_{NUM}_")) ??
    properties?.get(property.replace(/_[a-z]{2}(?:_[A-Z]{2})?$/, "_{LANG}"));
  if (!entry) {
    return;
  }
  return { section, property, type: entry.type ?? "", value };
}

/** Find the active list item, ignoring commas in calls, array indexes and quoted arguments. */
export function lastListItem(value: string): string {
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (quote) {
      if (char === "\\") {
        i++;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(" || char === "[") {
      depth++;
    } else if (char === ")" || char === "]") {
      depth = Math.max(0, depth - 1);
    } else if (char === "," && !depth) {
      start = i + 1;
    }
  }
  return value.slice(start);
}

export function inQuotedString(value: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*(?:"(?:[^"\\]|\\.)*|'(?:[^'\\]|\\.)*)$/.test(
    value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ""),
  );
}

export function expressionValue(ctx: ValueContext): string | undefined {
  const { value, property, type } = ctx;
  // Only runtime %{...} interpolations evaluate LogicBooleans in display text.
  const inline = /%\{([^{}]*)$/.exec(value);
  if (inline) {
    return inline[1];
  }
  if (/^(logic(?:\s*boolean|number)?|unit\s*ref(?:\/marker)?)$/i.test(type)) {
    return value;
  }
  if (/^(setUnitStats|setUnitMemory|updateUnitMemory)$/.test(property)) {
    const assignment = lastListItem(value);
    const equal = assignment.indexOf("=");
    if (equal !== -1) {
      return assignment.slice(equal + 1);
    }
  }
  return undefined;
}

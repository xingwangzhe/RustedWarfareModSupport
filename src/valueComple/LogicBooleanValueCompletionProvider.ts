import * as vscode from "vscode";
import { createCompletionItemsFromDataFile } from "@/common/valueCompletionUtils";
import { inQuotedString, tokenRange } from "@/valueComple/completionContext";

const unitReferences = new Set([
  "attachment",
  "transporting",
  "attacking",
  "lastDamagedBy",
  "parent",
  "activeWaypointTarget",
  "customTarget1",
  "customTarget2",
  "nearestUnit",
  "getAsMarker",
  "getOffsetAbsolute",
  "getOffsetRelative",
  "readUnitMemory",
]);

export function logicCompletions(
  document: vscode.TextDocument,
  position: vscode.Position,
  expression: string,
) {
  if (inQuotedString(expression) || /(?:\$\{[^{}]*|\b\d+\.\d*)$/.test(expression)) {
    return [];
  }
  const member = /\.([\p{L}\p{N}_]*)$/u.exec(expression);
  const receiver = member ? expression.slice(0, member.index) : "";
  // The memory provider resolves variable and array types, including unit-valued members.
  if (member && /\bmemory(?:\.[\p{L}\p{N}_]+(?:\[[^\]]*\])?)?$/u.test(receiver)) {
    return [];
  }
  const scope = !member ? undefined : /\bgame$/i.test(receiver) ? "game" : "unit";
  return logicItems(document, position, scope, member?.[1]);
}

export function logicItems(
  document: vscode.TextDocument,
  position: vscode.Position,
  scope?: "unit" | "game",
  prefix?: string,
): vscode.CompletionItem[] {
  const items = createCompletionItemsFromDataFile(
    "logicboolean",
    vscode.CompletionItemKind.Value,
    "valuecompletionprovider.logicboolean.detail",
  );
  const seen = new Set<string>();
  return items.filter((item) => {
    const label = typeof item.label === "string" ? item.label : item.label.label;
    let insert = label;
    if (scope === "game") {
      if (!label.startsWith("game.")) {
        return false;
      }
      insert = label.slice(5);
    } else if (scope === "unit") {
      if (label.startsWith("self.")) {
        insert = label.slice(5);
      } else if (!unitReferences.has(label)) {
        return false;
      }
    }
    // memory.NAME rows describe syntax. The memory provider supplies actual variable names.
    if (label.startsWith("memory.") || seen.has(insert)) {
      return false;
    }
    seen.add(insert);
    if (scope) {
      item.label = insert;
      item.filterText = insert;
      item.insertText = insert;
      item.range = tokenRange(document, position, position.character - (prefix?.length ?? 0));
    }
    return true;
  });
}

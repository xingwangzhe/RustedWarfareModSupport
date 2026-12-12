import * as vscode from "vscode";
import { memoryManager } from "@/memory/MemoryManager";
import { t } from "@/translationManager";
import {
  expressionValue,
  getValueContext,
  inQuotedString,
  lastListItem,
  tokenRange,
} from "@/valueComple/completionContext";
import { logicItems } from "@/valueComple/LogicBooleanValueCompletionProvider";

export class MemoryValueCompletionProvider implements vscode.CompletionItemProvider {
  async provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
    const ctx = getValueContext(document, position);
    if (!ctx) {
      return [];
    }
    const expression = expressionValue(ctx);
    const assignment = ["setUnitMemory", "updateUnitMemory"].includes(ctx.property)
      ? lastListItem(ctx.value).trimStart()
      : undefined;
    const lhs = assignment !== undefined && /^[\p{L}\p{N}_]*$/u.test(assignment);
    if (!lhs && (expression === undefined || inQuotedString(expression))) {
      return [];
    }
    const value = expression ?? "";
    const access = /(?:^|[^.\p{L}\p{N}_])(?:self\.)?memory\.([\p{L}\p{N}_]*)$/u.exec(value);
    const member =
      /(?:^|[^.\p{L}\p{N}_])(?:self\.)?memory\.([\p{L}\p{N}_]+)(\[[^\]]+\])?\.([\p{L}\p{N}_]*)$/u.exec(
        value,
      );
    if (!access && !member && !lhs) {
      const word = /(?:^|[^.\p{L}\p{N}_])(m[a-z]*)$/u.exec(value)?.[1];
      if (word === undefined || !"memory".startsWith(word)) {
        return [];
      }
      const item = new vscode.CompletionItem("memory", vscode.CompletionItemKind.Module);
      item.detail = t("memory.description");
      item.insertText = "memory.";
      item.range = tokenRange(document, position, position.character - word.length);
      return [item];
    }
    const { variables } = await memoryManager.getUnitSymbols(document);
    if (member) {
      const [, name, index, prefix] = member;
      const type = variables.get(name.toLowerCase())?.type;
      if (type === "unit" || (type === "unit[]" && index)) {
        return logicItems(document, position, "unit", prefix);
      }
      if (type?.endsWith("[]") && !index) {
        return ["size", "get", "contains"]
          .filter((label) => label.startsWith(prefix))
          .map((label) => {
            const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Method);
            item.range = tokenRange(document, position, position.character - prefix.length);
            if (label === "contains") {
              item.insertText = new vscode.SnippetString("contains(${1:value})");
            }
            if (label === "get") {
              item.insertText = new vscode.SnippetString("get(${1:index})");
            }
            return item;
          });
      }
      return [];
    }
    const prefix = access?.[1] ?? assignment ?? "";
    const range = tokenRange(document, position, position.character - prefix.length);
    return Array.from(variables.values())
      .filter((variable) => variable.name.toLowerCase().startsWith(prefix.toLowerCase()))
      .map((variable) => {
        const item = new vscode.CompletionItem(variable.name, vscode.CompletionItemKind.Variable);
        item.detail = variable.type;
        item.range = range;
        item.documentation = new vscode.MarkdownString(
          t("memory.variable.definedIn", variable.file) +
            "\n\n" +
            t("memory.variable.line", variable.line + 1),
        );
        return item;
      });
  }
}

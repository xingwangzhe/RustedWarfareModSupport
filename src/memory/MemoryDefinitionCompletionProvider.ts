import * as vscode from "vscode";
import { memoryManager } from "@/memory/MemoryManager";
import { t } from "@/translationManager";
import { getCurrentSection } from "@/common/sectionUtils";
import { isModInfo, tokenRange } from "@/valueComple/completionContext";

export class MemoryDefinitionCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
    if (isModInfo(document) || getCurrentSection(document, position) !== "core") {
      return [];
    }
    const before = document.lineAt(position.line).text.slice(0, position.character).trimStart();
    if (!before || (before.startsWith("@") && "@memory".startsWith(before))) {
      const item = new vscode.CompletionItem("@memory", vscode.CompletionItemKind.Keyword);
      item.documentation = new vscode.MarkdownString(t("memory.definition.description"));
      item.insertText = new vscode.SnippetString("@memory ${1:name}: ${2:float}");
      item.range = tokenRange(document, position, position.character - before.length);
      return [item];
    }
    const typed = /^@memory\s+[\p{L}_][\p{L}\p{N}_]*\s*[:=]\s*([a-z[\]]*)$/u.exec(before)?.[1];
    if (typed === undefined) {
      return [];
    }
    const range = tokenRange(document, position, position.character - typed.length, /^[a-z[\]]*/);
    return memoryManager
      .getSupportedTypes()
      .filter((type) => type.startsWith(typed))
      .map((type) => {
        const item = new vscode.CompletionItem(type, vscode.CompletionItemKind.TypeParameter);
        item.detail = t("memory.variableType.detail", type);
        item.range = range;
        return item;
      });
  }
}

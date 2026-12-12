import * as vscode from "vscode";
import * as path from "node:path";
import { BaseValueCompletionProvider } from "@/valueComple/BaseValueCompletionProvider";
import { getExtensionPath } from "@/common/extensionPaths";
import { loadJsonCached } from "@/common/dataCache";
import { parseKvLine } from "@/common/kvLine";
import { ValueDataFile } from "@/common/types";
import { lastListItem } from "@/valueComple/completionContext";
import { memoryManager } from "@/memory/MemoryManager";
import { t } from "@/translationManager";

export class UnitSpawnCompletionProvider extends BaseValueCompletionProvider {
  protected async provideValueCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    property: string,
  ) {
    const extension = getExtensionPath();
    if (!extension) {
      return [];
    }
    const file = property.startsWith("spawnProjectiles") ? "spawnProjectiles" : "spawnUnits";
    const data = loadJsonCached<ValueDataFile>(
      path.join(extension, "data", "value", file + ".json"),
    );
    const value =
      parseKvLine(document.lineAt(position.line).text.slice(0, position.character))?.value ?? "";
    const current = lastListItem(value);
    const open = current.indexOf("(");
    if (open === -1) {
      const items = [];
      if (file === "spawnProjectiles") {
        for (const section of (await memoryManager.getUnitSymbols(document)).sections.keys()) {
          if (section.startsWith("projectile_")) {
            items.push(
              new vscode.CompletionItem(section.slice(11), vscode.CompletionItemKind.Reference),
            );
          }
        }
      }
      const example = data.example?.replace(/^[^:]+:\s*/, "");
      if (example) {
        items.push(new vscode.CompletionItem(example, vscode.CompletionItemKind.Snippet));
      }
      return items;
    }
    const paramPrefix = lastListItem(current.slice(open + 1)).trimStart();
    if (!/^\w*$/.test(paramPrefix)) {
      return [];
    }
    return data.data
      .filter((param) => param.name.startsWith(paramPrefix))
      .map((param) => {
        const item = new vscode.CompletionItem(
          param.name + "=",
          vscode.CompletionItemKind.Property,
        );
        item.documentation = new vscode.MarkdownString(t(param.description ?? ""));
        item.detail = param.type;
        const snippet = new vscode.SnippetString().appendText(param.name + "=");
        if (param.type === "bool") {
          snippet.appendChoice(["true", "false"]);
        } else {
          snippet.appendPlaceholder(["float", "int"].includes(param.type ?? "") ? "0" : "value");
        }
        item.insertText = snippet;
        return item;
      });
  }
}

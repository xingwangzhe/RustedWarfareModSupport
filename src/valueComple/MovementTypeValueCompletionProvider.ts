import * as vscode from "vscode";
import { ValueItem } from "@/common/types";
import { BaseValueCompletionProvider } from "@/valueComple/BaseValueCompletionProvider";
import { createCompletionItemsFromDataFile } from "@/common/valueCompletionUtils";
import { t } from "@/translationManager";

export class MovementTypeValueCompletionProvider extends BaseValueCompletionProvider {
  protected provideValueCompletionItems(): vscode.ProviderResult<
    vscode.CompletionItem[] | vscode.CompletionList
  > {
    return createCompletionItemsFromDataFile(
      "movementType",
      vscode.CompletionItemKind.Value,
      "valuecompletionprovider.movementtype.detail",
      {
        customDocumentation: (item: ValueItem) =>
          new vscode.MarkdownString(t(item.description ?? "")),
      },
    );
  }
}

import type * as vscode from "vscode";

/** Handlers receive a validated property and section from the value dispatcher. */
export abstract class BaseValueCompletionProvider {
  complete(
    document: vscode.TextDocument,
    position: vscode.Position,
    propertyName: string,
    sectionName: string,
  ) {
    return this.provideValueCompletionItems(document, position, propertyName, sectionName);
  }

  protected abstract provideValueCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    propertyName: string,
    sectionName: string,
  ): vscode.ProviderResult<vscode.CompletionItem[] | vscode.CompletionList>;
}

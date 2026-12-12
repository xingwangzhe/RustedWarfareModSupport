import * as vscode from "vscode";
import { BaseValueCompletionProvider } from "@/valueComple/BaseValueCompletionProvider";
import {
  createCompletionItemsFromDataFile,
  getFallbackBoolItems,
} from "@/common/valueCompletionUtils";

/**
 * 布尔值补全提供者类
 * 用于提供布尔类型属性的补全建议
 */
export class BoolValueCompletionProvider extends BaseValueCompletionProvider {
  protected provideValueCompletionItems(): vscode.ProviderResult<
    vscode.CompletionItem[] | vscode.CompletionList
  > {
    return this.getBoolCompletionItems();
  }

  /**
   * 获取布尔类型补全项
   * @returns 布尔类型补全项数组
   */
  private getBoolCompletionItems(): vscode.CompletionItem[] {
    const items = createCompletionItemsFromDataFile(
      "bool",
      vscode.CompletionItemKind.Value,
      "valuecompletionprovider.bool.detail",
    );
    return items.length > 0 ? items : getFallbackBoolItems();
  }
}

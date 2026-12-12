import * as vscode from "vscode";
import { createLogicBooleanKeywordHover } from "@/hoverProvider/creators/valueHover/logicBooleanKeywordHover";
import { createLogicBooleanSelfMethodHover } from "@/hoverProvider/creators/valueHover/logicBooleanSelfMethodHover";
import { createLogicBooleanFunctionHover } from "@/hoverProvider/creators/valueHover/logicBooleanFunctionHover";
import { debugLog } from "@/common/perfLogger";

/**
 * 创建LogicBoolean值悬停信息
 * @param word 单词
 * @returns 悬停信息
 */
export function createLogicBooleanValueHover(word: string): vscode.Hover | null {
  const trimmedWord = word.trim();
  if (!trimmedWord) {
    return null;
  }

  debugLog(`[DEBUG] LogicBooleanValueHover - Processing word: ${trimmedWord}`);

  // 检查是否为LogicBoolean关键字
  if (
    trimmedWord === "true" ||
    trimmedWord === "false" ||
    trimmedWord === "if" ||
    trimmedWord === "and" ||
    trimmedWord === "or" ||
    trimmedWord === "not"
  ) {
    debugLog(`[DEBUG] LogicBooleanValueHover - Recognized as keyword: ${trimmedWord}`);
    return createLogicBooleanKeywordHover(trimmedWord);
  }

  // 检查是否为简单 self.方法 调用（非多链）
  const simpleSelfMethodPattern = /^self\.[A-Za-z0-9_]+(?:\([^)]*\))?$/;
  if (simpleSelfMethodPattern.test(trimmedWord)) {
    debugLog(`[DEBUG] LogicBooleanValueHover - Recognized as self method: ${trimmedWord}`);
    return createLogicBooleanSelfMethodHover(trimmedWord);
  }

  if (trimmedWord.includes(".")) {
    return createLogicBooleanFunctionHover(trimmedWord);
  }
  return (
    createLogicBooleanSelfMethodHover("self." + trimmedWord) ??
    createLogicBooleanFunctionHover(trimmedWord)
  );
}

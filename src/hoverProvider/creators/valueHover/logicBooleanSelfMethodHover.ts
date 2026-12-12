import * as vscode from "vscode";
import * as path from "path";
import { getExtensionPath } from "@/common/extensionPaths";
import { loadJsonCached } from "@/common/dataCache";
import { t } from "@/translationManager";

interface LogicBooleanItem {
  name?: string;
  description?: string;
  version?: string;
  example?: string;
}
interface LogicBooleanData {
  data: LogicBooleanItem[];
}

const normalize = (value: string): string =>
  value
    .replace(/\([^)]*\)/g, "")
    .trim()
    .toLowerCase();

/**
 * 创建LogicBoolean self方法悬停信息
 * @param method 方法名
 * @returns 悬停信息
 */
export function createLogicBooleanSelfMethodHover(method: string): vscode.Hover | null {
  // 从logicboolean.json加载数据
  try {
    // 获取扩展的实际路径（带缓存）
    const extensionPath = getExtensionPath();
    if (!extensionPath) {
      console.error("Cannot find extension");
      return null;
    }

    const valuePath = path.join(extensionPath, "data", "value", "logicboolean.json");
    const valueData = loadJsonCached<LogicBooleanData>(valuePath);

    // 查找匹配的方法（忽略大小写和调用参数）
    const methodPart = method.startsWith("self.") ? method.substring(5) : method;
    const methodBase = normalize(methodPart);

    for (const item of valueData.data) {
      const itemName = String(item.name || "");
      const normalizedItemName = normalize(itemName);
      const normalizedSelfTarget = `self.${methodBase}`;

      const isMatched = normalizedItemName === normalizedSelfTarget;

      if (isMatched) {
        const hoverContent = new vscode.MarkdownString();
        hoverContent.appendMarkdown(`**LogicBoolean Function**\n\n`);
        hoverContent.appendMarkdown(`${t(item.description ?? "")}\n\n`);

        if (item.version) {
          hoverContent.appendMarkdown(`*Version: ${item.version}*\n\n`);
        }

        if (item.example) {
          hoverContent.appendMarkdown(`\`\`\`ini\n${t(item.example)}\n\`\`\``);
        }

        return new vscode.Hover(hoverContent);
      }
    }
  } catch (error) {
    console.error("Error reading logicboolean.json:", error);
  }

  return null;
}

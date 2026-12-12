import * as vscode from "vscode";
import { lookupHoverProperty } from "@/hoverProvider/propertyLookup";
import { HoverDetectors } from "@/hoverProvider/detectors";
import { t } from "@/translationManager";

/**
 * 属性悬停创建器
 * 负责创建属性的悬停信息
 */
export class PropertyHoverCreator {
  /**
   * 创建属性悬停信息
   * @param sectionName 节名称
   * @param propertyName 属性名称
   * @param originalName 原始属性名称（用于语言键）
   * @returns 悬停信息
   */
  public static createPropertyHover(
    sectionName: string,
    propertyName: string,
    originalName?: string,
  ): vscode.Hover | null {
    try {
      const property = lookupHoverProperty(sectionName, propertyName, originalName);
      if (!property) {
        return null;
      }

      // 创建悬停内容
      const hoverContent = new vscode.MarkdownString();

      // 添加名称字段
      hoverContent.appendMarkdown(`**${t("completionprovider.name")}:** ${t(property.name)}\n\n`);

      // 如果是语言键，添加语言信息
      if (originalName) {
        const languageKeyInfo = HoverDetectors.parseLanguageKey(propertyName);
        if (languageKeyInfo) {
          hoverContent.appendMarkdown(
            `**${t("Language")}:** ${languageKeyInfo.languageCode.toUpperCase()} (${t("ISO 639-1")})\n\n`,
          );
        }
      }

      // 类型字段将由下方的增强显示（带图标）统一插入，避免重复

      // 添加版本字段
      if (property.version) {
        hoverContent.appendMarkdown(
          `**${t("completionprovider.version")}:** ${property.version}\n\n`,
        );
      }

      // 添加描述字段
      if (property.description) {
        hoverContent.appendMarkdown(
          `**${t("completionprovider.description")}:** ${t(property.description)}\n\n`,
        );
      }

      // 添加过时标记
      if (property.isOutdated) {
        hoverContent.appendMarkdown(`⚠️ **${t("completionprovider.isOutdated")}:** true\n\n`);
      }

      // 添加示例字段
      if (property.example) {
        // 在代码块后追加空行，防止后续 Markdown 元素与代码块闭合符粘连
        hoverContent.appendMarkdown(
          `**${t("completionprovider.example")}:**\n\`\`\`ini\n${t(property.example)}\n\`\`\`\n\n`,
        );
      }

      // 添加类型字段
      const typeLabel = t("completionprovider.type");
      let typeDisplay = `\`${property.type}\``;
      try {
        if (
          (property.type || "").toLowerCase().includes("image") ||
          (property.name || "").toLowerCase().includes("image")
        ) {
          typeDisplay += " 🖼️";
        }
      } catch {
        // ignore
      }
      hoverContent.appendMarkdown(`**${typeLabel}:** ${typeDisplay}\n\n`);

      return new vscode.Hover(hoverContent);
    } catch (error) {
      console.error(`Error reading ${sectionName}.json:`, error);
      return null;
    }
  }
}

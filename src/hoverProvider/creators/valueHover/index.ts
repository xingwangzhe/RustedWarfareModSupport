import * as vscode from "vscode";
import { parseKvLine } from "@/common/kvLine";
import { lookupHoverProperty } from "@/hoverProvider/propertyLookup";
import { resolveModFile } from "@/common/imagePathResolver";
import { createImageHoverFromPath } from "@/common/imageHover";
import { PathCompatibilityUtils } from "@/common/pathCompatibility";
import { tryParseAndPreview as tryColorPreview } from "@/common/colorUtils";
import { createBooleanValueHover } from "@/hoverProvider/creators/valueHover/booleanHover";
import { createLogicBooleanValueHover } from "@/hoverProvider/creators/valueHover/logicBooleanHover";
import { createValueTypeHover } from "@/hoverProvider/creators/valueHover/valueTypeHover";
import { debugLog } from "@/common/perfLogger";

/**
 * 值悬停创建器
 * 负责创建属性值的悬停信息
 */
export class ValueHoverCreator {
  /**
   * 创建属性值悬停信息
   * @param sectionName 节名称
   * @param propertyName 属性名称
   * @param value 值
   * @param originalName 原始属性名称（用于语言键）
   * @returns 悬停信息
   */
  public static createPropertyValueHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    sectionName: string,
    propertyName: string,
    value: string,
    originalName?: string,
  ): vscode.Hover | null {
    const property = lookupHoverProperty(sectionName, propertyName, originalName);
    const propertyType = property?.type;
    const fullValue = parseKvLine(document.lineAt(position.line).text)?.value ?? value;

    debugLog(
      `[DEBUG] PropertyValueHover - propertyName: ${propertyName}, value: ${value}, extracted propertyType: ${propertyType}`,
    );

    // 如果无法提取到有效的属性类型，返回null
    if (!propertyType || propertyType.trim() === "") {
      debugLog(`[DEBUG] PropertyValueHover - No valid propertyType, returning null`);
      return null;
    }

    // 颜色字段快速预览优先（如 shoot_light, color, displayColor 等）
    try {
      const lowerName = (propertyName || "").toLowerCase();
      const looksLikeColorType = propertyType && propertyType.toLowerCase().includes("color");
      if (
        ["shoot_light", "color", "displaycolor", "displaycolour", "display_color"].includes(
          lowerName,
        ) ||
        looksLikeColorType
      ) {
        const previewMd = tryColorPreview(fullValue, propertyName);
        if (previewMd) {
          const md = new vscode.MarkdownString(previewMd);
          md.isTrusted = true;
          return new vscode.Hover(md);
        }
      }
    } catch (e) {
      console.error("Color preview error", e);
    }

    // 如果是图片类型，则尝试生成图片预览
    if (propertyType && propertyType.toLowerCase().includes("image")) {
      try {
        const cleaned = fullValue;

        // 使用PathCompatibilityUtils提取多个图片路径（支持逗号分隔）
        const extractedPaths = PathCompatibilityUtils.extractImagePaths(cleaned);

        if (extractedPaths.length > 0) {
          const hoverContents: vscode.MarkdownString[] = [];

          for (const pathCandidate of extractedPaths) {
            // 规范化路径分隔符，支持正斜杠和反斜杠
            const candidate = PathCompatibilityUtils.normalizePathSeparators(pathCandidate);

            try {
              const resolvedPath = resolveModFile(candidate, document);
              if (resolvedPath) {
                const hover = createImageHoverFromPath(resolvedPath);
                if (hover && hover.contents) {
                  // 如果是单个MarkdownString
                  if (hover.contents instanceof vscode.MarkdownString) {
                    hoverContents.push(hover.contents);
                  }
                  // 如果是数组，过滤出MarkdownString类型
                  else if (Array.isArray(hover.contents)) {
                    const markdownContents = hover.contents.filter(
                      (content) => content instanceof vscode.MarkdownString,
                    ) as vscode.MarkdownString[];
                    hoverContents.push(...markdownContents);
                  }
                }
              }
            } catch (e) {
              console.error("HoverCreators: error resolving image path", e);
            }
          }

          // 如果有图片内容，返回组合的hover
          if (hoverContents.length > 0) {
            return new vscode.Hover(hoverContents);
          }
        } else {
          // 回退到单个路径处理（保持向后兼容）
          const extractedPath = PathCompatibilityUtils.extractImagePath(cleaned);
          let candidate = extractedPath || cleaned;

          // 规范化路径分隔符，支持正斜杠和反斜杠
          candidate = PathCompatibilityUtils.normalizePathSeparators(candidate);

          if (candidate) {
            try {
              const resolvedPath = resolveModFile(candidate, document);
              if (resolvedPath) {
                const hover = createImageHoverFromPath(resolvedPath);
                if (hover) {
                  return hover;
                }
              }
            } catch (e) {
              console.error("HoverCreators: error resolving image path", e);
            }
          }
        }
      } catch (e) {
        console.error("Error resolving image path for hover:", e);
      }
    }

    // 根据属性类型提供额外的值信息
    switch (propertyType) {
      case "bool":
        debugLog(`[DEBUG] PropertyValueHover - Calling createBooleanValueHover for: ${value}`);
        return createBooleanValueHover(value);
      case "logicBoolean":
      case "LogicBoolean":
        debugLog(`[DEBUG] PropertyValueHover - Calling createLogicBooleanValueHover for: ${value}`);
        const logicBooleanResult = createLogicBooleanValueHover(value);
        debugLog(
          `[DEBUG] PropertyValueHover - LogicBoolean result: ${
            logicBooleanResult ? "success" : "null"
          }`,
        );
        if (logicBooleanResult) {
          return logicBooleanResult;
        }
        // 如果LogicBoolean处理失败，尝试作为值类型处理
        debugLog(
          `[DEBUG] PropertyValueHover - LogicBoolean failed, falling back to valueTypeHover`,
        );
        return createValueTypeHover(propertyType, value, propertyName);
      default:
        // 对于其他类型，尝试从值类型文件中查找匹配的信息
        debugLog(
          `[DEBUG] PropertyValueHover - Calling createValueTypeHover for type: ${propertyType}, value: ${value}`,
        );
        return createValueTypeHover(propertyType, value, propertyName);
    }
  }
}

import * as vscode from "vscode";
import { loadSectionsData } from "@/common/dataLoader";
import { getSectionProperties } from "@/dataProcessor";
import { findNearestSection, getDocumentSectionCache } from "@/common/sectionCache";
import {
  allowsSection,
  isModInfo,
  namedSections,
  sectionSchema,
  tokenRange,
} from "@/valueComple/completionContext";
import { SectionProperty } from "@/common/types";
import { t } from "@/translationManager";

/**
 * 为补全项生成格式化的文档信息
 * @param property 属性对象
 * @returns 格式化的Markdown文档字符串
 */
function generateCompletionDocumentation(property: SectionProperty): vscode.MarkdownString {
  // 使用数组收集内容，一次性拼接，减少中间字符串分配
  const parts: string[] = [];

  // 先翻译各字段
  const nameLabel = t("completionprovider.name");
  const typeLabel = t("completionprovider.type");
  const versionLabel = t("completionprovider.version");
  const descriptionLabel = t("completionprovider.description");
  const isOutdatedLabel = t("completionprovider.isOutdated");
  const exampleLabel = t("completionprovider.example");

  const nameValue = t(property.name);
  const typeValue = property.type;
  const versionValue = property.version ? t(property.version) : "";
  const descriptionValue = property.description ? t(property.description) : "";
  const exampleValue = property.example ? t(property.example) : "";

  // 添加名称字段
  parts.push(`**${nameLabel}:** ${nameValue}\n\n`);

  // 添加类型字段
  parts.push(`**${typeLabel}:** \`${typeValue}\`\n\n`);

  // 添加版本字段
  if (property.version) {
    parts.push(`**${versionLabel}:** ${versionValue}\n\n`);
  }

  // 添加描述字段
  if (property.description) {
    parts.push(`**${descriptionLabel}:** ${descriptionValue}\n\n`);
  }

  // 添加过时标记
  if (property.isOutdated) {
    parts.push(`⚠️ **${isOutdatedLabel}:** true\n\n`);
  }

  // 添加示例字段
  if (property.example) {
    parts.push(`**${exampleLabel}:**\n\`\`\`ini\n${exampleValue}\n\`\`\``);
  }

  const doc = new vscode.MarkdownString();
  doc.appendMarkdown(parts.join(""));
  return doc;
}

/**
 * 创建补全项数组
 * @param sectionName 节名称
 * @param properties 属性数组
 * @returns 补全项数组
 */
function propertySnippet(property: SectionProperty, hasSeparator: boolean): vscode.SnippetString {
  const snippet = new vscode.SnippetString();
  const parts = property.name.split(/(\{LANG\}|\{NUM\}|#)/);
  for (const part of parts) {
    if (part === "{LANG}") {
      snippet.appendPlaceholder("zh");
    } else if (part === "{NUM}" || part === "#") {
      snippet.appendPlaceholder("1");
    } else {
      snippet.appendText(part);
    }
  }
  if (!hasSeparator) {
    snippet.appendText(": ");
    const example = property.example?.match(/^[^:=\n]+[:=]\s*([^\n]*)/);
    snippet.appendPlaceholder(example?.[1] ?? "");
  }
  return snippet;
}

export class GenericCompletionProvider implements vscode.CompletionItemProvider {
  private readonly propertyByItem = new WeakMap<vscode.CompletionItem, SectionProperty>();
  private readonly documentation = new WeakMap<SectionProperty, vscode.MarkdownString>();
  private readonly keySnippets = new WeakMap<SectionProperty, vscode.SnippetString>();
  private readonly assignmentSnippets = new WeakMap<SectionProperty, vscode.SnippetString>();

  resolveCompletionItem(item: vscode.CompletionItem): vscode.CompletionItem {
    const property = this.propertyByItem.get(item);
    if (property) {
      const detail = this.documentation.get(property) ?? generateCompletionDocumentation(property);
      this.documentation.set(property, detail);
      item.documentation = detail;
    }
    return item;
  }

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.CompletionItem[] {
    const text = document.lineAt(position.line).text;
    const prefix = text.slice(0, position.character);
    if (!/^\s*[@\w]*$/.test(prefix) || /^\s*\[/.test(text)) {
      return [];
    }
    const section = findNearestSection(document, position);
    const schema = section && sectionSchema(document, section);
    if (!schema) {
      return [];
    }
    const typed = prefix.trimStart();
    const range = tokenRange(document, position, position.character - typed.length);
    const hasSeparator = /^\s*[:=]/.test(text.slice(range.end.character));
    const properties = getSectionProperties(schema);
    const seen = new Set<string>();
    const items = [];
    for (const property of properties) {
      const { name } = property;
      // Some legacy data rows contain whole examples instead of property names.
      if (/[\s:=]/.test(name) || name === "@memory" || seen.has(name)) {
        continue;
      }
      if (section?.startsWith("hiddenAction_") && name === "isVisible") {
        continue;
      }
      seen.add(name);
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
      item.detail = [property.type, property.version].filter(Boolean).join(" - ");
      this.propertyByItem.set(item, property);
      const snippets = hasSeparator ? this.keySnippets : this.assignmentSnippets;
      item.insertText = snippets.get(property) ?? propertySnippet(property, hasSeparator);
      snippets.set(property, item.insertText);
      item.range = range;
      items.push(item);
    }
    return items;
  }
}

export class SectionNameCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.CompletionItem[] {
    const line = document.lineAt(position.line).text;
    const prefix = /^\s*\[([\w-]*)$/.exec(line.slice(0, position.character));
    if (!prefix || getDocumentSectionCache(document).literalLines.has(position.line)) {
      return [];
    }
    const range = tokenRange(document, position, position.character - prefix[1].length);
    const hasClosingBracket = line.slice(range.end.character).startsWith("]");
    const sections = loadSectionsData().filter((section) => allowsSection(document, section.name));
    return sections.flatMap((section) => {
      const named = !isModInfo(document) && namedSections.has(section.name);
      const label = section.name + (named ? "_" : "");
      if (!label.toLowerCase().startsWith(prefix[1].toLowerCase())) {
        return [];
      }
      const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Module);
      item.documentation = new vscode.MarkdownString(t(section.description ?? ""));
      const snippet = new vscode.SnippetString().appendText(label);
      if (named) {
        snippet.appendPlaceholder(["leg", "arm"].includes(section.name) ? "1" : "name");
      }
      if (!hasClosingBracket) {
        snippet.appendText("]");
      }
      item.insertText = snippet;
      item.range = range;
      return [item];
    });
  }
}

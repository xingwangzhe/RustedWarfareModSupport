// 节解析器类
import * as vscode from "vscode";
import { t } from "@/translationManager";

import { parseKvLine } from "@/common/kvLine";
import { findSectionByName } from "@/common/dataLoader";
import { allowsSection } from "@/valueComple/completionContext";
import { getSectionType } from "@/common/matchRules";
import { getDocumentSectionCache } from "@/common/sectionCache";

const COLOR_REGEX =
  /^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$|(?:rgba?|hsla?)\(|(?:red|blue|green|yellow|black|white|gray|grey)$)/i;
const ASSET_PATH_REGEX = /\.(?:ini|template|png|jpe?g|webp|ogg|wav|mp3|tmx|tsx)$/i;

export class IniSectionSymbolProvider implements vscode.DocumentSymbolProvider {
  public generateSectionData(name: string): string {
    const section = findSectionByName(getSectionType(name));
    return section?.description ? t(section.description) : "";
  }

  private getSymbolKindForKey(key: string, value: string): vscode.SymbolKind {
    if (value && Number.isFinite(Number(value))) {
      return vscode.SymbolKind.Number;
    }
    if (/^(true|false)$/i.test(value)) {
      return vscode.SymbolKind.Boolean;
    }
    if (COLOR_REGEX.test(value)) {
      return vscode.SymbolKind.Constant;
    }
    if (/description|text|title|name/i.test(key)) {
      return vscode.SymbolKind.String;
    }
    if (/image|texture|icon|sound|music|audio/i.test(key) || ASSET_PATH_REGEX.test(value)) {
      return vscode.SymbolKind.File;
    }
    if (value.includes(",") || value.startsWith("[")) {
      return vscode.SymbolKind.Array;
    }
    if (/price|cost/i.test(key)) {
      return vscode.SymbolKind.Number;
    }
    return vscode.SymbolKind.Property;
  }

  public async provideDocumentSymbols(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<vscode.DocumentSymbol[]> {
    if (token.isCancellationRequested) {
      return [];
    }
    const { sections, sectionLines, literalLines } = getDocumentSectionCache(document);
    const symbols: vscode.DocumentSymbol[] = [];
    for (const [i, start] of sectionLines.entries()) {
      const header = document.lineAt(start);
      const name = sections.get(start)!;
      const end = (sectionLines[i + 1] ?? document.lineCount) - 1;
      const symbol = new vscode.DocumentSymbol(
        name,
        allowsSection(document, getSectionType(name)) ? this.generateSectionData(name) : "",
        vscode.SymbolKind.Module,
        new vscode.Range(header.range.start, document.lineAt(end).range.end),
        header.range,
      );
      for (let line = start + 1; line <= end; line++) {
        if (literalLines.has(line)) {
          continue;
        }
        const kv = parseKvLine(document.lineAt(line).text);
        if (!kv) {
          continue;
        }
        const range = new vscode.Range(
          line,
          kv.leading.length,
          line,
          kv.leading.length + kv.key.length,
        );
        symbol.children.push(
          new vscode.DocumentSymbol(
            kv.key,
            kv.value,
            this.getSymbolKindForKey(kv.key, kv.value),
            range,
            range,
          ),
        );
      }
      symbols.push(symbol);
    }
    return symbols;
  }
}

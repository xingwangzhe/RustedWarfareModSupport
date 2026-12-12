import * as vscode from "vscode";
import { getDocumentSectionCache } from "@/common/sectionCache";

export class IniFoldingRangeProvider implements vscode.FoldingRangeProvider {
  public provideFoldingRanges(
    document: vscode.TextDocument,
    _context: vscode.FoldingContext,
    token: vscode.CancellationToken,
  ): vscode.FoldingRange[] {
    if (token.isCancellationRequested) {
      return [];
    }
    const { sectionLines } = getDocumentSectionCache(document);
    const ranges: vscode.FoldingRange[] = [];
    for (const [i, start] of sectionLines.entries()) {
      const end = (sectionLines[i + 1] ?? document.lineCount) - 1;
      if (end > start) {
        ranges.push(new vscode.FoldingRange(start, end));
      }
    }
    return ranges;
  }
}

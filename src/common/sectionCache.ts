import type * as vscode from "vscode";
import { IniLineScanner } from "@/common/kvLine";

export interface SectionCacheEntry {
  sections: Map<number, string>;
  version: number;
  sectionLines: number[];
  linesByName?: Map<string, number[]>;
  literalLines: Set<number>;
  multilineValueStarts: Map<number, number>;
}

const documentSectionCache = new WeakMap<vscode.TextDocument, SectionCacheEntry>();

export function getDocumentSectionCache(document: vscode.TextDocument): SectionCacheEntry {
  const cached = documentSectionCache.get(document);
  if (cached && cached.version === document.version) {
    return cached;
  }

  const entry: SectionCacheEntry = {
    version: document.version,
    sections: new Map(),
    sectionLines: [],
    literalLines: new Set(),
    multilineValueStarts: new Map(),
  };
  const scanner = new IniLineScanner();
  for (let line = 0; line < document.lineCount; line++) {
    const { section, literal, valueOpener } = scanner.scan(document.lineAt(line).text, line);
    if (valueOpener !== undefined) {
      entry.multilineValueStarts.set(line, valueOpener);
    }
    if (section !== null) {
      entry.sections.set(line, section);
      entry.sectionLines.push(line);
    } else if (literal) {
      entry.literalLines.add(line);
    }
  }
  documentSectionCache.set(document, entry);
  return entry;
}

export function buildSectionIndex(document: vscode.TextDocument): Map<number, string> {
  return getDocumentSectionCache(document).sections;
}

/** Build the reverse index only for documents where a reference is followed. */
export function sectionDefinitionLines(
  document: vscode.TextDocument,
  name: string,
): readonly number[] {
  const cache = getDocumentSectionCache(document);
  if (!cache.linesByName) {
    const byName = new Map<string, number[]>();
    for (const [line, header] of cache.sections) {
      const lines = byName.get(header);
      if (lines) {
        lines.push(line);
      } else {
        byName.set(header, [line]);
      }
    }
    cache.linesByName = byName;
  }
  return cache.linesByName.get(name) ?? [];
}

export function findNearestSection(
  document: vscode.TextDocument,
  position: vscode.Position,
): string | null {
  const { sections, sectionLines, literalLines } = getDocumentSectionCache(document);
  if (literalLines.has(position.line)) {
    return null;
  }

  let low = 0;
  let high = sectionLines.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (sectionLines[mid] <= position.line) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return sections.get(sectionLines[low - 1]) ?? null;
}

export function clearDocumentCache(document: vscode.TextDocument): void {
  documentSectionCache.delete(document);
}

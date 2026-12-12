/** Shared physical-line syntax used by editor providers. */
export const KV_LINE_REGEX = /^(\s*)(?![\s;#[])([^=:#;]+)([:=])(\s*)(.*)$/;
export const PROPERTY_LINE_REGEX = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*[:=]\s*(.+)$/;

export interface KvLineMatch {
  leading: string;
  key: string;
  separator: "=" | ":";
  value: string;
  comment: string;
}

export function parseSectionHeader(line: string): string | null {
  const match = /^\s*\[([^[\]]+)\]\s*$/.exec(line);
  return match?.[1].trim() || null;
}

export function parseKvLineWithOffsets(line: string) {
  const match = KV_LINE_REGEX.exec(line);
  if (!match) {
    return null;
  }
  const [, leading, rawKey, delimiter, space, raw] = match;
  const key = rawKey.trimEnd();
  const separator = delimiter.trim() as ":" | "=";
  const valueStart = leading.length + rawKey.length + delimiter.length + space.length;
  // The engine reads inline # and ; as part of the value, including directive values.
  const value = raw.trimEnd();
  return {
    kv: { leading, key, separator, value, comment: "" },
    valueStart,
    valueEnd: valueStart + value.length,
  };
}

export function parseKvLine(line: string): KvLineMatch | null {
  return parseKvLineWithOffsets(line)?.kv ?? null;
}

/** Scan in document order. Block contents keep their exact physical text. */
export class IniLineScanner {
  private inBlock = false;
  private inCommentSection = false;
  private valueOpeningLine?: number;

  scan(
    line: string,
    lineNumber?: number,
  ): { section: string | null; literal: boolean; valueOpener?: number } {
    if (this.inBlock) {
      const valueOpener = this.valueOpeningLine;
      if (hasOddDelimiterCount(line)) {
        this.inBlock = false;
        this.valueOpeningLine = undefined;
      }
      return { section: null, literal: true, valueOpener };
    }

    const section = parseSectionHeader(line);
    if (section !== null) {
      this.inCommentSection = section === "comment" || section.startsWith("comment_");
      return { section, literal: false };
    }
    if (!line.includes('"""') || /^\s*#/.test(line)) {
      return { section: null, literal: this.inCommentSection };
    }

    this.inBlock = hasOddDelimiterCount(line);
    const literal = this.inCommentSection || line.trimStart().startsWith('"""');
    if (this.inBlock && !literal && parseKvLine(line)) {
      this.valueOpeningLine = lineNumber;
    }
    return { section: null, literal };
  }
}

function hasOddDelimiterCount(line: string): boolean {
  let odd = false;
  for (let i = line.indexOf('"""'); i !== -1; i = line.indexOf('"""', i + 3)) {
    odd = !odd;
  }
  return odd;
}

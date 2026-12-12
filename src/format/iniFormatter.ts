import { IniLineScanner, parseKvLineWithOffsets } from "@/common/kvLine";

/** Normalize assignment spacing without rewriting RW values or physical line breaks. */
export function conservativeFormatIni(text: string): string {
  const scanner = new IniLineScanner();
  return text.replace(/[^\r\n]+/g, (line) => {
    const { section, literal } = scanner.scan(line);
    if (literal || line.includes('"""')) {
      return line;
    }
    if (section !== null) {
      return line.trimEnd();
    }
    const parsed = parseKvLineWithOffsets(line);
    if (!parsed) {
      return line;
    }
    const { leading, key, separator } = parsed.kv;
    const value = line.slice(parsed.valueStart);
    return leading + key + separator + (value.length ? " " + value : "");
  });
}

import type * as vscode from "vscode";
import type {
  SectionHoverInfo,
  PropertyHoverInfo,
  PropertyValueHoverInfo,
  LanguageKeyInfo,
} from "@/hoverProvider/types";
import { findNearestSection } from "@/common/sectionCache";
import { parseKvLineWithOffsets, parseSectionHeader } from "@/common/kvLine";

const LANGUAGE_KEY_REGEX = /^(.+?)_([a-z]{2}(?:_[A-Z]{2})?)$/;

export class HoverDetectors {
  public static checkHoverOnSectionName(line: string, position: number): SectionHoverInfo | null {
    const sectionName = parseSectionHeader(line);
    if (!sectionName) {
      return null;
    }
    const start = line.indexOf(sectionName, line.indexOf("[") + 1);
    return position >= start && position < start + sectionName.length ? { sectionName } : null;
  }

  public static checkHoverOnPropertyName(line: string, position: number): PropertyHoverInfo | null {
    const parsed = parseKvLineWithOffsets(line);
    if (!parsed) {
      return null;
    }
    const { key, leading } = parsed.kv;
    if (position < leading.length || position >= leading.length + key.length) {
      return null;
    }
    return HoverDetectors.propertyInfo(key);
  }

  public static checkHoverOnPropertyValue(
    line: string,
    position: number,
  ): PropertyValueHoverInfo | null {
    const parsed = parseKvLineWithOffsets(line);
    if (!parsed || position < parsed.valueStart || position >= parsed.valueEnd) {
      return null;
    }
    const { key, value } = parsed.kv;
    const offset = position - parsed.valueStart;
    if (/\s|,/.test(value[offset])) {
      return null;
    }
    if (key === "@copyFromSection") {
      const start = value.lastIndexOf(",", offset) + 1;
      const next = value.indexOf(",", offset);
      return {
        propertyName: key,
        value: value.slice(start, next < 0 ? value.length : next).trim(),
      };
    }
    return { ...HoverDetectors.propertyInfo(key), value: HoverDetectors.valueToken(value, offset) };
  }

  private static propertyInfo(key: string): PropertyHoverInfo {
    const language = HoverDetectors.parseLanguageKey(key);
    return language
      ? { propertyName: key, originalName: language.baseName, isLanguageKey: true }
      : { propertyName: key };
  }

  public static parseLanguageKey(keyName: string): LanguageKeyInfo | null {
    const match = LANGUAGE_KEY_REGEX.exec(keyName);
    return match ? { fullName: keyName, baseName: match[1], languageCode: match[2] } : null;
  }

  public static getCurrentSection(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): string | null {
    return findNearestSection(document, position);
  }

  public static valueToken(value: string, offset: number): string {
    // Resolve the identifier under the pointer even inside nested call arguments.
    const isIdentifier = (index: number) =>
      index >= 0 && index < value.length && /[\w]/.test(value[index]);
    if (isIdentifier(offset)) {
      let start = offset;
      let end = offset + 1;
      while (isIdentifier(start - 1)) {
        start--;
      }
      while (isIdentifier(end)) {
        end++;
      }
      const word = value.slice(start, end);
      const namespace = /\b(self|game|memory)\.$/.exec(value.slice(0, start));
      return (namespace ? namespace[1] + "." : "") + word;
    }
    return value;
  }
}

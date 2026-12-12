import * as vscode from "vscode";
import { t } from "@/translationManager";
import { HoverDetectors } from "@/hoverProvider/detectors";
import { HoverCreators } from "@/hoverProvider/creators";
import { measurePerf } from "@/common/perfLogger";
import { getSectionType } from "@/common/matchRules";
import { sectionDefinitionLines, getDocumentSectionCache } from "@/common/sectionCache";
import {
  allowsSection,
  expressionValue,
  getValueContext,
  inQuotedString,
} from "@/valueComple/completionContext";

export class RustedWarfareHoverProvider implements vscode.HoverProvider {
  public provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): vscode.ProviderResult<vscode.Hover> {
    return measurePerf("hover.provide", () => {
      if (token.isCancellationRequested) {
        return null;
      }
      const currentSection = HoverDetectors.getCurrentSection(document, position);
      if (
        !currentSection &&
        !getDocumentSectionCache(document).multilineValueStarts.has(position.line)
      ) {
        return null;
      }
      const line = document.lineAt(position.line).text;
      if (currentSection && !allowsSection(document, getSectionType(currentSection))) {
        return null;
      }

      if (currentSection) {
        const header = HoverDetectors.checkHoverOnSectionName(line, position.character);
        if (header) {
          return HoverCreators.createSectionHover(header.sectionName);
        }

        const key = HoverDetectors.checkHoverOnPropertyName(line, position.character);
        if (key) {
          return HoverCreators.createPropertyHover(
            currentSection,
            key.propertyName,
            key.originalName,
          );
        }
      }

      const context = getValueContext(document, position);
      const expression = context && expressionValue(context);
      if (expression !== undefined) {
        if (inQuotedString(expression) || !/[\w]/.test(line.charAt(position.character))) {
          return null;
        }
        const word = HoverDetectors.valueToken(line, position.character);
        return HoverCreators.createLogicBooleanValueHover(word);
      }

      if (!currentSection) {
        return null;
      }
      const hit = HoverDetectors.checkHoverOnPropertyValue(line, position.character);
      if (!hit) {
        return null;
      }
      if (hit.propertyName === "@copyFromSection") {
        const lineNumber = sectionDefinitionLines(document, hit.value)[0];
        if (lineNumber !== undefined) {
          const markdown = new vscode.MarkdownString();
          markdown.appendCodeblock(document.lineAt(lineNumber).text, "ini");
          markdown.appendText(t("memory.variable.line", String(lineNumber + 1)));
          return new vscode.Hover(markdown);
        }
        return null;
      }
      return HoverCreators.createPropertyValueHover(
        document,
        position,
        currentSection,
        hit.propertyName,
        hit.value,
        hit.originalName,
      );
    });
  }
}

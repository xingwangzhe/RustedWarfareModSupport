import * as vscode from "vscode";
import { parseKvLineWithOffsets } from "@/common/kvLine";
import { sectionDefinitionLines, findNearestSection } from "@/common/sectionCache";
import { resolveModFile } from "@/common/imagePathResolver";

export class ReferenceDefinitionProvider implements vscode.DefinitionProvider {
  provideDefinition(document: vscode.TextDocument, position: vscode.Position): vscode.Location[] {
    const line = document.lineAt(position.line).text;
    const field = parseKvLineWithOffsets(line);
    if (!field || position.character < field.valueStart || position.character >= field.valueEnd) {
      return [];
    }
    const section = findNearestSection(document, position);
    if (!section) {
      return [];
    }
    const offset = position.character - field.valueStart;
    const value = field.kv.value;
    if (value[offset] === ",") {
      return [];
    }
    const start = value.lastIndexOf(",", offset) + 1;
    const end = value.indexOf(",", offset);
    const name = value.slice(start, end < 0 ? value.length : end).trim();
    const key = field.kv.key;
    if (section === "core" && key === "copyFrom") {
      const target = resolveModFile(name, document);
      return target
        ? [new vscode.Location(vscode.Uri.file(target), new vscode.Position(0, 0))]
        : [];
    }
    const isActionReference = key === "alsoTriggerAction" || key === "alsoQueueAction";
    if (key !== "@copyFromSection" && !isActionReference) {
      return [];
    }
    const names = isActionReference ? [`action_${name}`, `hiddenAction_${name}`] : [name];
    return names
      .flatMap((header) => sectionDefinitionLines(document, header))
      .sort((left, right) => left - right)
      .map((line) => new vscode.Location(document.uri, document.lineAt(line).range));
  }
}

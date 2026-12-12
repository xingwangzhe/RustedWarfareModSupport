import * as vscode from "vscode";
import { IniFoldingRangeProvider } from "@/IniFoldingProvider";
import { IniSectionSymbolProvider } from "@/Section";
import { GenericCompletionProvider, SectionNameCompletionProvider } from "@/completionProvider";
import { RustedWarfareHoverProvider } from "@/hoverProvider/hoverProvider";
import { MemoryDefinitionCompletionProvider } from "@/memory/MemoryDefinitionCompletionProvider";
import { MemoryValueCompletionProvider } from "@/memory/MemoryValueCompletionProvider";
import { ValueCompletionProvider } from "@/valueComple/valueCompletionProvider";
import { conservativeFormatIni } from "@/format/iniFormatter";
import { ReferenceDefinitionProvider } from "@/common/referenceDefinition";
import { registerModDiagnostics } from "@/common/modDiagnostics";

export function registerIniLanguageFeatures(): vscode.Disposable[] {
  const ini = { language: "ini" };
  const api = vscode.languages;
  return [
    registerModDiagnostics(),
    api.registerDocumentSymbolProvider(ini, new IniSectionSymbolProvider()),
    api.registerFoldingRangeProvider(ini, new IniFoldingRangeProvider()),
    api.registerDefinitionProvider(ini, new ReferenceDefinitionProvider()),
    api.registerCompletionItemProvider(ini, new GenericCompletionProvider(), "@", " "),
    api.registerCompletionItemProvider(
      ini,
      new ValueCompletionProvider(),
      "=",
      ":",
      " ",
      ",",
      ".",
      "(",
      "/",
    ),
    api.registerCompletionItemProvider(ini, new SectionNameCompletionProvider(), "["),
    api.registerCompletionItemProvider(ini, new MemoryDefinitionCompletionProvider(), "@", " "),
    api.registerCompletionItemProvider(ini, new MemoryValueCompletionProvider(), "m", "."),
    api.registerHoverProvider(ini, new RustedWarfareHoverProvider()),
    api.registerDocumentFormattingEditProvider(ini, {
      provideDocumentFormattingEdits(document) {
        const text = document.getText();
        const result = conservativeFormatIni(text);
        if (result === text) {
          return [];
        }
        return [
          vscode.TextEdit.replace(
            new vscode.Range(document.positionAt(0), document.positionAt(text.length)),
            result,
          ),
        ];
      },
    }),
  ];
}

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { getExtensionPath } from "@/common/extensionPaths";

let translations: Map<string, string> | undefined;

function loadTranslations(): Map<string, string> {
  const entries = new Map<string, string>();
  const root = getExtensionPath();
  if (!root) {
    return entries;
  }
  const directory = path.join(root, "translation");
  const locale = vscode.env.language;
  const files = new Set([
    "bundle.l10n.json",
    `bundle.l10n.${locale.split("-")[0]}.json`,
    `bundle.l10n.${locale}.json`,
  ]);
  for (const file of files) {
    const source = path.join(directory, file);
    if (existsSync(source)) {
      try {
        const data: Record<string, string> = JSON.parse(readFileSync(source, "utf8"));
        for (const [key, value] of Object.entries(data)) {
          entries.set(key, value);
        }
      } catch (error) {
        console.error("Invalid translation bundle", file, error);
      }
    }
  }
  translations = entries;
  return entries;
}

/** Schema entries may contain either a translation key or display-ready text. */
export function t(key: string, ...args: unknown[]): string {
  const bundle = translations ?? loadTranslations();
  const template = bundle.get(key) ?? bundle.get(key.replace(/\.description$/, "")) ?? key;
  if (!args.length) {
    return template;
  }
  return template.replace(/\{(\d+)\}/g, (match, index) =>
    Number(index) < args.length ? String(args[Number(index)]) : match,
  );
}

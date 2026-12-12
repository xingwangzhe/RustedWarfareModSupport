import * as vscode from "vscode";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { BaseValueCompletionProvider } from "@/valueComple/BaseValueCompletionProvider";
import { createImageMarkdownWithPath } from "@/common/imageHover";
import { findNearestModRoot } from "@/common/imagePathResolver";
import { IMAGE_EXTENSIONS } from "@/common/constants";
import { parseKvLineWithOffsets } from "@/common/kvLine";
import { tokenRange } from "@/valueComple/completionContext";

export class ImageValueCompletionProvider extends BaseValueCompletionProvider {
  protected async provideValueCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    property: string,
  ) {
    if (document.uri.scheme !== "file") {
      return [];
    }
    const prefix = document.lineAt(position.line).text.slice(0, position.character);
    const parsed = parseKvLineWithOffsets(prefix);
    if (!parsed) {
      return [];
    }
    const raw = prefix.slice(parsed.valueStart);
    const fileList = property === "copyFrom";
    const typed = (fileList ? raw.slice(raw.lastIndexOf(",") + 1) : raw)
      .trimStart()
      .replace(/^["']/, "");
    const start = prefix.length - typed.length;
    const rooted = /^ROOT:/i.test(typed);
    const docDir = path.dirname(document.fileName);
    const modRoot = findNearestModRoot(docDir);
    const partial = typed.replace(/^ROOT:[/\\]*/i, "").replaceAll("\\", "/");
    const slash = partial.lastIndexOf("/");
    const directory = partial.slice(0, slash + 1);
    const prefixName = partial.slice(slash + 1);
    if (path.isAbsolute(directory) || partial.includes(":")) {
      return [];
    }
    const folders = [];
    if (!rooted) {
      folders.push({ root: docDir, prefix: "" });
    }
    if (modRoot && (rooted || !typed)) {
      folders.push({ root: modRoot, prefix: "ROOT:" });
    }
    const range = tokenRange(document, position, start, /^[^\s,"']*/);
    const items = [];
    for (const folder of folders) {
      const dir = path.resolve(folder.root, directory);
      try {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
          const isFolder = entry.isDirectory();
          if (!isFolder) {
            if (!entry.isFile()) {
              continue;
            }
            const extension = path.extname(entry.name).toLowerCase();
            if (
              fileList
                ? ![".ini", ".template", ".txt"].includes(extension)
                : !IMAGE_EXTENSIONS.has(extension)
            ) {
              continue;
            }
          }
          if (!entry.name.toLowerCase().startsWith(prefixName.toLowerCase())) {
            continue;
          }
          const label = folder.prefix + directory + entry.name + (isFolder ? "/" : "");
          const item = new vscode.CompletionItem(
            label,
            isFolder ? vscode.CompletionItemKind.Folder : vscode.CompletionItemKind.File,
          );
          item.range = range;
          if (!isFolder && !fileList) {
            item.documentation =
              createImageMarkdownWithPath(path.join(dir, entry.name)) ?? undefined;
          }
          items.push(item);
        }
      } catch {
        // An incomplete directory or a directory removed since typing has no candidates.
      }
    }
    return items;
  }
}

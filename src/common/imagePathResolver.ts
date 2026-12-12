import * as fs from "node:fs";
import * as path from "node:path";
import type * as vscode from "vscode";

/** ROOT: belongs to the nearest mod manifest, including nested mods in one workspace. */
export function findNearestModRoot(startDir: string): string | null {
  for (let dir = startDir; ; dir = path.dirname(dir)) {
    if (fs.statSync(path.join(dir, "mod-info.txt"), { throwIfNoEntry: false })?.isFile()) {
      return dir;
    }
    if (dir === path.dirname(dir)) {
      return null;
    }
  }
}

/** Resolve local copyFrom and asset references; CORE: and SHARED: belong to the game. */
export function resolveModFile(candidate: string, document: vscode.TextDocument): string | null {
  const value = candidate
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .replaceAll("\\", "/");
  if (document.uri.scheme !== "file" || !value || value === "IGNORE") {
    return null;
  }
  const directory = path.dirname(document.fileName);
  let file: string;
  if (value.startsWith("ROOT:")) {
    const root = findNearestModRoot(directory);
    if (!root) {
      return null;
    }
    file = path.join(root, value.slice(5).replace(/^\/+/, ""));
  } else {
    if (/^[a-z]+:/i.test(value) || path.isAbsolute(value)) {
      return null;
    }
    file = path.resolve(directory, value);
  }
  return fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

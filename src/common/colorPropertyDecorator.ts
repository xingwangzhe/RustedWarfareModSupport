import * as vscode from "vscode";
import ColorDecoratorFactory from "@/common/colorDecorator";
import { parseKvLineWithOffsets } from "@/common/kvLine";
import { measurePerf } from "@/common/perfLogger";
import { getDocumentSectionCache } from "@/common/sectionCache";

type Property = NonNullable<ReturnType<typeof parseKvLineWithOffsets>> & { line: number };

interface VisibleProperties {
  document: vscode.TextDocument;
  version: number;
  ranges: readonly vscode.Range[];
  properties: Property[];
}

// Both decorators use the same parsed viewport, including for split editors.
const viewports = new WeakMap<vscode.TextEditor, VisibleProperties>();

function visibleProperties(editor: vscode.TextEditor): VisibleProperties {
  const { document, visibleRanges: ranges } = editor;
  const cached = viewports.get(editor);
  if (
    cached?.document === document &&
    cached.version === document.version &&
    cached.ranges.length === ranges.length &&
    ranges.every(
      (r, i) =>
        r.start.line === cached.ranges[i].start.line && r.end.line === cached.ranges[i].end.line,
    )
  ) {
    return cached;
  }

  const properties: Property[] = [];
  const { literalLines } = getDocumentSectionCache(document);
  let nextLine = 0;
  for (const range of ranges) {
    const end = Math.min(range.end.line, document.lineCount - 1);
    for (let line = Math.max(nextLine, range.start.line); line <= end; line++) {
      if (literalLines.has(line)) {
        continue;
      }
      const parsed = parseKvLineWithOffsets(document.lineAt(line).text);
      if (parsed?.kv.value) {
        properties.push({ ...parsed, line });
      }
    }
    nextLine = end + 1;
  }
  const viewport = { document, version: document.version, ranges, properties };
  viewports.set(editor, viewport);
  return viewport;
}

/** Batch edits and scrolls, and release decorations when an editor leaves the visible set. */
export function watchPropertyDecorations(
  label: string,
  apply: (editor: vscode.TextEditor, properties: readonly Property[]) => void,
  remove: (editor: vscode.TextEditor) => void,
): vscode.Disposable {
  const applied = new Map<vscode.TextEditor, VisibleProperties>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule() {
    if (timer !== undefined) {
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      void measurePerf(label, () => {
        const editors = vscode.window.visibleTextEditors.filter(
          (e) => e.document.languageId === "ini",
        );
        for (const editor of applied.keys()) {
          if (!editors.includes(editor)) {
            remove(editor);
            applied.delete(editor);
          }
        }
        for (const editor of editors) {
          const viewport = visibleProperties(editor);
          if (applied.get(editor) !== viewport) {
            apply(editor, viewport.properties);
            applied.set(editor, viewport);
          }
        }
      });
    }, 60);
  }
  const subscriptions = [
    vscode.window.onDidChangeVisibleTextEditors(schedule),
    vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor }) => {
      if (textEditor.document.languageId === "ini") {
        schedule();
      }
    }),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (
        contentChanges.length &&
        vscode.window.visibleTextEditors.some(
          (editor) => editor.document === document && document.languageId === "ini",
        )
      ) {
        schedule();
      }
    }),
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document.languageId === "ini" || applied.size) {
        schedule();
      }
    }),
  ];
  schedule();
  return {
    dispose() {
      clearTimeout(timer);
      subscriptions.forEach((subscription) => subscription.dispose());
      for (const editor of applied.keys()) {
        remove(editor);
      }
      applied.clear();
    },
  };
}

class ColorPropertyDecorator implements vscode.Disposable {
  private readonly factories = new Map<vscode.TextEditor, ColorDecoratorFactory>();
  private readonly watcher = watchPropertyDecorations(
    "decorator.colors",
    (editor, properties) => {
      const colors = new Map<string, vscode.Range[]>();
      for (const { kv, valueStart, valueEnd, line } of properties) {
        if (!/^#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})$/i.test(kv.value)) {
          continue;
        }
        const key = kv.value.toUpperCase();
        const range = new vscode.Range(line, valueStart, line, valueEnd);
        const existing = colors.get(key);
        if (existing) {
          existing.push(range);
        } else {
          colors.set(key, [range]);
        }
      }
      let factory = this.factories.get(editor);
      if (!factory) {
        factory = new ColorDecoratorFactory();
        this.factories.set(editor, factory);
      }
      factory.apply(editor, colors);
    },
    (editor) => {
      this.factories.get(editor)?.dispose();
      this.factories.delete(editor);
    },
  );

  dispose() {
    this.watcher.dispose();
  }
}

export default ColorPropertyDecorator;

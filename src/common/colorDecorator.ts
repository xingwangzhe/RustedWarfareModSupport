import * as vscode from "vscode";
import { parseHexColor, toRGBAString } from "@/common/colorUtils";

export default class ColorDecoratorFactory implements vscode.Disposable {
  private readonly types = new Map<string, vscode.TextEditorDecorationType>();

  apply(editor: vscode.TextEditor, colors: ReadonlyMap<string, vscode.Range[]>) {
    for (const [key, type] of this.types) {
      if (!colors.has(key)) {
        type.dispose();
        this.types.delete(key);
      }
    }
    for (const [key, ranges] of colors) {
      let type = this.types.get(key);
      if (!type) {
        const color = parseHexColor(key);
        if (!color) {
          continue;
        }
        type = vscode.window.createTextEditorDecorationType({
          color: toRGBAString(color),
          backgroundColor: toRGBAString({ ...color, a: 0.12 }),
          rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
        });
        this.types.set(key, type);
      }
      editor.setDecorations(type, ranges);
    }
  }

  dispose() {
    for (const type of this.types.values()) {
      type.dispose();
    }
    this.types.clear();
  }
}

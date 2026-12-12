import * as vscode from "vscode";

export function createImageDecoration(): vscode.TextEditorDecorationType {
  return vscode.window.createTextEditorDecorationType({
    after: { contentText: "    🖼️", color: "#95a5a6" },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
}

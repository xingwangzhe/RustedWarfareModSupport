import * as vscode from "vscode";
import { watchPropertyDecorations } from "@/common/colorPropertyDecorator";
import { IMAGE_EXTENSIONS } from "@/common/constants";
import { createImageDecoration } from "@/common/imageDecorator";

// Image-valued keys from the modding reference. Several numeric and Boolean keys
// (e.g. imageScale and image_applyTeamColors) also contain the word "image".
const IMAGE_KEYS = new Set([
  "image",
  "image_back",
  "image_shield",
  "image_wreak",
  "image_turret",
  "image_shadow",
  "icon_zoomed_out",
  "icon_build",
  "chargeeffectimage",
  "shadowimage",
  "beamimage",
  "beamimagestart",
  "beamimageend",
  "image_end",
  "image_end_shadow",
  "image_foot",
  "image_foot_shadow",
  "image_middle",
  "image_leg",
  "iconimage",
  "iconextraimage",
  "imageshadow",
  "thumbnail",
]);

function isImagePath(value: string): boolean {
  const dot = value.lastIndexOf(".");
  return dot >= 0 && IMAGE_EXTENSIONS.has(value.slice(dot).toLowerCase());
}

export class ImagePropertyDecorator implements vscode.Disposable {
  private readonly type = createImageDecoration();
  private readonly watcher = watchPropertyDecorations(
    "decorator.images",
    (editor, properties) => {
      const ranges: vscode.Range[] = [];
      for (const { kv, valueStart, valueEnd, line } of properties) {
        const key = kv.key.toLowerCase();
        if (key === "imagestack") {
          // Each comma-separated image may have a repeat count (roof.png*2).
          for (const item of kv.value.matchAll(/[^,]+/g)) {
            const path = item[0].trim().replace(/\s*\*\d+$/, "");
            if (isImagePath(path)) {
              const start = valueStart + item.index + item[0].length - item[0].trimStart().length;
              ranges.push(new vscode.Range(line, start, line, start + path.length));
            }
          }
        } else if (IMAGE_KEYS.has(key) && isImagePath(kv.value)) {
          ranges.push(new vscode.Range(line, valueStart, line, valueEnd));
        }
      }
      editor.setDecorations(this.type, ranges);
    },
    (editor) => {
      if (vscode.window.visibleTextEditors.includes(editor)) {
        editor.setDecorations(this.type, []);
      }
    },
  );

  dispose() {
    this.watcher.dispose();
    this.type.dispose();
  }
}

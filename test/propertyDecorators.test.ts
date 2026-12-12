import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import ColorPropertyDecorator from "@/common/colorPropertyDecorator";
import { ImagePropertyDecorator } from "@/common/imagePropertyDecorator";
import { initializePerfLogger } from "@/common/perfLogger";

function event<T>() {
  const listeners = new Set<(event: T) => void>();
  return {
    listen(listener: (event: T) => void) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    emit(event: T) {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

class Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
  constructor(line: number, start: number, endLine: number, end: number) {
    this.start = { line, character: start };
    this.end = { line: endLine, character: end };
  }
}

function editorFor(lines: string[], start = 0, end = lines.length - 1) {
  return {
    document: {
      version: 1,
      languageId: "ini",
      fileName: "/private/path.ini",
      lineCount: lines.length,
      lineAt: vi.fn((i: number) => ({ text: lines[i] })),
    },
    visibleRanges: [new Range(start, 0, end, 0)],
    setDecorations: vi.fn<(type: Type, ranges: Range[]) => void>(),
  };
}

type Editor = ReturnType<typeof editorFor>;
type Type = { options: vscode.DecorationRenderOptions; dispose: ReturnType<typeof vi.fn> };
const visible = event<Editor[]>(),
  scrolled = event<{ textEditor: Editor }>();
const opened = event<Editor["document"]>();
const changed = event<{ document: Editor["document"]; contentChanges: { text: string }[] }>();
const windowMock = {
  visibleTextEditors: [] as Editor[],
  onDidChangeVisibleTextEditors: visible.listen,
  onDidChangeTextEditorVisibleRanges: scrolled.listen,
  createTextEditorDecorationType: vi.fn((options: vscode.DecorationRenderOptions): Type => ({
    options,
    dispose: vi.fn(),
  })),
  createOutputChannel: vi.fn(),
};
let perfEnabled = false;
vi.mock("vscode", () => ({
  get window() {
    return windowMock;
  },
  get workspace() {
    return {
      onDidChangeTextDocument: changed.listen,
      onDidOpenTextDocument: opened.listen,
      getConfiguration: () => ({ get: () => perfEnabled }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
    };
  },
  get Range() {
    return Range;
  },
  DecorationRangeBehavior: { ClosedClosed: 1 },
}));
vi.mock("@/translationManager", () => ({ t: (key: string) => key }));

function start(editor: Editor) {
  windowMock.visibleTextEditors = [editor];
  const images = new ImagePropertyDecorator();
  const colors = new ColorPropertyDecorator();
  vi.runAllTimers();
  return [images, colors];
}

function edit(editor: Editor, text: string) {
  editor.document.version++;
  changed.emit({ document: editor.document, contentChanges: [{ text }] });
}

describe("property decorations", () => {
  let decorators: vscode.Disposable[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => {
    decorators.forEach((d) => d.dispose());
    decorators = [];
    windowMock.visibleTextEditors = [];
    perfEnabled = false;
    initializePerfLogger({ subscriptions: [] } as unknown as vscode.ExtensionContext);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("uses physical value ranges, ARGB alpha and the MCP image keys and stack syntax", () => {
    const lines = [
      "[graphics]",
      "  icon_build = ROOT:按钮/🌸.PNG  ",
      "shoot_light:  #80ff1100  ",
      "imageStack: floor.png,  roof.png*2",
      "thumbnail: tiny.webp",
      "color: #123456   # note",
      "image: wrong.png  # note",
      "imageScale: wrong.png",
      "description: a #FFFFFF in prose",
      "color: #12345",
      "image_shadow: AUTO",
      "[comment_examples]",
      "image: ignored.png",
      "[effect_flash]",
      'description: """',
      "color: #112233",
      '"""',
      "color: #112233",
      "image: hidden.png ; note",
      "#image: disabled.png",
    ];
    const editor = editorFor(lines);
    decorators = start(editor);
    const calls = editor.setDecorations.mock.calls;
    const images = calls.find(([type]) => type.options.after)?.[1] ?? [];
    expect(
      images.map((r) => [
        r.start.line,
        r.start.character,
        lines[r.start.line].slice(r.start.character, r.end.character),
      ]),
    ).toEqual([
      [1, 15, "ROOT:按钮/🌸.PNG"],
      [3, 12, "floor.png"],
      [3, 24, "roof.png"],
      [4, 11, "tiny.webp"],
    ]);
    const colors = calls.filter(([type]) => type.options.color);
    expect(colors.map(([type, ranges]) => [type.options.color, ranges])).toEqual([
      ["rgba(255, 17, 0, 0.502)", [new Range(2, 14, 2, 23)]],
      ["rgba(17, 34, 51, 1)", [new Range(17, 7, 17, 14)]],
    ]);
    expect(colors[0][0].options.backgroundColor).toBe("rgba(255, 17, 0, 0.12)");
  });

  it("decorates literals where declared and ignores pseudo sections and reference expressions", () => {
    const lines = [
      "[comment]",
      "image: ignored.png",
      "[template_]",
      "iconExtraImage: ROOT:base.png",
      "[action_variant]",
      "@copyFromSection: template_",
      "iconExtraColor: ${palette}",
      "isVisible: if self.tags(includes='#FF1100')",
      "iconExtraImage: IGNORE",
      "copyFrom: ROOT:other.template",
      "[comment_copy]",
      "iconExtraColor: #FF1100",
    ];
    const editor = editorFor(lines);
    decorators = start(editor);
    const calls = editor.setDecorations.mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual([new Range(3, 16, 3, lines[3].length)]);
  });

  it("coalesces edits, shares the viewport parse, clears stale images and reuses surviving color types", () => {
    const lines = Array<string>(5000).fill("name: value");
    lines[1] = "image: art.png";
    lines[2] = "color: #FF0000";
    const editor = editorFor(lines, 0, 9);
    decorators = start(editor);
    const [imageType, colorType] = windowMock.createTextEditorDecorationType.mock.results.map(
      (r) => r.value as Type,
    );
    editor.document.lineAt.mockClear();
    lines[1] = "image: NONE";
    edit(editor, "first");
    edit(editor, "second");
    expect(editor.document.lineAt).not.toHaveBeenCalled();
    vi.runAllTimers();
    // One shared section index plus ten visible properties for both decorators together.
    expect(editor.document.lineAt.mock.calls.length).toBeLessThanOrEqual(5010);
    expect(editor.setDecorations).toHaveBeenCalledWith(imageType, []);
    expect(colorType.dispose).not.toHaveBeenCalled();
    expect(windowMock.createTextEditorDecorationType).toHaveBeenCalledTimes(2);
    changed.emit({ document: editor.document, contentChanges: [] });
    editor.document.lineAt.mockClear();
    vi.runAllTimers();
    expect(editor.document.lineAt).not.toHaveBeenCalled();
    editor.visibleRanges = [new Range(100, 0, 109, 0)];
    scrolled.emit({ textEditor: editor });
    vi.runAllTimers();
    expect(editor.document.lineAt.mock.calls.length).toBeLessThanOrEqual(10);
    expect(colorType.dispose).toHaveBeenCalledOnce();
  });

  it("isolates split editors, drops hidden editors, and cancels pending work on dispose", () => {
    const lines = ["image: example.png", "color: #123456"];
    const first = editorFor(lines);
    decorators = start(first);
    const second = editorFor(lines);
    second.document = first.document;
    windowMock.visibleTextEditors = [first, second];
    visible.emit([first, second]);
    vi.runAllTimers();
    expect(second.setDecorations).toHaveBeenCalledTimes(2);
    windowMock.visibleTextEditors = [second];
    visible.emit([second]);
    vi.runAllTimers();
    const [firstColor] = first.setDecorations.mock.calls.find(([type]) => type.options.color)!;
    const [secondColor] = second.setDecorations.mock.calls.find(([type]) => type.options.color)!;
    expect(firstColor.dispose).toHaveBeenCalledOnce();
    expect(secondColor.dispose).not.toHaveBeenCalled();
    edit(second, "private");
    decorators.forEach((d) => d.dispose());
    decorators = [];
    second.setDecorations.mockClear();
    vi.runAllTimers();
    expect(second.setDecorations).not.toHaveBeenCalled();
    expect(secondColor.dispose).toHaveBeenCalledOnce();
  });

  it("emits only timing labels when perf logging is enabled", async () => {
    const logs = vi.spyOn(console, "log").mockImplementation(() => {});
    perfEnabled = true;
    initializePerfLogger({ subscriptions: [] } as unknown as vscode.ExtensionContext);
    const editor = editorFor(["image: private-sprite.png", "color: #EE99AA"]);
    decorators = start(editor);
    edit(editor, "private-edit");
    await vi.runAllTimersAsync();
    expect(logs.mock.calls.length).toBeGreaterThan(0);
    for (const call of logs.mock.calls) {
      expect(call).toEqual([
        expect.stringMatching(/^\[perf\] decorator\.(colors|images): [\d.]+ms$/),
      ]);
    }
    expect(windowMock.createOutputChannel).not.toHaveBeenCalled();
  });
});

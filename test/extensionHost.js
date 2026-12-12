import assert from "node:assert/strict";
import * as vscode from "vscode";
const { commands, workspace, window, Uri, Position } = vscode;

export async function run() {
  const root = workspace.workspaceFolders[0].uri;
  const extension = vscode.extensions.getExtension("xingwangzhe.rustedwarfaremodsupport");
  await extension.activate();

  async function open(name, text) {
    const uri = Uri.joinPath(root, name);
    await workspace.fs.createDirectory(Uri.joinPath(uri, ".."));
    await workspace.fs.writeFile(uri, Buffer.from(text));
    const doc = await workspace.openTextDocument(uri);
    await window.showTextDocument(doc);
    return doc;
  }
  async function complete(doc, line) {
    const result = await commands.executeCommand(
      "vscode.executeCompletionItemProvider",
      doc.uri,
      doc.lineAt(line).range.end,
    );
    return result.items
      .filter((item) => item.kind !== vscode.CompletionItemKind.Text)
      .map(({ label }) => (typeof label === "string" ? label : label.label));
  }

  const unit = await open(
    "unit.ini",
    "[core]\nname: demo\nmaxHp: 200\nma\n[hiddenAction_start]\nautoTriggerOnEvent: \n",
  );
  assert.equal(unit.languageId, "ini");
  assert.ok((await complete(unit, 3)).includes("maxHp"), "core property completion");
  assert.ok((await complete(unit, 5)).includes("created"), "hidden action event completion");
  const propertyDetails = await commands.executeCommand(
    "vscode.executeCompletionItemProvider",
    unit.uri,
    unit.lineAt(3).range.end,
    undefined,
    300,
  );
  const maxHp = propertyDetails.items.find((item) => item.label === "maxHp");
  assert.ok(maxHp?.documentation?.value.includes("maxHp"), "resolved property documentation");
  const hover = await commands.executeCommand(
    "vscode.executeHoverProvider",
    unit.uri,
    new Position(2, 2),
  );
  assert.ok(
    hover.some((h) => h.contents.some((c) => (c.value ?? c).includes("maxHp"))),
    "property documentation",
  );
  const symbols = await commands.executeCommand("vscode.executeDocumentSymbolProvider", unit.uri);
  assert.ok(
    symbols.some((s) => s.name === "core" && s.children.some((k) => k.name === "maxHp")),
    "outline children",
  );
  const folds = await commands.executeCommand("vscode.executeFoldingRangeProvider", unit.uri);
  assert.ok(
    folds.some((f) => f.start === 0 && f.end === 3),
    "section fold bounds",
  );

  const template = await open("base.template", "[graphics]\nimage: base.png\n");
  assert.equal(template.languageId, "ini");
  const manifest = await open("mod-info.txt", "[mod]\ntitle: Example\n");
  assert.equal(manifest.languageId, "ini");
  const manifestKeys = await complete(manifest, 2);
  assert.ok(
    manifestKeys.includes("thumbnail") && !manifestKeys.includes("sourceFolder"),
    "mod schema",
  );
  const music = await open("soundtrack/mod-info.txt", "[music]\n");
  assert.ok((await complete(music, 1)).includes("sourceFolder"), "music schema");

  const linked = await open(
    "units/linked.ini",
    [
      "[core]",
      "copyFrom: ROOT:base.template",
      "@memory score:float",
      "[template_base]",
      "text: example",
      "[hiddenAction_run]",
      "@copyFromSection: template_base",
      "alsoTriggerAction: run",
      "autoTrigger: if memory.",
      "displayType= ",
    ].join("\n"),
  );
  const definitions = (line, column) =>
    commands.executeCommand(
      "vscode.executeDefinitionProvider",
      linked.uri,
      new Position(line, column),
    );
  assert.ok(
    (await definitions(1, 16)).some(
      (d) => (d.uri ?? d.targetUri).toString() === template.uri.toString(),
    ),
    "ROOT: template definition",
  );
  assert.ok(
    (await definitions(6, 22)).some((d) => (d.range ?? d.targetRange).start.line === 3),
    "section definition",
  );
  assert.ok(
    (await definitions(7, 20)).some((d) => (d.range ?? d.targetRange).start.line === 5),
    "action definition",
  );
  assert.ok((await complete(linked, 8)).includes("score"), "memory member completion");
  assert.ok(
    (await complete(linked, 9)).includes("infoOnlyStockpile"),
    "MCP enumerated value after equals",
  );
  const formatDoc = await open(
    "format.template",
    '[core]\nmaxHp:200\n\ndisplayDescription: """\n[not_a_section]\na  =  b\n"""\n',
  );
  const edits = await commands.executeCommand(
    "vscode.executeFormatDocumentProvider",
    formatDoc.uri,
    { tabSize: 2, insertSpaces: true },
  );
  const edit = new vscode.WorkspaceEdit();
  edit.set(formatDoc.uri, edits);
  assert.ok(await workspace.applyEdit(edit));
  assert.equal(
    formatDoc.getText(),
    '[core]\nmaxHp: 200\n\ndisplayDescription: """\n[not_a_section]\na  =  b\n"""\n',
  );
  const directiveDoc = await open("unit-directives.template", "[template_common]\n@copy\n");
  assert.ok(
    (await complete(directiveDoc, 1)).includes("@copyFromSection"),
    "template inheritance directive",
  );
  const events = await commands.executeCommand(
    "vscode.executeCompletionItemProvider",
    unit.uri,
    unit.lineAt(5).range.end,
  );
  const cancelEvent = events.items.find(
    (item) => typeof item.label === "string" && item.label.startsWith("queueItemCancelled("),
  );
  assert.ok(
    cancelEvent?.insertText?.value.startsWith("queueItemCancelled("),
    "tagged cancellation snippet",
  );

  const invalid = await open(
    "invalid.template",
    "[movement]\nmovementType: FLYING\n[core]\nmaxHp：200\n",
  );
  async function diagnosticsAt(doc, expected) {
    const deadline = Date.now() + 5000;
    do {
      const actual = vscode.languages
        .getDiagnostics(doc.uri)
        .filter((d) => d.source === "Rusted Warfare")
        .map((d) => d.code)
        .sort();
      if (JSON.stringify(actual) === JSON.stringify(expected)) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    } while (Date.now() < deadline);
    assert.fail(
      "Unexpected diagnostics: " + JSON.stringify(vscode.languages.getDiagnostics(doc.uri)),
    );
  }
  await diagnosticsAt(invalid, ["E02", "E08"]);
  const repair = new vscode.WorkspaceEdit();
  repair.replace(
    invalid.uri,
    new vscode.Range(invalid.positionAt(0), invalid.positionAt(invalid.getText().length)),
    "[movement]\nmovementType: AIR\n[core]\nmaxHp: 200\n",
  );
  await workspace.applyEdit(repair);
  await diagnosticsAt(invalid, []);
  const tokens = await commands.executeCommand("_workbench.captureSyntaxTokens", unit.uri);
  assert.ok(
    tokens.some(
      (token) => token.c === "core" && JSON.stringify(token).includes("entity.name.section"),
    ),
    "editor applied Rusted Warfare grammar",
  );
  console.log("TOKEN PASS", tokens.find((token) => token.c === "core")?.t);
  const custom = await open("custom.rwunit", "[core]\nmaxHp: 100\n");
  const current = workspace.textDocuments.find((d) => d.uri.toString() === custom.uri.toString());
  assert.equal(current?.languageId, "ini", "configured suffix recognized");
  console.log(
    "HOST PASS",
    vscode.version,
    "activation, completions, hover, symbols, folding, file recognition",
  );
}

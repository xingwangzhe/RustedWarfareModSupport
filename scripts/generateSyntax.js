// Generate the TextMate grammar from the extension's bundled schema.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const outputPath = fileURLToPath(new URL("../syntaxes/ini.tmLanguage.json", import.meta.url));
const include = (rule) => ({ include: "#" + rule });
const scope = (name) => ({ name });
const match = (regex, name) => ({ match: regex, name });
const rule = (...patterns) => ({ patterns });
const keyScope = "variable.other.key.ini";
const separator = scope("punctuation.separator.keyvalue.ini");
const memoryType = "(?:boolean|bool|float|number|unit|string|text)";
const number = "(?<![\\w.])[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
const identifier = "[\\w.-]+";

function alternatives(names) {
  return [...new Set(names)]
    .sort()
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
}

function keyValue(key, ...patterns) {
  return {
    begin: `^[ \\t]*(${key})[ \\t]*([:=])`,
    beginCaptures: { 1: scope(keyScope), 2: separator },
    end: "$",
    name: "meta.key-value.ini",
    patterns: [include("ignoreValue"), multiline(...patterns), ...patterns],
  };
}

function sectionPattern(type, family, suffix = "") {
  // Keep indentation out of the section scope. Capture each delimiter separately.
  return {
    match: `^[ \\t]*((\\[)[ \\t]*(${family})${suffix}[ \\t]*(\\]))[ \\t]*$`,
    captures: {
      1: scope(`entity.name.section.${type}.ini`),
      2: scope("punctuation.definition.section.begin.ini"),
      3: scope(
        type === "generic"
          ? "variable.other.section.generic.ini"
          : `keyword.control.section.${type}.ini`,
      ),
      ...(suffix
        ? {
            4: scope("punctuation.separator.section.ini"),
            5: scope(`variable.parameter.section.${type}.ini`),
          }
        : {}),
      [suffix ? 6 : 4]: scope("punctuation.definition.section.end.ini"),
    },
  };
}

function interpolation(begin, name, boundary, ...patterns) {
  return {
    begin,
    end: boundary + "|\\}",
    name,
    beginCaptures: { 0: scope("punctuation.section.interpolation.begin.ini") },
    endCaptures: { 0: scope("punctuation.section.interpolation.end.ini") },
    patterns,
  };
}

function quoted(quote, style, boundary = "$", expressions = "interpolations") {
  return {
    begin: `(?<!\\w)${quote}`,
    end: boundary + "|" + quote,
    name: `string.quoted.${style}.ini`,
    patterns: [match("\\\\.", "constant.character.escape.ini"), include(expressions)],
  };
}

function multiline(...patterns) {
  return {
    begin: '"""',
    end: '"""',
    name: "string.quoted.triple.ini",
    patterns: [include("blockInterpolations"), include("blockStrings"), ...patterns],
  };
}

// A triple-quoted value spans physical lines. Even inside an unfinished
// expression or string, its closing delimiter returns control to the next key.
const blockBoundary = '(?=""")';
function interpolations(boundary, nested, strings) {
  return rule(
    interpolation(
      "\\$\\{",
      "variable.other.placeholder.ini",
      boundary,
      match("\\b(?:sqrt|int|sin|cos)(?=\\s*\\()", "support.function.math.logic.ini"),
      include("numeric"),
      match("[-+/*^]", "keyword.operator.arithmetic.logic.ini"),
      match("\\b[[:alpha:]_]\\w*(?:\\.\\w+)?", "variable.other.template.ini"),
    ),
    interpolation(
      "%\\{",
      "meta.interpolation.runtime.ini",
      boundary,
      include(nested),
      include(strings),
      include("interpolationMath"),
      include("logicExpression"),
    ),
  );
}

function readData(file) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8")).data;
}

export default class SyntaxGenerator {
  generateCompleteSyntax() {
    const fixedSections = {
      core: "core",
      graphics: "standard",
      attack: "standard",
      movement: "standard",
      ai: "standard",
      mod: "standard",
      music: "standard",
    };
    const sectionPatterns = Object.entries(fixedSections).map(([name, type]) =>
      sectionPattern(type, name),
    );
    for (const { name } of readData("sections.json")) {
      if (
        Object.hasOwn(fixedSections, name) ||
        [
          "mod-info",
          "prices",
          "logicBoolean",
          "spawnUnits",
          "spawnProjectiles",
          "comment",
        ].includes(name)
      ) {
        continue;
      }
      // The MCP section table uses numbered limbs. Its inheritance guide also
      // shows [template_] as a reusable section with an empty suffix.
      let suffix = "[^\\[\\]\\n]+?";
      if (name === "leg" || name === "arm") {
        suffix = "\\d+";
      } else if (name === "template") {
        suffix = "[^\\[\\]\\n]*?";
      }
      sectionPatterns.push(sectionPattern(name, name, `(_)(${suffix})`));
    }
    sectionPatterns.push(sectionPattern("generic", "[^\\[\\]\\n]+?"));

    // Enum words often double as plain text, unit names or member names.
    // Only attach a value table to the keys that consume it.
    const enumKeys = [];
    const specialTables = new Set([
      "bool",
      "logicboolean",
      "Prices_Resources",
      "spawnUnits",
      "spawnProjectiles",
    ]);
    for (const file of fs.readdirSync(path.join(dataDir, "value")).sort()) {
      const key = path.basename(file, ".json");
      if (!file.endsWith(".json") || specialTables.has(key)) {
        continue;
      }
      // Some schema entries include the argument example in the event name.
      const names = readData("value/" + file).map((item) => item.name.split("(")[0]);
      enumKeys.push(
        keyValue(
          key,
          match(`\\b(?:${alternatives(names)})\\b`, `constant.language.enum.${key}.ini`),
          include("valueContent"),
        ),
      );
    }

    const logicEntries = readData("value/logicboolean.json");
    const functions = ["memory", "playerName", "teamName", "debugPassthrough"];
    const members = ["size", "isFlying", "flying", "underwater"];
    const references = ["self", "game", "index", "null"];
    for (const { name, type } of logicEntries) {
      const call = /^(?:self\.|game\.|memory\.NAME\.)?(\w+)\(/.exec(name);
      if (call) {
        functions.push(call[1]);
      }
      const member = /^(?:self|game)\.(\w+)/.exec(name);
      if (member) {
        members.push(member[1]);
      }
      if (/unit|marker/.test(type) && /^\w+$/.test(name)) {
        references.push(name);
        functions.push(name);
      }
    }
    const logic = include("logicExpression");
    const expressions = include("interpolations");
    const resourceKeys = new Set();
    for (const file of fs.readdirSync(path.join(dataDir, "sections")).sort()) {
      if (!file.endsWith(".json")) {
        continue;
      }
      for (const { name, type } of readData("sections/" + file)) {
        if (/price|resources/i.test(type) && /^\w+$/.test(name)) {
          resourceKeys.add(name);
        }
      }
    }
    const resourceNames = readData("value/Prices_Resources.json")
      .map((entry) => entry.name)
      .filter((name) => name !== "X");
    const textKeys =
      "(?:text|textPostFix|description|displayText|displayDescription|displayName(?:Short)?|title|isLocked(?:Alt2?)?Message|cannotPlaceMessage|builtFrom_\\d+_(?:isLockedMessage|tooltip)|showMessageTo(?:Player|AllPlayers|AllEnemyPlayers)|debugMessage)(?:_[A-Za-z][\\w-]*)?";
    const spawnOptions = (table) => {
      const names = readData(`value/${table}.json`).map((entry) => entry.name);
      return match(`\\b(?:${alternatives(names)})(?=\\s*=)`, "variable.parameter.spawn.ini");
    };
    return {
      name: "RustedWarfare INI",
      scopeName: "source.ini",
      patterns: [
        include("comment"),
        include("multilineComment"),
        include("commentSection"),
        include("section"),
        include("memoryDefinition"),
        include("templateKey"),
        include("keyvalue"),
      ],
      repository: {
        comment: {
          match: "^[ \\t]*(#.*)$",
          captures: { 1: scope("comment.line.number-sign.ini") },
        },
        multilineComment: {
          begin: '^[ \\t]*"""',
          end: '"""',
          name: "comment.block.ini",
        },
        commentSection: {
          begin: "^[ \\t]*\\[[ \\t]*comment_[^\\[\\]\\n]*\\][ \\t]*$",
          end: "(?=^[ \\t]*\\[[^\\[\\]\\n]+\\][ \\t]*$)",
          name: "comment.block.section.ini",
          contentName: "comment.block.content.ini",
          patterns: [include("comment"), { begin: '"""', end: '"""', name: "comment.block.ini" }],
        },
        section: rule(...sectionPatterns),
        memoryDefinition: {
          match: `^[ \\t]*(@memory)\\s+(\\w+)\\s*([:=])\\s*(${memoryType})\\b(\\[\\])?`,
          captures: {
            1: scope("keyword.control.template.ini"),
            2: scope("variable.other.memory.name.ini"),
            3: separator,
            4: scope("storage.type.memory.type.ini"),
            5: scope("storage.modifier.memory.array.ini"),
          },
        },
        templateKey: rule(
          {
            begin: "^[ \\t]*(@(?:global|define))\\s+([[:alpha:]_]\\w*)\\s*([:=])",
            beginCaptures: {
              1: scope("keyword.control.template.ini"),
              2: scope("variable.other.definition.ini"),
              3: separator,
            },
            end: "$",
            patterns: [include("valueTypes")],
          },
          {
            begin: "^[ \\t]*(@copyFromSection)\\s*([:=])",
            beginCaptures: { 1: scope("keyword.control.template.ini"), 2: separator },
            end: "$",
            patterns: [match("[\\w.-]+", "variable.parameter.template.ini")],
          },
          {
            begin: "^[ \\t]*(@copyFrom_skipThisSection)\\s*([:=])",
            beginCaptures: { 1: scope("keyword.control.template.ini"), 2: separator },
            end: "$",
            patterns: [include("boolean")],
          },
        ),
        keyvalue: rule(
          keyValue(textKeys, expressions, quoted('"', "double"), quoted("'", "single")),
          keyValue(
            "defineUnitMemory",
            {
              match: `\\b(${memoryType})\\b(\\[\\])?\\s+(\\w+)`,
              captures: {
                1: scope("storage.type.memory.type.ini"),
                2: scope("storage.modifier.memory.array.ini"),
                3: scope("variable.other.memory.name.ini"),
              },
            },
            include("valueContent"),
          ),
          ...enumKeys,
          keyValue(
            alternatives(resourceKeys),
            match(
              `\\b(?:${alternatives(resourceNames)})(?=\\s*[-+:=])`,
              "constant.language.enum.Prices_Resources.ini",
            ),
            include("valueContent"),
          ),
          keyValue(
            "spawnUnits|unitsSpawnedOnDeath|spawnUnit",
            spawnOptions("spawnUnits"),
            include("valueContent"),
          ),
          keyValue(
            "spawnProjectiles(?:OnEndOfLife|OnExplode|OnCreate)?",
            spawnOptions("spawnProjectiles"),
            include("valueContent"),
          ),
          keyValue(identifier, include("valueContent")),
        ),
        ignoreValue: {
          match: "\\G[ \\t]*(IGNORE)[ \\t]*$",
          captures: { 1: scope("constant.language.ignore.ini") },
        },
        valueTypes: rule(multiline(include("valueContent")), include("valueContent")),
        valueContent: rule(
          expressions,
          include("filePath"),
          match(
            "#(?:[a-fA-F0-9]{8}|[a-fA-F0-9]{6}|[a-fA-F0-9]{4}|[a-fA-F0-9]{3})\\b",
            "constant.other.color.hex.ini",
          ),
          logic,
        ),
        filePath: match(
          "(?<![\\w.])(?:ROOT:|CORE:|SHARED:)?(?:\\.{1,2}/|/)?[\\w./-]+\\.(?i:ini|txt|template|png|jpg|jpeg|ogg|wav|mp3)\\b",
          "string.other.filepath.ini",
        ),
        interpolations: interpolations("$", "interpolations", "strings"),
        blockInterpolations: interpolations(blockBoundary, "blockInterpolations", "blockStrings"),
        strings: rule(quoted('"', "double"), quoted("'", "single")),
        blockStrings: rule(
          quoted('"', "double", blockBoundary, "blockInterpolations"),
          quoted("'", "single", blockBoundary, "blockInterpolations"),
        ),
        interpolationMath: rule(
          match("\\b(?:sqrt|tan)(?=\\s*\\()", "support.function.math.logic.ini"),
          match("\\^", "keyword.operator.arithmetic.logic.ini"),
        ),
        boolean: match("\\b(?i:true|false)\\b", "constant.language.boolean.ini"),
        numeric: match(`${number}\\b|\\b(?:NaN|Infinity)\\b`, "constant.numeric.ini"),
        logicExpression: rule(
          include("strings"),
          match(`${number}(?:ms|s)\\b`, "constant.numeric.time.ini"),
          include("numeric"),
          include("boolean"),
          match("\\b(?i:if)\\b", "keyword.control.conditional.ini"),
          match("\\b(?i:and|or|not)\\b", "keyword.operator.logical.logic.ini"),
          match("\\b(?:memory|resource)\\.\\w+", "variable.language.logic.ini"),
          match(`\\b(?i:${alternatives(functions)})(?=\\s*\\()`, "support.function.logic.ini"),
          match(`\\b(?i:${alternatives(references)})\\b`, "variable.language.logic.ini"),
          match(`(?<=\\.)(?i:${alternatives(members)})\\b`, "variable.other.property.logic.ini"),
          match("<=|>=|==|!=|[<>=]", "keyword.operator.comparison.logic.ini"),
          match("[-+/*%]", "keyword.operator.arithmetic.logic.ini"),
        ),
      },
    };
  }

  generate() {
    const syntax = this.generateCompleteSyntax();
    fs.writeFileSync(outputPath, JSON.stringify(syntax, null, 2) + "\n");
    console.log(`Generated ${outputPath}`);
    return syntax;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  new SyntaxGenerator().generate();
}

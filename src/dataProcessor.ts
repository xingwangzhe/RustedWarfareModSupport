import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { matchBaseSection } from "@/common/matchRules";
import { getExtensionPath } from "@/common/extensionPaths";
import type { SectionProperty } from "@/common/types";

interface SectionSchema {
  properties: SectionProperty[];
  byName: Map<string, SectionProperty>;
}

// The installed schemas and host locale are fixed for the lifetime of an extension host.
let schemas: Map<string, SectionSchema> | undefined;
function loadSchemas(): Map<string, SectionSchema> {
  if (schemas) {
    return schemas;
  }
  const root = getExtensionPath();
  const result = new Map<string, SectionSchema>();
  if (!root) {
    return result;
  }
  const directory = path.join(root, "data", "sections");
  const directives: SectionProperty[] = JSON.parse(
    fs.readFileSync(path.join(root, "data", "unit-directives.json"), "utf8"),
  ).data;
  function schema(fields: SectionProperty[]): SectionSchema {
    const byName = new Map(fields.map((prop) => [prop.name, prop]));
    return { properties: [...byName.values()], byName };
  }
  result.set("template", schema(directives));
  for (const dir of [directory, path.join(directory, vscode.env.language)]) {
    if (!fs.existsSync(dir)) {
      continue;
    }
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".json")) {
        continue;
      }
      try {
        const { data, name } = JSON.parse(fs.readFileSync(path.join(dir, file.name), "utf8")) as {
          data: SectionProperty[];
          name?: string;
        };
        const family = path.basename(file.name, ".json");
        const definition = schema(
          family === "mod" || family === "music" ? data : [...directives, ...data],
        );
        result.set(family, definition);
        if (name) {
          result.set(name, definition);
        }
      } catch (error) {
        console.error("Invalid section schema", file.name, error);
      }
    }
  }
  schemas = result;
  return result;
}

export function getSectionProperties(sectionName: string): SectionProperty[] {
  return loadSchemas().get(matchBaseSection(sectionName))?.properties ?? [];
}

export function getSectionPropertyMap(sectionName: string): Map<string, SectionProperty> | null {
  return loadSchemas().get(matchBaseSection(sectionName))?.byName ?? null;
}

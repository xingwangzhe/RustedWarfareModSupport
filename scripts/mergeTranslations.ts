import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const translationDir = join(import.meta.dirname, "..", "translation");
const locales = [
  "en",
  "zh-cn",
  "zh-tw",
  "zh-hk",
  "ja",
  "ko",
  "de",
  "fr",
  "es",
  "it",
  "pt",
  "uk",
  "ru",
  "ar",
];

function buildBundle(locale: string) {
  const directory = join(translationDir, locale);
  const messages = new Map<string, string>();

  // Preserve last-file-wins precedence using a filesystem-independent order.
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort();
  for (const name of files) {
    const path = join(directory, name);
    const source = readFileSync(path, "utf8");
    let fragment: unknown;
    try {
      fragment = JSON.parse(source);
    } catch (error) {
      throw new Error(`Invalid JSON in ${path}: ${error instanceof Error ? error.message : error}`);
    }
    if (fragment === null || typeof fragment !== "object" || Array.isArray(fragment)) {
      throw new Error(`Expected a translation dictionary in ${path}`);
    }
    for (const [key, value] of Object.entries(fragment)) {
      if (typeof value !== "string") {
        throw new Error(`Expected a string for ${JSON.stringify(key)} in ${path}`);
      }
      messages.set(key, value);
    }
  }
  if (!messages.size) {
    throw new Error(`No translations found in ${directory}`);
  }

  // Sort by code unit, independent of the machine's locale or fragment layout.
  const ordered = Object.fromEntries(
    [...messages.keys()].sort().map((key) => [key, messages.get(key)]),
  );
  const filename = locale === "en" ? "bundle.l10n.json" : `bundle.l10n.${locale}.json`;
  return { path: join(translationDir, filename), content: JSON.stringify(ordered, null, 2) + "\n" };
}

function writeBundle({ path, content }: ReturnType<typeof buildBundle>) {
  if (existsSync(path) && readFileSync(path, "utf8") === content) {
    return;
  }
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

try {
  // Validate every locale before replacing any existing dictionary.
  const bundles = locales.map(buildBundle);
  bundles.forEach(writeBundle);
  console.log(`Built ${bundles.length} translation bundles.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

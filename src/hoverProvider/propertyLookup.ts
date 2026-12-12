import { getSectionPropertyMap } from "@/dataProcessor";

export function lookupHoverProperty(section: string, key: string, localizedBase?: string) {
  const properties = getSectionPropertyMap(section);
  if (!properties) {
    return undefined;
  }
  const family = key
    .replace(/^(builtFrom_)\d+_/, "$1{NUM}_")
    .replace(/^mutator\d+_/, "mutatorX_")
    .replace(/^@memory\s+.+$/, "@memory");
  return (
    properties.get(key) ??
    properties.get(family) ??
    (localizedBase
      ? (properties.get(localizedBase + "_{LANG}") ?? properties.get(localizedBase))
      : undefined)
  );
}

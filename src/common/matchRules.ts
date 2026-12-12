// Section names in sections.json and property filenames differ for some families.
export type Rule = { test: (n: string) => boolean; base: string };

const namedSection =
  /^(global_resource|canBuild|turret|projectile|attachment|action|hiddenAction|effect|animation|leg|arm|resource|decal|placementRule|comment|template)_/;

export function getSectionType(name: string): string {
  return namedSection.exec(name)?.[1] ?? name;
}

export function matchBaseSection(name: string): string {
  const type = getSectionType(name);
  if (type === "leg" || type === "arm") {
    return "leg_arm";
  }
  if (type === "hiddenAction") {
    return "action";
  }
  return type;
}

export function isBaseSection(name: string, base: string): boolean {
  return matchBaseSection(name) === base;
}

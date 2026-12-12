import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface CatalogEntry {
  name: string;
  type?: string;
  example?: string;
}

const root = new URL("../data/", import.meta.url);
function entries(file: string): CatalogEntry[] {
  return JSON.parse(readFileSync(new URL(file, root), "utf8")).data;
}

function names(file: string): string[] {
  return entries(file).map((entry) => entry.name);
}

describe("completion catalogs", () => {
  it("offers each property and value only once in its catalog", () => {
    for (const dir of ["sections", "value"]) {
      for (const file of readdirSync(new URL(dir + "/", root))) {
        if (!file.endsWith(".json")) {
          continue;
        }
        const labels = names(dir + "/" + file);
        expect(new Set(labels).size, file).toBe(labels.length);
        if (dir === "sections") {
          for (const label of labels) {
            expect(label, file).not.toMatch(/[:=/]/);
          }
        }
      }
    }
  });

  it("keeps the two manifest sections distinct and covers the legacy manifest fields", () => {
    const mod = names("sections/mod.json");
    const music = names("sections/music.json");
    expect(names("sections.json")).toEqual(expect.arrayContaining(["mod", "music"]));
    expect(names("sections.json")).not.toContain("mod-info");
    expect(mod).toEqual(
      expect.arrayContaining(["title", "description", "minVersion", "thumbnail"]),
    );
    expect(music).toEqual(
      expect.arrayContaining([
        "sourceFolder",
        "whenUsingUnitsFromThisMod_playExclusively",
        "addToNormalPlaylist",
      ]),
    );
    expect(music.filter((name) => mod.includes(name))).toEqual([]);
    expect([...mod, ...music]).toEqual(expect.arrayContaining(names("mod-info.json")));
  });

  it("keeps value catalogs out of section and spawn-parameter suggestions", () => {
    const sections = names("sections.json");
    expect(sections).toEqual(expect.arrayContaining(["comment", "template"]));
    for (const value of ["spawnUnits", "spawnProjectiles", "logicBoolean", "prices"]) {
      expect(sections).not.toContain(value);
    }
    const parameters = names("value/spawnUnits.json");
    expect(parameters).toContain("techLevel");
    expect(parameters).not.toContain("zoneMarker");
    expect(parameters).not.toContain("damagingBorder");
  });

  it("distinguishes file inheritance from section inheritance", () => {
    const directives = entries("unit-directives.json");
    expect(directives).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "@copyFromSection", type: "section ref" }),
        expect.objectContaining({ name: "@copyFrom_skipThisSection", type: "bool" }),
      ]),
    );
    expect(names("sections/core.json")).toContain("copyFrom");
    for (const section of ["mod", "music"]) {
      expect(names("sections/" + section + ".json")).not.toContain("copyFrom");
    }
  });

  it("distinguishes runtime references and functions from math interpolation", () => {
    const functions = names("value/logicboolean.json");
    expect(functions).toEqual(
      expect.arrayContaining([
        "eventSource",
        "nullUnit",
        "null",
        "memory.NAME.get(index)",
        "squareRoot(num)",
        "debugPassthrough(bool)",
      ]),
    );
    expect(functions.some((name) => /^(?:sqrt|tan|floor|abs)\(/.test(name))).toBe(false);
  });

  it("offers all unfiltered events alongside optional tag filters", () => {
    const events = entries("value/autoTriggerOnEvent.json");
    const plain = events.map((item) => item.name).filter((name) => !name.includes("("));
    const expected = [
      "created",
      "completeAndActive",
      "destroyed",
      "killedAnyUnit",
      "queuedUnitFinished",
      "queueItemAdded",
      "queueItemCancelled",
      "teleported",
      "touchTargetSuccess",
      "newWaypointGivenByPlayer",
      "teamChanged",
      "transportingNewUnit",
      "transportUnloadedOrRemovedUnit",
      "tookDamage",
      "enteredTransport",
      "leftTransport",
      "newMessage",
      "attachmentRemoved",
    ];
    expect(plain.sort()).toEqual(expected.sort());
    for (const [event, filter] of [
      ["queueItemAdded", "withActionTag"],
      ["queueItemCancelled", "withActionTag"],
      ["tookDamage", "withTag"],
      ["newMessage", "withTag"],
    ]) {
      const filtered = events.find((row) => row.name === event + "(" + filter + '="#")');
      expect(filtered?.example).toContain("autoTriggerOnEvent: " + event + "(" + filter + "=");
    }
  });

  it("uses the game movement enum in transport and terrain restrictions", () => {
    const movement = [
      "AIR",
      "BUILDING",
      "HOVER",
      "LAND",
      "NONE",
      "OVER_CLIFF",
      "OVER_CLIFF_WATER",
      "WATER",
    ];
    for (const key of [
      "movementType",
      "transportUnitsRequireMovementType",
      "fireTurretXAtGround_onlyOverPassableTileOf",
    ]) {
      const rows = entries("value/" + key + ".json");
      expect(rows.map((row) => row.name).sort()).toEqual(movement);
      for (const row of rows) {
        expect(row.example).toBe(key + ": " + row.name);
      }
    }
  });

  it("uses the display and decal layer enum spellings from the MCP linter", () => {
    expect(names("value/displayType.json").sort()).toEqual([
      "action",
      "building",
      "infoOnly",
      "infoOnlyNoBox",
      "infoOnlyStockpile",
      "none",
      "queueUnit",
      "rally",
      "upgrade",
    ]);
    expect(names("value/layer.json").sort()).toEqual([
      "afterBody",
      "beforeBody",
      "beforeUI",
      "inactive",
      "onTop",
      "shadow",
    ]);
  });

  it("offers localized property names with directly insertable examples", () => {
    for (const [section, name] of [
      ["core", "displayText_zh"],
      ["core", "displayDescription_zh"],
      ["action", "showMessageToAllPlayers_zh"],
      ["canBuild", "isLockedMessage_zh"],
      ["placementRule", "cannotPlaceMessage_zh"],
      ["global_resource", "displayName_zh"],
    ]) {
      const row = entries("sections/" + section + ".json").find((entry) => entry.name === name);
      expect(row?.example).toMatch(new RegExp("^" + name + ": .+"));
    }
  });
});

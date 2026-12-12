import * as vscode from "vscode";
import { BoolValueCompletionProvider } from "@/valueComple/BoolValueCompletionProvider";
import { UnitSpawnCompletionProvider } from "@/valueComple/UnitSpawnCompletionProvider";
import { logicCompletions } from "@/valueComple/LogicBooleanValueCompletionProvider";
import { MovementTypeValueCompletionProvider } from "@/valueComple/MovementTypeValueCompletionProvider";
import { ImageValueCompletionProvider } from "@/valueComple/ImageValueCompletionProvider";
import { AutoTriggerOnEventValueCompletionProvider } from "@/valueComple/AutoTriggerOnEventValueCompletionProvider";
import { AddWaypointTypeValueCompletionProvider } from "@/valueComple/AddWaypointTypeValueCompletionProvider";
import { AutoTriggerCheckRateValueCompletionProvider } from "@/valueComple/AutoTriggerCheckRateValueCompletionProvider";
import { OnActionsValueCompletionProvider } from "@/valueComple/OnActionsValueCompletionProvider";
import { DrawTypeValueCompletionProvider } from "@/valueComple/DrawTypeValueCompletionProvider";
import { AddWaypointTargetNearestUnitTeamValueCompletionProvider } from "@/valueComple/AddWaypointTargetNearestUnitTeamValueCompletionProvider";
import { FireTurretXAtGroundOnlyOverPassableTileOfValueCompletionProvider } from "@/valueComple/FireTurretXAtGroundOnlyOverPassableTileOfValueCompletionProvider";
import { SetUnitStatsValueCompletionProvider } from "@/valueComple/SetUnitStatsValueCompletionProvider";
import { ConvertToKeepCurrentFieldsValueCompletionProvider } from "@/valueComple/ConvertToKeepCurrentFieldsValueCompletionProvider";
import { OnNewMapSpawnValueCompletionProvider } from "@/valueComple/OnNewMapSpawnValueCompletionProvider";
import { DisplayDigitGroupingValueCompletionProvider } from "@/valueComple/DisplayDigitGroupingValueCompletionProvider";
import { TakeResourcesIncludeUnitsWithinRangeTeamValueCompletionProvider } from "@/valueComple/TakeResourcesIncludeUnitsWithinRangeTeamValueCompletionProvider";
import { SearchTeamValueCompletionProvider } from "@/valueComple/SearchTeamValueCompletionProvider";
import { OnlyTeamValueCompletionProvider } from "@/valueComple/OnlyTeamValueCompletionProvider";
import { WhenBuildingTemporarilyConvertToKeepFieldsValueCompletionProvider } from "@/valueComple/WhenBuildingTemporarilyConvertToKeepFieldsValueCompletionProvider";
import { DisplayTypeValueCompletionProvider } from "@/valueComple/DisplayTypeValueCompletionProvider";
import { TransportUnitsRequireMovementTypeValueCompletionProvider } from "@/valueComple/TransportUnitsRequireMovementTypeValueCompletionProvider";
import { TeamColoringModeValueCompletionProvider } from "@/valueComple/TeamColoringModeValueCompletionProvider";
import { DrawLayerValueCompletionProvider } from "@/valueComple/DrawLayerValueCompletionProvider";
import { AttackMovementValueCompletionProvider } from "@/valueComple/AttackMovementValueCompletionProvider";
import { LayerValueCompletionProvider } from "@/valueComple/LayerValueCompletionProvider";
import { measurePerf } from "@/common/perfLogger";

import { BaseValueCompletionProvider } from "@/valueComple/BaseValueCompletionProvider";
import { findNearestSection } from "@/common/sectionCache";
import { memoryManager } from "@/memory/MemoryManager";
import {
  expressionValue,
  getValueContext,
  inQuotedString,
  lastListItem,
  tokenRange,
} from "@/valueComple/completionContext";

const enums = new Map<string, BaseValueCompletionProvider>([
  ["movementType", new MovementTypeValueCompletionProvider()],
  ["autoTriggerOnEvent", new AutoTriggerOnEventValueCompletionProvider()],
  ["addWaypoint_type", new AddWaypointTypeValueCompletionProvider()],
  ["autoTriggerCheckRate", new AutoTriggerCheckRateValueCompletionProvider()],
  ["onActions", new OnActionsValueCompletionProvider()],
  ["drawType", new DrawTypeValueCompletionProvider()],
  [
    "addWaypoint_target_nearestUnit_team",
    new AddWaypointTargetNearestUnitTeamValueCompletionProvider(),
  ],
  [
    "fireTurretXAtGround_onlyOverPassableTileOf",
    new FireTurretXAtGroundOnlyOverPassableTileOfValueCompletionProvider(),
  ],
  ["setUnitStats", new SetUnitStatsValueCompletionProvider()],
  ["convertTo_keepCurrentFields", new ConvertToKeepCurrentFieldsValueCompletionProvider()],
  ["onNewMapSpawn", new OnNewMapSpawnValueCompletionProvider()],
  ["displayDigitGrouping", new DisplayDigitGroupingValueCompletionProvider()],
  [
    "takeResources_includeUnitsWithinRange_team",
    new TakeResourcesIncludeUnitsWithinRangeTeamValueCompletionProvider(),
  ],
  ["searchTeam", new SearchTeamValueCompletionProvider()],
  ["onlyTeam", new OnlyTeamValueCompletionProvider()],
  [
    "whenBuilding_temporarilyConvertTo_keepFields",
    new WhenBuildingTemporarilyConvertToKeepFieldsValueCompletionProvider(),
  ],
  ["displayType", new DisplayTypeValueCompletionProvider()],
  [
    "transportUnitsRequireMovementType",
    new TransportUnitsRequireMovementTypeValueCompletionProvider(),
  ],
  ["teamColoringMode", new TeamColoringModeValueCompletionProvider()],
  ["drawLayer", new DrawLayerValueCompletionProvider()],
  ["attackMovement", new AttackMovementValueCompletionProvider()],
  ["layer", new LayerValueCompletionProvider()],
]);
const bool = new BoolValueCompletionProvider();
const image = new ImageValueCompletionProvider();
const spawn = new UnitSpawnCompletionProvider();
const spawnProperties = new Set([
  "spawnUnits",
  "spawnUnit",
  "produceUnits",
  "addUnitsIntoTransport",
  "attachments_addNewUnits",
  "spawnProjectilesOnCreate",
  "spawnProjectilesOnEndOfLife",
  "spawnProjectilesOnExplode",
]);

async function referenceItems(
  document: vscode.TextDocument,
  position: vscode.Position,
  families: readonly string[],
  value: string,
) {
  const names = new Set<string>();
  for (const section of (await memoryManager.getUnitSymbols(document)).sections.keys()) {
    if (
      !families.length &&
      section !== findNearestSection(document, position) &&
      !/^comment(?:_|$)/.test(section)
    ) {
      names.add(section);
    }
    for (const family of families) {
      if (section.startsWith(family + "_")) {
        names.add(section.slice(family.length + 1));
      }
    }
  }
  const typed = lastListItem(value).trimStart();
  const range = tokenRange(document, position, position.character - typed.length);
  return [...names]
    .filter((name) => name.toLowerCase().startsWith(typed.toLowerCase()))
    .map((name) => {
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Reference);
      item.range = range;
      return item;
    });
}

export class ValueCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ) {
    return measurePerf("completion.values", async () => {
      if (token.isCancellationRequested) {
        return [];
      }
      const ctx = getValueContext(document, position);
      if (!ctx) {
        return [];
      }
      const { property, section, value, type } = ctx;
      if (section.startsWith("hiddenAction_") && property === "isVisible") {
        return [new vscode.CompletionItem("false", vscode.CompletionItemKind.Value)];
      }
      if (spawnProperties.has(property)) {
        return spawn.complete(document, position, property, section);
      }
      if ((property === "copyFrom" && section === "core") || /\bimages?\b/i.test(type)) {
        return image.complete(document, position, property, section);
      }
      if (property === "defineUnitMemory") {
        const word = lastListItem(value).trimStart();
        return memoryManager
          .getSupportedTypes()
          .filter((type) => type.startsWith(word))
          .map((type) => new vscode.CompletionItem(type, vscode.CompletionItemKind.TypeParameter));
      }
      const expression = expressionValue(ctx);
      if (expression !== undefined) {
        return logicCompletions(document, position, expression);
      }
      if (inQuotedString(value)) {
        return [];
      }

      if (property === "@copyFromSection") {
        return referenceItems(document, position, [], value);
      }
      if (/^action (?:refs?|ids)$/i.test(type)) {
        return referenceItems(document, position, ["action", "hiddenAction"], value);
      }
      if (/^projectile ref$/i.test(type)) {
        return referenceItems(document, position, ["projectile"], value);
      }
      if (/^turret(?: ref)?$/i.test(type)) {
        return referenceItems(document, position, ["turret"], value);
      }
      if (/^animation (?:id|ref)$/i.test(type)) {
        return referenceItems(document, position, ["animation"], value);
      }

      let handler = enums.get(property);
      if (!handler && /^bool(?:ean)?$/i.test(type)) {
        handler = bool;
      }
      if (!handler && type === "movementTypes") {
        handler = enums.get("movementType");
      }
      return (await handler?.complete(document, position, property, section)) ?? [];
    });
  }
}

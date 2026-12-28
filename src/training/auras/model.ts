// A WeakAura as the training keeps it: the fields of the addon's display table that are used here, by the addon's own names (WeakAuras 5.20.2,
// internalVersion 85), and what of it cannot work without Lua. Pure.

import type { LuaTable, LuaValue } from "./luaTable.ts";
import { readSavedVariables } from "./luaTable.ts";
import { readExport } from "./exportString.ts";

/** A Lua table as plain data; a list keeps its numbers as keys ("1", "2", …). */
export type Data = { [key: string]: Data | string | number | boolean };
type Field = Data | string | number | boolean | undefined;
const plain = (value: LuaValue): Data | string | number | boolean => (value instanceof Map ? Object.fromEntries([...value].map(([k, v]) => [String(k), plain(v)])) : value);

export const table = (value: Field): Data => (typeof value === "object" ? value : {});
/** A Lua list in its order. */
export const list = (value: Field): Exclude<Field, undefined>[] => Object.entries(table(value)).filter(([k]) => /^\d+$/.test(k)).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, v]) => v);
export const num = (value: Field, other = 0): number => { const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN; return Number.isFinite(n) ? n : other; };
export const str = (value: Field, other = ""): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : other);

/** Why an aura cannot show here: Lua of its own, a kind of region or trigger, or a load condition the training does not know. */
export type Problem = "custom" | "region" | "trigger" | "load";
/** What an aura shows without: a text or condition made by Lua, a picture that is a file of the addon. */
export type Lack = "text" | "condition" | "picture";
export interface Aura { id: string; parent: string | null; region: string; data: Data; children: readonly string[]; problems: readonly Problem[]; lacks: readonly Lack[]; never: boolean }

const REGIONS = new Set(["icon", "aurabar", "text", "progresstexture", "group", "dynamicgroup"]);
/** The triggers read here, by their event; aura2 is known by its type. */
export const EVENTS = new Set(["Cooldown Progress (Spell)", "Spell Known", "Action Usable", "Global Cooldown", "Cooldown Progress (Item)", "Item Count", "Conditions", "Unit Characteristics", "Cast",
  "Health", "Power", "Combat Log"]);
/** The fields kept of a display: the rest (its author's options, addresses, animations) is not used. */
const KEPT = ["triggers", "conditions", "subRegions", "load", "xOffset", "yOffset", "width", "height", "selfPoint", "anchorPoint", "anchorFrameType", "alpha", "color", "zoom", "icon", "iconSource", "displayIcon", "desaturate",
  "inverse", "cooldown", "cooldownSwipe", "displayText", "font", "fontSize", "justify", "barColor", "backgroundColor", "foregroundColor", "orientation", "icon_side", "grow", "align", "space", "stagger", "limit", "useLimit", "sort",
  "centerType", "scale", "rotation", "radius", "arcLength", "fullCircle", "constantFactor", "stepAngle", "gridType", "gridWidth", "rowSpace", "columnSpace", "controlledChildren", "foregroundTexture", "crop_x", "crop_y"];

export const triggersOf = (data: Data): Data[] => list(data.triggers).map((t) => table(table(t).trigger));
export const isGroup = (aura: Pick<Aura, "region">): boolean => aura.region === "group" || aura.region === "dynamicgroup";
/** The load conditions that are read (state.ts loads); the player's kit and level are given, so what asks for those is left alone. */
const LOADS_UNKNOWN = ["use_encounterid", "use_zoneIds", "use_zone", "use_namerealm", "use_itemequiped", "use_item_bonusid_equipped"];
const usesCustom = (check: Data): boolean => check.variable === "customcheck" || list(check.checks).some((c) => usesCustom(table(c)));

export function auraOf(display: Data): Aura | null {
  const id = str(display.id), region = str(display.regionType);
  if (!id || !region) return null;
  const data: Data = {};
  for (const key of Object.keys(display)) if (KEPT.includes(key) || /^displayText_format_/.test(key)) data[key] = display[key]!;
  const problems = new Set<Problem>(), lacks = new Set<Lack>(), group = isGroup({ region });
  if (!REGIONS.has(region)) problems.add("region");
  if (!group) {
    const triggers = triggersOf(data), load = table(data.load);
    if (triggers.some((t) => t.type === "custom") || data.triggers === undefined || str(table(data.triggers).disjunctive) === "custom") problems.add("custom");
    if (triggers.some((t) => t.type !== "aura2" && t.type !== "custom" && !EVENTS.has(str(t.event)))) problems.add("trigger");
    if (triggers.some((t) => t.type === "item" && t.event !== undefined && num(t.itemName) === 0)) problems.add("trigger");
    if (LOADS_UNKNOWN.some((key) => load[key] === true)) problems.add("load");
    if ([str(data.displayText), ...list(data.subRegions).map((s) => str(table(s).text_text))].some((t) => /%\{?(\d+\.)?c\b/.test(t))) lacks.add("text");
    if (list(data.conditions).some((c) => usesCustom(table(table(c).check)))) lacks.add("condition");
    if (/^Interface\\AddOns\\/i.test(str(data.foregroundTexture)) && region === "progresstexture") lacks.add("picture");
  }
  return { id, parent: str(display.parent) || null, region, data, children: list(display.controlledChildren).map((c) => str(c)), problems: [...problems], lacks: [...lacks], never: table(display.load).use_never === true };
}

/** The auras of a text: a SavedVariables file, or an export string. */
export async function readAuras(text: string): Promise<Aura[]> {
  let displays: LuaTable[];
  if (/^\s*!WA:/.test(text)) displays = await readExport(text);
  else {
    const saved = readSavedVariables(text).get("WeakAurasSaved"), all = saved instanceof Map ? saved.get("displays") : undefined;
    displays = all instanceof Map ? [...all.values()].filter((v): v is LuaTable => v instanceof Map) : [];
  }
  const auras = displays.map((d) => auraOf(plain(d) as Data)).filter((a): a is Aura => a !== null), known = new Set(auras.map((a) => a.id));
  // A child exported alone names a group that did not come with it.
  return auras.map((a) => (a.parent !== null && !known.has(a.parent) ? { ...a, parent: null } : a));
}

/** `more` laid over `auras`: one of the same name is replaced. */
export const mergeAuras = (auras: readonly Aura[], more: readonly Aura[]): Aura[] => { const ids = new Set(more.map((a) => a.id)); return [...auras.filter((a) => !ids.has(a.id)), ...more]; };

/** The auras and groups below one, itself included. */
export function below(auras: readonly Aura[], id: string): Aura[] {
  const own = auras.filter((a) => a.id === id);
  return [...own, ...auras.filter((a) => a.parent === id).flatMap((a) => below(auras, a.id))];
}

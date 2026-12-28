// The threat on one creature as a threat meter lists it. The rules are those of Omen 3.0.9 in the owner's client (Omen.lua, read as data): threat as a
// share of the tank's, bars as long as the most threat, the bar at which one would pull (110 % near him, 130 % farther off), threat a second over
// ten seconds. The client hears of threat about once a second (SMSG_THREAT_UPDATE), and so does the meter.

import { dist } from "../../engine/geometry.ts";
import type { Unit, World } from "../../engine/types.ts";

export interface ThreatRow {
  /** The unit; null: the bar at which the player would pull. */
  unit: number | null;
  name: string;
  cls: string | undefined;
  /** In percent of the tank's. */
  percent: number;
  /** Threat a second; null while there is not yet enough to tell. */
  tps: number | null;
  /** The bar's length, 0 to 1. */
  share: number;
  tanking: boolean;
  /** Hidden for a time (Fade). */
  faded: boolean;
  own: boolean;
}

export const MELEE_PULL = 1.1, RANGED_PULL = 1.3, WARN_AT = 90;
const WINDOW = 10_000, NEAR = 5;

/** The creature whose threat shows: the player's target, or his target's. */
export function threatMob(world: World, me: Unit | undefined, boss: Unit | undefined): Unit | undefined {
  if (!me) return boss?.alive ? boss : undefined;
  const at = me.target === null || me.target === undefined ? undefined : world.units[me.target];
  for (const unit of [at, at?.target === null || at?.target === undefined ? undefined : world.units[at.target]]) if (unit?.alive && unit.kind !== "player" && unit.kind !== "pet" && unit.kind !== "totem") return unit;
  return undefined;
}

/** Keeps what each had, for the threat a second. */
export class ThreatLog {
  #mob = -1;
  #at = -Infinity;
  #kept: { at: number; threat: Map<number, number> }[] = [];
  /** Looks once a second; true when it did. */
  look(world: World, mob: Unit | undefined): boolean {
    if (!mob) { const had = this.#mob !== -1; this.#mob = -1; this.#kept = []; return had; }
    if (mob.id !== this.#mob) { this.#mob = mob.id; this.#kept = []; this.#at = -Infinity; }
    if (world.time < this.#at) { this.#kept = []; this.#at = -Infinity; }
    if (world.time - this.#at < 1000) return false;
    this.#at = world.time;
    this.#kept.push({ at: world.time, threat: new Map(listOf(world, mob).map(([unit, value]) => [unit.id, value])) });
    this.#kept = this.#kept.filter((k) => k.at >= world.time - WINDOW);
    return true;
  }
  perSecond(unit: number): number | null {
    const first = this.#kept[0], last = this.#kept.at(-1);
    if (!first || !last || last.at - first.at < 2000) return null;
    return Math.max(0, ((last.threat.get(unit) ?? 0) - (first.threat.get(unit) ?? 0)) / ((last.at - first.at) / 1000));
  }
}

function listOf(world: World, mob: Unit): [Unit, number][] {
  return Object.entries(mob.threat).flatMap(([id, value]): [Unit, number][] => {
    const unit = world.units[Number(id)];
    if (!unit?.alive || typeof value !== "number" || !(unit.kind === "player" || (unit.kind === "pet" && unit.owner !== undefined))) return [];
    return [[unit, Math.max(0, value + (mob.threatTemp?.[unit.id] ?? 0))]];
  }).filter(([unit, value]) => value > 0 || unit.id === mob.target);
}

/** The rows, most threat first; the player's own is always among them. */
export function threatRows(world: World, mob: Unit, me: Unit | undefined, log: ThreatLog, most: number, pull: string): ThreatRow[] {
  const list = listOf(world, mob);
  if (!list.length) return [];
  const tank = list.find(([unit]) => unit.id === mob.target) ?? list.reduce((a, b) => (b[1] > a[1] ? b : a)), base = Math.max(1, tank[1]);
  const rows: (ThreatRow & { value: number })[] = list.map(([unit, value]) => ({
    unit: unit.id, name: unit.name, cls: unit.kind === "pet" ? "pet" : unit.cls, value, percent: (value / base) * 100, tps: log.perSecond(unit.id), share: 0,
    tanking: unit === tank[0], faded: (mob.threatTemp?.[unit.id] ?? 0) < 0, own: unit === me,
  }));
  if (me && me !== tank[0] && mob.target !== null) {
    const factor = dist(me.pos, mob.pos) - mob.combatReach <= NEAR ? MELEE_PULL : RANGED_PULL;
    rows.push({ unit: null, name: pull, cls: undefined, value: base * factor, percent: factor * 100, tps: null, share: 0, tanking: false, faded: false, own: false });
  }
  rows.sort((a, b) => b.value - a.value || (a.unit ?? -1) - (b.unit ?? -1));
  const top = Math.max(1, rows[0]!.value), shown = rows.slice(0, most), own = rows.find((r) => r.own);
  if (own && !shown.includes(own)) shown[shown.length - 1] = own;
  return shown.map(({ value, ...row }) => ({ ...row, share: value / top }));
}

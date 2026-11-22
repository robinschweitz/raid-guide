// The run's meter (owner, 22 Nov 2026: "eine Auswertung des Schadens, der Heilung und des erhaltenen
// Schadens"): from a recording's damage and heal events up to a moment, each player's total, share and
// amount per second of fight, and a player's breakdown: damage by its target, healing by whom it
// healed, damage taken by where it came from (the source's kind and the spell).

import type { Recording } from "../engine/recording.ts";
import { eventsOf } from "../engine/stream.ts";

export type MeterMode = "done" | "healing" | "taken";

export interface MeterRow { id: number; name: string; cls: string | undefined; total: number; share: number; perSecond: number }

/** A breakdown line: a unit (target or healed) or a source kind with a spell (0: melee or the bots' model). */
export interface MeterPart { key: string; unit?: number; kind?: string; spell?: number; total: number; share: number }

interface Unitish { id: number; kind: string; name: string; cls: string | undefined }

/** Every unit the run had, by id (the first frame's, then those spawned later). */
function unitsOf(r: Recording): Map<number, Unitish> {
  const units = new Map<number, Unitish>();
  for (const f of r.frames) for (const u of f.units) if (!units.has(u.id)) units.set(u.id, { id: u.id, kind: u.kind, name: u.name, cls: u.cls });
  for (const e of eventsOf(r.events, "spawn")) if (!units.has(e.unit)) units.set(e.unit, { id: e.unit, kind: e.kind, name: e.name, cls: undefined });
  return units;
}

/** The events a mode counts up to `upTo` (ms of the run), with the player each belongs to. */
function counted(r: Recording, mode: MeterMode, upTo: number): { player: number; other: number; spell: number; amount: number }[] {
  const units = unitsOf(r);
  const isPlayer = (id: number) => units.get(id)?.kind === "player";
  const out: { player: number; other: number; spell: number; amount: number }[] = [];
  for (const e of r.events) {
    if (e.t > upTo) break;
    if (mode === "done" && e.e === "damage" && isPlayer(e.source) && !isPlayer(e.unit)) out.push({ player: e.source, other: e.unit, spell: e.spell, amount: e.amount });
    else if (mode === "healing" && e.e === "heal" && isPlayer(e.source)) out.push({ player: e.source, other: e.unit, spell: e.spell, amount: e.amount });
    else if (mode === "taken" && e.e === "damage" && isPlayer(e.unit)) out.push({ player: e.unit, other: e.source, spell: e.spell, amount: e.amount });
  }
  return out;
}

/** The fight's seconds up to `upTo` (from his engage), at least one. */
export function fightSeconds(r: Recording, upTo: number): number {
  const start = r.summary.engaged;
  return start === null ? 1 : Math.max(1, (upTo - start) / 1000);
}

/** Each player's total in this mode up to `upTo`, largest first (players with none too, at 0). */
export function meterRows(r: Recording, mode: MeterMode, upTo: number): MeterRow[] {
  const units = unitsOf(r);
  const totals = new Map<number, number>();
  for (const u of units.values()) if (u.kind === "player") totals.set(u.id, 0);
  for (const c of counted(r, mode, upTo)) totals.set(c.player, (totals.get(c.player) ?? 0) + c.amount);
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const seconds = fightSeconds(r, upTo);
  return [...totals].map(([id, total]) => {
    const u = units.get(id)!;
    return { id, name: u.name, cls: u.cls, total, share: sum > 0 ? total / sum : 0, perSecond: total / seconds };
  }).sort((a, b) => b.total - a.total || a.id - b.id);
}

/**
 * One player's breakdown: damage by its target unit's kind (all Blood Beasts together), healing by the
 * one healed, damage taken by the source's kind and the spell.
 */
export function meterParts(r: Recording, mode: MeterMode, upTo: number, player: number): MeterPart[] {
  const units = unitsOf(r);
  const parts = new Map<string, MeterPart>();
  let sum = 0;
  for (const c of counted(r, mode, upTo)) {
    if (c.player !== player) continue;
    const other = units.get(c.other);
    const part: Omit<MeterPart, "total" | "share"> =
      mode === "done" ? { key: `kind:${other?.kind ?? "?"}`, kind: other?.kind ?? "?" }
      : mode === "healing" ? { key: `unit:${c.other}`, unit: c.other }
      : { key: `kind:${other?.kind ?? "?"}:${c.spell}`, kind: other?.kind ?? "?", spell: c.spell };
    const have = parts.get(part.key) ?? { ...part, total: 0, share: 0 };
    have.total += c.amount;
    parts.set(part.key, have);
    sum += c.amount;
  }
  return [...parts.values()].map((p) => ({ ...p, share: sum > 0 ? p.total / sum : 0 })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

/** The spells a recording's counted events name (for their names from Spell.dbc). */
export function meterSpells(r: Recording): number[] {
  const ids = new Set<number>();
  for (const e of r.events) if ((e.e === "damage" || e.e === "heal") && e.spell) ids.add(e.spell);
  return [...ids];
}

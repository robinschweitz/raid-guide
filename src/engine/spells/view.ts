// The decider's view (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a player
// can know of itself and its target at `at`, as plain data, for rotation.ts decide(). A missile's launch rolls (its hit,
// damage and crit: AddUnitTarget S l.2460–2478, HandleLaunchPhase S l.8696–8770) are the server's until it lands, so the
// view holds only its spell, target and landing time; a queued cast (Ignite's AuraMunchingQueue, U l.15935–15960) only
// its spell, target and time, not its amounts. A debuff on its way to the target (from the cast under way, a missile in
// flight or the queue) is `pending`, with the duration it will have (auras.ts auraDurations), so that a rotation does not
// cast Living Bomb twice. `pending` holds only a spell's own APPLY_AURA effects: a debuff a proc puts on the target, such
// as Improved Scorch's 22959 after a Scorch, is not pending. Scorch is safe only because it has no travel time: its
// debuff is on the target in the step it lands. Building the view changes nothing in the world.

import type { Aura, Unit, World } from "../types.ts";
import { EFFECT, POWER, spellInfo } from "./data.ts";
import type { RuneType } from "./runes.ts";
import { auraDurations } from "./auras.ts";
import { auraOnCaster, isMoving, travelTime } from "./cast.ts";
import { canCast, type CastRefusal } from "./castable.ts";
import { casterState } from "./state.ts";
import { readingAuras } from "./mods.ts";

/** An aura as a player sees it: its spell, the ms it has left (null: no end) and its stacks. */
export interface HeldView { spell: number; remains: number | null; stacks: number }

export interface CasterView {
  /** The moment (exact ms), the caster's unit id, its target's (null: none). */
  at: number; unit: number; target: number | null;
  /** The target's health in percent, null without a target. */
  targetHp: number | null;
  /** The caster's own health in percent (Rune Tap's condition, healthBelow). */
  hp: number;
  /** Its own auras: the held ones and the sheet's passive ones (no end). */
  buffs: HeldView[];
  /** The target's auras from this caster. */
  debuffs: HeldView[];
  /** Debuffs from this caster on their way to the target: the cast under way, a missile in flight, a queued cast. */
  pending: HeldView[];
  /** The ms left of each running cooldown by spell, and of each running GCD by category. */
  cooldowns: Record<number, number>; gcd: Record<number, number>;
  mana: number; maxMana: number; moving: boolean;
  /** A Death Knight's runes as the client shows them (SMSG_RESYNC_RUNES, SMSG_CONVERT_RUNE): by slot its base and current type and the ms until ready (0: ready); null for others. */
  runes: { base: RuneType; type: RuneType; remains: number }[] | null;
  /** Runic power × 10 (UNIT_FIELD_POWER7) and its maximum; 0 for others. */
  runicPower: number; maxRunicPower: number;
  casting: { spell: number; target: number; ends: number } | null;
  missiles: { spell: number; target: number; lands: number }[];
  queued: { spell: number; target: number; at: number }[];
  /** For each spell asked: null when it may be cast at the target now, else castable.ts's first reason. */
  castable: Record<number, CastRefusal | null>;
  /** The unit it attacks and the spell queued for its next main-hand swing (CURRENT_MELEE_SPELL). */
  attacking: number | null; nextMelee: { spell: number; target: number } | null;
  /** The area spells the playbook's threat hold refuses now (casters.ts, threatHold.ts aoeShare); absent: none. */
  threatHeld?: readonly number[];
}

/** The view of `unit` at `at`, aimed at `target`, with the castability of `spells` (a rotation's casts). */
export function casterView(world: World, unit: Unit, target: number | null, at: number, spells: readonly number[]): CasterView {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} has no caster state (enableCaster); its view cannot be built`);
  const on = target === null ? undefined : world.units[target];
  const held = (a: Aura): HeldView => ({ spell: a.spell, remains: a.until === Infinity ? null : Math.max(0, a.until - at), stacks: a.stacks ?? 1 });
  const buffs = unit.auras.filter((a) => a.until > at).map(held);
  for (const spell of unit.sheet?.auras ?? []) if (!buffs.some((b) => b.spell === spell)) buffs.push({ spell, remains: null, stacks: 1 });
  const debuffs = on ? on.auras.filter((a) => a.source === unit.id && a.until > at).map(held) : [];
  const casting = state.casting ? { spell: state.casting.spell, target: state.casting.target, ends: state.casting.ends } : null;
  const missiles = state.missiles.map((m) => ({ spell: m.spell, target: m.target, lands: m.lands }));
  const queued = state.queue.map((q) => ({ spell: q.spell, target: q.target, at: q.at }));
  const pending: HeldView[] = [];
  // A spell whose aura goes on the target (cast.ts auraOnCaster), arriving at `arrives`.
  const onItsWay = (spell: number, to: number, arrives: number): void => {
    if (!on || to !== on.id) return;
    const info = spellInfo(spell);
    if (!info.effects.some((e) => e.effect === EFFECT.APPLY_AURA) || auraOnCaster(info)) return;
    const { duration } = auraDurations(unit, info);
    pending.push({ spell, remains: duration === Infinity ? null : Math.max(0, arrives - at) + duration, stacks: 1 });
  };
  if (casting && on) onItsWay(casting.spell, casting.target, casting.ends + travelTime(unit, on, spellInfo(casting.spell)));
  for (const m of missiles) onItsWay(m.spell, m.target, m.lands);
  for (const q of queued) onItsWay(q.spell, q.target, q.at);
  const left = (ends: Record<number, number>): Record<number, number> => {
    const out: Record<number, number> = {};
    for (const [id, end] of Object.entries(ends)) if (end > at) out[Number(id)] = end - at;
    return out;
  };
  const castable: Record<number, CastRefusal | null> = {};
  // Without a target a unit spell is refused for its target (no unit -1); a self spell ignores it.
  readingAuras(unit, () => { for (const spell of spells) castable[spell] = canCast(world, unit, { spell, target: target ?? -1 }, at); });
  return {
    at, unit: unit.id, target, targetHp: on ? (on.hp / on.maxHp) * 100 : null, hp: (unit.hp / unit.maxHp) * 100,
    buffs, debuffs, pending, cooldowns: left(state.cooldowns), gcd: left(state.gcd),
    mana: state.powerType === POWER.MANA ? unit.power ?? 0 : 0, maxMana: state.powerType === POWER.MANA ? unit.maxPower ?? 0 : 0,
    runicPower: state.powerType === POWER.RUNIC_POWER ? unit.power ?? 0 : 0, maxRunicPower: state.powerType === POWER.RUNIC_POWER ? unit.maxPower ?? 0 : 0,
    runes: state.runes ? state.runes.runes.map((r) => ({ base: r.base, type: r.type, remains: Math.max(0, r.readyAt - at) })) : null,
    moving: isMoving(unit), casting, missiles, queued, castable,
    attacking: state.melee.target, nextMelee: state.melee.next ? { spell: state.melee.next.spell, target: state.melee.next.target } : null,
  };
}

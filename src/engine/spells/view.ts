// The decider's view (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a player
// can know of itself and its target at `at`, as plain data, for rotation.ts decide(). A missile's launch rolls (its hit,
// damage and crit: AddUnitTarget S l.2460–2478, HandleLaunchPhase S l.8696–8770) are the server's until it lands, so the
// view holds only its spell, target and landing time; a queued cast (Ignite's AuraMunchingQueue, U l.15935–15960) only
// its spell, target and time, not its amounts. A debuff on its way to the target (from the cast under way, a missile in
// flight or the queue) is `pending`, with the duration it will have (auras.ts auraDurations), so that a rotation does not
// cast Living Bomb twice. `pending` holds only a spell's own APPLY_AURA effects: a debuff a proc puts on the target, such
// as Improved Scorch's 22959 after a Scorch, is not pending. Scorch is safe only because it has no travel time: its
// debuff is on the target in the step it lands. Building the view changes nothing in the world.

import { estimatedLifetime } from "../lifetime.ts";
import type { Aura, Unit, World } from "../types.ts";
import { EFFECT, POWER, spellInfo } from "./data.ts";
import type { RuneType } from "./runes.ts";
import { auraDurations } from "./auras.ts";
import { auraOnCaster, isMoving, travelTime } from "./cast.ts";
import { canCast, type CastRefusal } from "./castable.ts";
import { withinMeleeRange } from "./reach.ts";
import { casterState } from "./state.ts";
import { readingAuras } from "./mods.ts";
import { totemSlotHeld } from "./summonData.ts";
import { isImmuneToSpell } from "./immunity.ts";
import { bossFor, inWorld } from "../world.ts";
import { bossOf } from "../bosses/index.ts";
import { isAttackable } from "../units.ts";

/** AoeTrigger's range (PB GenericTriggers.h l.295–307: light, medium and high aoe at 8 yd). */
const AOE_RANGE = 8;
/** CasterView.enemiesNear's count: those this unit can hurt now (BossModule.harmless: Dark Nuclei, a prince without the Blood Orb). */
const enemiesNear = (world: World, unit: Unit, on: Unit): number => attackersWithin(world, on.pos, AOE_RANGE, unit, on.z);
/**
 * HasEnoughAoeTargets' count (CasterView.enemiesNear): the raid's attackers whose edge is within `range` of a point; at a height `z` in 3D, as
 * the area spells hit (WorldObjectSpellAreaTargetCheck, S l.9517: GetExactDist), so none counts who hangs in the air over it (25 Dec 2026: a
 * mage's Flamestrikes under the Lich King's Vile Spirits).
 */
export function attackersWithin(world: World, at: { x: number; y: number }, range: number, by?: Unit, z?: number): number {
  const module = by && world.boss !== undefined ? bossOf(world.boss) : undefined;
  return inWorld(world).filter((u) => u.alive && !(by && module?.harmless?.(by, u, world)) && u.kind !== "player" && u.kind !== "pet" && isAttackable(world, u) && Object.keys(u.threat).length > 0
    && Math.hypot(u.pos.x - at.x, u.pos.y - at.y, z === undefined || u.z === undefined ? 0 : u.z - z) - u.combatReach <= range).length;
}

/**
 * Why a bot's rotation passes over a spell at its target: CheckCast's refusal (castable.ts CastRefusal), or "immune", mod-playerbots' own
 * refusal of a target immune to the spell (PlayerbotAI::CanCastSpell, PB Bot/PlayerbotAI.cpp l.3495–3509: `target->IsImmunedToSpell(spellInfo)`,
 * U l.9887–9896 with no Spell, so no caster and no friendly caster's exception, U l.9654–9658; Deep Freeze 44572 excepted). Not a server
 * refusal: a human's cast at such a target is sent and misses immune.
 */
export type ViewRefusal = CastRefusal | "immune";
/** Deep Freeze, which CanCastSpell lets through at an immune target (PB Bot/PlayerbotAI.cpp l.3500–3508). */
const DEEP_FREEZE = 44572;

/** An aura as a player sees it: its spell, the ms it has left (null: no end) and its stacks. */
export interface HeldView { spell: number; remains: number | null; stacks: number }

/**
 * A healed boss (Unit.raidUnit) counts as this hurt for the rotations' health conditions: her health is no danger but the task, so every heal that
 * pays goes at her [I].
 */
const HEALED_BOSS = 40;

export interface CasterView {
  /** The moment (exact ms), the caster's unit id, its target's (null: none). */
  at: number; unit: number; target: number | null;
  /** The target's health in percent, null without a target. */
  targetHp: number | null;
  /**
   * Whether the target is within melee range, by reach.ts withinMeleeRange (Unit::IsWithinMeleeRange, U l.789–805), the test auto
   * attack uses (swing.ts); null without a target. S6c1's targetInMeleeRange reads it: mod-playerbots' melee gate (CastMeleeSpellAction::
   * isUseful, PB Ai/Base/Actions/GenericSpellActions.cpp l.251–258).
   */
  targetInMelee: boolean | null;
  /**
   * Whether the target is the fight's boss (a unit of kind "boss", types.ts Kind); null without a target. 17 Dec 2026, rotation.ts
   * targetIsBoss: the Marksmanship Hunter's Hunter's Mark on the boss only. Absent: a test's view.
   */
  targetBoss?: boolean | null;
  /**
   * The enemies within 8 yd of the target, the target counted; null without a target; read when asked. mod-playerbots' HasEnoughAoeTargets
   * (PB Ai/Base/Value/TargetValue.cpp l.35–59): the "attackers" (AttackersValue.cpp l.15–47: the group's attackers, those that threaten it,
   * alive and attackable) whose GetDistance to the target's position (to their edge: minus their combat reach) is at most 8 yd. [I] Our
   * attackers: the live attackable creatures present whose threat list holds someone. 23 Dec 2026, rotation.ts enemiesNear.
   */
  enemiesNear?: () => number | null;
  /** The target's lifetime in seconds by mod-playerbots' estimate (lifetime.ts estimatedLifetime), null without a target; read when asked. */
  lifetime?: () => number | null;
  /** The caster's own health in percent (Rune Tap's condition, healthBelow). */
  hp: number;
  /** Its own auras: the held ones and the sheet's passive ones (no end). */
  buffs: HeldView[];
  /** The target's auras from this caster: debuffs on an enemy, HoTs on a friend. */
  debuffs: HeldView[];
  /**
   * The target's auras from anyone (17 Dec 2026, the anyDebuff conditions: mod-playerbots' GetAura with checkIsOwner false, PlayerbotAI.cpp
   * GetAura), read when asked; empty without a target.
   */
  targetAuras?: () => HeldView[];
  /** Whether the caster's totem slot of a summon spell is held (17 Dec 2026, rotation.ts totemUp: summonData.ts totemSlotHeld), read when asked. */
  totemUp?: (spell: number) => boolean;
  /** This caster's auras on their way to the target (debuffs or HoTs): the cast under way, a missile in flight, a queued cast. */
  pending: HeldView[];
  /** The ms left of each running cooldown by spell, and of each running GCD by category. */
  cooldowns: Record<number, number>; gcd: Record<number, number>;
  mana: number; maxMana: number; moving: boolean;
  /** A Death Knight's runes as the client shows them (SMSG_RESYNC_RUNES, SMSG_CONVERT_RUNE): by slot its base and current type and the ms until ready (0: ready); null for others. */
  runes: { base: RuneType; type: RuneType; remains: number }[] | null;
  /** Runic power × 10 (UNIT_FIELD_POWER7) and its maximum; 0 for others. */
  runicPower: number; maxRunicPower: number;
  /** A warrior's rage × 10 (UNIT_FIELD_POWER2) and its maximum; absent for others. */
  rage?: number; maxRage?: number;
  /** A rogue's energy (UNIT_FIELD_POWER4), its maximum and her combo points on her target (SMSG_UPDATE_COMBO_POINTS); absent for others. */
  energy?: number; maxEnergy?: number; combo?: number;
  casting: { spell: number; target: number; ends: number } | null;
  missiles: { spell: number; target: number; lands: number }[];
  queued: { spell: number; target: number; at: number }[];
  /** For each spell asked: null when it may be cast at the target now, else castable.ts's first reason. */
  castable: Record<number, ViewRefusal | null>;
  /**
   * A lazy view's ask (casterView `lazy`): the castability of a spell of its list not yet in `castable` (rotation.ts decide stores it
   * there), undefined for a spell outside the list; absent on an eager view.
   */
  ask?: (spell: number) => ViewRefusal | null | undefined;
  /** The unit it attacks and the spell queued for its next main-hand swing (CURRENT_MELEE_SPELL). */
  attacking: number | null; nextMelee: { spell: number; target: number } | null;
  /** The held auto-repeat spell (CURRENT_AUTOREPEAT_SPELL: Auto Shot) and its target, or null (state.ts autoRepeat); absent: none (a test's view). */
  /** When each aura last came onto the caster (state.ts gained); absent: none (a test's view). */
  gained?: Readonly<Record<number, number>>;
  /** The order of its own last cast of each spell (state.ts castOrder, rotation.ts castSince); absent: none (a test's view). */
  castOrder?: Readonly<Record<number, number>>;
  autoRepeat?: { spell: number; target: number } | null;
  /**
   * Its last cast that triggered the global cooldown and the ms until that lapses (state.ts CasterState.lastGcd, S6c1's `lastCast`);
   * null before any and once lapsed (an empty GCD followed it).
   */
  lastGcd: { spell: number; remains: number } | null;
  /** The area spells the playbook's threat hold refuses now (casters.ts, threatHold.ts aoeShare), and Killing Spree while hunters are due; absent: none. */
  threatHeld?: readonly number[];
  /**
   * The health percents of the caster's heal pool within 100 yd (healTarget.ts poolHealth), for the rotation's membersBelow; casters.ts
   * fills it for a rotation that reads it; absent: none.
   */
  poolHp?: readonly number[];
  /**
   * S7c1: the health percents of the view target's raid subgroup within 100 yd (healTarget.ts groupHealth), for a membersBelow with `group`
   * (Prayer of Healing); casters.ts fills it for a view an entry with that condition reads; absent: none built.
   */
  groupHp?: readonly number[];
}

/** The caster's own part of a view, the same whatever its target. */
export type CasterPart = Pick<CasterView, "at" | "unit" | "hp" | "buffs" | "cooldowns" | "gcd" | "mana" | "maxMana" | "runicPower" | "maxRunicPower"
  | "runes" | "moving" | "casting" | "missiles" | "queued" | "attacking" | "nextMelee" | "autoRepeat" | "gained" | "castOrder" | "lastGcd">;

/** A sheet's passive auras as held views, each spell once in the sheet's order, built once per list (frozen: readers only read). */
const PASSIVE_BUFFS = new WeakMap<readonly number[], readonly HeldView[]>();
/** The spells of each passive list. */
const PASSIVE_SPELLS = new WeakMap<readonly HeldView[], ReadonlySet<number>>();
function passiveBuffs(auras: readonly number[]): readonly HeldView[] {
  let views = PASSIVE_BUFFS.get(auras);
  if (!views) {
    PASSIVE_BUFFS.set(auras, (views = [...new Set(auras)].map((spell) => Object.freeze({ spell, remains: null, stacks: 1 }))));
    PASSIVE_SPELLS.set(views, new Set(auras));
  }
  return views;
}

/** The ms left of each running end at `at` (a cooldown's, a GCD category's), by id. */
function left(ends: Readonly<Record<number, number>>, at: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (const id in ends) { const end = ends[id]!; if (end > at) out[Number(id)] = end - at; }
  return out;
}
function casterPart(unit: Unit, state: NonNullable<ReturnType<typeof casterState>>, at: number): CasterPart {
  // The held auras, then the sheet's passive ones not held (each spell once). When no held spell is a passive one, every passive one follows.
  const buffs: HeldView[] = [];
  for (const a of unit.auras) if (a.until > at) buffs.push(heldAt(a, at));
  if (unit.sheet) {
    const passives = passiveBuffs(unit.sheet.auras), spells = PASSIVE_SPELLS.get(passives)!;
    if (!buffs.some((b) => spells.has(b.spell))) for (const b of passives) buffs.push(b);
    else {
      const listed = new Set(buffs.map((b) => b.spell));
      for (const b of passives) if (!listed.has(b.spell)) buffs.push(b);
    }
  }
  return {
    at, unit: unit.id, hp: (unit.hp / unit.maxHp) * 100, buffs, cooldowns: left(state.cooldowns, at), gcd: left(state.gcd, at),
    mana: state.powerType === POWER.MANA ? unit.power ?? 0 : 0, maxMana: state.powerType === POWER.MANA ? unit.maxPower ?? 0 : 0,
    runicPower: state.powerType === POWER.RUNIC_POWER ? unit.power ?? 0 : 0, maxRunicPower: state.powerType === POWER.RUNIC_POWER ? unit.maxPower ?? 0 : 0,
    ...(state.powerType === POWER.RAGE ? { rage: unit.power ?? 0, maxRage: unit.maxPower ?? 0 } : {}),
    ...(state.powerType === POWER.ENERGY ? { energy: unit.power ?? 0, maxEnergy: unit.maxPower ?? 0, combo: state.combo?.points ?? 0 } : {}),
    runes: state.runes ? state.runes.runes.map((r) => ({ base: r.base, type: r.type, remains: Math.max(0, r.readyAt - at) })) : null,
    moving: isMoving(unit),
    casting: state.casting ? { spell: state.casting.spell, target: state.casting.target, ends: state.casting.ends } : null,
    missiles: state.missiles.map((m) => ({ spell: m.spell, target: m.target, lands: m.lands })),
    queued: state.queue.map((q) => ({ spell: q.spell, target: q.target, at: q.at })),
    attacking: state.melee.target, nextMelee: state.melee.next ? { spell: state.melee.next.spell, target: state.melee.next.target } : null,
    gained: state.gained ?? {},
    castOrder: state.castOrder ?? {},
    autoRepeat: state.autoRepeat ? { spell: state.autoRepeat.spell, target: state.autoRepeat.target } : null,
    lastGcd: state.lastGcd && state.lastGcd.lapses > at ? { spell: state.lastGcd.spell, remains: state.lastGcd.lapses - at } : null,
  };
}

const heldAt = (a: Aura, at: number): HeldView => ({ spell: a.spell, remains: a.until === Infinity ? null : Math.max(0, a.until - at), stacks: a.stacks ?? 1 });

/**
 * The view of `unit` at `at`, aimed at `target`, with the castability of `spells` (a rotation's casts). For casters.ts decideFor's views,
 * read at once before anything changes the world (S3c1, the 30 s criterion with a view per entry target):
 * - `lazy`: `castable` starts empty and `ask` answers a spell of the list when decide first reads it (the rotation asks it only for
 *   entries whose conditions hold; canCast changes nothing, so the order of the asks does not matter);
 * - `shared`: the caster's own part, built by the first view of the decision and kept by the others (the same object: readers only read);
 * - `askAt`, `ignoreOwnCast` (combo trainer T1): the castability at another moment, the own cast taken as finished (advice.ts next);
 * - `botImmunity`: the bot's own immunity refusal after CheckCast (ViewRefusal "immune"), for a rotation decision (casters.ts); the HUD's
 *   view of the human's buttons asks CheckCast only, as the client and the server do.
 */
export function casterView(world: World, unit: Unit, target: number | null, at: number, spells: readonly number[], opts: { lazy?: boolean; shared?: { part?: CasterPart }; askAt?: number; ignoreOwnCast?: true; botImmunity?: true } = {}): CasterView {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} has no caster state (enableCaster); its view cannot be built`);
  const part = opts.shared?.part ?? casterPart(unit, state, at);
  if (opts.shared) opts.shared.part = part;
  const on = target === null ? undefined : world.units[target];
  const debuffs = on ? on.auras.filter((a) => a.source === unit.id && a.until > at).map((a) => heldAt(a, at)) : [];
  const pending: HeldView[] = [];
  // A spell whose aura goes on the target (cast.ts auraOnCaster), arriving at `arrives`.
  const onItsWay = (spell: number, to: number, arrives: number): void => {
    if (!on || to !== on.id) return;
    const info = spellInfo(spell);
    if (!info.effects.some((e) => e.effect === EFFECT.APPLY_AURA) || auraOnCaster(info)) return;
    const { duration } = auraDurations(unit, info);
    pending.push({ spell, remains: duration === Infinity ? null : Math.max(0, arrives - at) + duration, stacks: 1 });
  };
  if (part.casting && on) onItsWay(part.casting.spell, part.casting.target, part.casting.ends + travelTime(unit, on, spellInfo(part.casting.spell)));
  for (const m of part.missiles) onItsWay(m.spell, m.target, m.lands);
  for (const q of part.queued) onItsWay(q.spell, q.target, q.at);
  const castable: Record<number, ViewRefusal | null> = {};
  // Without a target a unit spell is refused for its target (no unit -1); a self spell ignores it.
  // Combo trainer T1: `askAt` asks the castability at another moment (the advisor's `next`: when the caster is free), `ignoreOwnCast`
  // takes the cast under way as finished (castable.ts CastOptions). The view's own part stays at `at`.
  // A spell CheckCast allows is then asked CanCastSpell's immunity (ViewRefusal "immune") at the action's target, the view's (the entry's
  // target, as CastSpellAction passes GetTarget()), or the caster without one (`if (!target) target = bot`, l.3428–3429). CanCastSpell
  // asks it before CheckCast (l.3497 before l.3534); asked after here, a spell both refuse is named by CheckCast's reason (the trace's
  // word; the choice is the same).
  const ask = (spell: number): ViewRefusal | null => {
    const refused = canCast(world, unit, { spell, target: target ?? -1 }, opts.askAt ?? at, opts.ignoreOwnCast ? { ignoreOwnCast: true } : {});
    if (refused !== null || !opts.botImmunity || spell === DEEP_FREEZE) return refused;
    return isImmuneToSpell(world, on ?? unit, spellInfo(spell)) ? "immune" : null;
  };
  const view: CasterView = { ...part, target, targetHp: on ? on.raidUnit ? HEALED_BOSS : (on.hp / on.maxHp) * 100 : null, targetInMelee: on ? withinMeleeRange(unit, on) : null,
    targetBoss: on ? on.id === bossFor(world, unit)?.id : null, debuffs, pending, castable,
    lifetime: () => (on ? estimatedLifetime(world, unit, on) : null),
    enemiesNear: () => (on ? enemiesNear(world, unit, on) : null),
    targetAuras: () => (on ? on.auras.filter((a) => a.until > at).map((a) => heldAt(a, at)) : []),
    totemUp: (spell) => totemSlotHeld(world, unit, spell) };
  if (opts.lazy) view.ask = (spell) => (spells.includes(spell) ? readingAuras(unit, () => ask(spell)) : undefined);
  else readingAuras(unit, () => { for (const spell of spells) castable[spell] = ask(spell); });
  return view;
}

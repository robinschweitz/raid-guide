// Whom a healer bot of the spell runner heals (stage S3c1, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "Whom to heal",
// "The pool"): the healer slot's pool (playbook.ts Slot.healPool), and inside it mod-playerbots' chooser (healTarget). The pool
// also names the rotation's healing profile: a pool of tanks only heals as the guide's tank healer, any other as its raid healer
// (Fable's decision 1, 30 Nov 2026: our reading of "chosen by the fight's damage pattern", the owner's pool being that choice).

import type { HealPoolMember, Playbook, Slot } from "./playbook.ts";
import type { Aura, Unit, World } from "./types.ts";
import { bossUnit, inWorld } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { hasAura } from "./combat.ts";
import { dispelOf, positiveAura } from "./spells/dispel.ts";
import { ATTR, isModuleCast, moduleCastOf, recordHasAttr, recordOf } from "./spells/data.ts";
import { isInRaidWith } from "./spells/friendly.ts";
import { petOf } from "./pet.ts";
import { samePhase } from "./phase.ts";

export const HEAL_POOL_MEMBERS: readonly HealPoolMember[] = ["boss", "mainTank", "tanks", "raid", "group:1", "group:2", "group:3", "group:4", "group:5"];
/** A slot without the field: the whole raid, mod-playerbots' raid branch (PB Ai/Base/Value/PartyMemberToHeal.cpp l.77–135). */
export const ABSENT_HEAL_POOL: readonly HealPoolMember[] = ["raid"];
/** The rotation's healing profiles (rotation.ts Entry.profile). */
export type HealProfile = "raid" | "tank";

/** Why a healPool is not valid, or null. */
export function healPoolProblem(pool: unknown): string | null {
  if (!Array.isArray(pool)) return "healPool is not a list";
  if (pool.length === 0) return "healPool is empty";
  for (const m of pool) if (!HEAL_POOL_MEMBERS.includes(m as HealPoolMember)) return `healPool's ${JSON.stringify(m)} is not boss, mainTank, tanks, raid or group:1 to group:5`;
  if (new Set(pool).size !== pool.length) return "healPool names a member twice";
  return null;
}

/** Throws on a malformed pool, or a pool on a slot whose `who` is not a healer (buildScenario, before any bot reads it). */
export function checkHealPools(book: Playbook): void {
  for (const slot of book.slots) {
    if (slot.healPool === undefined) continue;
    if (slot.who.role !== "healer") throw new Error(`the playbook "${book.boss}": slot ${slot.id} has a healPool but is not a healer slot`);
    const problem = healPoolProblem(slot.healPool);
    if (problem) throw new Error(`the playbook "${book.boss}": slot ${slot.id}: ${problem}`);
  }
}

/** A slot's pool, or the whole raid without the field (or without a slot). */
export const healPoolOf = (slot: Slot | undefined): readonly HealPoolMember[] => slot?.healPool ?? ABSENT_HEAL_POOL;

/** A unit's pool: its own slot's (RunState.slotOf), or the whole raid without a run or a slot. */
export function poolOfUnit(world: World, unit: Unit): readonly HealPoolMember[] {
  const slotId = world.run?.slotOf[unit.id] ?? null;
  return healPoolOf(slotId === null ? undefined : world.playbook?.slots.find((s) => s.id === slotId));
}

/** The healing profile a pool implies: tanks only (mainTank, tanks) is tank healing, anything else raid healing (Fable's decision 1). */
export const healProfileOf = (pool: readonly HealPoolMember[]): HealProfile => (pool.every((m) => m === "boss" || m === "mainTank" || m === "tanks") ? "tank" : "raid");

/** Whether a raid player is in the pool's union. `group:N` reads Unit.group (scenario.ts: five per group in the raid's order). */
export function inPool(world: World, unit: Unit, pool: readonly HealPoolMember[]): boolean {
  return pool.some((m) => m === "raid" || (m === "tanks" && unit.role === "tank") || (m === "mainTank" && world.run?.mainTank === unit.id)
    || (m.startsWith("group:") && unit.group === Number(m.slice(6))));
}

const f = Math.fround;
/** A living creature on the raid's side in the unit's phase that is no boss (Unit.raidUnit: Terenas Menethil in Frostmourne). */
const raidAlly = (world: World, unit: Unit): Unit | undefined => inWorld(world).find((u) => u.raidUnit && u.kind !== "boss" && u.alive && samePhase(u, unit));
/**
 * Whom a healer heals before everyone: a creature on the raid's side in his phase that is no boss (Unit.raidUnit: Terenas Menethil in
 * Frostmourne, whose blows grow with his health, spell_the_lich_king_lights_favor_aura; if he falls the soul is lost), whatever the pool, and
 * the boss a healer of the pool "boss" heals, while they are hurt.
 */
export function healedBoss(world: World, healer: Unit): Unit | null {
  const ally = raidAlly(world, healer);
  if (ally && ally.hp < ally.maxHp) return healer.hp < healer.maxHp / 2 ? healer : ally;
  if (!poolOfUnit(world, healer).includes("boss")) return null;
  const boss = bossUnit(world);
  // [I] Himself first below half his health: the nightmares' clouds burn on whoever flies through them (71940).
  if (healer.hp < healer.maxHp / 2) return healer;
  return boss?.raidUnit && boss.alive && boss.hp < boss.maxHp && samePhase(boss, healer) ? boss : null;
}

/** Playerbots.HealDistance (PBC l.422; PB PlayerbotAIConfig.cpp l.114). */
export const HEAL_DISTANCE = 38.5;
/**
 * The party-member health triggers' maxima (PBC l.445–448: CriticalHealth, LowHealth, MediumHealth, AlmostFullHealth), each with
 * minValue 0 (PB Ai/Base/Trigger/HealthTriggers.h l.87–127): nested, a member at 20 % meets all four.
 */
export const HEALTH_TIERS = { critical: 25, low: 45, medium: 65, almostFull: 85 } as const;

/**
 * WorldObject::GetDistance2d(obj) (O l.1322–1326): the 2D distance less both objects' sizes (GetObjectSize, UNIT_FIELD_COMBATREACH,
 * O l.2904–2907), at least 0; floats.
 */
export function distance2d(a: Unit, b: Unit): number {
  const d = f(f(f(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)) - a.combatReach) - b.combatReach);
  return d > 0 ? d : 0;
}

/** The boss module's charms (BossModule.charms): a charmed member is no friend (Unit::IsCharmed). */
const charmsOf = (world: World): readonly number[] => (world.boss ? bossOf(world.boss).charms : []);

/**
 * PartyMemberToHeal::Calculate (PB Ai/Base/Value/PartyMemberToHeal.cpp l.77–136), the raid branch (l.85: in a raid every living
 * member counts), over the healer's pool (poolOfUnit) in the raid's order (unit ids; scenario.ts adds the raid in order):
 * - value = health percent + distance / 10, or health percent + 30 beyond HEAL_DISTANCE (l.87–95), in floats (GetHealthPct);
 * - the lowest below 100 wins (MinValueCalculator calc(100), l.45; `probeValue < calc.minValue`, l.103: a tie keeps the first);
 * - Check (l.139–146): not charmed (the boss module's charms), within HEAL_DISTANCE × 2.
 * - each member's live pet after it (l.108–120, S8a2 Task 5): value health percent + 30 in a raid (no distance), the same Check; it is in
 *   the pool when its owner is (ours: PB walks the group's members and their pets) — even when its owner is not alive (l.83 guards the
 *   owner's probe only; Player::RemovePet at the owner's death leaves none).
 * Not built, declared: line of sight (the runner checks none for any target, casters.ts); the charms of the members (l.122–134,
 * none in the engine); the party branch's IsTargetOfSpellCast (a group of five or fewer is no raid group, l.85); the Warsong flag
 * carrier (l.96–101). PB's focus branch (l.47–75) walks its focus list; ours walks the raid's order over the pool's union.
 * Null: nobody to heal.
 */
export function healTarget(world: World, healer: Unit): Unit | null {
  const pool = poolOfUnit(world, healer);
  const charms = charmsOf(world);
  // Ours [I] (24 Dec 2026): whom the boss module names is counted lower than he is (BossModule.healFirst).
  const first = world.boss === undefined || world.playbook?.without?.includes("heal-first") ? undefined : bossOf(world.boss).healFirst;
  const sight = world.boss === undefined ? undefined : bossOf(world.boss).inSight;
  let best: Unit | null = null, min = 100;
  // The healed boss before everyone.
  const healed = healedBoss(world, healer);
  if (healed) return healed;
  const check = (u: Unit): boolean => samePhase(u, healer) && !charms.some((spell) => hasAura(u, spell)) && distance2d(u, healer) < HEAL_DISTANCE * 2
    && (sight === undefined || sight(world, healer, u));
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !inPool(world, u, pool)) continue;
    if (u.alive) {
      const health = f(f((100 * u.hp) / u.maxHp) - (first?.(world, u) ?? 0));
      const d = distance2d(u, healer);
      const value = d > HEAL_DISTANCE ? f(health + 30) : f(health + f(d / 10));
      if (value < min && check(u)) { min = value; best = u; }
    }
    const pet = petOf(world, u);
    if (pet) {
      const value = f(f((100 * pet.hp) / pet.maxHp) + 30);
      if (value < min && check(pet)) { min = value; best = pet; }
    }
  }
  return best;
}

/** Beacon of Light. */
const BEACON = 53563;
/**
 * Whom a paladin heals with Holy Light so that his Beacon of Light passes all of it on to its holder: the one of the whole raid with the least
 * health who does not bear it, whatever the health; nobody hurt: another tank, else the nearest. In Rising Gods' kills 86-100 % of the Holy
 * Lights come with the beacon's, and about half heal somebody at full health (uwu-logs, 24 Dec 2026, six bosses).
 */
export function beaconedTarget(world: World, healer: Unit): Unit | null {
  const charms = charmsOf(world), first = world.boss === undefined || world.playbook?.without?.includes("heal-first") ? undefined : bossOf(world.boss).healFirst;
  // A paladin on the healed boss: his Beacon lies on another, so all of it lands twice.
  const healed = healedBoss(world, healer);
  if (healed) return healed;
  let best: Unit | null = null, min = Infinity;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || !samePhase(u, healer) || u.auras.some((a) => a.spell === BEACON && a.source === healer.id) || charms.some((spell) => hasAura(u, spell))) continue;
    const d = distance2d(u, healer);
    if (d > HEAL_DISTANCE) continue;
    const health = (100 * u.hp) / u.maxHp - (first?.(world, u) ?? 0);
    const value = health + d / 10 + (health >= 100 && u.role !== "tank" ? 10 : 0);
    if (value < min) { min = value; best = u; }
  }
  return best;
}

/** Playerbots.SightDistance (PBC l.419): AoeHealValue's reach (PB Ai/Base/Value/AoeHealValues.cpp l.35). */
export const SIGHT_DISTANCE = 100;
/** Playerbots.SpellDistance (PBC l.420): PartyMemberValue::Check's reach is twice it (PB Ai/Base/Value/PartyMemberValue.cpp l.112). */
export const SPELL_DISTANCE = 28.5;
/** Playerbots.DispelAuraDuration (PBC l.387): an aura ending sooner is not dispelled (PB Bot/PlayerbotAI.cpp l.4498–4500). */
export const DISPEL_AURA_DURATION = 700;

/**
 * AoeHealValue (PB Ai/Base/Value/AoeHealValues.cpp l.11–43) over the pool: the health percent of each living pool member closer than
 * SIGHT_DISTANCE (l.32–36), as `(float)health / maxHealth * 100` (l.38), for the rotation's count condition (rotation.ts membersBelow:
 * at or below, l.39). Ours: the pool's members, not the group's (Fable, 30 Nov 2026); the distance 2D (GetDistance is 3D, declared).
 */
export function poolHealth(world: World, healer: Unit): number[] {
  const pool = poolOfUnit(world, healer);
  return inWorld(world).filter((u) => u.kind === "player" && u.alive && samePhase(u, healer) && inPool(world, u, pool) && distance2d(healer, u) < SIGHT_DISTANCE)
    .map((u) => f(f(f(u.hp) / f(u.maxHp)) * 100));
}

/** The aura names PB's HasAnyAuraOf compares for the shield (SpellName[0], lower case; PB Bot/PlayerbotAI.cpp l.3246–3300, l.3384–3405). */
const SHIELD_BLOCKERS: readonly string[] = ["weakened soul", "power word: shield"];

/**
 * CastPowerWordShieldOnNotFullAction::GetTarget (PB Ai/Class/Priest/PriestActions.cpp l.83–107) over the healer's pool (S7c1, the spec's
 * `shield` [Fable, 6 Dec 2026, Q2]), in the raid's order (ours, as healTarget: PB walks the bot's group, a raid group being the whole raid):
 * - alive and not at full health (l.92–95; Unit::IsFullHealth, Unit.h l.1128: health == max health);
 * - within SPELL_DISTANCE 28.5 yd (l.96–99; PBC l.420; GetDistance2d less both sizes, distance2d);
 * - holding no aura named "weakened soul" or "power word: shield" (l.100–103: HasAnyAuraOf, any caster, any rank);
 * - the lowest health percent (GetHealthPct), a tie to the later member (MinValueCalculator::probe, PB Bot/PlayerbotAI.h l.107–114:
 *   `!param || minValue >= value`, unlike PartyMemberToHeal's `<`).
 * A charmed member is not skipped (PB does not); castability refuses a hostile target, and the trace says so.
 * `noTanks` (ours, the guide's "tanks avoided", the entry's visible option [Fable, 6 Dec 2026, (b)]): every role tank is left out, the
 * off tank included. Null: nobody to shield.
 */
export function shieldTarget(world: World, healer: Unit, opts: { noTanks?: boolean } = {}): Unit | null {
  const pool = poolOfUnit(world, healer);
  let best: Unit | null = null, min = 100;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !inPool(world, u, pool)) continue;
    if (!u.alive || u.hp === u.maxHp || !samePhase(u, healer)) continue;
    if (opts.noTanks && u.role === "tank") continue;
    if (distance2d(u, healer) > SPELL_DISTANCE) continue;
    if (u.auras.some((a) => SHIELD_BLOCKERS.includes(recordOf(a.spell)?.name.toLowerCase() ?? ""))) continue;
    const pct = f((100 * u.hp) / u.maxHp);
    if (best !== null && !(min >= pct)) continue;
    min = pct;
    best = u;
  }
  return best;
}

/**
 * The health of the target's raid subgroup for a group count (S7c1, the spec's Prayer of Healing [Fable, 6 Dec 2026, Q12; answer 5]):
 * the living players of `target`'s Unit.group within SIGHT_DISTANCE (100 yd) of the healer, as mod-playerbots' AoeHealValue reads its
 * members (PB Ai/Base/Value/AoeHealValues.cpp l.32–36; the percent l.38). Ours: the slot's pool is not applied (Prayer of Healing heals
 * the target's party, not the pool). None without a target.
 */
export function groupHealth(world: World, healer: Unit, target: Unit | null): number[] {
  if (!target) return [];
  return inWorld(world).filter((u) => u.kind === "player" && u.alive && u.group === target.group && distance2d(healer, u) < SIGHT_DISTANCE)
    .map((u) => f(f(f(u.hp) / f(u.maxHp)) * 100));
}

/**
 * SpellInfo::IsPositive of an aura on a raid player, as HasAuraToDispel asks it (PlayerbotAI.cpp l.4506): a runner aura's spell
 * (procs.ts isPositiveSpell); a boss module's aura (no `since`) cast by an enemy is a debuff (ours, the plan's: the module's spells
 * have no SpellInfo here, and every module aura a creature puts on a player is one of its attacks); a bot's crowd control (a module aura
 * from a friend, landed while the holder was charmed) by its Spell.dbc fields. Any other module aura from a friend is not built: an error.
 */
function positiveOn(world: World, holder: Unit, aura: Aura): boolean {
  // A runner aura, or a bot's crowd control on a player charmed when it landed, outlasting the charm (dispel.ts positiveAura).
  const built = positiveAura(aura);
  if (built !== null) return built;
  const source = world.units[aura.source];
  if (source && !isInRaidWith(source, holder)) return false;
  throw new Error(`${holder.name}'s module aura ${aura.spell} from a friend: its positivity (SpellInfo::IsPositive) is not built`);
}

/** MOD_DECREASE_SPEED (SAD). */
const MOD_DECREASE_SPEED = 33;
/** Whether an aura does nothing to its holder but slow it (Lady Deathwhisper's Frostbolt Volley 72905 and Frostbolt 71420, a shaman's Frost Shock). */
function onlySlows(aura: Aura): boolean {
  const effects = aura.since === undefined && isModuleCast(aura.spell) ? moduleCastOf(aura.spell).effects : recordOf(aura.spell)?.effects ?? [];
  const held = effects.filter((e) => e.aura);
  return held.length > 0 && held.every((e) => e.aura === MOD_DECREASE_SPEED);
}

/**
 * PlayerbotAI::HasAuraToDispel (PB Bot/PlayerbotAI.cpp l.4475–4516) at a friend, for one dispel type:
 * - a visible aura, not passive (l.4495; SPELL_ATTR0_PASSIVE);
 * - `GetDuration() && GetDuration() < DispelAuraDuration` passes it over (l.4498–4500): an aura ending within 700 ms, and a permanent one
 *   too (its duration is −1, below 700), so only an aura with 700 ms or more left (or exactly 0) counts;
 * - at a friend a negative spell's only (l.4506–4508);
 * - canDispel (l.4530–4554): the spell's Dispel is the type. Its name exceptions (Demon Skin, Mage Armor, Frost Armor, Wavering Will,
 *   Chilled, Ice Armor, the configured whitelist) are none of the engine's curses: not built;
 * - ours (24 Dec 2026): an aura the boss module says to leave on for now (BossModule.cureWaits) does not count;
 * - ours [I] (23 Dec 2026): `slows` asks for the auras that only slow (onlySlows), else for the others alone (cureTargetIn).
 */
function hasAuraToDispel(world: World, unit: Unit, dispelType: number, slows: boolean): boolean {
  const waits = world.boss === undefined || world.playbook?.without?.includes("cure-waits") ? undefined : bossOf(world.boss).cureWaits;
  return unit.auras.some((a) => {
    if (dispelOf(a) !== dispelType || onlySlows(a) !== slows) return false;
    if (a.since === undefined && waits?.(world, unit, a)) return false;
    const record = recordOf(a.spell);
    if (record && recordHasAttr(record, ATTR.PASSIVE)) return false;
    const left = a.until - world.time;
    if (left !== 0 && (left < DISPEL_AURA_DURATION || left === Infinity)) return false;
    return !positiveOn(world, unit, a);
  });
}

/**
 * PartyMemberToDispel (PB Ai/Base/Value/PartyMemberToDispel.cpp l.10–30) over the pool, FindPartyMember (PB Ai/Base/Value/
 * PartyMemberValue.cpp l.30–104):
 * - the order: the group's members (the raid's order), the healer's own subgroup pushed to the front one by one, so reversed (l.40–50),
 *   the others appended; then healers, tanks and the others (Unit.role for IsHeal and IsTank), each list in that order (l.67–101). No
 *   master in the engine (l.71–72);
 * - the predicate (l.18): alive and HasAuraToDispel (hasAuraToDispel). A charmed member is no friend (IsFriendlyTo), so a negative aura
 *   on it does not count (l.4510): it is never chosen;
 * - Check (PartyMemberValue.cpp l.106–114): closer than SPELL_DISTANCE × 2 (GetDistance is 3D; ours distance2d, declared).
 * Ours: the search runs over the pool's members, as the heal pick does (Fable, 30 Nov 2026). Not built, declared: line of sight
 * (l.113); pets. Null: nobody to cure.
 * Ours [I] (23 Dec 2026, the owner: the healers free a hunted player of a slow at once): a member something hunts (BossModule.pursuits, a
 * Vengeful Shade) who is slowed comes before everyone, the one whose hunter is nearest first. An aura that only slows is cured on nobody else:
 * mod-playerbots would take Lady Deathwhisper's Volley off all 25 one by one while they need healing.
 * Ours [I] (25 Dec 2026): a creature on the raid's side that is no boss (raidAlly: Terenas Menethil under the warden's Soul Rip, magic by
 * Spell.dbc) comes before the members.
 */
export function cureTarget(world: World, healer: Unit, dispelType: number): Unit | null {
  return cureTargetIn(world, healer, cureOrder(world, healer), [dispelType]);
}
/** cureTarget's members in its order (healers, tanks, the others; see there), for one look at the world: casters.ts asks it once per decision. */
export interface CureOrder { charms: readonly number[]; hunted: readonly Unit[]; lists: readonly (readonly Unit[])[] }
export function cureOrder(world: World, healer: Unit): CureOrder {
  const pool = poolOfUnit(world, healer);
  const members = inWorld(world).filter((u) => u.kind === "player" && inPool(world, u, pool));
  const ordered = [...members.filter((u) => u.group === healer.group).reverse(), ...members.filter((u) => u.group !== healer.group)];
  const ally = raidAlly(world, healer);
  return { charms: charmsOf(world), hunted: huntedFirst(world, members), lists: [ally ? [ally] : [], ordered.filter((u) => u.role === "healer"), ordered.filter((u) => u.role === "tank"), ordered.filter((u) => u.role !== "healer" && u.role !== "tank")] };
}
/** The members a creature hunts, the one whose hunter is nearest first. */
function huntedFirst(world: World, members: readonly Unit[]): Unit[] {
  const gap = new Map<number, number>();
  for (const p of world.boss === undefined ? [] : bossOf(world.boss).pursuits(world)) {
    const source = world.units[p.source], target = world.units[p.target];
    if (source && target) gap.set(p.target, Math.min(gap.get(p.target) ?? Infinity, distance2d(source, target)));
  }
  return members.filter((u) => gap.has(u.id)).sort((a, b) => gap.get(a.id)! - gap.get(b.id)! || a.id - b.id);
}
/** cureTarget over an order cureOrder built for the same world, for any of a spell's dispel types (a Cleanse's three). */
export function cureTargetIn(world: World, healer: Unit, order: CureOrder, dispelTypes: readonly number[]): Unit | null {
  const { charms, hunted, lists } = order;
  for (const list of [hunted, ...lists]) for (const u of list) {
    if (!u.alive || !samePhase(u, healer) || charms.some((spell) => hasAura(u, spell)) || !dispelTypes.some((type) => hasAuraToDispel(world, u, type, list === hunted))) continue;
    if (distance2d(healer, u) >= SPELL_DISTANCE * 2) continue;
    return u;
  }
  return null;
}

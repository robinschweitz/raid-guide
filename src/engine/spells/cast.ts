// A cast from its end to its targets (stage S1, moved out of runner.ts in S1b so that procs and scripts can use it):
// - launch: Spell::_cast from the targets on (S l.4012–4130) with HandleLaunchPhase (S l.8617–8770), then the CAST
//   phase procs (S l.4106–4145); a missile's applied mods are taken at once (S l.4161–4166), an immediate spell
//   hits at once (handle_immediate S l.4176, l.4239–4308);
// - land and hitTarget: Spell::DoAllEffectOnTarget (S l.2623–3090) with DoSpellHitOnUnit (S l.3091–3340) and the HIT
//   procs, then the FINISH procs (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716);
// - castTriggered: Unit::CastSpell with TRIGGERED_FULL_MASK (SpellDefines.h l.158), cast and hit at once
//   (Spell::prepare S l.3801–3803, handle_immediate S l.4239–4308);
// - queueCast: a cast on the caster's event queue (Unit::m_Events);
// - tick: AuraEffect::PeriodicTick (SAE l.1143–1209) of the kinds the runner builds: a DoT's damage with its procs
//   (HandlePeriodicDamageAurasTick SAE l.6307–6457), mana, health and the periodic trigger.
// cast.ts and procs.ts import each other's functions: both are function declarations, which ES modules bind before
// either file runs, and neither calls the other's at load.
// Not modelled: Player::m_spellModTakingSpell (P l.10102–10104) beyond the cast's own context: a triggered cast
// during an outer cast registers its spell mods in its own context, not the outer one's.

import type { Aura, Periodic, Unit, World } from "../types.ts";
import { emit, inWorld } from "../world.ts";
import { unitRng, type Rng } from "../rng.ts";
import { addThreat, dealDamage, removeAuraEntry } from "../combat.ts";
import { isAttackable } from "../units.ts";
import { ATTR, AURA_EFFECTS, DMG_CLASS, EFFECT, hasAttr, recordHasAttr, recordOf, scriptNameOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, AURA, auraEffectsOf, isAffected, OP, type CastContext } from "./mods.ts";
import { checkCritBuilt, critChance, missChance, rollChance, rollMiss, rollResist } from "./rolls.ts";
import { castSpeedOf, cooldownOf, critDamage, damageDone, damageTaken, effectValue, threatOf } from "./damage.ts";
import { applyAura, checkAuraBuilt, PERIODIC_HASTE, removeSpellMods } from "./auras.ts";
import { isPositiveSpell, procCast, procFinish, procFlagsOf, procHit, procPeriodic } from "./procs.ts";
import { castHooks, checkScriptCast, inScript, outsideScripts, requireScript, spellScripts } from "./hooks.ts";
import { casterState, type CasterState, type Missile, type Queued } from "./state.ts";

const f = Math.fround;

/** Unit::isMoving: a point move, or a chase under way. */
export const isMoving = (unit: Unit): boolean => unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);

/** The squared distance as AzerothCore's floats hold it (Position::GetExactDistSq); the plane without heights. */
export function distSq(a: Unit, b: Unit): number {
  const dx = f(f(a.pos.x) - f(b.pos.x)), dy = f(f(a.pos.y) - f(b.pos.y));
  const dz = a.z === undefined || b.z === undefined ? 0 : f(f(a.z) - f(b.z));
  return f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
}

/**
 * Spell::CheckRange (S l.7347–7404): the RANGE spell mod on the maximum (a float), after the cast bar 10 %
 * more but at most 3 yd (not strict, S l.7377–7379), then Unit::IsWithinCombatRange (U l.774–787):
 * distance² < (range + both combat reaches)². Not built: minimum ranges (no kit spell has one), facing.
 * The RANGE mod takes the cast (S l.7375).
 */
export function inRange(caster: Unit, target: Unit, spell: SpellInfo, strict: boolean, ctx?: CastContext): boolean {
  let max = applyModF(caster, spell, OP.RANGE, spell.cast.range, ctx);
  if (!strict) max = f(max + Math.min(3, f(max * f(0.1))));
  const reach = f(max + f(f(caster.combatReach) + f(target.combatReach)));
  return distSq(caster, target) < f(reach * reach);
}

/**
 * The travel time (S l.2464–2478): WorldObject::GetDistance to the target's position, its exact distance
 * less the caster's object size, at least 0 (O l.1316–1320), at least 5 yd; floor(dist / speed × 1000).
 */
export function travelTime(caster: Unit, target: Unit, spell: SpellInfo): number {
  if (!(spell.cast.speed > 0) || caster === target) return 0;
  let distance = f(f(Math.sqrt(distSq(caster, target))) - f(caster.combatReach));
  if (!(distance > 0)) distance = 0;
  if (distance < 5) distance = 5;
  return Math.floor(f(f(distance / f(spell.cast.speed)) * 1000));
}

/** The effect types the runner builds (S1b: + ENERGIZE, TRIGGER_SPELL; POWER_BURN through its script). */
export const EFFECTS_BUILT: Set<number> = new Set([EFFECT.SCHOOL_DAMAGE, EFFECT.APPLY_AURA, EFFECT.ENERGIZE, EFFECT.POWER_BURN, EFFECT.TRIGGER_SPELL]);
/**
 * The aura types an applied aura may have; each is read where its rule is: the periodic kinds in tick, MOD_DAMAGE_DONE
 * in damage.ts spellPowerShare, MOD_CASTING_SPEED_NOT_STACK in castSpeedOf, MOD_DAMAGE_PERCENT_DONE in pctDone.
 * MOD_HEALING_DONE is read by nobody until healing (S4); it changes no damage.
 */
export const AURAS_BUILT: Set<number> = new Set([AURA.PERIODIC_DAMAGE, AURA.DUMMY, AURA.ADD_FLAT_MODIFIER, AURA.ADD_PCT_MODIFIER, AURA.MOD_ATTACKER_SPELL_CRIT_CHANCE,
  AURA.MOD_DAMAGE_DONE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL, AURA.MOD_CASTING_SPEED_NOT_STACK, AURA.MOD_DAMAGE_PERCENT_DONE,
  AURA.MOD_HEALING_DONE]);

/** The effects the runner builds; anything else is an error (enableCaster checks the kit, every cast its spell). */
export function checkEffects(spell: SpellInfo): void {
  for (const e of spell.effects) {
    if (EFFECTS_BUILT.has(e.effect) && (e.effect !== EFFECT.APPLY_AURA || AURAS_BUILT.has(e.aura))) continue;
    throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} aura ${e.aura} is not built in the runner`);
  }
}

/** The implicit targets whose check type is TARGET_CHECK_ENTRY (SpellInfo.cpp l.220–273: 7, 8, 38, 40, 46, 60). */
const ENTRY_TARGETS: ReadonlySet<number> = new Set([7, 8, 38, 40, 46, 60]);

/** Implicit targets the runner builds: TARGET_UNIT_CASTER 1, TARGET_UNIT_TARGET_ENEMY 6, TARGET_UNIT_TARGET_ANY 25. */
const EXPLICIT_TARGETS: ReadonlySet<number> = new Set([6, 25]);

/** Every effect TARGET_DEST_TARGET_ENEMY 53 with TARGET_UNIT_DEST_AREA_ENEMY 16: an area at the explicit target (Living Bomb's explosion). */
export const isTargetArea = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.target === 53 && e.targetB === 16);

/**
 * The units a spell's effects take (Spell::SelectSpellTargets S l.869–946): the caster (TARGET_UNIT_CASTER 1), the
 * explicit target (6, 25), or an area at the explicit target (53 with 16, `isTargetArea`):
 * - TARGET_DEST_TARGET_ENEMY puts the destination on the explicit target's position (SelectImplicitTargetDestTargets
 *   S l.1781–1789); TARGET_UNIT_DEST_AREA_ENEMY's reference is the destination, its referer the caster
 *   (SelectImplicitAreaTargets S l.1341–1386);
 * - the radius is CalcRadius (SI l.554–571, exported at level 80) with the caster's SPELLMOD_RADIUS, times RadiusMod 1;
 *   no leeway for 16 (S l.1394–1404). Effects of one target pair share their targets only with the same radius
 *   (S l.995–1007): different radii are not built;
 * - WorldObjectSpellAreaTargetCheck (S l.9488–9549): the exact distance (3D) to the destination at most the radius,
 *   plus the unit's combat reach for a player's spell against a unit no player controls (S l.9502–9519); then
 *   TARGET_CHECK_ENEMY (S l.9411–9416): a living creature the raid fights (isAttackable; no totems here), never the
 *   caster;
 * - MaxAffectedTargets would be a random pick (RandomResize, S l.1413–1418): not built.
 * Not modelled: line of sight from the destination (CheckEffectTarget S l.8417–8429; no S1 arena has walls), the
 * grid's cell area (Cell::VisitObjects visits the cells within the radius only, CellImpl.h l.42–54), creatures
 * avoiding or immune to AoE (S l.9530–9547). The order is by unit id (AzerothCore's is the grid's): our own
 * deterministic choice, which orders the targets' hit and crit rolls.
 */
export function effectTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, ctx?: CastContext): Unit[] {
  const kind = targetKind(spell);
  if (kind === "caster") return [caster];
  if (kind === "explicit") {
    if (!explicit) throw new Error(`spell ${spell.id}: a target spell cast without a target`);
    return [explicit];
  }
  if (!explicit) throw new Error(`spell ${spell.id}: an area at a target, cast without a target`);
  const radius = applyModF(caster, spell, OP.RADIUS, spell.effects[0]!.radius, ctx);
  const reachCounts = (u: Unit): boolean => caster.kind === "player" && u.kind !== "player";
  return inWorld(world).filter((u) => u !== caster && u.alive && isAttackable(world, u)
    && f(Math.sqrt(distSq(u, explicit))) <= (reachCounts(u) ? f(radius + f(u.combatReach)) : radius));
}

/** The kind of targets effectTargets selects for the spell; the kinds and areas it does not build are an error. */
export function targetKind(spell: SpellInfo): "caster" | "explicit" | "area" {
  const kinds = new Set(spell.effects.map((e) => e.target));
  if (kinds.size === 1 && kinds.has(1)) return "caster";
  if ([...kinds].every((k) => EXPLICIT_TARGETS.has(k))) return "explicit";
  if (isTargetArea(spell)) {
    if (spell.cast.maxTargets > 0) throw new Error(`spell ${spell.id}: MaxAffectedTargets (a random pick, S l.1413–1418) is not built`);
    if (new Set(spell.effects.map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "area";
  }
  throw new Error(`spell ${spell.id}: implicit targets ${spell.effects.map((e) => `${e.target}/${e.targetB}`).join(", ")} are not built`);
}

/**
 * WorldObject::SpellHitResult (O l.3750–3835) as a miss or not: ALWAYS_HIT, a positive spell at a friend (every
 * positive spell here goes on the caster) and the caster itself never miss; a DAMAGE_CLASS_NONE spell of a class
 * family never misses (l.3812–3815), nor one of family 0 with an effect other than school or periodic damage
 * (l.3817–3826); the others take the magic roll (MagicSpellHitResult O l.3541). Immunity, evade and reflection are
 * not built (no S1 target has them).
 */
function rollsMiss(rng: Rng, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext): boolean {
  if (target === caster || isPositiveSpell(spell)) return false;
  switch (spell.cast.dmgClass) {
    case DMG_CLASS.NONE:
      if (spell.family) return false;
      if (spell.effects.some((e) => e.effect !== EFFECT.SCHOOL_DAMAGE && e.aura !== AURA.PERIODIC_DAMAGE)) return false;
      return rollMiss(rng, missChance(caster, target, spell, ctx));
    case DMG_CLASS.MAGIC: return rollMiss(rng, missChance(caster, target, spell, ctx));
    default: throw new Error(`spell ${spell.id}: the hit roll of damage class ${spell.cast.dmgClass} (MeleeSpellHitResult) is not built`);
  }
}

/** SpellInfo::IsCritCapable (SI l.1200–1220, of the effects the runner builds: school damage, power burn). */
const isCritCapable = (spell: SpellInfo): boolean => spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === EFFECT.POWER_BURN);

/** A target as the launch left it (Spell::TargetInfo): its hit roll, damage after done and taken, crit roll. */
export interface TargetHit { unit: Unit; miss: boolean; damage: number; crit: boolean }

/**
 * DoAllEffectOnLaunchTarget for one hit target (S l.8696–8770): each school-damage effect's value, done and
 * taken, summed; then the crit roll, for every hit target (l.8761–8766), at chance 0 for a spell that cannot crit
 * (U l.8903, l.8989).
 */
function launchDamage(caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, rng: Rng, amounts?: Record<number, number>): { damage: number; crit: boolean } {
  let damage = 0;
  for (const e of spell.effects) {
    if (e.effect !== EFFECT.SCHOOL_DAMAGE || !target.alive) continue;
    const done = damageDone(caster, target, spell, e.i, Math.max(0, effectValue(caster, spell, e, rng, ctx, amounts?.[e.i])), "direct", 1, ctx);
    damage += damageTaken(caster, target, spell, done, "direct");
  }
  const crit = rollChance(rng, isCritCapable(spell) ? critChance(caster, target, spell, ctx) : 0);
  return { damage, crit };
}

/**
 * The launch phase of a cast (HandleLaunchPhase S l.8617–8695): its LAUNCH handlers, then each target's
 * LAUNCH_TARGET handlers and damage. The one launch handler built is SPELL_EFFECT_TRIGGER_SPELL
 * (Spell::EffectTriggerSpell, SpellEffects.cpp l.808–975), which runs at the launch, not at the hit: the caster casts
 * the trigger, triggered. A trigger that needs an explicit unit target (NeedsToBeTriggeredByCaster SI l.1083–1086)
 * is cast in LAUNCH_TARGET at each hit target of the effect (l.937–942); any other once in LAUNCH at the cast's
 * explicit target, else the caster (l.943–961).
 */
function launchTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, targets: Unit[], ctx: CastContext, rng: Rng, at: number, amounts?: Record<number, number>): TargetHit[] {
  const triggers = spell.effects.filter((e) => e.effect === EFFECT.TRIGGER_SPELL);
  const needsTarget = (e: EffectData): boolean => launchTriggerNeedsTarget(spell, e);
  // AddUnitTarget's hit rolls come with the target selection, before the launch (S l.2462).
  const misses = targets.map((unit) => rollsMiss(rng, caster, unit, spell, ctx));
  // HANDLE_LAUNCH, effect by effect (S l.8621–8628).
  for (const e of triggers) if (!needsTarget(e)) castTriggered(world, caster, explicit ?? caster, e.trigger, at);
  // DoAllEffectOnLaunchTarget for each hit target (S l.8701–8708): its LAUNCH_TARGET handlers, its damage, its crit.
  return targets.map((unit, i) => {
    if (misses[i]) return { unit, miss: true, damage: 0, crit: false };
    // The effect's own targets (its implicit target: the caster for 1, the explicit target for 6 and 25).
    for (const e of triggers) if (needsTarget(e) && unit === (e.target === 1 ? caster : explicit)) castTriggered(world, caster, unit, e.trigger, at);
    return { unit, miss: false, ...launchDamage(caster, unit, spell, ctx, rng, amounts) };
  });
}

/**
 * Whether a TRIGGER_SPELL effect's trigger needs an explicit unit target (NeedsToBeTriggeredByCaster SI l.1083–1086), so
 * that it is cast at each hit target of the effect; the cases launchTargets does not build are an error.
 */
export function launchTriggerNeedsTarget(spell: SpellInfo, e: EffectData): boolean {
  const trig = spellInfo(e.trigger);
  if (hasAttr(spell, ATTR.IS_CHANNELED)) throw new Error(`spell ${spell.id}: a trigger of a channeled spell (SI l.1112–1123) is not built`);
  // The cooldown removal for a trigger of the triggering spell's category (l.965–969).
  if (trig.cast.categoryRecovery && trig.cast.category === spell.cast.category) throw new Error(`spell ${spell.id}: its trigger ${trig.id} shares its category; the cooldown removal is not built`);
  const kinds = trig.effects.map((x) => x.target);
  if (kinds.some((k) => k !== 1 && !EXPLICIT_TARGETS.has(k))) throw new Error(`spell ${trig.id}: implicit targets ${kinds.join(", ")} are not built for a triggered spell`);
  return kinds.some((k) => EXPLICIT_TARGETS.has(k));
}

/** SpellInfo::IsChanneled (SI l.1301–1304): SPELL_ATTR1_IS_CHANNELED or SPELL_ATTR1_IS_SELF_CHANNELED. */
export const isChanneled = (spell: SpellInfo): boolean => hasAttr(spell, ATTR.IS_CHANNELED) || hasAttr(spell, ATTR.IS_SELF_CHANNELED);

/** SPELL_ATTR0_COOLDOWN_ON_EVENT (SD l.395); Spell.dbc's Category gives no CategoryEntry flags while it is 0. */
const COOLDOWN_ON_EVENT = { ex: 0, bit: 0x02000000 };

/**
 * handle_immediate's channel start (S l.4243–4266): the duration with the caster's DURATION mod, then for the PERIODIC_HASTE
 * aura or SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC int32(duration × UNIT_MOD_CAST_SPEED) ("first mod_duration then haste");
 * the spell goes to SPELL_STATE_CASTING and SendChannelStart sets its timer to the duration (S l.5404). The caster stays in
 * the cast until the channel's end (runner.ts). The channel's interrupt mask (AddInterruptMask(ChannelInterruptFlags),
 * S l.4262) is read by runner.ts for moving, the one interrupt the engine raises.
 * Not built (an error): a channel of duration 0 or less (finished at once, S l.4306–4307) or endless (-1, S l.4265–4271),
 * the PERIODIC_HASTE aura, a cooldown started on the event (IsCooldownStartedOnEvent SI l.1257–1260: SendSpellCooldown
 * skips it, S l.4538–4542, and Spell::cancel and finish reset it).
 */
function startChannel(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, ctx: CastContext): void {
  if (!(spell.cast.duration > 0)) throw new Error(`spell ${spell.id}: a channel of duration ${spell.cast.duration} is not built in the runner`);
  if (hasAttr(spell, COOLDOWN_ON_EVENT)) throw new Error(`spell ${spell.id}: a channel whose cooldown starts on its event is not built in the runner`);
  if (auraEffectsOf(caster).some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask))) throw new Error(`spell ${spell.id}: the PERIODIC_HASTE aura (S l.4257) is not built in the runner`);
  let duration = Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx));
  if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC)) duration = Math.trunc(f(duration * castSpeedOf(caster)));
  if (!(duration > 0)) throw new Error(`spell ${spell.id}: its channel lasts ${duration} ms after spell mods; the runner needs one above 0`);
  state.casting = { spell: spell.id, target: target.id, started: at, ends: at + duration, cost: 0, ctx, channel: "casting" };
  caster.cast = { spell: spell.id, until: at + duration, target: target.id, started: at };
  // SMSG_CHANNEL_START (SendChannelStart S l.5383–5404), after SMSG_SPELL_GO.
  emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: duration });
}

/**
 * Spell::_cast from the targets on (S l.4012–4130): the hit roll and travel, the cost (TakePower S l.5504–5570: a
 * mana spell costs in full, hit or miss), the cooldown, the launch phase; then the CAST phase procs, before any
 * target is hit (S l.4106–4145). A spell with a speed flies (S l.4148–4166, its applied mods taken now); one without,
 * and every channel (S l.4148), hits at once (handle_immediate S l.4176): a channel starts first (startChannel), then
 * its targets are hit.
 */
export function launch(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, cost: number, ctx: CastContext): void {
  const rng = unitRng(world, caster);
  const targets = effectTargets(world, caster, target, spell, ctx);
  if (targets.length !== 1) throw new Error(`spell ${spell.id}: a cast with ${targets.length} targets is not built`);
  caster.power = (caster.power ?? 0) - cost;
  if (cost > 0) state.lastSpend = at;
  const cooldown = cooldownOf(caster, spell, ctx);
  if (cooldown) state.cooldowns[spell.id] = at + cooldown;
  const [hit] = launchTargets(world, caster, target, spell, targets, ctx, rng, at) as [TargetHit];
  // SMSG_SPELL_GO after the launch phase (HandleLaunchPhase S l.4090, then SendSpellGo l.4093), before the CAST procs.
  emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
  procCast(world, caster, spell, ctx, !hit.miss && hit.crit, at);
  const channel = isChanneled(spell);
  const missile: Missile = { spell: spell.id, target: hit.unit.id, launched: at, lands: at + (channel ? 0 : travelTime(caster, hit.unit, spell)), miss: hit.miss, damage: hit.damage, crit: hit.crit, ctx };
  if (spell.cast.speed > 0 && !channel) {
    removeSpellMods(world, caster, ctx, at);
    state.missiles.push(missile);
    return;
  }
  if (channel) startChannel(world, caster, state, spell, target, at, ctx);
  land(world, caster, state, missile);
}

/**
 * A missile's arrival (S l.2623–3090), its FINISH (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716).
 * A channel stays in SPELL_STATE_CASTING after its FINISH phase (S l.4306–4307), so its Spell::finish, with the
 * RemoveSpellMods, comes at the channel's end or cancel (runner.ts).
 */
export function land(world: World, caster: Unit, state: CasterState, missile: Missile): void {
  const spell = spellInfo(missile.spell);
  state.log.push({ spell: spell.id, launched: missile.launched, landed: missile.lands, miss: missile.miss });
  hitTarget(world, caster, spell, missile.ctx, { unit: world.units[missile.target]!, miss: missile.miss, damage: missile.damage, crit: missile.crit }, missile.lands);
  procFinish(world, caster, spell, missile.ctx, !missile.miss && missile.crit, missile.lands);
  if (!isChanneled(spell)) removeSpellMods(world, caster, missile.ctx, missile.lands);
}

/**
 * Spell::cancel(bySelf = false) of the caster's cast under way (S l.3829–3911), as moving and death call it (death:
 * Unit::setDeathState → InterruptNonMeleeSpells(false) U l.11200–11201, l.4079–4092 → InterruptSpell U l.4007–4035):
 * - SPELL_STATE_PREPARING, a cast with a cast time or a channel before its first update: CancelGlobalCooldown
 *   (S l.3841–3842, l.9313). Its cost, cooldown and aura come at the cast (launch), so there are none to undo.
 * - A channel in SPELL_STATE_CASTING (S l.3854–3878): its aura goes from each hit target with AURA_REMOVE_BY_CANCEL, the
 *   cast's spell mods are taken (RemoveSpellMods); the GCD and the cooldown stay.
 * The caster may cast again from `at`, a channel's caster at its GCD's end.
 */
export function cancelCast(world: World, caster: Unit, at: number): void {
  const state = casterState(caster);
  const casting = state?.casting;
  if (!state || !casting) return;
  const spell = spellInfo(casting.spell);
  const category = spell.cast.gcdCategory;
  state.casting = null;
  caster.cast = null;
  if (casting.channel === "casting") {
    const target = world.units[casting.target];
    const held = target?.auras.find((a) => a.spell === casting.spell && a.source === caster.id);
    if (held) removeAuraEntry(world, target!, held, "cancel", at);
    removeSpellMods(world, caster, casting.ctx, at);
    state.readyAt = Math.max(at, state.gcd[category] ?? 0);
    return;
  }
  if (spell.cast.gcd && (state.gcd[category] ?? 0) > at) state.gcd[category] = at;
  state.readyAt = at;
}
castHooks.cancel = cancelCast;

/**
 * One target's part (DoAllEffectOnTarget S l.2623–3090): a dead target takes nothing (S l.2663); a miss sends its
 * miss and its HIT procs; else the aura (DoSpellHitOnUnit S l.3191–3332), each effect's hit handler, the damage
 * (crit bonus, resist, dealt, threat), then the HIT procs with the damage dealt (S l.2964–2968).
 */
export function hitTarget(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, t: TargetHit, at: number, amounts?: Record<number, number>): void {
  const target = t.unit;
  if (!target.alive) return;
  if (t.miss) {
    emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id });
    procHit(world, caster, target, spell, ctx, { damage: 0, crit: false, miss: true }, at);
    return;
  }
  const rng = unitRng(world, caster);
  // The aura's caster is the cast's original caster (TryRefreshStackOrCreate with m_originalCaster, S l.3252); its
  // holder follows the casting unit's targets.
  const auraCaster = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA)) applyAura(world, auraCaster, auraHolder(caster, target, spell), spell, at, rng, { ctx, ...(amounts ? { amounts } : {}) });
  for (const e of spell.effects) effectHit(world, caster, target, spell, e, at, rng, ctx, amounts);
  let dealt = 0;
  if (t.damage > 0) {
    const damage = t.crit ? critDamage(caster, target, spell, t.damage, ctx) : t.damage;
    const resisted = rollResist(rng, damage, caster.level, target.level, 0);
    dealt = damage - resisted;
    strike(world, caster, target, spell, dealt, { ...(t.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) }, ctx);
  }
  procHit(world, caster, target, spell, ctx, { damage: dealt, crit: t.crit, miss: false, launched: t.damage }, at);
}

/** Where a spell's aura goes: its aura effects' one target type (the caster for 1, else the target). */
function auraHolder(caster: Unit, target: Unit, spell: SpellInfo): Unit {
  return auraOnCaster(spell) ? caster : target;
}
/** Whether the spell's aura goes on its caster (its aura effects' one target type is 1); different ones are an error. */
export function auraOnCaster(spell: SpellInfo): boolean {
  const kinds = new Set(spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA).map((e) => e.target));
  if (kinds.size !== 1) throw new Error(`spell ${spell.id}: aura effects on different targets are not built`);
  return kinds.has(1);
}

/** SPELL_ATTR1_NO_THREAT (SD l.417). */
const NO_THREAT = { ex: 1, bit: 0x00000400 };

/**
 * ThreatManager::ForwardThreatForAssistingMe (TM l.772–798) with ignoreModifiers: the amount split evenly over the
 * creatures the assisted unit threatens (its _threatenedByMe: the living non-players with it on their threat list),
 * added unmodified for the assistant. Crowd-controlled creatures (UNIT_STATE_CONTROLLED, l.783–797) are not built:
 * no S1 creature is.
 */
function forwardAssistThreat(world: World, assistant: Unit, assisted: Unit, amount: number, spell: SpellInfo): void {
  if (hasAttr(spell, NO_THREAT)) return;
  const threatened = inWorld(world).filter((u) => u.alive && u.kind !== "player" && u.threat[assisted.id] !== undefined);
  if (!threatened.length) return;
  const each = f(amount / threatened.length);
  for (const u of threatened) addThreat(u, assistant, each, { ignoreModifiers: true });
}

/** The spell's ScriptName, if any; a name with no script built (neither a SpellScript nor an AuraScript of it) is an error, never skipped. */
export function checkScript(spell: SpellInfo): string | undefined {
  const name = scriptNameOf(spell.id);
  if (name !== undefined) requireScript("spell", spell.id, name);
  return name;
}

/** An effect's hit handler (Spell::HandleEffects, HIT_TARGET): its SpellScript's OnEffectHitTarget first. */
function effectHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number, rng: Rng, ctx: CastContext, amounts?: Record<number, number>): void {
  // School damage is the launch's, an aura DoSpellHitOnUnit's, a trigger the launch's (EffectTriggerSpell returns at HIT_TARGET, SpellEffects.cpp l.810–812).
  if (e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === EFFECT.APPLY_AURA || e.effect === EFFECT.TRIGGER_SPELL) return;
  const unit = e.target === 1 ? caster : target;
  const value = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  const name = checkScript(spell);
  const onHit = name !== undefined ? spellScripts[name]?.effectHitTarget?.[e.i] : undefined;
  if (onHit && inScript(name!, () => onHit(world, caster, unit, spell, value, at)) === "prevent") return;
  switch (e.effect) {
    case EFFECT.ENERGIZE: {
      // Spell::EffectEnergize (SpellEffects.cpp l.1975–2046): mana only in S1b; its special cases by id (l.2010–2037)
      // are none of the S1 spells. A dead or manaless unit gains nothing, a negative amount nothing; the gain's
      // threat, half the amount, goes to the creatures the unit threatens (Unit::EnergizeBySpell U l.8196–8206).
      if (e.misc !== 0) throw new Error(`spell ${spell.id}: energize of power ${e.misc} is not built`);
      if (!unit.alive || !unit.maxPower || value < 0) return;
      const before = unit.power ?? 0;
      unit.power = Math.min(unit.maxPower, before + value);
      if (unit.power !== before) emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount: unit.power - before });
      forwardAssistThreat(world, caster, unit, f(value / 2), spell);
      return;
    }
    default:
      throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} has no hit handler in the runner (its script would be ${name ?? "none"})`);
  }
}

/**
 * The damage dealt (Unit::DealDamage) and its threat (U l.1277–1280 → ThreatManager::AddThreat TM l.392–768); nothing
 * for no damage. A DoT's tick has no cast. A spell with SPELL_ATTR3_SUPPRESS_TARGET_PROCS adds no threat to a creature
 * not engaged (TM l.399–400): engaged here is a threat list with an entry (CreatureAI::IsEngaged, Creature.cpp
 * l.2963–2968, is not modelled per creature).
 */
export function strike(world: World, caster: Unit, target: Unit, spell: SpellInfo, damage: number, extra: { crit?: true; resisted?: number; tick?: true }, ctx?: CastContext): void {
  if (damage <= 0) return;
  // dealDamage applies takenModifier (defensives, sheet.physicalTaken) on top of damageTaken: 1 for a boss,
  // but a player target (S2 on) would count its taken modifiers twice and needs one path.
  dealDamage(world, caster, target, spell.id, damage, extra);
  if (!isAttackable(world, target)) return;
  if (hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS) && !target.threat.some((v) => v !== undefined)) return;
  addThreat(target, caster, threatOf(caster, spell, damage, ctx));
}

/**
 * One tick of a periodic effect (AuraEffect::PeriodicTick SAE l.1143–1209), by its aura type; the loop advanced
 * `next` before calling, so the tick's ms is `p.next - p.every`.
 */
export function tick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic): void {
  const at = p.next - p.every;
  switch (p.kind ?? AURA.PERIODIC_DAMAGE) {
    case AURA.PERIODIC_DAMAGE: damageTick(world, caster, holder, held, p, at); return;
    case AURA.OBS_MOD_POWER: {
      // HandleObsModPowerAuraTick (SAE l.6810–6842): max(amount, 0) × max power / 100 in uint32; nothing for a dead
      // holder or one without the power, nor for a permanent aura at full power; the gain's threat, half of it, to the
      // creatures the holder threatens (ForwardThreatForAssistingMe with ignoreModifiers, l.6840–6841).
      p.tick = (p.tick ?? 0) + 1;
      const e = spellInfo(held.spell).effects.find((x) => x.i === p.effect)!;
      // POWER_ALL (127, SD l.265) is the holder's power type, mana for every caster here; mana 0 is the only power built.
      if (e.misc !== 0 && e.misc !== 127) throw new Error(`aura ${held.spell}: OBS_MOD_POWER of power ${e.misc} is not built`);
      const max = holder.maxPower ?? 0, before = holder.power ?? 0;
      if (!holder.alive || !max) return;
      if (held.until === Infinity && before === max) return;
      holder.power = Math.min(max, before + Math.trunc((Math.max(p.amount, 0) * max) / 100));
      const gain = holder.power - before;
      if (gain) emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount: gain });
      forwardAssistThreat(world, caster, holder, f(gain * 0.5), spellInfo(held.spell));
      return;
    }
    case AURA.OBS_MOD_HEALTH: {
      // HandlePeriodicHealAurasTick (SAE l.6598–6736): CountPctFromMaxHealth(amount) with the holder's healing taken
      // mods. An amount of 0 (Evocation's, its glyph not worn) heals 0: no heal, no threat, and OBS_MOD_HEALTH raises no
      // procs (l.6733–6735). Any other amount is not built.
      p.tick = (p.tick ?? 0) + 1;
      checkHealthTick(held.spell, p.amount);
      return;
    }
    case AURA.PERIODIC_TRIGGER_SPELL: {
      // HandlePeriodicTriggerSpellAuraTick (SAE l.6032–6270): its generic cast at the end (l.6248–6267), triggered
      // (TRIGGERED_FULL_MASK) at the holder, by the aura's caster when the trigger needs an explicit unit target
      // (NeedsToBeTriggeredByCaster SI l.1083–1126), else by the holder itself. The by-id cases above it (l.6046–6244)
      // are none of the runner's spells.
      p.tick = (p.tick ?? 0) + 1;
      const spell = spellInfo(held.spell);
      const e = spell.effects.find((x) => x.i === p.effect)!;
      const trig = periodicTrigger(spell, e);
      const byCaster = trig.effects.some((x) => EXPLICIT_TARGETS.has(x.target));
      // Unit::CastSpell with the triggering aura: the original caster is that aura's caster (U l.1387–1389).
      castTriggered(world, byCaster ? caster : holder, holder, e.trigger, at, { triggeredBy: held.spell, originalCaster: caster.id, byAura: { holder, held, effect: p.effect } });
      return;
    }
    default: throw new Error(`aura ${held.spell}: periodic aura type ${p.kind} is not built in the runner`);
  }
}

/** OBS_MOD_HEALTH: only an amount of 0 is built (tick). */
function checkHealthTick(spell: number, amount: number): void {
  if (amount !== 0) throw new Error(`aura ${spell}: health ticks (HandlePeriodicHealAurasTick) are not built`);
}

/** A PERIODIC_TRIGGER_SPELL effect's trigger spell; the cases tick does not build are an error. */
function periodicTrigger(spell: SpellInfo, e: EffectData): SpellInfo {
  if (!e.trigger) throw new Error(`aura ${spell.id}: a periodic trigger without a trigger spell (SAE l.6040–6200) is not built`);
  if (hasAttr(spell, ATTR.IS_CHANNELED)) throw new Error(`aura ${spell.id}: the trigger of a channeled aura (NeedsToBeTriggeredByCaster SI l.1112–1123) is not built`);
  const trig = spellInfo(e.trigger);
  // The TARGET_CHECK_ENTRY branch (SI l.1089–1099, and its reagent cost SAE l.6263–6265) is not built.
  if (ENTRY_TARGETS.has(e.target) || ENTRY_TARGETS.has(e.targetB) || trig.effects.some((x) => ENTRY_TARGETS.has(x.target) || ENTRY_TARGETS.has(x.targetB)))
    throw new Error(`aura ${spell.id}: a periodic trigger with a TARGET_CHECK_ENTRY target (SI l.1089–1099) is not built`);
  return trig;
}

/**
 * A DoT's tick (AuraEffect::HandlePeriodicDamageAurasTick SAE l.6307–6457): the amount, damage taken (DOT),
 * a crit by the chance kept at apply (SpellCriticalDamageBonus), the resist, damage and threat, then its procs
 * (l.6436–6456) at the tick's own ms. A tick of nothing deals nothing and sends no damage event, but counts and
 * raises its procs. The caster's death does not stop it (Unit::RemoveAllAurasOnDeath U l.5423–5444 removes the dead
 * unit's own).
 */
function damageTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  const spell = spellInfo(held.spell);
  const rng = unitRng(world, caster);
  let damage = damageTaken(caster, holder, spell, Math.max(0, p.amount), "dot");
  const crit = rollChance(rng, p.crit);
  if (crit) damage = critDamage(caster, holder, spell, damage);
  p.tick = (p.tick ?? 0) + 1;
  let dealt = 0;
  if (damage > 0) {
    const resisted = rollResist(rng, damage, caster.level, holder.level, 0);
    dealt = damage - resisted;
    strike(world, caster, holder, spell, dealt, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) });
  }
  procPeriodic(world, caster, holder, spell, { damage: dealt, crit }, at);
}

/**
 * `triggeredBy`: the triggering aura's spell; `originalCaster`: that aura's caster, the cast's m_originalCaster
 * (Unit::CastSpell U l.1387–1389), kept when it is not the casting unit.
 */
export interface TriggerOptions { amounts?: Record<number, number>; triggeredBy?: number; originalCaster?: number; byAura?: TriggerAura }

/**
 * The triggering aura effect itself (Spell::prepare's triggeredByAura): its holder, its entry (null for a sheet's passive
 * aura) and the effect's index. Needed when the triggering spell has a periodic effect: a failed cast may end it.
 */
export interface TriggerAura { holder: Unit; held: Aura | null; effect: number }

/** SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD, SPELL_ATTR2_ALLOW_DEAD_TARGET (SD l.393, l.444); SPELL_ATTR0_PASSIVE is ATTR.PASSIVE. */
const PASSIVE = ATTR.PASSIVE, ALLOW_CAST_WHILE_DEAD = { ex: 0, bit: 0x00800000 }, ALLOW_DEAD_TARGET = { ex: 2, bit: 0x00000001 };
/** TARGET_FLAG_* (SpellInfo.h l.45–72): UNIT, UNIT_ENEMY, the unit mask; the dead-target ones (IsAllowingDeadTarget SI l.1272–1275); the unit kinds not built. */
const TF = { UNIT: 0x2, UNIT_ENEMY: 0x80, UNIT_MASK: 0x2 | 0x4 | 0x8 | 0x80 | 0x100 | 0x400 | 0x10000 | 0x100000, DEAD: 0x200 | 0x400 | 0x8000,
  NOT_BUILT: 0x4 | 0x8 | 0x100 | 0x10000 | 0x100000 } as const;
/**
 * SpellInfo::GetExplicitTargetMask (_InitializeExplicitTargetMask SI l.3029–3055) for the implicit targets the runner
 * builds: Spell.dbc's Targets, UNIT_ENEMY for reference TARGET with check ENEMY (6, 53; SI l.151–166), UNIT for 25;
 * 1 (the caster) and 16 (the destination) add no unit flag. EFFECT_IMPLICIT_TARGET_EXPLICIT effects without targets
 * (l.3042–3052) are not built (effectTargets throws on target 0).
 */
export function explicitTargetMask(spell: SpellInfo): number {
  let mask = spell.cast.targets ?? 0;
  for (const e of spell.effects) for (const k of [e.target, e.targetB]) {
    if (k === 6 || k === 53) mask |= TF.UNIT_ENEMY;
    else if (k === 25) mask |= TF.UNIT;
  }
  return mask;
}
/**
 * Whether the spell keeps a unit target: InitExplicitTargets (S l.773–783) drops a unit target from a spell whose explicit
 * target mask has no unit flag, such as a self channel; its effects then take the caster.
 */
export const takesUnitTarget = (spell: SpellInfo): boolean => (explicitTargetMask(spell) & TF.UNIT_MASK) !== 0;

/** The periodic aura types (AuraEffect::CalculatePeriodic SAE l.604–625). */
const PERIODIC_AURAS: ReadonlySet<number> = new Set([3, 8, 20, 21, 23, 24, 48, 53, 62, 64, 89, 162, 226, 227]);

/**
 * Spell::CheckCast(true) as Spell::prepare runs it for every spell, triggered ones too (S l.3655), in the parts a
 * TRIGGERED_FULL_MASK cast does not skip and the runner builds; true when the cast may go on:
 * - the caster dead (S l.5876–5878): it fails with a triggering aura, unless the spell is passive or may be cast while dead;
 * - the unit target is the explicit one only when the spell's explicit target mask has a unit flag; otherwise
 *   InitExplicitTargets drops it (S l.773–783) and the target checks below do not run (a self spell cast "at" another);
 * - CheckExplicitTarget (S l.6097–6107, SI l.1870–1903): an enemy-target spell needs an attackable unit (the original
 *   caster's view, a player's: isAttackable); skipped for a passive spell at itself, and for a triggered spell with a
 *   triggering aura cast at the caster;
 * - CheckTarget of the unit target (S l.6109–6113, SI l.1806–1807): a dead target fails unless the spell allows it;
 * - CheckRange (S l.6252, l.7347–7404), strict, for a unit target other than the caster: RangeEntry 1 is exempt
 *   (l.7360–7361); the destination check (l.7433–7439) has no destination yet at prepare.
 * Not built: line of sight (S l.6131–6150; no S1 arena has walls), the rest of CheckTarget (SI l.1677–1800: visibility,
 * EXCLUDE_CASTER, peaceful targets, ghosts, tapped), facing, min ranges, the friendly maximum range (a unit target that
 * is a player other than the caster throws).
 */
function checkCast(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, opts: TriggerOptions, ctx: CastContext): boolean {
  const auraTriggered = opts.triggeredBy !== undefined;
  if (!caster.alive && !hasAttr(spell, PASSIVE) && !hasAttr(spell, ALLOW_CAST_WHILE_DEAD) && auraTriggered) return false;
  const needed = explicitTargetMask(spell);
  const unit = needed & TF.UNIT_MASK ? explicit : null;
  if (!unit) return true;
  checkTargetFlags(spell);
  const enemy = (needed & TF.UNIT_ENEMY) !== 0;
  const skipExplicit = (hasAttr(spell, PASSIVE) && unit === caster) || (auraTriggered && unit === caster && enemy);
  if (enemy && !skipExplicit) {
    const by = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
    if (by.kind !== "player") throw new Error(`spell ${spell.id}: IsValidAttackTarget for a creature caster is not built`);
    if (!isAttackable(world, unit)) return false;
  }
  if (!unit.alive && !hasAttr(spell, ALLOW_DEAD_TARGET) && !(needed & TF.DEAD)) return false;
  if (unit !== caster && spell.cast.rangeIndex !== 1) {
    if (unit.kind === "player") throw new Error(`spell ${spell.id}: the range at a player (GetSpellMaxRangeForTarget's friendly maximum) is not built`);
    if (!inRange(caster, unit, spell, true, ctx)) return false;
  }
  return true;
}

/** CheckExplicitTarget's target flags that checkCast does not build, for a spell that keeps a unit target. */
function checkTargetFlags(spell: SpellInfo): void {
  const needed = explicitTargetMask(spell);
  if (needed & TF.UNIT_MASK && needed & TF.NOT_BUILT) throw new Error(`spell ${spell.id}: CheckExplicitTarget of the target flags ${needed} is not built`);
}

/**
 * A channel that the decider casts (runner.ts startCast): one with a cast time is not built. Before a fight, the base
 * cast time stands for the one with spell mods.
 */
export function checkChannelCastTime(spell: SpellInfo, time: number): void {
  if (isChanneled(spell) && time > 0) throw new Error(`spell ${spell.id}: a channel with a cast time is not built in the runner`);
}

/**
 * A failed triggered cast (S l.3656–3666): a player's cast whose triggering aura effect is periodic, of an aura not
 * passive, ends that aura at once (SetDuration(0)): it expires at this ms, by the runner's expiry (mode expire).
 */
function failTriggered(caster: Unit, opts: TriggerOptions, at: number): void {
  if (opts.triggeredBy === undefined || caster.kind !== "player") return;
  const record = recordOf(opts.triggeredBy);
  if (!record) throw new Error(`spell ${opts.triggeredBy}: the triggering aura's record is not exported`);
  const periodic = (i: number): boolean => PERIODIC_AURAS.has(record.effects.find((e) => e.i === i)?.aura ?? 0);
  if (!opts.byAura) {
    if (record.effects.some((e) => periodic(e.i))) throw new Error(`spell ${opts.triggeredBy}: a failed trigger of a periodic aura needs its aura entry (TriggerOptions.byAura)`);
    return;
  }
  const { held, effect } = opts.byAura;
  if (!periodic(effect) || recordHasAttr(record, PASSIVE) || !held) return;
  if (held.until > at) held.until = at;
}

/** What castTriggered does not build for a spell: an effect, a travel time, a channel. */
function checkTriggered(spell: SpellInfo): void {
  checkEffects(spell);
  if (spell.cast.speed > 0) throw new Error(`spell ${spell.id}: a triggered spell with a travel time is not built`);
  // TRIGGERED_CAST_DIRECTLY casts a channel with a duration through the spell's update, not at once (S l.3771).
  if (isChanneled(spell)) throw new Error(`spell ${spell.id}: a triggered channel is not built`);
}

/**
 * The parts of a cast that depend on the spell alone, checked before a fight (runner.ts enableCaster) with the errors
 * the cast would raise: its effects (checkEffects), as a triggered cast (`triggered`: no travel time, no channel), its
 * targets (targetKind), its launch triggers (launchTriggerNeedsTarget), its aura's holder (auraOnCaster), its script
 * (checkScript), its periodic triggers (tick's periodicTrigger), its health ticks (checkHealthTick, with the effect's
 * base value), its aura (auras.ts checkAuraBuilt), its crit roll at the launch (rolls.ts checkCritBuilt, for a spell
 * that can crit), the target flags of a triggered cast (checkCast's checkTargetFlags), a decider's channel with a cast
 * time (checkChannelCastTime, the base cast time), and its proc events' flags (procs.ts procFlagsOf: the positivity, the
 * damage class), which every cast raises. Not here: the throws that need the caster's auras (PERIODIC_HASTE, a DoT's
 * crit with ABILITY_PERIODIC_CRIT, the spell mods on a health tick's amount); those stay errors in the fight.
 */
export function checkCastable(spell: SpellInfo, triggered: boolean): void {
  if (triggered) { checkTriggered(spell); checkTargetFlags(spell); }
  else { checkEffects(spell); checkChannelCastTime(spell, spell.cast.castTime); }
  targetKind(spell);
  for (const e of spell.effects) {
    if (e.effect === EFFECT.TRIGGER_SPELL) launchTriggerNeedsTarget(spell, e);
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.PERIODIC_TRIGGER_SPELL) periodicTrigger(spell, e);
    // The smallest and the largest roll (points + 0 … dieSides − 1).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.OBS_MOD_HEALTH) { checkHealthTick(spell.id, e.points); checkHealthTick(spell.id, e.points + Math.max(e.dieSides - 1, 0)); }
  }
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect))) checkAuraBuilt(spell);
  if (isCritCapable(spell)) checkCritBuilt(spell);
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA)) auraOnCaster(spell);
  checkScript(spell);
  procFlagsOf(spell);
}

/**
 * Unit::CastSpell(target, spell, TRIGGERED_FULL_MASK) (SpellDefines.h l.142–158): no cast time, cost, cooldown or
 * GCD; cast at once (S l.3801–3803) and each target hit at once (handle_immediate S l.4239–4308). A harmful spell
 * rolls hit on each enemy (O l.3750–3835), unless ALWAYS_HIT. No CAST phase procs (S l.4112); HIT and FINISH as any
 * cast, then Spell::finish's RemoveSpellMods (S l.4713–4716).
 */
export function castTriggered(world: World, caster: Unit, explicit: Unit | null, id: number, at: number, opts: TriggerOptions = {}): void {
  checkScriptCast(id);
  outsideScripts(() => castTriggeredNow(world, caster, explicit, id, at, opts));
}
function castTriggeredNow(world: World, caster: Unit, explicit: Unit | null, id: number, at: number, opts: TriggerOptions): void {
  const spell = spellInfo(id);
  checkTriggered(spell);
  const ctx: CastContext = { spell: id, applied: [], triggered: true, ...(opts.triggeredBy !== undefined ? { triggeredBy: opts.triggeredBy } : {}),
    ...(opts.originalCaster !== undefined && opts.originalCaster !== caster.id ? { originalCaster: opts.originalCaster } : {}) };
  // Spell::prepare's CheckCast (S l.3655), before the targets are selected.
  if (!checkCast(world, caster, explicit, spell, opts, ctx)) { failTriggered(caster, opts, at); return; }
  const rng = unitRng(world, caster);
  const targets = effectTargets(world, caster, explicit, spell, ctx);
  const hits = launchTargets(world, caster, explicit, spell, targets, ctx, rng, at, opts.amounts);
  // SMSG_SPELL_GO after the launch phase (S l.4090–4093), with the cast's unit target: for an area at a target, the
  // explicit target (the destination's unit, which need not be the first unit hit).
  emit(world, { e: "spell", unit: caster.id, spell: id, target: (isTargetArea(spell) ? explicit : targets[0])?.id ?? null });
  for (const hit of hits) hitTarget(world, caster, spell, ctx, hit, at, opts.amounts);
  procFinish(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  removeSpellMods(world, caster, ctx, at);
}

/**
 * EventProcessor::CalculateQueueTime (EventProcessor.cpp l.164–167): m_time + delay − m_time % delay, the next multiple
 * of `delay` on the caster's event clock strictly after `at` (0 < wait ≤ delay), as world time. The clock is world
 * time plus the state's eventOffset.
 */
export function queueTime(state: CasterState, delay: number, at: number): number {
  const clock = at + state.eventOffset;
  return at + delay - (((clock % delay) + delay) % delay);
}

/** A cast on the caster's event queue (Unit::m_Events), run by the runner at its exact ms. */
export function queueCast(caster: Unit, item: Queued): void {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} queues spell ${item.spell} but is not a caster (enableCaster)`);
  checkScriptCast(item.spell);
  state.queue.push(item);
}

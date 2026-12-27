// The bots' bodies: they walk to the director's order, step out of burning ground, react to a unit
// running at them, and fight through output models (damage, healing and threat per second) or, the spell
// runner's casters (casters.ts), through their rotations. The models
// stand in for mod-playerbots' rotations; their figures are [I] until calibrated against AzerothCore
// runs and Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10). What the fight holds (its
// burning ground, its pursuits, who cannot act, what to hit before the boss, the reactions a placement
// may name) comes from the boss module (src/engine/boss.ts).

import { flyTo } from "./dream.ts";
import { wayRound } from "./withinRange.ts";
import type { Role, RunState, Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import type { BossModule, MechanicDef, Zone } from "./boss.ts";
import type { Mechanic } from "./playbook.ts";
import { addAura, addDamageThreat, dealDamage, hasAura, heal, isRunnerTaunt, meleeRange, stacksOf, strike, taunt } from "./combat.ts";
import { auraHooks } from "./spells/hooks.ts";
import { CHARMED_STRIKE, MODELS, inReach } from "./models.ts";
import { isMoving, withinMeleeRange } from "./spells/reach.ts";
import { angleTo, dist, dist3, offset, type Vec } from "./geometry.ts";
import { movePoint, normalize as normalizeAngle, stopMoving } from "./movement.ts";
import { planMove as planned, waitsForChannel } from "./channelGuard.ts";
import { inPhaseOf, samePhase } from "./phase.ts";
import { interruptCastEffect, interruptModuleCast, isSilenced, moduleCastRefusal, startCast } from "./creature.ts";
import { CROWD_CONTROL_CASTS } from "./bosses/casts.ts";
import { AURA_EFFECTS, EFFECT, moduleCastOf, PREVENTION, recordOf, specTalentsOf, spellInfo } from "./spells/data.ts";
import { isImmuneToEffect, isImmuneToSpell } from "./spells/immunity.ts";
import { bossFor, emit, inWorld, type System } from "./world.ts";
import { hisShare } from "./sharing.ts";
import { bossOf } from "./bosses/index.ts";
import { boss } from "./director.ts";
import { isAttackable } from "./units.ts";
import { runningDefensive, useDefensive } from "./defensives.ts";
import { divineSacrificeRules } from "./divineSacrifice.ts";
import { ownCastRules, ruleHolds, restsByRules } from "./ownRules.ts";
import { priestRules } from "./priestRules.ts";
import { raidHeroism } from "./raidHeroism.ts";
import { dropThreat } from "./threatDrops.ts";
import { casterState } from "./spells/state.ts";
import { attackersWithin } from "./spells/view.ts";
import { cancelCast } from "./spells/cast.ts";
import { AURA, MODELLED_CONTROL, addPct, heldAmount, holdsControl } from "./spells/mods.ts";
import { setAim } from "./casters.ts";
import { overThreat, restsWeapon, swapsByThreat } from "./threatHold.ts";
import { clearWay, frontPoint, inFront, inside } from "./fronts.ts";
import { wayDistance } from "./kite.ts";
import { canCast, requestCast } from "./spells/runner.ts";
import { FORM_RECASTS, INTERRUPT, isMeleeSpec, KITS, specKeyOf } from "./character/specs.ts";
import { charmStep, formsTaken } from "./charmAi.ts";
import { startAttack, stopAttack } from "./spells/swing.ts";
import { diminishedToImmune } from "./spells/diminishing.ts";
import { healTarget } from "./healTarget.ts";
import { defOf, hasHabit, mechanicHolds, valueOf } from "./builtin.ts";
import { modelHeal, modelHit } from "./modelProcs.ts";
import { answerResurrect } from "./spells/resurrect.ts";
import { useSelfRes } from "./spells/selfRes.ts";

export { MODELS } from "./models.ts";

/** The class's taunt: Taunt, Hand of Reckoning, Dark Command, Growl (30 yd, 8 s cooldown each). */
export const TAUNT: Record<string, number> = { warrior: 355, paladin: 62124, deathknight: 56222, druid: 6795 };
const TAUNT_RANGE = 30, TAUNT_COOLDOWN = 8000;

/** Hurricane 48467 and the enemies it is kept up for (HurricaneChannelCheckTrigger's minEnemies). */
const HURRICANE = 48467, HURRICANE_ENEMIES = 3;
/**
 * mod-playerbots' "hurricane channel check" (PB Ai/Class/Druid/DruidTriggers.cpp l.108–131, its "cancel channel" at 22,
 * GenericDruidStrategy.cpp l.168): a druid channelling Hurricane stops when fewer than 3 of the attackers are in its area.
 */
function stopThinHurricane(world: World, bot: Unit): void {
  const state = casterState(bot);
  if (state?.casting?.spell !== HURRICANE || state.casting.channel !== "casting") return;
  const area = state.areas.find((x) => x.spell === HURRICANE);
  if (area && attackersWithin(world, area.pos, area.radius, bot) < HURRICANE_ENEMIES) cancelCast(world, bot, world.time);
}

/** A runner unit whose kit (specs.ts KITS) has its class taunt: it taunts through the runner. */
const runnerTaunts = (bot: Unit): boolean => casterState(bot) !== undefined && KITS[specKeyOf(bot)]?.includes(TAUNT[bot.cls ?? ""] ?? 355) === true;

/**
 * A tank's class taunt (TAUNT) at `target` (S2c1 Task 11): a runner unit whose kit has it requests it through the runner
 * (spells/runner.ts requestCast; castable.ts decides: cooldown, range, target; the hit and the creature's taunt immunity are
 * the spell's, spells/immunity.ts) and reports whether it asked; its cooldown is the spell's, so no tauntReady is kept. A model
 * unit taunts as before (combat.ts taunt: the module's tauntImmune, the [I] 8 s) and reports whether it took.
 */
function tauntWith(world: World, bot: Unit, target: Unit): boolean {
  const spell = TAUNT[bot.cls ?? ""] ?? 355;
  if (runnerTaunts(bot)) {
    const intent = { spell, target: target.id };
    if (canCast(world, bot, intent, world.time) !== null) return false;
    requestCast(bot, intent, world.time);
    return true;
  }
  emit(world, { e: "spell", unit: bot.id, spell, target: target.id });
  const took = taunt(world, bot, target, spell);
  bot.ai.tauntReady = world.time + TAUNT_COOLDOWN;
  return took;
}

/**
 * Whether the boss ignores a taunt-at-stacks rule's taunt from this tank: the module's tauntImmune, which holds the creature's
 * template row from its spawn (spells/data.ts templateTauntImmune: heroic Deathwhisper's creature_immunities −287, ATTACK_ME
 * and MOD_TAUNT; Fable, 23 Nov 2026: the row wins for every tank) and a script's own (boss_lady_deathwhisper.cpp l.326–327); a
 * runner tank's Dark Command asks the template as well (isImmuneToSpell), which then agrees.
 */
function ignoresTaunt(world: World, bot: Unit, b: Unit): boolean {
  if (b.tauntImmune) return true;
  return runnerTaunts(bot) && isImmuneToSpell(world, b, spellInfo(TAUNT[bot.cls ?? ""]!));
}

/**
 * Whether this tank keeps his taunt for the coming swap: a taunt-at-stacks rule of his slot names the boss's timer that puts its aura on the
 * holder, another tank holds him, and the timer comes before a taunt used now is ready again. Without it a taunt spent on a Blood Beast
 * delayed the swap on Saurfang's Rune of Blood by 3-8 s, in which he leeched the tank, healed himself twentyfold and often killed him
 * (measured 23 Dec 2026, 25H: every late swap of three fights had one).
 */
function keepsTaunt(world: World, module: BossModule, run: RunState, bot: Unit, b: Unit): boolean {
  if (!hasHabit(world, "keep-taunt") || !b.alive || b.target === null || b.target === bot.id || world.units[b.target]?.role !== "tank") return false;
  return rulesOf(world, module).some(({ rule, def }) => {
    if (def.rule !== "taunt-at-stacks" || def.timer === undefined || !rule.slots.includes(run.slotOf[bot.id] ?? "") || !mechanicHolds(world, rule, bot, b)) return false;
    const id = module.timers[def.timer];
    if (id === undefined) throw new Error(`boss module "${module.id}" has no timer "${def.timer}"`);
    const at = b.ai.timers?.find((each) => each.id === id)?.at;
    return at !== undefined && at - world.time <= TAUNT_COOLDOWN + 500;
  });
}

/**
 * mod-playerbots' LoseAggroTrigger on the bot's current target (PB Ai/Base/Trigger/GenericTriggers.cpp l.109–115): never at a
 * player (no threat list), else !HasAggroValue (PB Ai/Base/Value/AttackerCountValues.cpp l.13–32). HasAggro holds without a
 * victim (Marrowgar's Bone Storm: nothing fires), when the victim is the bot, and, for a bot that is not the explicit main tank
 * (PlayerbotAI::IsExplicitMainTank, PB Bot/PlayerbotAI.cpp l.2555–2567: the raid's MEMBER_FLAG_MAINTANK, here run.mainTank),
 * when the victim is any tank; for the main tank only himself counts.
 */
export function losesAggro(world: World, run: RunState, bot: Unit, target: Unit): boolean {
  if (target.kind === "player") return false;
  if (target.target === null) return false;
  const victim = world.units[target.target];
  if (!victim) return false;
  if (victim.id === bot.id) return false;
  return !(bot.id !== run.mainTank && victim.kind === "player" && victim.role === "tank");
}

/** How far a tank's target may stand that no tank holds: Icy Touch's 20 yd (Spell.dbc), the Blood Death Knight's opener at range. */
const LOOSE_RANGE = 20;

/**
 * A tank's target among the adds of his kill order, as mod-playerbots' FindTankTargetSmartStrategy ranks them (PB Ai/Base/Value/
 * TankTargetValue.cpp l.52–108): first one he has no aggro on, the nearest; then, of those in his melee reach, the one with his lowest threat
 * (so his hits go round them). None: the kill order's own choice stands. Ours differs:
 * - an add on another tank is held (HasAggroValue counts only himself for the main tank): the two do not take each other's adds [I];
 * - a loose one in melee reach comes before a nearer rule, and one out of it only within LOOSE_RANGE: mod-playerbots walks to it, here
 *   only the plan moves a bot, so he turns to it with his taunt and his spells of range;
 * - one without a victim (a Bone Spike) is not his to hold: HasAggro is true for it (AttackerCountValues.cpp l.13–32).
 * Exported for the tests.
 */
export function tankTarget(world: World, bot: Unit, adds: readonly Unit[]): Unit | undefined {
  const mine = [...new Set(adds)].filter((u) => u.alive && u.target !== null);
  const nearest = (list: Unit[]): Unit | undefined => list.sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
  const loose = mine.filter((u) => world.units[u.target!]?.role !== "tank");
  const threat = (u: Unit): number => u.threat[bot.id] ?? 0;
  return nearest(loose.filter((u) => inReach(bot, u)))
    ?? nearest(loose.filter((u) => dist(u.pos, bot.pos) <= LOOSE_RANGE + u.combatReach + bot.combatReach))
    ?? mine.filter((u) => u.target === bot.id && inReach(bot, u)).sort((x, y) => threat(x) - threat(y) || x.id - y.id)[0];
}

/** Righteous Defense 31789: TankPaladinStrategy's "hand of reckoning" node's alternative (S6c1). */
const RIGHTEOUS_DEFENSE = 31789;

/**
 * The trigger's action for a runner tank (S2c1 Task 12 [Fable, 24 Nov 2026]): BloodDKStrategy's "lose aggro" → "dark command" at
 * ACTION_HIGH + 3 (PB Ai/Class/Dk/Strategy/BloodDKStrategy.cpp l.132–138), its class taunt (TAUNT) as a request through the runner:
 * castable.ts decides range and cooldown, the spell its hit roll. The node's alternative "death grip" (l.71–81) is not in the
 * kit (specs.ts KITS), so a Dark Command that cannot be cast is nothing. PlayerbotAI::CanCastSpell refuses a target immune to
 * the spell (PB Bot/PlayerbotAI.cpp l.3499), as the module's tauntImmune does. No chase: where he stands is the playbook's.
 * The model tanks keep their own rules above (no taunt-back).
 * The paladin (S6c1): TankPaladinStrategy's "lose aggro" → "hand of reckoning" at ACTION_HIGH + 7 (PB Ai/Class/Paladin/Strategy/
 * TankPaladinStrategy.cpp l.115–122); when Hand of Reckoning cannot be cast, its node's alternative "righteous defense" (l.52–60)
 * [Fable, 5 Dec 2026, answer 6] at the current target's victim (CastRighteousDefenseAction::GetTarget, PB Ai/Class/Paladin/Actions/
 * PaladinActions.cpp l.65–72), a friend, through the runner (its attackers are the spell's: SE l.738–766, the caster's random stream).
 * Exported for the tests.
 */
export function tauntBack(world: World, bot: Unit, target: Unit): void {
  const intent = { spell: TAUNT[bot.cls ?? ""]!, target: target.id };
  if (target.tauntImmune || isImmuneToSpell(world, target, spellInfo(intent.spell))) return;
  if (canCast(world, bot, intent, world.time) === null) { requestCast(bot, intent, world.time); return; }
  const victim = target.target === null ? undefined : world.units[target.target];
  if (!victim || victim.kind !== "player" || !KITS[specKeyOf(bot)]?.includes(RIGHTEOUS_DEFENSE)) return;
  const alternative = { spell: RIGHTEOUS_DEFENSE, target: victim.id };
  if (canCast(world, bot, alternative, world.time) === null) requestCast(bot, alternative, world.time);
}

/**
 * The human tank's accepted taunt at the boss moves the main tank to him (S6c2 [Fable, 6 Dec 2026, Q4]). mod-playerbots makes no human/bot
 * difference: HasAggroValue::Calculate (PB Ai/Base/Value/AttackerCountValues.cpp l.13–32) lets the explicit main tank (IsExplicitMainTank,
 * PB Bot/PlayerbotAI.cpp l.2555–2567, MEMBER_FLAG_MAINTANK) count only himself as the victim, and LoseAggroTrigger (PB Ai/Base/Trigger/
 * GenericTriggers.cpp l.109–115) taunts back; a human there would move the main-tank flag, and our controls have no chat or raid-frame flag,
 * so the accepted taunt is that assignment, the same rule as a bot's taunt-at-stacks request. Bounds [Fable]:
 * - a controlled player whose role is tank only; any other's taunt leaves it, and the main tank taunts back as before;
 * - only a taunt the server accepted at the boss: a runner SPELL_AURA_MOD_TAUNT aura of his applied on the boss (Hand of Reckoning, Dark
 *   Command, or Righteous Defense's 31790 when it pulls the boss); a missed, immune or refused cast applies none and changes nothing;
 * - the way back is only the playbook's swap rules (a bot's taunt-at-stacks request, below); losesAggro keeps a bot that is not the main
 *   tank from taunting a tank victim, so nothing takes the boss off the human automatically.
 */
auraHooks.on((world, unit, aura, applied) => {
  if (!applied || unit.kind !== "boss" || !world.run || !isRunnerTaunt(aura)) return;
  const source = world.units[aura.source];
  if (source?.kind === "player" && source.ai.controlled && source.role === "tank") world.run.mainTank = source.id;
});

export { INTERRUPT } from "./character/specs.ts";
/** The class crowd controls (Spell.dbc: range, cast time, cooldown; on a player at most 10 s, AzerothCore SpellMgr.cpp GetDiminishingReturnsLimitDuration l.324–377). */
export const CROWD_CONTROL: Record<string, { spell: number; range: number; cast: number; duration: number; cooldown: number }> = {
  mage: { spell: 12826, range: 30, cast: 1500, duration: 10000, cooldown: 0 },       // Polymorph
  druid: { spell: 33786, range: 20, cast: 1500, duration: 6000, cooldown: 0 },       // Cyclone
  shaman: { spell: 51514, range: 20, cast: 1500, duration: 10000, cooldown: 45000 }, // Hex
  warlock: { spell: 6215, range: 20, cast: 1500, duration: 10000, cooldown: 0 },     // Fear
  rogue: { spell: 2094, range: 10, cast: 0, duration: 10000, cooldown: 180000 },     // Blind
};
const CONTROL_SPELLS = new Set(Object.values(CROWD_CONTROL).map((c) => c.spell));
// creature.ts silenceApplied and moduleCastRefusal read their PreventionType from the module casts' export (bosses/casts.ts CROWD_CONTROL_CASTS).
for (const spell of CONTROL_SPELLS) if (!CROWD_CONTROL_CASTS.includes(spell)) throw new Error(`crowd control ${spell}: not in bosses/casts.ts CROWD_CONTROL_CASTS`);
// mods.ts isControlled sees these auras (they have no record) only through MODELLED_CONTROL: one missing there is an error.
for (const spell of CONTROL_SPELLS) if (MODELLED_CONTROL[spell] === undefined) throw new Error(`crowd control ${spell}: whether it makes UNIT_STATE_CONTROLLED is not in mods.ts MODELLED_CONTROL`);

/**
 * The charm's damage done on a charmed model's stand-in strike: AddPct of each held runner aura's MOD_DAMAGE_PERCENT_DONE whose misc holds
 * the physical school (71289 effect 1: +200, misc 127). A player holds it in its weapons' UNIT_MOD_DAMAGE TOTAL_PCT
 * (UpdateDamagePctDoneMods U l.11808–11844; MeleeDamageBonusDone skips the physical school, U l.10024); a model has no weapons, so the
 * factor multiplies its strike. 1 without.
 */
export function charmedDoneFactor(unit: Unit): number {
  let factor = 1;
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_DAMAGE_PERCENT_DONE && (e.misc & 1)) factor = addPct(factor, heldAmount(a, e));
  }
  return factor;
}

/** Whether a unit is under one of the boss module's charms (it fights for the boss). */
export const charmed = (module: BossModule, unit: Unit): boolean => module.charms.some((spell) => hasAura(unit, spell));
/**
 * Whether a model's output is spells, by its class (and, for the hybrid classes, the spec its role stands for): a silence (a player's on a
 * player, the silence primitive) stops it, since a healer's and a caster's spells are of PreventionType SILENCE (CheckCasterAuras S
 * l.7222–7223); a hunter's shots and a melee's or tank's strikes are of PreventionType 0 or PACIFY and go on (Fable, 7 Dec 2026: silence
 * stops casters, not physical attackers; by the model's class, not by "ranged"). The model has no spells to tell apart. A class and role
 * pair in neither list is an error.
 */
const SPELL_MODELS: Readonly<Record<string, readonly Role[]>> = {
  mage: ["ranged"], warlock: ["ranged"], priest: ["ranged", "healer"], druid: ["ranged", "healer"], shaman: ["ranged", "healer"], paladin: ["healer"],
};
const PHYSICAL_MODELS: Readonly<Record<string, readonly Role[]>> = {
  hunter: ["hunter"], rogue: ["melee"], warrior: ["melee", "tank"], deathknight: ["melee", "tank"], paladin: ["melee", "tank"], druid: ["melee", "tank"], shaman: ["melee"],
};
function castsSpells(bot: Unit): boolean {
  const cls = bot.cls ?? "", role = bot.role!;
  if (SPELL_MODELS[cls]?.includes(role)) return true;
  if (PHYSICAL_MODELS[cls]?.includes(role)) return false;
  throw new Error(`${bot.name} (${cls} ${role}): whether a silence stops its model's output is not built (bots.ts castsSpells)`);
}

const controlled = (unit: Unit): boolean => unit.auras.some((a) => CONTROL_SPELLS.has(a.spell));
/**
 * A runner bot whose kit holds its class's control (specs.ts KITS), at a runner target: it casts the spell itself, not the modelled control.
 * A model target keeps the modelled one (the spell's aura needs the target's runner state: polymorph.ts's regeneration clock).
 */
const runnerControl = (bot: Unit, spell: number, target: Unit): boolean =>
  casterState(bot) !== undefined && casterState(target) !== undefined && (KITS[specKeyOf(bot)]?.includes(spell) ?? false);

/**
 * The controls damage broke under a player's present charm (ccBroken): one that went before its time. The same spell is not tried at him
 * again under it (crowdControl; 23 Dec 2026, [I]). In 25 heroic the raid's own areas and bleeds broke 38 of 45 Polymorphs within 3 s, some
 * at once, and each new one cost the mage the Fireball under way; the druids' Cyclone lets no damage through and holds.
 */
auraHooks.on((_world, unit, aura, applied, at) => {
  const ai = unit.ai as { charmSeen?: number; ccBroken?: number[] };
  if (applied || ai.charmSeen === undefined || !CONTROL_SPELLS.has(aura.spell) || at >= aura.until) return;
  if (!ai.ccBroken?.includes(aura.spell)) (ai.ccBroken ??= []).push(aura.spell);
});
/** Whether `bot`'s crowd control is under way at, or holds, a player other than `unit` (crowdControl: one target a bot). */
function controlsAnother(world: World, bot: Unit, unit: Unit, spell: number): boolean {
  return inWorld(world).some((u) => u !== unit && u.kind === "player" && u.alive
    && ((u.ai as { ccPending?: { by: number } }).ccPending?.by === bot.id || u.auras.some((a) => a.spell === spell && a.source === bot.id)));
}
/** Killing Spree's 2 s (51690) and the way out after it, in ms [I]. */
const SPREE = 2500;
/**
 * Whether a hunter the bot's order has it run from (Order.react: a Vengeful Shade) would come within the react distance before a cast of
 * `cast` ms ended: another helper takes the control (22 Dec 2026: helpers stood casting Cyclone and Polymorph until the Shade had them).
 */
function hunted(world: World, run: RunState, module: BossModule, bot: Unit, cast: number): boolean {
  const order = run.orders[bot.id];
  if (order?.react === undefined || module.reactions[order.react]?.capability !== "flee") return false;
  return module.pursuits(world).some((p) => {
    const source = world.units[p.source];
    return p.target === bot.id && !!source && dist(source.pos, bot.pos) <= (order.reactDistance ?? 10) + (cast / 1000) * source.runSpeed;
  });
}
/**
 * The playbook's crowd-control rules: for each charmed player not yet controlled, once its charm has
 * been on INTERRUPT_DELAY, the first bot of the rule's slots (by unit id) with its class crowd control
 * ready and in range casts it; when the cast ends the control holds the charmed player for its
 * duration (or the charm's rest). One control per charmed player at a time.
 */
function crowdControl(world: World, run: RunState, module: BossModule): void {
  for (const unit of inWorld(world)) {
    if (unit.kind !== "player") continue;
    const ai = unit.ai as { charmSeen?: number; ccPending?: { by: number; at: number; spell: number; duration: number; cast: boolean; runner?: true }; ccBroken?: number[] };
    const charm = unit.auras.find((a) => module.charms.includes(a.spell));
    if (!unit.alive || !charm) { delete ai.charmSeen; delete ai.ccPending; delete ai.ccBroken; continue; }
    ai.charmSeen ??= world.time;
    const pending = ai.ccPending;
    if (pending?.runner) {
      // A runner's control (20 Dec 2026): the spell itself lands through the runner, or fails there. Until its cast could have ended no
      // second bot starts one; after that the rule asks again (a control that landed holds the unit: `controlled` below).
      const caster = world.units[pending.by]!;
      const casting = casterState(caster)?.casting?.spell === pending.spell;
      if (caster.alive && !charmed(module, caster) && !controlled(unit) && (world.time < pending.at || casting)) continue;
      delete ai.ccPending;
    } else if (pending) {
      if (world.time < pending.at) continue;
      const caster = world.units[pending.by]!;
      delete ai.ccPending;
      if (!caster.alive || charmed(module, caster)) continue;
      // A crowd control with a cast time that a silence interrupted (creature.ts silenceApplied → interruptModuleCast) does not land.
      if (pending.cast && caster.cast?.spell !== pending.spell) continue;
      caster.cast = null;
      emit(world, { e: "spell", unit: caster.id, spell: pending.spell, target: unit.id });
      // Its own duration (a player's limit, GetDiminishingReturnsLimitDuration): a stun, root or fear does not end because the charm ends
      // (Fable, 7 Dec 2026); it runs out its time and stays curable (healTarget.ts positiveOn reads its positivity from the export).
      addAura(world, unit, pending.spell, pending.duration, caster);
      continue;
    }
    if (controlled(unit)) continue;
    for (const { rule, def } of rulesOf(world, module)) {
      if (def.rule !== "crowd-control" || !def.auras.some((name) => module.spells[name] === charm.spell) || world.time - ai.charmSeen < valueOf(rule, def, "delay") * 1000) continue;
      // The rule's first class (the owner's, 20 Dec 2026: the druids cyclone the mind-controlled) before the others, each in unit order.
      const candidates = inWorld(world).filter((b) => b.kind === "player");
      if (rule.firstClass) candidates.sort((a, b) => Number(b.cls === rule.firstClass) - Number(a.cls === rule.firstClass));
      const bot = candidates.find((b) => {
        if (b.kind !== "player" || !b.alive || b.ai.controlled || b === unit || charmed(module, b) || !rule.slots.includes(run.slotOf[b.id] ?? "") || !mechanicHolds(world, rule, b, bossFor(world, b))) return false;
        const cc = CROWD_CONTROL[b.cls ?? ""];
        if (!cc) return false;
        if (hunted(world, run, module, b, cc.cast) || ai.ccBroken?.includes(cc.spell)) return false;
        // A runner whose kit holds its control casts the spell itself (runnerControl): the runner's own checks decide.
        if (runnerControl(b, cc.spell, unit)) {
          // A bot already casting its control (at another charmed player) keeps it, and one whose control holds another charmed player keeps
          // that one: its control at a second target takes it off the first (SPELL_ATTR5_LIMIT_N, Cyclone and Polymorph: one target). In 25
          // heroic she takes three at once; one druid went round all three, and each new Cyclone freed the one before (22 Dec 2026).
          if (casterState(b)!.casting?.spell === cc.spell || controlsAnother(world, b, unit, cc.spell)) return false;
          // Asked as at the end of its global cooldown, its own cast set aside (cancelled below): otherwise the GCD answers before the
          // shapeshift (castable.ts planCast), and a Tree of Life's druid, whose form refuses Cyclone, took the rule from the Balance druid.
          const state = casterState(b)!;
          const at = Math.max(world.time, state.readyAt, ...Object.values(state.gcd));
          // At the immune level of its diminishing returns the control would only miss (S l.3286–3297).
          if (diminishedToImmune(world, b, unit, spellInfo(cc.spell), at + cc.cast)) return false;
          return canCast(world, b, { spell: cc.spell, target: unit.id }, at, { ignoreOwnCast: true }) === null;
        }
        if (world.time < ((b.ai.ccReady as number | undefined) ?? 0) || world.time < ((b.ai.busyUntil as number | undefined) ?? 0)) return false;
        // A silenced bot cannot cast a crowd control of PreventionType SILENCE (CheckCasterAuras S l.7222–7223), nor a stunned, confused or
        // fleeing one any (l.7185–7216; creature.ts moduleCastRefusal, which startCast asks too); mod-playerbots' CanCastSpell asks CheckCast
        // (PB Bot/PlayerbotAI.cpp l.3534), so the rule takes the next bot.
        if (moduleCastRefusal(world, b, cc.spell)) return false;
        return dist3(b.pos, b.z, unit.pos, unit.z) <= cc.range + b.combatReach + unit.combatReach;
      });
      if (!bot) continue;
      const cc = CROWD_CONTROL[bot.cls ?? ""]!;
      // Its crowd control ends the runner's cast under way (Unit::SetCurrentCastedSpell U l.3911–3912).
      if (casterState(bot)?.casting) cancelCast(world, bot, world.time);
      if (runnerControl(bot, cc.spell, unit)) {
        // The spell itself, through the runner, before the bot's next decision: its aura's effects are the spell's (Cyclone 33786: MOD_STUN,
        // SCHOOL_IMMUNITY 127 and MOD_HEALING_PCT −101, so the raid's damage neither hurts nor frees him; Polymorph 12826 breaks on damage),
        // the stun or confuse ends the charmed player's cast (SetControlled, U l.14102–14120), and diminishing returns shorten the next one
        // (S l.3265–3324). Before, a modelled aura without effects held him while his own casts went on (Deathwhisper 10H, 20 Dec 2026).
        const state = casterState(bot)!;
        const start = Math.max(world.time, state.readyAt, ...Object.values(state.gcd));
        stopMoving(world, bot);
        requestCast(bot, { spell: cc.spell, target: unit.id }, start, { first: true });
        // It stands until the cast's end (the plan's walk would end it: SPELL_INTERRUPT_FLAG_MOVEMENT in Spell::update, S l.4566–4572).
        bot.ai.busyUntil = start + cc.cast;
        ai.ccPending = { by: bot.id, at: start + cc.cast + INTERRUPT_DELAY, spell: cc.spell, duration: 0, cast: true, runner: true };
        break;
      }
      bot.ai.busyUntil = world.time + cc.cast;
      bot.ai.ccReady = world.time + Math.max(cc.cooldown, cc.cast);
      stopMoving(world, bot);
      if (cc.cast > 0) startCast(world, bot, cc.spell, cc.cast, unit.id);
      ai.ccPending = { by: bot.id, at: world.time + cc.cast, spell: cc.spell, duration: cc.duration, cast: cc.cast > 0 };
      break;
    }
  }
}

/** SPELL_AURA_MOD_SILENCE (SAD l.90). */
const MOD_SILENCE = 27;

/** [I] How long a bot takes to react to a cast it should interrupt (ms). */
const INTERRUPT_DELAY = 500;

/** A rule of the playbook that applies at this difficulty, with its module definition. */
function rulesOf(world: World, module: BossModule): { rule: Mechanic; def: MechanicDef }[] {
  const heroic = isHeroic(world);
  return (world.playbook?.mechanics ?? [])
    .filter((rule) => !rule.difficulty || (rule.difficulty === "heroic") === heroic)
    .flatMap((rule) => { const def = defOf(module, rule); return def ? [{ rule, def }] : []; });
}

/**
 * The playbook's interrupt rules: once the boss's cast of one of the rule's spells has run
 * INTERRUPT_DELAY, the first bot of its slots (by unit id) whose class interrupt is ready and in reach
 * interrupts it (mod-playerbots' interrupt actions). One interrupt per cast.
 * A runner unit's interrupt is a request (spells/runner.ts requestCast); it may miss (a magic hit roll), and the next step tries
 * again with whoever is ready. One who casts is refused; if nobody else can, the first of them breaks off his own cast for it, as a player does
 * (25 Dec 2026: a mage alone in Frostmourne never used Counterspell, because he always cast).
 */
function interrupts(world: World, run: RunState, module: BossModule, b: Unit): void {
  const cast = b.cast;
  if (!cast) return;
  for (const { rule, def } of rulesOf(world, module)) {
    if (def.rule !== "interrupt" || !def.spells.some((name) => module.spells[name] === cast.spell) || world.time - (cast.started ?? world.time) < valueOf(rule, def, "delay") * 1000) continue;
    let casting: Unit | null = null;
    for (const bot of inWorld(world)) {
      if (bot.kind !== "player" || !bot.alive || bot.ai.controlled || !rule.slots.includes(run.slotOf[bot.id] ?? "") || !mechanicHolds(world, rule, bot, b)) continue;
      if (module.incapacitating.some((spell) => hasAura(bot, spell))) continue;
      const kick = INTERRUPT[bot.cls ?? ""];
      if (!kick) continue;
      // A talent interrupt the bot's premade lacks (Silencing Shot of a Survival Hunter): it has none.
      if (kick.talent && !specTalentsOf(specKeyOf(bot)).includes(kick.spell)) continue;
      // A unit on the runner whose kit has its class interrupt casts it through the runner (Mind Freeze 47528: cost, cooldown, range and
      // its INTERRUPT_CAST effect are the spell's, spells/cast.ts); the table's numbers stay for the others (mod-playerbots' interrupt actions).
      if (casterState(bot) && KITS[specKeyOf(bot)]?.includes(kick.spell)) {
        const intent = { spell: kick.spell, target: b.id };
        const refused = canCast(world, bot, intent, world.time);
        if (refused === "casting" && canCast(world, bot, intent, world.time, { ignoreOwnCast: true }) === null) casting ??= bot;
        if (refused !== null) continue;
        requestCast(bot, intent, world.time);
        return;
      }
      if (world.time < ((bot.ai.interruptReady as number | undefined) ?? 0)) continue;
      const reach = kick.range <= 5 ? meleeRange(bot, b) : kick.range + bot.combatReach + b.combatReach;
      if (dist3(bot.pos, bot.z, b.pos, b.z) > reach) continue;
      // Its interrupt ends the runner's cast under way (Unit::SetCurrentCastedSpell U l.3911–3912).
      if (casterState(bot)?.casting) cancelCast(world, bot, world.time);
      emit(world, { e: "spell", unit: bot.id, spell: kick.spell, target: b.id });
      bot.ai.interruptReady = world.time + kick.cooldown;
      // Its target's template immunities (spells/immunity.ts): immune to the whole spell, SPELL_MISS_IMMUNE (SpellHitResult
      // O l.3755–3772); immune to the effect that interrupts (AddUnitTarget drops it, S l.2414–2416), the rest lands and nothing is
      // cut: Deathwhisper's creature_immunities −286 holds MECHANIC_SILENCE, Silencing Shot's effect 1 (its weapon damage is the
      // model's). The hit roll stays the table's: none.
      const spell = spellInfo(kick.spell);
      if (isImmuneToSpell(world, b, spell)) { emit(world, { e: "miss", source: bot.id, unit: b.id, spell: kick.spell, outcome: "immune" }); return; }
      const effect = spell.effects.find((e) => (kick.lock !== null ? e.effect === EFFECT.INTERRUPT_CAST : e.aura === MOD_SILENCE && AURA_EFFECTS.has(e.effect)));
      if (!effect) throw new Error(`class interrupt ${kick.spell}: no ${kick.lock !== null ? "INTERRUPT_CAST effect" : "SPELL_AURA_MOD_SILENCE effect"} in its record`);
      if (isImmuneToEffect(world, b, spell, effect)) return;
      // The one interrupt path (creature.ts), which locks the school as every INTERRUPT_CAST does [Fable, 24 Nov 2026].
      if (kick.lock !== null) interruptCastEffect(world, b, bot, kick.lock, world.time);
      else if (moduleCastOf(cast.spell).preventionType === PREVENTION.SILENCE) interruptModuleCast(world, b, bot);
      return;
    }
    if (casting) {
      cancelCast(world, casting, world.time);
      // Before the rotation's next cast: a Wind Shear off the global cooldown waited behind one Lava Burst after the other.
      requestCast(casting, { spell: INTERRUPT[casting.cls ?? ""]!.spell, target: b.id }, world.time, { first: true });
      return;
    }
  }
}

/** The places with a floor under them now (BossModule.footing, else the room's own). */
const freeFloor = (world: World, module: BossModule): ((p: Vec) => boolean) => {
  const ground = module.room.ground;
  return module.footing ? (p) => module.footing!(world, p) : (p) => !ground || ground(p.x, p.y, module.room.probe) !== undefined;
};
/**
 * A bot's move (channelGuard.ts planMove), never past the edge where the floor can fall away (BossModule.footing): then to the last place with
 * a floor on the way from there to the raid's middle.
 */
function planMove(world: World, bot: Unit, kind: Parameters<typeof planned>[2], to: Vec, speed: number, id: number): boolean {
  const module = bossOf(world.boss!);
  if (module.footing && !module.footing(world, to)) {
    const middle = { x: world.playbook?.middle[0] ?? bot.pos.x, y: world.playbook?.middle[1] ?? bot.pos.y }, way = angleTo(to, middle), length = dist(to, middle);
    for (let d = 1; d <= length; d++) { const p = offset(to, way, d); if (module.footing(world, p)) { to = offset(to, way, Math.min(length, d + 1)); break; } }
  }
  return planned(world, bot, kind, to, speed, id);
}

/**
 * Where a bot runs from a unit hunting it: 12 yd on, in one of eight directions that takes it at least
 * 9 yd farther from where the hunter is now (as far as a Shade comes while the bot runs 12) and lands on the room's floor (any in a flat room); of those, the one
 * nearest its own spot, so it kites round its place and stays in reach of its raid (a healer of its
 * tanks) instead of crossing the room. With none (a wall at its back), the way along the floor that ends farthest from the hunter: until
 * 22 Dec 2026 it ran straight on, through the wall and out of the room. Only off the floor altogether is it straight away from the hunter.
 */
function fleePoint(world: World, module: BossModule, bot: Unit, from: Unit, spot: Vec | null, pursuit: number): Vec {
  const away = angleTo(from.pos, bot.pos);
  const free = freeFloor(world, module);
  const now = dist(bot.pos, from.pos);
  const points = Array.from({ length: 8 }, (_, i) => offset(bot.pos, away + (i * Math.PI) / 4, 12))
    .filter((p) => dist(p, from.pos) >= now + 9 && free(p));
  if (!points.length) {
    const along = [12, 6].flatMap((leg) => Array.from({ length: 16 }, (_, i) => offset(bot.pos, away + (i * Math.PI) / 8, leg)))
      .filter(free);
    return along.reduce<Vec | null>((a, p) => (a && dist(a, from.pos) >= dist(p, from.pos) ? a : p), null) ?? offset(bot.pos, away, 12);
  }
  if (!spot) return points[0]!;
  // The side it bends to stays the same for one hunt: chosen anew each leg, left and right took turns and it ran up to 150 yd straight out
  // of the fight (22 Dec 2026, Lady Deathwhisper's Shades). Kept, the legs make a circle and bring it back by its spot [I].
  const sideOf = (p: Vec) => Math.sign(Math.round(100 * Math.sin(angleTo(bot.pos, p) - away)));
  const kept = bot.ai.fleeSide as { pursuit: number; side: number } | undefined;
  const same = kept?.pursuit === pursuit ? points.filter((p) => sideOf(p) === kept.side) : [];
  const best = (same.length ? same : points).reduce((a, p) => (dist(p, spot) < dist(a, spot) ? p : a));
  if (sideOf(best) !== 0) bot.ai.fleeSide = { pursuit, side: sideOf(best) };
  return best;
}

/**
 * Where a bot runs from several units hunting it (two Vengeful Shades at one player; 23 Dec 2026: it ran from the first into the second, or
 * turned on the spot as now this one, now that one was the nearer): the leg of 12 yd along the floor on which the nearest of them, each
 * coming straight at it, stays farthest off; of legs as good to half a yard the one that ends nearest its spot [I].
 */
function fleeFromAll(world: World, module: BossModule, bot: Unit, hunters: readonly Unit[], spot: Vec | null): Vec {
  const free = freeFloor(world, module);
  const STEP = 0.25, LEG = 12;
  let best: { p: Vec; near: number } | null = null;
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8, p = offset(bot.pos, angle, LEG);
    if (!free(p) || !free(offset(bot.pos, angle, LEG / 2))) continue;
    let near = Infinity;
    for (const h of hunters) {
      let at: Vec = h.pos;
      for (let run = RUN * STEP; run <= LEG; run += RUN * STEP) {
        const me = offset(bot.pos, angle, run), gap = dist(at, me), stride = Math.min(gap, h.runSpeed * STEP);
        at = offset(at, angleTo(at, me), stride);
        near = Math.min(near, gap - stride);
      }
    }
    if (!best || near > best.near + 0.5 || (near > best.near - 0.5 && spot && dist(p, spot) < dist(best.p, spot))) best = { p, near };
  }
  return best?.p ?? fleePoint(world, module, bot, hunters[0]!, spot, hunters[0]!.id);
}

/** Disengage's cooldown (Spell.dbc 781: RecoveryTime 25000). */
const DISENGAGE_COOLDOWN = 25000;
/** Frost Trap (13809): the trap object for 30 s (and 30 s its category cooldown); an enemy within 2 yd sets it off (gameobject 164639's trigger [I: 2 yd]). */
const FROST_TRAP = { spell: 13809, armed: 30000, cooldown: 30000, trigger: 2 } as const;
/** Frost Trap Aura (13810): 10 yd, −50 % movement speed, for 30 s. */
const FROST_TRAP_AURA = { spell: 13810, radius: 10, speed: -50, duration: 30000 } as const;

/** A hunter lays its Frost Trap at its feet for this cycle of a trap rule. */
function layTrap(world: World, run: RunState, bot: Unit, cycle: number): void {
  emit(world, { e: "spell", unit: bot.id, spell: FROST_TRAP.spell, target: null });
  run.traps.push({ by: bot.id, spell: FROST_TRAP.spell, area: FROST_TRAP_AURA.spell, x: bot.pos.x, y: bot.pos.y, armedUntil: world.time + FROST_TRAP.armed });
  run.trapped[bot.id] = cycle;
  bot.ai.trapReady = world.time + FROST_TRAP.cooldown;
}

/**
 * The traps: an armed one goes off when an enemy creature comes within its trigger; then for 30 s it
 * slows every enemy creature in 10 yd by half [I: the boss is immune to snares].
 */
function traps(world: World, run: RunState, b: Unit): void {
  const enemies = inWorld(world).filter((u) => u.alive && u.kind !== "player" && isAttackable(world, u));
  run.traps = run.traps.filter((trap) => (trap.until === undefined ? world.time < trap.armedUntil : world.time < trap.until));
  for (const trap of run.traps) {
    if (trap.until === undefined) {
      if (!enemies.some((u) => dist(u.pos, trap) <= FROST_TRAP.trigger + u.combatReach)) continue;
      trap.until = world.time + FROST_TRAP_AURA.duration;
      emit(world, { e: "spell", unit: trap.by, spell: FROST_TRAP_AURA.spell, target: null });
    }
    const hunter = world.units[trap.by]!;
    for (const u of enemies) {
      if (u === b || dist(u.pos, trap) > FROST_TRAP_AURA.radius + u.combatReach) continue;
      addAura(world, u, FROST_TRAP_AURA.spell, 500, hunter);
      const aura = u.auras.find((a) => a.spell === FROST_TRAP_AURA.spell)!;
      aura.speed = FROST_TRAP_AURA.speed;
    }
  }
}

/** The traps' slowing areas, as zone marks for the views (they burn no one: no bot steps out of them). */
export function trapMarks(world: World): { kind: "zone"; id: number; x: number; y: number; radius: number; spell: number }[] {
  return (world.run?.traps ?? []).flatMap((t, i) => (t.until === undefined ? [] : [{ kind: "zone" as const, id: 300000 + i, x: t.x, y: t.y, radius: FROST_TRAP_AURA.radius, spell: t.area }]));
}

/** Disengage (781): a leap of about 20 yd backwards. */
export const DISENGAGE = 781;
const RUN = 7;

/**
 * The next point on the walk from `from` to `spot`: the spot itself, or beside the first burning
 * zone the straight line crosses when the ground there is free. A line of zones with no free
 * ground beside it is crossed straight, as a player would rather than walk its length.
 */
export function around(from: Vec, spot: Vec, zones: readonly Zone[]): Vec {
  const length = dist(from, spot);
  if (length < 0.01) return spot;
  const ux = (spot.x - from.x) / length, uy = (spot.y - from.y) / length;
  let first: { along: number; side: number; zone: Zone } | null = null;
  for (const zone of zones) {
    const rx = zone.pos.x - from.x, ry = zone.pos.y - from.y;
    const along = rx * ux + ry * uy, side = rx * -uy + ry * ux;
    if (along <= 0 || along >= length || Math.abs(side) >= inside(zone) || dist(zone.pos, spot) <= inside(zone)) continue;
    if (!first || along < first.along) first = { along, side, zone };
  }
  if (!first) return spot;
  // Pass on the side the line already leans to (the zone's middle on the other side of it).
  const sign = first.side >= 0 ? -1 : 1;
  const pass = inside(first.zone) + 1;
  const point = { x: first.zone.pos.x + -uy * sign * pass, y: first.zone.pos.y + ux * sign * pass };
  return zones.some((z) => dist(z.pos, point) <= inside(z)) ? spot : point;
}

/** Yards kept from a zone that grows (Zone.grows) when a bot walks past it [I]; less where he or his spot is nearer already. */
const GROWS = 5;
const widened = (z: Zone, from: Vec, spot: Vec): Zone =>
  z.grows ? { ...z, radius: z.radius + Math.max(0, Math.min(GROWS, dist(z.pos, spot) - inside(z) - 0.1, dist(z.pos, from) - inside(z) - 0.1)) } : z;

/** How long a bot in a missile's landing place waits for a place that does not burn: two of the director's ticks (200 ms) [I]. */
const LANDS_WAIT = 400;
/** What each player within reach costs a place to step to, in yards of walk [I]. */
const CROWDED = 2.5;

/** Whether the bot is still on its way to a place of its own for an aura (rule "stand", shelter.ts standPlace): more than 3 yd to go [I]. */
function settles(world: World, module: BossModule, bot: Unit): boolean {
  const order = world.run?.orders[bot.id];
  if (!order?.rule || !order.spot || dist(order.spot, bot.pos) <= 3) return false;
  return rulesOf(world, module).some(({ rule, def }) => rule.id === order.rule && def.rule === "stand");
}

/**
 * Where a bot standing in a burning zone steps out to. Like mod-playerbots' flee
 * (MovementActions.cpp BestPositionFor…ToFlee: left, right, ahead or away, radius + 1 from the
 * middle), with two differences, because our walk to the spot follows straight after:
 * - a point inside another zone is never taken, so a line of zones is left sideways rather than walked along;
 * - with a spot to reach, the point nearest the spot is taken, so the walk there does not lead back in
 *   (the module keeps its recent flee directions for 5 s for the same reason, CheckLastFlee).
 * Without a spot, the bot steps away from the middle; when that point burns (23 Dec 2026: out of a Dark Martyrdom into Lady
 * Deathwhisper's Death and Decay), the first of the turns from it (45°, then 90°, each side) that does not [I]. If every point burns,
 * it crosses towards the spot, or steps away.
 */
export function exit(from: Vec, fire: Zone, spot: Vec | null, zones: readonly Zone[], crowd: { places: readonly Vec[]; apart: number } | null = null): Vec {
  const out = inside(fire) + 1.5;
  if (fire.lands) {
    // Rotface's missiles come down 0.8 s and more after they are thrown: a near clear point beside it, of those the one nearer to the bot's
    // place (the melee damage dealers stay at him so, instead of running out together into Vile Gas) [I].
    // `crowd`: where the others go; a place within their debuff's reach costs CROWDED a head (24 Dec 2026: Rotface 25H, seed 88, four ranged and
    // healers in the pocket the melee had stepped into, as Vile Gas came with the explosion) [I].
    const near = (p: Vec) => (crowd ? crowd.places.filter((q) => dist(p, q) < crowd.apart).length : 0);
    const cost = (p: Vec) => dist(p, from) + (spot ? dist(p, spot) / 2 : 0) + CROWDED * near(p);
    const round = Array.from({ length: 24 }, (_, i) => offset(fire.pos, (i * Math.PI) / 12, out)).sort((p, q) => cost(p) - cost(q));
    const clear = round.find((p) => !zones.some((z) => dist(z.pos, p) <= inside(z)));
    // His place itself (the director's clear one, apart.ts), when it is hardly farther.
    if (spot && !zones.some((z) => dist(z.pos, spot) <= inside(z)) && dist(from, spot) <= (clear ? dist(from, clear) : out) + 4) return spot;
    return clear ?? round[0]!;
  }
  // The zone's side only for a bot on its very middle: an angle of 0 (due east) is a direction too (23 Dec 2026: `angleTo(…) ||` took
  // it for none and sent a bot east of a Dark Martyrdom north instead).
  const away = dist(fire.pos, from) > 1e-6 ? angleTo(fire.pos, from) : fire.facing + Math.PI / 2;
  if (!spot) {
    const burns = (p: Vec) => zones.some((z) => dist(z.pos, p) <= inside(z));
    const straight = offset(fire.pos, away, out);
    if (!burns(straight)) return straight;
    return [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2].map((turn) => offset(fire.pos, away + turn, out)).find((p) => !burns(p)) ?? straight;
  }
  const ahead = angleTo(fire.pos, spot);
  const points = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2].map((turn) => offset(fire.pos, ahead + turn, out));
  points.push(offset(fire.pos, away, out));
  const clear = points.filter((p) => !zones.some((z) => dist(z.pos, p) <= inside(z)));
  if (!clear.length) return points[0]!;
  return clear.reduce((best, p) => (dist(p, spot) < dist(best, spot) ? p : best));
}

/**
 * Where a melee damage dealer steps to get behind its target, or null where it stays: mod-playerbots' "behind" strategy, which
 * AiFactory gives every melee damage dealer (PB Bot/Factory/AiFactory.cpp l.408–409), its trigger "not behind target"
 * (Ai/Base/Trigger/GenericTriggers.cpp l.507–514; IsBehindValue.cpp l.11–24: behind when the target's facing and its angle to the
 * bot differ by more than 90°) and its SetBehindTargetAction::Execute (Ai/Base/Actions/MovementActions.cpp): none while the target
 * attacks the bot, the bot is out of melee range or the target moves; else the nearer of the two points at the target's facing
 * ± 3π/5, at max(the distance, the melee range / 2) − both combat reaches from the target's edge (WorldObject::GetNearPoint, Object.cpp
 * l.2722–2761: + the target's combat reach). Not built [I]: the map's collision check (CheckCollisionAndGetValidCoords) and the
 * recent flee directions (CheckLastFlee); a point in a burning zone is not taken (ours, as `exit`).
 */
export function behindPoint(bot: Unit, target: Unit, zones: readonly Zone[]): Vec | null {
  if (target.target === bot.id || !withinMeleeRange(bot, target) || isMoving(target)) return null;
  let delta = normalizeAngle(target.facing - angleTo(target.pos, bot.pos));
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (Math.abs(delta) > Math.PI / 2) return null;
  const exact = dist3(bot.pos, bot.z, target.pos, target.z);
  // GetNearPoint's distance (max(…) − both reaches), plus the target's reach GetNearPoint2D adds.
  const away = Math.max(exact, meleeRange(bot, target) / 2) - bot.combatReach - target.combatReach + target.combatReach;
  const points = [target.facing + (Math.PI * 3) / 5, target.facing - (Math.PI * 3) / 5]
    .map((a) => offset(target.pos, a, away))
    .filter((p) => !zones.some((z) => dist(z.pos, p) <= inside(z)));
  if (!points.length) return null;
  return points.reduce((best, p) => (dist(p, bot.pos) < dist(best, bot.pos) ? p : best));
}

/**
 * Disengage away from `from`: the leap backwards (its spell, then a 20 yd move at 30 yd/s); none while the bot channels
 * (channelGuard.ts, PB PlayerbotAI::CanCastSpell l.3448–3454). True when it leapt.
 */
function disengage(world: World, bot: Unit, from: Unit): boolean {
  if (waitsForChannel(world, bot, "disengage")) return false;
  emit(world, { e: "spell", unit: bot.id, spell: DISENGAGE, target: null });
  movePoint(world, bot, offset(bot.pos, angleTo(from.pos, bot.pos), 20), 30, DISENGAGE);
  return true;
}

/**
 * A bot standing still turns to what it attacks or heals: mod-playerbots' AttackAction (l.193–194:
 * SetFacingTo the target when it is not in front) and its casts (PlayerbotAI.cpp l.3768). A walking bot
 * faces its way (movePoint). Before this (owner, 22 Nov 2026) bots kept the way they last walked, the
 * off tank his back to Saurfang.
 */
function faceTo(bot: Unit, target: Unit): void {
  if (bot.move.kind !== "point" && target !== bot) bot.facing = angleTo(bot.pos, target.pos);
}

/** The druids' Rebirth, rank 7. */
const REBIRTH = 48477;
/** How long a dead bot takes to answer an offered resurrection, and to use his own (a glance at the ground first) [I]. */
const ACCEPT_AFTER = 1000, SELF_RES_AFTER = 3000;

/**
 * A dead bot comes back: he accepts a resurrection offered to him (mod-playerbots' AcceptResurrectAction.cpp l.11–27), or uses his own, the
 * Soulstone's or Reincarnation (SelfResurrectAction, ReleaseSpiritAction.cpp l.258–271, at once there; ours [I] waits, and not into a
 * burning zone).
 */
function comeBack(world: World, bot: Unit, zones: readonly Zone[]): void {
  const ai = bot.ai as { deadSince?: number; offeredAt?: number };
  if (bot.alive) { if (ai.deadSince !== undefined) { delete ai.deadSince; delete ai.offeredAt; } return; }
  ai.deadSince ??= world.time; // ownRules.ts reads it too, for the player's character as well: he answers himself (training/inputs.ts)
  if (bot.ai.controlled) return;
  if (bot.resRequest) {
    ai.offeredAt ??= world.time;
    if (world.time - ai.offeredAt >= ACCEPT_AFTER) answerResurrect(world, bot, true);
  } else if (bot.selfRes !== undefined && world.time - ai.deadSince >= SELF_RES_AFTER && !zones.some((z) => dist(z.pos, bot.pos) <= inside(z))) useSelfRes(world, bot);
}

export const bots: System = (world) => {
  const run = world.run, fought = boss(world);
  if (!run || !fought || !world.boss) return;
  const module = bossOf(world.boss);
  const seconds = world.step / 1000;
  // A lab target's attackers (BossModule.lab, the training dummy) keep attacking after its combat ends, as a player does: auto
  // attack stays on, the bot keeps its target and casts, and its next attack engages the dummy again (bosses/dummy attackedBy).
  const fighting = !run.counting && (world.combatStart !== null || module.lab === true);
  // The same for every bot this step (bots only walk and hit; a unit they kill stays in its pool and
  // is skipped below, as before): the kill order's candidates, the pursuits, the burning ground.
  // The kill order: the playbook's (by slot) when it names one, else the module's (by role).
  // The owner's own target rules (ownRules.ts) come first, each while it holds for the bot.
  const ownTargets = (world.playbook?.rules ?? []).flatMap((r) => ("target" in r.do ? r.do.target.map((unit) => ({ unit, farthest: false, untaunted: undefined as true | undefined, each: (r.do as { each?: number[] }).each,
    applies: (bot: Unit) => r.slots.includes(run.slotOf[bot.id] ?? "") && ruleHolds(world, r, bot, bossFor(world, bot) ?? fought) })) : []));
  const order = [...ownTargets, ...(world.playbook?.targets?.map((t) => ({ unit: t.unit, farthest: t.pick === "farthest", untaunted: t.untaunted, each: undefined,
    applies: (bot: Unit) => t.slots.includes(run.slotOf[bot.id] ?? "") && (!t.when?.length || ruleHolds(world, t, bot, bossFor(world, bot) ?? fought)) }))
    ?? module.targets.map((t) => ({ unit: t.unit, farthest: false, untaunted: t.untaunted, each: undefined, applies: (bot: Unit) => bot.role !== undefined && t.roles.includes(bot.role) })))];
  const pools = order.map((rule) => ({ rule, units: inWorld(world).filter((u) => u.kind === rule.unit && u.alive) }));
  const pursuits = module.pursuits(world);
  const everywhere = module.zones(world);
  // The boss's casts, and those of the other creatures the raid fights (Valithria's Risen Archmages).
  if (fighting) for (const u of [fought, ...inWorld(world).filter((u) => u !== fought && u.cast !== null && u.kind !== "player" && isAttackable(world, u))]) if (u.alive) interrupts(world, run, module, u);
  // The playbook's Divine Sacrifice rules (divineSacrifice.ts, S6c1): a runner paladin's cast at the rule's moment.
  if (fighting) divineSacrificeRules(world);
  // The playbook's Power Infusion and Pain Suppression rules (priestRules.ts, S7c1): a runner priest's cast at the rule's target.
  if (fighting) priestRules(world);
  // The owner's own cast rules (ownRules.ts).
  if (fighting) ownCastRules(world);
  // The raid's Heroism where the playbook has no rule for it (raidHeroism.ts).
  if (fighting) raidHeroism(world);
  if (fighting) traps(world, run, fought);
  if (fighting) crowdControl(world, run, module);
  for (const bot of inWorld(world)) {
    // His own side's boss and burning ground (Halion's two realms).
    const b = bossFor(world, bot) ?? fought, zones = inPhaseOf(everywhere, bot), kept = module.keepOff && hasHabit(world, "keep-off") ? [...zones, ...module.keepOff(world, bot)] : zones;
    if (fighting && bot.kind === "player" && bot.role && hasHabit(world, "come-back")) comeBack(world, bot, zones);
    if (bot.kind !== "player" || !bot.alive || !bot.role) continue;
    // A caster of the spell runner (casters.ts) holds unless this step finds it a target below.
    const spells = casterState(bot);
    if (spells) setAim(bot, { hold: fighting ? "busy" : "fight" });
    // A charmed player fights for the boss, the human's character too: its own output against the
    // raid (Dominate Mind's +200 % damage done, +500 % healing taken). Under a crowd control it does nothing.
    if (charmed(module, bot)) {
      // A charmed runner unit (the human's character too) plays Player::UpdateCharmedAI on its 1 s timer (charmAi.ts, PU l.92–103,
      // l.1977–2194): the core's chase, its own swing and its charm table's spells through the runner; the plan does not move it [Fable, Q5].
      // Its start and end (CastStop, AttackStop, shapeshifts) are charmAi.ts's aura listener, not this per-step branch.
      if (spells) { setAim(bot, { hold: "charmed" }); if (fighting) charmStep(world, bot); }
      else if (fighting && !controlled(bot) && !holdsControl(bot)) {
        const victimUnit = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== bot && !charmed(module, u) && inReach(bot, u))
          .sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
        // A model has no spells: the stand-in strike, one a second's worth each step at the nearest player in reach [Fable, Q9]; the
        // +200 % is the charm aura's (charmedDoneFactor). No heal at the boss: UpdateCharmedAI has no healing branch (PU l.1977–2194). The
        // hit raises no attacker procs (combat.ts strike's charmedStandIn) [Fable, 6 Dec 2026, S6c1 Q3 B].
        if (victimUnit) strike(world, bot, victimUnit, CHARMED_STRIKE[bot.role] * charmedDoneFactor(bot) * seconds, 0, { charmedStandIn: true });
      }
      continue;
    }
    if (bot.ai.controlled) continue;
    // A stunned, confused or feared player (UNIT_STATE_CONTROLLED: mods.ts holdsControl; charmed runners Task 8): its fear's fleeing move
    // runs (movement.ts), it casts and walks nothing of the plan's (SetControlled's CastStop, U l.14013–14022).
    if (holdsControl(bot)) {
      if (spells) { if (spells.casting) cancelCast(world, bot, world.time); setAim(bot, { hold: "incapacitated" }); }
      continue;
    }
    if (module.incapacitating.some((spell) => hasAura(bot, spell))) {
      // Impaled 69065 does not stun: SpellInfoCorrections removes its MOD_STUN effect 0 (SIC l.2778–2782), leaving its
      // PERIODIC_DAMAGE_PERCENT. The player rides the spike instead (Ride Vehicle 46598, boss_lord_marrowgar.cpp l.432),
      // and entering a vehicle ends a player's casts (Unit::_EnterVehicle → InterruptNonMeleeSpells(false), U l.15346).
      // _EnterVehicle calls no AttackStop (U l.15338–15350), and Player::Update keeps a passenger's swing, gated only by its
      // range and facing (PU l.158–193): a runner melee unit's swing goes on (swing.ts runSwing checks both).
      if (spells) { if (spells.casting) cancelCast(world, bot, world.time); setAim(bot, { hold: "incapacitated" }); }
      continue;
    }
    if (spells) stopThinHurricane(world, bot);
    // A bite rule's order (blood.ts): he bites as soon as he is near enough.
    const bitten = run.orders[bot.id]?.bite;
    if (fighting && bitten !== undefined && module.bites?.inRange(bot, world.units[bitten]!)) module.bites.bite(world, bot, world.units[bitten]!);
    // Beyond a portal (rule "portal"): he flies from goal to goal and does nothing else.
    if (module.portals?.travels(bot)) {
      if (spells) { if (spells.casting) cancelCast(world, bot, world.time); setAim(bot, bot.role === "healer" ? { heal: true } : { hold: "incapacitated" }); stopAttack(bot); }
      const flight = run.orders[bot.id];
      if (flight?.z !== undefined && Math.hypot(dist(bot.pos, flight.spot), (bot.z ?? 0) - flight.z) > 0.5) flyTo(world, bot, flight.spot, flight.z);
      continue;
    }
    // In the air between the gunships: nothing turns him round.
    if (bot.move.kind === "point" && bot.move.over) continue;
    const gate = run.orders[bot.id]?.portal;
    if (fighting && gate !== undefined && module.portals?.enter(world, bot, world.units[gate]!)) continue;
    // A trap rule's order reached: the Frost Trap at its feet, then Disengage back towards its spot.
    const trapOrder = run.orders[bot.id];
    if (fighting && trapOrder?.cycle !== undefined && dist(bot.pos, trapOrder.spot) <= 1.5) {
      layTrap(world, run, bot, trapOrder.cycle);
      if (world.time >= ((bot.ai.disengageReady as number | undefined) ?? 0) && disengage(world, bot, b)) bot.ai.disengageReady = world.time + DISENGAGE_COOLDOWN;
      continue;
    }
    // Casting a crowd control: it stands and does nothing else.
    // A runner's is over with its cast (its haste ends it before busyUntil), and a hunter it has to run from cuts it, as a flee cuts any cast
    // (22 Dec 2026: a mage stood out his Polymorph's unhasted time beside a Vengeful Shade).
    if (world.time < ((bot.ai.busyUntil as number | undefined) ?? 0)) {
      const over = spells !== undefined && !spells.casting && !spells.requests.length;
      if (!over && !hunted(world, run, module, bot, 0)) continue;
      delete bot.ai.busyUntil;
    }
    const order = run.orders[bot.id];

    // The reaction the placement names, once per pursuit at this bot (the module's ReactToCharge).
    // While a hunter it flees from still hunts it, the bot does not walk back to its spot (towards the
    // hunter): it kites, standing and fighting until the hunter comes within the react distance again.
    let kiting = false;
    // A melee bot starts nothing while its hunter could reach it within SPREE: Killing Spree and the charges took it back among the
    // enemies and to the Shade (22 Dec 2026: the blast then hit up to 24 players). Its swing goes on.
    const holdsBack = bot.role === "melee" && spells !== undefined && hunted(world, run, module, bot, SPREE);
    if (holdsBack) setAim(bot, { hold: "busy" });
    if (order?.react !== undefined) {
      const reaction = module.reactions[order.react];
      if (!reaction) throw new Error(`boss module "${module.id}" has no reaction "${order.react}"`);
      // Of several hunters the nearest: until 23 Dec 2026 the first alone, and the bot stood still while the second one reached it.
      const mine = pursuits.filter((p) => p.target === bot.id && world.units[p.source]).sort((a, b) => dist(world.units[a.source]!.pos, bot.pos) - dist(world.units[b.source]!.pos, bot.pos) || a.key - b.key);
      const pursuit = mine[0];
      const source = pursuit && world.units[pursuit.source]!;
      // Flee: while the hunter is within the react distance, run from it; a healer casts his instants on the way.
      if (reaction.capability === "flee" && pursuit && source) {
        if (dist(source.pos, bot.pos) <= (order.reactDistance ?? 10)) {
          // A flight under way holds while its point still leads away from the hunter (re-picking every
          // step would flip between two equal points and leave the bot standing).
          const heading = bot.move.kind === "point" && bot.move.id === 3 ? bot.move.to : null;
          // A flee cuts the bot's own cast and channel (channelGuard.ts).
          // From several hunters a leg is run to its end, until another joins them.
          const hunters = mine.map((p) => p.key).sort((a, c) => a - c).join();
          if (mine.length > 1) {
            if (!heading || bot.ai.fleeFrom !== hunters) planMove(world, bot, "flee", fleeFromAll(world, module, bot, mine.map((p) => world.units[p.source]!), order.spot), RUN, 3);
          } else if (!heading || dist(heading, source.pos) < dist(bot.pos, source.pos) + 2) planMove(world, bot, "flee", fleePoint(world, module, bot, source, order.spot, pursuit.key), RUN, 3);
          bot.ai.fleeFrom = hunters;
          // A runner healer goes on with what he can cast in the run (his instants; castable.ts refuses a cast time to a mover): above all
          // a Dispel Magic or Cleanse of his own slow or another hunted player's (23 Dec 2026: the one priest who dispels stood out his flights).
          if (fighting && spells && bot.role === "healer") setAim(bot, { heal: true });
          continue;
        }
        kiting = true;
      }
      if (reaction.capability === "disengage" && pursuit && source && run.reacted[bot.id] !== pursuit.key && dist(source.pos, bot.pos) <= (order.reactDistance ?? 10)) {
        // A Disengage held back by the bot's channel is tried again on the next step while the pursuit lasts.
        if (disengage(world, bot, source)) run.reacted[bot.id] = pursuit.key;
        continue;
      }
    }

    // The reflex the playbook allows ("avoid aoe"): out of burning ground.
    const fire = zones.find((z) => dist(z.pos, bot.pos) <= inside(z));
    // A reach rule's order (Order.reach): walking while the unit is out of reach from here, wherever the bot stands within it.
    const reachUnit = order?.reach === undefined ? undefined : world.units[order.reach];
    const avoiding = (world.playbook?.allow ?? ["avoid aoe"]).includes("avoid aoe") && !order?.kites;
    // A spot that burns is not walked to while it burns, and an exit does not head for it, also on a reach rule's walk, which heads for
    // the spot too (23 Dec 2026: the melee's spot under a Dark Martyrdom being cast; they stepped out and walked straight back in) [I].
    const spotBurns = avoiding && !!order && zones.some((z) => dist(z.pos, order.spot) <= inside(z));
    const walking = !kiting && order && !spotBurns && (reachUnit ? !inReach(bot, reachUnit) : dist(bot.pos, order.spot) > order.leash);
    // Missiles thrown at everyone's place: his own burns too until the director's next tick names a clear one (LANDS_WAIT), and an exit
    // chosen without it may lead a ranged player into the melee (24 Dec 2026: Rotface 25H, seed 59, with Vile Gas on him) [I].
    if (fire?.lands && (bot.ai.landing as { zone: number } | undefined)?.zone !== fire.id) bot.ai.landing = { zone: fire.id, at: world.time };
    const awaiting = !!fire?.lands && spotBurns && world.time - (bot.ai.landing as { at: number }).at < LANDS_WAIT;
    if (fire && avoiding && awaiting) {
      if (bot.move.kind === "point" && bot.move.id === 1) stopMoving(world, bot);
    } else if (fire?.grows && avoiding && order?.urgent) {
      if (bot.move.kind !== "point" || dist(bot.move.to, order.spot) > 1) planMove(world, bot, "avoid-aoe", order.spot, RUN, 2);
    } else if (fire && avoiding) {
      if (bot.move.kind !== "point" || bot.move.id !== 2) planMove(world, bot, "avoid-aoe", exit(bot.pos, fire, walking || (fire.lands && order) ? order!.spot : null, kept,
        module.apart === undefined || !hasHabit(world, "apart") || bot.role === "melee" || bot.role === "tank" ? null
          : { places: inWorld(world).flatMap((u) => (u.kind === "player" && u.alive && u !== bot ? [u.move.kind === "point" ? u.move.to : u.pos] : [])), apart: module.apart }), RUN, 2);
    } else if (walking) {
      const beside = bot.role === "melee" && (world.playbook?.allow ?? ["avoid aoe"]).includes("set behind") ? clearWay(bot, order.spot, module.fronts?.(world) ?? []) : order.spot;
      // A turn off the footing (outside Halion's ring) is none: planMove draws it back in, onto the spot the bot stands on, and it stood there for good (26 Dec 2026).
      const to = order.kites ? order.spot
        : zones.some((z) => z.grows) ? wayRound(bot.pos, beside, kept.map((z) => widened(z, bot.pos, beside)), (p) => module.footing?.(world, p) ?? true)
        : module.staysInRange ? wayRound(bot.pos, beside, kept, (p) => (module.room.ground === undefined || module.room.ground(p.x, p.y, module.room.floor) !== undefined) && (module.footing?.(world, p) ?? true)) : around(bot.pos, beside, zones);
      // A missile still to come down across the way: wait for it.
      if (!order.kites && zones.some((z) => z.lands && wayDistance(z.pos, bot.pos, to) <= inside(z))) {
        if (bot.move.kind === "point" && bot.move.id === 1) stopMoving(world, bot);
      } else {
        const heading = bot.move.kind === "point" ? bot.move.to : null;
        if (!heading || dist(heading, to) > 0.5) planMove(world, bot, order.urgent ? "flee" : "walk", to, RUN, 1);
      }
    }

    // Out of the fight its runner swing ends (the victim's death or the evade: the attackers' AttackStop, U l.7269–7300).
    if (!fighting) { if (spells) stopAttack(bot); continue; }
    // The spec's form back after a charm took it (U l.14487–14488 removes it; nothing re-applies it): PB's form action (RestoDruidStrategy
    // .cpp l.19–20 "tree form" whenever not in it; l.29 at 34.1 above the heals), a request at the caster's next decision before it
    // (requestCast `first`), one pending at most; refused there, it asks again at a later step. Its cost and GCD are the cast's [Fable,
    // 7 Dec 2026, Q1]. Only a form a charm took (charmAi.ts formsTaken) asks: golden-neutral. The human's character too (no button).
    if (spells) {
      // A druid who left his form for a resurrection (ownRules.ts leaveForm) takes it again once that is cast, or did not come about.
      const reform = bot.ai.reform as { form: number; until: number } | undefined;
      if (reform) {
        if (bot.sheet?.auras.includes(reform.form)) { if (world.time >= reform.until) delete bot.ai.reform; }
        else if (!spells.casting && (world.time >= reform.until || (spells.cooldowns[REBIRTH] ?? 0) > world.time)
          && !spells.requests.some((r) => r.kind === "cast" && r.intent.spell === reform.form))
          requestCast(bot, { spell: reform.form, target: bot.id }, Math.max(world.time, spells.readyAt), { first: true });
      }
      const form = formsTaken(bot)[0];
      if (form !== undefined) {
        if (!FORM_RECASTS.has(form)) throw new Error(`${bot.name}: its form ${form} was taken by a charm, and casting it back is not built (specs.ts FORM_RECASTS)`);
        if (!spells.requests.some((r) => r.kind === "cast" && r.intent.spell === form)) requestCast(bot, { spell: form, target: bot.id }, Math.max(world.time, spells.readyAt), { first: true });
      }
    }
    // A healer of the spell runner (S3c1) heals through its rotation (casters.ts casterDecider): each entry names its target, the
    // chooser's pick inside the slot's pool among them (healTarget.ts). It faces the pick, as the healer model faces whom it heals.
    // The playbook moves it: PB's "reach party member to heal" (PB Ai/Class/Druid/Strategy/RestoDruidStrategy.cpp l.22–24) is not
    // followed (AGENTS.md: during a run only the plan moves a bot). A charmed runner plays the charm AI above (charmAi.ts).
    // On the way to a place of his own for an aura (rule "stand": Unchained Magic) he casts nothing: it would build up among the others.
    const settling = settles(world, module, bot);
    if (spells && settling && bot.role !== "tank" && bot.role !== "melee") { setAim(bot, { hold: "busy" }); continue; }
    if (spells && bot.role === "healer" && restsByRules(world, bot, b)) { setAim(bot, { hold: "busy" }); continue; }
    if (spells && bot.role === "healer") {
      const pick = healTarget(world, bot);
      if (pick && pick !== bot) faceTo(bot, pick);
      setAim(bot, { heal: true });
      continue;
    }
    const model = MODELS[bot.role];
    const silencedModel = isSilenced(bot) && castsSpells(bot);
    if (model.hps > 0) {
      if (silencedModel) continue;
      const hurt = inWorld(world)
        .filter((u) => u.kind === "player" && u.alive && u.hp < u.maxHp && !charmed(module, u) && dist(u.pos, bot.pos) <= model.range)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp || x.id - y.id)[0];
      if (hurt) {
        faceTo(bot, hurt);
        heal(world, bot, hurt, 0, model.hps * seconds);
        // A proc a model's heal stands for (modelProcs.ts [I], S5b: Inspiration).
        modelHeal(world, bot, hurt, seconds);
      }
      continue;
    }
    // The playbook's defensive-at-power rule: the tank of its slots who holds the boss uses his next
    // ready defensive cooldown once the boss's power reaches the rule's (his damage grows with it:
    // Saurfang's Blood Power, +1 % per point), never while one of his own still runs.
    if (bot.role === "tank" && fighting && b.alive && b.target === bot.id && b.power !== undefined && runningDefensive(bot) === undefined) {
      const rule = rulesOf(world, module).find(({ rule, def }) => def.rule === "defensive-at-power" && rule.slots.includes(run.slotOf[bot.id] ?? "") && mechanicHolds(world, rule, bot, b))?.rule;
      if (rule && b.power >= (rule.power ?? 70) && (rule.health === undefined || b.hp * 100 <= rule.health * b.maxHp)) useDefensive(world, bot);
    }
    // The playbook's taunt-at-stacks rule: a tank of its slots taunts the boss off the other tank once
    // that one holds the rule's stacks of the aura and more than this one, and plays for threat on him.
    // A boss immune to taunts is swapped by threat: the rule's tanks both play for threat (threatFactor
    // below) and the main tank is whoever he attacks.
    if (b.tauntImmune && b.target !== null && world.units[b.target]?.role === "tank") run.mainTank = b.target;
    // Whether the boss ignores the taunt is asked once a rule of the bot's slots would taunt (it reads only the world, so asking it later
    // changes nothing; the engine-speed criterion, 13 Dec 2026).
    if (bot.role === "tank" && b.alive && world.time >= ((bot.ai.tauntReady as number | undefined) ?? 0)) {
      const holder = b.target === null ? undefined : world.units[b.target];
      let ignored: boolean | undefined;
      for (const { rule, def } of rulesOf(world, module)) {
        if (def.rule !== "taunt-at-stacks" || !rule.slots.includes(run.slotOf[bot.id] ?? "") || !holder || holder.id === bot.id || holder.role !== "tank" || !mechanicHolds(world, rule, bot, b)) continue;
        if (ignored ??= ignoresTaunt(world, bot, b)) break;
        const aura = module.spells[def.aura];
        if (aura === undefined) throw new Error(`boss module "${module.id}" has no spell "${def.aura}"`);
        const held = stacksOf(holder, aura);
        if (held < (rule.stacks ?? 3) || stacksOf(bot, aura) >= held || dist(b.pos, bot.pos) > TAUNT_RANGE + b.combatReach + bot.combatReach) continue;
        // The main tank moves when a runner tank's taunt is requested, not when it lands (S2c1 Task 13's open point).
        if (!tauntWith(world, bot, b)) continue;
        run.mainTank = bot.id;
        break;
      }
    }
    // The playbook's taunt-near rule: a tank of its slots taunts a unit of the rule's kinds that has come
    // within the rule's distance of a player it runs at who is not a tank (about to reach the ranged).
    if (bot.role === "tank" && world.time >= ((bot.ai.tauntReady as number | undefined) ?? 0) && !keepsTaunt(world, module, run, bot, b)) {
      for (const { rule, def } of rulesOf(world, module)) {
        if (def.rule !== "taunt-near" || !rule.slots.includes(run.slotOf[bot.id] ?? "") || !mechanicHolds(world, rule, bot, b)) continue;
        const near = rule.distance ?? 8;
        const close = inWorld(world).filter((u) => {
          if (!u.alive || !def.units.includes(u.kind) || u.target === null) return false;
          const victimUnit = world.units[u.target];
          return !!victimUnit && victimUnit.kind === "player" && victimUnit.role !== "tank" && dist(u.pos, victimUnit.pos) <= near + u.combatReach + victimUnit.combatReach
            && dist(u.pos, bot.pos) <= TAUNT_RANGE + u.combatReach + bot.combatReach;
        }).sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
        if (!close) continue;
        if (tauntWith(world, bot, close)) bot.ai.holding = close.id;
        break;
      }
    }
    // A tank takes a unit of its kill order that attacks someone who is not a tank: its class taunt
    // within 30 yd, every 8 s (mod-playerbots' tank strategy, "taunt"). The boss is not one of them:
    // the main tank holds him from the pull.
    if (bot.role === "tank" && world.time >= ((bot.ai.tauntReady as number | undefined) ?? 0) && hasHabit(world, "loose-taunt") && !keepsTaunt(world, module, run, bot, b)) {
      const loose = pools.filter(({ rule }) => rule.applies(bot) && !rule.untaunted).flatMap(({ units }) => units)
        .filter((u) => u.alive && !module.harmless?.(bot, u, world) && u.target !== null && world.units[u.target]?.role !== "tank" && dist(u.pos, bot.pos) <= TAUNT_RANGE + u.combatReach + bot.combatReach)
        .sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
      if (loose) tauntWith(world, bot, loose);
    }
    // The kill order before the boss: the first rule for this bot with a unit in reach, the nearest of
    // them (mod-playerbots' "icc spike"). One out of reach is the playbook's to send someone to (a reach
    // rule such as far-spike).
    let chosen: Unit | undefined;
    // A tank holds what it taunted off another (taunt-near) while that unit lives and is on it, and
    // hits it once it has reached him; while it still runs to him he goes on with his own target. Only
    // its death or its turning to someone else lets it go: a hold dropped while it ran left it on him
    // under his taunted threat, unhit, and the raid at the 90 % threat cap could not hit it either.
    const held = bot.role === "tank" && typeof bot.ai.holding === "number" ? world.units[bot.ai.holding as number] : undefined;
    if (held && !(held.alive && held.target === bot.id)) delete bot.ai.holding;
    else if (held && inReach(bot, held)) chosen = held;
    // The nearest in reach, or the farthest (crossed: one that turns on this bot runs the longest way).
    let waits = false;
    const firstOf = (list: typeof pools): Unit | undefined => {
      for (const { rule, units: all } of list) {
        if (!rule.applies(bot)) continue;
        const units = all.filter((u) => !module.harmless?.(bot, u, world) && hisShare(world, module, bot, u));
        const sign = rule.farthest ? -1 : 1;
        // His own of the wave (RuleAction.each), by his place among his slot's members; 0: any.
        const own = rule.each?.[(run.members[run.slotOf[bot.id] ?? ""] ?? []).indexOf(bot.id)] ?? 0;
        const mine = own === 0 ? units : units.filter((u) => u.ai.place === own);
        // His own stands but out of his reach (just thrown back): he waits for it on the boss and leaves the others to theirs.
        if (own !== 0 && mine.length && !mine.some((u) => inReach(bot, u))) { waits = true; return undefined; }
        const unit = mine.filter((u) => inReach(bot, u)).sort((x, y) => sign * (dist(x.pos, bot.pos) - dist(y.pos, bot.pos)) || x.id - y.id)[0];
        if (unit) return unit;
      }
      return undefined;
    };
    // The owner's own target rules come first (the tanks on Lady Deathwhisper as her barrier breaks).
    chosen ??= firstOf(pools.slice(0, ownTargets.length));
    // Then a runner tank picks among his adds by who holds them (tankTarget); not the main tank who is on the boss in his melee reach:
    // with a second tank mod-playerbots' main tank stays on his current target (FindTankTargetSmartStrategy::IsBetter, PB
    // TankTargetValue.cpp l.77–86). Lady Deathwhisper's threat is reset as her barrier breaks: a tank who turned to an add then lost her.
    const kills = pools.slice(ownTargets.length);
    if (!chosen && bot.role === "tank" && spells) {
      const stays = world.focus === undefined && bot.id === run.mainTank && b.alive && bot.target === b.id && inReach(bot, b);
      chosen = stays ? b : !hasHabit(world, "loose-first") ? undefined : tankTarget(world, bot, kills.filter(({ rule }) => rule.applies(bot)).flatMap(({ units }) => units).filter((u) => !module.harmless?.(bot, u, world)));
    }
    if (!waits) chosen ??= firstOf(kills);
    // Of several bosses a tank goes on with his own when none is in his reach, not with the one the raid fights: another tank holds that one, and
    // the main tank took it back with his taunt (losesAggro; the Blood Prince Council, 24 Dec 2026).
    if (!chosen && bot.role === "tank" && world.focus !== undefined) {
      chosen = kills.filter(({ rule }) => rule.applies(bot)).flatMap(({ units }) => units).filter((u) => u.alive && !module.harmless?.(bot, u, world)).sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
    }
    const target: Unit = chosen ?? b;
    // A boss nobody can hit (Valithria): without an enemy in reach he waits.
    if (!chosen && (!isAttackable(world, b) || !samePhase(bot, b))) {
      if (spells) { setAim(bot, { hold: "target" }); stopAttack(bot); }
      continue;
    }
    // A rest rule (ownRules.ts): off the boss while it holds; his cast under way goes on, his swing and his next cast wait.
    if (fighting && bot.role !== "tank" && restsByRules(world, bot, b, target !== b)) {
      if (spells) { setAim(bot, { hold: "busy" }); stopAttack(bot); }
      continue;
    }
    // The playbook's allowed "set behind" (mod-playerbots' "behind" strategy, behindPoint): a melee damage dealer with no other move
    // this step steps behind its target (23 Dec 2026: out of the fanatics' Shadow Cleave, a 104° cone in front of them).
    if (fighting && bot.role === "melee" && target.alive && !fire && !walking && !kiting && bot.move.kind !== "point"
      && (world.playbook?.allow ?? ["avoid aoe"]).includes("set behind")) {
      const fronts = module.fronts?.(world) ?? [];
      const step = behindPoint(bot, target, zones);
      const to = step && !inFront(bot, step, fronts, 0) ? step : frontPoint(bot, target, fronts, zones);
      if (to) planMove(world, bot, "set-behind", clearWay(bot, to, fronts), RUN, 4);
    }
    if (target.alive) faceTo(bot, target);
    // A caster of the spell runner casts at it through its rotation (casters.ts casterDecider), in place of its model. A melee spec
    // also swings at it: mod-playerbots' attack action (PB Ai/Base/Actions/AttackAction.cpp l.193–199: SetFacingTo, then
    // bot->Attack) is Unit::Attack (U l.7109–7262, swing.ts startAttack), at a new target only; with none alive, AttackStop
    // (U l.7269–7300).
    if (spells) {
      if (!holdsBack) setAim(bot, target.alive ? { target: target.id } : { hold: "target" });
      // The bot's selection (UNIT_FIELD_TARGET, Player::GetSelectedUnit P l.11746–11752): mod-playerbots' attack action sets it before the
      // attack (PB Ai/Base/Actions/AttackAction.cpp l.177–178, bot->SetSelection). A triggered cast without a target takes it (Spell::
      // InitExplicitTargets S l.786–797: Honor Among Thieves' 51699, Ruthlessness' 14157; the Subtlety Rogue, 17 Dec 2026).
      if (target.alive) bot.target = target.id;
      if (isMeleeSpec(bot.cls, bot.role)) {
        // Nor at a boss no tank can taunt back whom his swings would take from the tank (threatHold.ts).
        if (!target.alive || restsWeapon(world, bot, target)) stopAttack(bot);
        else if (spells.melee.target !== target.id) startAttack(bot, target.id, world.time);
      }
      if (bot.role === "tank" && target.alive && runnerTaunts(bot) && hasHabit(world, "taunt-back") && !(world.playbook?.targets ?? module.targets).some((t) => t.unit === target.kind && t.untaunted) && losesAggro(world, run, bot, target)) tauntBack(world, bot, target);
      // A damage dealer its threat holds back, or that the target is on, drops its threat (threatDrops.ts).
      if (fighting && target.alive && hasHabit(world, "threat-drop")) dropThreat(world, bot, target);
      continue;
    }
    if (!target.alive || !inReach(bot, target) || silencedModel) continue;
    const amount = model.dps * seconds;
    // Damage dealers watch their threat on their target by the playbook's threat hold (threatHold.ts, mod-playerbots' threat
    // strategy), this hit included, so the tank keeps it and they wait a moment after the pull. A model hits one target: no
    // area action.
    if (bot.role !== "tank" && overThreat(world, bot, target, false, amount * model.threat)) continue;
    dealDamage(world, bot, target, 0, amount);
    // A proc of the target's that a model's hit stands for (modelProcs.ts [I], S5b: Judgement of Light).
    modelHit(world, bot, target, seconds);
    // Threat on whatever it hits that keeps a list (ThreatMgr: every creature in combat). On the boss
    // only the main tank (the playbook's first tank slot, the raid's main-tank mark) plays for threat;
    // the off tank does not take him off it (the module's MEMBER_FLAG_MAINTANK fix).
    if (!isAttackable(world, target)) continue;
    const threatFactor = target === b && bot.role === "tank" && bot.id !== run.mainTank && !swapsByThreat(world, bot, b) ? 1 : model.threat;
    addDamageThreat(world, target, bot, amount * threatFactor);
  }
};

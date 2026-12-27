// The owner's own rules (the owner, 22 Dec 2026: "add rule, then I pick a spell or mechanic and say right there how it should go; also
// the boss's health and other things"): a playbook rule built from the closed condition set of docs/TRAINING-DESIGN.md §3.3 and one
// action, on top of any stage while its conditions hold (§2.4: a rule wins over the stage). The boss module names the vocabulary
// (BossModule.spells, timers, units, counters); a name it does not declare is the playbook's error at the build, never false.
// - move: the rule's slots take this placement instead of the stage's (director.ts mechanics);
// - target: the rule's slots attack units of these kinds first (bots.ts, the kill order);
// - cast: a runner bot of the rule's slots whose kit holds the spell casts it once each time the conditions begin to hold, before its
//   rotation (runner.ts requestCast `first`), as the playbook's other cast rules (ruleCast.ts);
// - hold: the rule's slots leave the spell of their rotation out (casters.ts, heldByRules);
// - rest: the rule's slots stop attacking the boss (bots.ts, restsByRules).

import type { BossModule } from "./boss.ts";
import type { OwnRule, Playbook, RuleCondition } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { hasAura, stacksOf, threatValue } from "./combat.ts";
import { bossFor, bossUnit, inWorld } from "./world.ts";
import { samePhase } from "./phase.ts";
import { bossOf, incapacitated } from "./bosses/index.ts";
import { sizeOf } from "./raid.ts";
import { KITS, SPECS, STANCE_SPELLS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast, requestCast } from "./spells/runner.ts";
import { isResurrection, raisable } from "./spells/resurrect.ts";
import { serverCancelAura } from "./spells/spellQueue.ts";
import { EFFECT, recordOf, spellInfo, type SpellInfo } from "./spells/data.ts";
import { diminishedToImmune } from "./spells/diminishing.ts";
import { cancelCast } from "./spells/cast.ts";
import { dispellableList, dispelMaskOf } from "./spells/dispel.ts";
import { isSingleTarget } from "./spells/auras.ts";
import { holdsAuraType } from "./spells/mods.ts";
import { heldForm } from "./spells/stealth.ts";

/** The condition kinds, in the editor's order. */
export const RULE_CONDITIONS = ["bossCasting", "bossAura", "bossHp", "bossPower", "timer", "alive", "selfAura", "raidAura", "selfHp", "bossTargetHp", "healerMana", "bossTarget", "fightTime", "stage", "counter"] as const;
export type RuleConditionKind = (typeof RULE_CONDITIONS)[number];
/** Whom a "bossTarget" condition may name, in the editor's order. */
export const RULE_VICTIMS = ["tank", "noTank", "self"] as const;

const spellOf = (module: BossModule, name: string, where: string): number => {
  const id = module.spells[name];
  if (id === undefined) throw new Error(`${where}: boss module "${module.id}" has no spell "${name}"`);
  return id;
};

type Conditions = Partial<Pick<OwnRule, "when" | "match" | "difficulty" | "size">>;

/** Throws on a condition that names what the boss module or the playbook lacks. */
export function checkConditions(book: Playbook, module: BossModule, rule: Conditions, where: string): void {
  for (const c of rule.when ?? []) {
    switch (c.if) {
      case "bossCasting": case "bossAura": case "selfAura": case "raidAura": spellOf(module, c.spell, where); break;
      case "timer": if (module.timers[c.timer] === undefined) throw new Error(`${where}: boss module "${module.id}" has no timer "${c.timer}"`); break;
      case "alive": if (!module.units[c.unit]) throw new Error(`${where}: boss module "${module.id}" has no unit "${c.unit}"`); break;
      case "counter": if (!module.counters[c.counter]) throw new Error(`${where}: boss module "${module.id}" has no counter "${c.counter}"`); break;
      case "bossTarget": if (!RULE_VICTIMS.includes(c.who)) throw new Error(`${where}: the boss's target "${String(c.who)}" is not one of ${RULE_VICTIMS.join(", ")}`); break;
      case "stage": if (!book.phases.some((p) => p.id === c.stage)) throw new Error(`${where}: no stage "${c.stage}"`); break;
      case "bossHp": case "bossPower": case "selfHp": case "bossTargetHp": case "healerMana": case "fightTime": break;
      default: throw new Error(`${where}: unknown condition ${JSON.stringify(c)}`);
    }
  }
}

/** Throws on a rule that cannot work as written: a name the boss module or the playbook lacks, a number out of range. */
export function checkOwnRules(book: Playbook): void {
  const module = bossOf(book.boss);
  const ids = new Set<string>();
  for (const rule of book.rules ?? []) {
    const where = `the playbook "${book.boss}": rule ${rule.id}`;
    if (ids.has(rule.id)) throw new Error(`${where}: a second rule of this id`);
    ids.add(rule.id);
    if (rule.size !== undefined && rule.size !== 10 && rule.size !== 25) throw new Error(`${where}: size ${JSON.stringify(rule.size)} is not 10 or 25`);
    if (rule.difficulty !== undefined && rule.difficulty !== "normal" && rule.difficulty !== "heroic") throw new Error(`${where}: difficulty ${JSON.stringify(rule.difficulty)} is not normal or heroic`);
    if (rule.match !== undefined && rule.match !== "any") throw new Error(`${where}: match ${JSON.stringify(rule.match)} is not "any"`);
    for (const slot of rule.slots) if (!book.slots.some((s) => s.id === slot)) throw new Error(`${where}: no slot "${slot}"`);
    checkConditions(book, module, rule, where);
    const act = rule.do;
    if ("target" in act && act.each && rule.slots.length !== 1) throw new Error(`${where}: each member's own unit of a wave needs exactly one slot, not ${rule.slots.length}`);
    if ("target" in act && act.each) for (const n of act.each) {
      const most = Math.max(0, ...act.target.map((unit) => module.units[unit]?.places?.length ?? 0));
      if (!Number.isInteger(n) || n < 0 || n > most) throw new Error(`${where}: no place ${n} in a wave of ${act.target.join(", ")}`);
    }
    if ("target" in act) for (const unit of act.target) if (!module.units[unit]) throw new Error(`${where}: boss module "${module.id}" has no unit "${unit}"`);
    if ("cast" in act && act.at.startsWith("slot:") && !book.slots.some((s) => s.id === act.at.slice(5))) throw new Error(`${where}: no slot "${act.at.slice(5)}"`);
    if ("cast" in act && (act.at.startsWith("unit:") || act.at.startsWith("loose:"))) {
      const kind = act.at.slice(act.at.indexOf(":") + 1);
      if (!module.units[kind]?.attackable && !module.units[kind]?.helped) throw new Error(`${where}: boss module "${module.id}" has no attackable unit "${kind}"`);
    } else if ("cast" in act && !["self", "boss", "bossTarget", "mainTank", "nextTank", "healerMana", "fallen"].includes(act.at) && !act.at.startsWith("slot:") && !act.at.startsWith("aura:")) throw new Error(`${where}: no cast target "${act.at}"`);
    if ("cast" in act && act.at.startsWith("aura:")) spellOf(module, act.at.slice(5), where);
    if ("hold" in act && !(Number.isInteger(act.hold) && act.hold >= 0)) throw new Error(`${where}: a spell to leave out is a spell id, not ${JSON.stringify(act.hold)}`);
    if ("move" in act && !["fixed", "boss", "spread", "each", "stay"].includes(act.move.mode)) throw new Error(`${where}: a move of mode "${act.move.mode}" is not a rule's`);
  }
}

/** Whether a rule's difficulty and size fit this run. */
export function ruleFits(world: World, rule: Conditions): boolean {
  if (rule.difficulty && (rule.difficulty === "heroic") !== isHeroic(world)) return false;
  return rule.size === undefined || rule.size === sizeOf(world.difficulty);
}

const percent = (value: number, max: number): number => (max > 0 ? (value / max) * 100 : 0);

/**
 * The living healer with the least mana in percent, in raid order at equal shares; not one who has `spell` already (a second Innervate on him
 * would only replace the first). A healer in a form counts by the bar he shows, so only a mana bar does (casterState powerType 0).
 */
function lowestMana(world: World, spell = 0): Unit | undefined {
  return inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "healer" && !u.ai.controlled && casterState(u)?.powerType === 0 && (u.maxPower ?? 0) > 0
    && !u.auras.some((a) => a.spell === spell))
    .sort((a, b) => a.power! / a.maxPower! - b.power! / b.maxPower! || a.id - b.id)[0];
}

/** One condition for this bot at this moment. */
export function conditionHolds(world: World, c: RuleCondition, unit: Unit, boss: Unit, module: BossModule): boolean {
  const between = (v: number, low?: number, high?: number) => (low === undefined || v >= low) && (high === undefined || v < high);
  switch (c.if) {
    case "bossCasting": return boss.cast?.spell === module.spells[c.spell];
    case "bossAura": return hasAura(boss, module.spells[c.spell]!);
    case "bossHp": return between(percent(boss.hp, boss.maxHp), c.atLeast, c.below);
    case "bossPower": return between(percent(boss.power ?? 0, boss.maxPower ?? 0), c.atLeast, c.below);
    case "timer": {
      const id = module.timers[c.timer];
      const timer = boss.ai.timers?.find((t) => t.id === id);
      return !!timer && Math.max(0, timer.at - world.time) <= c.within * 1000;
    }
    case "alive": return inWorld(world).filter((u) => u.kind === c.unit && u.alive && (c.within === undefined || Math.hypot(u.pos.x - unit.pos.x, u.pos.y - unit.pos.y) <= c.within)).length >= (c.atLeast ?? 1);
    case "selfAura": return c.atLeast === undefined ? hasAura(unit, module.spells[c.spell]!) : stacksOf(unit, module.spells[c.spell]!) >= c.atLeast;
    case "raidAura": return inWorld(world).filter((u) => u.kind === "player" && u.alive && hasAura(u, module.spells[c.spell]!)).length >= (c.atLeast ?? 1);
    case "selfHp": return percent(unit.hp, unit.maxHp) < c.below;
    case "bossTargetHp": {
      const victim = boss.target === null ? undefined : world.units[boss.target];
      return !!victim?.alive && victim.kind === "player" && percent(victim.hp, victim.maxHp) < c.below;
    }
    case "healerMana": {
      const healer = lowestMana(world);
      return !!healer && percent(healer.power!, healer.maxPower!) < c.below;
    }
    case "bossTarget": {
      const victim = boss.target === null ? undefined : world.units[boss.target];
      if (!victim?.alive || victim.kind !== "player") return false;
      return c.who === "self" ? victim === unit : (victim.role === "tank") === (c.who === "tank");
    }
    case "fightTime": return world.combatStart !== null && between((world.time - world.combatStart) / 1000, c.from, c.to);
    case "stage": return world.run?.stage === c.stage;
    case "counter": return between(module.counters[c.counter]!(world, boss), c.atLeast, c.below);
  }
}

/** Whether the rule's conditions hold for this bot (all, or any with `match: "any"`; none: always). */
export function ruleHolds(world: World, rule: Conditions, unit: Unit, boss: Unit): boolean {
  if (!ruleFits(world, rule)) return false;
  const module = bossOf(world.boss!);
  if (!rule.when?.length) return true;
  return rule.match === "any" ? rule.when.some((c) => conditionHolds(world, c, unit, boss, module)) : rule.when.every((c) => conditionHolds(world, c, unit, boss, module));
}

/** Whether one of the playbook's rest rules keeps this bot off the boss now; `all`: off everything (its `all`). */
export function restsByRules(world: World, unit: Unit, boss: Unit, all = false): boolean {
  return (world.playbook?.rules ?? []).some((rule) => "rest" in rule.do && (!all || rule.do.all === true) && rule.slots.includes(world.run?.slotOf[unit.id] ?? "") && ruleHolds(world, rule, unit, boss));
}

/** The spells the playbook's hold rules keep this bot from now. */
export function heldByRules(world: World, unit: Unit): number[] {
  const out: number[] = [];
  let boss: Unit | undefined;
  for (const rule of world.playbook?.rules ?? []) {
    if (!("hold" in rule.do) || !rule.slots.includes(world.run?.slotOf[unit.id] ?? "")) continue;
    boss ??= [bossFor(world, unit)].find((u) => u?.alive);
    if (boss && ruleHolds(world, rule, unit, boss)) out.push(rule.do.hold);
  }
  return out;
}

/** How long a druid takes to see who fell and turn to him [I]; mod-playerbots asks at its next tick. */
const RAISE_NOTICE = 1500;
/** Whom a resurrection takes first: the tanks, the healers, then the damage dealers [I]; the same role in raid order. */
const RAISE_ORDER: Readonly<Record<string, number>> = { tank: 0, healer: 1 };

/**
 * The fallen raid member `caster` raises with `spell` now: a dead one without an offer or a way back of his own (Unit.selfRes: a Soulstone,
 * Reincarnation), at whom no other cast of a resurrection is under way or asked for (PartyMemberToResurrect.cpp FindDeadPlayer:
 * isResurrectRequested, IsTargetOfSpellCast), and whom the cast reaches from here (DruidActions.cpp l.209–213: no walk to the dead).
 */
function fallen(world: World, caster: Unit, spell: number): Unit | undefined {
  const players = inWorld(world).filter((u) => u.kind === "player");
  const taken = new Set<number>();
  for (const u of players) {
    const cs = casterState(u);
    if (!cs || u === caster) continue;
    if (cs.casting && isResurrection(spellInfo(cs.casting.spell))) taken.add(cs.casting.target);
    for (const r of cs.requests) if (r.kind === "cast" && isResurrection(spellInfo(r.intent.spell))) taken.add(r.intent.target);
  }
  const order = (u: Unit): number => RAISE_ORDER[u.role ?? ""] ?? 2;
  const seen = (u: Unit): boolean => world.time - ((u.ai.deadSince as number | undefined) ?? world.time) >= RAISE_NOTICE;
  return players.filter((u) => raisable(u) && seen(u) && u.selfRes === undefined && !taken.has(u.id)).sort((a, b) => order(a) - order(b) || a.id - b.id)
    .find((u) => [null, "gcd", "shapeshift", "moving", "casting"].includes(canCast(world, caster, { spell, target: u.id }, world.time)));
}

/**
 * Whether the dead player `unit` may still live again in this fight: he has a way of his own (a Soulstone, Reincarnation), an offer, or the
 * playbook lets a living raid member raise the fallen whose spell is not on cooldown. The training page ends his attempt when he may not.
 */
export function mayComeBack(world: World, unit: Unit): boolean {
  if (unit.alive || unit.selfRes !== undefined || unit.resRequest) return true;
  const slotOf = world.run?.slotOf ?? [];
  return (world.playbook?.rules ?? []).some((rule) => "cast" in rule.do && rule.do.at === "fallen"
    && inWorld(world).some((u) => u.kind === "player" && u.alive && u !== unit && rule.slots.includes(slotOf[u.id] ?? "")
      && (KITS[specKeyOf(u)] ?? []).includes((rule.do as { cast: number }).cast)
      && (casterState(u)?.cooldowns[(rule.do as { cast: number }).cast] ?? 0) <= world.time));
}

/**
 * Whom a cast rule at the holders of a boss's aura goes at (a Mark's bearers): the living holder with the least health who has nobody's
 * aura of the cast spell yet, so two paladins' Beacons go to two marks. None while a holder has the caster's own and the spell keeps one
 * target (Beacon of Light, SPELL_ATTR5_LIMIT_N): it would hop from one to the other.
 */
function auraHolder(world: World, aura: number, caster: Unit, spell: number): Unit | undefined {
  // A cure waits as the healers' does (BossModule.cureWaits: Mutated Infection until its bearer stands by the ooze).
  const waits = spellInfo(spell).effects.some((e) => e.effect === EFFECT.DISPEL) && !world.playbook?.without?.includes("cure-waits") ? bossOf(world.boss!).cureWaits : undefined;
  const holders = inWorld(world).filter((u) => u.kind === "player" && u.alive && samePhase(u, caster) && !u.ai.controlled && hasAura(u, aura)
    && !u.auras.some((a) => a.spell === aura && waits?.(world, u, a)));
  if (isSingleTarget(spellInfo(spell)) && holders.some((u) => u.auras.some((a) => a.spell === spell && a.source === caster.id))) return undefined;
  // Two priests free two of the feared, not the same one: whom another's asked cast of the spell goes at is left to him.
  const taken = new Set(inWorld(world).flatMap((u) => (u === caster ? [] : (casterState(u)?.requests ?? []).flatMap((r) => (r.kind === "cast" && r.intent.spell === spell ? [r.intent.target] : [])))));
  return holders.filter((u) => !taken.has(u.id) && !u.auras.some((a) => a.spell === spell)).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id)[0];
}

/** Whether the caster's own aura of the spell is on the target, with 2 s and more left and at its full stacks (a cast action's `lacking`). */
function keepsUp(world: World, caster: Unit, target: Unit, spell: number): boolean {
  const aura = target.auras.find((a) => a.spell === spell && a.source === caster.id);
  return !!aura && aura.until - world.time >= 2000 && (aura.stacks ?? 1) >= (spellInfo(spell).cast.stackAmount || 1);
}

/** The cast rule's target for this caster; at a unit of a kind, none of `done`; at an aura's holders, for `spell`. */
export function castTarget(world: World, at: string, caster: Unit, boss: Unit, done: readonly number[] = [], spell = 0): Unit | undefined {
  const run = world.run!;
  const alive = (u: Unit | undefined) => (u?.alive ? u : undefined);
  if (at === "self") return caster;
  if (at === "boss") return alive(boss);
  if (at === "bossTarget") return boss.target === null ? undefined : alive(world.units[boss.target]);
  if (at === "mainTank") return run.mainTank === null ? undefined : alive(world.units[run.mainTank]);
  if (at === "healerMana") return lowestMana(world, spell);
  if (at === "nextTank") {
    return inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "tank" && u.id !== boss.target && !u.ai.controlled)
      .sort((a, b) => threatValue(boss, b.id) - threatValue(boss, a.id) || a.id - b.id)[0];
  }
  if (at.startsWith("unit:") || at.startsWith("loose:")) {
    const kind = at.slice(at.indexOf(":") + 1), loose = at.startsWith("loose:");
    // Loose: on nobody's tank, and no longer rooted at its spawn (25 Dec 2026: both tanks taunted the Lich King's Raging Spirits in their first
    // second, and the three seconds were over as they came loose).
    const shares = loose && caster.id !== boss.target && (world.boss ? bossOf(world.boss).targets : []).some((t) => t.unit === kind && t.offMain);
    const tankVictim = (u: Unit) => (u.target !== null && world.units[u.target]?.role === "tank" && !(shares && u.target === boss.target)) || ((u.ai.wake as number | undefined) ?? 0) > world.time + 300;
    let best: Unit | undefined, bestD = Infinity;
    const control = controlOf(spell), hampers = control === MOD_STUN || control === MOD_DECREASE_SPEED;
    for (const u of inWorld(world)) {
      if (u.kind !== kind || !u.alive || u.ai.nonAttackable === true || done.includes(u.id) || (spell !== undefined && cleansNothing(caster, u, spell)) || (loose && (tankVictim(u) || (world.boss && bossOf(world.boss).harmless?.(caster, u, world)))) || (spell !== undefined && already(world, caster, u, spell))) continue;
      if (aimed(world, caster, u, control)) continue;
      // Who is neither stunned nor slowed yet comes first.
      const d = Math.hypot(u.pos.x - caster.pos.x, u.pos.y - caster.pos.y) + (hampers && (holdsAuraType(u, [MOD_STUN, MOD_DECREASE_SPEED]) || aimed(world, caster, u, MOD_STUN) || aimed(world, caster, u, MOD_DECREASE_SPEED)) ? 1000 : 0);
      if (d < bestD) { best = u; bestD = d; }
    }
    return best;
  }
  const slot = at.slice(5);
  if (at.startsWith("aura:")) return auraHolder(world, bossOf(world.boss!).spells[slot]!, caster, spell);
  return inWorld(world).find((u) => u.kind === "player" && u.alive && run.slotOf[u.id] === slot);
}

/** A dispel at an enemy (a hunter's Tranquilizing Shot) with nothing on it to take off: the rule waits. */
function cleansNothing(caster: Unit, u: Unit, spell: number): boolean {
  if (!spell || u.kind === "player") return false;
  const info = spellInfo(spell), dispels = info.effects.filter((e) => e.effect === EFFECT.DISPEL);
  return dispels.length > 0 && dispels.every((e) => !dispellableList(caster, u, dispelMaskOf(e.misc), info).length);
}
/** A stun on whom is stunned, a slow on whom is slowed, or a taunt on whom another taunts, is wasted: the rule takes the next unit of the kind, or waits [I]. */
const MOD_TAUNT = 11, MOD_STUN = 12, MOD_DECREASE_SPEED = 33;
/** How long a control sent counts as on its way after it could go off [I]: a Frost Shock's or a Concussive Shot's flight. */
const AIM = 1000;
/** The control a spell is cast for: its stun, slow or taunt; undefined for any other. */
function controlOf(spell: number): number | undefined {
  if (!spell) return undefined;
  const auras = controlling(spell).flatMap((s) => s.effects.map((e) => e.aura));
  return [MOD_TAUNT, MOD_STUN, MOD_DECREASE_SPEED].find((a) => auras.includes(a));
}
/** The spell and what it triggers at its target: Intercept 20252 stuns by 20253. */
function controlling(spell: number): SpellInfo[] {
  const info = spellInfo(spell);
  return [info, ...info.effects.flatMap((e) => (e.effect === EFFECT.TRIGGER_SPELL && e.trigger && recordOf(e.trigger) ? [spellInfo(e.trigger)] : []))];
}
/**
 * Whether another caster's rule has just sent the same control at the unit (25 Dec 2026: four paladins stunned one Val'kyr in the same half
 * second and three shamans shocked it, while the other two carried their players off freely).
 */
function aimed(world: World, caster: Unit, u: Unit, control: number | undefined): boolean {
  if (control === undefined) return false;
  return Object.entries(world.run!.ownRuleAims ?? {}).some(([by, a]) => Number(by) !== caster.id && a.at === u.id && a.aura === control && a.until > world.time);
}
function already(world: World, caster: Unit, u: Unit, spell: number): boolean {
  const spells = controlling(spell), auras = spells.flatMap((s) => s.effects.map((e) => e.aura));
  // The fourth stun in a row finds it immune (diminishing.ts).
  if (spells.some((s) => s.effects.some((e) => e.aura === MOD_STUN) && diminishedToImmune(world, caster, u, s, world.time))) return true;
  if (auras.includes(MOD_TAUNT)) return holdsAuraType(u, [MOD_TAUNT]);
  return auras.includes(MOD_STUN) ? holdsAuraType(u, [MOD_STUN]) : auras.includes(MOD_DECREASE_SPEED) && holdsAuraType(u, [MOD_DECREASE_SPEED]);
}

/**
 * A druid bot leaves the form that refuses the spell (mod-playerbots' "caster form" before Rebirth, DruidActions.cpp l.203–207; the
 * client's autoUnshift for a player) and takes it again after it (bots.ts, Unit.ai.reform).
 */
function leaveForm(world: World, caster: Unit): void {
  const form = (SPECS[specKeyOf(caster)]?.self ?? []).find((id) => STANCE_SPELLS.has(id) && caster.sheet?.auras.includes(id));
  if (form === undefined || heldForm(caster) === 0 || casterState(caster)!.casting || caster.ai.reform !== undefined) return;
  serverCancelAura(world, caster, form, world.time);
  caster.ai.reform = { form, until: world.time + REFORM_AFTER };
}
/** After an area cast of a `first` rule the next caster waits this long [I]: the cone's flight (30 yd at 30 yd/s) and a moment to see it. */
const AREA_TURN = 2000;
/** How long a druid stays out of his form for the cast that needs it, at most [I]: a global cooldown, Rebirth's 2 s, and a step or two. */
const REFORM_AFTER = 5000;

/** Whether the caster cast the spell at or after `since`: the stream's spell event. */
const castSince = (world: World, caster: Unit, spell: number, since: number): boolean => {
  const events = world.events as { e: string; t: number; unit?: number; spell?: number }[];
  for (let i = events.length - 1; i >= 0 && events[i]!.t >= since; i--) { const e = events[i]!; if (e.e === "spell" && e.unit === caster.id && e.spell === spell) return true; }
  return false;
};

/**
 * The cast rules at this step. A rule arms for a caster when its conditions begin to hold and fires once while they hold: the caster asks
 * for the cast at its next decision, before its rotation; a refused ask is asked again while none is pending, until its cast launched (its
 * runner log); with `again` it arms anew after each cast while they hold. With `casters: "first"` only the first living caster in raid order who can cast it now (or after its global cooldown) does.
 * At a unit of a kind it fires once for each unit while the conditions hold: the nearest one it has not gone at yet (with `again`: the nearest).
 */
export function ownCastRules(world: World): void {
  const run = world.run;
  if (!run || !bossUnit(world)?.alive || world.combatStart === null) return;
  const state = (run.ownRules ??= {}), picked = (run.ownRuleTargets ??= {});
  for (const rule of world.playbook?.rules ?? []) {
    const act = rule.do;
    if (!("cast" in act)) continue;
    const casters = inWorld(world).filter((u) => u.kind === "player" && u.alive && !u.ai.controlled && casterState(u) !== undefined && !incapacitated(world, u)
      && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[specKeyOf(u)]?.includes(act.cast));
    let firstDone = false;
    for (const caster of casters) {
      const key = `${rule.id}:${caster.id}`, boss = bossFor(world, caster);
      if (!boss?.alive) continue;
      if (!ruleHolds(world, rule, caster, boss)) { delete state[key]; delete picked[key]; continue; }
      const byKind = act.at.startsWith("unit:") || act.at.startsWith("loose:");
      if (byKind) {
        // At a unit of a kind: its cast at that unit since the ask (the stream's spell event) spends the unit, and the rule arms again for
        // the next; a cast of the spell at another (the rotation's) does not.
        const own = (picked[key] ??= { done: [] });
        if (own.pending !== undefined && own.from !== undefined) {
          const events = world.events as { e: string; unit?: number; spell?: number; target?: number | null }[];
          for (let i = own.from; i < events.length; i++) {
            const e = events[i]!;
            // A cast without a unit of its own (Typhoon's cone, cast.ts isTrajectoryCast) has a null target: it went at the one asked for.
            if (e.e === "spell" && e.unit === caster.id && e.spell === act.cast && (e.target === own.pending || e.target === null)) {
              if (e.target === null) (run.ownRuleAreas ??= {})[rule.id] = world.time; if (!act.again) own.done.push(own.pending); delete own.pending; delete own.from; delete state[key]; break; }
          }
          if (own.from !== undefined) own.from = events.length;
        }
        if (act.casters === "first" && casters.some((o) => o !== caster && state[`${rule.id}:${o.id}`] !== undefined)) continue;
        // The next one waits to see what an area cast of the first did (the owner's owls take turns).
        if (act.casters === "first" && world.time - (run.ownRuleAreas?.[rule.id] ?? -Infinity) < AREA_TURN) continue;
        const target = castTarget(world, act.at, caster, boss, own.done, act.cast);
        if (!target) continue;
        const intent = { spell: act.cast, target: target.id };
        // Asked for during another cast too, as at himself below: a caster without a pause is never free at a step (25 Dec 2026: the shamans'
        // Frost Shock and the paladins' Hammer of Justice at the Val'kyrs).
        const refused = canCast(world, caster, intent, world.time), cs = casterState(caster)!;
        // A Restoration Druid's Wrath at the warden in Frostmourne: out of the Tree for it, as for Rebirth below (25 Dec 2026).
        if (refused === "shapeshift") leaveForm(world, caster);
        if (![null, "gcd", "casting"].includes(refused)) continue;
        // Nor does it wait out a channel (25 Dec 2026: a hunter's Volley went on through a Shambling Horror's whole Enrage).
        if (refused === "casting" && cs.casting?.channel === "casting" && cs.casting.ends - world.time > 1000 && (cs.cooldowns[act.cast] ?? 0) <= world.time) cancelCast(world, caster, world.time);
        if (!cs.requests.some((r) => r.kind === "cast" && r.intent.spell === act.cast)) {
          requestCast(caster, intent, Math.max(world.time, cs.readyAt), { first: true });
          caster.ai.turnTo = target.id;
          const control = controlOf(act.cast);
          if (control !== undefined) (run.ownRuleAims ??= {})[caster.id] = { at: target.id, aura: control, until: Math.max(world.time, cs.readyAt) + AIM };
          own.pending = target.id; own.from ??= world.events.length;
        }
        state[key] ??= world.time;
        continue;
      }
      const asked = state[key];
      // Spent this activation: its cast launched at or after the first ask.
      // A cast that hits no unit (a totem's) is not in the log: the stream's spell event says it.
      if (asked === -1 || (asked !== undefined && (casterState(caster)!.log.some((l) => l.spell === act.cast && l.launched >= asked) || castSince(world, caster, act.cast, asked)))) {
        // `again`: armed at once for the next time the spell is ready (canCast refuses it on its cooldown).
        if (act.again) delete state[key]; else state[key] = -1;
        firstDone = true;
        continue;
      }
      if (act.casters === "first" && (firstDone || casters.some((o) => o !== caster && state[`${rule.id}:${o.id}`] !== undefined))) continue;
      const target = act.at === "fallen" ? fallen(world, caster, act.cast) : castTarget(world, act.at, caster, boss, [], act.cast);
      if (!target || (act.lacking && keepsUp(world, caster, target, act.cast))) continue;
      // At the healed boss one ask at a time, in the rules' order: the first is not overtaken by the next.
      if (act.at === "boss" && boss.raidUnit && casterState(caster)!.requests.some((r) => r.kind === "cast")) continue;
      const intent = { spell: act.cast, target: target.id };
      if (act.at === "fallen" && canCast(world, caster, intent, world.time) === "shapeshift") leaveForm(world, caster);
      // A cast at himself is asked for during another cast too: a caster who goes from one cast to the next is never seen free at a step
      // (24 Dec 2026: the Elemental Shaman's Tremor Totem).
      if (![null, "gcd", ...(act.at === "self" ? ["casting"] : [])].includes(canCast(world, caster, intent, world.time))) continue;
      const cs = casterState(caster)!;
      if (!cs.requests.some((r) => r.kind === "cast" && r.intent.spell === act.cast)) requestCast(caster, intent, Math.max(world.time, cs.readyAt), { first: true });
      state[key] ??= world.time;
      if (act.casters === "first") firstDone = true;
    }
  }
}

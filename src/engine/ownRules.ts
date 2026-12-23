// The owner's own rules (the owner, 22 Dec 2026: "add rule, then I pick a spell or mechanic and say right there how it should go; also
// the boss's health and other things"): a playbook rule built from the closed condition set of docs/TRAINING-DESIGN.md §3.3 and one
// action, on top of any stage while its conditions hold (§2.4: a rule wins over the stage). The boss module names the vocabulary
// (BossModule.spells, timers, units, counters); a name it does not declare is the playbook's error at the build, never false.
// - move: the rule's slots take this placement instead of the stage's (director.ts mechanics);
// - target: the rule's slots attack units of these kinds first (bots.ts, the kill order);
// - cast: a runner bot of the rule's slots whose kit holds the spell casts it once each time the conditions begin to hold, before its
//   rotation (runner.ts requestCast `first`), as the playbook's other cast rules (ruleCast.ts);
// - hold: the rule's slots leave the spell of their rotation out (casters.ts, heldByRules).

import type { BossModule } from "./boss.ts";
import type { OwnRule, Playbook, RuleCondition } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { hasAura, threatValue } from "./combat.ts";
import { inWorld } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { sizeOf } from "./raid.ts";
import { KITS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast, requestCast } from "./spells/runner.ts";

/** The condition kinds, in the editor's order. */
export const RULE_CONDITIONS = ["bossCasting", "bossAura", "bossHp", "bossPower", "timer", "alive", "selfAura", "selfHp", "bossTargetHp", "bossTarget", "fightTime", "stage", "counter"] as const;
export type RuleConditionKind = (typeof RULE_CONDITIONS)[number];
/** Whom a "bossTarget" condition may name, in the editor's order. */
export const RULE_VICTIMS = ["tank", "noTank", "self"] as const;

const spellOf = (module: BossModule, name: string, where: string): number => {
  const id = module.spells[name];
  if (id === undefined) throw new Error(`${where}: boss module "${module.id}" has no spell "${name}"`);
  return id;
};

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
    for (const c of rule.when) {
      switch (c.if) {
        case "bossCasting": case "bossAura": case "selfAura": spellOf(module, c.spell, where); break;
        case "timer": if (module.timers[c.timer] === undefined) throw new Error(`${where}: boss module "${module.id}" has no timer "${c.timer}"`); break;
        case "alive": if (!module.units[c.unit]) throw new Error(`${where}: boss module "${module.id}" has no unit "${c.unit}"`); break;
        case "counter": if (!module.counters[c.counter]) throw new Error(`${where}: boss module "${module.id}" has no counter "${c.counter}"`); break;
        case "bossTarget": if (!RULE_VICTIMS.includes(c.who)) throw new Error(`${where}: the boss's target "${String(c.who)}" is not one of ${RULE_VICTIMS.join(", ")}`); break;
        case "stage": if (!book.phases.some((p) => p.id === c.stage)) throw new Error(`${where}: no stage "${c.stage}"`); break;
        case "bossHp": case "bossPower": case "selfHp": case "bossTargetHp": case "fightTime": break;
        default: throw new Error(`${where}: unknown condition ${JSON.stringify(c)}`);
      }
    }
    const act = rule.do;
    if ("target" in act) for (const unit of act.target) if (!module.units[unit]) throw new Error(`${where}: boss module "${module.id}" has no unit "${unit}"`);
    if ("cast" in act && act.at.startsWith("slot:") && !book.slots.some((s) => s.id === act.at.slice(5))) throw new Error(`${where}: no slot "${act.at.slice(5)}"`);
    if ("cast" in act && (act.at.startsWith("unit:") || act.at.startsWith("loose:"))) {
      const kind = act.at.slice(act.at.indexOf(":") + 1);
      if (!module.units[kind]?.attackable) throw new Error(`${where}: boss module "${module.id}" has no attackable unit "${kind}"`);
    } else if ("cast" in act && !["self", "boss", "bossTarget", "mainTank", "nextTank"].includes(act.at) && !act.at.startsWith("slot:")) throw new Error(`${where}: no cast target "${act.at}"`);
    if ("hold" in act && !(Number.isInteger(act.hold) && act.hold >= 0)) throw new Error(`${where}: a spell to leave out is a spell id, not ${JSON.stringify(act.hold)}`);
    if ("move" in act && !["fixed", "boss", "spread", "each", "stay"].includes(act.move.mode)) throw new Error(`${where}: a move of mode "${act.move.mode}" is not a rule's`);
  }
}

/** Whether a rule's difficulty and size fit this run. */
export function ruleFits(world: World, rule: OwnRule): boolean {
  if (rule.difficulty && (rule.difficulty === "heroic") !== isHeroic(world)) return false;
  return rule.size === undefined || rule.size === sizeOf(world.difficulty);
}

const percent = (value: number, max: number): number => (max > 0 ? (value / max) * 100 : 0);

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
    case "alive": return inWorld(world).filter((u) => u.kind === c.unit && u.alive).length >= (c.atLeast ?? 1);
    case "selfAura": return hasAura(unit, module.spells[c.spell]!);
    case "selfHp": return percent(unit.hp, unit.maxHp) < c.below;
    case "bossTargetHp": {
      const victim = boss.target === null ? undefined : world.units[boss.target];
      return !!victim?.alive && victim.kind === "player" && percent(victim.hp, victim.maxHp) < c.below;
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
export function ruleHolds(world: World, rule: OwnRule, unit: Unit, boss: Unit): boolean {
  if (!ruleFits(world, rule)) return false;
  const module = bossOf(world.boss!);
  if (!rule.when.length) return true;
  return rule.match === "any" ? rule.when.some((c) => conditionHolds(world, c, unit, boss, module)) : rule.when.every((c) => conditionHolds(world, c, unit, boss, module));
}

/** The spells the playbook's hold rules keep this bot from now. */
export function heldByRules(world: World, unit: Unit): number[] {
  const out: number[] = [];
  let boss: Unit | undefined;
  for (const rule of world.playbook?.rules ?? []) {
    if (!("hold" in rule.do) || !rule.slots.includes(world.run?.slotOf[unit.id] ?? "")) continue;
    boss ??= inWorld(world).find((u) => u.kind === "boss" && u.alive);
    if (boss && ruleHolds(world, rule, unit, boss)) out.push(rule.do.hold);
  }
  return out;
}

/** The cast rule's target for this caster; at a unit of a kind, none of `done`. */
export function castTarget(world: World, at: string, caster: Unit, boss: Unit, done: readonly number[] = []): Unit | undefined {
  const run = world.run!;
  const alive = (u: Unit | undefined) => (u?.alive ? u : undefined);
  if (at === "self") return caster;
  if (at === "boss") return alive(boss);
  if (at === "bossTarget") return boss.target === null ? undefined : alive(world.units[boss.target]);
  if (at === "mainTank") return run.mainTank === null ? undefined : alive(world.units[run.mainTank]);
  if (at === "nextTank") {
    return inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "tank" && u.id !== boss.target && !u.ai.controlled)
      .sort((a, b) => threatValue(boss, b.id) - threatValue(boss, a.id) || a.id - b.id)[0];
  }
  if (at.startsWith("unit:") || at.startsWith("loose:")) {
    const kind = at.slice(at.indexOf(":") + 1), loose = at.startsWith("loose:");
    const tankVictim = (u: Unit) => u.target !== null && world.units[u.target]?.role === "tank";
    let best: Unit | undefined, bestD = Infinity;
    for (const u of inWorld(world)) {
      if (u.kind !== kind || !u.alive || done.includes(u.id) || (loose && tankVictim(u))) continue;
      const d = Math.hypot(u.pos.x - caster.pos.x, u.pos.y - caster.pos.y);
      if (d < bestD) { best = u; bestD = d; }
    }
    return best;
  }
  const slot = at.slice(5);
  return inWorld(world).find((u) => u.kind === "player" && u.alive && run.slotOf[u.id] === slot);
}

/**
 * The cast rules at this step. A rule arms for a caster when its conditions begin to hold and fires once while they hold: the caster asks
 * for the cast at its next decision, before its rotation; a refused ask is asked again while none is pending, until its cast launched (its
 * runner log); with `again` it arms anew after each cast while they hold. With `casters: "first"` only the first living caster in raid order who can cast it now (or after its global cooldown) does.
 * At a unit of a kind it fires once for each unit while the conditions hold: the nearest one it has not gone at yet.
 */
export function ownCastRules(world: World): void {
  const run = world.run;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!run || !boss?.alive || world.combatStart === null) return;
  const state = (run.ownRules ??= {}), picked = (run.ownRuleTargets ??= {});
  for (const rule of world.playbook?.rules ?? []) {
    const act = rule.do;
    if (!("cast" in act)) continue;
    const casters = inWorld(world).filter((u) => u.kind === "player" && u.alive && !u.ai.controlled && casterState(u) !== undefined
      && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[specKeyOf(u)]?.includes(act.cast));
    let firstDone = false;
    for (const caster of casters) {
      const key = `${rule.id}:${caster.id}`;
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
            if (e.e === "spell" && e.unit === caster.id && e.spell === act.cast && e.target === own.pending) { own.done.push(own.pending); delete own.pending; delete own.from; delete state[key]; break; }
          }
          if (own.from !== undefined) own.from = events.length;
        }
        if (act.casters === "first" && casters.some((o) => o !== caster && state[`${rule.id}:${o.id}`] !== undefined)) continue;
        const target = castTarget(world, act.at, caster, boss, own.done);
        if (!target) continue;
        const intent = { spell: act.cast, target: target.id };
        if (![null, "gcd"].includes(canCast(world, caster, intent, world.time))) continue;
        const cs = casterState(caster)!;
        if (!cs.requests.some((r) => r.kind === "cast" && r.intent.spell === act.cast)) {
          requestCast(caster, intent, Math.max(world.time, cs.readyAt), { first: true });
          own.pending = target.id; own.from ??= world.events.length;
        }
        state[key] ??= world.time;
        continue;
      }
      const asked = state[key];
      // Spent this activation: its cast launched at or after the first ask.
      if (asked === -1 || (asked !== undefined && casterState(caster)!.log.some((l) => l.spell === act.cast && l.launched >= asked))) {
        // `again`: armed at once for the next time the spell is ready (canCast refuses it on its cooldown).
        if (act.again) delete state[key]; else state[key] = -1;
        firstDone = true;
        continue;
      }
      if (act.casters === "first" && (firstDone || casters.some((o) => o !== caster && state[`${rule.id}:${o.id}`] !== undefined))) continue;
      const target = castTarget(world, act.at, caster, boss);
      if (!target) continue;
      const intent = { spell: act.cast, target: target.id };
      if (![null, "gcd"].includes(canCast(world, caster, intent, world.time))) continue;
      const cs = casterState(caster)!;
      if (!cs.requests.some((r) => r.kind === "cast" && r.intent.spell === act.cast)) requestCast(caster, intent, Math.max(world.time, cs.readyAt), { first: true });
      state[key] ??= world.time;
      if (act.casters === "first") firstDone = true;
    }
  }
}

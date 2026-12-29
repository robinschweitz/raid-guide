// The director: one per run, every 200 ms. It ports the module's playbook logic
// (server/mod-wotlk-training/src/MarrowgarTraining.cpp: ActivePhase, TriggerHolds, Assign, PlanFor) and
// adds the stage latch of docs/TRAINING-DESIGN.md §2.2 (a stage set off by a cast or an aura switches at
// once; any other switch must hold for two ticks after the old stage lasted a second). Bots read their
// order from world.run.orders; nobody else decides where a bot stands.

import { shelterSpot, standPlace } from "./shelter.ts";
import { clearRound, withinRange } from "./withinRange.ts";
import type { Order, RunState, Unit, Why, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { entranceOf, type Placement, type Playbook, type Phase } from "./playbook.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { aggroRange, hasAura } from "./combat.ts";
import { inReach, reach } from "./models.ts";
import { pace } from "./movement.ts";
import { leadClear } from "./leadClear.ts";
import { acrossOrder, crossOrder, manOrder, portalOrder } from "./portals.ts";
import { outwardSpot, wheelSpot } from "./wheel.ts";
import { offLimits, zonesFor } from "./phase.ts";
import { bossFor, bossUnit, emit, fightOver, inWorld, type System } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { hisShare } from "./sharing.ts";
import type { BossModule, Front } from "./boss.ts";
import { holds, trackEnded } from "./conditions.ts";
import { finale } from "./scene.ts";
import { timeUntil, type Timer } from "./timers.ts";
import { ruleHolds } from "./ownRules.ts";
import { clearPlace, inFront, inside } from "./fronts.ts";
import { GATHER_LEASH, gatherPlace, gatherSpot } from "./gather.ts";
import { kitedBy, kiteSpot, leadSpot } from "./kite.ts";
import { apartSpot } from "./apart.ts";
import { collectSpot } from "./collect.ts";
import { defOf, hasHabit, mechanicHolds, valueOf } from "./builtin.ts";
import { lureSpot } from "./lure.ts";
import { biteSpot, biteTarget, meetSpot, trailSpot } from "./blood.ts";
import { nearHunted, outrunSpot, passSpot, shareSpot } from "./oozes.ts";

const TICK = 200;
/** How far the tanks who run in go past the edge of his aggro range (they are in it when the timer is up), and how far apart they run (yd) [I]. */
const RUN_PAST = 4, SIDE_BY_SIDE = 3;
/** What a place kept after the run-in is stored under (RunState.stayAt). */
const PULLED = "pulled";
/** The engine's triggers that switch at once (the countdown, the pull); a boss's say so in their definition. */
const ENGINE_EDGE = new Set(["countdown", "pull"]);

/** Whether a phase's trigger switches at once rather than after the latch. */
const isEdge = (module: BossModule, when: string): boolean => ENGINE_EDGE.has(when) || module.triggers.some((t) => t.id === when && t.edge === true);

export const boss = (world: World): Unit | undefined => bossUnit(world);

export function newRunState(world: World, start: RunState["start"]): RunState {
  const n = world.units.length;
  return {
    start, counting: true, countdownEnd: 0, announced: 0,
    stage: null, stageSince: 0, candidate: null, candidateTicks: 0, nextTick: 0,
    auraOn: {}, auraEnded: {},
    slotOf: Array(n).fill(null), members: {}, orders: Array(n).fill(null),
    stayAt: Array(n).fill(null), holdAt: Array(n).fill(null), holdBegan: Array(n).fill(null), holdEnded: Array(n).fill(null),
    reacted: Array(n).fill(null), puller: null, mainTank: null, traps: [], trapped: Array(n).fill(null), waited: 0,
  };
}

/** Seconds since the pull (the module's session tick). */
const fightSeconds = (world: World): number => (world.combatStart === null ? 0 : Math.floor((world.time - world.combatStart) / 1000));

/**
 * Assign (MarrowgarTraining.cpp): the slots in the playbook's order; each bot takes the first slot that
 * wants it; "n-th" counts the bots that fit the rule in a stable order (here: unit order).
 */
export function assign(world: World, book: Playbook, run: RunState): void {
  const bots = inWorld(world).filter((u) => u.kind === "player");
  for (const [bot, slot] of assignedSlots(bots, book)) {
    run.slotOf[bot.id] = slot;
    (run.members[slot] ??= []).push(bot.id);
  }
}

/** Also used before a world exists, to offer the characters of the current playbook. */
export function assignedSlots<T extends Pick<Unit, "name" | "cls" | "role">>(bots: readonly T[], book: Playbook): Map<T, string> {
  const slots = new Map<T, string>();
  for (const rule of book.slots) {
    let nth = 0;
    for (const bot of bots) {
      if (rule.who.role && bot.role !== rule.who.role) continue;
      if (rule.who.class && bot.cls !== rule.who.class) continue;
      if (rule.who.name && bot.name !== rule.who.name) continue;
      nth++;
      if (rule.who.index && nth !== rule.who.index) continue;
      if (!slots.has(bot)) slots.set(bot, rule.id);
    }
  }
  return slots;
}

/**
 * TriggerHolds (MarrowgarTraining.cpp): the engine's triggers here (normal, countdown, pull); every
 * other `when` is a trigger of the boss module, a data condition (src/engine/conditions.ts).
 */
function triggerHolds(world: World, run: RunState, phase: Phase, b: Unit, module: BossModule): boolean {
  const engaged = world.combatStart !== null;
  switch (phase.when) {
    case "normal": return true;
    // A pull start: the raid waits at the gate until he is pulled (at 0 by a bot, or whenever a human
    // puller is ready).
    case "countdown": return run.start === "pull" && !engaged;
    case "pull": return engaged && fightSeconds(world) <= (phase.lead ?? 5);
  }
  const trigger = module.triggers.find((t) => t.id === phase.when);
  if (!trigger) return false;
  // A start set in this trigger's moment holds it through its countdown.
  if (run.counting && module.starts.find((s) => s.id === run.start)?.holds === trigger.id) return true;
  return holds(trigger.when, { world, run, boss: b, module, lead: phase.lead ?? trigger.lead ?? 5 });
}

/** ActivePhase: the first phase whose difficulty fits and whose trigger holds. */
function firstHolding(world: World, run: RunState, book: Playbook, b: Unit, module: BossModule): Phase | undefined {
  const heroic = isHeroic(world);
  return book.phases.find((phase) => (!phase.difficulty || (phase.difficulty === "heroic") === heroic) && triggerHolds(world, run, phase, b, module));
}

/** The boss's frame (Facing): from him to his target, else his own facing. */
export function bossFrame(world: World, b: Unit): number {
  const target = b.target === null ? undefined : world.units[b.target];
  if (target && dist(target.pos, b.pos) > 0.5) return angleTo(b.pos, target.pos);
  return b.facing;
}

/** Follows same / same-phase to a placement of its own (the slot it belongs to, for a spread). */
export function resolvePlacement(book: Playbook, stage: string, slot: string): { place: Placement; slot: string } | null {
  let phaseId = stage, slotId = slot;
  for (let depth = 0; depth < 8; depth++) {
    const phase = book.phases.find((p) => p.id === phaseId);
    const place = phase?.places[slotId];
    if (!place) return null;
    if (place.mode === "same" && place.as) slotId = place.as;
    else if (place.mode === "same-phase" && place.phase) phaseId = place.phase;
    else return { place, slot: slotId };
  }
  return null;
}

/**
 * A placement's spot for one bot (PlanFor's modes): `spreadSlot` the slot whose members spread (a "same" placement's), `slot` the bot's own,
 * `stayKey` what a stay is kept for (the stage, or an own rule). `steady`: a spread around a fixed point keeps its own frame (east, then the
 * placement's angle) instead of turning with the boss's (an own rule's, 22 Dec 2026: in Bone Storm he turns to each new target, and a
 * circle turning with him kept the spreaders running around it).
 */
export function placeSpot(world: World, run: RunState, book: Playbook, b: Unit, unit: Unit, place: Placement, spreadSlot: string, slot: string, stayKey: string, steady = false): { spot: Vec; leash: number; mode: string; why: Why } {
  const module = bossOf(world.boss!);
  const middle: Vec = { x: book.middle[0], y: book.middle[1] };
  const facing = steady && place.mode === "spread" && place.center !== "boss" ? ((place.angle ?? 0) * Math.PI) / 180 : bossFrame(world, b);
  let spot: Vec, leash: number, mode: string = place.mode, why: Why;
  if (place.mode === "fixed" && place.at) {
    spot = { x: place.at[0], y: place.at[1] }; leash = 3;
    why = { kind: "fixed", x: place.at[0], y: place.at[1] };
  } else if (place.mode === "boss") {
    const distance = place.distance ?? 0, angle = ((place.angle ?? 0) * Math.PI) / 180;
    spot = offset(b.pos, facing + angle, distance); leash = distance < 8 ? 2 : 3;
    why = { kind: "boss", distance, angle: place.angle ?? 0 };
  } else if (place.mode === "spread") {
    const centre = place.center === "boss"
      ? offset(b.pos, facing + ((place.angle ?? 0) * Math.PI) / 180, place.distance ?? 0)
      : { x: place.at?.[0] ?? middle.x, y: place.at?.[1] ?? middle.y };
    const spreaders = run.members[spreadSlot] ?? run.members[slot] ?? [unit.id];
    const index = Math.max(0, spreaders.indexOf(unit.id));
    spot = offset(centre, facing + (index * 2 * Math.PI) / Math.max(1, spreaders.length), place.radius ?? 0); leash = 2;
    why = { kind: "spread", radius: place.radius ?? 0, place: index + 1, of: spreaders.length };
  } else if (place.mode === "each") {
    // Every member on its own spot (the owner placed them one by one), by its place among its slot's members.
    const members = run.members[slot] ?? [unit.id];
    const own = place.spots?.[Math.max(0, members.indexOf(unit.id))] ?? place.spots?.[place.spots.length - 1];
    spot = own ? { x: own[0], y: own[1] } : middle; leash = 2;
    why = { kind: "fixed", x: spot.x, y: spot.y };
  } else if (place.mode === "pull" && place.distance !== undefined) {
    // The tanks wait with the raid and run in together: over the edge of his aggro range as the timer ends (scenario.ts starter pulls then).
    const range = aggroRange(b, unit), way = angleTo(b.pos, entranceOf(book, module.room));
    const begins = run.countdownEnd - ((place.distance + 0.5) / (unit.runSpeed * pace(unit))) * 1000;
    const engaged = world.combatStart !== null, runs = engaged || world.time >= begins;
    // The orders are renewed at the moment the run begins, not at the next tick.
    if (!runs) run.nextTick = Math.min(run.nextTick, begins);
    const others = world.units.filter((u) => u.kind === "player" && u.role === "tank" && u.id !== run.mainTank).map((u) => u.id);
    const nth = others.indexOf(unit.id), side = nth < 0 ? 0 : (nth % 2 ? -1 : 1) * SIDE_BY_SIDE * (1 + (nth >> 1));
    spot = offset(offset(b.pos, way, runs ? range - RUN_PAST : range + place.distance), way + Math.PI / 2, side); leash = 1;
    // Once he is pulled, a stage that keeps this place has them stand where they are: he comes to them.
    if (engaged) {
      if (run.stayAt[unit.id]?.stage !== PULLED) run.stayAt[unit.id] = { stage: PULLED, pos: { ...unit.pos } };
      spot = run.stayAt[unit.id]!.pos;
    }
    why = runs ? { kind: "pull", runs: true } : { kind: "pull" };
  } else if (place.mode === "pull") {
    // Just outside his aggro range on the line from his spot to the entrance (the module's "pull" mode).
    spot = offset(middle, angleTo(middle, entranceOf(book, module.room)), aggroRange(b, unit) + 0.5); leash = 1;
    why = { kind: "pull" };
  } else {
    // stay: where it stood as the stage began.
    const at = run.stayAt[unit.id];
    if (!at || at.stage !== stayKey) run.stayAt[unit.id] = { stage: stayKey, pos: { ...unit.pos } };
    spot = run.stayAt[unit.id]!.pos; leash = 4; mode = "stay";
    why = { kind: "stay" };
  }
  return { spot, leash, mode, why };
}

/**
 * A spot by burning ground (within a yard of where it hurts): the leash widens so that stepping out of it is not undone (the module's
 * hazards). A melee bot whose place round the boss burns and who has stepped out of reach of him takes the nearest clear place round him,
 * at most a quarter turn off, which is within the wide leash, so it stays there once it is in reach (22 Dec 2026: Lady Deathwhisper's melee
 * stood up to 10 yd from her beside a Death and Decay) [I].
 */
function besideBurning(world: World, module: BossModule, b: Unit, unit: Unit, place: Placement, spot: Vec, leash: number, why: Why): { spot: Vec; leash: number } {
  const zones = zonesFor(world, module, unit);
  const burns = (p: Vec) => zones.find((zone) => dist(zone.pos, p) < zone.radius + 1);
  const zone = burns(spot);
  if (!zone) return { spot, leash };
  why.zone = zone.spell;
  if (module.tankSlides && b.target === unit.id) {
    const way = angleTo(b.pos, spot), reach = b.combatReach + unit.combatReach;
    const line = Array.from({ length: Math.max(0, Math.floor(reach) - 5) }, (_, i) => offset(b.pos, way, 6 + i)).filter((p) => !burns(p));
    line.sort((p, q) => dist(p, spot) - dist(q, spot));
    if (line[0]) return { spot: line[0], leash: 1 };
  }
  if (module.apart !== undefined && hasHabit(world, "apart")) {
    const clear = apartSpot(world, module.apart, b, unit, place, spot, burns);
    if (clear) return { spot: clear, leash };
  }
  if (place.mode === "boss" && unit.role === "melee" && !inReach(unit, b)) {
    const at = angleTo(b.pos, spot), distance = dist(b.pos, spot);
    for (let i = 1; i <= 6; i++) {
      const sides = [1, -1].map((side) => offset(b.pos, at + (side * i * Math.PI) / 12, distance)).filter((p) => !burns(p));
      sides.sort((p, q) => dist(p, unit.pos) - dist(q, unit.pos));
      if (sides[0]) return { spot: sides[0], leash };
    }
  }
  return { spot, leash: Math.max(leash, 10) };
}

/** PlanFor (MarrowgarTraining.cpp): one bot's order in the current stage. */
export function planFor(world: World, run: RunState, book: Playbook, b: Unit, unit: Unit): Order | null {
  const stage = run.stage;
  const slot = run.slotOf[unit.id];
  if (!stage || !slot) return null;
  const own = book.phases.find((p) => p.id === stage)?.places[slot];
  const resolved = resolvePlacement(book, stage, slot);
  if (!resolved) return null;
  const { place } = resolved;
  const module = bossOf(world.boss!);
  const middle: Vec = { x: book.middle[0], y: book.middle[1] };
  let spot: Vec, leash: number, mode: string = place.mode, why: Why;

  // The tank's single walk back to his spot (holdBoss): beyond holdOff yards, once, at most 8 s, none
  // again for 15 s; he chases to the sum of the hitboxes, so the tank stands that far past the middle.
  const bossOff = dist(b.pos, middle);
  const blocked = module.holdBlocked !== undefined && holds(module.holdBlocked, { world, run, boss: b, module, lead: 5 });
  const canHold = !!place.holdBoss && b.target === unit.id && !blocked;
  let held = run.holdAt[unit.id] ?? null;
  const began = run.holdBegan[unit.id] ?? null;
  const tooLong = began !== null && fightSeconds(world) > began + 8;
  if (held && (!canHold || tooLong || (dist(unit.pos, held) < 2 && b.move.kind === "none"))) {
    run.holdAt[unit.id] = held = null;
    run.holdEnded[unit.id] = fightSeconds(world);
  }
  const ended = run.holdEnded[unit.id] ?? null;
  if (!held && canHold && bossOff > (place.holdOff ?? 10) && (ended === null || fightSeconds(world) > ended + 15)) {
    const away = angleTo(b.pos, middle);
    held = run.holdAt[unit.id] = offset(middle, away, b.combatReach + unit.combatReach);
    run.holdBegan[unit.id] = fightSeconds(world);
  }

  const lead = module.leadsClear && canHold && hasHabit(world, "lead-clear") ? leadClear(b, unit, middle, zonesFor(world, module, unit), module.room.ground, module.room.probe) : null;
  if (lead) return { slot, stage, mode: "hold", spot: lead, leash: 1, why: { kind: "hold", off: bossOff } };
  if (held) {
    spot = held; leash = 1.5; mode = "hold";
    why = { kind: "hold", off: bossOff };
  } else ({ spot, leash, mode, why } = placeSpot(world, run, book, b, unit, place, resolved.slot, slot, stage));
  if (module.placed && (place.mode === "fixed" || place.mode === "each")) spot = module.placed(world, spot);
  if (place.tolerance && place.tolerance > 0 && mode !== "hold") leash = place.tolerance;
  // Burning ground by the spot (within a yard of where it hurts): the leash widens so stepping out of
  // it is not undone (the module's hazards).
  ({ spot, leash } = besideBurning(world, module, b, unit, place, spot, leash, why));
  const order: Order = { slot, stage, mode, spot, leash, why };
  if (own?.react) { order.react = own.react; order.reactDistance = own.reactDistance ?? 12; }
  return order;
}

/** The director system: the stage (latched), then every bot's order. */
export const director: System = (world) => {
  const run = world.run, book = world.playbook, b = boss(world);
  if (!run || !book || !b || !world.boss) return;
  const module = bossOf(world.boss);
  // Every step, as the storm tracking was: the auras `ended` conditions read.
  trackEnded(world, run, b, module);
  if (world.time < run.nextTick) return;
  run.nextTick = world.time + TICK;

  // Once the fight is over (he died, or every player did) no stage holds and no bot has an order: the
  // stage ends once, in the log too. His timers run on after his death (Bone Storm's among them), which
  // would otherwise still switch stages.
  if (fightOver(world) && !(run.scene && finale(world, module))) {
    if (run.stage !== null) {
      run.stage = null;
      run.stageSince = world.time;
      run.candidate = null;
      emit(world, { e: "stage", stage: null });
    }
    for (const id of Object.keys(run.orders)) run.orders[Number(id)] = null;
    return;
  }

  const holding = firstHolding(world, run, book, b, module)?.id ?? null;
  if (holding !== run.stage) {
    if (holding === run.candidate) run.candidateTicks++;
    else { run.candidate = holding; run.candidateTicks = 1; }
    const settled = run.stage === null || world.time - run.stageSince >= 1000;
    if (holding !== null && (run.stage === null || isEdge(module, book.phases.find((p) => p.id === holding)!.when) || (settled && run.candidateTicks >= 2))) {
      run.stage = holding;
      run.stageSince = world.time;
      run.candidate = null;
      emit(world, { e: "stage", stage: holding });
    }
  } else run.candidate = null;

  for (const unit of inWorld(world)) {
    if (unit.kind !== "player") continue;
    const order = unit.alive ? planFor(world, run, book, bossFor(world, unit) ?? b, unit) : null;
    const elsewhere = order && module.elsewhere?.(world, unit);
    if (order && elsewhere) {
      run.orders[unit.id] = { slot: order.slot, stage: order.stage, mode: "mechanic", ...elsewhere, why: { kind: "fixed", x: elsewhere.spot.x, y: elsewhere.spot.y } };
      continue;
    }
    // Beyond a portal nothing of this side moves him.
    if (order && module.portals?.travels(unit)) { run.orders[unit.id] = mechanics(world, run, book, unit, order); continue; }
    const placed = order && outOfFronts(world, book, unit, inHealingReach(world, book, unit, inWorkingRange(world, unit, mechanics(world, run, book, unit, order))));
    const via = placed && module.route?.(world, unit, placed.spot);
    run.orders[unit.id] = placed && module.portals?.side ? acrossOrder(world, run, module.portals, unit, placed) : placed && via ? { ...placed, spot: via, leash: Math.min(placed.leash, 1) } : placed;
  }
};

/**
 * The mechanic rules over a stage's order (docs/TRAINING-DESIGN.md §2.4: a rule wins over the stage).
 * Each playbook rule kind is one of the boss module's engine rules:
 * - `reach` (Marrowgar's far-spike): the nearest living unit of the rule's kind the bot cannot hit from
 *   its stage spot; it stands 3 yd inside its reach on the side towards that spot, so the walk there and
 *   back is short. The stage's order comes back by itself once that unit is dead.
 */
export function mechanics(world: World, run: RunState, book: Playbook, unit: Unit, order: Order): Order {
  const slot = run.slotOf[unit.id];
  const heroic = isHeroic(world);
  const module = bossOf(world.boss!);
  // A portal opening, and the flight on its other side, go before every other move (portals.ts).
  if (slot && module.portals) for (const rule of book.mechanics ?? []) {
    const def = defOf(module, rule);
    if ((def?.rule !== "portal" && def?.rule !== "cross" && def?.rule !== "man") || !rule.slots.includes(slot) || (rule.difficulty && (rule.difficulty === "heroic") !== heroic) || !mechanicHolds(world, rule, unit, bossFor(world, unit))) continue;
    const through = def.rule === "man" ? manOrder(world, run, module.portals, rule, unit, order) : def.rule === "portal" ? portalOrder(world, run, module.portals, rule, unit, order, valueOf(rule, def, "early") * 1000)
      : crossOrder(world, run, module.portals, rule, def.way, def.after ?? [], (book.mechanics ?? []).some((r) => {
        const other = module.mechanics[r.kind];
        return other?.rule === "cross" && other.way === "out" && r.slots.includes(slot);
      }), unit, order, zonesFor(world, module, unit));
    if (through) return through;
  }
  // The owner's own moving rules first (ownRules.ts), first to last: the first that holds for this bot places it.
  const b = bossFor(world, unit);
  if (slot && b) for (const rule of book.rules ?? []) {
    if (!("move" in rule.do) || !rule.slots.includes(slot) || !ruleHolds(world, rule, unit, b)) continue;
    const place = rule.do.move;
    const placed = placeSpot(world, run, book, b, unit, place, slot, slot, `rule:${rule.id}`, true);
    const { spot, leash } = besideBurning(world, module, b, unit, place, placed.spot, place.tolerance && place.tolerance > 0 ? place.tolerance : placed.leash, placed.why);
    // The rule names a place, not a new reaction: the stage's (run from a Vengeful Shade) goes on, unless the rule's place has its own
    // (22 Dec 2026: Lady Deathwhisper's off tank, placed by a rule, stood still in front of every Shade).
    const react = place.react !== undefined ? { react: place.react, reactDistance: place.reactDistance ?? 12 }
      : order.react !== undefined ? { react: order.react, reactDistance: order.reactDistance ?? 12 } : {};
    return { slot, stage: order.stage, mode: placed.mode, spot, leash, rule: rule.id, why: placed.why, ...react };
  }
  for (const rule of book.mechanics ?? []) {
    if (!slot || !rule.slots.includes(slot) || (rule.difficulty && (rule.difficulty === "heroic") !== heroic)) continue;
    const def = defOf(module, rule);
    if (!def) throw new Error(`boss module "${module.id}" has no mechanic rule "${rule.kind}"`);
    if (!mechanicHolds(world, rule, unit, b)) continue;
    // Heroism is cast by the raid buff system (heroism.ts); it moves nobody.
    if (def.rule === "heroism" || def.rule === "portal" || def.rule === "cross" || def.rule === "man") continue;
    if (def.rule === "wheel") {
      const wheel = module.wheel?.(world, unit);
      if (!wheel) continue;
      const turns = wheel.from - world.time <= def.lead * 1000 ? wheel : null, middle = { x: book.middle[0], y: book.middle[1] }, holds = b?.target === unit.id;
      if (!turns && !holds) continue;
      const base = holds ? offset(middle, dist(unit.pos, middle) < 1 ? unit.facing : angleTo(middle, unit.pos), def.distance) : order.spot;
      const spot = wheelSpot(unit, turns, middle, base, world.time, holds ? def.flank : undefined);
      if (!holds && spot === base) continue;
      return { ...order, mode: "mechanic", rule: rule.id, spot, leash: turns ? 1 : 3, why: { kind: "rule", rule: rule.id, unit: "boss" } };
    }
    if (def.rule === "outward") {
      if (!def.auras.some((name) => hasAura(unit, module.spells[name]!))) continue;
      const open = (p: Vec): boolean => (module.footing ? module.footing(world, p) : !module.room.ground || module.room.ground(p.x, p.y, module.room.probe) !== undefined);
      const middle = { x: book.middle[0], y: book.middle[1] };
      const out = outwardSpot(order.spot, middle, def.distance, ((def.aside ?? 0) * Math.PI) / 180, offLimits(world, module, unit), (p) => open(p) && !module.portals?.places?.some((g) => dist(g, p) < 15));
      const spot = wheelSpot(unit, module.wheel?.(world, unit) ?? null, middle, out, world.time);
      return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 1, urgent: true, why: { kind: "rule", rule: rule.id, unit: "boss" } };
    }
    // Nobody walks to what stands there before the pull (Valithria's Risen Archmages).
    if (def.rule === "reach" && world.combatStart === null) continue;
    if (def.rule === "trap") {
      // The trap: the rule's lead before the boss's timer fires, once a cycle, while the trap is ready:
      // to the boss, a yard beyond his hitbox on the bot's side.
      const b = bossFor(world, unit);
      const id = module.timers[def.timer];
      if (id === undefined) throw new Error(`boss module "${module.id}" has no timer "${def.timer}"`);
      const left = b ? timeUntil((b.ai.timers ?? []) as Timer[], world.time, id) : null;
      if (!b || left === null || left > (rule.lead ?? 5) * 1000) continue;
      const cycle = world.time + left;
      if (run.trapped[unit.id] === cycle || world.time < ((unit.ai.trapReady as number | undefined) ?? 0)) continue;
      const spot = offset(b.pos, angleTo(b.pos, order.spot), b.combatReach + 1);
      return { ...order, mode: "mechanic", rule: rule.id, cycle, spot, leash: 1, why: { kind: "rule", rule: rule.id, unit: "boss" } };
    }
    if (def.rule === "gather") {
      const aura = module.spells[def.aura];
      if (aura === undefined) throw new Error(`boss module "${module.id}" has no spell "${def.aura}"`);
      const at = gatherPlace(world, run, rule, aura, unit);
      if (!at || !b) continue;
      const why: Why = { kind: "rule", rule: rule.id, unit: "boss" };
      const together = gatherSpot(at, zonesFor(world, module, unit), b.pos);
      const { spot, leash } = besideBurning(world, module, b, unit, { mode: "fixed" }, together, GATHER_LEASH, why);
      return { ...order, mode: "mechanic", rule: rule.id, spot, leash, why };
    }
    if (def.rule === "kite" || def.rule === "lead") {
      const named = (name: string): number => {
        const spell = module.spells[name];
        if (spell === undefined) throw new Error(`boss module "${module.id}" has no spell "${name}"`);
        return spell;
      };
      const zones = zonesFor(world, module, unit), soon = module.burnsNext?.(world) ?? [], ending = def.ending === undefined ? undefined : named(def.ending);
      const [mx, my] = book.middle, middle = { x: mx, y: my };
      if (def.rule === "kite") {
        const kited = kitedBy(world, unit, def.units, ending);
        // One of its slots' tanks draws it: whom it is after, else the nearest of them.
        const tanks = inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "tank" && rule.slots.includes(run.slotOf[u.id] ?? ""));
        const kiter = kited && (tanks.find((u) => u.id === kited.target) ?? tanks.sort((x, y) => dist(x.pos, kited.pos) - dist(y.pos, kited.pos) || x.id - y.id)[0]);
        if (!kited || kiter !== unit) { delete unit.ai.kite; continue; }
        return { ...order, mode: "mechanic", rule: rule.id, spot: kiteSpot(unit, kited, middle, zones, soon, valueOf(rule, def, "near"), valueOf(rule, def, "far")), leash: 0.5, kites: true, why: { kind: "rule", rule: rule.id, unit: kited.kind } };
      }
      const led = leadSpot(world, unit, named(def.aura), def.hunters, def.to, ending, middle, zones, soon, def.near);
      if (!led) continue;
      return { ...order, mode: "mechanic", rule: rule.id, spot: led.spot, leash: 1, why: { kind: "rule", rule: rule.id, unit: led.at?.kind ?? "boss" } };
    }
    if (def.rule === "share" || def.rule === "outrun" || def.rule === "pass") {
      const named = (name: string): number => {
        const spell = module.spells[name];
        if (spell === undefined) throw new Error(`boss module "${module.id}" has no spell "${name}"`);
        return spell;
      };
      const zones = zonesFor(world, module, unit);
      const go = (spot: Vec, leash: number, at: string): Order => ({ ...order, mode: "mechanic", rule: rule.id, spot, leash, why: { kind: "rule", rule: rule.id, unit: at } });
      if (def.rule === "share") {
        const shared = shareSpot(world, unit, named(def.aura), def.hunters, zones, module.room.ground, module.room.floor, rule.helpers, valueOf(rule, def, "early"));
        if (shared) return go(shared.spot, 2, shared.at);
      } else if (def.rule === "outrun") {
        const run = outrunSpot(world, unit, def.hunters, zones, module.room.ground, module.room.floor, valueOf(rule, def, "rest"));
        if (run) return { ...go(run.spot, 0.5, run.from.kind), urgent: true };
      } else if (b) {
        const age = module.counters[def.age];
        if (!age) throw new Error(`boss module "${module.id}" has no counter "${def.age}"`);
        const had = named(def.had), busy = def.busy.map(named);
        const passed = passSpot(world, unit, order.spot, named(def.aura), (rule.lead ?? 10) - age(world, b), (u) => !hasAura(u, had) && !busy.some((spell) => hasAura(u, spell)), zones);
        if (passed) return { ...go(passed.spot, 0.5, passed.to.kind), urgent: true };
      }
      continue;
    }
    if (def.rule === "lure") {
      const aura = module.spells[def.stacks];
      if (aura === undefined) throw new Error(`boss module "${module.id}" has no spell "${def.stacks}"`);
      const run = lureSpot(world, unit, def, aura, zonesFor(world, module, unit), module.room.ground, module.room.floor);
      if (run) return { ...order, mode: "mechanic", rule: rule.id, spot: run.spot, leash: 0.5, why: { kind: "rule", rule: rule.id, unit: run.from.kind }, urgent: true };
      continue;
    }
    if (def.rule === "bite" || def.rule === "meet" || def.rule === "trail") {
      const named = (name: string): number => {
        const spell = module.spells[name];
        if (spell === undefined) throw new Error(`boss module "${module.id}" has no spell "${name}"`);
        return spell;
      };
      const why: Why = { kind: "rule", rule: rule.id, unit: "boss" };
      if (def.rule === "bite") {
        if (!module.bites) throw new Error(`boss module "${module.id}" has a rule "bite" and no bites`);
        const next = biteTarget(world, run, unit, rule.slots, module.bites, def.busy.map(named), valueOf(rule, def, "looks") * 1000);
        if (!next) continue;
        const { spot, hurry } = biteSpot(world, unit, next, module.bites.inRange(unit, next), zonesFor(world, module, unit), module.room.ground, module.room.floor);
        return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 0.5, bite: next.id, urgent: true, ...(hurry ? { kites: true as const } : {}), why };
      }
      const zones = zonesFor(world, module, unit);
      if (def.rule === "meet") {
        const spot = meetSpot(world, unit, named(def.aura), zones, module.room.ground, module.room.floor);
        if (spot) return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 1, urgent: true, why };
        continue;
      }
      const spot = trailSpot(world, unit, named(def.aura), def.radius, { x: book.middle[0], y: book.middle[1] }, zones, module.room.ground, module.room.floor);
      if (spot) return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 0.5, urgent: true, kites: true, why };
      continue;
    }
    if (def.rule === "stand" || def.rule === "shelter") {
      const aura = module.spells[def.aura];
      if (aura === undefined) throw new Error(`boss module "${module.id}" has no spell "${def.aura}"`);
      const hides = def.rule === "shelter" ? module.shelter?.(world, unit, rule.stacks ?? 2) : undefined;
      const spot = def.rule === "stand" ? standPlace(world, unit, rule, aura, module.covers?.(world) ?? [], def.nearest, def.nearest ? module.zones(world) : []) : hides ? shelterSpot(unit, hides, module.room.ground, module.room.floor) : null;
      if (spot) return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 0.5, urgent: true, why: { kind: "rule", rule: rule.id, unit: "boss" } };
      continue;
    }
    if (def.rule === "collect") {
      const at = collectSpot(world, unit, order.spot, def, rule.stacks ?? 6, def.burden === undefined ? undefined : module.spells[def.burden]);
      if (!at) continue;
      return { ...order, mode: "mechanic", rule: rule.id, spot: at.spot, leash: 1.5, why: { kind: "rule", rule: rule.id, unit: at.at } };
    }
    if (def.rule !== "reach") continue;
    const far = inWorld(world)
      .filter((u) => def.units.includes(u.kind) && u.alive && !module.harmless?.(unit, u, world) && hisShare(world, module, unit, u) && !inReach(unit, u, order.spot)
        && !(def.loose && u.target !== null && world.units[u.target]?.role === "tank"))
      .sort((x, y) => (def.inOrder ? def.units.indexOf(x.kind) - def.units.indexOf(y.kind) : 0) || dist(x.pos, unit.pos) - dist(y.pos, unit.pos) || x.id - y.id)[0];
    if (!far) {
      const next = (module.arriving?.(world) ?? []).find((u) => def.units.includes(u.kind) && !u.shun);
      const least = next ? Math.max(1, unit.role === "melee" || unit.role === "tank" ? next.combatReach + unit.combatReach : 27) : 0;
      if (!next || dist(order.spot, next.pos) <= least) continue;
      return { ...order, mode: "mechanic", rule: rule.id, spot: offset(next.pos, angleTo(next.pos, order.spot), least), leash: 1.5, why: { kind: "rule", rule: rule.id, unit: next.kind } };
    }
    const direct = offset(far.pos, angleTo(far.pos, order.spot), Math.max(1, reach(unit, far) - valueOf(rule, def, "inside")));
    const spot = module.staysInRange ? clearRound(far.pos, direct, zonesFor(world, module, unit)) : direct;
    return { ...order, mode: "mechanic", rule: rule.id, spot, leash: 1.5, reach: far.id, why: { kind: "rule", rule: rule.id, unit: far.kind } };
  }
  return order;
}

/**
 * Where the ground is taken away bit by bit (BossModule.staysInRange), healers and ranged keep a clear place they can work from; before the pull
 * one outside the boss's aggro range.
 */
function inWorkingRange(world: World, unit: Unit, order: Order): Order {
  const module = bossOf(world.boss!), b = module.staysInRange && hasHabit(world, "working-range") ? bossFor(world, unit) : undefined;
  if (!b?.alive) return order;
  const zones = offLimits(world, module, unit);
  const kept = world.combatStart === null ? [...zones, { id: b.id, pos: b.pos, facing: b.facing, radius: aggroRange(b, unit), spell: 0 }] : zones;
  return withinRange(world, b, unit, order, kept, module.room.ground, module.room.floor);
}

/** A healer's order under a rule that runs from a hunter (boss.ts "outrun"): never so far off that whom it follows is out of his reach. */
function inHealingReach(world: World, book: Playbook, unit: Unit, order: Order): Order {
  if (unit.role !== "healer") return order;
  const module = bossOf(world.boss!), heroic = isHeroic(world);
  for (const rule of book.mechanics ?? []) {
    const def = defOf(module, rule);
    if (def?.rule !== "outrun" || !rule.slots.includes(order.slot) || (rule.difficulty && (rule.difficulty === "heroic") !== heroic)) continue;
    order = nearHunted(world, unit, def.hunters, order, zonesFor(world, module, unit), module.room.ground, module.room.floor);
  }
  return order;
}

/**
 * An order whose spot lies in a front everyone keeps out of (Rotface's Slime Spray), turned about the front's origin to just beyond the edge
 * nearer to the bot, the other edge if that one burns; a bot in the front whose spot is clear walks all the way to its spot.
 */
function besideFront(world: World, unit: Unit, order: Order, front: Front): Order {
  const zones = zonesFor(world, bossOf(world.boss!), unit), away = Math.max(2, dist(front.pos, order.spot));
  if (!inFront(unit, order.spot, [front], 0.5)) return inFront(unit, unit.pos, [front], 0.5) ? { ...order, leash: Math.min(order.leash, 0.5) } : order;
  const turn = front.half + Math.PI / 36 + Math.min(0.6, 1 / away) + 0.02;
  const sides = [-1, 1].map((side) => offset(front.pos, front.facing + side * turn, away)).sort((p, q) => dist(p, unit.pos) - dist(q, unit.pos));
  const spot = sides.find((p) => !zones.some((z) => dist(z.pos, p) <= inside(z))) ?? sides[0]!;
  return { ...order, spot, leash: Math.min(order.leash, 0.5) };
}

/**
 * A melee damage dealer's order with the playbook's "set behind": when its place lies in an enemy's front, or it is sent to a unit among
 * them, the nearest clear place at its target instead (fronts.ts clearPlace), at once and not after it has arrived (23 Dec 2026: Lady
 * Deathwhisper's fanatics cleaved the whole melee as it changed targets, and where a rule's or a stage's own place lay before them it was
 * drawn back each time it had stepped out). The target: the reach rule's unit, else the boss if the place is at him, else the nearest enemy
 * with a front.
 */
export function outOfFronts(world: World, book: Playbook, unit: Unit, order: Order): Order {
  const everyones = (bossOf(world.boss!).fronts?.(world) ?? []).filter((f) => f.everyone);
  if (everyones.length && hasHabit(world, "out-of-fronts") && !(unit.role === "melee" && (book.allow ?? []).includes("set behind"))) {
    // A tank on his way to a unit goes through its cone: he has to have it (25 Dec 2026: each step into a Raging Spirit's sent the main tank back).
    const fronts = everyones.filter((f) => f.id !== order.reach);
    // The one his place lies in, else the one he stands in.
    const one = fronts.find((f) => inFront(unit, order.spot, [f], 0.5)) ?? fronts.find((f) => inFront(unit, unit.pos, [f], 0.5));
    return one ? besideFront(world, unit, order, one) : order;
  }
  if (unit.role !== "melee" || !(book.allow ?? []).includes("set behind")) return order;
  const module = bossOf(world.boss!), fronts = module.fronts?.(world) ?? [];
  if (!fronts.length || (order.reach === undefined && !inFront(unit, order.spot, fronts, 0.5))) return order;
  const b = bossFor(world, unit);
  const nearest = [...fronts].sort((x, y) => dist(x.pos, order.spot) - dist(y.pos, order.spot) || x.id - y.id)[0]!;
  const target = world.units[order.reach ?? (b?.alive && inReach(unit, b, order.spot) ? b.id : nearest.id)]!;
  const spot = clearPlace(unit, target, fronts, zonesFor(world, module, unit));
  return spot ? { ...order, spot, leash: Math.min(order.leash, 1.5) } : order;
}

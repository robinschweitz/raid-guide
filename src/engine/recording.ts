// A run recorded headless for the tactics editor (docs/TRAINING-DESIGN.md §4.2, §9): the engine
// plays a scenario far faster than real time and keeps a frame every so often, so the page can draw
// any moment of it and scrub. The summary is the check list the editor and tools/sim.ts share.

import { buildScenario, type Start } from "./scenario.ts";
import { fightOver, inWorld, run } from "./world.ts";
import { eventsOf, type StreamEvent } from "./stream.ts";
import { MARROWGAR, chargeTarget } from "./bosses/marrowgar/script.ts";
import { boss as findBoss, bossFrame } from "./director.ts";
import { hasAura } from "./combat.ts";
import type { Playbook } from "./playbook.ts";
import type { Unit, Why, World } from "./types.ts";

export interface FrameUnit {
  id: number;
  kind: Unit["kind"];
  name: string;
  slot: string | null;
  cls: string | undefined;
  x: number;
  y: number;
  /** Its height, only when it has one. */
  z?: number;
  facing: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** The spells of its auras (the 3D view shows their state kits, e.g. Bone Storm's whirl). */
  auras: number[];
}

export interface FrameOrder { x: number; y: number; leash: number; mode: string; why: Why }

export interface Frame {
  t: number;
  stage: string | null;
  /** The boss's frame (his facing towards his target) that boss-relative placements turn with. */
  bossFrame: number;
  units: FrameUnit[];
  orders: Record<number, FrameOrder | null>;
  /** The burning Coldflame patches, by unit id (the 3D view keeps one fire per patch). */
  patches: { id: number; x: number; y: number }[];
  /** Bone Storm's charge under way: where to, and at whom. */
  charge: { x: number; y: number; target: number | null } | null;
}

export interface Charge { unit: number; name: string; slot: string | null }

export interface Summary {
  /** Bone Storm's cast after the pull, in ms (null: none in the run). */
  storm: number | null;
  charges: Charge[];
  disengages: number;
  /** How far he stood from his spot 10 s after the pull (yd). */
  bossOff: number;
  /** Coldflame ticks on the stack (melee, ranged, healers). */
  stackFlame: number;
  deaths: string[];
  spikesKilled: number;
  /** The stage changes; null: the fight is over and no stage holds. */
  stages: { stage: string | null; t: number }[];
  bossHp: number;
  /** When he was engaged (ms of the run), the zero of the fight's own clock. */
  engaged: number | null;
  /** How the fight ended within the run: he died, every player did, or not (null). */
  over: "boss" | "raid" | null;
}

export interface Recording {
  /** The boss module's id (the pages look up his unit definitions). */
  boss: string;
  frames: Frame[];
  summary: Summary;
  events: StreamEvent[];
  seconds: number;
}

export interface SimulateOptions {
  playbook: Playbook;
  seed: number;
  start: Start;
  difficulty: World["difficulty"];
  /** How long the run lasts at most (s of world time). */
  seconds: number;
  /** Stop END_TAIL after the fight is over (he died, or every player did), not at `seconds`. */
  toEnd?: boolean;
  /** ms between frames (default 250). */
  every?: number;
}

/** How long a run goes on after the fight is over (ms): his death or the last player's is seen. */
export const END_TAIL = 5000;


const STACK = new Set(["melee", "ranged", "healers"]);

function frameOf(world: World): Frame {
  const run = world.run!;
  const boss = findBoss(world)!;
  const units: FrameUnit[] = [];
  const patches: Frame["patches"] = [];
  for (const u of inWorld(world)) {
    if (u.kind === "coldflame") { if (u.alive && u.ai.patch) patches.push({ id: u.id, x: u.pos.x, y: u.pos.y }); continue; }
    units.push({ id: u.id, kind: u.kind, name: u.name, slot: run.slotOf[u.id] ?? null, cls: u.cls, x: u.pos.x, y: u.pos.y, ...(u.z !== undefined ? { z: u.z } : {}), facing: u.facing, hp: u.hp, maxHp: u.maxHp, alive: u.alive, auras: u.auras.map((a) => a.spell) });
  }
  const orders: Frame["orders"] = {};
  for (const [id, order] of Object.entries(run.orders)) orders[Number(id)] = order ? { x: order.spot.x, y: order.spot.y, leash: order.leash, mode: order.mode, why: order.why } : null;
  const charging = hasAura(boss, MARROWGAR.spells.boneStorm) && boss.move.kind === "point" && boss.move.speed === 25;
  return {
    t: world.time, stage: run.stage, bossFrame: bossFrame(world, boss), units, orders, patches,
    charge: charging && boss.move.kind === "point" ? { x: boss.move.to.x, y: boss.move.to.y, target: chargeTarget(boss) } : null,
  };
}

/** The checks of one run (the batch simulator's summary). `bossAt`: his place 10 s after the pull. */
export function summarise(world: World, playbook: Playbook, bossAt: { x: number; y: number } | null): Summary {
  const run = world.run!;
  const boss = findBoss(world)!;
  const engaged = eventsOf(world.events, "combat").find((e) => e.on)?.t ?? null;
  const zero = engaged ?? 0;
  const storm = eventsOf(world.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm);
  const charges = eventsOf(world.events, "move").filter((e) => e.unit === boss.id && e.speed === 25 && e.target !== undefined && e.target !== null)
    .map((e) => ({ unit: e.target!, name: world.units[e.target!]!.name, slot: run.slotOf[e.target!] ?? null }));
  const stack = new Set(inWorld(world).filter((u) => STACK.has(run.slotOf[u.id] ?? "")).map((u) => u.id));
  const at = bossAt ?? boss.pos;
  return {
    over: fightOver(world),
    storm: storm ? storm.t - zero : null,
    charges,
    disengages: eventsOf(world.events, "spell").filter((e) => e.spell === 781).length,
    bossOff: Math.hypot(at.x - playbook.middle[0], at.y - playbook.middle[1]),
    stackFlame: eventsOf(world.events, "damage").filter((e) => e.spell === MARROWGAR.spells.coldflameDamage && stack.has(e.unit)).length,
    deaths: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "player").map((e) => world.units[e.unit]!.name),
    spikesKilled: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "spike").length,
    stages: eventsOf(world.events, "stage").map((e) => ({ stage: e.stage, t: e.t })),
    bossHp: (boss.hp / boss.maxHp) * 100,
    engaged,
  };
}

/** Plays a scenario to its end and records it. */
export function simulate(options: SimulateOptions): Recording {
  const every = options.every ?? 250;
  const { world, systems } = buildScenario({ seed: options.seed, start: options.start, difficulty: options.difficulty, playbook: options.playbook });
  const frames: Frame[] = [frameOf(world)];
  let bossAt: { x: number; y: number } | null = null;
  let end = options.seconds * 1000;
  let over: "boss" | "raid" | null = null;
  while (world.time < end) {
    run(world, Math.min(every, end - world.time), systems);
    if (!bossAt && world.combatStart !== null && world.time >= world.combatStart + 10000) bossAt = { ...findBoss(world)!.pos };
    frames.push(frameOf(world));
    if (options.toEnd && !over && (over = fightOver(world))) end = Math.min(end, world.time + END_TAIL);
  }
  return { boss: world.boss!, frames, summary: summarise(world, options.playbook, bossAt), events: world.events, seconds: world.time / 1000 };
}

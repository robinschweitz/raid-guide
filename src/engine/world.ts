// The world and its fixed-step loop. A step is 50 ms of world time; the systems (AI, director, bots,
// movement, combat) run in the order the caller passes them, every step, so a run depends only on the
// seed, the systems and the inputs.

import { createRng } from "./rng.ts";
import type { Vec } from "./geometry.ts";
import type { StreamEventBody } from "./stream.ts";
import type { Unit, World } from "./types.ts";
import { relinkPets } from "./petOwners.ts";
import { bossHooks, overHooks } from "./hooks.ts";

export type System = (world: World) => void;

/** baseMoveSpeed[MOVE_RUN] (DefaultMoveSpeed, U l.81–92, at Rate.MoveSpeed 1): a unit's run speed at speed rate 1, yd/s. */
export const BASE_RUN_SPEED = 7;

export function createWorld(options: { seed: number; difficulty: World["difficulty"]; profile: World["profile"]; step?: number }): World {
  return {
    time: 0,
    step: options.step ?? 50,
    rng: createRng(options.seed),
    seed: options.seed,
    units: [],
    present: [],
    events: [],
    difficulty: options.difficulty,
    profile: options.profile,
    combatStart: null,
  };
}

export function emit(world: World, event: StreamEventBody): void {
  world.events.push({ t: world.time, ...event } as World["events"][number]);
}

export function addUnit(world: World, init: Partial<Unit> & { kind: Unit["kind"]; name: string; pos: Vec }): Unit {
  const unit: Unit = {
    id: world.units.length,
    level: 80,
    facing: 0,
    combatReach: 1.5,
    runSpeed: BASE_RUN_SPEED,
    hp: 1,
    maxHp: 1,
    alive: true,
    target: null,
    move: { kind: "none" },
    threat: [],
    auras: [],
    cast: null,
    swingAt: 0,
    ai: {},
    ...init,
    pos: { ...init.pos },
  };
  if (init.hp === undefined) unit.hp = unit.maxHp;
  world.units.push(unit);
  world.present.push(unit.id);
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind: unit.kind, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}), hp: unit.hp });
  return unit;
}

/** The units still in the world (World.present), in id order. */
export function inWorld(world: World): Unit[] {
  return world.present.map((id) => world.units[id]!);
}

/** The boss whom the raid fights now (World.focus), else the unit of kind "boss". */
export function bossUnit(world: World): Unit | undefined {
  return world.focus === undefined ? inWorld(world).find((u) => u.kind === "boss") : world.units[world.focus];
}

/** The boss this player fights: with one on each side (hooks.ts bossHooks: Halion's two realms) the one on his, else the raid's. */
export function bossFor(world: World, unit: Unit): Unit | undefined {
  const hook = world.boss === undefined ? undefined : bossHooks[world.boss];
  return hook ? hook(world, unit) : bossUnit(world);
}

/**
 * How the fight ended, or null while it goes on: he died, or every player did, or nobody he fights is left: a raised player (Reincarnation, a
 * Soulstone) is not on his threat list until he acts, so when only such are alive the boss has no victim and evades (Creature::SelectVictim,
 * EnterEvadeMode), the raid's loss. Here he would stand for good (the evade itself is not built).
 */
export function fightOver(world: World): "boss" | "raid" | null {
  const own = world.boss === undefined ? undefined : overHooks[world.boss];
  if (own) return own(world);
  const units = inWorld(world);
  const bosses = units.filter((u) => u.kind === "boss");
  if (bosses.some((u) => !u.alive)) return "boss";
  const players = units.filter((u) => u.kind === "player");
  if (!players.length) return null;
  if (players.every((u) => !u.alive)) return "raid";
  const fought = (boss: Unit): boolean => units.some((u) => u.alive && u.kind !== "boss" && boss.threat[u.id] !== undefined);
  return world.combatStart !== null && bosses.length > 0 && players.some((u) => !u.alive) && !bosses.some(fought) ? "raid" : null;
}

/** A unit leaves the world for good (it stays in `units` under its id, gone, and out of `present`). */
export function despawn(world: World, unit: Unit): void {
  unit.alive = false;
  const at = world.present.indexOf(unit.id);
  if (at >= 0) world.present.splice(at, 1);
  emit(world, { e: "despawn", unit: unit.id });
}

/**
 * SummonList::DespawnAll (ScriptedCreature.cpp l.72–81), as BossAI::_JustDied calls it (l.672): every unit still in the
 * world that `summoner` summoned into its list (Unit.summoner), alive or a corpse, leaves it now (DespawnOrUnsummon with
 * no delay). A summon that despawned before has left the list already (SummonedCreatureDespawn, l.736–739).
 */
export function despawnSummons(world: World, summoner: Unit): void {
  for (const unit of inWorld(world)) if (unit.summoner === summoner.id) despawn(world, unit);
}

export function step(world: World, systems: readonly System[]): void {
  world.time += world.step;
  for (const system of systems) system(world);
}

/** Runs `ms` of world time in fixed steps. */
export function run(world: World, ms: number, systems: readonly System[]): void {
  const end = world.time + ms;
  while (world.time < end) step(world, systems);
}

export const snapshot = (world: World): World => relinkPets(structuredClone(world));
export const restore = (snap: World): World => relinkPets(structuredClone(snap));

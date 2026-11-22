// A training run: the raid, the boss on the owner's spot, a start point, the countdown and the pull.
// It mirrors the module's StartCountdown / PlaceForStart / BeginWhenReady / BeginRun.

import { addUnit, createWorld, emit, inWorld, type System } from "./world.ts";
import type { Role, Unit, World } from "./types.ts";
import { entranceOf, type Playbook } from "./playbook.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { addThreat, expireAuras } from "./combat.ts";
import { movementWith } from "./movement.ts";
import { bossOf } from "./bosses/index.ts";
import { startOf, type BossModule } from "./boss.ts";
import { assign, boss, director, newRunState, planFor } from "./director.ts";
import { bots, TAUNT } from "./bots.ts";
import { abilities, DK } from "./abilities.ts";

/** A run's start: "pull" (the engine's) or one of the boss module's starts. */
export type Start = string;

export interface ScenarioOptions {
  seed: number;
  start: Start;
  difficulty: World["difficulty"];
  playbook: Playbook;
  /** The slot a human plays (e.g. "mt"); its unit is moved and fought by input, not by the bots. */
  controlled?: string;
}

/** The ten of the module's raid (Composition), with the owner's first characters among them. */
const ROSTER: { name: string; role: Role; cls: string; hp: number }[] = [
  { name: "Valdris", role: "tank", cls: "deathknight", hp: 60000 },
  { name: "Durgur", role: "tank", cls: "paladin", hp: 60000 },
  { name: "Stalorent", role: "healer", cls: "priest", hp: 30000 },
  { name: "Khaonan", role: "healer", cls: "druid", hp: 30000 },
  { name: "Almaamanar", role: "ranged", cls: "mage", hp: 30000 },
  { name: "Ocnan", role: "hunter", cls: "hunter", hp: 30000 },
  { name: "Teresa", role: "melee", cls: "rogue", hp: 30000 },
  { name: "Stellena", role: "ranged", cls: "warlock", hp: 30000 },
  { name: "Kalexand", role: "melee", cls: "deathknight", hp: 30000 },
  { name: "Yegos", role: "ranged", cls: "druid", hp: 30000 },
];


const vec = (pair: [number, number]): Vec => ({ x: pair[0], y: pair[1] });

/** The countdown, the wait for the puller, and the pull at 0. */
const starter: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b || !run.counting) return;
  const left = Math.ceil((run.countdownEnd - world.time) / 1000);
  if (left > 0 && left !== run.announced) { run.announced = left; emit(world, { e: "countdown", left }); }
  if (world.time < run.countdownEnd) return;
  const puller = run.puller === null ? null : world.units[run.puller]!;
  // The taunt waits for a puller still a step short of its spot, for up to 3 s (BeginWhenReady).
  const order = puller ? run.orders[puller.id] : null;
  if (run.start === "pull" && puller && !puller.ai.controlled && order && dist(puller.pos, order.spot) > 2 && run.waited < 3000) { run.waited += world.step; return; }
  run.counting = false;
  // A human puller pulls himself: he attacks, taunts, or walks into the aggro range (marrowgarAI).
  if (!puller || puller.ai.controlled) return;
  if (run.start === "pull") emit(world, { e: "spell", unit: puller.id, spell: TAUNT[puller.cls ?? ""] ?? 0, target: b.id });
  bossOf(world.boss!).engage(world, b, puller);
  addThreat(b, puller, 1000);
};

/** A run's systems in their order: the boss's AI before the bots, his effects after the abilities. */
export const systemsFor = (module: BossModule): readonly System[] =>
  [starter, director, ...module.systems.ai, bots, abilities, ...module.systems.effects, expireAuras, movementWith(module.room.ground)];

export function buildScenario(options: ScenarioOptions): { world: World; systems: readonly System[] } {
  const world = createWorld({ seed: options.seed, difficulty: options.difficulty });
  const book = structuredClone(options.playbook);
  world.playbook = book;
  world.boss = book.boss;
  const module = bossOf(book.boss);
  const startDef = startOf(module, options.start);
  const spot = vec(book.middle), gate = entranceOf(book, module.room);
  // He faces his spawn's way, whatever entrance the playbook names: the entrance only says where the
  // raid waits and the puller comes from.
  const b = module.spawn(world, spot, module.room.facing);
  const players: Unit[] = ROSTER.map((r) => addUnit(world, { kind: "player", name: r.name, role: r.role, cls: r.cls, pos: gate, maxHp: r.hp }));
  const run = newRunState(world, options.start);
  world.run = run;
  assign(world, book, run);
  // The puller: the first member of the first tank slot (PullTank).
  const tankSlot = book.slots.find((s) => s.who.role === "tank");
  run.puller = tankSlot ? run.members[tankSlot.id]?.[0] ?? null : null;
  run.mainTank = run.puller;
  if (options.controlled) {
    const human = run.members[options.controlled]?.[0];
    if (human !== undefined) {
      const unit = world.units[human]!;
      unit.ai.controlled = true;
      if (unit.cls === "deathknight") DK.state(unit);
    }
  }

  if (options.start === "pull") {
    // The raid waits at the entrance in rows of five facing him (PlaceForStart).
    const toBoss = angleTo(gate, spot);
    players.forEach((p, i) => {
      // Two yards apart across the way in: the doorway is narrow.
      p.pos = offset(offset(gate, toBoss + Math.PI, Math.floor(i / 5) * 2.5), toBoss + Math.PI / 2, ((i % 5) - 2) * 2);
      p.facing = toBoss;
    });
    run.countdownEnd = world.time + startDef.countdown;
  } else {
    // A later start: he faces his tanks' spot, everyone stands where that moment has them.
    const tankPlace = book.phases.find((p) => p.when === "normal")?.places[tankSlot?.id ?? ""];
    if (tankPlace?.at) b.facing = angleTo(spot, vec(tankPlace.at));
    run.stage = null;
    directorOnce(world);
    for (const p of players) {
      const order = run.orders[p.id];
      if (order) { p.pos = { ...order.spot }; p.facing = angleTo(p.pos, b.pos); }
    }
    run.countdownEnd = world.time + startDef.countdown;
  }
  // A room with a floor (RoomDef.ground): everyone stands on it from the start, searched from above.
  const ground = module.room.ground;
  if (ground) for (const unit of inWorld(world)) unit.z = ground(unit.pos.x, unit.pos.y, module.room.probe) ?? module.room.floor;
  run.nextTick = 0;
  return { world, systems: systemsFor(module) };
}

/** One director pass with the stage chosen at once (a start places everyone before time runs). */
function directorOnce(world: World): void {
  const run = world.run!, b = boss(world)!, book = world.playbook!;
  run.nextTick = 0;
  director(world);
  for (const unit of inWorld(world)) if (unit.kind === "player") run.orders[unit.id] = planFor(world, run, book, b, unit);
}

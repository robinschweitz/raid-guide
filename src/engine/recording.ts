// A run recorded headless for the tactics editor (docs/TRAINING-DESIGN.md §4.2, §9): the engine
// plays a scenario far faster than real time and keeps a frame every so often, so the page can draw
// any moment of it and scrub. The summary is the check list the editor and tools/sim.ts share.

import { liftOf } from "./gargoyle.ts";
import { buildScenario, type ScenarioOptions, type Start } from "./scenario.ts";
import { fightOver, inWorld, run } from "./world.ts";
import { endingPlays } from "./scene.ts";
import { eventsOf, type StreamEvent } from "./stream.ts";
import { bossOf } from "./bosses/index.ts";
import type { CheckValue, Link, Mark, SkyLight } from "./boss.ts";
import { linksOf } from "./links.ts";
import { boss as findBoss, bossFrame } from "./director.ts";
import type { Playbook } from "./playbook.ts";
import type { Unit, Why, World } from "./types.ts";
import { unitDef } from "./units.ts";
import { companionEntry, isCompanion } from "./companions.ts";
import { casterState } from "./spells/state.ts";
import { POWER } from "./spells/data.ts";
import { trapMarks } from "./bots.ts";
import { groundsOf, type Ground } from "./grounds.ts";
import { arriving, roomStates } from "./roomObjects.ts";
import { sizeOf } from "./size.ts";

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
  /** How high over the floor it flies, only then (the engine keeps it on the ground: gargoyle.ts). */
  lift?: number;
  /** How large it is (size.ts), only when not 1. */
  size?: number;
  /** The player whose look it wears (UnitDef.wears). */
  wears?: number;
  /** The phases it is in (Unit.phase), only when not the ordinary one. */
  phase?: number;
  facing: number;
  hp: number;
  maxHp: number;
  /**
   * Its power (mana, a boss's energy, a runner Death Knight's runic power × 10, a runner's rage × 10 or energy), only when it has some,
   * and its kind: a runner caster's power type (spells/state.ts powerType, S2c1 Task 12: Valdris's runic power is not mana; 13 Dec 2026:
   * the warrior, rogue and feral bots' rage and energy), else UnitDef.power.
   */
  power?: number;
  maxPower?: number;
  powerType?: "mana" | "energy" | "runicPower" | "rage";
  alive: boolean;
  /** The spells of its auras (the 3D view shows their state kits, e.g. Bone Storm's whirl). */
  auras: number[];
  /** When each of them runs out (ms of the run, as `auras`); null for one without an end. */
  auraEnds: (number | null)[];
  /** A player's shapeshift form (Sheet.form), only when it has one: it is of the sheet, no aura of the fight. */
  form?: number;
  /** How a scene has it look (Unit.shows), only then. */
  shows?: NonNullable<Unit["shows"]>;
}

/** A player's own creature: its creature_template entry and its owner's id. Its power and when its auras run out are left out (nothing shows them). */
export interface FrameCompanion extends FrameUnit { entry: number; owner: number }

export interface FrameOrder { x: number; y: number; leash: number; mode: string; why: Why }

export interface Frame {
  t: number;
  stage: string | null;
  /** The boss's frame (his facing towards his target) that boss-relative placements turn with. */
  bossFrame: number;
  /** Whom the raid fights: the boss, or of several the one it can hurt now (World.focus). */
  focus: number;
  units: FrameUnit[];
  /** The players' pets, guardians and totems; only when there is one. */
  companions?: FrameCompanion[];
  orders: Record<number, FrameOrder | null>;
  /** What the boss module marks at this moment (BossModule.marks): burning zones, a charge's line. */
  marks: Mark[];
  /** The players' ground effects (grounds.ts); only when there is one. */
  grounds?: Ground[];
  /** The state of each of the room's objects (RoomDef.objects, roomObjects.ts roomStates); only in a room that has some. */
  objects?: number[];
  /** The channels and beams that hold (links.ts); only when there is one. */
  links?: Link[];
  /** Who rides whom (BossModule.rides); only when someone does. */
  rides?: Readonly<Record<number, number>>;
  /** The lights laid over the map's own (BossModule.skies); only when there is one. */
  skies?: readonly SkyLight[];
}

export interface Summary {
  /** How the fight ended within the run: he died, every player did, or not (null). */
  over: "boss" | "raid" | null;
  /** How far he stood from his spot 10 s after the pull (yd); 0 for one that cannot walk (a ship, the dreamwalker). */
  bossOff: number;
  deaths: string[];
  /** The stage changes; null: the fight is over and no stage holds. */
  stages: { stage: string | null; t: number }[];
  bossHp: number;
  /** When he was engaged (ms of the run), the zero of the fight's own clock. */
  engaged: number | null;
  /** The boss module's checks (BossModule.checks), in its order. */
  checks: { id: string; value: CheckValue }[];
  /**
   * What the raid's members would bring that S5a does not build (the run's `notBuilt` events, raidBuffs.ts missingProvisions): each
   * member by name, the spell, why [Fable, 2 Dec 2026]. Only when there is one.
   */
  notBuilt?: { unit: string; spell: number; why: string }[];
}

/** A check's value from a summary (undefined when the boss has no such check). */
export const checkValue = (summary: Summary, id: string): CheckValue | undefined => summary.checks.find((c) => c.id === id)?.value;

export interface Recording {
  /** The boss module's id (the pages look up his unit definitions). */
  boss: string;
  difficulty: World["difficulty"];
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
  /** The server the run follows (World.profile). */
  profile: World["profile"];
  /** How long the run lasts at most (s of world time). */
  seconds: number;
  /** Stop END_TAIL after the fight is over (he died, or every player did), not at `seconds`. */
  toEnd?: boolean;
  /** ms between frames (default 250). */
  every?: number;
  /** The spell runner's casters (scenario.ts ScenarioOptions.casters); false: every bot on its model. */
  casters?: boolean;
  /** The raid's flasks, food and potions (scenario.ts ScenarioOptions.consumables). */
  consumables?: boolean;
  /** The talk before the fight and the ending after it (scenario.ts ScenarioOptions.scenes); the ending may go on past `seconds`. */
  scenes?: boolean;
  /** The rotations by KITS key (scenario.ts ScenarioOptions.rotations): the tactics editor's drafts; absent, the files'. */
  rotations?: ScenarioOptions["rotations"];
}

/** How long a run goes on after the fight is over (ms): his death or the last player's is seen. */
export const END_TAIL = 5000;

/** When a run whose fight is over ends: a little later, or with an ending when that has played (scene.ts). */
export const endAfter = (world: World, end: number): number => (endingPlays(world, bossOf(world.boss!)) ? Infinity : Math.min(end, world.time + END_TAIL));


/** A frame unit's power kind: a runner caster's own power type, else its definition's (mana when it names none). */
function framePowerType(world: World, u: Unit): NonNullable<FrameUnit["powerType"]> {
  const type = casterState(u)?.powerType;
  if (type === POWER.RUNIC_POWER) return "runicPower";
  if (type === POWER.RAGE) return "rage";
  if (type === POWER.ENERGY) return "energy";
  if (type !== undefined && type !== POWER.MANA) throw new Error(`${u.name}: a frame of power type ${type} is not built`);
  return unitDef(world, u)?.power ?? "mana";
}

function frameUnit(world: World, u: Unit, slot: string | null, wears: number | undefined): FrameUnit {
  const lift = liftOf(u, world.time);
  const size = sizeOf(u, unitDef(world, u));
  return { id: u.id, kind: u.kind, ...(u.shows ? { shows: u.shows } : {}), ...(wears !== undefined ? { wears } : {}), ...(size !== 1 ? { size } : {}), ...(lift > 0 ? { lift } : {}), ...(u.sheet?.form ? { form: u.sheet.form } : {}), name: u.name, slot, cls: u.cls, x: u.pos.x, y: u.pos.y, ...(u.z !== undefined ? { z: u.z } : {}), ...((u.phase ?? 1) !== 1 ? { phase: u.phase! } : {}), facing: u.facing, hp: u.hp, maxHp: u.maxHp, ...(u.power !== undefined && !isCompanion(u) ? { power: u.power, maxPower: u.maxPower ?? u.power, powerType: framePowerType(world, u) } : {}), alive: u.alive, auras: u.auras.map((a) => a.spell), auraEnds: u.auras.map((a) => (Number.isFinite(a.until) ? a.until : null)) };
}

export function frameOf(world: World): Frame {
  const run = world.run!;
  const boss = findBoss(world)!;
  const units: FrameUnit[] = [], companions: FrameCompanion[] = [];
  for (const u of inWorld(world)) {
    if (isCompanion(u)) { companions.push({ ...frameUnit(world, u, null, undefined), auraEnds: [], entry: companionEntry(u), owner: u.owner! }); continue; }
    // A creature without a display (an invisible trigger) is not drawn as a unit; what it does shows as marks.
    if (u.kind !== "player" && unitDef(world, u)?.display === undefined) continue;
    const wears = unitDef(world, u)?.wears?.(u);
    units.push(frameUnit(world, u, run.slotOf[u.id] ?? null, wears));
  }
  const orders: Frame["orders"] = {};
  const module = bossOf(world.boss!), objects = module.room.objects;
  const way = arriving(module, world, boss), shown = units.find((u) => u.id === boss.id);
  if (way && shown) Object.assign(shown, { x: way.pos.x, y: way.pos.y, z: way.z, facing: way.facing });
  const grounds = groundsOf(world), links = linksOf(world), rides = module.rides?.(world) ?? {}, skies = module.skies?.(world) ?? [];
  for (const [id, order] of Object.entries(run.orders)) orders[Number(id)] = order ? { x: order.spot.x, y: order.spot.y, leash: order.leash, mode: order.mode, why: order.why } : null;
  return { t: world.time, stage: run.stage, bossFrame: bossFrame(world, boss), focus: boss.id, units, orders, marks: [...module.marks(world), ...trapMarks(world)], ...(objects ? { objects: roomStates(objects, world) } : {}), ...(grounds.length ? { grounds } : {}), ...(links.length ? { links } : {}), ...(Object.keys(rides).length ? { rides } : {}), ...(skies.length ? { skies: [...skies] } : {}), ...(companions.length ? { companions } : {}) };
}

/** The checks of one run (the batch simulator's summary). `bossAt`: his place 10 s after the pull. */
export function summarise(whole: World, playbook: Playbook, bossAt: { x: number; y: number } | null): Summary {
  // An ending's deaths and blows are no part of the fight.
  const won = whole.run?.wonAt, world = won === undefined ? whole : { ...whole, events: whole.events.filter((e) => e.t < won) };
  const boss = findBoss(world)!;
  const engaged = eventsOf(world.events, "combat").find((e) => e.on)?.t ?? null;
  const at = bossAt ?? boss.pos;
  return {
    over: fightOver(world),
    bossOff: boss.runSpeed === 0 ? 0 : Math.hypot(at.x - playbook.middle[0], at.y - playbook.middle[1]),
    deaths: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "player").map((e) => world.units[e.unit]!.name),
    stages: eventsOf(world.events, "stage").map((e) => ({ stage: e.stage, t: e.t })),
    bossHp: (boss.hp / boss.maxHp) * 100,
    engaged,
    checks: bossOf(world.boss!).checks.map((c) => ({ id: c.id, value: c.measure(world) })),
    ...notBuiltOf(world),
  };
}

/** The run's `notBuilt` events as the summary's field, absent when there is none (the reference runs have none). */
function notBuiltOf(world: World): { notBuilt?: NonNullable<Summary["notBuilt"]> } {
  const list = eventsOf(world.events, "notBuilt").map((e) => ({ unit: world.units[e.unit]!.name, spell: e.spell, why: e.why }));
  return list.length ? { notBuilt: list } : {};
}

/** Plays a scenario to its end and records it. */
export function simulate(options: SimulateOptions): Recording {
  const every = options.every ?? 250;
  const { world, systems } = buildScenario({ seed: options.seed, start: options.start, difficulty: options.difficulty, profile: options.profile, playbook: options.playbook, ...(options.casters === false ? { casters: false } : {}), ...(options.consumables ? { consumables: true } : {}), ...(options.scenes ? { scenes: true } : {}), ...(options.rotations ? { rotations: options.rotations } : {}) });
  const frames: Frame[] = [frameOf(world)];
  let bossAt: { x: number; y: number } | null = null;
  let end = options.seconds * 1000;
  let over: "boss" | "raid" | null = null;
  while (world.time < end) {
    run(world, Math.min(every, end - world.time), systems);
    if (!bossAt && world.combatStart !== null && world.time >= world.combatStart + 10000) bossAt = { ...findBoss(world)!.pos };
    frames.push(frameOf(world));
    if (options.toEnd && !over && (over = fightOver(world))) end = endAfter(world, end);
    else if (end === Infinity) end = endAfter(world, end);
  }
  return { boss: world.boss!, difficulty: world.difficulty, frames, summary: summarise(world, options.playbook, bossAt), events: world.events, seconds: world.time / 1000 };
}

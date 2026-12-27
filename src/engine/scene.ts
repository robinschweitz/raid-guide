// The talk before a fight and the ending after it (BossModule.intro, outro), as AzerothCore's scripts have them: who stands where and when,
// what they say, cast and do. A scene is data over its own clock; the world plays it, so both views, the log and the sounds show it unchanged.
//
// The people of a scene are units of kinds the module knows (UnitDef, not attackable, inert), placed from their ways each step and never by the
// movement code. Before the pull the boss himself is only shown on his way (roomObjects.ts arriving): the raid's plan reads where he will stand.
// An ending holds the fight's systems still until its `rests` is over; then they run again, for the last blows.
//
// Off unless the run asks for it (ScenarioOptions.scenes): the simulator, the tests and the reference runs play the fight alone.

import { addAura, hasAura, removeAura } from "./combat.ts";
import { stopMoving } from "./movement.ts";
import { castHooks } from "./spells/hooks.ts";
import { addUnit, despawn, emit, fightOver, inWorld, type System } from "./world.ts";
import { isLord, type BossModule } from "./boss.ts";
import type { Unit, World } from "./types.ts";

export type Place = readonly [x: number, y: number, z: number];

export interface SceneActor {
  /** The name the acts call him by; "boss" is the boss himself. */
  id: string;
  /** His kind in BossModule.units; the boss has none. */
  kind?: string;
  /** Where he stands first; the boss's own place when absent. */
  at?: Place;
  facing?: number;
  /** ms of the scene he is there from and until; absent: all of it. */
  appears?: number;
  leaves?: number;
  /** Of an intro: he stays through the fight as the scene left him (Saurfang's prisoners). */
  stays?: true;
  /** His ways, each from `from` on, or from the end of the one before when that is later; yd/s. `fly`: without the walk's animation. */
  ways?: readonly { from: number; to: Place; speed: number; glides?: true }[];
  /** Turns while he stands. */
  faces?: readonly { at: number; facing: number }[];
}

export type SceneAct = { at: number } & (
  | { who: string; say: number }
  /** A spell that goes off, at another of the scene when named. */
  | { who: string; spell: number; target?: string }
  /** A cast with its bar and animation; the spell goes off at its end. */
  | { who: string; cast: number; ms: number }
  /** A gesture (Emotes.dbc). */
  | { who: string; emote: number }
  | { who: string; aura: number; on: boolean }
  /** How he looks from now on (Unit.shows): what he holds, his emote or stand state, whether he lies as dead. */
  | { who: string; shows: NonNullable<Unit["shows"]> }
  /** A sound of its own, without words (SoundEntries.dbc). */
  | { who: string; sound: number }
  /** The zone's music (SoundEntries.dbc). */
  | { music: number }
  | { act: (world: World, boss: Unit) => void }
);

export interface SceneDef {
  /** ms: an intro is over then, the boss stands at his place and the pull timer begins; an ending when it has run and `done` says so. */
  length: number;
  /** An intro after which he attacks of himself, without waiting for a pull: the timer runs out with the talk. */
  attacks?: true;
  /** An intro in which the bosses cannot be attacked: not there yet, lying as dead or immune (UNIT_FLAG_NOT_SELECTABLE, SetImmuneToPC). */
  untouchable?: true;
  actors: readonly SceneActor[];
  /** In the order of their times. */
  acts: readonly SceneAct[];
  /** An ending: until then the fight's systems stand still. Absent: all the time. */
  rests?: number;
  done?: (world: World, boss: Unit) => boolean;
}

/** Where the boss was as the ending began: his ways start there. */
export interface SceneStart { at: Place; facing: number }

export interface SceneState {
  which: "intro" | "outro";
  /** The world's time as it began. */
  from: number;
  /** How many of its acts are done. */
  done: number;
  /** The actors' unit ids by name. */
  units: Record<string, number>;
  start: SceneStart;
  over?: true;
}

/** An ending longer than this is broken off [I]: a last fight that nobody finishes. */
const LONGEST = 300000;

/** A pure function of the state's start, so a restored world has the same scene. */
const made = new WeakMap<SceneState, SceneDef>();
export function sceneOf(world: World, module: BossModule, state: SceneState): SceneDef {
  let scene = made.get(state);
  if (!scene) {
    const def = state.which === "intro" ? module.intro : module.outro;
    if (!def) throw new Error(`${module.id} has no ${state.which}`);
    scene = typeof def === "function" ? def(world, state.start) : def;
    for (let i = 1; i < scene.acts.length; i++) if (scene.acts[i]!.at < scene.acts[i - 1]!.at) throw new Error(`${module.id}: the ${state.which}'s act ${i} comes before the one before it`);
    made.set(state, scene);
  }
  return scene;
}

export interface ScenePlace { pos: { x: number; y: number }; z: number; facing: number; /** yd/s, 0 standing or gliding. */ speed: number }

/** Where an actor is at this moment of the scene. */
export function placeAt(actor: SceneActor, start: SceneStart, t: number): ScenePlace {
  let at = actor.at ?? start.at, facing = actor.facing ?? start.facing, free = 0;
  const turns = [...(actor.faces ?? [])];
  for (const way of actor.ways ?? []) {
    const from = Math.max(way.from, free);
    while (turns[0] && turns[0].at <= Math.min(t, from)) facing = turns.shift()!.facing;
    if (t < from) return { pos: { x: at[0], y: at[1] }, z: at[2], facing, speed: 0 };
    const [ax, ay, az] = at, [bx, by, bz] = way.to, long = Math.hypot(bx - ax, by - ay, bz - az);
    if (!way.glides && Math.hypot(bx - ax, by - ay) > 0.01) facing = Math.atan2(by - ay, bx - ax);
    free = from + (long / way.speed) * 1000;
    if (t < free) {
      const f = (t - from) / (free - from);
      return { pos: { x: ax + (bx - ax) * f, y: ay + (by - ay) * f }, z: az + (bz - az) * f, facing, speed: way.glides ? 0 : way.speed };
    }
    at = way.to;
  }
  while (turns[0] && turns[0].at <= t) facing = turns.shift()!.facing;
  return { pos: { x: at[0], y: at[1] }, z: at[2], facing, speed: 0 };
}

/** When an actor has walked all his ways (ms of the scene). */
export function arrives(actor: SceneActor, start: SceneStart): number {
  let at = actor.at ?? start.at, free = 0;
  for (const way of actor.ways ?? []) {
    free = Math.max(way.from, free) + (Math.hypot(way.to[0] - at[0], way.to[1] - at[1], way.to[2] - at[2]) / way.speed) * 1000;
    at = way.to;
  }
  return free;
}

const running = (world: World): SceneState | undefined => (world.run?.scene?.over ? undefined : world.run?.scene);

/** Where the scene has this unit now, or in `ahead` ms (the views' frames between two steps); null: it is none of its people. */
export function scenePlace(world: World, module: BossModule, unit: Unit, ahead = 0): ScenePlace | null {
  const state = running(world);
  if (!state) return null;
  const id = unit.kind === "boss" ? "boss" : Object.keys(state.units).find((k) => state.units[k] === unit.id);
  if (id === undefined) return null;
  const actor = sceneOf(world, module, state).actors.find((a) => a.id === id);
  return actor ? placeAt(actor, state.start, world.time + ahead - state.from) : null;
}

/** Whether the fight's systems stand still for the ending. */
export function resting(world: World, module: BossModule): boolean {
  const state = running(world);
  return state?.which === "outro" && world.time - state.from < (sceneOf(world, module, state).rests ?? Infinity);
}
/** The ending's last fight: the raid is on its feet again and strikes him down. */
export function finale(world: World, module: BossModule): boolean {
  const state = running(world);
  return state?.which === "outro" && !resting(world, module);
}

/** Whether the run has to go on for an ending, although the fight is over (recording.ts, liveRun.ts, the training page). */
export function endingPlays(world: World, module: BossModule): boolean {
  const run = world.run;
  return run?.scenes === true && module.outro !== undefined && !(run.scene?.which === "outro" && run.scene.over) && fightOver(world) === "boss";
}

const lords = (world: World, module: BossModule): Unit[] => inWorld(world).filter((u) => isLord(module, u.kind));

export function beginScene(world: World, module: BossModule, which: SceneState["which"], boss: Unit): void {
  // The people an intro left standing take their part in the ending (Saurfang's prisoners).
  const there = Object.entries(world.run!.scene?.units ?? {}).filter(([, id]) => which === "outro" && world.present.includes(id));
  const state: SceneState = { which, from: world.time, done: 0, units: Object.fromEntries(there), start: { at: [boss.pos.x, boss.pos.y, boss.z ?? module.room.floor], facing: boss.facing } };
  world.run!.scene = state;
  if (which === "intro" && sceneOf(world, module, state).untouchable) for (const u of lords(world, module)) u.ai.nonAttackable = true;
  enter(world, module, state);
}

/** Who has come and gone by now. */
function enter(world: World, module: BossModule, state: SceneState): void {
  const t = world.time - state.from;
  for (const actor of sceneOf(world, module, state).actors) {
    if (actor.kind === undefined) continue;
    const id = state.units[actor.id];
    if (id === undefined) {
      if (t < (actor.appears ?? 0) || t >= (actor.leaves ?? Infinity)) continue;
      const def = module.units[actor.kind];
      if (!def) throw new Error(`${module.id}: the scene's ${actor.id} is of the unknown kind ${actor.kind}`);
      const place = placeAt(actor, state.start, t);
      state.units[actor.id] = addUnit(world, { kind: actor.kind, name: module.texts.names[def.entry]?.enGB ?? actor.id, level: 80, pos: place.pos, z: place.z, facing: place.facing, maxHp: 1000000, ai: { script: "scene" } }).id;
    } else if (t >= (actor.leaves ?? Infinity) && world.present.includes(id)) despawn(world, world.units[id]!);
  }
}

function perform(world: World, state: SceneState, act: SceneAct, boss: Unit): void {
  if ("act" in act) { act.act(world, boss); return; }
  if ("music" in act) { emit(world, { e: "music", sound: act.music }); return; }
  // One of the scene's people, or a unit of the fight that is there already, by its kind.
  const of = (name: string): Unit => {
    const id = state.units[name], unit = name === "boss" ? boss : id !== undefined ? world.units[id] : inWorld(world).find((u) => u.kind === name);
    if (!unit) throw new Error(`the scene's ${name} is not there at ${act.at} ms`);
    return unit;
  };
  const who = of(act.who);
  if ("say" in act) emit(world, { e: "say", unit: who.id, text: act.say });
  else if ("sound" in act) emit(world, { e: "sound", unit: who.id, sound: act.sound });
  else if ("emote" in act) emit(world, { e: "emote", unit: who.id, emote: act.emote });
  else if ("shows" in act) who.shows = { ...who.shows, ...act.shows };
  else if ("cast" in act) {
    who.cast = { spell: act.cast, until: world.time + act.ms, target: null, started: world.time };
    emit(world, { e: "cast", unit: who.id, spell: act.cast, ms: act.ms, target: null });
  } else if ("aura" in act) {
    if (act.on) addAura(world, who, act.aura, Infinity, who); else if (hasAura(who, act.aura)) removeAura(world, who, act.aura);
  } else emit(world, { e: "spell", unit: who.id, spell: act.spell, target: act.target === undefined ? null : of(act.target).id });
}

/** Plays the scene under way, and begins the ending once the fight is won. First of a run's systems. */
export const sceneSystem = (module: BossModule): System => (world) => {
  const run = world.run;
  if (!run?.scenes) return;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss) return;
  if (run.scene?.which !== "outro" && module.outro && fightOver(world) === "boss") {
    run.wonAt = world.time;
    // Everybody stops where he is: no system runs that would.
    for (const unit of inWorld(world)) {
      if (unit.move.kind !== "none") stopMoving(world, unit);
      castHooks.cancel?.(world, unit, world.time);
      unit.cast = null;
    }
    beginScene(world, module, "outro", boss);
  }
  const state = running(world);
  if (!state) return;
  const scene = sceneOf(world, module, state), t = world.time - state.from;
  enter(world, module, state);
  for (const actor of scene.actors) {
    const unit = actor.kind === undefined ? (state.which === "outro" ? boss : undefined) : world.units[state.units[actor.id] ?? -1];
    if (!unit || !world.present.includes(unit.id)) continue;
    // Its height is the scene's, not the floor's (movement.ts).
    unit.fly = true;
    const place = placeAt(actor, state.start, t);
    unit.pos.x = place.pos.x; unit.pos.y = place.pos.y; unit.z = place.z; unit.facing = place.facing;
  }
  for (const unit of [boss, ...Object.values(state.units).map((id) => world.units[id]!)]) {
    if (!unit.cast || world.time < unit.cast.until) continue;
    emit(world, { e: "spell", unit: unit.id, spell: unit.cast.spell, target: null });
    unit.cast = null;
  }
  while (state.done < scene.acts.length && scene.acts[state.done]!.at <= t) perform(world, state, scene.acts[state.done++]!, boss);
  const ended = state.which === "intro" ? !run.counting || !scene.attacks && t >= scene.length && state.done === scene.acts.length : (t >= scene.length && (scene.done?.(world, boss) ?? true)) || t >= LONGEST;
  if (ended) close(world, module, state, boss);
};

function close(world: World, module: BossModule, state: SceneState, boss: Unit): void {
  state.over = true;
  // One whose body has been carried away stays away.
  if (!boss.shows?.gone) delete boss.shows;
  if (state.which === "outro") return;
  if (sceneOf(world, module, state).untouchable) for (const u of lords(world, module)) delete u.ai.nonAttackable;
  // The people of an ending stay for its last picture; those of an intro leave with the pull.
  for (const actor of sceneOf(world, module, state).actors) {
    const id = state.units[actor.id];
    if (id !== undefined && !actor.stays && world.present.includes(id)) despawn(world, world.units[id]!);
  }
}

/** Whether there is a scene the viewer can leave out now. */
export const skippable = (world: World): boolean => running(world) !== undefined;

/**
 * The viewer skips the scene: an intro ends at once in what it leaves behind, and the pull comes after its own countdown; an ending is over.
 */
export function skipScene(world: World, module: BossModule, countdown: number): void {
  const state = running(world), boss = inWorld(world).find((u) => u.kind === "boss");
  if (!state || !boss) return;
  if (state.which === "intro") {
    // The shown states of the scene's spells, on whom they were laid.
    const held = new Map<string, { who: string; aura: number }>();
    for (const act of sceneOf(world, module, state).acts.slice(0, state.done)) if ("aura" in act) {
      const key = `${act.who} ${act.aura}`;
      if (act.on) held.set(key, act); else held.delete(key);
    }
    for (const { who, aura } of held.values()) {
      const unit = who === "boss" ? boss : inWorld(world).find((u) => u.id === state.units[who] || u.kind === who);
      if (unit && hasAura(unit, aura)) removeAura(world, unit, aura);
    }
    for (const unit of inWorld(world)) { delete unit.shows; if (unit.cast && unit.kind === "boss") unit.cast = null; }
    for (const id of Object.values(state.units)) if (world.present.includes(id)) despawn(world, world.units[id]!);
    world.run!.countdownEnd = Math.min(world.run!.countdownEnd, world.time + countdown);
  }
  close(world, module, state, boss);
}

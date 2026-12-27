// What an order did in the recorded run: each time it held, who went where on which way, who cast what at whom, who attacked. The map draws the
// one at the timeline's moment, the panel names it, the timeline marks them all. Read from the recording alone; the engine is not asked.

import { isLord, type MechanicDef } from "../engine/boss.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { CROWD_CONTROL, TAUNT } from "../engine/bots.ts";
import { defOf, spellsOf, unitsOf } from "../engine/builtin.ts";
import { DIVINE_SACRIFICE, HEROISM, PAIN_SUPPRESSION, POWER_INFUSION } from "../engine/character/providers.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import type { Mechanic, OwnRule, TargetOrder } from "../engine/playbook.ts";
import type { Frame, FrameOrder, FrameUnit, Recording } from "../engine/recording.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { MapPoint } from "./MapSurface.ts";
import { follows, holdsIn } from "./orders.ts";

/** The playbook cast rules' spells (TacticsPage ruleLabel names them by these). */
export const RULE_SPELLS: Readonly<Record<string, number>> = { heroism: HEROISM, "divine-sacrifice": DIVINE_SACRIFICE, "power-infusion": POWER_INFUSION, "pain-suppression": PAIN_SUPPRESSION };
const FROST_TRAP = 13809;
/** Two times with less between them are one (ms) [I]: a debuff that comes to three players one after the other is one Defile, not three. */
const GAP = 2000, ACT_GAP = 1500;
/** How long before and after a cast its line is on the map (ms) [I], and how far back a way is drawn. */
const ACT_BEFORE = 500, ACT_AFTER = 2500, TRAIL = 8000;

/** Someone the order sent somewhere: `from` where he stood when it did, `to` where it last sent him. */
export interface Walk { unit: number; at: number; until: number; from: MapPoint; to: MapPoint }
/** Someone who did what it says: a cast (or, `hit`, an attack) at somebody. */
export interface Act { unit: number; at: number; target: number | null; spell: number; hit?: true }
export interface Occurrence { from: number; to: number; walks: Walk[]; acts: Act[] }

/** How the recording tells an order: its places, its casts, its attacks, or only the moments at which it holds. */
export interface Subject {
  moves?: (unit: FrameUnit, order: FrameOrder) => boolean;
  act?: ((event: StreamEvent) => Omit<Act, "at"> | null) | undefined;
  holds?: (frame: Frame) => boolean;
}

interface Who { kind: FrameUnit["kind"]; slot: string | null; cls: string | undefined }
/** Everyone who was ever there, as first seen. */
function everyone(recording: Recording): Map<number, Who> {
  const all = new Map<number, Who>();
  for (const f of recording.frames) for (const u of f.units) if (!all.has(u.id)) all.set(u.id, { kind: u.kind, slot: u.slot, cls: u.cls });
  return all;
}

/** The recorded frame a time lies in. */
function frameAt({ frames }: Recording): (t: number) => Frame | undefined {
  const first = frames[0]?.t ?? 0, step = Math.max(1, (frames[1]?.t ?? 250) - first);
  return (t) => frames[Math.max(0, Math.min(frames.length - 1, Math.floor((t - first) / step)))];
}

export function mechanicSubject(recording: Recording, rule: Mechanic): Subject {
  const module = bossOf(recording.boss), def = defOf(module, rule), who = everyone(recording);
  const moves = (_: FrameUnit, order: FrameOrder) => order.why.kind === "rule" && order.why.rule === rule.id;
  if (!def) return { moves };
  const mine = (id: number) => { const w = who.get(id); return w !== undefined && w.slot !== null && rule.slots.includes(w.slot) ? w : undefined; };
  const cast = (spell: (w: Who) => number | readonly number[] | undefined, at: (target: Who | undefined) => boolean = () => true): Subject["act"] => (ev) => {
    if (ev.e !== "spell") return null;
    const w = mine(ev.unit), of = w && spell(w);
    if (of === undefined || !(typeof of === "number" ? of === ev.spell : of.includes(ev.spell)) || !at(ev.target === null ? undefined : who.get(ev.target))) return null;
    return { unit: ev.unit, target: ev.target, spell: ev.spell };
  };
  const at = frameAt(recording), units = unitsOf(def), auras = spellsOf(def).map((s) => module.spells[s]!);
  const taunts = cast((w) => TAUNT[w.cls ?? ""], (t) => t !== undefined && isLord(module, t.kind)), kinds: Partial<Record<MechanicDef["rule"], Subject["act"]>> = {
    interrupt: (ev) => (ev.e === "interrupt" && mine(ev.by) && spellsOf(def).some((s) => module.spells[s] === ev.spell) ? { unit: ev.by, target: ev.unit, spell: ev.spell } : null),
    // Not the pull's taunt: somebody holds the stacks.
    "taunt-at-stacks": (ev) => { const done = taunts!(ev); return done && at(ev.t)?.units.some((u) => u.kind === "player" && u.auras.some((a) => auras.includes(a))) ? done : null; },
    "taunt-near": cast((w) => TAUNT[w.cls ?? ""], (t) => t !== undefined && units.includes(t.kind)),
    "crowd-control": cast((w) => CROWD_CONTROL[w.cls ?? ""]?.spell, (t) => t?.kind === "player"),
    trap: cast(() => FROST_TRAP),
    "defensive-at-power": cast(() => DEFENSIVE_SPELLS),
  };
  // Heroism is recorded by who received it (heroism.ts): the caster's own names him.
  const heroism: Subject["act"] = (ev) => (ev.e === "received" && ev.on && ev.spell === HEROISM && ev.unit === ev.from ? { unit: ev.unit, target: null, spell: HEROISM } : null);
  const act = def.rule === "heroism" ? heroism : RULE_SPELLS[def.rule] !== undefined ? cast(() => RULE_SPELLS[def.rule]) : kinds[def.rule];
  return { moves, act };
}

/** Attacks at units of these kinds: each member's first hit on each of them, and again after a pause. */
function attacks(recording: Recording, slots: readonly string[], kinds: readonly string[], when: (t: number) => boolean): Subject["act"] {
  const who = everyone(recording), last = new Map<string, number>();
  return (ev) => {
    if (ev.e !== "damage") return null;
    const w = who.get(ev.source), target = who.get(ev.unit);
    if (!w || w.slot === null || !slots.includes(w.slot) || !target || !kinds.includes(target.kind)) return null;
    const key = `${ev.source},${ev.unit}`, before = last.get(key);
    if (before !== undefined && ev.t - before < ACT_AFTER) return null;
    if (!when(ev.t)) return null;
    last.set(key, ev.t);
    return { unit: ev.source, target: ev.unit, spell: ev.spell, hit: true };
  };
}

export const targetSubject = (recording: Recording, entry: TargetOrder): Subject => ({ act: attacks(recording, entry.slots, [entry.unit], () => true) });

export function ownSubject(recording: Recording, rule: OwnRule): Subject {
  const act = rule.do;
  if ("move" in act) { const { move } = act; return { moves: (u, order) => u.slot !== null && rule.slots.includes(u.slot) && follows(order, move) }; }
  const module = bossOf(recording.boss), frames = recording.frames, frame = frameAt(recording);
  /** Whether its conditions hold, as far as the frames tell; `told`: whether they tell anything. */
  const holds = (frame: Frame): boolean => {
    const known = rule.when.map((c) => holdsIn(module, frame, c, rule.slots, recording.summary.engaged)).filter((v) => v !== undefined);
    if (!rule.when.length) return true;
    return rule.match === "any" ? known.some(Boolean) || known.length < rule.when.length : known.every(Boolean);
  };
  const at = (t: number): boolean => { const f = frame(t); return f !== undefined && holds(f); };
  if ("cast" in act) {
    const who = everyone(recording), { cast } = act, kind = /^(?:unit|loose):(.+)$/.exec(act.at)?.[1];
    return { act: (ev) => {
      if (ev.e !== "spell" || ev.spell !== cast) return null;
      const slot = who.get(ev.unit)?.slot;
      if (!slot || !rule.slots.includes(slot) || (kind !== undefined && (ev.target === null || who.get(ev.target)?.kind !== kind)) || !at(ev.t)) return null;
      return { unit: ev.unit, target: ev.target, spell: ev.spell };
    } };
  }
  if ("target" in act) return { act: attacks(recording, rule.slots, act.target, at) };
  // Nothing is done: only its moments can be shown, and only when they are not the whole fight.
  const told = rule.when.some((c) => frames[0] !== undefined && holdsIn(module, frames[0], c, rule.slots, recording.summary.engaged) !== undefined);
  return told ? { holds } : {};
}

/** Each time the order did something, in the order of the fight. */
export function occurrencesOf(recording: Recording, subject: Subject): Occurrence[] {
  const all: Occurrence[] = [];
  const at = (t: number, gap: number): Occurrence => {
    const last = all.at(-1);
    if (last && t - last.to <= gap) { last.to = Math.max(last.to, t); return last; }
    const next: Occurrence = { from: t, to: t, walks: [], acts: [] };
    all.push(next);
    return next;
  };
  // Both in time: the events up to a frame, then the frame.
  const { moves, act, holds } = subject, events = act ? recording.events : [];
  const before = new Map<number, MapPoint>();
  let i = 0;
  const upTo = (t: number) => {
    for (; i < events.length && events[i]!.t <= t; i++) { const done = act!(events[i]!); if (done) at(events[i]!.t, ACT_GAP).acts.push({ ...done, at: events[i]!.t }); }
  };
  for (const frame of recording.frames) {
    upTo(frame.t);
    if (holds?.(frame)) at(frame.t, GAP);
    if (!moves) continue;
    for (const u of frame.units) {
      if (u.kind !== "player") continue;
      const order = u.alive ? frame.orders[u.id] : null;
      if (order && moves(u, order)) {
        const o = at(frame.t, GAP), to = { x: order.x, y: order.y };
        const walk = o.walks.findLast((w) => w.unit === u.id);
        if (walk && frame.t - walk.until <= GAP) { walk.until = frame.t; walk.to = to; }
        else o.walks.push({ unit: u.id, at: frame.t, until: frame.t, from: before.get(u.id) ?? { x: u.x, y: u.y }, to });
      }
      before.set(u.id, { x: u.x, y: u.y });
    }
  }
  upTo(Infinity);
  return all;
}

/** The time nearest a moment: the one it lies in, else the nearest by its start or end; -1: none. */
export function nearest(all: readonly Occurrence[], t: number): number {
  let best = -1, least = Infinity;
  all.forEach((o, i) => { const d = t < o.from ? o.from - t : t > o.to ? t - o.to : 0; if (d < least) { least = d; best = i; } });
  return best;
}

/** Where the timeline stands to show one: a little into it (up to 1.5 s [I]), so that its walks have begun. */
export const showAt = (o: Occurrence): number => Math.min(o.from + 1500, Math.max(o.from, o.to));

/** One line on the map: a way walked and what is left of it, or a line from who does something to whom. */
export interface Way { unit: number; path: MapPoint[]; to: MapPoint | null; kind: "walk" | "act" }

/** What the map shows of an occurrence at a frame: whoever is under way or acts now. */
export function waysAt(recording: Recording, occurrence: Occurrence, frame: Frame): Way[] {
  const { frames } = recording, here = new Map(frame.units.map((u) => [u.id, u])), ways: Way[] = [];
  const first = frames[0]?.t ?? 0, step = Math.max(1, (frames[1]?.t ?? 250) - first), index = Math.round((frame.t - first) / step);
  for (const w of occurrence.walks) {
    const u = here.get(w.unit);
    if (!u?.alive || frame.t < w.at || frame.t > w.until + GAP) continue;
    const path: MapPoint[] = frame.t - w.at <= TRAIL ? [w.from] : [];
    for (let i = Math.max(0, Math.round((Math.max(w.at, frame.t - TRAIL) - first) / step)); i < index; i++) { const p = frames[i]?.units.find((x) => x.id === w.unit); if (p) path.push({ x: p.x, y: p.y }); }
    path.push({ x: u.x, y: u.y });
    const order = frame.orders[w.unit];
    ways.push({ unit: w.unit, path, to: frame.t > w.until || !order ? null : { x: order.x, y: order.y }, kind: "walk" });
  }
  for (const a of occurrence.acts) {
    const u = here.get(a.unit), target = a.target === null ? undefined : here.get(a.target);
    if (!u || !target || u.id === target.id || frame.t < a.at - ACT_BEFORE || frame.t > a.at + ACT_AFTER || ways.some((w) => w.kind === "act" && w.unit === a.unit)) continue;
    ways.push({ unit: a.unit, path: [{ x: u.x, y: u.y }], to: { x: target.x, y: target.y }, kind: "act" });
  }
  return ways;
}

/** Every spot the order sent somebody to in the whole run, each once (to a yard). */
export function goalsOf(all: readonly Occurrence[]): MapPoint[] {
  const goals = new Map<string, MapPoint>();
  for (const o of all) for (const w of o.walks) goals.set(`${Math.round(w.to.x)},${Math.round(w.to.y)}`, w.to);
  return [...goals.values()];
}

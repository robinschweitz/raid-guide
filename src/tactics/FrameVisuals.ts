// The 3D view's spell effects (spec §6, the step after plan 2): the client's own visual system
// (world/SpellVisuals.ts) fed from the recorded run at the timeline's moment, as the training page's
// Visuals feeds it from the live engine. Only what is a state at a moment can be scrubbed:
// - auras' state kits, from the units' auras in the frame (Bone Storm's state kit whirls him for the
//   whole storm; the Impaled aura's kit on a pinned player);
// - what stands on the floor and in the room (training/props.ts): the helper creatures' auras, or a zone's own ground effect;
// - a cast with a cast time is a state too: its precast kit is held while the moment lies inside the
//   cast (SMSG_SPELL_START), and released when it leaves it without the go (SMSG_SPELL_FAILED_OTHER).
// A go (the cast and impact kits, SMSG_SPELL_GO) belongs to a moment, not a state: it plays when the
// timeline runs over it, playing or dragged forward in small steps (up to GO_STEP), not after a jump.
// - a missile in the air is a state again: after a jump those are there that are under way at the moment, and they fly by the timeline,
//   so they hang in the air while it stands still.
// The kits play on wall time, so a whirl keeps turning while the timeline is paused.

import { SpellVisuals, type ActiveKit } from "../world/SpellVisuals.ts";
import type { SpellRecordLike } from "../training/Visuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { PacketBus } from "../training/castPackets.ts";
import { FLIGHT, firstAfter, playGos } from "../training/gos.ts";
import { playSwings } from "../training/swings.ts";
import type { Swing } from "../world3d/MeleeAnimation.ts";
import { WeaponsDrawn } from "../training/weaponsDrawn.ts";
import { looksLike } from "../training/spellLooks.ts";
import type { World } from "../engine/types.ts";
import { castsAt } from "./casts.ts";
import { GUID_BASE } from "../training/unitObject.ts";
import type { UnitAt } from "./frameUnits.ts";
import { linkGuids, type Props } from "../training/props.ts";
import type { Link } from "../engine/boss.ts";

/** The longest forward step of the timeline whose gos still play (ms): a frame of play or a slow drag, not a jump. */
const GO_STEP = 1000;
const guid = (id: number): bigint => GUID_BASE + BigInt(id);

/** The run at the moment shown: its events and the moment (ms). */
export interface FrameRun { difficulty: World["difficulty"]; events: readonly StreamEvent[]; t: number; links?: readonly Link[] | undefined }

export class FrameVisuals {
  readonly system: SpellVisuals;
  readonly #records = new Map<number, SpellRecordLike>();
  readonly #weapons = new WeaponsDrawn((spell) => this.#records.get(spell)?.attributes);
  /** The spells asked of the gateway (one whose request failed is asked again). */
  readonly #asked = new Set<number>();
  #tables: SpellVisualTables | undefined;
  #units: readonly UnitAt[] = [];
  #props: Props | undefined;
  #links: readonly Link[] = [];
  /** The run's mode, which a few looks go by. */
  #difficulty: World["difficulty"] | undefined;
  readonly #bus = new PacketBus();
  /** The casts whose precast kit is held: caster → spell. */
  readonly #held = new Map<bigint, number>();
  /** The moment last shown (null: none, or the view was off). */
  #lastT: number | null = null;
  /** The wall clock and the moment at the last drawn frame. */
  #drawn: { at: number; t: number } | undefined;
  /** Takes a white swing the timeline ran over (set by WorldMap: the view animates it). */
  swing: (attacker: bigint, swing: Swing) => void = () => undefined;
  /** Takes the gestures among the events the timeline ran over (set by WorldMap). */
  gestures: (events: readonly StreamEvent[], from: number, to: number) => void = () => undefined;
  /** The timeline went elsewhere (set by WorldMap: what sounded is past). */
  jumped: (events: readonly StreamEvent[], to: number) => void = () => undefined;
  /** Takes a spell kit that began (set by WorldMap: its sound). */
  began: (kit: ActiveKit) => void = () => undefined;
  /** The floor height under a point (the view's ground; set by WorldMap from the room before any draw). */
  ground: (x: number, y: number) => number = () => { throw new Error("FrameVisuals.ground is set by WorldMap"); };

  constructor(read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void) {
    void SpellVisualTables.load(read).then((tables) => { this.#tables = tables; }, (error: unknown) => log("spell visual tables", error));
    const look = (id: number): number => looksLike(id, this.#difficulty);
    const want = async (ids: number[]) => {
      // Asked once: the frames ask again until an answer is there, and of some spells the gateway has no record (61988, 34084).
      const missing = [...new Set(ids.map(look))].filter((id) => !this.#records.has(id) && !this.#asked.has(id));
      if (!missing.length) return;
      for (const id of missing) this.#asked.add(id);
      try { for (const record of await fetchSpells(missing)) this.#records.set(record.id, record); }
      catch (error) { for (const id of missing) this.#asked.delete(id); throw error; }
    };
    this.want = (ids) => void want(ids).catch((error: unknown) => log("spell records", error));
    this.system = new SpellVisuals({
      // The recording's casts as packets (see the head of this file).
      session: { on: (opcode, handler) => this.#bus.on(opcode, handler as (packet: { payload: Uint8Array }) => void) },
      now: () => performance.now(),
      spell: (id) => this.#records.get(look(id)),
      vision: () => 0,
      want,
      tables: () => this.#tables,
      auras: () => [
        ...this.#units.filter((u) => u.shown && u.alive && u.auras.length).map((u) => [GUID_BASE + BigInt(u.id), u.auras] as [bigint, readonly number[]]),
        ...(this.#props?.auras() ?? []),
      ],
      areas: () => [...(this.#props?.areas() ?? [])],
      links: () => linkGuids(this.#links),
      place: (g) => { const u = this.#units.find((each) => guid(each.id) === g); return u && { x: u.x, y: u.y, z: u.z ?? this.ground(u.x, u.y), facing: u.facing }; },
      began: (kit) => this.began(kit),
      untinted: (g) => this.#units.some((u) => u.untinted && guid(u.id) === g),
      log,
    });
  }

  /** Asks for spell records ahead (an aura's state kit is looked up only once its record is there). */
  readonly want: (ids: number[]) => void;

  /** The moment's units, what stands about them and the run; no units and no run under the 2D map, which draws its own. */
  show(units: readonly UnitAt[], props: Props, run?: FrameRun): void {
    this.#units = units;
    this.#props = props;
    this.#links = run?.links ?? [];
    this.#difficulty = run?.difficulty;
    if (run) {
      this.#expect(run.events);
      this.#weapons.read(run.events, firstAfter(run.events, run.t));
    }
    this.#casts(run);
    const spells = new Set<number>();
    for (const u of units) for (const spell of u.auras) spells.add(spell);
    for (const [, auras] of props.auras()) for (const spell of auras) spells.add(spell);
    for (const area of props.areas()) spells.add(area.spellId);
    for (const link of this.#links) spells.add(link.spell);
    this.want([...spells]);
  }

  /** The run whose spells have been told of, and how many of its events. */
  #told: { events: readonly StreamEvent[]; count: number } | undefined;

  /** Tells the visual system which spells the run shows, so that their models are there when their moment comes. */
  #expect(events: readonly StreamEvent[]): void {
    const from = this.#told?.events === events ? this.#told.count : 0;
    if (from >= events.length) return;
    const spells = new Set<number>();
    for (let i = from; i < events.length; i++) {
      const event = events[i]!;
      if (event.e === "spell" || event.e === "cast" || event.e === "damage" || event.e === "heal" || (event.e === "aura" && event.on)) spells.add(event.spell);
    }
    this.#told = { events, count: events.length };
    this.system.expect(spells);
  }

  /** The weapons a unit drew last by the moment shown. */
  weaponsOf(unit: bigint): number | undefined { return this.#weapons.of(Number(unit - GUID_BASE)); }

  /** Whether a unit's cast is a channel by now, which its own kit shows (a link), not the one of a cast with a cast time. */
  #channels(unit: number, spell: number): boolean { return this.#links.some((l) => l.kit === "channel" && l.from === unit && l.spell === spell); }

  /** The gos the timeline ran over since the last moment, then the held casts brought to this one. */
  #casts(run: FrameRun | undefined): void {
    const last = this.#lastT;
    this.#lastT = run ? run.t : null;
    if (run && (last === null || run.t < last || run.t - last > GO_STEP)) this.#fly(run);
    if (run && last !== null && run.t > last && run.t - last <= GO_STEP) {
      const from = firstAfter(run.events, last), to = firstAfter(run.events, run.t);
      const gos = playGos(run.events, from, to, this.#bus, this.system, guid, this.ground);
      playSwings(run.events, from, to, guid, this.swing);
      this.gestures(run.events, from, to);
      // A go ends its caster's cast (SpellVisuals releases the precast kit).
      for (const go of gos) if (this.#held.get(guid(go.unit)) === go.spell) this.#held.delete(guid(go.unit));
    } else if (run && last !== null && run.t !== last) this.jumped(run.events, firstAfter(run.events, run.t));
    const casts = new Map<bigint, number>();
    if (run) for (const cast of castsAt(run.events, run.t, () => true, [])) if (cast.ms > 0 && !this.#channels(cast.unit, cast.spell)) casts.set(guid(cast.unit), cast.spell);
    for (const [caster, spell] of this.#held) {
      if (casts.get(caster) === spell) continue;
      this.#bus.failed(caster, spell);
      this.#held.delete(caster);
    }
    for (const [caster, spell] of casts) {
      if (this.#held.get(caster) === spell) continue;
      this.want([spell]);
      this.#bus.start(caster, spell, 1);
      this.#held.set(caster, spell);
    }
  }

  /** The missiles in the air at a moment the timeline jumped to. */
  #fly({ events, t }: FrameRun): void {
    this.#drawn = { at: performance.now(), t };
    this.system.jump((ago) => {
      for (let i = firstAfter(events, t - FLIGHT), next; i < events.length && events[i]!.t <= t; i = next) {
        next = firstAfter(events, events[i]!.t);
        ago(t - events[i]!.t);
        playGos(events, i, next, this.#bus, this.system, guid, this.ground, true);
      }
    });
  }

  /** Once a frame, before the world is drawn. */
  update(): void {
    const at = performance.now(), t = this.#lastT;
    if (t !== null) {
      if (this.#drawn) this.system.hold(at - this.#drawn.at - (t - this.#drawn.t));
      this.#drawn = { at, t };
    }
    this.system.update();
  }
}

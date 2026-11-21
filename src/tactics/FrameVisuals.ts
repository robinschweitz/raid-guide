// The 3D view's spell effects (spec §6, the step after plan 2): the client's own visual system
// (world/SpellVisuals.ts) fed from the recorded run at the timeline's moment, as the training page's
// Visuals feeds it from the live engine. Only what is a state at a moment can be scrubbed:
// - auras' state kits, from the units' auras in the frame (Bone Storm's state kit whirls him for the
//   whole storm; the Impaled aura's kit on a pinned player);
// - the Coldflame patches' ground effects (their dynamic objects' area kits), one per patch id;
// - a cast with a cast time is a state too: its precast kit is held while the moment lies inside the
//   cast (SMSG_SPELL_START), and released when it leaves it without the go (SMSG_SPELL_FAILED_OTHER).
// A go (the cast and impact kits, SMSG_SPELL_GO) belongs to a moment, not a state: it plays when the
// timeline runs over it, playing or dragged forward in small steps (up to GO_STEP), not after a jump.
// The kits play on wall time, so a whirl keeps turning while the timeline is paused.

import { SpellVisuals } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { MARROWGAR } from "../engine/bosses/marrowgar/script.ts";
import type { Frame } from "../engine/recording.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { PacketBus } from "../training/castPackets.ts";
import { castsAt } from "./casts.ts";
import { GUID_BASE } from "../training/unitObject.ts";
import type { UnitAt } from "./frameUnits.ts";

/** The patches' dynamic object GUIDs (apart from the units'), as the training page's Visuals has them. */
const AREA_BASE = 0x8000_0000n;
/** The longest forward step of the timeline whose gos still play (ms): a frame of play or a slow drag, not a jump. */
const GO_STEP = 1000;
const guid = (id: number): bigint => GUID_BASE + BigInt(id);

/** The run at the moment shown: its events and the moment (ms). */
export interface FrameRun { events: readonly StreamEvent[]; t: number }

export interface SpellRecordLike { id: number; visual: number; speed: number; auraVision: number }

export class FrameVisuals {
  readonly system: SpellVisuals;
  readonly #records = new Map<number, SpellRecordLike>();
  #tables: SpellVisualTables | undefined;
  #units: readonly UnitAt[] = [];
  #patches: Frame["patches"] = [];
  readonly #bus = new PacketBus();
  /** The casts whose precast kit is held: caster → spell. */
  readonly #held = new Map<bigint, number>();
  /** The moment last shown (null: none, or the view was off). */
  #lastT: number | null = null;
  /** The floor height under a point (the view's ground; set by WorldMap from the room before any draw). */
  ground: (x: number, y: number) => number = () => { throw new Error("FrameVisuals.ground is set by WorldMap"); };

  constructor(read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void) {
    void SpellVisualTables.load(read).then((tables) => { this.#tables = tables; }, (error: unknown) => log("spell visual tables", error));
    const want = async (ids: number[]) => {
      const missing = ids.filter((id) => !this.#records.has(id));
      if (!missing.length) return;
      for (const record of await fetchSpells(missing)) this.#records.set(record.id, record);
    };
    this.want = (ids) => void want(ids).catch((error: unknown) => log("spell records", error));
    this.system = new SpellVisuals({
      // The recording's casts as packets (see the head of this file).
      session: { on: (opcode, handler) => this.#bus.on(opcode, handler as (packet: { payload: Uint8Array }) => void) },
      now: () => performance.now(),
      spell: (id) => this.#records.get(id),
      vision: () => 0,
      want,
      tables: () => this.#tables,
      auras: () => this.#units.filter((u) => u.shown && u.alive && u.auras.length).map((u) => [GUID_BASE + BigInt(u.id), u.auras] as [bigint, readonly number[]]),
      areas: () => this.#patches.map((p) => ({ guid: AREA_BASE + BigInt(p.id), spellId: MARROWGAR.spells.coldflameDamage, position: { x: p.x, y: p.y, z: this.ground(p.x, p.y), facing: 0 } })),
      log,
    });
  }

  /** Asks for spell records ahead (an aura's state kit is looked up only once its record is there). */
  readonly want: (ids: number[]) => void;

  /** The moment's units, patches and run; none when the 3D view is off (their effects end). */
  show(units: readonly UnitAt[], patches: Frame["patches"], run?: FrameRun): void {
    this.#units = units;
    this.#patches = patches;
    this.#casts(run);
    const spells = new Set<number>();
    for (const u of units) for (const spell of u.auras) spells.add(spell);
    if (patches.length) spells.add(MARROWGAR.spells.coldflameDamage);
    this.want([...spells]);
  }

  /** The gos the timeline ran over since the last moment, then the held casts brought to this one. */
  #casts(run: FrameRun | undefined): void {
    const last = this.#lastT;
    this.#lastT = run ? run.t : null;
    if (run && last !== null && run.t > last && run.t - last <= GO_STEP) {
      for (const ev of run.events) {
        if (ev.t <= last) continue;
        if (ev.t > run.t) break;
        if (ev.e !== "spell") continue;
        this.want([ev.spell]);
        const at = ev.at && { x: ev.at.x, y: ev.at.y, z: this.ground(ev.at.x, ev.at.y) };
        this.#bus.go(guid(ev.unit), ev.spell, ev.target === null ? null : guid(ev.target), at);
        // A go ends its caster's cast (SpellVisuals releases the precast kit).
        if (this.#held.get(guid(ev.unit)) === ev.spell) this.#held.delete(guid(ev.unit));
      }
    }
    const now = new Map<bigint, number>();
    if (run) for (const cast of castsAt(run.events, run.t, () => true, [])) if (cast.ms > 0) now.set(guid(cast.unit), cast.spell);
    for (const [caster, spell] of this.#held) {
      if (now.get(caster) === spell) continue;
      this.#bus.failed(caster, spell);
      this.#held.delete(caster);
    }
    for (const [caster, spell] of now) {
      if (this.#held.get(caster) === spell) continue;
      this.want([spell]);
      this.#bus.start(caster, spell, 1);
      this.#held.set(caster, spell);
    }
  }

  /** Once a frame, before the world is drawn. */
  update(): void { this.system.update(); }
}

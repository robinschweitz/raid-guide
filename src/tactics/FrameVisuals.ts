// The 3D view's spell effects (spec §6, the step after plan 2): the client's own visual system
// (world/SpellVisuals.ts) fed from the recorded run at the timeline's moment, as the training page's
// Visuals feeds it from the live engine. Only what is a state at a moment can be scrubbed:
// - auras' state kits, from the units' auras in the frame (Bone Storm's state kit whirls him for the
//   whole storm; the Impaled aura's kit on a pinned player);
// - the Coldflame patches' ground effects (their dynamic objects' area kits), one per patch id.
// One-shot cast effects (a cast's start and go) belong to a moment in time, not a state, and are left
// out. The kits play on wall time, so a whirl keeps turning while the timeline is paused.

import { SpellVisuals } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { MARROWGAR } from "../engine/bosses/marrowgar.ts";
import type { Frame } from "../engine/recording.ts";
import { GUID_BASE } from "../training/unitObject.ts";
import type { UnitAt } from "./frameUnits.ts";

/** The patches' dynamic object GUIDs (apart from the units'), as the training page's Visuals has them. */
const AREA_BASE = 0x8000_0000n;

export interface SpellRecordLike { id: number; visual: number; speed: number; auraVision: number }

export class FrameVisuals {
  readonly system: SpellVisuals;
  readonly #records = new Map<number, SpellRecordLike>();
  #tables: SpellVisualTables | undefined;
  #units: readonly UnitAt[] = [];
  #patches: Frame["patches"] = [];
  /** The floor height under a point (the view's ground). */
  ground: (x: number, y: number) => number = () => 42;

  constructor(read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void) {
    void SpellVisualTables.load(read).then((tables) => { this.#tables = tables; }, (error: unknown) => log("spell visual tables", error));
    const want = async (ids: number[]) => {
      const missing = ids.filter((id) => !this.#records.has(id));
      if (!missing.length) return;
      for (const record of await fetchSpells(missing)) this.#records.set(record.id, record);
    };
    this.want = (ids) => void want(ids).catch((error: unknown) => log("spell records", error));
    this.system = new SpellVisuals({
      // No packets: casts are not replayed (see the head of this file).
      session: { on: () => () => {} },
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

  /** The moment's units and patches; none when the 3D view is off (their effects end). */
  show(units: readonly UnitAt[], patches: Frame["patches"]): void {
    this.#units = units;
    this.#patches = patches;
    const spells = new Set<number>();
    for (const u of units) for (const spell of u.auras) spells.add(spell);
    if (patches.length) spells.add(MARROWGAR.spells.coldflameDamage);
    this.want([...spells]);
  }

  /** Once a frame, before the world is drawn. */
  update(): void { this.system.update(); }
}

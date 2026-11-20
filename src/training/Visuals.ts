// The client's own spell visuals (SpellVisuals.ts: kits, missiles, state kit animations) fed from the
// engine's stream: a cast's start and go become the SMSG_SPELL_START / SMSG_SPELL_GO the system reads,
// auras come from the engine units (Bone Storm's state kit 6464 whirls him for the whole storm), and the
// Coldflame patches and Death and Decay are its ground effects (the dynamic objects' visuals).

import { SpellVisuals } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { PacketWriter } from "../net/PacketWriter.ts";
import { OPCODES } from "../generated/protocol.ts";
import type { World } from "../engine/types.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { MARROWGAR } from "../engine/bosses/marrowgar.ts";

const GUID_BASE = 0x1000n;
const AREA_BASE = 0x8000_0000n;
const guid = (id: number) => GUID_BASE + BigInt(id);
/** TARGET_FLAG_UNIT, for a go with a target. */
const TARGET_UNIT = 0x2;

interface SpellRecordLike { id: number; visual: number; speed: number; auraVision: number }

export class Visuals {
  readonly system: SpellVisuals;
  readonly #handlers = new Map<number, ((packet: { payload: Uint8Array }) => void)[]>();
  readonly #records = new Map<number, SpellRecordLike>();
  #tables: SpellVisualTables | undefined;
  #seen = 0;
  readonly #world: World;

  constructor(world: World, read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void) {
    this.#world = world;
    void SpellVisualTables.load(read).then((tables) => { this.#tables = tables; }, (error: unknown) => log("spell visual tables", error));
    const want = async (ids: number[]) => {
      const missing = ids.filter((id) => !this.#records.has(id));
      if (!missing.length) return;
      for (const record of await fetchSpells(missing)) this.#records.set(record.id, record);
    };
    this.system = new SpellVisuals({
      session: { on: (opcode, handler) => { const list = this.#handlers.get(opcode) ?? []; list.push(handler as (packet: { payload: Uint8Array }) => void); this.#handlers.set(opcode, list); return () => {}; } },
      now: () => performance.now(),
      spell: (id) => this.#records.get(id),
      vision: () => 0,
      want,
      tables: () => this.#tables,
      auras: () => world.units.filter((u) => u.alive && u.auras.length).map((u) => [guid(u.id), u.auras.map((a) => a.spell)] as [bigint, number[]]),
      areas: () => world.units
        .filter((u) => u.alive && u.kind === "coldflame" && u.ai.patch)
        .map((u) => ({ guid: AREA_BASE + BigInt(u.id), spellId: MARROWGAR.spells.coldflameDamage, position: { x: u.pos.x, y: u.pos.y, z: 42, facing: u.facing } })),
      log,
    });
  }

  /** Takes the stream's casts since the last call into the visual system. */
  sync(ground: (x: number, y: number) => number): void {
    const events = this.#world.events;
    for (; this.#seen < events.length; this.#seen++) this.#apply(events[this.#seen]!, ground);
    this.system.update();
  }

  #emit(opcode: number, payload: Uint8Array): void {
    for (const handler of this.#handlers.get(opcode) ?? []) handler({ payload });
  }

  #apply(event: StreamEvent, ground: (x: number, y: number) => number): void {
    if (event.e === "cast" && event.ms > 0) {
      // SMSG_SPELL_START: caster item, caster, cast count, spell, flags, cast time.
      this.#emit(OPCODES.SMSG_SPELL_START, new PacketWriter().packedGuid(guid(event.unit)).packedGuid(guid(event.unit)).u8(0).u32(event.spell).u32(0).i32(event.ms).u32(0).toUint8Array());
    } else if (event.e === "spell") {
      // SMSG_SPELL_GO: caster item, caster, cast count, spell, flags, time, hits, misses, targets.
      const writer = new PacketWriter().packedGuid(guid(event.unit)).packedGuid(guid(event.unit)).u8(0).u32(event.spell).u32(0).u32(0);
      if (event.target !== null) writer.u8(1).u64(guid(event.target)); else writer.u8(0);
      writer.u8(0);
      if (event.target !== null) writer.u32(TARGET_UNIT).packedGuid(guid(event.target));
      else if (event.at) writer.u32(0x40).packedGuid(0n).f32(event.at.x).f32(event.at.y).f32(ground(event.at.x, event.at.y));
      else writer.u32(0);
      this.#emit(OPCODES.SMSG_SPELL_GO, writer.toUint8Array());
    }
  }
}

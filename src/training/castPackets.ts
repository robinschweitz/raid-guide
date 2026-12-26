// The engine's casts as the packets the client's spell visual system (world/SpellVisuals.ts) reads, for
// the training page (Visuals.ts, from the live stream) and the tactics editor's 3D view
// (tactics/FrameVisuals.ts, from a recording): a cast's start (SMSG_SPELL_START, the precast kit held),
// its go (SMSG_SPELL_GO, the cast and impact kits) and a cast that stops without going off
// (SMSG_SPELL_FAILED_OTHER, the precast kit released). A small bus stands in for the session.

import { PacketWriter } from "../net/PacketWriter.ts";
import { OPCODES } from "../generated/protocol.ts";

/** TARGET_FLAG_UNIT, for a go with a target; TARGET_FLAG_DEST_LOCATION for one at a point. */
const TARGET_UNIT = 0x2;
const TARGET_DEST = 0x40;

type Handler = (packet: { payload: Uint8Array }) => void;

/** The packets' session: SpellVisuals subscribes, the feeder emits. */
export class PacketBus {
  readonly #handlers = new Map<number, Handler[]>();
  on(opcode: number, handler: Handler): () => void {
    const list = this.#handlers.get(opcode) ?? [];
    list.push(handler);
    this.#handlers.set(opcode, list);
    return () => { list.splice(list.indexOf(handler), 1); };
  }
  emit(opcode: number, payload: Uint8Array): void {
    for (const handler of this.#handlers.get(opcode) ?? []) handler({ payload });
  }

  /** SMSG_SPELL_START: caster item, caster, cast count, spell, flags, cast time, target flags. */
  start(caster: bigint, spell: number, ms: number): void {
    this.emit(OPCODES.SMSG_SPELL_START, new PacketWriter().packedGuid(caster).packedGuid(caster).u8(0).u32(spell).u32(0).i32(ms).u32(0).toUint8Array());
  }

  /** SMSG_SPELL_GO: caster item, caster, cast count, spell, flags, time, hits, misses, targets. */
  go(caster: bigint, spell: number, targets: readonly bigint[], at: { x: number; y: number; z: number } | undefined): void {
    const writer = new PacketWriter().packedGuid(caster).packedGuid(caster).u8(0).u32(spell).u32(0).u32(0);
    writer.u8(targets.length);
    for (const target of targets) writer.u64(target);
    writer.u8(0);
    if (targets.length > 0) writer.u32(TARGET_UNIT).packedGuid(targets[0]!);
    else if (at) writer.u32(TARGET_DEST).packedGuid(0n).f32(at.x).f32(at.y).f32(at.z);
    else writer.u32(0);
    this.emit(OPCODES.SMSG_SPELL_GO, writer.toUint8Array());
  }

  /** SMSG_SPELL_FAILED_OTHER: caster, cast count, spell (as SpellVisuals reads it). */
  failed(caster: bigint, spell: number): void {
    this.emit(OPCODES.SMSG_SPELL_FAILED_OTHER, new PacketWriter().packedGuid(caster).u8(0).u32(spell).u8(0).toUint8Array());
  }
}

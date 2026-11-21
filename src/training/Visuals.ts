// The client's own spell visuals (SpellVisuals.ts: kits, missiles, state kit animations) fed from the
// engine's stream: a cast's start and go become the SMSG_SPELL_START / SMSG_SPELL_GO the system reads,
// auras come from the engine units (Bone Storm's state kit 6464 whirls him for the whole storm), and the
// Coldflame patches and Death and Decay are its ground effects (the dynamic objects' visuals).

import { inWorld } from "../engine/world.ts";
import { SpellVisuals } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { PacketBus } from "./castPackets.ts";
import type { World } from "../engine/types.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { MARROWGAR } from "../engine/bosses/marrowgar/script.ts";

const GUID_BASE = 0x1000n;
const AREA_BASE = 0x8000_0000n;
const guid = (id: number) => GUID_BASE + BigInt(id);

interface SpellRecordLike { id: number; visual: number; speed: number; auraVision: number }

export class Visuals {
  readonly system: SpellVisuals;
  readonly #bus = new PacketBus();
  readonly #records = new Map<number, SpellRecordLike>();
  #tables: SpellVisualTables | undefined;
  #seen = 0;
  /** The room's floor under a point, as the last sync gave it (the areas stand on it). */
  #ground: (x: number, y: number) => number = () => { throw new Error("Visuals.sync sets the floor before any area is drawn"); };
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
      session: { on: (opcode, handler) => this.#bus.on(opcode, handler as (packet: { payload: Uint8Array }) => void) },
      now: () => performance.now(),
      spell: (id) => this.#records.get(id),
      vision: () => 0,
      want,
      tables: () => this.#tables,
      auras: () => inWorld(world).filter((u) => u.alive && u.auras.length).map((u) => [guid(u.id), u.auras.map((a) => a.spell)] as [bigint, number[]]),
      areas: () => world.units
        .filter((u) => u.alive && u.kind === "coldflame" && u.ai.patch)
        .map((u) => ({ guid: AREA_BASE + BigInt(u.id), spellId: MARROWGAR.spells.coldflameDamage, position: { x: u.pos.x, y: u.pos.y, z: this.#ground(u.pos.x, u.pos.y), facing: u.facing } })),
      log,
    });
  }

  /** Takes the stream's casts since the last call into the visual system. */
  sync(ground: (x: number, y: number) => number): void {
    this.#ground = ground;
    const events = this.#world.events;
    for (; this.#seen < events.length; this.#seen++) this.#apply(events[this.#seen]!, ground);
    this.system.update();
  }

  #apply(event: StreamEvent, ground: (x: number, y: number) => number): void {
    if (event.e === "cast" && event.ms > 0) this.#bus.start(guid(event.unit), event.spell, event.ms);
    else if (event.e === "spell") {
      const at = event.at && { x: event.at.x, y: event.at.y, z: ground(event.at.x, event.at.y) };
      this.#bus.go(guid(event.unit), event.spell, event.target === null ? null : guid(event.target), at);
    }
  }
}

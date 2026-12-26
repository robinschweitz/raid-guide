// The client's own spell visuals (SpellVisuals.ts: kits, missiles, state kit animations) fed from the
// engine's stream: a cast's start and go become the SMSG_SPELL_START / SMSG_SPELL_GO the system reads,
// auras come from the engine units (Bone Storm's state kit 6464 whirls him for the whole storm), and the
// what stands on the floor and in the room comes from props.ts.

import { inWorld } from "../engine/world.ts";
import { SpellVisuals } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { PacketBus } from "./castPackets.ts";
import type { World } from "../engine/types.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { BossModule } from "../engine/boss.ts";
import type { Props } from "./props.ts";

const GUID_BASE = 0x1000n;
const guid = (id: number) => GUID_BASE + BigInt(id);

interface SpellRecordLike { id: number; visual: number; speed: number; auraVision: number }

export class Visuals {
  readonly system: SpellVisuals;
  readonly #bus = new PacketBus();
  readonly #records = new Map<number, SpellRecordLike>();
  #tables: SpellVisualTables | undefined;
  #seen = 0;
  /** The room's floor under a point, as the last sync gave it (the areas stand on it). */
  readonly #world: World;

  constructor(world: World, module: BossModule, props: Props, read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void) {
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
      auras: () => [
        ...inWorld(world).filter((u) => u.alive && (u.auras.length || module.units[u.kind]?.auras))
          .map((u) => [guid(u.id), [...(module.units[u.kind]?.auras ?? []), ...u.auras.map((a) => a.spell)]] as [bigint, readonly number[]]),
        ...props.auras(),
      ],
      areas: () => [...props.areas()],
      log,
    });
  }

  /** Takes the stream's casts since the last call into the visual system. */
  sync(ground: (x: number, y: number) => number): void {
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

// The client's own spell visuals (SpellVisuals.ts: kits, missiles, state kit animations) fed from the
// engine's stream: a cast's start and go become the SMSG_SPELL_START / SMSG_SPELL_GO the system reads,
// auras come from the engine units (Bone Storm's state kit 6464 whirls him for the whole storm), and the
// what stands on the floor and in the room comes from props.ts.

import { inWorld } from "../engine/world.ts";
import { SpellVisuals, type ActiveKit, type VisualSpell } from "../world/SpellVisuals.ts";
import { SpellVisualTables } from "../data/SpellVisualTables.ts";
import { PacketBus } from "./castPackets.ts";
import { playGos } from "./gos.ts";
import { playSwings } from "./swings.ts";
import type { Gestures } from "./gestures.ts";
import type { Swing } from "../world3d/MeleeAnimation.ts";
import { withForm } from "./shapes.ts";
import { looksLike } from "./spellLooks.ts";
import { untinted } from "./creatureFlags.ts";
import type { Unit, World } from "../engine/types.ts";
import { KITS, specKeyOf } from "../engine/character/specs.ts";
import { companionEntry, isCompanion } from "../engine/companions.ts";
import { companionDef } from "./companions.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { BossModule } from "../engine/boss.ts";
import { linkGuids, type Props } from "./props.ts";
import { WeaponsDrawn } from "./weaponsDrawn.ts";
import { linksOf } from "../engine/links.ts";

const GUID_BASE = 0x1000n;
const guid = (id: number) => GUID_BASE + BigInt(id);

export interface SpellRecordLike extends VisualSpell { id: number; attributes?: number }

export class Visuals {
  readonly system: SpellVisuals;
  readonly #bus = new PacketBus();
  readonly #records = new Map<number, SpellRecordLike>();
  readonly #weapons = new WeaponsDrawn((spell) => this.#records.get(spell)?.attributes);
  /** The spells asked of the gateway (one whose request failed is asked again). */
  readonly #asked = new Set<number>();
  #tables: SpellVisualTables | undefined;
  #seen = 0;
  /** The room's floor under a point, as the last sync gave it (the areas stand on it). */
  readonly #world: World;
  readonly #module: BossModule;

  #ground: (x: number, y: number) => number = () => 0;

  constructor(world: World, module: BossModule, props: Props, read: (path: string) => Promise<Uint8Array | undefined>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>, log: (message: string, error?: unknown) => void, began?: (kit: ActiveKit) => void) {
    this.#world = world;
    this.#module = module;
    void SpellVisualTables.load(read).then((tables) => { this.#tables = tables; }, (error: unknown) => log("spell visual tables", error));
    const look = (id: number): number => looksLike(id, world.difficulty);
    const defOf = (u: Unit) => (isCompanion(u) ? companionDef(companionEntry(u), u.id, world.units[u.owner!]!) : module.units[u.kind]);
    const want = async (ids: number[]) => {
      // Asked once: the frames ask again until an answer is there, and of some spells the gateway has no record (61988, 34084).
      const missing = [...new Set(ids.map(look))].filter((id) => !this.#records.has(id) && !this.#asked.has(id));
      if (!missing.length) return;
      for (const id of missing) this.#asked.add(id);
      try { for (const record of await fetchSpells(missing)) this.#records.set(record.id, record); }
      catch (error) { for (const id of missing) this.#asked.delete(id); throw error; }
    };
    this.system = new SpellVisuals({
      session: { on: (opcode, handler) => this.#bus.on(opcode, handler as (packet: { payload: Uint8Array }) => void) },
      now: () => performance.now(),
      spell: (id) => this.#records.get(look(id)),
      vision: () => 0,
      want,
      tables: () => this.#tables,
      auras: () => [
        ...inWorld(world).filter((u) => u.alive).map((u) => [guid(u.id), [...(defOf(u)?.auras ?? []), ...withForm(u.auras.map((a) => a.spell), u.sheet?.form)]] as [bigint, readonly number[]]).filter(([, auras]) => auras.length),
        ...props.auras(),
      ],
      areas: () => [...props.areas()],
      links: () => linkGuids(linksOf(world)),
      place: (g) => { const u = world.units[Number(g - GUID_BASE)]; return u && { x: u.pos.x, y: u.pos.y, z: u.z ?? this.#ground(u.pos.x, u.pos.y), facing: u.facing }; },
      ...(began ? { began } : {}),
      untinted: (g) => { const unit = world.units[Number(g - GUID_BASE)]; return unit !== undefined && untinted(module.units[unit.kind]?.entry); },
      log,
    });
  }

  /** Takes the stream's casts since the last call into the visual system, and its white swings to the view. */
  sync(ground: (x: number, y: number) => number, swing: (attacker: bigint, swing: Swing) => void, gestures: Gestures): void {
    this.#ground = ground;
    const events = this.#world.events, from = this.#seen;
    // The gos first: a cast begun again in the same frame must not be released by the one before it.
    playGos(events, from, events.length, this.#bus, this.system, guid, ground);
    playSwings(events, from, events.length, guid, swing);
    this.#weapons.read(events, events.length);
    const module = this.#module;
    gestures.take(events, from, events.length, guid, module.texts.yells, (id) => module.units[this.#world.units[id]!.kind]?.entry, performance.now());
    for (; this.#seen < events.length; this.#seen++) this.#start(events[this.#seen]!);
    this.system.update();
  }

  /** Tells the visual system which spells the attempt can show, so that their models are there when they are first cast. */
  expect(spells: Iterable<number>): void { this.system.expect(spells); }

  /** The weapons a unit drew last. */
  weaponsOf(unit: bigint): number | undefined { return this.#weapons.of(Number(unit - GUID_BASE)); }

  #start(event: StreamEvent): void {
    // A channel's start (after its go) is no cast with a cast time: it shows as a link while it holds.
    const channel = event.e === "cast" && linksOf(this.#world).some((l) => l.kit === "channel" && l.from === event.unit && l.spell === event.spell);
    if (event.e === "cast" && event.ms > 0 && !channel) this.#bus.start(guid(event.unit), event.spell, event.ms);
  }
}

/** The spells a fight may show, for their models to load ahead: the boss's and every player's kit (a pet has a sheet, but no kit). */
export function spellsAhead(world: World, boss: Readonly<Record<string, number>>): number[] {
  return [...Object.values(boss), ...world.units.flatMap((u) => (u?.kind === "player" && u.cls && u.role ? KITS[specKeyOf(u)] ?? [] : []))];
}

// What the views draw besides the fight's own units, for the tactics editor (its frames) and the training page (its live world):
// - what stands where a spell burns (BossModule.stands): the helper creature whose auras draw the effect; a zone whose spell has none is the
//   spell's own ground effect (its area kit), as the players' areas are (engine/grounds.ts);
// - the room's objects (RoomDef.objects) in their state: game objects, creatures that look on, buildings.
// They are the client's world objects under GUIDs of their own, so the 3D renderer and the spell visuals treat them as any other.

import type { BossModule, Link, Mark, RealmDef, RoomDef, SkyLight } from "../engine/boss.ts";
import type { Ground } from "../engine/grounds.ts";
import type { Link as VisualLink } from "../world/SpellVisuals.ts";
import type { WorldObject } from "../world/WorldState.ts";
import { TYPE_ID } from "../world/WorldState.ts";
import { arm } from "./creatureWeapons.ts";
import { airborne, GUID_BASE, GAMEOBJECT_BYTES_1, GAMEOBJECT_DISPLAYID, setAirborne, setSize } from "./unitObject.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";

/** The zones' ground effects, the props and the room's objects, each apart from the units (GUID_BASE 0x1000). */
const AREA_BASE = 0x8000_0000n, PROP_BASE = 0x9000_0000n, ROOM_BASE = 0xa000_0000n, GROUND_BASE = 0x100_0000_0000n;

/** The engine's links with the views' GUIDs for their ends: units, or what stands at zone marks. */
export const linkGuids = (links: readonly Link[]): VisualLink[] => links.map((link) => {
  const guid = (id: number): bigint => (link.zones ? PROP_BASE : GUID_BASE) + BigInt(id);
  return { from: guid(link.from), to: link.to.map(guid), spellId: link.spell, kit: link.kit };
});

/** What lies on the floor: a spell's own ground effect. */
type PropAreas = readonly { guid: bigint; spellId: number; position: { x: number; y: number; z: number; facing: number }; radius: number; caster?: bigint }[];
type ZoneMark = Extract<Mark, { kind: "zone" }>;
type Building = NonNullable<RoomDef["buildings"]>[number];


/** Whether something in these phases, at this place, is seen in this realm (absent: the room's own, the ordinary phase). */
export function inRealm(realm: RealmDef | undefined, realms: readonly RealmDef[] | undefined, phase: number | undefined, x: number, y: number): boolean {
  if (phase !== undefined && (phase & (realm?.phase ?? 1)) === 0) return false;
  const inside = (r: RealmDef): boolean => Math.hypot(x - r.at!.x, y - r.at!.y) <= (r.reach ?? 100);
  return realm?.at ? inside(realm) : !realms?.some((r) => r.at && inside(r));
}

/** The place of the fight a unit is in; none: the room's first. */
export const realmOf = (module: BossModule, unit: { phase?: number } | undefined): RealmDef | undefined =>
  module.realms?.find((r) => ((r.phase ?? 1) & (unit?.phase ?? 1)) !== 0) ?? module.realms?.[0];

export class Props {
  readonly #kept = new Map<bigint, WorldObject>();
  #shown: WorldObject[] = [];
  #auras: [bigint, readonly number[]][] = [];
  #areas: { guid: bigint; spellId: number; position: { x: number; y: number; z: number; facing: number }; radius: number; caster?: bigint }[] = [];
  #buildings: readonly Building[] = [];
  #buildingsKey = "";

  /** Whether a changed size shows over the client's 2 s (UnitRenderer.ts): not while the editor stands. */
  #smooth = true;

  /** Takes the moment: the marks, the objects' states (the frame's or the live world's), and the floor's height under a point. */
  update(module: BossModule, marks: readonly Mark[], states: readonly number[] | undefined, ground: (x: number, y: number) => number, realm?: RealmDef, smooth = true, grounds: readonly Ground[] = []): void {
    this.#smooth = smooth;
    this.#shown = [];
    this.#auras = [];
    this.#areas = [];
    for (const z of marks) if (z.kind === "zone" && inRealm(realm, module.realms, z.phase, z.x, z.y)) this.#zone(module, z, ground);
    // The players' own ground effects (their dynamic objects).
    for (const g of grounds) if (inRealm(realm, module.realms, g.phase, g.x, g.y))
      this.#areas.push({ guid: GROUND_BASE + BigInt(g.id), spellId: g.spell, position: { x: g.x, y: g.y, z: g.z ?? ground(g.x, g.y), facing: 0 }, radius: g.radius, caster: GUID_BASE + BigInt(g.caster) });
    const buildings: Building[] = [...(module.room.buildings ?? [])];
    let key = "";
    module.room.objects?.forEach((o, i) => {
      const state = states?.[i] ?? -1;
      if (state < 0) return;
      const [x, y, z] = o.pos;
      if (o.model !== undefined) { buildings.push({ model: o.model, pos: o.pos, facing: o.facing }); key += `${i},`; return; }
      if (!inRealm(realm, module.realms, o.phase ?? 1, x, y)) return;
      const object = this.#object(ROOM_BASE + BigInt(i), o.creature === undefined ? TYPE_ID.gameObject : TYPE_ID.unit, o.entry, o.display ?? o.creature!, { x, y, z, facing: o.facing }, o.size ?? 1);
      if (o.creature === undefined) object.fields.set(GAMEOBJECT_BYTES_1, state);
      else setAirborne(object, airborne(z, ground(x, y)));
      if (o.creature !== undefined && o.auras?.[state]?.length) this.#auras.push([object.guid, o.auras[state]!]);
    });
    if (key !== this.#buildingsKey || this.#buildings.length !== buildings.length) { this.#buildingsKey = key; this.#buildings = buildings; }
    const live = new Set(this.#shown.map((o) => o.guid));
    for (const guid of this.#kept.keys()) if (!live.has(guid)) this.#kept.delete(guid);
  }

  clear(): void { this.#shown = []; this.#auras = []; this.#areas = []; this.#kept.clear(); }

  objects(): readonly WorldObject[] { return this.#shown; }
  auras(): readonly [bigint, readonly number[]][] { return this.#auras; }
  areas(): PropAreas { return this.#areas; }
  /** The buildings that stand now; the same array until one comes or goes. */
  buildings(): readonly Building[] { return this.#buildings; }

  #zone(module: BossModule, z: ZoneMark, ground: (x: number, y: number) => number): void {
    const position = { x: z.x, y: z.y, z: z.z ?? ground(z.x, z.y), facing: 0 };
    const stand = module.stands?.[z.spell];
    if (!stand) { this.#areas.push({ guid: AREA_BASE + BigInt(z.id), spellId: z.spell, position, radius: z.radius }); return; }
    const object = this.#object(PROP_BASE + BigInt(z.id), TYPE_ID.unit, stand.entry, stand.display, position, stand.size?.(z.radius) ?? 1);
    if (stand.aloft) setAirborne(object, true);
    if (stand.auras.length) this.#auras.push([object.guid, stand.auras]);
  }

  #object(guid: bigint, type: number, entry: number, display: number, position: { x: number; y: number; z: number; facing: number }, size: number): WorldObject {
    let object = this.#kept.get(guid);
    if (!object || object.type !== type) {
      object = { guid, type, fields: new Map([[O.OBJECT_FIELD_ENTRY, entry]]), position, path: undefined };
      if (type === TYPE_ID.unit) { object.fields.set(F.UNIT_FIELD_HEALTH, 1); object.fields.set(F.UNIT_FIELD_MAXHEALTH, 1); arm(object, entry); }
      this.#kept.set(guid, object);
    }
    object.position = position;
    object.fields.set(type === TYPE_ID.unit ? F.UNIT_FIELD_DISPLAYID : GAMEOBJECT_DISPLAYID, display);
    setSize(object, size, this.#smooth);
    this.#shown.push(object);
    return object;
  }
}

/** The lights over the map's own at a moment, and how far each has faded in (BossModule.skies). */
export const skiesAt = (skies: readonly SkyLight[] | undefined, t: number): { light: number; weight: number }[] =>
  (skies ?? []).map(({ light, from, fade }) => ({ light, weight: Math.max(0, Math.min(1, (t - from) / fade)) }));

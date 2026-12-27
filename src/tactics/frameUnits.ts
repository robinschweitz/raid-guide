// The recorded run at any moment, for the 3D view (spec §3.1): each unit between the two frames around
// t, its position linear, its facing on the shorter arc, its speed from the two frames' positions.
// Players and the boss always show (dead ones lie dead); a spike shows only while it stands (in the
// engine a despawned unit is "not alive" too, so a dead spike is gone, as on the 2D map).

import type { FrameUnit, Recording } from "../engine/recording.ts";
import { bossOf } from "../engine/bosses/index.ts";
import type { BossModule, RealmDef, UnitDef } from "../engine/boss.ts";
import type { Frame } from "../engine/recording.ts";
import { inRealm } from "../training/props.ts";
import { untinted } from "../training/creatureFlags.ts";
import { withForm } from "../training/shapes.ts";
import { companionDef, wearsOwner } from "../training/companions.ts";

export interface UnitAt {
  id: number;
  kind: FrameUnit["kind"];
  name: string;
  /** The player whose look it wears. */
  wears?: { name: string; cls: string | undefined };
  /** A player's pet, guardian or totem: its look (none when it wears its owner's). */
  companion?: UnitDef | undefined;
  slot: string | null;
  cls: string | undefined;
  x: number;
  y: number;
  /** Its height, when the recording has one for it (interpolated). */
  z?: number;
  /** How high over the floor it flies where the recording has no height for it. */
  lift?: number;
  /** How large it is (engine/size.ts); 1: as its display. */
  size: number;
  /** Its shapeshift form, when it has one. */
  form?: number;
  /** The phases it is in, when not the ordinary one. */
  phase?: number;
  facing: number;
  /** Yards per second between the two frames around the moment (0 standing). */
  speed: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Its auras' spells at the nearer frame, and when each runs out (null: never). */
  auras: readonly number[];
  auraEnds: readonly (number | null)[];
  /** Harmful spells leave its body's colour alone (training/creatureFlags.ts). */
  untinted: boolean;
  /** How a scene has it look. */
  shows?: FrameUnit["shows"];
  /** Whether the 3D view draws it at all. */
  shown: boolean;
}

/** Whether a unit is in this place of the fight (BossModule.realms). */
export const unitIn = (module: BossModule, realm: RealmDef | undefined, u: { kind: string; phase?: number; x: number; y: number }): boolean =>
  !module.realms || inRealm(realm, module.realms, u.phase ?? 1, u.x, u.y);

/** The frame with only what is in this place of the fight. */
export function frameIn(module: BossModule, realm: RealmDef | undefined, frame: Frame): Frame {
  if (!module.realms) return frame;
  return {
    ...frame, units: frame.units.filter((u) => unitIn(module, realm, u)),
    ...(frame.companions ? { companions: frame.companions.filter((u) => unitIn(module, realm, u)) } : {}),
    marks: frame.marks.filter((m) => (m.kind === "zone" ? inRealm(realm, module.realms, m.phase, m.x, m.y) : inRealm(realm, module.realms, m.phase, m.from.x, m.from.y))),
  };
}

const turn = (from: number, to: number, f: number): number => {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return from + d * f;
};

export function unitsAt(recording: Recording, t: number): UnitAt[] {
  const frames = recording.frames;
  if (frames.length === 0) return [];
  const step = frames[1] ? frames[1].t - frames[0]!.t : 250;
  const i = Math.max(0, Math.min(frames.length - 1, Math.floor((t - frames[0]!.t) / step)));
  const a = frames[i]!, b = frames[i + 1] ?? a;
  const f = b === a ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
  const later = new Map([...b.units, ...(b.companions ?? [])].map((u) => [u.id, u]));
  const defs = bossOf(recording.boss).units;
  const at = (u: FrameUnit, wears: number | undefined, def: UnitDef | undefined): UnitAt => {
    const v = later.get(u.id) ?? u;
    const moved = Math.hypot(v.x - u.x, v.y - u.y);
    const now = f < 0.5 ? u : v, worn = wears === undefined ? undefined : a.units.find((p) => p.id === wears);
    return {
      id: u.id, kind: u.kind, name: u.name, slot: u.slot, cls: u.cls, ...(worn ? { wears: { name: worn.name, cls: worn.cls } } : {}),
      x: u.x + (v.x - u.x) * f, y: u.y + (v.y - u.y) * f,
      ...(u.z !== undefined && v.z !== undefined ? { z: u.z + (v.z - u.z) * f } : {}),
      ...(u.lift !== undefined || v.lift !== undefined ? { lift: (u.lift ?? 0) + ((v.lift ?? 0) - (u.lift ?? 0)) * f } : {}),
      ...(now.phase !== undefined ? { phase: now.phase } : {}),
      facing: turn(u.facing, v.facing, f), size: now.size ?? 1,
      speed: b === a ? 0 : moved / ((b.t - a.t) / 1000),
      hp: now.hp, maxHp: now.maxHp, alive: now.alive, auras: def?.auras ? [...def.auras, ...now.auras] : withForm(now.auras, now.form), ...(now.form ? { form: now.form } : {}), auraEnds: now.auraEnds,
      untinted: untinted(def?.entry), ...(now.shows ? { shows: now.shows } : {}),
      shown: now.shows?.gone ? false : u.kind === "player" || def?.staysDead === true ? true : now.alive,
    };
  };
  return [
    ...a.units.map((u) => at(u, u.wears, defs[u.kind])),
    ...(a.companions ?? []).map((u) => {
      const owner = a.units.find((p) => p.id === u.owner)!, def = companionDef(u.entry, u.id, owner);
      return { ...at(u, wearsOwner(u.entry) ? u.owner : undefined, def), companion: def };
    }),
  ];
}

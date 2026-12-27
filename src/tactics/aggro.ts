// How far each boss notices the raid before the pull: whoever comes nearer pulls him (Creature::GetAggroRange, combat.ts aggroRange). Shown on
// the editor's maps until the fight begins.

import { isLord } from "../engine/boss.ts";
import { bossOf } from "../engine/bosses/index.ts";
import type { MapMoment } from "./MapSurface.ts";

/** A raid boss's level 83 against 80: 20 + 3 yd. */
const AGGRO = 23;

export function aggroRings(m: MapMoment): { x: number; y: number; radius: number }[] {
  if (!m.recording || !m.frame) return [];
  const module = bossOf(m.recording.boss), engaged = m.recording.summary.engaged;
  // One who comes in for the fight or attacks of himself after his talk is not pulled by coming near him.
  if (engaged !== null && m.t >= engaged || module.arrival || typeof module.intro === "object" && module.intro.attacks) return [];
  return m.frame.units.filter((u) => isLord(module, u.kind) && u.alive).map((u) => ({ x: u.x, y: u.y, radius: AGGRO }));
}

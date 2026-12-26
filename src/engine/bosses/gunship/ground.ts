// The two gunships' open decks, baked at 1 yd from their models (src/tactics/groundBake.ts; tacticsBake("gunship", { map: 631, x0: -455, y0: 1950,
// step: 1, nx: 170, ny: 165, zLow: 462, zHigh: 478 }) → ground.json) where the transports stop for the fight: TaxiPathNode.dbc path 1814 node 5 (The
// Skybreaker, GO 201580) and path 1816 node 2 (Orgrim's Hammer, GO 201581), each turned as TransportMgr.cpp l.133–153 turns it (the path's
// tangent + π, here from the node before to the node after). The crew's places from AzerothCore stand on the baked floor within 0.1 yd.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";
import type { Vec } from "../../geometry.ts";

export interface Ship { model: string; pos: readonly [number, number, number]; facing: number }
export const SKYBREAKER: Ship = { model: "World\\wmo\\northrend\\buildings\\human\\nd_alliancegunship_icecrown.wmo", pos: [-377.184, 2073.5486, 445.7534], facing: 0.26976 };
export const HAMMER: Ship = { model: "World\\wmo\\northrend\\buildings\\winterorc\\nd_hordegunship_icecrown.wmo", pos: [-384.8785, 1989.8317, 431.5494], facing: 0.30748 };

/** A place on a ship (its own coordinates, as the script gives them) in the world. */
export const aboard = (ship: Ship, x: number, y: number): Vec => ({
  x: ship.pos[0] + Math.cos(ship.facing) * x - Math.sin(ship.facing) * y,
  y: ship.pos[1] + Math.sin(ship.facing) * x + Math.cos(ship.facing) * y,
});

/** Which ship a place belongs to: the line runs through the gap between the two rails, about 38 yd from The Skybreaker's middle. */
export function shipAt(at: Vec): "skybreaker" | "hammer" {
  const dx = at.x - SKYBREAKER.pos[0], dy = at.y - SKYBREAKER.pos[1];
  return -Math.sin(SKYBREAKER.facing) * dx + Math.cos(SKYBREAKER.facing) * dy > -38 ? "skybreaker" : "hammer";
}

const baked = heightField(data).at;
/** The decks. What the bake found of The Skybreaker's side below her rail (her deck there lies at 466.6 yd and more) is no floor to stand on. */
export function ground(x: number, y: number, nearZ: number): number | undefined {
  const z = baked(x, y, nearZ);
  if (z === undefined || z >= 466.6) return z;
  const across = -Math.sin(SKYBREAKER.facing) * (x - SKYBREAKER.pos[0]) + Math.cos(SKYBREAKER.facing) * (y - SKYBREAKER.pos[1]);
  return across < -24 && across > -38 ? undefined : z;
}

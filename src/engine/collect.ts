/**
 * A tank draws creatures onto himself that shield him (boss.ts "collect", 24 Dec 2026): the Blood Prince Council's Dark Nuclei for the tank
 * on Prince Keleseth. A nucleus follows whoever hit it last and nobody before; each on him lowers the shadow damage he takes by
 * 35 %, and guides stop at six. When none is to fetch he is at the prince's side, whom he has to keep near his place: that one casts from
 * where he stands and follows only from 10 yd. He fetches from where he stands: in Rising Gods' kills the paladins' Hand of Reckoning and the
 * death knights' Icy Touch and Death Coil do it (24 Dec 2026), all with 30 yd of reach; he walks only to one farther away. The distances are ours [I].
 */
import type { Unit, World } from "./types.ts";
import type { MechanicDef } from "./boss.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { inWorld } from "./world.ts";
import { stacksOf } from "./combat.ts";
import { casterState } from "./spells/state.ts";

/** Near enough to hit it: 30 yd and both combat reaches (3.75 and 1.5), less two for its own steps. */
const HIT = 33;
/** What a tank turns one with from afar: Hand of Reckoning, Avenger's Shield, Exorcism; Icy Touch, Death Coil, Dark Command; Taunt, Heroic Throw; Growl. */
const FETCH: Readonly<Record<string, readonly number[]>> = { paladin: [62124, 48827, 48801], deathknight: [49909, 49895, 56222], warrior: [355, 57755], druid: [6795] };
/** He sets out for one only with such a spell ready within this many ms: until then his place is with the prince. */
const READY = 2000;
/** The prince may stand this far from the tank's place before he is led back to it; and how close the tank stands to him. */
const ASTRAY = 13, BESIDE = 2.5;

/**
 * With this many stacks of what walking lays on him (`burden`: heroic Shadow Prison, 500 more a second for each, gone after 10 s without a
 * step) he stands until they are gone, as long as this many creatures shield him.
 */
const BURDENED = 6, SHIELDED = 2;

export function collectSpot(world: World, unit: Unit, own: Vec, def: Extract<MechanicDef, { rule: "collect" }>, most: number, burden?: number): { spot: Vec; at: string } | null {
  const all = inWorld(world).filter((u) => u.kind === def.unit && u.alive);
  const stacks = burden === undefined ? 0 : stacksOf(unit, burden);
  if (stacks === 0) delete unit.ai.stands;
  else if (stacks >= BURDENED) unit.ai.stands = true;
  const lord = inWorld(world).find((u) => u.kind === def.of && u.alive);
  const beside = lord && offset(lord.pos, angleTo(lord.pos, own), lord.combatReach + BESIDE);
  if (unit.ai.stands && lord && all.filter((u) => u.target === unit.id).length >= SHIELDED) return { spot: dist(lord.pos, unit.pos) <= lord.combatReach + BESIDE + 2 ? { ...unit.pos } : beside!, at: def.of };
  const cooldowns = casterState(unit)?.cooldowns, ready = !cooldowns || (FETCH[unit.cls ?? ""] ?? []).some((spell) => (cooldowns[spell] ?? 0) <= world.time + READY);
  if (ready && all.filter((u) => u.target === unit.id).length < most) {
    const next = all.filter((u) => u.target !== unit.id && world.units[u.target ?? -1]?.role !== "tank").sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id)[0];
    if (next) {
      // Within reach of the prince's side too: he goes on hitting him there until his next spell that reaches it (the playbook's rules).
      if (beside && dist(lord!.pos, own) <= ASTRAY && dist(next.pos, beside) <= HIT) return { spot: beside, at: def.of };
      return { spot: dist(next.pos, unit.pos) <= HIT ? { ...unit.pos } : offset(next.pos, angleTo(next.pos, unit.pos), HIT - 1), at: next.kind };
    }
  }
  if (!lord || dist(lord.pos, own) > ASTRAY) return null;
  return { spot: beside!, at: lord.kind };
}

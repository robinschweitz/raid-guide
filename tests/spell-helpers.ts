// The spell runner's lab for the S1b tests: a Fire Mage (the premade's sheet) 30 yd from a Heroic Training Dummy
// (level 83, combat reach 2.5 as creature_model_info 27510 gives it) in a world with a boss module (for
// isAttackable), with the runner and expireAuras.

import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
// The summon hook and the guardian layer (summons.ts and guardians.ts register them at import), as scenario.ts has them: the fire mage's
// rotation casts Mirror Image (d7332c3). The images' AI is not among the lab's systems: they stand.
import "../src/engine/summons.ts";
import "../src/engine/guardians.ts";

/**
 * The premade's proc auras by name. Every one is built (S1b): a test leaves one off the sheet's aura list only to
 * isolate another rule (its spell modifiers stay: only the proc candidate goes), and says why.
 */
export const PROC_AURAS = { ignite: 12848, empoweredFire: 31658, hotStreak: 44448, masterOfElements: 29076, burnout: 44472, moltenArmor: 43046 } as const;

export function mageSheet(without: readonly number[] = []): Sheet {
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false });
  return { ...sheet, auras: sheet.auras.filter((id) => !without.includes(id)) };
}

export function lab(decide: Decider, opts: { seed?: number; without?: readonly number[]; distance?: number } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = mageSheet(opts.without ?? []);
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: opts.distance ?? 30, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}

export const casts = (spell: number): Decider => (_w, unit) => ({ spell, target: unit.target! });

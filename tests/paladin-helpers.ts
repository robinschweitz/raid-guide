// The Protection Paladin's lab for the S6 tests: Durgur's premade (Dwarf, the mace and the shield) 3 yd in front of the Heroic
// Training Dummy, facing it, in combat from 0, with the runner and expireAuras; and a creature's swing at him (melee.ts creatureSwing,
// the path every boss swing takes).

import type { Unit, World } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import { dkSheet } from "./dk-helpers.ts";

/** Durgur's race (training/Looks.ts: Durgur race 3, a Dwarf). */
export const DWARF = 3;

/** Durgur's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function palSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: DWARF, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

/**
 * `friendAt` (S6c2): Valdris, a raid friend (Blood DK sheet), at (friendAt, 4), and the dummy attacking him (its target, UNIT_FIELD_TARGET,
 * which the client's implied targeting reads: clientTargets.ts impliedTarget).
 */
export function palLab(decide: Decider = () => null, opts: { seed?: number; distance?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet; friendAt?: number } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? palSheet(opts.keep ?? []);
  const pal = addUnit(world, { kind: "player", name: "Durgur", cls: "paladin", role: "tank", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 3, y: 0 }, Math.PI);
  dummy.ai["attacksNobody"] = false; // it stands for a creature that fights (EffectTaunt's GetVictim)
  world.combatStart = 0;
  // In combat with the dummy from 0, without the engage's threat, as dkLab (npc_training_dummy::JustEnteredCombat).
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [pal.id]: 5000 };
  if (opts.enable) enableCaster(pal);
  pal.target = dummy.id;
  let friend: Unit | undefined;
  if (opts.friendAt !== undefined) {
    const s = dkSheet([]);
    friend = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: opts.friendAt, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
    pal.group = friend.group = 1;
    dummy.target = friend.id;
  }
  return { world, pal, dummy, friend, systems: [spellRunner(decide), expireAuras] };
}

/** `n` swings of `attacker` at `victim` (base damage 10 000, the creature table's path), one each 100 ms of the world's clock. */
export function swingsAt(world: World, attacker: Unit, victim: Unit, n: number) {
  const out = [];
  for (let i = 0; i < n; i++) { out.push(creatureSwing(world, attacker, victim, 10_000, world.time)); world.time += 100; }
  return out;
}

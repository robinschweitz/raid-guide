// The Marksmanship Hunter's lab for the S8 tests: Ocnan's premade (a Night Elf, training/Looks.ts race 4) at the origin, facing a Heroic
// Training Dummy `distance` yd away (25 by default) that faces him; raid group 0.

import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

/** Ocnan's race (training/Looks.ts: race 4, a Night Elf). */
export const NIGHT_ELF = 4;

/**
 * The sheet's auras S8a2 builds [Q 5]: Go for the Throat 34950 (the pet), Dragonhawk's linked 61848 (Monkey Speed 60798 on a dodge), the T10
 * 2P 70727 and 4P 70730, Whispering Fanged Skull 71402, Deathbringer's Will 71519; and the Glyph of Mend Pet 57870 (spell_hun_glyph_of_mend_pet,
 * HUN l.1475–1499: procs on Mend Pet's ticks on the pet, casting 57894; added in Task 16, the plan's Gap 11). S8a2 empties it and deletes it.
 */
export const LATER: readonly number[] = [34950, 57870, 61848, 70727, 70730, 71402, 71519];

/** Ocnan's premade sheet; `keep` as priestSheet's: proc and script auras leave the candidates unless named (their mods stay). */
export function hunterSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "hunter", role: "hunter", race: NIGHT_ELF, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function hunterLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet; distance?: number } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? hunterSheet(opts.keep ?? []);
  const hunter = addUnit(world, { kind: "player", name: "Ocnan", cls: "hunter", role: "hunter", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 25, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  if (opts.enable) enableCaster(hunter, 0, world);
  hunter.target = dummy.id;
  return { world, hunter, dummy, systems: [spellRunner(decide), expireAuras] };
}

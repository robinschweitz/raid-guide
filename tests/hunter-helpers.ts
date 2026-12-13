// The Marksmanship Hunter's lab for the S8 tests: Ocnan's premade (a Night Elf, training/Looks.ts race 4) at the origin, facing a Heroic
// Training Dummy `distance` yd away (25 by default) that faces him; raid group 0.

import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, enablePet, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { summonPet } from "../src/engine/pet.ts";
import { petAI, petDecider } from "../src/engine/petAI.ts";
import { movement } from "../src/engine/movement.ts";

/** Ocnan's race (training/Looks.ts: race 4, a Night Elf). */
export const NIGHT_ELF = 4;

/** Ocnan's premade sheet; `keep` as priestSheet's: proc and script auras leave the candidates unless named (their mods stay). */
export function hunterSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "hunter", role: "hunter", race: NIGHT_ELF, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function hunterLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet; distance?: number; pet?: boolean; autocast?: boolean } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? hunterSheet(opts.keep ?? []);
  const hunter = addUnit(world, { kind: "player", name: "Ocnan", cls: "hunter", role: "hunter", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 25, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  if (opts.enable) enableCaster(hunter, 0, world);
  hunter.target = dummy.id;
  // S8a2: the wolf at his follow spot (pet.ts summonPet); null without the option, so the S8a1 labs stay as they were.
  const pet = opts.pet ? summonPet(world, hunter, "wolf", 0) : null;
  if (pet && opts.enable) enablePet(world, pet, 0);
  // With the wolf, its AI and the movement after the runner (scenario.ts's order: the runner, then petAI, then movement); the wolf's decider
  // is its autocast (petAI.ts petDecider; none with `autocast: false`, for the tests of its sheet and swing alone), the test's is the hunter's.
  const both: Decider = (w, u, at) => (u.kind === "pet" ? (opts.autocast === false ? null : petDecider(w, u, at)) : decide(w, u, at));
  return { world, hunter, dummy, pet, systems: pet ? [spellRunner(both), petAI, expireAuras, movement] : [spellRunner(decide), expireAuras] };
}

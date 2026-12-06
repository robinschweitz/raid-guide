// The Discipline Priest's lab for the S7 tests: Stalorent's premade (Human, training/Looks.ts) at the origin; Valdris, the premade DK,
// 10 yd away and hurt, a model unless `runnerTank`; Teresa, a model rogue (a Human, training/Looks.ts), 8 yd away and hurt; all three in
// raid group 0; a Heroic Training Dummy in front of Valdris that threatens him, so that healing threat has a creature to land on
// (TM l.772–797).

import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { addThreat, expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkSheet } from "./dk-helpers.ts";

/** Stalorent's race (training/Looks.ts: race 1, a Human). */
export const HUMAN = 1;

/** The procs no S7a1 lab holds (the plan's rules): Renewed Hope, Inspiration, Focused Will, Inner Fire. */
export const LATER = [57472, 15363, 45244, 48168] as const;

/** Stalorent's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function priestSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  for (const id of keep) if ((LATER as readonly number[]).includes(id)) throw new Error(`priestSheet: ${id} is S7a2's`);
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function priestLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet; runnerTank?: boolean; full?: boolean } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  // `full`: the whole premade sheet (every proc kept), for the kit check (Task 9).
  const sheet = opts.sheet ?? (opts.full ? priestSheet() : priestSheet(opts.keep ?? []));
  const priest = addUnit(world, { kind: "player", name: "Stalorent", cls: "priest", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const tankSheet = dkSheet([]);
  const tank = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 10, y: 0 }, facing: 0, maxHp: tankSheet.maxHealth, sheet: tankSheet, group: 0 });
  const rogueSheet = sheetOf({ cls: "rogue", role: "melee", race: HUMAN, icc: false, enhancements: false });
  const model = addUnit(world, { kind: "player", name: "Teresa", cls: "rogue", role: "melee", pos: { x: 0, y: 8 }, facing: 0, maxHp: rogueSheet.maxHealth, sheet: rogueSheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 13, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  addThreat(dummy, tank, 1000, { ignoreModifiers: true });
  tank.hp = Math.trunc(tank.maxHp / 2);
  model.hp = Math.trunc(model.maxHp / 2);
  if (opts.runnerTank) enableCaster(tank);
  if (opts.enable) enableCaster(priest);
  priest.target = tank.id;
  return { world, priest, tank, model, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** The sheet with every school's spell crit at 100 (a copy; rolls.ts critDoneChance reads the sheet's field), so that every heal crits. */
export function alwaysCrit(sheet: Sheet): Sheet {
  return { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map((c, i) => (i === 0 ? c : 100)) };
}

/** The sheet with every school's spell crit at 0 (a copy), so that no heal crits. */
export function neverCrit(sheet: Sheet): Sheet {
  return { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map(() => 0) };
}

/** The unit's held aura of `spell` from `source`, or undefined. */
export const heldOf = (u: Unit, spell: number, source?: Unit) => u.auras.find((a) => a.spell === spell && (source === undefined || a.source === source.id));

/**
 * The decider for her alone: one spellRunner system decides for every runner caster, so with `runnerTank` a cast sequence would also be
 * offered to Valdris (canCast does not ask for the kit).
 */
export const byPriest = (priest: Unit, decide: Decider): Decider => (w, u, at) => (u.id === priest.id ? decide(w, u, at) : null);

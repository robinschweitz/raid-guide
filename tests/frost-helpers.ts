// The Frost Death Knight's lab for the S12 tests: Kalexand's premade (Draenei, training/Looks.ts) 3 yd in front of the Heroic Training
// Dummy (the dummy module's own spawn: level 83, a world boss), facing it, in combat from 0, with the runner and expireAuras.

import type { Aura, Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procConditionsOf, procOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import type { Rng } from "../src/engine/rng.ts";

/** Kalexand's race (training/Looks.ts: race 11, a Draenei; RACIALS 28878 Heroic Presence). */
export const DRAENEI = 11;

/** The procs no S12a1 lab holds (S12a2's): Necrosis, Blood-Caked Blade, the T10 4P, the sigil, Death's Verdict, Deathbringer's Will. */
export const LATER = [51465, 49628, 70656, 71226, 67702, 71519] as const;

export const FROST_FEVER = 55095, BLOOD_PLAGUE = 55078;

/** Kalexand's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function frostSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "deathknight", role: "melee", race: DRAENEI, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  for (const id of keep) if ((LATER as readonly number[]).includes(id)) throw new Error(`frostSheet: ${id} is S12a2's`);
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

/** The sheet without one passive aura's effects (a new auraEffects array, so that mods.ts's passive cache builds anew). */
export function without(sheet: Sheet, spell: number): Sheet {
  return { ...sheet, auras: sheet.auras.filter((id) => id !== spell), auraEffects: sheet.auraEffects.filter((e) => e.spell !== spell) };
}

/** The sheet with the main hand's weapon in both hands (the off hand keeping its own factor), so that a strike of either hand meets the same weapon. */
export function mirrored(sheet: Sheet): Sheet {
  return { ...sheet, offHand: { ...sheet.mainHand!, totalPct: sheet.offHand!.totalPct } };
}

/** A scripted stream whose every draw is `value` (rng.ts `script`): two calls with different draw counts still see the same rolls. */
export const scripted = (value: number, n = 64): Rng => ({ s: 0, script: Array<number>(n).fill(value) });

export function frostLab(decide: Decider = () => null, opts: { seed?: number; distance?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? frostSheet(opts.keep ?? []);
  const dk = addUnit(world, { kind: "player", name: "Kalexand", cls: "deathknight", role: "melee", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  // In combat with the dummy from 0 (npc_training_dummy::JustEnteredCombat, npcs_special.cpp l.314–317), as dkLab.
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [dk.id]: 5000 };
  if (opts.enable) enableCaster(dk);
  dk.target = dummy.id;
  return { world, dk, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** `n` diseases on the dummy (Blood Plague, then Frost Fever), cast by `source` (the DK by default), held as the runner leaves them. */
export function diseased(lab: { dk: Unit; dummy: Unit }, n: 0 | 1 | 2, source: Unit = lab.dk): void {
  for (const spell of [BLOOD_PLAGUE, FROST_FEVER].slice(0, n)) lab.dummy.auras.push({ spell, until: 15_000, source: source.id, since: 0, amounts: { 0: 100 } } as Aura);
}

/** The unit's held aura of `spell`, or undefined. */
export const heldOf = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell);

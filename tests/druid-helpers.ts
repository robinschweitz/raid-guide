// The Restoration Druid's lab for the S3 tests: Khaonan's premade (Night Elf, Tree of Life) 10 yd from Valdris, the premade DK, and a
// Fire Mage, both hurt; a Heroic Training Dummy (the dummy module's spawn) in front of Valdris that threatens him, so that healing
// threat has a creature to land on (ForwardThreatForAssistingMe TM l.772–797: the creatures with the healed unit on their list).

import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { addThreat, expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkSheet } from "./dk-helpers.ts";
import { mageSheet } from "./spell-helpers.ts";

/**
 * Khaonan's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). `opts`: the
 * ICC buffs and the guide's gems and enchants (the meta gem 55381 comes with them).
 */
export function druidSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function druidLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; tankAt?: number; sheet?: Sheet } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  // `sheet`: a sheet of the test's own (Swiftmend's without its glyph) in place of druidSheet(keep).
  const sheet = opts.sheet ?? druidSheet(opts.keep ?? []);
  const druid = addUnit(world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const tankSheet = dkSheet([]);
  const tank = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: opts.tankAt ?? 10, y: 0 }, facing: 0, maxHp: tankSheet.maxHealth, sheet: tankSheet });
  const mSheet = mageSheet();
  const mage = addUnit(world, { kind: "player", name: "Almaamanar", cls: "mage", role: "ranged", pos: { x: 0, y: 8 }, facing: 0, maxHp: mSheet.maxHealth, sheet: mSheet });
  const dummy = dummyModule.spawn(world, { x: (opts.tankAt ?? 10) + 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  addThreat(dummy, tank, 1000, { ignoreModifiers: true });
  tank.hp = Math.trunc(tank.maxHp / 2);
  mage.hp = Math.trunc(mage.maxHp / 2);
  if (opts.enable) enableCaster(druid);
  druid.target = tank.id;
  return { world, druid, tank, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** A decider that casts `spell` at `target` once, as soon as canCast lets it begin. */
export function castOnce(spell: number, target: () => Unit): Decider {
  let done = false;
  return (_w, _u) => { if (done) return null; done = true; return { spell, target: target().id }; };
}

/** A decider for the lab built after it: three Lifeblooms at Valdris (the lab's unit 1), then nothing. */
export function threeLifeblooms(): Decider {
  let n = 0;
  return () => (n < 3 ? (n++, { spell: 48451, target: 1 }) : null);
}

/** The sheet with every school's spell crit at 100 (a copy; rolls.ts critDoneChance reads the sheet's field), so that every heal crits. */
export function alwaysCrit(sheet: Sheet): Sheet {
  return { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map((c, i) => (i === 0 ? c : 100)) };
}

// S5b Task 26: Blessing of Sanctuary's energize 57319 on a mana runner (PAL l.586–595): Khaonan, given the small Sanctuary by the playbook,
// dodges a blow and gains its mana. 20911's procFlags (Spell.dbc, read 5 Dec 2026) are 0x28: TAKEN_MELEE_AUTO_ATTACK and
// TAKEN_SPELL_MELEE_DMG_CLASS; spell_proc's hit mask 112 (dodge, parry, block). 57319: one ENERGIZE_PCT of mana, 2 %.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { procModuleHit } from "../src/engine/spells/procs.ts";
import { moduleSpellInfo } from "../src/engine/spells/data.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";
import type { Playbook } from "../src/engine/playbook.ts";

/** 57319's effect 0 (Spell.dbc: basePoints 1, dieSides 1). */
const ENERGIZE_PCT = 2;

test("Khaonan under Sanctuary: a dodged blow gives 57319's mana; a hit does not (hit mask 112)", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "sanctuary" } } } };
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const khaonan = world.units.find((u) => u.name === "Khaonan")!, boss = world.units.find((u) => u.kind === "boss")!;
  assert.ok(khaonan.received!.some((r) => r.spell === 20911));
  khaonan.power = 1000;
  // Saber Lash (Bone Slice 69055: a melee-class module spell, TAKEN_SPELL_MELEE_DMG_CLASS), dodged, then hit.
  const saberLash = moduleSpellInfo(MARROWGAR.spells.boneSlice);
  procModuleHit(world, boss, khaonan, saberLash, { damage: 0, absorbed: 0, periodic: false, result: "dodge" }, world.time);
  const gain = Math.trunc((khaonan.maxPower! * ENERGIZE_PCT) / 100);
  assert.equal(khaonan.power, 1000 + gain);
  assert.ok(world.events.some((e) => e.e === "power" && e.unit === khaonan.id && e.spell === 57319 && e.amount === gain));
  procModuleHit(world, boss, khaonan, saberLash, { damage: 100, absorbed: 0, periodic: false, result: "hit" }, world.time + 1);
  assert.equal(khaonan.power, 1000 + gain, "a hit is no dodge, parry or block (hit mask 112)");
});

test("Valdris under Sanctuary (the planner's default): a parried blow gives a Death Knight nothing (CheckProc, PAL l.586–589)", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  book.buffs = { blessings: { small: { Valdris: { Durgur: "sanctuary" } } } };
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const valdris = world.units.find((u) => u.name === "Valdris")!, boss = world.units.find((u) => u.kind === "boss")!;
  assert.ok(valdris.received!.some((r) => r.spell === 20911));
  procModuleHit(world, boss, valdris, moduleSpellInfo(MARROWGAR.spells.boneSlice), { damage: 0, absorbed: 0, periodic: false, result: "parry" }, world.time);
  assert.ok(!world.events.some((e) => e.e === "power" && e.spell === 57319));
});

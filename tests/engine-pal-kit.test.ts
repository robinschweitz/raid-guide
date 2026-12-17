// The Protection Paladin's items, glyphs and full premade (S6a Task 11, docs/superpowers/plans/2026-12-05-prot-paladin-s6a-part2.md).

import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, palSheet, DWARF } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { cooldownOf } from "../src/engine/spells/damage.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { pctOfMaxHealth } from "../src/engine/spells/heal.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";

const DIVINE_PLEA = 54428, DELIVERANCE = 70760, HOLY_VENGEANCE = 31803, HOLY_STRENGTH = 67371;
const f = Math.fround;

test("the Protection Paladin's full premade enables: every reachable spell, proc and script of its kit and sheet is built", () => {
  for (const icc of [false, true]) {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = sheetOf({ cls: "paladin", role: "tank", race: DWARF, icc });
    const pal = addUnit(world, { kind: "player", name: "Durgur", cls: "paladin", role: "tank", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    assert.doesNotThrow(() => enableCaster(pal), `icc ${icc}`);
  }
});

test("the kit: S6's, without Devotion Aura and the self buffs, then the full bar's (17 Dec 2026)", () => {
  const S6 = [498, 20271, 31789, 48788, 48801, 48806, 48817, 48819, 48827, 48952, 53407, 53408, 53595, 53601, 54428, 61411, 62124, 64205];
  const kit = KITS["paladin:tank"]!;
  for (const id of S6) assert.ok(kit.includes(id), `S6's ${id}`);
  // The full bar's (tests/engine-paladin-kit.test.ts): Divine Shield, Hammer of Justice, Avenging Wrath, the four Hands, Cleanse, the seals
  // of Righteousness, Justice, Light and Wisdom, Turn Evil.
  assert.deepEqual(kit.filter((id) => !S6.includes(id)).sort((a, b) => a - b), [642, 1038, 1044, 4987, 6940, 10278, 10308, 10326, 20164, 20165, 20166, 21084, 31884]);
});

test("the T10 4P 70761: Divine Plea casts Deliverance 70760 (+12 % dodge, character/held.ts's fold)", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, sheet: palSheet() });
  systems[0] = spellRunner(castSequence([{ spell: DIVINE_PLEA, target: pal.id }]));
  const dodge = avoidanceSheet(pal).realDodge;
  run(world, 200, systems);
  assert.ok(pal.auras.some((a) => a.spell === DELIVERANCE));
  assert.ok(Math.abs(avoidanceSheet(pal).realDodge - dodge - 12) < 1e-6, `${avoidanceSheet(pal).realDodge} vs ${dodge}`);
});

test("the T10 2P 70758: Hammer of the Righteous +20 % (SPELLMOD_DAMAGE at family mask [0, 0x40000, 0])", () => {
  const { pal } = palLab(() => null, { sheet: palSheet() });
  assert.equal(applyModF(pal, spellInfo(53595), OP.DAMAGE, 1000), f(1200));
});

test("the Libram 67365: 67371 from Holy Vengeance's ticks, at most once per 8 s (spell_proc 67365, update l.1655)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { seed: 5, enable: true, sheet: palSheet() });
  castTriggered(world, pal, dummy, HOLY_VENGEANCE, 0);
  // Keep it up: Holy Vengeance lasts 15 s; recast it every 10 s for 30 s.
  for (let t = 0; t < 30_000; t += 10_000) { if (t) castTriggered(world, pal, dummy, HOLY_VENGEANCE, world.time); run(world, 10_000, systems); }
  const procs = eventsOf(world.events, "aura").filter((e) => e.spell === HOLY_STRENGTH && e.unit === pal.id && e.on);
  assert.ok(procs.length >= 2, `${procs.length} procs`);
  for (let i = 1; i < procs.length; i++) assert.ok(procs[i]!.t - procs[i - 1]!.t >= 8000);
});

test("the glyphs on their spells: Righteous Defense, Lay on Hands, Seal of Vengeance, Sense Undead, Divine Plea", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, sheet: palSheet() });
  // Glyph of Righteous Defense 54929: SPELLMOD_RESIST_MISS_CHANCE +8 on Righteous Defense and Hand of Reckoning.
  for (const id of [31789, 62124]) assert.equal(applyModF(pal, spellInfo(id), OP.RESIST_MISS_CHANCE, 0), f(8), `${id}`);
  // Glyph of Lay on Hands 57955: SPELLMOD_COOLDOWN −300 000 (20 → 15 min).
  assert.equal(cooldownOf(pal, spellInfo(48788)), 900_000);
  // Glyph of Seal of Vengeance 56416: Seal of Vengeance's effect 1 (MOD_EXPERTISE) +10 (SPELLMOD_EFFECT2).
  assert.equal(pal.sheet!.auraEffects.find((e) => e.spell === 31801 && e.i === 1)!.amount, 10);
  // Glyph of Sense Undead 57947: Sense Undead's effect 1 (MOD_DAMAGE_DONE_VERSUS undead) +1.
  assert.equal(pal.sheet!.auraEffects.find((e) => e.spell === 5502 && e.i === 1)!.amount, 1);
  // Glyph of Divine Plea 63223: Divine Plea's effect 2 (MOD_DAMAGE_PERCENT_TAKEN) −3 (SPELLMOD_EFFECT3).
  systems[0] = spellRunner(castSequence([{ spell: DIVINE_PLEA, target: pal.id }]));
  run(world, 100, systems);
  assert.equal(pal.auras.find((a) => a.spell === DIVINE_PLEA)!.amounts![2], -3);
});

test("Blood Draining's Blood Reserve 64568: struck under 35 %, 64569 heals twice as the script is written, and the stacks go (I l.1221–1250)", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { world, pal, dummy } = palLab(() => null, { seed, enable: true, sheet: palSheet() });
    applyAura(world, pal, pal, spellInfo(64568), 0, unitRng(world, pal));
    pal.hp = pctOfMaxHealth(pal, 35) + 300;
    const r = creatureSwing(world, dummy, pal, 10_000, world.time);
    if (r.outcome !== "normal" || r.damage <= 300) continue;
    const heals = eventsOf(world.events, "heal").filter((e) => e.spell === 64569 && e.unit === pal.id);
    assert.equal(heals.length, 2);
    assert.ok(!pal.auras.some((a) => a.spell === 64568));
    return;
  }
  assert.fail("no normal swing");
});

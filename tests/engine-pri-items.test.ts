// tests/engine-pri-items.test.ts
// S7a2 Task 14: her trinkets' procs on the runner (Echoes of Light 71610 from a heal; Revitalized 71584 from a heal: MOD_POWER_REGEN read
// by runner.ts regenerate) and the inert glyphs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { priestLab, priestSheet } from "./priest-helpers.ts";

test("the premade's glyphs: 55672, 58009, 55679, 58228, 57985, 63235 on her sheet", () => {
  for (const g of [55672, 58009, 55679, 58228, 57985, 63235]) assert.ok(priestSheet().auras.includes(g), `${g}`);
});

test("heals over a minute: Revitalized 71584 (its aura) and Echoes of Light 71610 (its heal) both proc at least once (their procs kept)", () => {
  // Purified Lunar Dust 71585: Spell.dbc procChance 10, spell_proc Cooldown 50 000, phase CAST; Althor's Abacus 71611: procChance 30,
  // Cooldown 45 000, phase HIT, HEAL. 40 Flash Heals: no proc of 71585 has 0.9^40 ≈ 1.5 %, of 71611 0.7^40 ≈ 6e-7 (the seed fixes it).
  const keep = [71585, 71611];
  const l = priestLab(() => null, { enable: true, keep });
  l.tank.hp = 1;
  const seq = Array.from({ length: 40 }, () => ({ spell: 48071, target: l.tank.id }));
  l.systems[0] = spellRunner(castSequence(seq));
  run(l.world, 60_000, l.systems);
  assert.ok(l.world.events.some((e) => e.e === "aura" && e.spell === 71584 && e.on));
  // Echoes of Light 71610 is no aura: its one effect is HEAL 10 (5550 + 1d…, TARGET_DEST_TARGET_ANY 63 / UNIT_DEST_AREA_ALLY 31), a heal.
  assert.ok(l.world.events.some((e) => e.e === "heal" && e.spell === 71610 && e.amount > 0));
});

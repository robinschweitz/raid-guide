import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { addPct, applyModF, OP } from "../src/engine/spells/mods.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab } from "./druid-helpers.ts";

const NOURISH = 50464, REJUVENATION = 48441, LIFEBLOOM = 48451, REGROWTH = 48443;

test("Nourish with the glyph: AddPct(hit heal, 6 × the caster's PERIODIC_HEAL effects on the target) (D l.2048–2060), after the ×1.2", () => {
  const lab = druidLab(castSequence([REJUVENATION, LIFEBLOOM, REGROWTH, NOURISH].map((spell) => ({ spell, target: 1 }))), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 6000, systems);
  // Three HoT effects of the druid's on Valdris: Rejuvenation's, Lifebloom's, Regrowth's HoT (each one PERIODIC_HEAL effect).
  assert.equal(tank.auras.filter((a) => a.source === druid.id && [REJUVENATION, LIFEBLOOM, REGROWTH].includes(a.spell)).length, 3);
  // The script's own step, on the launch's heal.
  const hook = spellScripts["spell_dru_nourish"]!.healHitTarget![0]!;
  assert.equal(hook(world, druid, tank, spellInfo(NOURISH), 10_000, world.time), addPct(10_000, 18, true));
  // The heal the runner gave: the launch's done and taken (with ×1.2 and the Tree aura), then the hook, then the crit.
  const n = casterState(druid)!.heals.find((h) => h.spell === NOURISH)!;
  assert.ok(n.rolled! >= 1883 && n.rolled! <= 2187, `${n.rolled}`);
  const launched = healingTaken(druid, tank, spellInfo(NOURISH), healingDone(druid, tank, spellInfo(NOURISH), 0, n.rolled!));
  const hit = addPct(launched, 18, true);
  assert.equal(n.heal, n.crit ? hit + Math.trunc(hit / 2) : hit);
});

test("Nourish without a HoT of the caster's on the target: the hit heal as launched (no glyph bonus)", () => {
  const lab = druidLab(castSequence([{ spell: NOURISH, target: 1 }]), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 3000, systems);
  const n = casterState(druid)!.heals.find((h) => h.spell === NOURISH)!;
  const launched = healingTaken(druid, tank, spellInfo(NOURISH), healingDone(druid, tank, spellInfo(NOURISH), 0, n.rolled!));
  assert.equal(n.heal, n.crit ? launched + Math.trunc(launched / 2) : launched);
});

test("Nature's Bounty: +20 % crit on Regrowth and Nourish (SPELLMOD_CRITICAL_CHANCE flat, U l.8975–8976), not on Healing Touch", () => {
  const { druid, tank } = druidLab();
  const base = critChance(druid, tank, spellInfo(48378), undefined, true);
  assert.equal(critChance(druid, tank, spellInfo(NOURISH), undefined, true), Math.fround(base + 20));
});

test("the premade's heal talents as spell mods, pinned (read 25 Nov 2026): Empowered Touch, Empowered Rejuvenation, Gift of Nature, Genesis, Improved Rejuvenation, Nature's Bounty", () => {
  const { druid } = druidLab();
  const mod = (id: number, op: number, base: number) => Math.round(applyModF(druid, spellInfo(id), op, base) * 1000) / 1000;
  // Empowered Touch (BONUS_MULTIPLIER): Healing Touch +40, Nourish +20; Empowered Rejuvenation: the HoTs +20 (float 1.2).
  assert.deepEqual([48378, 50464, 48441, 48443, 48451, 53251].map((id) => mod(id, OP.BONUS_MULTIPLIER, 100)), [140, 120, 120, 120, 120, 120]);
  // Gift of Nature (DAMAGE +10): the direct heals and Lifebloom; not Rejuvenation, Wild Growth or Swiftmend.
  assert.deepEqual([48378, 50464, 48441, 48443, 48451, 18562, 53251].map((id) => mod(id, OP.DAMAGE, 100)), [110, 110, 100, 110, 110, 100, 100]);
  // DOT: Genesis +5 and Gift of Nature +10 on the HoTs (115.5), Improved Rejuvenation +15 more on Rejuvenation (132.825).
  assert.deepEqual([48441, 48443, 48451, 53251].map((id) => mod(id, OP.DOT, 100)), [132.825, 115.5, 115.5, 115.5]);
  // Nature's Bounty +20 crit on Regrowth and Nourish; the +4 on Healing Touch and Nourish is Nature's Majesty 35364 (SPELLMOD_CRITICAL_CHANCE).
  assert.deepEqual([48378, 50464, 48443].map((id) => mod(id, OP.CRITICAL_CHANCE, 0)), [4, 24, 20]);
});

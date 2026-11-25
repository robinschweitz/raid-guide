import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { dealDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageTaken } from "../src/engine/spells/damage.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const VAMPIRIC_BLOOD = 55233, ICEBOUND = 48792, FROST_PRESENCE = 48263, BLADE_BARRIER = 55226, BARRIER_BUFF = 64859, BLOOD_STRIKE = 49930, HEART_STRIKE = 55262;

test("Vampiric Blood: + 15 % of the maximum health to both the maximum and the health; at its end the health − that, at least 1", () => {
  const { world, dk, systems } = dkLab(castSequence([VAMPIRIC_BLOOD]), { enable: true });
  const max = dk.maxHp, extra = Math.trunc(Math.fround(Math.fround(max * 15) / 100));
  dk.hp = 1000;
  run(world, 100, systems);
  const vb = dk.auras.find((a) => a.spell === VAMPIRIC_BLOOD)!;
  assert.equal(vb.amounts![1], extra);
  assert.deepEqual([dk.maxHp, dk.hp], [max + extra, 1000 + extra]);
  removeAuraEntry(world, dk, vb, "cancel", 200);
  assert.deepEqual([dk.maxHp, dk.hp], [max, 1000]);
});

test("Vampiric Blood's removal leaves 1 health when the health is not above the amount (SAE l.4500–4504)", () => {
  const { world, dk, systems } = dkLab(castSequence([VAMPIRIC_BLOOD]), { enable: true });
  const max = dk.maxHp;
  run(world, 100, systems);
  const vb = dk.auras.find((a) => a.spell === VAMPIRIC_BLOOD)!;
  dk.hp = vb.amounts![1]!;
  removeAuraEntry(world, dk, vb, "expire", 200);
  assert.deepEqual([dk.maxHp, dk.hp], [max, 1]);
});

test("Icebound Fortitude: −30 % − 0.15 a defense point above 400 (DK l.1760–1765)", () => {
  const { world, dk, systems } = dkLab(castSequence([ICEBOUND]), { enable: true });
  dk.power = 1000;
  run(world, 100, systems);
  const ibf = dk.auras.find((a) => a.spell === ICEBOUND)!;
  const def = Math.trunc(dk.sheet!.defense);
  assert.equal(ibf.amounts![2], -30 - (def > 400 ? Math.trunc((def - 400) * 0.15) : 0));
  assert.equal(dk.power, 800);
});

test("Frost Presence cast while held: the sheet's aura refreshed, no second entry, its frost rune and category cooldown", () => {
  // The lab keeps the sheet's Frost Presence (dk-helpers dkSheet leaves the scripted passives out unless kept). 48263 is not in
  // S2's kit (specs.ts KITS); castSequence casts it directly, to test the refresh path (cast.ts hitTarget).
  const { world, dk, systems } = dkLab(castSequence([FROST_PRESENCE]), { enable: true, keep: [FROST_PRESENCE] });
  run(world, 100, systems);
  assert.ok(!dk.auras.some((a) => a.spell === FROST_PRESENCE));
  assert.equal(casterState(dk)!.runes!.runes[4]!.readyAt, 10_000);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === FROST_PRESENCE).length, 1);
});

test("Blade Barrier: a spell cast with both base blood runes on cooldown puts 64859 on; with one ready, not (DK l.2637–2645)", () => {
  const { world, systems } = dkLab(castSequence([BLOOD_STRIKE, HEART_STRIKE]), { enable: true, keep: [BLADE_BARRIER] });
  // Blood Strike at 0 ms, Heart Strike after its GCD at 1 500 ms.
  run(world, 2000, systems);
  // Blood Strike's CAST phase: one blood slot still ready; Heart Strike's: both on cooldown (a hit or a miss puts them there).
  const ons = eventsOf(world.events, "aura").filter((e) => e.spell === BARRIER_BUFF && e.on);
  assert.equal(ons.length, 1);
  assert.ok(ons[0]!.t >= 1500);
});

test("a model's hit on a runner unit holding a runner defensive takes the runner's step (S2c1: spells/taken.ts, MeleeDamageBonusTaken)", () => {
  // Without the premade's proc auras (keep []): the hit raises the victim's TAKEN_MELEE_AUTO_ATTACK procs, and the ICC tank
  // trinket 71576's Invigorated 71575 (MOD_STAT) is not built until S2c1 Task 8.
  const { world, dk, dummy, systems } = dkLab(castSequence([ICEBOUND]), { enable: true, keep: [] });
  dk.power = 1000;
  run(world, 100, systems);
  const pct = dk.auras.find((a) => a.spell === ICEBOUND)!.amounts![2]!;
  dealDamage(world, dummy, dk, 0, 1000);
  // MOD_DAMAGE_PERCENT_TAKEN on the physical school: Frost Presence's −8, then Icebound Fortitude's (U l.10154–10241).
  assert.equal(eventsOf(world.events, "damage").at(-1)!.amount, Math.trunc(Math.fround(1000 * addPct(addPct(1, -8), pct))));
});

test("Icebound Fortitude's amount counts in the runner's damage taken (damage.ts damageTaken, MOD_DAMAGE_PERCENT_TAKEN)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICEBOUND]), { enable: true });
  const fire = spellInfo(42833);
  const before = damageTaken(dummy, dk, fire, 10000, "direct");
  dk.power = 1000;
  run(world, 100, systems);
  const pct = dk.auras.find((a) => a.spell === ICEBOUND)!.amounts![2]!;
  const after = damageTaken(dummy, dk, fire, 10000, "direct");
  assert.ok(Math.abs(after - before * (1 + pct / 100)) <= 1, `${after} against ${before} × ${1 + pct / 100}`);
});

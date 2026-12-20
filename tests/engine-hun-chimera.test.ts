// S8a1 Task 14: Chimera Shot 53209 (spell_hun_chimera_shot HUN l.449–531): Serpent Sting refreshed and 40 % of its ticks at once (53353);
// 125 % normalized weapon damage, nature; recovery 10000 − 1000 (Glyph of Chimera Shot 63065).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { cooldownOf } from "../src/engine/spells/damage.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { chimeraSerpentBase } from "../src/engine/spells/scripts/hunter.ts";
import { scripted } from "./scripted-rng.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const CHIMERA = 53209, SERPENT = 49001, CHIMERA_SERPENT = 53353;

test("the cooldown: 10000 − 1000 (Glyph of Chimera Shot, FLAT COOLDOWN) = 9000", () => {
  const l = hunterLab();
  assert.equal(cooldownOf(l.hunter, spellInfo(CHIMERA)), 9000);
});

test("with Serpent Sting up: 53353 cast at the hit, base int32(634 × 7 × 40 %) = 1775; the sting's duration back to 21000 from the hit", () => {
  const l = hunterLab(castSequence([SERPENT, CHIMERA]), { enable: true });
  const from = l.world.events.length;
  run(l.world, 4000, l.systems);
  const log = casterState(l.hunter)!.log;
  const chimera = log.find((x) => x.spell === CHIMERA)!, bonus = log.find((x) => x.spell === CHIMERA_SERPENT)!;
  assert.ok(chimera && bonus, JSON.stringify(log));
  // The script runs at Chimera Shot's hit (OnEffectHitTarget): 53353 is cast then and flies on its own.
  assert.equal(bonus.launched, chimera.landed);
  const sting = heldOf(l.dummy, SERPENT, l.hunter)!;
  assert.equal(sting.until, chimera.landed + 21000);
  assert.equal(casterState(l.hunter)!.cooldowns[CHIMERA], chimera.launched + 9000);
  // 53353 (nature, ranged class) lands its base 1775: SPELL_ATTR3_IGNORE_CASTER_MODIFIERS (SpellInfoCorrections.cpp, the capture of
  // 20 Dec 2026) keeps Ranged Weapon Specialization 19509 out; no crit at seed 1.
  const hit = eventsOf(l.world.events.slice(from), "damage").find((e) => e.spell === CHIMERA_SERPENT)!;
  assert.equal(hit.crit, undefined);
  assert.equal(hit.amount + (hit.resisted ?? 0) + (hit.absorbed ?? 0), 1775);
});

test("Serpent Sting's part: GetAmount 634 (the tick after the done bonus, SAE l.553–565), CalculatePct(634, 7 × 40) = 1775 (HUN l.477–486)", () => {
  const l = hunterLab(castSequence([SERPENT]), { enable: true });
  run(l.world, 2000, l.systems);
  const sting = heldOf(l.dummy, SERPENT, l.hunter)!;
  assert.equal(sting.periodic!.amount, 634);
  assert.equal(sting.periodic!.total, 7);
  assert.equal(chimeraSerpentBase(l.hunter, l.dummy, sting), 1775);
});

test("the weapon part, nature (no TOTAL_PCT, SE l.3809): normalized (688 … 948) + 91.5 × 2.8 + 5576 / 14 × 2.8 → urand(2059, 2319), × 1.25, × 1.05", () => {
  const l = hunterLab();
  const at = (draw: number) => weaponEffectDamage(l.world, l.hunter, l.dummy, spellInfo(CHIMERA), { spell: CHIMERA, applied: [] }, scripted([draw]));
  assert.equal(at(0), Math.trunc(Math.trunc(2059 * 1.25) * 1.05));
  assert.equal(at(0.999999), Math.trunc(Math.trunc(2319 * 1.25) * 1.05));
});

test("no sting on the target: no 53353", () => {
  const l = hunterLab(castSequence([CHIMERA]), { enable: true });
  run(l.world, 3000, l.systems);
  assert.equal(casterState(l.hunter)!.log.some((x) => x.spell === CHIMERA_SERPENT), false);
});

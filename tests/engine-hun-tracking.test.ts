// S8a1 Task 15: Track Undead 19884 held from the build [Fable, 6 Dec 2026, Q13]; Improved Tracking 52788's +5 on its effect 1,
// MOD_DAMAGE_DONE_VERSUS (MeleeDamageBonusDone U l.10036–10040 for weapon spells; SpellPctDamageModsDone for spells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { weaponEffectDamage, creatureTypeMask } from "../src/engine/spells/melee.ts";
import { heldAmount } from "../src/engine/spells/mods.ts";
import { marrowgar } from "../src/engine/bosses/marrowgar/index.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const TRACK = 19884, AIMED = 49050, UNDEAD_MASK = 1 << (6 - 1);

test("Track Undead is held from the build; its effect 1 is 0 + 5 (Improved Tracking, FLAT EFFECT2 on [2] 0x2), versus the types mask 127", () => {
  const l = hunterLab(() => null, { enable: true });
  const a = heldOf(l.hunter, TRACK, l.hunter)!;
  assert.ok(a);
  const e = recordOf(TRACK)!.effects.find((x) => x.i === 1)!;
  // Spell.dbc's MiscValue is 127 (types 1–7: beast … humanoid, undead among them), not the undead bit alone: the +5 % applies to the
  // humanoid adds too, never to the mechanical dummy (read 7 Dec 2026 with tools/spell-dump.ts).
  assert.equal(e.misc, 127);
  assert.ok((e.misc & UNDEAD_MASK) !== 0);
  assert.equal(heldAmount(a, e), 5);
});

test("Aimed Shot at Lord Marrowgar (undead, type 6): int32(2590 × 1.05 × 1.12) = 3045; at the dummy (mechanical, type 9) 2900 as before", () => {
  const l = hunterLab(() => null, { enable: true });
  const boss = marrowgar.spawn(l.world, { x: 20, y: 5 }, Math.PI);
  const at = (victim: typeof boss) => weaponEffectDamage(l.world, l.hunter, victim, spellInfo(AIMED), { spell: AIMED, applied: [] }, scripted([drawFor(2162, 2435, 2162)]));
  // Both units are of kind "boss": the world's module names whose creature data each one reads (units.ts unitDef).
  l.world.boss = "marrowgar";
  assert.equal(creatureTypeMask(l.world, boss), UNDEAD_MASK);
  assert.equal(at(boss), 3045);
  l.world.boss = "dummy";
  assert.equal(creatureTypeMask(l.world, l.dummy), 1 << (9 - 1));
  assert.equal(at(l.dummy), 2900);
});

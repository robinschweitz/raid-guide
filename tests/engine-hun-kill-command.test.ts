// tests/engine-hun-kill-command.test.ts
// S8a2 Task 9: Kill Command 34026 (spell_hun_kill_command HUN l.1523–1544; HandleAuraDummy SAE l.5229–5246) → 34027 on Ocnan (3 stacks,
// SPELLMOD_DAMAGE and SPELLMOD_DOT +20 % each, ProcCharges 0 by SIC l.685–688) and 58914 on the wolf (3 stacks; spell_hun_kill_command_pet
// HUN l.1546–1570: each proc takes a stack off both).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { serverError } from "../src/training/actionBar.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const KC = 34026, KC_BUFF = 34027, KC_PET = 58914, BITE = 52474;

/** Bite at the roll 118 (tests/engine-hun-pet-spells.test.ts: 281 without Kill Command). */
const bite = (l: ReturnType<typeof hunterLab>) => damageDone(l.world, l.pet!, l.dummy, spellInfo(BITE), 0, 118, "direct");

/** The wolf beside the dummy, facing it, so that its Bite reaches (the test asks for the Bite; no autocast; it follows Ocnan between Bites). */
function besideDummy(l: ReturnType<typeof hunterLab>): void {
  l.pet!.pos = { x: l.dummy.pos.x - (l.dummy.combatReach + 0.5), y: l.dummy.pos.y };
  l.pet!.facing = 0;
}

test("Kill Command: 34027 ×3 on Ocnan, 58914 ×3 on the wolf (charges 0); each Bite takes a stack off both: 450, then 405, 347, 289 under Culling the Herd", () => {
  const l = hunterLab(castSequence([KC]), { pet: true, enable: true, autocast: false });
  besideDummy(l);
  run(l.world, 50, l.systems);
  const buff = heldOf(l.hunter, KC_BUFF, l.hunter)!, mark = heldOf(l.pet!, KC_PET, l.hunter)!;
  assert.equal(buff.stacks, 3);
  assert.equal(mark.stacks, 3);
  assert.equal(buff.charges, undefined);
  assert.equal(mark.charges, undefined);
  // SPELLMOD_DAMAGE, multiplicative (Player::ApplySpellMod P l.10085–10087): float(241 × 1.05 × 1.09 × Focused Fire's 1.02) = 281.3,
  // × (100 + 60) %.
  assert.equal(buff.amounts?.[0], 60);
  assert.equal(bite(l), 450);
  // The first Bite brings Culling the Herd's 70893 (+3 %, MOD_DAMAGE_PERCENT_DONE: DoneTotalMod; tests/engine-hun-pet-spells.test.ts) for 10 s:
  // float(281.3 × 1.03) = 289.8, × 1.4 = 405, × 1.2 = 347, then 289 without Kill Command.
  const expected = [405, 347, 289];
  for (let k = 0; k < 3; k++) {
    besideDummy(l);
    requestCast(l.pet!, { spell: BITE, target: l.dummy.id }, l.world.time);
    run(l.world, 100, l.systems);
    assert.ok(l.world.events.filter((e) => e.e === "spell" && e.unit === l.pet!.id && e.spell === BITE).length === k + 1, `Bite ${k + 1} cast`);
    assert.equal(heldOf(l.hunter, KC_BUFF, l.hunter)?.stacks, k < 2 ? 2 - k : undefined, `34027 after Bite ${k + 1}`);
    assert.equal(heldOf(l.pet!, KC_PET, l.hunter)?.stacks, k < 2 ? 2 - k : undefined, `58914 after Bite ${k + 1}`);
    assert.equal(bite(l), expected[k]);
    // Bite has no cooldown in Spell.dbc (RecoveryTime and CategoryRecoveryTime 0): the next one after the wolf's GCD.
    assert.equal(casterState(l.pet!)!.cooldowns[BITE], undefined);
    run(l.world, 1500, l.systems);
  }
});

test("Kill Command without a pet is refused (SPELL_FAILED_NO_PET, HUN l.1533–1535): no 34027, no cooldown", () => {
  const l = hunterLab(castSequence([KC]), { enable: true });
  assert.equal(canCast(l.world, l.hunter, { spell: KC, target: l.hunter.id }, l.world.time), "aura");
  assert.equal(serverError("aura", KC), "SPELL_FAILED_NO_PET");
  run(l.world, 50, l.systems);
  assert.equal(heldOf(l.hunter, KC_BUFF), undefined);
  assert.equal(heldOf(l.hunter, KC), undefined);
  assert.equal(casterState(l.hunter)!.cooldowns[KC], undefined);
  // With the wolf, the same check passes.
  const w = hunterLab(() => null, { pet: true, enable: true, autocast: false });
  assert.equal(canCast(w.world, w.hunter, { spell: KC, target: w.hunter.id }, w.world.time), null);
});

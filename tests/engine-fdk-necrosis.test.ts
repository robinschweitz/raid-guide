// S12a2 Task 3: Necrosis −51459 (spell_dk_necrosis, DK l.2598–2629): 20 % of a white swing's damage as 51460, which takes no caster damage
// modifiers (SpellInfo::ValidateAttribute6SpellDamageMods SI l.1669–1671).
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventsOf } from "../src/engine/stream.ts";
import { swing } from "../src/engine/spells/melee.ts";
import { validateAttribute6 } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { frostLab } from "./frost-helpers.ts";

const NECROSIS = 51465, NECROSIS_DAMAGE = 51460;
/** CalculatePct (Util l.52–55) to int32. */
const pctOf = (n: number, pct: number) => Math.trunc(Math.fround(Math.fround(n * pct) / 100));

test("SI l.1669–1671: 51460 takes no caster damage modifiers, direct or periodic (SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS' case)", () => {
  assert.equal(validateAttribute6(spellInfo(NECROSIS_DAMAGE), "direct"), false);
  assert.equal(validateAttribute6(spellInfo(NECROSIS_DAMAGE), "dot"), false);
});

for (const hand of [0, 1] as const)
  test(`a ${hand ? "off" : "main"}-hand swing that deals damage deals 20 % of it as 51460 (spell_dk_necrosis, DK l.2614–2622), no crit, no done mods`, () => {
    for (let seed = 1; seed <= 40; seed++) {
      const lab = frostLab(() => null, { seed, keep: [NECROSIS], enable: true });
      const r = swing(lab.world, lab.dk, lab.dummy, hand, 0);
      const necrosis = eventsOf(lab.world.events, "damage").filter((e) => e.spell === NECROSIS_DAMAGE);
      if (r.damage === 0) { assert.equal(necrosis.length, 0, "CheckProc: no damage, no Necrosis (DK l.2608–2612)"); continue; }
      const pct = lab.dk.sheet!.auraEffects.find((e) => e.spell === NECROSIS && e.i === 0)!.amount;
      assert.equal(pct, 20);
      assert.equal(necrosis.length, 1);
      // Black Ice's shadow percent would show here: 51460 takes none (SI l.1669–1671). A partial resist is the only change.
      assert.equal(necrosis[0]!.amount + (necrosis[0]!.resisted ?? 0), pctOf(r.damage, pct));
      assert.equal(necrosis[0]!.crit, undefined, "SPELL_ATTR2_CANT_CRIT");
      return;
    }
    assert.fail("40 seeds without a damaging swing");
  });

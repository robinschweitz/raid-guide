import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { meleeSpellCritChance } from "../src/engine/spells/melee.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { PROC } from "../src/engine/spells/procs.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { getAttackTime, startAttack } from "../src/engine/spells/swing.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, heldOf } from "./frost-helpers.ts";
import type { Aura } from "../src/engine/types.ts";

const KM_TALENT = 51130, KM = 51124, FROST_STRIKE = 55268, OBLITERATE = 51425, ICY_TOUCH = 49909;
const hold = (lab: ReturnType<typeof frostLab>) => lab.dk.auras.push({ spell: KM, until: 30_000, source: lab.dk.id, since: 0, charges: 1 } as Aura);

test("the script's DoEffectCalcSpellMod sets the mask to flag96(2, 6, 0) (DK l.2762–2769)", () => {
  assert.deepEqual(auraScripts["spell_dk_killing_machine"]!.calcSpellMod![0]!({ spell: KM, i: 0, classMask: [0, 0, 0] }), [2, 6, 0]);
});

// A hook mask without Frost Strike's bit (w1 4): Icy Touch and Howling Blast only. An empty mask [0, 0, 0] would not do: SpellInfo::IsAffected
// (SI l.1338–1350) takes a zero mask as the whole family.
test("mods.ts takes the mask from the hook (AuraEffect::CalculateSpellMod SAE l.690–711): a hook mask without Frost Strike leaves its crit", () => {
  const lab = frostLab();
  hold(lab);
  const fs = spellInfo(FROST_STRIKE);
  const withKm = meleeSpellCritChance(lab.world, lab.dk, lab.dummy, fs);
  const script = auraScripts["spell_dk_killing_machine"]!, hook = script.calcSpellMod![0]!;
  script.calcSpellMod![0] = () => [2, 2, 0];
  try {
    const empty = frostLab();
    hold(empty);
    assert.ok(meleeSpellCritChance(empty.world, empty.dk, empty.dummy, fs) < withKm - 50);
  } finally { script.calcSpellMod![0] = hook; }
});

test("Killing Machine's buff: Frost Strike crits and spends it at its finish (REQ_SPELLMOD, phase 4); Obliterate keeps it", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = frostLab(castSequence([OBLITERATE, FROST_STRIKE]), { seed, enable: true, keep: [KM] });
    hold(lab);
    lab.dk.power = 1000;
    run(lab.world, 1700, lab.systems);
    if (eventsOf(lab.world.events, "miss").length) continue;
    const fs = eventsOf(lab.world.events, "damage").find((e) => e.spell === FROST_STRIKE)!;
    assert.ok(fs.crit, "Frost Strike crits");
    assert.equal(heldOf(lab.dk, KM), undefined, "spent by Frost Strike");
    return;
  }
  assert.fail("40 seeds without two hits");
});

test("Icy Touch spends it too (mask w0 0x2)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = frostLab(castSequence([ICY_TOUCH]), { seed, enable: true, keep: [KM] });
    hold(lab);
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").length) continue;
    assert.ok(eventsOf(lab.world.events, "damage").find((e) => e.spell === ICY_TOUCH)!.crit);
    assert.equal(heldOf(lab.dk, KM), undefined);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("spell_gen_no_offhand_proc: an off-hand attack's event does not pass (GEN l.821–824)", () => {
  const check = auraScripts["spell_gen_no_offhand_proc"]!.checkProc!;
  assert.equal(check({ ev: { typeMask: PROC.DONE_MELEE_AUTO_ATTACK | PROC.DONE_OFFHAND_ATTACK } } as never), false);
  assert.equal(check({ ev: { typeMask: PROC.DONE_MELEE_AUTO_ATTACK | PROC.DONE_MAINHAND_ATTACK } } as never), true);
});

test("Killing Machine procs at PPM 5 from main-hand swings only (GetPPMProcChance by the main hand's time; 4.5 σ)", () => {
  let procs = 0, mainSwings = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lab = frostLab(() => null, { seed, enable: true, keep: [KM_TALENT] });
    startAttack(lab.dk, lab.dummy.id, 0);
    // Each proc is taken off at once, so that every proc is a new application (its aura event).
    const remove = (w: typeof lab.world) => { const a = heldOf(lab.dk, KM); if (a) removeAuraEntry(w, lab.dk, a, "default"); };
    run(lab.world, 300_000, [...lab.systems, remove]);
    procs += eventsOf(lab.world.events, "aura").filter((e) => e.spell === KM && e.on).length;
    mainSwings += Math.floor(300_000 / getAttackTime(lab.dk, 0));
  }
  const p = (5 * getAttackTime(frostLab().dk, 0)) / 600 / 100;
  const mean = mainSwings * p, sd = Math.sqrt(mainSwings * p * (1 - p));
  assert.ok(Math.abs(procs - mean) < 4.5 * sd, `procs ${procs}, expected ${mean.toFixed(1)} ± ${(4.5 * sd).toFixed(1)}`);
});

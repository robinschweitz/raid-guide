import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { reselectVictim, victim, rollMelee } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";

const RUNE_STRIKE = 56815, ENABLER = 56816, PROC = 56817, RELIC = 71228, RELIC_BUFF = 71229, DARK_COMMAND = 56222;

test("Rune Strike waits for the next swing (SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE 0x4) and needs 56817, without an aura state", () => {
  const rs = spellInfo(RUNE_STRIKE);
  assert.equal(rs.attributes & 0x4, 0x4);
  assert.equal(rs.cast.casterAuraSpell, PROC);
  assert.deepEqual(rs.cast.auraStates, [0, 0, 0, 0]);
});

test("Rune Strike is refused without 56817; a dodge of a melee hit puts it on, with one charge, for 10 s", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [ENABLER] });
  assert.equal(canCast(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), "aura");
  // The dummy's swing at the DK, dodged (the taken event the boss's melee raises in S2c).
  procMelee(world, dummy, dk, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, 0);
  const proc = dk.auras.find((a) => a.spell === PROC)!;
  assert.deepEqual([proc.charges, proc.until], [1, 10_000]);
  dk.power = 500;
  assert.equal(canCast(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), null);
});

test("Rune Strike at the next main-hand swing: 20 runic power, its damage, 56817 consumed by its hit", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([RUNE_STRIKE]), { seed, enable: true, keep: [ENABLER, RELIC] });
    dk.power = 500;
    procMelee(world, dummy, dk, 0, { outcome: "parry", damage: 0, blocked: 0 }, 1, 0);
    startAttack(dk, dummy.id, 0);
    // The swing at 0 ms comes before the decision at 0 ms (runner.ts: SWING before DECISION), so it is white; Rune Strike
    // waits in the slot for the next one, a swing later.
    run(world, 4000, systems);
    // A missed, dodged or parried Rune Strike keeps the charge (56817's default hit mask: normal, crit, absorb).
    if (eventsOf(world.events, "miss").some((e) => e.spell === RUNE_STRIKE)) { assert.ok(dk.auras.some((a) => a.spell === PROC)); continue; }
    const rs = eventsOf(world.events, "damage").find((e) => e.spell === RUNE_STRIKE)!;
    assert.ok(rs);
    assert.ok(![...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].some((e) => e.spell === 6603 && e.t === rs.t), "no white hit at that swing");
    assert.equal(dk.power, 300);
    assert.ok(!dk.auras.some((a) => a.spell === PROC));
    // The relic's dodge rating, held: the swings at him read it through spells/avoidance.ts (S2c1 Task 12), rollMelee too.
    assert.ok(dk.auras.some((a) => a.spell === RELIC_BUFF));
    assert.ok(avoidanceSheet(dk).realDodge > dk.sheet!.realDodge);
    assert.doesNotThrow(() => rollMelee(world, dummy, dk));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("Rune Strike queued, 56817 gone before the swing: no swing at all (U l.2819–2836)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([RUNE_STRIKE]), { enable: true, keep: [ENABLER] });
  dk.power = 500;
  procMelee(world, dummy, dk, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, 0);
  startAttack(dk, dummy.id, 0);
  casterState(dk)!.melee.main = 15_000;
  run(world, 15_100, systems);
  assert.ok(casterState(dk)!.melee.next === null);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.t <= 15_050 && (e.spell === RUNE_STRIKE || e.spell === 6603)));
  assert.ok(!eventsOf(world.events, "miss").some((e) => e.t <= 15_050 && (e.spell === RUNE_STRIKE || e.spell === 6603)));
});

test("Dark Command: the caster's threat matched to the highest, the victim for 3 s (TM l.514–559, SE l.3512–3543)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([DARK_COMMAND]), { seed, enable: true });
    const other = addUnit(world, { kind: "player", name: "Other", cls: "warrior", role: "tank", pos: { x: 3, y: 2 } });
    dummy.threat[other.id] = 5000;
    dummy.threat[dk.id] = 100;
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DARK_COMMAND)) continue;
    assert.equal(dummy.threat[dk.id], 5000);
    assert.equal(victim(world, dummy), dk.id);
    dummy.threat[other.id] = 5001;
    assert.equal(victim(world, dummy), dk.id, "the taunt holds while its aura lasts");
    run(world, 3200, systems);
    // The aura gone, the victim is still his: the other passes 110 % of his threat only above 5500 (ReselectVictim TM l.665–666).
    assert.equal(victim(world, dummy), dk.id, "at the aura's end the equal threat keeps him");
    // The next reselection (its 1 s timer, ThreatManager::Update TM l.239–242) applies the rule; an ask alone keeps him (l.250).
    dummy.threat[other.id] = 5500;
    assert.equal(reselectVictim(world, dummy), dk.id, "110 % is not past 110 %");
    dummy.threat[other.id] = 5501;
    assert.equal(victim(world, dummy), dk.id, "an ask does not reselect (GetCurrentVictim TM l.248–254)");
    assert.equal(reselectVictim(world, dummy), other.id, "past 110 % within melee range (TM l.671–672)");
    return;
  }
  assert.fail("40 seeds without a hit");
});

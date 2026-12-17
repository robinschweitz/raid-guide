import { test } from "node:test";
import { addPct } from "../src/engine/spells/mods.ts";
import assert from "node:assert/strict";
import { armorReduced, AUTO_ATTACK, calculateSwing, swing, type MeleeOutcome } from "../src/engine/spells/melee.ts";
import { weaponDamageRange } from "../src/engine/character/sheet.ts";
import { defineSpellForTest, recordOf, type SpellRecord } from "../src/engine/spells/data.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addUnit } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;

test("armour: the dummy's 10 643 against a level-80 attacker takes 41.1 % (CalcArmorReducedDamage U l.2233–2304, ceil)", () => {
  const { world, dk, dummy } = dkLab();
  dk.sheet = { ...dk.sheet!, armorPenetration: 0 };
  assert.equal(armorReduced(world, dk, dummy, 10_000), 5887);
  // Armour penetration: at most a third of (armour + 16 635), CalculatePct of the rating's percent (l.2272–2285).
  dk.sheet = { ...dk.sheet!, armorPenetration: 50 };
  assert.ok(armorReduced(world, dk, dummy, 10_000) > 5887);
});

test("2 000 swings at the dummy: each outcome's damage as CalculateMeleeDamage gives it; glancing about 24 %, never crushing", () => {
  const { world, dk, dummy } = dkLab();
  const w = dk.sheet!.mainHand!;
  const [min, max] = weaponDamageRange(dk.sheet!, w, f(w.attackTime / 1000), true);
  // No done or taken mods between the roll and the armour here: the dummy holds no aura, the DK no versus aura.
  const lo = armorReduced(world, dk, dummy, Math.trunc(min)), hi = armorReduced(world, dk, dummy, Math.trunc(max));
  const count: Partial<Record<MeleeOutcome, number>> = {};
  const rng = unitRng(world, dk);
  for (let i = 0; i < 2000; i++) {
    const r = calculateSwing(world, dk, dummy, 0, rng);
    count[r.outcome] = (count[r.outcome] ?? 0) + 1;
    if (r.outcome === "normal") assert.ok(r.damage >= lo && r.damage <= hi, `normal ${r.damage} in ${lo}–${hi}`);
    // ×2, then the crit damage mods (none on the dummy; any of the DK's own only add).
    if (r.outcome === "crit") assert.ok(r.damage >= 2 * lo, `crit ${r.damage}`);
    // 20–30 % off against a +3 (U l.1917–1935), in float32.
    if (r.outcome === "glancing") assert.ok(r.damage >= Math.trunc(0.69 * lo) && r.damage <= Math.ceil(0.81 * hi), `glancing ${r.damage}`);
    // A creature's block takes level / 2 = 41 (Creature.h l.157–160).
    if (r.outcome === "block") assert.equal(r.blocked, Math.min(41, r.damage + r.blocked));
    if (r.outcome === "miss" || r.outcome === "dodge" || r.outcome === "parry") assert.equal(r.damage, 0);
  }
  assert.equal(count.crushing ?? 0, 0);
  assert.ok(Math.abs((count.glancing ?? 0) / 2000 - 0.24) < 0.04, `glancing ${count.glancing}`);
});

test("a swing that lands sends its damage event (Auto Attack 6603) and threat × 57340's 1.43 and Frost Presence's 1.45; an avoided one a miss event with its outcome", () => {
  const { world, dk } = dkLab();
  // A creature that does not keep its health (the dummy's creature data, without keepsHealth): its damage adds threat.
  const target = addUnit(world, { kind: "boss", name: "Target", level: 83, pos: { x: 3, y: 0 }, facing: Math.PI, combatReach: 2.5, maxHp: 1_000_000_000 });
  // MOD_THREAT +43 of 57340 (Frost Presence's spell_linked_spell aura link, applied first: U l.4602), then +45 of Frost Presence, as
  // GetTotalAuraMultiplier's AddPct gives it in float; addThreat sums in float, as ThreatReference::AddThreat's float _baseAmount
  // (TM l.51–55; S3b Task 10 (k)).
  const presence = addPct(addPct(1, 43), 45);
  let threat = 0;
  for (let t = 0; t < 400_000; t += 4000) {
    const before = world.events.length;
    const r = swing(world, dk, target, 0, t);
    const ev = world.events.slice(before);
    if (r.damage > 0) {
      threat = f(threat + f(f(r.damage) * presence));
      assert.ok(ev.some((e) => e.e === "damage" && e.spell === AUTO_ATTACK && e.amount === r.damage));
    }
    if (r.outcome === "dodge" || r.outcome === "parry") assert.ok(ev.some((e) => e.e === "miss" && e.spell === AUTO_ATTACK && e.outcome === r.outcome));
  }
  assert.equal(target.threat[dk.id], threat);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.glancing), "glancing hits are marked");
});

test("the training dummy logs a swing's full damage and takes no threat from it (npc_training_dummy::DamageTaken, npcs_special.cpp l.319–321; U l.1144–1157)", () => {
  const { world, dk, dummy } = dkLab();
  let landed = 0;
  for (let t = 0; t < 100_000 && !landed; t += 4000) {
    const before = world.events.length;
    const r = swing(world, dk, dummy, 0, t);
    if (r.damage > 0) {
      landed = r.damage;
      assert.ok(world.events.slice(before).some((e) => e.e === "damage" && e.spell === AUTO_ATTACK && e.amount === r.damage), "the full damage is logged");
    }
  }
  assert.ok(landed > 0);
  assert.equal(dummy.hp, dummy.maxHp);
  assert.equal(dummy.threat[dk.id], undefined);
});

test("a white swing raises DONE_MELEE_AUTO_ATTACK | DONE_MAINHAND_ATTACK with its hit mask: a crit-only proc fires on the crits alone", (t) => {
  const { world, dk, dummy } = dkLab();
  // A made-up passive DUMMY aura with a spell_proc row: on a done white swing, hit mask CRITICAL, cooldown 1 ms.
  const template = recordOf(49410)!;
  const id = 990601;
  t.after(defineSpellForTest(id, { ...template, effects: [{ ...template.effects[0]!, aura: 4, trigger: 0 }] } as SpellRecord,
    { schoolMask: 0, family: 0, familyMask: [0, 0, 0], procFlags: 0x4 | 0x400000, spellTypeMask: 0, spellPhaseMask: 0, hitMask: 0x2, attributes: 0, disableEffects: 0, ppm: 0, chance: 100, cooldown: 1, charges: 0 }));
  dk.sheet = { ...dk.sheet!, auras: [...dk.sheet!.auras, id] };
  let lastCrit: number | null = null;
  for (let at = 0; at < 200_000; at += 4000) if (swing(world, dk, dummy, 0, at).outcome === "crit") lastCrit = at;
  assert.ok(lastCrit !== null, "the premade crits within 50 swings");
  assert.equal((dk.ai.procCooldown as Record<number, number>)[id], lastCrit + 1);
});

test("the kit check adds the white swing's flags for a melee spec: a passive aura on DONE_MELEE_AUTO_ATTACK whose proc is not built fails at enable", (t) => {
  const { dk } = dkLab();
  const template = recordOf(49410)!;
  const id = 990602;
  // Aura type 223 (RAID_PROC_FROM_CHARGE): its proc is not built (procs.ts HANDLE_NOT_BUILT; the crowd controls 5, 7, 12, 26 are since
  // charmed runners Task 8, TRANSFORM 56 since the crowd control stage, 17 Dec 2026).
  t.after(defineSpellForTest(id, { ...template, procFlags: 0x4, procChance: 100, effects: [{ ...template.effects[0]!, aura: 223 }] } as SpellRecord));
  dk.sheet = { ...dk.sheet!, auras: [...dk.sheet!.auras, id] };
  assert.throws(() => enableCaster(dk), /aura type 223 is not built/);
});

test("the Death Knight's full premade sheet enables (S2a2 built its scripts)", () => {
  const { world } = dkLab();
  const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false });
  const full = addUnit(world, { kind: "player", name: "Full", cls: "deathknight", role: "tank", pos: { x: 0, y: 1 }, sheet });
  assert.doesNotThrow(() => enableCaster(full));
});

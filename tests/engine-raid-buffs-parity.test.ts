// S5b Task 33: the stack rules on a buffed Valdris against the AzerothCore reference server (tools/parity-buffs.ts →
// tests/fixtures/spells/valdris-buffs.json): rule 4 the larger, rule 3 the highest only, Faerie Fire with Misery 3 % (group 1051),
// Horn of Winter's agility from another member.
//
// The server's buffs are Valdris's own `.aura`s (cs_misc.cpp l.651–675: TryRefreshStackOrCreate with the target as caster), so the
// engine's amounts are castAmounts with his own sheet as the caster (SpellEffectInfo::CalcValue SI l.409–470): Battle Shout's per-level
// part (548 + (80 − 78) × 1 = 550, the same attack power as Blessing of Might on the server) needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { castAmounts, sheetOf, shownAttackPower } from "../src/engine/character/sheet.ts";
import { canStackWith, checkSpellGroupStackRules, highestExclusive, STACK_RULE } from "../src/engine/spells/stacking.ts";
import { recordMask } from "../src/engine/raidBuffs.ts";
import { providersOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { missChance } from "../src/engine/spells/rolls.ts";
import type { Aura, Unit } from "../src/engine/types.ts";

interface Tally { hits: number; misses: number; otherMisses: Record<string, number>; debuffs: number[] }
const F = JSON.parse(readFileSync("tests/fixtures/spells/valdris-buffs.json", "utf8")) as {
  sheets: Record<string, { set: number[]; buffs: number[]; stats: Record<string, number> }>;
  horn: { held: boolean; botHolds: boolean; strengthBefore: number; strengthAfter: number; agilityBefore: number; agilityAfter: number };
  hit: { none: Tally; misery: Tally; both: Tally; faerie: Tally; level: number; spellHitRating: number };
};
const spells = (data as unknown as { spells: Record<string, unknown> }).spells;
const base = (cls: string) => sheetOf({ cls, role: "tank", race: 1, icc: false, enhancements: false, buffs: [] });
const valdris = base("deathknight");
/** The engine's sheet with the server's held buffs, each at the amounts Valdris's own cast gives. */
const ours = (buffs: readonly number[]) => {
  const known = buffs.filter((id) => spells[id]);
  return sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false, buffs: known,
    buffAmounts: Object.fromEntries(known.map((id) => [id, castAmounts(valdris, id)])) });
};

/**
 * The attack power as the reference client shows it, which is how the fixture read it (UnitAttackPower, src/world/StatsApi.ts l.84–88):
 * each field times (1 + the multiplier) as a float, Math.round (a tie rounds up). Wow.exe rounds a tie to even (fistp, shownAttackPower,
 * sheet.ts); the full set meets a tie (mods 935 × 1.1f = 1028.5: the reference client shows 1029, Wow.exe 1028).
 */
const referenceShown = (f: { base: number; mods: number; multiplier: number }) => {
  const scale = Math.fround(Math.fround(f.multiplier) + 1);
  return Math.round(Math.fround(scale * f.base)) + Math.round(Math.fround(scale * f.mods));
};

for (const [name, s] of Object.entries(F.sheets)) {
  test(`the set "${name}": the sheet equals the server's (stats, armour, health, attack power)`, () => {
    const o = ours(s.buffs);
    o.stats.forEach((v, i) => assert.equal(v, s.stats[`stat${i + 1}`], `stat${i + 1}`));
    assert.equal(o.maxHealth, s.stats["health"], "health");
    assert.equal(o.armor, s.stats["armor"], "armour");
    assert.equal(referenceShown(o.attackPowerFields), s.stats["ap"], "attack power (the reference client's rounding)");
    assert.ok(Math.abs(shownAttackPower(o.attackPowerFields) - s.stats["ap"]!) <= 1, "attack power (Wow.exe's rounding: a tie a point lower)");
  });
}

/**
 * The set's spells applied one at a time by one caster, in the capture's order, through the engine's stack rules: Aura::CanStackWith
 * (SA l.2061–2213), rule 4 by IsHighestExclusiveAuraEffect (U l.4367–4411) at the caster's amounts, any other refusal the newer
 * replacing the older (_RemoveNoStackAurasDueToAura U l.4742–4751).
 */
function heldAfter(ids: readonly number[]): number[] {
  const isArea = (id: number) => recordOf(id)!.effects.some((e) => e.effect === 35 || e.effect === 65);
  const amount = (id: number) => { const a = castAmounts(valdris, id); return a[Math.min(...Object.keys(a).map(Number))]!; };
  // GetMaxDuration: the provision's duration (SpellDuration.dbc; −1 infinite); a blessing has no cast fields in the records.
  const keys = Object.keys((data as unknown as { providers: Record<string, unknown> }).providers);
  const duration = (id: number) => keys.flatMap((k) => providersOf(k)).find((p) => p.spell === id)!.duration;
  const exclusive = (id: number) => ({ spell: id, amount: amount(id), mask: recordMask(id), maxDuration: duration(id) });
  const held: number[] = [];
  for (const id of ids) {
    let refuse = false;
    for (const h of [...held]) {
      if (canStackWith({ spell: id, caster: 0, area: isArea(id) }, { spell: h, caster: 0, area: isArea(h) })) continue;
      if (checkSpellGroupStackRules(id, h) === STACK_RULE.EXCLUSIVE_HIGHEST) {
        const r = highestExclusive(exclusive(id), exclusive(h));
        if (r === "remove") held.splice(held.indexOf(h), 1); else if (r === "refuse") refuse = true;
        continue;
      }
      held.splice(held.indexOf(h), 1);
    }
    if (!refuse) held.push(id);
  }
  return held;
}

for (const name of ["might+shout", "brilliance+fel", "spirit+fel"]) {
  test(`the set "${name}": the engine's stack rules keep what the server kept (rule 4: the tie goes to the longer duration; rule 3: both)`, () => {
    const s = F.sheets[name]!;
    assert.deepEqual(heldAfter(s.set).sort(), s.set.filter((id) => s.buffs.includes(id)).sort());
  });
}

// ------------------------------------------------------------------ Faerie Fire with Misery (group 1051, rule 3)

const unitBase = { pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" as const }, threat: [], cast: null, swingAt: 0, ai: {} };
const aura = (spell: number, source: number, amounts?: Record<number, number>): Aura => ({ spell, until: Infinity, source, since: 0, ...(amounts ? { amounts } : {}) });
/** Valdris with the hit set's auras (tools/parity-buffs.ts HIT_AURAS), held in the fight (Virulence's and Balance of Power's passives too). */
const caster = (auras: "capped" | "faerie"): Unit => ({ ...unitBase, id: 0, kind: "player", name: "Valdris", cls: "deathknight", role: "tank", level: 80, sheet: valdris,
  auras: (auras === "capped" ? [49568, 28878] : [49568, 33596]).map((id) => aura(id, 0)) });
/** The Heroic Training Dummy, level 83 (the capture's UnitLevel −1 is the client's "??"; the server's level is 83). Faerie Fire's 186 is 3 with Improved Faerie Fire 33602. */
const dummy = (debuffs: readonly number[]): Unit => ({ ...unitBase, id: 1, kind: "boss", name: "Dummy", level: 83,
  auras: debuffs.map((id) => (id === 770 ? aura(770, 0, { 0: -5, 2: 3 }) : aura(id, 1))) });
const chanceOf = (set: "none" | "misery" | "both" | "faerie") =>
  missChance(caster(set === "faerie" ? "faerie" : "capped"), dummy(F.hit[set].debuffs), spellInfo(49909)) / 10000;

test("the capture: the engine's miss chances are the server's spell hit at its rating (MagicSpellHitResult O l.3541–3635)", () => {
  assert.ok(Math.abs(valdris.spellHit - F.hit.spellHitRating) < 0.015, `Valdris's spell hit: ours ${valdris.spellHit}, the server's ${F.hit.spellHitRating}`);
  const rating = Math.trunc((valdris.spellHit + 4) * 100);
  assert.equal(chanceOf("none"), (10000 - (8300 + rating)) / 10000);
  assert.equal(chanceOf("misery"), (10000 - (8600 + rating)) / 10000);
  assert.equal(chanceOf("faerie"), 0, "Faerie Fire's 3 and Balance of Power's 4 reach the cap");
});

test("Faerie Fire with Misery: misses under both (rule 3 keeps 3 %; adding the two would cap at 100 % with none)", () => {
  // Fable's cap method (5 Dec): misery and both are 2.6 % by rule 3, both would be 0 if the two added. n per set as captured.
  assert.ok(F.hit.misery.misses > 0, "Misery alone misses");
  assert.ok(F.hit.both.misses > 0, "both debuffs still miss: the two do not add");
  assert.equal(chanceOf("both"), chanceOf("misery"), "the engine counts group 1051 once");
});

test("the miss counts against the engine's chances: a 4.5-sigma binomial band each; none where the engine says 0", () => {
  for (const set of ["none", "misery", "both", "faerie"] as const) {
    const t = F.hit[set], n = t.hits + t.misses, p = chanceOf(set);
    assert.ok(n >= 300, `${set}: n ${n}`);
    assert.deepEqual(t.otherMisses, {}, `${set}: no other miss kinds`);
    if (p === 0) { assert.equal(t.misses, 0, `${set}: the engine says no miss`); continue; }
    const z = (t.misses - n * p) / Math.sqrt(n * p * (1 - p));
    assert.ok(Math.abs(z) < 4.5, `${set}: ${t.misses} of ${n}, the engine's ${(p * 100).toFixed(2)} % (z ${z.toFixed(2)})`);
  }
});

// ------------------------------------------------------------------ Horn of Winter from another member

test("Horn of Winter from a party member, on the server: Valdris's strength and agility both rise (by the whole 155 agility)", () => {
  assert.ok(F.horn.held && F.horn.botHolds, "both hold Horn of Winter");
  assert.ok(F.horn.strengthAfter > F.horn.strengthBefore, `strength ${F.horn.strengthBefore} → ${F.horn.strengthAfter}`);
  assert.equal(F.horn.agilityAfter - F.horn.agilityBefore, 155, `agility ${F.horn.agilityBefore} → ${F.horn.agilityAfter}`);
});

// S5a1 read SIC l.846–851 (effect 1's TargetA set to 0) as the agility reaching the caster alone, but the correction keeps effect 1's
// TargetB 56 (TARGET_UNIT_CASTER_AREA_RAID), and Spell::SelectSpellTargets selects TargetA and TargetB both (Spell.cpp l.889–890): the
// agility reaches the raid as the strength does. The provider's effects (tools/character-data.ts) now list both.
test("Horn of Winter from a party member, the engine: the received Horn holds both effects and gives the server's strength and agility", () => {
  const horn = providersOf("deathknight:tank").find((p) => p.spell === 57623)!;
  assert.deepEqual(horn.effects.map((e) => e.i), [0, 1], "the provider reaches the raid with strength and agility");
  const mask = horn.effects.reduce((m, e) => m | (1 << e.i), 0);
  const without = ours([]), withHorn = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false, buffs: [57623], buffMasks: { 57623: mask } });
  assert.equal(withHorn.stats[0]! - without.stats[0]!, F.horn.strengthAfter - F.horn.strengthBefore, "strength");
  assert.equal(withHorn.stats[1]! - without.stats[1]!, F.horn.agilityAfter - F.horn.agilityBefore, "agility");
});

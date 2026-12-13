// S5a4 Task 17: a creature's armour with its armour auras (Creature::UpdateArmor SS l.1064–1068, U l.11868–11884); the models' damage
// does not read a provider debuff on a creature (spec "Model bots keep their output models").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { creatureArmor } from "../src/engine/spells/melee.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { dealDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { isProviderDebuff } from "../src/engine/raidBuffs.ts";
import { creatureAttackPower, creatureAttackTime } from "../src/engine/creature.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
/** The boss without any aura (from S5a4's step on, the build puts the raid's debuffs on him). */
const lab = () => {
  const { world } = buildScenario({ profile: "azerothcore", playbook: golden(), start: "pull", difficulty: "10n", seed: 1 });
  const boss = world.units.find((u) => u.kind === "boss")!;
  for (const a of [...boss.auras]) removeAuraEntry(world, boss, a, "default", 0);
  return { world, boss };
};
const named = (world: ReturnType<typeof lab>["world"], name: string) => world.units.find((u) => u.name === name)!;

test("Expose Armor −20 % and Faerie Fire −5 % multiply (groups 1015 and 1019), as AddPct in float (U l.6026–6051)", () => {
  const { world, boss } = lab();
  const base = creatureArmor(world, boss);
  assert.ok(base > 0);
  const rogue = named(world, "Teresa"), druid = named(world, "Yegos");
  // The provider table's Expose Armor (the rogue's trainer spell, S5a1 Task 4: 8647, MOD_RESISTANCE_PCT −20).
  applyAura(world, rogue, boss, spellInfo(8647), 0, unitRng(world, rogue));
  assert.equal(creatureArmor(world, boss), Math.trunc(Math.fround(base * addPct(Math.fround(1), -20))));
  applyAura(world, druid, boss, spellInfo(770), 0, unitRng(world, druid));
  assert.equal(creatureArmor(world, boss), Math.trunc(Math.fround(base * addPct(addPct(Math.fround(1), -20), -5))));
});

test("Faerie Fire and Faerie Fire (Feral) held together: rule 3, one −5 % (group 1019, the highest once, U l.6039–6049)", () => {
  const { world, boss } = lab();
  const base = creatureArmor(world, boss);
  const yegos = named(world, "Yegos"), khaonan = named(world, "Khaonan");
  applyAura(world, yegos, boss, spellInfo(770), 0, unitRng(world, yegos));
  applyAura(world, khaonan, boss, spellInfo(16857), 0, unitRng(world, khaonan));
  assert.equal(boss.auras.filter((a) => a.spell === 770 || a.spell === 16857).length, 2);
  assert.equal(creatureArmor(world, boss), Math.trunc(Math.fround(base * addPct(Math.fround(1), -5))));
});

test("a model's damage at a boss under Earth and Moon: its own amount (the models do not read the debuff), no error", () => {
  const { world, boss } = lab();
  const yegos = named(world, "Yegos"), teresa = named(world, "Teresa");
  applyAura(world, yegos, boss, spellInfo(60433), 0, unitRng(world, yegos));
  const hp = boss.hp;
  dealDamage(world, teresa, boss, 0, 1000);
  assert.equal(hp - boss.hp, 1000);
});

test("the provider debuffs are the table's", () => {
  for (const spell of [770, 16857, 60433, 8647, 58683, 54499, 26017, 68055, 17800]) assert.ok(isProviderDebuff(spell), `${spell}`);
  // Frost Fever is Valdris's kit (a DoT), Improved Scorch a runner's proc: neither is a provider debuff.
  assert.ok(!isProviderDebuff(55095));
});

// 13 Dec 2026: a creature's attack power reads its MOD_ATTACK_POWER auras (HandleAuraModAttackPower SAE l.4922–4930, GetTotalAttackPowerValue
// U l.11981–11990), and the AP debuffs keep the strongest one (group 1062, rule 4: IsHighestExclusiveAura U l.4357–4411).
test("Vindication takes 574 off the boss's attack power; a weaker Demoralizing Shout is refused, and the Shout stays out (U l.4742–4746)", () => {
  const { world, boss } = lab();
  const durgur = named(world, "Durgur"), other = world.units.find((u) => u.kind === "player" && u.cls !== "paladin")!;
  assert.equal(creatureAttackPower(boss, 805), 805);
  applyAura(world, durgur, boss, spellInfo(26017), 0, unitRng(world, durgur));
  // Spell.dbc 26017: −47 + 1, −8.8 a level from SpellLevel 20 to the paladin's 80 (SpellEffectInfo::CalcValue): −574.
  assert.equal(creatureAttackPower(boss, 805), 805 - 574);
  applyAura(world, other, boss, spellInfo(47437), 0, unitRng(world, other));
  assert.ok(!boss.auras.some((a) => a.spell === 47437), "Demoralizing Shout's −411 is weaker than −574: refused");
  assert.equal(creatureAttackPower(boss, 805), 805 - 574);
  // Below 0 the attack power is 0 (U l.11987–11988).
  assert.equal(creatureAttackPower(boss, 500), 0);
});

// S5a4 Task 19, part 1: a creature's attack time with its held haste and slow auras (ApplyAttackTimePercentMod U l.13134–13151 through
// HandleModMeleeSpeedPct SAE l.4840–4857, with the handler's group value).
test("a creature's swing with Frost Fever and Judgements of the Just (group 1059, rule 3): only the larger counts (U l.13134–13151)", () => {
  const { world, boss } = lab();
  const valdris = named(world, "Valdris"), durgur = named(world, "Durgur");
  const base = 2000;
  assert.deepEqual(creatureAttackTime(boss, base), { swing: 2000, attackTime: 2000, pct: 1 });
  const f = Math.fround;
  // GetAttackTime = uint32(field / pct) (Unit.h l.923–927), the swing int32(GetAttackTime × pct) (U l.769–772), all in float.
  const timeOf = (by: number) => { const attackTime = Math.trunc(f(f(base * by) / by)); return { attackTime, swing: Math.trunc(f(attackTime * by)) }; };
  applyAura(world, valdris, boss, spellInfo(55095), 0, unitRng(world, valdris));
  const ff = boss.auras.find((a) => a.spell === 55095)!.amounts![1]!;
  assert.ok(ff < 0);
  assert.equal(creatureAttackTime(boss, base).swing, timeOf(f(f(100 - ff) / 100)).swing);
  applyAura(world, durgur, boss, spellInfo(68055), 0, unitRng(world, durgur));
  const jotj = boss.auras.find((a) => a.spell === 68055)!.amounts![1]!;
  assert.equal(jotj, -20);
  // Judgements of the Just −20 % arrives after Frost Fever: its handler takes Frost Fever's share off and adds its own (SAE l.4847–4856).
  const s = creatureAttackTime(boss, base), want = timeOf(f(120 / 100));
  assert.equal(s.swing, want.swing, "only the larger of the group");
  assert.equal(s.swing, 2398);
  assert.equal(s.attackTime, 1999, "GetAttackTime: the field over the percent, the unhasted time but for the float (Unit.h l.923–927)");
});

test("a slow that comes mid-swing stretches the remaining time (ApplyAttackTimePercentMod's timer, U l.13138–13151)", () => {
  const { world, boss } = lab();
  const durgur = named(world, "Durgur");
  boss.attackBase = 2000; boss.attackTime = 2000; boss.swingAt = 1000;
  world.time = 0;
  applyAura(world, durgur, boss, spellInfo(68055), 0, unitRng(world, durgur));
  const f = Math.fround, by = f(120 / 100);
  // remainingTimePct = timer / (GetAttackTime × pct) before; the timer = uint32(GetAttackTime × pct after × it) (U l.13138–13151).
  const slowed = Math.trunc(f(f(1999 * by) * f(f(1000) / 2000)));
  assert.equal(boss.swingAt, slowed);
  assert.equal(boss.swingAt, 1199);
  removeAuraEntry(world, boss, boss.auras.find((a) => a.spell === 68055)!, "default", 0);
  assert.equal(boss.swingAt, Math.trunc(f(2000 * f(f(slowed) / f(1999 * by)))));
});

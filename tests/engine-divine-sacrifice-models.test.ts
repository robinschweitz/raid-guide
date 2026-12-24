// S6c1 Task 9b: Divine Sacrifice on model members, bounded [Fable, 6 Dec 2026, Q2]:
// 1. Divine Guardian's 70940 (APPLY_AREA_AURA_RAID of MOD_DAMAGE_PERCENT_TAKEN, misc 127: every school, Spell.dbc read 6 Dec 2026; 6 s) on
//    a model: a damage-taken modifier in combat.ts takenModifier for the hit's school;
// 2. the split on a model victim: 30 % of its damage after its own taken step goes to the paladin through his real taken path (absorb.ts
//    splitDamage: his absorbs, the damage event of 64205 from the attacker), with spell_pal_divine_sacrifice's caps (PAL l.629–637);
// 3. the school of a model hit is data: a module spell's record (bosses/casts.ts MODULE_DAMAGE), the white swing's physical; checked at the
//    build. The split's part on the paladin ignores his resistances in a magic school too, as every boss's spell does (24 Dec 2026: until
//    then a rule in a fight with magic damage was refused; docs/GAPS.md);
// 4. the model's absorbs: absorb.ts absorbDamage, one function (S7a1 Task 2 [Fable, 6 Dec 2026, Q1]; tests/engine-pri-model-absorb.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { dealDamage, strike, takenModifier } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { pctOf } from "../src/engine/spells/scripts/common.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { MODULE_DAMAGE } from "../src/engine/bosses/casts.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const DIVINE_SACRIFICE = 64205, DIVINE_GUARDIAN = 70940;

/** The lab (the dummy, Durgur in its raid since S6c1 Task 10) with a model member, Teresa (a rogue: no runner), and the rule at the pull. */
function lab(rule: Partial<Mechanic> | null = {}) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  playbook.raid = [...(playbook.raid ?? []), { name: "Teresa", cls: "rogue", role: "melee" }];
  if (rule) playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id), ...rule }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook });
  const unit = (name: string) => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, durgur: unit("Durgur"), teresa: unit("Teresa"), dummy: inWorld(world).find((u) => u.kind === "boss")! };
}

/** Runs until Teresa holds Durgur's 64205 and 70940 (the rule at the pull), at most 20 s. */
function untilSacrificed(l: ReturnType<typeof lab>) {
  for (let t = 0; t < 400 && !(l.teresa.auras.some((a) => a.spell === DIVINE_SACRIFICE) && l.teresa.auras.some((a) => a.spell === DIVINE_GUARDIAN)); t++) run(l.world, 50, l.systems);
  assert.ok(l.teresa.auras.some((a) => a.spell === DIVINE_SACRIFICE && a.source === l.durgur.id), "Durgur's 64205 on Teresa");
}

test("70940 on a model: its amount lowers the model's damage taken for any school (misc 127), and it is a runner aura of 6 s", () => {
  const l = lab();
  const before = takenModifier(l.teresa, 1);
  untilSacrificed(l);
  const dg = l.teresa.auras.find((a) => a.spell === DIVINE_GUARDIAN)!;
  assert.ok(dg.since !== undefined && dg.until - dg.since === 6000, "a runner aura of 6 s");
  const amount = dg.amounts?.[0];
  assert.ok(amount !== undefined && amount < 0, `70940's amount ${amount}`);
  for (const school of [1, 16, 32]) assert.equal(takenModifier(l.teresa, school), before * addPct(1, amount));
});

test("the split on a model: 30 % of the hit after its taken step goes to Durgur as 64205's damage through his taken path; the model takes the rest", () => {
  const l = lab();
  untilSacrificed(l);
  const from = l.world.events.length;
  const landed = Math.round(10_000 * takenModifier(l.teresa, 1));
  dealDamage(l.world, l.dummy, l.teresa, 0, 10_000);
  const events = eventsOf(l.world.events.slice(from), "damage");
  const onHer = events.find((e) => e.unit === l.teresa.id)!, onHim = events.find((e) => e.unit === l.durgur.id)!;
  const split = pctOf(landed, 30);
  assert.equal(onHer.amount, landed - split);
  assert.equal(onHer.absorbed, split, "the split counts as absorbed (DamageInfo::AbsorbDamage, U l.2649)");
  assert.equal(onHim.spell, DIVINE_SACRIFICE);
  assert.equal(onHim.source, l.dummy.id);
  assert.equal(onHim.amount + (onHim.absorbed ?? 0), split, "his own absorbs may take a part (CalcAbsorbResist(…, true), U l.2666)");
});

test("a creature's white swing at the model splits too (melee.ts creatureSwing's model branch)", () => {
  const l = lab();
  untilSacrificed(l);
  const from = l.world.events.length;
  for (let i = 0; i < 20 && !eventsOf(l.world.events.slice(from), "damage").some((e) => e.unit === l.durgur.id && e.spell === DIVINE_SACRIFICE); i++) strike(l.world, l.dummy, l.teresa, 10_000);
  const hits = eventsOf(l.world.events.slice(from), "damage");
  assert.ok(hits.some((e) => e.unit === l.teresa.id && e.spell === 6603 && (e.absorbed ?? 0) > 0), "her swing's damage less the split");
  assert.ok(hits.some((e) => e.unit === l.durgur.id && e.spell === DIVINE_SACRIFICE), "his part");
});

test("the caps hold on a model's splits: the script's remaining amount falls, and at 0 his 64205 goes", () => {
  const l = lab();
  untilSacrificed(l);
  const own = () => l.durgur.auras.find((a) => a.spell === DIVINE_SACRIFICE && a.source === l.durgur.id && a.area === undefined);
  const state = () => own()?.scripts?.["spell_pal_divine_sacrifice"] as Record<string, number> | undefined;
  const start = state()!["remaining"]!;
  dealDamage(l.world, l.dummy, l.teresa, 0, 10_000);
  assert.ok(state()!["remaining"]! < start);
  for (let i = 0; i < 200 && own(); i++) { l.durgur.hp = l.durgur.maxHp; dealDamage(l.world, l.dummy, l.teresa, 0, 20_000); l.teresa.hp = l.teresa.maxHp; }
  assert.equal(own(), undefined, "removed once the remaining amount is used up (PAL l.633–636)");
});

test("a rule in a fight with magic damage (Marrowgar's Coldflame, Lady Deathwhisper) builds, and a magic hit on a model splits onto the paladin", () => {
  const book = (boss: string) => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    playbook.mechanics = [...(playbook.mechanics ?? []), { id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id) }];
    return playbook;
  };
  for (const boss of ["marrowgar", "deathwhisper", "saurfang"])
    assert.doesNotThrow(() => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book(boss) }), boss);
  // The lab's model under his Divine Sacrifice takes Marrowgar's Coldflame 69146 (frost, 16).
  const l = lab();
  untilSacrificed(l);
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 69146, 10_000);
  assert.ok(eventsOf(l.world.events.slice(from), "damage").some((e) => e.unit === l.durgur.id && e.spell === DIVINE_SACRIFICE), "his part of the frost hit");
});

test("Saurfang 10N with the default raid (models and runners) and the rule at the pull: 70940 on models, their splits on Durgur, no throw", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  playbook.mechanics = [...(playbook.mechanics ?? []), { id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id) }];
  // The five reference rotations: the others play as models (17 Dec 2026: with the rogue's rotation every default member is a runner).
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: REFERENCE_ROTATIONS });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  run(world, 60_000, systems);
  const models = new Set(inWorld(world).filter((u) => u.kind === "player" && !casterState(u)).map((u) => u.id));
  assert.ok(eventsOf(world.events, "aura").some((e) => e.spell === DIVINE_GUARDIAN && e.on && models.has(e.unit)), "70940 on a model");
  assert.ok(eventsOf(world.events, "damage").some((e) => e.unit === durgur.id && e.spell === DIVINE_SACRIFICE), "a split on Durgur");
});

test("every module's damage spell is in its spells and in MODULE_DAMAGE, and every creature hit on a player in the 10N runs names one (or the white swing)", () => {
  for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
    const spells = new Set(Object.values(bossOf(boss).spells));
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook });
    run(world, 90_000, systems);
    const named = new Set(eventsOf(world.events, "damage").filter((e) => world.units[e.source]?.kind !== "player" && world.units[e.unit]?.kind === "player").map((e) => e.spell));
    for (const spell of named) assert.ok(spell === 6603 || (MODULE_DAMAGE.includes(spell) && spells.has(spell)), `${boss}: ${spell}`);
  }
});

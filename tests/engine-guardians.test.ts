// The guardians (17 Dec 2026): src/engine/guardians.ts on the generic summons (summons.ts), their sheet (character/petSheet.ts), their AI
// (petAI.ts) and their scripts. The Shadowfiend 34433 first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { summonStateOf } from "../src/engine/spells/summonData.ts";
import { summonsOf } from "../src/engine/summons.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { kill } from "../src/engine/combat.ts";
import { guardianStateOf } from "../src/engine/guardians.ts";
import type { Unit } from "../src/engine/types.ts";

function priest(role: "ranged" | "healer") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schattenruf", cls: "priest", role }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "priest" });
  const me = world.units.find((u) => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 10, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf(`priest:${role}`);
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const cast = (spell: number) => {
    for (let i = 0; i < 20 && !world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell); i++) { press(spell); run(world, 100, systems); }
    assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell), `${spell} was cast`);
  };
  return { world, systems, me, dummy, cast };
}
const fiendOf = (world: Parameters<typeof summonsOf>[0], me: Unit): Unit => {
  const all = summonsOf(world, me);
  assert.equal(all.length, 1, "one Shadowfiend");
  return all[0]!;
};

test("Shadowfiend: one guardian at the target's place, the owner's level, InitStatsForLevel's stats, 15 s, no Player::GetPet", () => {
  const { world, systems, me, dummy, cast } = priest("ranged");
  const at = { ...dummy.pos };
  cast(34433);
  const fiend = fiendOf(world, me);
  assert.equal(fiend.kind, "pet");
  assert.equal(fiend.name, "Shadowfiend");
  assert.equal(fiend.owner, me.id);
  assert.equal(me.pet, undefined, "a guardian is no Pet (ObjectAccessor::GetPet: HighGuid::Pet only)");
  assert.equal(fiend.level, me.level, "SummonGuardian: the caster's level (SE l.6305)");
  assert.equal(guardianStateOf(fiend)?.entry, 19668);
  const spawn = world.events.find((e) => e.e === "spawn" && e.unit === fiend.id);
  assert.ok(spawn?.e === "spawn" && spawn.pos.x === at.x && spawn.pos.y === at.y, "one guardian: the destination itself, TARGET_DEST_TARGET_ENEMY (SE l.6391–6398)");
  const sheet = fiend.sheet!;
  // pet_levelstats 19668 at 80: health 2937 + (stamina − 90) × 10, mana 5496 + (intellect − 350) × 15 (SS l.1239–1317; the owner's 65 %
  // stamina and 30 % intellect through 35661/35662, PRI l.111–119).
  assert.equal(sheet.maxHealth, 2937 + (sheet.stats[2]! - 90) * 10);
  assert.equal(sheet.maxMana, 5496 + (sheet.stats[3]! - 350) * 15);
  assert.ok(sheet.stats[2]! > 90 && sheet.stats[3]! > 350, "the owner's share");
  assert.equal(sheet.mainHand!.school, 32, "dmgschool 5: shadow (PET l.1124–1127)");
  assert.equal(sheet.mainHand!.min, 80 * 2.5 - 80);
  assert.equal(sheet.mainHand!.max, 80 * 2.5 + 80);
  assert.equal(sheet.mainHand!.delay, 1500, "BaseAttackTime 1500 (PET l.1131–1137)");
  // Armour: level × 50 (its pet_levelstats armour is 0, PET l.1129, l.1168–1169) + (agility − 153) × 2 + 35 % of the owner's (35662, PRI l.100–109).
  const ownerArmor = Math.trunc(Math.max(0, me.sheet!.resistances[0]!) * 35 / 100);
  assert.equal(sheet.armor, 4000 + Math.max(sheet.stats[1]! - 153, 0) * 2 + ownerArmor);
  for (const id of [32233, 61017, 35661, 35662, 35663, 35664, 28305, 8273, 57989]) assert.ok(sheet.auras.includes(id), `passive ${id}`);
  const client = world.events.find((e) => e.e === "clientCast" && e.unit === me.id && e.spell === 34433);
  const castAt = client?.e === "clientCast" ? client.at : Number.NaN;
  assert.equal(summonStateOf(fiend)!.until, castAt + 15_000);
  run(world, 16_000, systems);
  assert.equal(summonsOf(world, me).length, 0, "gone after its 15 s");
});

test("Shadowfiend: it attacks its owner's target and each landed swing returns 5 % of his mana (Mana Leech 28305 → 34650)", () => {
  const { world, systems, me, cast } = priest("ranged");
  cast(34433);
  const fiend = fiendOf(world, me);
  me.power = 0;
  run(world, 6000, systems);
  assert.equal(casterState(fiend)!.melee.target, 0, "SelectNextTarget(true): the owner's victim (PAI l.531–535)");
  const swings = world.events.filter((e) => e.e === "damage" && e.source === fiend.id && e.unit === 0);
  assert.ok(swings.length > 0, "its swings land");
  const leeches = world.events.filter((e) => e.e === "spell" && e.unit === fiend.id && e.spell === 34650);
  assert.ok(leeches.length > 0, "Mana Leech's return cast");
  assert.ok((me.power ?? 0) > 0, "his mana came back");
});

test("Shadowfiend: its owner's death unsummons it (RemoveAllControlled(true), U l.11203–11204)", () => {
  const { world, systems, me, cast } = priest("healer");
  cast(34433);
  fiendOf(world, me);
  kill(world, me);
  run(world, 200, systems);
  assert.equal(summonsOf(world, me).length, 0);
});

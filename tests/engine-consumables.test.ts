// A raid's flasks, food and potions (src/engine/consumables.ts, 20 Dec 2026), the raid's own Heroism (raidHeroism.ts), and the bounding radii
// of the pets and summons (spells/scale.ts ownBoundingRadius), whose lack stopped Lady Deathwhisper's heroic runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario, type ScenarioOptions } from "../src/engine/scenario.ts";
import { inWorld, run, type System } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { SPECS } from "../src/engine/character/specs.ts";
import { consumablesOf, FISH_FEAST, FLASK, POTION_ITEM, potionsOf } from "../src/engine/character/consumables.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast, requestCast } from "../src/engine/spells/runner.ts";
import { ownBoundingRadius } from "../src/engine/spells/scale.ts";
import { summonCreatureOf } from "../src/engine/spells/summonData.ts";
import { spellBaseDamageBonusDone } from "../src/engine/spells/damage.ts";
import { withinBoundaryRadius } from "../src/engine/spells/swing.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { moduleSpellInfo } from "../src/engine/spells/data.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const SPEED = 53908, WILD_MAGIC = 53909, INDESTRUCTIBLE = 53762, RUNIC_MANA = 43186, RUNIC_HEALING = 43185, HEALTHSTONE = 47875, HEROISM = 32182, EXHAUSTION = 57723;
const book = (boss = "saurfang"): Playbook => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8"));
const build = (over: Partial<ScenarioOptions> = {}) => buildScenario({ profile: "rising-gods", playbook: book(), seed: 1, start: "pull", difficulty: "10n", consumables: true, ...over });
const named = (world: World, name: string): Unit => world.units.find((u) => u.name === name)!;
const holds = (u: Unit, spell: number): boolean => u.auras.some((a) => a.spell === spell);
/** The launches of a spell by the unit (its runner log has a row for each target and effect). */
const drunk = (u: Unit, spell: number): number[] => [...new Set(casterState(u)!.log.filter((l) => l.spell === spell).map((l) => l.launched))];
const toPull = (world: World, systems: readonly System[]): void => { while (world.combatStart === null && world.time < 60000) run(world, 50, systems); };

test("every spec has its flask, and potions that exist; another spec is an error", () => {
  for (const key of Object.keys(SPECS)) {
    assert.ok(Object.values<number>(FLASK).includes(consumablesOf(key).flask), key);
    assert.ok(potionsOf(key)[POTION_ITEM.runicHealing], key);
  }
  assert.throws(() => consumablesOf("mage:tank"), /no consumables/);
});

test("flask and Fish Feast on every runner player from the build, the human too; none without the option", () => {
  const { world } = build({ controlled: "ranged", controlledClass: "mage" }), bare = build({ consumables: false }).world;
  for (const u of world.units.filter((x) => x.kind === "player")) {
    assert.ok(holds(u, FISH_FEAST) && Object.values(FLASK).some((f) => holds(u, f)), u.name);
    assert.ok(u.maxHp > named(bare, u.name).maxHp, `${u.name}: Well Fed's stamina`);
    assert.equal(u.hp, u.maxHp);
  }
  assert.ok(!bare.units.some((u) => holds(u, FISH_FEAST)));
  assert.equal(named(bare, "Almaamanar").items?.[POTION_ITEM.wildMagic], undefined);
  // The Frost Wyrm's 125 and the food's 46 spell damage, read at use (damage.ts).
  const power = (w: World) => { const u = named(w, "Almaamanar"); return spellBaseDamageBonusDone(u, 4); };
  assert.equal(power(world) - power(bare), 171);
  // A flask survives death (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD), the food does not.
  const u = named(world, "Teresa");
  kill(world, u);
  assert.ok(holds(u, FLASK.endlessRage) && !holds(u, FISH_FEAST));
});

test("a bot's first potion just before the pull, its second 123 s after it, and none between: one a fight (m_lastPotionId)", () => {
  const { world, systems } = build();
  toPull(world, systems);
  const pull = world.combatStart!, teresa = named(world, "Teresa"), tank = named(world, "Valdris"), mage = named(world, "Almaamanar");
  assert.deepEqual([drunk(teresa, SPEED), drunk(tank, INDESTRUCTIBLE), drunk(mage, WILD_MAGIC)].map((l) => l.length), [1, 1, 1]);
  assert.ok(pull - drunk(teresa, SPEED)[0]! <= 1100);
  // Out of combat its cooldown runs at once, for every potion (category 4, 60 s).
  for (const spell of [SPEED, RUNIC_HEALING]) assert.equal(canCast(world, teresa, { spell, target: teresa.id }, world.time), "cooldown");
  run(world, pull + 122000 - world.time, systems);
  if (teresa.alive) assert.equal(drunk(teresa, SPEED).length, 1);
  run(world, 2000, systems);
  if (teresa.alive) {
    assert.equal(drunk(teresa, SPEED).length, 2);
    assert.equal(casterState(teresa)!.lastPotion, POTION_ITEM.speed, "held until the fight ends");
    assert.equal(canCast(world, teresa, { spell: RUNIC_HEALING, target: teresa.id }, world.time + 120000), "cooldown", "no second one in the fight");
  }
  assert.equal(teresa.items![POTION_ITEM.speed], teresa.alive ? 18 : 19);
});

test("a healer drinks Runic Mana below 40 % mana; at critical health the healthstone, then a healing potion (UsePotionsStrategy.cpp)", () => {
  const { world, systems } = build();
  toPull(world, systems);
  run(world, 5000, systems);
  const priest = named(world, "Stalorent"), rogue = named(world, "Teresa");
  assert.equal(drunk(priest, RUNIC_MANA).length, 0);
  priest.power = Math.floor(priest.maxPower! * 0.39);
  rogue.hp = Math.floor(rogue.maxHp * 0.2);
  // Teresa's first potion still cools down for her healing potion; the healthstone is no potion.
  run(world, 3000, systems);
  assert.equal(drunk(priest, RUNIC_MANA).length, 1);
  assert.deepEqual([drunk(rogue, HEALTHSTONE).length, drunk(rogue, RUNIC_HEALING).length], [1, 0]);
  casterState(rogue)!.cooldowns[RUNIC_HEALING] = 0;
  rogue.hp = Math.floor(rogue.maxHp * 0.2);
  run(world, 1500, systems);
  assert.equal(drunk(rogue, RUNIC_HEALING).length, 1);
});

test("the human drinks by his own press only", () => {
  const { world, systems } = build({ controlled: "ranged", controlledClass: "mage" });
  toPull(world, systems);
  const me = named(world, "Almaamanar");
  assert.equal(drunk(me, WILD_MAGIC).length, 0);
  requestCast(me, { spell: WILD_MAGIC, target: me.id }, world.time);
  run(world, 100, systems);
  assert.equal(drunk(me, WILD_MAGIC).length, 1);
  assert.ok(holds(me, WILD_MAGIC));
});

test("a bot shaman's Heroism 3 s after the pull without a playbook rule, cast through the runner; a human shaman and a rule of the playbook's keep it", () => {
  const after = (over: Partial<ScenarioOptions>): World => { const { world, systems } = build({ ...over }); toPull(world, systems); run(world, 8000, systems); return world; };
  const none = (w: World): void => assert.equal(drunk(named(w, "Naraya"), HEROISM).length, 0);
  // The playbook has its own rule for 10 players since 24 Dec 2026 (heroism-10): without it the raid's default comes.
  const bare = book();
  bare.mechanics = bare.mechanics!.filter((m) => m.kind !== "heroism");
  none(after({}));
  const world = after({ playbook: bare });
  const at = drunk(named(world, "Naraya"), HEROISM);
  assert.equal(at.length, 1);
  assert.ok(at[0]! >= world.combatStart! + 3000 && at[0]! < world.combatStart! + 7000, String(at[0]! - world.combatStart!));
  for (const u of world.units.filter((x) => x.kind === "player" && x.alive)) assert.ok(holds(u, HEROISM) && holds(u, EXHAUSTION), u.name);
  none(after({ controlled: "ranged", controlledClass: "shaman", playbook: bare }));
  const b = structuredClone(bare);
  b.mechanics = [...(b.mechanics ?? []), { id: "lust", kind: "heroism", slots: b.slots.map((s) => s.id), health: 30 }];
  none(after({ playbook: b }));
  none(after({ profile: "azerothcore", playbook: bare }));
});

test("UNIT_FIELD_BOUNDINGRADIUS of a pet (1.0 × its scale) and of a summon (its model's × its scale), Creature::SetObjectScale", () => {
  const { world } = build();
  const hunter = named(world, "Ocnan");
  const wolf = world.units[hunter.pet!]!;
  assert.ok(Math.abs(ownBoundingRadius(wolf)! - wolf.combatReach / 1.5) < 1e-6);
  const spiritWolf = { ...wolf, auras: [], ai: { petKind: "guardian:29264" } } as Unit; // a Spirit Wolf (guardians.ts's pet data)
  const template = summonCreatureOf(29264);
  assert.ok(Math.abs(ownBoundingRadius(spiritWolf)! - template.boundingRadius * template.scale) < 1e-6);
  for (const pet of [wolf, spiritWolf]) { const boss = inWorld(world).find((u) => u.kind === "boss")!; assert.equal(withinBoundaryRadius(world, boss, pet), false); }
});

test("every boss spell that hits a player has its positivity checked (a vanished rogue hit by one: stealthKept), and is negative; the vampires' own heal is positive", () => {
  const { moduleSpells } = JSON.parse(readFileSync("src/generated/characters.json", "utf8")) as { moduleSpells: Record<string, unknown> };
  for (const id of Object.keys(moduleSpells)) assert.equal(isPositiveSpell(moduleSpellInfo(Number(id))), id === "70872", id);
});

test("a talent's passive at its holder answers its positivity by the port (Wild Quiver, Lightning Overload, Vengeance, Threat of Thassarian); another unchecked spell still throws", async () => {
  const { recordOf } = await import("../src/engine/spells/data.ts");
  for (const id of [53217, 30679, 20057, 66192]) assert.equal(isPositiveSpell({ id, ...recordOf(id)! }), true, String(id));
  // Hemorrhage 16511: a talent, but an ability at an enemy (not a passive at its holder): still to be checked by hand.
  assert.throws(() => isPositiveSpell({ id: 16511, ...recordOf(16511)! }), /is not checked/);
});

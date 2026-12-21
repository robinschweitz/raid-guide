import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { kill } from "../src/engine/combat.ts";

test("Stellena's damage spells, Haunt's return heal and Life Tap through the player's bar", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const bar = barOf("warlock:ranged");
  for (const n of [1, 2, 3, 4, 4, 6]) {
    assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n }], []), []);
    run(world, 5000, systems);
  }
  run(world, 20000, systems);
  assert.ok(world.events.some(e => e.e === "heal" && e.spell === 48210 && e.unit === me.id), "Haunt's returning heal");
  for (const spell of [47809, 47813, 47864, 47843]) assert.ok(world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === spell && e.amount > 0).length >= (spell === 47809 ? 1 : 2), `damage from ${spell}`);
  me.power = 100;
  const hp = me.hp;
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: 5 }], []), []);
  run(world, 100, systems);
  assert.ok(me.hp < hp && me.power > 100, "Life Tap spends health and restores mana");
});

test("Drain Soul channels on the raid boss and its damage rises at the execute threshold", () => {
  function damage(fraction: number) {
    const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
    playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
    const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
    const me = world.units.find(u => u.ai.controlled)!;
    me.target = 0;
    world.units[0]!.hp = Math.trunc(world.units[0]!.maxHp * fraction);
    assert.deepEqual(applyInputs(world, me, barOf("warlock:ranged"), [{ kind: "action", n: 7 }], []), []);
    run(world, 16000, systems);
    const hits = world.events.flatMap(e => e.e === "damage" && e.spell === 47855 && e.unit === 0 && e.tick ? [e.amount] : []);
    assert.ok(hits.length >= 4);
    return hits[0]!;
  }
  assert.ok(damage(0.25) >= 3.9 * damage(1));
});

test("Seed detonates once after damage, hitting a nearby add but not a distant one", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const boss = world.units[0]!, me = world.units.find(u => u.ai.controlled)!;
  const extra = (x: number) => addUnit(world, { kind: "boss", name: `Dummy ${x}`, level: 80, pos: { x: boss.pos.x + x, y: boss.pos.y }, maxHp: 1e6 });
  const near = extra(4), far = extra(30);
  me.target = boss.id;
  for (const n of [8, 1, 1, 1]) {
    assert.deepEqual(applyInputs(world, me, barOf("warlock:ranged"), [{ kind: "action", n }], []), []);
    run(world, 3500, systems);
  }
  assert.equal(world.events.filter(e => e.e === "spell" && e.spell === 47834).length, 1);
  assert.ok(world.events.some(e => e.e === "damage" && e.spell === 47834 && e.unit === near.id));
  assert.ok(!world.events.some(e => e.e === "damage" && e.spell === 47834 && e.unit === far.id));
});

test("the three raid curses replace one another; Shadow Ward absorbs shadow and Soulshatter halves existing threat", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!, boss = world.units[0]!;
  me.target = boss.id;
  const bar = barOf("warlock:ranged");
  const press = (id: number) => {
    assert.deepEqual(applyInputs(world, me, bar, [{kind:"action", n: bar.spells.indexOf(id) + 1}], []), []);
    run(world, 2000, systems);
  };
  const curses = [47865, 11719, 50511];
  for (const id of curses) {
    press(id);
    if (!boss.auras.some(a => a.spell === id)) press(id); // a resisted curse is not a replacement
    assert.deepEqual(boss.auras.filter(a => a.source === me.id && curses.includes(a.spell)).map(a => a.spell), [id]);
  }
  press(47891);
  assert.ok(me.auras.find(a => a.spell === 47891)?.amounts?.[0]! > 0);
  boss.threat[me.id] = 10000;
  press(29858);
  assert.equal(boss.threat[me.id], 5000);
});

test("Soul Shards, Healthstone and Soulstone through the bar: reagents, item limits, use and cooldowns", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  const bar = barOf("warlock:ranged");
  // The client's own refusals and the server's (castFailed's named result, else the HUD's word for the reason).
  const press = (id: number) => {
    const from = world.events.length;
    const errors = applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(id) + 1 }], []);
    run(world, 2000, systems);
    return [...errors, ...world.events.slice(from).flatMap(e => e.e === "castFailed" && e.unit === me.id ? [e.result ?? e.reason] : [])];
  };
  me.target = me.id;
  // The raid's Fel Healthstone (specs.ts RAID_CARRY) and the warlock's three shards (SpecDef.carry).
  assert.deepEqual(me.items, { 6265: 3, 36892: 1 });
  // A second healthstone is refused by the healthstone limit category (ItemLimitCategory 3, one).
  assert.deepEqual(press(47878), ["SPELL_FAILED_TOO_MANY_OF_ITEM"]);
  // The healthstone heals, is used up, and its item cooldown is two minutes.
  me.hp = Math.trunc(me.maxHp / 2);
  const hp = me.hp;
  assert.deepEqual(press(47875), []);
  assert.ok(me.hp > hp, "the healthstone heals");
  assert.equal(me.items![36892], undefined);
  assert.ok(casterState(me)!.cooldowns[47875]! - world.time > 115000);
  assert.deepEqual(press(47875), ["SPELL_FAILED_NOT_READY"], "the cooldown is checked before the items");
  delete casterState(me)!.cooldowns[47875];
  assert.deepEqual(press(47875), ["SPELL_FAILED_ITEM_NOT_READY"], "no healthstone left");
  // Create Healthstone: a shard for a new Fel Healthstone (Affliction has no Improved Healthstone: 36892).
  assert.deepEqual(press(47878), []);
  run(world, 3000, systems);
  assert.deepEqual(me.items, { 6265: 2, 36892: 1 });
  // Create Soulstone: a shard, at most one stone; its use puts the stone's aura on the target and uses the stone up.
  assert.deepEqual(press(47884), []);
  run(world, 3000, systems);
  assert.deepEqual(me.items, { 6265: 1, 36892: 1, 36895: 1 });
  assert.deepEqual(press(47884), ["ERR_ITEM_MAX_COUNT"]);
  assert.deepEqual(press(47883), []);
  run(world, 3000, systems);
  assert.ok(me.auras.some(a => a.spell === 47883), "the soulstone's aura");
  assert.deepEqual(me.items, { 6265: 1, 36892: 1 });
  // The last shard goes to Soulshatter; then a shard spell is refused for its reagent.
  me.target = 0;
  assert.deepEqual(press(29858), []);
  assert.deepEqual(me.items, { 36892: 1 });
  me.target = me.id;
  assert.deepEqual(press(47878), ["SPELL_FAILED_REAGENTS"]);
});

test("a reagent gone during the cast fails the cast at its end (CheckCast's CheckItems, S l.3990–4000, l.6245), and takes nothing", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  const bar = barOf("warlock:ranged");
  me.target = me.id;
  // Create Soulstone 47884 (3 s, one Soul Shard): its start finds the shard, its end does not.
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(47884) + 1 }], []), []);
  run(world, 500, systems);
  assert.ok(casterState(me)!.casting, "the cast runs");
  me.items = { 36892: 1 };
  run(world, 4000, systems);
  assert.deepEqual(me.items, { 36892: 1 }, "no soulstone, and no shard taken below none");
});

test("Fel Armor heals 2 % of maximum health a tick while hurt", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.hp = Math.trunc(me.maxHp / 2);
  run(world, 11000, systems);
  const ticks = world.events.flatMap(e => e.e === "heal" && e.spell === 47893 && e.unit === me.id ? [e.amount] : []);
  assert.ok(ticks.length >= 2, "Fel Armor ticks");
  assert.equal(ticks[0], Math.trunc(me.maxHp * 2 / 100));
});

test("Soulstone Resurrection: a death under 47883 keeps Use Soulstone 47882; the death dialog's button brings the warlock back with 5300 health and 4300 mana (P l.12980, SE l.5090–5131)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  const bar = barOf("warlock:ranged");
  me.target = me.id;
  // Without a soulstone a death keeps nothing, and the button does nothing.
  const dead = (unit: typeof me) => { kill(world, unit); return unit.selfRes; };
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(47884) + 1 }], []), []);
  run(world, 5000, systems);
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(47883) + 1 }], []), []);
  run(world, 3000, systems);
  assert.ok(me.auras.some(a => a.spell === 47883));
  assert.equal(dead(me), 47882);
  assert.equal(me.alive, false);
  assert.ok(!me.auras.some(a => a.spell === 47883), "the soulstone's aura goes at death");
  const from = world.events.length;
  applyInputs(world, me, bar, [{ kind: "selfRes" }], []);
  assert.equal(me.alive, true);
  assert.equal(me.hp, Math.min(5300, me.maxHp));
  assert.equal(me.power, Math.min(4300, me.maxPower!));
  assert.equal(me.selfRes, undefined, "used once");
  assert.deepEqual(world.events.slice(from).filter(e => e.e === "resurrect").map(e => e.unit), [me.id]);
  run(world, 3000, systems);
  // A second death keeps nothing: the stone was used up and its aura went.
  assert.equal(dead(me), undefined);
  applyInputs(world, me, bar, [{ kind: "selfRes" }], []);
  assert.equal(me.alive, false);
});

test("Demonic Circle: the summon leaves the circle at the warlock's place; within 40 yd the teleport may be cast and brings her back; beyond it is refused (WARL l.883–955)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!;
  const bar = barOf("warlock:ranged");
  const press = (id: number) => {
    const from = world.events.length;
    const errors = applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(id) + 1 }], []);
    run(world, 1600, systems);
    return [...errors, ...world.events.slice(from).flatMap(e => e.e === "castFailed" && e.unit === me.id ? [e.result ?? e.reason] : [])];
  };
  me.target = null;
  const home = { ...me.pos };
  assert.deepEqual(press(48018), []);
  assert.deepEqual(me.objects?.map(o => [o.entry, o.pos.x, o.pos.y]), [[191083, home.x, home.y]]);
  run(world, 1000, systems);
  assert.ok(me.auras.some(a => a.spell === 62388), "the permission within range");
  // 25 yd away: the teleport brings her back to the circle.
  me.pos = { x: home.x + 25, y: home.y };
  run(world, 1000, systems);
  const from = world.events.length;
  assert.deepEqual(press(48020), []);
  assert.deepEqual(me.pos, home);
  assert.equal(world.events.slice(from).filter(e => e.e === "teleport" && e.unit === me.id).length, 1);
  // 60 yd away: the tick takes the permission, and the teleport is refused for its caster aura.
  run(world, 30_000, systems);
  me.pos = { x: home.x + 60, y: home.y };
  run(world, 1100, systems);
  assert.ok(!me.auras.some(a => a.spell === 62388), "no permission beyond 40 yd");
  assert.deepEqual(press(48020), ["aura"], "CasterAuraSpell 62388 missing (castable.ts; the HUD shows SERVER_ERROR.aura)");
  // A second summon moves the circle (one object in slot 0).
  assert.deepEqual(press(48018), []);
  assert.deepEqual(me.objects?.map(o => [o.pos.x, o.pos.y]), [[home.x + 60, home.y]]);
});

test("the Felhunter: summoned with the warlock, its sheet from pet_levelstats 417 and spell_warl_generic_scaling, Shadow Bite with Improved Felhunter's mana, Spell Lock from the bar (WARL l.307–428, SS l.1239–1317, U l.8507–8510, SE l.445–458)", async () => {
  const { damageDone } = await import("../src/engine/spells/damage.ts");
  const { spellInfo } = await import("../src/engine/spells/data.ts");
  const { buttonStates } = await import("../src/training/actionBar.ts");
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Stellena", cls: "warlock", role: "ranged" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "warlock" });
  const me = world.units.find(u => u.ai.controlled)!, boss = world.units[0]!;
  const pet = world.units[me.pet!]!;
  assert.equal(pet.kind, "pet");
  const s = pet.sheet!, scaling = pet.ai.petScaling as Record<number, number[]>;
  // Guardian::UpdateMaxHealth and UpdateMaxPower with the Felhunter's 9.5 and 11.5 over pet_levelstats 417 at 80 (4787 health, 3077 mana,
  // stamina 328, intellect 150); the scaling auras' stamina and intellect on top of the create stats.
  assert.equal(s.stats[2], 328 + scaling[34947]![0]!);
  assert.equal(s.stats[3], 150 + scaling[34956]![0]!);
  // The dummy stands in map 631: the pet holds its owner's ICC buff (iccBuff.ts; AzerothCore's config 30 %, MOD_INCREASE_HEALTH_PERCENT
  // as TOTAL_PCT, Guardian::UpdateMaxHealth SS l.1239–1283).
  assert.deepEqual(world.iccBuff, { alliance: 73828, horde: 73822 });
  assert.equal(s.maxHealth, Math.trunc(Math.fround(Math.fround(4787 + Math.fround((s.stats[2]! - 328) * 9.5)) * Math.fround(1.3))));
  assert.equal(pet.maxPower, Math.trunc(Math.fround(3077 + Math.fround((s.stats[3]! - 150) * 11.5))));
  assert.equal(s.attackPower, 2 * 314 - 20 + scaling[34947]![1]!);
  assert.equal(s.spellPower, scaling[34947]![2]);
  assert.ok(scaling[34947]![2]! > 0 && scaling[34947]![1]! > scaling[34947]![2]!, "57 % AP and 15 % SP of the warlock's spell power");
  // No happiness for a demon: the hand is the Guardian's damage (246–379 + AP / 14 × 2).
  // × the ICC buff's MOD_DAMAGE_PERCENT_DONE 30 % as the main hand's TOTAL_PCT (UpdateAllDamagePctDoneMods U l.11808–11844).
  assert.equal(s.mainHand!.minDamage, Math.fround(Math.fround(Math.fround(Math.fround(s.attackPower / 14) * 2) + 246) * Math.fround(1.3)));

  // Shadow Bite's 15 % per periodic damage effect of the owner on the victim.
  const bite = spellInfo(54053);
  const base = damageDone(world, pet, boss, bite, 0, 1000, "direct");
  me.target = 0;
  const bar = barOf("warlock:ranged");
  for (const n of [1, 3]) { applyInputs(world, me, bar, [{ kind: "action", n }], []); run(world, 2000, systems); }
  const dots = boss.auras.filter(a => a.source === me.id).length;
  assert.ok(dots >= 2, "the warlock's DoTs on the boss");
  assert.ok(damageDone(world, pet, boss, bite, 0, 1000, "direct") > base, "Shadow Bite gains with the owner's DoTs");
  run(world, 16000, systems);
  const bites = world.events.filter(e => e.e === "spell" && e.unit === pet.id && e.spell === 54053).map(e => e.t);
  assert.ok(bites.length >= 4, "Shadow Bite autocast");
  assert.ok(bites.slice(1).every((t, i) => t - bites[i]! === 2000), `Shadow Bite every 2 s (6 s − Improved Felhunter's 4 s): ${bites}`);
  assert.ok(world.events.some(e => e.e === "spell" && e.unit === pet.id && e.spell === 54425), "Improved Felhunter's mana");
  assert.ok(pet.power! > pet.maxPower! - 300, "its mana stays near full");

  // Spell Lock from the warlock's bar: the pet casts it at her target; its silence lands; the button shows the pet's cooldown.
  const n = bar.spells.indexOf(19647) + 1;
  assert.ok(n > 0 && bar.pet?.includes(19647));
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n }], []), []);
  run(world, 500, systems);
  assert.ok(world.events.some(e => e.e === "spell" && e.unit === pet.id && e.spell === 19647 && e.target === 0), "the pet casts Spell Lock");
  assert.ok(boss.auras.some(a => a.spell === 24259 && a.source === pet.id), "the silence");
  assert.ok(buttonStates(world, me, bar, world.time)[n - 1]!.left > 20000, "the pet's 24 s cooldown on the button");
});

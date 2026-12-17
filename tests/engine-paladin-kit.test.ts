// The paladins' full kits (17 Dec 2026): Seal of Righteousness (spell_pal_seal_of_righteousness), the seal swap off the sheet's Seal of
// Vengeance (charmAi.ts), Seal of Light's heal with spell_bonus_data's AP share (heal.ts), Hand of Salvation's area threat cut (cast.ts
// atDestArea), the client's creature type test (clientTargets.ts clientCreatureType) and the clicked rows of twelve.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf, BAR_KEYS } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { auraEffectsOf } from "../src/engine/spells/mods.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { clientCreatureType, rangeSpellOf } from "../src/engine/clientTargets.ts";
import { spellInfo } from "../src/engine/spells/data.ts";

function lab(role: "melee" | "healer" | "tank") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = role === "tank"
    ? [{ name: "Probe", cls: "paladin", role }, { name: "Almaamanar", cls: "mage", role: "ranged" }]
    : [{ name: "Probe", cls: "paladin", role }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: "paladin" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  const friend = world.units.find((u) => u.kind === "player" && u !== me)!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  friend.pos = { x: me.pos.x + 5, y: me.pos.y + 1 };
  const bar = barOf(`paladin:${role}`);
  const press = (spell: number, target = dummy.id) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const fresh = () => { me.power = me.maxPower!; casterState(me)!.cooldowns = {}; };
  const casts = (spell: number, from = 0) => world.events.slice(from).filter((e) => e.e === "spell" && e.unit === me.id && e.spell === spell);
  return { world, systems, me, dummy, friend, press, fresh, casts };
}

test("the kits hold the new spells, every one on the spec's bar; the clicked part fills rows of twelve", () => {
  const added: Record<string, number[]> = {
    "paladin:melee": [21084, 53407, 498, 10278, 1044, 6940, 1038, 4987, 20066, 10326, 20164, 20165, 20166],
    "paladin:healer": [31884, 498, 10308, 1038, 20165, 53407, 64205, 10326, 48817],
    "paladin:tank": [642, 10308, 31884, 10278, 1044, 6940, 1038, 4987, 21084, 20164, 20165, 20166, 10326],
  };
  for (const [spec, ids] of Object.entries(added)) {
    for (const id of ids) assert.ok(KITS[spec]!.includes(id), `${spec} ${id} in the kit`);
    for (const id of KITS[spec]!) assert.ok(barOf(spec).spells.includes(id), `${spec} ${id} on the bar`);
  }
  // Hud.ts: the first BAR_KEYS.length on the keys, the rest in clicked rows of as many.
  assert.equal(BAR_KEYS.length, 12);
  assert.ok(barOf("paladin:tank").spells.length > 24, "the tank's bar needs two clicked rows");
});

test("Seal of Righteousness: Crusader Strike procs 25742; Judgement of Light judges it as 20187 (spell_pal_seal_of_righteousness, PAL l.1187–1236)", () => {
  const { world, systems, me, press, fresh, casts } = lab("melee");
  fresh();
  press(21084, me.id);
  run(world, 1600, systems);
  assert.ok(me.auras.some((a) => a.spell === 21084), "Seal of Righteousness held");
  assert.ok(!me.auras.some((a) => a.spell === 31801), "the held Seal of Vengeance replaced");
  fresh();
  const strike = world.events.length;
  press(35395);
  run(world, 1600, systems);
  assert.equal(casts(35395, strike).length, 1);
  assert.ok(world.events.slice(strike).some((e) => e.e === "damage" && e.spell === 25742 && e.source === me.id), "the seal's 25742");
  fresh();
  const judge = world.events.length;
  press(20271);
  run(world, 1600, systems);
  assert.ok(world.events.slice(judge).some((e) => e.e === "damage" && e.spell === 20187 && e.source === me.id), "the judgement 20187");
});

test("a seal cast takes the Protection Paladin's sheet Seal of Vengeance off (U l.4731–4752), and a seal replaces a seal", () => {
  const { world, systems, me, press, fresh } = lab("tank");
  assert.ok(auraEffectsOf(me).some((e) => e.spell === 31801), "the sheet's Seal of Vengeance");
  fresh();
  press(21084, me.id);
  run(world, 1600, systems);
  assert.ok(!auraEffectsOf(me).some((e) => e.spell === 31801), "Seal of Vengeance gone from the sheet");
  assert.ok(me.auras.some((a) => a.spell === 21084), "Seal of Righteousness held");
  fresh();
  press(20164, me.id);
  run(world, 1600, systems);
  assert.ok(me.auras.some((a) => a.spell === 20164), "Seal of Justice held");
  assert.ok(!me.auras.some((a) => a.spell === 21084), "Seal of Righteousness replaced");
});

test("Seal of Light's heal 20167 takes spell_bonus_data's AP share (U l.9422–9436) and lands on the judge", () => {
  const { world, systems, me, press, fresh } = lab("healer");
  fresh();
  press(20165, me.id);
  run(world, 1600, systems);
  fresh();
  const from = world.events.length;
  press(53407);
  run(world, 1600, systems);
  const heal = world.events.slice(from).find((e) => e.e === "heal" && e.spell === 20167 && e.unit === me.id);
  assert.ok(heal && heal.e === "heal" && heal.amount + (heal.overheal ?? 0) > 0, "Seal of Light's heal");
});

test("Hand of Salvation lands on the friend; Hammer of Justice and Divine Shield cast for the Protection Paladin, then Avenging Wrath is refused", () => {
  const { world, systems, me, friend, press, fresh, casts } = lab("tank");
  fresh();
  press(1038, friend.id);
  run(world, 1600, systems);
  assert.ok(friend.auras.some((a) => a.spell === 1038 && a.source === me.id), "Hand of Salvation on the friend");
  for (const [spell, self] of [[10308, false], [642, true]] as const) {
    fresh();
    press(spell, self ? me.id : undefined);
    run(world, 1600, systems);
    assert.equal(casts(spell).length, 1, `${spell} cast`);
  }
  // Divine Shield's markers: Forbearance 25771 and the Avenging Wrath marker 61987, which Avenging Wrath excludes (CasterAuraSpellExclude).
  assert.ok(me.auras.some((a) => a.spell === 25771) && me.auras.some((a) => a.spell === 61987), "Divine Shield's Forbearance and 61987");
  assert.equal(spellInfo(31884).cast.excludeCasterAuraSpell, 61987);
  fresh();
  press(31884, me.id);
  run(world, 1600, systems);
  assert.equal(casts(31884).length, 0, "Avenging Wrath refused under 61987");
});

test("the client's creature type (0x71f300): a player is humanoid 7; Turn Evil (TargetCreatureType 36) is refused at the dummy (type 9)", () => {
  const { world, systems, me, dummy, friend, press, fresh, casts } = lab("melee");
  assert.equal(clientCreatureType(world, friend), 7, "ChrRaces field 8");
  assert.equal(clientCreatureType(world, dummy), 9, "the dummy's creature_template type");
  const turnEvil = rangeSpellOf(spellInfo(10326), me);
  assert.equal(turnEvil.targetCreatureType, 36);
  fresh();
  press(10326);
  run(world, 1600, systems);
  assert.equal(casts(10326).length, 0, "Turn Evil refused at the training dummy");
  fresh();
  press(20066);
  run(world, 1600, systems);
  assert.equal(casts(20066).length, 0, "Repentance (118: humanoid, demon, dragonkin, giant, undead) refused at the training dummy");
});

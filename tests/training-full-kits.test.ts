// The warlock's and the shamans' full kits (17 Dec 2026, specs.ts KITS): the new bar spells cast from the HUD's bar, and the mechanics
// built for them: Heroism (spell_sha_heroism SHA l.882–909), Earthliving Weapon (spell_sha_earthliving_weapon SHA l.712–755), Reincarnation
// (Player::GetResurrectionSpellId P l.12998–13000, spells/selfRes.ts) and the Felhunter's Devour Magic (Spell::EffectDispel SE l.2822–2832).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { clientGroundDecal } from "../src/engine/clientInput.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { kill } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { castSpeedOf } from "../src/engine/spells/damage.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { secondDummy } from "./dk-helpers.ts";

function raid(cls: "shaman" | "warlock", role: string) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls, role }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: cls });
  const me = world.units.find(u => u.ai.controlled)!;
  const valdris = world.units.find(u => u.name === "Valdris")!;
  me.target = 0;
  const bar = barOf(`${cls}:${role}`);
  const press = (spell: number, target = 0) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n }], []), []);
  };
  const waitCooldown = (spell: number) => { const cd = casterState(me)!.cooldowns[spell] ?? 0; if (cd > world.time) run(world, cd - world.time + 50, systems); };
  return { world, systems, me, valdris, bar, press, waitCooldown };
}

test("the full kits keep each starter's keyed row and append the new spells (actionBar.ts: the first 12 on the keys)", () => {
  const starters: Record<string, number[]> = {
    "shaman:healer": [61301, 55459, 49273, 49276, 49284, 16188, 55198, 51886, 57960, 57994],
    "shaman:ranged": [49238, 49271, 49233, 60043, 49231, 49236, 16166, 57994, 8012, 57960, 49281],
    "shaman:melee": [17364, 60103, 49231, 49233, 49236, 49238, 49271, 30823, 57994, 49281],
    "warlock:ranged": [47809, 47813, 47864, 47843, 57946, 59164, 47855, 47836, 47865, 11719, 50511, 47891, 29858, 47893, 47878, 47875, 47884, 47883, 48018, 48020],
  };
  for (const [key, starter] of Object.entries(starters)) assert.deepEqual(KITS[key]!.slice(0, starter.length), starter, `${key}'s starter first`);
  for (const key of ["shaman:healer", "shaman:ranged", "shaman:melee"]) assert.ok(KITS[key]!.includes(32182), `${key}: Heroism`);
  const warlock = barOf("warlock:ranged");
  assert.deepEqual(warlock.pet, [19647, 48011], "the Felhunter's buttons: Spell Lock and Devour Magic");
});

test("Heroism: the raid in range gains it and Exhaustion; a member with Exhaustion is left out; it speeds the shaman's casts", () => {
  const { world, systems, me, valdris, press } = raid("shaman", "healer");
  const mage = world.units.find(u => u.name === "Almaamanar")!;
  run(world, 500, systems);
  // The mage already exhausted (as by another shaman's Heroism): spell_sha_heroism's target filter (SHA l.889–894) leaves her out.
  applyAura(world, mage, mage, spellInfo(57723), world.time, unitRng(world, mage));
  const before = castSpeedOf(me);
  press(32182, me.id);
  run(world, 500, systems);
  for (const u of [me, valdris]) {
    assert.ok(u.auras.some(a => a.spell === 32182 && a.source === me.id), `${u.name} has Heroism`);
    assert.ok(u.auras.some(a => a.spell === 57723), `${u.name} is exhausted`);
  }
  assert.ok(!mage.auras.some(a => a.spell === 32182), "the exhausted mage has no Heroism");
  assert.ok(castSpeedOf(me) < before, `the shaman's casts are faster: ${before} → ${castSpeedOf(me)}`);
});

test("Earthliving Weapon procs its HoT 52000 from the healer's heals (SHA l.712–755: 20 %)", () => {
  const { world, systems, me, valdris, press, waitCooldown } = raid("shaman", "healer");
  for (let i = 0; i < 12; i++) { waitCooldown(49276); press(49276, valdris.id); run(world, 1700, systems); }
  const heals = world.events.filter(e => e.e === "spell" && e.unit === me.id && e.spell === 49276).length;
  const hots = world.events.filter(e => e.e === "aura" && e.spell === 52000 && e.on && e.source === me.id).length;
  assert.ok(heals >= 10, `Lesser Healing Waves: ${heals}`);
  assert.ok(hots > 0 && hots < heals, `Earthliving HoTs: ${hots} of ${heals} heals`);
});

test("the shamans' new spells: Restoration's damage, the others' heals and Cure Toxins' refusal without a poison", () => {
  {
    const { world, systems, me, press } = raid("shaman", "healer");
    for (const spell of [49233, 49238, 49271, 49236]) { press(spell); run(world, 3000, systems); }
    for (const spell of [49233, 49238, 49271, 49236])
      assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === spell && e.amount > 0), `Restoration's ${spell} hits the dummy`);
  }
  for (const role of ["ranged", "melee"]) {
    const { world, systems, me, valdris, press } = raid("shaman", role);
    for (const spell of [49273, 49276, 55459]) { press(spell, valdris.id); run(world, 3500, systems); }
    for (const spell of [49273, 49276, 55459])
      assert.ok(world.events.some(e => e.e === "heal" && e.source === me.id && e.spell === spell), `${role}'s ${spell} heals`);
    const n = barOf(`shaman:${role}`).spells.indexOf(526) + 1;
    me.target = valdris.id;
    applyInputs(world, me, barOf(`shaman:${role}`), [{ kind: "action", n }], []);
    run(world, 500, systems);
    assert.ok(!world.events.some(e => e.e === "spell" && e.unit === me.id && e.spell === 526), "nothing to cure: refused");
  }
});

test("Reincarnation: each shaman keeps 21169 at death (the Glyph of Renewed Life), lives with 20 %, and not twice in 30 min", () => {
  for (const role of ["healer", "ranged", "melee"]) {
    const { world, systems, me, bar } = raid("shaman", role);
    run(world, 1000, systems);
    assert.ok(me.sheet!.auras.includes(58059), "the premade holds the glyph");
    kill(world, me);
    assert.equal(me.selfRes, 21169, `${role}: Reincarnation kept at death`);
    applyInputs(world, me, bar, [{ kind: "selfRes" }], []);
    assert.ok(me.alive, "alive again");
    assert.equal(me.hp, Math.trunc(me.maxHp * 20 / 100), "20 % health (EffectSelfResurrect)");
    assert.equal(me.power, Math.trunc(me.maxPower! * 20 / 100), "20 % mana");
    assert.equal(casterState(me)!.cooldowns[21169], world.time + 1_800_000, "its 30 min cooldown");
    run(world, 1000, systems);
    kill(world, me);
    assert.equal(me.selfRes, undefined, "no second Reincarnation while it cools down");
  }
});

test("the warlock's new spells hit the dummy; Rain of Fire ticks; Hellfire burns her", () => {
  const { world, systems, me, bar, press } = raid("warlock", "ranged");
  for (const spell of [47811, 47838, 47815, 47825]) { press(spell); run(world, 6500, systems); }
  for (const spell of [47811, 47838, 47815, 47825])
    assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === spell && e.amount > 0), `${spell} hits the dummy`);
  // Drain Life's hit can miss (a spell hit roll): pressed until a channel lands, at most four times.
  for (let i = 0; i < 4 && !world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 47857); i++) { press(47857); run(world, 6000, systems); }
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === 47857), "Drain Life's damage");
  assert.ok(world.events.some(e => e.e === "heal" && e.unit === me.id && e.spell === 47857), "Drain Life's heal");
  press(47820); applyInputs(world, me, bar, [{ kind: "ground", x: world.units[0]!.pos.x, y: world.units[0]!.pos.y }], []); run(world, 9000, systems);
  assert.ok(world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === 47818).length >= 3, "Rain of Fire's ticks on the dummy");
  press(47823, me.id); run(world, 16000, systems);
  assert.ok(world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === me.id && e.spell === 47823).length >= 10, "Hellfire's self damage");
});

test("Rain of Fire from the bar waits for its ground point and lands where it is clicked (clientInput.ts clientTargetGround): its area aura on the dummy, ticks within 8 yd only", () => {
  const { world, systems, me, bar, press } = raid("warlock", "ranged");
  const dummy = world.units[0]!;
  const near = secondDummy(world, { x: dummy.pos.x + 6, y: dummy.pos.y }), far = secondDummy(world, { x: dummy.pos.x, y: dummy.pos.y + 12 });
  me.pos = { x: dummy.pos.x - 25, y: dummy.pos.y };
  press(47820);
  assert.equal(casterState(me)!.client.targeting, 47820, "targeting mode (0x80cce0 at 0x80d7f1)");
  assert.equal(clientGroundDecal(world, me, dummy.pos)!.reach, "in");
  assert.equal(clientGroundDecal(world, me, { x: me.pos.x - 40, y: me.pos.y })!.reach, "out");
  assert.equal(clientGroundDecal(world, me, { x: me.pos.x - 200, y: me.pos.y })!.reach, "none");
  assert.equal(clientGroundDecal(world, me, dummy.pos)!.radius, 8);
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "ground", x: dummy.pos.x, y: dummy.pos.y }], []), []);
  assert.equal(casterState(me)!.client.targeting, null);
  run(world, 9000, systems);
  // The dynamic object's DUMMY aura 47820 at TARGET_DEST_DYNOBJ_ENEMY on the units within its 8 yd, the tick 47818 at the channel's
  // destination (TARGET_DEST_CHANNEL_TARGET 76, TARGET_UNIT_DEST_AREA_ENEMY 16 of 8 yd), as Volley's (tests/engine-hun-volley.test.ts).
  assert.ok(world.events.some(e => e.e === "aura" && e.unit === dummy.id && e.spell === 47820 && e.on), "the area aura on the dummy");
  const ticks = (id: number) => world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === id && e.spell === 47818).length;
  assert.equal(ticks(dummy.id), 4, "four 2 s ticks over the 8 s channel");
  assert.equal(ticks(near.id), 4);
  assert.equal(ticks(far.id), 0, "none beyond 8 yd of the destination");
});

test("Devour Magic from the bar: the Felhunter dispels a magic aura at the selection and heals itself (SE l.2822–2832)", () => {
  const { world, systems, me, valdris, press } = raid("warlock", "ranged");
  run(world, 10000, systems);
  const pet = world.units[me.pet!]!;
  // The mage's Living Bomb (a magic debuff, DispelType 1) on Valdris. Arcane Subtlety (the mage's 12592: SPELLMOD_RESIST_DISPEL_CHANCE 30) leaves a
  // 70 % chance (Aura::CalcDispelChance SA l.1255–1274): pressed until one succeeds, at most six times, each after the 8 s cooldown.
  const mage = world.units.find(u => u.name === "Almaamanar")!;
  pet.hp -= 3000;
  const dispelled = () => world.events.some(e => e.e === "dispel" && e.source === pet.id && e.unit === valdris.id && e.spell === 48011 && e.aura === 55360);
  for (let i = 0; i < 6 && !dispelled(); i++) {
    applyAura(world, mage, valdris, spellInfo(55360), world.time, unitRng(world, mage));
    press(48011, valdris.id);
    run(world, 8100, systems);
  }
  assert.ok(dispelled(), "Living Bomb dispelled");
  assert.ok(!valdris.auras.some(a => a.spell === 55360), "gone from Valdris");
  const heal = world.events.find(e => e.e === "heal" && e.unit === pet.id && e.spell === 19658);
  assert.ok(heal && heal.e === "heal" && heal.amount >= 1150, "the Felhunter's heal for effect 1's 1150, with its bonuses");
  // Nothing to dispel: the pet's cast is refused, no heal.
  const heals = world.events.filter(e => e.e === "heal" && e.spell === 19658).length;
  press(48011, valdris.id);
  run(world, 1500, systems);
  assert.equal(world.events.filter(e => e.e === "heal" && e.spell === 19658).length, heals, "no heal without a dispel");
});

test("the other stages' spells on the full bars: Curse of Doom and Shadowflame at the dummy; Thunderstorm; Ghost Wolf", () => {
  {
    const { world, systems, me, press, waitCooldown } = raid("warlock", "ranged");
    for (const spell of [47867, 61290]) { waitCooldown(spell); press(spell); run(world, 2000, systems); }
    assert.ok(world.units[0]!.auras.some(a => a.spell === 47867 && a.source === me.id), "Curse of Doom on the dummy");
    assert.ok(world.events.some(e => e.e === "spell" && e.unit === me.id && e.spell === 61290), "Shadowflame cast");
  }
  for (const role of ["healer", "ranged", "melee"]) {
    const { world, systems, me, press } = raid("shaman", role);
    press(2645, me.id); run(world, 2600, systems);
    assert.ok(me.auras.some(a => a.spell === 2645), `${role}: Ghost Wolf held`);
  }
  {
    const { world, systems, me, press } = raid("shaman", "ranged");
    press(59159, me.id); run(world, 1000, systems);
    assert.ok(world.events.some(e => e.e === "spell" && e.unit === me.id && e.spell === 59159), "Thunderstorm cast");
  }
});

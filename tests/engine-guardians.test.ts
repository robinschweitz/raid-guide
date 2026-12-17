// The guardians (17 Dec 2026): src/engine/guardians.ts on the generic summons (summons.ts), their sheet (character/petSheet.ts), their AI
// (petAI.ts) and their scripts. The Shadowfiend 34433 first, then Force of Nature 33831.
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
import { totalAttackPower } from "../src/engine/character/sheet.ts";
import { boundingRadiusOf } from "../src/engine/spells/jump.ts";
import { threatValue } from "../src/engine/combat.ts";

function priest(role: "ranged" | "healer") { return runner("priest", role); }
function runner(cls: "priest" | "druid" | "shaman" | "mage" | "deathknight", role: string) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wächter", cls, role }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: cls });
  const me = world.units.find((u) => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 10, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf(`${cls}:${role}`);
  // A ground-targeted spell takes the click on the dummy (clientSpellTargetUnit: its position).
  const press = (spell: number, ground = false) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, ground ? [{ kind: "action", n }, { kind: "target", unit: 0 }] : [{ kind: "action", n }], []);
  };
  const cast = (spell: number, ground = false) => {
    for (let i = 0; i < 30 && !world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell); i++) { press(spell, ground); run(world, 100, systems); }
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

test("Force of Nature: three treants around the ground point, the class's base stats, 30 s, and they join the owner's attack", () => {
  const { world, systems, me, dummy, cast } = runner("druid", "ranged");
  const at = { ...dummy.pos };
  cast(33831, true);
  const treants = summonsOf(world, me);
  assert.equal(treants.length, 3, "the properties 1562's count: the effect's 3 (SE l.2484–2507)");
  const client = world.events.find((e) => e.e === "clientCast" && e.unit === me.id && e.spell === 33831);
  const castAt = client?.e === "clientCast" ? client.at : Number.NaN;
  for (const t of treants) {
    assert.equal(t.name, "Treant");
    assert.equal(guardianStateOf(t)?.entry, 1964);
    assert.ok(Math.hypot(t.pos.x - at.x, t.pos.y - at.y) <= 5, "GetRandomPoint(dest, 5) (SE l.6399–6404)");
    const sheet = t.sheet!;
    // No pet_levelstats row: warrior class 80's BaseHealth[1] 9215 × min(1, ModHealth 0.45) = 4146, + (stamina − 25) × 10 (PET l.1181–1197).
    assert.equal(sheet.maxHealth, 4146 + (sheet.stats[2]! - 25) * 10);
    assert.equal(sheet.mainHand!.school, 1);
    assert.equal(sheet.mainHand!.min, 80 * 2.5 - 80);
    assert.equal(sheet.mainHand!.max, 80 * 2.5 + 80);
    assert.equal(sheet.mainHand!.delay, 2000);
    for (const id of [32233, 61017, 35669, 35670, 35671, 35672]) assert.ok(sheet.auras.includes(id), `passive ${id}`);
    assert.ok(t.auras.some((a) => a.spell === 50419 && a.source === t.id), "Brambles, its addon aura held (LoadCreaturesAddon)");
    assert.equal(summonStateOf(t)!.until, castAt + 30_000);
  }
  // Effect 1's PERIODIC_DUMMY on the enemies within 2 yd of the point: the dummy (no tick, SAE l.5975–6033).
  assert.ok(dummy.auras.some((a) => a.spell === 33831), "the destination's enemy holds effect 1");
  // Wrath at the dummy: OwnerAttacked to every controlled unit (S l.3966–3976), and they swing.
  cast(48461);
  run(world, 5000, systems);
  for (const t of treants) assert.equal(casterState(t)!.melee.target, 0, `${t.id} attacks the owner's target`);
  assert.ok(world.events.some((e) => e.e === "damage" && treants.some((t) => t.id === e.source) && e.unit === 0), "their swings land");
  run(world, 26_000, systems);
  assert.equal(summonsOf(world, me).length, 0, "gone after their 30 s");
});


/** CalculatePct on an int32 (Util.h l.52–55). */
const pct = (base: number, p: number): number => Math.trunc(Math.fround(Math.fround(base * p) / 100));

test("Feral Spirit: two wolves before the shaman, InitStatsForLevel's ×4 weapon, the scaling from his attack power, 45 s", () => {
  const { world, systems, me, cast } = runner("shaman", "melee");
  const front = { x: me.pos.x + 2 * Math.cos(me.facing), y: me.pos.y + 2 * Math.sin(me.facing) };
  cast(51533);
  const wolves = summonsOf(world, me);
  assert.equal(wolves.length, 2, "the properties 1161's count: the effect's 2 (SE l.2484–2507)");
  const client = world.events.find((e) => e.e === "clientCast" && e.unit === me.id && e.spell === 51533);
  const castAt = client?.e === "clientCast" ? client.at : Number.NaN;
  // 35674's attack power and spell damage: 30 % + the premade's Glyph of Feral Spirit 63271 (30) of the owner's (SHA l.232–260).
  const share = pct(Math.max(0, Math.trunc(totalAttackPower(me.sheet!))), 60);
  for (const w of wolves) {
    assert.equal(w.name, "Spirit Wolf");
    assert.equal(guardianStateOf(w)?.entry, 29264);
    assert.ok(Math.hypot(w.pos.x - front.x, w.pos.y - front.y) <= 5 + 1e-3, "GetRandomPoint(2 yd before him, 5) (SE l.6399–6404)");
    const sheet = w.sheet!;
    assert.equal(sheet.mainHand!.min, 80 * 4 - 80, "PET l.1340–1341");
    assert.equal(sheet.mainHand!.max, 80 * 4 + 80);
    assert.equal(sheet.mainHand!.delay, 1500, "BaseAttackTime 1500");
    for (const id of [32233, 58877, 61017, 35674, 35675, 35676]) assert.ok(sheet.auras.includes(id), `passive ${id}`);
    assert.equal(sheet.attackPower, 2 * 22 - 20 + share, "Guardian::UpdateAttackPowerAndDamage: 2 × str − 20 + 35674's share");
    assert.equal(sheet.spellPower, share, "35674's MOD_DAMAGE_DONE (misc 126)");
    assert.equal(sheet.armor, 80 * 50, "35676's armour keeps the DBC's 0 (no amount hook for it, SHA l.295–296)");
    assert.equal(summonStateOf(w)!.until, castAt + 45_000);
  }
  // HandlePeriodic every 1 s (SHA l.272–292): the owner's attack power again.
  me.sheet = { ...me.sheet!, attackPowerFields: { ...me.sheet!.attackPowerFields, mods: me.sheet!.attackPowerFields.mods + 1000 } };
  run(world, 1100, systems);
  const after = pct(Math.max(0, Math.trunc(totalAttackPower(me.sheet!))), 60);
  for (const w of wolves) assert.equal(w.sheet!.attackPower, 2 * 22 - 20 + after, "recalculated within 1 s");
  run(world, 45_000, systems);
  assert.equal(summonsOf(world, me).length, 0, "gone after their 45 s");
});

test("Feral Spirit: each wolf leaps behind its owner's target (Spirit Wolf Leap 58867, JUMP_DEST at CalculateJumpSpeeds' 60 yd/s), bashes and swings", () => {
  const { world, systems, me, dummy, cast } = runner("shaman", "melee");
  me.pos = { x: dummy.pos.x + 25, y: dummy.pos.y };
  me.target = 0;
  cast(51533);
  const wolves = summonsOf(world, me);
  // The owner's harmful spell tells them (OwnerAttacked): Earth Shock at the dummy.
  cast(49231);
  run(world, 6000, systems);
  // TARGET_DEST_TARGET_BACK 65: radius 1 + the dummy's bounding radius behind it; TARGET_DEST_DEST_RANDOM 86: within 1 yd of that.
  const behind = 1 + boundingRadiusOf(world, dummy);
  const back = { x: dummy.pos.x + behind * Math.cos(dummy.facing + Math.PI), y: dummy.pos.y + behind * Math.sin(dummy.facing + Math.PI) };
  for (const w of wolves) {
    const leap = world.events.find((e) => e.e === "spell" && e.unit === w.id && e.spell === 58867);
    assert.ok(leap?.e === "spell" && leap.target === 0, `${w.id} leapt at the dummy`);
    const jump = world.events.find((e) => e.e === "move" && e.unit === w.id && e.speed > 50);
    assert.ok(jump?.e === "move", "its jump");
    // runSpeed 7 × speed_run 2.14286 × 3 × ValueMultiplier 3 = 135, against max(28, GetSpeed(MOVE_RUN) 15 × 4): 60 (SE l.1219–1223).
    assert.ok(Math.abs(jump.speed - 60) < 1e-3, `speedXY ${jump.speed}`);
    assert.ok(Math.hypot(jump.to.x - back.x, jump.to.y - back.y) <= 1 + 1e-3, "within 1 yd of the dummy's back");
    assert.equal(casterState(w)!.melee.target, 0, "then its chase and swings go on");
  }
  assert.ok(world.events.some((e) => e.e === "aura" && e.unit === 0 && e.spell === 58861 && e.on), "Bash 58861 stuns the dummy (mechanical: not immune to stun)");
  assert.ok(world.events.some((e) => e.e === "damage" && wolves.some((w) => w.id === e.source) && e.unit === 0), "their swings land");
});

test("Feral Spirit: Spirit Hunt 58877 heals the owner and the wolf for 150 % of each swing's damage (spell_sha_spirit_hunt)", () => {
  const { world, systems, me, cast } = runner("shaman", "melee");
  cast(51533);
  const wolves = summonsOf(world, me);
  me.hp = me.maxHp - 20_000;
  cast(49231);
  run(world, 4000, systems);
  const swing = world.events.find((e) => e.e === "damage" && wolves.some((w) => w.id === e.source) && e.spell === 6603 && e.amount > 0);
  assert.ok(swing?.e === "damage", "a landed swing");
  const heals = world.events.filter((e) => e.e === "heal" && e.source === swing.source && e.spell === 58879 && e.t === swing.t);
  assert.deepEqual(heals.map((h) => h.e === "heal" ? h.unit : -1), [me.id, swing.source], "the owner first, then the wolf (SHA l.1355–1357)");
  for (const h of heals) if (h.e === "heal") assert.equal(h.amount + (h.overheal ?? 0), pct(swing.amount, 150));
});

// Mirror Image 55342 (mirrorImage.ts): the mage first opens the fight (Fire Blast at the dummy), so that the dummy's threat list holds him.
function mage() {
  const r = runner("mage", "ranged");
  r.me.pos = { x: r.dummy.pos.x + 25, y: r.dummy.pos.y };
  r.cast(42873);
  run(r.world, 1500, r.systems);
  return r;
}

test("Mirror Image: three images at the mage, the owner's threat copied, his own dropped by 90000000, spell_mage_pet_scaling, dead at 29.5 s", () => {
  const { world, systems, me, dummy, cast } = mage();
  const threat = threatValue(dummy, me.id);
  assert.ok(threat > 0, "the dummy's threat list holds the mage");
  const at = { ...me.pos };
  cast(55342);
  const images = summonsOf(world, me);
  assert.equal(images.length, 3, "58832's three summons 58833, 58831, 58834");
  for (const img of images) {
    assert.equal(img.name, "Mirror Image");
    assert.equal(guardianStateOf(img)?.entry, 31216);
    assert.equal(img.owner, me.id);
    // In combat: NearTeleportTo urand(1, 5) yd from the summon point, the caster's place (TARGET_DEST_CASTER after SIC l.1116–1121).
    const d = Math.hypot(img.pos.x - at.x, img.pos.y - at.y);
    assert.ok(d >= 1 - 1e-3 && d <= 5 + 1e-3, `${d} yd from the mage (PM l.102–103)`);
    assert.equal(threatValue(dummy, img.id), threat, "the owner's threat on the dummy (PM l.111–115)");
    const sheet = img.sheet!;
    for (const id of [32233, 61017, 35657, 35658, 35659, 35660]) assert.ok(sheet.auras.includes(id), `passive ${id}`);
    assert.equal(sheet.spellPower, pct(Math.trunc(me.sheet!.spellPower), 33), "35657's MOD_DAMAGE_DONE: 33 % of the owner's frost spell power (MAG l.290–302)");
    assert.ok(img.auras.some((a) => a.spell === 58836), "Initialize Images' aura 279 on each image (its conditions: entry 31216, owned by the caster)");
  }
  // SE l.6417–6418: the first image keeps its script's angle (58833: π); the next two follow at the angle from the owner to their summon point,
  // his own place: 0.
  assert.deepEqual(images.map((u) => guardianStateOf(u)!.followAngle), [Math.fround(Math.PI), 0, 0]);
  assert.equal(threatValue(dummy, me.id), 0, "MOD_TOTAL_THREAT −90000000 on the mage (ThreatReference::GetThreat: never below 0)");
  assert.ok(me.auras.some((a) => a.spell === 70747), "the premade's Mage T10 4P bonus 70748: Quad Core 70747 at the cast");
  // The summons' time: the SPELL_GO of 58832 (the step the images entered the world).
  const go = world.events.find((e) => e.e === "spell" && e.unit === me.id && e.spell === 58832);
  const castAt = go?.e === "spell" ? go.t : Number.NaN;
  run(world, Math.max(0, castAt + 29_400 - world.time), systems);
  assert.ok(images.every((u) => u.alive), "alive before 29.5 s");
  run(world, 300, systems);
  assert.ok(images.every((u) => !u.alive), "Kill(me, me) at 29.5 s (PM l.141)");
  run(world, 200, systems);
  assert.equal(summonsOf(world, me).length, 0, "a dead summon unsummons");
});

test("Mirror Image: each image chases to 15 yd and casts Frostbolt 59638 and Fire Blast 59637 at its owner's target", () => {
  const { world, systems, me, dummy, cast } = mage();
  cast(55342);
  const images = summonsOf(world, me);
  run(world, 12_000, systems);
  for (const img of images) {
    const casts = world.events.filter((e) => e.e === "spell" && e.unit === img.id && e.target === 0).map((e) => (e.e === "spell" ? e.spell : 0));
    assert.ok(casts.includes(59638) && casts.includes(59637), `${img.id} cast both: ${casts.join(",")}`);
    assert.ok(world.events.some((e) => e.e === "damage" && e.source === img.id && e.unit === 0), "its spells hit the dummy");
    // MoveChase(victim, m_attackDist): Fire Blast's 20 × 3 / 4 = 15 yd, plus both combat reaches (ChaseRange).
    const d = Math.hypot(img.pos.x - dummy.pos.x, img.pos.y - dummy.pos.y);
    assert.ok(d <= 15 + img.combatReach + dummy.combatReach + 2.5, `${d} yd from the dummy`);
    assert.equal(casterState(img)!.melee.target, null, "no melee: Attack(victim, false)");
  }
});

test("Mirror Image: Initialize Images moves an enemy's cast at the mage to an image (EffectForceDeselect's Mirror Image case)", () => {
  const { world, systems, me, dummy, cast } = mage();
  // A module cast at the mage, a spell with a unit effect and without SPELL_ATTR6_IGNORE_PHASE_SHIFT (the images' own Frostbolt's record).
  dummy.cast = { spell: 59638, until: world.time + 10_000, target: me.id, started: world.time };
  cast(55342);
  const images = summonsOf(world, me);
  assert.ok(images.some((u) => u.id === dummy.cast?.target), `the cast's target ${dummy.cast?.target} is an image`);
  dummy.cast = null;
  run(world, 100, systems);
});

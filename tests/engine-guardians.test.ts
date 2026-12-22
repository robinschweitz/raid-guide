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
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { isTruePet, playerTable } from "../src/engine/spells/melee.ts";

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
  // A ground-targeted spell waits for the click on the ground (clientTargetGround), here under the dummy.
  const press = (spell: number, ground = false) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, ground ? [{ kind: "action", n }, { kind: "ground", x: dummy.pos.x, y: dummy.pos.y }] : [{ kind: "action", n }], []);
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

test("Mirror Image: a module cast without a spell record of its own moves too (a Cult Adherent's Curse of Torpor 71237, 22 Dec 2026)", () => {
  const { world, me, dummy, cast } = mage();
  dummy.cast = { spell: 71237, until: world.time + 10_000, target: me.id, started: world.time };
  cast(55342);
  assert.ok(summonsOf(world, me).some((u) => u.id === dummy.cast?.target), `the cast's target ${dummy.cast?.target} is an image`);
});

// The Death Knight's ghouls (ghouls.ts): Raise Dead 46584 (spell_dk_raise_dead) and Army of the Dead 42650.
function deathKnight(role: "melee" | "tank") {
  const r = runner("deathknight", role);
  r.me.pos = { x: r.dummy.pos.x + 3, y: r.dummy.pos.y };
  // The fight opened: Icy Touch at the dummy (the ghouls' MoveInLineOfSight attacks only inside the world's fight).
  r.cast(49909);
  run(r.world, 1500, r.systems);
  return r;
}

test("Raise Dead without a corpse: the Glyph of Raise Dead's free 48289, a Risen Ghoul at the Death Knight, 60 s, stunned 4.5 s, full energy, no cooldown left", () => {
  const { world, systems, me, cast } = deathKnight("melee");
  const at = { ...me.pos };
  cast(46584);
  const ghouls = summonsOf(world, me);
  assert.equal(ghouls.length, 1);
  const ghoul = ghouls[0]!;
  assert.equal(guardianStateOf(ghoul)?.entry, 26125);
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === 48289), "ConsumeReagents' 48289 (DK l.2164–2170)");
  assert.ok(Math.hypot(ghoul.pos.x - at.x, ghoul.pos.y - at.y) <= 0.5 + 1e-3, "46585 at the caster: TARGET_DEST_DEST_RANDOM within 0.5 yd");
  assert.equal(ghoul.power, 100, "full energy (PET l.1437–1438)");
  assert.equal(ghoul.maxPower, 100);
  assert.equal(casterState(ghoul)!.powerType, 3);
  assert.ok(ghoul.auras.some((a) => a.spell === 47466), "Risen Ghoul Self Stun");
  assert.equal(casterState(me)!.cooldowns[46584] ?? 0, 0, "RemoveSpellCooldown(46584) (DK l.2192)");
  const client = world.events.find((e) => e.e === "clientCast" && e.unit === me.id && e.spell === 46584);
  const castAt = client?.e === "clientCast" ? client.at : Number.NaN;
  assert.equal(summonStateOf(ghoul)!.until, castAt + 60_000, "46585's duration 60 s");
  run(world, 10_000, systems);
  const stunEnd = world.events.find((e) => e.e === "aura" && e.unit === ghoul.id && e.spell === 47466 && !e.on)!.t;
  const swings = world.events.filter((e) => (e.e === "damage" || e.e === "miss") && e.source === ghoul.id && e.unit === 0 && e.spell === 6603);
  assert.ok(swings.length > 0, "it swings at the owner's victim (IsSummonedBy's saved target, PD l.293–301)");
  assert.ok(swings.every((e) => e.t >= stunEnd), "not while stunned (PD l.289–291; U l.2776–2779)");
  assert.equal(ghoul.target, 0);
});

test("Army of the Dead: a 4 s channel of 42651 every 500 ms, 8 ghouls within 15 yd, 40 s, the Death Knight's damage taken halved while channelling", () => {
  const { world, systems, me, cast } = deathKnight("melee");
  const at = { ...me.pos };
  cast(42650);
  assert.ok(me.auras.some((a) => a.spell === 42650), "the channel's aura on the Death Knight (MOD_DAMAGE_PERCENT_TAKEN −50, misc 127)");
  run(world, 4500, systems);
  const ghouls = summonsOf(world, me);
  assert.equal(ghouls.length, 8, "eight ticks of PERIODIC_TRIGGER_SPELL 42651 at 500 ms over 4 s");
  for (const g of ghouls) {
    assert.equal(guardianStateOf(g)?.entry, 24207);
    const spawn = world.events.find((e) => e.e === "spawn" && e.unit === g.id);
    const d = spawn?.e === "spawn" ? Math.hypot(spawn.pos.x - at.x, spawn.pos.y - at.y) : Number.NaN;
    assert.ok(d >= me.combatReach - 1e-3 && d <= 15 + 1e-3, `${d} yd: TARGET_DEST_CASTER_RANDOM 72 within 15 yd`);
    assert.equal(casterState(g)!.powerType, 3, "energy (U l.7663–7665)");
    assert.ok(g.auras.some((a) => a.spell === 43264), "Periodic Taunt, its addon aura");
    for (const id of [49040, 51996, 61697, 65220, 67561]) assert.ok(g.sheet!.auras.includes(id), `passive ${id}`);
  }
  assert.ok(!me.auras.some((a) => a.spell === 42650), "the channel over");
  const spawn0 = world.events.find((e) => e.e === "spawn" && e.unit === ghouls[0]!.id)!.t;
  // The tick's ms within the step that sends the spawn event.
  const life = summonStateOf(ghouls[0]!)!.until - spawn0;
  assert.ok(life > 40_000 - world.step && life <= 40_000, `42651's duration 40 s (${life})`);
  run(world, 6000, systems);
  for (const g of ghouls) assert.ok(world.events.some((e) => (e.e === "damage" || e.e === "miss") && e.source === g.id && e.unit === 0), `ghoul ${g.id} swings at the dummy`);
  // Periodic Taunt 43264 casts Ghoul Taunt 43263 each second; spell_dk_aotd_taunt drops the world boss (the dummy) from its targets.
  for (const g of ghouls) assert.ok(world.events.filter((e) => e.e === "spell" && e.unit === g.id && e.spell === 43263).length >= 5, "Ghoul Taunt each second");
  assert.ok(!ghouls.some((g) => g.id === world.units[0]!.target), "the world boss is not taunted (DK l.316–330)");
});

test("Raise Dead's CheckCast without a corpse: the Glyph of Raise Dead or Corpse Dust, else SPELL_FAILED_REAGENTS (DK l.2109–2131)", () => {
  const { world, me } = deathKnight("melee");
  const script = spellScripts["spell_dk_raise_dead"]!;
  const spell = spellInfo(46584);
  assert.equal(script.checkCast!(world, me, null, spell), null, "the premade's glyph 60200 (CanNoReagentCast)");
  const sheet = me.sheet!;
  const unglyphed: Unit = { ...me, sheet: { ...sheet, auras: sheet.auras.filter((id) => id !== 60200), auraEffects: sheet.auraEffects.filter((e) => e.spell !== 60200) }, auras: me.auras.filter((a) => a.spell !== 60200) };
  assert.deepEqual(script.checkCast!(world, unglyphed, null, spell), { refusal: "items", result: "SPELL_FAILED_REAGENTS" });
  assert.equal(script.checkCast!(world, { ...unglyphed, items: { 37201: 1 } }, null, spell), null, "Corpse Dust 37201 carried");
});

test("Risen Ghoul: CombatAI's Claw at its victim every 5–10 s for 40 energy, 20 energy each 2 s, Leap never (CheckRange at itself), Huddle and Gnaw on their AI cooldowns", () => {
  const { world, systems, me, cast } = deathKnight("melee");
  cast(46584);
  const ghoul = summonsOf(world, me)[0]!;
  const engaged = world.time;
  run(world, 58_000, systems);
  const casts = world.events.filter((e) => e.e === "spell" && e.unit === ghoul.id);
  const claws = casts.filter((e) => e.e === "spell" && e.spell === 47468);
  assert.ok(claws.length >= 5, `Claws: ${claws.length}`);
  assert.ok(claws.every((e) => e.e === "spell" && e.target === 0), "at the victim (AITARGET_VICTIM)");
  assert.ok(claws[0]!.t >= engaged + 5000, "the first event at cooldown + rand() % cooldown, cooldown 5000 (AI_DEFAULT_COOLDOWN)");
  for (let i = 1; i < claws.length; i++) assert.ok(claws[i]!.t - claws[i - 1]!.t >= 5000 - 50, "rescheduled at 5000 + rand() % 5000");
  assert.ok(!casts.some((e) => e.e === "spell" && e.spell === 47482), "Leap at itself fails SPELL_FAILED_TOO_CLOSE");
  const huddle = casts.filter((e) => e.e === "spell" && e.spell === 47484);
  assert.ok(huddle.every((e) => e.e === "spell" && e.t >= engaged + 45_000), "Huddle not before its 45 s cooldown");
  const ticks = world.events.filter((e) => e.e === "powerUpdate" && e.unit === ghoul.id && e.power === 3);
  assert.ok(ticks.length > 0, "its energy moves");
});

test("Raise Dead at a corpse: a dead raid member within 30 yd (RaiseDeadCheck: dead, above the gray level, humanoid), the ghoul at the corpse, no 48289", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wächter", cls: "deathknight", role: "melee" }, { name: "Opfer", cls: "warrior", role: "tank" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "deathknight" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  const victim = world.units.find((u) => u.kind === "player" && u !== me)!;
  me.target = 0;
  me.pos = { x: dummy.pos.x + 3, y: dummy.pos.y };
  me.facing = Math.PI;
  victim.pos = { x: me.pos.x + 12, y: me.pos.y + 5 };
  const bar = barOf("deathknight:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    for (let i = 0; i < 30 && !world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === spell); i++) { applyInputs(world, me, bar, [{ kind: "action", n }], []); run(world, 100, systems); }
  };
  press(49909);
  run(world, 1500, systems);
  kill(world, victim);
  assert.ok(!victim.alive && world.present.includes(victim.id), "a corpse in the world");
  press(46584);
  const ghouls = summonsOf(world, me);
  assert.equal(ghouls.length, 1);
  const g = ghouls[0]!;
  const spawn = world.events.find((e) => e.e === "spawn" && e.unit === g.id);
  assert.ok(spawn?.e === "spawn" && Math.hypot(spawn.pos.x - victim.pos.x, spawn.pos.y - victim.pos.y) <= 0.5 + 1e-3, "46585 at the corpse (SetDst(*GetHitUnit()), DK l.2185)");
  assert.ok(!world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === 48289), "no reagent spell with a corpse (DK l.2166)");
});

test("a player's swing at a Mirror Image: a guardian is no Pet, so it glances, and parries as its humanoid template (U l.3130–3133, l.3563–3589)", () => {
  // 22 Dec 2026: a mind-controlled player's swing at an image (Lady Deathwhisper's Dominate Mind) had no table.
  const { world, me, cast } = mage();
  cast(55342);
  const img = summonsOf(world, me)[0]!;
  assert.equal(isTruePet(world, img), false, "an image is not the mage's Pet");
  img.facing = Math.atan2(me.pos.y - img.pos.y, me.pos.x - img.pos.x);
  const table = playerTable(world, me, img, 0);
  assert.notEqual(table.glancing, null, "it glances");
  assert.equal(table.parry, 500, "CREATURE_TYPE_HUMANOID's 5 % (creature 31216 type 7), the mage without expertise");
});

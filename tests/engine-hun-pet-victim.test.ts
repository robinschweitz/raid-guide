// tests/engine-hun-pet-victim.test.ts
// S8a2 Task 5: the wolf as a victim and a raid unit. Avoidance 65220 (Unit::CalculateAOEDamageReduction U l.16029–16035) on the bosses'
// area spells (S l.8719–8730, SAE l.6396–6405), the bosses' selectors and DoZoneInCombat (CAI l.142–158), a creature's melee at a pet
// (RollMeleeOutcomeAgainst U l.3012–3189 with a creature victim), and PartyMemberToHeal's pets (PB l.108–120).
import { test } from "node:test";
import assert from "node:assert/strict";
import { aoeDamageReduction } from "../src/engine/spells/cast.ts";
import { healTarget } from "../src/engine/healTarget.ts";
import { addUnit, createWorld, run, type System } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { dealDamage, expireAuras, strike, threatUpdates } from "../src/engine/combat.ts";
import { movement } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { creatureTable } from "../src/engine/spells/melee.ts";
import { enableCaster, enablePet } from "../src/engine/spells/runner.ts";
import { isInRaidWith } from "../src/engine/spells/friendly.ts";
import { summonPet } from "../src/engine/pet.ts";
import type { World } from "../src/engine/types.ts";
import { engage as engageMarrowgar, MARROWGAR, marrowgarSystems, spawnMarrowgar } from "../src/engine/bosses/marrowgar/script.ts";
import { beastsAI, engage as engageSaurfang, SAURFANG, saurfangAI, spawnSaurfang } from "../src/engine/bosses/saurfang/script.ts";
import { cultistsAI, DEATHWHISPER, deathwhisperAI, deathwhisperGround, engage as engageDeathwhisper, shadesAI, spawnDeathwhisper } from "../src/engine/bosses/deathwhisper/script.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";

test("Avoidance: an NPC's area damage at the wolf × 0.1", () => {
  const l = hunterLab(() => null, { pet: true });
  assert.equal(aoeDamageReduction(l.pet!, 6000, 1, true), 600);
  assert.equal(aoeDamageReduction(l.pet!, 6000, 1, false), 6000);
  assert.equal(aoeDamageReduction(l.hunter, 6000, 1, true), 6000);
});

test("healTarget sees the wolf after its owner (PB l.108–120): health + 30 in a raid", () => {
  // a druid healer beside them; Ocnan at full health, the wolf at half: 50 + 30 = 80 < 100
  const l = hunterLab(() => null, { pet: true });
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, enhancements: false });
  const healer = addUnit(l.world, { kind: "player", name: "Healer", cls: "druid", role: "healer", pos: { x: -5, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  l.pet!.hp = Math.floor(l.pet!.maxHp / 2);
  assert.equal(healTarget(l.world, healer)?.id, l.pet!.id);
  assert.ok(isInRaidWith(healer, l.pet!), "a pet is in its owner's raid (IsInRaidWith reads GetCharmerOrOwnerOrSelf)");
  // Ocnan at 75 % beside the healer (5 yd: 75 + 0.5 − sizes) wins over the wolf's 80.
  l.hunter.hp = Math.floor(l.hunter.maxHp * 0.75);
  assert.equal(healTarget(l.world, healer)?.id, l.hunter.id);
});

/** A room for a boss: a bare tank on top of him, Ocnan and his wolf (both on the runner) `far` yd west. */
function room(world: World, boss: { pos: { x: number; y: number } }, far: number) {
  const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", pos: { x: boss.pos.x - 1, y: boss.pos.y }, maxHp: 1e9, group: 0 });
  const sheet = hunterSheet([]);
  const hunter = addUnit(world, { kind: "player", name: "Ocnan", cls: "hunter", role: "hunter", pos: { x: boss.pos.x - far, y: boss.pos.y }, facing: 0, maxHp: 1e9, sheet, group: 0 });
  enableCaster(hunter, 0, world);
  const pet = summonPet(world, hunter, "wolf", 0);
  enablePet(world, pet, 0);
  return { tank, hunter, pet };
}

// The modules' systems as marrowgarSystems lists them (bosses/*/index.ts: their ai and effects, the world's threat, auras and movement).
const saurfangSystems: readonly System[] = [threatUpdates, saurfangAI, beastsAI, expireAuras, movement];
const deathwhisperSystems: readonly System[] = [threatUpdates, deathwhisperAI, cultistsAI, shadesAI, deathwhisperGround, expireAuras, movement];

const lost = (world: World, unit: number, spell: number): number[] => eventsOf(world.events, "damage").filter((e) => e.unit === unit && e.spell === spell).map((e) => e.amount);

test("a creature's swing table at the wolf (U l.3012–3189): its dodge from behind, no parry, 5 % block in front, the creature miss rule", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const boss = spawnMarrowgar(world, { x: -410.8, y: 2211.3 });
  const { pet, hunter } = room(world, boss, 10);
  // Level 83 (a world boss for a level 80: 80 + 3), skill 415 against the wolf's maximum 400: skillDiff 15. Miss 5 − 15 × 0.1 = 3.5 %;
  // crit 5 + (400 − 415) × −0.04 = 5.6 % less Ocnan's resilience (0); dodge 5 % (GetUnitDodgeChance of a non-world-boss creature);
  // parry 0 (a beast); block 5 %; crushing none (83 < 80 + 4); skill bonus 4 × 15.
  assert.equal(hunter.sheet!.resilience, 0);
  pet.facing = Math.atan2(boss.pos.y - pet.pos.y, boss.pos.x - pet.pos.x);
  const front = creatureTable(world, boss, pet, 0);
  assert.deepEqual(front, { miss: 350, dodge: 500, parry: 0, block: 500, glancing: null, crushing: null, crit: 560, skillBonus: 60 });
  pet.facing += Math.PI;
  const behind = creatureTable(world, boss, pet, 0);
  assert.deepEqual(behind, { ...front, block: 0 }, "a pet dodges from behind; it cannot block (l.3049–3054, l.3081–3084)");
  // His swings at it (combat.ts strike → melee.ts creatureSwing): through its armour (15249), a block takes Creature::GetShieldBlockValue,
  // 80 / 2 + uint32(192 / 20) = 49 (Creature.h l.157–160).
  pet.facing -= Math.PI;
  const outcomes = new Set<string>();
  for (let i = 0; i < 300; i++) { pet.hp = pet.maxHp; outcomes.add(strike(world, boss, pet, 10000)); }
  const hits = eventsOf(world.events, "damage").filter((e) => e.unit === pet.id);
  assert.ok(outcomes.has("dodge") && outcomes.has("block") && outcomes.has("crit") && !outcomes.has("parry"), [...outcomes].join());
  const normal = 10000 * (1 - 15249 / (15249 + 467.5 * 83 - 22167.5));
  for (const e of hits) {
    const whole = e.crit ? 2 * normal : normal;
    assert.ok(Math.abs(e.amount + (e.blocked ?? 0) - whole) <= 2, `${e.amount} + ${e.blocked ?? 0} against ${whole}`);
    if (e.blocked !== undefined) assert.equal(e.blocked, 49);
  }
});

test("Marrowgar: Bone Storm's ticks reach the wolf × 0.1; Coldflame's playerOnly selector never picks it (l.487–497)", () => {
  // Direct: the module path (taken.ts moduleDamage) of Bone Storm's 69075 (TARGET_UNIT_DEST_AREA_ENEMY) and Coldflame's tick 69146
  // (PERSISTENT_AREA_AURA): × 0.1 after the taken step; Ocnan takes them whole.
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const boss = spawnMarrowgar(world, { x: -410.8, y: 2211.3 });
  const { pet, hunter } = room(world, boss, 37);
  dealDamage(world, boss, pet, MARROWGAR.spells.boneStormDamage, 6000);
  dealDamage(world, boss, hunter, MARROWGAR.spells.boneStormDamage, 6000);
  dealDamage(world, boss, pet, MARROWGAR.spells.coldflameDamage, 6000);
  assert.deepEqual(lost(world, pet.id, MARROWGAR.spells.boneStormDamage), [600]);
  // Ocnan takes no Avoidance: his Survival Instincts 34496's −4 % only (MOD_DAMAGE_PERCENT_TAKEN).
  assert.deepEqual(lost(world, hunter.id, MARROWGAR.spells.boneStormDamage), [5760]);
  assert.deepEqual(lost(world, pet.id, MARROWGAR.spells.coldflameDamage), [600]);
  // A run: the storm's ticks at the wolf, and Coldflame always at a player, though the wolf stands outside his model on his list.
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
    w.boss = "marrowgar";
    const b = spawnMarrowgar(w, { x: -410.8, y: 2211.3 });
    const r = room(w, b, 37);
    engageMarrowgar(w, b, r.tank, "storm");
    assert.equal(b.threat[r.pet.id], 0, "DoZoneInCombat puts the wolf on his list");
    run(w, 30000, marrowgarSystems);
    const flames = eventsOf(w.events, "spell").filter((e) => e.spell === MARROWGAR.spells.coldflame);
    assert.ok(flames.length > 0);
    for (const e of flames) assert.notEqual(e.target, r.pet.id, `seed ${seed}: Coldflame at the wolf`);
    const ticks = lost(w, r.pet.id, MARROWGAR.spells.boneStormDamage);
    assert.ok(ticks.length > 0, `seed ${seed}: the storm's ticks reach the wolf`);
    assert.ok(ticks.every((a) => a <= 600), `seed ${seed}: ${ticks}`);
  }
});

test("Saurfang: Blood Nova and Boiling Blood reach the wolf × 0.1; the beasts' first target (SelectTarget(…, true)) is never it", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "saurfang";
  const boss = spawnSaurfang(world);
  const { pet } = room(world, boss, 20);
  // Blood Nova 72380 (TARGET_UNIT_DEST_AREA_ENEMY), Boiling Blood's tick 72385 (APPLY_AURA at TARGET_UNIT_SRC_AREA_ENEMY).
  dealDamage(world, boss, pet, SAURFANG.spells.bloodNova, 8000);
  dealDamage(world, boss, pet, SAURFANG.spells.boilingBlood, 5000);
  assert.deepEqual(lost(world, pet.id, SAURFANG.spells.bloodNova), [800]);
  assert.deepEqual(lost(world, pet.id, SAURFANG.spells.boilingBlood), [500]);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
    w.boss = "saurfang";
    const b = spawnSaurfang(w);
    const r = room(w, b, 20);
    engageSaurfang(w, b, r.tank);
    run(w, 31000, saurfangSystems);
    const beasts = w.units.filter((u) => u.kind === "beast");
    assert.equal(beasts.length, 2, `seed ${seed}`);
    for (const beast of beasts) assert.equal(beast.threat[r.pet.id], 0, `seed ${seed}: the wolf on the beast's list (DoZoneInCombat) but not its first target`);
  }
});

test("Deathwhisper: Death and Decay's ticks and Frostbolt Volley reach the wolf × 0.1; a cultist's first target is never it (l.489)", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "deathwhisper";
  const her = spawnDeathwhisper(world);
  const { pet } = room(world, her, 20);
  // Death and Decay 71001 is a PERSISTENT_AREA_AURA of PERIODIC_DAMAGE: dealDamage deals it as a tick (spells/aoe.ts isPeriodicDamage),
  // after its hit roll (her level for the wolf 80 + 3: 99 % to hit, spells/rolls.ts persistentAreaTickHit).
  dealDamage(world, her, pet, DEATHWHISPER.spells.deathAndDecay, 4500);
  dealDamage(world, her, pet, DEATHWHISPER.spells.frostboltVolley, 9000);
  // Shadow Bolt 71254 targets one unit (TARGET_UNIT_TARGET_ENEMY): whole.
  dealDamage(world, her, pet, DEATHWHISPER.spells.shadowBolt, 7000);
  assert.deepEqual(lost(world, pet.id, DEATHWHISPER.spells.deathAndDecay), [450]);
  assert.deepEqual(lost(world, pet.id, DEATHWHISPER.spells.frostboltVolley), [900]);
  assert.deepEqual(lost(world, pet.id, DEATHWHISPER.spells.shadowBolt), [7000]);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
    w.boss = "deathwhisper";
    const h = spawnDeathwhisper(w);
    const r = room(w, h, 20);
    engageDeathwhisper(w, h, r.tank);
    assert.equal(h.threat[r.pet.id], 0, "DoZoneInCombat puts the wolf on her list");
    run(w, 8000, deathwhisperSystems);
    const cultists = w.units.filter((u) => u.kind === "fanatic" || u.kind === "adherent");
    assert.ok(cultists.length > 0, `seed ${seed}: the first wave`);
    for (const c of cultists) assert.equal(c.threat[r.pet.id], 0, `seed ${seed}: the wolf on ${c.name}'s list, not its first target`);
  }
});

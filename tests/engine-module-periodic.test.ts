// A boss module's periodic damage (17 Dec 2026, Fable): spells/aoe.ts isPeriodicDamage counts PERSISTENT_AREA_AURA as SpellEffectInfo::IsAura
// does (SI l.363–366), so Coldflame 69146 and Death and Decay 71001 reach a unit as ticks (combat.ts dealDamage), and each tick of a
// persistent area asks its caster's SpellHitResult (AuraEffect::HandlePeriodicDamageAurasTick SAE l.6318–6321; spells/rolls.ts
// persistentAreaTickHit): a miss deals and logs nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../src/engine/bosses/index.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { moduleSpellInfo } from "../src/engine/spells/data.ts";
import { isPeriodicDamage, isPersistentAreaDamage } from "../src/engine/spells/aoe.ts";
import { persistentAreaTickHit } from "../src/engine/spells/rolls.ts";
import type { Rng } from "../src/engine/rng.ts";
import type { World } from "../src/engine/types.ts";
import { MARROWGAR, spawnMarrowgar } from "../src/engine/bosses/marrowgar/script.ts";
import { DEATHWHISPER, spawnDeathwhisper } from "../src/engine/bosses/deathwhisper/script.ts";

const COLDFLAME = MARROWGAR.spells.coldflameDamage, DEATH_AND_DECAY = DEATHWHISPER.spells.deathAndDecay;
/** Frost Fever 67767, Impaled 69065, Boiling Blood 72385: APPLY_AURA ticks; Shadow Bolt 71254: a direct spell. */
const FROST_FEVER = 67767, IMPALED = 69065, BOILING_BLOOD = 72385, SHADOW_BOLT = 71254;
/** A scripted draw for irand(1, 10000): 1 + floor(draw × 10000) (rolls.ts magicTickHit). */
const draws = (...script: number[]): Rng => ({ s: 0, script });

/** Marrowgar's room: him, one Coldflame NPC 36672 (a level 80 trigger, the ticks' caster) and a bare level 80 player. */
function marrowgarRoom(): { world: World; head: ReturnType<typeof addUnit>; player: ReturnType<typeof addUnit> } {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const boss = spawnMarrowgar(world, { x: -410.8, y: 2211.3 });
  const head = addUnit(world, { kind: "coldflame", name: "Coldflame", pos: { x: -400, y: 2211.3 }, maxHp: 1, ai: { head: true, source: boss.id } });
  const player = addUnit(world, { kind: "player", name: "Near", role: "ranged", pos: { x: -400, y: 2212 }, maxHp: 1e9 });
  return { world, head, player };
}

test("isPeriodicDamage counts PERSISTENT_AREA_AURA (IsAura SI l.363–366); only those ticks are a persistent area's", () => {
  for (const id of [COLDFLAME, DEATH_AND_DECAY]) {
    assert.equal(isPeriodicDamage(moduleSpellInfo(id)), true, `${id}`);
    assert.equal(isPersistentAreaDamage(moduleSpellInfo(id)), true, `${id}`);
  }
  for (const id of [FROST_FEVER, IMPALED, BOILING_BLOOD]) {
    assert.equal(isPeriodicDamage(moduleSpellInfo(id)), true, `${id}`);
    assert.equal(isPersistentAreaDamage(moduleSpellInfo(id)), false, `${id}`);
  }
  assert.equal(isPeriodicDamage(moduleSpellInfo(SHADOW_BOLT)), false);
});

test("Coldflame's tick: the Coldflame NPC (level 80, a trigger) at a level 80 player misses below 4 % (MagicSpellHitResult O l.3565–3635)", () => {
  const { world, head, player } = marrowgarRoom();
  const spell = moduleSpellInfo(COLDFLAME);
  // levelDiff 80 − 80 = 0: modHitChance 96, HitChance 9600; irand(1, 10000) below 10000 − 9600 = 400 is a miss.
  assert.equal(persistentAreaTickHit(world, draws(0.0398), head, player, spell), "miss");
  assert.equal(persistentAreaTickHit(world, draws(0.0399), head, player, spell), "hit");
});

test("Death and Decay's tick: Lady Deathwhisper, a world boss (80 + 3 for a level 80), misses below 1 %; DAMAGE_CLASS_NONE rolls as magic", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "deathwhisper";
  const her = spawnDeathwhisper(world);
  const player = addUnit(world, { kind: "player", name: "Near", role: "ranged", pos: { x: her.pos.x + 10, y: her.pos.y }, maxHp: 1e9 });
  const spell = moduleSpellInfo(DEATH_AND_DECAY);
  assert.equal(spell.cast.dmgClass, 0);
  // levelDiff 80 − 83 = −3: modHitChance 99, HitChance 9900; below 100 a miss (SpellHitResult O l.3731–3745: family 0, a PERIODIC_DAMAGE aura).
  assert.equal(persistentAreaTickHit(world, draws(0.0098), her, player, spell), "miss");
  assert.equal(persistentAreaTickHit(world, draws(0.0099), her, player, spell), "hit");
});

test("dealDamage: a missed Coldflame tick deals and logs nothing (SAE l.6318–6321); a hit is a tick on the caster's stream", () => {
  const { world, head, player } = marrowgarRoom();
  const boss = world.units.find((u) => u.kind === "boss")!;
  const hp = player.hp, from = world.events.length;
  head.rng = draws(0.0001);
  dealDamage(world, boss, player, COLDFLAME, 6000, {}, { caster: head });
  assert.equal(player.hp, hp);
  assert.deepEqual(world.events.slice(from), []);
  head.rng = draws(0.5);
  dealDamage(world, boss, player, COLDFLAME, 6000, {}, { caster: head });
  assert.deepEqual(eventsOf(world.events.slice(from), "damage").map((e) => [e.source, e.unit, e.spell, e.amount, e.tick]), [[boss.id, player.id, COLDFLAME, 6000, true]]);
  assert.deepEqual(head.rng.script, [], "one draw a tick, from the caster's stream");
});

test("dealDamage: every periodic module spell is a tick (its event's tick, DOT); a direct one is not", () => {
  const { world, player } = marrowgarRoom();
  const boss = world.units.find((u) => u.kind === "boss")!;
  const from = world.events.length;
  dealDamage(world, boss, player, IMPALED, 1000);
  dealDamage(world, boss, player, SHADOW_BOLT, 1000);
  const ticks = eventsOf(world.events.slice(from), "damage").map((e) => [e.spell, e.tick ?? false]);
  assert.deepEqual(ticks, [[IMPALED, true], [SHADOW_BOLT, false]]);
});

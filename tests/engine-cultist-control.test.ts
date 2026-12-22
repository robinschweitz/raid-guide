// The crowd control on Lady Deathwhisper's cultists (17 Dec 2026): a player's Fear, Polymorph, Hex and Hammer of Justice on a Cult Fanatic
// or a Cult Adherent. Their AI under control follows AzerothCore: the events still run and are repeated (npc_cult_fanatic / npc_cult_adherent
// UpdateAI, boss_lady_deathwhisper.cpp l.723–773, l.836–896), each CastSpell goes through Spell::CheckCasterAuras (S l.7138–7226: creature.ts
// moduleCastRefusal), DoMeleeAttackIfReady loses its swing while pacified or controlled (UnitAI.cpp l.41–62, U l.2767–2779), and
// Unit::SetControlled stops, moves and ends the cast (U l.13983–14290: spells/creatureControl.ts, movement.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { addThreat, applyDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dist } from "../src/engine/geometry.ts";
import { setAim } from "../src/engine/casters.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { isPolymorphed } from "../src/engine/spells/polymorph.ts";
import { isPacified, isSilenced } from "../src/engine/creature.ts";
import { DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { dispellableList } from "../src/engine/spells/dispel.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { addAura } from "../src/engine/combat.ts";
import type { Unit, World } from "../src/engine/types.ts";

const FEAR = 6215, POLYMORPH = 12826, HEX = 51514, HAMMER_OF_JUSTICE = 10308;
const S = DEATHWHISPER.spells;

/**
 * The first wave of a 10N pull (server/playbooks/deathwhisper.json read, its raid replaced): a Death Knight tank and the four casters of the
 * controls. Then only the cultists' AI and the engine's own systems run: her AI (no empowerment, no second wave), the director, the bots and
 * the felhunter's AI are left out, every runner's decider held, so only the test's controls land. One cultist of the kind asked stays (the
 * others leave the world's list), with the tank as its victim; the tank cannot die.
 */
function lab(kind: "fanatic" | "adherent") {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8"));
  // Without the owner's own rules: their moves (the tanks to the doors) would go on walking the units the lab places.
  book.rules = [];
  book.raid = [{ name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Gerecht", cls: "paladin", role: "melee" },
    { name: "Almaamanar", cls: "mage", role: "ranged" }, { name: "Morbus", cls: "warlock", role: "ranged" }, { name: "Donner", cls: "shaman", role: "healer" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, difficulty: "10n", start: "pull", playbook: book });
  for (let i = 0; i < 300 && !inWorld(world).some((u) => u.kind === kind); i++) run(world, 100, systems);
  const player = (name: string): Unit => inWorld(world).find((u) => u.name === name)!;
  const tank = player("Valdris");
  const cultist = inWorld(world).find((u) => u.kind === kind)!;
  assert.ok(cultist, `a ${kind} in the first wave`);
  // The other cultists leave the world's list; so do the pets and guardians (the Army of the Dead's ghouls, cast before the pull, would
  // attack the cultist and break a Hex).
  world.present = world.present.filter((id) => { const u = world.units[id]!; return u === cultist || !["fanatic", "adherent", "pet"].includes(u.kind); });
  for (const u of inWorld(world)) if (casterState(u)) setAim(u, { hold: "busy" });
  tank.maxHp = tank.hp = 100_000_000;
  addThreat(cultist, tank, 1_000_000);
  tank.pos = { x: cultist.pos.x + 2, y: cultist.pos.y };
  if (cultist.z !== undefined) tank.z = cultist.z;
  for (const name of ["Gerecht", "Almaamanar", "Morbus", "Donner"]) {
    const u = player(name);
    u.pos = { x: cultist.pos.x - 8, y: cultist.pos.y };
    if (cultist.z !== undefined) u.z = cultist.z;
  }
  const without = systems.filter((s) => !["deathwhisperAI", "director", "bots", "petAI"].includes(s.name));
  return { world, cultist, tank, player, run: (ms: number) => run(world, ms, without) };
}

/**
 * A control that lands, its caster brought within 8 yd (Hammer of Justice's 10 yd): a resisted one (the level-82 cultist's spell miss chance)
 * is tried again, as it changes no level (S l.3200).
 */
function land(world: World, caster: Unit, victim: Unit, spell: number): void {
  if (dist(caster.pos, victim.pos) > 8) {
    caster.pos = { x: victim.pos.x - 6, y: victim.pos.y };
    if (victim.z !== undefined) caster.z = victim.z;
  }
  for (let i = 0; i < 20; i++) {
    castTriggered(world, caster, victim, spell, world.time);
    if (victim.auras.some((a) => a.spell === spell)) return;
  }
  throw new Error(`${spell} missed twenty times`);
}

const auraOf = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell)!;
/** Auto Attack 6603: a creature's swing at a player (melee.ts creatureSwing); 0 at another unit. */
const AUTO_ATTACK = 6603;
/** The cultist's swings, melee spells and casts since `from`: its damage and misses, its spell and cast events. */
function actions(world: World, unit: Unit, from: number) {
  const since = world.events.slice(from);
  return {
    swings: [...eventsOf(since, "damage"), ...eventsOf(since, "miss")].filter((e) => e.source === unit.id && (e.spell === 0 || e.spell === AUTO_ATTACK)).length,
    spells: eventsOf(since, "spell").filter((e) => e.unit === unit.id).map((e) => e.spell),
    casts: eventsOf(since, "cast").filter((e) => e.unit === unit.id).map((e) => e.spell),
    hits: [...eventsOf(since, "damage"), ...eventsOf(since, "miss")].filter((e) => e.source === unit.id).map((e) => e.spell),
  };
}

test("the lab: an unchecked Cult Fanatic swings at its tank and strikes with its spells", () => {
  const { world, cultist, run } = lab("fanatic");
  const from = world.events.length;
  run(20_000);
  const a = actions(world, cultist, from);
  assert.ok(a.swings > 0, "it swings");
  assert.ok(a.hits.includes(S.necroticStrike), `Necrotic Strike: ${a.hits}`);
});

test("Fear on a Cult Fanatic: it flees from the warlock, no swing, no spell for the fear's 20 s; its events repeat and it fights on after", () => {
  const { world, cultist, player, run } = lab("fanatic");
  const warlock = player("Morbus");
  run(1000);
  land(world, warlock, cultist, FEAR);
  const fear = auraOf(cultist, FEAR);
  assert.equal(fear.until - world.time, 20_000, "Fear's 20 s: a DRTYPE_PLAYER group does not limit a creature (U l.11469–11478)");
  assert.equal(cultist.move.kind, "flee", "MoveFleeing (SetFeared, U l.14227–14256)");
  const start = dist(cultist.pos, warlock.pos), from = world.events.length;
  run(19_000);
  assert.ok(dist(cultist.pos, warlock.pos) > start + 5, `away from its caster: ${start} → ${dist(cultist.pos, warlock.pos)}`);
  const a = actions(world, cultist, from);
  assert.deepEqual([a.swings, a.spells, a.casts], [0, [], []], "UNIT_STATE_FLEEING: SPELL_FAILED_FLEEING, no swing");
  assert.ok((cultist.ai as { timers: { at: number }[] }).timers.every((t) => t.at > world.time - 1000), "its events repeated (events.Repeat after the failed cast)");
  run(1100);
  assert.ok(!cultist.auras.some((a) => a.spell === FEAR), "the fear ran out");
  assert.notEqual(cultist.move.kind, "flee", "SetFeared(false): the controlled move expires");
  const after = world.events.length;
  run(20_000);
  const b = actions(world, cultist, after);
  assert.ok(b.swings > 0 && b.hits.includes(S.necroticStrike), `it fights on: ${b.swings} swings, ${b.hits}`);
});

test("Polymorph on a Cult Fanatic: it wanders at walk speed and does nothing; damage breaks it and it fights on", () => {
  const { world, cultist, player, tank, run } = lab("fanatic");
  const mage = player("Almaamanar");
  run(1000);
  land(world, mage, cultist, POLYMORPH);
  assert.equal(auraOf(cultist, POLYMORPH).until - world.time, 50_000);
  assert.ok(isPolymorphed(cultist));
  assert.equal(cultist.move.kind, "confused", "MoveConfused (SetConfused, U l.14258–14290)");
  const start = { ...cultist.pos }, from = world.events.length;
  let moved = 0;
  for (let t = 0; t < 8000; t += world.step) {
    run(world.step);
    moved = Math.max(moved, dist(cultist.pos, start));
    assert.ok(Math.abs(cultist.pos.x - start.x) <= 2.001 && Math.abs(cultist.pos.y - start.y) <= 2.001, "within the confused walk's square");
  }
  assert.ok(moved > 0, "it wandered");
  const moves = eventsOf(world.events.slice(from), "move").filter((e) => e.unit === cultist.id);
  assert.ok(moves.length > 0 && moves.every((e) => e.speed === 2.5), `the walk speed (speed_walk 1): ${moves.map((e) => e.speed)}`);
  const a = actions(world, cultist, from);
  assert.deepEqual([a.swings, a.spells, a.casts], [0, [], []], "UNIT_STATE_CONFUSED: SPELL_FAILED_CONFUSED, no swing");
  assert.equal(cultist.target, tank.id, "its victim kept (Unit::Attack refuses a polymorphed creature, U l.7133–7137)");
  applyDamage(world, mage, cultist, 42833, 500);
  assert.ok(!cultist.auras.some((x) => x.spell === POLYMORPH), "AURA_INTERRUPT_FLAG_TAKE_DAMAGE (Polymorph's 0x80002)");
  assert.notEqual(cultist.move.kind, "confused");
  const after = world.events.length;
  run(20_000);
  const b = actions(world, cultist, after);
  assert.ok(b.swings > 0 && b.hits.includes(S.necroticStrike), `it fights on: ${b.swings} swings, ${b.hits}`);
});

test("a polymorphed cultist regains maxHealth / 3 at its 2 s regeneration block (Creature::Update CR l.907–935, RegenerateHealth l.1052–1083)", () => {
  const { world, cultist, player, run } = lab("fanatic");
  land(world, player("Almaamanar"), cultist, POLYMORPH);
  cultist.hp = 1000;
  const regenAt = (cultist.ai as { regenAt: number }).regenAt;
  assert.ok(regenAt > world.time && regenAt <= world.time + 2000, "its next block within 2 s (every 2000 ms from its summon)");
  run(regenAt - world.time - world.step);
  assert.equal(cultist.hp, 1000, "not before the block");
  run(world.step);
  assert.equal(cultist.hp, 1000 + Math.trunc(cultist.maxHp / 3));
  run(2000);
  assert.equal(cultist.hp, 1000 + 2 * Math.trunc(cultist.maxHp / 3));
  // Not polymorphed, in combat: no regeneration (l.913–915).
  removeAuraEntry(world, cultist, auraOf(cultist, POLYMORPH), "cancel");
  const hp = cultist.hp;
  cultist.hp = Math.min(hp, cultist.maxHp - 1);
  const held = cultist.hp;
  run(4000);
  assert.ok(cultist.hp <= held, "no regeneration in combat");
});

test("Hammer of Justice on a Cult Fanatic: 6 s without a step, a swing, Necrotic Strike or another spell; it chases and fights after", () => {
  const { world, cultist, player, tank, run } = lab("fanatic");
  const paladin = player("Gerecht");
  run(1000);
  // The tank steps 10 yd away: an unstunned fanatic would chase.
  tank.pos = { x: cultist.pos.x + 10, y: cultist.pos.y };
  land(world, paladin, cultist, HAMMER_OF_JUSTICE);
  assert.equal(auraOf(cultist, HAMMER_OF_JUSTICE).until - world.time, 6000);
  const start = { ...cultist.pos }, from = world.events.length;
  run(5900);
  assert.deepEqual(cultist.pos, start, "SetStunned: rooted (U l.14102–14120)");
  const a = actions(world, cultist, from);
  assert.deepEqual([a.swings, a.spells, a.casts], [0, [], []], "UNIT_STATE_STUNNED: SPELL_FAILED_STUNNED, no swing");
  run(3000);
  assert.ok(dist(cultist.pos, start) > 1, "it chases again");
  const after = world.events.length;
  run(20_000);
  const b = actions(world, cultist, after);
  assert.ok(b.swings > 0 && b.hits.includes(S.necroticStrike), `it fights on: ${b.swings} swings, ${b.hits}`);
});

test("Hex on a Cult Fanatic: pacified and silenced, no swing, no Shadow Cleave (PACIFY) or Vampiric Might (SILENCE); Necrotic Strike (none) lands", () => {
  const { world, cultist, player, run } = lab("fanatic");
  run(1000);
  land(world, player("Donner"), cultist, HEX);
  assert.ok(isPacified(cultist) && isSilenced(cultist), "UNIT_FLAG_PACIFIED and _SILENCED (HandleAuraModPacifyAndSilence SAE l.3217–3237)");
  assert.notEqual(cultist.move.kind, "confused", "Hex holds no confuse: it is no polymorph (SPELL_SPECIFIC_MAGE_POLYMORPH)");
  const from = world.events.length, held = auraOf(cultist, HEX).until - world.time;
  // Hex's whole duration: every fanatic event comes due in it (Necrotic Strike 10–12 s, Shadow Cleave 14–16 s, Vampiric Might 20–27 s).
  assert.ok(held >= 25_000, `${held}`);
  run(held - 100);
  assert.ok(cultist.auras.some((a) => a.spell === HEX), "still hexed");
  const a = actions(world, cultist, from);
  assert.equal(a.swings, 0, "UNIT_FLAG_PACIFIED: AttackerStateUpdate returns (U l.2769–2772)");
  assert.ok(!a.spells.includes(S.shadowCleave) && !a.spells.includes(S.vampiricMight), `no PACIFY or SILENCE spell: ${a.spells}`);
  assert.ok(a.hits.includes(S.necroticStrike), `Necrotic Strike's PreventionType none passes CheckCasterAuras: ${a.hits}`);
  removeAuraEntry(world, cultist, auraOf(cultist, HEX), "cancel");
  const after = world.events.length;
  run(5000);
  assert.ok(actions(world, cultist, after).swings > 0, "it swings again");
});

test("a Cult Adherent's Deathchill Bolt is interrupted by Hammer of Justice and no cast starts under the stun; Hex silences a cast under way", () => {
  const { world, cultist, player, run } = lab("adherent");
  const casting = () => { for (let i = 0; i < 600 && cultist.cast?.spell !== S.deathchillBolt; i++) run(world.step); assert.equal(cultist.cast?.spell, S.deathchillBolt); };
  casting();
  const from = world.events.length;
  land(world, player("Gerecht"), cultist, HAMMER_OF_JUSTICE);
  assert.equal(cultist.cast, null, "CastStop (SetStunned, U l.14119)");
  assert.deepEqual(eventsOf(world.events.slice(from), "interrupt").filter((e) => e.unit === cultist.id).map((e) => e.spell), [S.deathchillBolt]);
  const during = world.events.length;
  run(5900);
  assert.deepEqual(actions(world, cultist, during).casts, [], "SPELL_FAILED_STUNNED");
  run(200);
  casting();
  const hexFrom = world.events.length;
  land(world, player("Donner"), cultist, HEX);
  assert.equal(cultist.cast, null, "HandleAuraModSilence through HandleAuraModPacifyAndSilence (SAE l.3174–3185, l.3217–3231)");
  assert.deepEqual(eventsOf(world.events.slice(hexFrom), "interrupt").filter((e) => e.unit === cultist.id).map((e) => e.spell), [S.deathchillBolt]);
});

test("the risen forms resist Fear and Polymorph (creature_immunities −204); a script's mechanic immunity (Dark Martyrdom, l.226–239) refuses a stun", () => {
  const { world, cultist, player } = lab("fanatic");
  cultist.scriptMechanicImmune = 1 << 12;
  const from = world.events.length;
  castTriggered(world, player("Gerecht"), cultist, HAMMER_OF_JUSTICE, world.time);
  assert.ok(!cultist.auras.some((a) => a.spell === HAMMER_OF_JUSTICE));
  assert.ok(eventsOf(world.events.slice(from), "miss").some((e) => e.unit === cultist.id && e.outcome === "immune"), "SPELL_MISS_IMMUNE");
  delete cultist.scriptMechanicImmune;
  // Fear at a Reanimated Fanatic; Polymorph at an Empowered Adherent (humanoid: Polymorph's creature types refuse the undead risen forms
  // before any immunity, creature_template.type 6 for 38009, 38010, 38135; 7 for 38136, acore_world read 17 Dec 2026).
  for (const spell of [FEAR, POLYMORPH]) {
    cultist.kind = spell === FEAR ? "reanimatedFanatic" : "empoweredAdherent";
    const at = world.events.length;
    castTriggered(world, player(spell === FEAR ? "Morbus" : "Almaamanar"), cultist, spell, world.time);
    assert.ok(!cultist.auras.some((a) => a.spell === spell));
    assert.ok(eventsOf(world.events.slice(at), "miss").some((e) => e.unit === cultist.id && e.outcome === "immune"), `${spell}: SPELL_MISS_IMMUNE`);
  }
});

test("a Cult Fanatic's Vampiric Might is a positive magic aura (Dispel 1, SI l.3057–3262): an enemy's magic dispel finds it (GetDispellableAuraList U l.5718–5726), a friend's does not", () => {
  const { world, cultist, player } = lab("fanatic");
  addAura(world, cultist, S.vampiricMight, 15000, cultist);
  const MAGIC = 1 << 1, SHIELD_SLAM = spellInfo(47488);
  assert.deepEqual(dispellableList(player("Valdris"), cultist, MAGIC, SHIELD_SLAM).map((d) => d.aura.spell), [S.vampiricMight]);
});

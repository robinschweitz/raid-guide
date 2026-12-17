// The ICC zone buff (src/engine/iccBuff.ts, 17 Dec 2026): Strength of Wrynn / Hellscream's Warsong by server profile and mode, chosen per
// player by race; a pet takes its owner's (Pet::AddToWorld); its three parts (maximum health, damage done, healing done).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { enableCompanion } from "../src/engine/casters.ts";
import { applyIccBuffToPlayers, ICC_BUFF_PERCENT, iccBuffFor, iccBuffOf } from "../src/engine/iccBuff.ts";
import { AURA, auraProductF } from "../src/engine/spells/mods.ts";
import { petOf } from "../src/engine/pet.ts";
import { kill, removeAuraEntry } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import type { Unit, World } from "../src/engine/types.ts";

const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8"));
/** SPELL_AURA_MOD_HEALING_DONE_PERCENT (SpellAuraDefines.h; heal.ts). */
const MOD_HEALING_DONE_PERCENT = 136;
const WRYNN = [73762, 73824, 73825, 73826, 73827, 73828], WARSONG = [73816, 73818, 73819, 73820, 73821, 73822];
const iccAura = (u: Unit) => u.auras.find((a) => WRYNN.includes(a.spell) || WARSONG.includes(a.spell));
/**
 * The buff's own damage done multiplier for a school (its MOD_DAMAGE_PERCENT_DONE whose misc holds the school: what damage.ts pctDone and
 * melee.ts read) and its healing done one (heal.ts pctHealingDone's MOD_HEALING_DONE_PERCENT).
 */
const done = (u: Unit, school: number) => auraProductF(u, AURA.MOD_DAMAGE_PERCENT_DONE, (e) => e.spell === iccAura(u)!.spell && (e.misc & school) !== 0);
const healDone = (u: Unit) => auraProductF(u, MOD_HEALING_DONE_PERCENT, (e) => e.spell === iccAura(u)!.spell);

test("the ranks by profile and mode: AzerothCore's config 30 % in every mode, Rising Gods 30 % in normal and 15 % in heroic", () => {
  for (const d of ["10n", "10h", "25n", "25h"] as const) assert.deepEqual(iccBuffOf("azerothcore", d), { alliance: 73828, horde: 73822 });
  for (const d of ["10n", "25n"] as const) assert.deepEqual(iccBuffOf("rising-gods", d), { alliance: 73828, horde: 73822 });
  for (const d of ["10h", "25h"] as const) assert.deepEqual(iccBuffOf("rising-gods", d), { alliance: 73825, horde: 73819 });
  assert.deepEqual(ICC_BUFF_PERCENT, { azerothcore: { normal: 30, heroic: 30 }, "rising-gods": { normal: 30, heroic: 15 } });
});

for (const profile of ["azerothcore", "rising-gods"] as const) {
  test(`${profile}: every player of the Saurfang raid holds its race's rank, at full health, and the pets their owner's`, () => {
    const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", profile, playbook: book });
    const pct = ICC_BUFF_PERCENT[profile].normal, factor = 1 + pct / 100;
    const players = world.units.filter((u) => u.kind === "player");
    assert.equal(players.length, 10);
    for (const p of players) {
      const aura = iccAura(p);
      assert.ok(aura, `${p.name} holds no ICC buff`);
      assert.equal(aura.spell, iccBuffFor(world, p));
      assert.equal(aura.source, p.id, "cast on himself (CastSpell(player, …))");
      // Its maximum health: the sheet's TOTAL_PCT (character/held.ts), the health full.
      const without = sheetMemo({ ...p.sheet!.input, held: (p.sheet!.input.held ?? []).filter((h) => h.spell !== aura.spell) });
      assert.ok(Math.abs(p.sheet!.healthParts.totalPct / without.healthParts.totalPct - factor) < 1e-6, `${p.name} health TOTAL_PCT`);
      assert.equal(p.maxHp, p.sheet!.maxHealth);
      assert.ok(Math.abs(p.maxHp / without.maxHealth - factor) < 0.001, `${p.name} ${p.maxHp} / ${without.maxHealth}`);
      assert.equal(p.hp, p.maxHp);
      // Damage done (every school: physical 1, holy 2, fire 4, nature 8, frost 16, shadow 32, arcane 64) and healing done.
      for (const school of [1, 2, 4, 8, 16, 32, 64]) assert.ok(Math.abs(done(p, school) - factor) < 1e-6, `${p.name} school ${school} ${done(p, school)}`);
      assert.ok(Math.abs(healDone(p) - factor) < 1e-6, `${p.name} healing done ${healDone(p)}`);
      // The physical part in the weapons' TOTAL_PCT (character/held.ts, UpdateDamagePctDoneMods U l.11808–11844).
      if (p.sheet!.mainHand) assert.ok(Math.abs(p.sheet!.mainHand.totalPct / without.mainHand!.totalPct - factor) < 1e-6, `${p.name} main hand TOTAL_PCT`);
    }
    const pets = world.units.filter((u) => u.kind === "pet");
    assert.ok(pets.length >= 2, "the hunter's and the warlock's pets");
    for (const pet of pets) {
      const owner = world.units[pet.owner!]!;
      assert.equal(iccAura(pet)?.spell, iccAura(owner)!.spell, `${pet.name} takes ${owner.name}'s rank`);
      assert.equal(pet.hp, pet.maxHp, `${pet.name} keeps its health percent (full)`);
      assert.equal(pet.maxHp, pet.sheet!.maxHealth);
    }
  });
}

/** A fresh ICC world with one runner of the race (2: an orc, Horde; 1: a human, Alliance). */
function runner(profile: World["profile"], race: number, cls = "hunter", role = "hunter"): { world: World; unit: Unit } {
  const world = createWorld({ seed: 3, difficulty: "10n", profile });
  world.iccBuff = iccBuffOf(profile, world.difficulty);
  const sheet = sheetMemo({ cls, role: role as never, race, icc: true });
  const unit = addUnit(world, { kind: "player", name: "Testrunner", cls, role: role as never, pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  enableCaster(unit, 0, world);
  return { world, unit };
}

test("a Horde player takes Hellscream's Warsong, an Alliance one Strength of Wrynn; both factions in both profiles", () => {
  for (const profile of ["azerothcore", "rising-gods"] as const) {
    const want = iccBuffOf(profile, "10n");
    const horde = runner(profile, 2), alliance = runner(profile, 1);
    applyIccBuffToPlayers(horde.world, 0);
    applyIccBuffToPlayers(alliance.world, 0);
    assert.equal(iccAura(horde.unit)?.spell, want.horde);
    assert.equal(iccAura(alliance.unit)?.spell, want.alliance);
  }
  assert.throws(() => iccBuffFor(runner("azerothcore", 1).world, { name: "x", sheet: undefined } as never), /needs the player's race/);
});

test("the health percent is kept at the apply (HandleAuraModIncreaseHealthPercent SAE l.4590–4604), and the pet takes its Horde owner's rank", () => {
  const { world, unit } = runner("azerothcore", 2);
  const before = unit.maxHp;
  unit.hp = Math.trunc(before / 2);
  const percent = Math.fround(Math.fround(100 * unit.hp) / before);
  applyIccBuffToPlayers(world, 0);
  assert.ok(Math.abs(unit.maxHp / before - 1.3) < 0.001, `${unit.maxHp} / ${before}`);
  assert.equal(unit.hp, Math.trunc(Math.fround(Math.fround(unit.maxHp * percent) / 100)));
  enableCompanion(world, unit);
  const pet = petOf(world, unit)!;
  assert.equal(iccAura(pet)?.spell, 73822);
  assert.equal(pet.hp, pet.maxHp);
});

test("the buff stays at death (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD, RemoveAllAurasOnDeath U l.5423–5444)", () => {
  const { world, unit } = runner("rising-gods", 1);
  applyIccBuffToPlayers(world, 0);
  kill(world, unit);
  assert.equal(iccAura(unit)?.spell, 73828); // Rising Gods 10N: 30 %
});

test("outside ICC (no World.iccBuff) nobody takes it", () => {
  const world = createWorld({ seed: 3, difficulty: "10n", profile: "azerothcore" });
  const sheet = sheetMemo({ cls: "mage", role: "ranged", race: 1, icc: false });
  const unit = addUnit(world, { kind: "player", name: "Labmage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  enableCaster(unit, 0, world);
  applyIccBuffToPlayers(world, 0);
  assert.equal(iccAura(unit), undefined);
});

test("Vampiric Blood under the buff: its MOD_INCREASE_HEALTH is TOTAL_VALUE, times the buff's TOTAL_PCT (UpdateMaxHealth SS l.313–324)", () => {
  const { world, unit } = runner("azerothcore", 1, "deathknight", "tank");
  applyIccBuffToPlayers(world, 0);
  const max = unit.maxHp, hp = unit.hp;
  const aura = applyAura(world, unit, unit, spellInfo(55233), 0, unitRng(world, unit));
  const amount = Object.entries(aura.amounts ?? {}).map(([i, v]) => ({ i: Number(i), v })).find((x) => spellInfo(55233).effects[x.i]!.aura === AURA.MOD_INCREASE_HEALTH)!.v;
  assert.ok(amount > 0);
  // The maximum + about 1.3 × the amount, the health + the amount itself (ModifyHealth(GetAmount()), SAE l.4492–4495).
  assert.ok(Math.abs((unit.maxHp - max) - amount * 1.3) <= 1, `${unit.maxHp - max} for ${amount}`);
  assert.equal(unit.hp, hp + amount);
  removeAuraEntry(world, unit, aura, "expire", 1000);
  assert.equal(unit.maxHp, max);
  assert.equal(unit.hp, Math.min(hp, max));
});

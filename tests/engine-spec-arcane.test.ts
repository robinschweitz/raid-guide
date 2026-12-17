// The Arcane Mage (17 Dec 2026, the further specs: specs.ts SPECS["mage:ranged:arcane"]): its sheet's hit, its bot on the training dummy,
// its bar and kit, and the mechanics built for it, each against its AzerothCore rule: Missile Barrage (spell_mage_missile_barrage,
// _proc), Arcane Missiles' T10 2P (spell_mage_arcane_missiles), Arcane Potency (spell_mage_arcane_potency), the Mana Sapphire's three
// charges (Spell::TakeCastItem) and Reign of the Unliving (spell_item_toc25_caster_trinket_normal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { simulate } from "../src/engine/recording.ts";
import { HUMAN_SPECS, KITS, ROTATION_SPELLS, SPECS, specKey, specsOf } from "../src/engine/character/specs.ts";
import { GEAR, gearFor } from "../src/training/Gear.ts";
import { barOf } from "../src/training/actionBar.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS, ROTATION_FILES } from "../src/engine/rotations.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { charmRowOf, spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { itemCount } from "../src/engine/spells/items.ts";
import { casterState } from "../src/engine/spells/state.ts";
import characters from "../src/generated/characters.json" with { type: "json" };
import type { Unit, World } from "../src/engine/types.ts";

const KEY = "mage:ranged:arcane";
const AB = 42897, AM = 42846, AB_STACK = 36032, BARRAGE = 44401, POM = 12043, POTENCY = 57531, T10_2P_EFFECT = 70753, SAPPHIRE = 33312, REPLENISH = 42987;
const D = characters as unknown as { specs: Record<string, { name: string; talents: number[]; glyphs: number[] }> };

/** A lab: the Arcane premade's runner 30 yd from a level-83 dummy; `decide` picks its casts. */
function lab(decide: Decider, opts: { seed?: number } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = sheetOf({ cls: "mage", role: "ranged", spec: "arcane", race: 7, icc: false });
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", spec: "arcane", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: 30, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}
/** Casts the queue's spells in order, each once (taken off when asked), then nothing. */
const queue = (spells: number[]): Decider => (_w, unit) => (spells.length ? { spell: spells.shift()!, target: unit.target! } : null);
const castsOf = (world: World, unit: Unit, spell: number) => world.events.filter((e) => e.e === "spell" && e.unit === unit.id && e.spell === spell);
const auraEvents = (world: World, unit: Unit, spell: number) => world.events.filter((e) => e.e === "aura" && e.unit === unit.id && e.spell === spell);
const hold = (world: World, unit: Unit, spell: number) => applyAura(world, unit, unit, spellInfo(spell), world.time, unitRng(world, unit));

test("the spec: key mage:ranged:arcane, mod-playerbots' arcane pve premade with Missile Barrage, Arcane Power, Icy Veins; Molten Armor; one Mana Sapphire", () => {
  assert.equal(specKey("mage", "ranged", "arcane"), KEY);
  assert.deepEqual(specsOf("mage", "ranged"), ["fire", "arcane"]);
  assert.equal(SPECS[KEY]!.premade, 0);
  assert.deepEqual(SPECS[KEY]!.self, [43046]);
  assert.deepEqual(SPECS[KEY]!.carry, { [SAPPHIRE]: 1 });
  const premade = D.specs[KEY]!;
  assert.equal(premade.name, "arcane pve");
  for (const talent of [54490, 12042, 12043, 31572, 31583, 44425, 12472, 29440, 12840]) assert.ok(premade.talents.includes(talent), `talent ${talent}`);
  assert.ok(HUMAN_SPECS.has(KEY));
  assert.equal(ROTATION_FILES[KEY], "arcane-mage");
});

test("the sheet: the Fire Mage's T10 set, mod-playerbots' Arcane cloak and weapons; its spell hit is the gear's rating plus Precision's 3 %", () => {
  const gear = gearFor("mage", "ranged", "arcane");
  for (const slot of [1, 3, 5, 7, 10, 6, 8, 9, 18]) assert.equal(gear[slot], GEAR["mage:ranged"]![slot], `slot ${slot} as the Fire Mage's`);
  assert.deepEqual([gear[15], gear[16], gear[17]], [50205, 50427, 50173]);
  const sheet = sheetOf({ cls: "mage", role: "ranged", spec: "arcane", race: 7, icc: false });
  // CR_HIT_SPELL 7's rating (items, gems, enchants) over the sheet's spellHit less Precision's MOD_SPELL_HIT_CHANCE 3: the rating per percent
  // at level 80 (GtCombatRatings, 26.23).
  const rating = sheet.ratings[7]!;
  assert.ok(rating > 0);
  const perPercent = rating / (sheet.spellHit - 3);
  assert.ok(Math.abs(perPercent - 26.23) < 0.01, `${rating} rating at ${perPercent.toFixed(3)} per percent (CR_HIT_SPELL at 80)`);
  // Arcane Focus' SPELLMOD_RESIST_MISS_CHANCE +3 for the arcane spells: 3 % short of 17 % against a level-83 boss, met only with a raid's
  // spell hit debuff (docs/GAPS.md).
  assert.ok(sheet.spellHit + 3 < 17 && sheet.spellHit + 3 + 3 >= 17, `arcane spells' hit ${sheet.spellHit + 3}`);
});

test("the kit is the bar, its first twelve the guide's spells; every spell loads in the rotation's tables", () => {
  const bar = barOf(KEY);
  // The kit, then the use spells of the raid's carried items (Fel Healthstone 47875: actionBar.ts raidItemSpells).
  assert.deepEqual(bar.spells.slice(0, KITS[KEY]!.length), [...KITS[KEY]!].sort((a, b) => bar.spells.indexOf(a) - bar.spells.indexOf(b)));
  assert.deepEqual([...bar.spells.slice(0, KITS[KEY]!.length)].sort(), [...KITS[KEY]!].sort());
  assert.deepEqual(bar.spells.slice(0, 12), [AB, AM, 44781, 12042, POM, 12472, 12051, REPLENISH, 55342, 2139, 45438, 475]);
  const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/arcane-mage.json", "utf8")));
  assert.deepEqual(rotation, ROTATIONS[KEY]);
  for (const id of rotation.spells) assert.ok(KITS[KEY]!.includes(id));
  assert.equal(ROTATION_SPELLS[KEY]!.missileBarrage, BARRAGE);
  // The spells Frostbite's ADD_TARGET_TRIGGER affects stay out: the guide names neither (specs.ts KITS).
  for (const id of [42842, 42931]) assert.ok(!KITS[KEY]!.includes(id));
  // Its charm row (charm.ts, tools/character-data.ts): Arcane Blast and Arcane Barrage among its slots.
  const row = charmRowOf(KEY);
  assert.equal(row.slots.cast1, AB);
  assert.equal(row.slots.instant1, 44781);
});

test("the bot on the training dummy: two minutes without an error, the guide's spells and cooldowns, real damage", () => {
  const book = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  book.raid = [{ name: "Almaamanar", cls: "mage", role: "ranged", spec: "arcane" }];
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 120, every: 5000 });
  const mage = r.frames[0]!.units.find((u) => u.cls === "mage")!;
  const count = (spell: number) => r.events.filter((e) => e.e === "spell" && e.unit === mage.id && e.spell === spell).length;
  for (const spell of [AB, AM, 12042, POM, 12472, 55342, 12051, REPLENISH]) assert.ok(count(spell) > 0, `spell ${spell} cast`);
  assert.ok(count(AB) > 3 * count(AM), `Arcane Blast ${count(AB)}, Arcane Missiles ${count(AM)}`);
  let damage = 0;
  for (const e of r.events) if (e.e === "damage" && e.source === mage.id) damage += e.amount;
  assert.ok(damage / 110 > 5000, `her damage per second ${Math.round(damage / 110)}`);
});

test("Missile Barrage: Arcane Blast's hits proc it at the talent's 40 % (spell_mage_missile_barrage passes every Arcane Blast)", () => {
  // spell_mage_missile_barrage (MAGE l.1372–1395): Arcane Blast (family flags[0] 0x20000000) always passes the script's check, another spell
  // 50 %; the talent's 40 % ProcChance (54490) is rolled first.
  const { world, mage, systems } = lab((_w, unit) => ({ spell: AB, target: unit.target! }));
  for (let i = 0; i < 40; i++) {
    mage.power = mage.maxPower!;
    mage.auras = mage.auras.filter((a) => a.spell !== BARRAGE);
    run(world, 2500, systems);
  }
  const hits = world.events.filter((e) => e.e === "damage" && e.source === mage.id && e.spell === AB).length;
  const procs = auraEvents(world, mage, BARRAGE).filter((e) => e.e === "aura" && e.on).length;
  assert.ok(hits >= 30, `${hits} hits`);
  assert.ok(procs > hits * 0.2 && procs < hits * 0.6, `${procs} procs of ${hits} hits (40 %)`);
});

test("Arcane Missiles on Missile Barrage: no mana, five missiles in half the channel; the buff spent; with the T10 2P, Pushing the Limit 70753 at its end", () => {
  // The channel 5143 → 42846 rank 13: 5 s, a missile 42845 each 1 s (both shortened by the sheet's haste); Missile Barrage 44401 takes 2.5 s
  // off the channel and 0.5 s off the period (its SPELLMOD_DURATION and SPELLMOD_ACTIVATION_TIME) and the whole mana cost.
  const { world, mage, systems } = lab(queue([AM]));
  assert.ok(mage.sheet!.auras.includes(70752), "the premade wears T10: its 2P bonus 70752");
  hold(world, mage, BARRAGE);
  const before = mage.power!;
  run(world, 5000, systems);
  const fired = castsOf(world, mage, 42845);
  assert.equal(fired.length, 5);
  const channel = fired.at(-1)!.t - castsOf(world, mage, AM)[0]!.t;
  assert.equal(world.events.filter((e) => e.e === "power" && e.unit === mage.id).length, 0);
  assert.equal(mage.power, before, "no mana spent");
  assert.ok(!mage.auras.some((a) => a.spell === BARRAGE), "Missile Barrage spent");
  // spell_mage_arcane_missiles' AfterEffectRemove (MAGE l.1458–1464) with _canProcT10 set by the barrage's removal (l.1602–1614).
  assert.equal(castsOf(world, mage, T10_2P_EFFECT).length, 1, "Pushing the Limit after the channel");
  // Without the barrage: five missiles over twice the time, mana spent, and no Pushing the Limit.
  const plain = lab(queue([AM]));
  const mana = plain.mage.power!;
  run(plain.world, 8000, plain.systems);
  const plainFired = castsOf(plain.world, plain.mage, 42845);
  assert.equal(plainFired.length, 5);
  assert.equal(plainFired.at(-1)!.t - castsOf(plain.world, plain.mage, AM)[0]!.t, 2 * channel);
  assert.ok(plain.mage.power! < mana);
  assert.equal(castsOf(plain.world, plain.mage, T10_2P_EFFECT).length, 0);
});

test("Arcane Potency: Presence of Mind's cast gives 57531 (+30 % crit); the next Arcane Blast is instant and spends both", () => {
  const { world, mage, systems } = lab(queue([POM, AB]));
  run(world, 300, systems);
  assert.ok(castsOf(world, mage, POTENCY).length === 1, "spell_mage_arcane_potency (MAGE l.1023–1040): rank 2 casts 57531");
  const pom = castsOf(world, mage, POM)[0]!, blast = castsOf(world, mage, AB)[0]!;
  assert.ok(blast.t - pom.t < 100, `Arcane Blast instant after Presence of Mind (${blast.t - pom.t} ms)`);
  assert.ok(!mage.auras.some((a) => a.spell === POTENCY || a.spell === POM), "both spent");
  assert.ok(mage.auras.some((a) => a.spell === AB_STACK), "Arcane Blast's stack");
});

test("the Mana Sapphire: three uses (charges −3), each after the item's 2 min cooldown; the third uses it up", () => {
  const { world, mage, systems } = lab(() => null);
  assert.equal(itemCount(mage, SAPPHIRE), 1);
  let want = true;
  systems[0] = spellRunner((_w, unit) => (want ? { spell: REPLENISH, target: unit.id } : null));
  for (let use = 0; use < 3; use++) {
    mage.power = 0;
    want = true;
    run(world, 200, systems);
    want = false;
    const gain = world.events.filter((e) => e.e === "power" && e.unit === mage.id && e.spell === REPLENISH);
    assert.equal(gain.length, use + 1, `use ${use + 1}`);
    assert.equal(itemCount(mage, SAPPHIRE), use < 2 ? 1 : 0, `the sapphire after use ${use + 1}`);
    if (use < 2) {
      assert.equal(mage.itemCharges?.[SAPPHIRE], -2 + use, "the charges left on it (negative: expendable)");
      // Player::AddSpellAndCategoryCooldowns: the item's category cooldown 120 s.
      assert.ok((casterState(mage)!.cooldowns[REPLENISH] ?? 0) - world.time > 119_000);
      run(world, 120_500, systems);
    }
  }
  const amounts = world.events.filter((e) => e.e === "power" && e.unit === mage.id && e.spell === REPLENISH).map((e) => (e as { amount: number }).amount);
  // 42987 effect 0: ENERGIZE 3330 + 1d171 (Spell.dbc BasePoints 3330, DieSides 171).
  for (const a of amounts) assert.ok(a >= 3331 && a <= 3501, `${a} mana`);
  assert.equal(mage.itemCharges?.[SAPPHIRE], undefined);
});

test("Reign of the Unliving: each spell crit adds a Mote of Flame; at three they go and Pillar of Flame hits the target", () => {
  const { world, mage, dummy, systems } = lab(() => null);
  assert.ok(mage.sheet!.auras.includes(67712), "the trinket's equip spell");
  systems[0] = spellRunner((_w, unit) => ({ spell: AB, target: unit.target! }));
  for (let i = 0; i < 40; i++) { mage.power = mage.maxPower!; run(world, 2500, systems); }
  const crits = world.events.filter((e) => e.e === "damage" && e.source === mage.id && e.spell === AB && e.crit).length;
  const pillars = world.events.filter((e) => e.e === "spell" && e.unit === mage.id && e.spell === 67714);
  assert.ok(crits >= 6, `${crits} crits`);
  // The proc's 2 s cooldown (spell_proc 67712) can skip a crit: never more pillars than a third of the crits.
  assert.ok(pillars.length >= 1 && pillars.length <= Math.floor(crits / 3), `${pillars.length} pillars of ${crits} crits`);
  assert.ok(pillars.every((e) => e.e === "spell" && e.target === dummy.id));
  const motes = mage.auras.find((a) => a.spell === 67713);
  assert.ok(!motes || (motes.stacks ?? 1) < 3);
});

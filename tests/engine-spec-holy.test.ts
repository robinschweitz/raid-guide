// The Holy Priest (17 Dec 2026, spec key priest:healer:holy): mod-playerbots' "holy pve" premade, its sheet, its kit on the bar and
// enabled, its bot on the training dummy, and the mechanics built for it (AzerothCore's spell_priest.cpp, spell_item.cpp, Unit.cpp,
// StatSystem.cpp; the cited lines in the scripts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { KITS, ROTATION_SPELLS, SPECS, HUMAN_SPECS } from "../src/engine/character/specs.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { addUnit, createWorld, inWorld, run } from "../src/engine/world.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { dealDamage, expireAuras } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { procOf, procConditionsOf, scriptNamesOf, spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { barOf } from "../src/training/actionBar.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Unit } from "../src/engine/types.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { castSequence } from "./dk-helpers.ts";
import { neverCrit } from "./priest-helpers.ts";

const KEY = "priest:healer:holy";
/** A Draenei (race 11): Heroic Presence's +1 % hit (28878). */
const DRAENEI = 11;
const COH = 48089, GUARDIAN_SPIRIT = 47788, GS_HEAL = 48153, RENEW = 48068, EMPOWERED_RENEW = 63544, FLASH_HEAL = 48071,
  HOLY_CONCENTRATION = 63725, BLESSING = 64411, PROTECTION = 64413;

/** The Holy premade's sheet; `keep` as priest-helpers' priestSheet: the proc and script auras leave unless named. */
function holySheet(keep?: readonly number[]): Sheet {
  const sheet = sheetOf({ cls: "priest", role: "healer", spec: "holy", race: DRAENEI, icc: false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

/** Her and `n` mage friends at 5 yd steps in raid group 0, all enabled runners, no crits. */
function lab(n: number, keep: readonly number[] = [], seed = 1) {
  const world = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
  const sheet = neverCrit(holySheet(keep));
  const priest = addUnit(world, { kind: "player", name: "Heilig", cls: "priest", role: "healer", spec: "holy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const friends: Unit[] = [];
  for (let i = 0; i < n; i++) {
    const s = neverCrit(sheetOf({ cls: "mage", role: "ranged", race: 1, icc: false, enhancements: false }));
    friends.push(addUnit(world, { kind: "player", name: `Magier${i}`, cls: "mage", role: "ranged", pos: { x: 5 + (i % 3), y: Math.floor(i / 3) }, facing: 0, maxHp: s.maxHealth, sheet: s, group: 0 }));
  }
  enableCaster(priest, 0, world);
  for (const f of friends) enableCaster(f, 0, world);
  priest.target = friends[0]?.id ?? priest.id;
  return { world, priest, friends };
}

test("the spec: the \"holy pve\" premade, a human spec with a bot rotation", () => {
  assert.equal(SPECS[KEY]!.spec, "holy");
  assert.equal(SPECS[KEY]!.premade, 1);
  assert.ok(HUMAN_SPECS.has(KEY));
  assert.equal(ROTATIONS[KEY]!.spec, KEY);
  const raw = JSON.parse(readFileSync("server/rotations/holy-priest.json", "utf8"));
  assert.equal(raw.source.url, "https://www.wowhead.com/wotlk/guide/classes/priest/holy/healer-rotation-cooldowns-abilities-pve");
  assert.ok(raw.notes.enGB && raw.notes.deDE);
  for (const e of raw.entries) assert.ok(e.notes?.enGB && e.notes.deDE, e.id);
  const names = ROTATION_SPELLS[KEY]!;
  assert.deepEqual(KITS[KEY]!.filter((id) => !Object.values(names).includes(id)), [], "every kit spell has a name");
});

test("the sheet: the talents held; spell hit 46 rating (1.75 %) and Heroic Presence's 1 %: 2.75 %, far below the 17 % cap", () => {
  const sheet = holySheet();
  for (const passive of [63737, 33154, 34860, 63543, 20711, 47560, 15363, 55675, 64415, 28878]) assert.ok(sheet.auras.includes(passive), `passive ${passive}`);
  assert.equal(sheet.ratings[7], 46, "CR_HIT_SPELL");
  // GetRatingBonusValue at level 80: 46 / 26.232 (gtCombatRatings CR_HIT_SPELL), + MOD_SPELL_HIT_CHANCE 1 (Heroic Presence 28878).
  assert.ok(Math.abs(sheet.spellHit - (46 / 26.232 + 1)) < 1e-3, String(sheet.spellHit));
  assert.ok(sheet.spellHit < 17);
});

test("the kit: every spell on the bar, the premade enabled with and without the ICC buff", () => {
  const bar = barOf(KEY);
  for (const id of KITS[KEY]!) assert.ok(bar.spells.includes(id), `${id} on the bar`);
  for (const icc of [false, true]) {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    const sheet = sheetOf({ cls: "priest", role: "healer", spec: "holy", race: DRAENEI, icc });
    const u = addUnit(world, { kind: "player", name: "Heilig", cls: "priest", role: "healer", spec: "holy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
    assert.doesNotThrow(() => enableCaster(u, 0, world), `icc ${icc}`);
  }
});

test("the bot on the training dummy: a minute without an error, healing the hurt raid with Circle of Healing and Prayer of Mending", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  playbook.raid = [...(playbook.raid ?? []), { name: "Heilig", cls: "priest", role: "healer", spec: "holy" },
    { name: "Teresa", cls: "rogue", role: "melee" }, { name: "Kord", cls: "warrior", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, start: "pull", difficulty: "10n", playbook });
  const priest = inWorld(world).find((u) => u.name === "Heilig")!;
  assert.equal(priest.spec, "holy");
  const raid = inWorld(world).filter((u) => u.kind === "player" && u !== priest);
  for (let s = 0; s < 60; s++) {
    // The dummy deals no damage: every second three members lose a fifth of their health.
    for (const u of raid.slice(0, 3)) u.hp = Math.max(1, u.hp - Math.trunc(u.maxHp / 5));
    run(world, 1000, systems);
  }
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === priest.id);
  const spells = new Set(heals.map((e) => e.spell));
  assert.ok(heals.reduce((a, e) => a + e.amount, 0) > 50_000, `healed ${heals.reduce((a, e) => a + e.amount, 0)}`);
  assert.ok(spells.has(COH), "Circle of Healing");
  assert.ok(eventsOf(world.events, "spell").some((e) => e.unit === priest.id && e.spell === 48113), "Prayer of Mending");
  assert.ok(priest.alive);
});

test("Circle of Healing heals the six lowest by health percent of eight with the glyph 55675 (spell_pri_circle_of_healing)", () => {
  const { world, priest, friends } = lab(8, [], 1);
  friends.forEach((f, i) => { f.hp = Math.trunc(f.maxHp * (0.2 + 0.08 * i)); });
  run(world, 600, [spellRunner(castSequence([COH])), expireAuras]);
  const healed = eventsOf(world.events, "heal").filter((e) => e.spell === COH).map((e) => e.unit).sort((a, b) => a - b);
  assert.deepEqual(healed, friends.slice(0, 6).map((f) => f.id).sort((a, b) => a - b));
  void priest;
});

test("Circle of Healing without the glyph: the five lowest", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const base = neverCrit(holySheet([]));
  const sheet = { ...base, auras: base.auras.filter((id) => id !== 55675) };
  const priest = addUnit(world, { kind: "player", name: "Heilig", cls: "priest", role: "healer", spec: "holy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const friends: Unit[] = [];
  for (let i = 0; i < 8; i++) {
    const s = sheetOf({ cls: "mage", role: "ranged", race: 1, icc: false, enhancements: false });
    const f = addUnit(world, { kind: "player", name: `Magier${i}`, cls: "mage", role: "ranged", pos: { x: 5, y: i }, facing: 0, maxHp: s.maxHealth, sheet: s, group: 0 });
    f.hp = Math.trunc(f.maxHp * (0.9 - 0.08 * i));
    friends.push(f);
  }
  enableCaster(priest, 0, world);
  priest.target = friends[0]!.id;
  run(world, 600, [spellRunner(castSequence([COH])), expireAuras]);
  const healed = eventsOf(world.events, "heal").filter((e) => e.spell === COH).map((e) => e.unit).sort((a, b) => a - b);
  assert.deepEqual(healed, friends.slice(3).map((f) => f.id).sort((a, b) => a - b));
});

test("Guardian Spirit: a killing blow is absorbed whole, the aura goes and 48153 heals 50 % of the maximum; a lesser hit is not absorbed", () => {
  const { world, priest, friends } = lab(1);
  const mage = friends[0]!;
  run(world, 300, [spellRunner(castSequence([GUARDIAN_SPIRIT])), expireAuras]);
  const held = mage.auras.find((a) => a.spell === GUARDIAN_SPIRIT && a.source === priest.id);
  assert.ok(held, "Guardian Spirit on the mage");
  const hp = mage.hp;
  dealDamage(world, priest, mage, 0, 1000);
  assert.ok(mage.hp < hp, "a hit below the health is not absorbed");
  assert.ok(mage.auras.includes(held), "the aura stays");
  mage.hp = Math.trunc(mage.maxHp * 0.1);
  const from = world.events.length;
  dealDamage(world, priest, mage, 0, mage.hp + 5000);
  assert.ok(mage.alive, "alive");
  assert.ok(!mage.auras.some((a) => a.spell === GUARDIAN_SPIRIT), "the aura is gone");
  const heal = eventsOf(world.events.slice(from), "heal").find((e) => e.spell === GS_HEAL && e.unit === mage.id);
  assert.ok(heal, "the heal 48153");
  assert.equal(heal.source, mage.id, "the holder casts it at itself");
  assert.equal(heal.amount + (heal.overheal ?? 0), Math.trunc(mage.maxHp * 50 / 100));
  const hit = eventsOf(world.events.slice(from), "damage").find((e) => e.unit === mage.id)!;
  assert.equal(hit.amount, 0, "the whole killing blow absorbed");
});

test("Empowered Renew: Renew heals at once 15 % of its whole periodic healing after the healing taken (spell_pri_renew, 63544)", () => {
  const { world, friends } = lab(1);
  const mage = friends[0]!;
  mage.hp = Math.trunc(mage.maxHp * 0.6);
  run(world, 300, [spellRunner(castSequence([RENEW])), expireAuras]);
  const renew = mage.auras.find((a) => a.spell === RENEW)!;
  assert.equal(renew.periodic!.total, 5);
  const bp = Math.trunc((15 * 5 * renew.periodic!.amount) / 100);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === EMPOWERED_RENEW && e.unit === mage.id)!;
  assert.ok(heal, "63544");
  assert.equal(heal.amount + (heal.overheal ?? 0), bp, "63544 takes no done bonus beyond its base point here (no T9 4P 67202)");
});

test("Test of Faith (6918): 12 % more healing done at a target below 50 % health (Unit::SpellPctHealingModsDone)", () => {
  const raw = (below: boolean) => {
    const { world, friends } = lab(1, [], 5);
    const mage = friends[0]!;
    mage.hp = Math.trunc(mage.maxHp * (below ? 0.3 : 0.5));
    run(world, 2000, [spellRunner(castSequence([FLASH_HEAL])), expireAuras]);
    const heal = eventsOf(world.events, "heal").find((e) => e.spell === FLASH_HEAL)!;
    return heal.amount + (heal.overheal ?? 0);
  };
  const low = raw(true), high = raw(false);
  // HealthBelowPct(50): GetHealth() < CountPctFromMaxHealth(50), so exactly half is not below.
  assert.ok(Math.abs(low - high * 1.12) <= 2, `${low} vs ${high} × 1.12`);
});

test("Holy Concentration 63725: +50 % of the spirit part of the mana regeneration (UpdateManaRegen's MOD_POWER_REGEN_PERCENT)", () => {
  const gain = (held: boolean) => {
    const { world, priest } = lab(0);
    priest.power = 1000;
    // Past the five-second rule's 5 s from the start (the 8 s aura applied then, so that it holds over the whole window).
    run(world, 5500, [spellRunner(() => null), expireAuras]);
    if (held) applyAura(world, priest, priest, spellInfo(HOLY_CONCENTRATION), world.time, unitRng(world, priest));
    const before = priest.power!;
    run(world, 2000, [spellRunner(() => null), expireAuras]);
    return { gain: priest.power! - before, sheet: priest.sheet! };
  };
  const without = gain(false), withIt = gain(true);
  // Outside the five-second rule: the whole spirit part, per second, over the 2 s.
  const extra = without.sheet.manaRegenParts!.spirit * 0.5 * 2;
  assert.ok(Math.abs(withIt.gain - without.gain - extra) <= 1, `${withIt.gain} − ${without.gain} vs ${extra}`);
});

test("Blessing of Ancient Kings: a heal puts 15 % of it on the healed as Protection of Ancient Kings, a second heal adds to it", () => {
  const { world, priest, friends } = lab(1);
  const mage = friends[0]!;
  mage.hp = Math.trunc(mage.maxHp * 0.3);
  applyAura(world, priest, priest, spellInfo(BLESSING), world.time, unitRng(world, priest));
  run(world, 2000, [spellRunner(castSequence([FLASH_HEAL, FLASH_HEAL])), expireAuras]);
  const heals = eventsOf(world.events, "heal").filter((e) => e.spell === FLASH_HEAL && e.unit === mage.id);
  assert.equal(heals.length, 1);
  const first = heals[0]!.amount + (heals[0]!.overheal ?? 0);
  const absorb = mage.auras.find((a) => a.spell === PROTECTION)!;
  assert.ok(absorb, "64413 on the mage");
  assert.equal(absorb.amounts![0], Math.trunc(first * 15 / 100));
  // The second cast of the sequence lands after these 2 s.
  run(world, 1500, [spellRunner(() => null), expireAuras]);
  const all = eventsOf(world.events, "heal").filter((e) => e.spell === FLASH_HEAL && e.unit === mage.id);
  assert.equal(all.length, 2);
  assert.equal(mage.auras.filter((a) => a.spell === PROTECTION).length, 1, "one bubble");
  assert.equal(absorb.amounts![0], all.reduce((a, e) => a + Math.trunc((e.amount + (e.overheal ?? 0)) * 15 / 100), 0));
});

const SPIRIT = 27827, SPIRIT_BOOSTS = [27792, 27795], SPIRIT_IMMUNITY = 62371, PW_SHIELD = 48066;

test("Spirit of Redemption: the killing blow makes her the spirit for 15 s (form 32, health 1, immune, untargetable), her heals cost nothing, then she dies", () => {
  const { world, priest, friends } = lab(1);
  const mage = friends[0]!;
  const boss = addUnit(world, { kind: "boss", name: "Ziel", pos: { x: 3, y: 0 }, facing: 0, maxHp: 1_000_000, level: 83 });
  boss.threat[priest.id] = 100;
  boss.threatVictim = priest.id;
  mage.hp = Math.trunc(mage.maxHp * 0.3);
  const t0 = world.time;
  // The killing blow (Unit::Kill U l.13786–13831): no death, the spirit.
  assert.doesNotThrow(() => dealDamage(world, boss, priest, 0, priest.hp + 5000));
  assert.ok(priest.alive, "alive in the spirit");
  assert.equal(eventsOf(world.events, "death").filter((e) => e.unit === priest.id).length, 0, "no death yet");
  const spirit = priest.auras.find((a) => a.spell === SPIRIT);
  assert.ok(spirit, "27827 held");
  assert.equal(spirit.until, t0 + 15000, "for 15 s");
  for (const id of [...SPIRIT_BOOSTS, SPIRIT_IMMUNITY]) assert.ok(priest.auras.some((a) => a.spell === id), `${id} held`);
  assert.equal(priest.sheet!.form, 32, "FORM_SPIRITOFREDEMPTION");
  // SetHealth(1) at 27795's apply, then 27827's heal of 2 (BasePoints 1 + DieSides 1), dealt after the auras.
  assert.ok(priest.hp >= 1 && priest.hp <= 3, String(priest.hp));
  assert.equal(boss.threat[priest.id], undefined, "off the threat list (CombatStop)");
  // The damage immunity 62371: a hit is immune, the health stays.
  const hp = priest.hp;
  dealDamage(world, boss, priest, 0, 50_000);
  assert.equal(priest.hp, hp);
  assert.ok(priest.alive);
  // Her heals in the spirit: Flash Heal's Stances hold form 32; MOD_POWER_COST_SCHOOL_PCT −100 % of holy: no mana.
  const mana = priest.power!;
  run(world, 2000, [spellRunner(castSequence([FLASH_HEAL])), expireAuras]);
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === priest.id && e.spell === FLASH_HEAL && e.unit === mage.id);
  assert.equal(heals.length, 1, "Flash Heal in the spirit");
  assert.ok(priest.power! >= mana, `no mana spent (${mana} → ${priest.power})`);
  // The heal's threat leaves her offline: a reference at 0 that the boss cannot take.
  assert.ok((boss.threat[priest.id] ?? 0) === 0);
  // Power Word: Shield has no form-32 stance: refused in the spirit (CheckShapeshift, SPELL_FAILED_NOT_SHAPESHIFT).
  run(world, 2000, [spellRunner(castSequence([PW_SHIELD])), expireAuras]);
  assert.ok(!eventsOf(world.events, "spell").some((e) => e.unit === priest.id && e.spell === PW_SHIELD), "no Power Word: Shield");
  // 15 s after the killing blow 27827 ends: setDeathState(JustDied) (HandleSpiritOfRedemption SAE l.1910–1912), 62371 removed.
  run(world, t0 + 15000 - world.time + 100, [spellRunner(() => null), expireAuras]);
  assert.ok(!priest.alive, "dead");
  assert.equal(priest.hp, 0);
  assert.equal(eventsOf(world.events, "death").filter((e) => e.unit === priest.id).length, 1, "one death");
  for (const id of [SPIRIT, ...SPIRIT_BOOSTS, SPIRIT_IMMUNITY]) assert.ok(!priest.auras.some((a) => a.spell === id), `${id} gone`);
  assert.equal(priest.sheet!.form, 0);
});

test("Spirit of Redemption in a fight: the bot keeps healing in the spirit, then she dies; no error", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  playbook.raid = [...(playbook.raid ?? []), { name: "Heilig", cls: "priest", role: "healer", spec: "holy" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, start: "pull", difficulty: "10n", playbook });
  const priest = inWorld(world).find((u) => u.name === "Heilig")!;
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const raid = inWorld(world).filter((u) => u.kind === "player" && u !== priest);
  const hurt = (): void => { for (const u of raid.slice(0, 3)) u.hp = Math.max(1, u.hp - Math.trunc(u.maxHp / 5)); };
  for (let s = 0; s < 5; s++) { hurt(); run(world, 1000, systems); }
  const killedAt = world.time;
  assert.doesNotThrow(() => dealDamage(world, boss, priest, 0, priest.hp + 5000));
  assert.ok(priest.alive && priest.auras.some((a) => a.spell === SPIRIT), "the spirit");
  for (let s = 0; s < 14; s++) { hurt(); run(world, 1000, systems); }
  assert.ok(priest.alive, "still the spirit at 14 s");
  const inSpirit = eventsOf(world.events, "heal").filter((e) => e.source === priest.id && e.unit !== priest.id && e.t > killedAt);
  assert.ok(inSpirit.length > 0, "healed in the spirit");
  for (let s = 0; s < 3; s++) { hurt(); run(world, 1000, systems); }
  assert.ok(!priest.alive, "dead after 15 s");
  assert.equal(eventsOf(world.events, "death").filter((e) => e.unit === priest.id).length, 1);
});

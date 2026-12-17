// S5a3 Task 12: the raid's buffs from its composition, their maps and lifetimes (buildScenario's buffs: "composition").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSpeedOf } from "../src/engine/spells/damage.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const built = () => buildScenario({ profile: "azerothcore", playbook: golden(), start: "pull", difficulty: "10n", seed: 1 });
const spellsOf = (u: { received?: { spell: number }[] }) => (u.received ?? []).map((r) => r.spell);
const named = (world: ReturnType<typeof built>["world"], name: string) => world.units.find((u) => u.name === name)!;

test("at the build everyone holds the raid's cast buffs and the first map's area auras, at full health and mana", () => {
  const { world } = built();
  for (const u of world.units.filter((x) => x.kind === "player")) {
    for (const spell of [48470, 48162, 43002, 57623]) assert.ok(spellsOf(u).includes(spell) || u.sheet!.auras.includes(spell), `${u.name} ${spell}`);
    assert.equal(u.hp, u.maxHp, u.name);
    if (u.cls !== "deathknight" && u.maxPower !== undefined) assert.equal(u.power, u.maxPower, u.name);
  }
  const teresa = named(world, "Teresa");
  assert.ok(spellsOf(teresa).includes(53138) || spellsOf(teresa).includes(19506), "one of the attack power auras (1029)");
});

test("each change of a received set is a `received` event: unit, spell, provider, on or off", () => {
  const { world, systems } = built();
  const teresa = named(world, "Teresa"), yegos = named(world, "Yegos");
  const on = eventsOf(world.events, "received").filter((e) => e.unit === teresa.id && e.on);
  for (const r of teresa.received!) assert.ok(on.some((e) => e.spell === r.spell && e.from === r.from), `${r.spell}`);
  run(world, 1000, systems);
  kill(world, yegos);
  assert.ok(eventsOf(world.events, "received").some((e) => e.unit === teresa.id && e.spell === 24907 && e.from === yegos.id && !e.on));
});

test("a raid with a shaman runs; each provision S5a does not build is a `notBuilt` event at the build [Fable]", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).slice(0, 9), { name: "Thrall", cls: "shaman", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const thrall = named(world, "Thrall");
  assert.ok(eventsOf(world.events, "notBuilt").some((e) => e.unit === thrall.id && e.why.startsWith("a totem")));
  assert.doesNotThrow(() => run(world, 2000, systems));
});

test("an area aura ends with its owner's death in the same step; an infinite or long cast buff stays", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const yegos = named(world, "Yegos"), teresa = named(world, "Teresa");
  assert.ok(spellsOf(teresa).includes(24907), "Moonkin Aura while Yegos lives");
  const gotw = teresa.received!.find((r) => r.spell === 48470)!;
  kill(world, yegos);
  assert.ok(!spellsOf(teresa).includes(24907), "gone with Yegos");
  assert.ok(spellsOf(teresa).includes(48470), "Gift of the Wild stays (its hour runs from the death)");
  assert.equal(teresa.received!.find((r) => r.spell === 48470)!.from, gotw.from);
});

// Since the full kits (17 Dec 2026) the default raid's Horn of Winter has one source, the runner Frost DK (Valdris's fixed share yields to him;
// his death runs the buff out with nothing renewing it: tests/engine-dk-horn-of-winter.test.ts), and its other buffs with two providers have
// no end. The takeover is checked in a raid of two Blood DK tanks, two fixed shares of Horn of Winter.
test("a finite cast buff runs out with its own duration from its provider's death; another living provider takes it over [Fable]", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Kalexand" ? { ...m, role: "tank" as const } : m));
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  run(world, 1000, systems);
  const valdris = named(world, "Valdris"), kalexand = named(world, "Kalexand"), teresa = named(world, "Teresa");
  const holder = teresa.received!.find((r) => r.spell === 57623)!.from!;
  const other = holder === valdris.id ? kalexand : valdris;
  kill(world, world.units[holder]!);
  run(world, 119000, systems);
  assert.equal(teresa.received!.find((r) => r.spell === 57623)!.from, holder, "Horn of Winter still the dead one's, 119 s on");
  run(world, 1500, systems);
  assert.equal(teresa.received!.find((r) => r.spell === 57623)!.from, other.id, "run out: the living one's");
  kill(world, other);
  run(world, 121000, systems);
  assert.ok(!spellsOf(teresa).includes(57623), "no Death Knight left: gone 120 s after the last one's death");
});

test("out of range at a map rebuild the area effect goes; back in range it comes (every 500 ms)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const durgur = named(world, "Durgur"), stellena = named(world, "Stellena");
  stellena.pos = { x: durgur.pos.x + 60, y: durgur.pos.y };
  run(world, 500, systems);
  assert.ok(!spellsOf(stellena).includes(48942), "Devotion Aura reaches 40 yd");
  stellena.pos = { ...durgur.pos };
  run(world, 500, systems);
  assert.ok(spellsOf(stellena).includes(48942));
});

test("the receiver's death ends its cast buffs at once (RemoveAllAurasOnDeath)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const teresa = named(world, "Teresa");
  kill(world, teresa);
  assert.deepEqual(teresa.received, []);
  run(world, 500, systems);
  assert.deepEqual(teresa.received, []);
});

test("Trueshot Aura's attack power (45 yd) and ranged attack power (100 yd) by their own radii", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const ocnan = named(world, "Ocnan"), stalorent = named(world, "Stalorent");
  stalorent.pos = { x: ocnan.pos.x + 60, y: ocnan.pos.y };
  run(world, 500, systems);
  const r = stalorent.received!.find((x) => x.spell === 19506 || x.spell === 53138);
  assert.ok(r, "Valdris's or Ocnan's aura reaches 60 yd");
  if (r!.spell === 19506) assert.equal(r!.mask, 0b01, "only effect 0 (100 yd)");
});

test("a runner's received buff ends mid-fight: its swing timers rescale, its cast speed and maximum mana follow its new sheet", () => {
  const { world, systems } = built();
  run(world, 20000, systems);
  const valdris = named(world, "Valdris"), khaonan = named(world, "Khaonan"), yegos = named(world, "Yegos");
  assert.ok(spellsOf(valdris).includes(50172) && spellsOf(khaonan).includes(50172), "Improved Moonkin Form on both");
  const vs = casterState(valdris)!, ks = casterState(khaonan)!;
  assert.notEqual(vs.melee.target, null, "Valdris attacks");
  for (let n = 0; n < 40 && vs.melee.main - world.time < 500; n++) run(world, 100, systems);
  const swing = valdris.sheet!.mainHand!.swing, at = world.time;
  const left = vs.melee.main - at;
  const ticks = ks.passiveTicks, speed = castSpeedOf(khaonan);
  kill(world, yegos);
  assert.ok(!spellsOf(valdris).includes(50172));
  // MELEE_SLOW +3 gone: the swing × 1.03; the remaining timer keeps its share (ApplyAttackTimePercentMod U l.13138–13151).
  assert.ok(Math.abs(valdris.sheet!.mainHand!.swing - swing * 1.03) <= 2);
  assert.ok(left >= 500, "a swing under way");
  assert.ok(Math.abs((vs.melee.main - at) - left * valdris.sheet!.mainHand!.swing / swing) <= 2, "the main hand's timer rescaled");
  assert.notEqual(vs.melee.main - at, left);
  assert.ok(castSpeedOf(khaonan) > speed, "Khaonan's casts slower");
  assert.equal(khaonan.maxPower, khaonan.sheet!.maxMana, "SetMaxPower (U l.12158–12185)");
  assert.equal(ks.passiveTicks, ticks, "the passives' ticks stay: a received buff carries none (checkReceivable)");
});

// S5a3 Task 13: the models' healing taken from the sheet.
import { heal } from "../src/engine/combat.ts";

test("a model unit's healing taken reads its sheet's MOD_HEALING_PCT: the largest positive (U l.9487–9499)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const teresa = world.units.find((u) => u.name === "Teresa")!, khaonan = world.units.find((u) => u.name === "Khaonan")!;
  assert.ok(teresa.sheet!.auras.includes(34123) && teresa.sheet!.auras.includes(63514), "Tree of Life and Improved Devotion Aura (1094)");
  teresa.hp = 1;
  heal(world, khaonan, teresa, 0, 1000);
  assert.equal(teresa.hp, 1 + Math.round(1000 * 1.06));
});

// S5a3 Task 14: the editor's results list what is not built [Fable, 2 Dec 2026].
import { simulate } from "../src/engine/recording.ts";

test("a run's summary names what its raid would bring that S5a does not build; the default raid's has no such field", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).slice(0, 9), { name: "Thrall", cls: "shaman", role: "melee" }];
  const shaman = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 2 }).summary;
  assert.ok(shaman.notBuilt!.length > 0 && shaman.notBuilt!.every((m) => m.unit === "Thrall" && m.why.startsWith("a totem")));
  const plain = simulate({ profile: "azerothcore", playbook: golden(), seed: 1, start: "pull", difficulty: "10n", seconds: 2 }).summary;
  assert.equal("notBuilt" in plain, false);
});

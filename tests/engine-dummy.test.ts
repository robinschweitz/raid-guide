// S1d Task 2: the Heroic Training Dummy, the rotation lab's target (src/engine/bosses/dummy/index.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bossOf } from "../src/engine/bosses/index.ts";
import { creatureName } from "../src/engine/names.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { isAttackable, unitDef } from "../src/engine/units.ts";
import { DEFAULT_RAID, raidProblem } from "../src/engine/raid.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { lookFor } from "../src/training/Looks.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
const LAB = bossOf("dummy").cap;

test("the dummy is creature 31146: level 83, its health from creature_classlevelstats, its name from creature_template_locale", () => {
  const module = bossOf("dummy");
  assert.equal(module.lab, true);
  assert.equal(module.units["boss"]!.entry, 31146);
  assert.equal(creatureName(module, 31146, "enGB"), "Heroic Training Dummy");
  assert.equal(creatureName(module, 31146, "deDE"), "Heroische Trainingsattrappe");
  const { world } = buildScenario({ playbook: book(), seed: 1, start: "pull", difficulty: "10n" });
  const dummy = world.units.find((u) => u.kind === "boss")!;
  assert.equal(dummy.level, 83);
  assert.equal(dummy.maxHp, Math.ceil(13945 * 1721.76));
  assert.equal(dummy.keepsHealth, true);
  assert.equal(isAttackable(world, dummy), true, "the raid's spells and bots may hit it");
  assert.equal(unitDef(world, dummy)!.entry, 31146);
});

test("it stands in Lord Marrowgar's room; the sheets there have Chill of the Throne, which touches only dodge", () => {
  const module = bossOf("dummy"), his = bossOf("marrowgar");
  assert.equal(module.room.map, 631);
  assert.equal(module.room.floor, his.room.floor);
  assert.deepEqual(module.room.lines, []);
  const { world } = buildScenario({ playbook: book(), seed: 1, start: "pull", difficulty: "10n" });
  const mage = world.units.find((u) => u.cls === "mage")!;
  assert.deepEqual(mage.sheet, sheetOf({ cls: "mage", role: "ranged", race: lookFor(mage.name, "mage").race, icc: true }));
  const tank = (icc: boolean) => sheetOf({ cls: "deathknight", role: "tank", race: 1, icc });
  assert.notEqual(tank(true).realDodge, tank(false).realDodge);
  for (const key of ["spellCrit", "spellHit", "spellHaste", "meleeCrit", "maxHealth", "maxMana"] as const) assert.equal(tank(true)[key], tank(false)[key], key);
});

test("a mage alone: it pulls (no tank needed), the dummy never attacks or casts, and stands with its full health after ten minutes", () => {
  const r = simulate({ playbook: book(), seed: 1, start: "pull", difficulty: "10n", seconds: LAB, toEnd: true, every: 5000 });
  const first = r.frames[0]!.units;
  const dummy = first.find((u) => u.kind === "boss")!, mage = first.find((u) => u.cls === "mage")!;
  assert.equal(first.filter((u) => u.kind === "player").length, 1);
  assert.ok(eventsOf(r.events, "combat").some((e) => e.on), "the fight began");
  assert.equal(r.summary.over, null);
  assert.ok(r.seconds >= 600, `${r.seconds} s`);
  const end = r.frames.at(-1)!.units.find((u) => u.id === dummy.id)!;
  assert.deepEqual([end.alive, end.hp], [true, end.maxHp]);
  for (const ev of r.events) {
    if ((ev.e === "damage" || ev.e === "miss") && ev.source === dummy.id) assert.fail(`it attacked: ${JSON.stringify(ev)}`);
    if ((ev.e === "cast" || ev.e === "spell") && ev.unit === dummy.id) assert.fail(`it cast: ${JSON.stringify(ev)}`);
  }
  const hits = eventsOf(r.events, "damage").filter((e) => e.source === mage.id && e.unit === dummy.id);
  assert.ok(hits.length > 300 && hits.every((e) => e.amount > 0), `${hits.length} hits, each logged in full`);
  assert.equal(eventsOf(r.events, "spell").filter((e) => e.spell === 0).length, 0, "a mage who pulls casts no taunt");
});

test("a whole raid: the dummy still stands with its full health after ten minutes", () => {
  const playbook = { ...book(), raid: DEFAULT_RAID.map((m) => ({ ...m })) };
  const r = simulate({ playbook, seed: 7, start: "pull", difficulty: "10n", seconds: LAB, toEnd: true, every: 5000 });
  const end = r.frames.at(-1)!.units.find((u) => u.kind === "boss")!;
  assert.deepEqual([end.alive, end.hp, r.summary.over, r.summary.deaths], [true, end.maxHp, null, []]);
  const dealt = eventsOf(r.events, "damage").filter((e) => e.unit === end.id).reduce((a, e) => a + e.amount, 0);
  assert.ok(dealt > 1_000_000, `${dealt} dealt`);
});

test("a lab needs no tank; another fight still does", () => {
  const mage = [{ name: "A", cls: "mage", role: "ranged" as const }];
  assert.equal(raidProblem(mage), "the raid has no tank");
  assert.equal(raidProblem(mage, { tank: false }), null);
  const marrowgar = { ...(JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook), raid: mage };
  assert.throws(() => buildScenario({ playbook: marrowgar, seed: 1, start: "pull", difficulty: "10n" }), /no tank/);
});

test("the stored dummy playbook names only the engine's triggers and has both languages", async () => {
  const { missingWords } = await import("../src/engine/playbook.ts");
  const b = book();
  assert.equal(b.boss, "dummy");
  assert.deepEqual(b.phases.filter((p) => !["normal", "countdown", "pull"].includes(p.when)).map((p) => p.id), []);
  assert.deepEqual(missingWords(b), []);
});

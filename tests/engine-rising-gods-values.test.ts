// What the check of 26 Dec 2026 corrected against AzerothCore's data, the client's and Rising Gods' logs: the bosses' swings, the Bone Spikes'
// health, the gunship's shooters, Valithria's zombies and skeletons, Halion's Dusk Shroud and Combustion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { stacksOf } from "../src/engine/combat.ts";
import { meleeModifier, RISING_GODS_MELEE } from "../src/engine/bosses/risingGodsMelee.ts";
import { HALION } from "../src/engine/bosses/halion/script.ts";
import { VALITHRIA } from "../src/engine/bosses/valithria/script.ts";
import { PUTRICIDE } from "../src/engine/bosses/putricide/script.ts";

type Mode = World["difficulty"];
type Profile = "rising-gods" | "azerothcore";
function started(boss: string, difficulty: Mode, seed = 1, profile: Profile = "rising-gods") {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
  return buildScenario({ profile, playbook, seed, start: "pull", difficulty, consumables: true });
}
type Fight = ReturnType<typeof started>;
const seconds = (f: Fight) => (f.world.combatStart === null ? -1 : (f.world.time - f.world.combatStart) / 1000);
function until(f: Fight, done: () => boolean, most: number): void {
  while (!done() && seconds(f) < most) run(f.world, 100, f.systems);
}
const whole = (e: { amount: number; resisted?: number; absorbed?: number }) => e.amount + (e.resisted ?? 0) + (e.absorbed ?? 0);

test("a boss swings with Rising Gods' modifier where the logs give one, else with the database's", () => {
  const at = (profile: Profile, difficulty: Mode) => meleeModifier({ profile, difficulty } as World, "putricide", PUTRICIDE.damageModifier);
  assert.equal(at("rising-gods", "10h"), RISING_GODS_MELEE.putricide!["10h"]);
  assert.equal(at("azerothcore", "10h"), PUTRICIDE.damageModifier["10h"]);
  assert.equal(at("rising-gods", "25h"), PUTRICIDE.damageModifier["25h"], "within the logs' spread: the database's");
  assert.equal(RISING_GODS_MELEE.halion!["10n"], undefined, "one tank is no evidence");
});

// creature_template 36619, 38233, 38459, 38460: HealthModifier 3.1, 5.1, 9, 9 of 12600.
for (const [mode, hp] of [["10n", 39060], ["25n", 64260], ["10h", 113400], ["25h", 113400]] as const) test(`a Bone Spike has ${hp} health in ${mode}`, () => {
  const f = started("marrowgar", mode), spike = () => f.world.units.find((u) => u.kind === "spike");
  until(f, () => spike() !== undefined, 60);
  assert.equal(spike()!.maxHp, hp);
});

test("the gunship's shooters come 13 s after the ships meet", () => {
  const f = started("gunship", "10n"), shooters = () => f.world.units.filter((u) => u.kind === "axe" || u.kind === "rocket").length;
  until(f, () => false, 12.8);
  assert.equal(shooters(), 0);
  until(f, () => false, 13.3);
  assert.ok(shooters() > 0);
});

test("Valithria: a zombie's Acid Burst ticks twice and a skeleton lays waste 2 to 7 s after it comes, on Rising Gods", () => {
  const f = started("valithria", "10n"), S = VALITHRIA.spells, born = new Map<number, number>();
  while (seconds(f) < 125) { run(f.world, 100, f.systems); for (const u of f.world.units) if (u.kind === "skeleton" && !born.has(u.id)) born.set(u.id, f.world.time); }
  const acid = eventsOf(f.world.events, "damage").filter((e) => e.spell === S.acidBurst);
  const ticks = new Map<string, number>();
  for (const e of acid.filter((x) => x.tick)) ticks.set(`${e.source}>${e.unit}`, (ticks.get(`${e.source}>${e.unit}`) ?? 0) + 1);
  assert.ok(acid.length > 0, "no zombie burst: another seed is needed");
  assert.ok([...ticks.values()].every((n) => n <= 2), JSON.stringify([...ticks]));
  const waste = eventsOf(f.world.events, "spell").filter((e) => e.spell === S.layWaste);
  assert.ok(waste.length > 0, "no skeleton laid waste: another seed is needed");
  const first = new Map<number, number>();
  for (const e of waste) if (!first.has(e.unit)) first.set(e.unit, (e.t - born.get(e.unit)!) / 1000);
  for (const [, s] of first) assert.ok(s >= 1.8, `laid waste after ${s} s`);
  assert.ok([...first.values()].some((s) => s <= 7.2), JSON.stringify([...first.values()]));
});

test("Halion heroic: Dusk Shroud is 4000 with ten, and Combustion's fire counts its stacks", () => {
  const f = started("halion", "10h"), S = HALION.spells, boss = f.world.units.find((u) => u.kind === "boss")!;
  let most = 0, fits = true;
  until(f, () => {
    if (seconds(f) > 5 && boss.hp > boss.maxHp * 0.76) boss.hp = Math.round(boss.maxHp * 0.76);
    for (const u of f.world.units) if (u.kind === "player") most = Math.max(most, stacksOf(u, S.combustionBurn));
    return eventsOf(f.world.events, "damage").some((e) => e.spell === S.dusk);
  }, 60);
  const dusk = eventsOf(f.world.events, "damage").filter((e) => e.spell === S.dusk);
  assert.ok(dusk.length > 0, "nobody went into the Twilight Realm");
  for (const e of dusk) if (Math.abs(whole(e) / 4000 - 1) > 0.35) fits = false;
  assert.ok(fits, JSON.stringify(dusk.slice(0, 5).map(whole)));
  const burnt = eventsOf(f.world.events, "damage").filter((e) => e.spell === S.combustionBurn);
  if (most > 1) assert.ok(burnt.some((e) => whole(e) > 2000 * 1.5), "a second stack burns more");
});

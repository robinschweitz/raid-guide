// The 25-player modes with 25 bots (owner, 21 Dec 2026): the default raid of 25 (raid.ts DEFAULT_RAID_25, Rising Gods' 25-player kills), the
// playbook's own raid25 and buffs25 (raid.ts sizedBook), and Marrowgar's Bone Slice on three targets in 25 (Spell.dbc 70814 MaxAffectedTargets).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { DEFAULT_RAID, DEFAULT_RAID_25, raidOf, raidProblem, sizedBook, sizeOf } from "../src/engine/raid.ts";
import { SLICE_TARGETS } from "../src/engine/bosses/marrowgar/script.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (boss: string) => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;

test("the 25-player default raid: the ten, then fifteen more; 2 tanks, 6 healers, 17 damage dealers, each a fightable spec", () => {
  assert.equal(DEFAULT_RAID_25.length, 25);
  assert.deepEqual(DEFAULT_RAID_25.slice(0, 10), [...DEFAULT_RAID]);
  const count = (role: string) => DEFAULT_RAID_25.filter((m) => m.role === role).length;
  assert.equal(count("tank"), 2);
  assert.equal(count("healer"), 6);
  assert.equal(25 - count("tank") - count("healer"), 17);
  assert.equal(raidProblem(DEFAULT_RAID_25, { tank: true }, 25), null);
  assert.match(raidProblem(DEFAULT_RAID_25, { tank: true }, 10) ?? "", /at most 10/, "a 10-player mode refuses 25");
});

test("the size by mode, and the playbook a 25-player run reads: raid25 and buffs25 in the places of raid and buffs", () => {
  assert.equal(sizeOf("10n"), 10); assert.equal(sizeOf("10h"), 10); assert.equal(sizeOf("25n"), 25); assert.equal(sizeOf("25h"), 25);
  const b = book("saurfang");
  assert.equal(sizedBook(b, 10), b);
  const own: Playbook = { ...b, raid: [...DEFAULT_RAID], buffs: { judgements: { Durgur: "light" } }, raid25: [...DEFAULT_RAID_25].reverse(), buffs25: { judgements: { Durgur: "wisdom" } } };
  const sized = sizedBook(own, 25);
  assert.deepEqual(sized.raid, own.raid25);
  assert.deepEqual(sized.buffs, own.buffs25);
  assert.equal(sized.raid25, undefined);
  // Without its own: the default 25 and no buffs of the 10 (their names are another raid's).
  const plain = sizedBook({ ...b, buffs: { judgements: { Durgur: "light" } } }, 25);
  assert.equal(plain.buffs, undefined);
  assert.deepEqual(raidOf(plain, { tank: true }, 25), DEFAULT_RAID_25);
});

test("a 25-player run holds the 25 in five subgroups of five", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook: book("saurfang"), seed: 1, start: "pull", difficulty: "25n" });
  const players = inWorld(world).filter((u) => u.kind === "player");
  assert.equal(players.length, 25);
  assert.deepEqual([1, 2, 3, 4, 5].map((g) => players.filter((p) => p.group === g).length), [5, 5, 5, 5, 5]);
  const ten = buildScenario({ profile: "rising-gods", playbook: book("saurfang"), seed: 1, start: "pull", difficulty: "10n" }).world;
  assert.equal(inWorld(ten).filter((u) => u.kind === "player").length, 10);
});

test("Bone Slice's targets: 2 in the 10-player modes (69055), 3 in the 25-player ones (70814)", () => {
  assert.deepEqual(SLICE_TARGETS, { "10n": 2, "25n": 3, "10h": 2, "25h": 3 });
  // The most units one slice reaches (its damage and miss events at one moment), over 40 s of each size.
  // Two raid members kept on the victim's spot (the playbook's melee stand farther than 5 yd, so a third share needs them there).
  const most = (difficulty: "10n" | "25n"): number => {
    const { world, systems } = buildScenario({ profile: "rising-gods", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty });
    const boss = world.units.find((u) => u.kind === "boss")!;
    const extra = world.units.filter((u) => u.kind === "player" && u.role !== "tank" && u.role !== "healer").slice(0, 2);
    for (let t = 0; t < 50000; t += 100) {
      run(world, 100, systems);
      const victim = boss.target === null ? undefined : world.units[boss.target];
      if (victim) for (const u of extra) if (u.alive) u.pos = { ...victim.pos };
    }
    const per = new Map<number, Set<number>>();
    for (const e of world.events) if ((e.e === "damage" || e.e === "miss") && e.spell === 69055) (per.get(e.t) ?? per.set(e.t, new Set()).get(e.t)!).add(e.unit);
    assert.ok(per.size > 0, "Bone Slices within 40 s of the pull");
    return Math.max(...[...per.values()].map((s) => s.size));
  };
  assert.equal(most("10n"), 2, "two of the four share it");
  assert.equal(most("25n"), 3, "three of the four on the victim's spot share it");
});

test("a cultist's swing at a Healing Stream Totem: a creature's table without dodge or block (U l.3553, l.3624), and the totem dies", async () => {
  const { creatureTable, creatureOf } = await import("../src/engine/spells/melee.ts");
  const { strike } = await import("../src/engine/combat.ts");
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "25n" });
  let totem, fanatic;
  for (let i = 0; i < 1200 && !(totem && fanatic); i++) {
    run(world, 100, systems);
    totem = inWorld(world).find((u) => u.kind === "totem" && u.alive && u.name.startsWith("Healing Stream"));
    fanatic = inWorld(world).find((u) => u.kind === "fanatic" && u.alive);
  }
  assert.ok(totem && fanatic, "a Healing Stream Totem and a Cult Fanatic within 120 s");
  const table = creatureTable(world, fanatic, totem, 0);
  assert.equal(table.dodge, 0);
  assert.equal(table.block, 0);
  assert.equal(table.parry, 0, "CREATURE_TYPE_TOTEM is not humanoid (U l.3580–3588)");
  assert.equal(table.glancing, null);
  const c = creatureOf(world, totem);
  assert.equal(c.type, 11);
  assert.ok(c.armor >= 8 && c.armor <= 9729, "the armour of a level the template rolls (1–80)");
  const from = world.events.length;
  let outcome = "miss";
  for (let i = 0; i < 20 && totem.alive; i++) outcome = strike(world, fanatic, totem, 4000);
  assert.ok(!totem.alive, `the 5-health totem dies to a landed swing (last ${outcome})`);
  assert.ok(world.events.slice(from).some((e) => e.e === "damage" && e.unit === totem.id && e.source === fanatic.id));
});

test("a fanatic's Necrotic Strike at a totem goes through the creature's melee spell (Spell's weapon damage), not its swing", async () => {
  const { strike } = await import("../src/engine/combat.ts");
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "25n" });
  let totem, fanatic;
  for (let i = 0; i < 1200 && !(totem && fanatic); i++) {
    run(world, 100, systems);
    totem = inWorld(world).find((u) => u.kind === "totem" && u.alive && u.name.startsWith("Healing Stream"));
    fanatic = inWorld(world).find((u) => u.kind === "fanatic" && u.alive);
  }
  assert.ok(totem && fanatic, "a Healing Stream Totem and a Cult Fanatic within 120 s");
  const from = world.events.length;
  for (let i = 0; i < 20 && totem.alive; i++) strike(world, fanatic, totem, 4000, 70659);
  assert.ok(!totem.alive, "the totem dies to a landed Necrotic Strike");
  assert.ok(world.events.slice(from).some((e) => e.e === "damage" && e.unit === totem.id && e.spell === 70659), "the damage is the spell's");
});

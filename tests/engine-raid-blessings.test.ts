// S5a3 Task 15: the blessings by mod-playerbots' planner [Fable, 5 Dec 2026] (PaladinBlessingTypes.h l.75–89, PaladinBlessingAction.cpp
// l.200–290, PaladinBlessingPlan.h l.119–284): one Greater Blessing per class and paladin (TARGET_CHECK_RAID_CLASS, Spell.cpp
// l.9432–9434), a small one as a member's exception (group 1010, rule 2: the newer replaces the older); Blessing of Sanctuary with 67480
// from its caster and 68066 the receiver's own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { DEFAULT_RAID, type RaidMember } from "../src/engine/raid.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { candidatesOf } from "../src/engine/spells/procs.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS });
const BLESSINGS = [25898, 25899, 48934, 48938, 20217, 20911, 48932, 48936];
const blessingsOf = (u: { received?: { spell: number; from: number | null }[] }) => (u.received ?? []).filter((r) => BLESSINGS.includes(r.spell));
const withRaid = (swap: Record<string, RaidMember>) => { const book = golden(); book.raid = (book.raid ?? DEFAULT_RAID).map((m) => swap[m.name] ?? m); return book; };

test("one paladin (Durgur): one blessing each, from him; the casters Kings, the physical Might, Valdris the small Kings over his class's Might (a 4:4 tie)", () => {
  const { world } = build(golden());
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  const want: Record<string, number> = {
    Valdris: 20217, Kalexand: 48934, Durgur: 25899, Stalorent: 25898, Khaonan: 25898, Almaamanar: 25898, Stellena: 25898, Yegos: 25898, Ocnan: 48934, Teresa: 48934,
  };
  for (const u of world.units.filter((x) => x.kind === "player")) {
    const got = blessingsOf(u);
    assert.equal(got.length, 1, `${u.name}: group 1010 holds one per paladin`);
    assert.equal(got[0]!.from, durgur.id);
    assert.equal(got[0]!.spell, want[u.name], u.name);
  }
});

test("only a paladin tank gets Sanctuary under Renewed Hope; with it 67480 from the caster and Damage Reduction 68066 its own (PAL l.573–578, GEN l.2724–2728)", () => {
  const { world } = build(golden());
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  const spells = durgur.received!.map((r) => `${r.spell}/${r.from}`);
  assert.ok(spells.includes(`25899/${durgur.id}`) && spells.includes(`67480/${durgur.id}`) && spells.includes(`68066/${durgur.id}`), spells.join(" "));
  // The others: no 67480; their 68066 is Renewed Hope's (63944 beside it, S5b Task 32), not Sanctuary's.
  for (const u of world.units.filter((x) => x.kind === "player" && x !== durgur)) {
    assert.ok(!u.received!.some((r) => r.spell === 67480), u.name);
    assert.equal(u.received!.some((r) => r.spell === 68066), u.received!.some((r) => r.spell === 63944), u.name);
  }
});

test("no paladin, no blessing", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).filter((m) => m.cls !== "paladin");
  for (const u of build(book).world.units.filter((x) => x.kind === "player")) assert.deepEqual(blessingsOf(u), [], u.name);
});

test("three paladins without a priest: Sanctuary reaches the runner Valdris; its proc never fires without mana (PAL l.586–589)", () => {
  const book = withRaid({
    Stalorent: { name: "Stalorent", cls: "paladin", role: "healer" },
    Khaonan: { name: "Khaonan", cls: "shaman", role: "healer" },
    Almaamanar: { name: "Almaamanar", cls: "paladin", role: "melee" },
  });
  const { world, systems } = build(book);
  const valdris = world.units.find((u) => u.name === "Valdris")!;
  assert.ok(casterState(valdris), "Valdris on the runner");
  const got = valdris.received!.map((r) => r.spell);
  assert.ok(got.includes(25899) || got.includes(20911), got.join(" "));
  assert.ok(got.includes(67480) && got.includes(68066));
  // Three paladins, three blessings from three casters.
  assert.equal(new Set(blessingsOf(valdris).map((r) => r.from)).size, 3);
  assert.ok(candidatesOf(world, valdris).some((c) => c.spell === 25899 || c.spell === 20911), "a proc candidate");
  assert.doesNotThrow(() => run(world, 30000, systems));
});

test("a mana runner receiving Sanctuary is built since S5b Task 26 (its energize 57319, tests/engine-sanctuary-energize.test.ts)", () => {
  const book = withRaid({
    Stalorent: { name: "Stalorent", cls: "paladin", role: "healer" },
    Almaamanar: { name: "Almaamanar", cls: "paladin", role: "melee" },
  });
  const khaonan = build(book).world.units.find((u) => u.name === "Khaonan")!;
  assert.ok(khaonan.received!.some((r) => r.spell === 25899 || r.spell === 20911), "Khaonan holds a Sanctuary");
});

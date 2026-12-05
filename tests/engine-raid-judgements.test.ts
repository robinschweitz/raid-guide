// S5b Task 23: the judgements [Fable]: one per paladin on the boss and the adds (SPELL_SPECIFIC_JUDGEMENT, SI l.2198–2199, l.1454–1461),
// Wisdom by default; Wisdom's proc gives a mana runner 20268 (PAL l.1365–1398, PPM 15); a model keeps no power (decision 5, 25 Nov 2026).
// 20186's procFlags (Spell.dbc, read 5 Dec 2026) are 0x222A8: TAKEN_MELEE_AUTO_ATTACK, TAKEN_SPELL_MELEE_DMG_CLASS, TAKEN_RANGED_AUTO_ATTACK,
// TAKEN_SPELL_RANGED_DMG_CLASS, TAKEN_SPELL_NONE_DMG_CLASS_NEG and TAKEN_SPELL_MAGIC_DMG_CLASS_NEG: Almaamanar's Fireball (magic, negative)
// procs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook, s5b: ("judgements" | "extras")[] = ["judgements"]) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1, s5b });

test("without the option nothing changes: no judgement debuff on the boss", () => {
  const { world } = build(golden(), []);
  assert.ok(!world.units.find((u) => u.kind === "boss")!.auras.some((a) => a.spell === 20186 || a.spell === 20185));
});

test("default: Durgur's Judgement of Wisdom on the boss from the build, beside Judgements of the Just", () => {
  const { world } = build(golden());
  const boss = world.units.find((u) => u.kind === "boss")!, durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.ok(boss.auras.some((a) => a.spell === 20186 && a.source === durgur.id && a.until === Infinity));
  assert.ok(boss.auras.some((a) => a.spell === 68055 && a.source === durgur.id), "68055 is not a judgement by SpellSpecific: both stay");
});

test("the playbook's Light: 20185 instead; a second paladin gives its own judgement beside it (one per caster)", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).filter((m) => m.name !== "Teresa"), { name: "Teresa", cls: "paladin", role: "melee" }];
  book.buffs = { judgements: { Durgur: "light" } };
  const { world } = build(book);
  const boss = world.units.find((u) => u.kind === "boss")!;
  const of = (name: string) => boss.auras.filter((a) => a.source === world.units.find((u) => u.name === name)!.id && (a.spell === 20185 || a.spell === 20186)).map((a) => a.spell);
  assert.deepEqual(of("Durgur"), [20185]);
  assert.deepEqual(of("Teresa"), [20186]);
});

test("Wisdom's proc: Almaamanar's hits on the boss bring 20268 energizes; Valdris's never (runic power, PAL l.1375–1378)", () => {
  const { world, systems } = build(golden());
  run(world, 60000, systems);
  const almaamanar = world.units.find((u) => u.name === "Almaamanar")!, valdris = world.units.find((u) => u.name === "Valdris")!;
  const energize = (u: number) => world.events.filter((e) => e.e === "power" && e.unit === u && e.spell === 20268);
  assert.ok(energize(almaamanar.id).length > 0, "Fireball's hits proc it (TAKEN_SPELL_MAGIC_DMG_CLASS_NEG)");
  // CalculatePct(GetCreateMana, 20268's 2) (PAL l.1389).
  assert.ok(energize(almaamanar.id).every((e) => e.e === "power" && e.amount === Math.trunc((almaamanar.sheet!.baseMana * 2) / 100)));
  assert.equal(energize(valdris.id).length, 0);
});

test("Judgement of Light heals a runner attacker by its proc and a model one at the [I] rate (modelProcs.ts); under Wisdom never", () => {
  const book = golden();
  book.buffs = { judgements: { Durgur: "light" } };
  const { world, systems } = build(book);
  run(world, 120000, systems);
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  const models = new Set(["Teresa", "Ocnan", "Kalexand", "Stellena", "Yegos", "Durgur"].map((n) => world.units.find((u) => u.name === n)!.id));
  const heals = world.events.filter((e) => e.e === "heal" && e.spell === 20267 && models.has(e.unit) && e.source === durgur.id);
  assert.ok(heals.length > 0, "the models hit the boss and some are hurt");
  // [I] 15 PPM over two minutes of hitting is at most 30 heals each (and only when hurt): not one per step (procModelVictim's roll).
  for (const id of models) assert.ok(heals.filter((e) => e.e === "heal" && e.unit === id).length <= 30, world.units[id]!.name);
  const valdris = world.units.find((u) => u.name === "Valdris")!;
  assert.ok(world.events.some((e) => e.e === "heal" && e.spell === 20267 && e.unit === valdris.id), "a runner's swings proc it for real (PAL l.1347–1357)");
  const plain = build(golden());
  run(plain.world, 120000, plain.systems);
  assert.ok(!plain.world.events.some((e) => e.e === "heal" && e.spell === 20267));
});

test("refused: a judgement of someone who is not a paladin, or one that is not a judgement", async () => {
  const { raidBuffsProblem } = await import("../src/engine/raidChoices.ts");
  assert.match(raidBuffsProblem({ ...golden(), buffs: { judgements: { Valdris: "wisdom" } } }, DEFAULT_RAID)!, /Valdris.*not a paladin/);
  assert.match(raidBuffsProblem({ ...golden(), buffs: { judgements: { Durgur: "justice" as never } } }, DEFAULT_RAID)!, /not a judgement/);
});

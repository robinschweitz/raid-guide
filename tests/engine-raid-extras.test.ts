// S5b Tasks 27–29: Focus Magic, Renewed Hope, Inspiration, Fel Intelligence in the default raid (on since Task 32's declared golden step).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { focusMagicTargetOf } from "../src/engine/raidChoices.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import type { System } from "../src/engine/world.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
// A model priest (modelProcs.ts priestRates' 15 s timer): Stalorent without her rotation (in ROTATIONS since S7c1 Task 13, she renews it
// by her PW:S procs instead, tests/engine-pri-provisions-fight.test.ts).
const { "priest:healer": _disc, ...noPriestRotation } = ROTATIONS;
const buildModelPriest = (book: Playbook) => buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1, rotations: noPriestRotation });
const unit = (world: World, name: string) => world.units.find((u) => u.name === name)!;
/** Runs until the boss is engaged, then `ms` more. */
const afterPull = (world: World, systems: readonly System[], ms: number) => {
  while (world.combatStart === null && world.time < 60000) run(world, 50, systems);
  assert.notEqual(world.combatStart, null, "the pull");
  run(world, world.combatStart! + ms - world.time, systems);
};

test("Focus Magic's default target is mod-playerbots' (MageActions.cpp l.113–150): Stellena, the first caster damage dealer", () => {
  assert.equal(focusMagicTargetOf(DEFAULT_RAID, "Almaamanar"), "Stellena");
  const two = [...DEFAULT_RAID.filter((m) => m.name !== "Teresa"), { name: "Teresa", cls: "mage", role: "ranged" as const }];
  assert.equal(focusMagicTargetOf(two, "Almaamanar"), "Teresa", "another mage first");
  const noCaster = DEFAULT_RAID.filter((m) => !["Stellena", "Yegos"].includes(m.name));
  assert.equal(focusMagicTargetOf(noCaster, "Almaamanar"), "Stalorent", "else the first healer");
});

test("Stellena holds 54646 from Almaamanar (+3 % spell crit in her sheet); nobody else does", () => {
  // Her sheet without it: the playbook puts Almaamanar's Focus Magic on Yegos.
  const elsewhere = golden();
  elsewhere.buffs = { focusMagic: { Almaamanar: "Yegos" } };
  const plain = build(elsewhere).world;
  assert.ok(!unit(plain, "Stellena").received!.some((r) => r.spell === 54646));
  const { world } = build(golden());
  const al = unit(world, "Almaamanar");
  for (const u of world.units.filter((x) => x.kind === "player")) assert.equal(u.received!.some((r) => r.spell === 54646 && r.from === al.id), u.name === "Stellena", u.name);
  assert.ok(Math.abs(unit(world, "Stellena").sheet!.spellCrit - unit(plain, "Stellena").sheet!.spellCrit - 3) < 1e-9);
});

test("a model target's rate [I]: Almaamanar holds 54648 at times in a minute of the fight", () => {
  const { world, systems } = build(golden());
  afterPull(world, systems, 60000);
  const al = unit(world, "Almaamanar"), st = unit(world, "Stellena");
  const procs = world.events.filter((e) => e.e === "aura" && e.spell === 54648 && e.unit === al.id && e.on && e.source === st.id);
  assert.ok(procs.length > 0);
  // [I] One cast per 2.5 s at her spell crit: at most 24 casts a minute.
  assert.ok(procs.length <= 24, `${procs.length}`);
});

test("the playbook's target: a runner (Valdris) procs it for real by his magic crits (MAG l.597–616, Task 25's caster)", () => {
  // 54646's proc is a magic spell's critical damage (spell_proc SpellTypeMask DAMAGE, hit mask CRITICAL; DBC procFlags 0x15400): a heal
  // (Khaonan's) never procs it, so the runner is Valdris (Icy Touch, Death Coil).
  const book = golden();
  book.buffs = { focusMagic: { Almaamanar: "Valdris" } };
  // His magic crits are rare (Icy Touch and Death Coil), their time a matter of the draws: seed 1's first was at 182.6 s after the pull
  // since S6c1 Task 9 (Durgur's real play), at 222 s since Marrowgar's weapon roll (12 Dec 2026), when he dies. So up to three seeds.
  let procced = false;
  for (let seed = 1; seed <= 3 && !procced; seed++) {
    const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed });
    const al = unit(world, "Almaamanar"), valdris = unit(world, "Valdris");
    assert.ok(valdris.received!.some((r) => r.spell === 54646 && r.from === al.id));
    afterPull(world, systems, 220000);
    procced = world.events.some((e) => e.e === "aura" && e.spell === 54648 && e.unit === al.id && e.source === valdris.id);
  }
  assert.ok(procced, "Valdris's critical spells");
});

test("refused: Focus Magic of a non-mage, on the mage itself, on someone not in the raid", async () => {
  const { raidBuffsProblem } = await import("../src/engine/raidChoices.ts");
  const p = (f: Record<string, string>) => raidBuffsProblem({ ...golden(), buffs: { focusMagic: f } }, DEFAULT_RAID);
  assert.match(p({ Valdris: "Khaonan" })!, /Valdris.*not a mage/);
  assert.match(p({ Almaamanar: "Almaamanar" })!, /itself/);
  assert.match(p({ Almaamanar: "Nobody" })!, /Nobody.*not in the raid/);
});

test("Renewed Hope from Stalorent: every member within 100 yd holds 63944 and Damage Reduction 68066 from the pull (GEN l.2722–2726)", () => {
  const { world } = build(golden());
  const st = unit(world, "Stalorent");
  for (const u of world.units.filter((x) => x.kind === "player")) {
    assert.ok(u.received!.some((r) => r.spell === 63944 && r.from === st.id), u.name);
    assert.equal(u.received!.filter((r) => r.spell === 68066).length, 1, `${u.name}: one Damage Reduction (Durgur's Sanctuary brings the same)`);
  }
});

test("Renewed Hope renews every 15 s while Stalorent, a model priest, lives [Fable, 5 Dec 2026: no roll]", () => {
  const { world, systems } = buildModelPriest(golden());
  const st = unit(world, "Stalorent"), valdris = unit(world, "Valdris");
  run(world, 46000, systems);
  const entry = world.run!.buffs!.cast[valdris.id]!.find((r) => r.spell === 63944 && r.from === st.id)!;
  assert.ok(entry.at >= 45000 - 50 && entry.at <= 45000 + 50, `renewed at ${entry.at}`);
  assert.equal(entry.until, entry.at + 60000);
  assert.ok(valdris.received!.some((r) => r.spell === 63944));
});

test("Renewed Hope ends 60 s after Stalorent's death (no more shields); its 68066 with it unless Sanctuary holds (GEN l.2728–2738)", async () => {
  const { kill } = await import("../src/engine/combat.ts");
  const { world, systems } = build(golden());
  afterPull(world, systems, 2000);
  kill(world, unit(world, "Stalorent"));
  const died = world.time;
  run(world, 59000, systems);
  assert.ok(unit(world, "Valdris").received!.some((r) => r.spell === 63944) || !unit(world, "Valdris").alive, "59 s after: still there");
  run(world, died + 61000 - world.time, systems);
  const valdris = unit(world, "Valdris");
  assert.ok(!valdris.received!.some((r) => r.spell === 63944 || r.spell === 68066));
  assert.ok(unit(world, "Durgur").received!.some((r) => r.spell === 68066) || !unit(world, "Durgur").alive, "Sanctuary's");
});

test("Inspiration [I]: members Stalorent heals hold 15359 from him at times in two minutes", () => {
  const { world, systems } = build(golden());
  afterPull(world, systems, 120000);
  const st = unit(world, "Stalorent");
  assert.ok(world.events.some((e) => e.e === "received" && e.spell === 15359 && e.on && e.from === st.id));
});

test("Fel Intelligence from Stellena's felhunter [I at her place]: the raid within 100 yd holds 57567 (APPLY_AREA_AURA_RAID); it goes at her death (Player.cpp l.1103)", async () => {
  const { kill } = await import("../src/engine/combat.ts");
  const { dist3 } = await import("../src/engine/geometry.ts");
  const { world, systems } = build(golden());
  const st = unit(world, "Stellena");
  for (const u of world.units.filter((x) => x.kind === "player"))
    assert.equal(u.received!.some((r) => r.spell === 57567 && r.from === st.id), dist3(u.pos, u.z, st.pos, st.z) <= 100, u.name);
  kill(world, st);
  run(world, 600, systems);
  assert.ok(!world.units.some((u) => u.received?.some((r) => r.spell === 57567)));
});

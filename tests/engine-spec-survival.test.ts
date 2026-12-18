// The Survival Hunter (17 Dec 2026, specs.ts SPECS "hunter:hunter:survival", mod-playerbots' premade "surv pve"): its sheet, its kit on
// the bar, its bot on the training dummy, and the mechanics built for it, each against AzerothCore's rule.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, enablePet, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { summonPet } from "../src/engine/pet.ts";
import { petAI, petDecider } from "../src/engine/petAI.ts";
import { movement } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { KITS, SPECS } from "../src/engine/character/specs.ts";
import { specTalentsOf } from "../src/engine/spells/data.ts";
import { barOf } from "../src/training/actionBar.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { scalingAmounts, wildHuntOf, petKindOf } from "../src/engine/character/petSheet.ts";
import { castSequence } from "./dk-helpers.ts";
import { NIGHT_ELF } from "./hunter-helpers.ts";

const KEY = "hunter:hunter:survival";
const EXPLOSIVE = 60053, EXPLOSIVE_TICK = 53352, BLACK_ARROW = 63672, STEADY = 49052, LNL = 56453, LNL_MARKER = 67544;
const SNIPER_TRAINING_R3 = 64420, REPLENISHMENT = 57669, THRILL = 34720, WYVERN = 49012, WYVERN_DOT = 49010;

const survivalSheet = (opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet =>
  sheetOf({ cls: "hunter", role: "hunter", spec: "survival", race: NIGHT_ELF, icc: opts.icc ?? false, enhancements: opts.enhancements ?? true });

/** A Survival Hunter at the origin, a Heroic Training Dummy 25 yd away, the wolf beside him (hunter-helpers.ts hunterLab's, with the spec). */
function lab(decide: Decider = () => null, opts: { seed?: number; pet?: boolean } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = survivalSheet();
  const hunter = addUnit(world, { kind: "player", name: "Probe", cls: "hunter", role: "hunter", spec: "survival", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 25, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  enableCaster(hunter, 0, world);
  hunter.target = dummy.id;
  const pet = opts.pet ? summonPet(world, hunter, "wolf", 0) : null;
  if (pet) enablePet(world, pet, 0);
  const both: Decider = (w, u, at) => (u.kind === "pet" ? petDecider(w, u, at) : decide(w, u, at));
  return { world, hunter, dummy, pet, systems: pet ? [spellRunner(both), petAI, expireAuras, movement] : [spellRunner(decide), expireAuras] };
}

test("the Survival Hunter's spec: premade 2 (surv pve) with its talents, the wolf, its rotation", () => {
  assert.equal(SPECS[KEY]!.premade, 2);
  assert.equal(SPECS[KEY]!.pet, "wolf");
  for (const t of [53301, 3674, 56344, 53291, 34502, 53304, 63458, 56341, 34499]) assert.ok(specTalentsOf(KEY).includes(t), `talent ${t}`);
  for (const t of [34490, 23989, 53209]) assert.ok(!specTalentsOf(KEY).includes(t), `not the talent ${t}`);
  assert.equal(ROTATIONS[KEY]!.spec, KEY);
});

test("the sheet's ranged hit: the gear's hit rating at level 80 (32.79 a percent), below the guide's 8 % (docs/GAPS.md)", () => {
  const sheet = survivalSheet();
  assert.ok(sheet.rangedHit > 4 && sheet.rangedHit < 8, `ranged hit ${sheet.rangedHit}`);
  assert.equal(sheet.rangedHit, sheet.meleeHit);
});

test("every kit spell is on the bar and the kit is buildable (runner.ts checkKit at enableCaster)", () => {
  const bar = barOf(KEY);
  for (const id of KITS[KEY]!) assert.ok(bar.spells.includes(id), `${id} on the bar`);
  assert.doesNotThrow(() => lab(() => null, { pet: true }));
});

test("Explosive Shot: three ticks of 53352 (attrEx5 extra initial period, HandlePeriodicDummyAuraTick SAE l.5979–5986), no miss roll of its own", () => {
  const l = lab(castSequence([EXPLOSIVE]));
  run(l.world, 3500, l.systems);
  const ticks = eventsOf(l.world.events, "damage").filter((e) => e.spell === EXPLOSIVE_TICK && e.source === l.hunter.id);
  assert.equal(ticks.length, 3);
  for (const t of ticks) assert.ok(t.amount > 0);
  // SpellInfoCorrections (SIC l.43–58): 53352 always hits, so the tick has no miss event.
  assert.equal(l.world.events.filter((e) => e.e === "miss" && e.spell === EXPLOSIVE_TICK).length, 0);
});

test("Lock and Load (spell_hun_lock_and_load HUN l.1215–1282): Black Arrow's ticks proc it, two charges, the 22 s marker; Explosive Shot free and off cooldown", () => {
  let procs: number[] = [];
  for (let seed = 1; seed <= 6 && procs.length === 0; seed++) {
    const l = lab((w, u, at) => (canCast(w, u, { spell: BLACK_ARROW, target: l.dummy.id }, at) === null ? { spell: BLACK_ARROW, target: l.dummy.id } : null), { seed });
    run(l.world, 180_000, l.systems);
    procs = l.world.events.filter((e) => e.e === "aura" && e.spell === LNL && e.on && e.unit === l.hunter.id).map((e) => e.t);
    const markers = l.world.events.filter((e) => e.e === "aura" && e.spell === LNL_MARKER && e.on && e.unit === l.hunter.id).map((e) => e.t);
    assert.deepEqual(markers, procs, "the marker with each proc");
    for (let i = 1; i < procs.length; i++) assert.ok(procs[i]! - procs[i - 1]! >= 22000, "none while the marker holds");
  }
  assert.ok(procs.length > 0, "Black Arrow's ticks procced Lock and Load");
  // Its buff: two charges, cooldown and cost −100 % on Explosive Shot (SPELLMOD_COOLDOWN, SPELLMOD_COST).
  const l = lab(castSequence([EXPLOSIVE, EXPLOSIVE]));
  applyAura(l.world, l.hunter, l.hunter, spellInfo(LNL), 0, unitRng(l.world, l.hunter));
  const mana = l.hunter.power;
  run(l.world, 100, l.systems);
  assert.equal(l.world.events.filter((e) => e.e === "spell" && e.spell === EXPLOSIVE && e.unit === l.hunter.id).length, 1);
  assert.equal(l.hunter.power, mana, "no mana spent (before the shot lands and its procs refund any)");
  run(l.world, 2500, l.systems);
  assert.equal(l.world.events.filter((e) => e.e === "spell" && e.spell === EXPLOSIVE && e.unit === l.hunter.id).length, 2, "two Explosive Shots, one global cooldown apart");
  // The charges drop at the hits (56453's ProcFlags, Aura::DropCharge): gone after the second.
  assert.ok(!l.hunter.auras.some((a) => a.spell === LNL), "both charges spent");
});

test("Sniper Training (spell_hun_sniper_training HUN l.747–791): standing still 6 s gives 64420", () => {
  const l = lab();
  run(l.world, 7500, l.systems);
  assert.ok(l.hunter.auras.some((a) => a.spell === SNIPER_TRAINING_R3), "Sniper Training's buff");
});

test("Hunting Party (HUN l.1428–1447) and Thrill of the Hunt (HUN l.1365–1425): a crit gives Replenishment and 40 % of the cost back", () => {
  const l = lab((w, u, at) => (canCast(w, u, { spell: STEADY, target: l.dummy.id }, at) === null ? { spell: STEADY, target: l.dummy.id } : null));
  run(l.world, 30_000, l.systems);
  const crits = eventsOf(l.world.events, "damage").filter((e) => e.spell === STEADY && e.crit).length;
  assert.ok(crits > 0, "Steady Shot crits");
  assert.ok(l.world.events.some((e) => e.e === "aura" && e.spell === REPLENISHMENT && e.on && e.unit === l.hunter.id), "Replenishment");
  const thrill = eventsOf(l.world.events, "power").filter((e) => e.spell === THRILL);
  assert.ok(thrill.length > 0 && thrill.length <= crits, `Thrill of the Hunt: ${thrill.length} of ${crits} crits`);
  // 40 % of Steady Shot's cost (its ManaCostPercentage of the base mana): every refund equal.
  const steady = spellInfo(STEADY).cast;
  const cost = steady.manaCost + Math.trunc(Math.fround(Math.fround(l.hunter.sheet!.baseMana * steady.manaCostPct) / 100));
  for (const e of thrill) assert.equal(e.amount, Math.trunc((cost * 4) / 10));
});

test("Hunter vs. Wild (HUN l.217–221): the wolf's attack power share adds the talent's percent of the hunter's stamina", () => {
  const l = lab(() => null, { pet: true });
  const pet = l.pet!;
  const wildHunt = wildHuntOf(petKindOf(pet));
  const [, ap] = scalingAmounts(pet, l.hunter, 34902, wildHunt);
  const rap = l.hunter.sheet!.rangedAttackPower;
  const stamina = l.hunter.sheet!.stats[2]!;
  const hvw = recordOf(56341)!.effects[0]!;
  assert.equal(hvw.points, 30, "rank 3: 30 % of stamina");
  // 22 % raised by the wolf's Wild Hunt (AddPct on an int32, HUN l.215–218), of the ranged attack power plus 30 % of the stamina.
  const modifier = 22 + Math.trunc((22 * wildHunt[1]) / 100);
  assert.ok(ap! > Math.trunc((rap * modifier) / 100), `the AP share ${ap} above ${modifier} % of ${rap}`);
  assert.ok(Math.abs(ap! - Math.trunc(((rap + (stamina * hvw.points) / 100) * modifier) / 100)) <= 1, `the AP share ${ap}`);
});

test("Wyvern Sting (spell_hun_wyvern_sting HUN l.139–153): its DoT 49010 when the sleep is removed", () => {
  const l = lab(castSequence([WYVERN]));
  run(l.world, 1000, l.systems);
  const sting = l.dummy.auras.find((a) => a.spell === WYVERN && a.source === l.hunter.id);
  assert.ok(sting, "the dummy sleeps");
  run(l.world, 31_000, l.systems);
  assert.ok(l.dummy.auras.some((a) => a.spell === WYVERN_DOT && a.source === l.hunter.id), "the DoT after the sleep");
});

test("the bot's rotation on the dummy: real damage from its shots, no error", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "hunter", role: "hunter", spec: "survival" }, { name: "Valdris", cls: "deathknight", role: "tank" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook });
  run(world, 60_000, systems);
  const me = world.units.find((u) => u.name === "Probe")!;
  assert.equal(me.spec, "survival");
  const by = new Map<number, number>();
  for (const e of eventsOf(world.events, "damage")) if (e.source === me.id) by.set(e.spell, (by.get(e.spell) ?? 0) + e.amount);
  for (const s of [75, EXPLOSIVE_TICK, 49001, BLACK_ARROW, STEADY]) assert.ok((by.get(s) ?? 0) > 0, `damage of ${s}`);
  assert.ok(casterState(me)!.log.some((c) => c.spell === EXPLOSIVE));
});

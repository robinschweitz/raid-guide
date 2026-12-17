// 17 Dec 2026, Fable's three rotation decisions: the rotation language's castSince (Warcraft Tavern's Marksmanship Misdirection, at the pull
// and after Readiness), targetIsBoss (Hunter's Mark on the boss only) and the entry target "boss" (the Discipline Priest's Shadowfiend at
// 45 % mana, Wowhead's Discipline guide). The tests run with the frozen golden rotations (--conditions=reference-rotations), so each fight
// here passes the live file of its spec.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, evaluate, loadRotation, RotationError, type Check, type ResolvedRotation } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { condText, valueText } from "../src/tactics/rotationWords.ts";
import { checkOf, condOf, formOf } from "../src/tactics/rotationEdit.ts";
import { ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import type { Unit, World } from "../src/engine/types.ts";

const MISDIRECTION = 34477, READINESS = 23989, HUNTERS_MARK = 53338, STEADY = 49052, SHADOWFIEND = 34433, FLASH_HEAL = 48071;
const tables = {
  kits: { "hunter:hunter": [MISDIRECTION, READINESS, HUNTERS_MARK, STEADY] },
  names: { "hunter:hunter": { misdirection: MISDIRECTION, readiness: READINESS, huntersMark: HUNTERS_MARK, steadyShot: STEADY, notKit: 1 } },
};
const source = { site: "s", title: "t", url: "u", read: "2026-12-17" };
const hunter = (entries: unknown[]) => ({ spec: "hunter:hunter", source, entries });
const view = (v: Partial<CasterView>) => v as unknown as CasterView;
const live = (file: string): ResolvedRotation => loadRotation(JSON.parse(readFileSync(`server/rotations/${file}.json`, "utf8")));

test("loadRotation: castSince names a kit spell (its own too) and reads the entry's own spell; targetIsBoss is a boolean; boss is an entry target", () => {
  assert.equal(loadRotation(hunter([{ id: "md", cast: "misdirection", when: [{ castSince: "misdirection", is: false }] }]), tables).entries[0]!.when[0]!.other, MISDIRECTION);
  const r = loadRotation(hunter([{ id: "md", cast: "misdirection", when: [{ castSince: "readiness", is: false }, { targetIsBoss: true }] },
    { id: "sf", cast: "steadyShot", target: "boss" }]), tables);
  assert.deepEqual(r.entries[0]!.when, [{ kind: "castSince", spell: READINESS, arg: false, other: MISDIRECTION }, { kind: "targetIsBoss", spell: 0, arg: true }]);
  assert.equal(r.entries[1]!.target, "boss");
  assert.deepEqual(r.spellsByTarget.boss, [STEADY]);
  const problem = (when: unknown[]) => { try { loadRotation(hunter([{ id: "md", cast: "misdirection", when }]), tables); return null; } catch (e) { assert.ok(e instanceof RotationError); return e.problem.code; } };
  assert.equal(problem([{ castSince: "notKit", is: false }]), "kit", "the named spell is cast by the caster: a kit spell");
  assert.equal(problem([{ castSince: "readiness", is: 1 }]), "boolean");
  assert.equal(problem([{ targetIsBoss: "yes" }]), "boolean");
});

test("evaluate castSince: by the order of my casts; never cast is not since; the other never cast is since the start", () => {
  const c: Check = { kind: "castSince", spell: READINESS, arg: false, other: MISDIRECTION };
  assert.deepEqual(evaluate(view({ castOrder: {} }), c), { holds: true, value: false }, "the pull: not cast yet");
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 1 } }), c), { holds: false, value: true }, "cast at the pull, no Readiness since");
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 1, [READINESS]: 2 } }), c), { holds: true, value: false }, "Readiness after it: cast again");
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 3, [READINESS]: 2 } }), c), { holds: false, value: true }, "cast after the Readiness");
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 3, [READINESS]: 2 } }), { ...c, arg: true }), { holds: true, value: true });
  assert.throws(() => evaluate(view({}), c), /castOrder/);
  const own: Check = { kind: "castSince", spell: MISDIRECTION, arg: true, other: MISDIRECTION };
  // Its own spell (17 Dec 2026, the Survival Hunter's Misdirection at the pull only): whether it was cast in this attempt at all.
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 4 } }), own), { holds: true, value: true }, "cast in this attempt");
  assert.deepEqual(evaluate(view({ castOrder: {} }), { ...own, arg: false }), { holds: true, value: false }, "not cast yet: the entry fires");
  assert.deepEqual(evaluate(view({ castOrder: { [MISDIRECTION]: 4 } }), { ...own, arg: false }), { holds: false, value: true }, "once only");
});

test("evaluate targetIsBoss: the view's target kind; without a target neither holds", () => {
  const yes: Check = { kind: "targetIsBoss", spell: 0, arg: true }, no: Check = { kind: "targetIsBoss", spell: 0, arg: false };
  assert.deepEqual(evaluate(view({ targetBoss: true }), yes), { holds: true, value: true });
  assert.deepEqual(evaluate(view({ targetBoss: false }), yes), { holds: false, value: false });
  assert.deepEqual(evaluate(view({ targetBoss: false }), no), { holds: true, value: false });
  assert.deepEqual(evaluate(view({ targetBoss: null }), no), { holds: false, value: null });
  assert.throws(() => evaluate(view({}), yes), /targetBoss/);
});

test("decide: Misdirection at the pull, not again until a Readiness follows it", () => {
  const r = loadRotation(hunter([{ id: "md", cast: "misdirection", when: [{ castSince: "readiness", is: false }] }, { id: "steady", cast: "steadyShot" }]), tables);
  const base = { unit: 1, target: 9, castable: { [MISDIRECTION]: null, [STEADY]: null }, nextMelee: null, attacking: null, threatHeld: [] };
  assert.equal(decide(view({ ...base, castOrder: {} }), r).entry, "md");
  const after = decide(view({ ...base, castOrder: { [MISDIRECTION]: 1, [STEADY]: 2 } }), r);
  assert.equal(after.entry, "steady");
  assert.deepEqual(after.above[0], { entry: "md", cond: 0, value: true });
  assert.equal(decide(view({ ...base, castOrder: { [MISDIRECTION]: 1, [STEADY]: 2, [READINESS]: 3 } }), r).entry, "md");
});

test("the editor's form and the words: castSince and targetIsBoss round-trip, in each language", () => {
  for (const c of [{ castSince: "readiness", is: false }, { castSince: "readiness", is: true }, { targetIsBoss: true }, { targetIsBoss: false }] as const) {
    assert.deepEqual(condOf(formOf(c)), c);
  }
  const names = ROTATION_SPELLS["hunter:hunter"]!;
  const check = checkOf({ castSince: "readiness", is: false }, names, "misdirection");
  assert.deepEqual(check, { kind: "castSince", spell: READINESS, arg: false, other: MISDIRECTION });
  const en = (id: number) => ({ [READINESS]: "Readiness", [MISDIRECTION]: "Misdirection" })[id]!;
  const de = (id: number) => ({ [READINESS]: "Bereitschaft", [MISDIRECTION]: "Irreführung" })[id]!;
  assert.equal(condText(LABELS.enGB, check, en), "I have not cast Misdirection since my last Readiness (nor since the start, before any Readiness)");
  assert.equal(condText(LABELS.deDE, { ...check, arg: true }, de), "ich habe Irreführung seit meinem letzten Bereitschaft gewirkt");
  assert.equal(condText(LABELS.enGB, { kind: "targetIsBoss", spell: 0, arg: true }, en), "my target is the boss");
  assert.equal(condText(LABELS.deDE, { kind: "targetIsBoss", spell: 0, arg: false }, de), "mein Ziel ist nicht der Boss");
  assert.equal(valueText(LABELS.enGB, { kind: "targetIsBoss", spell: 0, arg: true }, null), LABELS.enGB.rotation.noTarget);
  assert.equal(LABELS.enGB.rotation.targets.boss, "the boss");
  assert.equal(LABELS.deDE.rotation.targets.boss, "der Boss");
});

/** Saurfang 10N on Rising Gods' profile, seed 1, with the live rotation of `spec`; `before` runs on the world first (at time 0). */
function fight(spec: string, file: string, ms: number, before?: (world: World) => void): World {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8"));
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", profile: "rising-gods", playbook: book, rotations: { ...ROTATIONS, [spec]: live(file) } });
  before?.(world);
  run(world, ms, systems);
  return world;
}
const spells = (world: World, unit: Unit, spell: number) => world.events.filter((e) => e.e === "spell" && e.unit === unit.id && e.spell === spell) as { t: number; target: number | null }[];

test("Marksmanship at Saurfang 10N: Misdirection at the pull and once after each Readiness; Hunter's Mark only on Saurfang", () => {
  const world = fight("hunter:hunter", "marksmanship-hunter", 150_000);
  const ocnan = world.units.find((u) => u.cls === "hunter" && u.kind === "player")!;
  const md = spells(world, ocnan, MISDIRECTION).map((e) => e.t), ready = spells(world, ocnan, READINESS).map((e) => e.t);
  assert.ok(ready.length >= 1, "Readiness was cast");
  assert.equal(md.length, 1 + ready.length, "one at the pull and one after each Readiness");
  assert.ok(md[0]! <= (world.combatStart ?? 0) + 2000, "the first at the pull");
  ready.forEach((t, i) => assert.ok(md[i + 1]! > t && (ready[i + 1] === undefined || md[i + 1]! < ready[i + 1]!), "each later one after its Readiness"));
  const marks = spells(world, ocnan, HUNTERS_MARK);
  assert.ok(marks.length >= 1, "Hunter's Mark cast");
  for (const m of marks) assert.equal(world.units[m.target!]!.kind, "boss", "marked: the boss only, never a Blood Beast");
  assert.ok(world.units.some((u) => u.kind === "beast" || u.name === "Blood Beast"), "Blood Beasts came (the hunter's playbook targets)");
});

test("Discipline at Saurfang 10N: Shadowfiend at the boss below 45 % mana, and only then", () => {
  const low = fight("priest:healer", "disc-priest", 30_000, (world) => {
    const p = world.units.find((u) => u.cls === "priest" && u.role === "healer")!;
    p.power = Math.trunc(p.maxPower! * 0.3);
  });
  const p = low.units.find((u) => u.cls === "priest" && u.role === "healer")!;
  const sf = spells(low, p, SHADOWFIEND);
  assert.equal(sf.length, 1, "Shadowfiend once (its 5 min cooldown)");
  assert.ok(low.units.some((u) => u.owner === p.id && u.name === "Shadowfiend"), "the Shadowfiend is out");
  assert.ok(casterState(p)!.castOrder?.[SHADOWFIEND], "the priest's own cast is counted");
  assert.ok(spells(low, p, FLASH_HEAL).length + low.events.filter((e) => e.e === "decision" && e.unit === p.id).length > 0, "she still heals");
  const full = fight("priest:healer", "disc-priest", 30_000);
  const q = full.units.find((u) => u.cls === "priest" && u.role === "healer")!;
  assert.equal(spells(full, q, SHADOWFIEND).length, 0, "at full mana: none");
});

test("the three live files load: the hunter's two conditions, the rogue's Expose Armor without a Sunder Armor, the priest's Shadowfiend at the boss", () => {
  const hunterRot = live("marksmanship-hunter");
  assert.deepEqual(hunterRot.entries.find((e) => e.id === "misdirection")!.when, [{ kind: "castSince", spell: READINESS, arg: false, other: MISDIRECTION }]);
  assert.ok(hunterRot.entries.find((e) => e.id === "hunters-mark")!.when.some((c) => c.kind === "targetIsBoss" && c.arg === true));
  // Sunder Armor 7386 has one rank in 3.3.5a (no spell_ranks chain) and triggers 58567, the aura on the target; Devastate casts 58567 too.
  const rogue = live("combat-rogue");
  assert.ok(rogue.entries.find((e) => e.id === "expose-armor")!.when.some((c) => c.kind === "anyDebuffUp" && c.spell === 58567 && c.arg === false));
  const disc = live("disc-priest").entries.find((e) => e.id === "shadowfiend")!;
  assert.equal(disc.target, "boss");
  assert.deepEqual(disc.when, [{ kind: "manaBelow", spell: 0, arg: 45 }]);
});

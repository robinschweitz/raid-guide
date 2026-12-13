// S7c1 Task 8: Power Infusion and Pain Suppression as playbook rules (src/engine/priestRules.ts) [Fable, 6 Dec 2026, Q3; correction 7;
// answers 1 and 2]: no rule, no Power Infusion; a rule names its target (a slot's first living member in raid order, or the main tank);
// once per rule per attempt; its request comes before Stalorent's own decision (requestCast `first`). Saurfang 10n, seed 1, the disc
// rotation passed as a test rotation, the playbook changed in memory only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario, type ScenarioOptions } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const DISC = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/disc-priest.json", "utf8")));
const rotations = { ...ROTATIONS, "priest:healer": DISC };
const PI = 10060, PS = 33206;

function saurfang(rules: Partial<Mechanic>[] = [], opts: Partial<ScenarioOptions> = {}) {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  playbook.mechanics = [...(playbook.mechanics ?? []), ...rules.map((r, i) => ({ id: `rule-${i}`, kind: "power-infusion", slots: ["healers"], ...r }) as Mechanic)];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations, ...opts });
  const by = (name: string): Unit => inWorld(world).find((u) => u.name === name)!;
  const st = by("Stalorent");
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  /** Steps until `ms` after the pull (the countdown first), running `each` before every step. */
  const until = (ms: number, each?: () => void) => {
    while (world.combatStart === null || world.time < world.combatStart + ms) { each?.(); step(world, systems); }
  };
  const launches = (spell: number) => (casterState(st)?.log ?? []).filter((l) => l.spell === spell);
  /** Her casts of `spell` by the target the runner's spell event names. */
  const targets = (spell: number) => eventsOf(world.events, "spell").filter((e) => e.unit === st.id && e.spell === spell).map((e) => e.target);
  return { world, systems, by, st, boss, until, launches, targets, playbook };
}

test("every module carries the two kinds, with their icons", () => {
  const m = bossOf("saurfang");
  assert.equal(m.mechanics["power-infusion"]?.rule, "power-infusion");
  assert.equal(m.mechanics["pain-suppression"]?.rule, "pain-suppression");
  assert.equal(m.show.icons["powerInfusion"], PI);
  assert.equal(m.show.icons["painSuppression"], PS);
});

test("no rule: Stalorent casts no 10060 in 120 s, and 33206 only from the rotation's emergency entry", () => {
  const f = saurfang();
  f.until(120_000);
  assert.equal(f.launches(PI).length, 0);
  const ps = eventsOf(f.world.events, "decision").filter((d) => d.unit === f.st.id && d.spell === PS);
  assert.equal(ps.length, f.launches(PS).length, "every Pain Suppression is a decision of the rotation");
  assert.ok(ps.every((d) => d.entry === "pain-suppression"));
});

test("power-infusion at the pull, target 'ranged': one 10060 at Almaamanar (the slot's first living member) within 2 s of the pull; never again", () => {
  const f = saurfang([{ target: "ranged" }]);
  f.until(120_000);
  const casts = f.launches(PI);
  assert.equal(casts.length, 1);
  assert.ok(casts[0]!.launched - f.world.combatStart! <= 2000, `at ${casts[0]!.launched - f.world.combatStart!} ms`);
  assert.deepEqual(f.targets(PI), [f.by("Almaamanar").id]);
  assert.equal(f.world.run!.priestRules!["rule-0"], casts[0]!.launched);
});

test("pain-suppression at boss health 30 (Saurfang's Frenzy, boss_deathbringer_saurfang.cpp l.441–447), target mainTank: one 33206 at run.mainTank once the boss is at or below 30 %", () => {
  const f = saurfang([{ kind: "pain-suppression", target: "mainTank", health: 30 }]);
  f.until(20_000);
  assert.equal(eventsOf(f.world.events, "spell").filter((e) => e.unit === f.st.id && e.spell === PS).length, 0, "not before 30 %");
  const at = f.world.time;
  f.boss.hp = Math.trunc(f.boss.maxHp * 0.3);
  f.until(40_000);
  const casts = f.launches(PS);
  assert.equal(casts.length, 1);
  assert.ok(casts[0]!.launched >= at);
  assert.deepEqual(f.targets(PS), [f.world.run!.mainTank]);
});

test("the request comes before her own decision of that ms (REQUEST_FIRST): the cast launches at her next decision", () => {
  const f = saurfang();
  f.until(10_000);
  // A rule added mid-fight at the pull's moment (no condition): the next step asks; her request waits for her next decision (readyAt).
  f.world.playbook!.mechanics = [...(f.world.playbook!.mechanics ?? []), { id: "late", kind: "power-infusion", slots: ["healers"], target: "ranged" }];
  const readyAt = Math.max(f.world.time, casterState(f.st)!.readyAt);
  f.until(20_000);
  const cast = f.launches(PI)[0]!;
  assert.ok(cast, "cast");
  // No rotation decision with a spell came between the ask and the launch: the rule's request took her next decision.
  const asked = f.world.run!.priestRulesAsked!["late"]!;
  const between = eventsOf(f.world.events, "decision").filter((d) => d.unit === f.st.id && d.spell !== undefined && d.at >= asked && d.at < cast.launched);
  assert.deepEqual(between, []);
  assert.ok(cast.launched <= Math.max(readyAt, asked) + 1500, `launched ${cast.launched}, ready ${readyAt}, asked ${asked}`);
});

test("the slot's first living member out of range: the rule waits, with no cast at another member of the slot", () => {
  const f = saurfang([{ target: "ranged" }]);
  const far = () => { const a = f.by("Almaamanar"); a.pos = { x: f.st.pos.x + 200, y: f.st.pos.y }; };
  f.until(30_000, far);
  assert.equal(f.launches(PI).length, 0, "no Power Infusion while Almaamanar is out of range");
  assert.ok(f.world.run!.priestRulesAsked?.["rule-0"] === undefined, "not asked: no caster may cast it at him");
  // Back in range (the director brings him back): the rule casts at him.
  f.until(60_000);
  assert.deepEqual(f.targets(PI), [f.by("Almaamanar").id]);
});

test("the slot's first member dead (Almaamanar killed before the pull's ask): the rule takes the next living one, Stellena", () => {
  const f = saurfang([{ target: "ranged" }]);
  const almaamanar = f.by("Almaamanar");
  almaamanar.hp = 0; almaamanar.alive = false;
  f.until(30_000);
  assert.deepEqual(f.targets(PI), [f.by("Stellena").id]);
});

test("once per rule per attempt: after its launch no second 10060 from that rule; a second rule at a later stage casts again once ready", () => {
  // Power Infusion's cooldown is 96 s (its talent-reduced 120 s, S7a2 Task 4): the second rule at boss health 50 waits for it.
  const f = saurfang([{ target: "ranged" }, { target: "ranged", health: 50 }]);
  f.until(60_000);
  assert.equal(f.launches(PI).length, 1, "the first rule once; the second waits for its health");
  f.boss.hp = Math.trunc(f.boss.maxHp * 0.5);
  f.until(150_000);
  const casts = f.launches(PI);
  assert.equal(casts.length, 2);
  assert.ok(casts[1]!.launched - casts[0]!.launched >= 96_000 - 1, "after the cooldown");
  assert.deepEqual(Object.keys(f.world.run!.priestRules!).sort(), ["rule-0", "rule-1"]);
});

test("a model target (target 'melee': Teresa): 10060 held on her, no error (held and inert, S7a2 Q2)", () => {
  const f = saurfang([{ target: "melee" }]);
  f.until(10_000);
  const teresa = f.by("Teresa");
  assert.deepEqual(f.targets(PI), [teresa.id]);
  assert.ok(teresa.auras.some((a) => a.spell === PI && a.source === f.st.id));
});

test("buildScenario throws: no target; a target neither mainTank nor a slot; an unknown stage; health outside 1–99", () => {
  const build = (rule: Partial<Mechanic>) => () => saurfang([rule]);
  assert.throws(build({}), /no target \(a slot or mainTank\)/);
  assert.throws(build({ target: "Almaamanar" }), /neither mainTank nor a slot/);
  assert.throws(build({ kind: "pain-suppression", target: "mainTank", stage: "nope" }), /no stage "nope"/);
  assert.throws(build({ target: "mainTank", health: 0 }), /health must be 1–99/);
  assert.throws(build({ target: "mainTank", health: 100 }), /health must be 1–99/);
});

test("the human's priest (controlled) never casts by rule", () => {
  const f = saurfang([{ target: "ranged" }], { controlled: "healers", controlledClass: "priest" });
  assert.equal(f.st.ai.controlled, true);
  f.until(20_000);
  assert.equal(eventsOf(f.world.events, "spell").filter((e) => e.spell === PI).length, 0);
});

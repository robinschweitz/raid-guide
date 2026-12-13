// The playbook's threat hold (threatHold.ts): one rule for the models (bots.ts) and the runner's casters (casters.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import type { Playbook, ThreatHold } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { overThreat, presetOf, THREAT_PRESETS, threatHoldOf, threatHoldProblem } from "../src/engine/threatHold.ts";
import { isAreaSpell } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { requireWords } from "../src/engine/playbook.ts";
import { setThreatChoice, setThreatValue, shareOfPercent, threatChoice } from "../src/tactics/editing.ts";
import { dkLab } from "./dk-helpers.ts";

const book = (threatHold?: ThreatHold): Playbook => ({ boss: "marrowgar", middle: [0, 0], slots: [], phases: [], ...(threatHold ? { threatHold } : {}) });

/** Marrowgar's room in miniature: the boss, a main tank, an off tank, a mage; the boss attacks the main tank. */
function raid(threatHold?: ThreatHold): { world: World; boss: Unit; mt: Unit; ot: Unit; mage: Unit; spike: Unit } {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  world.playbook = book(threatHold);
  const boss = addUnit(world, { kind: "boss", name: "Marrowgar", pos: { x: 0, y: 0 }, maxHp: 1e7 });
  const mt = addUnit(world, { kind: "player", name: "MT", role: "tank", pos: { x: 3, y: 0 } });
  const ot = addUnit(world, { kind: "player", name: "OT", role: "tank", pos: { x: 3, y: 1 } });
  const mage = addUnit(world, { kind: "player", name: "Mage", role: "ranged", pos: { x: 20, y: 0 } });
  const spike = addUnit(world, { kind: "spike", name: "Bone Spike", pos: { x: 10, y: 0 }, maxHp: 1e5 });
  boss.target = mt.id;
  boss.threat[mt.id] = 1000;
  boss.threat[ot.id] = 400;
  return { world, boss, mt, ot, mage, spike };
}

test("absent: the classic rule, 90 % of the victim's threat, only while the victim is a tank", () => {
  assert.deepEqual(threatHoldOf(book()), THREAT_PRESETS.classic);
  const { world, boss, mt, mage } = raid();
  boss.threat[mage.id] = 900;
  assert.equal(overThreat(world, mage, boss, false), false, "at exactly 90 % (the rule is `>`)");
  assert.equal(overThreat(world, mage, boss, false, 1), true, "a model's coming hit counts");
  boss.threat[mage.id] = 901;
  assert.equal(overThreat(world, mage, boss, false), true);
  // Bone Storm: he attacks no one, so the classic rule never holds.
  boss.target = null;
  assert.equal(overThreat(world, mage, boss, false), false);
  // He turns on a damage dealer: no tank victim, no hold.
  boss.target = mage.id;
  assert.equal(overThreat(world, mage, boss, false), false);
  boss.target = mt.id;
  // The victim himself never holds.
  assert.equal(overThreat(world, mt, boss, false), false);
});

test("classic, written out, is the absent rule", () => {
  for (const threat of [0, 500, 900, 901, 1200]) for (const target of ["mt", "none"] as const) {
    const a = raid(), b = raid(THREAT_PRESETS.classic);
    for (const r of [a, b]) { r.boss.threat[r.mage.id] = threat; r.boss.target = target === "mt" ? r.mt.id : null; }
    assert.equal(overThreat(a.world, a.mage, a.boss, false), overThreat(b.world, b.mage, b.boss, false), `${threat} ${target}`);
    assert.equal(overThreat(a.world, a.mage, a.boss, true), overThreat(b.world, b.mage, b.boss, true), `${threat} ${target} aoe`);
  }
});

test("mod-playerbots: 80 % of the top tank's threat, whatever the victim (Bone Storm: no victim)", () => {
  const { world, boss, mt, ot, mage } = raid(THREAT_PRESETS["mod-playerbots"]);
  boss.target = null;
  boss.threat[mage.id] = 799;
  assert.equal(overThreat(world, mage, boss, false), false);
  boss.threat[mage.id] = 800;
  assert.equal(overThreat(world, mage, boss, false), true, "from the share on (ThreatStrategy.cpp l.33: threat >= 80)");
  // The top tank, not the victim: he attacks the off tank (400), the main tank still has 1000.
  boss.target = ot.id;
  assert.equal(overThreat(world, mage, boss, false), true);
  boss.threat[mage.id] = 500;
  assert.equal(overThreat(world, mage, boss, false), false);
  // A dead tank is not counted (ThreatValues.cpp l.54): the off tank's 400 is the top.
  mt.alive = false;
  assert.equal(overThreat(world, mage, boss, false), true);
  // No living tank: no hold (l.66–67).
  ot.alive = false;
  assert.equal(overThreat(world, mage, boss, false), false);
  // A tank never holds against the top tank.
  mt.alive = true; ot.alive = true;
  boss.threat[ot.id] = 999;
  assert.equal(overThreat(world, ot, boss, false), false);
});

test("mod-playerbots: a target no tank hits (a Bone Spike) never holds the damage dealers", () => {
  const { world, mage, spike } = raid(THREAT_PRESETS["mod-playerbots"]);
  assert.equal(overThreat(world, mage, spike, false), false);
  spike.threat[mage.id] = 5000;
  assert.equal(overThreat(world, mage, spike, false), false);
});

test("aoeShare: an area action holds from its own share, with topTank also over every enemy in combat", () => {
  const { world, boss, mage, spike } = raid(THREAT_PRESETS["mod-playerbots"]);
  boss.threat[mage.id] = 600;
  assert.equal(overThreat(world, mage, boss, false), false);
  assert.equal(overThreat(world, mage, boss, true), true, "60 % is over the AoE share of 50 %");
  boss.threat[mage.id] = 100;
  assert.equal(overThreat(world, mage, boss, true), false);
  // Another enemy in combat, on which the mage has 60 % of the top tank's: an AoE at the boss holds (ThreatValues.cpp l.13–29).
  spike.threat[world.units.find((u) => u.name === "MT")!.id] = 100;
  spike.threat[mage.id] = 60;
  assert.equal(overThreat(world, mage, boss, true), true);
  assert.equal(overThreat(world, mage, boss, false), false);
  // The victim rule weighs an area action on its target alone.
  const v = raid({ share: 0.9, aoeShare: 0.5, against: "victim" });
  v.boss.threat[v.mage.id] = 600;
  assert.equal(overThreat(v.world, v.mage, v.boss, false), false);
  assert.equal(overThreat(v.world, v.mage, v.boss, true), true);
});

test("off: no hold at all", () => {
  const { world, boss, mage } = raid(THREAT_PRESETS.none);
  boss.threat[mage.id] = 1e9;
  assert.equal(overThreat(world, mage, boss, false), false);
  assert.equal(overThreat(world, mage, boss, true), false);
});

test("a malformed threatHold is an error, never a fallback", () => {
  assert.equal(threatHoldProblem({ share: 0.8, aoeShare: 0.5, against: "topTank" }), null);
  assert.match(threatHoldProblem({ share: 80, aoeShare: 0.5, against: "topTank" })!, /share/);
  assert.match(threatHoldProblem({ share: 0.8, aoeShare: 0.5, against: "tank" })!, /against/);
  assert.match(threatHoldProblem({ off: false })!, /off/);
  assert.throws(() => threatHoldOf({ ...book(), threatHold: { share: 0.8 } as unknown as ThreatHold }), /aoeShare/);
});

test("the engine's AoE action: a spell with an area or cone target (Blood Boil), not Fireball, Heart Strike or Death and Decay", () => {
  assert.equal(isAreaSpell(spellInfo(49941)), true);
  assert.equal(isAreaSpell(spellInfo(42833)), false);
  assert.equal(isAreaSpell(spellInfo(55262)), false, "Heart Strike chains, it has no area");
  // A persistent area aura at a point (TARGET_DEST_DYNOBJ_ENEMY 28, category DEFAULT, SpellInfo.cpp l.241); mod-playerbots
  // marks it single too (PB Ai/Class/Dk/DKActions.h l.228–233, its Aoe line commented out).
  assert.equal(isAreaSpell(spellInfo(49938)), false);
});

test("the runner: an area spell over the AoE share is passed over, the rotation takes the next entry", () => {
  const decisionsOf = (threatHold?: ThreatHold) => {
    const { world, dk, dummy, systems } = dkLab(casterDecider, { enable: true });
    const rotation = structuredClone(ROTATIONS["deathknight:tank"]!);
    const boil = rotation.entries.findIndex((e) => e.id === "blood-boil");
    const [entry] = rotation.entries.splice(boil, 1);
    rotation.entries.unshift({ ...entry!, off: false });
    dk.ai.rotation = rotation;
    world.playbook = { ...book(threatHold), boss: "dummy" };
    const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", pos: { x: 3, y: 2 } });
    dummy.target = tank.id;
    dummy.threat[tank.id] = 1000;
    dummy.threat[dk.id] = 600;
    setAim(dk, { target: dummy.id });
    run(world, 50, systems);
    return eventsOf(world.events, "decision").filter((d) => d.unit === dk.id);
  };
  assert.equal(decisionsOf()[0]!.entry, "blood-boil", "without a lower AoE share Blood Boil goes first");
  const held = decisionsOf({ share: 0.9, aoeShare: 0.5, against: "victim" })[0]!;
  assert.deepEqual(held.above[0], { entry: "blood-boil", held: "threat" });
  assert.notEqual(held.spell, 49941);
  assert.ok(held.spell !== undefined, "it casts the next entry");
});

test("the editor's model: presets, own values, absent, and a round trip through the save path", () => {
  const b = book();
  assert.equal(threatChoice(b), "absent");
  setThreatChoice(b, "mod-playerbots");
  assert.equal(threatChoice(b), "mod-playerbots");
  assert.notEqual(b.threatHold, THREAT_PRESETS["mod-playerbots"], "its own copy");
  setThreatValue(b, { share: shareOfPercent(85) });
  assert.equal(threatChoice(b), "custom");
  assert.deepEqual(b.threatHold, { share: 0.85, aoeShare: 0.5, against: "topTank" });
  setThreatValue(b, { against: "victim", aoeShare: shareOfPercent(250) });
  assert.deepEqual(b.threatHold, { share: 0.85, aoeShare: 1, against: "victim" });
  // The save path: JSON to the dev server, requireWords, back; the engine reads the same hold.
  const back = requireWords(JSON.parse(JSON.stringify(b)) as Playbook);
  assert.deepEqual(threatHoldOf(back), b.threatHold);
  setThreatChoice(b, "none");
  assert.equal(threatChoice(b), "none");
  setThreatValue(b, { share: shareOfPercent(70) });
  assert.deepEqual(b.threatHold, { share: 0.7, aoeShare: 0.9, against: "victim" }, "off starts from the classic numbers");
  setThreatChoice(b, "classic");
  assert.equal(presetOf(b.threatHold!), "classic");
  setThreatChoice(b, "absent");
  assert.equal("threatHold" in b, false);
});

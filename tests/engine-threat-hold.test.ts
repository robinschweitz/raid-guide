// The playbook's threat hold (threatHold.ts): one rule for the models (bots.ts) and the runner's casters (casters.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, inWorld, run } from "../src/engine/world.ts";
import type { Playbook, ThreatHold } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { needsThreatDrop, overThreat, presetOf, restsWeapon, THREAT_PRESETS, threatHoldOf, threatHoldProblem } from "../src/engine/threatHold.ts";
import { isAreaSpell } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { requireWords } from "../src/engine/playbook.ts";
import { setThreatChoice, setThreatValue, shareOfPercent, threatChoice } from "../src/tactics/editing.ts";
import { dkLab } from "./dk-helpers.ts";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { isEnemyOf } from "../src/engine/spells/friendly.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { dropThreat } from "../src/engine/threatDrops.ts";
import { feignDeathApplied } from "../src/engine/spells/feignDeath.ts";
import { sanctuary } from "../src/engine/spells/stealth.ts";
import { withinMeleeRange } from "../src/engine/spells/reach.ts";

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
    // Its condition (3 enemies near the target, mod-playerbots' medium aoe) is dropped: the dummy stands alone.
    const [entry] = rotation.entries.splice(boil, 1);
    rotation.entries.unshift({ ...entry!, off: false, when: [] });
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

// 20 Dec 2026: an untauntable boss on a damage dealer, and the threat drops (threatDrops.ts).
test("a boss no tank can taunt back, on a damage dealer: held past 90 % of the top living tank's threat; a tauntable one is not", () => {
  const { world, boss, mt, ot, mage } = raid();
  // Threats of a real fight: the hit under way (threatHold.ts BURST) counts against them.
  boss.threat[mt.id] = 1_000_000;
  boss.threat[ot.id] = 400_000;
  boss.target = mage.id;
  boss.threat[mage.id] = 901_000;
  assert.equal(overThreat(world, mage, boss, false), false, "the tanks taunt this one back");
  boss.tauntImmune = true;
  assert.equal(overThreat(world, mage, boss, false), true);
  assert.equal(overThreat(world, ot, boss, false), false, "a tank goes on");
  boss.threat[mage.id] = 900_000;
  assert.equal(overThreat(world, mage, boss, false), false);
  boss.threat[mage.id] = 901_000;
  boss.target = null;
  assert.equal(overThreat(world, mage, boss, false), false, "she attacks nobody (Lady Deathwhisper's first phase)");
  boss.target = mage.id;
  mt.alive = ot.alive = false;
  assert.equal(overThreat(world, mage, boss, false), false, "no living tank to hand her to");
});

test("a boss no tank can taunt back whose threat was reset: nobody hits her, nor an area round an add, before a tank has threat (22 Dec 2026)", () => {
  const { world, boss, mt, ot, mage, spike } = raid();
  boss.tauntImmune = true;
  boss.threat[mt.id] = boss.threat[ot.id] = 0;
  boss.target = mage.id;
  assert.equal(overThreat(world, mage, boss, false), true, "she runs to the first who hit her: he waits");
  assert.equal(overThreat(world, mage, spike, true), true, "an area spell at an add would hit her too");
  assert.equal(overThreat(world, mage, spike, false), false, "a spell at the add alone goes on");
  assert.equal(overThreat(world, mt, spike, true), false, "a tank never waits");
  boss.threat[mt.id] = 1_000_000;
  boss.target = mt.id;
  boss.threat[mage.id] = 500_000;
  assert.equal(overThreat(world, mage, spike, true), false, "the tank has her: the area spells go on");
  boss.threat[mage.id] = 950_000;
  assert.equal(overThreat(world, mage, spike, true), true, "until he is near the tank's threat");
  boss.target = null;
  assert.equal(overThreat(world, mage, spike, true), false, "behind her barrier she attacks nobody");
});

test("a boss no tank can taunt back, on her tank: the hit under way must not take her from him (22 Dec 2026)", () => {
  const { world, boss, mt, mage } = raid();
  const melee = addUnit(world, { kind: "player", name: "Rogue", role: "melee", pos: { x: 2, y: 2 } });
  boss.target = mt.id;
  boss.threat[mt.id] = 40_000;
  boss.threat[mage.id] = 10_000;
  assert.equal(overThreat(world, mage, boss, false), false, "one the tanks taunt back: 90 % alone");
  boss.tauntImmune = true;
  // Out of her melee range 130 %: 52000, less the 45000 under way.
  assert.equal(overThreat(world, mage, boss, false), true, "10000 + 45000 > 52000");
  assert.equal(overThreat(world, mage, boss, false, 0, false), false, "a threat drop asks without the hit under way");
  boss.threat[mage.id] = 7_000;
  assert.equal(overThreat(world, mage, boss, false), false);
  // In it 110 %: 44000, less a melee's 30000.
  boss.threat[melee.id] = 14_000;
  assert.equal(overThreat(world, melee, boss, false), false);
  boss.threat[melee.id] = 14_001;
  assert.equal(overThreat(world, melee, boss, false), true);
});

test("heroic Lady Deathwhisper's swap tanks take her over by threat: the playbook's rule for this mode and slot frees them from the hold (22 Dec 2026)", () => {
  const lady = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const at = (difficulty: World["difficulty"], playbook: Playbook) => {
    const { world } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty });
    const boss = inWorld(world).find((u) => u.kind === "boss")!;
    const slot = (id: string) => inWorld(world).find((u) => u.kind === "player" && world.run!.slotOf[u.id] === id)!;
    const mt = slot("mt"), ot = slot("ot");
    boss.target = mt.id;
    boss.threat[mt.id] = 1_000_000;
    boss.threat[ot.id] = 1_000_000;
    return { world, boss, ot, slot };
  };
  const heroic = at("25h", lady);
  assert.equal(heroic.boss.tauntImmune, true);
  assert.equal(overThreat(heroic.world, heroic.ot, heroic.boss, false), false, "the second tank goes past the first");
  const third = heroic.slot("tt");
  heroic.boss.threat[third.id] = 1_000_000;
  assert.equal(overThreat(heroic.world, third, heroic.boss, false), true, "the adds' tank is not in the rule");
  const without = at("25h", { ...lady, mechanics: lady.mechanics!.filter((m) => m.kind !== "swap-touch") });
  assert.equal(overThreat(without.world, without.ot, without.boss, false), true, "without the rule he waits");
  const normalOnly = at("25h", { ...lady, mechanics: lady.mechanics!.map((m) => (m.kind === "swap-touch" ? { ...m, difficulty: "normal" as const } : m)) });
  assert.equal(overThreat(normalOnly.world, normalOnly.ot, normalOnly.boss, false), true, "a rule for the normal modes says nothing here");
  const normal = at("25n", lady);
  assert.notEqual(normal.boss.tauntImmune, true);
  assert.equal(overThreat(normal.world, normal.ot, normal.boss, false), true, "one who can be taunted: the taunt swaps, not the threat");
});

test("a boss no tank can taunt back: Fade's 10 s of less threat do not count for the hold, and a drop waits until it is needed (23 Dec 2026)", () => {
  const { world, boss, mt, mage } = raid();
  boss.target = mt.id;
  boss.threat[mt.id] = 100_000;
  boss.threat[mage.id] = 95_000;
  (boss.threatTemp ??= [])[mage.id] = -80_000;
  assert.equal(overThreat(world, mage, boss, false, 0, false), false, "one the tanks taunt back: the threat as it is now");
  boss.tauntImmune = true;
  assert.equal(overThreat(world, mage, boss, false, 0, false), true, "what comes back as Fade ends");
  assert.equal(needsThreatDrop(world, mage, boss), true);
  assert.equal(needsThreatDrop(world, mage, boss, 1.1), false, "Fade: from 110 % on");
  // The first second after a reset: any share is reached with one hit.
  boss.threat[mt.id] = 0; boss.threat[mage.id] = 5_000;
  assert.equal(needsThreatDrop(world, mage, boss), false, "no tank has threat yet");
  boss.threat[mt.id] = 2_000;
  assert.equal(needsThreatDrop(world, mage, boss), false, "too little to spend a drop on");
});

test("a boss no tank can taunt back: a melee damage dealer rests his weapon at the tank's threat, a tank never (23 Dec 2026)", () => {
  const { world, boss, mt } = raid();
  const melee = addUnit(world, { kind: "player", name: "Rogue", role: "melee", pos: { x: 2, y: 2 } });
  boss.target = mt.id;
  boss.threat[mt.id] = 400_000;
  boss.threat[melee.id] = 400_000;
  assert.equal(restsWeapon(world, melee, boss), false, "one the tanks taunt back");
  boss.tauntImmune = true;
  assert.equal(restsWeapon(world, melee, boss), true);
  assert.equal(restsWeapon(world, mt, boss), false);
  boss.threat[melee.id] = 399_000;
  assert.equal(restsWeapon(world, melee, boss), false, "below it the swings go on, the spells wait from 90 %");
});

test("heroic Lady Deathwhisper's second tank stands in reach of her in phase 2 and takes her over (23 Dec 2026)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook, seed: 3, start: "phase-two", difficulty: "25h" });
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  while (world.combatStart === null) run(world, 250, systems);
  run(world, 10_000, systems);
  const pair = ["mt", "ot"].map((id) => inWorld(world).find((u) => world.run!.slotOf[u.id] === id)!);
  let inReach = 0, seconds = 0;
  const had = new Set<number>();
  for (let i = 0; i < 150 && had.size < 2 && pair.every((u) => u.alive); i++) {
    run(world, 1000, systems);
    seconds++;
    if (pair.every((u) => withinMeleeRange(u, boss))) inReach++;
    if (boss.target !== null && world.units[boss.target]!.role === "tank") had.add(boss.target);
  }
  assert.ok(inReach > 0.6 * seconds, `both in reach ${inReach} of ${seconds} s`);
  assert.equal(had.size, 2, "a second tank has taken her over");
});

/** Saurfang 10n 20 s into the fight, on his tank, with `name` a threat share `share` of the tank's; its threat drops asked once. */
function dropping(name: string, share: number, swap: Partial<{ cls: string; role: "melee" | "ranged" | "healer" }> = {}) {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  playbook.raid = DEFAULT_RAID.map((m) => (m.name === name ? { ...m, ...swap } : m));
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "10n" });
  while (world.combatStart === null) run(world, 100, systems);
  run(world, 20000, systems);
  const boss = world.units.find((u) => u.kind === "boss")!, me = world.units.find((u) => u.name === name)!;
  const state = casterState(me)!;
  // Between two casts: a hold lets a cast under way end, and the drop is asked for then.
  while (state.casting) run(world, 50, systems);
  const tank = world.units[boss.target!]!;
  assert.equal(tank.role, "tank");
  state.requests = [];
  boss.threat[me.id] = boss.threat[tank.id]! * share;
  dropThreat(world, me, boss);
  return { world, systems, boss, me, tank, asked: state.requests.flatMap((r) => (r.kind === "cast" ? [r.intent.spell] : [])) };
}

test("a bot its threat holds back asks for its class's drop, one with room does not", () => {
  assert.deepEqual(dropping("Ocnan", 0.5).asked, []);
  assert.deepEqual(dropping("Ocnan", 0.95).asked, [5384], "Feign Death");
  assert.deepEqual(dropping("Teresa", 0.95).asked, [48659], "Feint");
  assert.deepEqual(dropping("Naraya", 0.95, { cls: "warlock" }).asked, [29858], "Soulshatter");
  assert.deepEqual(dropping("Almaamanar", 0.95).asked, [], "the mage has none in its kit");
  const { world, systems, boss, me } = dropping("Ocnan", 0.95);
  const before = boss.threat[me.id]!;
  run(world, 1600, systems);
  assert.ok(boss.threat[me.id]! < before / 2, "his row starts again from 0");
});

test("Feign Death and Vanish end a creature's cast at them (SAE l.2979–3009, SE l.4242–4272), not one at somebody else", () => {
  for (const name of ["Ocnan", "Teresa"]) for (const at of ["me", "tank"] as const) {
    const { world, boss, me, tank } = dropping(name, 0.5);
    boss.cast = { spell: 71420, until: world.time + 2000, target: at === "me" ? me.id : tank.id, started: world.time };
    if (name === "Ocnan") feignDeathApplied(world, me, me, me.auras[0]!, world.time);
    else sanctuary(world, me, world.time);
    assert.equal(boss.cast === null, at === "me", `${name} ${at}`);
    assert.equal(boss.threat[me.id], 0);
  }
});

test("a vanished rogue hit by a boss' spell or swing leaves the stealth, without an error (Aura::GetProcEffectMask's stealth part)", () => {
  const { world, systems, boss, me } = dropping("Teresa", 0.5);
  requestCast(me, { spell: 26889, target: me.id }, Math.max(world.time, casterState(me)!.readyAt), { first: true });
  const hidden = (): boolean => me.auras.some((x) => x.spell === 1784);
  for (let i = 0; i < 40 && !hidden(); i++) run(world, 50, systems);
  assert.ok(hidden(), "Vanish's Stealth");
  assert.equal(isEnemyOf(world, boss, me), true);
  dealDamage(world, boss, me, 72905, 1000);
  assert.equal(hidden(), false, "the hit takes it");
});

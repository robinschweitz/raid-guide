// The owner's own rules (ownRules.ts; owner, 22 Dec 2026): the check at the build, the conditions, and the three actions in a run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { castTarget, checkOwnRules, conditionHolds } from "../src/engine/ownRules.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { OwnRule, Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const book = (boss: string, rules: OwnRule[]): Playbook => ({ ...(JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook), rules });
const fight = (b: Playbook, difficulty: World["difficulty"] = "10n") => buildScenario({ profile: "rising-gods", playbook: b, seed: 3, start: "pull", difficulty });
const until = (world: World, systems: unknown, seconds: number) => {
  while (world.combatStart === null || world.time - world.combatStart < seconds * 1000) run(world, 100, systems as never);
};

test("a rule naming what the boss module or the playbook lacks is refused at the build", () => {
  const rule = (r: Partial<OwnRule>): OwnRule => ({ id: "r", when: [], slots: ["melee"], do: { target: ["spike"] }, ...r });
  assert.doesNotThrow(() => checkOwnRules(book("marrowgar", [rule({})])));
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "bossCasting", spell: "frostbolt" }] })])), /no spell "frostbolt"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "timer", timer: "wave", within: 5 }] })])), /no timer "wave"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "alive", unit: "beast" }] })])), /no unit "beast"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ size: "25" as never })])), /size "25" is not 10 or 25/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ difficulty: "hc" as never })])), /difficulty "hc"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "counter", counter: "stacks" }] })])), /no counter "stacks"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "stage", stage: "phase-two" }] })])), /no stage "phase-two"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ slots: ["tanks"] })])), /no slot "tanks"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({}), rule({})])), /a second rule/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ do: { target: ["fanatic"] } })])), /no unit "fanatic"/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ do: { move: { mode: "same", as: "ranged" } } })])), /not a rule's/);
  assert.throws(() => checkOwnRules(book("marrowgar", [rule({ when: [{ if: "bossTarget", who: "healer" as never }] })])), /target "healer" is not one of/);
  // The scenario checks them too.
  assert.throws(() => fight(book("marrowgar", [rule({ slots: ["tanks"] })])), /no slot "tanks"/);
});

test("the conditions read the boss's health, the fight's time, the units alive and the stage", () => {
  const { world, systems } = fight(book("marrowgar", []));
  until(world, systems, 5);
  const module = bossOf("marrowgar");
  const boss = inWorld(world).find((u) => u.kind === "boss")!, me = inWorld(world).find((u) => u.kind === "player")!;
  const holds = (c: Parameters<typeof conditionHolds>[1]) => conditionHolds(world, c, me, boss, module);
  boss.hp = boss.maxHp * 0.4;
  assert.equal(holds({ if: "bossHp", below: 50 }), true);
  assert.equal(holds({ if: "bossHp", atLeast: 50 }), false);
  assert.equal(holds({ if: "bossHp", atLeast: 30, below: 41 }), true);
  assert.equal(holds({ if: "fightTime", from: 4, to: 6 }), true);
  assert.equal(holds({ if: "fightTime", from: 6 }), false);
  assert.equal(holds({ if: "alive", unit: "spike" }), false);
  assert.equal(holds({ if: "stage", stage: world.run!.stage! }), true);
  me.hp = me.maxHp * 0.2;
  assert.equal(holds({ if: "selfHp", below: 35 }), true);
  // Whom the boss attacks: a tank, someone who is none, the bot itself; nobody at all is none of them.
  const tank = inWorld(world).find((u) => u.role === "tank")!, mage = inWorld(world).find((u) => u.role === "ranged")!;
  const attacks = (victim: number | null, unit: typeof me) => { boss.target = victim; return (["tank", "noTank", "self"] as const).map((who) => conditionHolds(world, { if: "bossTarget", who }, unit, boss, module)); };
  assert.deepEqual(attacks(tank.id, mage), [true, false, false]);
  assert.deepEqual(attacks(mage.id, mage), [false, true, true]);
  assert.deepEqual(attacks(mage.id, tank), [false, true, false]);
  assert.deepEqual(attacks(null, tank), [false, false, false]);
});

test("a move rule takes its slots to its spot while it holds, and lets them go after", () => {
  const b = book("marrowgar", []);
  const at: [number, number] = [b.middle[0] + 15, b.middle[1] + 15];
  b.rules = [{ id: "aside", when: [{ if: "fightTime", from: 8, to: 20 }], slots: ["ranged"], do: { move: { mode: "fixed", at } } }];
  const { world, systems } = fight(b);
  const ranged = () => inWorld(world).filter((u) => u.kind === "player" && u.alive && world.run!.slotOf[u.id] === "ranged");
  const far = () => Math.max(...ranged().map((u) => Math.hypot(u.pos.x - at[0], u.pos.y - at[1])));
  until(world, systems, 6);
  assert.ok(far() > 8, "before the rule they stand with the raid");
  until(world, systems, 16);
  assert.ok(far() < 4, `while it holds they stand at its spot (farthest ${far().toFixed(1)} yd)`);
  until(world, systems, 30);
  assert.ok(far() > 8, "after it they return to the stage's place");
});

test("a cast rule casts once when its conditions begin to hold, by a caster whose kit holds the spell", () => {
  const tranquility = 48447; // Restoration's kit (character/specs.ts KITS "druid:healer")
  const b = book("marrowgar", [{ id: "tranq", when: [{ if: "fightTime", from: 10 }], slots: ["healers"], do: { cast: tranquility, at: "self" } }]);
  const { world, systems } = fight(b);
  until(world, systems, 9);
  const casts = () => inWorld(world).filter((u) => u.kind === "player").flatMap((u) => (casterState(u)?.log ?? []).filter((l) => l.spell === tranquility).map((l) => ({ who: u.name, at: (l.launched - world.combatStart!) / 1000 })));
  assert.deepEqual(casts(), []);
  until(world, systems, 25);
  const done = casts();
  assert.equal(done.length, 1, JSON.stringify(done));
  assert.equal(done[0]!.who, "Khaonan");
  assert.ok(done[0]!.at >= 10 && done[0]!.at < 13, `cast at ${done[0]!.at} s`);
});

test("a cast rule at the next tank goes at the tank with the most threat of those the boss does not attack (22 Dec 2026)", () => {
  const { world } = fight(book("deathwhisper", []), "25h");
  const boss = inWorld(world).find((u) => u.kind === "boss")!, hunter = inWorld(world).find((u) => u.role === "ranged")!;
  const [a, b, c] = inWorld(world).filter((u) => u.kind === "player" && u.role === "tank") as [Unit, Unit, Unit];
  boss.threat[a.id] = 900_000; boss.threat[b.id] = 100_000; boss.threat[c.id] = 500_000;
  boss.target = a.id;
  assert.equal(castTarget(world, "nextTank", hunter, boss), c);
  boss.target = c.id;
  assert.equal(castTarget(world, "nextTank", hunter, boss), a);
  a.alive = false;
  assert.equal(castTarget(world, "nextTank", hunter, boss), b, "the living ones alone");
});

test("a cast rule casts once while its conditions hold, with `again` each time the spell is ready (22 Dec 2026)", () => {
  const huntersMark = 53338; // no cooldown: the global cooldown alone parts the casts
  const casts = (again: boolean) => {
    const { world, systems } = fight(book("saurfang", [{ id: "mark", when: [], slots: ["ranged", "hunters"], do: { cast: huntersMark, at: "boss", ...(again ? { again: true as const } : {}) } }]));
    until(world, systems, 12);
    return inWorld(world).flatMap((u) => (casterState(u)?.log ?? []).filter((l) => l.spell === huntersMark)).length;
  };
  const once = casts(false), often = casts(true);
  assert.ok(once >= 1, "the rule casts");
  assert.ok(often >= once + 3, `once ${once}, again ${often}`);
});

test("a target rule puts its units first in its slots' kill order", () => {
  // Lady Deathwhisper's first wave: the playbook's ranged take the adherents first; with the rule, the fanatics.
  const ranged = (rules: OwnRule[]) => {
    const { world, systems } = fight(book("deathwhisper", rules));
    while (!inWorld(world).some((u) => u.kind === "fanatic" && u.alive)) run(world, 200, systems as never);
    // Both kinds still live: since the raid waits near her (23 Dec 2026) the adherent is dead after 6 s.
    run(world, 4000, systems as never);
    return inWorld(world).filter((p) => p.kind === "player" && p.alive && !p.ai.controlled && world.run!.slotOf[p.id] === "ranged")
      .map((p) => (p.target === null ? "none" : world.units[p.target]!.kind));
  };
  const before = ranged([]);
  assert.ok(before.some((k) => k !== "fanatic"), `without the rule: ${before.join(", ")}`);
  const after = ranged([{ id: "fanatics", when: [], slots: ["ranged"], do: { target: ["fanatic"] } }]);
  assert.ok(after.length > 0 && after.every((k) => k === "fanatic"), `with the rule: ${after.join(", ")}`);
});

test("a cast rule at a loose unit: the spell goes at the nearest add that attacks no tank, once for each one (the hunter's rotation marks its own target too)", () => {
  // Hunter's Mark 53338 (the hunter's kit, KITS "hunter:hunter"; 100 yd): the rule moves no one, so a spell of long range.
  const huntersMark = 53338;
  const casts = (rules: OwnRule[]) => {
    const { world, systems } = fight(book("deathwhisper", rules), "25n");
    const hunter = inWorld(world).find((u) => u.cls === "hunter" && u.kind === "player")!;
    const loose = new Set<number>();
    until(world, systems, 0);
    const end = world.combatStart! + 40000;
    while (world.time < end) {
      run(world, 100, systems as never);
      for (const u of inWorld(world)) if (u.kind === "adherent" && u.alive && u.target !== null && world.units[u.target]!.role !== "tank") loose.add(u.id);
    }
    const at = (world.events as { e: string; unit?: number; spell?: number; target?: number | null }[])
      .filter((e) => e.e === "spell" && e.unit === hunter.id && e.spell === huntersMark && world.units[e.target!]!.kind === "adherent").map((e) => e.target!);
    return { at, loose };
  };
  const without = casts([]);
  const withRule = casts([{ id: "loose", when: [{ if: "alive", unit: "adherent" }], slots: ["hunters"], do: { cast: huntersMark, at: "loose:adherent" } }]);
  assert.ok(withRule.at.length > without.at.length, `at adherents: ${withRule.at.length} with the rule, ${without.at.length} without`);
  assert.ok(new Set(withRule.at).size > 1, "more than one adherent: each one in turn");
  for (const id of withRule.at) assert.ok(withRule.loose.has(id), "each one attacked no tank before");
});

test("every boss module words each of its timers and counters in enGB and deDE, for the editor's conditions", async () => {
  const { BOSSES } = await import("../src/engine/bosses/index.ts");
  for (const module of Object.values(BOSSES)) for (const what of ["timers", "counters"] as const) {
    assert.deepEqual(Object.keys(module.conditionLabels[what]).sort(), Object.keys(module[what]).sort(), `${module.id} ${what}`);
    for (const words of Object.values(module.conditionLabels[what])) assert.ok(words.enGB && words.deDE, `${module.id} ${what}`);
  }
});

test("a hold rule: its slots leave the spell of their rotation out, before the pull too; without it the Frost Death Knight raises his Army", () => {
  const ARMY = 42650;
  const armies = (rules: OwnRule[]) => {
    const { world, systems } = fight(book("deathwhisper", rules));
    until(world, systems, 1);
    return world.events.filter((e) => e.e === "spell" && e.spell === ARMY).map((e) => world.units[(e as { unit: number }).unit]!.name);
  };
  const hold = (over: Partial<OwnRule> = {}): OwnRule => ({ id: "no-army", when: [], slots: ["mt", "melee"], do: { hold: ARMY }, ...over });
  const free = armies([]);
  assert.ok(free.includes("Kalexand") && free.includes("Valdris"), free.join(", "));
  assert.deepEqual(armies([hold()]), []);
  assert.deepEqual(armies([hold({ slots: ["melee"] })]), ["Valdris"]);
  assert.deepEqual(armies([hold({ size: 25 })]), free, "not this mode's rule");
  assert.throws(() => checkOwnRules(book("deathwhisper", [hold({ do: { hold: "army" as never } })])), /a spell to leave out is a spell id/);
});

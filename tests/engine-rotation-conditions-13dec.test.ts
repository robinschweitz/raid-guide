// The rotation conditions and decider rules added with the bot rotations of 13 Dec 2026 (Wowhead's guides, checked against Rising Gods
// logs with tools/rotation-check.ts): energy, combo points and rage; "buff came onto me after another buff" (Balance's eclipse order);
// an auto-repeat spell already held at the target is passed over (PB HunterActions.cpp l.62–75). Every registered rotation file loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, evaluate, loadRotation, RotationError, type ResolvedRotation } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { ROTATIONS, ROTATION_FILES } from "../src/engine/rotations.ts";

const WRATH = 48461, STARFIRE = 48465, LUNAR = 48518, SOLAR = 48517, AUTO_SHOT = 75, STEADY = 49052;
const tables = {
  kits: { "druid:ranged": [WRATH, STARFIRE], "hunter:hunter": [AUTO_SHOT, STEADY] },
  names: { "druid:ranged": { wrath: WRATH, starfire: STARFIRE, lunarEclipse: LUNAR, solarEclipse: SOLAR }, "hunter:hunter": { autoShot: AUTO_SHOT, steadyShot: STEADY } },
};
const source = { site: "s", title: "t", url: "u", read: "2026-12-13" };
const withCond = (c: unknown) => ({ spec: "druid:ranged", source, entries: [{ id: "a", cast: "starfire", when: [c] }] });
const view = (v: Partial<CasterView>) => v as unknown as CasterView;

test("loadRotation: energyAtLeast, energyBelow, comboAtLeast and rageAtLeast load as their kinds", () => {
  for (const [key, kind] of [["energyAtLeast", "energyAtLeast"], ["energyBelow", "energyBelow"], ["comboAtLeast", "comboAtLeast"], ["rageAtLeast", "rageAtLeast"]] as const) {
    const r = loadRotation(withCond({ [key]: 3 }), tables);
    assert.equal(r.entries[0]!.when[0]!.kind, kind);
  }
});

test("evaluate: energy and combo points read as held; rage in tenths (the server's 1000 for 100 rage) against whole points", () => {
  assert.deepEqual(evaluate(view({ energy: 40 }), { kind: "energyAtLeast", spell: 0, arg: 40 } as never), { holds: true, value: 40 });
  assert.deepEqual(evaluate(view({ energy: 39 }), { kind: "energyAtLeast", spell: 0, arg: 40 } as never), { holds: false, value: 39 });
  assert.deepEqual(evaluate(view({ energy: 20 }), { kind: "energyBelow", spell: 0, arg: 25 } as never), { holds: true, value: 20 });
  assert.deepEqual(evaluate(view({ combo: 5 }), { kind: "comboAtLeast", spell: 0, arg: 5 } as never), { holds: true, value: 5 });
  assert.deepEqual(evaluate(view({ rage: 400 }), { kind: "rageAtLeast", spell: 0, arg: 40 } as never), { holds: true, value: 40 });
  assert.deepEqual(evaluate(view({ rage: 390 }), { kind: "rageAtLeast", spell: 0, arg: 40 } as never), { holds: false, value: 39 });
  assert.deepEqual(evaluate(view({}), { kind: "energyAtLeast", spell: 0, arg: 1 } as never), { holds: false, value: null }, "no energy: not held");
});

test("loadRotation: { buff, after } names two spells; an unknown second name is a spell problem", () => {
  const r = loadRotation(withCond({ buff: "lunarEclipse", after: "solarEclipse" }), tables);
  assert.deepEqual(r.entries[0]!.when, [{ kind: "buffAfter", spell: LUNAR, arg: true, other: SOLAR }]);
  assert.throws(() => loadRotation(withCond({ buff: "lunarEclipse", after: "nothing" }), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "spell");
});

test("evaluate buffAfter: holds when the first buff was gained later than the second, or the second never was", () => {
  const cond = { kind: "buffAfter" as const, spell: LUNAR, arg: true, other: SOLAR };
  assert.deepEqual(evaluate(view({ gained: { [LUNAR]: 5000, [SOLAR]: 2000 } }), cond), { holds: true, value: true });
  assert.deepEqual(evaluate(view({ gained: { [LUNAR]: 2000, [SOLAR]: 5000 } }), cond), { holds: false, value: false });
  assert.deepEqual(evaluate(view({ gained: { [LUNAR]: 2000 } }), cond), { holds: true, value: true });
  assert.deepEqual(evaluate(view({ gained: {} }), cond), { holds: false, value: false }, "never gained");
});

test("decide passes over an auto-repeat spell already aimed at the target and takes the next entry", () => {
  const rot: ResolvedRotation = loadRotation({ spec: "hunter:hunter", source, entries: [{ id: "auto", cast: "autoShot" }, { id: "steady", cast: "steadyShot" }] }, tables);
  const base = { unit: 1, target: 9, castable: { [AUTO_SHOT]: null, [STEADY]: null }, nextMelee: null, attacking: null, threatHeld: [] };
  const held = decide(view({ ...base, autoRepeat: { spell: AUTO_SHOT, target: 9 } }), rot);
  assert.equal(held.entry, "steady");
  assert.deepEqual(held.above[0], { entry: "auto", queued: true });
  assert.equal(decide(view({ ...base, autoRepeat: { spell: AUTO_SHOT, target: 7 } }), rot).entry, "auto", "aimed at another target: cast again");
  assert.equal(decide(view({ ...base, autoRepeat: null }), rot).entry, "auto", "not shooting: start it");
});

test("every rotation of 13 Dec 2026 is registered from its file", () => {
  for (const [spec, file] of ([["warlock:ranged", "affliction-warlock"], ["hunter:hunter", "marksmanship-hunter"], ["deathknight:melee", "frost-dk"], ["druid:ranged", "balance-druid"],
    ["priest:ranged", "shadow-priest"], ["shaman:ranged", "elemental-shaman"], ["shaman:melee", "enhancement-shaman"], ["paladin:melee", "ret-paladin"], ["paladin:healer", "holy-paladin"]] as [string, string][])) {
    assert.ok(ROTATIONS[spec], `${spec} registered`);
    assert.equal(ROTATION_FILES[spec], file);
  }
});

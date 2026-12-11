// S3c1 Task 7: the Restoration Druid's rotation (server/rotations/resto-druid.json, Wowhead's guide) over hand-built views, both profiles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, loadRotation, type EntryTarget } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";

const rotation = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/resto-druid.json", "utf8")));
const HT = 48378, REJUV = 48441, REGROWTH = 48443, LB = 48451, SM = 18562, INNERVATE = 29166, NOURISH = 50464, WG = 53251, TRANQ = 48447, NS = 17116, BARK = 22812, RC = 2782, CC = 16870;
const MT = 1, PICK = 2, ME = 4, CURSED = 7;
const free = (): Record<number, CastRefusal | null> => Object.fromEntries(rotation.spells.map((s) => [s, null]));
function view(target: number | null, over: Partial<CasterView> = {}): CasterView {
  return { at: 0, unit: ME, target, targetHp: 100, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 30000, maxMana: 30000,
    moving: false, runes: null, runicPower: 0, maxRunicPower: 0, casting: null, missiles: [], queued: [], castable: free(), attacking: null, nextMelee: null, lastGcd: null, targetInMelee: true, ...over };
}
type Over = { heal?: Partial<CasterView>; mt?: Partial<CasterView>; self?: Partial<CasterView>; cure?: Partial<CasterView>; all?: Partial<CasterView> };
/**
 * The views by target. The main tank holds my Rejuvenation and Regrowth unless `mt` says otherwise; nobody is cursed unless `cure` is
 * given (then member 7 is; without it Remove Curse is refused for its target); `all` goes into every view (my buffs, mana, refusals, the
 * pool's health).
 */
function views(o: Over = {}) {
  const mine = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  return (kind: EntryTarget): CasterView =>
    kind === "heal" ? view(PICK, { targetHp: 90, ...o.all, ...o.heal })
      : kind === "mainTank" ? view(MT, { debuffs: mine, ...o.all, ...o.mt })
        : kind === "cure" ? (o.cure ? view(CURSED, { ...o.all, ...o.cure }) : view(null, { ...o.all, castable: { ...(o.all?.castable ?? free()), [RC]: "target" } }))
          : view(ME, { targetHp: 100, ...o.all, ...o.self });
}
const refused = (ids: number[], why: CastRefusal = "cooldown") => ({ castable: { ...free(), ...Object.fromEntries(ids.map((id) => [id, why])) } });

test("the file loads: its source is Wowhead's guide (Frankensteak, 2022-11-21, read 2026-11-30); notes in both languages", () => {
  const raw = JSON.parse(readFileSync("tests/golden/server/rotations/resto-druid.json", "utf8"));
  const sources = Array.isArray(raw.source) ? raw.source : [raw.source];
  assert.equal(sources[0].author, "Frankensteak");
  assert.equal(sources[0].updated, "2022-11-21");
  assert.equal(sources[0].read, "2026-11-30");
  assert.ok(rotation.profiled);
  assert.deepEqual(rotation.cureTypes, [2]);
});

for (const profile of ["raid", "tank"] as const) {
  test(`${profile}: Nature's Swiftness up: Healing Touch at the pick, before a curse`, () => {
    assert.deepEqual(decide(views({ all: { buffs: [{ spell: NS, remains: null, stacks: 1 }] }, heal: { targetHp: 30 }, cure: {} }), rotation, profile).intent, { spell: HT, target: PICK });
  });
  test(`${profile}: a cursed member: Remove Curse at him, above Swiftmend (PB 57 over 34)`, () => {
    assert.deepEqual(decide(views({ heal: { targetHp: 40 }, cure: {} }), rotation, profile).intent, { spell: RC, target: CURSED });
  });
  test(`${profile}: the pick below 45 %: Swiftmend`, () => {
    assert.equal(decide(views({ heal: { targetHp: 40 } }), rotation, profile).intent?.spell, SM);
  });
  test(`${profile}: below 25 % with Swiftmend down: Nature's Swiftness`, () => {
    assert.equal(decide(views({ heal: { targetHp: 20 }, all: refused([SM]) }), rotation, profile).intent?.spell, NS);
  });
  test(`${profile}: my mana below 40 %: Innervate on me`, () => {
    assert.deepEqual(decide(views({ all: { mana: 10000 } }), rotation, profile).intent, { spell: INNERVATE, target: ME });
  });
  test(`${profile}: my health below 85 %: Barkskin`, () => {
    assert.equal(decide(views({ all: { hp: 80 } }), rotation, profile).intent?.spell, BARK);
  });
  test(`${profile}: the main tank without my Rejuvenation: Rejuvenation at him`, () => {
    assert.deepEqual(decide(views({ mt: { debuffs: [{ spell: REGROWTH, remains: 20000, stacks: 1 }] } }), rotation, profile).intent, { spell: REJUV, target: MT });
  });
  test(`${profile}: Tranquility is off`, () => {
    assert.ok(rotation.entries.find((e) => e.spell === TRANQ)!.off);
  });
}

test("raid: three pool members at or below 85 %: Wild Growth; one alone: not (Rejuvenation on the hurt instead); nobody hurt: nothing", () => {
  assert.equal(decide(views({ heal: { targetHp: 80 }, all: { poolHp: [80, 85, 70, 100] } }), rotation, "raid").intent?.spell, WG);
  assert.equal(decide(views({ heal: { targetHp: 80 }, all: { poolHp: [80, 100, 100] } }), rotation, "raid").intent?.spell, REJUV);
  const none = decide(views({ heal: { target: null, targetHp: null, ...refused([REJUV, REGROWTH, NOURISH, WG, SM, HT], "target") } }), rotation, "raid");
  assert.equal(none.intent, null);
});

test("raid: the pick below 45 % without my Regrowth comes before Lifebloom on Clearcasting (Swiftmend and Wild Growth down)", () => {
  const cc = { buffs: [{ spell: CC, remains: 10000, stacks: 1 }] };
  assert.equal(decide(views({ heal: { targetHp: 40 }, all: { ...cc, ...refused([SM, WG]) } }), rotation, "raid").intent?.spell, REGROWTH);
});

test("raid: Clearcasting: Lifebloom at the main tank, before Rejuvenation and Nourish", () => {
  assert.deepEqual(decide(views({ heal: { targetHp: 80 }, all: { buffs: [{ spell: CC, remains: 10000, stacks: 1 }] } }), rotation, "raid").intent, { spell: LB, target: MT });
});

test("raid: the pick at 90 % without my Rejuvenation: Rejuvenation; with it: nothing (Nourish only below 85 %)", () => {
  assert.equal(decide(views(), rotation, "raid").intent?.spell, REJUV);
  assert.equal(decide(views({ heal: { debuffs: [{ spell: REJUV, remains: 12000, stacks: 1 }] } }), rotation, "raid").intent, null);
});

test("tank: the main tank below 65 % with fewer than 3 Lifeblooms: Lifebloom at him; 3 stacks ending within 2 s: refreshed", () => {
  const mine = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  assert.deepEqual(decide(views({ mt: { targetHp: 60, debuffs: [...mine, { spell: LB, remains: 5000, stacks: 2 }] } }), rotation, "tank").intent, { spell: LB, target: MT });
  assert.deepEqual(decide(views({ mt: { targetHp: 90, debuffs: [...mine, { spell: LB, remains: 1500, stacks: 3 }] } }), rotation, "tank").intent, { spell: LB, target: MT });
});

test("tank: the main tank without my Regrowth: Regrowth at him", () => {
  assert.deepEqual(decide(views({ mt: { debuffs: [{ spell: REJUV, remains: 12000, stacks: 1 }] } }), rotation, "tank").intent, { spell: REGROWTH, target: MT });
});

test("tank: the pick without my Regrowth: Regrowth before Rejuvenation; the pick below 85 %: Wild Growth without a count", () => {
  assert.deepEqual(decide(views({ heal: { targetHp: 90 } }), rotation, "tank").intent, { spell: REGROWTH, target: PICK });
  const hots = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  assert.equal(decide(views({ heal: { targetHp: 80, debuffs: hots } }), rotation, "tank").intent?.spell, WG);
});

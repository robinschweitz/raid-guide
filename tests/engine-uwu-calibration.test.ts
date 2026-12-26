// The bosses' melee DamageModifier on Rising Gods, calibrated from the uwu-logs fixtures without a guessed tank armour
// (tools/uwu-calibrate.ts: a tank's share of a physical hit from Saurfang's Blood Nova that evening) [Fable, 13 Dec 2026].

import { test } from "node:test";
import assert from "node:assert/strict";
import { beastEstimates, bloodPower, calibrate, loadFixtures, median, rawHit, replaces, tankShares, tanks } from "../tools/uwu-calibrate.ts";
import { meleeModifier } from "../src/engine/bosses/deathwhisper/script.ts";
import { MARROWGAR, RISING_GODS as MARROWGAR_RG } from "../src/engine/bosses/marrowgar/script.ts";
import { beastModifier, SAURFANG, RISING_GODS as SAURFANG_RG } from "../src/engine/bosses/saurfang/script.ts";
import { CULTIST, DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { FESTERGUT } from "../src/engine/bosses/festergut/script.ts";
import { ROTFACE } from "../src/engine/bosses/rotface/script.ts";
import { PUTRICIDE } from "../src/engine/bosses/putricide/script.ts";
import { COUNCIL } from "../src/engine/bosses/council/script.ts";
import { meleeModifier as modifierOf } from "../src/engine/bosses/risingGodsMelee.ts";
import type { World } from "../src/engine/types.ts";

const fixtures = loadFixtures();
const saurfang = fixtures.filter((f) => f.source.boss === "deathbringer-saurfang");
const NOVA = new Set([72380, 72438, 72439, 72440]);

test("Blood Power rebuilt from the log is 94–100 at every Mark in most kills (the rebuild the calibration divides by)", () => {
  const whole = saurfang.filter((f) => bloodPower(f).whole).length;
  assert.ok(saurfang.length >= 40 && whole / saurfang.length >= 0.75, `${whole} of ${saurfang.length}`);
});

test("Blood Nova is Spell.dbc's on Rising Gods: a mage takes about 0.6–0.8 of it, a tank 0.15–0.35", () => {
  const mage: number[] = [];
  for (const f of saurfang) {
    const { at, whole } = bloodPower(f), t = tanks(f), cls = new Map(f.players.map((p) => [p.id, p.cls]));
    for (const e of f.events) {
      if (!NOVA.has(e[4]) || t.has(e[3]) || cls.get(e[3]) !== "mage" || e[0] < 0 || (!whole && e[0] > 40500)) continue;
      const raw = rawHit(e);
      if (raw !== null) mage.push(raw / ((f.source.mode.startsWith("25") ? 10000 : 8000) * (1 + at.get(e)! / 100)));
    }
  }
  assert.ok(mage.length > 50 && median(mage) > 0.6 && median(mage) < 0.8, `mage ${median(mage).toFixed(3)} (${mage.length})`);
  const shares = [...tankShares(fixtures).values()].flatMap((m) => [...m.values()].map((s) => s.share));
  assert.ok(shares.length >= 30 && median(shares) > 0.15 && median(shares) < 0.35, `tanks ${median(shares).toFixed(3)} (${shares.length})`);
});

/** The bosses whose modifiers come from many tanks at the raids' median share (risingGodsMelee.ts): the tool sees few of those tanks directly. */
const LATER: Record<string, readonly [string, Record<World["difficulty"], number>]> = {
  Festergut: ["festergut", FESTERGUT.damageModifier], Rotface: ["rotface", ROTFACE.damageModifier], Putricide: ["putricide", PUTRICIDE.damageModifier],
  Valanar: ["council", COUNCIL.damageModifier], Taldaram: ["council", COUNCIL.damageModifier],
};

test("the later bosses' modifiers lie within 15 % of what the tool sees directly", () => {
  const seen = calibrate(fixtures).filter((e) => LATER[e.kind]);
  assert.ok(seen.length >= 5, String(seen.length));
  for (const e of seen) {
    const [boss, database] = LATER[e.kind]!, world = { profile: "rising-gods", difficulty: e.mode.toLowerCase() } as World;
    const ours = modifierOf(world, boss, database);
    assert.ok(Math.abs(ours / e.modifier - 1) < 0.15, `${e.kind} ${e.mode}: engine ${ours}, seen ${e.modifier.toFixed(1)}`);
  }
});

test("every Rising Gods modifier is its calibration (3 tanks, 10 swings, AzerothCore's outside their medians), or keeps AzerothCore's", () => {
  const modes: Record<string, World["difficulty"]> = { "10N": "10n", "25N": "25n", "10H": "10h", "25H": "25h" };
  const engine = (boss: string, kind: string, d: World["difficulty"]): [number, number] => {
    if (boss === "lord-marrowgar") return [(MARROWGAR_RG.damageModifier as Partial<Record<string, number>>)[d] ?? MARROWGAR.damageModifier[d], MARROWGAR.damageModifier[d]];
    if (boss === "deathbringer-saurfang") return [SAURFANG_RG.damageModifier[d], SAURFANG.damageModifier[d]];
    const weapon = kind === "Deathwhisper" ? DEATHWHISPER.weapon : CULTIST[kind]!.weapon, k = kind === "Deathwhisper" ? undefined : kind;
    const world = (profile: World["profile"]) => ({ profile, difficulty: d }) as World;
    return [meleeModifier(world("rising-gods"), weapon, k), meleeModifier(world("azerothcore"), weapon, k)];
  };
  const seen: string[] = [];
  for (const e of calibrate(fixtures)) {
    // The Deformed Fanatic takes the Fanatic's (too few swings of its own: 6 in three modes, each the Fanatic's).
    if (e.kind === "deformedFanatic" || LATER[e.kind]) continue;
    const [rg, ac] = engine(e.boss, e.kind, modes[e.mode]!);
    const calibrated = replaces(e, ac);
    const name = `${e.kind} ${e.mode}: engine ${rg}, AzerothCore ${ac}, seen ${e.modifier.toFixed(1)} (${e.low.toFixed(1)}–${e.high.toFixed(1)}, ${e.tanks} tanks)`;
    if (calibrated) assert.ok(Math.abs(rg - e.modifier) <= 0.05, name);
    else assert.equal(rg, ac, name);
    seen.push(name);
  }
  assert.equal(seen.length, 20, seen.join("\n"));
});

test("a Deformed Fanatic hits as a Fanatic under Dark Transformation's ×2 on Rising Gods, not AzerothCore's entry of 3 ×", () => {
  const modes = { "10N": "10n", "25N": "25n", "10H": "10h", "25H": "25h" } as const;
  const seen = calibrate(fixtures).filter((e) => e.kind === "deformedFanatic");
  assert.ok(seen.reduce((n, e) => n + e.swings, 0) >= 6);
  for (const e of seen) {
    const d = modes[e.mode as keyof typeof modes], world = { profile: "rising-gods", difficulty: d } as World;
    const fanatic = meleeModifier(world, CULTIST.fanatic!.weapon, "fanatic");
    assert.equal(meleeModifier(world, CULTIST.deformedFanatic!.weapon, "deformedFanatic"), fanatic);
    // Within 25 % of the Fanatic's: AzerothCore's entry would be 300 %.
    assert.ok(Math.abs(e.modifier / fanatic - 1) < 0.25, `${e.mode}: seen ${e.modifier.toFixed(1)}, the Fanatic ${fanatic}`);
  }
});

test("the Blood Beasts' Rising Gods modifier is its calibration (beastEstimates, the same rule), else AzerothCore's 18.4", () => {
  const modes: Record<string, World["difficulty"]> = { "10N": "10n", "25N": "25n", "10H": "10h", "25H": "25h" };
  const seen = new Map(beastEstimates(fixtures).map((e) => [e.mode, e]));
  // 10H: all but one swing on a calibrated tank lies in a Scent of Blood window or under Vindication on some beast: too few, AzerothCore's stays.
  assert.deepEqual([...seen.keys()].sort(), ["10H", "10N", "25H", "25N"]);
  assert.ok(seen.get("10H")!.swings < 3);
  for (const [mode, d] of Object.entries(modes)) {
    const e = seen.get(mode), world = (profile: World["profile"]) => ({ profile, difficulty: d }) as World;
    assert.equal(beastModifier(world("azerothcore")), SAURFANG.beast.weapon.damageModifier);
    if (e && replaces(e, SAURFANG.beast.weapon.damageModifier)) {
      assert.ok(Math.abs(beastModifier(world("rising-gods")) - e.modifier) <= 0.05, `${mode}: engine ${beastModifier(world("rising-gods"))}, seen ${e.modifier.toFixed(1)} (${e.low.toFixed(1)}–${e.high.toFixed(1)}; ${e.swings}, ${e.tanks})`);
      assert.ok(SAURFANG_RG.beastDamageModifier[d] !== undefined);
    } else assert.equal(beastModifier(world("rising-gods")), SAURFANG.beast.weapon.damageModifier, mode);
  }
  // About 2.2 times AzerothCore's in 10N, 2.6 in 25N, 5.6 in 25H.
  assert.ok(seen.get("10N")!.modifier > 2 * SAURFANG.beast.weapon.damageModifier && seen.get("25H")!.modifier > 5 * SAURFANG.beast.weapon.damageModifier);
});

// S6c1 Task 3: server/rotations/prot-paladin.json, the guide's 969 (spec "The rotation's guide" and "The rotation for S6c1"), in the lab:
// the dummy (server/playbooks/dummy.json, Durgur in its raid since Task 10); the rotation in ROTATIONS since Task 9.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { loadRotation, type ResolvedRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { Playbook } from "../src/engine/playbook.ts";

export const PROT = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")));
const SOR = 61411, HOTR = 53595, HOLY_SHIELD = 48952, SACRED_SHIELD = 53601, DIVINE_PLEA = 54428, CONSECRATION = 48819, HOW = 48806;
const WISDOM = 53408, LIGHT = 20271;
const SIXES = new Set([SOR, HOTR]);

/** The lab (Durgur in the playbook's raid); `buffs`: the playbook's raid choices. */
export function palLabRun(ms: number, opts: { buffs?: Playbook["buffs"]; rotations?: Record<string, ResolvedRotation> } = {}) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  if (opts.buffs) playbook.buffs = opts.buffs;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: opts.rotations ?? { ...ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  run(world, ms, systems);
  const casts = eventsOf(world.events, "decision").filter((d) => d.unit === durgur.id && d.spell !== undefined).map((d) => ({ spell: d.spell!, at: d.at }));
  return { world, durgur, casts };
}

test("it loads: the guide's source, the 6s carry lastCast, the AoE and pull spells are off", () => {
  assert.equal(PROT.spec, "paladin:tank");
  const raw = JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8"));
  assert.equal(raw.source.author, "WaltherLeopold");
  assert.equal(raw.source.updated, "2023-02-22");
  for (const id of ["shield-of-righteousness", "hammer-of-the-righteous"]) {
    const e = PROT.entries.find((x) => x.id === id)!;
    assert.deepEqual(e.when, [{ kind: "lastCast", spell: SOR, arg: false }, { kind: "lastCast", spell: HOTR, arg: false }]);
  }
  assert.deepEqual(PROT.entries.filter((e) => e.off).map((e) => e.id), ["avengers-shield", "holy-wrath", "exorcism"]);
  assert.equal(PROT.entries.find((e) => e.id === "judgement")!.judgement, true);
});

test("the 969 at the dummy over 90 s: no 6 follows a 6 among his GCD casts, and the 6s and 9s alternate", () => {
  const { casts } = palLabRun(90_000);
  const gcd = casts.filter((c) => c.spell !== 62124 && c.spell !== 31789 && c.spell !== 498);
  assert.ok(gcd.length >= 50, `${gcd.length} GCD casts`);
  for (let i = 1; i < gcd.length; i++) assert.ok(!(SIXES.has(gcd[i]!.spell) && SIXES.has(gcd[i - 1]!.spell)), `two 6s in a row at ${gcd[i]!.at} ms`);
  // Every 6 s spell is used about once per 6 s (its cooldown), so the 6s are about half of the casts.
  const sixes = gcd.filter((c) => SIXES.has(c.spell)).length;
  assert.ok(sixes >= 0.4 * gcd.length && sixes <= 0.5 * gcd.length + 1, `${sixes} of ${gcd.length}`);
});

test("Holy Shield is kept up; Sacred Shield on himself once (60 s with Divine Guardian); Divine Plea on cooldown", () => {
  const { casts, world, durgur } = palLabRun(90_000);
  const count = (s: number) => casts.filter((c) => c.spell === s).length;
  assert.ok(count(HOLY_SHIELD) >= 9, `${count(HOLY_SHIELD)} Holy Shields`);
  assert.equal(count(DIVINE_PLEA), 2, "at 0 s and 60 s");
  assert.ok(count(SACRED_SHIELD) >= 1 && count(SACRED_SHIELD) <= 2);
  assert.ok(count(CONSECRATION) >= 5);
  assert.ok(durgur.auras.some((a) => a.spell === HOLY_SHIELD || a.spell === 20132), "a block aura is up at the end");
  assert.ok(casterState(durgur)!.lastGcd);
  void world;
});

test("the judgement entry casts the playbook's choice: Wisdom by default, Light when the tactics choose it", () => {
  const wisdom = palLabRun(30_000).casts;
  assert.ok(wisdom.some((c) => c.spell === WISDOM) && !wisdom.some((c) => c.spell === LIGHT));
  const light = palLabRun(30_000, { buffs: { judgements: { Durgur: "light" } } }).casts;
  assert.ok(light.some((c) => c.spell === LIGHT) && !light.some((c) => c.spell === WISDOM));
});

test("Hammer of Wrath never above 20 % (the dummy stays at full health); Lay on Hands never at full health", () => {
  const { casts } = palLabRun(60_000);
  assert.ok(!casts.some((c) => c.spell === HOW || c.spell === 48788));
});

// S6c1 Task 7: the mana test's measure for Durgur (tools/healer-mana.ts generalised): his mana against his cheapest rotation spell.
test("the mana measure: Durgur's cheapest spell without a precondition, and his margin", async () => {
  const { cheapestHeal, MANA_UNITS } = await import("../tools/healer-mana.ts");
  const { durgur } = palLabRun(1000);
  const c = cheapestHeal(durgur, MANA_UNITS["Durgur"]!.cheapest);
  assert.ok(MANA_UNITS["Durgur"]!.cheapest.includes(c.spell) && c.cost > 0);
  assert.equal(c.margin, (durgur.power ?? 0) - c.cost);
});

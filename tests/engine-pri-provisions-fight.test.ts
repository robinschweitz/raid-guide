// S7c1 Task 11: the no-double-count tests in the fights [Fable, 6 Dec 2026, Q6]: one path each for Renewed Hope 63944 and Inspiration
// 15359 (a runner priest's real procs 57472 and 15363 write S5's cast list through hooks.ts provisionHooks, raidBuffs.ts l.312–319; no
// model timer, no model roll for her); FIXED_SHARE holds her three cast buffs (providers.ts). S7a2 Task 13 built the paths; these tests
// pin them in the fights with Stalorent on the runner: Marrowgar 10n and Deathwhisper 10n, seed 1, 180 s from the pull, the disc rotation
// passed as a test rotation (ROTATIONS has none until Task 13). Seed 1 holds Inspiration in both fights, so no other seed is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const DISC = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/disc-priest.json", "utf8")));
// The reference bots (tests/reference-rotations.ts) with the disc rotation under test.
const rotations = { ...REFERENCE_ROTATIONS, "priest:healer": DISC };
const RENEWED_HOPE_BUFF = 63944, INSPIRATION = 15359, PWS = 48066;
const FORTITUDE = 48162, SPIRIT = 48074, SHADOW_PROTECTION = 48170;
const SECONDS = 180;

/** One entry of her proc provisions as it appeared in a member's cast list: the member, the spell, its start and end. */
interface Seen { member: number; spell: number; at: number; until: number | undefined }

interface FightRun {
  world: World; st: Unit; builtAt: number;
  /** Every distinct 63944 / 15359 entry from her (member, spell, start) over the run, with its last seen end. */
  seen: Seen[];
  /** True once run.renewedHopeReady held an entry for her at a step. */
  timerForHer: boolean;
  /** The most entries of one spell from her in one member's list at one step. */
  mostAtOnce: number;
  /** Her death (ms) when the run killed her; the ends of her 63944 entries right after it, and the entries seen after it. */
  diedAt: number | null;
}

function fight(bossId: string, opts: { killAt?: number } = {}): FightRun {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${bossId}.json`, "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations });
  const st = inWorld(world).find((u) => u.name === "Stalorent")!;
  assert.ok(casterState(st), "Stalorent casts through the runner");
  const builtAt = world.time;
  const seen = new Map<string, Seen>();
  let timerForHer = false, mostAtOnce = 0, diedAt: number | null = null;
  const watch = () => {
    const b = world.run!.buffs!;
    if (world.run!.renewedHopeReady?.[st.id] !== undefined) timerForHer = true;
    for (const [member, list] of Object.entries(b.cast)) {
      for (const spell of [RENEWED_HOPE_BUFF, INSPIRATION]) {
        const mine = list.filter((r) => r.spell === spell && r.from === st.id);
        mostAtOnce = Math.max(mostAtOnce, mine.length);
        for (const r of mine) seen.set(`${member}:${spell}:${r.at}`, { member: Number(member), spell, at: r.at, until: r.until });
      }
    }
  };
  watch();
  while (world.combatStart === null || world.time < world.combatStart + SECONDS * 1000) {
    if (opts.killAt !== undefined && diedAt === null && world.combatStart !== null && world.time >= world.combatStart + opts.killAt) {
      kill(world, st);
      diedAt = world.time;
    }
    step(world, systems);
    watch();
  }
  return { world, st, builtAt, seen: [...seen.values()], timerForHer, mostAtOnce, diedAt };
}

const runs = new Map<string, FightRun>();
const fightOf = (bossId: string): FightRun => {
  if (!runs.has(bossId)) runs.set(bossId, fight(bossId));
  return runs.get(bossId)!;
};
const BOSSES = ["marrowgar", "deathwhisper"];

for (const bossId of BOSSES) {
  test(`${bossId}: the build: her 48162, 48074, 48170 are fixed shares (owner Stalorent, fixed: true); 63944 and 15359 are proc provisions, not fixed`, () => {
    const { world, st } = fightOf(bossId);
    const mine = world.run!.buffs!.provisions.filter((p) => p.owner === st.id);
    for (const spell of [FORTITUDE, SPIRIT, SHADOW_PROTECTION]) {
      const p = mine.find((x) => x.spell === spell);
      assert.ok(p, `${spell} provided by her`);
      assert.equal(p.fixed, true, `${spell} fixed`);
    }
    for (const spell of [RENEWED_HOPE_BUFF, INSPIRATION]) {
      const p = mine.find((x) => x.spell === spell);
      assert.ok(p, `${spell} provided by her`);
      assert.equal(p.source, "proc", `${spell} a proc provision`);
      assert.equal(p.fixed, false, `${spell} not fixed`);
    }
  });

  test(`${bossId}: no 15 s timer for her: run.renewedHopeReady has no entry for Stalorent at any step`, () => {
    assert.equal(fightOf(bossId).timerForHer, false);
  });

  test(`${bossId}: every 63944 entry from her after the build starts at a step where her PW:S 48066 landed (an aura event, source her); two starts are >= 15 s apart`, () => {
    const { world, st, builtAt, seen } = fightOf(bossId);
    // The build's entry: initRaidBuffs shields the raid before the pull (raidBuffs.ts l.359–360, spec "They are up from the pull").
    const starts = [...new Set(seen.filter((s) => s.spell === RENEWED_HOPE_BUFF && s.at !== builtAt).map((s) => s.at))].sort((a, b) => a - b);
    assert.ok(starts.length >= 2, `renewals from her PW:S: ${starts.length}`);
    // Landed: a new shield (its aura event) or one renewed on a target still holding hers, which sends no aura event (seed 1's Valdris at
    // 90.85 s on Deathwhisper: cast every ~16.6 s, a 30 s shield); her cast of it is that step's spell event (instant).
    const landed = new Set([
      ...eventsOf(world.events, "aura").filter((e) => e.on && e.spell === PWS && e.source === st.id).map((e) => e.t),
      ...eventsOf(world.events, "spell").filter((e) => e.spell === PWS && e.unit === st.id).map((e) => e.t),
    ]);
    for (const t of starts) assert.ok(landed.has(t), `63944 at ${t} without her PW:S landing then`);
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i]! - starts[i - 1]! >= 15_000, `${starts[i - 1]} → ${starts[i]}`);
  });

  test(`${bossId}: every 15359 entry from her starts at the ms of a crit heal from her on that member (heal event, crit); at least one in ${SECONDS} s`, () => {
    const { world, st, seen } = fightOf(bossId);
    const insp = seen.filter((s) => s.spell === INSPIRATION);
    assert.ok(insp.length >= 1, "at least one Inspiration");
    const crits = eventsOf(world.events, "heal").filter((e) => e.source === st.id && e.crit);
    for (const s of insp) assert.ok(crits.some((e) => e.unit === s.member && e.t === s.at), `15359 on ${s.member} at ${s.at} without a crit heal from her`);
  });

  test(`${bossId}: no model heal from her: every heal event from her names a spell (modelHeal throws for a runner healer, modelProcs.ts l.83)`, () => {
    const { world, st } = fightOf(bossId);
    const heals = eventsOf(world.events, "heal").filter((e) => e.source === st.id);
    assert.ok(heals.length > 0);
    assert.deepEqual(heals.filter((e) => !e.spell), []);
  });

  test(`${bossId}: each member's cast list holds at most one 63944 and one 15359 from her at any step`, () => {
    assert.equal(fightOf(bossId).mostAtOnce, 1);
  });
}

// Her death: unitDied (raidBuffs.ts l.401–413) gives her Renewed Hope entries their 60 s from the death [Fable, 5 Dec 2026], as for a model
// priest; the plan's wording "keep their end (start + 60 s)" read with the code: the end is the death + 60 s, and nothing renews it.
test("marrowgar: after her death (killed at 60 s): her 63944 entries end 60 s after it and are not renewed; no new 15359 from her", () => {
  const r = fight("marrowgar", { killAt: 60_000 });
  assert.ok(r.diedAt !== null && !r.st.alive);
  const after = r.seen.filter((s) => s.at > r.diedAt!);
  assert.deepEqual(after, [], "no entry from her starts after her death");
  const b = r.world.run!.buffs!;
  // The ones still listed at the end (180 s from the pull, the death at 60 s: their 60 s ran out at 120 s, the map removes them) or, if
  // still there, ended at the death + 60 s.
  for (const list of Object.values(b.cast)) for (const e of list.filter((x) => x.from === r.st.id && x.spell === RENEWED_HOPE_BUFF)) {
    assert.equal(e.until, r.diedAt! + 60_000);
  }
  const last = r.seen.filter((s) => s.spell === RENEWED_HOPE_BUFF).map((s) => s.until);
  assert.ok(last.includes(r.diedAt! + 60_000), "her entries took the death's end");
});

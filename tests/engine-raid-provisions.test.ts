// S5a3 Task 11: the raid's provisions (the provider table per member) and the received set's resolution by the stack rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { missingProvisions, raidProvisions, resolveReceived, strength } from "../src/engine/raidBuffs.ts";
import { castAmounts } from "../src/engine/character/sheet.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const world = () => buildScenario({ profile: "azerothcore", playbook: golden(), start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS }).world;
const unit = (w: ReturnType<typeof world>, name: string) => w.units.find((u) => u.name === name)!;

test("each member's provisions, with its caster's amounts; a runner's kit spells are not provisions, its uncast ones are the fixed share", () => {
  const w = world();
  const p = raidProvisions(w);
  const valdris = unit(w, "Valdris"), khaonan = unit(w, "Khaonan"), durgur = unit(w, "Durgur");
  assert.ok(p.some((x) => x.owner === valdris.id && x.spell === 53138 && x.kind === "area" && !x.fixed), "Abomination's Might, owned");
  assert.ok(p.some((x) => x.owner === valdris.id && x.spell === 57623 && x.fixed), "Horn of Winter: Valdris's fixed share");
  assert.ok(p.some((x) => x.owner === khaonan.id && x.spell === 48470 && x.fixed));
  assert.ok(p.some((x) => x.owner === khaonan.id && x.spell === 34123 && x.kind === "area" && !x.fixed), "Tree of Life's aura, owned");
  const dev = p.find((x) => x.owner === durgur.id && x.spell === 48942)!;
  assert.ok(dev.amounts[0]! > 1205, "Durgur's Devotion Aura with his Improved Devotion Aura's spell mod");
  assert.ok(!p.some((x) => x.owner === unit(w, "Almaamanar").id && x.spell === 22959), "Improved Scorch is the runner's own proc");
});

test("rule 1, an area application: the one already there stays (SA l.709–722); Valdris's own Abomination's Might refuses Trueshot Aura", () => {
  const w = world();
  const valdris = unit(w, "Valdris"), ocnan = unit(w, "Ocnan"), teresa = unit(w, "Teresa");
  const p = raidProvisions(w);
  const trueshot = p.find((x) => x.owner === ocnan.id && x.spell === 19506)!, am = p.find((x) => x.owner === valdris.id && x.spell === 53138)!;
  assert.deepEqual(resolveReceived(valdris, [{ provision: trueshot, mask: 0b11, at: 0 }], []), [], "his passive is there (1029)");
  const first = resolveReceived(teresa, [{ provision: trueshot, mask: 0b11, at: 0 }], []);
  const again = resolveReceived(teresa, [{ provision: am, mask: 0b101, at: 500 }, { provision: trueshot, mask: 0b11, at: 500 }], first);
  assert.deepEqual(again.map((r) => r.spell), [19506], "Trueshot Aura, there since 0, stays");
});

test("rule 1 or 2 between cast buffs: the newer replaces the older (U l.4742–4751): a small blessing after the Greater one (1010, same caster)", () => {
  const w = world();
  const durgur = unit(w, "Durgur"), valdris = unit(w, "Valdris");
  const p = raidProvisions(w).filter((x) => x.owner === durgur.id);
  const kings = p.find((x) => x.spell === 25898)!, sanctuary = p.find((x) => x.spell === 20911)!;
  assert.deepEqual(resolveReceived(valdris, [{ provision: kings, mask: 0b11, at: 0, seq: 0 }, { provision: sanctuary, mask: 0b1, at: 0, seq: 1 }], []).map((r) => r.spell), [20911]);
  assert.deepEqual(resolveReceived(valdris, [{ provision: sanctuary, mask: 0b1, at: 0, seq: 0 }, { provision: kings, mask: 0b11, at: 0, seq: 1 }], []).map((r) => r.spell), [25898]);
});

test("rule 3 keeps both: Tree of Life and Improved Devotion Aura (1094)", () => {
  const w = world();
  const teresa = unit(w, "Teresa"), khaonan = unit(w, "Khaonan"), durgur = unit(w, "Durgur");
  const p = raidProvisions(w);
  const tree = p.find((x) => x.owner === khaonan.id && x.spell === 34123)!, dev = p.find((x) => x.owner === durgur.id && x.spell === 48942)!, imp = p.find((x) => x.owner === durgur.id && x.spell === 63514)!;
  const got = resolveReceived(teresa, [{ provision: tree, mask: 0b1, at: 0 }, { provision: dev, mask: 0b1, at: 0 }, { provision: imp, mask: 0b1, at: 0 }], []);
  assert.deepEqual(got.map((r) => r.spell).sort((a, b) => a - b), [34123, 48942, 63514]);
});

test("the exception: the same cast buff from two providers is held from the strongest, then raid order, a fixed share last [Fable]", () => {
  const w = world();
  const teresa = unit(w, "Teresa"), yegos = unit(w, "Yegos");
  const p = raidProvisions(w).filter((x) => x.spell === 48470);
  assert.equal(p.length, 2, "Khaonan and Yegos");
  const got = resolveReceived(teresa, p.map((x) => ({ provision: x, mask: 0b111, at: 0 })), []);
  assert.equal(got.length, 1);
  // Both druids hold Improved Mark of the Wild (equal strength); Khaonan's is a runner's fixed share, so it comes last.
  assert.equal(strength(p[0]!), strength(p[1]!));
  assert.equal(got[0]!.from, yegos.id);
  // The one held stays while it is offered, even where another would come first now.
  const held = [{ ...got[0]!, from: p.find((x) => x.owner !== yegos.id)!.owner }];
  assert.equal(resolveReceived(teresa, p.map((x) => ({ provision: x, mask: 0b111, at: 500 })), held)[0]!.from, held[0]!.from);
});

test("a provision's amounts are its owner's (castAmounts): Yegos's Faerie Fire carries his Improved Faerie Fire's spell hit (the debuff's base 0)", () => {
  // The plan compared Yegos's Faerie Fire with Khaonan's; the data gives Khaonan none (Tree of Life is in Faerie Fire's StancesNot, S5a1).
  const w = world();
  const yegos = unit(w, "Yegos");
  const ff = raidProvisions(w).filter((x) => x.spell === 770);
  assert.deepEqual(ff.map((x) => x.owner), [yegos.id]);
  assert.deepEqual(ff[0]!.amounts, castAmounts(yegos.sheet!, 770));
  assert.ok(ff[0]!.amounts[2]! > 0, "Improved Faerie Fire's spell mod on effect 2 (MOD_ATTACKER_SPELL_HIT_CHANCE, base 0)");
});

test("a raid with a shaman runs; what it would bring that S5a does not build is listed, not thrown [Fable]", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).slice(0, 9), { name: "Thrall", cls: "shaman", role: "melee" }];
  const w = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS }).world;
  const thrall = unit(w, "Thrall");
  assert.doesNotThrow(() => raidProvisions(w));
  assert.ok(missingProvisions(w).some((m) => m.owner === thrall.id && m.why.startsWith("a totem")));
});

test("Improved Devotion Aura only with the same paladin's Devotion Aura, any rank (CheckAreaTarget PAL l.2146–2170)", () => {
  const w = world();
  const durgur = unit(w, "Durgur"), teresa = unit(w, "Teresa");
  const p = raidProvisions(w);
  const imp = p.find((x) => x.owner === durgur.id && x.spell === 63514)!;
  assert.deepEqual(resolveReceived(teresa, [{ provision: imp, mask: 0b1, at: 0 }], []), []);
  const dev = p.find((x) => x.owner === durgur.id && x.spell === 48942)!;
  assert.deepEqual(resolveReceived(teresa, [{ provision: dev, mask: 0b1, at: 0 }, { provision: imp, mask: 0b1, at: 0 }], []).map((r) => r.spell), [48942, 63514]);
});

test("a receiver holds only the effects that reach it: the mask is kept against the record's effects (Abomination's Might without its caster-only effect 1)", () => {
  const w = world();
  const valdris = unit(w, "Valdris"), teresa = unit(w, "Teresa");
  const am = raidProvisions(w).find((x) => x.owner === valdris.id && x.spell === 53138)!;
  assert.deepEqual(am.effects.map((e) => e.i), [0, 2]);
  const got = resolveReceived(teresa, [{ provision: am, mask: 0b101, at: 0 }], []);
  assert.equal(got[0]!.mask, 0b101, "effect 1 (an APPLY_AURA at the caster, TARGET_UNIT_CASTER) is the owner's alone");
  // Horn of Winter reaches with both effects (its agility by TargetB 56): its received mask is the record's, so none is kept.
  const horn = raidProvisions(w).find((x) => x.owner === valdris.id && x.spell === 57623)!;
  assert.equal(resolveReceived(teresa, [{ provision: horn, mask: 0b11, at: 0 }], [])[0]!.mask, undefined);
});

test("a unit's own area aura its sheet does not hold is on it first and never refused (SA l.709–722 spares the owner): Ocnan keeps Trueshot Aura", () => {
  const w = world();
  const valdris = unit(w, "Valdris"), ocnan = unit(w, "Ocnan");
  const p = raidProvisions(w);
  const trueshot = p.find((x) => x.owner === ocnan.id && x.spell === 19506)!, am = p.find((x) => x.owner === valdris.id && x.spell === 53138)!;
  const got = resolveReceived(ocnan, [{ provision: am, mask: 0b101, at: 0 }, { provision: trueshot, mask: 0b11, at: 0 }], [{ spell: 53138, from: valdris.id, since: -1000 }]);
  assert.deepEqual(got.map((r) => r.spell), [19506]);
});

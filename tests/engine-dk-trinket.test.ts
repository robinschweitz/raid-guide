// S2c1 Task 8: the ICC 10 tank trinket's proc on a taken melee hit (71576, chance 60) and Invigorated 71575's stamina held in the
// fight: UpdateMaxHealth (SS l.313) through the sheet's stamina and health parts; the health stays (SetMaxHealth U l.12069).
// Its proc entry's hit mask is 0, so a taken hit procs on NORMAL or CRITICAL only (SpellMgr's default for taken procs, procs.ts
// canSpellTriggerProcOnEvent l.94–96): a dodge, a parry or a miss never procs it. The plan expected a parried and a dodged swing
// to proc it too; the code's rule wins, and the NPC capture agrees (0 of 57 parries and 94 dodges, 87 of 148 hits).
import { test } from "node:test";
import assert from "node:assert/strict";
import { maxHealthWith } from "../src/engine/spells/stamina.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { RAID_BUFFS, SPECS } from "../src/engine/character/specs.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import { procModuleHit } from "../src/engine/spells/procs.ts";
import { defineSpellForTest, moduleSpellInfo, procOf, recordOf } from "../src/engine/spells/data.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { scripted } from "./scripted-rng.ts";
import { dkLab } from "./dk-helpers.ts";

const TRINKET = 71576, INVIGORATED = 71575;
const BONE_SLICE = 69055, COLDFLAME = 69146;

test("maxHealthWith(sheet, 0) is the sheet's maximum health for every spec", () => {
  for (const key of Object.keys(SPECS)) {
    const [cls, role] = key.split(":") as [string, never];
    for (const race of [1, 4, 6, 10]) {
      let sheet;
      try { sheet = sheetOf({ cls, role, race, icc: true }); } catch { continue; }
      assert.equal(maxHealthWith(sheet, 0), sheet.maxHealth, `${key} race ${race}`);
    }
  }
});

test("the trinket is Valdris's, its proc and its buff as the plan read them", () => {
  const { dk } = dkLab(() => null, { enable: true });
  assert.ok(dk.sheet!.auras.includes(TRINKET));
  const entry = procOf(TRINKET)!;
  assert.deepEqual([entry.procFlags, entry.chance, entry.hitMask, entry.cooldown], [40, 60, 0, 0]);
  const buff = recordOf(INVIGORATED)!;
  assert.deepEqual(buff.effects.map((e) => [e.aura, e.misc, e.points]), [[29, 2, 24]]);
});

test("one stack of 24 stamina: the maximum health from the sheet's parts, the health unchanged", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  dk.hp = dk.maxHp - 5000;
  const hpBefore = dk.hp;
  const expected = maxHealthWith(dk.sheet!, 24);
  // 24 stamina at TOTAL_VALUE, then the stamina's TOTAL_PCT (Frost Presence's 61261, Kings): 10 health a point.
  const s = dk.sheet!.staminaParts;
  const stamina = (extra: number) => Math.trunc(((s.create + s.base) * s.basePct + s.total + extra) * s.totalPct);
  assert.ok(s.totalPct > 1);
  castTriggered(world, dk, dk, INVIGORATED, 0);
  const aura = dk.auras.find((a) => a.spell === INVIGORATED)!;
  assert.ok(aura.since !== undefined, "a runner aura");
  assert.equal(dk.maxHp, expected);
  assert.equal(dk.maxHp - dk.sheet!.maxHealth, 10 * (stamina(24) - stamina(0)));
  assert.equal(dk.hp, hpBefore);
});

test("ten stacks, then its end: the maximum back to the sheet's, the health clamped", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  for (let k = 1; k <= 12; k++) {
    castTriggered(world, dk, dk, INVIGORATED, k * 100);
    const stacks = Math.min(k, 10);
    assert.equal(dk.auras.find((a) => a.spell === INVIGORATED)!.stacks, stacks);
    assert.equal(dk.maxHp, maxHealthWith(dk.sheet!, 24 * stacks), `${k} applications`);
  }
  dk.hp = dk.maxHp;
  removeAuraEntry(world, dk, dk.auras.find((a) => a.spell === INVIGORATED)!, "expire", 5000);
  assert.equal(dk.maxHp, dk.sheet!.maxHealth);
  assert.equal(dk.hp, dk.maxHp, "cut to the lower maximum");
});

test("a restack at full health: the moment without it cuts the health, the new maximum leaves it there (AuraEffect::ChangeAmount SAE l.713–745)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  castTriggered(world, dk, dk, INVIGORATED, 0);
  dk.hp = dk.maxHp;
  castTriggered(world, dk, dk, INVIGORATED, 100);
  assert.equal(dk.maxHp, maxHealthWith(dk.sheet!, 48));
  assert.equal(dk.hp, dk.sheet!.maxHealth, "the maximum without Invigorated, for that moment");
});

test("a creature's hit at Valdris procs it about 60 % of the time; a dodge, a parry or a miss never (n = 3 000 swings)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, seed: 7 });
  const by = { hit: { n: 0, procs: 0 }, avoided: { n: 0, procs: 0 } };
  for (let k = 0; k < 3000; k++) {
    const at = 1000 + k * 100;
    world.time = at;
    dk.hp = dk.maxHp;
    const before = dk.auras.find((a) => a.spell === INVIGORATED)?.until;
    const r = creatureSwing(world, dummy, dk, 1, at);
    const after = dk.auras.find((a) => a.spell === INVIGORATED)?.until;
    const procced = after !== undefined && after !== before;
    const side = r.outcome === "normal" || r.outcome === "crit" || r.outcome === "crushing" ? by.hit : by.avoided;
    side.n++;
    if (procced) side.procs++;
  }
  assert.equal(by.avoided.procs, 0, "no proc on a dodge, parry or miss");
  // A coarse check (the owner, 23 Nov 2026): a 5 sigma binomial band around 60 %.
  const p = by.hit.procs / by.hit.n, sigma = Math.sqrt(0.6 * 0.4 / by.hit.n);
  assert.ok(by.hit.n > 1000 && by.avoided.n > 300, `hits ${by.hit.n}, avoided ${by.avoided.n}`);
  assert.ok(Math.abs(p - 0.6) < 5 * sigma, `the proc rate ${p} over ${by.hit.n} hits`);
});

test("a module's melee spell hit procs it (TAKEN_SPELL_MELEE_DMG_CLASS); a DoT tick never (no TAKEN_PERIODIC in its flags)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.rng = scripted(new Array(40).fill(0));
  procModuleHit(world, dummy, dk, moduleSpellInfo(COLDFLAME), { damage: 1000, absorbed: 0, periodic: true }, 0);
  assert.ok(!dk.auras.some((a) => a.spell === INVIGORATED), "a periodic tick");
  procModuleHit(world, dummy, dk, moduleSpellInfo(BONE_SLICE), { damage: 1000, absorbed: 0, periodic: false, result: "hit" }, 0);
  assert.ok(dk.auras.some((a) => a.spell === INVIGORATED), "Bone Slice's hit with the roll's yes");
});

test("maxHealthWith is the sheet's own computation with Invigorated's stacks as a buff (a test layer of 71575), 1 to 10 stacks", () => {
  const input = { cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false } as const;
  const base = sheetOf(input);
  for (let stacks = 1; stacks <= 10; stacks++) {
    const record = structuredClone(recordOf(INVIGORATED)!);
    record.effects = record.effects.map((e) => ({ ...e, points: e.points * stacks }));
    const undo = defineSpellForTest(INVIGORATED, record);
    let layered;
    try { layered = sheetOf({ ...input, buffs: [...RAID_BUFFS, INVIGORATED] }); } finally { undo(); }
    assert.equal(maxHealthWith(base, 24 * stacks), layered.maxHealth, `${stacks} stacks`);
  }
});

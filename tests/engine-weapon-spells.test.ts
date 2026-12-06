import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { unitRng } from "../src/engine/rng.ts";
import { totalAttackPower, weaponDamageRange } from "../src/engine/character/sheet.ts";
import { bonusOf, defineSpellForTest, POWER, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { isSpellBlocked, meleeSpellCritChance, meleeSpellHit, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const BLOOD_STRIKE = 49930;

/** Blood Strike as a spender of 40 runic power (PowerType 6, ManaCost 400) without runes. */
const spender = (r: SpellRecord): SpellRecord => { const { runeCost: _runes, ...cast } = r.cast!; return { ...r, cast: { ...cast, powerType: POWER.RUNIC_POWER, manaCost: 400 } }; };

/** A made-up spell on Blood Strike's record (its cost, attributes or school changed): the rules under test stay AzerothCore's. */
function variant(t: TestContext, id: number, change: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(BLOOD_STRIKE)!))));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}

test("Blood Strike's launch damage: urand of the normalized range (AP / 14 × 3.3), + 764 × TOTAL_PCT, × 40 %, the DAMAGE spell mods (SE l.3543–3887)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE), w = dk.sheet!.mainHand!;
  const [min, max] = weaponDamageRange(dk.sheet!, w, f(3.3), true);
  const fixed = Math.trunc(f(764 * w.totalPct));
  const of = (weapon: number) => Math.trunc(applyModF(dk, s, OP.DAMAGE, f(Math.trunc(f(f((weapon + fixed) * 40) / 100)))));
  const rng = unitRng(world, dk);
  for (let i = 0; i < 300; i++) {
    const d = weaponEffectDamage(world, dk, dummy, s, { spell: s.id, applied: [] }, rng);
    assert.ok(d >= of(Math.trunc(min)) && d <= of(Math.trunc(max)), `${d} in ${of(Math.trunc(min))}–${of(Math.trunc(max))}`);
  }
});

test("MeleeSpellHitResult: miss, dodge and parry from one roll, never a glancing blow or a block; from behind no parry", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.sheet = { ...dk.sheet!, meleeHit: 0, meleeExpertise: [0, 0] };
  const s = spellInfo(BLOOD_STRIKE), rng = unitRng(world, dk);
  const count = (n: number) => {
    const c: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const r = meleeSpellHit(world, rng, dk, dummy, s); c[r] = (c[r] ?? 0) + 1; }
    return c;
  };
  const front = count(20_000);
  assert.deepEqual(Object.keys(front).sort(), ["dodge", "hit", "miss", "parry"]);
  // Miss 8 %; dodge 585 − (−15) × 4 = 645; parry 1340 + 60 = 1400 (U l.3378–3510).
  assert.ok(Math.abs(front.miss! / 20_000 - 0.08) < 0.01 && Math.abs(front.dodge! / 20_000 - 0.0645) < 0.01 && Math.abs(front.parry! / 20_000 - 0.14) < 0.01, JSON.stringify(front));
  dummy.facing = 0;
  assert.equal(count(5000).parry ?? 0, 0);
});

test("isSpellBlocked: a creature's 5 % + (400 − 415) × 0.04 = 4.4 %, its own roll (U l.3305–3329)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE), rng = unitRng(world, dk);
  let blocked = 0;
  for (let i = 0; i < 20_000; i++) if (isSpellBlocked(world, rng, dk, dummy, s)) blocked++;
  assert.ok(Math.abs(blocked / 20_000 - 0.044) < 0.006, `${blocked}`);
});

test("the melee spell's crit: PLAYER_CRIT_PERCENTAGE + school crit, the CRITICAL_CHANCE mods, less 4.8 % against the +3 (U l.8892–9198)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE);
  const done = applyModF(dk, s, OP.CRITICAL_CHANCE, f(dk.sheet!.meleeCrit));
  assert.equal(meleeSpellCritChance(world, dk, dummy, s), f(done - f(f(15 * f(0.12)) + 3)));
});

test("the AP coefficient: spell_bonus_data's ap_bonus × the total attack power, int32, before the done percent (U l.8665–8673)", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  // A frost-school spell of family 15 with Icy Touch's row (ap_bonus 0.1) and one without a coefficient.
  const fireball = recordOf(42833)!;
  for (const [id, ap] of [[990801, 0.1], [990802, 0]] as const) {
    t.after(defineSpellForTest(id, { ...fireball, family: 15, familyFlags: [0, 0, 0], school: 16 } as SpellRecord, undefined, { direct: 0, dot: 0, ap, apDot: 0 }));
  }
  const share = Math.trunc(f(f(f(0.1 * 1) * 1) * totalAttackPower(dk.sheet!)));
  // Black Ice 49661 (MOD_DAMAGE_PERCENT_DONE +4, frost and shadow) is the premade's only frost done percent.
  const done = f(1 + f(f(4) / 100));
  assert.equal(damageDone(world, dk, dummy, spellInfo(990801), 0, 1000, "direct"), Math.trunc(applyModF(dk, spellInfo(990801), OP.DAMAGE, f(f(1000 + share) * done))));
  assert.equal(damageDone(world, dk, dummy, spellInfo(990802), 0, 1000, "direct"), Math.trunc(applyModF(dk, spellInfo(990802), OP.DAMAGE, f(1000 * done))));
  assert.equal(bonusOf(990801)!.ap, 0.1);
});

test("Blood Strike through the runner: one blood rune and 10 runic power on a hit; avoided, its rune on 1 500 ms and nothing gained (S l.5504–5534)", () => {
  const seen = { hit: false, avoided: false };
  for (let seed = 1; seed <= 60 && !(seen.hit && seen.avoided); seed++) {
    let cast = false;
    const { world, dk, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: BLOOD_STRIKE, target: u.target! })), { seed, enable: true });
    run(world, 100, systems);
    const rune = casterState(dk)!.runes!.runes[0]!;
    const avoided = eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE && e.unit === dummy.id);
    if (avoided) { seen.avoided = true; assert.deepEqual([rune.readyAt, dk.power], [1500, 0]); }
    else { seen.hit = true; assert.deepEqual([rune.readyAt, dk.power], [10_000, 100]); assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === BLOOD_STRIKE)); }
  }
  assert.ok(seen.hit && seen.avoided, "60 seeds give both a hit and an avoided Blood Strike");
});

test("the training dummy logs Blood Strike's full damage and takes no damage threat from it, only the spell's SpellLevel 80 (HandleThreatSpells S l.5808–5811, S2c1 Task 5); a creature without keepsHealth takes the damage's threat too (U l.1002, l.1144–1157, l.1277–1280)", () => {
  for (const keeps of [true, false]) {
    let found = false;
    for (let seed = 1; seed <= 30 && !found; seed++) {
      let cast = false;
      const { world, dk, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: BLOOD_STRIKE, target: u.target! })), { seed, enable: true });
      // The other case: the dummy's creature data on a unit that does not keep its health.
      const target = keeps ? dummy : addUnit(world, { kind: "boss", name: "Target", level: 83, pos: { x: 3, y: 0 }, facing: Math.PI, combatReach: 2.5, maxHp: 1_000_000_000 });
      dk.target = target.id;
      run(world, 100, systems);
      const hit = eventsOf(world.events, "damage").find((e) => e.spell === BLOOD_STRIKE && e.unit === target.id);
      if (!hit || hit.amount <= 0) continue;
      found = true;
      assert.equal(target.hp, keeps ? target.maxHp : target.maxHp - hit.amount);
      if (keeps) assert.equal(target.threat[dk.id], 80);
      else assert.ok(target.threat[dk.id]! >= hit.amount, `threat ${target.threat[dk.id]} for ${hit.amount}`);
    }
    assert.ok(found, `a Blood Strike hit (keepsHealth ${keeps})`);
  }
});

test("the power check by type: a rune spell refused without its rune, a runic-power spell without its power (CheckPower S l.7444–7490)", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  variant(t, 990803, spender);
  for (const r of casterState(dk)!.runes!.runes) if (r.base === 0) r.readyAt = 5000;
  assert.equal(canCast(world, dk, { spell: BLOOD_STRIKE, target: dummy.id }, 0), "runes");
  assert.equal(canCast(world, dk, { spell: 990803, target: dummy.id }, 0), "runicPower");
  dk.power = 400;
  assert.equal(canCast(world, dk, { spell: 990803, target: dummy.id }, 0), null);
});

test("a runic-power spell: its cost on a hit; avoided, irand(0, cost / 4) (S l.5560–5563)", (t) => {
  variant(t, 990804, spender);
  const seen = { hit: false, avoided: false };
  for (let seed = 1; seed <= 60 && !(seen.hit && seen.avoided); seed++) {
    let cast = false;
    const { world, dk, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: 990804, target: u.target! })), { seed, enable: true });
    dk.power = 1000;
    run(world, 100, systems);
    const avoided = eventsOf(world.events, "miss").some((e) => e.spell === 990804 && e.unit === dummy.id);
    if (avoided) { seen.avoided = true; assert.ok(dk.power! >= 900 && dk.power! <= 1000, `${dk.power}`); }
    else { seen.hit = true; assert.equal(dk.power, 600); }
  }
  assert.ok(seen.hit && seen.avoided);
});

# Protection Paladin S6a, part 2 (the other damage spells, taunts, mana, absorbs, items) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal, architecture, tech stack and rules:** these are in `docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md`, which holds
Tasks 1–6. Read its header first. Every rule there applies here unchanged:
- do not commit; stage only the files named;
- golden stays identical after every task;
- the code wins over this plan;
- `node tools/character-data.ts` after any change to KITS, SPECS, SCRIPT_CASTS or the tool.

This file holds:
- Task 7: Consecration, Avenger's Shield, Exorcism, Holy Wrath, Hammer of Wrath;
- Task 8: the taunts;
- Task 9: mana;
- Task 10: the absorbs, the split and Lay on Hands;
- Task 11: the items, the glyphs, the full premade;
- the self-review and the handover to S6b and S6c1.

---

### Task 7: The remaining damage spells

Five spells join the kit:
- **Consecration 48819:** a dynamic object, as Death and Decay (area.ts createArea). spell_bonus_data 48819: 0.04 of spell power,
  0.04 of attack power per tick.
- **Avenger's Shield 48827:**
  - its chain targets (EffectChainTarget) and the daze;
  - spell_bonus_data 0.07 and 0.07;
  - Shield of the Templar's silence 63529 (spell_proc −53709, update l.514: family 10, mask0 0x4000), whose immunity is the
    target's (spells/immunity.ts).
- **Exorcism 48801:** a 1.5 s cast with a 15 s cooldown, and a 100 % crit at undead and demons (U l.9079–9093, its Category 19).
- **Holy Wrath 48817:**
  - its targets by creature type (Spell.dbc TargetCreatureType; SpellInfo::CheckTargetCreatureType);
  - its stun, which the bosses' immunities refuse;
  - spell_bonus_data 0.07 and 0.07.
- **Hammer of Wrath 48806:** TargetAuraState AURA_STATE_HEALTHLESS_20_PERCENT. The aura state is set at ≤ 20 % health (U
  ModifyHealth's SetHealth: `HasAuraState` from l.<read>), and castable.ts refuses it otherwise with "aura".

spell_pal_exorcism_and_holy_wrath_damage (PAL l.713–737) is a libram's flat damage mod. The premade holds none: if its record is on
the sheet, it is an error, not a silent skip.

**Files:**
- Modify: `src/engine/character/specs.ts` (KITS + 48819, 48827, 48801, 48817, 48806)
- Modify: `src/engine/spells/rolls.ts` (`critChance`: Exorcism's family case)
- Modify: `src/engine/spells/castable.ts:173-175` (TargetAuraState HEALTHLESS_20_PERCENT)
- Modify: `src/engine/spells/data.ts:147` (AURA_STATE.HEALTHLESS_20_PERCENT = 2, SD l.1283)
- Modify: `src/engine/spells/cast.ts` (TargetCreatureType in the implicit target filter, SI CheckTargetCreatureType)
- Modify: `src/engine/units.ts` or the dummy module, if a creature lacks its creature type (the dummy is creature_template type 9? read it)
- Test: `tests/engine-pal-spells.test.ts`

- [ ] **Step 1: Read the records and the dummy's type**

Run:
```bash
node tools/spell-dump.ts 48819 48818 48827 48801 48817 48806 63529
docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT entry, type FROM creature_template WHERE entry IN (31146, 36612, 36855, 37813)"'
```
Note:
- Consecration's dynamic-object effect and its periodic trigger (48818's damage);
- Avenger's Shield's chain count and its daze effect;
- Exorcism's Category;
- Holy Wrath's TargetCreatureType mask;
- Hammer of Wrath's TargetAuraState;
- the creature types: the dummy, Marrowgar, Deathwhisper, Saurfang (6 is undead).

The engine's creature type reaches spells through `melee.ts creatureTypeMask`; use it.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-spells.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { canCast } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { KITS } from "../src/engine/character/specs.ts";

const CONSECRATION = 48819, AVENGERS_SHIELD = 48827, EXORCISM = 48801, HOLY_WRATH = 48817, HAMMER_OF_WRATH = 48806;

test("the kit holds the five spells", () => {
  for (const id of [CONSECRATION, AVENGERS_SHIELD, EXORCISM, HOLY_WRATH, HAMMER_OF_WRATH]) assert.ok(KITS["paladin:tank"]!.includes(id), `${id}`);
});

test("Consecration: one tick a second on the dummy at the paladin's feet, 8 ticks", () => {
  const { world, dummy, systems } = palLab(castSequence([CONSECRATION]), { enable: true, keep: [] });
  run(world, 9_000, systems);
  const ticks = eventsOf(world.events, "damage").filter((e) => e.unit === dummy.id && e.spell !== 0 && e.spell !== CONSECRATION);
  assert.equal(ticks.length, 8);
});

test("Avenger's Shield: its target and the chain's others", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([AVENGERS_SHIELD]), { seed, enable: true, keep: [] });
    const other = secondDummy(world, { x: 6, y: 0 });
    run(world, 2000, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === AVENGERS_SHIELD);
    if (hits.length < 2) continue;
    assert.deepEqual(hits.map((e) => e.unit).sort(), [dummy.id, other.id].sort());
    return;
  }
  assert.fail("no chained shield in 40 seeds");
});

test("Exorcism: 100 % crit at undead or demons (U l.9079–9093), the spell's crit elsewhere", () => {
  const { world, pal, dummy } = palLab();
  const undead = (world.units[dummy.id]!.creatureType = 6, dummy);
  assert.equal(critChance(pal, undead, spellInfo(EXORCISM)), 100);
});

test("Hammer of Wrath: refused above 20 % health (TargetAuraState HEALTHLESS_20_PERCENT), castable at or below", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [] });
  dummy.keepsHealth = false;
  dummy.hp = Math.trunc(dummy.maxHp * 0.5);
  assert.equal(canCast(world, pal, { spell: HAMMER_OF_WRATH, target: dummy.id }, 0), "aura");
  dummy.hp = Math.trunc(dummy.maxHp * 0.2);
  assert.equal(canCast(world, pal, { spell: HAMMER_OF_WRATH, target: dummy.id }, 0), null);
});
```

The dummy's creature type field: if units carry it under another name (`creatureOf(world, unit).type`), set that. The test's
point is the family case, not the field.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-spells.test.ts`
Expected: FAIL on the kit, then on each rule.

- [ ] **Step 4: Build each rule**

- **Exorcism,** in `rolls.ts critChance`, beside its family cases (U l.9079–9093):

```ts
    // Exorcism (U l.9087–9091): SPELLFAMILY_PALADIN, Category 19: 100 at a demon or an undead victim (CREATURE_TYPEMASK_DEMON_OR_UNDEAD).
    if (spell.family === 10 && spell.cast.category === 19 && (creatureTypeMask(world, victim) & ((1 << (3 - 1)) | (1 << (6 - 1))))) return 100;
```

  `critChance` has no world today. Give it the world through its callers, or read the mask from the victim as `creatureTypeMask`
  does. Keep one source for the creature type.
- **Hammer of Wrath:** AURA_STATE_HEALTHLESS_20_PERCENT is a state of the target's health. Read U's ModifyHealth and SetHealth for
  where the state is set (`ModifyAuraState(AURA_STATE_HEALTHLESS_20_PERCENT, ...)` at ≤ 20 %), and test it in castable.ts beside
  Swiftmend's, returning "aura". Any other TargetAuraState stays an error (cast.ts checkAuraStates).
- **Holy Wrath:** filter the area's targets by TargetCreatureType (SpellInfo::CheckTargetCreatureType, SI l.<read>) where the
  implicit area targets are chosen.
- **Consecration and Avenger's Shield:** these are data. The dynamic object and the chain are built (S2a2's Death and Decay, S2a2's
  Heart Strike chain). The daze is an aura of MOD_DECREASE_SPEED on a creature, which the module's movement reads where it reads
  Frost Trap's slow.

Add the five to KITS and run `node tools/character-data.ts`.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-pal-spells.test.ts`
Expected: PASS.

- [ ] **Step 6: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 7: Stage**

```bash
git add src/engine/character/specs.ts src/engine/spells/rolls.ts src/engine/spells/castable.ts src/engine/spells/data.ts src/engine/spells/cast.ts tests/engine-pal-spells.test.ts
```

---

### Task 8: The taunts

- **Hand of Reckoning 62124:** EffectTaunt (SE l.3512–3543). Before the threat list's check, a target whose victim is not the
  caster takes 67485 (l.3524–3526). threat.ts's `taunt` notes that branch as "a paladin's: not reached"; it is reached now.
- **Righteous Defense 31789:**
  - its DUMMY (SE l.738–766): a friendly target with attackers; up to 3 of the attackers valid against the caster, each picked by
    urand over what is left, from the caster's random stream [Fable]; 31790 cast at each;
  - its script spell_pal_righteous_defense (PAL l.1127–1176): CheckCast (a player caster; a friendly explicit target with
    attackers, else BAD_TARGETS), and effect 1's TRIGGER_SPELL prevented at launch and cast as 31790 at the hit unit (l.1153–1167).
- **Glyph of Righteous Defense** 54929 adds to its hit chance (SPELLMOD_RESIST_MISS_CHANCE op 16, +8).

Read which effect hits which unit:
- effect 0's DUMMY is at the friend (TargetA);
- effect 1's TRIGGER_SPELL is at its own target; read its TargetA.

If both cast 31790, a taunted creature can take two. Record what the code does; the capture in S6b decides any doubt.

**Files:**
- Modify: `src/engine/spells/threat.ts` (`taunt`: Hand of Reckoning's 67485)
- Modify: `src/engine/spells/scripts/paladin.ts`, `scripts/casts.ts` (spell_pal_righteous_defense; the DUMMY's family case)
- Modify: `src/engine/spells/cast.ts` (the DUMMY effect's family case, as SE l.738–766)
- Modify: `src/engine/character/specs.ts` (KITS + 62124, 31789)
- Test: `tests/engine-pal-taunts.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pal-taunts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addThreat } from "../src/engine/combat.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence, secondDummy, dkSheet } from "./dk-helpers.ts";
import { canCast } from "../src/engine/spells/runner.ts";

const HAND_OF_RECKONING = 62124, HOR_DAMAGE = 67485, RIGHTEOUS_DEFENSE = 31789, RD_TAUNT = 31790;

function labWith(decide: Parameters<typeof palLab>[0], seed: number) {
  const lab = palLab(decide, { seed, enable: true, keep: [] });
  const s = dkSheet([]);
  const friend = addUnit(lab.world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
  return { ...lab, friend };
}

test("Hand of Reckoning at a creature whose victim is someone else: 67485's damage, then the threat copy (SE l.3524–3526, l.3540–3541)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy, friend, systems } = labWith(castSequence([HAND_OF_RECKONING]), seed);
    addThreat(dummy, friend, 5000, { ignoreModifiers: true });
    dummy.target = friend.id;
    run(world, 200, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === HAND_OF_RECKONING)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === HOR_DAMAGE && e.unit === dummy.id));
    assert.ok((dummy.threat[pal.id] ?? 0) >= 5000);
    return;
  }
  assert.fail("40 seeds without a taunt");
});

test("Hand of Reckoning at his own victim: no 67485 (l.3524: GetVictim() != caster)", () => {
  const { world, pal, dummy, systems } = labWith(castSequence([HAND_OF_RECKONING]), 1);
  addThreat(dummy, pal, 5000, { ignoreModifiers: true });
  dummy.target = pal.id;
  run(world, 200, systems);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === HOR_DAMAGE));
});

test("Righteous Defense: refused at a friend no creature attacks (PAL l.1137–1146: BAD_TARGETS)", () => {
  const { world, pal, friend } = labWith(() => null, 1);
  assert.notEqual(canCast(world, pal, { spell: RIGHTEOUS_DEFENSE, target: friend.id }, 0), null);
});

test("Righteous Defense: 31790 at up to 3 attackers of the friend, picked from the caster's stream (SE l.738–766)", () => {
  const { world, pal, dummy, friend, systems } = labWith(castSequence([{ spell: RIGHTEOUS_DEFENSE, target: 2 }]), 1);
  const others = [secondDummy(world, { x: 3, y: 4 }), secondDummy(world, { x: 3, y: 6 }), secondDummy(world, { x: 3, y: 8 })];
  for (const c of [dummy, ...others]) { addThreat(c, friend, 1000, { ignoreModifiers: true }); c.target = friend.id; }
  run(world, 300, systems);
  const taunted = new Set(eventsOf(world.events, "aura").filter((e) => e.spell === RD_TAUNT).map((e) => e.unit));
  assert.equal(taunted.size, 3);
  for (const id of taunted) assert.ok([dummy, ...others].some((c) => c.id === id));
  void pal;
});
```

The intent `{ target: 2 }` names the friend, the third unit added. Use `friend.id` through a closure decider if the ids differ. The
`aura` event's name is the stream's aura-applied event: use the one stream.ts emits for a taunt aura.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pal-taunts.test.ts`
Expected: FAIL. The spells are not in the kit.

- [ ] **Step 3: Build Hand of Reckoning's branch**

In `threat.ts taunt`, before `if (target.kind === "player") return;` (AzerothCore casts 67485 before CanHaveThreatList, l.3524):

```ts
  // Hand of Reckoning (SE l.3524–3526, "cast before checking canhavethreatlist"): 67485 at a target whose victim is not the caster.
  if (spellId === 62124 && victim(world, target) !== caster.id) castTriggered(world, caster, target, 67485, at, { triggeredBy: 62124 });
```

`taunt` gains the spell id and the time from its caller in cast.ts (EffectTaunt's call). `castTriggered` comes from cast.ts: if
that import makes a cycle (threat.ts already imports cast.ts's `forwardAssistThreat`), it does not add one. Update the function's
comment: the branch is reached.

- [ ] **Step 4: Build Righteous Defense**

In cast.ts, the DUMMY effect's family switch (SE l.735–766), at the hit target:

```ts
    // Righteous Defense step 1 (SE l.738–766): the friend's attackers valid against the caster, at most 3, each by urand(0, size − 1)
    // over what is left (the caster's stream [Fable, 5 Dec 2026]); 31790 cast at each, triggered.
    if (spell.id === 31789) {
      const attackers = inWorld(world).filter((u) => u.alive && u.target === target.id && u.kind !== "player" && isValidAttackTarget(world, u, caster));
      const rng = unitRng(world, caster);
      for (let i = Math.min(3, attackers.length); i > 0; i--) {
        const pick = attackers.splice(range(rng, 0, attackers.length - 1), 1)[0]!;
        castTriggered(world, caster, pick, 31790, at, { triggeredBy: 31789 });
      }
      return;
    }
```

Notes on this code:
- `getAttackers()` is the set of units whose victim (`m_attacking`) is the friend. The engine's equivalent is a creature whose
  `target` is the friend. A std::set's order is by pointer; the engine takes unit id order, marked [I].
- `range` is rolls.ts's urand over the stream (S2a1).
- `isValidAttackTarget` is the friendly.ts / units.ts check the runner uses.

In scripts/paladin.ts:

```ts
// 31789 Righteous Defense (spell_pal_righteous_defense, PAL l.1127–1176): CheckCast (l.1137–1150): a player caster; a friendly explicit
// target with attackers, else BAD_TARGETS. Effect 1's TRIGGER_SPELL: prevented at launch (l.1153–1156) and at the hit cast as 31790 at
// the hit unit (l.1158–1163).
spellScripts["spell_pal_righteous_defense"] = {
  casts: SCRIPT_CASTS.spell_pal_righteous_defense,
  checkCast: (world, caster, target) => {
    if (caster.kind !== "player") return "dontReport";
    if (!target || !isFriendlyTo(world, target, caster) || !inWorld(world).some((u) => u.alive && u.target === target.id && u.kind !== "player")) return "badTargets";
    return null;
  },
  effectHitTarget: { 1: (world, caster, target, _s, _v, at) => { castTriggered(world, caster, target, 31790, at, {}); return "prevent"; } },
};
```

SpellScript has no `checkCast` hook yet. Add it to hooks.ts's SpellScript, called where castable.ts runs CheckCast's script part
(S l.5873, CallScriptCheckCastHandlers). Its refusals map onto castable.ts's CastRefusal names. "badTargets" is S3c2's BAD_TARGETS
refusal; add it if missing, with its GlobalStrings key in docs/BROWSER-TEXT.md. Effect 1's launch-time trigger must not run before
the hit: the runner's TRIGGER_SPELL is launched in cast.ts's launch phase, so the script's prevention covers both phases.

`casts.ts`: `spell_pal_righteous_defense: [31790],`. Add 62124 and 31789 to KITS. Run `node tools/character-data.ts`.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-pal-taunts.test.ts tests/engine-dk-taunt-back.test.ts tests/engine-victim-switch.test.ts`
Expected: PASS. Dark Command's taunt is unchanged.

- [ ] **Step 6: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. The model Durgur still taunts with combat.ts's `taunt`, because runnerTaunts needs
casterState.

- [ ] **Step 7: Stage**

```bash
git add src/engine/spells/threat.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/hooks.ts src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts docs/BROWSER-TEXT.md tests/engine-pal-taunts.test.ts
```

---

### Task 9: Mana

- **Spiritual Attunement 31785** (PAL l.1401–1449). paladin.ts's throw at l.35 goes [Fable]. CheckProc (l.1410–1425) asks for
  three things: the actor is not the holder, the spell is positive, and the effective heal is above 0. HandleProc casts 31786 at
  the holder with BASE_POINT0 = CalculatePct(effective, amount), which is 5.
- **Divine Plea 54428:** its periodic mana aura (read the record: OBS_MOD_POWER 21 is a percent of the maximum per tick, SAE
  l.606 → PeriodicTick l.1200), and its MOD_HEALING_DONE_PERCENT −50. Glyph of Divine Plea 63223 adds −3 % damage taken through
  op 23 (EFFECT3) on Divine Plea.
- **Guarded by the Light 53585:** its 63521 proc (procFlags 20, chance 100) runs spell_pal_guarded_by_the_light (PAL l.793–815),
  which refreshes the caster's Divine Plea.
- **Judgement of Wisdom on himself:** S5b's script, with the actor a mana runner. Its CheckProc reads casterState's power type.
- **Blessing of Sanctuary's 57319** on his own avoids: S5b Task 26 built it for a mana runner.
- **Glyph of the Wise** 57954: −50 % judgement cost (op 14).

**Files:**
- Modify: `src/engine/spells/scripts/paladin.ts:23-39` (Spiritual Attunement), new spell_pal_guarded_by_the_light
- Modify: `src/engine/spells/scripts/casts.ts` (`spell_pal_spiritual_attunement: [31786]`, `spell_pal_guarded_by_the_light: []`)
- Modify: `src/engine/spells/auras.ts` or `cast.ts` (OBS_MOD_POWER's tick, if Divine Plea's record has it; PERIODIC_ENERGIZE is
  built, S3a's Innervate)
- Modify: `src/engine/character/specs.ts` (KITS + 54428)
- Test: `tests/engine-pal-mana.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 54428 31786 63521 53585 63223 57954 20268 57319`
Note:
- Divine Plea's aura type, amplitude, duration and its −50 % effect;
- 63521's effect (SCRIPT_EFFECT, effect 0);
- the glyphs' ops.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-mana.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidSheet, castOnce } from "./druid-helpers.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";

const DIVINE_PLEA = 54428, SA_MANA = 31786, SA = 31785, GBTL = 53585, GBTL_PROC = 63521;

test("Divine Plea: its mana ticks (read from its record) while it runs", () => {
  const { world, pal, systems } = palLab(castSequence([{ spell: DIVINE_PLEA, target: 1 }]), { enable: true, keep: [] });
  pal.power = 0;
  run(world, 15_500, systems);
  const gains = eventsOf(world.events, "energize").filter((e) => e.spell === DIVINE_PLEA);
  assert.ok(gains.length >= 5, `${gains.length}`);
  assert.ok(pal.power! > 0);
});

test("Spiritual Attunement: a druid's heal on the paladin gives him 5 % of the effective heal as 31786 (PAL l.1428–1442)", () => {
  const lab = palLab(() => null, { enable: true, keep: [SA] });
  const ds = druidSheet([]);
  const druid = addUnit(lab.world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 5 }, facing: 0, maxHp: ds.maxHealth, sheet: ds });
  enableCaster(druid);
  lab.pal.hp = Math.trunc(lab.pal.maxHp / 2);
  lab.pal.power = 0;
  run(lab.world, 4000, [spellRunner(castOnce(48378, () => lab.pal)), expireAuras]);
  const heal = eventsOf(lab.world.events, "heal").find((e) => e.spell === 48378 && e.unit === lab.pal.id)!;
  const effective = heal.amount - (heal.overheal ?? 0);
  const mana = eventsOf(lab.world.events, "energize").find((e) => e.spell === SA_MANA)!;
  assert.equal(mana.amount, Math.trunc(Math.fround(Math.fround(effective * 5) / 100)));
});

test("Spiritual Attunement: no mana from his own heals (CheckProc l.1413–1414)", () => {
  const { world, pal, systems } = palLab(castSequence([{ spell: 48788, target: 1 }]), { enable: true, keep: [SA] });
  pal.hp = Math.trunc(pal.maxHp / 2);
  run(world, 500, systems);
  assert.ok(!eventsOf(world.events, "energize").some((e) => e.spell === SA_MANA));
});

test("Guarded by the Light: a strike's 63521 refreshes Divine Plea (PAL l.793–815)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, systems } = palLab(castSequence([{ spell: DIVINE_PLEA, target: 1 }, 61411]), { seed, enable: true, keep: [GBTL] });
    run(world, 200, systems);
    const plea = pal.auras.find((a) => a.spell === DIVINE_PLEA);
    if (!plea) continue;
    const until = plea.until;
    run(world, 2000, systems);
    if (!eventsOf(world.events, "damage").some((e) => e.spell === 61411)) continue;
    assert.ok(pal.auras.find((a) => a.spell === DIVINE_PLEA)!.until > until);
    return;
  }
  assert.fail("no Shield of Righteousness hit after Divine Plea in 40 seeds");
});
```

Lay on Hands (48788) joins the kit in Task 10. Until then the self-heal test uses Holy Light 48782, if it is in the record set, or
it waits for Task 10: move it there if 48788 is not yet castable. `GBTL_PROC` is used by the script's casts list.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-mana.test.ts`
Expected: FAIL. The throw "Spiritual Attunement's mana 31786 on a runner paladin is not built".

- [ ] **Step 4: Build them**

Spiritual Attunement's effect proc becomes:

```ts
    0: (c) => {
      // HandleProc (l.1428–1442): PreventDefaultAction; bp = CalculatePct(effective heal, amount); not 0: the holder casts 31786 at
      // itself with BASE_POINT0 bp, triggered, with this aura effect. A model unit keeps no power (Fable's decision 5, 25 Nov 2026).
      const bp = pctOf(c.ev.gain!, c.amount(0));
      if (bp && casterState(c.holder) !== undefined)
        castTriggered(c.world, c.holder, c.holder, SPIRITUAL_ATTUNEMENT_MANA, c.ev.at, { amounts: { 0: bp }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
```

Guarded by the Light's script:

```ts
// 63521 Guarded by the Light (spell_pal_guarded_by_the_light, PAL l.793–815): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT): the caster's
// Divine Plea 54428, if held, has its duration refreshed (Aura::RefreshDuration: back to its maximum, the ticks kept).
spellScripts["spell_pal_guarded_by_the_light"] = {
  casts: SCRIPT_CASTS.spell_pal_guarded_by_the_light,
  effectHitTarget: { 0: (world, caster, _t, _s, _v, at) => {
    const plea = caster.auras.find((a) => a.spell === 54428);
    if (plea) refreshDuration(world, caster, plea, at);
    return "prevent";
  } },
};
```

`refreshDuration` is the auras.ts function a recast's refresh uses (SA RefreshDuration: the duration back to the maximum,
`m_timeCla` kept). If none exists by that name, add it there, citing SAU's RefreshDuration and that it does not reset the tick
timer (unlike RefreshTimers).

Divine Plea's mana: if its record holds OBS_MOD_POWER (21), add its tick where PERIODIC_ENERGIZE ticks (S3a's Innervate). The
amount is `CountPctFromMaxPower(amount)` per tick, with SAE l.<read the OBS_MOD_POWER tick>. It emits an `energize` event. Add
54428 to KITS. Run `node tools/character-data.ts` [Fable: 54428 was missing from the export].

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-pal-mana.test.ts tests/engine-raid-sanctuary*.test.ts tests/engine-druid-mana.test.ts`
Expected: PASS. Use the Sanctuary test file's real name (S5b Task 26).

- [ ] **Step 6: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. Model paladins still take the "model keeps no power" path.

- [ ] **Step 7: Stage**

```bash
git add src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/spells/auras.ts src/engine/spells/cast.ts src/engine/character/specs.ts tests/engine-pal-mana.test.ts
```

---

### Task 10: The absorbs, the split and Lay on Hands

- **Ardent Defender** (spell_pal_ardent_defender, PAL l.320–397, on 31850's ranks; its talent is 31852 rank 3). From Fable's
  reading of l.363–388:
  - the amount is unlimited (−1);
  - **the death check first:** a hit that leaves health ≤ 0 while he lacks 66233 is absorbed whole. 66235 then heals
    CountPctFromMaxHealth(uint32(healPct × pctFromDefense)), where pctFromDefense is 1 when his defense ≥ level × 5 + 140, else
    defense / that. healPct is effect 1's CalcValue (30) and absorbPct effect 0's (20);
  - **else, below 35 %:** CalculatePct of the part under 35 % (all of it if he is already under), absorbPct.
- **Sacred Shield 53601** [Fable]:
  - its dummy spell_pal_sacred_shield_dummy (PAL l.1867–1906): on its proc, unless its cooldown runs, cast 58597 at the target;
    the cooldown is the dummy's amount in seconds, in world time (the T8 holy 4P is not held: an error if it is);
  - the absorb spell_pal_sacred_shield (PAL l.282–318): the amount + 75 % of SpellBaseHealingBonusDone, then ApplyEffectModifiers
    and the level penalty; Strength of Wrynn / Hellscream's Warsong (ICC) adds its percent;
  - Divine Guardian 53530's effects 1 and 2: +100 % duration and +20 % on it.
- **Divine Sacrifice 64205:** its SPLIT_DAMAGE_PCT on his party (U l.2624–2700), and spell_pal_divine_sacrifice (PAL l.604–647):
  - remainingAmount = CountPctFromMaxHealth(effect 2) × the group's member count (the whole raid, Group::GetMembersCount);
  - minHpPct = effect 1;
  - the aura goes when the remaining amount is spent, or his health falls below minHpPct.
- **Divine Guardian's 70940:** cast on Divine Sacrifice's cast (53530 effect 0, PROC_TRIGGER_SPELL_WITH_VALUE −20); a raid area aura
  for 6 s.
- **Lay on Hands 48788** (spell_pal_lay_on_hands, PAL l.1042–1125):
  - HEAL_MAX_HEALTH of the caster's maximum health;
  - the script's SetHitHeal of the healing-taken difference (l.1069–1078). Divine Plea's −50 % does not act on it [Fable];
  - on himself, CheckCast refuses under Forbearance 25771 or the markers 61987 and 61988 (TARGET_AURASTATE), and AfterHit casts all
    three (l.1099–1105).
- **Divine Protection 498:** Forbearance and the markers per its record (ExcludeCasterAuraSpell and its trigger).

**Files:**
- Modify: `src/engine/spells/absorb.ts:75-80` (SPLIT_DAMAGE_PCT built; SPLIT_DAMAGE_FLAT stays an error)
- Modify: `src/engine/spells/hooks.ts` (AuraScript `split` hook: OnEffectSplit, SAU's CallScriptEffectSplitHandlers)
- Modify: `src/engine/spells/scripts/paladin.ts`, `scripts/casts.ts`
- Modify: `src/engine/spells/heal.ts` (HEAL_MAX_HEALTH 67, if not built)
- Modify: `src/engine/character/specs.ts` (KITS + 53601, 64205, 48788, 498)
- Test: `tests/engine-pal-absorbs.test.ts`

- [ ] **Step 1: Read the records and the group size**

Run: `node tools/spell-dump.ts 31852 66233 66235 53601 58597 64205 70940 48788 498 25771 61987 61988`
Confirm that the engine's raid subgroups exist: `grep -n "group" src/engine/types.ts` shows `group?: number` (Unit.group, S3a). Read
how areaAura.ts maps a party aura over a subgroup (IsInPartyWith), and how a test builds a raid of several units with groups.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-absorbs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, swingsAt } from "./paladin-helpers.ts";
import { castSequence, dkSheet } from "./dk-helpers.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";

const ARDENT = 31852, AD_DEBUFF = 66233, AD_HEAL = 66235, SACRED_SHIELD = 53601, SS_ABSORB = 58597, DIVINE_GUARDIAN = 53530;
const DIVINE_SACRIFICE = 64205, DIVINE_GUARDIAN_AURA = 70940, LAY_ON_HANDS = 48788, FORBEARANCE = 25771;

test("Ardent Defender: a killing blow is absorbed whole, 66235 heals 30 % × the defense share, 66233 follows (PAL l.363–380)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [ARDENT] });
  pal.hp = 1000;
  for (let i = 0; i < 200; i++) {
    const r = creatureSwing(world, dummy, pal, 50_000, world.time);
    if (r.outcome !== "normal" && r.outcome !== "crit" && r.outcome !== "crushing") { world.time += 100; continue; }
    assert.ok(pal.alive);
    const heal = eventsOf(world.events, "heal").find((e) => e.spell === AD_HEAL)!;
    const share = Math.min(1, pal.sheet!.defense / (80 * 5 + 140));
    assert.equal(heal.amount, Math.trunc(pal.maxHp * Math.trunc(30 * share) / 100));
    assert.ok(pal.auras.some((a) => a.spell === AD_DEBUFF));
    return;
  }
  assert.fail("no landed swing");
});

test("Ardent Defender: below 35 % only 20 % of the part under 35 % is absorbed (PAL l.381–388)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [ARDENT] });
  pal.hp = Math.trunc(pal.maxHp * 0.40);
  for (let i = 0; i < 200; i++) {
    const before = pal.hp;
    const r = creatureSwing(world, dummy, pal, 5000, world.time);
    world.time += 100;
    if (r.outcome !== "normal") continue;
    const under = Math.max(0, Math.trunc(pal.maxHp * 0.35) - (before - (r.damage + (r.absorbed ?? 0))));
    assert.equal(r.absorbed ?? 0, Math.trunc(under * 20 / 100));
    return;
  }
  assert.fail("no normal swing");
});

test("Sacred Shield: struck, 58597's absorb comes, at most once per the dummy's seconds (PAL l.1880–1897), with Divine Guardian's +100 % duration", () => {
  const { world, pal, dummy, systems } = palLab(castSequence([{ spell: SACRED_SHIELD, target: 1 }]), { enable: true, keep: [SACRED_SHIELD, DIVINE_GUARDIAN] });
  run(world, 100, systems);
  swingsAt(world, dummy, pal, 30);
  const absorbs = eventsOf(world.events, "aura").filter((e) => e.spell === SS_ABSORB && e.unit === pal.id);
  assert.ok(absorbs.length >= 1);
  // 30 swings over 3 s: within one cooldown, one absorb only.
  assert.equal(absorbs.length, 1);
});

test("Divine Sacrifice: 30 % of a party member's damage goes to the paladin (U l.2624–2700); Divine Guardian's 70940 on the raid", () => {
  const { world, pal, dummy, systems } = palLab(castSequence([{ spell: DIVINE_SACRIFICE, target: 1 }]), { enable: true, keep: [DIVINE_GUARDIAN] });
  pal.group = 1;
  const s = dkSheet([]);
  const mate = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
  mate.group = 1;
  run(world, 600, systems);
  assert.ok(mate.auras.some((a) => a.spell === DIVINE_GUARDIAN_AURA));
  const palBefore = pal.hp;
  const r = creatureSwing(world, dummy, mate, 10_000, world.time);
  if (r.damage > 0) assert.ok(pal.hp < palBefore, "the split reached the paladin");
});

test("Lay on Hands on himself: his maximum health, then Forbearance and the markers; a second is refused (PAL l.1083–1105)", () => {
  const { world, pal, systems } = palLab(castSequence([{ spell: LAY_ON_HANDS, target: 1 }]), { enable: true, keep: [] });
  pal.hp = 1000;
  run(world, 300, systems);
  assert.equal(pal.hp, pal.maxHp);
  for (const id of [FORBEARANCE, 61987, 61988]) assert.ok(pal.auras.some((a) => a.spell === id), `${id}`);
});
```

`r.absorbed`, the `aura` event name and the `group` field follow the code: melee.ts's SwingResult has `absorbed?`; use the
stream's real aura event. A test that cannot find its event names the field it expected; fix the test to the code's name, not the
code.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-absorbs.test.ts`
Expected: FAIL. absorb.ts throws on SPLIT_PCT, or the scripts are missing.

- [ ] **Step 4: Build the split**

In absorb.ts, after the absorb auras and before the mana shields (U l.2624–2700):
- for each SPLIT_DAMAGE_PCT on the victim whose misc holds the school, with a living caster other than the victim:
  `split = pctOf(damage, amount)`;
- the script's OnEffectSplit hook may change it (`split` in AuraScript);
- clamp it to [0, damage];
- take it off the victim's damage;
- deal it to the caster with its own absorb and resist (CalcAbsorbResist with `split = true`, so not split again) and its procs
  (ProcSkillsAndReactives of the caster, U l.2683), as a damage event of the split's spell.

Roar of Sacrifice 53480's exception is not reached; leave it as a comment. SPLIT_DAMAGE_FLAT stays an error.

Divine Sacrifice's script:

```ts
// 64205 Divine Sacrifice (spell_pal_divine_sacrifice, PAL l.604–647): Load (l.611–627): a player caster; remainingAmount =
// CountPctFromMaxHealth(Effects[EFFECT_2].CalcValue) × the group's member count (1 without a group); minHpPct = Effects[EFFECT_1].
// OnEffectSplit (l.630–638): remainingAmount −= split; at ≤ 0, or the caster's health percent below minHpPct, the caster's 64205 goes.
auraScripts["spell_pal_divine_sacrifice"] = {
  casts: SCRIPT_CASTS.spell_pal_divine_sacrifice,
  split: { 0: (c, split) => {
    const caster = c.caster;
    const state = (c.held!.script ??= { remaining: pctOfMaxHealth(caster, effect(64205, 2)) * groupMembers(c.world, caster) }) as { remaining: number };
    state.remaining -= split;
    if (state.remaining <= 0 || healthPct(caster) < effect(64205, 1)) removeAuraOf(c.world, caster, 64205, c.ev.at);
    return split;
  } },
};
```

`c.held.script` is the per-aura state slot. If Aura has none, add `script?: unknown` to types.ts's Aura (serialisable, plain data).
`groupMembers` counts the raid's players: in the engine the raid is the players of the world, and the default raid's ten are one
group. Note it [I] if the engine has no group object. `effect(spell, i)` is the record's CalcValue (no random part: read DieSides).

- [ ] **Step 5: Build Ardent Defender, Sacred Shield and Lay on Hands**

Ardent Defender mirrors spell_dk_will_of_the_necropolis (scripts/deathknight.ts l.117–136):

```ts
auraScripts["spell_pal_ardent_defender"] = {
  casts: SCRIPT_CASTS.spell_pal_ardent_defender,
  calcAmount: { 0: () => -1 },
  absorb: { 0: (c, absorb) => {
    const rng = unitRng(c.world, c.holder);
    const healPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 1, rng);
    const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, rng);
    const remaining = c.holder.hp - c.damage;
    const allowed = pctOfMaxHealth(c.holder, 35);
    if (remaining <= 0 && !c.holder.auras.some((a) => a.spell === 66233)) {
      const req = c.holder.level * 5 + 140;
      const defense = c.holder.sheet!.defense;
      const share = defense >= req ? 1 : Math.fround(defense / req);
      castTriggered(c.world, c.holder, c.holder, 66235, c.at, { amounts: { 0: pctOfMaxHealth(c.holder, Math.trunc(healPct * share)) }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return c.damage;
    }
    if (remaining < allowed) return pctOf(c.holder.hp < allowed ? c.damage : allowed - remaining, absorbPct);
    return absorb;
  } },
};
```

Check that 66235's cast applies 66233 (read 66235's record). Otherwise the death check's 66233 comes from the talent's record:
find who casts it and cite it.

Sacred Shield's dummy keeps its cooldown in the aura's script slot as world ms:

```ts
// 53601 Sacred Shield on its target (spell_pal_sacred_shield_dummy, PAL l.1867–1906): OnEffectProc of effect 0 (DUMMY): PreventDefault;
// a caster; unless the cooldown runs (steady_clock in AzerothCore; world time here [Fable, 5 Dec 2026]), the cooldown is the effect's
// amount in seconds (the T8 holy 4P 64895's amount instead: not held, an error), and the caster casts 58597 at the target.
auraScripts["spell_pal_sacred_shield_dummy"] = {
  casts: SCRIPT_CASTS.spell_pal_sacred_shield_dummy,
  effectProc: { 0: (c) => {
    const slot = (c.held!.script ??= { cooldownEnd: -Infinity }) as { cooldownEnd: number };
    if (slot.cooldownEnd > c.ev.at) return "prevent";
    if (auraEffectsOf(c.caster).some((e) => e.spell === 64895)) throw new Error(`${c.caster.name}: the T8 holy 4P's Sacred Shield cooldown is not built`);
    slot.cooldownEnd = c.ev.at + c.amount(0) * 1000;
    castTriggered(c.world, c.caster, c.holder, 58597, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
    return "prevent";
  } },
};
// 58597 Sacred Shield's absorb (spell_pal_sacred_shield, PAL l.282–318): DoEffectCalcAmount of effect 0: + 75 % of the caster's
// SpellBaseHealingBonusDone for the spell's school, through ApplyEffectModifiers (Divine Guardian's +20 %) and the level penalty; the ICC
// buff's percent (Strength of Wrynn / Hellscream's Warsong, effect 2 of MOD_HEALING_DONE_PERCENT icons 1704 / 937) on top.
auraScripts["spell_pal_sacred_shield"] = { casts: SCRIPT_CASTS.spell_pal_sacred_shield, calcAmount: { 0: (c) => sacredShieldAmount(c) } };
```

Write `sacredShieldAmount` beside it, from l.288–312 step by step, citing each line.

Lay on Hands: HEAL_MAX_HEALTH (effect 67) is the caster's maximum health (SE EffectHealMaxHealth). The script's `healHitTarget`
adds `SpellHealingBonusTaken(base) − base` (l.1069–1078). CheckCast and AfterHit are as described above. Forbearance's
TARGET_AURASTATE refusal is "aura" in castable.ts.

`casts.ts`:
```ts
  spell_pal_ardent_defender: [66235],
  spell_pal_sacred_shield_dummy: [58597],
  spell_pal_sacred_shield: [],
  spell_pal_divine_sacrifice: [],
  spell_pal_lay_on_hands: [25771, 61987, 61988, 54986],
```

54986 is Glyph of Divinity's energize, not held: the branch (l.1106–1113) throws if the glyph is held. Add 53601, 64205, 48788
and 498 to KITS. Run `node tools/character-data.ts`.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-pal-absorbs.test.ts tests/engine-dk-absorb.test.ts`
Expected: PASS. Will of the Necropolis is unchanged.

- [ ] **Step 7: Healing threat with Righteous Fury** (Task 3's last path)

Append:

```ts
import { addThreat } from "../src/engine/combat.ts";
import { schoolThreatFactor } from "../src/engine/spells/threat.ts";
test("Lay on Hands' heal threat goes to his enemies × Righteous Fury's 1.8 (holy, TM l.716–770 through ForwardThreatForAssistingMe)", () => {
  const { world, pal, dummy, systems } = palLab(castSequence([{ spell: LAY_ON_HANDS, target: 1 }]), { enable: true, keep: [] });
  dummy.keepsHealth = false;
  addThreat(dummy, pal, 1, { ignoreModifiers: true });
  pal.hp = 1000;
  const before = dummy.threat[pal.id]!;
  run(world, 300, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === LAY_ON_HANDS)!;
  const gained = dummy.threat[pal.id]! - before;
  assert.ok(Math.abs(gained - (heal.amount - (heal.overheal ?? 0)) * 0.5 * schoolThreatFactor(pal, 2)) < 2);
});
```

HEAL_MAX_HEALTH is NO_INITIAL_THREAT (threat.ts l.47), so only the heal's threat counts. If HandleHealthLeech-style healing threat
excludes effect 67, the test shows it; follow the code and note it.

- [ ] **Step 8: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 9: Stage**

```bash
git add src/engine/spells/absorb.ts src/engine/spells/hooks.ts src/engine/spells/heal.ts src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/types.ts src/engine/character/specs.ts tests/engine-pal-absorbs.test.ts
```

---

### Task 11: Items, glyphs, and the full premade

What comes in:
- **Libram of Valiance 47661:** 67365 procs 67371 (strength, Task 2's held fold) at 70 % on Holy Vengeance's ticks (family 10,
  mask1 0x800). Its cooldown is 8000 ms (update l.1655 overrides l.1006 [Fable]).
- **The T10 set** 901:
  - the 2P 70758: read it, export it, and build it or name it;
  - the 4P 70761 procs Deliverance 70760 on Divine Plea's cast (family mask2 1, spell_proc update l.1031).
- **The trinkets** Corroded Skeleton Key 50356 and Sindragosa's Flawless Fang 50361 [Fable, answer 9]:
  - their passive parts go on the sheet;
  - their on-use spells go into the defensive table if their records have them, after Divine Protection;
  - else they are named under "Not in S6".
- **The glyphs** 54929, 57955, 56416, 57947, 57954 and 63223: each is a spell mod on a kit spell or a self buff. They are pinned
  where their spell is.
- **Seal of Command 20375:** "not reached" in checkKit's notes (spec).
- **The full premade enables**, with and without the ICC buffs. `PALADIN_S6A_DATA` empties and goes.

**Files:**
- Modify: `src/engine/spells/scripts/items.ts` (only if 67365 or 70761 has a script; their spell_proc rows suffice otherwise)
- Modify: `src/engine/defensiveTable.ts` (`paladin`: the trinkets' uses, if any)
- Modify: `src/engine/spells/runner.ts` ("Not in S6" and "Open points S6a adds" above checkKit)
- Modify: `src/engine/character/specs.ts` (remove `PALADIN_S6A_DATA`; the KITS comment)
- Modify: `tools/character-data.ts` (70758 exported; `PALADIN_S6A_DATA` gone)
- Test: `tests/engine-pal-kit.test.ts`

- [ ] **Step 1: Read the items and the set**

Run:
```bash
docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT entry, name, spellid_1, spelltrigger_1, spellid_2, spelltrigger_2 FROM item_template WHERE entry IN (47661, 50356, 50361)"'
node tools/spell-dump.ts 67365 67371 70758 70761 70760 54929 57955 56416 57947 57954 63223
```
Note:
- each trinket spell's trigger: 0 is on use, 1 on equip;
- 70758's effect;
- each glyph's op and class mask.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-kit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, DWARF } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";

test("the Protection Paladin's full premade enables: every reachable spell, proc and script of its kit and sheet is built", () => {
  for (const icc of [false, true]) {
    const world = createWorld({ seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = sheetOf({ cls: "paladin", role: "tank", race: DWARF, icc });
    const pal = addUnit(world, { kind: "player", name: "Durgur", cls: "paladin", role: "tank", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    assert.doesNotThrow(() => enableCaster(pal));
  }
});

test("the kit: S6's, without Devotion Aura and the self buffs", () => {
  assert.deepEqual([...KITS["paladin:tank"]!].sort((a, b) => a - b),
    [498, 20271, 31789, 48788, 48801, 48806, 48817, 48819, 48827, 48952, 53407, 53408, 53595, 53601, 54428, 61411, 62124, 64205]);
});

test("the T10 4P: Divine Plea casts Deliverance 70760 (+12 % dodge, Task 2's fold)", () => {
  const { world, pal, systems } = palLab(castSequence([{ spell: 54428, target: 1 }]), { enable: true });
  const dodge = pal.sheet!.realDodge;
  run(world, 200, systems);
  assert.ok(pal.auras.some((a) => a.spell === 70760));
  assert.ok(pal.sheet!.realDodge > dodge);
});

test("the Libram: 67371 from Holy Vengeance's ticks, at most once per 8 s (spell_proc 67365, update l.1655)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { seed: 5, enable: true });
  dummy.auras.push({ spell: 31803, until: 60_000, source: pal.id, since: 0, stacks: 5, amounts: { 0: 100 } });
  run(world, 30_000, systems);
  const procs = eventsOf(world.events, "aura").filter((e) => e.spell === 67371 && e.unit === pal.id);
  for (let i = 1; i < procs.length; i++) assert.ok(procs[i]!.at - procs[i - 1]!.at >= 8000);
});
```

The full kit list in the second test is the spec's; adjust it only by what Step 1's records prove (and note it). A Holy Vengeance
pushed by hand has no tick timer: put it on through castTriggered (31803 at the dummy), the way the seal does, so that it ticks.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-kit.test.ts`
Expected: FAIL on the first test, with enableCaster naming the first gap.

- [ ] **Step 4: Close each gap the kit check names**

For each error enableCaster throws, build the proc or script at its AzerothCore source, or name it under "Not in S6" in runner.ts's
block above checkKit with its reason, as S2 and S3 did. Expected names:
- Seal of Command 20375 (not reached: no Seal of Command held; PAL l.178–229);
- Reckoning (not in the premade);
- the trinkets' uses (if not in the defensive table);
- anything the T10 2P needs.

Re-run until the test passes with `keep` absent: `palLab` with no `keep` uses the full sheet.

- [ ] **Step 5: Write the S6a notes in runner.ts**

Above checkKit, add the blocks:

```ts
/*
 * Not in S6, with the reasons (docs/superpowers/plans/2026-12-05-prot-paladin-s6a*.md):
 * - Seal of Command 20375: in the premade, but its seal is never worn (Durgur wears Seal of Vengeance), so its proc (PAL l.178–229) and
 *   JotJ's cleave (PAL l.996–1010) are not reached; a deviation from the guide's AoE part (the spec).
 * - Reckoning: not in the premade.
 * - Divine Shield, Avenging Wrath, Hammer of Justice and the Hands [Fable, 5 Dec 2026, answer 7].
 * - Seal of Corruption (Horde), the T5 holy 2P, Glyph of Divinity, the T8 holy 4P: not held; their branches throw.
 * Open points S6a adds:
 * - Righteous Defense's attackers in unit id order (AzerothCore's std::set by pointer) [I].
 * - Divine Sacrifice's group size: the raid's players [I] (Group::GetMembersCount).
 * - <each other [I] the tasks marked>.
 */
```

- [ ] **Step 6: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. Also run `node tools/parity-mutants.ts` (dk, druid and buffs): their counts are
unchanged (16 + 1, 20 + 1, 2).

- [ ] **Step 7: Stage**

```bash
git add src/engine/spells/scripts/items.ts src/engine/defensiveTable.ts src/engine/spells/runner.ts src/engine/character/specs.ts tools/character-data.ts tests/engine-pal-kit.test.ts
```

- [ ] **Step 8: Write the night report's section**

Add "## Protection Paladin S6a: the premade, block, seals, threat, mana, absorbs (date)" to docs/NIGHT-REPORT.md, in its usual form:
- what was built;
- where AzerothCore differed from the spec or this plan (the code won);
- Fable's decisions used;
- the open points;
- what was not verified: the browser, because S6a is engine only, and the reference runs, which S6b captures;
- the checks: `npm test`'s counts, tsc, golden, the mutants.

Stage it.

---

## Self-review (written with the plan)

**Spec coverage** (the spec's S6a and kit sections, against the tasks):
- the premade and the sheet against the reference: Task 1;
- held block, dodge and strength: Task 2;
- school threat, Righteous Fury and Improved Righteous Fury: Task 3, with heal threat in Task 10 Step 7;
- seals, judgements, JotJ, Heart of the Crusader, Vindication, Judgement of Vengeance, and the self buffs (31801, 5502): Task 4;
- charges, PROC_TRIGGER_DAMAGE, Holy Shield, Redoubt and full block: Task 5;
- Shield of Righteousness with the block-value cap, and Hammer of the Righteous: Task 6;
- Consecration, Avenger's Shield with Shield of the Templar, Exorcism, Holy Wrath and Hammer of Wrath: Task 7;
- Hand of Reckoning's 67485 and Righteous Defense with the caster's stream: Task 8;
- Spiritual Attunement, Divine Plea, Guarded by the Light, and Judgement of Wisdom and Sanctuary for a runner: Task 9;
- Ardent Defender, Sacred Shield with Divine Guardian, Divine Sacrifice's split, 70940, Lay on Hands, Forbearance and Divine
  Protection: Task 10;
- the Libram (8 s), T10, the trinkets, the glyphs, the full premade and the notes: Task 11.

**Spec items deliberately not in S6a** (the spec places them later):
- the `lastCast` condition and the rotation (S6c1);
- the blessings' FIXED_SHARE and the raidBuffs.ts throw at l.75 (S6c1);
- keepDebuff's runner-aura guard (S6c1);
- the mana test (S6c1);
- the captures and the mutants (S6b);
- the HUD (S6c2).

**Placeholders.** Several steps say "read the line" where this plan could not read a line of AzerothCore while writing (the
aura-state setter, CheckTargetCreatureType, the OBS_MOD_POWER tick, DoSpellHitOnUnit's precast call). Each names the function to
read and what to cite. The engineer reads it before writing the code; the rule is fixed and only the line number is open.

**Type consistency:** the names used across the tasks.
- `palLab`, `palSheet`, `swingsAt` and `DWARF` (Task 1);
- `heldMask` and `refreshHeld` (Task 2);
- `schoolThreatFactor` (Task 3, used in Task 10);
- `blockValueCapped`, `shieldOfRighteousnessBonus` and `hammerOfTheRighteousBonus` (Task 6);
- `PALADIN_S6A_DATA` (Tasks 2–3, removed in Task 11).

The `aura` and `energize` stream events, `SwingResult.absorbed` and `Aura.script` follow the code's real names.

## Handover

**To S6b** (the reference captures):
- the sheet fixture exists (Task 1);
- the replay needs Holy Shield's charges, the seal's stacks and the split in its view;
- the `pal` mutant suite takes Task 3's school factor (Righteous Fury on physical), Task 6's cap, Task 5's charge, Task 4's order
  (HandleApplyDoT before HandleSeal) and Task 4's Judgement of Vengeance stacks;
- whether 66235 feels Divine Plea's −50 % [Fable].

**To S6c1:**
- the rotation (the spec's "The rotation for S6c1"), with `lastCast` on the 6s that lapses after an empty GCD, serialisable on
  the caster;
- the blessings' eight providers into `FIXED_SHARE["paladin:tank"]`;
- the raidBuffs.ts l.75 judgement provision gone for a runner;
- the keepDebuff guard against extending a runner's aura (test: a second, model paladin);
- the Divine Sacrifice playbook rule;
- Righteous Defense as Hand of Reckoning's alternative in the add pickup;
- the mana test;
- the declared golden step.

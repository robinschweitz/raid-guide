# Raid buffs and boss debuffs S5a3–S5a4 (buffs and debuffs from the composition) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The raid's buffs and the boss debuffs come from who is in the raid:
- **S5a3:** every member's buffs from the provider table (S5a1) through the one sheet path (S5a2), with their lifetimes: an area aura ends
  with its provider's death or range; a cast buff ends with the receiver's death, and a finite one also runs out with its own duration after
  its provider's death. Ownership extends to model providers (Durgur, Ocnan, Yegos, Kalexand); Valdris's Abomination's Might becomes an
  owned raid aura; the runners give theirs through their kits, and what their kits do not cast yet is the named fixed share. The paladin
  gives one Greater Blessing per class and a small one as a member's override, by the guides' defaults (Task 15). For buffs the stack
  rules decide; the same cast buff from several providers and each boss debuff are held from the strongest application. Each change of a received set is a `received` event in the stream. **A declared golden step (Task 16).**
- **S5a4:** the boss debuffs from the composition on the boss and the adds, with the stack rules and SpellSpecific, read where AzerothCore
  reads them: the creature's armour and attack time, the runner's damage, crit and hit against it. **A declared golden step (Task 19).**

**Revised after Fable's review (2 Dec 2026) and Fable's answers (3 Dec 2026):** the decisions are listed at the end ("Fable's decisions");
no question is open.

**Golden:** identical after every task but Tasks 16 and 19. Each declared step saves the runs and runs the sims before its change, shows
every first difference explained by the new set, runs the sims after, explains every change (slower kills, a boss that stops dying, new
wipes), and **stops for the controller to see the numbers before `node tools/golden.ts --write`**. Nothing is tuned.

**Architecture:**
- `src/engine/raidBuffs.ts` (create): the raid's provisions (who gives what, the caster's amounts, runner or model, the fixed share), the
  received set's resolution by the stack rules, and the `raidBuffs` system: the area maps every 500 ms (UPDATE_TARGET_MAP_INTERVAL,
  SA l.45), the lifetimes, `setReceived`; from S5a4 the debuffs on the boss and the adds through the runner's `applyAura`, the provider as
  caster.
- `src/engine/spells/areaAura.ts`: `inMap` exported for any owner (no casterState); `ownedAreasOf`, `RECEIVED`, `SELF_ONLY_OWN` and
  `FORM_SPELLS` go (Task 16): the provider table replaces them; held areas (Tranquility) stay.
- `src/engine/character/sheet.ts`: the haste auras through the handlers' rule-3 form (MOD_MELEE_HASTE, MOD_MELEE_RANGED_HASTE, MELEE_SLOW,
  HASTE_SPELLS), MELEE_SLOW read (Improved Moonkin Form).
- `src/engine/combat.ts`: `healTakenModifier` reads the sheet's MOD_HEALING_PCT; `takenModifier` leaves a provider debuff on a creature to the
  runner (the models' damage does not read it, spec "Model bots keep their output models").
- `src/engine/spells/melee.ts`: a creature's armour with its armour auras (Creature::UpdateArmor SS l.1064–1068).
- `src/engine/creature.ts`: a creature's attack time with its held haste and slow auras (ApplyAttackTimePercentMod U l.13134–13151).
- `tools/raid-buffs.ts` (create): each member's received set and sheet numbers against the old fixed set, and the boss debuffs: the
  evidence for the golden steps' explanations.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world, `tools/golden.ts` (`--save`, `--first-diff-from`,
`--write`), `tools/sim.ts --dps`.

**Spec:** `docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md`, build steps 3 and 4. It follows
`docs/superpowers/plans/2026-12-02-raid-buffs-s5a1-s5a2.md` (Tasks 1–9: the provider table, the stack rules, the received path).

## Rules for every task

The first file's rules apply unchanged (abbreviations, "the code wins", the test-number rule, "do not commit", the commands, the data
rule). More:
- CR = `Entities/Creature/Creature.cpp`, GN = `Grids/Notifiers/GridNotifiers.h`, O = `Entities/Object/Object.cpp`.
- **The sims** of a declared step, before and after, each into a file under `.golden-before/<step>/` (git-ignored):
  `node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d> --seconds 600 --seeds 1,7,42`
  for marrowgar 10n, marrowgar 25h, deathwhisper 10n, deathwhisper 10h, saurfang 10n.
- **Never `--write` without the controller's go.** A declared step's last step stops and reports.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/sheet.ts` (modify, Task 10) | the haste auras by the handlers' rule 3; MELEE_SLOW in the cast and attack speed |
| `src/engine/spells/swing.ts` (modify, Task 10) | `hastedTime` shared; the held haste's group check from the data, not `HASTE_GROUP_CHECKED` |
| `src/engine/raidBuffs.ts` (create, Tasks 11, 12, 15, 18) | provisions, holder order, resolution, the system, lifetimes, blessings, debuffs |
| `src/engine/character/received.ts`, `src/engine/stream.ts` (modify, Task 12) | the `received` event |
| `src/engine/character/providers.ts` (modify, Task 15) | `BLESSING_DEFAULTS` with its guide source |
| `docs/NIGHT-REPORT.md` (modify, Task 20) | the deviations (Vindication unread), the quirk, the not-built list |
| `src/engine/spells/areaAura.ts` (modify, Tasks 12, 16) | `inMap` for any owner; the sheet-owned areas leave it |
| `src/engine/scenario.ts` (modify, Tasks 12, 16, 18, 19) | the composition's received sets; the `raidBuffs` system; `buffs` and `debuffs` options until their steps |
| `src/engine/spells/runner.ts` (modify, Task 16) | `areaAuras` without `ownedAreasOf` |
| `src/engine/combat.ts` (modify, Tasks 13, 17) | `healTakenModifier` from the sheet; `takenModifier` and provider debuffs on creatures |
| `src/engine/spells/melee.ts` (modify, Task 17) | a creature's armour with its armour auras |
| `src/engine/creature.ts` (modify, Task 19) | a creature's attack time with its haste and slow auras |
| `src/engine/types.ts` (modify, Task 12) | `RunState.buffs` |
| `tools/raid-buffs.ts` (create, Task 14) | the received sets, sheet deltas and debuffs, for the explanations |
| `tests/golden/marrowgar.json` (renew, Tasks 16, 19) | the reference runs |
| `tests/engine-sheet-haste.test.ts`, `engine-raid-provisions.test.ts`, `engine-raid-buffs.test.ts`, `engine-raid-blessings.test.ts`, `engine-creature-debuffs.test.ts`, `engine-raid-debuffs.test.ts` (create); `engine-druid-area-aura.test.ts`, `engine-received.test.ts` (modify) | the tests |

---

## S5a3: buffs from the composition

### Task 10: The haste auras by the handlers' rule 3; MELEE_SLOW in the sheet

Improved Moonkin Form's raid aura (50172, MELEE_SLOW 193 +3 %, SAE l.4806–4828: HandleModCombatSpeedPct changes the cast time and every
attack time) and Improved Icy Talons (55610, MOD_MELEE_HASTE 138 +20 %, HandleModMeleeSpeedPct SAE l.4840–4857) reach the runners' sheets in
S5a3. The sheet reads 138 and 192 today (sheet.ts l.495, l.559) but not 193, and not through the handlers' group value (finding 2 of the
first file). The handlers apply arriving auras one by one: an aura whose group (found as `handlerGroupValue` finds it) already holds an
equal or larger amount adds nothing; a larger one replaces the held one's share (SAE l.4812–4823). `handlerApplied` replays that in the
input's order.

**Files:**
- Modify: `src/engine/spells/stacking.ts` (add `handlerApplied`)
- Modify: `src/engine/character/sheet.ts:495-496` (meleeHaste, spellHaste), `:559-560` (`hasteBoth`, `hasteMain`)
- Modify: `src/engine/spells/swing.ts:83-125` (`attackSpeedOf`: the group check from the data; `hastedTime` exported)
- Test: `tests/engine-sheet-haste.test.ts`

- [ ] **Step 1: Read the open readings**

1. SAE l.4774–4857: HandleModCastingSpeed (HASTE_SPELLS 65, l.4784), HandleModCastingSpeedNotStack (216: read whether it takes the largest
   only), HandleModCombatSpeedPct (193, l.4806–4828: cast time and the three attack times), HandleModMeleeSpeedPct (138, l.4840–4857: the
   melee hands), HandleModMeleeRangedSpeedPct (192: melee and ranged, no group value?). Record which of them call the group value.
2. `node tools/spell-dump.ts 50172 55610`: 50172 effect 0 is 65 / 193 at 100 yd with +3 (bp 2 + 1, read it); 55610 effect 0 65 / 138 +20.
3. Player::UpdateMeleeHastMod / the sheet's `meleeHaste` and `spellHaste` (sheet.ts l.495–496) are the character pane's percent; the cast
   time the runner uses is `castSpeedOf` (damage.ts l.40: from `sheet.spellHaste`). Confirm that a MELEE_SLOW of +3 gives the cast speed
   × 100/103 (ApplyCastTimePercentMod U l.13118–13127 for a positive value).

- [ ] **Step 2: Write the failing test**

Create `tests/engine-sheet-haste.test.ts`:

```ts
// S5a3 Task 10: the haste auras through the handlers (SAE l.4774–4857) and their group value (U l.4333–4355); MELEE_SLOW in the sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { handlerApplied } from "../src/engine/spells/stacking.ts";

test("handlerApplied: in one rule-3 group the larger replaces the smaller; a smaller or equal one after adds nothing (SAE l.4812–4823)", () => {
  const ff = { spell: 55095, aura: 138, misc: 0, amount: -14 }, jotj = { spell: 68055, aura: 138, misc: 0, amount: -20 };
  assert.deepEqual(handlerApplied([ff, jotj]).map((e) => e.amount), [-20]);
  assert.deepEqual(handlerApplied([jotj, ff]).map((e) => e.amount), [-20]);
});

test("Improved Moonkin Form's MELEE_SLOW +3 speeds the casts: spell haste × 1.03 (HandleModCombatSpeedPct SAE l.4806–4828)", () => {
  const base = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const imf = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [50172] });
  assert.ok(Math.abs((1 + imf.spellHaste / 100) / (1 + base.spellHaste / 100) - 1.03) < 1e-9);
});

test("Improved Icy Talons' MOD_MELEE_HASTE +20 shortens the Death Knight's swing (ApplyAttackTimePercentMod U l.13134–13151)", () => {
  const base = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [] });
  const iit = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [55610] });
  assert.ok(iit.mainHand!.swing < base.mainHand!.swing);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-sheet-haste.test.ts`. Expected: FAIL (`handlerApplied` is not exported).

- [ ] **Step 4: Write it**

Append to `src/engine/spells/stacking.ts`:

```ts
/**
 * The effects a group-value handler leaves applied (HandleAuraModStat SAE l.4237, HandleModCastingSpeed l.4784, HandleModCombatSpeedPct
 * l.4812, HandleModMeleeSpeedPct l.4847), the auras arriving in the list's order: one whose group value (handlerGroupValue over those before
 * it) is at least its amount adds nothing; else the group value's share is taken off (its effect leaves the applied list) and its own is
 * added. `checkMisc` for MOD_STAT (by stat).
 */
export function handlerApplied<T extends GroupedEffect>(effects: readonly T[], checkMisc = false): T[] {
  const applied: T[] = [];
  effects.forEach((e, n) => {
    const before = effects.slice(0, n);
    const v = handlerGroupValue(e, before, checkMisc);
    if (Math.abs(v) >= Math.abs(e.amount) && v !== 0) return;
    if (v !== 0) { const k = applied.findIndex((x) => x.amount === v && x.aura === e.aura); if (k >= 0) applied.splice(k, 1); }
    applied.push(e);
  });
  return applied;
}
```

In `src/engine/character/sheet.ts`, import `handlerApplied`; replace l.495–496:

```ts
  // The haste handlers apply each aura over its group's value (SAE l.4784, 4812, 4847; stacking.ts handlerApplied). MELEE_SLOW 193 changes
  // the cast time and the attack times alike (HandleModCombatSpeedPct SAE l.4806–4828).
  const hasteOf = (aura: number) => handlerApplied(of(aura)).reduce((m, e) => m * (1 + e.amount / 100), 1);
  const meleeHaste = ((1 + bonus(CR.HASTE_MELEE) / 100) * hasteOf(AURA.MOD_MELEE_HASTE) * hasteOf(AURA.MOD_MELEE_RANGED_HASTE) * hasteOf(AURA.MELEE_SLOW) - 1) * 100;
  const spellHaste = ((1 + bonus(CR.HASTE_SPELL) / 100) * hasteOf(AURA.HASTE_SPELLS) * product(AURA.MOD_CASTING_SPEED_NOT_STACK) * hasteOf(AURA.MELEE_SLOW) - 1) * 100;
```

and l.559 (the hands' list, the handlers' applied amounts):

```ts
  const hasteBoth = [ratingF(CR.HASTE_MELEE), ...[AURA.MOD_MELEE_HASTE, AURA.MOD_MELEE_RANGED_HASTE, AURA.MELEE_SLOW, AURA.MOD_COMBAT_SPEED_252].flatMap((a) => handlerApplied(of(a)).map((e) => e.amount))];
```

Step 1's reading 1 decides whether 216 and 192 take the group value; where a handler does not, keep `product` for it and say so in the
comment.

In `src/engine/spells/swing.ts`, replace `HASTE_GROUP_CHECKED` (l.85–91) with the data: a held haste aura whose first rank is in a rule-3
group is not built (the group value across held and sheet auras), any other is applied as before:

```ts
import { groupsOf, groupRule, STACK_RULE } from "./stacking.ts";
/** A held haste aura in a same-effect group would need the handlers' group value across the sheet and the held auras: not built (S5a3). */
const inSameEffectGroup = (spell: number): boolean => groupsOf(spell).some((g) => groupRule(g) === STACK_RULE.EXCLUSIVE_SAME_EFFECT);
```

and in `attackSpeedOf` (l.105–120) `if (!HASTE_GROUP_CHECKED.has(aura.spell))` becomes `if (inSameEffectGroup(aura.spell))` with the error
text "its exclusive same-effect group across the sheet and the held auras is not built". Icy Talons 58578 has no group (checked 23 Nov
2026; the test `engine-dk-*` that holds it must still pass).

- [ ] **Step 5: Run the tests and the gate**

`node --test tests/engine-sheet-haste.test.ts tests/engine-sheet.test.ts tests/engine-sheet-weapon.test.ts tests/engine-sheet-parity.test.ts`,
`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no sheet holds two haste auras of one group, nor MELEE_SLOW).

- [ ] **Step 6: Stage**

`git add src/engine/spells/stacking.ts src/engine/character/sheet.ts src/engine/spells/swing.ts tests/engine-sheet-haste.test.ts`

---

### Task 11: The raid's provisions and the received set's resolution

Pure functions over a built world: who gives what to whom, and which of the offered buffs a unit holds. For buffs the stack rules decide
[Fable, 2 Dec 2026]: rule 4 takes the larger amount; rule 1 (and every other refusal of CanStackWith) keeps the existing one for an area
application (SA l.709–722) and the newer one for a cast buff (U l.4742–4751); rule 3 keeps both. "Newer" is the arrival time: an offer
carries the ms its buff arrived (a cast buff's at the build or when its blessing override came, an area application's when it was first
applied), ties by the cast list's order. **One exception:** the same cast buff from several providers (Gift of the Wild from Khaonan and from
Yegos) is held from the strongest application (its amounts after the talents' mods), then the raid's order, a runner's fixed share last
(`byHolderOrder`); the one held stays while it lasts (nobody casts it anew). The holder order also decides the boss debuffs (Task 18).

A member whose class and role bring something S5a does not build does not stop the run [Fable, 2 Dec 2026]: `missingProvisions` lists it,
and Task 12 logs it as a `notBuilt` event. A throw stays only for errors in the data (a runner's uncast spell not named in FIXED_SHARE).

**Files:**
- Create: `src/engine/raidBuffs.ts`
- Modify: `src/engine/character/received.ts` (`Received.since`)
- Test: `tests/engine-raid-provisions.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-raid-provisions.test.ts`:

```ts
// S5a3 Task 11: the raid's provisions (the provider table per member) and the received set's resolution by the stack rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { missingProvisions, raidProvisions, resolveReceived, strength } from "../src/engine/raidBuffs.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const world = () => buildScenario({ playbook: golden(), start: "pull", difficulty: "10n", seed: 1 }).world;
const unit = (w: ReturnType<typeof world>, name: string) => w.units.find((u) => u.name === name)!;

test("each member's provisions, with its caster's amounts; a runner's kit spells are not provisions, its uncast ones are the fixed share", () => {
  const w = world();
  const p = raidProvisions(w);
  const valdris = unit(w, "Valdris"), khaonan = unit(w, "Khaonan"), durgur = unit(w, "Durgur");
  assert.ok(p.some((x) => x.owner === valdris.id && x.spell === 53138 && x.kind === "area" && !x.fixed), "Abomination's Might, owned");
  assert.ok(p.some((x) => x.owner === valdris.id && x.spell === 57623 && x.fixed), "Horn of Winter: Valdris's fixed share");
  assert.ok(p.some((x) => x.owner === khaonan.id && x.spell === 48470 && x.fixed));
  const dev = p.find((x) => x.owner === durgur.id && x.spell === 48942)!;
  assert.ok(dev.amounts[0]! > 1205, "Durgur's Improved Devotion Aura raises its armour (his spell mods)");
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
  assert.equal(got[0]!.from, yegos.id);
});

test("a debuff provision's amounts are its owner's (castAmounts): Yegos's Faerie Fire is stronger than Khaonan's (Improved Faerie Fire)", () => {
  const w = world();
  const ff = raidProvisions(w).filter((x) => x.spell === 770);
  assert.ok(strength(ff.find((x) => x.owner === unit(w, "Yegos").id)!) > strength(ff.find((x) => x.owner === unit(w, "Khaonan").id)!));
});

test("a raid with a shaman runs; what it would bring that S5a does not build is listed, not thrown [Fable]", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).slice(0, 9), { name: "Thrall", cls: "shaman", role: "melee" }];
  const w = buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1 }).world;
  const thrall = unit(w, "Thrall");
  assert.doesNotThrow(() => raidProvisions(w));
  assert.ok(missingProvisions(w).some((m) => m.owner === thrall.id && m.why.startsWith("a totem")));
});

test("Improved Devotion Aura only with the same paladin's Devotion Aura (CheckAreaTarget PAL l.2146–2170)", () => {
  const w = world();
  const durgur = unit(w, "Durgur"), teresa = unit(w, "Teresa");
  const p = raidProvisions(w);
  const imp = p.find((x) => x.owner === durgur.id && x.spell === 63514)!;
  assert.deepEqual(resolveReceived(teresa, [{ provision: imp, mask: 0b1, at: 0 }], []), []);
  const dev = p.find((x) => x.owner === durgur.id && x.spell === 48942)!;
  assert.deepEqual(resolveReceived(teresa, [{ provision: dev, mask: 0b1, at: 0 }, { provision: imp, mask: 0b1, at: 0 }], []).map((r) => r.spell), [48942, 63514]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-raid-provisions.test.ts`. Expected: FAIL (`raidBuffs.ts` does not exist).

- [ ] **Step 3: Write it**

In `src/engine/character/received.ts`, `Received` gains `since?: number` ("the ms it arrived: S5a3's resolution reads it for rule 1's
newer cast buff; receivedInput does not"). In `src/engine/character/providers.ts` nothing changes.

Create `src/engine/raidBuffs.ts`:

```ts
// The raid's buffs and boss debuffs from its composition (stage S5a3–S5a4, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md):
// each member brings what the provider table (character/providers.ts, tools/character-data.ts) gives its class and role; a runner gives
// its kit's through the runner and the rest through the fixed share (providers.ts FIXED_SHARE). The received set is resolved by
// AzerothCore's stack rules (spells/stacking.ts) and fed to the sheet (character/received.ts). This file: the provisions and the
// resolution (Task 11), the system and the lifetimes (Task 12), the blessings (Task 15), the debuffs (Task 18).

import type { Unit, World } from "./types.ts";
import { inWorld } from "./world.ts";
import { castAmounts } from "./character/sheet.ts";
import { FIXED_SHARE, type Provision } from "./character/providers.ts";
import { KITS } from "./character/specs.ts";
import { firstRankOf, notBuiltOf, providersOf, recordOf } from "./spells/data.ts";
import { casterState } from "./spells/state.ts";
import { canStackWith, checkSpellGroupStackRules, highestExclusive, STACK_RULE } from "./spells/stacking.ts";
import type { Received } from "./character/received.ts";

/** A member's provision in a run: the provider table's entry, its owner, the owner's amounts, whether it is a runner's fixed share. */
export interface RaidProvision extends Provision { owner: number; amounts: Record<number, number>; fixed: boolean }

/**
 * The raid's provisions in the raid's order (unit id), each member's in the table's order. A runner (a unit with casterState) gives:
 * - its area auras (owned, as a model's);
 * - not its procs and hand-named ones: its runner procs and scripts give them (Improved Scorch through Almaamanar's Scorch);
 * - its cast buffs and debuffs whose `via` its kit casts: none today (they would be its own casts); the others are its fixed share, each
 *   named in FIXED_SHARE (an unnamed one is an error in the data).
 * A model member gives all of its provisions. Amounts: each as its owner casts it (castAmounts, S5a1 Task 7: a debuff's per-level part
 * too). What a member would bring that S5a does not build is not here: missingProvisions.
 */
export function raidProvisions(world: World): RaidProvision[] {
  const out: RaidProvision[] = [];
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.cls || !u.role || !u.sheet) continue;
    const key = `${u.cls}:${u.role}`;
    const runner = casterState(u) !== undefined;
    for (const p of providersOf(key)) {
      let fixed = false;
      if (runner && p.kind !== "area") {
        if (p.source === "proc" || p.source === "hand") continue;
        if (KITS[key]?.includes(p.via)) continue;
        if (!FIXED_SHARE[key]?.includes(p.spell)) throw new Error(`${u.name}: ${p.spell} is neither cast by its kit nor named in FIXED_SHARE (providers.ts)`);
        fixed = true;
      }
      out.push({ ...p, effects: p.effects.map((e) => ({ ...e })), owner: u.id, amounts: castAmounts(u.sheet, p.spell), fixed });
    }
  }
  return out;
}

/**
 * What the raid's members would bring that S5a does not build (providers' notBuilt: totems, a proc's raid buff, an area debuff), by
 * member [Fable, 2 Dec 2026: the run starts; Task 12 logs each as a `notBuilt` event, Task 14 lists them in the editor and the tool].
 */
export function missingProvisions(world: World): { owner: number; spell: number; why: string }[] {
  return inWorld(world).filter((u) => u.kind === "player" && u.cls && u.role)
    .flatMap((u) => notBuiltOf(`${u.cls}:${u.role}`).map((n) => ({ owner: u.id, spell: n.spell, why: n.why })));
}

/** A provision's strength: the sum of its amounts' absolute values (the talents' mods included). */
export const strength = (p: RaidProvision): number => Object.values(p.amounts).reduce((a, x) => a + Math.abs(x), 0);

/**
 * Who of several providers of one spell holds it [Fable, 2 Dec 2026]: the strongest application (its amounts after the talents' mods),
 * then the raid's order; a runner's fixed share last. For the same cast buff from several providers and for the boss debuffs only.
 */
export function byHolderOrder<T extends { provision: RaidProvision }>(offers: readonly T[]): T[] {
  return [...offers].sort((a, b) => Number(a.provision.fixed) - Number(b.provision.fixed) || strength(b.provision) - strength(a.provision) || a.provision.owner - b.provision.owner);
}

/**
 * One offer to a receiver: a provision, the effects of it that reach the receiver (a bit mask by effect index), the ms its buff arrived
 * (a cast buff's from the cast list; an area application's now, unless held), and its place in the receiver's cast list (ties).
 */
export interface Offer { provision: RaidProvision; mask: number; at: number; seq?: number }

const allMask = (p: Provision): number => p.effects.reduce((m, e) => m | (1 << e.i), 0);
const ownPassives = (unit: Unit): number[] => (unit.sheet?.auras ?? []).filter((id) => !unit.received?.some((r) => r.spell === id));
const isCast = (p: Provision): boolean => p.kind === "cast" || p.kind === "blessing";

/**
 * The buffs `unit` holds of those offered, by AzerothCore's stack rules, `current` being what it holds now:
 * - its own passives are there first; an offer of one of them is its own effect (the owner holds its own area aura);
 * - the same cast buff (one rank chain) from several providers: the held one while offered, else the first in holder order (byHolderOrder)
 *   [Fable, 2 Dec 2026]; the others are not offered;
 * - the rest in arrival order (a held one at its `since`, a new one at its offer's `at`; ties by `seq`, then the owner), each against what
 *   is kept (canStackWith, SA l.2061–2208): rule 4 (EXCLUSIVE_HIGHEST) the larger amount (IsHighestExclusiveAuraEffect U l.4367–4410);
 *   any other refusal: an area application is refused, the one there stays (SA l.709–722); a cast buff, the newer, replaces the kept one
 *   (_RemoveNoStackAurasDueToAura U l.4742–4751); rule 3 refuses nothing (both stay);
 * - a cast buff against an own passive is not built (an error);
 * - a provision that `requires` an aura keeps only with that aura from the same owner (CheckAreaTarget, PAL l.2146–2170).
 */
export function resolveReceived(unit: Unit, offers: readonly Offer[], current: readonly Received[]): Received[] {
  const own = ownPassives(unit);
  const heldOf = (o: Offer) => current.find((r) => r.spell === o.provision.spell && r.from === o.provision.owner);
  // The exception: one holder per cast buff offered by several.
  const chosen: Offer[] = [];
  const byChain = new Map<number, Offer[]>();
  for (const o of offers) {
    if (!isCast(o.provision)) { chosen.push(o); continue; }
    const k = firstRankOf(o.provision.spell);
    byChain.set(k, [...(byChain.get(k) ?? []), o]);
  }
  for (const list of byChain.values()) chosen.push(list.find((o) => heldOf(o)) ?? byHolderOrder(list)[0]!);
  const arrival = (o: Offer) => heldOf(o)?.since ?? o.at;
  const ordered = [...chosen].sort((a, b) => arrival(a) - arrival(b) || (a.seq ?? Infinity) - (b.seq ?? Infinity) || a.provision.owner - b.provision.owner);
  const kept: Offer[] = [];
  const amountOf = (o: Offer) => { const i = o.provision.effects[0]!.i; return o.provision.amounts[i] ?? recordOf(o.provision.spell)!.effects.find((e) => e.i === i)!.points; };
  for (const o of ordered) {
    const p = o.provision;
    if (own.includes(p.spell)) continue;
    const next = { spell: p.spell, caster: p.owner, area: p.kind === "area" };
    if (own.some((s) => !canStackWith(next, { spell: s, caster: unit.id, area: false }))) {
      if (isCast(p)) throw new Error(`${unit.name}: cast buff ${p.spell} against its own passive is not built`);
      continue;
    }
    let refuse = false;
    for (const k of [...kept]) {
      const kp = k.provision;
      if (canStackWith(next, { spell: kp.spell, caster: kp.owner, area: kp.kind === "area" })) continue;
      if (checkSpellGroupStackRules(p.spell, kp.spell) === STACK_RULE.EXCLUSIVE_HIGHEST) {
        const r = highestExclusive({ spell: p.spell, amount: amountOf(o), mask: o.mask, maxDuration: p.duration }, { spell: kp.spell, amount: amountOf(k), mask: k.mask, maxDuration: kp.duration });
        if (r === "remove") kept.splice(kept.indexOf(k), 1); else if (r === "refuse") refuse = true;
        continue;
      }
      if (p.kind === "area") refuse = true; else kept.splice(kept.indexOf(k), 1);
    }
    if (!refuse) kept.push(o);
  }
  const result = kept.filter((o) => !o.provision.requires || kept.some((k) => k.provision.spell === o.provision.requires && k.provision.owner === o.provision.owner)
    || (o.provision.owner === unit.id && own.includes(o.provision.requires)));
  return result.map((o) => ({ spell: o.provision.spell, from: o.provision.owner, amounts: { ...o.provision.amounts }, since: arrival(o),
    ...(o.mask !== allMask(o.provision) ? { mask: o.mask } : {}) }));
}
```

Notes for the implementer:
- A held buff keeps its `since`, so a map rebuild gives the same order and the same result: no buff flips between two maps.
- `amountOf` reads the first effect that reaches others; a rule-4 group whose members differ in their first effect's aura type is an error
  to add if Step 4 finds one (none in the default raid: 1089, 1088, 1086 are single-effect).
- Durgur (the provider of Devotion Aura) is himself a receiver of his own provision: `own` holds what his sheet gives without received
  buffs, so his Devotion Aura comes through the offer to himself (an owner holds its own area aura, SA l.2933–2937).
- `since` is in `unit.received` and so in `setReceived`'s "same set" comparison: a held buff keeps it, so an unchanged set stays unchanged.

- [ ] **Step 4: Run the tests**

`node --test tests/engine-raid-provisions.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: nothing calls
these in a run).

- [ ] **Step 5: Stage**

`git add src/engine/raidBuffs.ts src/engine/character/received.ts tests/engine-raid-provisions.test.ts`

---

### Task 12: The area maps, the lifetimes, the `received` event and the system (behind an option)

`raidBuffs` is a system: every 500 ms from the build (UPDATE_TARGET_MAP_INTERVAL, SA l.45) it maps each area provision over the raid
(areaAura.ts `inMap`: raid or party, alive, valid assist target, 3D within the effect's radius plus both combat reaches, strictly below,
GN l.1034–1059, O l.1261–1293), per effect; it offers each living unit its cast buffs (given at the build) and its area effects in range,
resolves and sets the received set. Lifetimes:
- an area aura ends with its owner's death (RemoveAllAurasOnDeath takes the owner's aura and its applications at once, U l.5423–5444):
  the kill hook remaps the dead owner's receivers in that step; out of range, at the next map (SA l.832–835);
- a cast buff of infinite duration stays when its provider dies; **a finite one runs out with its own duration from its provider's death**,
  as a debuff does [Fable, 2 Dec 2026: Horn of Winter's 120 s would otherwise outlive its provider]; while another provider of it lives,
  that one's offer takes it over when it runs out (S5a3's holder order, Task 11);
- every cast buff ends with the receiver's death (RemoveAllAurasOnDeath, U l.5427–5434: not death-persistent);
- at the build (before the pull) everyone holds the cast buffs of the raid (raid reach) or its party (party reach), and the area auras of
  the first map; their health and mana are full (the raid buffed out of combat).

**The stream is the run log** [Fable, 2 Dec 2026]: each change of a unit's received set is a typed `received` event (unit, spell, provider,
on or off), emitted by `setReceived`; each provision a member would bring that S5a does not build is a typed `notBuilt` event (unit,
spell, why) at the build, and the run goes on (Task 11 `missingProvisions`). The HUD's display of them comes later; the editor's results
and `tools/raid-buffs.ts` list the missing ones (Task 14).

Until Task 16 the system runs only with `ScenarioOptions.buffs: "composition"`; the default keeps S5a2's fixed set, so golden stays
identical (no run calls `setReceived`, so no `received` event appears). With "composition", a runner's sheet-owned areas (Tree of Life from
`ownedAreasOf`) would be mapped twice: the option drops them from the runner's state (only held areas stay) until Task 16 removes
`ownedAreasOf`.

**Files:**
- Modify: `src/engine/raidBuffs.ts`
- Modify: `src/engine/character/received.ts` (`setReceived` emits `received`)
- Modify: `src/engine/stream.ts` (the `received` event, beside `aura`, l.18)
- Modify: `src/engine/spells/areaAura.ts:89-98` (`inMap` exported for an owner without casterState)
- Modify: `src/engine/types.ts` (RunState, after its last field)
- Modify: `src/engine/scenario.ts` (ScenarioOptions; `buildScenario` after the positions, l.165–169; `systemsFor`)
- Test: `tests/engine-raid-buffs.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-raid-buffs.test.ts`:

```ts
// S5a3 Task 12: the raid's buffs from its composition, their maps and lifetimes (buildScenario's buffs: "composition").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const built = () => buildScenario({ playbook: golden(), start: "pull", difficulty: "10n", seed: 1, buffs: "composition" });
const spellsOf = (u: { received?: { spell: number }[] }) => (u.received ?? []).map((r) => r.spell);
const named = (world: ReturnType<typeof built>["world"], name: string) => world.units.find((u) => u.name === name)!;

test("at the build everyone holds the raid's cast buffs and the first map's area auras, at full health and mana", () => {
  const { world } = built();
  for (const u of world.units.filter((x) => x.kind === "player")) {
    for (const spell of [48470, 48162, 43002, 57623]) assert.ok(spellsOf(u).includes(spell) || u.sheet!.auras.includes(spell), `${u.name} ${spell}`);
    assert.equal(u.hp, u.maxHp, u.name);
  }
  const teresa = named(world, "Teresa");
  assert.ok(spellsOf(teresa).includes(53138) || spellsOf(teresa).includes(19506), "one of the attack power auras (1029)");
});

test("each change of a received set is a `received` event: unit, spell, provider, on or off", () => {
  const { world, systems } = built();
  const teresa = named(world, "Teresa"), yegos = named(world, "Yegos");
  const on = eventsOf(world.events, "received").filter((e) => e.unit === teresa.id && e.on);
  for (const r of teresa.received!) assert.ok(on.some((e) => e.spell === r.spell && e.from === r.from), `${r.spell}`);
  run(world, 1000, systems);
  kill(world, yegos);
  assert.ok(eventsOf(world.events, "received").some((e) => e.unit === teresa.id && e.spell === 24907 && e.from === yegos.id && !e.on));
});

test("a raid with a shaman runs; each provision S5a does not build is a `notBuilt` event at the build [Fable]", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).slice(0, 9), { name: "Thrall", cls: "shaman", role: "melee" }];
  const { world, systems } = buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1, buffs: "composition" });
  const thrall = named(world, "Thrall");
  assert.ok(eventsOf(world.events, "notBuilt").some((e) => e.unit === thrall.id && e.why.startsWith("a totem")));
  assert.doesNotThrow(() => run(world, 2000, systems));
});

test("an area aura ends with its owner's death in the same step; an infinite or long cast buff stays", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const yegos = named(world, "Yegos"), teresa = named(world, "Teresa");
  assert.ok(spellsOf(teresa).includes(24907), "Moonkin Aura while Yegos lives");
  const gotw = teresa.received!.find((r) => r.spell === 48470)!;
  kill(world, yegos);
  assert.ok(!spellsOf(teresa).includes(24907), "gone with Yegos");
  assert.ok(spellsOf(teresa).includes(48470), "Gift of the Wild stays (its hour runs from the death)");
  assert.equal(teresa.received!.find((r) => r.spell === 48470)!.from, gotw.from);
});

test("a finite cast buff runs out with its own duration from its provider's death; another living provider takes it over [Fable]", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const valdris = named(world, "Valdris"), kalexand = named(world, "Kalexand"), teresa = named(world, "Teresa");
  const holder = teresa.received!.find((r) => r.spell === 57623)!.from!;
  const other = holder === valdris.id ? kalexand : valdris;
  kill(world, world.units[holder]!);
  run(world, 119000, systems);
  assert.equal(teresa.received!.find((r) => r.spell === 57623)!.from, holder, "Horn of Winter still the dead one's, 119 s on");
  run(world, 1500, systems);
  assert.equal(teresa.received!.find((r) => r.spell === 57623)!.from, other.id, "run out: the living one's");
  kill(world, other);
  run(world, 121000, systems);
  assert.ok(!spellsOf(teresa).includes(57623), "no Death Knight left: gone 120 s after the last one's death");
});

test("out of range at a map rebuild the area effect goes; back in range it comes (every 500 ms)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const durgur = named(world, "Durgur"), stellena = named(world, "Stellena");
  stellena.pos = { x: durgur.pos.x + 60, y: durgur.pos.y };
  run(world, 500, systems);
  assert.ok(!spellsOf(stellena).includes(48942), "Devotion Aura reaches 40 yd");
  stellena.pos = { ...durgur.pos };
  run(world, 500, systems);
  assert.ok(spellsOf(stellena).includes(48942));
});

test("the receiver's death ends its cast buffs (RemoveAllAurasOnDeath)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const teresa = named(world, "Teresa");
  kill(world, teresa);
  run(world, 500, systems);
  assert.deepEqual(teresa.received, []);
});

test("Trueshot Aura's attack power (45 yd) and ranged attack power (100 yd) by their own radii", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const ocnan = named(world, "Ocnan"), stalorent = named(world, "Stalorent");
  stalorent.pos = { x: ocnan.pos.x + 60, y: ocnan.pos.y };
  run(world, 500, systems);
  const r = stalorent.received!.find((x) => x.spell === 19506 || x.spell === 53138);
  assert.ok(r, "Valdris's or Ocnan's aura reaches 60 yd");
  if (r!.spell === 19506) assert.equal(r!.mask, 0b01, "only effect 0 (100 yd)");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-raid-buffs.test.ts`. Expected: FAIL (`buffs` is not an option).

- [ ] **Step 3: The `received` event**

In `src/engine/stream.ts`, beside the `aura` event (l.18):

```ts
  /** A unit's received buff came or went (S5a3, character/received.ts setReceived): its spell, its provider (null: a fixed set). */
  | { t: number; e: "received"; unit: number; spell: number; from: number | null; on: boolean }
  /** A provision a member would bring that S5a does not build (S5a3, raidBuffs.ts missingProvisions): the member, the spell, why. */
  | { t: number; e: "notBuilt"; unit: number; spell: number; why: string }
```

In `src/engine/character/received.ts`, `setReceived` emits the differences by spell and provider, those that go first, before it swaps
the sheet (`emit` from `../world.ts`):

```ts
  const key = (r: Received) => `${r.spell}/${r.from}`;
  const before = new Set((unit.received ?? []).map(key)), after = new Set(list.map(key));
  for (const r of unit.received ?? []) if (!after.has(key(r))) emit(world, { e: "received", unit: unit.id, spell: r.spell, from: r.from, on: false });
  for (const r of list) if (!before.has(key(r))) emit(world, { e: "received", unit: unit.id, spell: r.spell, from: r.from, on: true });
```

(`_world` becomes `world`.) A change of amounts or mask alone emits nothing (the same buff from the same provider).

- [ ] **Step 4: The system**

In `src/engine/spells/areaAura.ts`, export `inMap` (l.89) with an area shape any owner has:

```ts
/** AnyGroupedUnitInObjectRangeCheck (GN l.1038–1052) of `u` against an owner (a runner or a model unit), the owner itself excluded. */
export function inMap(world: World, owner: Unit, area: { spell: number; raid: boolean; radius: number }, u: Unit): boolean {
```

(its body unchanged).

In `src/engine/types.ts`, RunState gains:

```ts
  /**
   * The raid's buffs from its composition (raidBuffs.ts): the provisions; each unit's cast buffs, each with the world ms it runs out at
   * (set at its provider's death for a finite one); the next map.
   */
  buffs?: { provisions: import("./raidBuffs.ts").RaidProvision[]; cast: Record<number, CastHeld[]>; mapAt: number };
```

with `export interface CastHeld { spell: number; from: number; at: number; until?: number }` beside it (`at`: the ms it was cast, the
arrival rule 1 compares, Task 11).

Append to `src/engine/raidBuffs.ts`:

```ts
import { inMap, UPDATE_TARGET_MAP_INTERVAL } from "./spells/areaAura.ts";
import { setReceived } from "./character/received.ts";
import { emit } from "./world.ts";
import { castHooks } from "./spells/hooks.ts";
import type { System } from "./world.ts";
import type { CastHeld } from "./types.ts";

/** The offers to `u` now: its cast buffs (not run out), and each living owner's area provision with the effects whose radius reaches it. */
function offersTo(world: World, u: Unit): Offer[] {
  const b = world.run!.buffs!;
  if (!u.alive) return [];
  const out: Offer[] = [];
  (b.cast[u.id] ?? []).forEach((r, seq) => {
    const p = b.provisions.find((x) => x.spell === r.spell && x.owner === r.from && (x.kind === "cast" || x.kind === "blessing"));
    if (p) out.push({ provision: p, mask: allMask(p), at: r.at, seq });
  });
  for (const p of b.provisions) {
    if (p.kind !== "area") continue;
    const owner = world.units[p.owner]!;
    if (!owner.alive) continue;
    let mask = 0;
    for (const e of p.effects) if (owner === u || inMap(world, owner, { spell: p.spell, raid: p.reach === "raid", radius: e.radius }, u)) mask |= 1 << e.i;
    if (mask) out.push({ provision: p, mask, at: world.time });
  }
  return out;
}

/** Each player's received set from its offers now (resolveReceived), into its sheet (setReceived). */
function remap(world: World, at: number): void {
  for (const u of inWorld(world)) if (u.kind === "player" && u.sheet) setReceived(world, u, resolveReceived(u, offersTo(world, u), u.received ?? []), at);
}

/**
 * The build's buffs (buildScenario, after everyone stands where the start has them): the provisions, each unit's cast buffs (raid reach:
 * the raid; party reach: its subgroup, IsInPartyWith), the first map; health and mana full (the raid buffed before the pull). The
 * blessings join the cast lists in Task 15 (assignBlessings).
 */
export function initRaidBuffs(world: World): void {
  const run = world.run!;
  const players = inWorld(world).filter((u) => u.kind === "player");
  // Each sheet back to its own (S5a2's fixed set off): own passives are what it holds without received buffs (resolveReceived reads them).
  for (const u of players) setReceived(world, u, [], world.time);
  const provisions = raidProvisions(world);
  const cast: Record<number, CastHeld[]> = {};
  for (const u of players) cast[u.id] = provisions.filter((p) => p.kind === "cast" && (p.reach === "raid" || world.units[p.owner]!.group === u.group))
    .map((p) => ({ spell: p.spell, from: p.owner, at: world.time }));
  run.buffs = { provisions, cast, mapAt: world.time + UPDATE_TARGET_MAP_INTERVAL };
  // What S5a does not build: logged, the run goes on [Fable, 2 Dec 2026].
  for (const m of missingProvisions(world)) emit(world, { e: "notBuilt", unit: m.owner, spell: m.spell, why: m.why });
  remap(world, world.time);
  for (const u of players) { u.hp = u.maxHp; if (u.maxPower !== undefined && u.cls !== "deathknight") u.power = u.maxPower; }
}

/**
 * The system: a receiver's death ends its cast buffs (RemoveAllAurasOnDeath U l.5427–5434); a cast buff that ran out (its dead provider's
 * duration) leaves the lists and the sets at once; a map every 500 ms.
 */
export const raidBuffs: System = (world) => {
  const b = world.run?.buffs;
  if (!b) return;
  let changed = false;
  for (const u of inWorld(world)) {
    const list = b.cast[u.id] ?? [];
    if (!u.alive && list.length) { b.cast[u.id] = []; setReceived(world, u, [], world.time); continue; }
    const kept = list.filter((r) => r.until === undefined || r.until > world.time);
    if (kept.length !== list.length) { b.cast[u.id] = kept; changed = true; }
  }
  if (!changed && world.time < b.mapAt) return;
  if (world.time >= b.mapAt) b.mapAt = world.time + UPDATE_TARGET_MAP_INTERVAL;
  remap(world, world.time);
};

/**
 * A provider's death (the kill hook): its area auras' applications go at once (U l.5423–5444); its finite cast buffs on each receiver run
 * out with their own duration from now [Fable, 2 Dec 2026]; areaAura.ts's held areas go as before.
 */
function providerGone(world: World, unit: Unit, at: number): void {
  const b = world.run?.buffs;
  if (!b) return;
  for (const list of Object.values(b.cast)) for (const r of list) {
    if (r.from !== unit.id || r.until !== undefined) continue;
    const p = b.provisions.find((x) => x.owner === r.from && x.spell === r.spell)!;
    if (p.duration !== -1) r.until = at + p.duration;
  }
  if (b.provisions.some((p) => p.owner === unit.id && p.kind === "area")) remap(world, at);
}
const leaveHeld = castHooks.leaveOwnedAreas;
castHooks.leaveOwnedAreas = (world, unit, at) => { leaveHeld?.(world, unit, at); providerGone(world, unit, at); };
```

`raidBuffs.ts` must be imported where `areaAura.ts` sets `castHooks.leaveOwnedAreas` first (runner.ts imports areaAura.ts): import
`raidBuffs.ts` from `scenario.ts` after `./spells/runner.ts` so the chain wraps the held-area hook (the death test fails if it is
overwritten).

In `src/engine/scenario.ts`:
- ScenarioOptions gains:

```ts
  /**
   * The raid's buffs: "fixed" (S5a2's: every player the old RAID_BUFFS, provider null) or "composition" (S5a3: raidBuffs.ts). Default
   * "fixed" until S5a3's declared golden step (Task 16), which removes the option.
   */
  buffs?: "fixed" | "composition";
```

- after the ground heights (l.167) and before `run.nextTick = 0`:

```ts
  if (options.buffs === "composition") {
    // Task 12's transition (removed in Task 16 with ownedAreasOf): the raid buff system owns the sheet's areas.
    for (const u of inWorld(world)) { const s = casterState(u); if (s) s.areaAuras = s.areaAuras.filter((a) => a.held); }
    initRaidBuffs(world);
  }
```

- `systemsFor(module)` gains the system after the spell runner and before the module's effects:
  `[…, bots, spellRunner(casterDecider, casterOffGcdDecider), raidBuffs, ...module.systems.effects, expireAuras, …]`. It does nothing
  without `run.buffs` (the fixed default), so golden stays identical.

- [ ] **Step 5: Run the tests and the gate**

`node --test tests/engine-raid-buffs.test.ts tests/engine-raid-provisions.test.ts tests/engine-received.test.ts tests/engine-druid-area-aura.test.ts`,
`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

- [ ] **Step 6: Stage**

`git add src/engine/raidBuffs.ts src/engine/character/received.ts src/engine/stream.ts src/engine/spells/areaAura.ts src/engine/types.ts src/engine/scenario.ts tests/engine-raid-buffs.test.ts`

---

### Task 13: The models' healing taken from the sheet

A model unit's healing taken reads only the runner auras it holds (combat.ts `healTakenModifier` l.375–387). From S5a3 the Tree of Life's
and Improved Devotion Aura's +6 % (MOD_HEALING_PCT, group 1094) are in its sheet. SpellHealingBonusTaken's part without a spell
(U l.9487–9499) takes the smallest negative and the largest positive of all its auras (GetMaxNegativeAuraModifier,
GetMaxPositiveAuraModifier): the sheet's and the held ones alike, so rule 3 changes nothing there.

**Files:**
- Modify: `src/engine/combat.ts:367-387`
- Test: `tests/engine-raid-buffs.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

```ts
import { heal } from "../src/engine/combat.ts";

test("a model unit's healing taken reads its sheet's MOD_HEALING_PCT: the largest positive (U l.9487–9499)", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const teresa = world.units.find((u) => u.name === "Teresa")!, khaonan = world.units.find((u) => u.name === "Khaonan")!;
  assert.ok(teresa.sheet!.auras.includes(34123) || teresa.sheet!.auras.includes(63514));
  teresa.hp = 1;
  heal(world, khaonan, teresa, 0, 1000);
  assert.equal(teresa.hp, 1 + Math.round(1000 * 1.06));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-raid-buffs.test.ts`. Expected: FAIL (1001: the sheet's +6 % is not read).

- [ ] **Step 3: Write it**

In `healTakenModifier`, replace the runner auras' list (l.376–379) with every effect of the unit's auras, its sheet's and its held runner
ones:

```ts
  // The sheet's MOD_HEALING_PCT (its passives and its received buffs, S5a3) and the runner auras it holds, as one list: GetMaxNegative and
  // GetMaxPositiveAuraModifier read all of a unit's auras (U l.9487–9499).
  const runner = auraEffectsOf(unit).filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);
```

with `auraEffectsOf` imported from `./spells/mods.ts`. The modelled defensives (no record) stay in the loop below. Change the head comment
(l.367–374): "the sheet's and the held runner auras' MOD_HEALING_PCT".

- [ ] **Step 4: Run the tests and the gate**

`node --test tests/engine-raid-buffs.test.ts tests/engine-druid-area-aura.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: with the fixed set no model sheet holds a MOD_HEALING_PCT other than 0; if a run changes, the sheet
passive that does is named in the report, and the task stops).

- [ ] **Step 5: Stage**

`git add src/engine/combat.ts tests/engine-raid-buffs.test.ts`

---

### Task 14: `tools/raid-buffs.ts`, the evidence for the explanations

**Files:**
- Create: `tools/raid-buffs.ts`

- [ ] **Step 1: Write the tool**

```ts
// Each member's received buffs and sheet numbers in a run's build, against the old fixed set (specs.ts RAID_BUFFS), and the boss debuffs
// (S5a4): the evidence the declared golden steps explain their differences with (docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md).
//   node tools/raid-buffs.ts [--playbook server/playbooks/marrowgar.json] [--difficulty 10n] [--start pull]

import { readFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { receivedInput } from "../src/engine/character/received.ts";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import type { World } from "../src/engine/types.ts";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const playbook = JSON.parse(readFileSync(arg("playbook", "tests/golden/marrowgar.playbook.json"), "utf8"));
const { world } = buildScenario({ playbook, start: arg("start", "pull") as Start, difficulty: arg("difficulty", "10n") as World["difficulty"], seed: 1 });
const name = (id: number) => `${recordOf(id)?.name ?? "?"} ${id}`;
const NUMBERS = ["maxHealth", "maxMana", "armor", "attackPower", "rangedAttackPower", "spellPower", "healingPower", "meleeCrit", "spellCrit", "meleeHaste", "spellHaste", "realDodge", "realParry", "mp5Casting"] as const;
for (const u of world.units.filter((x) => x.kind === "player")) {
  const own = u.sheet!.input;
  const old = sheetMemo(receivedInput(own, RAID_BUFFS.map((spell) => ({ spell, from: null }))));
  const got = (u.received ?? []).map((r) => `${name(r.spell)}${r.from === null ? "" : ` from ${world.units[r.from]!.name}`}${r.mask !== undefined ? ` mask ${r.mask}` : ""}`);
  console.log(`${u.name} (${u.cls}:${u.role}, group ${u.group})`);
  console.log(`  received: ${got.join("; ") || "(none)"}`);
  console.log(`  lost from the fixed set: ${RAID_BUFFS.filter((s) => !(u.received ?? []).some((r) => r.spell === s)).map(name).join("; ") || "(none)"}`);
  for (const k of NUMBERS) { const a = old[k] as number, b = u.sheet![k] as number; if (Math.abs(a - b) > 1e-9) console.log(`  ${k}: ${a.toFixed(2)} → ${b.toFixed(2)}`); }
  for (const [i, stat] of ["strength", "agility", "stamina", "intellect", "spirit"].entries()) if (old.stats[i] !== u.sheet!.stats[i]) console.log(`  ${stat}: ${old.stats[i]} → ${u.sheet!.stats[i]}`);
}
for (const c of world.units.filter((x) => x.kind !== "player" && x.auras.length)) console.log(`${c.name}: ${c.auras.map((a) => `${name(a.spell)} from ${world.units[a.source]?.name ?? a.source}`).join("; ")}`);
```

and at its end, what S5a does not build for this raid [Fable, 2 Dec 2026]:

```ts
import { missingProvisions } from "../src/engine/raidBuffs.ts";
const missing = missingProvisions(world);
console.log(`not built: ${missing.map((m) => `${world.units[m.owner]!.name}: ${name(m.spell)} (${m.why})`).join("; ") || "(none)"}`);
```

Until Task 16 the tool needs `buffs: "composition"` in its `buildScenario` call: add it there with the comment "Task 16 removes it", and
remove it in Task 16.

- [ ] **Step 2: Run it**

`node tools/raid-buffs.ts`. Expected: ten members, each with its received set (Gift of the Wild, Fortitude, Arcane Brilliance, Horn of
Winter for all; the area auras by group and range), the lost spells, the sheet numbers that moved, and "not built: (none)". Keep the output
for Task 16.

- [ ] **Step 3: The editor's results list what is not built**

The tactics editor's batch line (`src/tactics/TacticsPage.ts` l.345–364: the checks, then the deaths) gains the missing provisions of its
raid [Fable, 2 Dec 2026]:
- `src/engine/recording.ts`: `Summary` (l.58–71) gains `notBuilt?: { unit: string; spell: number; why: string }[]`, set by `summarise`
  from the run's `notBuilt` events (unit by name), **only when there is one** (`...(list.length ? { notBuilt: list } : {})`): the golden
  runs have none, so their summaries stay as they are;
- `TacticsPage.ts`: after the deaths, when `results[0].notBuilt` holds any, the part `${l.notBuilt}: ${names}`, each a member's name and
  the spell's name from the page's spell names (the client's Spell.dbc in the page's language, as the other spell names there;
  `tactics/pageSpells.ts`);
- `src/tactics/labels.ts`: `notBuilt` in enGB ("Not built") and deDE ("Nicht gebaut"), our own label, recorded in `docs/BROWSER-TEXT.md`
  with its source ("our label, S5a3").

A test in `tests/engine-raid-buffs.test.ts`: a raid with a shaman, `simulate(…).summary.notBuilt` names him; the default raid's summary has
no `notBuilt` field. `simulate` passes no `buffs` option before Task 16: give `SimulateOptions` the same optional `buffs` until then (Task
16 removes both). Check the line in the browser (Task 20).

- [ ] **Step 4: Stage**

`git add tools/raid-buffs.ts src/engine/recording.ts src/tactics/TacticsPage.ts src/tactics/labels.ts docs/BROWSER-TEXT.md tests/engine-raid-buffs.test.ts`

---

### Task 15: The blessings: one Greater Blessing per class, a small one as a member's override

[Fable, 2 Dec 2026.] The spec defines an absent playbook field as "the guides' default", with the source recorded; S5a3 gives exactly
that, so S5b adds only the field and the editor and stays golden-identical for the blessings. The rules:
- a Greater Blessing (TARGET_UNIT_TARGET_AREA_RAID_CLASS 61, 30 min) reaches the target's whole class in the raid
  (TARGET_CHECK_RAID_CLASS: `refUnit->getClass() != unitTarget->getClass()`, Spell.cpp l.9432–9434): **the default is one Greater Blessing
  per class** (`BLESSING_DEFAULTS.byClass`), from each of the raid's paladins in the raid's order, the first of the class's list that this
  paladin knows and the class was not given yet;
- where a member's role needs another blessing than its class's (the Death Knight tank beside the Death Knight melee; the druids), the
  member gets **the small blessing** (TARGET_UNIT_TARGET_ALLY 21, a `single` blessing provision, S5a1 Task 4) of what its role wants
  (`BLESSING_DEFAULTS.byRole`) from the same paladin, as an override: it is in the same group 1010 (rule 2, same caster), arrives after the
  Greater one, and the newer replaces the older (Task 11's rule 1 for cast buffs);
- the small blessing's 10 minutes count as held while its paladin lives [I] (no rebuff is modelled; Task 12's lifetimes: after the paladin's
  death it runs out with its own duration, as every finite cast buff);
- with no paladin, no blessing;
- the S5b editor shows each class with its members under it (out of S5a).

**Files:**
- Modify: `src/engine/character/providers.ts` (`BLESSING_DEFAULTS`, `SMALL_BLESSING`)
- Modify: `src/engine/raidBuffs.ts` (`assignBlessings`, called by `initRaidBuffs`)
- Test: `tests/engine-raid-blessings.test.ts`

- [ ] **Step 1: Prove the defaults from a guide, per class**

Read WotLK (3.x) raid guides for the paladin's blessing assignment and record each claim's source (URL, the section, a quote under 15 words).
Places to start (found 3 Dec 2026, not yet read): Warcraft Tavern's WotLK protection paladin guide
(https://warcrafttavern.com/wotlk/guides/pve-protection-paladin-tank), Icy Veins' WotLK Classic protection paladin spell summary
(https://www.icy-veins.com/wotlk-classic/protection-paladin-tank-pve-spell-summary), warcraft.wiki.gg "Greater Blessing"
(https://warcraft.wiki.gg/wiki/Greater_Blessing). Not Classic Era or TBC guides. Prove:
1. **the default per class** with one paladin: which Greater Blessing each class gets (Fable expects Kings for every class, Sanctuary for
   the tanks: say whether the guides give a tank's class Sanctuary or Kings with Sanctuary on the tank alone);
2. the role that needs another blessing than its class (the tank's Sanctuary) and the guides' word for giving it with a small blessing;
3. the second paladin's blessing per class (Might for the physical classes, Wisdom for the casters is the common reading: prove it or write
   what the guide says);
4. 25899's and 20911's effects and `spell_gen_damage_reduction_aura` (GEN l.2703–2740) with S5a1 Task 4's note: whether the receiver
   holds 68066 (and 67480) beside the blessing.

If the guides disagree with Fable's expectation, or none states it per class for 3.x, stop and report to the controller with the quotes: it
goes back to Fable.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-raid-blessings.test.ts`:

```ts
// S5a3 Task 15: one Greater Blessing per class (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434), a small one as a member's override
// (group 1010, rule 2: the newer replaces the older), by the guides' defaults (providers.ts BLESSING_DEFAULTS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1, buffs: "composition" }).world;
const BLESSINGS = [25898, 25899, 48934, 48938, 20217, 20911, 48932, 48936];
const blessingsOf = (u: { received?: { spell: number; from: number | null }[] }) => (u.received ?? []).filter((r) => BLESSINGS.includes(r.spell));

test("one paladin (Durgur): one blessing each, from him; the tanks Sanctuary (small where their class has Kings), everyone else Greater Kings", () => {
  const world = build(golden());
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  for (const u of world.units.filter((x) => x.kind === "player")) {
    const got = blessingsOf(u);
    assert.equal(got.length, 1, `${u.name}: group 1010 holds one per paladin`);
    assert.equal(got[0]!.from, durgur.id);
    if (u.role === "tank") assert.ok([25899, 20911].includes(got[0]!.spell), u.name);
    else assert.equal(got[0]!.spell, 25898, u.name);
  }
  // Valdris and Kalexand share a class: Kalexand the class's Greater Kings, Valdris the small Sanctuary over it.
  assert.equal(blessingsOf(world.units.find((u) => u.name === "Valdris")!)[0]!.spell, 20911);
  assert.equal(blessingsOf(world.units.find((u) => u.name === "Kalexand")!)[0]!.spell, 25898);
});

test("no paladin, no blessing", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).filter((m) => m.cls !== "paladin");
  for (const u of build(book).units.filter((x) => x.kind === "player")) assert.deepEqual(blessingsOf(u), [], u.name);
});

test("a paladin without Sanctuary's talent (holy, no 20911): no override can be Sanctuary; the tank keeps its class's Kings", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Durgur" ? { name: "Durgur", cls: "paladin", role: "healer" as const } : m));
  for (const u of build(book).units.filter((x) => x.kind === "player" && x.role === "tank")) assert.deepEqual(blessingsOf(u).map((b) => b.spell), [25898], u.name);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-raid-blessings.test.ts`. Expected: FAIL (nobody holds a blessing).

- [ ] **Step 4: Write it**

Append to `src/engine/character/providers.ts`:

```ts
/**
 * The guides' default blessings [Owner: B; the spec's meaning of an absent playbook field; Fable, 2 Dec 2026: by class, a member's override
 * by its role], in the order the raid's paladins give them (the first paladin the first entry it knows, the second the next):
 * - byClass: the Greater Blessing each class gets (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434);
 * - byRole: what a role wants; where it differs from its class's, the member gets the small blessing of it from the same paladin.
 * S5b's playbook field replaces a member's or a class's entry.
 *   Source: <Task 15 Step 1: the guide's URL, section and quote for each line below>
 */
export const BLESSING_DEFAULTS: { byClass: Readonly<Record<string, readonly number[]>>; byRole: Readonly<Record<string, readonly number[]>> } = {
  byClass: {
    warrior: [25898, 48934], paladin: [25898, 48934], hunter: [25898, 48934], rogue: [25898, 48934], deathknight: [25898, 48934],
    shaman: [25898, 48938], priest: [25898, 48938], mage: [25898, 48938], warlock: [25898, 48938], druid: [25898, 48938],
  },
  byRole: { tank: [25899, 25898], melee: [25898, 48934], hunter: [25898, 48934], ranged: [25898, 48938], healer: [25898, 48938] },
};
/** The small blessing (TARGET_UNIT_TARGET_ALLY 21, 10 min) of each Greater one, the override's spell: Kings, Sanctuary, Might, Wisdom. */
export const SMALL_BLESSING: Readonly<Record<number, number>> = { 25898: 20217, 25899: 20911, 48934: 48932, 48938: 48936 };
```

Step 1 fills the source line; a list the guides do not support is changed to theirs, and the report says so (the first entries are Fable's
expectation and are checked, never assumed). A class whose members want different blessings for one paladin is the case for an override.

Append to `src/engine/raidBuffs.ts`:

```ts
import { BLESSING_DEFAULTS, SMALL_BLESSING } from "./character/providers.ts";

/**
 * The blessings at the build: the raid's paladins in the raid's order. Paladin k gives each class present the first Greater Blessing of
 * BLESSING_DEFAULTS.byClass that it knows (a `blessing` provision of its own) and the class was not given yet: every member of that class
 * gets it (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434). A member whose role wants another blessing from that paladin (byRole's entry
 * at the same place, known to the paladin as a small blessing and not given to the member yet) gets the small one after it, as an override:
 * group 1010 (rule 2, same caster) keeps the newer (Task 11). They join the members' cast lists, cast at the build.
 */
export function assignBlessings(world: World, provisions: readonly RaidProvision[], cast: Record<number, CastHeld[]>): void {
  const knows = (owner: number, spell: number) => provisions.some((p) => p.owner === owner && p.kind === "blessing" && p.spell === spell);
  const paladins = [...new Set(provisions.filter((p) => p.kind === "blessing").map((p) => p.owner))].sort((a, b) => a - b);
  const players = inWorld(world).filter((u) => u.kind === "player" && u.cls && u.role);
  const givenToClass = new Map<string, Set<number>>(), givenToMember = new Map<number, Set<number>>();
  for (const owner of paladins) {
    for (const cls of [...new Set(players.map((u) => u.cls!))]) {
      const list = BLESSING_DEFAULTS.byClass[cls];
      if (!list) throw new Error(`no blessing default for class ${cls} (providers.ts BLESSING_DEFAULTS)`);
      const given = givenToClass.get(cls) ?? new Set<number>();
      const greater = list.find((s) => !given.has(s) && knows(owner, s));
      if (greater === undefined) continue;
      given.add(greater);
      givenToClass.set(cls, given);
      for (const u of players.filter((x) => x.cls === cls)) {
        (cast[u.id] ??= []).push({ spell: greater, from: owner, at: world.time });
        const mine = givenToMember.get(u.id) ?? new Set<number>();
        const wanted = BLESSING_DEFAULTS.byRole[u.role!]?.find((s) => !mine.has(s) && knows(owner, SMALL_BLESSING[s] ?? -1));
        const own = wanted !== undefined && wanted !== greater ? wanted : greater;
        mine.add(own);
        givenToMember.set(u.id, mine);
        if (own !== greater) cast[u.id]!.push({ spell: SMALL_BLESSING[own]!, from: owner, at: world.time });
      }
    }
  }
}
```

The override comes after the Greater one in the member's cast list (a later `seq` at the same `at`, Task 12's `offersTo`): Task 11's
resolution keeps the newer. A `byRole` list without an entry for a role is an error at load (a test over `CLASS_ROLES`' roles).

In `initRaidBuffs` (Task 12), after the cast lists and before `run.buffs = …`: `assignBlessings(world, provisions, cast);`. If Step 1
reading 4 found that the receiver holds 68066 beside Sanctuary, give it with the blessing as S5a1 Task 4's note says, and report it.

- [ ] **Step 5: Run the tests and the gate**

`node --test tests/engine-raid-blessings.test.ts tests/engine-raid-buffs.test.ts tests/engine-raid-provisions.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: the option is off in every golden run).

- [ ] **Step 6: Stage**

`git add src/engine/character/providers.ts src/engine/raidBuffs.ts tests/engine-raid-blessings.test.ts`

---

### Task 16: S5a3's declared golden step

**One declared step, one `--write`, after the controller has seen the numbers.** "No boss stops dying" is not a gate (spec "Checks": Might
and Wisdom no longer reach everyone); every boss that stops dying, every new wipe and every slower kill is explained and reported; nothing is
tuned.

**Files:**
- Modify: `src/engine/scenario.ts` (the `buffs` option goes; composition always)
- Modify: `src/engine/spells/areaAura.ts` (`ownedAreasOf`, `RECEIVED`, `SELF_ONLY_OWN`, `FORM_SPELLS` and their comments go; the head
  comment's "Which area auras a unit owns" points to the provider table)
- Modify: `src/engine/spells/runner.ts:110` (`areaAuras: []`), its import of `ownedAreasOf` (l.71)
- Modify: `src/engine/character/specs.ts:64-78` (RAID_BUFFS' comment: the S0 set, now only sheetOf's default outside a raid: the tests and
  the parity tools)
- Modify: `tools/raid-buffs.ts` (the option goes)
- Modify: `tests/engine-druid-area-aura.test.ts`, `tests/engine-received.test.ts`, `tests/engine-raid-buffs.test.ts`
- Renew: `tests/golden/marrowgar.json`

- [ ] **Step 1: Save and measure before (nothing of this task changed yet)**

- `node tools/golden.ts --save .golden-before/s5a3`
- The sims, each into `.golden-before/s5a3/sim-<boss>-<d>.txt`:
  `node tools/sim.ts --dps --playbook server/playbooks/marrowgar.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42`, and the
  same for marrowgar 25h, deathwhisper 10n, deathwhisper 10h, saurfang 10n.
- `node tools/raid-buffs.ts > .golden-before/s5a3/raid-buffs.txt` and the same with `--playbook server/playbooks/deathwhisper.json` and
  `saurfang.json` (each playbook's raid).

- [ ] **Step 2: Wire the composition**

- `scenario.ts`: drop the `buffs` option and the fixed set (the players' sheets start from `receivedInput(own, [])`, `received` empty);
  `initRaidBuffs(world)` always, after the ground heights; drop Task 12's `areaAuras` filter.
- `areaAura.ts`: delete `SELF_ONLY_OWN` (l.34–39), `FORM_SPELLS` and `RECEIVED` (l.40–42), `ownedAreasOf` (l.58–82); its imports of
  `FORM_PASSIVES, RAID_BUFFS`. The head comment (l.10–14) becomes: "Which area auras a unit owns: a sheet's (talents, forms) are the provider
  table's and the raid buff system's (raidBuffs.ts, S5a3: Abomination's Might, Tree of Life, the models' auras); this file keeps the held
  ones of a runner's own cast (Tranquility's party DUMMY, heldAreaChanged)".
- `runner.ts` l.110: `areaAuras: []`.
- `specs.ts` RAID_BUFFS' comment as in Files.

- [ ] **Step 3: Change the tests that held the old ownership**

`tests/engine-druid-area-aura.test.ts`:
- "Tree of Life's 34123: the raid within 100 yd holds it from the first map": the holders' `received` holds 34123 from Khaonan (not an
  `Aura` application), and their healing taken × 1.06 as before;
- "owned areas are the unit's own spells only: the received Devotion Aura (RAID_BUFFS) and Valdris's Abomination's Might stay self-only"
  becomes "Abomination's Might is Valdris's owned raid aura; Devotion Aura is Durgur's" (both in the others' `received`, from their owner);
- the range, death, Dominate Mind and subgroup tests: the same rules, read on `received`.

`tests/engine-received.test.ts` "S5a2: every player receives the old fixed set …" becomes "S5a3: every player's received set is its
composition's: one blessing each from Durgur (Sanctuary for the tanks, Kings for the others); Gift of the Wild from Yegos (Khaonan's is
the fixed share, last)". `tests/engine-raid-buffs.test.ts` and `tests/engine-raid-blessings.test.ts`: drop `buffs: "composition"`.

Run `npm test`, `npx tsc --noEmit -p .`. Expected: PASS.

- [ ] **Step 4: Every first difference explained**

`node tools/golden.ts --first-diff-from .golden-before/s5a3`. For each of the 36 runs, the first differing event is one of:
- (a) a Tree of Life 34123 `aura` event (on or off at a unit other than Khaonan) before, **replaced** after by a `received` event of the
  same unit, spell and owner (Task 12): the Tree's applications are in the receivers' sheets now, and the stream logs them as `received`
  [Fable, 2 Dec 2026]; or a `received` event at the build where the saved run had the next event;
- (b) an event of a runner (Valdris, Khaonan, Almaamanar) whose amount, crit, outcome or decision reads a sheet number `raid-buffs.txt` shows
  moved (name the number and the buff);
- (c) an event of a creature's swing or a model's damage at a unit whose sheet number moved (armour, dodge, parry, maximum health: name it);
- (d) a death whose time moved by (b) or (c).

Write the 36 lines as a table (run, event index, before, after, category, the buff and number). Anything outside (a)–(d) stops the task:
report it.

- [ ] **Step 5: Measure after**

The same sims into `.golden-before/s5a3/after-sim-<boss>-<d>.txt`; `node tools/raid-buffs.ts` for the three playbooks into
`after-raid-buffs-<boss>.txt`.

- [ ] **Step 6: Explain every change**

A table per configuration (boss, difficulty): per seed, kill time before → after (or "no kill"), deaths before → after, boss health left.
For each change name its cause from `raid-buffs.txt`:
- slower kills: the runners' damage (Valdris's attack power without Might, his stats under Sanctuary instead of Kings; Almaamanar's spell
  power and crit with Moonkin Aura);
- faster or slower healing: Khaonan's mana without Wisdom, his spell haste with Improved Moonkin Form;
- a boss that stops dying or a new wipe: which member died first, and which sheet number of its (maximum health, armour with the improved
  Devotion Aura, the provider's amounts: Improved Fortitude and Improved Mark of the Wild now reach everyone) moved;
- the finite cast buffs (Horn of Winter) after a provider's death (Task 12).

The models' damage and healing numbers do not change (their output models); say where a model's survival moved (its armour, health,
avoidance).

- [ ] **Step 7: Stop and report to the controller**

Report: the first-difference table (Step 4), the sims tables and explanations (Step 6), the received sets (Task 14's output), the open
points. **Do not run `--write`.** Wait for the controller.

- [ ] **Step 8: After the controller's go**

`node tools/golden.ts --write`, then `node tools/golden.ts` (`all 36 runs identical`).
Stage: `git add src/engine/scenario.ts src/engine/spells/areaAura.ts src/engine/spells/runner.ts src/engine/character/specs.ts tools/raid-buffs.ts tests/engine-druid-area-aura.test.ts tests/engine-received.test.ts tests/engine-raid-buffs.test.ts tests/engine-raid-blessings.test.ts tests/golden/marrowgar.json`

---

## S5a4: boss debuffs from the composition

**Faerie Fire's stack groups (S5a1, Fable 5 Dec 2026).** Spell group 1016's aura-type guess ties (101 and 186); `stacking.ts
sameEffectGroup` resolves both candidates and gets one answer: Faerie Fire's armour reduction (101) counts in 1019 (Minor Armor Debuffs)
with Sting, Curse of Weakness and Spore Cloud, its spell hit (186) in 1051 (Spell Hit Debuffs) with Misery; only the highest of each group
counts (rule 3). The answer rests on libstdc++ iterating a spell's groups in reverse insertion order (1051, 1019, 1016), Fable's reading,
not checked against the compiled server [I].

### Task 17: A creature's armour auras; the models' damage and provider debuffs

Two readers the debuffs need, built before any debuff is applied (golden identical):
- **a creature's armour** (melee.ts `armorOf` l.354–366 throws today for a creature's armour aura): Creature::UpdateArmor (SS l.1064–1068)
  is GetTotalAuraModValue(UNIT_MOD_ARMOR) (U l.11868–11884): (BASE_VALUE × BASE_PCT + TOTAL_VALUE) × TOTAL_PCT, with BASE_VALUE the
  template's armour, BASE_PCT GetTotalAuraMultiplierByMiscMask(MOD_BASE_RESISTANCE_PCT, 1) (SAE l.4159), TOTAL_VALUE the sum of
  MOD_RESISTANCE of the physical school (HandleAuraModResistance SAE l.4127–4143: each effect adds), TOTAL_PCT
  GetTotalAuraMultiplierByMiscMask(MOD_RESISTANCE_PCT, 1) (HandleModResistancePercent SAE l.4166–4185); int32 of it (SetArmor). Rule 3
  takes the largest of 1015 (Expose Armor, Sunder), 1016 (Faerie Fire), 1019 (the minor armour debuffs) through `auraProductF`.
  MOD_RESISTANCE_EXCLUSIVE 143 is not built (an error).
- **the models' damage** at a creature that holds a provider debuff: `takenModifier` (combat.ts l.310–317) throws on any runner aura with
  MOD_DAMAGE_PERCENT_TAKEN. The models' damage does not read the boss's debuffs (spec "Model bots keep their output models; … their numbers
  move only where a model reads a stat"): on a creature victim, an aura whose spell is a provider debuff is skipped by the check, any other
  runner aura still throws.
- **Vindication's −attack power** (MOD_ATTACK_POWER 99 on the creature) has no reader: the modules' creature damage is their own number, not
  AzerothCore's attack power. It is listed in `UNREAD_ON_CREATURES` with that reason [Fable, 2 Dec 2026, decision 6: yes; named in the night report as a deviation, Task 20], not an error.

**Files:**
- Modify: `src/engine/spells/melee.ts:347-366`
- Modify: `src/engine/combat.ts:296-317`
- Modify: `src/engine/raidBuffs.ts` (`isProviderDebuff`, `UNREAD_ON_CREATURES`)
- Test: `tests/engine-creature-debuffs.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-creature-debuffs.test.ts`:

```ts
// S5a4 Task 17: a creature's armour with its armour auras (Creature::UpdateArmor SS l.1064–1068, U l.11868–11884); the models' damage
// does not read a provider debuff on a creature (spec "Model bots keep their output models").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { creatureArmor } from "../src/engine/spells/melee.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { dealDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
/** The boss without any aura (from S5a4's step on, the build puts the raid's debuffs on him). */
const lab = () => {
  const { world } = buildScenario({ playbook: golden(), start: "pull", difficulty: "10n", seed: 1 });
  const boss = world.units.find((u) => u.kind === "boss")!;
  for (const a of [...boss.auras]) removeAuraEntry(world, boss, a, "default", 0);
  return { world, boss };
};

test("Expose Armor −20 % and Faerie Fire −5 % multiply (different groups 1015, 1016), as AddPct in float (U l.6026–6051)", () => {
  const { world, boss } = lab();
  const base = creatureArmor(world, boss);
  const rogue = world.units.find((u) => u.name === "Teresa")!, druid = world.units.find((u) => u.name === "Yegos")!;
  // The Expose Armor the rogue's trainer teaches (S5a1 Task 4: 8647, or 48669 with a flat amount; use the table's).
  applyAura(world, rogue, boss, spellInfo(8647), 0, unitRng(world, rogue));
  applyAura(world, druid, boss, spellInfo(770), 0, unitRng(world, druid));
  assert.equal(creatureArmor(world, boss), Math.trunc(Math.fround(base * addPct(addPct(Math.fround(1), -20), -5))));
});

test("a model's damage at a boss under Earth and Moon: its own amount (the models do not read the debuff), no error", () => {
  const { world, boss } = lab();
  const yegos = world.units.find((u) => u.name === "Yegos")!, teresa = world.units.find((u) => u.name === "Teresa")!;
  applyAura(world, yegos, boss, spellInfo(60433), 0, unitRng(world, yegos));
  const hp = boss.hp;
  dealDamage(world, teresa, boss, 0, 1000);
  assert.equal(hp - boss.hp, 1000);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-creature-debuffs.test.ts`. Expected: FAIL (`creatureArmor` is not exported).

- [ ] **Step 3: Write it**

In `src/engine/spells/melee.ts`, replace the creature branch of `armorOf` (l.363–365) with `return creatureArmor(world, victim);` and add:

```ts
/**
 * Creature::UpdateArmor (SS l.1064–1068): int32 of GetTotalAuraModValue(UNIT_MOD_ARMOR) (U l.11868–11884), in float: the template's armour
 * × MOD_BASE_RESISTANCE_PCT's multiplier (SAE l.4159), + the physical MOD_RESISTANCE (SAE l.4127–4143), × MOD_RESISTANCE_PCT's multiplier
 * (SAE l.4166–4185); both multipliers GetTotalAuraMultiplierByMiscMask, rule 3 included (mods.ts auraProductF). MOD_RESISTANCE_EXCLUSIVE is
 * not built.
 */
export function creatureArmor(world: World, victim: Unit): number {
  creatureVictim(victim);
  if (auraEffectsOf(victim).some((x) => x.aura === AURA.MOD_RESISTANCE_EXCLUSIVE && (x.misc & 1) !== 0)) throw new Error(`${victim.name}: MOD_RESISTANCE_EXCLUSIVE on a creature's armour is not built`);
  const phys = (e: { misc: number }) => (e.misc & 1) !== 0;
  const base = f(f(creatureOf(world, victim).armor) * auraProductF(victim, AURA.MOD_BASE_RESISTANCE_PCT, phys));
  const total = f(base + auraSum(victim, AURA.MOD_RESISTANCE, phys));
  return Math.trunc(f(total * auraProductF(victim, AURA.MOD_RESISTANCE_PCT, phys)));
}
```

(`auraSum`, `auraProductF` from `./mods.ts`.) `GetTotalAuraModValue` returns 0 when TOTAL_PCT ≤ 0 (l.11876): add that check.

In `src/engine/raidBuffs.ts`:

```ts
import { providersOf } from "./spells/data.ts";
/** Every provider debuff's spell (the provider table's debuffs of every class and role). */
const PROVIDER_DEBUFFS: ReadonlySet<number> = new Set(["warrior:tank", "warrior:melee", "paladin:tank", "paladin:healer", "paladin:melee", "hunter:hunter", "rogue:melee",
  "priest:healer", "priest:ranged", "deathknight:tank", "deathknight:melee", "shaman:healer", "shaman:melee", "shaman:ranged", "mage:ranged", "warlock:ranged",
  "druid:tank", "druid:healer", "druid:melee", "druid:ranged"].flatMap((k) => providersOf(k).filter((p) => p.kind === "debuff").map((p) => p.spell)));
export const isProviderDebuff = (spell: number): boolean => PROVIDER_DEBUFFS.has(spell);
/**
 * Debuff aura types on a creature that nothing reads, by aura type with the reason [Fable, 2 Dec 2026, decision 6]: MOD_ATTACK_POWER 99
 * (Vindication): the modules' creature damage is their own figure, not AzerothCore's attack power.
 */
export const UNREAD_ON_CREATURES: Readonly<Record<number, string>> = { 99: "a creature's damage is its module's figure; its attack power is not read" };
```

(Build the key list from `SPECS` in specs.ts: `Object.keys(SPECS)`, not a literal; the literal above shows what it holds.)

In `src/engine/combat.ts`, `checkNoRunnerAura` (l.302–305) skips, on a creature victim, an aura `isProviderDebuff(a.spell)`:

```ts
  const held = unit.auras.find((a) => {
    if (unit.kind !== "player" && isProviderDebuff(a.spell)) return false; // the models do not read the boss debuffs (S5a4, spec)
    const r = a.since === undefined ? undefined : recordOf(a.spell);
    return !!r && appliedEffects(unit, a, r).some((e) => e.aura === auraType);
  });
```

If importing `raidBuffs.ts` from `combat.ts` makes a cycle the runner rejects, move `PROVIDER_DEBUFFS` and `isProviderDebuff` to
`src/engine/spells/data.ts` beside `providersOf` (data.ts imports nothing from combat.ts) and say so.

- [ ] **Step 4: Run the tests and the gate**

`node --test tests/engine-creature-debuffs.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no armour aura
nor provider debuff is on a creature in a golden run; Valdris's Frost Fever is not a provider debuff, its damage taken is none).

- [ ] **Step 5: Stage**

`git add src/engine/spells/melee.ts src/engine/combat.ts src/engine/raidBuffs.ts tests/engine-creature-debuffs.test.ts`

---

### Task 18: The debuffs on the boss and the adds (behind an option)

At each map the system puts each debuff provision's aura on every target that lacks it: the boss, and each attackable unit of the raid's
kill order (the playbook's `targets`, else the module's, bots.ts l.372–373) while it lives [Fable, 2 Dec 2026, decision 5]. The aura is applied by
the runner's `applyAura` with the provider as caster (its spell mods: Improved Faerie Fire, Improved Icy Touch, the paladin's talents), after
the target's immunities (spells/immunity.ts `isImmuneToSpell`, `isImmuneToEffect`) and the stack rules against what the target holds:
- the same rank chain from another caster, a SpellSpecific per caster or rule 1/2: the newer replaces the older (a cast aura,
  _RemoveNoStackAurasDueToAura U l.4742–4751); rule 4: the larger (IsHighestExclusiveAura U l.4357–4365); rule 3: both;
- while its provider lives its `until` is Infinity (it is kept up: the build-up at the pull, such as Sunder Armor's stacks, is not
  modelled, spec [I]); at its provider's death its `until` becomes the death time plus its duration (`Aura.max`): it goes by its own duration;
- several providers of one debuff (Faerie Fire from Khaonan and Yegos): the living provider with the strongest application holds it (its
  amounts after the talents' mods: Yegos's Improved Faerie Fire), then the raid's order; a runner's fixed share last (`byHolderOrder`,
  Task 11) [Fable, 2 Dec 2026, decision 7]; when the holder's runs out after its death, the next map applies it from the next living one.

Until Task 19 this runs only with `ScenarioOptions.debuffs: true`.

**Files:**
- Modify: `src/engine/raidBuffs.ts`
- Modify: `src/engine/scenario.ts` (the option; `run.buffs.debuffs`)
- Modify: `src/engine/types.ts` (RunState.buffs: `debuffs: boolean`)
- Test: `tests/engine-raid-debuffs.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-raid-debuffs.test.ts`:

```ts
// S5a4 Task 18: the boss debuffs from the composition (buildScenario's debuffs: true).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const built = () => buildScenario({ playbook: golden(), start: "pull", difficulty: "10n", seed: 1, debuffs: true });

test("from the first map the boss holds the raid's debuffs, each from its provider", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const boss = world.units.find((u) => u.kind === "boss")!;
  const src = (spell: number) => world.units[boss.auras.find((a) => a.spell === spell)!.source]!.name;
  for (const spell of [770, 60433, 58683, 17800, 54499, 26017, 68055]) assert.ok(boss.auras.some((a) => a.spell === spell), `${spell}`);
  assert.equal(src(60433), "Yegos");
  assert.equal(src(770), "Yegos", "Faerie Fire from the strongest application (Improved Faerie Fire); Khaonan's fixed share last [Fable, decision 7]");
  assert.ok(boss.auras.filter((a) => a.spell === 770).length === 1);
  assert.equal(boss.auras.find((a) => a.spell === 60433)!.until, Infinity);
});

test("a dead provider's debuff goes by its own duration from the death; another provider takes it over", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const boss = world.units.find((u) => u.kind === "boss")!, yegos = world.units.find((u) => u.name === "Yegos")!;
  kill(world, yegos);
  run(world, 50, systems);
  const em = boss.auras.find((a) => a.spell === 60433)!;
  assert.equal(em.until, world.time - 50 + em.max!, "Earth and Moon: 12 s from the death");
  run(world, 13000, systems);
  assert.ok(!boss.auras.some((a) => a.spell === 60433), "no other provider of Earth and Moon");
});

test("Frost Fever (Valdris's kit) and Judgements of the Just (1059, rule 3) both stay on the boss", () => {
  const { world, systems } = built();
  run(world, 20000, systems);
  const boss = world.units.find((u) => u.kind === "boss")!;
  assert.ok(boss.auras.some((a) => a.spell === 68055));
  if (boss.auras.some((a) => a.spell === 55095)) assert.ok(boss.auras.some((a) => a.spell === 68055), "both held");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-raid-debuffs.test.ts`. Expected: FAIL (`debuffs` is not an option).

- [ ] **Step 3: Write it**

Append to `src/engine/raidBuffs.ts`:

```ts
import { applyAura } from "./spells/auras.ts";
import { spellInfo } from "./spells/data.ts";
import { isImmuneToEffect, isImmuneToSpell } from "./spells/immunity.ts";
import { removeAuraEntry } from "./combat.ts";
import { isAttackable } from "./units.ts";
import { unitRng } from "./rng.ts";
import { bossOf } from "./bosses/index.ts";
import { boss as bossUnit } from "./director.ts";

/** The debuffs' targets: the boss and the attackable living units of the raid's kill order (playbook targets, else the module's). */
function debuffTargets(world: World): Unit[] {
  const b = bossUnit(world);
  const kinds = new Set(world.playbook?.targets?.map((t) => t.unit) ?? bossOf(world.boss!).targets.map((t) => t.unit));
  return inWorld(world).filter((u) => u.alive && u.kind !== "player" && isAttackable(world, u) && (u === b || kinds.has(u.kind)));
}

/** One debuff provision on one target: kept up while its provider lives; applied from the living provider first in holder order when absent. */
function keepDebuff(world: World, target: Unit, providers: readonly RaidProvision[], at: number): void {
  const spell = providers[0]!.spell;
  const held = target.auras.find((a) => a.spell === spell);
  if (held && world.units[held.source]?.alive) { held.until = Infinity; return; }
  if (held && held.until !== Infinity) return; // a dead provider's: its own duration runs (set at the death below)
  const first = byHolderOrder(providers.filter((p) => world.units[p.owner]!.alive).map((provision) => ({ provision })))[0];
  if (!first) return;
  const owner = world.units[first.provision.owner]!;
  const info = spellInfo(spell);
  if (isImmuneToSpell(world, target, info)) return;
  if (info.effects.every((e) => isImmuneToEffect(world, target, info, e))) return;
  const next = { spell, caster: owner.id, area: false };
  for (const a of [...target.auras]) {
    if (a.since === undefined || !recordOf(a.spell)) continue;
    if (canStackWith(next, { spell: a.spell, caster: a.source, area: false })) continue;
    if (checkSpellGroupStackRules(spell, a.spell) === STACK_RULE.EXCLUSIVE_HIGHEST) {
      const amount = (x: { amounts?: Record<number, number> }, s: number) => x.amounts?.[recordOf(s)!.effects[0]!.i] ?? recordOf(s)!.effects[0]!.points;
      const r = highestExclusive({ spell, amount: info.effects[0]!.points, mask: 1, maxDuration: info.cast.maxDuration }, { spell: a.spell, amount: amount(a, a.spell), mask: 1, maxDuration: a.max ?? -1 });
      if (r === "refuse") return;
      if (r === "remove") removeAuraEntry(world, target, a, "default", at);
      continue;
    }
    removeAuraEntry(world, target, a, "default", at); // a cast aura replaces what it cannot stack with (U l.4742–4751)
  }
  const aura = applyAura(world, owner, target, info, at, unitRng(world, owner));
  aura.until = Infinity;
}

/** The debuffs at a map: each spell's providers (raid order), on each target; a dead provider's held debuff gets its own duration. */
function mapDebuffs(world: World, at: number): void {
  const b = world.run!.buffs!;
  const bySpell = new Map<number, RaidProvision[]>();
  for (const p of b.provisions) if (p.kind === "debuff") { const l = bySpell.get(p.spell) ?? []; l.push(p); bySpell.set(p.spell, l); }
  for (const target of debuffTargets(world)) for (const providers of bySpell.values()) keepDebuff(world, target, providers, at);
}

/** A provider's death: its debuffs on the targets run their own duration from now (spec: "a debuff by its own duration"). */
function providerDied(world: World, unit: Unit, at: number): void {
  for (const t of inWorld(world)) for (const a of t.auras) if (a.source === unit.id && a.until === Infinity && isProviderDebuff(a.spell)) a.until = at + (a.max ?? 0);
}
```

- `raidBuffs` (the system) calls `mapDebuffs(world, world.time)` after `remap` when `b.debuffs` is true; `castHooks.leaveOwnedAreas`'s
  wrapper (Task 12) calls `providerDied(world, unit, at)` when `b.debuffs`.
- `initRaidBuffs` takes `debuffs: boolean` and stores it in `run.buffs.debuffs`; with it, the first `mapDebuffs` runs at the build too (the
  debuffs lie from the pull on: at the build the boss holds them already, spec "They are up from the pull").
- `scenario.ts`: `ScenarioOptions.debuffs?: boolean` ("S5a4's boss debuffs; default false until S5a4's declared step, Task 19, which removes
  the option"); `initRaidBuffs(world, options.debuffs === true)`.
- A provider debuff's aura type in `UNREAD_ON_CREATURES` is applied (it is visible in the frames and the HUD) and read nowhere: its test is
  Task 17's list.

`applyAura`'s random stream: the provider's (`unitRng`); a debuff without a roll (DieSides ≤ 1) draws nothing. Add to the first test:
`assert.equal(unitRng(world, yegos).state, before)` around one `mapDebuffs` (read the stream's field name in `src/engine/rng.ts` l.56); if
it draws, the report says so (the declared step then moves that provider's other rolls).

- [ ] **Step 4: Run the tests and the gate**

`node --test tests/engine-raid-debuffs.test.ts tests/engine-creature-debuffs.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: the option is off in every golden run).

- [ ] **Step 5: Stage**

`git add src/engine/raidBuffs.ts src/engine/scenario.ts src/engine/types.ts tests/engine-raid-debuffs.test.ts`

---

### Task 19: S5a4's declared golden step (and the creature's attack time)

Two changes in one step, proven in two parts, with one `--write`:
- **Part 1, the creature's attack time** (Steps 2–4): a creature's swing reads its held haste and slow auras (ApplyAttackTimePercentMod
  U l.13134–13151 through HandleModMeleeSpeedPct SAE l.4840–4857 and HandleModCombatSpeedPct l.4806–4828, with the handlers' group value):
  Valdris's Frost Fever (55095, MOD_MELEE_HASTE −14, Improved Icy Touch's mod on it) slows the boss **already in every golden run**, which
  nothing read until now (spec: "His Frost Fever slow and Icy Touch's improvements work through his kit"). Against the saved runs every first
  difference is a creature's swing time after Frost Fever's application.
- **Part 2, the debuffs on** (Steps 5–8): the option goes; every first difference against the part-1 runs (saved again) is explained by a
  debuff.

**Files:**
- Modify: `src/engine/creature.ts:101-109` (`melee`), `src/engine/spells/swing.ts` (`hastedTime` exported)
- Modify: `src/engine/scenario.ts` (the `debuffs` option goes), `src/engine/raidBuffs.ts`
- Modify: `tests/engine-raid-debuffs.test.ts` (no option)
- Test: `tests/engine-creature-debuffs.test.ts` (extend)
- Renew: `tests/golden/marrowgar.json`

- [ ] **Step 1: Save and measure before**

`node tools/golden.ts --save .golden-before/s5a4`; the five sims into `.golden-before/s5a4/sim-<boss>-<d>.txt`; `node tools/raid-buffs.ts`
for the three playbooks.

- [ ] **Step 2: The attack time, test first**

Append to `tests/engine-creature-debuffs.test.ts`:

```ts
import { creatureAttackTime } from "../src/engine/creature.ts";

test("a creature's attack time with Frost Fever −14 % and Judgements of the Just −20 % (1059, rule 3): × 1.20 once (U l.13134–13151)", () => {
  const { world, boss } = lab();
  const valdris = world.units.find((u) => u.name === "Valdris")!, durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.equal(creatureAttackTime(boss, 2000), 2000);
  applyAura(world, valdris, boss, spellInfo(55095), 0, unitRng(world, valdris));
  const ff = creatureAttackTime(boss, 2000);
  assert.ok(ff > 2000);
  applyAura(world, durgur, boss, spellInfo(68055), 0, unitRng(world, durgur));
  assert.equal(creatureAttackTime(boss, 2000), Math.trunc(Math.fround(2000 * Math.fround(120 / 100))), "only the larger of the group");
});
```

Run it (FAIL), then in `src/engine/spells/swing.ts` export the per-amount arithmetic `attackSpeedOf` uses (l.116–118):

```ts
/** ApplyAttackTimePercentMod's factor for one amount (U l.13134–13151, ApplyPercentModFloatVar l.13129–13132): 100/(100 + v) or (100 − v)/100. */
export const hasteFactor = (v: number): number => (v > 0 ? f(100 / f(100 + v)) : f(f(100 - v) / 100));
```

(and use it in `attackSpeedOf`). In `src/engine/creature.ts`:

```ts
import { hasteFactor } from "./spells/swing.ts";
import { handlerApplied } from "./spells/stacking.ts";
import { auraEffectsOf } from "./spells/mods.ts";

/**
 * A creature's attack time (GetAttackTime: UNIT_FIELD_BASEATTACKTIME over m_modAttackSpeedPct, both scaled alike, so the swing is the base
 * time times each applied factor): its held MOD_MELEE_HASTE 138, MOD_MELEE_RANGED_HASTE 192 and MELEE_SLOW 193 through their handlers'
 * group value (SAE l.4812, l.4847; stacking.ts handlerApplied), in the order held, in float, uint32 at the end.
 */
export function creatureAttackTime(unit: Unit, base: number): number {
  const f = Math.fround;
  const effects = auraEffectsOf(unit).filter((e) => e.aura === 138 || e.aura === 192 || e.aura === 193);
  let time = f(base);
  for (const aura of [138, 192, 193]) for (const e of handlerApplied(effects.filter((x) => x.aura === aura))) time = f(time * hasteFactor(e.amount));
  return Math.trunc(time);
}
```

and in `melee` (l.101–109): `const time = creatureAttackTime(unit, interval); unit.attackTime = time;` and `unit.swingAt = world.time +
time`. Step 1 of Task 10's reading 1 says whether 192 takes the group value; follow it here too. Run the test (PASS), `npm test`, `tsc`.

- [ ] **Step 3: Part 1's proof**

`node tools/golden.ts --first-diff-from .golden-before/s5a4`. Expected: in every run whose boss swings after Valdris's first Icy Touch, the
first difference is the boss's (or a creature's) swing at a later ms than before, after a `aura` event of 55095 on it; a run whose boss
does not swing in that window (Bone Storm) may be `same`. Anything else stops the task. Do not `--write`.

- [ ] **Step 4: Save part 1's runs**

`node tools/golden.ts --save .golden-before/s5a4-part1` (the runs with the attack time, without the debuffs).

- [ ] **Step 5: The debuffs on**

`scenario.ts`: the `debuffs` option goes, `initRaidBuffs(world, true)` always (and `initRaidBuffs` loses the parameter: `run.buffs.debuffs`
is always true; drop the field). `tests/engine-raid-debuffs.test.ts`: drop `debuffs: true`. `npm test`, `npx tsc --noEmit -p .`.

- [ ] **Step 6: Part 2's proof: every first difference explained**

`node tools/golden.ts --first-diff-from .golden-before/s5a4-part1`. For each run, the first differing event is one of:
- (a) an `aura` event of a provider debuff on the boss or an add (at the build or a map);
- (b) a runner's damage, crit or hit that reads a debuff (Almaamanar: Earth and Moon ×1.13 on his fire spells, Shadow Mastery and Improved
  Scorch (1037: one +5 %), Heart of the Crusader +3 %, Faerie Fire's +3 % spell hit; Valdris: armour after Expose Armor and Faerie Fire,
  Savage Combat +4 % physical, Heart of the Crusader);
- (c) a creature's swing time after Judgements of the Just (1059 with Frost Fever: the larger);
- (d) what follows from (b) or (c): a death, a threat change, a decision.
The table as in Task 16 Step 4. Anything else stops the task.

- [ ] **Step 7: Measure after and explain**

The five sims after, into `.golden-before/s5a4/after-sim-<boss>-<d>.txt`; `node tools/raid-buffs.ts` (it now prints the boss's debuffs).
The table and explanations as in Task 16 Step 6, the causes being (b) and (c), and the tanks' damage taken with the boss's slower swing.

- [ ] **Step 8: Stop and report to the controller**

The two first-difference tables (Steps 3 and 6), the sims tables and explanations, the debuffs on each boss, the unread aura types
(`UNREAD_ON_CREATURES`), the open points. **Do not run `--write`.** Wait for the controller.

- [ ] **Step 9: After the controller's go**

`node tools/golden.ts --write`, then `node tools/golden.ts` (`all 36 runs identical`).
Stage: `git add src/engine/creature.ts src/engine/spells/swing.ts src/engine/scenario.ts src/engine/raidBuffs.ts tests/engine-creature-debuffs.test.ts tests/engine-raid-debuffs.test.ts tests/golden/marrowgar.json`

---

### Task 20: The browser check, the night report and the handover

AGENTS.md: "Say something is done only after checking it in the running browser". The training page shows the run's frames: the boss's
debuffs are `Aura` entries (visible in the boss frame's aura list); the received buffs are in the sheets and in the stream's `received`
events, not in the frames (the HUD display comes later).

**Files:**
- Modify: `docs/NIGHT-REPORT.md` (a dated section)

- [ ] **Step 1: Check in the browser**

Start the preview server `web` (`.claude/launch.json`), open the training page with the default Marrowgar playbook, pull, and confirm with
`read_page` or `get_page_text`: the run starts; the boss frame lists Faerie Fire, Earth and Moon, Savage Combat, Shadow Mastery, Heart of the
Crusader, Vindication, Judgements of the Just. In deDE and enGB, the debuffs' names come from Spell.dbc. Name what was not verified (the
received buffs and the blessings have no display yet; their `received` events are in the run log).

- [ ] **Step 2: The night report**

A section "S5a: raid buffs and boss debuffs from the composition (date)" in `docs/NIGHT-REPORT.md`, with:
- **the deviation of decision 6** [Fable, 2 Dec 2026]: Vindication's −attack power lies on the boss and nothing reads it (a module's
  creature damage is its own figure), so **the boss's melee is slightly too high**; `UNREAD_ON_CREATURES` names it;
- the own-id quirk (U l.4345) followed as the server has it, and the provider pairs it touches (S5a1 Task 6);
- the not-built list per class and role (totems, the procs' raid buffs, the area debuffs): a raid with one runs and logs each as a `notBuilt` event;
- the blessings' source (Task 15) and the fixed share (FIXED_SHARE).

- [ ] **Step 3: Report**

The handover for the S5b plan: the derivation's differences from Fable's list (S5a1 Task 4), the fixed share (Task 5), the deferred spells
(judgements, Focus Magic, Fel Intelligence, Hunter's Mark, Renewed Hope, Inspiration), the not-built list, the choices (`CHOICE_DEFAULTS`),
the blessings' defaults and their source (S5b adds only the playbook field and the editor), the unread aura types, Fable's decisions below.
Stage: `git add docs/NIGHT-REPORT.md`.

---

## Self-review notes

- **Spec coverage.** Composition-based buffs and debuffs: Tasks 4, 11, 12, 18. No Bloodlust without a shaman: the table derives none for the
  default raid (no shaman), S5b's rule; a shaman's totems are not built (a `notBuilt` event, the run goes on, Tasks 11, 12, 14). Editor changes change buffs:
  `initRaidBuffs` reads the playbook's raid (raidOf) at each build. Up from the pull, lifetimes, dead providers (a finite cast buff and a
  debuff by their own duration), Replenishment (its sources are procs: listed as not built), build-up not modelled: Tasks 12, 18. Later
  classes take theirs over, the fixed share named per spell: Tasks 5, 11. Abomination's Might owned: Tasks 11, 16. Frost Fever and Improved
  Icy Touch through the kit: Task 19 part 1. Tree of Life aura through Khaonan's form: Tasks 11, 16. Blessings by class with a member's override, the guides'
  defaults with the source: Task 15 (S5b: the field and the editor). Provider table derived, procs by hand with scripts: Task 4. Stack rules
  from spell_group and SpellMgr, rule 1 and rule 3 as written: Tasks 1, 2, 6, 10. SpellSpecific per caster (aura, curse, sting, aspect):
  Tasks 2, 4, 18. One sheet path, memoised, health capped: Tasks 7–9. Ownership without casterState: Tasks 12, 16. Model bots keep their
  output models: Task 17. The stream as the run log (`received`): Task 12. The reference capture of a fully buffed Valdris: S5b (spec).
  The golden steps' rules: Tasks 16, 19.
- **Names used across tasks:** `Provision` (with `duration`; kinds `area`, `cast`, `blessing`, `debuff`), `RaidProvision`, `Offer`,
  `CastHeld`, `Received`, `providersOf`, `deferredOf`, `notBuiltOf`, `choicesOf`, `castAmounts`, `sheetMemo`, `receivedInput`,
  `setReceived`, `resolveReceived`, `strength`, `byHolderOrder`, `raidProvisions`, `assignBlessings`, `initRaidBuffs`, `raidBuffs`,
  `totalModifier`, `totalMultiplier`, `handlerGroupValue`, `handlerApplied`, `canStackWith`, `highestExclusive`,
  `missingProvisions`, `checkSpellGroupStackRules`, `sameEffectGroup`, `groupsOf`, `groupRule`, `isMemberById`, `checkShapeshiftWith`, `creatureArmor`,
  `creatureAttackTime`, `hasteFactor`, `isProviderDebuff`, `UNREAD_ON_CREATURES`, `FIXED_SHARE`, `HAND_PROVIDERS`, `DEFERRED`,
  `CHOICE_DEFAULTS`, `BLESSING_DEFAULTS`, `SMALL_BLESSING`.

---

## Fable's decisions (review of 2 Dec 2026)

1. **Blessings: rejected "none in S5a3".** S5a3 gives the guides' defaults with the source recorded (the spec's meaning of an absent
   field); S5b adds only the field and the editor. Expected: Kings for everyone, Sanctuary for the tanks; proven per class from a guide
   (Task 15, group 1010, rule 2).
2. **Choice defaults: yes, with ASPECT** (SI l.1447–1461): the hunter's aspect is his self aspect, so Aspect of the Wild is no provider.
3. **120 s [I]: yes,** with the fix: a finite cast buff runs out with its own duration after its provider's death (Task 12).
4. **Renewed Hope, Inspiration: S5b.**
5. **Debuffs on the boss and the kill order's adds: yes.**
6. **Vindication unread: yes;** named in the night report as a deviation (the boss's melee slightly too high, Task 20).
7. **Holder: changed.** The living provider with the strongest application (after talent mods), then the raid's order; a runner's fixed
   share last (`byHolderOrder`).
8. **Frames: rejected.** The stream is the run log: a typed `received` event (unit, spell, provider, on/off) in S5a3 (Task 12); Task 16's
   category (a) is "replaced", not "vanished".
9. **Own-id quirk: follow the code** (U l.4345 confirmed); Task 6 lists the affected provider pairs; one in the default raid goes back to
   Fable.

Confirmed deviations: rule 1 only for area applications (SA l.709–722; U l.4742–4751); class buffs from the trainers, highest rank.
Added after the review: the not-built list (totems, the procs' raid buffs, area debuffs); the one CheckShapeshift (`spells/shapeshift.ts`);
Task 6's stop kept hard.

### Fable's answers to the three follow-up questions (3 Dec 2026)

1. **The holder order applies to the debuffs only.** For buffs the stack rules decide: rule 4 the larger amount, rule 1 the existing one
   for an area and the newer one for a cast, rule 3 both. One exception: the same cast buff from two providers (Gift of the Wild from Khaonan
   and from Yegos) takes the strongest application, then the raid's order, the fixed share last (Task 11 `resolveReceived`, arrival times
   in `Offer.at` and `Received.since`).
2. **Greater Blessings go by class, with an override per member** (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434): one Greater Blessing
   per class by default; where two roles of one class need different blessings, that member gets the small blessing as an override (group
   1010, the newer replaces the older); its 10 minutes count as held [I]; the S5b editor shows each class with its members under it. Task 15's
   guide proof states the default per class.
3. **No throw for a raid with a shaman or a warrior.** The run starts; each missing provision is a typed `notBuilt` event in the stream
   (Task 12) and is listed in the editor's results and in `tools/raid-buffs.ts` (Task 14). A throw stays only for errors in the data.

## Open questions for Fable

None.

## For S5b's reference capture

- Faerie Fire with Misery on one target: 3 % spell hit taken, not 6 % (group 1051, rule 3); this checks the unverified group order above.

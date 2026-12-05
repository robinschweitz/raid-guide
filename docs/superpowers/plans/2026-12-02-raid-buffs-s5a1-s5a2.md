# Raid buffs and boss debuffs S5a1–S5a2 (the providers, the stack rules, the sheet path) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The data and the one sheet path that S5a3 and S5a4 need, with no change to any run:
- **S5a1:** the provider table, derived from the premades' spells, talents and forms by their effects, with only the proc providers that no
  effect shows named by hand; AzerothCore's spell groups and stack rules (`spell_group`, `spell_group_stack_rules`, SpellMgr) and
  SpellSpecific (SpellInfo); the fixed share of the three runner characters, named per spell. Golden unchanged.
- **S5a2:** the received buffs become an input that may change mid-fight: the sheet is made again (memoised, as `avoidance.ts sheetWith`
  does), health and mana are capped as SetMaxHealth and SetMaxPower do, and the same-effect stack rule (rule 3) counts in the sheet's sums
  and products and in the runner's. The path is fed with the old `RAID_BUFFS` content, so golden stays identical, which proves the path.

**Golden stays identical through S5a1 and S5a2.** `node tools/golden.ts` must print `all 36 runs identical` after every task. If it prints
anything else, stop and report; nothing in this file is a declared golden step. The declared steps are S5a3 (Task 16) and S5a4 (Task 19),
in `docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md`.

**Revised after Fable's review (2 Dec 2026):** the blessings (spell group 1010: Greater by class, small as an override) are `blessing` provisions (S5a3 gives the guides' default per class);
the aspect is a SpellSpecific choice; what S5a does not build (totems, a proc's raid buff, an area debuff) is listed as `notBuilt`; the
form check is the one CheckShapeshift (`spells/shapeshift.ts`); every provision carries its duration; `castAmounts` takes a debuff's
per-level part; Task 6 lists the own-id quirk's pairs among the providers and its golden stop is hard. Fable's decisions are listed at the
end of the second file.

**Architecture:**
- `tools/character-data.ts` exports the spell groups (`spellGroups`, `spellGroupRules`, the same-effect groups' aura types and shared
  misc values as SpellMgr builds them), `firstRanks`, each spec's known class spells (`specs[key].known`, from the class trainers as
  mod-playerbots teaches them) and the provider table (`providers`, `deferred`, `notBuilt`, `choices`).
- `src/engine/spells/spellSpecific.ts` (create, a leaf: the tool imports it): SpellInfo::LoadSpellSpecific and the two exclusivity tests.
- `src/engine/spells/shapeshift.ts` (create, a leaf): SpellInfo::CheckShapeshift, moved out of `castable.ts`, which calls it; the tool
  uses the same check.
- `src/engine/spells/stacking.ts` (create): CheckSpellGroupStackRules, AddSameEffectStackRuleSpellGroups, GetTotalAuraModifier's and
  GetTotalAuraMultiplier's group step, Aura::CanStackWith's parts, IsHighestExclusiveAuraEffect.
- `src/engine/character/providers.ts` (create, a leaf): the classification constants, the hand-named providers, the deferred spells, the
  choice defaults, the runners' fixed share.
- `src/engine/character/sheet.ts`: rule 3 in `sum`, `product`, `productF`; `buffAmounts` and `buffMasks` in the input (a caster's
  amounts and an area aura's effects in range); `Sheet.spellMods`; `castAmounts`; `sheetMemo`.
- `src/engine/character/received.ts` (create): `Unit.received`, `setReceived` (the sheet made again, SetMaxHealth, SetMaxPower, the checks).
- `src/engine/spells/mods.ts`: rule 3 in `auraSum` and `auraProductF`.
- `src/engine/scenario.ts`: each player's sheet through the received path, fed with `RAID_BUFFS`.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), AzerothCore's world database
through the docker query of `tools/character-data.ts`, the client's DBCs through `ClientArchives`.

**Spec:** `docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md`, build steps 1 and 2. S5 is split:
- **S5a1 (Tasks 1–5) and S5a2 (Tasks 6–9): this file.**
- **S5a3 (Tasks 10–16) and S5a4 (Tasks 17–20): `docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md`**, with the self-review notes,
  Fable's decisions and the open questions at its end.
- **S5b:** the blessings' playbook field and the editor (S5a3 gives the role defaults), judgements; Heroism; Focus Magic and Fel
  Intelligence; the reference capture; the night report.

---

## Rules for every task

- **Behaviour comes from AzerothCore's source** in `.pb-build/src/server/game/`. Cite file and line in comments. Abbreviations (S2a1's,
  plus): SM = `Spells/SpellMgr.cpp`, SMH = `Spells/SpellMgr.h`, SI = `Spells/SpellInfo.cpp`, SA = `Spells/Auras/SpellAuras.cpp`,
  SAE = `Spells/Auras/SpellAuraEffects.cpp`, U = `Entities/Unit/Unit.cpp`, SS = `Entities/Unit/StatSystem.cpp`,
  SIC = `Spells/SpellInfoCorrections.cpp`, TR = `Entities/Creature/Trainer.cpp`, SD = `../shared/SharedDefines.h`,
  SAD = `Spells/Auras/SpellAuraDefines.h`, PAL = `../scripts/Spells/spell_paladin.cpp`, GEN = `../scripts/Spells/spell_generic.cpp`,
  PB = `.pb-build/modules/mod-playerbots/src`. The SQL: `.pb-build/data/sql/base/db_world/spell_group.sql`,
  `spell_group_stack_rules.sql`, and the updates `.pb-build/data/sql/updates/db_world/2026_02_25_14.sql` and `2026_10_26_00.sql`.
- **Where this plan and AzerothCore's code differ, the code wins.** Change the test to the code and report it with the line.
- **Test expectations that name a number or a spell** were written from the data read while planning (2 Dec 2026). The rule each test
  checks never changes. If the data contradicts a named number or spell, the expectation follows the data; note the change in the task's
  report. The default raid's expected providers (Task 4) are Fable's list of 2 Dec 2026: every difference between it and the derivation is
  reported, never tuned away.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit.** The owner commits (AGENTS.md). Where a step says "Stage", run `git add` on the files named, nothing else. The plan
  files stay untracked.
- **Commands.** One file: `node --test <file>`. The suite: `npm test`. Types: `npx tsc --noEmit -p .`. Golden: `node tools/golden.ts`.
- **Data.** Run `node tools/character-data.ts` after any change to it, then the tests (src/generated/characters.json is git-ignored).
  `node tools/spell-dump.ts <ids>` prints Spell.dbc's fields; the database through the docker query in `tools/character-data.ts` l.28–32.

## Where the code differs from the spec (found while writing; the plan follows the code)

1. **Rule 1 keeps the aura already there only for an area aura's application.** Aura::UpdateTargetMap refuses a new application on a unit
   other than its owner when `!CanStackWith(existing)` (SA l.709–722); a cast aura that arrives removes the old ones instead
   (Unit::_RemoveNoStackAurasDueToAura U l.4742–4751). Either way one stays [Fable, 2 Dec 2026: confirmed]. S5a3's resolution (Task 11)
   follows the stack rules for buffs: rule 4 the larger amount, rule 1 the existing one for an area application and the newer one (by its
   arrival time) for a cast buff, rule 3 both. The one exception: the same cast buff from two providers is held from the strongest
   application, then the raid's order, a fixed share last; that holder order also decides the boss debuffs [Fable, 2 Dec 2026].
2. **Rule 3 also lives in four aura handlers**, not only in GetTotalAuraModifier: HandleAuraModStat (SAE l.4237, by misc value),
   HandleModCastingSpeed (SAE l.4784), HandleModCombatSpeedPct (SAE l.4812, MELEE_SLOW) and HandleModMeleeSpeedPct (SAE l.4847). They call
   GetHighestExclusiveSameEffectSpellGroupValue (U l.4333–4355), which finds the other auras by **their own spell id**
   (`IsSpellMemberOfSpellGroup((*auraItr)->GetSpellInfo()->Id, …)`, U l.4345), not by their first rank as CheckSpellGroupStackRules and
   AddSameEffectStackRuleSpellGroups do (SM l.778, l.832–833). A higher rank is therefore not found there: two higher-rank members of one
   group both count in those four handlers. `stacking.ts handlerGroupValue` follows the code (Task 6); its test names the quirk.
3. **The same-effect group's aura types are guessed by frequency** (SM l.1849–1917); the guess is undefined on a tie (an unordered
   multiset's iteration). The export throws on a tie instead of guessing (Task 1).
4. **The class spells a premade knows are not in Spell.dbc's talent data.** mod-playerbots teaches a bot every class trainer's spell that
   Trainer::CanTeachSpell allows (PlayerbotFactory::InitAvailableSpells, PB `Bot/Factory/PlayerbotFactory.cpp` l.3549–3597; TR l.140–200).
   The export reads `trainer` and `trainer_spell` (Task 3); Gift of the Wild, Fortitude, Arcane Brilliance, Horn of Winter and Devotion
   Aura come from there, not from the premade's link.

---

## File structure

| File | Responsibility |
| --- | --- |
| `tools/character-data.ts` (modify) | spell groups, stack rules, same-effect groups (Task 1); `firstRanks` (Task 1); each spec's known class spells (Task 3); the provider table (Task 4) |
| `src/engine/spells/data.ts` (modify) | `firstRankOf`, `spellGroupData`, `providersOf`, `deferredOf`, `notBuiltOf`, `choicesOf` |
| `src/engine/spells/shapeshift.ts` (create); `castable.ts` (modify) | CheckShapeshift as one leaf function (Task 4) |
| `src/engine/spells/spellSpecific.ts` (create) | SpellInfo::LoadSpellSpecific (SI l.2081–2280), IsAuraExclusiveBySpecificWith (SI l.1405–1445), …PerCasterWith (SI l.1447–1466) |
| `src/engine/spells/stacking.ts` (create) | group lookups, CheckSpellGroupStackRules, AddSameEffectStackRuleSpellGroups, `totalModifier`, `totalMultiplier`, `handlerGroupValue`, `canStackWith`, `highestExclusive` |
| `src/engine/character/providers.ts` (create) | the classification constants, `HAND_PROVIDERS`, `DEFERRED`, `CHOICE_DEFAULTS`, `FIXED_SHARE` |
| `src/engine/character/sheet.ts` (modify) | rule 3 in the sums; `buffAmounts`, `buffMasks`; `Sheet.spellMods`; `castAmounts`; `sheetMemo` |
| `src/engine/character/received.ts` (create) | `Received`, `receivedInput`, `setReceived` |
| `src/engine/spells/avoidance.ts` (modify) | `sheetWith` through `sheetMemo` |
| `src/engine/spells/stamina.ts` (modify) | `maxHealthAfter` (the other fight parts kept) |
| `src/engine/spells/mods.ts` (modify) | rule 3 in `auraSum`, `auraProductF` |
| `src/engine/types.ts` (modify) | `Unit.received` |
| `src/engine/scenario.ts` (modify) | the players' sheets through `receivedInput` with `RAID_BUFFS` |
| `tests/engine-spell-groups.test.ts`, `engine-spell-specific.test.ts`, `engine-stacking.test.ts`, `engine-known-spells.test.ts`, `engine-providers.test.ts`, `engine-sheet-groups.test.ts`, `engine-received.test.ts` (create) | the tests |

---

## S5a1: data only

### Task 1: The spell groups and the stack rules

AzerothCore loads `spell_group` (SpellMgr::LoadSpellGroups SM l.1712–1791) and `spell_group_stack_rules` (LoadSpellGroupStackRules
SM l.1793–1968). The database in the container holds both updates (checked 2 Dec 2026: `updates` has `2026_02_25_14.sql` and
`2026_10_26_00.sql`, RELEASED); the export reads the database, and the test checks the updates' rows.

**Files:**
- Modify: `tools/character-data.ts` (a new section after the spell_proc block, l.800–806; the output object l.837–841)
- Modify: `src/engine/spells/data.ts` (D l.89–95, new readers after `chainOf` l.392)
- Create: `src/engine/spells/stacking.ts`
- Test: `tests/engine-spell-groups.test.ts`

- [ ] **Step 1: Read the open readings**

Each answer goes into the code below; where it differs from this plan, the code wins, and the report says so.
1. `SELECT id, spell_id FROM spell_group WHERE id IN (1088, 1124, 1125) AND spell_id < 0`: 1088 holds −1064 … −1067 (2026_02_25_14
   adds −1066, −1067); 1124 holds −1083, −1073, −1115; 1125 holds −1085, −1073 (2026_10_26_00).
2. `SELECT * FROM spell_group_stack_rules`: 69 rows; 1029 rule 1, 1010 rule 2, 1094 rule 3, 1101 rule 3, 1037 rule 3, 1059 rule 3,
   1088 rule 4, 1089 rule 4.
3. `SELECT id, GROUP_CONCAT(spell_id) FROM spell_group WHERE id IN (1029, 1037, 1059, 1094, 1101) GROUP BY id`: 1094 = 34123, 63514;
   1037 = 12579, 17794, 17797, 17798, 17799, 17800, 22959; 1059 holds 55095 and 68055; 1101 = 1490, 51726, 60431.
4. Every member of a rule-3 group is in Spell.dbc (the same-effect guess reads its effects, SM l.1864–1879).

- [ ] **Step 2: Write the failing test**

Create `tests/engine-spell-groups.test.ts`:

```ts
// S5a1 Task 1: AzerothCore's spell groups and stack rules (spell_group, spell_group_stack_rules; SpellMgr SM l.734–868, l.1712–1968).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellGroupData, firstRankOf } from "../src/engine/spells/data.ts";
import { STACK_RULE, checkSpellGroupStackRules, groupsOf, sameEffectGroup, spellsInGroup } from "../src/engine/spells/stacking.ts";

test("the export holds both updates: 1088 gains −1066 and −1067 (2026_02_25_14), 1124 −1083 and 1125 −1085 (2026_10_26_00)", () => {
  const { groups } = spellGroupData();
  for (const ref of [-1066, -1067]) assert.ok(groups[1088]!.includes(ref), `1088 holds ${ref}`);
  assert.ok(groups[1124]!.includes(-1083));
  assert.ok(groups[1125]!.includes(-1085));
});

test("the stack rules by group (SpellGroupStackRule SMH l.360–368)", () => {
  const { rules } = spellGroupData();
  assert.equal(rules[1029], STACK_RULE.EXCLUSIVE);                  // Percentage AP Buffs
  assert.equal(rules[1010], STACK_RULE.EXCLUSIVE_FROM_SAME_CASTER);  // Blessings
  assert.equal(rules[1094], STACK_RULE.EXCLUSIVE_SAME_EFFECT);       // Healing Taken Buffs
  assert.equal(rules[1101], STACK_RULE.EXCLUSIVE_SAME_EFFECT);       // Spell Damage Taken Debuffs
  assert.equal(rules[1089], STACK_RULE.EXCLUSIVE_HIGHEST);           // Mark of the Wild
});

test("GetSetOfSpellsInSpellGroup (SM l.750–774): a nested group's spells, each group once", () => {
  const all = spellsInGroup(1124);
  for (const g of [1083, 1073, 1115]) for (const s of spellsInGroup(g)) assert.ok(all.has(s), `1124 holds ${s} of ${g}`);
});

test("a spell's groups by its first rank (LoadSpellGroups SM l.1777–1786), ascending", () => {
  // Earth and Moon rank 3 60433: its first rank 60431 is in 1101.
  assert.equal(firstRankOf(60433), 60431);
  assert.ok(groupsOf(60433).includes(1101));
  const g = groupsOf(34123);
  assert.deepEqual([...g].sort((a, b) => a - b), [...g]);
});

test("CheckSpellGroupStackRules (SM l.823–868): the common groups' first rule; a nested group both are in takes its parent's out", () => {
  assert.equal(checkSpellGroupStackRules(53138, 19506), STACK_RULE.EXCLUSIVE, "Abomination's Might and Trueshot Aura: 1029");
  assert.equal(checkSpellGroupStackRules(34123, 63514), STACK_RULE.EXCLUSIVE_SAME_EFFECT, "Tree of Life and Improved Devotion Aura: 1094");
  assert.equal(checkSpellGroupStackRules(22959, 17800), STACK_RULE.EXCLUSIVE_SAME_EFFECT, "Improved Scorch and Shadow Mastery: 1037");
  assert.equal(checkSpellGroupStackRules(48162, 43002), STACK_RULE.DEFAULT, "Fortitude and Arcane Brilliance share no group");
});

test("AddSameEffectStackRuleSpellGroups (SM l.776–819): the rule-3 group of an effect by aura type, the shared misc value first", () => {
  assert.equal(sameEffectGroup(60433, 87, 126), 1101, "Earth and Moon's MOD_DAMAGE_PERCENT_TAKEN");
  assert.equal(sameEffectGroup(34123, 118, 127), 1094, "Tree of Life's MOD_HEALING_PCT");
  assert.equal(sameEffectGroup(55095, 138, 0), 1059, "Frost Fever's MOD_MELEE_HASTE");
  assert.equal(sameEffectGroup(53138, 166, 0), null, "1029 is rule 1, not a same-effect group");
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-groups.test.ts`
Expected: FAIL (`spellGroupData` is not exported).

- [ ] **Step 4: Export the groups**

In `tools/character-data.ts`, after the spell_proc loop (l.806), add:

```ts
// ---- spell groups and their stack rules (stage S5a1: SpellMgr::LoadSpellGroups SM l.1712–1791, LoadSpellGroupStackRules l.1793–1968) ----
// The raw rows: a positive id is a first-rank spell, a negative one a nested group (SM l.1747–1775). The database holds the updates
// 2026_02_25_14 and 2026_10_26_00 (its `updates` table, checked 2 Dec 2026).
const spellGroups: Record<number, number[]> = {};
for (const [id, spell] of query("SELECT id, spell_id FROM spell_group ORDER BY id, spell_id")) (spellGroups[Number(id)] ??= []).push(Number(spell));
const spellGroupRules: Record<number, number> = {};
for (const [id, rule] of query("SELECT group_id, stack_rule FROM spell_group_stack_rules")) {
  // SM l.1818–1830: a rule beyond SPELL_GROUP_STACK_RULE_MAX or a group without spells is skipped (logged).
  if (Number(rule) >= 5 || !spellGroups[Number(id)]) continue;
  spellGroupRules[Number(id)] = Number(rule);
}
/** GetSetOfSpellsInSpellGroup (SM l.750–774). */
const groupSpells = (group: number, used = new Set<number>()): Set<number> => {
  const out = new Set<number>();
  if (used.has(group)) return out;
  used.add(group);
  for (const x of spellGroups[group] ?? []) if (x < 0) for (const s of groupSpells(-x, used)) out.add(s); else out.add(x);
  return out;
};
const IS_AURA_EFFECT = new Set([6, 27, 35, 65, 119, 128, 129, 143]); // SpellEffectInfo::IsAura (SI l.363–366, 378–407)
const auraEffectsOfRow = (id: number): [number, number][] => {
  const row = spellDbc.row(id);
  if (row === undefined) throw new Error(`spell_group member ${id} is not in Spell.dbc (the same-effect guess reads its effects, SM l.1864–1879)`);
  const out: [number, number][] = [];
  for (let e = 0; e < 3; e++) if (IS_AURA_EFFECT.has(spellDbc.u32(row, 71 + e)) && spellDbc.u32(row, 95 + e)) out.push([spellDbc.u32(row, 95 + e), spellDbc.u32(row, 110 + e) | 0]);
  return out;
};
// SM l.1847–1968: each rule-3 group's aura types (the most frequent aura among its spells' effects; the haste subgroup counts as its first,
// l.1857–1885, and gives all three) and the (aura, misc) pairs at least two of its spells carry, over their rank chains (l.1940–1963).
const HASTE_SUBGROUP = [138, 192, 141]; // SPELL_AURA_MOD_MELEE_HASTE, _MOD_MELEE_RANGED_HASTE, _MOD_RANGED_HASTE (SAD)
const sameEffectAuras: Record<number, number[]> = {}, sameEffectSharedMisc: Record<number, [number, number][]> = {};
for (const [group, rule] of Object.entries(spellGroupRules)) {
  if (rule !== 3) continue;
  const spellsOf = [...groupSpells(Number(group))];
  const count = new Map<number, number>();
  for (const id of spellsOf) for (const [aura] of auraEffectsOfRow(id)) { const a = HASTE_SUBGROUP.includes(aura) ? HASTE_SUBGROUP[0]! : aura; count.set(a, (count.get(a) ?? 0) + 1); }
  const top = Math.max(...count.values());
  const winners = [...count].filter(([, n]) => n === top).map(([a]) => a);
  // An unordered multiset's iteration decides a tie in AzerothCore (SM l.1890–1899): not reproducible, an error here.
  if (winners.length !== 1) throw new Error(`spell group ${group}: the same-effect aura guess ties between ${winners.join(", ")} (SM l.1890–1899)`);
  const auras = winners[0] === HASTE_SUBGROUP[0] ? [...HASTE_SUBGROUP] : [winners[0]!];
  sameEffectAuras[Number(group)] = auras;
  const pairs = new Map<string, number>();
  for (const id of spellsOf) {
    const seen = new Set<string>();
    for (const rank of chainOfSpell.get(id) ?? [id]) {
      if ((chainOfSpell.get(id) ?? [id]).indexOf(rank) < (chainOfSpell.get(id) ?? [id]).indexOf(id)) continue; // GetNextRankSpell: from the spell on
      if (spellDbc.row(rank) === undefined) continue;
      for (const [aura, misc] of auraEffectsOfRow(rank)) if (auras.includes(aura)) seen.add(`${aura}/${misc}`);
    }
    for (const k of seen) pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  sameEffectSharedMisc[Number(group)] = [...pairs].filter(([, n]) => n >= 2).map(([k]) => k.split("/").map(Number) as [number, number]);
}
// The groups read Spell.dbc before AzerothCore's corrections: a correction to a rule-3 member's aura would differ.
for (const [ids] of CORRECTIONS) for (const id of ids) for (const g of Object.keys(sameEffectAuras)) if (groupSpells(Number(g)).has(id))
  throw new Error(`spell ${id}: a SpellInfoCorrections fix on a member of same-effect group ${g} is not built`);
// GetFirstRankSpell for every exported spell in a chain (SpellMgr::GetFirstSpellInChain).
const firstRanks: Record<number, number> = {};
for (const id of Object.keys(spells).map(Number)) { const chain = chainOfSpell.get(id); if (chain && chain[0] !== id) firstRanks[id] = chain[0]!; }
```

Add `spellGroups, spellGroupRules, sameEffectAuras, sameEffectSharedMisc, firstRanks` to the written object (l.839).

In `src/engine/spells/data.ts`, add to D (l.89–95): `spellGroups: Record<string, number[]>; spellGroupRules: Record<string, number>;
sameEffectAuras: Record<string, number[]>; sameEffectSharedMisc: Record<string, [number, number][]>; firstRanks: Record<string, number>;`
and after `chainOf` (l.392):

```ts
/** SpellInfo::GetFirstRankSpell: the chain's first rank, the spell itself outside a chain (an export without the map is an error). */
export function firstRankOf(id: number): number {
  if (!D.firstRanks) throw new Error("characters.json has no firstRanks (run node tools/character-data.ts)");
  return D.firstRanks[id] ?? id;
}
/** spell_group and spell_group_stack_rules as SpellMgr loads them (stacking.ts reads them). */
export function spellGroupData(): { groups: Readonly<Record<number, readonly number[]>>; rules: Readonly<Record<number, number>>; sameEffect: Readonly<Record<number, readonly number[]>>; sharedMisc: Readonly<Record<number, readonly (readonly [number, number])[]>> } {
  if (!D.spellGroups || !D.spellGroupRules) throw new Error("characters.json has no spell groups (run node tools/character-data.ts)");
  return { groups: D.spellGroups, rules: D.spellGroupRules, sameEffect: D.sameEffectAuras, sharedMisc: D.sameEffectSharedMisc };
}
```

Create `src/engine/spells/stacking.ts`:

```ts
// AzerothCore's aura stacking (stage S5a1, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "Stack rules"): the spell groups
// and their rules (SpellMgr SM l.734–868, l.1712–1968), the same-effect totals (Unit::GetTotalAuraModifier U l.5998–6024,
// GetTotalAuraMultiplier l.6026–6051, GetHighestExclusiveSameEffectSpellGroupValue l.4333–4355), Aura::CanStackWith (SA l.2061–2208) and
// Unit::IsHighestExclusiveAuraEffect (U l.4367–4410). The rules: 0 default, 1 exclusive, 2 exclusive from the same caster, 3 exclusive
// same effect (both stay, the highest amount counts), 4 exclusive highest (SMH l.360–368).

import { firstRankOf, spellGroupData } from "./data.ts";

export const STACK_RULE = { DEFAULT: 0, EXCLUSIVE: 1, EXCLUSIVE_FROM_SAME_CASTER: 2, EXCLUSIVE_SAME_EFFECT: 3, EXCLUSIVE_HIGHEST: 4 } as const;

const G = spellGroupData();

/** GetSetOfSpellsInSpellGroup (SM l.750–774): a group's spells with its nested groups', each group once. */
export function spellsInGroup(group: number, used: Set<number> = new Set()): Set<number> {
  const out = new Set<number>();
  if (used.has(group)) return out;
  used.add(group);
  for (const x of G.groups[group] ?? []) if (x < 0) for (const s of spellsInGroup(-x, used)) out.add(s); else out.add(x);
  return out;
}

/** mSpellSpellGroup (LoadSpellGroups SM l.1777–1786): the groups of each listed spell (first ranks), ascending as the std::set gives them. */
const BY_SPELL: ReadonlyMap<number, readonly number[]> = (() => {
  const m = new Map<number, number[]>();
  for (const g of Object.keys(G.groups).map(Number).sort((a, b) => a - b)) for (const s of spellsInGroup(g)) { const l = m.get(s) ?? []; l.push(g); m.set(s, l); }
  return m;
})();

/** IsSpellMemberOfSpellGroup (SM l.734–743), by the id as given (no first-rank lookup). */
export const isMemberById = (spell: number, group: number): boolean => (BY_SPELL.get(spell) ?? []).includes(group);
/** A spell's groups by its first rank (GetSpellSpellGroupMapBounds(GetFirstRankSpell()->Id), SM l.778, l.832). */
export const groupsOf = (spell: number): readonly number[] => BY_SPELL.get(firstRankOf(spell)) ?? [];
/** GetSpellGroupStackRule (SM l.870–876): 0 without a row. */
export const groupRule = (group: number): number => G.rules[group] ?? STACK_RULE.DEFAULT;

/** CheckSpellGroupStackRules (SM l.823–868): the groups both first ranks share, less those a nested group of both overrides; the first rule set. */
export function checkSpellGroupStackRules(a: number, b: number): number {
  const id1 = firstRankOf(a), id2 = firstRankOf(b);
  const common: number[] = [];
  for (const g of BY_SPELL.get(id1) ?? []) {
    if (!isMemberById(id2, g)) continue;
    const nested = (G.groups[g] ?? []).filter((x) => x < 0).map((x) => -x);
    if (nested.some((n) => isMemberById(id1, n) && isMemberById(id2, n))) continue;
    common.push(g);
  }
  for (const g of common.sort((x, y) => x - y)) { const rule = groupRule(g); if (rule) return rule; }
  return STACK_RULE.DEFAULT;
}

/**
 * AddSameEffectStackRuleSpellGroups' group choice (SM l.776–804): among the spell's groups (first rank) with rule 3 whose aura types hold
 * `aura`, the one where another spell shares (aura, misc) (mSpellSameEffectSharedMisc), else the first; null outside any.
 */
export function sameEffectGroup(spell: number, aura: number, misc: number): number | null {
  let group: number | null = null;
  for (const g of groupsOf(spell)) {
    if (!(G.sameEffect[g] ?? []).includes(aura)) continue;
    group ??= g;
    if ((G.sharedMisc[g] ?? []).some(([a, m]) => a === aura && m === misc)) return g;
  }
  return group;
}
```

- [ ] **Step 5: Run the export, then the test**

Run: `node tools/character-data.ts`, then `node --test tests/engine-spell-groups.test.ts`
Expected: PASS. Then `npx tsc --noEmit -p .` and `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 6: Stage**

`git add tools/character-data.ts src/engine/spells/data.ts src/engine/spells/stacking.ts tests/engine-spell-groups.test.ts`

---

### Task 2: SpellSpecific, CanStackWith and the highest exclusive aura

`spellSpecific.ts` is a leaf (no JSON import): the tool (Task 4) classifies with it before characters.json exists.

**Files:**
- Create: `src/engine/spells/spellSpecific.ts`
- Modify: `src/engine/spells/stacking.ts`
- Test: `tests/engine-spell-specific.test.ts`, `tests/engine-stacking.test.ts`

- [ ] **Step 1: Read the open readings**

1. SI l.2081–2280 (LoadSpellSpecific): the families the raid's spells have. The plan builds: mage armour (flags[0] & 0x12040000), Arcane
   Brilliance (flags[0] & 0x400), mage polymorph; warlock curse (Dispel 2), warlock armour, corruption; priest Divine Spirit
   (flags[0] & 0x20); hunter sting (Dispel 4) and aspect (flags 0x00380000, 0x00440000, 0x00001010); paladin seal, hand, judgement (20184,
   20185, 20186), aura (flags[2] & 0x20); shaman elemental shield; Death Knight presence (48263, 48265, 48266); the generic charm and
   tracker by aura (SI l.2232–2278). Food, drink and scrolls (family 0) need AuraInterruptFlags, which the export does not carry: a
   family-0 spell with SPELL_AURA_MOD_REGEN 84, OBS_MOD_HEALTH 20, MOD_POWER_REGEN 85 or OBS_MOD_POWER 21 is an error, not a guess.
2. `node tools/spell-dump.ts 48942 43002 48074 47865 53338 25780`: Devotion Aura's family flags hold 0x20 in word 2; Arcane Brilliance
   0x400 in word 0; Prayer of Spirit 0x20 in word 0; Curse of the Elements Dispel 2.
3. SpellImplicitTargetInfo::IsArea (SpellInfo.cpp: GetSelectionCategory is TARGET_SELECT_CATEGORY_AREA or _CONE, from its target table):
   the plan's `AREA_TARGETS` below is a first list; replace it with every target the table marks AREA or CONE, and cite the table's lines.
4. SI l.1252–1260 IsMultiSlotAura (passive, or 55849, 40075, 44413); SI l.1301–1304 IsChanneled (AttributesEx & (0x4 | 0x40)); SI
   l.3006–3015 IsRankOf (same first rank).

- [ ] **Step 2: Write the failing tests**

Create `tests/engine-spell-specific.test.ts`:

```ts
// S5a1 Task 2: SpellInfo::LoadSpellSpecific (SI l.2081–2280) and the exclusivity tests (SI l.1405–1466).
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordOf } from "../src/engine/spells/data.ts";
import { SPELL_SPECIFIC, exclusiveBySpecific, exclusiveBySpecificPerCaster, spellSpecificOf } from "../src/engine/spells/spellSpecific.ts";

const of = (id: number) => spellSpecificOf({ id, ...recordOf(id)! });

test("by family: a paladin aura, a warlock curse, Arcane Brilliance, Prayer of Spirit, a presence", () => {
  assert.equal(of(48942), SPELL_SPECIFIC.AURA);
  assert.equal(of(43002), SPELL_SPECIFIC.MAGE_ARCANE_BRILLANCE);
  assert.equal(of(48074), SPELL_SPECIFIC.PRIEST_DIVINE_SPIRIT);
  assert.equal(of(48263), SPELL_SPECIFIC.PRESENCE);
  assert.equal(of(48470), SPELL_SPECIFIC.NORMAL, "Gift of the Wild has none");
});

test("exclusive by specific (SI l.1405–1445) for any caster; per caster (SI l.1447–1466) for auras, curses, judgements", () => {
  assert.ok(exclusiveBySpecific(SPELL_SPECIFIC.PRESENCE, SPELL_SPECIFIC.PRESENCE));
  assert.ok(!exclusiveBySpecific(SPELL_SPECIFIC.AURA, SPELL_SPECIFIC.AURA), "two paladins' auras stack");
  assert.ok(exclusiveBySpecificPerCaster(SPELL_SPECIFIC.AURA, SPELL_SPECIFIC.AURA), "one aura per paladin");
  assert.ok(exclusiveBySpecificPerCaster(SPELL_SPECIFIC.CURSE, SPELL_SPECIFIC.CURSE), "one curse per warlock");
  assert.ok(!exclusiveBySpecificPerCaster(SPELL_SPECIFIC.NORMAL, SPELL_SPECIFIC.NORMAL));
});

test("a family-0 food or drink aura needs AuraInterruptFlags, which the export lacks: an error (SI l.2086–2117)", () => {
  assert.throws(() => spellSpecificOf({ id: 1, family: 0, familyFlags: [0, 0, 0], dispel: 0, effects: [{ i: 0, effect: 6, aura: 84 }] }), /AuraInterruptFlags/);
});
```

Create `tests/engine-stacking.test.ts`:

```ts
// S5a1 Task 2: Aura::CanStackWith (SA l.2061–2208) and Unit::IsHighestExclusiveAuraEffect (U l.4367–4410).
import { test } from "node:test";
import assert from "node:assert/strict";
import { canStackWith, highestExclusive } from "../src/engine/spells/stacking.ts";

const aura = (spell: number, caster: number, area = false) => ({ spell, caster, area });

test("the same spell from two casters does not stack (same rank chain, SA l.2191–2205); different spells of one family do", () => {
  assert.equal(canStackWith(aura(48470, 4, false), aura(48470, 10, false)), false, "two druids' Gift of the Wild: one");
  assert.equal(canStackWith(aura(48162, 3, false), aura(48074, 3, false)), true, "Fortitude and Prayer of Spirit from one priest");
});

test("rule 1 (1029): Trueshot Aura does not stack with Abomination's Might (SA l.2104–2108)", () => {
  assert.equal(canStackWith(aura(19506, 6, true), aura(53138, 1, true)), false);
});

test("rule 3 removes nothing: Tree of Life's and Improved Devotion Aura's MOD_HEALING_PCT both stay (SA l.2112–2114)", () => {
  assert.equal(canStackWith(aura(63514, 2, true), aura(34123, 4, true)), true);
});

test("per caster: one paladin's two auras do not stack; two paladins' do (SI l.1447–1466, SA l.2098–2101, l.2194–2198)", () => {
  assert.equal(canStackWith(aura(48942, 2, true), aura(48943, 2, true)), false);
  assert.equal(canStackWith(aura(48942, 2, true), aura(48942, 9, true)), true);
});

test("IsHighestExclusiveAuraEffect (U l.4367–4410): the larger amount wins; at equal amounts more effects, then the longer duration", () => {
  const a = { spell: 1, amount: 10, mask: 0b1, maxDuration: 60000 }, b = { spell: 2, amount: 20, mask: 0b1, maxDuration: 60000 };
  assert.equal(highestExclusive(a, b), "refuse");
  assert.equal(highestExclusive(b, a), "remove");
  assert.equal(highestExclusive({ ...a, amount: 20, mask: 0b11 }, b), "remove");
  assert.equal(highestExclusive({ ...b, spell: 3, maxDuration: -1 }, b), "remove", "an infinite one beats a timed one (l.4384–4386)");
  assert.equal(highestExclusive({ ...b }, b), "keep", "the same first rank at the same amount: diff 0");
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-spell-specific.test.ts tests/engine-stacking.test.ts`
Expected: FAIL (the modules do not export these).

- [ ] **Step 4: Write `spellSpecific.ts`**

```ts
// SpellInfo::LoadSpellSpecific (SI l.2081–2280) and the exclusivity tests IsAuraExclusiveBySpecificWith (SI l.1405–1445) and
// IsAuraExclusiveBySpecificPerCasterWith (SI l.1447–1466), for stage S5a1. A leaf: tools/character-data.ts classifies with it.

/** SpellSpecificType (SpellInfo.h). */
export const SPELL_SPECIFIC = {
  NORMAL: 0, SEAL: 1, AURA: 3, STING: 4, CURSE: 5, ASPECT: 6, TRACKER: 7, WARLOCK_ARMOR: 8, MAGE_ARMOR: 9, ELEMENTAL_SHIELD: 10,
  MAGE_POLYMORPH: 11, JUDGEMENT: 13, WARLOCK_CORRUPTION: 17, FOOD: 19, DRINK: 20, FOOD_AND_DRINK: 21, PRESENCE: 22, CHARM: 23, SCROLL: 24,
  MAGE_ARCANE_BRILLANCE: 25, WARRIOR_ENRAGE: 26, PRIEST_DIVINE_SPIRIT: 27, HAND: 28, PHASE: 29, BANE: 30,
} as const;

export interface SpecificInput { id: number; family: number; familyFlags: readonly [number, number, number] | number[]; dispel: number; effects: readonly { i: number; effect: number; aura: number }[] }

const DISPEL_CURSE = 2, DISPEL_POISON = 4;
const FAMILY = { GENERIC: 0, MAGE: 3, WARLOCK: 5, PRIEST: 6, PALADIN: 10, SHAMAN: 11, HUNTER: 9, DEATHKNIGHT: 15 } as const;

/** LoadSpellSpecific (SI l.2081–2280) for the families S5 meets; the food, drink and scroll branch needs AuraInterruptFlags: an error. */
export function spellSpecificOf(s: SpecificInput): number {
  const [f0, f1, f2] = s.familyFlags as [number, number, number];
  switch (s.family) {
    case FAMILY.GENERIC:
      // SI l.2086–2135: food and drink by AURA_INTERRUPT_FLAG_NOT_SEATED, else scrolls by first rank. The export has no AuraInterruptFlags.
      if (s.effects.some((e) => [84, 20, 85, 21].includes(e.aura))) throw new Error(`spell ${s.id}: SpellSpecific of a family-0 regen aura needs AuraInterruptFlags (SI l.2088–2117), not exported`);
      if ([8118, 8099, 8112, 8096, 8115, 8091].includes(s.id)) throw new Error(`spell ${s.id}: a scroll's SpellSpecific needs its first rank (SI l.2121–2131), not built`);
      break;
    case FAMILY.MAGE:
      if (f0 & 0x12040000) return SPELL_SPECIFIC.MAGE_ARMOR;
      if (f0 & 0x400) return SPELL_SPECIFIC.MAGE_ARCANE_BRILLANCE;
      if ((f0 & 0x1000000) && s.effects.find((e) => e.i === 0)?.aura === 5) return SPELL_SPECIFIC.MAGE_POLYMORPH;
      break;
    case FAMILY.WARLOCK:
      if (s.dispel === DISPEL_CURSE) return SPELL_SPECIFIC.CURSE;
      if ((f1 & 0x20000020) || (f2 & 0x10)) return SPELL_SPECIFIC.WARLOCK_ARMOR;
      if ((f1 & 0x10) || (f0 & 0x2)) return SPELL_SPECIFIC.WARLOCK_CORRUPTION;
      break;
    case FAMILY.PRIEST:
      if (f0 & 0x20) return SPELL_SPECIFIC.PRIEST_DIVINE_SPIRIT;
      break;
    case FAMILY.HUNTER:
      if (s.dispel === DISPEL_POISON) return SPELL_SPECIFIC.STING;
      // SpellFamilyFlags.HasFlag(0x00380000, 0x00440000, 0x00001010): any bit of the three words (flag96::HasFlag).
      if ((f0 & 0x00380000) || (f1 & 0x00440000) || (f2 & 0x00001010)) return SPELL_SPECIFIC.ASPECT;
      break;
    case FAMILY.PALADIN:
      if ((f1 & 0x26000C00) || (f0 & 0x0A000000)) return SPELL_SPECIFIC.SEAL;
      if (f0 & 0x00002190) return SPELL_SPECIFIC.HAND;
      if (s.id === 20184 || s.id === 20185 || s.id === 20186) return SPELL_SPECIFIC.JUDGEMENT;
      if (f2 & 0x20) return SPELL_SPECIFIC.AURA;
      if (s.id === 41459 || s.id === 41469) return SPELL_SPECIFIC.SEAL;
      break;
    case FAMILY.SHAMAN:
      // SI l.2213–2218: the attribute test (0x400 with SPELL_ATTR1_NO_THREAT) needs AttributesEx; the plan's shields have flags[1] & 0x420.
      if ((f1 & 0x420) || s.id === 23552) return SPELL_SPECIFIC.ELEMENTAL_SHIELD;
      if (f0 & 0x400) throw new Error(`spell ${s.id}: a shaman shield by flags[0] 0x400 needs SPELL_ATTR1_NO_THREAT (SI l.2215), not passed`);
      break;
    case FAMILY.DEATHKNIGHT:
      if (s.id === 48266 || s.id === 48263 || s.id === 48265) return SPELL_SPECIFIC.PRESENCE;
      break;
  }
  // SI l.2232–2278: an APPLY_AURA of a charm or tracking aura.
  for (const e of s.effects) {
    if (e.effect !== 6) continue;
    if ([6, 128, 2, 177].includes(e.aura)) return SPELL_SPECIFIC.CHARM; // MOD_CHARM, MOD_POSSESS_PET, MOD_POSSESS, AOE_CHARM
    if ([44, 45, 151].includes(e.aura)) return SPELL_SPECIFIC.TRACKER; // TRACK_CREATURES, TRACK_RESOURCES, TRACK_STEALTHED
  }
  return SPELL_SPECIFIC.NORMAL;
}

/** IsAuraExclusiveBySpecificWith (SI l.1405–1445). */
export function exclusiveBySpecific(a: number, b: number): boolean {
  const S = SPELL_SPECIFIC;
  switch (a) {
    case S.TRACKER: case S.WARLOCK_ARMOR: case S.MAGE_ARMOR: case S.ELEMENTAL_SHIELD: case S.MAGE_POLYMORPH: case S.PRESENCE:
    case S.CHARM: case S.SCROLL: case S.MAGE_ARCANE_BRILLANCE: case S.PRIEST_DIVINE_SPIRIT:
      return a === b;
    case S.FOOD: return b === S.FOOD || b === S.FOOD_AND_DRINK;
    case S.DRINK: return b === S.DRINK || b === S.FOOD_AND_DRINK;
    case S.FOOD_AND_DRINK: return b === S.FOOD || b === S.DRINK || b === S.FOOD_AND_DRINK;
    default: return false;
  }
}

/** IsAuraExclusiveBySpecificPerCasterWith (SI l.1447–1466). */
export function exclusiveBySpecificPerCaster(a: number, b: number): boolean {
  const S = SPELL_SPECIFIC;
  return [S.SEAL, S.HAND, S.AURA, S.STING, S.CURSE, S.ASPECT, S.JUDGEMENT, S.WARLOCK_CORRUPTION].includes(a as never) && a === b;
}
```

Step 1's reading 1 confirms each aura number (MOD_CHARM 6, MOD_POSSESS 2, AOE_CHARM 177, MOD_POSSESS_PET 128, TRACK_CREATURES 44,
TRACK_RESOURCES 45, TRACK_STEALTHED 151) in SAD and each SPELL_SPECIFIC value in SpellInfo.h; the code wins.

- [ ] **Step 5: Add CanStackWith's parts and the highest exclusive aura to `stacking.ts`**

```ts
import { chainOf, recordOf } from "./data.ts";
import { exclusiveBySpecific, exclusiveBySpecificPerCaster, spellSpecificOf } from "./spellSpecific.ts";

/** One aura for the stacking tests: its spell, its caster (unit id, or −1 for a fixed share), whether it is an area aura's (Aura::IsArea). */
export interface StackAura { spell: number; caster: number; area: boolean }

const PASSIVE = 0x40, CHANNELED = 0x4 | 0x40; // SPELL_ATTR0_PASSIVE; SPELL_ATTR1_IS_CHANNELED, _IS_SELF_CHANNELED (SI l.1301–1304)
const DOT_STACKING_RULE = 0x80; // SPELL_ATTR3_DOT_STACKING_RULE (SD l.488)
/** SA l.2135–2152: periodic aura types of different casters stack unless they target an area. */
const PERIODIC_STACKING: ReadonlySet<number> = new Set([3, 23, 8, 64, 21, 24, 53, 62, 20, 227, 226]);
const recordFor = (id: number) => { const r = recordOf(id); if (!r) throw new Error(`spell ${id}: no record for the stacking rules (tools/character-data.ts)`); return r; };
/** IsRankOf (SI l.3006–3010): the same first rank. */
const isRankOf = (a: number, b: number): boolean => firstRankOf(a) === firstRankOf(b);
const specificOf = (id: number) => spellSpecificOf({ id, ...recordFor(id) });
const AREA_TARGETS: ReadonlySet<number> = new Set([15, 16, 20, 22, 24, 28, 30, 31, 33, 34, 37, 54, 56, 61]); // SpellImplicitTargetInfo::IsArea (SD l.1414–1490)

/**
 * Aura::CanStackWith (SA l.2061–2208) of `next` arriving where `existing` is held: the parts S5 meets. A dynamic-object aura and a
 * vehicle aura are not built (errors); a cast item is not passed (none of the raid's buffs has one).
 */
export function canStackWith(next: StackAura, existing: StackAura): boolean {
  const a = recordFor(next.spell), b = recordFor(existing.spell);
  const sameCaster = next.caster === existing.caster;
  if ((a.attributes & PASSIVE) && sameCaster && isRankOf(next.spell, existing.spell)) return false; // SA l.2080–2087
  for (const e of b.effects) if (e.trigger === next.spell) return true;                              // SA l.2089–2095
  for (const e of a.effects) if (e.trigger === existing.spell) return true;
  const sa = specificOf(next.spell), sb = specificOf(existing.spell);
  if (exclusiveBySpecific(sa, sb) || (sameCaster && exclusiveBySpecificPerCaster(sa, sb))) return false; // SA l.2097–2100
  switch (checkSpellGroupStackRules(next.spell, existing.spell)) {                                       // SA l.2102–2116
    case STACK_RULE.EXCLUSIVE: case STACK_RULE.EXCLUSIVE_HIGHEST: return false;
    case STACK_RULE.EXCLUSIVE_FROM_SAME_CASTER: if (sameCaster) return false; break;
  }
  if (a.family !== b.family) return true;                                                                // SA l.2118–2119
  if (!sameCaster) {
    if ((b.attributesEx[0]! & CHANNELED) !== 0) return true;                                            // SA l.2124–2125
    if ((a.attributesEx[2]! & DOT_STACKING_RULE) !== 0) return true;                                    // SA l.2127–2128
    for (const e of a.effects) if (PERIODIC_STACKING.has(e.aura)) {                                     // SA l.2131–2152
      const other = b.effects.find((x) => x.i === e.i);
      if (AREA_TARGETS.has(e.target) || AREA_TARGETS.has(e.targetB) || (other && (AREA_TARGETS.has(other.target) || AREA_TARGETS.has(other.targetB)))) continue;
      return true;
    }
  }
  if ([...a.effects, ...b.effects].some((e) => e.aura === 236)) throw new Error(`auras ${next.spell} and ${existing.spell}: CONTROL_VEHICLE stacking (SA l.2155–2189) is not built`);
  if (isRankOf(next.spell, existing.spell)) {                                                            // SA l.2191–2205
    if (!sameCaster && sa === 3 /* SPELL_SPECIFIC_AURA */) return true;
    if ((a.attributes & PASSIVE) && !next.area) return true; // IsMultiSlotAura (SI l.1252–1260) and not IsArea
    return false;
  }
  return true;
}

/** One effect for IsHighestExclusiveAuraEffect: its spell, the effect's amount, the aura's effect mask, GetMaxDuration (−1 infinite). */
export interface ExclusiveEffect { spell: number; amount: number; mask: number; maxDuration: number }

/**
 * IsHighestExclusiveAuraEffect (U l.4367–4410) of `next` against one held effect in a rule-4 group: "remove" (the held one goes: diff > 0),
 * "refuse" (the new one is not applied: diff < 0), "keep" (both, diff 0).
 */
export function highestExclusive(next: ExclusiveEffect, held: ExclusiveEffect): "remove" | "refuse" | "keep" {
  let diff = Math.abs(next.amount) - Math.abs(held.amount);
  if (!diff) for (let i = 0; i < 3; i++) diff += ((next.mask >> i) & 1) - ((held.mask >> i) & 1);
  if (!diff && firstRankOf(next.spell) !== firstRankOf(held.spell)) {
    if (next.maxDuration === -1 && held.maxDuration !== -1) diff = 1;
    else if (next.maxDuration !== -1 && held.maxDuration === -1) diff = -1;
    else diff = next.maxDuration - held.maxDuration;
  }
  return diff > 0 ? "remove" : diff < 0 ? "refuse" : "keep";
}
```

`chainOf` is imported for Task 6's handler quirk; drop it from the import if `tsc` reports it unused here. The records must carry
`attributesEx` and every effect's `target`/`targetB` (the export's records do, `tools/character-data.ts` l.401, l.409). The spells the
tests name (48942, 48943, 19506, 53138, 63514, 34123, 48074) must be exported: Task 4's provider spells are; until then add them to the
tests' expected export by running Task 4 first if `recordOf` returns undefined (the error names the spell).

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-spell-specific.test.ts tests/engine-stacking.test.ts`. A spell the export does not carry yet (48943, 19506,
63514) fails with `no record for the stacking rules`: add the three ids to `spellIds` in `tools/character-data.ts` (l.232) with the comment
"S5a1 Task 2's stacking tests; Task 4's provider table exports them for good", rerun the export, rerun the tests. Expected: PASS.
Then `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

- [ ] **Step 7: Stage**

`git add src/engine/spells/spellSpecific.ts src/engine/spells/stacking.ts tests/engine-spell-specific.test.ts tests/engine-stacking.test.ts tools/character-data.ts`

---

### Task 3: The class spells a premade knows

**Files:**
- Modify: `tools/character-data.ts` (after the premade builds, l.116)
- Test: `tests/engine-known-spells.test.ts`

- [ ] **Step 1: Read the open readings**

1. PB `Bot/Factory/PlayerbotFactory.cpp` l.3549–3597 (InitAvailableSpells): every trainer of TRAINER_TYPE_CLASS (Type 0) valid for the bot
   (Trainer::IsTrainerValidForPlayer TR l.223–: Requirement is the class), then `IsTrainerSpellAllowedForBot` (read it in the same file and
   record what it refuses), `CanTeachSpell` (TR l.140–159: GetSpellState Available: not known, IsSpellFitByClassAndRace, ReqSkillLine,
   ReqAbility1–3 known, ReqLevel ≤ the level, l.168–200), then CastSpell for a spell with SPELL_EFFECT_LEARN_SPELL 36 (it teaches its
   trigger), else learnSpell.
2. `SELECT t.Requirement, COUNT(*) FROM trainer t JOIN trainer_spell s ON s.TrainerId = t.Id WHERE t.Type = 0 GROUP BY t.Requirement`:
   every class of CLASS_IDS has rows (2 Dec 2026: druid 297 + 5, priest 240 + 5, paladin 3 trainers).
3. `SELECT SpellId, ReqLevel, ReqAbility1 FROM trainer_spell WHERE TrainerId IN (SELECT Id FROM trainer WHERE Type = 0 AND Requirement = 5)
   AND SpellId IN (48161, 48162, 48073, 48074)`: Prayer of Fortitude 48162 (ReqLevel 80, ReqAbility1 25392); Prayer of Spirit 48074
   (ReqAbility1 32999, whose chain starts at 27681, which needs Divine Spirit 14752: a talent the disc premade may not have).
4. Whether a racial spell (SkillLineAbility's RaceMask, IsSpellFitByClassAndRace) appears among the class trainers' rows for the raid's
   classes: list any; the export then filters them by the member's race (Looks.ts lookFor) or throws.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-known-spells.test.ts`:

```ts
// S5a1 Task 3: the class spells a premade knows (PB PlayerbotFactory::InitAvailableSpells l.3549–3597; TR l.140–200).
import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };

const specs = (data as unknown as { specs: Record<string, { known: number[] }> }).specs;

test("each spec knows its class trainers' spells at level 80, highest rank of each chain", () => {
  assert.ok(specs["priest:healer"]!.known.includes(48162), "Prayer of Fortitude rank 4");
  assert.ok(!specs["priest:healer"]!.known.includes(25392), "not its lower rank");
  assert.ok(specs["mage:ranged"]!.known.includes(43002), "Arcane Brilliance");
  assert.ok(specs["druid:healer"]!.known.includes(48470), "Gift of the Wild");
  assert.ok(specs["deathknight:tank"]!.known.includes(57623), "Horn of Winter rank 2");
  assert.ok(specs["paladin:tank"]!.known.includes(48942), "Devotion Aura rank 10");
});

test("a trainer spell that needs a talent (ReqAbility) is known only with it: Greater Blessing of Sanctuary needs Blessing of Sanctuary 20911", () => {
  assert.ok(specs["paladin:tank"]!.known.includes(25899));
  assert.ok(!specs["paladin:healer"]!.known.includes(25899), "the holy premade has no 20911");
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-known-spells.test.ts`. Expected: FAIL (`known` is undefined).

- [ ] **Step 4: Export the known spells**

In `tools/character-data.ts`, after the premade loop (l.116) and after the rank chains are built (l.135; move this block below l.135),
add:

```ts
// ---- the class spells a premade knows (stage S5a1): PB Bot/Factory/PlayerbotFactory.cpp l.3549–3597 InitAvailableSpells teaches every
// class trainer's spell (trainer Type 0, Requirement the class id: Trainer::IsTrainerValidForPlayer) that Trainer::CanTeachSpell allows
// (TR l.140–200: not known, ReqLevel ≤ 80, ReqAbility1–3 known, ReqSkillLine's rank); a spell with SPELL_EFFECT_LEARN_SPELL 36 is cast
// and teaches its trigger (TR l.117–130). Repeated until nothing new: a rank needs the rank before it (ReqAbility1). Each chain keeps its
// highest known rank. ----
const trainerRows = query("SELECT t.Requirement, s.SpellId, s.ReqLevel, s.ReqAbility1, s.ReqAbility2, s.ReqAbility3, s.ReqSkillLine FROM trainer t JOIN trainer_spell s ON s.TrainerId = t.Id WHERE t.Type = 0")
  .map((r) => r.map(Number));
for (const [key, s] of Object.entries(specs)) {
  const classId = CLASS_IDS[key.split(":")[0]!]!;
  const known = new Set<number>([...s.talents, ...s.glyphs]);
  for (const id of s.talents) { const row = spellDbc.row(id); if (row !== undefined) for (let e = 0; e < 3; e++) if (spellDbc.u32(row, 71 + e) === 36) known.add(spellDbc.u32(row, 116 + e)); }
  for (let grew = true; grew;) {
    grew = false;
    for (const [cls, spell, level, r1, r2, r3, skill] of trainerRows) {
      if (cls !== classId || level! > LEVEL || known.has(spell!)) continue;
      if ([r1, r2, r3].some((r) => r && !known.has(r))) continue;
      // Step 1 reading 1: ReqSkillLine (a profession, or the class's own line the bot has at 400): record what the class rows hold.
      if (skill) throw new Error(`${key}: trainer spell ${spell} needs skill line ${skill} (TR l.178–179): not built`);
      const row = spellDbc.row(spell!);
      const learns = row === undefined ? [] : [0, 1, 2].filter((e) => spellDbc.u32(row, 71 + e) === 36).map((e) => spellDbc.u32(row, 116 + e));
      known.add(spell!);
      for (const t of learns) known.add(t);
      grew = true;
    }
  }
  // Highest rank per chain (the bot holds every rank; its casts take the highest, PlayerbotAI::CanCastSpell by name).
  (s as { known?: number[] }).known = [...known].filter((id) => { const chain = chainOfSpell.get(id); return !chain || !chain.slice(chain.indexOf(id) + 1).some((x) => known.has(x)); })
    .filter((id) => !s.talents.includes(id) && !s.glyphs.includes(id)).sort((a, b) => a - b);
}
```

Extend the `specs` type (l.77) with `known?: number[]`. The trainer rows' `trainer_spell.SpellId` is the spell itself (TR l.28–31:
IsCastable is "has LEARN_SPELL"). Step 1's reading 4 decides whether a race filter is needed; if a race-bound row appears, filter it by
the member's race and say so in the report.

- [ ] **Step 5: Run the export, then the test**

`node tools/character-data.ts`, `node --test tests/engine-known-spells.test.ts`. Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: nothing reads `known` yet).

- [ ] **Step 6: Stage**

`git add tools/character-data.ts tests/engine-known-spells.test.ts`

---

### Task 4: The provider table

The table is derived, per class and role, from the known spells (Task 3), the talents and glyphs, the self buffs and their forms, by the
spells' effects. Only providers no effect shows are named by hand (`HAND_PROVIDERS`), with their AzerothCore script. Kinds:
- `area`: an area aura (APPLY_AREA_AURA_RAID 65, _PARTY 35) of a passive, a form, or a self-cast spell of infinite duration;
- `cast`: a buff cast on the raid or party around the caster (TARGET_UNIT_CASTER_AREA_RAID 56; 20, 33, 37), lasting 120 s or more [I]
  [Fable, 2 Dec 2026: yes];
- `blessing`: a member of spell group 1010 (Blessings, rule 2: one per paladin and member): a Greater Blessing (TARGET_UNIT_TARGET_AREA_RAID_CLASS
  61: the target's whole class in the raid, Spell.cpp l.9432–9434) or a small one (`single`, TARGET_UNIT_TARGET_ALLY 21, 10 min). S5a3
  (Task 15 of the second file) gives one Greater Blessing per class by the guides' default, and a small one as a member's override where its
  role needs another [Fable, 2 Dec 2026]; S5b adds only the playbook field and the editor;
- `debuff`: an aura at the enemy (TARGET_UNIT_TARGET_ENEMY 6) with a harmful debuff aura and no damage, or a proc's.

One spell per SpellSpecific-per-caster kind (SI l.1447–1461) is a choice with a default until S5b's playbook sets it [Fable: yes, with
ASPECT]: a paladin's aura, a warlock's curse, a hunter's sting and **aspect**. A hunter's aspect is the self aspect he wears (Dragonhawk,
specs.ts SPECS), so Aspect of the Wild (49071: effect 65, aura 143, duration −1, a trainer spell) is the choice's alternative, never a
provider. What S5b decides (judgements' choice, Focus Magic's target, the felhunter's Fel Intelligence, Hunter's Mark, Heroism, Renewed
Hope, Inspiration) is listed as deferred. What S5a does not build is listed as **not built** [Fable: by our own rule, never silently]: totems
(their auras are the summoned totem's), a proc's raid or party buff (Unleashed Rage, Elemental Oath, Ferocious Inspiration, the
Replenishment sources: shorter than 120 s, procs), an area aura of finite duration from a cast. A raid with such a member still runs
[Fable, 2 Dec 2026: no throw]: S5a3 logs each missing provision as a typed `notBuilt` event in the stream and lists it in the editor's
results and in `tools/raid-buffs.ts` (second file, Tasks 12 and 14). A throw stays only for errors in the data.

The form check is AzerothCore's CheckShapeshift, the one `castable.ts checkShapeshift` (l.115–135) builds, moved into a leaf module the
tool can import [Fable: no second, shortened check].

**Files:**
- Create: `src/engine/spells/shapeshift.ts` (a leaf: CheckShapeshift over a record and the form's flags)
- Modify: `src/engine/spells/castable.ts:111-135` (`checkShapeshift` calls the leaf with `formFlagsOf(form)`)
- Create: `src/engine/character/providers.ts`
- Modify: `tools/character-data.ts` (after the correction closure check l.698–701; before the module casts l.702)
- Modify: `src/engine/spells/data.ts` (D; `providersOf`, `deferredOf`, `choicesOf`, `notBuiltOf`)
- Test: `tests/engine-providers.test.ts`

- [ ] **Step 1: Read the open readings**

`node tools/spell-dump.ts 53138 55610 19506 48942 63514 24907 50170 50172 34123 48470 48162 48170 48074 43002 57623 770 8647 26017 54499 68055 60433 58683 17800 22959 63944 15359 54646 57567 53338 25898 25899 48934 48938 49071 61847 30809 51470 34460 57669`.
Expected (read 2 Dec 2026 where marked; the others are to be read):
- area auras (effect 65): Abomination's Might 53138 (166, 137 self, 167; 100 yd); Improved Icy Talons 55610 (138 at 100 yd, 192 self);
  Trueshot Aura 19506 (167 at 100 yd, 166 at **45 yd**); Devotion Aura 48942 (22 armour 1205, 40 yd); Improved Devotion Aura 63514 (118,
  40 yd, base 0: the talent's mod gives the amount); Moonkin Aura 24907 (57 +5 at 100 yd, 189 at 45 yd); Improved Moonkin Form's 50170 (193
  at 100 yd) — 50172 is the premade's rank (spell_linked_spell 48396 → 50172 type 2); Tree of Life 34123 (118 +6, 100 yd); Aspect of the
  Wild 49071 (65, 143, duration −1 [Fable]);
- cast buffs at TARGET_UNIT_CASTER_AREA_RAID 56: Gift of the Wild 48470, Prayer of Fortitude 48162, Arcane Brilliance 43002, Prayer of
  Spirit 48074, Horn of Winter 57623 (30 yd, both effects after SIC l.846–851); durations from SpellDuration.dbc (Horn of Winter 120000);
- blessings (spell group 1010): the small ones at target 21, 10 min (Kings 20217, Might 48932, Wisdom 48936, Sanctuary 20911, the talent itself); the Greater ones at target 61: Kings 25898 (137 all stats, 166 effect 1), Might 48934 (99, 124), Wisdom 48938 (85), Sanctuary 25899 (read
  its effects and its 67480 / 68066 links: spell_gen_damage_reduction_aura GEN l.2703–2740 casts 68066; spell group 1038 holds 67480);
  durations (30 min);
- debuffs at TARGET_UNIT_TARGET_ENEMY 6: Faerie Fire 770 (101 −5 %, 186 base 0), Expose Armor (8647: 101 −20 %, duration to read; 48669 a
  flat 22 with points per combo point: find which one the trainer teaches); procs' debuffs: Vindication 26017 (99, −47 − 8.8/level),
  Heart of the Crusader 54499 (197 +3), Judgements of the Just 68055 (138, base 0), Earth and Moon 60433 (87 +13 misc 126), Savage Combat
  58683 (87 +4 physical, duration −1), Shadow Mastery 17800 (179 +5), Improved Scorch 22959 (179 +5);
- not built: Unleashed Rage 30809 (its proc's raid aura, 10 s), Elemental Oath 51470, Ferocious Inspiration 34460, Replenishment 57669
  (PERIODIC_ENERGIZE at the raid); the shaman's totems: SPELL_EFFECT_SUMMON 28 whose SummonProperties.dbc row (EffectMiscValueB) has a totem
  slot (read the field: SummonPropertiesEntry::Slot, DBCStructure.h; slots 1–4 are the totem slots, SharedDefines.h SUMMON_SLOT_TOTEM);
- the hand-named ones: JotJ 68055 from talent 53696 (PAL l.1840–1860, `spell_pal_judgements_of_the_just`, cast at a judgement's target,
  l.994); Improved Devotion Aura 63514 from talent 20140 (`spell_pal_improved_devotion_aura` PAL l.2100–2140 and l.2331; 63514's
  `spell_pal_improved_aura_effect` CheckAreaTarget, PAL l.2146–2170: the target must hold the caster's Devotion Aura). Confirm both line
  ranges.
- `SELECT spell_trigger, spell_effect, type FROM spell_linked_spell WHERE type = 2 AND spell_trigger IN (<every known, talent and form spell
  of the ten specs>)`: 48396 → 50172 for the balance premade.

- [ ] **Step 2: Move CheckShapeshift into a leaf**

Create `src/engine/spells/shapeshift.ts`:

```ts
// SpellInfo::CheckShapeshift (SI l.1468–1520) over a spell's record and the form's SpellShapeshiftForm flags1: a leaf, so that
// tools/character-data.ts (the provider table, S5a1) and castable.ts (the runner) use one check. castable.ts's comment (l.115–126) holds
// the rule's lines; this is its body, unchanged.

/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (SD l.386), SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (SD l.463). */
const NOT_SHAPESHIFTED = 0x00010000, ALLOW_WHILE_NOT_SHAPESHIFTED = 0x00080000;
/** SpellShapeshiftForm.dbc's flags1: SHAPESHIFT_FLAG_STANCE 0x1, SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS 0x400 (UnitDefines.h l.107, l.117). */
const SHAPESHIFT_FLAG_STANCE = 0x1, CAN_ONLY_CAST_SHAPESHIFT_SPELLS = 0x400;

export interface ShapeshiftRecord { stances: number; stancesNot: number; attributes: number; attributesEx: readonly number[] }

/** CheckShapeshift for `form` (0 none) with its flags1 (`formFlags`, 0 without a form): null, or "shapeshift". */
export function checkShapeshiftWith(spell: ShapeshiftRecord, form: number, formFlags: number): "shapeshift" | null {
  const mask = form ? 1 << (form - 1) : 0;
  if (mask & spell.stancesNot) return "shapeshift";
  if (mask & spell.stances) return null;
  if (form && !(formFlags & SHAPESHIFT_FLAG_STANCE)) { if ((spell.attributes & NOT_SHAPESHIFTED) || spell.stances !== 0) return "shapeshift"; }
  else if (!((spell.attributesEx[1] ?? 0) & ALLOW_WHILE_NOT_SHAPESHIFTED) && spell.stances !== 0) return "shapeshift";
  if (formFlags & CAN_ONLY_CAST_SHAPESHIFT_SPELLS) return "shapeshift";
  return null;
}
```

In `castable.ts`, `checkShapeshift` (l.127–135) becomes
`return checkShapeshiftWith({ stances: spell.stances, stancesNot: spell.stancesNot, attributes: spell.attributes, attributesEx: spell.cast.attributesEx }, form, form ? formFlagsOf(form) : 0);`
and its constants (l.111–114) move to the leaf. `hasAttr(spell, { ex: 2, … })` reads `spell.cast.attributesEx[1]` (data.ts l.209–210):
the leaf reads the same index. Run `node --test tests/engine-druid-*.test.ts tests/engine-castable*.test.ts` (the S3a2 form tests): PASS.

- [ ] **Step 3: Write `providers.ts`**

```ts
// The provider table's rules and its hand-named parts (stage S5a1, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "How").
// A leaf: tools/character-data.ts derives the table with these; the engine reads the result from characters.json (data.ts providersOf).
// The derived table is the expected result of Fable's list (2 Dec 2026), not its input.

/** What a member brings: an area aura, a cast buff, a blessing (Greater by class, small as an override, S5a3 Task 15), a debuff on the enemy. */
export type ProvisionKind = "area" | "cast" | "blessing" | "debuff";
export interface Provision {
  /** The aura the receiver holds. */
  spell: number;
  /** The spell the member has that gives it (a talent, a known trainer spell, a form, a proc's talent). */
  via: number;
  kind: ProvisionKind;
  /** Who receives it: the raid (65, 56, 61), the party (35; 20, 33, 37), the enemy (6). */
  reach: "raid" | "party" | "enemy";
  /** Its effects that reach others, each with its radius (yd; SpellEffectInfo::CalcRadius); a cast buff's and a debuff's radius 0. */
  effects: { i: number; radius: number }[];
  /** Its duration (SpellDuration.dbc, ms; −1 infinite): a finite cast buff runs out after its provider's death (second file, Task 12). */
  duration: number;
  /** How it was found. */
  source: "talent" | "glyph" | "trainer" | "form" | "proc" | "linked" | "hand";
  /** An aura the receiver must hold from the same owner (a script's CheckAreaTarget). */
  requires?: number;
  /** A hand-named provider's AzerothCore script, file and lines. */
  script?: string;
  /** A small blessing (TARGET_UNIT_TARGET_ALLY 21): one member, a Greater Blessing's override (S5a3 Task 15). */
  single?: true;
}

/**
 * The aura types a raid buff may carry that the sheet or the runner reads (SAD): MOD_DAMAGE_DONE 13, MOD_RESISTANCE 22, MOD_STAT 29,
 * MOD_INCREASE_HEALTH 34, MOD_WEAPON_CRIT_PERCENT 52, MOD_SPELL_CRIT_CHANCE 57, HASTE_SPELLS 65, MOD_DAMAGE_PERCENT_DONE 79,
 * MOD_POWER_REGEN 85, MOD_DAMAGE_PERCENT_TAKEN 87 (negative), MOD_ATTACK_POWER 99, MOD_RESISTANCE_PCT 101, MOD_POWER_REGEN_PERCENT 110,
 * MOD_HEALING_PCT 118, MOD_RANGED_ATTACK_POWER 124, MOD_HEALING_DONE 135, MOD_HEALING_DONE_PERCENT 136, MOD_TOTAL_STAT_PERCENTAGE 137,
 * MOD_MELEE_HASTE 138, MOD_BASE_RESISTANCE_PCT 142, MOD_RESISTANCE_EXCLUSIVE 143, MOD_ATTACK_POWER_PCT 166, MOD_RANGED_ATTACK_POWER_PCT
 * 167, MOD_RATING 189, MOD_MELEE_RANGED_HASTE 192, MELEE_SLOW 193, MOD_CASTING_SPEED_NOT_STACK 216, MOD_CRIT_PCT 290.
 */
export const BUFF_AURAS: ReadonlySet<number> = new Set([13, 22, 29, 34, 52, 57, 65, 79, 85, 87, 99, 101, 110, 118, 124, 135, 136, 137, 138, 142, 143, 166, 167, 189, 192, 193, 216, 290]);
/**
 * The aura types a boss debuff may carry, with the sign that harms the target: armour (22, 101) and hit (MOD_HIT_CHANCE 54), attack power
 * (99), attack and cast speed (138, 140 MOD_RANGED_HASTE, 192, 193, 216), healing taken (118) lower; damage taken (87), the attackers'
 * spell crit (MOD_ATTACKER_SPELL_CRIT_CHANCE 179), their spell and weapon crit (197) and their spell hit (MOD_ATTACKER_SPELL_HIT_CHANCE
 * 186) higher. One effect with a harmful sign and a base other than 0 makes a debuff (the talents' spell mods set some bases, Faerie
 * Fire's 186).
 */
export const DEBUFF_AURAS: Readonly<Record<number, -1 | 1>> = { 22: -1, 101: -1, 54: -1, 99: -1, 138: -1, 140: -1, 192: -1, 193: -1, 216: -1, 118: -1, 87: 1, 179: 1, 197: 1, 186: 1 };
/** Effects that make a spell more than a debuff (it deals or heals damage): SCHOOL_DAMAGE 2, HEALTH_LEECH 9, HEAL 10, WEAPON_DAMAGE_NOSCHOOL 17, WEAPON_DAMAGE 58, NORMALIZED_WEAPON_DMG 121, WEAPON_PERCENT_DAMAGE 31; the periodic damage and leech auras 3, 53, 89. */
export const DAMAGE_EFFECTS: ReadonlySet<number> = new Set([2, 9, 10, 17, 31, 58, 121]);
export const DAMAGE_AURAS: ReadonlySet<number> = new Set([3, 53, 89]);
/** Ally area targets (SD l.1414–1490): the raid TARGET_UNIT_CASTER_AREA_RAID 56; the party 20, 33, 37; Greater Blessings 61. */
export const RAID_TARGETS: ReadonlySet<number> = new Set([56]);
export const PARTY_TARGETS: ReadonlySet<number> = new Set([20, 33, 37]);
export const BLESSING_TARGET = 61;
/** [I] A cast buff kept up through a fight lasts at least this long (ms): Horn of Winter's 2 min is the shortest raid buff [Fable, 2 Dec 2026]. */
export const CAST_BUFF_MIN_MS = 120000;
/** SPELL_EFFECT_SUMMON 28 (SD), PERIODIC_ENERGIZE 24 (SAD): a totem; Replenishment's mana. */
export const SUMMON = 28, PERIODIC_ENERGIZE = 24;

/** Providers no effect shows, with their scripts (the talent's own effects are spell mods or dummies). */
export const HAND_PROVIDERS: readonly (Provision & { script: string })[] = [
  { spell: 68055, via: 53696, kind: "debuff", reach: "enemy", effects: [{ i: 0, radius: 0 }], duration: 20000, source: "hand",
    script: "spell_pal_judgements_of_the_just (spell_paladin.cpp l.1840–1860; cast at a judgement's target, l.994)" },
  { spell: 63514, via: 20140, kind: "area", reach: "raid", effects: [{ i: 0, radius: 40 }], duration: -1, source: "hand", requires: 48942,
    script: "spell_pal_improved_devotion_aura (spell_paladin.cpp l.2100–2140, l.2331); 63514's CheckAreaTarget l.2146–2170" },
];

/** Spells S5b brings, by spell, with the reason (the derivation lists them as deferred, never as providers). */
export const DEFERRED: Readonly<Record<number, string>> = {
  54646: "Focus Magic: its target is the playbook's (S5b)",
  53338: "Hunter's Mark: S5b",
  63944: "Renewed Hope: a model healer's proc rate (S5b with the judgements) [Fable, 2 Dec 2026]",
  15359: "Inspiration: a model healer's proc rate (S5b) [Fable, 2 Dec 2026]",
};

/**
 * One spell per SpellSpecific-per-caster kind (SI l.1447–1461) until S5b's playbook chooses [Fable, 2 Dec 2026: yes, with ASPECT]; the
 * source is Fable's list of 2 Dec 2026. A hunter's aspect is the self aspect he wears (specs.ts SPECS self): Aspect of the Dragonhawk.
 */
export const CHOICE_DEFAULTS: Readonly<Record<string, Readonly<Record<string, number | null>>>> = {
  paladin: { aura: 48942 },                 // Devotion Aura
  warlock: { curse: null },                 // none: the default raid's 13 % spell damage taken is Earth and Moon's
  hunter: { sting: null, aspect: 61847 },   // no sting; Aspect of the Dragonhawk (self), so Aspect of the Wild is no provider
};
```

- [ ] **Step 4: Write the failing test**

Create `tests/engine-providers.test.ts`:

```ts
// S5a1 Task 4: the provider table, derived by the spells' effects; the default raid's against Fable's list (2 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { choicesOf, deferredOf, notBuiltOf, providersOf } from "../src/engine/spells/data.ts";
import { HAND_PROVIDERS } from "../src/engine/character/providers.ts";

const has = (key: string, spell: number, kind: string) => providersOf(key).some((p) => p.spell === spell && p.kind === kind);

test("area auras: Abomination's Might, Improved Icy Talons, Trueshot Aura, Devotion Aura, Moonkin Aura, Improved Moonkin Form, Tree of Life", () => {
  assert.ok(has("deathknight:tank", 53138, "area"));
  assert.ok(has("deathknight:melee", 55610, "area"));
  assert.ok(has("hunter:hunter", 19506, "area"));
  assert.ok(has("paladin:tank", 48942, "area"), "the paladin's aura by its choice default");
  assert.ok(has("druid:ranged", 24907, "area"), "Moonkin Form's trigger (effect 2 TRIGGER_SPELL)");
  assert.ok(has("druid:ranged", 50172, "area"), "spell_linked_spell 48396 → 50172 type 2");
  assert.ok(has("druid:healer", 34123, "area"));
});

test("an area aura's effects keep their own radius: Trueshot Aura's attack power at 45 yd, its ranged attack power at 100 yd", () => {
  const t = providersOf("hunter:hunter").find((p) => p.spell === 19506)!;
  assert.deepEqual(t.effects, [{ i: 0, radius: 100 }, { i: 1, radius: 45 }]);
});

test("a hunter's aspect is a choice (SI l.1447–1461): the self Dragonhawk; Aspect of the Wild is its alternative, no provider [Fable]", () => {
  assert.ok(!providersOf("hunter:hunter").some((p) => p.spell === 49071));
  const c = choicesOf("hunter:hunter").find((x) => x.specific === "aspect")!;
  assert.equal(c.chosen, 61847);
  assert.ok(c.spells.includes(49071));
});

test("cast buffs from the class trainers, kept up through a fight, with their durations", () => {
  assert.ok(has("druid:healer", 48470, "cast") && has("druid:ranged", 48470, "cast"));
  assert.ok(has("priest:healer", 48162, "cast"));
  assert.ok(has("mage:ranged", 43002, "cast"));
  assert.ok(has("deathknight:tank", 57623, "cast") && has("deathknight:melee", 57623, "cast"));
  assert.equal(providersOf("deathknight:tank").find((p) => p.spell === 57623)!.duration, 120000, "Horn of Winter: finite");
  assert.ok(!providersOf("priest:healer").some((p) => p.spell === 10060), "Power Infusion (15 s) is no fight-long buff");
});

test("blessings are spell group 1010's: the Greater ones (target 61, by class) and the small ones (target 21, single), by the talents known", () => {
  for (const spell of [25898, 25899, 48934, 48938]) assert.ok(has("paladin:tank", spell, "blessing"), `${spell}`);
  for (const spell of [20217, 20911]) assert.ok(providersOf("paladin:tank").some((p) => p.spell === spell && p.kind === "blessing" && p.single), `small ${spell}`);
  assert.ok(!has("paladin:healer", 25899, "blessing") && !has("paladin:healer", 20911, "blessing"), "Sanctuary needs the talent 20911 (Task 3)");
});

test("boss debuffs: Faerie Fire, Expose Armor; procs Earth and Moon, Savage Combat, Shadow Mastery, Improved Scorch, Vindication, Heart of the Crusader", () => {
  assert.ok(has("druid:ranged", 770, "debuff") && has("druid:healer", 770, "debuff"));
  assert.ok(providersOf("rogue:melee").some((p) => p.kind === "debuff" && p.via === p.spell && [8647, 48669].includes(p.spell)), "Expose Armor");
  assert.ok(has("druid:ranged", 60433, "debuff"));
  assert.ok(has("rogue:melee", 58683, "debuff"));
  assert.ok(has("warlock:ranged", 17800, "debuff"));
  assert.ok(has("mage:ranged", 22959, "debuff"));
  assert.ok(has("paladin:tank", 26017, "debuff") && has("paladin:tank", 54499, "debuff"));
  assert.ok(!providersOf("druid:ranged").some((p) => p.spell === 48468), "Insect Swarm deals damage: no debuff provider");
});

test("the hand-named providers are in the table with their scripts, and only they", () => {
  for (const h of HAND_PROVIDERS) assert.ok(providersOf("paladin:tank").some((p) => p.spell === h.spell && p.source === "hand" && p.script === h.script));
});

test("S5b's spells are deferred with a reason, never providers", () => {
  assert.ok(deferredOf("mage:ranged").some((d) => d.spell === 54646));
  for (const key of ["mage:ranged", "paladin:tank", "priest:healer"]) for (const d of deferredOf(key)) assert.ok(!providersOf(key).some((p) => p.spell === d.spell));
});

test("what S5a does not build is listed, never dropped: the shaman's totems and proc raid buffs; a proc never gives an area or cast provision", () => {
  for (const key of ["shaman:healer", "shaman:melee", "shaman:ranged"]) assert.ok(notBuiltOf(key).some((n) => n.why.startsWith("a totem")), key);
  assert.ok(notBuiltOf("shaman:melee").some((n) => n.why.startsWith("a proc's")), "Unleashed Rage");
  for (const key of ["deathknight:tank", "paladin:tank", "priest:healer", "druid:healer", "mage:ranged", "hunter:hunter", "rogue:melee", "warlock:ranged", "deathknight:melee", "druid:ranged"])
    for (const p of providersOf(key)) assert.ok(!(p.source === "proc" && p.kind !== "debuff"), `${key} ${p.spell}`);
});

test("the default raid's union against Fable's list (2 Dec 2026): what the derivation finds beyond it or lacks is printed for the report", () => {
  const raid = ["deathknight:tank", "paladin:tank", "priest:healer", "druid:healer", "mage:ranged", "hunter:hunter", "rogue:melee", "warlock:ranged", "deathknight:melee", "druid:ranged"];
  const found = new Set(raid.flatMap((k) => providersOf(k).map((p) => p.spell)));
  // Fable's list: buffs (Renewed Hope, Inspiration, Focus Magic, Fel Intelligence are S5b's) and debuffs.
  const fable = [48470, 48162, 48074, 43002, 57623, 48942, 63514, 53138, 19506, 55610, 24907, 50172, 34123, 770, 60433, 22959, 17800, 54499, 58683, 68055, 26017];
  const lacks = fable.filter((s) => !found.has(s)), beyond = [...found].filter((s) => !fable.includes(s));
  console.log(`providers: Fable's list lacks in the derivation [${lacks.join(", ")}], the derivation adds [${beyond.join(", ")}]`);
  for (const key of raid) if (notBuiltOf(key).length) console.log(`not built for ${key}: ${notBuiltOf(key).map((n) => `${n.spell} (${n.why})`).join("; ")}`);
  // Prayer of Spirit 48074 needs Divine Spirit 14752 (Task 3): the disc premade may not have it, and then it is a reported difference.
  assert.deepEqual(lacks.filter((s) => s !== 48074), []);
});
```

- [ ] **Step 5: Run it to see it fail**

Run: `node --test tests/engine-providers.test.ts`. Expected: FAIL (`providersOf` is not exported).

- [ ] **Step 6: Derive the table in the export**

In `tools/character-data.ts`, import `BLESSING_TARGET, BUFF_AURAS, CAST_BUFF_MIN_MS, CHOICE_DEFAULTS, DAMAGE_AURAS, DAMAGE_EFFECTS,
DEBUFF_AURAS, DEFERRED, HAND_PROVIDERS, PARTY_TARGETS, PERIODIC_ENERGIZE, RAID_TARGETS, SUMMON, type Provision` from
`../src/engine/character/providers.ts`, `spellSpecificOf, SPELL_SPECIFIC` from `../src/engine/spells/spellSpecific.ts` and
`checkShapeshiftWith` from `../src/engine/spells/shapeshift.ts`. Turn the body of the SIC per-spell loop (l.677–696) into a function
`applyGeneralFixes(id: string, s: SpellOut)` that the loop calls, unchanged. After the correction closure check (l.701), add:

```ts
// ---- raid buffs and boss debuffs: the providers (stage S5a1, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "How") ----
// Per spec: its known trainer spells, talents and glyphs, its self buffs, their forms' passives and triggers, the TRIGGER_SPELL and
// PROC_TRIGGER_SPELL triggers of those, and spell_linked_spell's aura links (type 2, SPELL_LINK_AURA), classified by their effects as
// AzerothCore applies them (SpellInfoCorrections first: CORRECTIONS and applyGeneralFixes on a separate store). Hand-named only what no
// effect shows (providers.ts HAND_PROVIDERS). What S5a does not build is listed (notBuilt), never dropped.
const linked = new Map<number, number[]>();
for (const [trigger, effect] of query("SELECT spell_trigger, spell_effect FROM spell_linked_spell WHERE type = 2")) { const l = linked.get(Number(trigger)) ?? []; l.push(Number(effect)); linked.set(Number(trigger), l); }
const candidateStore: Record<number, SpellOut> = {};
const candidate = (id: number): SpellOut | undefined => {
  if (candidateStore[id]) return candidateStore[id];
  const s = dbcRecord(id, false);
  if (!s) return undefined;
  for (const [ids, fix] of CORRECTIONS) if (ids.includes(id)) fix(s);
  applyGeneralFixes(String(id), s);
  return (candidateStore[id] = s);
};
const durationMs = (id: number): number => { const row = spellDbc.row(id)!; const d = durations.row(spellDbc.u32(row, 40)); return d === undefined ? -1 : durations.i32(d, 1); };
const formOf = (key: string): number => SPECS[key]!.self.flatMap((id) => spells[id]?.effects ?? []).find((e) => e.aura === 36)?.misc ?? 0;
// SpellShapeshiftForm.dbc flags1 (field 19), as the `forms` export below reads it; the one CheckShapeshift (spells/shapeshift.ts).
const shapeshiftDbc = dbc("SpellShapeshiftForm.dbc");
const formFlags = (form: number): number => { if (!form) return 0; const r = shapeshiftDbc.row(form); if (r === undefined) throw new Error(`form ${form}: no SpellShapeshiftForm row`); return shapeshiftDbc.u32(r, 19); };
const castableIn = (t: SpellOut, form: number): boolean => checkShapeshiftWith(t, form, formFlags(form)) === null;
// A totem: SPELL_EFFECT_SUMMON into a totem slot (SummonProperties.dbc Slot, Step 1's field; SUMMON_SLOT_TOTEM 1–4).
const summonProperties = dbc("SummonProperties.dbc");
const TOTEM_SLOT_FIELD = 4; // Step 1 reading: SummonPropertiesEntry::Slot's field (DBCStructure.h); correct it if the reading differs
const isTotem = (t: SpellOut): boolean => t.effects.some((e) => { if (e.effect !== SUMMON) return false; const r = summonProperties.row(e.miscB); if (r === undefined) return false; const slot = summonProperties.u32(r, TOTEM_SLOT_FIELD); return slot >= 1 && slot <= 4; });
const PASSIVE_ATTR = 0x40;
// Spell group 1010's spells (Task 1's groupSpells: the group's block must stand above this one; its firstRanks loop stays below).
const BLESSINGS = groupSpells(1010);
type Note = { spell: number; via: number; why: string };
const providers: Record<string, Provision[]> = {}, deferred: Record<string, Note[]> = {}, notBuilt: Record<string, Note[]> = {};
const choices: Record<string, { specific: string; spells: number[]; chosen: number | null }[]> = {};
for (const [key, s] of Object.entries(specs)) {
  const cls = key.split(":")[0]!, form = formOf(key);
  const out: Provision[] = [], later: Note[] = [], unbuilt: Note[] = [];
  const add = (p: Provision) => { if (!out.some((x) => x.spell === p.spell && x.kind === p.kind)) out.push(p); };
  const note = (list: Note[], n: Note) => { if (!list.some((x) => x.spell === n.spell)) list.push(n); };
  // What the member has: its known spells, talents, glyphs, self buffs, the forms' passives.
  const has: [number, Provision["source"]][] = [...(s.known ?? []).map((id) => [id, "trainer"] as [number, Provision["source"]]), ...s.talents.map((id) => [id, "talent"] as [number, Provision["source"]]),
    ...s.glyphs.map((id) => [id, "glyph"] as [number, Provision["source"]]), ...SPECS[key]!.self.map((id) => [id, "form"] as [number, Provision["source"]]),
    ...(FORM_PASSIVES[form]?.spells ?? []).map((id) => [id, "form"] as [number, Provision["source"]])];
  for (const [via, source] of has) {
    const r = candidate(via);
    if (!r) continue;
    // Followed: a TRIGGER_SPELL 64 effect (Moonkin Form → Moonkin Aura), a passive's PROC_TRIGGER_SPELL 42 or a DUMMY at an enemy with a
    // trigger (Heart of the Crusader after SIC l.4946–4970), and spell_linked_spell's aura links.
    const followed: [number, Provision["source"]][] = [[via, source]];
    for (const e of r.effects) if (e.trigger && (e.effect === 64 || (e.effect === 6 && (e.aura === 42 || (e.aura === 4 && e.target === 6))))) followed.push([e.trigger, e.effect === 64 ? source : "proc"]);
    for (const l of linked.get(via) ?? []) followed.push([l, "linked"]);
    for (const [id, how] of followed) {
      // S5b's spells are listed as deferred whatever their effects (Focus Magic's single target, Hunter's Mark's aura type).
      if (DEFERRED[id]) { note(later, { spell: id, via, why: DEFERRED[id]! }); continue; }
      const t = candidate(id);
      if (!t) continue;
      if (how === "trainer" && isTotem(t)) { note(unbuilt, { spell: id, via, why: "a totem (SPELL_EFFECT_SUMMON into a totem slot: its aura is the totem's): not built" }); continue; }
      const passive = (t.attributes & PASSIVE_ATTR) !== 0, duration = passive ? -1 : durationMs(id);
      const areaEffects = t.effects.filter((e) => (e.effect === 65 || e.effect === 35) && BUFF_AURAS.has(e.aura));
      const auraEffects = t.effects.filter((e) => e.effect === 6);
      const allyRaid = auraEffects.length > 0 && auraEffects.every((e) => RAID_TARGETS.has(e.target));
      const allyParty = auraEffects.length > 0 && auraEffects.every((e) => PARTY_TARGETS.has(e.target));
      const allyBuff = (allyRaid || allyParty) && (auraEffects.some((e) => BUFF_AURAS.has(e.aura) || e.aura === PERIODIC_ENERGIZE));
      // A proc's raid or party buff (Unleashed Rage, Elemental Oath, Ferocious Inspiration, Replenishment): seconds long, proc-driven: not built.
      if (how === "proc" && (areaEffects.length || allyBuff)) { note(unbuilt, { spell: id, via, why: `a proc's raid or party buff (${duration} ms): not built` }); continue; }
      // An area aura: a passive, a form's, a linked one, or a self-cast one of infinite duration (Devotion Aura, Trueshot Aura).
      if (areaEffects.length) {
        if (!(passive || how !== "trainer" || duration === -1)) { note(unbuilt, { spell: id, via, why: `an area aura of finite duration (${duration} ms) from a cast: not built` }); continue; }
        const reach = areaEffects.every((e) => e.effect === 65) ? "raid" : areaEffects.every((e) => e.effect === 35) ? "party" : null;
        if (!reach) throw new Error(`${key}: area aura ${id} mixes party and raid effects: not built`);
        add({ spell: id, via, kind: "area", reach, effects: areaEffects.map((e) => ({ i: e.i, radius: e.radius })), duration, source: how });
        continue;
      }
      // A cast buff: every aura effect at the raid or party around the caster, a buff aura among them, lasting CAST_BUFF_MIN_MS or more.
      if (allyBuff && how === "trainer" && (duration === -1 || duration >= CAST_BUFF_MIN_MS)) {
        add({ spell: id, via, kind: "cast", reach: allyRaid ? "raid" : "party", effects: auraEffects.map((e) => ({ i: e.i, radius: 0 })), duration, source: how });
        continue;
      }
      // A blessing: a member of spell group 1010 (Blessings, rule 2: one per paladin and member), by its first rank. A Greater Blessing
      // (TARGET_UNIT_TARGET_AREA_RAID_CLASS 61) reaches the target's class in the raid (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434); a
      // small one (TARGET_UNIT_TARGET_ALLY 21) one member, the override (S5a3 Task 15) [Fable, 2 Dec 2026].
      if ((how === "trainer" || how === "talent") && auraEffects.length && BLESSINGS.has(chainOfSpell.get(id)?.[0] ?? id)) {
        const single = auraEffects.every((e) => e.target === 21);
        if (!single && !auraEffects.every((e) => e.target === BLESSING_TARGET)) throw new Error(`${key}: blessing ${id} at targets ${auraEffects.map((e) => e.target).join(", ")}: not built`);
        add({ spell: id, via, kind: "blessing", reach: "raid", effects: auraEffects.map((e) => ({ i: e.i, radius: e.radius })), duration, source: how, ...(single ? { single: true as const } : {}) });
        continue;
      }
      // A debuff: an APPLY_AURA at the enemy with a harmful debuff aura, and nothing that deals damage; castable in the member's form.
      const harmful = auraEffects.filter((e) => e.target === 6 && DEBUFF_AURAS[e.aura] !== undefined && (e.points !== 0 || e.aura === 186) && Math.sign(e.points || 1) === DEBUFF_AURAS[e.aura]);
      const damages = t.effects.some((e) => DAMAGE_EFFECTS.has(e.effect) || DAMAGE_AURAS.has(e.aura));
      if (harmful.length && !damages && (how === "proc" || castableIn(t, form))) {
        const specific = spellSpecificOf({ id, family: t.family, familyFlags: t.familyFlags, dispel: t.dispel, effects: t.effects });
        if (specific === SPELL_SPECIFIC.CURSE || specific === SPELL_SPECIFIC.STING) {
          const kind = specific === SPELL_SPECIFIC.CURSE ? "curse" : "sting";
          const list = choices[key] ??= [];
          const c = list.find((x) => x.specific === kind) ?? (list.push({ specific: kind, spells: [], chosen: CHOICE_DEFAULTS[cls]?.[kind] ?? null }), list.at(-1)!);
          if (!c.spells.includes(id)) c.spells.push(id);
          continue;
        }
        add({ spell: id, via, kind: "debuff", reach: "enemy", effects: harmful.map((e) => ({ i: e.i, radius: 0 })), duration, source: how });
        continue;
      }
      // [I] A debuff on an area of enemies (Demoralizing Roar, Thunder Clap: an enemy area target, not TARGET_UNIT_TARGET_ENEMY 6): not built.
      const areaHarmful = auraEffects.some((e) => e.target !== 6 && e.target !== 1 && DEBUFF_AURAS[e.aura] !== undefined && e.points !== 0 && Math.sign(e.points) === DEBUFF_AURAS[e.aura]);
      if (areaHarmful && !damages && how === "trainer" && castableIn(t, form)) note(unbuilt, { spell: id, via, why: "a debuff on an area of enemies: not built" });
    }
  }
  // SpellSpecific per caster among the area auras (SI l.1447–1461): a paladin's aura, a hunter's aspect: one, the choice default (the
  // hunter's is his self aspect, no provision); the others are the choice's alternatives.
  for (const [kind, specific] of [["aura", SPELL_SPECIFIC.AURA], ["aspect", SPELL_SPECIFIC.ASPECT]] as const) {
    const list = out.filter((p) => p.kind === "area" && spellSpecificOf({ id: p.spell, ...candidate(p.spell)! }) === specific);
    if (!list.length) continue;
    const chosen = CHOICE_DEFAULTS[cls]?.[kind] ?? null;
    (choices[key] ??= []).push({ specific: kind, spells: list.map((p) => p.spell), chosen });
    for (const p of list) if (p.spell !== chosen) out.splice(out.indexOf(p), 1);
  }
  for (const h of HAND_PROVIDERS) if (s.talents.includes(h.via)) add({ ...h, effects: h.effects.map((e) => ({ ...e })) });
  providers[key] = out;
  deferred[key] = later;
  notBuilt[key] = unbuilt;
}
// The provider spells' records (a debuff with cast fields: the runner's applyAura applies it, S5a4), corrected as the others.
for (const list of Object.values(providers)) for (const p of list) {
  if (spells[p.spell] && (p.kind !== "debuff" || spells[p.spell]!.cast)) continue;
  const s = dbcRecord(p.spell, p.kind === "debuff");
  if (!s) throw new Error(`provider spell ${p.spell} is not in Spell.dbc (a spell_dbc provider is not built)`);
  for (const [ids, fix] of CORRECTIONS) if (ids.includes(p.spell)) fix(s);
  applyGeneralFixes(String(p.spell), s);
  for (const e of s.effects) if (e.trigger && !spells[e.trigger] && spellDbc.row(e.trigger) !== undefined && ((TRIGGER_AURA_EFFECTS.has(e.effect) && [42, 23, 231, 227].includes(e.aura)) || [64, 32, 142, 148].includes(e.effect)))
    throw new Error(`provider spell ${p.spell} triggers ${e.trigger}, which is not exported: not built`);
  spells[p.spell] = s;
  if (p.kind === "debuff") castIds.add(p.spell);
}
```

A Greater Blessing of Sanctuary's script (`spell_gen_damage_reduction_aura`, GEN l.2703–2740: OnApply casts 68066 on the holder) is read in
Step 1: if 25899's own effects do not give what the script adds, the blessing provision for 25899 names it (`script`), and S5a3 Task 15
gives the receiver 25899 and 68066 together (the provision's `also: [68066]`, added to `Provision` with its comment), and says so.

Add `providers, deferred, notBuilt, choices` to the written object. The provider spells' `firstRanks` (Task 1's map) must be computed after
this block: move Task 1's `firstRanks` loop below it. The block runs before spellBonus, spellProc and spellScripts (l.777–810), so the new
spells get their rows. The `forms` export (l.832–835) reads the same `SpellShapeshiftForm.dbc`: let it use `shapeshiftDbc`.

In `src/engine/spells/data.ts`: add `providers: Record<string, Provision[]>; deferred: Record<string, Note[]>; notBuilt: Record<string, Note[]>;
choices: Record<string, { specific: string; spells: number[]; chosen: number | null }[]>` to D (with `type Note = { spell: number; via: number;
why: string }`), `import type { Provision } from "../character/providers.ts"`, and:

```ts
/** The provider table by "class:role" (tools/character-data.ts, S5a1); a key without an entry is an error. */
export function providersOf(key: string): readonly Provision[] {
  const list = D.providers?.[key];
  if (!list) throw new Error(`no providers for ${key} in characters.json (run node tools/character-data.ts)`);
  return list;
}
export const deferredOf = (key: string): readonly { spell: number; via: number; why: string }[] => D.deferred?.[key] ?? [];
/** What a class and role would bring that S5a does not build (totems, a proc's raid buff, …): a run logs each as a `notBuilt` event. */
export const notBuiltOf = (key: string): readonly { spell: number; via: number; why: string }[] => D.notBuilt?.[key] ?? [];
export const choicesOf = (key: string): readonly { specific: string; spells: number[]; chosen: number | null }[] => D.choices?.[key] ?? [];
```

- [ ] **Step 7: Run the export, then the test**

`node tools/character-data.ts`, `node --test tests/engine-providers.test.ts`. Expected: PASS, with the printed lines naming the differences
against Fable's list and the not-built entries. Every name in "lacks", "adds" or "not built" goes into the task's report with its reason
(the effect that put it in or kept it out). If a spell of Fable's list (other than Prayer of Spirit) is missing, do not widen a rule to
catch it: stop and report it with the spell's effects (it is a question for Fable). Then `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical).

- [ ] **Step 8: Stage**

`git add src/engine/spells/shapeshift.ts src/engine/spells/castable.ts src/engine/character/providers.ts tools/character-data.ts src/engine/spells/data.ts tests/engine-providers.test.ts`

---

### Task 5: The runners' fixed share

A runner character gives its buffs and debuffs through its kit (spec "Later classes take theirs over"); what its kit does not cast yet stays
in a fixed share, named per spell. A runner's area auras (Abomination's Might, Tree of Life) are owned through `areaAura.ts` (S5a3), its
procs come from its sheet's talents through the runner's proc system: neither is fixed share. The fixed share is a runner's `cast` and
`debuff` provisions whose `via` is not in its kit (`KITS`).

**Files:**
- Modify: `src/engine/character/providers.ts`
- Test: `tests/engine-providers.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

Append to `tests/engine-providers.test.ts`:

```ts
import { FIXED_SHARE } from "../src/engine/character/providers.ts";
import { KITS } from "../src/engine/character/specs.ts";

test("the fixed share is each runner's cast buffs and debuffs its kit does not cast, named per spell", () => {
  for (const key of Object.keys(KITS)) {
    const derived = providersOf(key).filter((p) => (p.kind === "cast" || (p.kind === "debuff" && p.source !== "proc" && p.source !== "hand")) && !KITS[key]!.includes(p.via)).map((p) => p.spell).sort((a, b) => a - b);
    assert.deepEqual([...(FIXED_SHARE[key] ?? [])].sort((a, b) => a - b), derived, key);
  }
  assert.deepEqual([...FIXED_SHARE["deathknight:tank"]!], [57623]);            // Horn of Winter
  assert.deepEqual([...FIXED_SHARE["druid:healer"]!].sort((a, b) => a - b), [770, 48470]); // Faerie Fire, Gift of the Wild
  assert.deepEqual([...FIXED_SHARE["mage:ranged"]!], [43002]);                  // Arcane Brilliance
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-providers.test.ts`. Expected: FAIL (`FIXED_SHARE` is not exported).

- [ ] **Step 3: Write it**

Append to `src/engine/character/providers.ts`:

```ts
/**
 * [I] The runner characters' buffs and debuffs their kits do not cast yet (spec "Later classes take theirs over"), by KITS key: up from the
 * pull while the runner lives, as a model provider's are. Each goes when its spell joins the kit. The test derives the same list from the
 * provider table (cast and non-proc debuff provisions whose `via` the kit lacks).
 */
export const FIXED_SHARE: Readonly<Record<string, readonly number[]>> = {
  "deathknight:tank": [57623],      // Horn of Winter (Valdris)
  "druid:healer": [48470, 770],     // Gift of the Wild, Faerie Fire (Khaonan)
  "mage:ranged": [43002],           // Arcane Brilliance (Almaamanar)
};
```

If the derived list differs (the data wins), write the derived spells with their names, and report the change.

- [ ] **Step 4: Run the tests**

`node --test tests/engine-providers.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical). S5a1 ends here:
report the derivation's differences from Fable's list (Task 4), the known-spell findings (Task 3) and the fixed share.

- [ ] **Step 5: Stage**

`git add src/engine/character/providers.ts tests/engine-providers.test.ts`

---

## S5a2: the sheet path, fed with RAID_BUFFS (golden identical)

### Task 6: Rule 3 in the sums and products

GetTotalAuraModifier and GetTotalAuraMultiplier take, per same-effect group, only the largest amount by absolute value (the first on a tie),
added after the others, the groups in ascending order (std::map, U l.6014–6021, l.6042–6048). The sheet's `sum` and `product` and the
runner's `auraSum` and `auraProductF` are those functions, so all four take it. The four handlers' quirk (finding 2) is a separate
function the creature attack time and the sheet's haste use (S5a3 Task 10, S5a4 Task 19).

**Files:**
- Modify: `src/engine/spells/stacking.ts`
- Modify: `src/engine/character/sheet.ts:384-386` (`of`, `sum`, `product`), `:552` (`productF`)
- Modify: `src/engine/spells/mods.ts:185-205` (`auraSum`, `auraProductF`)
- Test: `tests/engine-sheet-groups.test.ts`

- [ ] **Step 1: Read the open readings**

1. Group 1124 (Intellect Buffs, rule 3) holds Arcane Brilliance 43002's first rank (through −1083) and Fel Intelligence 57567's (through
   −1073)? `node -e` over the export: `groupsOf(43002)`, `groupsOf(57567)` (add 57567 to the export's spellIds with the comment "S5a2 Task 6's
   test; S5b's provider" if it is missing). If they do not share 1124, pick another pair of one rule-3 group with MOD_STAT of one misc and
   say so.
2. Which current sheets (the ten specs with RAID_BUFFS, in ICC) hold two effects of one same-effect group at once: print them with a
   scratch script over `sheetOf`. Expected: none; any found is a candidate for a golden difference (the gate decides).
3. **The own-id quirk among the providers** [Fable, 2 Dec 2026: follow the code, U l.4345 confirmed]: with a scratch script over the
   export, list every pair of provider spells (all classes and roles, `providersOf`) that share a rule-3 group under one of the four
   handlers' aura types (MOD_STAT 29 by misc, HASTE_SPELLS 65, MELEE_SLOW 193, MOD_MELEE_HASTE 138) where a spell's **own** id is not a
   listed member (only its first rank is), so `handlerGroupValue` does not find it and both count. Write the list into the report. **If a
   pair occurs in the default raid** (both providers' classes and roles are in `DEFAULT_RAID`), stop the task and report it: it goes back
   to Fable before anything else.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-sheet-groups.test.ts`:

```ts
// S5a2 Task 6: rule 3 (SPELL_GROUP_STACK_RULE_EXCLUSIVE_SAME_EFFECT) in the sheet's sums and the runner's (U l.5998–6051).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { totalModifier, totalMultiplier, handlerGroupValue } from "../src/engine/spells/stacking.ts";
import { addPct } from "../src/engine/spells/mods.ts";

test("GetTotalAuraModifier: one rule-3 group counts its largest amount once; others add (U l.5998–6024)", () => {
  // Earth and Moon 60433 (+13, 1101) and Curse of the Elements' rank 1 1490 (1101): the larger counts.
  const effects = [{ spell: 60433, aura: 87, misc: 126, amount: 13 }, { spell: 1490, aura: 87, misc: 126, amount: 6 }, { spell: 58683, aura: 87, misc: 1, amount: 4 }];
  assert.equal(totalModifier(effects), 13 + 4);
});

test("GetTotalAuraMultiplier: the ungrouped ones in order, then each group's largest, groups ascending (U l.6026–6051)", () => {
  const effects = [{ spell: 60433, aura: 87, misc: 126, amount: 13 }, { spell: 1490, aura: 87, misc: 126, amount: 6 }, { spell: 58683, aura: 87, misc: 1, amount: 4 }];
  const f = Math.fround;
  assert.equal(totalMultiplier(effects, (m, a) => addPct(m, a), f(1)), addPct(addPct(f(1), 4), 13));
});

test("a negative group member: the largest by absolute value (SM l.812–816)", () => {
  assert.equal(totalModifier([{ spell: 55095, aura: 138, misc: 0, amount: -14 }, { spell: 68055, aura: 138, misc: 0, amount: -20 }]), -20);
});

test("the sheet: Arcane Brilliance and Fel Intelligence (1124) give the larger intellect, not both (HandleAuraModStat SAE l.4237)", () => {
  const base = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const ab = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [43002] });
  const both = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [43002, 57567] });
  assert.ok(ab.stats[3]! > base.stats[3]!);
  assert.equal(both.stats[3], ab.stats[3], "Arcane Brilliance's 60 beats Fel Intelligence's 48");
});

test("the four handlers find the other auras by their own id (U l.4345): a higher rank of a group member is not found", () => {
  // 1059 lists Frost Fever 55095 and Judgements of the Just 68055 by id: found. A rank above a listed first rank would not be.
  assert.equal(handlerGroupValue({ spell: 68055, aura: 138, misc: 0 }, [{ spell: 55095, aura: 138, misc: 0, amount: -14 }]), -14);
  assert.equal(handlerGroupValue({ spell: 60433, aura: 87, misc: 126 }, [{ spell: 60433, aura: 87, misc: 126, amount: 13 }]), 0, "itself is skipped");
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-sheet-groups.test.ts`. Expected: FAIL (`totalModifier` is not exported).

- [ ] **Step 4: Write the totals**

Append to `src/engine/spells/stacking.ts`:

```ts
/** One effect for the totals: its spell (the group lookup's), aura type, misc value and amount. */
export interface GroupedEffect { spell: number; aura: number; misc: number; amount: number }

/** GetTotalAuraModifier (U l.5998–6024): the ungrouped amounts, plus each same-effect group's largest by absolute value (the first on a tie). */
export function totalModifier(effects: readonly GroupedEffect[]): number {
  const best = new Map<number, number>();
  let sum = 0;
  for (const e of effects) {
    const g = sameEffectGroup(e.spell, e.aura, e.misc);
    if (g === null) { sum += e.amount; continue; }
    const cur = best.get(g);
    if (cur === undefined || Math.abs(cur) < Math.abs(e.amount)) best.set(g, e.amount);
  }
  for (const [, a] of [...best].sort((x, y) => x[0] - y[0])) sum += a;
  return sum;
}

/** GetTotalAuraMultiplier (U l.6026–6051) with the caller's AddPct (the runner's float addPct, the sheet's doubles), from `start`. */
export function totalMultiplier(effects: readonly GroupedEffect[], addPct: (m: number, pct: number) => number, start = 1): number {
  const best = new Map<number, number>();
  let m = start;
  for (const e of effects) {
    const g = sameEffectGroup(e.spell, e.aura, e.misc);
    if (g === null) { m = addPct(m, e.amount); continue; }
    const cur = best.get(g);
    if (cur === undefined || Math.abs(cur) < Math.abs(e.amount)) best.set(g, e.amount);
  }
  for (const [, a] of [...best].sort((x, y) => x[0] - y[0])) m = addPct(m, a);
  return m;
}

/**
 * GetHighestExclusiveSameEffectSpellGroupValue (U l.4333–4355) for one effect against the others held: in each of the effect's rule-3
 * groups (its first rank's), the largest amount by absolute value among the other effects of that aura type (and misc, for MOD_STAT,
 * SAE l.4237) whose **own** spell id is a member (U l.4345). HandleAuraModStat, HandleModCastingSpeed, HandleModCombatSpeedPct and
 * HandleModMeleeSpeedPct (SAE l.4237, 4784, 4812, 4847) add only what exceeds it.
 */
export function handlerGroupValue(effect: { spell: number; aura: number; misc: number }, others: readonly GroupedEffect[], checkMisc = false): number {
  let val = 0;
  for (const g of groupsOf(effect.spell)) {
    if (groupRule(g) !== STACK_RULE.EXCLUSIVE_SAME_EFFECT) continue;
    for (const o of others) {
      if (o.spell === effect.spell && o.aura === effect.aura && o.misc === effect.misc) continue;
      if (o.aura !== effect.aura || (checkMisc && o.misc !== effect.misc) || !isMemberById(o.spell, g)) continue;
      if (Math.abs(val) < Math.abs(o.amount)) val = o.amount;
    }
  }
  return val;
}
```

`handlerGroupValue` skips "itself" by spell, aura and misc: AzerothCore compares the AuraEffect pointer (`aurEff != (*auraItr)`); two
effects of one spell and aura type do not occur among the raid's spells (Step 1's script asserts it for the provider spells).

In `src/engine/character/sheet.ts`, import `totalModifier, totalMultiplier` from `../spells/stacking.ts` and replace l.385–386:

```ts
  // Unit::GetTotalAuraModifier and GetTotalAuraMultiplier (U l.5998–6051): rule 3's groups count their largest amount once (stacking.ts).
  const sum = (aura: number, when: (e: { misc: number; miscB: number }) => boolean = () => true) => totalModifier(of(aura).filter(when));
  const product = (aura: number, when: (e: { misc: number }) => boolean = () => true) => totalMultiplier(of(aura).filter(when), (m, a) => m * (1 + a / 100));
```

and `productF` (l.552), whose callers pass effect lists (`of(…)` filtered: they carry spell, aura and misc):

```ts
  const productF = (list: readonly { spell: number; aura: number; misc: number; amount: number }[]) => totalMultiplier(list, (m, a) => f(m + f(f(m * a) / 100)), f(1));
```

The haste list `hasteBoth` (l.559) holds numbers, not effects; it stays as it is in this task (its rule-3 handler form is S5a3 Task 10's).

In `src/engine/spells/mods.ts`, import `totalModifier, totalMultiplier` from `./stacking.ts` and replace l.185–186 and l.204–205:

```ts
export const auraSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  totalModifier(auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)));
export const auraProductF = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  totalMultiplier(auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)), (m, a) => addPct(m, a), 1);
```

and drop the head comment's "Not built: the spell-group stack rule (U l.6041), which no kit aura has" (l.196–198). If `stacking.ts`
importing `data.ts` while `mods.ts` imports `stacking.ts` makes an import cycle that `tsc` or the test runner rejects, move
`firstRankOf`'s callers' data access as it is (data.ts imports nothing from mods.ts: check with `grep -n "from \"./mods" src/engine/spells/data.ts`).

- [ ] **Step 5: Run the tests and the gate**

`node --test tests/engine-sheet-groups.test.ts tests/engine-sheet.test.ts tests/engine-sheet-parity.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, then `node tools/golden.ts`. Expected: `all 36 runs identical`. **If not, stop.** S5a2's identity (Task 9)
rests on this stop [Fable, 2 Dec 2026]: do not change the rule, a test or the golden hashes to make it pass, and do not go on to Task 7.
Report the runs that differ with Step 1's reading 2 (the sheet effects that now take the group path) and wait.

- [ ] **Step 6: Stage**

`git add src/engine/spells/stacking.ts src/engine/character/sheet.ts src/engine/spells/mods.ts tests/engine-sheet-groups.test.ts tools/character-data.ts`

---

### Task 7: A caster's amounts and an area aura's effects in range

A received buff's amounts are its caster's (CalcValue with the caster's spell mods, SI l.409–470; AuraEffect::CalculateAmount SAE l.452–582):
Improved Mark of the Wild on the druid who casts Gift of the Wild, Improved Devotion Aura on the paladin. Today the sheet applies the
receiver's own mods to RAID_BUFFS. An area aura's effects reach each receiver by their own radius (UnitAura::FillTargetMap per effect,
SA l.2926–2985): Trueshot Aura's attack power only within 45 yd. Both become inputs; absent, the sheet does as before.

**Files:**
- Modify: `src/engine/character/sheet.ts` (CharacterInput l.41–63; Sheet l.129–217; the effects loop l.369–377; the return l.620–633)
- Test: `tests/engine-sheet-groups.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

Append to `tests/engine-sheet-groups.test.ts`:

```ts
import { castAmounts } from "../src/engine/character/sheet.ts";

test("castAmounts: a buff's amounts with its caster's spell mods (CalcValue SI l.409–470): Improved Mark of the Wild on Gift of the Wild", () => {
  const druid = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  const mage = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const byDruid = castAmounts(druid, 48470), byMage = castAmounts(mage, 48470);
  assert.ok(byDruid[1]! > byMage[1]!, "the druid's talent raises the all-stats effect");
});

test("castAmounts of a debuff with a per-level part: Vindication's −47 − 8.8 a level above its spell level (CalcValue SI l.409–448)", () => {
  const paladin = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false, buffs: [] });
  const v = castAmounts(paladin, 26017);
  assert.ok(v[0]! < -47, "the level part lowers it further");
  // Improved Faerie Fire (Yegos's talent 33602) raises Faerie Fire's spell hit effect: the stronger application [Fable, 2 Dec 2026, decision 7].
  const balance = sheetOf({ cls: "druid", role: "ranged", race: 4, icc: false, buffs: [] }), resto = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  assert.ok(Math.abs(castAmounts(balance, 770)[1]!) > Math.abs(castAmounts(resto, 770)[1]!));
});

test("buffAmounts replace the receiver's own modded amount; buffMasks keep only the effects in range", () => {
  const plain = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [48470] });
  const given = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [48470], buffAmounts: { 48470: { 0: 1050, 1: 52, 2: 75 } } });
  assert.ok(given.stats[3]! > plain.stats[3]!);
  const near = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, buffs: [19506] });
  const far = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, buffs: [19506], buffMasks: { 19506: 0b01 } });
  assert.ok(far.attackPower < near.attackPower, "beyond 45 yd Trueshot Aura's melee attack power (effect 1) is not received");
});

test("the sheet keeps its spell modifiers (Sheet.spellMods), as castAmounts reads them", () => {
  const s = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  assert.ok(s.spellMods.some((m) => m.aura === 108 || m.aura === 107));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-sheet-groups.test.ts`. Expected: FAIL (`castAmounts` is not exported).

- [ ] **Step 3: Write it**

In `CharacterInput` (after `stacks`, l.53):

```ts
  /**
   * A received buff's amounts by effect, as its caster computed them (CalcValue with the caster's spell mods, SI l.409–470; S5a2): they
   * replace the receiver's own modded amount; the stacks still multiply. Absent: the receiver's mods, as RAID_BUFFS had them.
   */
  buffAmounts?: Readonly<Record<number, Readonly<Record<number, number>>>>;
  /** A received area aura's effects in range, as a bit mask by effect index (UnitAura::FillTargetMap per effect, SA l.2926–2985); absent: all. */
  buffMasks?: Readonly<Record<number, number>>;
```

In `Sheet` (after `auraEffects`, l.194): `/** The ADD_FLAT/PCT_MODIFIER views its active auras give (castAmounts reads a caster's). */ spellMods: readonly SpellModView[];`

In the effects loop (l.369–377), replace the push:

```ts
    for (const e of s.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !e.aura) continue;
      // A received area aura's effects out of range are not on the receiver (buffMasks).
      const mask = buffs.includes(id) ? input.buffMasks?.[id] : undefined;
      if (mask !== undefined && !(mask & (1 << e.i))) continue;
      const given = buffs.includes(id) ? input.buffAmounts?.[id]?.[e.i] : undefined;
      effects.push({ aura: e.aura, amount: (given ?? modded(s, e.i, points(e))) * stacks, misc: e.misc, miscB: e.miscB, spell: id, i: e.i });
    }
```

Return `spellMods: mods` (l.620–633). Then add, below `sheetOf`:

```ts
/**
 * A buff's or debuff's amounts by effect as `caster` casts it: CalcValue's base points (SI l.409–448: the per-level part with the caster's
 * level clamped to MaxLevel and BaseLevel, less SpellLevel, `int32(level × RealPointsPerLevel)`) with the caster's spell mods
 * (Unit::ApplyEffectModifiers U l.11396–11414), in doubles truncated, as the sheet's own passives (sheetOf `modded`, the same arithmetic).
 * A per-level part needs the record's cast fields (a debuff provision's, S5a1 Task 4); a die roll is not built: an error. The raid buff
 * system compares a debuff's providers by these amounts (the strongest application, second file Task 18).
 */
export function castAmounts(caster: Sheet, spell: number): Record<number, number> {
  const s = spellOf(spell);
  const raw = D.spells[spell] as unknown as { effects: { i: number; perLevel?: number; dieSides?: number }[]; cast?: { baseLevel: number; spellLevel: number; maxLevel: number } };
  const out: Record<number, number> = {};
  for (const e of s.effects) {
    if (!AURA_EFFECTS.has(e.effect) || !e.aura) continue;
    const r = raw.effects.find((x) => x.i === e.i)!;
    if ((r.dieSides ?? 0) > 1) throw new Error(`spell ${spell} effect ${e.i}: a roll in a received buff's or a debuff's amount is not built`);
    let points = e.points;
    if (r.perLevel) {
      if (!raw.cast) throw new Error(`spell ${spell} effect ${e.i}: a per-level part needs the spell's levels (its cast fields: tools/character-data.ts castIds)`);
      let level = caster.level;
      if (raw.cast.maxLevel && level > raw.cast.maxLevel) level = raw.cast.maxLevel; else if (level < raw.cast.baseLevel) level = raw.cast.baseLevel;
      points += Math.trunc((level - raw.cast.spellLevel) * r.perLevel);
    }
    const apply = (op: number, value: number) => spellMod(s, op, value, caster.spellMods, (x) => x);
    out[e.i] = Math.trunc(apply([3, 12, 23][e.i] ?? -1, apply(8, points)));
  }
  return out;
}
```

`modded` (l.361–366) is the same arithmetic over the sheet's own `mods`; leave it, and say so in `castAmounts`' comment ("the same as
sheetOf's `modded`").

- [ ] **Step 4: Run the tests and the gate**

`node --test tests/engine-sheet-groups.test.ts tests/engine-sheet.test.ts tests/engine-sheet-parity.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no input sets the new fields).

- [ ] **Step 5: Stage**

`git add src/engine/character/sheet.ts tests/engine-sheet-groups.test.ts`

---

### Task 8: The received set and the sheet made again

`Unit.received` holds what the unit receives from others (or from a fixed share): spell, provider, the caster's amounts, the effects in
range. `setReceived` makes the sheet again from the unit's own input with that set (memoised: one `sheetMemo` for `avoidance.ts` and this),
then moves the maximum health by the difference the two sheets give with the unit's fight parts held (as `stamina.ts setMaxHealth` does:
what else holds the maximum, a module's modelled health, stays), cuts the health to a lower maximum (Unit::SetMaxHealth U l.12069–12105),
and the mana likewise (Unit::SetMaxPower U l.12158–12185: the power cut to a lower maximum). A runner unit's received spell with a proc
entry, a periodic effect or a script is not built: an error naming it (the kit check at enableCaster, runner.ts l.405–422, saw only the
sheet it had then).

**Files:**
- Modify: `src/engine/character/sheet.ts` (a `sheetMemo` after `sheetOf`)
- Modify: `src/engine/spells/avoidance.ts:28-39` (`sheetWith` through `sheetMemo`)
- Modify: `src/engine/spells/stamina.ts` (export `maxHealthAfter`)
- Modify: `src/engine/types.ts` (Unit, after `sheet` l.152)
- Create: `src/engine/character/received.ts`
- Test: `tests/engine-received.test.ts`

- [ ] **Step 1: Read the open readings**

1. U l.12069–12105 (SetMaxHealth: the health cut when above) and U l.12158–12185 (SetMaxPower: `if (val < cur_power) SetPower(power, val)`):
   confirm the lines.
2. Which runner caches read the sheet once (runner.ts enableCaster l.98–111: `maxPower`, `power`, `passiveTicks`, `areaAuras`; the kit
   check). List any other reader that keeps a sheet number across steps (grep `sheet\.` in src/engine/spells for assignments into state).

- [ ] **Step 2: Write the failing test**

Create `tests/engine-received.test.ts`:

```ts
// S5a2 Task 8: the received buffs as an input; the sheet made again; SetMaxHealth and SetMaxPower (U l.12069–12105, l.12158–12185).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { sheetOf, sheetMemo } from "../src/engine/character/sheet.ts";
import { receivedInput, setReceived } from "../src/engine/character/received.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";

const player = (cls: string, role: "tank" | "healer" | "ranged" | "melee", race: number) => {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  const sheet = sheetOf(receivedInput({ cls, role, race, icc: false }, []));
  const unit = addUnit(world, { kind: "player", name: "P", role, cls, level: 80, pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  unit.hp = unit.maxHp;
  unit.received = [];
  return { world, unit };
};

test("sheetMemo: the same input gives the same sheet object", () => {
  const input = { cls: "mage", role: "ranged" as const, race: 7, icc: false, buffs: [43002] };
  assert.equal(sheetMemo(input), sheetMemo({ ...input }));
});

test("a buff received mid-fight raises the maximum; the health stays (SetMaxHealth cuts only when above)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  const before = unit.maxHp;
  unit.hp = before - 100;
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  assert.ok(unit.maxHp > before);
  assert.equal(unit.hp, before - 100);
  assert.deepEqual(unit.sheet!.input.buffs, [48162]);
});

test("a buff lost: the maximum falls and the health is cut to it", () => {
  const { world, unit } = player("mage", "ranged", 7);
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  unit.hp = unit.maxHp;
  setReceived(world, unit, [], 1000);
  assert.equal(unit.hp, unit.maxHp);
  assert.equal(unit.maxHp, unit.sheet!.maxHealth);
});

test("a runner's maximum mana follows; its mana is cut to a lower maximum (SetMaxPower)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  enableCaster(unit, 0);
  const before = unit.maxPower!;
  setReceived(world, unit, [{ spell: 43002, from: null }], 0);
  assert.ok(unit.maxPower! > before);
  assert.equal(unit.power, before, "the mana stays");
  unit.power = unit.maxPower;
  setReceived(world, unit, [], 1000);
  assert.equal(unit.power, unit.maxPower);
});

test("the same set again changes nothing (no sheet swap)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  const sheet = unit.sheet;
  setReceived(world, unit, [{ spell: 48162, from: null }], 500);
  assert.equal(unit.sheet, sheet);
});

test("a received spell with a proc entry on a runner unit is not built: an error naming it", () => {
  const { world, unit } = player("mage", "ranged", 7);
  enableCaster(unit, 0);
  // Abomination's Might has no proc; Icy Talons 50887 (a talent with PROC_TRIGGER_SPELL_WITH_VALUE) stands for a buff with one.
  assert.throws(() => setReceived(world, unit, [{ spell: 50887, from: null }], 0), /proc/);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-received.test.ts`. Expected: FAIL (`received.ts` does not exist).

- [ ] **Step 4: Write it**

In `src/engine/character/sheet.ts`, after `sheetOf`:

```ts
/** The sheets made so far by input (a pure function of it: sheetOf); the received path and the held avoidance share it. */
const MEMO = new Map<string, Sheet>();
export function sheetMemo(input: CharacterInput): Sheet {
  const key = JSON.stringify(input);
  let sheet = MEMO.get(key);
  if (!sheet) { sheet = sheetOf(input); MEMO.set(key, sheet); }
  return sheet;
}
```

In `src/engine/spells/avoidance.ts`, `sheetWith` (l.30–39) keeps its key and builds through `sheetMemo` (drop `FOLDED`):

```ts
function sheetWith(input: CharacterInput, extra: readonly Aura[]): Sheet {
  if (!extra.length) return sheetMemo(input);
  const stacks = Object.fromEntries(extra.filter((a) => (a.stacks ?? 1) > 1).map((a) => [a.spell, a.stacks!]));
  return sheetMemo({ ...input, buffs: [...(input.buffs ?? []), ...extra.map((a) => a.spell)], stacks: { ...input.stacks, ...stacks } });
}
```

In `src/engine/spells/stamina.ts`, export the difference `setMaxHealth` uses (l.73–77) for a sheet swap:

```ts
/**
 * The unit's maximum after its sheet changes from `before` to `after` (a received buff came or went, character/received.ts): the difference
 * the two sheets give with the unit's held stamina and other fight parts (heldStamina, heldHealth), so a module's modelled health stays.
 */
export function maxHealthAfter(unit: Unit, before: Sheet, after: Sheet): number {
  const stamina = heldStamina(unit), other = heldHealth(unit);
  return Math.max(1, unit.maxHp + maxHealthWith(after, stamina, other) - maxHealthWith(before, stamina, other));
}
```

In `src/engine/types.ts`, after `sheet?: Sheet;` (l.152):

```ts
  /**
   * The buffs it receives from others (stage S5): spell, provider (a unit id; null for the old fixed set), the caster's amounts, the area
   * effects in range. Its sheet is made from them (character/received.ts setReceived); recording.ts does not write it.
   */
  received?: Received[];
```

with `import type { Received } from "./character/received.ts";` at the top.

Create `src/engine/character/received.ts`:

```ts
// The buffs a unit receives from others (stage S5a2, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "One sheet path for
// everyone"): an input of its sheet that may change mid-fight. The sheet is made again (sheetMemo), the maximum health moved as
// UpdateMaxHealth and SetMaxHealth do (U l.12069–12105: the health cut to a lower maximum), the mana as SetMaxPower does (U l.12158–12185).
// The same path serves runner and model units; there is no handler per aura type.

import type { Unit, World } from "../types.ts";
import { sheetMemo, type CharacterInput, type Sheet } from "./sheet.ts";
import { maxHealthAfter } from "../spells/stamina.ts";
import { casterState } from "../spells/state.ts";
import { AURA_EFFECTS, procOf, recordOf, scriptNamesOf } from "../spells/data.ts";
import { PERIODIC_AURAS } from "../spells/cast.ts";

/** One received buff: its spell, its provider (null: a fixed set), its caster's amounts, the area effects in range (a bit mask). */
export interface Received { spell: number; from: number | null; amounts?: Readonly<Record<number, number>>; mask?: number }

/** The unit's own input with this received set: the buffs in the set's order, the caster's amounts and masks where given. */
export function receivedInput(base: CharacterInput, list: readonly Received[]): CharacterInput {
  const { buffs: _b, buffAmounts: _a, buffMasks: _m, ...own } = base;
  const amounts = Object.fromEntries(list.filter((r) => r.amounts).map((r) => [r.spell, r.amounts!]));
  const masks = Object.fromEntries(list.filter((r) => r.mask !== undefined).map((r) => [r.spell, r.mask!]));
  return { ...own, buffs: list.map((r) => r.spell), ...(Object.keys(amounts).length ? { buffAmounts: amounts } : {}), ...(Object.keys(masks).length ? { buffMasks: masks } : {}) };
}

const same = (a: readonly Received[], b: readonly Received[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * What a received spell would need that the runner does not build on a received buff: a proc entry or a proc trigger aura, a periodic
 * effect (the passives' ticks are set at enableCaster, runner.ts passiveTimers), a script. An error naming the spell.
 */
function checkReceivable(unit: Unit, spell: number): void {
  const record = recordOf(spell);
  if (!record) throw new Error(`${unit.name}: received buff ${spell} has no record (tools/character-data.ts)`);
  if (!casterState(unit)) return;
  if (procOf(spell) || record.procFlags) throw new Error(`${unit.name}: received buff ${spell} has a proc entry: a proc on a received buff is not built`);
  if (record.effects.some((e) => AURA_EFFECTS.has(e.effect) && PERIODIC_AURAS.has(e.aura))) throw new Error(`${unit.name}: received buff ${spell} has a periodic effect: not built`);
  if (scriptNamesOf(spell).length) throw new Error(`${unit.name}: received buff ${spell} has a script (${scriptNamesOf(spell).join(", ")}): not built`);
}

/**
 * The unit receives `list` from `at` on: its sheet made again from its own input with the set; the maximum health moved (maxHealthAfter),
 * the health cut to a lower one; a runner's maximum mana set to the sheet's, its mana cut to a lower one. The same set again does nothing.
 */
export function setReceived(_world: World, unit: Unit, list: readonly Received[], _at: number): void {
  if (!unit.sheet) throw new Error(`${unit.name}: received buffs need a sheet`);
  if (unit.received && same(unit.received, list)) return;
  for (const r of list) if (!unit.received?.some((x) => x.spell === r.spell)) checkReceivable(unit, r.spell);
  const before: Sheet = unit.sheet;
  const after = sheetMemo(receivedInput(before.input, list));
  unit.received = list.map((r) => ({ ...r }));
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  unit.sheet = after;
  const state = casterState(unit);
  if (state && unit.cls !== "deathknight") {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
}
```

`PERIODIC_AURAS` is `cast.ts` l.1408 and `procOf` is `data.ts` l.373 (both exported, 2 Dec 2026). If importing `cast.ts` from
`character/` makes an import cycle the test runner rejects, move `PERIODIC_AURAS` to `data.ts` beside `AURA_EFFECTS` (l.135) and import it
in both places; say so. `unit.received` stays out of `recording.ts frameOf`
(l.114–126). A Death Knight's runic power maximum (`maxRunicPower`) changes with no buff the providers give: an error if it differs between
`before` and `after`:

```ts
  if (state && unit.cls === "deathknight" && after.maxRunicPower !== before.maxRunicPower) throw new Error(`${unit.name}: a received buff that moves the maximum runic power is not built`);
```

- [ ] **Step 5: Run the tests and the gate**

`node --test tests/engine-received.test.ts tests/engine-dk-sheet.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`
(identical: nothing calls `setReceived` in a run yet; avoidance's memo is the same function).

- [ ] **Step 6: Stage**

`git add src/engine/character/sheet.ts src/engine/spells/avoidance.ts src/engine/spells/stamina.ts src/engine/types.ts src/engine/character/received.ts tests/engine-received.test.ts`

---

### Task 9: The scenario's sheets through the received path, fed with RAID_BUFFS

Each player's sheet is now `sheetMemo(receivedInput(own, received))`, with `received` the old fixed set (`RAID_BUFFS`, provider null). The
sheet's input then names the buffs explicitly; sheetOf's default (l.339) gives the same list, so every number is the same.

**Files:**
- Modify: `src/engine/scenario.ts:100-105`
- Test: `tests/engine-received.test.ts` (extend)

- [ ] **Step 1: Write the failing test**

Append to `tests/engine-received.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import type { Playbook } from "../src/engine/playbook.ts";

test("S5a2: every player receives the old fixed set through the received path, provider null; the same sheet as before", () => {
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const { world } = buildScenario({ playbook, start: "pull", difficulty: "10n", seed: 1 });
  for (const u of world.units.filter((x) => x.kind === "player")) {
    assert.deepEqual(u.received!.map((r) => r.spell), [...RAID_BUFFS], u.name);
    assert.ok(u.received!.every((r) => r.from === null));
    const old = sheetOf({ cls: u.cls!, role: u.role!, race: u.sheet!.race, icc: true });
    assert.equal(u.sheet!.maxHealth, old.maxHealth, u.name);
    assert.deepEqual(u.sheet!.auraEffects, old.auraEffects, u.name);
  }
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-received.test.ts`. Expected: FAIL (`received` is undefined).

- [ ] **Step 3: Write it**

In `src/engine/scenario.ts`, import `sheetMemo` (in place of `sheetOf`), `receivedInput, type Received` from `./character/received.ts` and
`RAID_BUFFS` from `./character/specs.ts`; replace l.100–105:

```ts
  // S5a2: the received buffs are an input of the sheet (character/received.ts); until S5a3 every player receives the old fixed set
  // (specs.ts RAID_BUFFS, provider null), which gives the sheet it had.
  const fixed: Received[] = RAID_BUFFS.map((spell) => ({ spell, from: null }));
  const players: Unit[] = raidOf(book, { tank: module.lab !== true }).map((r, index) => {
    const sheet = sheetMemo(receivedInput({ cls: r.cls, role: r.role, race: lookFor(r.name, r.cls).race, icc: module.room.map === 631 }, fixed));
    const unit = addUnit(world, { kind: "player", name: r.name, role: r.role, cls: r.cls, level: sheet.level, pos: gate, maxHp: sheet.maxHealth, sheet });
    unit.group = Math.floor(index / 5) + 1;
    unit.received = fixed.map((x) => ({ ...x }));
    return unit;
  });
```

`areaAura.ts`'s `RECEIVED` (l.42) still reads `RAID_BUFFS`; S5a3 replaces it.

- [ ] **Step 4: Run the tests and the gate**

`node --test tests/engine-received.test.ts`, `npm test`, `npx tsc --noEmit -p .`, then `node tools/golden.ts`.
Expected: `all 36 runs identical`. This is S5a2's proof: the received path gives the same runs. Anything else stops the task: find it.

- [ ] **Step 5: Stage, and report S5a2**

`git add src/engine/scenario.ts tests/engine-received.test.ts`

The report: golden identical after Tasks 6–9; rule 3's effects in the current sheets (Task 6, Step 1 reading 2); the runner caches found
(Task 8, Step 1 reading 2). S5a3 continues in `docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md`.

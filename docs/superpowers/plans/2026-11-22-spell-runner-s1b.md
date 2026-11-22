# Spell Runner S1b (procs and the Fire Mage's scripts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The spell runner of S1a gains what the Fire Mage's real play needs from AzerothCore: a cast context through the spell modifiers, one way to remove an aura (exact millisecond, source, remove mode), the proc system, and the Fire Mage's scripts (Ignite with its 400 ms munching, Hot Streak with the T10 2P bonus, Living Bomb's explosion, Improved Scorch, Master of Elements, Burnout, Empowered Fire, Clearcasting) and Evocation. No bot casts yet.

**Architecture:** The proc data are AzerothCore's: the `spell_proc` rows, the defaults `SpellMgr::LoadSpellProcs` takes from Spell.dbc and generates for spells without a row, `spell_script_names`, the rank chains, and the `SpellInfoCorrections.cpp` fixes, all exported by `tools/character-data.ts`. The runner is split:
- `state.ts`: the caster's plain-data state;
- `auras.ts`: applying auras, charges, the applied-mod bookkeeping;
- `cast.ts`: launch, arrival, triggered casts, ticks;
- `procs.ts`: the proc system;
- `hooks.ts`: the script tables;
- `scripts/mage.ts`: the AzerothCore scripts, by `spell_script_names` name;
- `runner.ts`: the time-ordered loop.

`combat.ts` keeps the one function that takes an aura off a unit.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random stream (`src/engine/rng.ts unitRng`), the reference database `acore_world` through the docker container `wotlk-browser-ac-database`.

**Spec:** `docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md` (build step 4). S1 is split into five plans:
- **S1a (done, cc277b7):** data and runner core.
- **S1b (this one):** the prerequisites S1a's review asked for, the proc engine, the Fire Mage's scripts, Evocation.
- **S1b2:** the reference capture against Paritymag (`docs/superpowers/plans/2026-11-22-spell-runner-s1b2.md`; build step 5).
- **S1c:** rotations, `decide()`, the trace and the Fire Mage bot.
- **S1d:** the target dummy, the meter by spell and the Rotation tab.

**Rules for every task:**
- Behaviour comes from AzerothCore's source in `.pb-build/src/server/`. Cite file and line in comments. Abbreviations, relative to `.pb-build/src/server/game/` unless the path says otherwise:
  - U = `Entities/Unit/Unit.cpp`, O = `Entities/Object/Object.cpp`, P = `Entities/Player/Player.cpp`;
  - S = `Spells/Spell.cpp`, SI = `Spells/SpellInfo.cpp`, SM = `Spells/SpellMgr.cpp`, SMH = `Spells/SpellMgr.h`, SIC = `Spells/SpellInfoCorrections.cpp`;
  - SA = `Spells/Auras/SpellAuras.cpp`, SAE = `Spells/Auras/SpellAuraEffects.cpp`, SAD = `Spells/Auras/SpellAuraDefines.h`;
  - MAGE = `../scripts/Spells/spell_mage.cpp`, SD = `../shared/SharedDefines.h`.
- **AzerothCore's code wins.** Where this plan and the code differ, follow the code, change the test's expectation to the code's rule, and say so in the task's report with the line. A "read X and follow the code" step is part of the task, not a placeholder: do it before writing the step's code.
- Some test expectations name a talent's number (Ignite 40 %, Master of Elements 30 %, Burnout 5 %). If the exported data contradict one, the expectation follows the data and the report names it; the rule never changes.
- Do not commit; the owner commits (AGENTS.md). Where a step says "Stage", run `git add` on the files named, nothing else.
- Run one test file with `node --test <file>`, the whole suite with `npm test`, types with `npx tsc --noEmit -p .`.
- The reference runs: `node tools/golden.ts` must print `all 36 runs identical` after every task. S1b enables no caster in the scenario. If the hashes change, stop and report; never renew them in S1b.
- Never print `.env` or the database password; the tool's `query()` already reads the password inside the container.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/specs.ts` (modify) | `SCRIPT_SPELLS`; Evocation in `KITS` (Task 9) |
| `tools/character-data.ts` (modify) | cast fields for every spell a kit or an aura triggers; proc fields; `spell_proc`; `spell_script_names`; rank chains; `SpellInfoCorrections` |
| `src/engine/spells/data.ts` (modify) | the new fields, `procOf` (with `LoadSpellProcs`' defaults and generation), `scriptNameOf`, `rankOf`/`chainOf`, `defineSpellForTest` |
| `src/engine/spells/mods.ts` (modify) | `CastContext`; aura keys and charges in the spell modifiers |
| `src/engine/spells/rolls.ts`, `damage.ts` (modify) | the context through every spell modifier; held haste and spell power; SPELL_ATTR6 |
| `src/engine/spells/state.ts` (create) | `CasterState`, `Missile`, `Queued`, `casterState` |
| `src/engine/spells/hooks.ts` (create) | `RemoveMode`, the script interfaces, `auraScripts`, `spellScripts` |
| `src/engine/spells/auras.ts` (create) | `applyAura` (moved from runner.ts), charges, `dropCharge`, `removeSpellMods`, `maxTicks` |
| `src/engine/spells/cast.ts` (create) | launch, land, `hitTarget`, `castTriggered`, `queueCast`, `tick`, targets (moved from runner.ts) |
| `src/engine/spells/procs.ts` (create) | the proc system |
| `src/engine/spells/scripts/mage.ts` (create) | the mage's AuraScripts and SpellScripts |
| `src/engine/spells/runner.ts` (modify) | the loop: ticks, expiry, cast ends, missiles, the delayed queue, decisions; channels |
| `src/engine/combat.ts` (modify) | `removeAuraEntry` (the one way), `removeAura`, `expireAuras`, death |
| `src/engine/types.ts` (modify) | `Aura`: `charges`, `since`, `base`, `procCooldown`, periodic counters |
| `src/engine/stream.ts` (modify) | the `power` event |
| `tests/spell-helpers.ts` (create) | the lab setup shared by the S1b tests |
| `tests/engine-spell-*.test.ts` (create, one per task) | the rules |

Order of work within one millisecond in the runner (our own deterministic choice, documented in `runner.ts`): DoT ticks, aura expiry, cast ends, missiles, the delayed queue, decisions; within a kind by unit id, then the unit's own order.

---

### Task 1: The proc data, the triggered spells and AzerothCore's corrections

AzerothCore's proc data for a spell (SM `LoadSpellProcs` l.2047–2333):
- **An explicit `spell_proc` row** (a negative id stands for every rank). Its ProcFlags, Charges and Chance are taken from Spell.dbc when 0 (l.2110–2117): procFlags field 34, procChance 35, procCharges 36.
- **A generated entry** for a spell without a row that has a trigger aura and DBC proc flags (l.2208–2329).

The Fire Mage's rows (read 22 Nov 2026 from `acore_world`):

| Row | Fields |
| --- | --- |
| −11119 Ignite | school 4, typeMask 1, phase 2, hitMask 2 |
| −44445 Hot Streak | family 3, masks 19 / 69632, typeMask 1, phase 2 |
| −29074 Master of Elements | school 20, phase 2, hitMask 2, cooldown 8 ms |
| −44449 Burnout | masks 551686775 / 102472, phase 2, hitMask 2, cooldown 8 ms |
| −31656 Empowered Fire | school 4, mask 134217728 (Ignite's DoT), phase 2 |
| −11213 Arcane Concentration | family 3, typeMask 1, phase 2 |
| −11095 Improved Scorch | mask 16 (Scorch), phase 2 |
| 12536 Clearcasting | masks 549591799 / 168000, phase 1 (cast), attributes 12 (REQ_MANA_COST, REQ_SPELLMOD) |
| 48108 Hot Streak's buff | procFlags 65536, typeMask 1, phase 1, attributes 8, charges 1 |
| 71602 Dislodged Foreign Object | procFlags 65536, typeMask 1, phase 1, cooldown 45 s |
| 71606 Phylactery of the Nameless Lich | typeMask 1, phase 2, cooldown 100 s |
| 70748 T10 4P | Mirror Image only |
| −30482 Molten Armor | typeMask 1, hitMask 1027, attributes 2 |

`SpellInfoCorrections.cpp` changes some of these spells at load:
- SIC l.261–277: 48108 gets ProcCharges 1.
- SIC l.1078–1084: Living Bomb's explosions (44461, 55361, 55362) get SUPPRESS_TARGET_PROCS, DAMAGE_DOESNT_BREAK_AURAS and NO_REFLECTION.
- SIC l.1087–1090: Evocation gets SPELL_INTERRUPT_FLAG_INTERRUPT.
- SIC l.1112–1115: Burnout's trigger 44450 becomes SPELL_EFFECT_POWER_BURN.

**Files:**
- Modify: `src/engine/character/specs.ts` (after `KITS`)
- Modify: `tools/character-data.ts`
- Modify: `src/engine/spells/data.ts`
- Test: `tests/engine-spell-procs-data.test.ts`

- [ ] **Step 1: Name the spells the scripts cast**

Append to `src/engine/character/specs.ts`:

```ts
/**
 * Spells a kit's AzerothCore scripts cast by id (spell_mage.cpp, enum MageSpells l.31–80):
 * - Ignite's DoT 12654 (l.753);
 * - Burnout's drain 44450 (l.230);
 * - Master of Elements' mana 29077 (l.865);
 * - Empowered Fire's mana 67545 (l.1114);
 * - the T10 2P haste 70753 (l.1164);
 * - Hot Streak's buff 48108 (l.1292).
 * tools/character-data.ts gives them cast fields, as it does every spell the kits' spells and the sheets'
 * auras trigger (PROC_TRIGGER_SPELL, PERIODIC_TRIGGER_SPELL, SPELL_EFFECT_TRIGGER_SPELL).
 */
export const SCRIPT_SPELLS: Readonly<Record<string, readonly number[]>> = {
  "mage:ranged": [12654, 44450, 29077, 67545, 70753, 48108],
};
```

- [ ] **Step 2: Write the failing data test**

Create `tests/engine-spell-procs-data.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { chainOf, generatedProcEntry, procOf, rankOf, recordOf, scriptNameOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";

test("Hot Streak 44448: the −44445 row with the DBC's proc flags and chance (SM l.2110–2117), and its script", () => {
  const p = procOf(44448)!;
  assert.deepEqual([p.family, p.familyMask, p.procFlags, p.spellTypeMask, p.spellPhaseMask, p.hitMask, p.chance], [3, [19, 69632, 0], 0x10000, 1, 2, 0, 100]);
  assert.equal(scriptNameOf(44448), "spell_mage_hot_streak");
});

test("Ignite 12848: fire, crits only, on damage spells and periodic ticks; rank 5", () => {
  const p = procOf(12848)!;
  assert.deepEqual([p.schoolMask, p.procFlags, p.hitMask, p.spellPhaseMask], [4, 0x50000, 2, 2]);
  assert.equal(recordOf(12848)!.talentRank, 5);
  assert.equal(scriptNameOf(12848), "spell_mage_ignite");
});

test("the spells triggered by auras and named by scripts have cast fields (Clearcasting, Improved Scorch's debuff, Hot Streak's buff)", () => {
  for (const id of [12536, 22959, 48108, 12654, 29077, 44450, 67545, 70753, 71601, 71600, 71605]) assert.ok(recordOf(id)?.cast, `cast record of ${id}`);
  assert.deepEqual([procOf(12536)!.spellPhaseMask, procOf(12536)!.attributes, procOf(12536)!.charges], [1, 12, 1]);
  assert.equal(procOf(48108)!.charges, 1);
  assert.equal(procOf(22959), undefined, "MOD_ATTACKER_SPELL_CRIT_CHANCE is not a trigger aura and 22959 has no proc flags");
});

test("SpellInfoCorrections: Burnout's trigger burns power, the explosion suppresses target procs (SIC l.1078–1084, l.1112–1115)", () => {
  assert.equal(spellInfo(44450).effects[0]!.effect, 62);
  assert.ok((spellInfo(55362).cast.attributesEx[2]! & 0x00020000) !== 0);
  // Evocation's correction (SIC l.1087–1090) comes with Evocation in Task 9, which adds its assertion here.
});

test("Living Bomb's explosion: at the target's position, enemies within 10 yd; its rank and Living Bomb's chain", () => {
  const e = spellInfo(55362).effects[0]!;
  assert.deepEqual([e.target, e.targetB, e.radius], [53, 16, 10]);
  assert.equal(rankOf(55362), 3);
  assert.deepEqual(chainOf(44457), [44457, 55359, 55360]);
});

test("a spell without a row but with proc flags and a trigger aura gets SM l.2208–2329's entry", () => {
  const record = { name: "x", rank: "", attributes: 0, attributesEx: [0, 0, 0, 0, 0, 0, 0], family: 3, familyFlags: [0, 0, 0], school: 4, icon: 0, itemClass: -1,
    procFlags: 0x10000, procChance: 20, procCharges: 0,
    effects: [{ i: 0, effect: 6, aura: 42, points: 0, dieSides: 0, perLevel: 0, bonusMultiplier: 1, target: 1, targetB: 0, radius: 0, misc: 0, miscB: 0, trigger: 1, amplitude: 0, classMask: [1, 0, 0] }] } as unknown as SpellRecord;
  assert.deepEqual(generatedProcEntry(record), { schoolMask: 0, family: 3, familyMask: [1, 0, 0], procFlags: 0x10000, spellTypeMask: 7, spellPhaseMask: 2, hitMask: 0,
    attributes: 0, disableEffects: 0, ppm: 0, chance: 20, cooldown: 0, charges: 0 });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-procs-data.test.ts`
Expected: FAIL. `procOf`, `generatedProcEntry`, `scriptNameOf`, `rankOf` and `chainOf` are not exported.

- [ ] **Step 4: Read the load order before exporting**

Read four things and note what you find in the task's report:
- **`SpellMgr::LoadSpellProcs`, SM l.2047–2333.** The plan's `procOf` follows it.
- **The rank chains.** Run `grep -n "void SpellMgr::LoadSpellRanks\|void SpellMgr::LoadSpellTalentRanks" .pb-build/src/server/game/Spells/SpellMgr.cpp` and read both. Confirm that talent ranks come from Talent.dbc and other chains from `spell_ranks`.
- **`SpellInfoCorrections.cpp`.** For every id the tool will export, run `grep -n "\b<id>\b" .pb-build/src/server/game/Spells/SpellInfoCorrections.cpp`. Also grep the mage family loops (`SPELLFAMILY_MAGE`). Add every correction found to `CORRECTIONS` below, with its line.
- **`SpellMgr::LoadSpellInfoCustomAttributes`.** Run `grep -n "LoadSpellInfoCustomAttributes" -A 400 .pb-build/src/server/game/Spells/SpellMgr.cpp | grep -n "12654\|5536[0-2]\|4446[01]\|42833\|42891\|42859\|42873\|12051\|22959\|SPELLFAMILY_MAGE"`. A custom attribute on a kit spell that changes a rule the runner reads (binary, ignore armor, …) is added to `CORRECTIONS` as a field the runner reads, or reported if the runner has no such field.

Then check the field indexes against `.pb-build/src/server/shared/DataStores/DBCfmt.h` (`SpellEntryfmt`, one character per field): 31 InterruptFlags, 32 AuraInterruptFlags, 33 ChannelInterruptFlags, 34 procFlags, 35 procChance, 36 procCharges, 89–91 EffectImplicitTargetB, 92–94 EffectRadiusIndex, 212 MaxAffectedTargets. A different index wins over this plan.

- [ ] **Step 5: Export the closure of triggered spells, the proc fields, the rows, the scripts, the ranks**

In `tools/character-data.ts`:

1. Import `SCRIPT_SPELLS` from `../src/engine/character/specs.ts`.
2. In `talentPages`, keep the ranks. Then, after the `for (const [key, def] of Object.entries(SPECS))` loop that fills `specs`, add the talent rank table of every class:

```ts
// A talent spell's rank (SpellMgr::LoadSpellTalentRanks: Talent.dbc's rank columns), and each talent's chain by
// its first rank, for spell_proc's and spell_script_names' negative ids (SM l.2066–2085).
const talentRank = new Map<number, number>(), chains = new Map<number, number[]>();
for (const classId of Object.values(CLASS_IDS)) for (const page of talentPages(classId)) for (const t of page) {
  t.ranks.forEach((spell, i) => talentRank.set(spell, i + 1));
  if (t.ranks.length) chains.set(t.ranks[0]!, t.ranks);
}
// spell_ranks (SpellMgr::LoadSpellRanks): the other chains (Living Bomb 44457 → 55359 → 55360, …).
for (const [first, spell, rank] of query("SELECT first_spell_id, spell_id, `rank` FROM spell_ranks ORDER BY first_spell_id, `rank`")) {
  const chain = chains.get(Number(first)) ?? [];
  chain[Number(rank) - 1] = Number(spell);
  chains.set(Number(first), chain);
}
const chainOfSpell = new Map<number, number[]>();
for (const chain of chains.values()) for (const spell of chain) chainOfSpell.set(spell, chain);
```

3. Replace the block that adds the kits' spells (`const kitIds = …; for (const id of kitIds) spellIds.add(id);`) with:

```ts
// The kits' spells, the spells their scripts cast (S1b) and, below, every spell an exported spell triggers:
// all of them get cast fields.
const kitIds = new Set(Object.values(KITS).flat());
const castIds = new Set<number>([...kitIds, ...Object.values(SCRIPT_SPELLS).flat()]);
for (const id of castIds) spellIds.add(id);
```

4. Directly after `const spellDbc = dbc("Spell.dbc");`, add the closure, before `names` is computed:

```ts
// The closure of triggered spells (AuraEffect::HandleProcTriggerSpellAuraProc SAE l.6935–6950,
// HandlePeriodicTriggerSpellAuraTick SAE l.6032, Spell::EffectTriggerSpell): an aura effect 42 or 23, or the
// effect 64, names a spell the runner casts. A trigger id Spell.dbc does not have is nothing in AzerothCore
// too (SAE l.6946–6949), so it is left out.
{
  const queue = [...spellIds];
  while (queue.length) {
    const row = spellDbc.row(queue.shift()!);
    if (row === undefined) continue;
    for (let e = 0; e < 3; e++) {
      const effect = spellDbc.u32(row, 71 + e), aura = spellDbc.u32(row, 95 + e), trigger = spellDbc.u32(row, 116 + e);
      const triggers = trigger && ((effect === 6 && (aura === 42 || aura === 23)) || effect === 64);
      if (!triggers || spellDbc.row(trigger) === undefined || spellIds.has(trigger)) continue;
      spellIds.add(trigger);
      castIds.add(trigger);
      queue.push(trigger);
    }
  }
}
// Living Bomb's DUMMY effect names its explosion by amount, not by trigger (MAGE l.784): the kit lists it.
const spellRadius = dbc("SpellRadius.dbc");
```

5. Extend `SpellOut`:
   - add `attributesEx: number[]; procFlags: number; procChance: number; procCharges: number; talentRank?: number;` to the record;
   - add `targetB: number; radius: number` to the effect type;
   - add `interruptFlags: number; channelInterruptFlags: number; maxTargets: number` to `cast`.

6. In the Spell.dbc loop:
   - The effect push gets `targetB: u(89 + e), radius: (() => { const r = spellRadius.row(u(92 + e)); return r === undefined ? 0 : spellRadius.f32(r, 1); })()`.
   - The record gets `attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), procFlags: u(34), procChance: u(35), procCharges: u(36), ...(talentRank.has(id) ? { talentRank: talentRank.get(id)! } : {})`.
   - Replace `if (kitIds.has(id))` with `if (castIds.has(id))`, and add to `cast`: `interruptFlags: u(31), channelInterruptFlags: u(33), maxTargets: u(212)`.
   - Extend the Spell.dbc field comment with: `31 InterruptFlags, 33 ChannelInterruptFlags, 34–36 procFlags, procChance, procCharges, 89–91 EffectImplicitTargetB, 92–94 EffectRadiusIndex (SpellRadius.dbc 1: yards), 212 MaxAffectedTargets`.
   - In the `spell_dbc` fallback, give each record `attributesEx: [0, 0, 0, 0, 0, 0, 0], procFlags: 0, procChance: 0, procCharges: 0` and each effect `targetB: 0, radius: 0`.

7. After the `spells` loop and the fallback, add the corrections:

```ts
// SpellInfoCorrections.cpp (AzerothCore applies them when it loads Spell.dbc), for the spells exported here.
const CORRECTIONS: Record<number, (s: SpellOut) => void> = {
  48108: (s) => { s.procCharges = 1; },                       // SIC l.261–277: Hot Streak
  55362: (s) => {                                             // SIC l.1078–1084: Living Bomb's explosion
    s.cast!.attributesEx[2]! |= 0x00020000;                   //   SPELL_ATTR3_SUPPRESS_TARGET_PROCS (SD l.498)
    s.cast!.attributesEx[3]! |= 0x00004000;                   //   SPELL_ATTR4_DAMAGE_DOESNT_BREAK_AURAS (SD l.532)
    s.cast!.attributesEx[0]! |= 0x00000080;                   //   SPELL_ATTR1_NO_REFLECTION (SD l.414)
    s.attributesEx = [...s.cast!.attributesEx];
  },
  44450: (s) => { s.effects[0]!.effect = 62; },               // SIC l.1112–1115: SPELL_EFFECT_POWER_BURN
};
for (const [id, fix] of Object.entries(CORRECTIONS)) if (spells[Number(id)]) fix(spells[Number(id)]!);
```

The Evocation correction (SIC l.1087–1090, `interruptFlags |= 0x8`) is added in Task 9 with Evocation itself. Add any other correction Step 4 found.

8. After `spellThreat`, export the rows and the scripts:

```ts
// spell_proc (SM l.2054) and spell_script_names, by rank: a negative id is every rank of a chain from its first
// rank (SM l.2066–2085; ObjectMgr::LoadSpellScriptNames does the same).
const byRank = (id: number): number[] => (id > 0 ? [id] : chainOfSpell.get(-id)?.[0] === -id ? chainOfSpell.get(-id)! : [-id]);
const spellProc: Record<number, { schoolMask: number; family: number; familyMask: [number, number, number]; procFlags: number; spellTypeMask: number; spellPhaseMask: number;
  hitMask: number; attributes: number; disableEffects: number; ppm: number; chance: number; cooldown: number; charges: number }> = {};
for (const row of query("SELECT SpellId, SchoolMask, SpellFamilyName, SpellFamilyMask0, SpellFamilyMask1, SpellFamilyMask2, ProcFlags, SpellTypeMask, SpellPhaseMask, HitMask, AttributesMask, DisableEffectsMask, ProcsPerMinute, Chance, Cooldown, Charges FROM spell_proc")) {
  const n = row.map(Number);
  for (const id of byRank(n[0]!)) if (spells[id]) spellProc[id] = { schoolMask: n[1]!, family: n[2]!, familyMask: [n[3]! >>> 0, n[4]! >>> 0, n[5]! >>> 0], procFlags: n[6]!, spellTypeMask: n[7]!,
    spellPhaseMask: n[8]!, hitMask: n[9]!, attributes: n[10]!, disableEffects: n[11]!, ppm: n[12]!, chance: n[13]!, cooldown: n[14]!, charges: n[15]! };
}
const spellScripts: Record<number, string> = {};
for (const [id, name] of query("SELECT spell_id, ScriptName FROM spell_script_names")) for (const spell of byRank(Number(id))) if (spells[spell]) spellScripts[spell] = name!;
// The rank of every exported spell in its chain, and the chains themselves (MAGE l.849–853 asks for Living Bomb's).
const ranks: Record<number, number> = {}, rankChains: Record<number, number[]> = {};
for (const id of Object.keys(spells).map(Number)) {
  const chain = chainOfSpell.get(id);
  if (!chain) continue;
  ranks[id] = chain.indexOf(id) + 1;
  rankChains[chain[0]!] = chain;
}
// Proc conditions (CONDITION_SOURCE_TYPE_SPELL_PROC 24, SA l.2324–2327) are not built: none may name an exported spell.
const conditioned = query(`SELECT DISTINCT SourceEntry FROM conditions WHERE SourceTypeOrReferenceId = 24`).map(([id]) => Number(id)).filter((id) => spells[id]);
if (conditioned.length) throw new Error(`spell_proc conditions on exported spells are not built: ${conditioned.join(", ")}`);
```

9. Add `spellProc, spellScripts, ranks, rankChains` to the written object, and `spell_proc, spell_script_names, spell_ranks` to its `source` text.

- [ ] **Step 6: Read the new fields in data.ts**

In `src/engine/spells/data.ts`:

1. Extend the interfaces:
   - `EffectData`: add `targetB: number; radius: number;`.
   - `CastData`: add `interruptFlags: number; channelInterruptFlags: number; maxTargets: number;`.
   - `SpellRecord`: add `attributesEx: number[]; icon: number; itemClass: number; procFlags: number; procChance: number; procCharges: number; talentRank?: number;`.
2. Extend `EFFECT` to `{ SCHOOL_DAMAGE: 2, DUMMY: 3, APPLY_AURA: 6, ENERGIZE: 30, POWER_BURN: 62, TRIGGER_SPELL: 64 } as const`.
3. Add to `ATTR`, each with its SharedDefines line in the doc comment as the existing ones have:

```ts
  /** AttributesEx1 0x00000004 SPELL_ATTR1_IS_CHANNELED (SD l.409). */
  IS_CHANNELED: { ex: 1, bit: 0x00000004 },
  /** AttributesEx1 0x00000040 SPELL_ATTR1_IS_SELF_CHANNELED (SD l.413). */
  IS_SELF_CHANNELED: { ex: 1, bit: 0x00000040 },
  /** AttributesEx2 0x00800000 SPELL_ATTR2_PROC_COOLDOWN_ON_FAILURE (SD l.467). */
  PROC_COOLDOWN_ON_FAILURE: { ex: 2, bit: 0x00800000 },
  /** AttributesEx3 0x00000200 SPELL_ATTR3_NOT_A_PROC (SD l.490). */
  NOT_A_PROC: { ex: 3, bit: 0x00000200 },
  /** AttributesEx3 0x00010000 SPELL_ATTR3_SUPPRESS_CASTER_PROCS (SD l.497). */
  SUPPRESS_CASTER_PROCS: { ex: 3, bit: 0x00010000 },
  /** AttributesEx3 0x00020000 SPELL_ATTR3_SUPPRESS_TARGET_PROCS (SD l.498). */
  SUPPRESS_TARGET_PROCS: { ex: 3, bit: 0x00020000 },
  /** AttributesEx3 0x00100000 SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD (SD l.501). */
  ALLOW_AURA_WHILE_DEAD: { ex: 3, bit: 0x00100000 },
  /** AttributesEx3 0x04000000 SPELL_ATTR3_CAN_PROC_FROM_PROCS (SD l.507). */
  CAN_PROC_FROM_PROCS: { ex: 3, bit: 0x04000000 },
  /** AttributesEx6 0x00000020 SPELL_ATTR6_DO_NOT_CONSUME_RESOURCES (SD l.597). */
  DO_NOT_CONSUME_RESOURCES: { ex: 6, bit: 0x00000020 },
```

4. Add a record-level attribute test, for passive spells that have no cast fields:

```ts
/** hasAttr for any exported record (a talent has no cast fields). */
export const recordHasAttr = (record: SpellRecord, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? record.attributes : record.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;
```

5. Change `D` to carry the new tables, and add the proc entry with AzerothCore's defaults:

```ts
/** A spell_proc row as exported for one rank (SpellProcEntry, SMH l.285–300). Cooldown in ms. */
export interface ProcEntry {
  schoolMask: number; family: number; familyMask: [number, number, number]; procFlags: number; spellTypeMask: number; spellPhaseMask: number;
  hitMask: number; attributes: number; disableEffects: number; ppm: number; chance: number; cooldown: number; charges: number;
}

const D = data as unknown as {
  spells: Record<string, SpellRecord>; spellBonus: Record<string, SpellBonus>; spellThreat: Record<string, number>;
  spellProc: Record<string, ProcEntry>; spellScripts: Record<string, string>; ranks: Record<string, number>; rankChains: Record<string, number[]>;
};

/** Aura types that can proc (SM l.1994–2025, isTriggerAura). */
const TRIGGER_AURAS: ReadonlySet<number> = new Set([4, 5, 10, 12, 13, 14, 22, 16, 7, 26, 56, 28, 40, 42, 43, 65, 72, 73, 74, 87, 99, 111, 112, 138, 184, 223, 225, 231, 57, 107, 108, 262]);
/** Aura types that proc from triggered spells too (SM l.2027–2035, isAlwaysTriggeredAura). */
const ALWAYS_TRIGGERED: ReadonlySet<number> = new Set([112, 5, 7, 26, 12, 56, 96, 69, 16]);
/** Their spell type masks (SM l.2037–2042); every other trigger aura: PROC_SPELL_TYPE_MASK_ALL (7). */
const TYPE_MASK: Readonly<Record<number, number>> = { 16: 5, 5: 1, 7: 1, 26: 1, 12: 1, 56: 1 };
/** TAKEN_HIT_PROC_FLAG_MASK (SMH l.163–167). */
const TAKEN_HIT = 0x8 | 0x80 | 0x20 | 0x200 | 0x800 | 0x2000 | 0x8000 | 0x20000 | 0x80000 | 0x100000;

/** The proc entry SM l.2208–2329 generates for a spell with DBC proc flags, a trigger aura and no spell_proc row. */
export function generatedProcEntry(r: SpellRecord): ProcEntry | undefined {
  const auraEffects = r.effects.filter((e) => AURA_EFFECTS.has(e.effect) && e.aura);
  let found = false, addTrigger = false, spellTypeMask = 0;
  for (const e of auraEffects) {
    if (!TRIGGER_AURAS.has(e.aura)) continue;
    found = true;
    spellTypeMask |= TYPE_MASK[e.aura] ?? 7;
    if (ALWAYS_TRIGGERED.has(e.aura)) addTrigger = true;
    if ((r.procFlags & TAKEN_HIT) && (e.aura === 42 || e.aura === 43)) addTrigger = true;
  }
  if (!found || !r.procFlags) return undefined;
  const familyMask: [number, number, number] = [0, 0, 0];
  for (const e of auraEffects) if (TRIGGER_AURAS.has(e.aura)) for (const k of [0, 1, 2] as const) familyMask[k] = (familyMask[k] | e.classMask[k]) >>> 0;
  let attributes = (r.procFlags & 0x2 ? 0x1 : 0) | (addTrigger ? 0x2 : 0);
  if (r.procCharges && auraEffects.some((e) => e.aura === 107 || e.aura === 108)) attributes |= 0x8;
  let disableEffects = 0;
  for (const e of auraEffects) if (!TRIGGER_AURAS.has(e.aura)) disableEffects |= 1 << e.i;
  return { schoolMask: 0, family: familyMask.some(Boolean) ? r.family : 0, familyMask, procFlags: r.procFlags, spellTypeMask, spellPhaseMask: 2,
    hitMask: auraEffects.some((e) => e.aura === 28 || e.aura === 74) ? 0x800 : 0, attributes, disableEffects, ppm: 0, chance: r.procChance, cooldown: 0, charges: r.procCharges };
}

/**
 * A spell's proc entry (SpellMgr::GetSpellProcEntry): its spell_proc row with the DBC's flags, charges and
 * chance where the row has 0 (SM l.2110–2117), else the generated one, else none (it cannot proc).
 */
export function procOf(id: number): ProcEntry | undefined {
  const row = D.spellProc[id], record = D.spells[id];
  if (row) return { ...row, procFlags: row.procFlags || record?.procFlags || 0, charges: row.charges || record?.procCharges || 0,
    chance: !row.chance && !row.ppm ? record?.procChance ?? 0 : row.chance };
  return record ? generatedProcEntry(record) : undefined;
}

/** The spell's ScriptName in spell_script_names, for every rank. */
export const scriptNameOf = (id: number): string | undefined => D.spellScripts[id];
/** Its rank in its chain (SpellMgr::GetSpellRank), 0 outside a chain. */
export const rankOf = (id: number): number => D.ranks[id] ?? 0;
/** A chain by its first rank (SpellMgr::GetSpellWithRank reads it). */
export const chainOf = (first: number): readonly number[] => D.rankChains[first] ?? [];

/**
 * Tests only: a synthetic record (and proc row) in the data for the test's process; returns the undo. The rule
 * under test stays AzerothCore's; only its input is made up.
 */
export function defineSpellForTest(id: number, record: SpellRecord, proc?: ProcEntry): () => void {
  const before = D.spells[id], beforeProc = D.spellProc[id];
  D.spells[id] = record;
  if (proc) D.spellProc[id] = proc;
  return () => {
    if (before) D.spells[id] = before; else delete D.spells[id];
    if (beforeProc) D.spellProc[id] = beforeProc; else delete D.spellProc[id];
  };
}
```

- [ ] **Step 7: Regenerate and run the tests**

Run: `node tools/character-data.ts`, then `node --test tests/engine-spell-procs-data.test.ts`.
Expected: the tool prints `wrote src/generated/characters.json: …` with more spells than before, and all six tests PASS.

If the Hot Streak row's numbers differ, the data won; correct the expectation and report it. A missing script name means `spell_script_names` uses a rank the chains do not know: print `chainOfSpell.get(44445)` and fix `byRank`, never the test.

- [ ] **Step 8: Check nothing else moved**

Run: `node --test tests/engine-spell-data.test.ts tests/engine-sheet-parity.test.ts tests/engine-sheet.test.ts tests/engine-spell-runner.test.ts`, then `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all pass, no type errors, `all 36 runs identical`.

The S1a runner test `enableCaster checks the whole kit` builds an `EffectData` by spreading an exported effect, so it gets the new fields; nothing to change there.

- [ ] **Step 9: Stage**

`git add src/engine/character/specs.ts tools/character-data.ts src/engine/spells/data.ts tests/engine-spell-procs-data.test.ts`

---

### Task 2: A cast context through the spell modifiers

How AzerothCore uses a spell modifier during a cast:
- **Registering.** Each modifier that changes a cast's numbers registers its aura in the cast (`Player::ApplyModToSpell` P l.10264–10275, into `Spell::m_appliedMods`). This happens while the cast is the spell-mod taking spell: `Player::ApplySpellMod` swaps the spell for `m_spellModTakingSpell`, P l.10102–10104. `Spell::prepare` passes the cast itself to the cost and the cast time (S l.3650, l.3684). `_cast` sets it as the taking spell around the targets, the launch and the hits (S l.4027–4202, `handle_delayed` S l.4320–4367).
- **Charges.** An aura out of charges affects only a cast it already applied to (`Player::IsAffectedBySpellmod` P l.10023–10024).
- **Conditional percent mods.** A percent CRITICAL_CHANCE or GLOBAL_COOLDOWN mod needs its aura already applied to the cast (P l.10081–10086, `HasSpellModApplied` P l.10278–10284).
- **Crit auras.** The caster's MOD_SPELL_CRIT_CHANCE auras, and its MOD_SPELL_CRIT_CHANCE_SCHOOL auras of the spell's school, register too (U l.8918–8930).
- **Charge consumption** goes through the proc system for auras with a proc entry (Tasks 3–4).

S1a has no context. This task threads one through every call that applies a modifier, without changing any number for the S1a casts.

**Files:**
- Modify: `src/engine/spells/mods.ts`, `src/engine/spells/rolls.ts`, `src/engine/spells/damage.ts`, `src/engine/spells/runner.ts`
- Create: `src/engine/spells/state.ts`
- Modify: `src/engine/types.ts` (`Aura`)
- Test: `tests/engine-spell-context.test.ts`

- [ ] **Step 1: Give auras their identity and charges**

In `src/engine/types.ts`, inside `interface Aura`, after `health?: number;`, add:

```ts
  /** Its charges (Aura::m_procCharges, SA l.1005–1046), when it uses them; 0 is spent (it goes at its event's end). */
  charges?: number;
  /** The ms the spell runner applied it: with holder, spell and source its identity (mods.ts auraKey). */
  since?: number;
  /** Effect amounts its cast gave (SPELLVALUE_BASE_POINT0…, Unit::CastCustomSpell), by effect index: they replace the base points. */
  base?: Record<number, number>;
  /** When its proc cooldown ends (Aura::m_procCooldown, SA l.2216–2239), world ms. */
  procCooldown?: number;
```

and extend the `periodic` field's type to:

```ts
  periodic?: { amount: number; every: number; next: number; effect: number; crit: number; tick?: number; total?: number; old?: number; kind?: number };
```

with this added to its doc comment: `tick`, `total`, `old`: the ticks done, the total ticks (AuraEffect::GetTotalTicks SAE l.7094–7108) and the amount before the caster's bonuses times stacks (GetOldAmount, SAE l.553). `kind`: its aura type when not PERIODIC_DAMAGE (Task 5).

- [ ] **Step 2: Move the caster state into its own file**

Create `src/engine/spells/state.ts`:

```ts
// The spell runner's per-caster state (stage S1), plain data in unit.ai.caster: shared by runner.ts, cast.ts and
// procs.ts without importing each other's loops.

import type { Unit } from "../types.ts";
import type { CastContext } from "./mods.ts";

/** A spell on its way: the launch's rolls and its damage after done and taken (S l.8696–8770), and its cast's context. */
export interface Missile { spell: number; target: number; launched: number; lands: number; miss: boolean; damage: number; crit: boolean; ctx: CastContext }

/** A cast waiting on the caster's event queue (Unit::m_Events, a BasicEvent such as AuraMunchingQueue U l.15896–15933). */
export interface Queued { at: number; spell: number; target: number; amounts?: Record<number, number>; triggeredBy?: number }

export interface CasterState {
  /** The GCD's end by StartRecoveryCategory (GlobalCooldownMgr, CharmInfo.cpp l.397–427). */
  gcd: Record<number, number>;
  /** The cooldowns' ends by spell. */
  cooldowns: Record<number, number>;
  /** The cast under way: its spell, target, start and end (exact ms), the cost taken at its start, its context; a channel (Task 9). */
  casting: { spell: number; target: number; started: number; ends: number; cost: number; ctx: CastContext; channel?: true } | null;
  /** When to ask the decider next (exact ms). */
  readyAt: number;
  missiles: Missile[];
  /** The delayed casts (Task 4). */
  queue: Queued[];
  /** The last mana spend (the five-second rule, exact ms); the last regeneration and its fraction. */
  lastSpend: number;
  regenAt: number;
  regenFraction: number;
  /** Every launch and landing, for tests and the meter (S1d). */
  log: { spell: number; launched: number; landed: number; miss: boolean }[];
}

/** The runner's state of a unit, if it is enabled. */
export const casterState = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;
```

In `src/engine/spells/runner.ts`:
- delete its `Missile` and `CasterState` interfaces and its `casterState`;
- add `import { casterState, type CasterState, type Missile } from "./state.ts";` and `export { casterState, type CasterState } from "./state.ts";`;
- give `enableCaster`'s state `queue: []`;
- give `casting` its `ctx` (Step 6).

- [ ] **Step 3: Write the failing context test**

Create `tests/engine-spell-context.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { auraKey, passiveKey, type CastContext } from "../src/engine/spells/mods.ts";
import { castTimeOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { critDoneChance } from "../src/engine/spells/rolls.ts";
import { recordOf, spellInfo, type EffectData } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Aura, Unit } from "../src/engine/types.ts";

const mage = (): Unit => ({ id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7,
  hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {},
  sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
const ctxOf = (spell: number): CastContext => ({ spell, applied: [] });
const hotStreak = (m: Unit, charges = 1): Aura => { const a: Aura = { spell: 48108, until: 10_000, source: m.id, since: 0, charges }; m.auras.push(a); return a; };

test("Hot Streak's buff: Pyroblast is instant, and the cast registers the aura (P l.10096–10100, l.10264–10275)", () => {
  const m = mage(), a = hotStreak(m), ctx = ctxOf(42891);
  assert.equal(castTimeOf(m, spellInfo(42891), ctx), 0);
  assert.deepEqual(ctx.applied, [auraKey(m.id, a)]);
  const fireball = ctxOf(42833);
  castTimeOf(m, spellInfo(42833), fireball);
  assert.ok(!fireball.applied.includes(auraKey(m.id, a)), "Fireball is not in the buff's class mask");
});

test("an aura out of charges affects a cast only if it already applied to it (P l.10023–10024)", () => {
  const m = mage(), a = hotStreak(m, 0);
  assert.ok(castTimeOf(m, spellInfo(42891), ctxOf(42891)) > 0);
  const ctx = ctxOf(42891);
  ctx.applied.push(auraKey(m.id, a));
  assert.equal(castTimeOf(m, spellInfo(42891), ctx), 0);
});

test("a percent CRITICAL_CHANCE mod needs its aura applied to the cast already (P l.10081–10083)", () => {
  const record = recordOf(48108)!;
  const mod: EffectData = { ...record.effects[0]!, i: 1, aura: 108, points: 50, misc: 7, classMask: [4194304, 0, 0] };
  record.effects.push(mod);
  try {
    const plain = critDoneChance(mage(), spellInfo(42891));
    const m = mage(), a = hotStreak(m);
    assert.ok(Math.abs(critDoneChance(m, spellInfo(42891), ctxOf(42891)) - plain) < 1e-4, "not yet applied: no effect");
    const ctx = ctxOf(42891);
    castTimeOf(m, spellInfo(42891), ctx);
    assert.ok(ctx.applied.includes(auraKey(m.id, a)));
    assert.ok(Math.abs(critDoneChance(m, spellInfo(42891), ctx) - plain * 1.5) < 1e-3, "applied by the cast time: × (1 + 50 / 100)");
  } finally {
    record.effects.pop();
  }
});

test("the crit auras register in the cast (U l.8918–8930): Critical Mass and Pyromaniac (MOD_SPELL_CRIT_CHANCE_SCHOOL, fire)", () => {
  const ctx = ctxOf(42833);
  critDoneChance(mage(), spellInfo(42833), ctx);
  assert.ok(ctx.applied.includes(passiveKey(11368)) && ctx.applied.includes(passiveKey(34296)));
});

test("a context changes no S1a number: Fireball's cost and cast time are the same with and without it", () => {
  const m = mage();
  assert.equal(powerCostOf(m, spellInfo(42833), ctxOf(42833)), powerCostOf(m, spellInfo(42833)));
  assert.equal(castTimeOf(m, spellInfo(42833), ctxOf(42833)), castTimeOf(m, spellInfo(42833)));
});
```

- [ ] **Step 4: Run it to see it fail**

Run: `node --test tests/engine-spell-context.test.ts`
Expected: FAIL. `auraKey` and `passiveKey` are not exported.

- [ ] **Step 5: The context in mods.ts**

In `src/engine/spells/mods.ts`:

1. Extend `OP` with `CHARGES: 4, CHANCE_OF_SUCCESS: 18` (SpellDefines.h l.88, l.102).
2. Extend `AURA` with `MOD_DAMAGE_DONE: 13, OBS_MOD_HEALTH: 20, OBS_MOD_POWER: 21, PERIODIC_TRIGGER_SPELL: 23, MOD_CASTING_SPEED_NOT_STACK: 65, MOD_HEALING_DONE: 135` (SAD l.76, l.83, l.84, l.86, l.128, l.198).
3. After `AURA`, add:

```ts
/**
 * A cast's context (Spell::m_appliedMods and what the proc system asks of the cast): the keys of the auras whose
 * spell modifiers or crit chance it took; its cast time (Spell::GetCastTime, for CheckEffectProc SAE l.1250–1254);
 * whether it is triggered (TRIGGERED_FULL_MASK, SpellDefines.h l.158), and by which aura's spell.
 */
export interface CastContext { spell: number; applied: string[]; castTime?: number; triggered?: true; triggeredBy?: number }

/** An aura a unit holds, as AzerothCore tells auras apart (an AuraApplication): holder, spell, caster, when applied. */
export const auraKey = (holder: number, aura: { spell: number; source: number; since?: number }): string => `${holder}:${aura.spell}:${aura.source}:${aura.since ?? 0}`;
/** A passive aura of the sheet (talent, glyph, gear, raid buff): one per spell. */
export const passiveKey = (spell: number): string => `p:${spell}`;
/** Spell::m_appliedMods.insert (a set). */
export function registerApplied(ctx: CastContext, key: string): void {
  if (!ctx.applied.includes(key)) ctx.applied.push(key);
}
```

4. Add `key: string; charges?: number; itemClass: number` to `AuraEffectView`. In `auraEffectsOf`, give passive effects `key: passiveKey(e.spell), itemClass: record.itemClass`. Give held ones `key: auraKey(unit.id, aura), itemClass: record.itemClass` and `...(aura.charges !== undefined ? { charges: aura.charges } : {})`, with the amount `(aura.base?.[e.i] ?? e.points) * stacks` (the cast's own amounts replace the base points, U l.4447–4454).
5. Change `SpellModView` to `Pick<AuraEffectView, "aura" | "amount" | "misc" | "family" | "classMask"> & { key?: string; charges?: number }`.
6. Give `applyModF` and `spellMod` a last parameter `ctx?: CastContext` and pass it from `applyModF` to `spellMod`. In `spellMod`'s loop:
   - as the loop's first check, after the op and family test, add:

```ts
    // Player::IsAffectedBySpellmod (P l.10023–10024): out of charges, it affects only a cast it already applied to.
    if (ctx && e.charges === 0 && e.key !== undefined && !ctx.applied.includes(e.key)) continue;
```

   - replace the line that skips every percent CRITICAL_CHANCE and GLOBAL_COOLDOWN mod with:

```ts
      // Percent CRITICAL_CHANCE and GLOBAL_COOLDOWN need their aura applied to the cast already (P l.10081–10086,
      // HasSpellModApplied P l.10278–10284): without a cast, never.
      if ((op === OP.CRITICAL_CHANCE || op === OP.GLOBAL_COOLDOWN) && !(ctx && e.key !== undefined && ctx.applied.includes(e.key))) continue;
```

   - at the end of the loop body, after the flat or percent part was added, add:

```ts
    // ApplyModToSpell (P l.10264–10275): the cast keeps the aura, unless it is out of charges.
    if (ctx && e.key !== undefined && e.charges !== 0) registerApplied(ctx, e.key);
```

   The flat branch's `continue` for a second 100 % crit mod and the percent branch's skips stay before this line, as AzerothCore returns before `ApplyModToSpell` there.

7. Update the doc comment of `applyModF`: delete the sentence that says charges are not here yet. Say instead that `ctx` is the cast as the spell mod taking spell, and that without it nothing is registered (a sheet's number, a DoT's tick).

- [ ] **Step 6: Thread it through rolls.ts, damage.ts and the runner**

1. **rolls.ts.** `missChance(caster, victim, spell, ctx?)` passes `ctx` to its `applyModF`. `critChance(caster, victim, spell, ctx?)` passes it to `critDoneChance(caster, spell, ctx?)`. In `critDoneChance`:
   - Replace the dmgClass throw with: `if (spell.cast.dmgClass === DMG_CLASS.NONE) return 0; // U l.8966–8970` and keep the throw for melee and ranged.
   - Before its final `applyModF`, add:

```ts
  // Registered in the cast, "needed for Arcane Potency" (U l.8918–8930): every MOD_SPELL_CRIT_CHANCE aura, and those
  // of MOD_SPELL_CRIT_CHANCE_SCHOOL for the spell's school.
  if (ctx) for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.MOD_SPELL_CRIT_CHANCE || (e.aura === AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL && (e.misc & spell.school) !== 0)) registerApplied(ctx, e.key);
  return applyModF(caster, spell, OP.CRITICAL_CHANCE, chance, ctx);
```

2. **damage.ts.** Give these a last parameter `ctx?: CastContext` and pass it to every `applyModF` inside: `effectValue`, `spellPowerShare`, `damageDone` (also to its `spellPowerShare`), `critDamage`, `castTimeOf`, `gcdOf`, `cooldownOf`, `powerCostOf`, `threatOf`.

   Also give `effectValue` a parameter after `ctx`: `basePoints?: number`. It replaces `e.points` when given; the cast's own amount goes through the same roll (SpellEffectInfo::CalcBaseValue, then CalcValue SI l.409–448).

3. **runner.ts.** Import `type CastContext` from `./mods.ts`.
   - `inRange(caster, target, spell, strict, ctx?)` passes `ctx` to its `applyModF`.
   - In `startCast`, before the range check, create the context:

```ts
  // Spell::prepare (S l.3564–3826): the cast's context; its cost (S l.3650), range, cast time (S l.3684) and GCD
  // (S l.3821) take the spell modifiers with it.
  const ctx: CastContext = { spell: spell.id, applied: [] };
```

   - Pass `ctx` to `inRange`, `powerCostOf`, `castTimeOf` and `gcdOf`, and set `ctx.castTime = time` after `castTimeOf`.
   - Store `ctx` in `state.casting`, and pass it to `launch` for an instant.
   - `launch(world, caster, state, spell, target, at, cost, ctx)` passes `ctx` to `missChance`, `effectValue`, `damageDone`, `critChance` and `cooldownOf`, and stores it in the missile.
   - `land` passes `missile.ctx` to `applyAura`, `critDamage` and `strike`. `strike` passes it to `threatOf`.
   - `applyAura(…, ctx?)` passes it to its `applyModF` calls, `effectValue`, `damageDone` and `critDoneChance`.
   - At CAST_END, pass `casting.ctx` to `inRange` and `launch`.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-spell-context.test.ts tests/engine-spell-mods.test.ts tests/engine-spell-rolls.test.ts tests/engine-spell-damage.test.ts tests/engine-spell-runner.test.ts`, then `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, no type errors, `all 36 runs identical`.

- If the crit test is off, check first that the injected effect's class mask covers Pyroblast's family flags (`spellInfo(42891).familyFlags`).
- If an S1a number moved, a context changed a mod that S1a applied without one. Only percent CRITICAL_CHANCE and GLOBAL_COOLDOWN may differ, and the Fire Mage has neither. Report the mod.

- [ ] **Step 8: Stage**

`git add src/engine/types.ts src/engine/spells/state.ts src/engine/spells/mods.ts src/engine/spells/rolls.ts src/engine/spells/damage.ts src/engine/spells/runner.ts tests/engine-spell-context.test.ts`

---

### Task 3: One way to remove an aura

How AzerothCore removes an aura:
- **The path.** `Unit::RemoveOwnedAura` (U l.4763–4778) → `Aura::_Remove` → `Unit::_UnapplyAura` (U l.4615–4709). The remove mode (SAD l.389–397) is set on the application and read by the aura's AfterEffectRemove scripts.
  - Expiry: `Unit::_UpdateSpells` (U l.3761–3810) removes an expired aura with AURA_REMOVE_BY_EXPIRE after the aura's own update, which ticks it (`Aura::UpdateOwner` SA l.807–847). So the last tick comes before the removal.
  - Death: `RemoveAllAurasOnDeath` uses AURA_REMOVE_BY_DEATH.
  - Dispel: AURA_REMOVE_BY_ENEMY_SPELL.
  - Cancel: a cancelled channel's aura uses AURA_REMOVE_BY_CANCEL (S l.3856–3860).
  - A spent charge: `ConsumeProcCharges` uses `Remove()`, mode DEFAULT (SA l.2458–2470). `DropCharge` uses EXPIRE (P l.10259, SA l.1026–1046).
- **A refresh is not a removal.** `Aura::ModStackAmount` refreshes the timers in place (SA l.1083–1113).

S1a removes inline (runner.ts) and by spell id at the step's end (combat.ts).

**Files:**
- Create: `src/engine/spells/hooks.ts`, `src/engine/spells/auras.ts`
- Modify: `src/engine/combat.ts` (`removeAura`, `expireAuras`, `kill`)
- Modify: `src/engine/spells/runner.ts` (applyAura moves out; the EXPIRE kind)
- Test: `tests/engine-spell-auras.test.ts`

- [ ] **Step 1: Read the death removal**

Read `Unit::RemoveAllAurasOnDeath`: `grep -n "void Unit::RemoveAllAurasOnDeath" -A 25 .pb-build/src/server/game/Entities/Unit/Unit.cpp`. Note which auras stay: passive ones, and those with SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD or a death-persistent flag. Note also whether it removes auras the dead unit cast on others; S1a's tick comment says it does not.

The kill code in Step 4 removes only the auras the spell runner applied. The boss modules' own auras on dead units stay as they are, so the reference runs stay identical; this is listed under "Open" in the night report.

- [ ] **Step 2: Write the failing aura test**

Create `tests/engine-spell-auras.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { casterState, enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { auraScripts, type RemoveMode } from "../src/engine/spells/hooks.ts";
import { expireAuras, kill, removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";

function lab(decide: Decider) {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false });
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: 30, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}
/** Living Bomb's script stands in for its Task 8 self: it records each removal. */
function recordRemovals(): { calls: { mode: RemoveMode; at: number }[]; undo: () => void } {
  const calls: { mode: RemoveMode; at: number }[] = [];
  const before = auraScripts["spell_mage_living_bomb"];
  auraScripts["spell_mage_living_bomb"] = { afterRemove: { 1: (_w, _h, _a, mode, at) => { calls.push({ mode, at }); } } };
  return { calls, undo: () => { if (before) auraScripts["spell_mage_living_bomb"] = before; else delete auraScripts["spell_mage_living_bomb"]; } };
}
const castsOnce = (spell: number, times = 1): Decider => { let n = 0; return (_w, unit) => (n++ < times ? { spell, target: unit.target! } : null); };

test("an aura that runs out goes at its exact ms, after its last tick, with mode expire (U l.3780–3790)", () => {
  const r = recordRemovals();
  try {
    const { world, mage, systems } = lab(castsOnce(55360));
    run(world, 20_000, systems);
    const landed = casterState(mage)!.log[0]!;
    assert.ok(!landed.miss, "a miss applies nothing: if the seed misses, pick one that hits");
    assert.deepEqual(r.calls, [{ mode: "expire", at: landed.landed + 12_000 }]);
    const ticks = eventsOf(world.events, "damage").filter((e) => e.tick && e.spell === 55360);
    const off = world.events.findIndex((e) => e.e === "aura" && !e.on && e.spell === 55360);
    assert.equal(ticks.length, 4);
    assert.ok(world.events.indexOf(ticks[3]!) < off, "the last tick before the removal");
  } finally { r.undo(); }
});

test("a refresh is no removal (SA l.1083–1113): the hook comes once, at the second cast's expiry", () => {
  const r = recordRemovals();
  try {
    const { world, mage, systems } = lab(castsOnce(55360, 2));
    run(world, 25_000, systems);
    const hits = casterState(mage)!.log.filter((x) => !x.miss);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0]!.at, hits.at(-1)!.landed + 12_000);
  } finally { r.undo(); }
});

test("death removes the runner's auras with mode death; an explicit removal passes its mode", () => {
  const r = recordRemovals();
  try {
    const { world, mage, dummy, systems } = lab(castsOnce(55360));
    run(world, 3_000, systems);
    assert.ok(!casterState(mage)!.log[0]!.miss, "pick a seed that hits");
    kill(world, dummy);
    assert.deepEqual(r.calls.map((c) => c.mode), ["death"]);
    const other = lab(castsOnce(55360));
    run(other.world, 3_000, other.systems);
    const held = other.dummy.auras.find((a) => a.spell === 55360)!;
    removeAuraEntry(other.world, other.dummy, held, "enemySpell");
    assert.equal(r.calls.at(-1)!.mode, "enemySpell");
  } finally { r.undo(); }
});

test("expireAuras removes the expired entry, not the first of its spell (by identity, with its source)", () => {
  const { world, mage, dummy } = lab(() => null);
  dummy.auras.push({ spell: 12345, until: 5_000, source: 7 }, { spell: 12345, until: 100, source: mage.id });
  world.time = 200;
  expireAuras(world);
  assert.deepEqual(dummy.auras.map((a) => a.source), [7]);
  assert.equal(eventsOf(world.events, "aura").at(-1)!.source, mage.id);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-auras.test.ts`
Expected: FAIL. `../src/engine/spells/hooks.ts` is missing.

- [ ] **Step 4: The script tables and the one removal**

Create `src/engine/spells/hooks.ts`:

```ts
// The tables AzerothCore's spell and aura scripts fill (stage S1b), by their spell_script_names name, as
// SpellScriptLoader registers them (MAGE l.1641–1686). A table rather than imports, because the scripts use the
// runner's functions and combat.ts reads the removal hooks (as src/engine/hooks.ts does for the boss modules).

import type { Aura, Unit, World } from "../types.ts";
import type { SpellInfo, SpellRecord } from "./data.ts";
import type { ProcEvent } from "./procs.ts";

/** AuraRemoveMode (SAD l.389–397). */
export type RemoveMode = "default" | "cancel" | "enemySpell" | "expire" | "death";
/** AfterEffectRemove (AURA_EFFECT_HANDLE_REAL) of one effect: the holder, the aura, the mode, the exact ms. */
export type RemoveHook = (world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number) => void;

/** What a proc script sees (an AuraScript's GetTarget, GetSpellInfo, aurEff->GetAmount, ProcEventInfo). */
export interface ProcCall {
  world: World;
  /** The aura's holder (GetTarget). */
  holder: Unit;
  spell: number;
  record: SpellRecord;
  /** The held aura, or null for a sheet's passive aura (a talent). */
  held: Aura | null;
  ev: ProcEvent;
  /** AuraEffect::GetAmount of effect i. */
  amount(i: number): number;
}

/** An AuraScript's hooks the runner calls. A hook returning "prevent" is PreventDefaultAction. */
export interface AuraScript {
  /** DoCheckProc. */
  checkProc?(c: ProcCall): boolean;
  /** OnProc (the whole aura, before the effects, SA l.2439). */
  proc?(c: ProcCall): "prevent" | void;
  /** OnEffectProc by effect index (SAE l.1310–1312). */
  effectProc?: Record<number, (c: ProcCall) => "prevent" | void>;
  /** AfterEffectRemove by effect index. */
  afterRemove?: Record<number, RemoveHook>;
}

/** A SpellScript's hooks: OnEffectHitTarget by effect index, with the effect's value; "prevent" is PreventHitDefaultEffect. */
export interface SpellScript {
  effectHitTarget?: Record<number, (world: World, caster: Unit, target: Unit, spell: SpellInfo, value: number, at: number) => "prevent" | void>;
}

export const auraScripts: Record<string, AuraScript> = {};
export const spellScripts: Record<string, SpellScript> = {};
```

In `src/engine/combat.ts`, add the imports `import { auraScripts, type RemoveMode } from "./spells/hooks.ts";`, `import { scriptNameOf, recordHasAttr, recordOf, ATTR } from "./spells/data.ts";` and `import type { Aura } from "./types.ts";`. Then replace `removeAura` and `expireAuras` with:

```ts
/**
 * The one way an aura leaves a unit (Unit::RemoveOwnedAura U l.4763–4778 → Aura::_Remove → Unit::_UnapplyAura
 * U l.4615–4709): this entry, by identity, at `at` (the step's time unless the caller knows the exact ms), with the
 * remove mode its AfterEffectRemove scripts read (AuraRemoveMode, SAD l.389–397). The maximum health it gave goes
 * with it. A refresh is not a removal (Aura::ModStackAmount SA l.1083–1113).
 */
export function removeAuraEntry(world: World, unit: Unit, aura: Aura, mode: RemoveMode, at = world.time): void {
  const index = unit.auras.indexOf(aura);
  if (index < 0) return;
  unit.auras.splice(index, 1);
  if (aura.health) { unit.maxHp -= aura.health; unit.hp = Math.min(unit.hp, unit.maxHp); }
  emit(world, { e: "aura", unit: unit.id, spell: aura.spell, on: false, source: aura.source });
  // The aura's AfterEffectRemove hooks, effect by effect (Aura::CallScriptAfterEffectRemoveHandlers SA l.2594–2610).
  const name = scriptNameOf(aura.spell);
  const hooks = name === undefined ? undefined : auraScripts[name]?.afterRemove;
  if (hooks) for (const i of Object.keys(hooks).map(Number).sort((a, b) => a - b)) hooks[i]!(world, unit, aura, mode, at);
}

/** An aura by its spell (the first entry), removed as a scripted removal (AURA_REMOVE_BY_DEFAULT). */
export function removeAura(world: World, unit: Unit, spell: number): void {
  const aura = unit.auras.find((a) => a.spell === spell);
  if (aura) removeAuraEntry(world, unit, aura, "default");
}

/** Auras run out at the step's end (a duration of Infinity never does); the spell runner removes its own at their exact ms first. */
export function expireAuras(world: World): void {
  for (const unit of inWorld(world)) for (const aura of [...unit.auras]) if (aura.until <= world.time) removeAuraEntry(world, unit, aura, "expire");
}
```

In `kill`, after `unit.cast = null;`, add:

```ts
  // Unit::RemoveAllAurasOnDeath (U l.<from Step 1>): the auras the spell runner put on it go with mode death, unless
  // they persist through death (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD). The boss modules' own auras are left as before.
  for (const aura of [...unit.auras]) {
    const record = aura.since === undefined ? undefined : recordOf(aura.spell);
    if (record && !recordHasAttr(record, ATTR.ALLOW_AURA_WHILE_DEAD)) removeAuraEntry(world, unit, aura, "death");
  }
```

Replace `U l.<from Step 1>` with the lines read.

- [ ] **Step 5: Move applyAura into auras.ts**

Create `src/engine/spells/auras.ts`. Move S1a's `applyAura` and its constants (`PERIODIC_HASTE`, `AURA_UNIQUE`, `EXTRA_INITIAL_PERIOD`) here from runner.ts, with these changes:
- the signature `applyAura(world, caster, target, spell, at, rng, opts: ApplyOptions = {}): Aura`;
- a new aura gets `since: at`;
- the amounts given replace the base points;
- the periodic counters;
- the charges;
- an aura that ran out at this ms goes through `removeAuraEntry` with mode expire.

```ts
// Auras the spell runner puts on units (stage S1b): Spell::DoSpellHitOnUnit's aura part (S l.3191–3332) with
// Aura::TryRefreshStackOrCreate (SA l.270–293) and Unit::_TryStackingOrRefreshingExistingAura (U l.4418–4472);
// an aura's charges (Aura::CalcMaxCharges SA l.1014–1024, ModCharges l.1026–1046); a cast's applied mods taken
// at its end (Player::RemoveSpellMods P l.10226–10262). Removal is combat.ts removeAuraEntry.

import type { Aura, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import type { Rng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, EFFECT, hasAttr, procOf, recordOf, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, auraKey, AURA, isAffected, OP, spellMod, type CastContext } from "./mods.ts";
import { critDoneChance } from "./rolls.ts";
import { damageDone, effectValue } from "./damage.ts";
import type { RemoveMode } from "./hooks.ts";

const f = Math.fround;

export interface ApplyOptions {
  /** The cast that applies it (its spell modifiers register there). */
  ctx?: CastContext;
  /** The cast's own amounts by effect index (CastCustomSpell's SPELLVALUE_BASE_POINT0…). */
  amounts?: Record<number, number>;
}

/** SpellInfo::GetMaxTicks (SI l.2794–2820): the duration (at most 30 s) over the first periodic damage, heal or leech effect's amplitude. */
export function maxTicks(spell: SpellInfo): number {
  const duration = Math.min(spell.cast.duration, 30_000);
  if (duration === 0) return 1;
  for (const e of spell.effects) if (e.effect === EFFECT.APPLY_AURA && (e.aura === AURA.PERIODIC_DAMAGE || e.aura === 8 || e.aura === 53 || e.aura === 227) && e.amplitude !== 0) return Math.trunc(duration / e.amplitude);
  return 6;
}

/** Aura::CalcMaxCharges (SA l.1014–1024): the proc entry's charges, else the DBC's, with the CHARGES spell mod of the caster. */
function maxCharges(caster: Unit, spell: SpellInfo): number {
  const charges = procOf(spell.id)?.charges ?? spell.procCharges;
  return Math.trunc(spellMod(spell, OP.CHARGES, charges, auraEffectsOf(caster), f));
}
```

Before writing `maxTicks`, read SI l.2794–2830. Its fall-through value (6 when no periodic effect is found) and its aura list (PERIODIC_HEAL 8, PERIODIC_LEECH 53, PERIODIC_TRIGGER_SPELL_FROM_CLIENT 227) must match the code; correct them from it.

`applyAura` itself is S1a's body with these edits:
1. At its start: `const { ctx, amounts } = opts;`.
2. The expired-entry branch becomes:

```ts
  if (index >= 0 && target.auras[index]!.until <= at) {
    // Ran out at or before this ms: gone in AzerothCore (runner.ts removes it at its exact ms; this covers a reapply in the same ms).
    removeAuraEntry(world, target, target.auras[index]!, "expire", at);
    index = -1;
  }
```

3. The new aura is `{ spell: spell.id, until: at + duration, source: caster.id, since: at }`.
4. After `held.until = at + duration;`, add:

```ts
  // The cast's amounts become the aura's base points, on a refresh too (U l.4447–4454: a refresh without them takes the DBC's).
  if (amounts) held.base = { ...amounts }; else delete held.base;
  // Charges, reset on a refresh (SA l.1104–1105).
  const charges = maxCharges(caster, spell);
  if (charges > 0) held.charges = charges; else delete held.charges;
```

5. In the periodic part:
   - the value is `effectValue(caster, spell, e, rng, ctx, amounts?.[e.i])`;
   - `held.periodic` becomes `{ amount, every, next: at + every, effect: e.i, crit, tick: 0, total: Math.trunc((duration === Infinity ? 0 : duration) / every) || 1, old: value }`.

   The value before the done bonuses is `old` (SAE l.553: `SetOldAmount(amount * stackAmount)`). AuraEffect::GetTotalTicks is maxDuration / amplitude (SAE l.7094–7108).
6. Return `held`.

Add charges and the applied-mods bookkeeping:

```ts
/** Aura::DropCharge → ModCharges(-1, mode) (SA l.1026–1046): its last charge takes it away. */
export function dropCharge(world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number): void {
  if (aura.charges === undefined) return;
  aura.charges = Math.max(0, aura.charges - 1);
  if (aura.charges === 0) removeAuraEntry(world, holder, aura, mode, at);
}

/**
 * Player::RemoveSpellMods (P l.10226–10262): each charged spell-mod aura the cast took loses a charge
 * (DropCharge(AURA_REMOVE_BY_EXPIRE)), unless it has a proc entry. Those are the proc system's (l.10240–10245):
 * Hot Streak's and Clearcasting's charges go at the cast's CAST phase (procs.ts). The cast forgets them.
 */
export function removeSpellMods(world: World, caster: Unit, ctx: CastContext, at: number): void {
  for (const key of [...ctx.applied]) {
    const aura = caster.auras.find((a) => auraKey(caster.id, a) === key);
    const record = aura && recordOf(aura.spell);
    if (!aura || !record || aura.charges === undefined || procOf(aura.spell)) continue;
    if (!record.effects.some((e) => e.aura === AURA.ADD_FLAT_MODIFIER || e.aura === AURA.ADD_PCT_MODIFIER)) continue;
    ctx.applied.splice(ctx.applied.indexOf(key), 1);
    dropCharge(world, caster, aura, "expire", at);
  }
}
```

In `src/engine/spells/runner.ts`:
- delete `applyAura` and its three constants;
- import `applyAura` from `./auras.ts`;
- `land` calls `applyAura(world, caster, target, spell, missile.lands, rng, { ctx: missile.ctx })`.

- [ ] **Step 6: The runner removes its auras at their exact ms**

In `runner.ts`, change the kinds to `const TICK = 0, EXPIRE = 1, CAST_END = 2, MISSILE = 3, QUEUE = 4, DECISION = 5;` (QUEUE is used from Task 4). Update the head comment's order to: DoT ticks, aura expiry, cast ends, missiles, the delayed queue, decisions. Then, in the loop over `inWorld(world)`, after the tick offers, add:

```ts
        // The runner's auras go at their exact ms, after the last tick of that ms (U l.3780–3790; expireAuras
        // takes the others at the step's end).
        unit.auras.forEach((held, seq) => {
          if (held.since !== undefined && held.until <= world.time) offer(held.until, EXPIRE, unit.id, seq, () => removeAuraEntry(world, unit, held, "expire", held.until));
        });
```

Import `removeAuraEntry` from `../combat.ts`. Remove the import of `emit` if runner.ts no longer uses it.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-spell-auras.test.ts tests/engine-spell-runner.test.ts tests/engine-spell-context.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

If golden changes, `expireAuras` by entry removed a different entry than by spell id somewhere in a boss module. Find the run and the unit with `node tools/golden.ts --verbose` (or print the two removals) and report it. Do not renew the hashes.

- [ ] **Step 8: Stage**

`git add src/engine/spells/hooks.ts src/engine/spells/auras.ts src/engine/combat.ts src/engine/spells/runner.ts tests/engine-spell-auras.test.ts`

---

### Task 4: The proc engine and triggered casts

AzerothCore raises proc events at four points:
- **CAST** (S l.4106–4145): once the cast has launched, before any target is hit; not for a triggered cast. The flags follow DmgClass and positivity; the hit mask is NORMAL, plus CRITICAL if any hit target crit. No damage info.
- **HIT** (S l.2771–2990), per target. Positivity is decided per target (S l.2774–2814). For a miss the damage info is NODAMAGE, with MISS in the hit mask.
- **FINISH** (S l.4456–4494): after all targets.
- **Each DoT tick** (SAE l.6436–6456): DONE_PERIODIC and TAKEN_PERIODIC, phase HIT (the default procPhase, Unit.h l.1577).

`Unit::ProcSkillsAndAuras` (U l.6590–6622) sets the spell type mask:
- MASK_ALL at CAST and FINISH;
- DAMAGE if the damage info has damage;
- NO_DMG_HEAL otherwise.

The holder's auras are checked in spell-id order (`AuraApplicationMap`, a flat_multimap, Unit.h l.679), all of them before any procs (U l.12531–12566, l.12610–12637).

A triggered cast (`CastSpell(…, true)`: TRIGGERED_FULL_MASK) has no cast time, cost, cooldown or GCD. Its harmful spells still roll hit (O l.3750–3800; `m_skipCheck` is false, S l.614), unless ALWAYS_HIT.

**Files:**
- Create: `src/engine/spells/procs.ts`, `src/engine/spells/cast.ts`, `tests/spell-helpers.ts`
- Modify: `src/engine/spells/runner.ts` (launch, land, strike, tick move to cast.ts; the queue)
- Modify: `src/engine/stream.ts` (`power`)
- Modify: `tests/engine-spell-runner.test.ts` (one synthetic effect)
- Test: `tests/engine-spell-procs.test.ts`

- [ ] **Step 1: Read what the plan's code depends on**

Read and note the lines:
- AuraEffect::HandleProc, SAE l.1308–1338: only DUMMY and PROC_TRIGGER_SPELL have a default the runner builds.
- CheckEffectProc, SAE l.1214–1305.
- SM l.887–957, CanSpellTriggerProcOnEvent.
- SA l.2241–2470, the aura side.
- `Spell::EffectEnergize`: `grep -n "void Spell::EffectEnergize" -A 60 .pb-build/src/server/game/Spells/SpellEffects.cpp`. List the special cases by spell id; none should be a kit spell, else follow it.
- SPELL_ATTR3_SUPPRESS_TARGET_PROCS: `grep -n "SUPPRESS_TARGET_PROCS" .pb-build/src/server/game/Spells/*.cpp .pb-build/src/server/game/Entities/Unit/Unit.cpp`. Decide from the code whether it stops the target's proc event. If it does not, delete the plan's `suppressTarget` line in `procHit` and say so.
- `SpellInfo::IsPositive` and `_IsPositiveEffect`: `grep -n "bool SpellInfo::_IsPositiveEffect" -A 80 .pb-build/src/server/game/Spells/SpellInfo.cpp`. The plan's rule for the kit is that a spell is positive when every effect targets the caster. Confirm it for 12536, 48108, 22959 (negative, an enemy debuff), 29077, 44450, 67545, 70753, 71601, 71600, 71605, 12654 (negative) and 55362 (negative). A spell where the rule and the code differ: follow the code and add the case.

- [ ] **Step 2: The power event**

In `src/engine/stream.ts`, after the `heal` line, add:

```ts
  /** A spell changed a unit's mana: a gain (SPELL_ENERGIZE, SPELL_PERIODIC_ENERGIZE) or, negative, a drain (Burnout). */
  | { t: number; e: "power"; source: number; unit: number; spell: number; amount: number }
```

- [ ] **Step 3: The test helpers**

Create `tests/spell-helpers.ts`:

```ts
// The spell runner's lab for the S1b tests: a Fire Mage (the premade's sheet) 30 yd from a Heroic Training Dummy
// (level 83, combat reach 2.5 as creature_model_info 27510 gives it) in a world with a boss module (for
// isAttackable), with the runner and expireAuras.

import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";

/**
 * Passive auras whose AzerothCore scripts later tasks build; a test of an earlier rule leaves them off the sheet's
 * aura list (their spell modifiers stay: only the proc candidates go).
 */
export const LATER = { ignite: 12848, empoweredFire: 31658, hotStreak: 44448, masterOfElements: 29076, burnout: 44472, moltenArmor: 43046 } as const;

export function mageSheet(without: readonly number[] = []): Sheet {
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false });
  return { ...sheet, auras: sheet.auras.filter((id) => !without.includes(id)) };
}

export function lab(decide: Decider, opts: { seed?: number; without?: readonly number[]; distance?: number } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = mageSheet(opts.without ?? []);
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: opts.distance ?? 30, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}

export const casts = (spell: number): Decider => (_w, unit) => ({ spell, target: unit.target! });
```

- [ ] **Step 4: Write the failing proc test**

Create `tests/engine-spell-procs.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { canSpellTriggerProcOnEvent, HIT, PHASE, PROC, TYPE, type ProcEvent } from "../src/engine/spells/procs.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { procOf, spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casts, lab, LATER } from "./spell-helpers.ts";

const NOT_BUILT = Object.values(LATER);
const ev = (over: Partial<ProcEvent>): ProcEvent => ({ actor: null!, target: null, typeMask: PROC.DONE_SPELL_MAGIC_DMG_CLASS_NEG, spellTypeMask: TYPE.DAMAGE,
  phase: PHASE.HIT, hitMask: HIT.CRITICAL, spell: spellInfo(42833), cast: { spell: 42833, applied: [] }, damage: 1000, at: 0, ...over });

test("Hot Streak's entry (SM l.887–957): a Fireball crit or hit yes; Pyroblast, a DoT tick, a miss no", () => {
  const p = procOf(44448)!;
  assert.ok(canSpellTriggerProcOnEvent(p, ev({})));
  assert.ok(canSpellTriggerProcOnEvent(p, ev({ hitMask: HIT.NORMAL })), "the counter sees non-crits (default hit mask)");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ spell: spellInfo(42891) })), "Pyroblast is not in the family mask");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ typeMask: PROC.DONE_PERIODIC })), "procFlags 0x10000 only");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ hitMask: HIT.MISS, spellTypeMask: TYPE.NO_DMG_HEAL, damage: 0 })), "a miss is no damage");
});

test("Arcane Concentration: Clearcasting on about 10 % of the mage's damaging hits (procChance 10)", () => {
  const { world, mage, systems } = lab(casts(42833), { without: NOT_BUILT, seed: 3 });
  run(world, 3_000_000, systems);
  const hits = eventsOf(world.events, "damage").filter((e) => e.source === mage.id && !e.tick).length;
  const procs = eventsOf(world.events, "aura").filter((e) => e.spell === 12536 && e.on).length;
  const p = 0.1, sd = Math.sqrt(hits * p * (1 - p));
  assert.ok(hits > 500, `${hits} hits`);
  assert.ok(Math.abs(procs - hits * p) < 4 * sd, `${procs} of ${hits}`);
});

test("Clearcasting makes the next cast begun after it free and goes at that cast's CAST phase (REQ_SPELLMOD, SA l.2315–2321)", () => {
  const { world, mage, systems } = lab(casts(42833), { without: NOT_BUILT });
  run(world, 1_000, systems);
  // Clearcasting while a Fireball is under way: that one began without it, so it pays and keeps it.
  castTriggered(world, mage, mage, 12536, world.time);
  const held = mage.auras.find((a) => a.spell === 12536)!;
  assert.equal(held.charges, 1);
  const before = mage.power!;
  const state = casterState(mage)!;
  run(world, state.casting!.ends - world.time + 50, systems);
  assert.ok(mage.power! < before, "the first Fireball cost mana");
  assert.ok(mage.auras.includes(held), "and did not consume Clearcasting");
  const second = state.casting!;
  assert.equal(second.cost, 0, "the next one, begun with it, costs nothing");
  run(world, second.ends - world.time + 50, systems);
  assert.ok(!mage.auras.includes(held), "consumed at its cast");
});

test("a triggered cast procs only auras that can proc from procs (SA l.2275–2286): Improved Scorch (no CAN_PROC_FROM_PROCS) ignores a triggered Scorch", () => {
  const { world, mage, dummy } = lab(() => null, { without: NOT_BUILT, seed: 9 });
  for (let i = 0; i < 100; i++) castTriggered(world, mage, dummy, 42859, 0);
  assert.ok(!dummy.auras.some((a) => a.spell === 22959));
  const cast = lab(casts(42859), { without: NOT_BUILT, seed: 9 });
  run(cast.world, 30_000, cast.systems);
  assert.ok(cast.dummy.auras.some((a) => a.spell === 22959), "cast Scorches do");
});

test("an aura whose AzerothCore script is not built is an error when it would proc", () => {
  const { world, systems } = lab(casts(42833), { without: NOT_BUILT.filter((id) => id !== LATER.hotStreak) });
  assert.throws(() => run(world, 60_000, systems), /spell_mage_hot_streak is not built/);
});
```

- [ ] **Step 5: Run it to see it fail**

Run: `node --test tests/engine-spell-procs.test.ts`
Expected: FAIL. `../src/engine/spells/procs.ts` is missing.

- [ ] **Step 6: Write procs.ts**

Create `src/engine/spells/procs.ts`:

```ts
// The proc system (stage S1b). The events come from cast.ts: a cast's CAST phase (S l.4106–4145), each target's
// HIT (S l.2771–2990), the FINISH (S l.4456–4494), each DoT tick (SAE l.6436–6456). Each is AzerothCore's
// Unit::ProcSkillsAndAuras (U l.6590–6622) → TriggerAurasProcOnEvent (U l.12574–12637): every aura of the actor,
// then of the action target, is checked (Aura::GetProcEffectMask SA l.2262–2396, with SpellMgr::
// CanSpellTriggerProcOnEvent SM l.887–957 and AuraEffect::CheckEffectProc SAE l.1214–1305) and prepared (charges,
// cooldown, SA l.2241–2260), and only then triggered (SA l.2437–2470): its AzerothCore script (hooks.ts, by
// spell_script_names' name) or its aura type's default (AuraEffect::HandleProc SAE l.1308–1338). An aura whose
// script or proc type is not built is an error, never skipped.
// The proc cooldown is world time here; AzerothCore's is the real clock (steady_clock, SA l.2216–2224), which in
// one server update is one instant: an 8 ms cooldown (Master of Elements, Burnout) stops a second proc in the same
// update there, and within 8 ms of world time here.

import type { Aura, Unit, World } from "../types.ts";
import { unitRng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, DMG_CLASS, hasAttr, procOf, recordHasAttr, recordOf, scriptNameOf, type EffectData, type ProcEntry, type SpellInfo, type SpellRecord } from "./data.ts";
import { AURA, auraEffectsOf, auraKey, isAffected, OP, passiveKey, spellMod, type CastContext } from "./mods.ts";
import { rollChance } from "./rolls.ts";
import { auraScripts, type AuraScript, type ProcCall } from "./hooks.ts";
import { castTriggered } from "./cast.ts";

const f = Math.fround;

/** ProcFlags (SMH l.106–165). */
export const PROC = {
  KILLED: 0x1, KILL: 0x2, DONE_MELEE_AUTO_ATTACK: 0x4, TAKEN_MELEE_AUTO_ATTACK: 0x8, DONE_SPELL_MELEE_DMG_CLASS: 0x10, TAKEN_SPELL_MELEE_DMG_CLASS: 0x20,
  DONE_RANGED_AUTO_ATTACK: 0x40, TAKEN_RANGED_AUTO_ATTACK: 0x80, DONE_SPELL_RANGED_DMG_CLASS: 0x100, TAKEN_SPELL_RANGED_DMG_CLASS: 0x200,
  DONE_SPELL_NONE_DMG_CLASS_POS: 0x400, TAKEN_SPELL_NONE_DMG_CLASS_POS: 0x800, DONE_SPELL_NONE_DMG_CLASS_NEG: 0x1000, TAKEN_SPELL_NONE_DMG_CLASS_NEG: 0x2000,
  DONE_SPELL_MAGIC_DMG_CLASS_POS: 0x4000, TAKEN_SPELL_MAGIC_DMG_CLASS_POS: 0x8000, DONE_SPELL_MAGIC_DMG_CLASS_NEG: 0x10000, TAKEN_SPELL_MAGIC_DMG_CLASS_NEG: 0x20000,
  DONE_PERIODIC: 0x40000, TAKEN_PERIODIC: 0x80000, TAKEN_DAMAGE: 0x100000, DONE_TRAP_ACTIVATION: 0x200000, DONE_MAINHAND_ATTACK: 0x400000,
  DONE_OFFHAND_ATTACK: 0x800000, DEATH: 0x1000000,
} as const;
const P = PROC;
const AUTO_ATTACK = P.DONE_MELEE_AUTO_ATTACK | P.TAKEN_MELEE_AUTO_ATTACK | P.DONE_RANGED_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK;
const SPELL_FLAGS = P.DONE_SPELL_MELEE_DMG_CLASS | P.TAKEN_SPELL_MELEE_DMG_CLASS | P.DONE_RANGED_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK | P.DONE_SPELL_RANGED_DMG_CLASS
  | P.TAKEN_SPELL_RANGED_DMG_CLASS | P.DONE_SPELL_NONE_DMG_CLASS_POS | P.TAKEN_SPELL_NONE_DMG_CLASS_POS | P.DONE_SPELL_NONE_DMG_CLASS_NEG | P.TAKEN_SPELL_NONE_DMG_CLASS_NEG
  | P.DONE_SPELL_MAGIC_DMG_CLASS_POS | P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS | P.DONE_SPELL_MAGIC_DMG_CLASS_NEG | P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG | P.DONE_PERIODIC
  | P.TAKEN_PERIODIC | P.DONE_TRAP_ACTIVATION;
const PERIODIC_FLAGS = P.DONE_PERIODIC | P.TAKEN_PERIODIC;
const DONE_HIT = P.DONE_MELEE_AUTO_ATTACK | P.DONE_RANGED_AUTO_ATTACK | P.DONE_SPELL_MELEE_DMG_CLASS | P.DONE_SPELL_RANGED_DMG_CLASS | P.DONE_SPELL_NONE_DMG_CLASS_POS
  | P.DONE_SPELL_NONE_DMG_CLASS_NEG | P.DONE_SPELL_MAGIC_DMG_CLASS_POS | P.DONE_SPELL_MAGIC_DMG_CLASS_NEG | P.DONE_PERIODIC | P.DONE_TRAP_ACTIVATION
  | P.DONE_MAINHAND_ATTACK | P.DONE_OFFHAND_ATTACK;
const TAKEN_HIT = P.TAKEN_MELEE_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK | P.TAKEN_SPELL_MELEE_DMG_CLASS | P.TAKEN_SPELL_RANGED_DMG_CLASS | P.TAKEN_SPELL_NONE_DMG_CLASS_POS
  | P.TAKEN_SPELL_NONE_DMG_CLASS_NEG | P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS | P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG | P.TAKEN_PERIODIC | P.TAKEN_DAMAGE;
const REQ_SPELL_PHASE = SPELL_FLAGS & DONE_HIT;

/** ProcFlagsSpellPhase, ProcFlagsSpellType, ProcFlagsHit, ProcAttributes (SMH l.214–283). */
export const PHASE = { CAST: 1, HIT: 2, FINISH: 4 } as const;
export const TYPE = { DAMAGE: 1, HEAL: 2, NO_DMG_HEAL: 4, ALL: 7 } as const;
export const HIT = { NORMAL: 0x1, CRITICAL: 0x2, MISS: 0x4, FULL_RESIST: 0x8, ABSORB: 0x400, INTERNAL_DOT: 0x1000000 } as const;
const ATTR_P = { REQ_EXP_OR_HONOR: 0x1, TRIGGERED_CAN_PROC: 0x2, REQ_MANA_COST: 0x4, REQ_SPELLMOD: 0x8, USE_STACKS_FOR_CHARGES: 0x10, REDUCE_PROC_60: 0x80 } as const;

/** One proc event as an aura sees it (ProcEventInfo): for the actor's auras or for the action target's (typeMask). */
export interface ProcEvent {
  actor: Unit;
  /** The action target (GetActionTarget, GetProcTarget), or null (CAST, FINISH). */
  target: Unit | null;
  typeMask: number; spellTypeMask: number; phase: number; hitMask: number;
  /** ProcEventInfo::GetSpellInfo: the cast's spell, or the ticking aura's. */
  spell: SpellInfo;
  /** ProcEventInfo::GetProcSpell: the cast, or null for a DoT tick. */
  cast: CastContext | null;
  /** DamageInfo::GetDamage, or null without damage info (CAST, FINISH). */
  damage: number | null;
  at: number;
}

/** SpellMgr::CanSpellTriggerProcOnEvent (SM l.887–957). */
export function canSpellTriggerProcOnEvent(entry: ProcEntry, ev: ProcEvent): boolean {
  if (!(ev.typeMask & entry.procFlags)) return false;
  if (entry.attributes & ATTR_P.REQ_EXP_OR_HONOR) throw new Error("PROC_ATTR_REQ_EXP_OR_HONOR is not built (no S1 aura has it)");
  if ((entry.attributes & ATTR_P.REQ_MANA_COST) && !ev.spell.cast.manaCost && !ev.spell.cast.manaCostPct) return false;
  if (ev.typeMask & (P.KILLED | P.KILL | P.DEATH)) return true;
  if (entry.schoolMask && !(ev.spell.school & entry.schoolMask)) return false;
  if ((ev.typeMask & SPELL_FLAGS) && !isAffected(ev.spell, entry.family, entry.familyMask)) return false;
  if ((ev.typeMask & (SPELL_FLAGS | PERIODIC_FLAGS)) && entry.spellTypeMask && !(ev.spellTypeMask & entry.spellTypeMask)) return false;
  if ((ev.typeMask & REQ_SPELL_PHASE) && !(ev.phase & entry.spellPhaseMask)) return false;
  if ((ev.typeMask & TAKEN_HIT) || ((ev.typeMask & DONE_HIT) && (!(ev.phase & PHASE.CAST) || entry.hitMask))) {
    const hitMask = entry.hitMask || ((ev.typeMask & TAKEN_HIT) ? HIT.NORMAL | HIT.CRITICAL : HIT.NORMAL | HIT.CRITICAL | HIT.ABSORB);
    if (!(ev.hitMask & hitMask)) return false;
  }
  return true;
}

/** An aura that may proc: a held aura, or a passive one of the sheet (its holder is its caster). */
export interface Candidate { holder: Unit; spell: number; record: SpellRecord; held: Aura | null; key: string; entry: ProcEntry; caster: Unit }

/** The holder's auras with a proc entry, in spell-id order (Unit.h l.679), passive ones before held ones of one id. */
export function candidatesOf(world: World, holder: Unit): Candidate[] {
  const out: Candidate[] = [];
  for (const spell of holder.sheet?.auras ?? []) {
    const record = recordOf(spell), entry = record && procOf(spell);
    if (record && entry) out.push({ holder, spell, record, held: null, key: passiveKey(spell), entry, caster: holder });
  }
  for (const held of holder.auras) {
    const record = recordOf(held.spell), entry = record && procOf(held.spell);
    if (record && entry) out.push({ holder, spell: held.spell, record, held, key: auraKey(holder.id, held), entry, caster: world.units[held.source] ?? holder });
  }
  return out.sort((a, b) => a.spell - b.spell);
}

/** The aura's AzerothCore script, if it has one; an error when it has one that is not built. */
export function scriptOf(spell: number): AuraScript | undefined {
  const name = scriptNameOf(spell);
  if (name === undefined) return undefined;
  const script = auraScripts[name];
  if (!script) throw new Error(`aura ${spell}: its AzerothCore script ${name} is not built (src/engine/spells/scripts/)`);
  return script;
}

const cooldownStore = (c: Candidate): Record<number, number> => ((c.holder.ai.procCooldown ??= {}) as Record<number, number>);
const cooldownOf = (c: Candidate): number => (c.held ? c.held.procCooldown ?? -Infinity : cooldownStore(c)[c.spell] ?? -Infinity);
function setCooldown(c: Candidate, until: number): void { if (c.held) c.held.procCooldown = until; else cooldownStore(c)[c.spell] = until; }

function callOf(world: World, c: Candidate, ev: ProcEvent): ProcCall {
  return {
    world, holder: c.holder, spell: c.spell, record: c.record, held: c.held, ev,
    amount: (i) => {
      if (c.held) return (c.held.base?.[i] ?? c.record.effects.find((e) => e.i === i)?.points ?? 0) * (c.held.stacks ?? 1);
      return c.holder.sheet?.auraEffects.find((e) => e.spell === c.spell && e.i === i)?.amount ?? 0;
    },
  };
}

/** AuraEffect::CheckEffectProc's aura-type part (SAE l.1220–1302). */
function checkEffectProc(c: Candidate, e: EffectData, ev: ProcEvent): boolean {
  switch (e.aura) {
    case 5: case 7: case 12: case 26: case 56: case 77: case 117: case 96: case 74:
      throw new Error(`aura ${c.spell} effect ${e.i}: the proc check of aura type ${e.aura} is not built`);
    case AURA.MOD_CASTING_SPEED_NOT_STACK: return (ev.cast?.castTime ?? 0) > 0;
    // As the code reads (SAE l.1260–1266): it needs both a flat and a percentage cost.
    case AURA.MOD_POWER_COST_SCHOOL: case AURA.MOD_POWER_COST_SCHOOL_PCT: return (ev.spell.school & e.misc) !== 0 && !!ev.spell.cast.manaCost && !!ev.spell.cast.manaCostPct;
    case AURA.MOD_DAMAGE_FROM_CASTER: return c.held?.source === ev.actor.id;
    case AURA.PROC_TRIGGER_SPELL: case 231: {
      const trig = recordOf(e.trigger);
      if (trig?.effects.some((x) => x.effect === 19)) throw new Error(`aura ${c.spell}: extra attacks are not built`);
      return true;
    }
    default: return true;
  }
}

/** Aura::CalcProcChance (SA l.2398–2435). */
function procChance(c: Candidate, ev: ProcEvent): number {
  if (c.entry.ppm) throw new Error(`aura ${c.spell}: procs per minute are not built`);
  let chance = spellMod(c.record, OP.CHANCE_OF_SUCCESS, f(c.entry.chance), auraEffectsOf(c.caster), f);
  if ((c.entry.attributes & ATTR_P.REDUCE_PROC_60) && ev.actor.level > 60) chance = Math.max(0, f(f(1 - f((ev.actor.level - 60) / 30)) * chance));
  return chance;
}

/** Aura::GetProcEffectMask (SA l.2262–2396): the effects that proc, or 0. */
function procEffectMask(world: World, c: Candidate, ev: ProcEvent): number {
  const { entry, record } = c;
  if (ev.cast) {
    if (ev.cast.triggeredBy === c.spell) return 0;
    if (ev.cast.triggered && !recordHasAttr(record, ATTR.CAN_PROC_FROM_PROCS) && !(entry.attributes & ATTR_P.TRIGGERED_CAN_PROC)
        && !(ev.typeMask & AUTO_ATTACK) && !(ev.typeMask & (P.KILL | P.KILLED | P.DEATH)) && !hasAttr(ev.spell, ATTR.NOT_A_PROC)) return 0;
  }
  if (record.effects.some((e) => e.aura === 16)) throw new Error(`aura ${c.spell}: stealth procs are not built`);
  if (c.held?.charges === 0) return 0;
  if (cooldownOf(c) > ev.at) return 0;
  if (!canSpellTriggerProcOnEvent(entry, ev)) return 0;
  if ((entry.attributes & ATTR_P.REQ_SPELLMOD) && (c.held?.charges !== undefined || (entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES)))
    if (!ev.cast || !ev.cast.applied.includes(c.key)) return 0;
  const script = scriptOf(c.spell);
  if (script?.checkProc && !script.checkProc(callOf(world, c, ev))) return 0;
  let mask = 0;
  for (const e of record.effects)
    if (AURA_EFFECTS.has(e.effect) && e.aura && !(entry.disableEffects & (1 << e.i)) && checkEffectProc(c, e, ev)) mask |= 1 << e.i;
  if (!mask) return 0;
  if (!c.held && record.itemClass !== -1) throw new Error(`aura ${c.spell}: the equipment check of a passive item aura (SA l.2349–2387) is not built`);
  return rollChance(unitRng(world, c.holder), procChance(c, ev)) ? mask : 0;
}

/** HandleProcTriggerSpellAuraProc (SAE l.6935–6950) for DUMMY and PROC_TRIGGER_SPELL; nothing for the rest that AzerothCore leaves alone. */
function defaultProc(world: World, c: Candidate, e: EffectData, ev: ProcEvent): void {
  switch (e.aura) {
    case AURA.DUMMY: case AURA.PROC_TRIGGER_SPELL:
      if (!e.trigger || !recordOf(e.trigger)) return;
      castTriggered(world, c.holder, c.holder === ev.actor ? ev.target : ev.actor, e.trigger, ev.at, { triggeredBy: c.spell });
      return;
    case 5: case 7: case 12: case 26: case 56: case 43: case 223: case 225: case 231:
      throw new Error(`aura ${c.spell} effect ${e.i}: the proc of aura type ${e.aura} is not built`);
    default:
  }
}

/** One holder's auras for one event: checked and prepared, all before any triggers (U l.12531–12566). */
function prepare(world: World, holder: Unit, ev: ProcEvent): [number, Candidate][] {
  const out: [number, Candidate][] = [];
  for (const c of candidatesOf(world, holder)) {
    const mask = procEffectMask(world, c, ev);
    if (!mask) {
      if (recordHasAttr(c.record, ATTR.PROC_COOLDOWN_ON_FAILURE)) setCooldown(c, ev.at + c.entry.cooldown);
      continue;
    }
    // Aura::PrepareProcToTrigger (SA l.2241–2260): one charge, and the cooldown.
    if (c.held?.charges && !hasAttr(ev.spell, ATTR.DO_NOT_CONSUME_RESOURCES)) c.held.charges--;
    setCooldown(c, ev.at + c.entry.cooldown);
    out.push([mask, c]);
  }
  return out;
}

/** Aura::TriggerProcOnEvent and ConsumeProcCharges (SA l.2437–2470). */
function trigger(world: World, mask: number, c: Candidate, ev: ProcEvent): void {
  if (c.held && !c.holder.auras.includes(c.held)) return;
  const script = scriptOf(c.spell), call = callOf(world, c, ev);
  if (script?.proc?.(call) !== "prevent")
    for (const e of c.record.effects) {
      if (!(mask & (1 << e.i))) continue;
      if (script?.effectProc?.[e.i]?.(call) === "prevent") continue;
      defaultProc(world, c, e, ev);
    }
  if (c.entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES) throw new Error(`aura ${c.spell}: stacks as charges are not built`);
  if (c.held?.charges === 0 && c.holder.auras.includes(c.held)) removeAuraEntry(world, c.holder, c.held, "default", ev.at);
}

/** Unit::TriggerAurasProcOnEvent (U l.12574–12608): the actor's auras, then the action target's. */
function raise(world: World, actorEv: ProcEvent, targetEv: ProcEvent | null): void {
  const mine = prepare(world, actorEv.actor, actorEv);
  const theirs = targetEv && targetEv.typeMask && targetEv.target ? prepare(world, targetEv.target, targetEv) : [];
  for (const [mask, c] of mine) trigger(world, mask, c, actorEv);
  for (const [mask, c] of theirs) trigger(world, mask, c, targetEv!);
}

/** Positivity of the kit's spells (SpellInfo::IsPositive, Step 1): every effect on the caster. */
export const isPositiveSpell = (spell: SpellInfo): boolean => spell.effects.every((e) => e.target === 1);

/** The done and taken flags by damage class and positivity (S l.2789–2814). */
function classFlags(spell: SpellInfo, positive: boolean): [number, number] {
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC) return positive ? [P.DONE_SPELL_MAGIC_DMG_CLASS_POS, P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS] : [P.DONE_SPELL_MAGIC_DMG_CLASS_NEG, P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG];
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return positive ? [P.DONE_SPELL_NONE_DMG_CLASS_POS, P.TAKEN_SPELL_NONE_DMG_CLASS_POS] : [P.DONE_SPELL_NONE_DMG_CLASS_NEG, P.TAKEN_SPELL_NONE_DMG_CLASS_NEG];
  throw new Error(`spell ${spell.id}: procs of melee and ranged spells are not built`);
}

/** The CAST phase (S l.4106–4145): after the launch, not for a triggered cast; NORMAL, + CRITICAL if a hit target crit. */
export function procCast(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, crit: boolean, at: number): void {
  if (ctx.triggered) return;
  raise(world, { actor: caster, target: null, typeMask: classFlags(spell, isPositiveSpell(spell))[0], spellTypeMask: TYPE.ALL, phase: PHASE.CAST,
    hitMask: HIT.NORMAL | (crit ? HIT.CRITICAL : 0), spell, cast: ctx, damage: null, at }, null);
}

/** The FINISH phase (S l.4456–4494): after all targets. */
export function procFinish(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, crit: boolean, at: number): void {
  raise(world, { actor: caster, target: null, typeMask: classFlags(spell, isPositiveSpell(spell))[0], spellTypeMask: TYPE.ALL, phase: PHASE.FINISH,
    hitMask: HIT.NORMAL | (crit ? HIT.CRITICAL : 0), spell, cast: ctx, damage: null, at }, null);
}

/**
 * The HIT phase for one target (S l.2771–2990): positive when it did no damage and every effect is positive
 * (S l.2774–2787); the damage info's hit mask (U l.195–255: MISS, else CRITICAL or NORMAL); DAMAGE when it dealt
 * damage, else NO_DMG_HEAL (U l.6613–6617). A spell with SUPPRESS_CASTER_PROCS raises nothing (S l.2703).
 */
export function procHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, r: { damage: number; crit: boolean; miss: boolean }, at: number): void {
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS)) return;
  const [done, taken] = classFlags(spell, r.damage <= 0 && isPositiveSpell(spell));
  const base = { actor: caster, target, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: r.miss ? HIT.MISS : r.crit ? HIT.CRITICAL : HIT.NORMAL, spell, cast: ctx, damage: r.damage, at };
  const suppressTarget = hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS);
  raise(world, { ...base, typeMask: done }, suppressTarget ? null : { ...base, typeMask: taken | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) });
}

/** A DoT's tick (SAE l.6436–6456): DONE_PERIODIC and TAKEN_PERIODIC, phase HIT, INTERNAL_DOT with CRITICAL or NORMAL when it dealt damage. */
export function procPeriodic(world: World, caster: Unit, holder: Unit, spell: SpellInfo, r: { damage: number; crit: boolean }, at: number): void {
  const base = { actor: caster, target: holder, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: HIT.INTERNAL_DOT | (r.damage > 0 ? (r.crit ? HIT.CRITICAL : HIT.NORMAL) : 0), spell, cast: null, damage: r.damage, at };
  raise(world, { ...base, typeMask: P.DONE_PERIODIC }, { ...base, typeMask: P.TAKEN_PERIODIC | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) });
}
```

`cast.ts` and `procs.ts` import each other's functions. Both are `export function` declarations, which ES modules bind before either file runs, and neither file calls the other's function at load. Write this as a comment at the head of both files.

- [ ] **Step 7: Write cast.ts**

Create `src/engine/spells/cast.ts`. Move from runner.ts: `isMoving`, `distSq`, `inRange`, `travelTime`, `checkEffects`, `launch`, `land`, `strike` and `tick`, with the changes below. Import from them in runner.ts.

```ts
// A cast from its end to its targets (stage S1, moved out of runner.ts in S1b so that procs and scripts can use it):
// - launch: Spell::_cast from the targets on (S l.4012–4130) with HandleLaunchPhase (S l.8617–8770), then the CAST
//   phase procs (S l.4106–4145); a missile's applied mods are taken at once (S l.4161–4166);
// - land and hitTarget: Spell::DoAllEffectOnTarget (S l.2623–3090) with DoSpellHitOnUnit (S l.3091–3340) and the HIT
//   procs, then the FINISH procs (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716);
// - castTriggered: Unit::CastSpell with TRIGGERED_FULL_MASK (SpellDefines.h l.158), cast and hit at once
//   (Spell::prepare S l.3801–3803, handle_immediate S l.4239–4308);
// - queueCast: a cast on the caster's event queue (Unit::m_Events);
// - tick: AuraEffect::HandlePeriodicDamageAurasTick (SAE l.6307–6457) with its procs.
// cast.ts and procs.ts import each other's functions: both are function declarations, bound before either file runs.

import type { Aura, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { unitRng, type Rng } from "../rng.ts";
import { addThreat, dealDamage } from "../combat.ts";
import { isAttackable } from "../units.ts";
import { EFFECT, scriptNameOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, AURA, OP, type CastContext } from "./mods.ts";
import { critChance, missChance, rollChance, rollMiss, rollResist } from "./rolls.ts";
import { cooldownOf, critDamage, damageDone, damageTaken, effectValue, threatOf } from "./damage.ts";
import { applyAura, removeSpellMods } from "./auras.ts";
import { isPositiveSpell, procCast, procFinish, procHit, procPeriodic } from "./procs.ts";
import { spellScripts } from "./hooks.ts";
import { casterState, type CasterState, type Missile } from "./state.ts";

const f = Math.fround;
```

Then the moved functions:
- `isMoving`, `distSq`, `inRange` (with `ctx`), `travelTime`: exported, unchanged.
- `checkEffects`: exported, and it reads two tables, so later tasks add to them:

```ts
/** The effect types the runner builds (S1b: + ENERGIZE, TRIGGER_SPELL; POWER_BURN through its script). */
export const EFFECTS_BUILT: Set<number> = new Set([EFFECT.SCHOOL_DAMAGE, EFFECT.APPLY_AURA, EFFECT.ENERGIZE, EFFECT.POWER_BURN, EFFECT.TRIGGER_SPELL]);
/** The aura types an applied aura may have; each is read where its rule is (S1b Task 5 adds the buffs'). */
export const AURAS_BUILT: Set<number> = new Set([AURA.PERIODIC_DAMAGE, AURA.DUMMY, AURA.ADD_FLAT_MODIFIER, AURA.ADD_PCT_MODIFIER, AURA.MOD_ATTACKER_SPELL_CRIT_CHANCE]);

/** The effects the runner builds; anything else is an error (enableCaster checks the kit, every cast its spell). */
export function checkEffects(spell: SpellInfo): void {
  for (const e of spell.effects) {
    if (EFFECTS_BUILT.has(e.effect) && (e.effect !== EFFECT.APPLY_AURA || AURAS_BUILT.has(e.aura))) continue;
    throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} aura ${e.aura} is not built in the runner`);
  }
}
```

The targets of a cast, a hit, and the launch's damage:

```ts
/** The units a spell's effects take (Spell::SelectSpellTargets): the caster (TARGET_UNIT_CASTER 1), or the explicit target (6, 25). Task 8 adds areas. */
export function effectTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo): Unit[] {
  const kinds = new Set(spell.effects.map((e) => e.target));
  if (kinds.size === 1 && kinds.has(1)) return [caster];
  if ([...kinds].every((k) => k === 6 || k === 25)) {
    if (!explicit) throw new Error(`spell ${spell.id}: a target spell cast without a target`);
    return [explicit];
  }
  throw new Error(`spell ${spell.id}: implicit targets ${[...kinds].join(", ")} are not built`);
}

/** A target as the launch left it (Spell::TargetInfo): its hit roll, damage after done and taken, crit roll. */
export interface TargetHit { unit: Unit; miss: boolean; damage: number; crit: boolean }

/** HandleLaunchPhase for one hit target (S l.8696–8770): each school-damage effect's value, done and taken, summed; then the crit roll. */
function launchDamage(caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, rng: Rng, amounts?: Record<number, number>): { damage: number; crit: boolean } {
  let damage = 0;
  for (const e of spell.effects) {
    if (e.effect !== EFFECT.SCHOOL_DAMAGE || !target.alive) continue;
    const done = damageDone(caster, target, spell, e.i, Math.max(0, effectValue(caster, spell, e, rng, ctx, amounts?.[e.i])), "direct", 1, ctx);
    damage += damageTaken(caster, target, spell, done, "direct");
  }
  const crit = spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE) && rollChance(rng, critChance(caster, target, spell, ctx));
  return { damage, crit };
}
```

`launch` is S1a's with three changes:
- the hit roll only for a harmful spell at another unit (`const miss = !isPositiveSpell(spell) && target !== caster && rollMiss(rng, missChance(caster, target, spell, ctx))`; positive spells and the caster itself never miss, O l.3700–3705);
- the launch damage from `launchDamage`;
- these two lines between the cooldown and pushing the missile:

```ts
  // The CAST phase (S l.4106–4145), before any target is hit; then a missile's mods are taken (S l.4161–4166).
  procCast(world, caster, spell, ctx, !miss && crit, at);
  if (spell.cast.speed > 0) removeSpellMods(world, caster, ctx, at);
```

`land`:

```ts
/** A missile's arrival (S l.2623–3090), its FINISH (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716). */
export function land(world: World, caster: Unit, state: CasterState, missile: Missile): void {
  const spell = spellInfo(missile.spell);
  state.log.push({ spell: spell.id, launched: missile.launched, landed: missile.lands, miss: missile.miss });
  hitTarget(world, caster, spell, missile.ctx, { unit: world.units[missile.target]!, miss: missile.miss, damage: missile.damage, crit: missile.crit }, missile.lands);
  procFinish(world, caster, spell, missile.ctx, !missile.miss && missile.crit, missile.lands);
  removeSpellMods(world, caster, missile.ctx, missile.lands);
}

/**
 * One target's part (DoAllEffectOnTarget S l.2623–3090): a dead target takes nothing (S l.2663); a miss sends its
 * miss and its HIT procs; else the aura (DoSpellHitOnUnit S l.3191–3332), each effect's hit handler, the damage
 * (crit bonus, resist, dealt, threat), then the HIT procs with the damage dealt (S l.2964–2968).
 */
export function hitTarget(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, t: TargetHit, at: number, amounts?: Record<number, number>): void {
  const target = t.unit;
  if (!target.alive) return;
  if (t.miss) {
    emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id });
    procHit(world, caster, target, spell, ctx, { damage: 0, crit: false, miss: true }, at);
    return;
  }
  const rng = unitRng(world, caster);
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA)) applyAura(world, caster, auraHolder(caster, target, spell), spell, at, rng, { ctx, ...(amounts ? { amounts } : {}) });
  for (const e of spell.effects) effectHit(world, caster, target, spell, e, at, rng, ctx, amounts);
  let dealt = 0;
  if (t.damage > 0) {
    const damage = t.crit ? critDamage(caster, target, spell, t.damage, ctx) : t.damage;
    const resisted = rollResist(rng, damage, caster.level, target.level, 0);
    dealt = damage - resisted;
    strike(world, caster, target, spell, dealt, { ...(t.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) }, ctx);
  }
  procHit(world, caster, target, spell, ctx, { damage: dealt, crit: t.damage > 0 && t.crit, miss: false }, at);
}

/** Where a spell's aura goes: its aura effects' one target type (the caster for 1, else the target). */
function auraHolder(caster: Unit, target: Unit, spell: SpellInfo): Unit {
  const kinds = new Set(spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA).map((e) => e.target));
  if (kinds.size !== 1) throw new Error(`spell ${spell.id}: aura effects on different targets are not built`);
  return kinds.has(1) ? caster : target;
}

/** An effect's hit handler (Spell::HandleEffects, HIT_TARGET): its SpellScript's OnEffectHitTarget first. */
function effectHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number, rng: Rng, ctx: CastContext, amounts?: Record<number, number>): void {
  if (e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === EFFECT.APPLY_AURA) return;
  const unit = e.target === 1 ? caster : target;
  const value = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  const name = scriptNameOf(spell.id);
  if (name !== undefined && spellScripts[name]?.effectHitTarget?.[e.i]?.(world, caster, unit, spell, value, at) === "prevent") return;
  switch (e.effect) {
    case EFFECT.ENERGIZE: {
      // Spell::EffectEnergize (SpellEffects.cpp, Step 1): mana only in S1b.
      if (e.misc !== 0) throw new Error(`spell ${spell.id}: energize of power ${e.misc} is not built`);
      const before = unit.power ?? 0;
      unit.power = Math.min(unit.maxPower ?? 0, before + Math.max(0, value));
      if (unit.power !== before) emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount: unit.power - before });
      return;
    }
    case EFFECT.TRIGGER_SPELL:
      // Spell::EffectTriggerSpell: the effect's target casts nothing; the caster casts the trigger, triggered, at it.
      castTriggered(world, caster, unit, e.trigger, at);
      return;
    default:
      throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} has no hit handler in the runner (its script would be ${name ?? "none"})`);
  }
}
```

Before writing the TRIGGER_SPELL case, read `Spell::EffectTriggerSpell`: `grep -n "void Spell::EffectTriggerSpell" -A 60 .pb-build/src/server/game/Spells/SpellEffects.cpp`. Confirm who casts the trigger and at whom, and correct the case to the code.

`strike` gets `ctx?: CastContext` and passes it to `threatOf`.

`tick(world, caster, holder, held)` is S1a's. After `strike`, add:

```ts
  p.tick = (p.tick ?? 0) + 1;
  procPeriodic(world, caster, holder, spell, { damage: damage - resisted, crit }, held.periodic!.next - held.periodic!.every);
```

Also move the `damage <= 0` early return below the tick count, so a tick of nothing still counts as a tick; it still raises its procs with damage 0. The `at` of a tick is the tick's own ms: the loop advanced `next` before calling.

Triggered casts and the queue:

```ts
export interface TriggerOptions { amounts?: Record<number, number>; triggeredBy?: number }

/**
 * Unit::CastSpell(target, spell, TRIGGERED_FULL_MASK) (SpellDefines.h l.142–158): no cast time, cost, cooldown or
 * GCD; cast at once (S l.3801–3803) and each target hit at once (handle_immediate S l.4239–4308). A harmful spell
 * rolls hit on each enemy (O l.3750–3800), unless ALWAYS_HIT. No CAST phase procs (S l.4135); HIT and FINISH as any cast.
 */
export function castTriggered(world: World, caster: Unit, explicit: Unit | null, id: number, at: number, opts: TriggerOptions = {}): void {
  const spell = spellInfo(id);
  checkEffects(spell);
  if (spell.cast.speed > 0) throw new Error(`spell ${id}: a triggered spell with a travel time is not built`);
  const ctx: CastContext = { spell: id, applied: [], triggered: true, ...(opts.triggeredBy !== undefined ? { triggeredBy: opts.triggeredBy } : {}) };
  const rng = unitRng(world, caster);
  const targets = effectTargets(world, caster, explicit, spell);
  emit(world, { e: "spell", unit: caster.id, spell: id, target: targets[0]?.id ?? null });
  const positive = isPositiveSpell(spell);
  const hits: TargetHit[] = targets.map((unit) => {
    const miss = !positive && unit !== caster && rollMiss(rng, missChance(caster, unit, spell, ctx));
    return { unit, miss, ...(miss ? { damage: 0, crit: false } : launchDamage(caster, unit, spell, ctx, rng, opts.amounts)) };
  });
  for (const hit of hits) hitTarget(world, caster, spell, ctx, hit, at, opts.amounts);
  procFinish(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  removeSpellMods(world, caster, ctx, at);
}

/** A cast on the caster's event queue (Unit::m_Events), run by the runner at its exact ms. */
export function queueCast(caster: Unit, item: { at: number; spell: number; target: number; amounts?: Record<number, number>; triggeredBy?: number }): void {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} queues spell ${item.spell} but is not a caster (enableCaster)`);
  state.queue.push(item);
}
```

The `(…) as const` spreads and the `Aura` import may need small type fixes. Fix them as tsc asks, without changing behaviour.

- [ ] **Step 8: The runner's queue**

In `runner.ts`, add to the per-unit offers, after the missiles:

```ts
        state.queue.forEach((item, seq) => offer(item.at, QUEUE, unit.id, seq, () => {
          state.queue.splice(seq, 1);
          const target = world.units[item.target];
          if (target) castTriggered(world, unit, target, item.spell, item.at, { ...(item.amounts ? { amounts: item.amounts } : {}), ...(item.triggeredBy !== undefined ? { triggeredBy: item.triggeredBy } : {}) });
        }));
```

At the top of `runner.ts`, add the import `import "./scripts/mage.ts";`. It loads the mage's scripts into the hooks tables; Task 6 creates the file, so until then create it with only its head comment:

```ts
// The Fire Mage's AzerothCore scripts (stage S1b), from .pb-build/src/server/scripts/Spells/spell_mage.cpp, registered
// by their spell_script_names names into hooks.ts. Each cites its class and lines.
export {};
```

Also change S1a's runner test `enableCaster checks the whole kit`: its synthetic unbuilt effect is 64, which S1b builds. Use `effect: 77` (SPELL_EFFECT_SCRIPT_EFFECT), and change the regex to `/effect 77 aura 0 is not built in the runner/`. The rule is unchanged.

- [ ] **Step 9: Run the tests**

Run: `node --test tests/engine-spell-procs.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

If a gear proc throws in the Arcane Concentration test (Dislodged Foreign Object's 71601 has PERIODIC_TRIGGER_SPELL, built in Task 5), add `71602, 71606` to that test's `without` until Task 5, and note it.

If the Clearcasting rate is far off, print the proc events: the chance must be the DBC's 10, and every damaging Fireball HIT must raise one event. A miss raises one too, with NO_DMG_HEAL.

- [ ] **Step 10: Stage**

`git add src/engine/spells/procs.ts src/engine/spells/cast.ts src/engine/spells/runner.ts src/engine/spells/scripts/mage.ts src/engine/stream.ts tests/spell-helpers.ts tests/engine-spell-procs.test.ts tests/engine-spell-runner.test.ts`

---

### Task 5: Held buffs: stacks, spell power, haste, periodic triggers

The triggered buffs of the Fire Mage's gear and set bonus:

| Spell | What it does | Where it comes from |
| --- | --- | --- |
| 71605 Siphoned Power | +1074 spell power for 20 s, MOD_DAMAGE_DONE 13 | Phylactery of the Nameless Lich, on DoT ticks |
| 71601 Surge of Power | 20 s; its TRIGGER_SPELL effect gives 71600 at once, its PERIODIC_TRIGGER_SPELL every 2 s | Dislodged Foreign Object, at the CAST of a harmful spell |
| 71600 Surging Power | +105 spell power per stack, up to 10, duration −1 | 71601 |
| 70753 Pushing the Limit | 12 % cast speed for 5 s, MOD_CASTING_SPEED_NOT_STACK 65 | the T10 2P bonus, Task 7 |

AzerothCore has no code or link that removes 71600 when 71601 ends:
- `grep -rn 71600` finds nothing in `game/` or `scripts/`;
- `spell_linked_spell` and `spell_script_names` have no row for it.

On the reference server its stacks therefore stay. This task builds what the code does and the night report names it as a question for the owner.

**Files:**
- Modify: `src/engine/spells/cast.ts` (`AURAS_BUILT`, `tick`'s kinds), `src/engine/spells/auras.ts` (stacks, periodic kinds), `src/engine/spells/damage.ts` (`castSpeedOf`, `spellPowerShare`), `src/engine/spells/runner.ts` (the tick offer)
- Test: `tests/engine-spell-buffs.test.ts`

- [ ] **Step 1: Read the rules**

Read and note:
- **The stack rule.** `Aura::ModStackAmount`, SA l.1083–1113, and `SetStackAmount`, SA l.1048–1078: the amount times stacks, and the refresh of timers and charges on an increase.
- **The haste rule.** `AuraEffect::HandleModCastingSpeed`, SAE l.4770–4792, and `Unit::ApplyCastTimePercentMod`, U l.13153–13163. Check `ApplyPercentModFloatVar`'s operation in `Object.h` or `Unit.h` (`grep -rn "ApplyPercentModFloatVar" .pb-build/src/server/game/Entities/Object/*.h`).
  - Then check 70753's spell group: `docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" acore_world -e "SELECT * FROM spell_group WHERE spell_id IN (70753); SELECT * FROM spell_group_stack_rules" 2>/dev/null'`. If 70753 is in an exclusive group, only the highest of the group counts (`GetHighestExclusiveSameEffectSpellGroupValue`); build that, citing its lines.
- **The periodic trigger.** `AuraEffect::HandlePeriodicTriggerSpellAuraTick`: read SAE l.6032 to its end and find the generic cast at the bottom (who casts, at whom).
- **Health ticks.** `AuraEffect::HandleObsModHealthAuraTick`: `grep -n "void AuraEffect::HandleObsModHealthAuraTick" -A 30 …SpellAuraEffects.cpp`.
- **Spell power.** `Unit::SpellBaseDamageBonusDone`, U l.8847–8880. The held MOD_DAMAGE_DONE auras of the school count when the aura's spell needs no item (EquippedItemClass −1, no inventory type).

- [ ] **Step 2: Write the failing buff test**

Create `tests/engine-spell-buffs.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { castSpeedOf, castTimeOf, spellPowerShare } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { lab, LATER } from "./spell-helpers.ts";

const NOT_BUILT = Object.values(LATER);

test("Siphoned Power 71605: +1074 spell power for 20 s, in Fireball's spell power share (U l.8847–8856)", () => {
  const { world, mage, systems } = lab(() => null, { without: NOT_BUILT });
  const before = spellPowerShare(mage, spellInfo(42833), 0, "direct");
  castTriggered(world, mage, mage, 71605, 0);
  const coefficient = before / Math.trunc(mage.sheet!.spellPower);
  assert.ok(Math.abs(spellPowerShare(mage, spellInfo(42833), 0, "direct") - before - 1074 * coefficient) <= 1);
  run(world, 20_050, systems);
  assert.equal(spellPowerShare(mage, spellInfo(42833), 0, "direct"), before);
});

test("Surge of Power 71601: Surging Power at once and every 2 s, up to 10 stacks of 105; it stays after 20 s (no link in AzerothCore)", () => {
  const { world, mage, systems } = lab(() => null, { without: NOT_BUILT });
  castTriggered(world, mage, mage, 71601, 0);
  assert.equal(mage.auras.find((a) => a.spell === 71600)?.stacks ?? 1, 1);
  run(world, 18_050, systems);
  assert.equal(mage.auras.find((a) => a.spell === 71600)!.stacks, 10);
  run(world, 10_000, systems);
  assert.ok(!mage.auras.some((a) => a.spell === 71601), "Surge of Power ended");
  assert.equal(mage.auras.find((a) => a.spell === 71600)!.stacks, 10, "Surging Power did not");
});

test("Pushing the Limit 70753: cast speed × 100 / 112 for 5 s (U l.13153–13163)", () => {
  const { world, mage, systems } = lab(() => null, { without: NOT_BUILT });
  const speed = castSpeedOf(mage), time = castTimeOf(mage, spellInfo(42833));
  castTriggered(world, mage, mage, 70753, 0);
  assert.ok(Math.abs(castSpeedOf(mage) - Math.fround(speed * Math.fround(100 / 112))) < 1e-6);
  assert.ok(castTimeOf(mage, spellInfo(42833)) < time);
  run(world, 5_050, systems);
  assert.equal(castTimeOf(mage, spellInfo(42833)), time);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-buffs.test.ts`
Expected: FAIL with `spell 71605 effect 0: effect 6 aura 13 is not built in the runner`.

- [ ] **Step 4: Build the buffs**

1. **cast.ts.** Add `AURA.MOD_DAMAGE_DONE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL, AURA.MOD_CASTING_SPEED_NOT_STACK, AURA.MOD_DAMAGE_PERCENT_DONE, AURA.MOD_HEALING_DONE` to `AURAS_BUILT`. Comment MOD_HEALING_DONE as "read by nobody until healing (S4); it changes no damage".

2. **auras.ts, stacks.** Replace S1a's throw for stacking auras:

```ts
  // Stacks (Aura::ModStackAmount SA l.1083–1113): a reapply adds one, up to StackAmount; the timers and charges
  // refresh; amounts are the base times stacks (mods.ts auraEffectsOf).
  const stackMax = spell.cast.stackAmount;
```

After `held` is found or made, set `if (stackMax >= 2) held.stacks = Math.min(stackMax, index >= 0 ? (held.stacks ?? 1) + 1 : 1);`. Emit the aura event with `stacks` on every change of a stacking aura: on a new one, as now; on a refresh that raised the stacks, `emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id, stacks: held.stacks })`.

3. **auras.ts, periodic kinds.**
   - Change `periodic` (S1a: the PERIODIC_DAMAGE effects) to the periodic aura effects of the kinds the runner ticks: `[AURA.PERIODIC_DAMAGE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL]`.
   - Keep the error for more than one, except that a second periodic effect becomes `held.periodicAlso` (an array of the same shape, added to `Aura` in types.ts with the doc "further periodic effects, each on its own timer (AuraEffect::Update SAE l.926–954)").
   - For OBS_MOD_POWER, an amplitude of 0 is 1000 (SAE l.606–609).
   - Set `kind: e.aura` on every periodic object that is not PERIODIC_DAMAGE.
   - The amount of a non-damage kind is `effectValue(…)`: no done bonus. Only PERIODIC_DAMAGE takes SpellDamageBonusDone (SAE l.556–575).

4. **cast.ts, tick kinds.** `tick(world, caster, holder, held, p)` takes the periodic object and dispatches on `p.kind ?? AURA.PERIODIC_DAMAGE`:

```ts
  switch (p.kind ?? AURA.PERIODIC_DAMAGE) {
    case AURA.PERIODIC_DAMAGE: damageTick(world, caster, holder, held, p); return;          // S1a's body, with its procs
    case AURA.OBS_MOD_POWER: {
      // HandleObsModPowerAuraTick (SAE l.6810–6842): max(amount, 0) × max mana / 100, as uint32.
      p.tick = (p.tick ?? 0) + 1;
      const max = holder.maxPower ?? 0;
      if (!holder.alive || !max) return;
      const gain = Math.trunc((Math.max(p.amount, 0) * max) / 100), before = holder.power ?? 0;
      holder.power = Math.min(max, before + gain);
      if (holder.power !== before) emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount: holder.power - before });
      return;
    }
    case AURA.OBS_MOD_HEALTH: {
      p.tick = (p.tick ?? 0) + 1;
      // HandleObsModHealthAuraTick (Step 1): a share of max health; Evocation's is 0 (its glyph is not worn).
      if (p.amount !== 0) throw new Error(`aura ${held.spell}: health ticks are not built`);
      return;
    }
    case AURA.PERIODIC_TRIGGER_SPELL: {
      p.tick = (p.tick ?? 0) + 1;
      const e = spellInfo(held.spell).effects.find((x) => x.i === p.effect)!;
      // The generic cast of HandlePeriodicTriggerSpellAuraTick (Step 1): triggered, by the aura's caster, at its holder.
      castTriggered(world, caster, holder, e.trigger, p.next - p.every, { triggeredBy: held.spell });
      return;
    }
  }
```

   Rename S1a's tick body to `damageTick`. In `runner.ts`, offer each of `held.periodic` and `held.periodicAlso`. Each offer calls `tick(world, world.units[held.source]!, unit, held, p)` after `p.next += p.every`. The S1a guards (a positive interval; `p.next <= held.until`) apply to each.

   A tick past the total ticks never comes (AuraEffect::Update SAE l.930–938: `m_tickNumber + 1 > totalTicks` stops it). Add `&& (p.total === undefined || (p.tick ?? 0) < p.total)` to the offer's condition, so an infinite aura with a set total behaves too.

5. **damage.ts, spell power.** In `spellPowerShare`, replace the `power` line with:

```ts
  // SpellBaseDamageBonusDone (U l.8847–8856): the sheet's spell power holds the passive auras; the MOD_DAMAGE_DONE
  // auras held in the fight add theirs for the spell's school, when they need no item.
  const held = caster.auras.length === 0 ? 0 : auraSum({ ...caster, sheet: undefined }, AURA.MOD_DAMAGE_DONE, (e) => (e.misc & spell.school) !== 0 && e.itemClass === -1);
  const power = Math.trunc(caster.sheet?.spellPower ?? 0) + held;
```

   The inventory-type mask is not exported; the kit's buffs have none (Step 1 confirms). If one has, export it and add the test.

6. **damage.ts, haste.** Replace `castSpeedOf` with:

```ts
/**
 * The cast speed (UNIT_MOD_CAST_SPEED) as a float: from 1.0f, each haste source applies `amount *= 100.0f /
 * (100.0f + v)` (ApplyCastTimePercentMod U l.13153–13163). The sheet's total spell haste is one step; each
 * MOD_CASTING_SPEED_NOT_STACK aura held in the fight is another (HandleModCastingSpeed SAE l.4770–4792); an amount of
 * 1000 or more is instant casting (SetInstantCast, not built: an error).
 */
export function castSpeedOf(unit: Unit): number {
  let speed = f(100 / f(100 + f(unit.sheet?.spellHaste ?? 0)));
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    for (const e of record?.effects ?? []) {
      if (e.aura !== AURA.MOD_CASTING_SPEED_NOT_STACK) continue;
      const v = (aura.base?.[e.i] ?? e.points) * (aura.stacks ?? 1);
      if (v >= 1000) throw new Error(`aura ${aura.spell}: instant casting (SetInstantCast) is not built`);
      speed = v > 0 ? f(speed * f(100 / f(100 + v))) : f(speed * f(f(100 - v) / 100));
    }
  }
  return speed;
}
```

   Check the negative branch against `ApplyPercentModFloatVar`, which you read in Step 1. Import `recordOf` from `./data.ts`. Add the spell-group rule if Step 1 found 70753 in an exclusive group.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-spell-buffs.test.ts tests/engine-spell-procs.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

If Task 4's Arcane Concentration test carried `71602, 71606` in `without`, take them out now. It must still pass, with the trinkets procing.

- [ ] **Step 6: Stage**

`git add src/engine/types.ts src/engine/spells/cast.ts src/engine/spells/auras.ts src/engine/spells/damage.ts src/engine/spells/runner.ts tests/engine-spell-buffs.test.ts tests/engine-spell-procs.test.ts`

---

### Task 6: Ignite with AzerothCore's munching, and Empowered Fire

How Ignite works on the reference server:
- **The proc.** `spell_mage_ignite` (MAGE l.709–763) procs on a fire crit's HIT or a periodic crit. Its row −11119 has school 4 and hit mask CRITICAL; its procFlags 0x50000 are DONE_MAGIC_NEG and DONE_PERIODIC. It ignores Molten Armor's damage (SpellFamilyFlags[1] & 0x8).
- **The amount.** `int32(CalculatePct(damage, 8 × rank) / GetMaxTicks)` (l.748–750). The damage is the damage info's: dealt after the partial resist, before the dummy's own hook. Rank 5 gives 40 % over 2 ticks (12654: 4 s, 2 s amplitude).
- **The rest of a running Ignite** is added at the proc, not at the apply: `oldAmount × max(totalTicks − tickNumber, 0) / totalTicks` in int32 (U l.15935–15946).
- **The delay.** The cast waits on the actor's event queue for 400 ms (`AuraMunchingQueue`, U l.15896–15933 and l.15957–15959, MunchingBlizzlike.Enabled = 1, worldserver.conf.dist l.4806). It is cast with TRIGGERED_FULL_MASK without NO_PERIODIC_RESET (l.15951–15952): the refresh restarts the tick timer.
- **Munching.** Two crits within 400 ms both take the rest of the same old Ignite; the second application replaces the first.
- **The DoT 12654.** SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS: for a DoT, `ValidateAttribute6SpellDamageMods` admits no done-percent aura (SI l.1655–1677). It has class NONE and no `spell_bonus_data` row, so no spell power either (U l.8681–8686). Its amount is the cast's base points.
  - Its ticks still take the target's taken modifiers: `SpellDamageBonusTaken` U l.8710–8722 does not read SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS.
  - They take partial resists: U l.2359 skips only binary spells and SPELL_ATTR4_NO_CAST_LOG 0x1, and 12654 has neither.

`spell_mage_empowered_fire` (MAGE l.1086–1122): each Ignite tick (row −31656) gives 2 % of base mana (67545 effect 0) through 67545.

**Files:**
- Modify: `src/engine/spells/scripts/mage.ts`, `src/engine/spells/damage.ts` (SPELL_ATTR6)
- Test: `tests/engine-spell-ignite.test.ts`

- [ ] **Step 1: Read the damage-done paths of a class-NONE DoT**

Read U l.8536–8710 and SI l.1655–1677 again. Check two things:
- the order `SpellPctDamageModsDone` → `DoneTotalMod` (U l.8563) → the early return for class NONE without a bonus row (U l.8681–8686);
- that every done-percent filter (U l.8235–8290) calls `ValidateAttribute6SpellDamageMods`.

Then read `Unit::SpellDamageBonusTaken` from l.8710 to its end. Note the taken steps the runner's `damageTaken` builds and whether any of them reads SPELL_ATTR4.

- [ ] **Step 2: Write the failing Ignite test**

Create `tests/engine-spell-ignite.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { procHit } from "../src/engine/spells/procs.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab, LATER } from "./spell-helpers.ts";

const IGNITE = 12654;
// Hot Streak, Master of Elements and Burnout come in Task 7; Molten Armor's check too.
const without = [LATER.hotStreak, LATER.masterOfElements, LATER.burnout, LATER.moltenArmor];
const crit = (w: ReturnType<typeof lab>, damage: number, at: number) =>
  procHit(w.world, w.mage, w.dummy, spellInfo(42833), { spell: 42833, applied: [] }, { damage, crit: true, miss: false }, at);
/** Each Ignite tick before resist (amount + resisted) and its step time. */
const ticks = (w: ReturnType<typeof lab>) => eventsOf(w.world.events, "damage").filter((e) => e.spell === IGNITE).map((e) => ({ t: e.t, value: e.amount + (e.resisted ?? 0) }));

test("a crit of 10 000: Ignite 400 ms later, two ticks of int32(10 000 × 40 / 100 / 2) = 2000 (MAGE l.744–756)", () => {
  const w = lab(() => null, { without });
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);
  run(w.world, 6_000, w.systems);
  assert.ok(eventsOf(w.world.events, "aura").some((e) => e.spell === IGNITE && e.on && e.t === 1_400));
  assert.deepEqual(ticks(w), [{ t: 3_400, value: 2_000 }, { t: 5_400, value: 2_000 }]);
});

test("a second crit adds the unticked rest of the running Ignite, taken at the proc (U l.15935–15946)", () => {
  const w = lab(() => null, { without });
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);          // 2000 per tick from 1400: ticks at 3400 (and 5400)
  run(w.world, 3_000, w.systems);  // to 4000: one tick done
  crit(w, 5_000, 4_000);           // 1000 + 2000 × (2 − 1) / 2 = 2000, applied at 4400, timer restarted
  run(w.world, 6_000, w.systems);
  assert.deepEqual(ticks(w), [{ t: 3_400, value: 2_000 }, { t: 6_400, value: 2_000 }, { t: 8_400, value: 2_000 }]);
});

test("munching: two crits within 400 ms take the same old Ignite; the second replaces the first", () => {
  const w = lab(() => null, { without });
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);
  crit(w, 10_000, 1_000);          // the same ms: both see no running Ignite
  run(w.world, 6_000, w.systems);
  assert.deepEqual(ticks(w), [{ t: 3_400, value: 2_000 }, { t: 5_400, value: 2_000 }], "4000 in all, not 8000");
});

test("Ignite takes no spell power and no done modifiers (SPELL_ATTR6 on a DoT, SI l.1655–1677)", () => {
  const w = lab(() => null, { without });
  crit(w, 1_234, 0);
  run(w.world, 5_000, w.systems);
  assert.deepEqual(ticks(w).map((x) => x.value), [Math.trunc(Math.trunc(Math.fround(Math.fround(1_234 * 40) / 100)) / 2), Math.trunc(Math.trunc(Math.fround(Math.fround(1_234 * 40) / 100)) / 2)]);
});

test("Empowered Fire: each Ignite tick gives int32(base mana × 2 / 100) mana (MAGE l.1106–1115)", () => {
  const w = lab(() => null, { without });
  w.mage.power = 1_000;
  crit(w, 10_000, 0);
  run(w.world, 5_000, w.systems);
  const gains = eventsOf(w.world.events, "power").filter((e) => e.spell === 67545).map((e) => e.amount);
  assert.deepEqual(gains, [Math.trunc(Math.fround(Math.fround(w.mage.sheet!.baseMana * 2) / 100)), Math.trunc(Math.fround(Math.fround(w.mage.sheet!.baseMana * 2) / 100))]);
});
```

The tick times are step times: the aura is applied at 1400 and ticks at 3400 and 5400, all multiples of 50.

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-ignite.test.ts`
Expected: FAIL with `its AzerothCore script spell_mage_ignite is not built`.

- [ ] **Step 4: SPELL_ATTR6 in damage done**

In `damage.ts`:
1. Give `pctDone` a fourth parameter `kind: "direct" | "dot"`. Add the attribute filter to both of its aura loops:

```ts
/**
 * SpellInfo::ValidateAttribute6SpellDamageMods (SI l.1655–1677): without SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS every
 * done mod counts; with it a DoT takes none (l.1675–1676). A direct spell with it would need the aura's item, which
 * the runner does not carry: an error (no S1 spell is one).
 */
function validateAttribute6(spell: SpellInfo, kind: "direct" | "dot"): boolean {
  if (!hasAttr(spell, ATTR.IGNORE_CASTER_DAMAGE_MODIFIERS)) return true;
  if (spell.id === 70890 || spell.id === 51460) throw new Error(`spell ${spell.id}: its special case of SI l.1662–1670 is not built`);
  if (kind === "dot") return false;
  throw new Error(`spell ${spell.id}: SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS on a direct spell is not built`);
}
```

   In `pctDone`, `auraProductF(caster, AURA.MOD_DAMAGE_PERCENT_DONE, (e) => (e.misc & spell.school) !== 0 && validateAttribute6(spell, kind))`, and add `&& validateAttribute6(spell, kind)` to Molten Fury's condition (U l.8279–8280).
2. In `damageDone`, delete the throw for SPELL_ATTR6 and pass `kind` to `pctDone`. Update the doc comment: the attribute filters the done-percent auras (and skips the flat versus bonuses, which the runner does not build).

- [ ] **Step 5: Ignite's and Empowered Fire's scripts**

Replace `src/engine/spells/scripts/mage.ts` with:

```ts
// The Fire Mage's AzerothCore scripts (stage S1b), from .pb-build/src/server/scripts/Spells/spell_mage.cpp (MAGE),
// registered by their spell_script_names names into hooks.ts. Each cites its class and lines.

import { castTriggered, queueCast } from "../cast.ts";
import { spellInfo } from "../data.ts";
import { maxTicks } from "../auras.ts";
import { auraScripts } from "../hooks.ts";

const f = Math.fround;
/** CalculatePct (Util.h l.52–55): T(base × float(pct) / 100.0f), here truncated to an integer T. */
const pctOf = (base: number, pct: number): number => Math.trunc(f(f(base * pct) / 100));

const IGNITE = 12654, EMPOWERED_FIRE_PROC = 67545;

// -11119 Ignite (MAGE l.709–763).
auraScripts["spell_mage_ignite"] = {
  // DoCheckProc (l.718–742): an actor and a proc target, a damage info with a spell, not Molten Armor's damage.
  checkProc: (c) => c.ev.target !== null && c.ev.damage !== null && !(c.ev.spell.familyFlags[1] & 0x8),
  effectProc: {
    0: (c) => {
      // HandleProc (l.744–756): 8 % per rank of the damage over Ignite's ticks…
      const rank = c.record.talentRank;
      if (!rank) throw new Error(`Ignite ${c.spell} has no talent rank`);
      const target = c.ev.target!, actor = c.ev.actor;
      let amount = Math.trunc(pctOf(c.ev.damage!, 8 * rank) / maxTicks(spellInfo(IGNITE)));
      // …then Unit::CastDelayedSpellWithPeriodicAmount (U l.15935–15960): the unticked rest of the actor's running
      // Ignite (effect 0) is added now; the cast waits 400 ms on the actor's queue (MunchingBlizzlike).
      const running = target.auras.find((a) => a.spell === IGNITE && a.source === actor.id && a.periodic?.effect === 0 && a.periodic.total);
      if (running) {
        const p = running.periodic!;
        amount += Math.trunc((p.old! * Math.max(p.total! - (p.tick ?? 0), 0)) / p.total!);
      }
      if (target === actor) castTriggered(c.world, actor, target, IGNITE, c.ev.at, { amounts: { 0: amount } });
      else queueCast(actor, { at: c.ev.at + 400, spell: IGNITE, target: target.id, amounts: { 0: amount } });
      return "prevent";
    },
  },
};

// -31656 Empowered Fire (MAGE l.1086–1122): on Ignite's ticks, 2 % of base mana (67545 effect 0's value).
auraScripts["spell_mage_empowered_fire"] = {
  checkProc: (c) => c.ev.spell.id === IGNITE,
  effectProc: {
    0: (c) => {
      const percent = spellInfo(EMPOWERED_FIRE_PROC).effects[0]!.points;
      const mana = pctOf(c.holder.sheet!.baseMana, percent);
      castTriggered(c.world, c.holder, c.holder, EMPOWERED_FIRE_PROC, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};
```

`p.old` is the per-tick amount before done bonuses times stacks (SAE l.553), set by `applyAura`. With SPELL_ATTR6 it equals the amount.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-spell-ignite.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

If a tick shows less than the expected value with `resisted` set, the expectation already adds `resisted` back. If the value itself is off, print the aura's `periodic`.
- `old` must be the base points;
- `total` must be 2;
- the second test's refresh must reset `tick` to 0 and `next` to apply + 2000.

- [ ] **Step 7: Stage**

`git add src/engine/spells/scripts/mage.ts src/engine/spells/damage.ts tests/engine-spell-ignite.test.ts`

---

### Task 7: Hot Streak with the T10 2P bonus, Improved Scorch, Master of Elements, Burnout, Clearcasting, Molten Armor's check

What each script does:
- **Hot Streak** (`spell_mage_hot_streak`, MAGE l.1263–1303). It counts the HIT events of its spells: row −44445, masks 19 / 69632 (Fireball, Fire Blast, Scorch, Frostfire Bolt, Living Bomb's explosion).
  - The events are the DAMAGE type with the default hit mask. A miss deals no damage, so it neither counts nor resets.
  - A non-crit resets the count. A second crit in a row resets it and, at the talent's chance (effect 0, 100 at rank 3), casts 48108.
- **Hot Streak's buff 48108.** Its CASTING_TIME −100 % for Pyroblast makes Pyroblast instant. It is consumed at the CAST phase of a Pyroblast that registered it: row phase 1, attributes REQ_SPELLMOD, charges 1. 48108 has no COST mod: the instant Pyroblast still costs mana (Spell.dbc 48108, effect 0 only).
  - `spell_mage_gen_extra_effects` (l.1124–1172) casts 70753 Pushing the Limit when the caster wears the T10 2P (70752), on the consumption.
- **Improved Scorch** (−11095) has no script: its PROC_TRIGGER_SPELL casts 22959 at the target on every Scorch hit. 22959 is a harmful triggered spell and rolls hit itself (O l.3750–3800).
- **Master of Elements** (l.821–880): on a fire or frost crit, 30 % of the spell's base cost (ManaCost + CalculatePct(base mana, ManaCostPercentage)) through 29077. Living Bomb's explosion uses Living Bomb's cost of its rank. Cooldown 8 ms.
- **Burnout** (l.209–258): on a crit, 5 % of the spell's cost as `CalcPowerCost` computes it now (with the cast's mods) is drained through 44450. Its SpellScript `spell_mage_burnout_trigger` takes the mana off. Cooldown 8 ms.
- **Clearcasting** (l.1550–1573): Missile Barrage has priority for Arcane Missiles.
- **Molten Armor** (l.160–186): its check, built so that Task 10's validation knows it. It never procs in S1b: TAKEN_* flags only.

**Files:**
- Modify: `src/engine/spells/scripts/mage.ts`
- Test: `tests/engine-spell-fire-procs.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-spell-fire-procs.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { procHit } from "../src/engine/spells/procs.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casts, lab, LATER } from "./spell-helpers.ts";

type Lab = ReturnType<typeof lab>;
const hit = (w: Lab, spell: number, r: { crit?: boolean; miss?: boolean }, at: number) =>
  procHit(w.world, w.mage, w.dummy, spellInfo(spell), { spell, applied: [] }, { damage: r.miss ? 0 : 1000, crit: !!r.crit, miss: !!r.miss }, at);
const hasHotStreak = (w: Lab) => w.mage.auras.some((a) => a.spell === 48108);

test("Hot Streak: two crits in a row of its spells; a non-crit resets; a miss does not; Pyroblast does not count (MAGE l.1272–1294)", () => {
  // Master of Elements and Burnout stay off here: their mana is tested below.
  const a = lab(() => null, { without: [LATER.masterOfElements, LATER.burnout] });
  hit(a, 42833, { crit: true }, 0); hit(a, 42833, { crit: true }, 10);
  assert.ok(hasHotStreak(a));
  const b = lab(() => null, { without: [LATER.masterOfElements, LATER.burnout] });
  hit(b, 42833, { crit: true }, 0); hit(b, 42873, {}, 10); hit(b, 42859, { crit: true }, 20);
  assert.ok(!hasHotStreak(b), "reset by the non-crit");
  const c = lab(() => null, { without: [LATER.masterOfElements, LATER.burnout] });
  hit(c, 42833, { crit: true }, 0); hit(c, 42833, { miss: true }, 10); hit(c, 42833, { crit: true }, 20);
  assert.ok(hasHotStreak(c), "a miss is no damage event: the count goes on");
  const d = lab(() => null, { without: [LATER.masterOfElements, LATER.burnout] });
  hit(d, 42833, { crit: true }, 0); hit(d, 42891, { crit: true }, 10);
  assert.ok(!hasHotStreak(d));
  hit(d, 42833, { crit: true }, 20);
  assert.ok(hasHotStreak(d), "the Pyroblast between did not count");
});

test("the instant Pyroblast consumes Hot Streak at its cast and gives Pushing the Limit (T10 2P, MAGE l.1158–1165)", () => {
  const w = lab(casts(42891), { without: [LATER.masterOfElements, LATER.burnout] });
  castTriggered(w.world, w.mage, w.mage, 48108, 0);
  run(w.world, 50, w.systems);
  assert.ok(!hasHotStreak(w));
  assert.ok(w.mage.auras.some((a) => a.spell === 70753));
  assert.equal(eventsOf(w.world.events, "cast").length, 0, "no cast bar: instant");
  assert.equal(casterState(w.mage)!.log.length + casterState(w.mage)!.missiles.length, 1);
});

test("a Pyroblast begun before Hot Streak came does not consume it (REQ_SPELLMOD); the next, begun with it, does at once", () => {
  const w = lab(casts(42891), { without: [LATER.masterOfElements, LATER.burnout] });
  run(w.world, 100, w.systems);
  const first = casterState(w.mage)!.casting!;
  castTriggered(w.world, w.mage, w.mage, 48108, w.world.time);
  run(w.world, first.ends - w.world.time + 50, w.systems);
  const pyros = eventsOf(w.world.events, "spell").filter((e) => e.spell === 42891);
  assert.equal(pyros.length, 2, "the first at its end, the second at once");
  const off = eventsOf(w.world.events, "aura").find((e) => e.spell === 48108 && !e.on)!;
  assert.equal(off.t, pyros[1]!.t, "consumed by the second, at its cast");
  assert.equal(eventsOf(w.world.events, "cast").filter((e) => e.spell === 42891).length, 1, "only the first had a cast bar");
});

test("Improved Scorch: Scorch puts 22959 on the target (+5 % spell crit taken), unless the debuff's own hit roll misses", () => {
  const w = lab(casts(42859), { without: [LATER.masterOfElements, LATER.burnout], seed: 4 });
  const before = critChance(w.mage, w.dummy, spellInfo(42833));
  run(w.world, 60_000, w.systems);
  assert.ok(w.dummy.auras.some((a) => a.spell === 22959));
  assert.ok(Math.abs(critChance(w.mage, w.dummy, spellInfo(42833)) - before - 5) < 1e-4);
});

test("Master of Elements: a fire crit gives back 30 % of the spell's base cost (MAGE l.841–867)", () => {
  const w = lab(() => null, { without: [LATER.burnout] });
  w.mage.power = 1_000;
  hit(w, 42833, { crit: true }, 0);
  const s = spellInfo(42833);
  const base = s.cast.manaCost + Math.trunc(Math.fround(Math.fround(w.mage.sheet!.baseMana * s.cast.manaCostPct) / 100));
  const back = eventsOf(w.world.events, "power").find((e) => e.spell === 29077)!;
  assert.equal(back.amount, Math.trunc(Math.fround(Math.fround(base * 30) / 100)));
});

test("Burnout: a crit drains 5 % of the spell's cost (MAGE l.222–231, l.244–252); its cooldown stops a second within 8 ms", () => {
  const w = lab(() => null, { without: [LATER.masterOfElements] });
  w.mage.power = 10_000;
  hit(w, 42833, { crit: true }, 0);
  hit(w, 42833, { crit: true }, 5);
  const drains = eventsOf(w.world.events, "power").filter((e) => e.spell === 44450);
  assert.deepEqual(drains.map((e) => e.amount), [-Math.trunc(Math.fround(Math.fround(powerCostOf(w.mage, spellInfo(42833)) * 5) / 100))]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-spell-fire-procs.test.ts`
Expected: FAIL with `spell_mage_hot_streak is not built`.

- [ ] **Step 3: The scripts**

Append to `src/engine/spells/scripts/mage.ts` (add the imports `powerCostOf` from `../damage.ts`, `rollChance` from `../rolls.ts`, `unitRng` from `../../rng.ts`, `emit` from `../../world.ts`, `chainOf`, `rankOf` from `../data.ts`, `spellScripts` from `../hooks.ts`, `HIT` from `../procs.ts`, and `type Unit` from `../../types.ts`):

```ts
const HOT_STREAK_PROC = 48108, T8_4P = 64869, T10_2P = 70752, T10_2P_EFFECT = 70753, MISSILE_BARRAGE_PROC = 44401;
const MOE_ENERGIZE = 29077, BURNOUT_TRIGGER = 44450, LIVING_BOMB_R1 = 44457, ICON_LIVING_BOMB = 3000;

/** Unit::HasAura over the sheet's passive auras and the auras held. */
const holds = (unit: Unit, spell: number): boolean => (unit.sheet?.auras ?? []).includes(spell) || unit.auras.some((a) => a.spell === spell);
/** An AuraScript's own members (_critStreak), per holder and aura: plain data on the unit. */
const scriptState = (unit: Unit): Record<string, number> => ((unit.ai.scripts ??= {}) as Record<string, number>);

// -44445 Hot Streak (MAGE l.1263–1303): two crits in a row of its spells give 48108 at the talent's chance.
auraScripts["spell_mage_hot_streak"] = {
  effectProc: {
    0: (c) => {
      const state = scriptState(c.holder), key = `hotStreak:${c.spell}`;
      if (!(c.ev.hitMask & HIT.CRITICAL)) { state[key] = 0; return "prevent"; }
      state[key] = (state[key] ?? 0) + 1;
      if (state[key]! >= 2) {
        state[key] = 0;
        if (rollChance(unitRng(c.world, c.holder), c.amount(0))) castTriggered(c.world, c.holder, c.holder, HOT_STREAK_PROC, c.ev.at, { triggeredBy: c.spell });
      }
      return "prevent";
    },
  },
};

// 48108 Hot Streak, 57761 Fireball! (MAGE l.1124–1172): the T8 4P keeps the proc; the T10 2P adds Pushing the Limit on its use.
auraScripts["spell_mage_gen_extra_effects"] = {
  checkProc: (c) => {
    if (holds(c.ev.actor, T8_4P)) throw new Error("the T8 4P bonus (MAGE l.1137–1150) is not built: no S1 kit wears it");
    return true;
  },
  proc: (c) => { if (holds(c.ev.actor, T10_2P)) castTriggered(c.world, c.ev.actor, c.ev.actor, T10_2P_EFFECT, c.ev.at); },
};

// 12536 Clearcasting (MAGE l.1550–1573): Missile Barrage has priority for Arcane Missiles.
auraScripts["spell_mage_clearcasting"] = {
  checkProc: (c) => !(c.ev.spell.family === 3 && (c.ev.spell.familyFlags[0] & 0x800) && holds(c.holder, MISSILE_BARRAGE_PROC)),
};

// -29074 Master of Elements (MAGE l.821–880): 30 % of the spell's base cost back on a crit.
auraScripts["spell_mage_master_of_elements"] = {
  checkProc: (c) => c.ev.damage !== null,
  effectProc: {
    0: (c) => {
      let spell = c.ev.spell;
      // Living Bomb's explosion costs nothing: Living Bomb's own cost of the same rank (l.849–856).
      if (spell.family === 3 && spell.icon === ICON_LIVING_BOMB && !spell.cast.manaCost && !spell.cast.manaCostPct) {
        const id = chainOf(LIVING_BOMB_R1)[rankOf(spell.id) - 1];
        if (id === undefined) return "prevent";
        spell = spellInfo(id);
      }
      let mana = spell.cast.manaCost + pctOf(c.holder.sheet!.baseMana, spell.cast.manaCostPct);
      mana = pctOf(mana, c.amount(0));
      if (mana > 0) castTriggered(c.world, c.holder, c.holder, MOE_ENERGIZE, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -44449 Burnout (MAGE l.209–238): 5 % of the spell's cost (CalcPowerCost now, with the cast's mods) drained on a crit.
auraScripts["spell_mage_burnout"] = {
  checkProc: () => true,
  effectProc: {
    1: (c) => {
      const mana = pctOf(Math.trunc(powerCostOf(c.holder, c.ev.spell, c.ev.cast ?? undefined)), c.amount(1));
      castTriggered(c.world, c.holder, c.holder, BURNOUT_TRIGGER, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -44450 Burnout's trigger (MAGE l.240–258): its POWER_BURN (SIC l.1112–1115) takes the mana off, no damage.
spellScripts["spell_mage_burnout_trigger"] = {
  effectHitTarget: {
    0: (world, caster, target, spell, value) => {
      const before = target.power ?? 0;
      target.power = Math.max(0, before - value);
      if (target.power !== before) emit(world, { e: "power", source: caster.id, unit: target.id, spell: spell.id, amount: target.power - before });
      return "prevent";
    },
  },
};

// -30482 Molten Armor (MAGE l.160–186): on melee hits always; on spells only with Molten Shields (rank × 50 %).
auraScripts["spell_mage_molten_armor"] = {
  checkProc: (c) => {
    if (c.ev.typeMask & 0x8) return true;
    if (!c.ev.target) return false;
    throw new Error("Molten Armor's spell case (Molten Shields, MAGE l.177–179) is not built: the runner raises no taken spell events on players yet");
  },
};
```

Check `pctOf`'s type rule against each call before running: CalculatePct keeps the type of its base.
- `mana = CalculatePct(mana, aurEff->GetAmount())` has an int32 base: truncate.
- `CalculatePct(GetCreateMana(), ManaCostPercentage)` has a uint32 base: truncate.

Both are what `pctOf` does.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-spell-fire-procs.test.ts tests/engine-spell-procs.test.ts tests/engine-spell-ignite.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

- In the S1b tests, take `LATER.hotStreak`, `masterOfElements` and `burnout` out of the `without` lists where the test no longer needs it off. Task 4's last test then loses its subject: change it to an aura with a script that is still not built, such as Focus Magic 54646 put on the mage as a held aura (`spell_mage_focus_magic`), and keep the rule.
- If the instant Pyroblast test sees a cast bar, `castTimeOf` did not see 48108. The aura must be held before the decision, and `startCast` must pass `ctx`.

- [ ] **Step 5: Stage**

`git add src/engine/spells/scripts/mage.ts tests/engine-spell-fire-procs.test.ts tests/engine-spell-procs.test.ts tests/engine-spell-ignite.test.ts`

---

### Task 8: Living Bomb's explosion

`spell_mage_living_bomb` (MAGE l.765–792) acts after the removal of effect 1 (DUMMY, amount 55362). The caster casts the amount's spell at the holder, triggered with TRIGGERED_DONT_ENTER_COMBAT, on removal by EXPIRE or ENEMY_SPELL only: not on death, cancel or default. A refresh is no removal (Task 3).

The explosion 55362:
- **Targets.** TARGET_DEST_TARGET_ENEMY 53 with TARGET_UNIT_DEST_AREA_ENEMY 16 and radius 10 (SpellRadius 13). It hits every enemy whose exact distance to the target's position is at most 10 + the unit's combat reach, for a player's spell against creatures (S l.9502–9519).
- **Rolls.** Each target rolls hit and crit.
- **Procs.** It procs Hot Streak, Ignite, Master of Elements (with Living Bomb's cost), Burnout (cost 0) and Arcane Concentration: each of them has SPELL_ATTR3_CAN_PROC_FROM_PROCS. It suppresses its targets' procs (SIC l.1078–1084).

**Files:**
- Modify: `src/engine/spells/cast.ts` (`effectTargets`), `src/engine/spells/scripts/mage.ts`
- Test: `tests/engine-spell-living-bomb.test.ts`

- [ ] **Step 1: Read the area search**

Read `Spell::SelectImplicitAreaTargets` (S l.1341 on) and `WorldObjectSpellAreaTargetCheck` (S l.9482–9576). Confirm two things:
- the centre is the destination, the target's position for TARGET_DEST_TARGET_ENEMY;
- the effective range adds the target's combat reach for a player caster against a creature (l.9506–9511).

Then check MaxAffectedTargets: 55362 must have 0 (the exported `maxTargets`). A positive value is a random pick (`Acore::Containers::RandomResize`), which the runner does not build.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-spell-living-bomb.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { removeAuraEntry, kill } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab } from "./spell-helpers.ts";
import type { Decider } from "../src/engine/spells/runner.ts";

const once = (spell: number, times = 1): Decider => { let n = 0; return (_w, unit) => (n++ < times ? { spell, target: unit.target! } : null); };
const explosions = (w: ReturnType<typeof lab>) => eventsOf(w.world.events, "spell").filter((e) => e.spell === 55362);

test("Living Bomb explodes when it runs out, at that ms, after its last tick (MAGE l.776–786)", () => {
  const w = lab(once(55360));
  run(w.world, 20_000, w.systems);
  const landed = casterState(w.mage)!.log[0]!;
  assert.ok(!landed.miss, "seed 1 hits");
  assert.equal(explosions(w).length, 1);
  const off = w.world.events.findIndex((e) => e.e === "aura" && !e.on && e.spell === 55360);
  const boom = w.world.events.indexOf(explosions(w)[0]!);
  assert.ok(off < boom && w.world.events[boom]!.t === Math.ceil((landed.landed + 12_000) / 50) * 50);
});

test("on dispel it explodes; on death, and on a refresh, it does not", () => {
  const a = lab(once(55360));
  run(a.world, 3_000, a.systems);
  removeAuraEntry(a.world, a.dummy, a.dummy.auras.find((x) => x.spell === 55360)!, "enemySpell");
  assert.equal(explosions(a).length, 1);
  const b = lab(once(55360));
  run(b.world, 3_000, b.systems);
  kill(b.world, b.dummy);
  assert.equal(explosions(b).length, 0);
  // Two casts a GCD apart: the first's expiry (about 12 s) passes without an explosion, the second's brings one.
  const c = lab(once(55360, 2));
  run(c.world, 1_000, c.systems);
  run(c.world, casterState(c.mage)!.log.filter((x) => !x.miss).at(-1)!.landed + 11_900 - c.world.time, c.systems);
  assert.equal(explosions(c).length, 0, "the second cast refreshed the first");
  run(c.world, 1_000, c.systems);
  assert.equal(explosions(c).length, 1);
});

test("the explosion hits every enemy within 10 yd + its combat reach of the target (S l.9506–9519)", () => {
  const w = lab(once(55360));
  const near = addUnit(w.world, { kind: "boss", name: "Near", level: 83, pos: { x: 30, y: 11 }, maxHp: 50_000_000, combatReach: 2.5 });
  const far = addUnit(w.world, { kind: "boss", name: "Far", level: 83, pos: { x: 30, y: 15 }, maxHp: 50_000_000, combatReach: 2.5 });
  run(w.world, 20_000, w.systems);
  const touched = (unit: number) => w.world.events.some((e) => (e.e === "damage" || e.e === "miss") && e.spell === 55362 && e.unit === unit);
  assert.ok(touched(w.dummy.id) && touched(near.id));
  assert.ok(!touched(far.id));
});

test("Master of Elements on an explosion crit gives back 30 % of Living Bomb's cost (MAGE l.849–856)", () => {
  // Living Bomb whenever the dummy has none of the mage's: only the explosions can crit for Master of Elements
  // (its flags are DONE_SPELL_MAGIC_DMG_CLASS_NEG; the ticks are periodic, the application deals nothing).
  const bombs: Decider = (world, unit) => (world.units[unit.target!]!.auras.some((a) => a.spell === 55360 && a.source === unit.id) ? null : { spell: 55360, target: unit.target! });
  const w = lab(bombs, { seed: 2 });
  run(w.world, 600_000, w.systems);
  const crits = eventsOf(w.world.events, "damage").filter((e) => e.spell === 55362 && e.crit);
  const backs = eventsOf(w.world.events, "power").filter((e) => e.spell === 29077);
  assert.ok(crits.length > 0, "an explosion crit in 600 s");
  const s = spellInfo(55360), pct = (b: number, p: number) => Math.trunc(Math.fround(Math.fround(b * p) / 100));
  const base = s.cast.manaCost + pct(w.mage.sheet!.baseMana, s.cast.manaCostPct);
  assert.ok(backs.length > 0 && backs.every((e) => e.amount === pct(base, 30) || e.amount < pct(base, 30)), "30 % of 22 % of base mana (less only at the mana cap)");
  assert.ok(crits.every((c) => backs.some((b) => b.t === c.t)), "one per explosion crit, in its step");
});

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-living-bomb.test.ts`
Expected: FAIL. No explosion happens: the script is not registered.

- [ ] **Step 4: Areas and the script**

1. In `cast.ts`, extend `effectTargets` before its final throw:

```ts
  // TARGET_DEST_TARGET_ENEMY 53 with TARGET_UNIT_DEST_AREA_ENEMY 16 (Spell::SelectImplicitAreaTargets S l.1341 on,
  // WorldObjectSpellAreaTargetCheck S l.9488–9519): the living enemies whose exact distance to the target's position
  // is at most the radius + their combat reach (a player's spell against creatures), by unit id.
  if (spell.effects.every((e) => e.target === 53 && e.targetB === 16)) {
    if (!explicit) throw new Error(`spell ${spell.id}: an area at a target, cast without a target`);
    if (spell.cast.maxTargets > 0) throw new Error(`spell ${spell.id}: MaxAffectedTargets (a random pick) is not built`);
    const radius = spell.effects[0]!.radius;
    return inWorld(world).filter((u) => u.alive && isAttackable(world, u)
      && Math.sqrt(distSq({ ...u, pos: u.pos }, { ...explicit, pos: explicit.pos })) <= f(radius + f(u.combatReach)));
  }
```

   Import `inWorld` from `../world.ts`. `distSq` takes units; pass them as they are, without the spread, if its signature allows.

2. Append to `scripts/mage.ts` (import `recordOf` from `../data.ts`):

```ts
// -44457 Living Bomb (MAGE l.765–792): after effect 1's removal by expiry or dispel, the caster casts the effect's
// amount (the explosion) at the holder, triggered.
auraScripts["spell_mage_living_bomb"] = {
  afterRemove: {
    1: (world, holder, aura, mode, at) => {
      if (mode !== "enemySpell" && mode !== "expire") return;
      const caster = world.units[aura.source];
      if (!caster) return;
      const amount = aura.base?.[1] ?? recordOf(aura.spell)!.effects.find((e) => e.i === 1)!.points;
      castTriggered(world, caster, holder, amount, at, { triggeredBy: aura.spell });
    },
  },
};
```

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-spell-living-bomb.test.ts tests/engine-spell-auras.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

Task 3's aura test registered its own Living Bomb hook and restored the table afterwards. With the real script registered now, its `recordRemovals` saves and restores the real one, so both work.

- [ ] **Step 6: Stage**

`git add src/engine/spells/cast.ts src/engine/spells/scripts/mage.ts tests/engine-spell-living-bomb.test.ts`

---

### Task 9: Evocation

Evocation 12051 in Spell.dbc:
- a self channel (SPELL_ATTR1_IS_SELF_CHANNELED), 8 s;
- OBS_MOD_POWER 15 % of max mana every 2 s, and OBS_MOD_HEALTH 0 (its glyph is not worn);
- SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC;
- InterruptFlags MOVEMENT, ChannelInterruptFlags 0x7c0c;
- RecoveryTime 240 s, GCD 1500 in category 133;
- no cost.

What AzerothCore does with it:
- **The start.** With no cast time, `Spell::prepare` casts at once (S l.3801–3803). `handle_immediate` starts the channel: the duration with the DURATION mod, then × UNIT_MOD_CAST_SPEED for the haste attribute (S l.4243–4266).
- **The aura.** Its duration is hasted the same way (S l.3305–3308). Its amplitude is int32(2000 × UNIT_MOD_CAST_SPEED) (SAE l.635–645). Its ticks are maxDuration / amplitude.
- **Moving.** Moving cancels the channel. In the CASTING state, `Spell::cancel` removes the aura with AURA_REMOVE_BY_CANCEL and gives no GCD back (S l.3853–3878).
- **The correction.** SIC l.1087–1090 adds SPELL_INTERRUPT_FLAG_INTERRUPT.

**Files:**
- Modify: `src/engine/character/specs.ts` (`KITS`), `tools/character-data.ts` (`CORRECTIONS`), `src/engine/spells/auras.ts`, `src/engine/spells/runner.ts`
- Test: `tests/engine-spell-evocation.test.ts`

- [ ] **Step 1: Read the channel**

Read:
- S l.4239–4308 (handle_immediate's channel start);
- the channel's update and end: `grep -n "SPELL_STATE_CASTING" -n .pb-build/src/server/game/Spells/Spell.cpp | head -20`, then `Spell::update` S l.4547–4632;
- `Spell::cancel` S l.3829–3911;
- whether the cooldown of a channel starts at its cast (SendSpellCooldown at `_cast`) or at its end (`IsCooldownStartedOnEvent`).

Note the lines in the code below where it says `<from Step 1>`.

- [ ] **Step 2: Add Evocation to the kit and its correction**

In `specs.ts`, change `KITS["mage:ranged"]` to `[42833, 42891, 42859, 42873, 55360, 55362, 12051]`. Add `Evocation 12051 (a self channel, the rotation's mana; S1b)` to its doc comment.

In `tools/character-data.ts` `CORRECTIONS`, add:

```ts
  12051: (s) => { s.cast!.interruptFlags |= 0x8; },           // SIC l.1087–1090: SPELL_INTERRUPT_FLAG_INTERRUPT
```

Run `node tools/character-data.ts`.

In `tests/engine-spell-procs-data.test.ts`, replace the corrections test's last comment with `assert.ok((spellInfo(12051).cast.interruptFlags & 0x8) !== 0);`.

- [ ] **Step 3: Write the failing test**

Create `tests/engine-spell-evocation.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { castSpeedOf, gcdOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab } from "./spell-helpers.ts";

const evocate: Decider = (_w, unit) => (unit.ai.evocated ? null : ((unit.ai.evocated = true), { spell: 12051, target: unit.id }));

test("Evocation: 15 % of max mana per tick, hasted duration and amplitude (S l.4243–4266, SAE l.635–645)", () => {
  const w = lab(evocate);
  w.mage.power = 1_000;
  const speed = castSpeedOf(w.mage);
  const every = Math.trunc(2000 * speed), duration = Math.trunc(8000 * speed);
  run(w.world, 12_000, w.systems);
  const gains = eventsOf(w.world.events, "power").filter((e) => e.spell === 12051);
  assert.equal(gains.length, Math.trunc(duration / every));
  for (const g of gains.slice(0, -1)) assert.equal(g.amount, Math.trunc((15 * w.mage.maxPower!) / 100));
  assert.equal(casterState(w.mage)!.cooldowns[12051], 240_000);
  assert.ok(gcdOf(w.mage, spellInfo(12051)) >= 1000);
});

test("moving cancels the channel: its aura goes with mode cancel, no more ticks, no GCD back (S l.3853–3878)", () => {
  const w = lab(evocate);
  w.mage.power = 1_000;
  run(w.world, 4_500, w.systems);
  const before = eventsOf(w.world.events, "power").filter((e) => e.spell === 12051).length;
  w.mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(w.world, 6_000, w.systems);
  assert.equal(eventsOf(w.world.events, "power").filter((e) => e.spell === 12051).length, before);
  assert.ok(!w.mage.auras.some((a) => a.spell === 12051));
  assert.equal(casterState(w.mage)!.casting, null);
});
```

- [ ] **Step 4: Run it to see it fail**

Run: `node --test tests/engine-spell-evocation.test.ts`
Expected: FAIL. `enableCaster` throws `haste on periodic effects is not built in the runner`.

- [ ] **Step 5: Build the channel**

1. **auras.ts.** Replace the throw for SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC (keep the one for PERIODIC_HASTE auras) with the haste of both duration and amplitude:

```ts
  // SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC: the duration (S l.3305–3308) and each amplitude (SAE l.635–645) times
  // UNIT_MOD_CAST_SPEED, as int32.
  const hasted = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC);
```

   Apply `duration = Math.trunc(f(duration * castSpeedOf(caster)))` when `hasted` and the duration is finite, before `held.until`. Apply `every = Math.trunc(f(every * castSpeedOf(caster)))` after the ACTIVATION_TIME mod. Import `castSpeedOf` from `./damage.ts`.

2. **runner.ts, the start.** In `startCast`, after the GCD branch decision, a channel starts at once:

```ts
  const channel = hasAttr(spell, ATTR.IS_CHANNELED) || hasAttr(spell, ATTR.IS_SELF_CHANNELED);
  if (channel) {
    if (time > 0) throw new Error(`spell ${spell.id}: a channel with a cast time is not built`);
    // handle_immediate (S l.4243–4266): the channel's duration, DURATION mod, then haste for the attribute.
    let duration = Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx));
    if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC)) duration = Math.trunc(Math.fround(duration * castSpeedOf(caster)));
    launch(world, caster, state, spell, target, at, cost, ctx);
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + duration, cost: 0, ctx, channel: true };
    caster.cast = { spell: spell.id, until: at + duration, target: target.id, started: at };
  }
```

   Place this so that the plain instant path (`launch` then `readyAt` at the GCD) is not taken for a channel. `readyAt` for a channel is its end. Allow a target that is the caster itself (`target === caster` passes; `isAttackable` is checked only for harmful spells, `!isPositiveSpell(spell)`). The S1a check throws when the target has no unit definition; skip it for a positive spell.

3. **runner.ts, the end and the cancel.**
   - The CAST_END offer of a channel ends it without a launch: `state.casting = null; unit.cast = null; state.readyAt = Math.max(casting.ends, gcd)`. Its aura has run out at the same ms (EXPIRE comes first).
   - In the cancel loop at the head of the system, for a channel:

```ts
      if (casting.channel) {
        // Spell::cancel in SPELL_STATE_CASTING (S l.3853–3878): the aura goes with mode cancel; the GCD stays.
        const held = world.units[casting.target]?.auras.find((a) => a.spell === casting.spell && a.source === unit.id);
        if (held) removeAuraEntry(world, world.units[casting.target]!, held, "cancel", since);
        state.casting = null; unit.cast = null; state.readyAt = Math.max(since, state.gcd[spellInfo(casting.spell).cast.gcdCategory] ?? 0);
        continue;
      }
```

   - The cooldown starts as Step 1 found: at the cast (`launch`), or at the channel's end.

4. **checkEffects.** OBS_MOD_POWER and OBS_MOD_HEALTH are in `AURAS_BUILT` since Task 5; nothing to add.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-spell-evocation.test.ts tests/engine-spell-procs-data.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

If the last tick's amount in the first test is smaller, that tick hit the mana cap; the test excludes the last tick for that reason. If the tick count is one short, the amplitude truncation made `duration / every` round down. AzerothCore does the same; keep the code and fix the expectation to `Math.trunc(duration / every)`, which it already is.

- [ ] **Step 7: Stage**

`git add src/engine/character/specs.ts tools/character-data.ts src/engine/spells/auras.ts src/engine/spells/runner.ts tests/engine-spell-evocation.test.ts tests/engine-spell-procs-data.test.ts`

---

### Task 10: The premade's procs checked at enable; what is not in S1b

`enableCaster` checks the kit's effects (S1a). It now also checks every aura that can proc from what the kit raises, so that an aura that is not built fails at enable:
- **The candidates.** The sheet's passive auras with a proc entry whose ProcFlags meet the flags the kit's casts raise: DONE_SPELL_MAGIC_DMG_CLASS_NEG and POS, DONE_SPELL_NONE_DMG_CLASS_NEG and POS, DONE_PERIODIC.
- **For each:** its script, if it has a ScriptName, is registered; every effect's default handler type is built; every triggered spell passes `checkEffects`, and so does its own closure.
- **The kit's spells:** a ScriptName must be registered as an AuraScript or a SpellScript.

**Files:**
- Modify: `src/engine/spells/runner.ts` (`enableCaster`)
- Test: `tests/engine-spell-kit-check.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-spell-kit-check.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";

const mage = () => {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: true, enhancements: true });
  return addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
};

test("the premade Fire Mage with its gear, gems and enchants enables: every aura that can proc from its kit is built", () => {
  enableCaster(mage());
});

test("an unbuilt script of such an aura is an error at enable, naming it", () => {
  const ignite = auraScripts["spell_mage_ignite"]!;
  delete auraScripts["spell_mage_ignite"];
  try { assert.throws(() => enableCaster(mage()), /12848.*spell_mage_ignite is not built/); }
  finally { auraScripts["spell_mage_ignite"] = ignite; }
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-spell-kit-check.test.ts`
Expected: the first test passes, the second FAILS (nothing throws).

- [ ] **Step 3: The check**

In `runner.ts`'s `enableCaster`, after the kit's `checkEffects`, add:

```ts
  // The auras that can proc from the kit's casts (procs.ts): built, or an error now rather than at their first proc.
  const raised = 0x4000 | 0x10000 | 0x400 | 0x1000 | 0x40000;
  for (const id of kit) {
    const name = scriptNameOf(id);
    if (name !== undefined && !auraScripts[name] && !spellScripts[name]) throw new Error(`kit spell ${id}: its AzerothCore script ${name} is not built`);
  }
  const seen = new Set<number>();
  const checkTriggered = (id: number): void => {
    if (seen.has(id) || !recordOf(id)) return;
    seen.add(id);
    const spell = spellInfo(id);
    checkEffects(spell);
    for (const e of spell.effects) if (e.trigger && ((e.effect === EFFECT.APPLY_AURA && (e.aura === AURA.PROC_TRIGGER_SPELL || e.aura === AURA.PERIODIC_TRIGGER_SPELL)) || e.effect === EFFECT.TRIGGER_SPELL)) checkTriggered(e.trigger);
  };
  for (const id of unit.sheet.auras) {
    const entry = procOf(id);
    if (!entry || !(entry.procFlags & raised)) continue;
    const record = recordOf(id)!;
    try { scriptOf(id); } catch (error) { throw new Error(`aura ${id} (${record.name}): ${(error as Error).message}`); }
    for (const e of record.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !e.aura) continue;
      if ([5, 7, 12, 26, 56, 43, 223, 225, 231, 77, 117, 96, 74].includes(e.aura)) throw new Error(`aura ${id} (${record.name}) effect ${e.i}: proc type ${e.aura} is not built`);
      if ((e.aura === AURA.DUMMY || e.aura === AURA.PROC_TRIGGER_SPELL) && e.trigger) checkTriggered(e.trigger);
    }
  }
  for (const id of SCRIPT_SPELLS[`${unit.cls}:${unit.role}`] ?? []) checkTriggered(id);
```

Import what it needs: `scriptNameOf`, `procOf`, `recordOf`, `AURA_EFFECTS`, `EFFECT` from `./data.ts`; `auraScripts`, `spellScripts` from `./hooks.ts`; `scriptOf` from `./procs.ts`; `SCRIPT_SPELLS` from `../character/specs.ts`.

The error from `scriptOf` already names the script. The test's regex expects the aura's id first and the script's name after; the code above produces exactly that.

- [ ] **Step 4: Check the premade, talent by talent**

Print the premade's auras with a proc entry and DONE flags:

```
node -e "import('./src/engine/spells/data.ts').then(async (d) => { const { sheetOf } = await import('./src/engine/character/sheet.ts'); const s = sheetOf({ cls: 'mage', role: 'ranged', race: 7, icc: true, enhancements: true }); for (const id of s.auras) { const p = d.procOf(id); if (p) console.log(id, d.recordOf(id).name, p.procFlags.toString(16), d.scriptNameOf(id) ?? '-'); } })"
```

Every line must be one of the "Built" list below, or one of the "Not in S1b" list, whose flags never meet the kit's. A line that is neither is an aura this plan missed: build it after its script, or add it to "Not in S1b" with the reason in the night report.

**Built in S1b**, with the task that builds it:

| Aura | Task |
| --- | --- |
| Arcane Concentration 12577 → Clearcasting 12536 | Tasks 4, 7 |
| Ignite 12848 | Task 6 |
| Improved Scorch 12873 → 22959 | Task 7 |
| Master of Elements 29076 | Task 7 |
| Empowered Fire 31658 | Task 6 |
| Hot Streak 44448 → 48108, with the T10 2P 70752 → 70753 | Task 7 |
| Burnout 44472 | Task 7 |
| Dislodged Foreign Object 71602 → 71601 → 71600 | Task 5 |
| Phylactery of the Nameless Lich 71606 → 71605 | Task 5 |
| T10 4P 70748 (Mirror Image only: it never procs from the kit) | the generic engine |
| Molten Armor 43046 (its check; taken flags only) | Task 7 |

**Not in S1b**, with reasons:

| Aura | Reason |
| --- | --- |
| Combustion 11129 | the spec leaves it out of S1; the talent's spell is learnt, its aura appears only when cast, and the rotation does not cast it |
| Focus Magic 54646 | cast on another player; its proc (`spell_mage_focus_magic`) needs a second caster; not in any S1 rotation |
| Torment the Weak 55340 | a DUMMY read by `SpellPctDamageModsDone` for a snared target (U l.8424–8428); no snare in the kit or on the dummy |
| Molten Armor's damage proc (43044) | taken melee and spell hits only; the runner raises no taken events on players until S2 |
| Burning Determination, Fiery Payback, Arcane Potency, Missile Barrage, Brain Freeze, Fingers of Frost | not in the premade (`specs["mage:ranged"].talents`) |
| Pyromaniac, Critical Mass, World in Flames, Fire Power, Spell Impact, Playing with Fire, Molten Fury, Burning Soul, Improved Fireball, Flame Throwing, the glyphs | passive modifiers with no proc flags; the sheet and the spell modifiers hold them |

**Open points the S1b reviews found** (differences from AzerothCore that S1b keeps; the same list, with the reasons, heads `checkKit` in `src/engine/spells/runner.ts`, and Task 11's night report carries it):

| Point | Reason |
| --- | --- |
| `kill` removes the auras at the step's time, not the killing blow's exact ms | death comes through the step's systems; the runner's own removals are exact |
| `Aura::CalcMaxCharges`' uint8 truncation (SA l.1014) is not modelled | no S1 aura comes near 256 charges |
| `Player::m_spellModTakingSpell` (P l.10102–10104) is not modelled for triggered casts | a triggered cast during an outer cast takes its spell mods in its own context (cast.ts head) |
| `isPositiveSpell` is a checked list (`POSITIVITY_CHECKED`), not a port of `_IsPositiveEffect` (SI l.3057–3262) | each S1 spell was checked by hand; a spell not on it is an error, now at enable |
| A dead caster's damage still adds threat | AzerothCore skips combat for damage from an aura applied before the death unless the caster is already engaged (S l.3616–3621, U l.1011, l.1277); not built |
| A channel whose aura went with more than 300 ms left would be a `finish()` (S l.4620–4626) | the runner throws there (not built); nothing in S1 removes Evocation's aura early |
| Only the MOVE channel interrupt is raised | the decider is not asked during a channel; the other ChannelInterruptFlags need actions S1 does not have |
| Player targets would count taken modifiers twice (combat.ts `dealDamage` after `damageTaken`) | the kit hits creatures only (from S1a) |
| Area targets are ordered by unit id, not in the grid's order | our own deterministic order; it sets the order of the hit and crit rolls |
| Line of sight is not built (S l.6131–6150, l.8417–8429) | no S1 arena has walls |
| The event clock's phase (`CasterState.eventOffset`, Ignite's 400 ms slot) is 0 | S1b2 measures it against the reference server |
| Dislodged Foreign Object's Surging Power never drops | as in AzerothCore (no code or link ends it); to be checked against Rising Gods |
| `procs.ts candidatesOf` skips a held aura without an exported record, silently | boss and other players' auras meet it in S2; there it must become an error or an export |
| The proc cooldown is world time | AzerothCore's is the real clock (SA l.2216–2224), one instant per server update |
| `Aura::RefreshSpellMods` (SA l.1104) is not built | a refreshed aura does not leave other casts' applied mods |
| `kill` removes only the runner's auras; boss module auras on dead units stay | the reference runs stay identical |
| The delayed queue runs each cast at its exact ms | AzerothCore runs it at the owner's first update that reached it (EventProcessor.cpp l.46), up to a world tick late |
| TRIGGERED_DONT_ENTER_COMBAT is not modelled | it spares combat only (S l.2693, l.3042), which the runner does not model |
| The equipment check of a player's passive item aura (SA l.2349–2387) throws | not built; no premade aura needs it |
| Script state on `unit.ai.scripts` is never pruned when an aura goes | a new aura entry has a new key, so it only grows |
| `stealth` runs for every proc candidate in a fight, at enable only for auras the kit meets | an aura the kit never meets never procs, so it gets no stealth check |

The check at enable (as built): it walks what the caster can cast (the kit, the spells the scripts of those spells and auras declare in `casts`, from `src/engine/spells/scripts/casts.ts`, with Living Bomb's explosion 55362, which its script casts by effect 1's amount, and the triggers of all of them; a hook that casts an undeclared spell fails at that cast, naming its script), and every aura that can proc from those casts: the sheet's passive auras and the cast spells' own auras with a proc entry whose flags meet the flags the casts raise on that holder (`procs.ts procFlagsOf`: done on the caster; taken on the caster for self spells, on the target for the rest), of a school and family one of the spells has (`canMeet`). Each spell passes `cast.ts checkCastable` (effects, a triggered cast's travel time, channel and target flags, a decider's channel with a cast time, targets, launch and periodic triggers, health ticks, the aura's statics, the crit's damage class and school, the aura's holder, the script, the positivity and the damage class), each such aura `procs.ts checkProcAura` (the throws of `procEffectMask`, `prepare` and `trigger`, by the same functions). For the premade with ICC gear these are 12577, 12848, 12873, 29076, 31658, 44448, 44472, 71602 and 71606 on the sheet, 12536 and 48108 held; Molten Armor (taken flags only) and the T10 4P bonus 70748 (Mirror Image's family mask) are never met, so they stay unchecked as they never proc.

- [ ] **Step 5: Run everything**

Run: `node --test tests/engine-spell-kit-check.test.ts`, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all PASS, `all 36 runs identical`.

Remove `LATER` and every `without` from the S1b tests where it is no longer needed: all scripts are built now. Keep `mageSheet` for tests that isolate one rule, and say in each such test why.

- [ ] **Step 6: Stage**

`git add src/engine/spells/runner.ts tests/engine-spell-kit-check.test.ts tests/spell-helpers.ts tests/engine-spell-*.test.ts`

---

### Task 11: The checks, the browser and the night report

**Files:**
- Modify: `docs/NIGHT-REPORT.md`

- [ ] **Step 1: The whole suite, types, reference runs**

Run: `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: every test passes (S1a's count plus S1b's, 2 skipped as before), no type errors, `all 36 runs identical`.

- [ ] **Step 2: A long lab run for errors**

Run a one-off script in the scratchpad (not a test): a Fire Mage with `icc: true, enhancements: true` against the dummy for 30 minutes. Use a decider that casts Pyroblast with Hot Streak up, Living Bomb when the dummy has none of the mage's, Scorch when 22959 is missing or ends within 5 s, Evocation below 20 % mana, else Fireball.
- Expected: no error.
- Note the counts in the report: casts, crits, Hot Streaks, Ignite ticks, explosions, trinket procs, Evocations, mana at the end.

- [ ] **Step 3: A look in the browser**

The preview servers `web` and `gateway` must be running (`.claude/launch.json`). Open `http://localhost:5174/tactics.html?locale=deDE&boss=saurfang`, play the pull, and read the console.
Expected: the run plays as before (no unit casts through the runner), and there are no new errors.

- [ ] **Step 4: Night report**

Append an entry "Spell runner S1b (procs and the Fire Mage's scripts)" to `docs/NIGHT-REPORT.md`. It names:
- the files;
- **the rules with their AzerothCore lines:**
  - the cast context;
  - the one removal with its modes;
  - the proc phases;
  - Ignite's munching: the rest taken at the proc, applied 400 ms later; two crits within 400 ms keep only the second;
  - Hot Streak's counter: a miss neither counts nor resets; Pyroblast does not count;
  - 48108 makes Pyroblast instant but not free;
  - Improved Scorch's debuff rolls its own hit;
  - Ignite's ticks are partially resisted;
- what was checked: tests, types, reference runs identical, the lab run's counts, the browser;
- **Open:**
  - Surging Power 71600 never ends on the reference server (no code or link), so Dislodged Foreign Object's stacks stay after Surge of Power; a question for the owner;
  - the boss modules' auras on dead units stay (kill removes only the runner's);
  - the proc cooldown is world time where AzerothCore's is the real clock;
  - a refreshed aura does not leave other casts' applied mods (RefreshSpellMods, SA l.1104, is not built);
  - player targets still count taken modifiers twice (from S1a).

`git add docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing)

- **Spec coverage, S1b's part (build step 4):**
  - procs driven by `spell_proc`, with the family mask, spell type, phase, hit mask, chance, cooldown and charges → Tasks 1 and 4;
  - an aura or proc type not built throws → Tasks 4, 5 and 10;
  - Ignite with its 400 ms delay → Task 6;
  - Hot Streak → Task 7;
  - Living Bomb's explosion on expiry or dispel only → Tasks 3 and 8;
  - Improved Scorch → Task 7;
  - Master of Elements → Task 7;
  - Evocation → Task 9.
- **The S1a review's prerequisites:**
  - (a) the cast context → Task 2;
  - (b) one removal with modes at the exact ms → Task 3;
  - (c) `applyAura` exported with amounts → Task 3.
- **Beyond the spec, from the premade and its gear:** Burnout, Empowered Fire, Clearcasting, the T10 2P bonus, Dislodged Foreign Object, Phylactery of the Nameless Lich. Each procs from the kit, so leaving one out would make enabling the Fire Mage an error under the "not built throws" rule.
- **Moved to S1b2:** the reference capture (build step 5).
- **Types used across tasks:**
  - `CastContext`, `auraKey`, `passiveKey`, `registerApplied` (Task 2, mods.ts);
  - `CasterState`, `Missile`, `Queued`, `casterState` (Task 2, state.ts);
  - `RemoveMode`, `RemoveHook`, `ProcCall`, `AuraScript`, `SpellScript`, `auraScripts`, `spellScripts` (Task 3, hooks.ts);
  - `removeAuraEntry` (Task 3, combat.ts);
  - `applyAura`, `ApplyOptions`, `maxTicks`, `dropCharge`, `removeSpellMods` (Task 3, auras.ts);
  - `ProcEvent`, `PROC`, `PHASE`, `TYPE`, `HIT`, `canSpellTriggerProcOnEvent`, `candidatesOf`, `scriptOf`, `isPositiveSpell`, `procCast`, `procHit`, `procFinish`, `procPeriodic` (Task 4, procs.ts);
  - `checkEffects`, `EFFECTS_BUILT`, `AURAS_BUILT`, `effectTargets`, `TargetHit`, `hitTarget`, `castTriggered`, `queueCast`, `launch`, `land`, `tick` (Task 4, cast.ts);
  - `ProcEntry`, `procOf`, `generatedProcEntry`, `scriptNameOf`, `rankOf`, `chainOf`, `recordHasAttr`, `defineSpellForTest` (Task 1, data.ts).
- **Open readings marked as steps:**
  - LoadSpellProcs, the rank chains, the corrections, the custom attributes and the DBC field indexes (Task 1 Step 4);
  - RemoveAllAurasOnDeath (Task 3 Step 1);
  - HandleProc, CheckEffectProc, EffectEnergize, SUPPRESS_TARGET_PROCS, IsPositive, EffectTriggerSpell (Task 4 Steps 1 and 7);
  - stacks, haste and spell groups, the periodic trigger, health ticks, SpellBaseDamageBonusDone (Task 5 Step 1);
  - the damage-done paths of a class-NONE DoT and SpellDamageBonusTaken (Task 6 Step 1);
  - SelectImplicitAreaTargets and MaxAffectedTargets (Task 8 Step 1);
  - the channel's start, update, end, cancel and cooldown (Task 9 Step 1).

  Each says to follow AzerothCore's code where this plan differs.
- **Known shortcuts, written into the code's comments:**
  - the proc cooldown is world time;
  - RefreshSpellMods is not built;
  - the passive item-aura equipment check throws;
  - PPM, stealth, CC procs, stacks as charges, REQ_EXP_OR_HONOR and a random area pick throw.

# Discipline Priest S7c1 (Stalorent on the runner, and the fights) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## Fable's answers (6 Dec 2026)

The five questions of the first draft, each with Fable's answer. The tasks below follow the answers.

1. **Power Infusion and Pain Suppression rules: once per attempt, or again whenever ready?** (Their cooldowns are 96 s and 144 s.)
   **Answer:** once per rule per attempt, as Heroism and Divine Sacrifice. A second moment is a second rule. (Tasks 8, 9.)
2. **A target slot with several members** (the default `ranged` slot holds Almaamanar, Stellena and Yegos; the rule names a slot, never
   a member [Fable, 6 Dec 2026, Q3; correction 7]).
   **Answer:** the slot's first living member in raid order (the raid order is ours). While that member lives but cannot be targeted
   (range, a charm), the rule waits and does not pass to the next member. A dead member is the exception: the rule then takes the next
   living one. (Task 8.)
3. **The mana test in Deathwhisper 10H** (it has never died in the sims: wipes at 71–100 %, night report S6c1).
   **Answer:** as recommended. In 10H the test runs to the run's end (the wipe, the kill or 600 s) and counts her margin while she
   lives. A wipe is not a FAIL; a negative margin is. In addition, the report gives how many seconds each run covered (her time alive
   from the pull). If she dies early, the rest of that run is "not verified", not a pass. (Task 10.)
4. **"Weakened Soul down" reads only her own Weakened Soul** (the `debuff` condition, `mine` implied, view.ts l.127; another priest's
   Weakened Soul is refused by castability, SpellInfo::CheckTarget SI l.1860, TARGET_AURASTATE).
   **Answer:** keep the existing condition. An open point: revisit it when a second priest can be in a raid. (Tasks 6, 14.)
5. **The `group` flag's members** [Fable, 6 Dec 2026, Q12].
   **Answer:** as recommended. The living raid players of the entry target's subgroup within SIGHT_DISTANCE (100 yd) of the healer are
   mod-playerbots' reading (AoeHealValue, PB Ai/Base/Value/AoeHealValues.cpp l.32–36). Only "the slot's pool is not applied" is ours,
   and only that part is marked so (Prayer of Healing heals the target's party, not the pool). (Task 4.)

**Fable on the plan's own choices:**
- **(a) `cooldownRunning` naming its spell:** accepted. Like any condition it has its enGB and deDE words and BROWSER-TEXT rows (Task 5).
- **(b) `noTanks`:** accepted. It leaves out every role tank, the off tank included, which matches the guide's "tanks avoided". It is
  refused at load on any entry whose target is not `shield` (Task 2).

**Prerequisites:** both stay as written. The armorOf fix arrives by merge from frost-dk, never as a second fix on training-engine.

---

**Goal:** Stalorent, the default raid's Discipline Priest (`priest:healer`, a Human), heals every fight through the spell runner with the
Wowhead guide's rotation written as data, as Khaonan does since S3c1:
- `server/rotations/disc-priest.json` follows the guide, with its deviations recorded in the notes;
- a new entry target `shield` (mod-playerbots' "power word: shield on not full" chooser inside the slot's pool), with a visible "leave the
  tanks out" option on the entry;
- a new condition `cooldownRunning` that reads a cooldown held as the server holds it; the rotation uses it for Rapture (47537);
- a `group` flag on `membersBelow` (Prayer of Healing);
- `cure` entries of two dispel types in one rotation (Dispel Magic and Abolish Disease);
- Power Infusion and a planned Pain Suppression only through two new playbook rules, their target a slot or `mainTank`;
- the provisions' no-double-count tests in the fights [Fable, 6 Dec 2026, Q6];
- the mana test (three 10N fights and Deathwhisper 10H) gates the declared golden step.

**Architecture:**
- **Views by entry, not only by target kind.** decide() asks `viewOf(entry.target, entry)`; casters.ts keys its lazy views by
  `cure:<dispel type>` and `shield:<all|noTanks>` besides the plain kinds. Its castability lists stay per kind (`spellsByTarget`), so the
  pure decider and its trace are unchanged.
- **`shield`** is healTarget.ts `shieldTarget` (PB Ai/Class/Priest/PriestActions.cpp l.83–107). The entry field `noTanks: true` leaves
  role tanks out (ours, after the guide's "avoid tanks").
- **`cooldownRunning`** reads `view.cooldowns[spell]`, which carries every entry of `CasterState.cooldowns`. That includes Rapture's 12 s
  cooldown on its rank, written by specificMods.ts `rapture` (SA l.1779–1790). The condition names any rotation name, not only a kit
  spell, so its words show the spell's Spell.dbc name.
- **The playbook rules** share one firing helper, extracted from divineSacrifice.ts into `src/engine/ruleCast.ts` (the moment, the
  request before the caster's own decision, spent at the launch). `src/engine/priestRules.ts` fires `power-infusion` and
  `pain-suppression` with a `target`.
- **Golden stays identical until Task 13**, the one declared step. No `priest:healer` rotation is in `rotations.ts ROTATIONS` before it,
  so no scenario enables Stalorent. The tests pass the rotation through `buildScenario`'s and `simulate`'s `rotations` option.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world, the spell runner (`src/engine/spells/`), the tactics
editor (`src/tactics/`), AzerothCore's source in `.pb-build/src/server/`, mod-playerbots in `.pb-build/modules/mod-playerbots/`.

**Spec:** `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`, sections "S7c1: Stalorent on the runner, and the fights" (l.494–583),
"The rotation's guide" (l.615–652), build step 3 (l.660–667) and Fable's answers 2, 3, 4, 6, 12 and corrections 6, 7, 12. S7a1 (7384ed0)
and S7a2 (9d37f7b) are committed. The S7a2 plan's handover to S7c1 (`2026-12-06-disc-priest-s7a2.md` l.2127–2131) is closed here:
Rapture's condition (Task 3), Inner Focus while held and Inner Fire's recast (Task 6), Power Infusion's target (Task 8). S7c2 (the human's
priest, the HUD, the Wow.exe check, the browser as the healer) is not in this plan.

**Prerequisites** (Task 0 checks both and stops if either is missing):
1. **S7b is committed.** The S7b plan (`docs/superpowers/plans/2026-12-07-disc-priest-s7b.md`), its captures, folds, view, tests and the
   `priest` mutant suite are in a commit on training-engine. No S7b file is still staged or untracked.
2. **The armour fix.** Today melee.ts `armorOf` (l.356–365) throws when a player holds an armour aura in the fight ("the sheet holds
   passives only"). A runner priest holds Inner Fire 48168 (MOD_RESISTANCE 22, +2440 armour × 1.45, S7a2 Task 10), so the first melee
   hit on Stalorent would throw. The fix comes from frost-dk's S12a2 Task 1: armorOf reads held armour auras. It is merged into
   training-engine before S7c1's fights, with its test `tests/engine-held-armor.test.ts`. If that test is missing or fails, the
   implementer stops and reports. The fix arrives only by that merge, never as a second fix on training-engine [Fable, 6 Dec 2026].

---

## Decisions taken in this plan (ours, marked in the code and the notes; (a) and (b) accepted by Fable, 6 Dec 2026)

- **(a) `cooldownRunning`, not a Rapture-only condition.** The spec asks for the condition "Rapture is cooling down" reading 47537. A
  condition that names its spell lets the editor show Spell.dbc's name ("Rapture" / "Euphorie"). A Rapture-only kind would have to spell
  the talent's name in our own labels, against AGENTS.md "Game text comes from game data". It reads the caster's cooldown map as held
  (state.ts), so it is the spec's condition with the spell named in the file: `{ "cooldownRunning": "rapture", "is": true }`.
- **(b) `noTanks` is an entry field** (the spec: "a visible option on the entry", [Fable, 6 Dec 2026]), allowed only on a `shield` entry
  and refused at load on any other. It leaves out every unit of role `tank`, the off tank included (the guide's "tanks avoided"). Its
  editor control is a checkbox beside the target.
- **The rule's caster** is the first living runner priest of the rule's slots whose kit holds the spell and whom canCast allows now or
  after the GCD, as divineSacrifice.ts's caster.
- **No priest in the lab** (the spec, l.582–583): `server/playbooks/dummy.json` is not touched. The rules' tests build their playbooks in
  memory. Rule proposals for the owner's playbooks go into the night report (Task 14), never into `server/playbooks/`.

---

## Rules for every task

- **AzerothCore's code and mod-playerbots' code win.** Cite file and line in comments. The paths:
  - under `.pb-build/src/server/`: PRI = scripts/Spells/spell_priest.cpp, S = game/Spells/Spell.cpp, SI = SpellInfo.cpp,
    SA = Auras/SpellAuras.cpp, SAE = Auras/SpellAuraEffects.cpp, U = game/Entities/Unit/Unit.cpp;
  - PB = `.pb-build/modules/mod-playerbots/src/`, PBC = `.pb-build/modules/mod-playerbots/conf/playerbots.conf.dist`.

  Where this plan and the code differ, follow the code, change the test to the code's rule, and report it with the line.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit, do not push.** Stage only your task's files; the controller commits the checked stage. Never edit `server/playbooks/`
  (the owner's files; the lab file is not touched in S7c1), `.env` or `server/runtime/`. Never touch the reference server, the browser
  pane, or `F:\wotlk-web-frostdk`.
- **The CPU is shared with the reference captures.** `npm test`, `tools/golden.ts`, `tools/sim.ts`, `tools/healer-mana.ts` and the mutant
  suites run only when the controller says no capture is running.
- **Tests:** `node --test <file>` for one file, `npm test` for the suite (record the counts at Task 0), and `npx tsc --noEmit -p .`. Each
  task ends with all three green.
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task except Task 13, the declared step. Any other change of
  a hash is a bug: stop and find it.
- **Sims** (the set for this stage): `node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d>
  --seconds 600 --seeds 1,7,42` for Marrowgar 10n and 25h, Deathwhisper 10n, 10h, 25n and 25h, Saurfang 10n.
- **Mutant suites:** `node tools/parity-mutants.ts --suite <s>` for dk, druid, buffs, paladin and priest; each exits 0.
- **Our own choices** (an order, a threshold, a reading of the guide) are marked "ours" in the rotation's notes or the comment; guesses [I].
- **Questions** go to Fable through the controller (NEEDS_CONTEXT), never to the owner.
- Files are written with LF line endings.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/rotation.ts` (modify) | per-entry `cureType`, `cureTypes`; target `shield` and `noTanks`; condition `cooldownRunning`; `group` on membersBelow; `ViewOf(target, entry)` |
| `src/engine/casters.ts` (modify) | views keyed by entry; `shield` and per-type `cure` targets; `groupHp`; head comment (Task 13) |
| `src/engine/healTarget.ts` (modify) | `shieldTarget`, `groupHealth` |
| `src/engine/spells/view.ts` (modify) | `CasterView.groupHp` |
| `src/tactics/rotationEdit.ts`, `rotationWords.ts`, `RotationTab.ts`, `labels.ts`, `docs/BROWSER-TEXT.md` (modify) | the target, option, condition and flag in the editor, enGB and deDE |
| `src/engine/character/specs.ts` (modify) | `ROTATION_SPELLS["priest:healer"]`; KITS comment |
| `server/rotations/disc-priest.json` (create) | the guide's rotation |
| `src/engine/ruleCast.ts` (create) | the playbook rules' shared firing (from divineSacrifice.ts) |
| `src/engine/divineSacrifice.ts` (modify) | uses ruleCast.ts |
| `src/engine/priestRules.ts` (create) | `power-infusion`, `pain-suppression`: check and firing |
| `src/engine/playbook.ts`, `types.ts`, `raidMechanics.ts`, `bosses/index.ts`, `scenario.ts`, `bots.ts`, `character/providers.ts` (modify) | `Mechanic.target`, RunState fields, the rule kinds and icons, the build check, the call, the spell constants |
| `src/tactics/editing.ts`, `Lists.ts`, `Inspector.ts`, `TacticsPage.ts`, `labels.ts` (modify) | the two rules in the editor |
| `tools/healer-mana.ts` (modify) | Stalorent, `--difficulty` |
| `tools/sim.ts` (modify) | `--rotation <file>` for `--dps` |
| `src/engine/rotations.ts` (modify, Task 13) | loads disc-priest.json |
| `src/engine/spells/runner.ts` (modify, Task 14) | "Open points S7c1 adds" |
| `docs/NIGHT-REPORT.md` (modify, Task 14) | the stage's report, the owner's rule proposals |
| tests (create) | `engine-cure-types`, `engine-shield-target`, `engine-cooldown-running`, `engine-members-group`, `engine-pri-rotation`, `engine-rule-cast`, `engine-priest-rules`, `engine-pri-provisions-fight`, `engine-pri-kills` |

---

### Task 0: The prerequisites, and the snapshots before any S7c1 code

**Files:** none changed.

- [ ] **Step 1: S7b committed.**

```bash
git log --oneline -20 | grep -i "S7b"
git status --short -- tests/parity-priest*.ts tests/parity-gear.test.ts tools/parity-priest*.ts tools/parity-gear.ts tools/parity-character.ts tools/parity-spells-decode.ts tests/parity-spells-decode.test.ts
```

  Expected: an S7b commit after 5a45624 holds the captures and tests, and the status prints nothing. If any of these files is still staged
  (`A`/`M`) or untracked (`??`): **stop and report** "S7b not committed".
- [ ] **Step 2: The armour fix.**

```bash
ls tests/engine-held-armor.test.ts && node --test tests/engine-held-armor.test.ts
grep -n "holds armour aura" src/engine/spells/melee.ts
```

  Expected: the test exists and passes, and the grep prints nothing (the throw at melee.ts l.361 is gone). Otherwise **stop and report**
  "the held-armour fix (frost-dk S12a2 Task 1) is not merged".
- [ ] **Step 3: The baselines** (only when the controller says no capture runs):
  - `npm test`: record pass / skip / todo;
  - `node tools/golden.ts`: `all 36 runs identical`;
  - `node tools/golden.ts --save .golden-before/stalorent`;
  - the sims of this stage (the "Rules" list) into `.golden-before/sims-before-s7c1.txt`;
  - the five mutant suites, each exit 0.

---

### Task 1: `cure` entries of two dispel types

The priest's rotation cures magic (Dispel Magic 988: SPELL_EFFECT_DISPEL 38, misc 1) and disease (Abolish Disease 552: effect 1 DISPEL,
misc 3; characters.json read 7 Dec 2026). rotation.ts `cureTypeOf` throws on a second type today ("cure entries of two dispel types are
not built", l.237).

**Files:** `src/engine/rotation.ts`, `src/engine/casters.ts`; tests `tests/engine-cure-types.test.ts` (create),
`tests/engine-rotation-load.test.ts` and `tests/engine-resto-rotation.test.ts` (their `cureType` asserts become `cureTypes`).

- [ ] **Step 1: Write the failing test**

```ts
// S7c1 Task 1: a rotation with cure entries of two dispel types (the priest's Dispel Magic and Abolish Disease).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, loadRotation, type ResolvedEntry, type EntryTarget } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const tables = { kits: { "priest:healer": [988, 552, 48071] }, names: { "priest:healer": { dispelMagic: 988, abolishDisease: 552, flashHeal: 48071 } } };
const source = { site: "test", title: "t", url: "u", read: "2026-12-07" };
const raw = { spec: "priest:healer", source, entries: [
  { id: "dispel-magic", cast: "dispelMagic", target: "cure" },
  { id: "abolish-disease", cast: "abolishDisease", target: "cure" },
  { id: "flash-heal", cast: "flashHeal", target: "heal" },
] };

test("each cure entry carries its own dispel type; the rotation lists both", () => {
  const r = loadRotation(raw, tables);
  assert.deepEqual(r.entries.map((e) => e.cureType), [1, 3, undefined]);
  assert.deepEqual(r.cureTypes, [1, 3]);
  assert.deepEqual(r.spellsByTarget.cure, [988, 552]);
});

test("decide asks one view per cure type: nobody to dispel magic, a diseased member → abolish-disease at that member", () => {
  const r = loadRotation(raw, tables);
  const asked: string[] = [];
  // A minimal view: the fields decide() reads (target, castable, the conditions' none). No magic target: its castability says "target".
  const view = (target: number | null): CasterView => ({
    target, unit: 1, nextMelee: null, attacking: null,
    castable: target === null ? { 988: "target", 552: "target", 48071: "target" } : { 988: null, 552: null, 48071: null },
  }) as unknown as CasterView;
  const d = decide((kind: EntryTarget, entry?: ResolvedEntry) => {
    asked.push(`${kind}:${entry?.cureType ?? ""}`);
    return view(kind === "cure" && entry?.cureType === 3 ? 7 : null);
  }, r);
  assert.equal(d.entry, "abolish-disease");
  assert.deepEqual(d.intent, { spell: 552, target: 7 });
  assert.deepEqual(asked, ["cure:1", "cure:3"]);
  assert.deepEqual(d.above, [{ entry: "dispel-magic", refused: "target" }]);
});
```

  A spell with no dispel effect stays a `target` problem (the existing test in tests/engine-rotation-load.test.ts l.156).
- [ ] **Step 2: Run it to see it fail** (`node --test tests/engine-cure-types.test.ts`: "cure entries of two dispel types are not built").
- [ ] **Step 3: Build it.**
  - rotation.ts: `ResolvedEntry` gains `cureType?: number` (set on `cure` entries only: the spell's one SPELL_EFFECT_DISPEL misc, as
    today); `ResolvedRotation.cureType` becomes `cureTypes: number[]` (distinct, entry order). The throw for two types goes; "a cure entry's
    spell needs one dispel effect" stays.
  - `export type ViewOf = (target: EntryTarget, entry?: ResolvedEntry) => CasterView;` decide calls `viewOf(entry.target, entry)`. A
    one-argument ViewOf (the tests') still works.
  - casters.ts decideFor: the view key and the target by entry:

```ts
  // One view per entry target, and per cure type and shield option (S7c1): `cure:<dispel type>`, `shield:<all|noTanks>`.
  const keyOf = (kind: EntryTarget, entry?: ResolvedEntry): string =>
    kind === "cure" ? `cure:${entry!.cureType}` : kind;
  const targetOf = (kind: EntryTarget, entry?: ResolvedEntry): number | null =>
    kind === "aim" ? aimed?.id ?? null
      : kind === "self" ? unit.id
        : kind === "mainTank" ? world.run?.mainTank ?? null
          : kind === "cure" ? cureTarget(world, unit, entry!.cureType!)?.id ?? null
            : healTarget(world, unit)?.id ?? null;
```

    `views` becomes a `Map<string, CasterView>` keyed by `keyOf`; the castability list stays `rotation.spellsByTarget[kind]`.
  - The resto tests' `cureType` asserts read `cureTypes` (`[2]`, `[]`); name the change in the report.
  - labels.ts `problems.target`: drop "with one kind of dispel" in both locales ("a member to cure" / "ein zu reinigendes Mitglied"); the
    BROWSER-TEXT row of that text follows.
- [ ] **Step 4: Run** the test, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: Khaonan's one cure type reads the
  same view as before).

---

### Task 2: The entry target `shield`, and "leave the tanks out"

PB's "power word: shield on not full" (DiscPriestStrategy.cpp l.31, l.42; PriestAiObjectContext.cpp l.179):
CastPowerWordShieldOnNotFullAction::GetTarget (PB Ai/Class/Priest/PriestActions.cpp l.83–107):
- the bot's group, in member order (a raid group is the whole raid: ours, raid order, as healTarget);
- skip a dead member or one at full health (l.92–95; Unit::IsFullHealth, Unit.h l.1128: health == max health);
- skip one farther than SpellDistance 28.5 (l.96–99; PBC l.420; GetDistance2d less both sizes, healTarget.ts distance2d);
- skip one holding any aura named "weakened soul" or "power word: shield" (l.100–103: PlayerbotAI::HasAnyAuraOf, PB Bot/PlayerbotAI.cpp
  l.3384–3405, compares SpellName[0] case-insensitively, any caster, any rank, l.3246–3300);
- the lowest GetHealthPct wins; MinValueCalculator::probe (PB Bot/PlayerbotAI.h l.107–114: `!param || minValue >= value`) gives a tie to
  the **later** member, unlike PartyMemberToHeal's `<`.

Ours: inside the healer slot's pool (inPool), as every healer target since S3c1; `noTanks` leaves role tanks out. A charmed member is not
skipped (PB does not); castability refuses a hostile target, and the trace says so.

**Files:** `src/engine/healTarget.ts`, `src/engine/rotation.ts` (ENTRY_TARGETS, ENTRY_KEYS, `noTanks`), `src/engine/casters.ts`; test
`tests/engine-shield-target.test.ts` (create).

- [ ] **Step 1: Write the failing test** (a raid scenario: `buildScenario` with `server/playbooks/marrowgar.json`, start `pull`, seed 1;
  set hp and auras by hand, no stepping):

```ts
test("the lowest health percent among the not-full members within 28.5 yd", ...);           // Teresa 50 %, Ocnan 60 % → Teresa
test("a member at full health, dead, or farther than 28.5 yd is skipped", ...);
test("a member holding Weakened Soul 6788 or Power Word: Shield 48066, from anyone, is skipped", ...);
test("a tie goes to the later member in raid order (MinValueCalculator >=)", ...);            // Teresa and Stellena both 50 % → Stellena
test("noTanks leaves both tanks out, the off tank Durgur included; without it Valdris at 30 % wins", ...);
test("only the slot's pool: a pool of group:2 never picks a group-1 member", ...);
test("the export names only 6788 and 48066 'Weakened Soul' / 'Power Word: Shield'", ...);   // characters.json spells by name
test("loadRotation: target shield; noTanks only true; noTanks on any entry whose target is not shield is refused at load", ...);
```

- [ ] **Step 2: Run it to see it fail.**
- [ ] **Step 3: Build it.**
  - healTarget.ts:

```ts
/** The aura names PB's HasAnyAuraOf compares for the shield (SpellName[0], lower case; PB Bot/PlayerbotAI.cpp l.3246–3300, l.3384–3405). */
const SHIELD_BLOCKERS: readonly string[] = ["weakened soul", "power word: shield"];

/**
 * CastPowerWordShieldOnNotFullAction::GetTarget (PB Ai/Class/Priest/PriestActions.cpp l.83–107) over the healer's pool (S7c1, the spec's
 * `shield` [Fable, 6 Dec 2026, Q2]): alive and not at full health (l.92–95), within SPELL_DISTANCE (l.96–99), holding neither aura by
 * name (l.100–103); the lowest health percent, a tie to the later member (MinValueCalculator::probe, PB Bot/PlayerbotAI.h l.107–114).
 * `noTanks` (ours, the guide's "tanks avoided", the entry's visible option [Fable, 6 Dec 2026, (b)]): every role tank is left out, the
 * off tank included. Null: nobody to shield.
 */
export function shieldTarget(world: World, healer: Unit, opts: { noTanks?: boolean } = {}): Unit | null {
  const pool = poolOfUnit(world, healer);
  let best: Unit | null = null, min = 100;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !inPool(world, u, pool)) continue;
    if (!u.alive || u.hp === u.maxHp) continue;
    if (opts.noTanks && u.role === "tank") continue;
    if (distance2d(u, healer) > SPELL_DISTANCE) continue;
    if (u.auras.some((a) => SHIELD_BLOCKERS.includes(recordOf(a.spell)?.name.toLowerCase() ?? ""))) continue;
    const pct = f((100 * u.hp) / u.maxHp);
    if (best !== null && !(min >= pct)) continue;
    min = pct;
    best = u;
  }
  return best;
}
```

  - rotation.ts: `EntryTarget` and `ENTRY_TARGETS` gain `"shield"`; `Entry.noTanks?: true`; `ENTRY_KEYS` gains `"noTanks"`; loadRotation:
    `noTanks` must be `true` or absent (`shape`), and only with `target: "shield"` (`target` problem: "noTanks is only for the member to
    shield"); `ResolvedEntry.noTanks?: true`.
  - casters.ts: `keyOf` gains `kind === "shield" ? \`shield:${entry?.noTanks ? "noTanks" : "all"}\``; `targetOf` gains
    `kind === "shield" ? shieldTarget(world, unit, { noTanks: entry?.noTanks === true })?.id ?? null`.
  - Every `Record<EntryTarget, …>` (labels.ts `targets`, `spellsByTarget`'s initial object) gains `shield`; tsc finds them all.
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical: no rotation uses it).

---

### Task 3: The condition `cooldownRunning` (Rapture is cooling down)

The spec: a PW:S entry at the main tank "while Rapture cools down", reading the caster's cooldown on 47537 (state.ts `cooldowns`), held as
the server holds it (SA l.1779–1790) [Fable, 6 Dec 2026, Q2]. specificMods.ts `rapture` (l.72–77) writes `state.cooldowns[rank] = at +
12000` for the first break and keeps it through the 500 ms window. view.ts copies every cooldown (`left(state.cooldowns)`, l.99).

**Files:** `src/engine/rotation.ts`; test `tests/engine-cooldown-running.test.ts` (create).

- [ ] **Step 1: Write the failing test**

```ts
test("loadRotation: { cooldownRunning: <any rotation name>, is: boolean }; an unknown name is a spell problem; `is` must be boolean", ...);
test("evaluate: holds while view.cooldowns[spell] > 0 for is:true, at 0 or absent for is:false; the value is the boolean seen", ...);
test("in the S7 lab a PW:S broken by a hit starts 47537's 12 s; the condition on 'rapture' holds until the 12 s end, then not", ...);
```

  The third test uses `tests/priest-helpers.ts` `priestLab` (as S7a1 Task 6's Rapture tests): shield a member, break the shield, build the
  priest's view (view.ts casterView) at +1 s and at +12.1 s, and evaluate `{ kind: "cooldownRunning", spell: 47537, arg: true }`.
- [ ] **Step 2: Run it to see it fail.**
- [ ] **Step 3: Build it.**
  - `Cond` gains `{ cooldownRunning: string; is: boolean }`; `CondKind` `"cooldownRunning"`; `Shape.name` gains `"cooldownRunning"`;
    SHAPES `["cooldownRunning", { name: "cooldownRunning", arg: "is", type: "boolean" }]`. The name resolves through `spellOf` (any
    ROTATION_SPELLS name: a talent's rank such as Rapture 47537 is no kit spell), not `kitSpell`.
  - evaluate:

```ts
    // S7c1, a cooldown held as the server holds it (state.ts cooldowns): a kit spell's, or a talent's own (Rapture's 12 s on its rank,
    // SA l.1779–1790, specificMods.ts rapture) [Fable, 6 Dec 2026, Q2].
    case "cooldownRunning": { const running = (view.cooldowns[c.spell] ?? 0) > 0; return { holds: running === c.arg, value: running }; }
```

  - The shape-list text in loadRotation's error names it.
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical).

---

### Task 4: The `group` flag on `membersBelow` (Prayer of Healing)

[Fable, 6 Dec 2026, Q12]. Prayer of Healing 48072 heals the target's party within 30 yd (effect 0 HEAL at TARGET_UNIT_TARGET_ALLY 21 with
TARGET_UNIT_LASTTARGET_AREA_PARTY 37, radius 30; characters.json read 7 Dec 2026). The rotation casts it when at least 3 of the heal
target's group are at or below 65 % (ours; the guide's "10-man group damage").

**Files:** `src/engine/rotation.ts`, `src/engine/spells/view.ts` (`CasterView.groupHp?: readonly number[]`), `src/engine/healTarget.ts`
(`groupHealth`), `src/engine/casters.ts`; test `tests/engine-members-group.test.ts` (create).

- [ ] **Step 1: Write the failing test**

```ts
test("loadRotation: { membersBelow, count, group: true }; group is only true and only on membersBelow", ...);
test("evaluate: group reads view.groupHp, not poolHp; without groupHp it throws (casters.ts builds it)", ...);
test("groupHealth: the living players of the target's subgroup within 100 yd of the healer, as float percents; none without a target", ...);
test("in a Marrowgar scenario: three group-2 members at 60 % hold the condition at a group-2 heal target, not at a group-1 one", ...);
```

- [ ] **Step 2: Run it to see it fail.**
- [ ] **Step 3: Build it.**
  - rotation.ts: `{ membersBelow: number; count: number; group?: true }`; the shape match filters `group` out of the key set (as `mine`),
    then accepts `group: true` only on membersBelow; `Check.group?: true`. evaluate:

```ts
    case "membersBelow": {
      const list = c.group ? view.groupHp : (view.poolHp ?? []);
      if (c.group && list === undefined) throw new Error("decide: a group membersBelow needs view.groupHp (casters.ts builds it for the entry's target)");
      const hurt = list!.filter((h) => h <= n).length;
      return { holds: hurt >= c.count!, value: hurt };
    }
```

  - healTarget.ts [Fable, 6 Dec 2026, answer 5]: the subgroup and the 100 yd are mod-playerbots'; only "the pool is not applied" is ours:

```ts
/**
 * The health of the target's raid subgroup for a group count (S7c1, the spec's Prayer of Healing [Fable, 6 Dec 2026, Q12; answer 5]):
 * the living players of `target`'s Unit.group within SIGHT_DISTANCE (100 yd) of the healer, as mod-playerbots' AoeHealValue reads its
 * members (PB Ai/Base/Value/AoeHealValues.cpp l.32–36; the percent l.38). Ours: the slot's pool is not applied (Prayer of Healing heals
 * the target's party, not the pool).
 */
export function groupHealth(world: World, healer: Unit, target: Unit | null): number[] {
  if (!target) return [];
  return inWorld(world).filter((u) => u.kind === "player" && u.alive && u.group === target.group && distance2d(healer, u) < SIGHT_DISTANCE)
    .map((u) => f(f(f(u.hp) / f(u.maxHp)) * 100));
}
```

  - casters.ts: when a rotation has a group condition, the view of each entry target that an entry with that condition names gets
    `view.groupHp = groupHealth(world, unit, world.units[targetId] ?? null)`, built with the view (lazily, once per decision).
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical).

---

### Task 5: The editor: target, option, condition and flag, enGB and deDE

**Files:** `src/tactics/rotationEdit.ts`, `src/tactics/rotationWords.ts`, `src/tactics/RotationTab.ts`, `src/tactics/labels.ts`,
`docs/BROWSER-TEXT.md`; tests in `tests/tactics-rotation-edit.test.ts` and the words test (grep `targetInMelee` in tests/).

- [ ] **Step 1: Write the failing tests:**
  - the form round trip: `{ cooldownRunning: "rapture", is: true }` ↔ form ↔ cond, and `{ membersBelow: 65, count: 3, group: true }` ↔
    form (`group: true`) ↔ cond; `withForm` to and from both kinds keeps the members kind's count and group;
  - `setTarget` to `shield` keeps `noTanks` off; `setNoTanks(d, i, true)` sets it; `setTarget` away from `shield` deletes `noTanks`;
  - the words in both locales for each new text below; the entry summary `at the member to shield (tanks left out)`.
- [ ] **Step 2: Build it.** The words (ours; the German is the planner's):
  - target: `shield: "the member to shield"` / `"das abzuschirmende Mitglied"`;
  - the option: `noTanks: "leave the tanks out"` / `"Tanks auslassen"`; the summary suffix `" (tanks left out)"` / `" (ohne Tanks)"`;
  - kind `cooldownRunning` (choice (a), accepted by Fable: words and BROWSER-TEXT rows like any condition): `"Cooldown running"` / `"Laufende Abklingzeit"`; subject `aura` (any name); compares `["yes", "no"]`;
  - conds: `cooldownRunningIs: "{spell} is on its cooldown"` / `"{spell} hat Abklingzeit"`; `cooldownRunningIsNot: "{spell} is not on
    its cooldown"` / `"{spell} hat keine Abklingzeit"`;
  - the members kind's flag: `groupField: "of the target's group"` / `"der Gruppe des Ziels"`; cond `membersBelowGroup: "at least {count}
    members of the target's group are at or below {n} %"` / `"mindestens {count} Mitglieder der Gruppe des Ziels sind bei höchstens {n}
    %"`;
  - `problems.target` (Task 1's text) also names the option: `"… a member to cure; leaving the tanks out only for the member to shield"` /
    `"… ein zu reinigendes Mitglied; Tanks auslassen nur beim abzuschirmenden Mitglied"`.
  - RotationTab.ts: a checkbox labelled `noTanks` after the target select while the entry's target is `shield`; a checkbox labelled
    `groupField` beside the members kind's count.
  - docs/BROWSER-TEXT.md: one row "`src/tactics/labels.ts` (S7c1, the Discipline Priest)" with every text above, as S6c1's row; the
    `cooldownRunning` kind and its two conditions, and the `noTanks` option, each named in it in both locales.
- [ ] **Step 3: Run** the tests, `npm test`, tsc, golden (identical).

---

### Task 6: The guide's rotation

**Files:** `src/engine/character/specs.ts` (ROTATION_SPELLS, the KITS comment), `server/rotations/disc-priest.json` (create); test
`tests/engine-pri-rotation.test.ts` (create).

- [ ] **Step 1: Read** the spec's "The rotation for S7c1" (l.516–547) and "The rotation's guide" (l.615–652), the guide summary
  (scratchpad `guide-disc-priest.md`), PB DiscPriestStrategy.cpp l.22–119 and GenericPriestStrategy.cpp l.21–66, PBC l.445–450.
- [ ] **Step 2: Write the failing test** (the rotation passed as a test rotation:
  `const rotations = { ...ROTATIONS, "priest:healer": loadRotation(JSON.parse(readFileSync("server/rotations/disc-priest.json", "utf8"))) }`):

```ts
test("it loads: every name a kit spell or an aura, the source Wowhead's guide (2023-11-11, read 2026-12-06), notes in both locales", ...);
test("Stalorent is enabled with it (buildScenario rotations option): casterState set, no model heal from her in 60 s", ...);
test("Marrowgar 10n, seed 1, 120 s: pw-shield-raid casts only at non-tank, not-full members without Weakened Soul or a shield", ...);
test("pw-shield-tank is chosen only while casterState(Stalorent).cooldowns[47537] > the decision's ms", ...);
test("prayer-of-mending goes at run.mainTank; penance at the heal pick below 85 %", ...);
test("decide over built views: below 25 % the order is pain suppression, (desperate prayer on herself), shield, penance, binding/flash", ...);
test("inner-focus only with Divine Hymn ready and 5 pool members at or below 65 %; then divine-hymn while Inner Focus is up", ...);
test("inner-fire when it is gone: remove her 48168 in the lab, the next decision casts it at herself", ...);
test("off: renew, greater-heal, power-infusion; the tank profile (a pool of tanks) uses only its entries and the shared ones", ...);
test("cures: a disease (Frost Fever 67767 on Teresa, Deathwhisper 10n) → abolish-disease; dispel-magic waits (no magic aura)", ...);
```

  The decision tests step `buildScenario` and read `eventsOf(world.events, "decision")` for `unit === stalorent.id` (entry, spell, target,
  at), with the world's units at that step for the checks; the order test uses `decide()` with hand-built views, as
  tests/engine-rotation-decide.test.ts does.
- [ ] **Step 3: Build it.**
  - `ROTATION_SPELLS["priest:healer"]` (the kit by name, then the auras the conditions read; the spec's ids):

```ts
  "priest:healer": {
    powerWordShield: 48066, penance: 53007, prayerOfMending: 48113, flashHeal: 48071, bindingHeal: 48120, greaterHeal: 48063, renew: 48068,
    prayerOfHealing: 48072, desperatePrayer: 48173, divineHymn: 64843, painSuppression: 33206, powerInfusion: 10060, innerFocus: 14751,
    hymnOfHope: 64901, dispelMagic: 988, abolishDisease: 552, innerFire: 48168,
    weakenedSoul: 6788, rapture: 47537, borrowedTime: 59891,
  },
```

    Its doc comment gains a paragraph: Weakened Soul 6788 (PW:S's ExcludeTargetAuraSpell, S7a1), Rapture 47537 (the premade's rank 3;
    its cooldown held on the rank, specificMods.ts), Borrowed Time 59891 (the talent's buff; named for the off Greater Heal), Inner Focus
    14751 and Inner Fire 48168 are their kit spells' auras.
  - `server/rotations/disc-priest.json`:

```json
{
  "spec": "priest:healer",
  "source": {
    "site": "Wowhead",
    "title": "Discipline Priest Healer Rotation, Cooldowns, and Abilities - Wrath of the Lich King Classic",
    "url": "https://www.wowhead.com/wotlk/guide/classes/priest/discipline/healer-rotation-cooldowns-abilities-pve",
    "updated": "2023-11-11",
    "read": "2026-12-06"
  },
  "notes": {
    "enGB": "The guide's raid healing as data: {spell:48066} on the members likely to be hit, most of the casts; {spell:48113} and {spell:53007} on cooldown; in an emergency {spell:48066}, then {spell:53007}, then {spell:48071}, and {spell:48120} instead when I am hurt too. Where the guide gives no order, mod-playerbots' priorities (dispels above the critical heals, {spell:552} after them, then the medium and light heals); where it gives no number, mod-playerbots' health tiers (25, 45, 65, 85 %) and mana tiers (15, 40 %): ours. The healer slot's pool chooses the profile: only tanks is tank healing, anything else raid healing. \"The member to shield\" is mod-playerbots' choice inside the pool: the lowest health, not full, within 28.5 yd, without {spell:6788} or a shield. Not as the guide: no casts before the pull (a later stage for every class), no Shadowfiend (built only if the mana test needs it), and {spell:15359} on the tank is not pursued (optional in the guide). {spell:10060} and a planned {spell:33206} are the tactics' rules, not the rotation's. The guide names no author; Wowhead's page was read in the browser (automated reading got only the page shell).",
    "deDE": "Die Schlachtzugsheilung des Leitfadens als Daten: {spell:48066} auf die Mitglieder, die wahrscheinlich getroffen werden, die meisten Zauber; {spell:48113} und {spell:53007} nach Abklingzeit; im Notfall {spell:48066}, dann {spell:53007}, dann {spell:48071}, und stattdessen {spell:48120}, wenn ich auch verletzt bin. Wo der Leitfaden keine Reihenfolge nennt, die Prioritäten von mod-playerbots (Bannungen über den kritischen Heilungen, {spell:552} danach, dann die mittleren und leichten Heilungen); wo er keine Zahl nennt, die Lebensstufen (25, 45, 65, 85 %) und Manastufen (15, 40 %) von mod-playerbots: unsere Wahl. Der Pool der Heilergruppe wählt das Profil: nur Tanks ist Tankheilung, alles andere Schlachtzugsheilung. \"Das abzuschirmende Mitglied\" ist die Wahl von mod-playerbots im Pool: das wenigste Leben, nicht voll, in 28,5 m, ohne {spell:6788} und ohne Schild. Anders als im Leitfaden: keine Zauber vor dem Pull (eine spätere Stufe für alle Klassen), kein Schattengeist (nur gebaut, wenn der Manatest ihn braucht), und {spell:15359} auf dem Tank wird nicht verfolgt (im Leitfaden freiwillig). {spell:10060} und eine geplante {spell:33206} sind Regeln der Taktik, nicht der Rotation. Der Leitfaden nennt keinen Autor; die Seite von Wowhead wurde im Browser gelesen (das automatische Lesen bekam nur das Gerüst der Seite)."
  },
  "entries": [
    { "id": "pain-suppression", "cast": "painSuppression", "target": "heal", "when": [{ "targetHpBelow": 25 }],
      "notes": { "enGB": "The guide: {spell:33206} for emergencies. Below 25 % is ours (mod-playerbots' critical tier; its \"protect party member\" at ACTION_EMERGENCY). This entry spends the 144 s cooldown a tactics rule may plan on; switch it off when the tactics plan {spell:33206}.", "deDE": "Der Leitfaden: {spell:33206} für Notfälle. Unter 25 % ist unsere Wahl (die kritische Stufe von mod-playerbots; dort \"protect party member\" mit ACTION_EMERGENCY). Dieser Eintrag verbraucht die Abklingzeit von 144 s, die eine Regel der Taktik einplanen kann; ausschalten, wenn die Taktik {spell:33206} plant." } },
    { "id": "desperate-prayer", "cast": "desperatePrayer", "target": "self", "when": [{ "healthBelow": 25 }],
      "notes": { "enGB": "The guide: {spell:48173} as a free healthstone. Below 25 % of my health is mod-playerbots' (critical health).", "deDE": "Der Leitfaden: {spell:48173} als kostenloser Gesundheitsstein. Unter 25 % meines Lebens wie mod-playerbots (kritisches Leben)." } },
    { "id": "dispel-magic", "cast": "dispelMagic", "target": "cure",
      "notes": { "enGB": "{spell:988} on a member of my pool with a harmful magic effect, above the heals as mod-playerbots ranks it (40).", "deDE": "{spell:988} auf ein Mitglied meines Pools mit einem schädlichen Magieeffekt, über den Heilungen, wie mod-playerbots es reiht (40)." } },
    { "id": "pw-shield-critical", "cast": "powerWordShield", "target": "heal", "when": [{ "targetHpBelow": 25 }, { "debuff": "weakenedSoul", "up": false }],
      "notes": { "enGB": "The guide's first emergency heal: {spell:48066}, instant, unless {spell:6788} blocks it. Below 25 % is ours (mod-playerbots' critical tier). The condition reads my own {spell:6788}; another priest's is refused when cast.", "deDE": "Die erste Notheilung des Leitfadens: {spell:48066}, sofort, außer {spell:6788} sperrt es. Unter 25 % ist unsere Wahl (die kritische Stufe von mod-playerbots). Die Bedingung liest meine eigene {spell:6788}; die eines anderen Priesters wird beim Wirken abgelehnt." } },
    { "id": "penance-critical", "cast": "penance", "target": "heal", "when": [{ "targetHpBelow": 25 }],
      "notes": { "enGB": "The guide's second emergency heal: {spell:53007} (some travel time). Below 25 % is ours.", "deDE": "Die zweite Notheilung des Leitfadens: {spell:53007} (etwas Flugzeit). Unter 25 % ist unsere Wahl." } },
    { "id": "binding-heal-critical", "cast": "bindingHeal", "target": "heal", "when": [{ "targetHpBelow": 25 }, { "healthBelow": 85 }],
      "notes": { "enGB": "The guide: {spell:48120} instead of {spell:48071} when I am hurt too. Below 25 % and my health below 85 % are ours.", "deDE": "Der Leitfaden: {spell:48120} statt {spell:48071}, wenn ich auch verletzt bin. Unter 25 % und mein Leben unter 85 % sind unsere Wahl." } },
    { "id": "flash-heal-critical", "cast": "flashHeal", "target": "heal", "when": [{ "targetHpBelow": 25 }],
      "notes": { "enGB": "The guide's third emergency heal: {spell:48071}; it consumes {spell:59891}. Below 25 % is ours.", "deDE": "Die dritte Notheilung des Leitfadens: {spell:48071}; sie verbraucht {spell:59891}. Unter 25 % ist unsere Wahl." } },
    { "id": "inner-focus", "cast": "innerFocus", "target": "self", "when": [{ "cooldownReady": "divineHymn" }, { "membersBelow": 65, "count": 5 }],
      "notes": { "enGB": "The guide: {spell:14751} on {spell:64843}, its most expensive spell. At least 5 members of my pool at or below 65 % is ours (mod-playerbots' \"medium group heal setting\", half the near group capped at 5).", "deDE": "Der Leitfaden: {spell:14751} auf {spell:64843}, den teuersten Zauber. Mindestens 5 Mitglieder meines Pools bei höchstens 65 % ist unsere Wahl (\"medium group heal setting\" von mod-playerbots, die halbe nahe Gruppe, höchstens 5)." } },
    { "id": "divine-hymn", "cast": "divineHymn", "target": "self", "when": [{ "buff": "innerFocus", "up": true }],
      "notes": { "enGB": "The guide: {spell:64843} as the raid emergency, with {spell:14751}. It heals the three lowest per tick.", "deDE": "Der Leitfaden: {spell:64843} als Notfall des Schlachtzugs, mit {spell:14751}. Sie heilt pro Tick die drei Niedrigsten." } },
    { "id": "abolish-disease", "cast": "abolishDisease", "target": "cure",
      "notes": { "enGB": "{spell:552} on a member of my pool with a disease (Deathwhisper's adherents' Frost Fever), as mod-playerbots ranks it (30).", "deDE": "{spell:552} auf ein Mitglied meines Pools mit einer Krankheit (Frostfieber der Anhänger bei Todeswisper), wie mod-playerbots es reiht (30)." } },
    { "id": "prayer-of-mending", "cast": "prayerOfMending", "target": "mainTank",
      "notes": { "enGB": "The guide: {spell:48113} on cooldown, on the main tank.", "deDE": "Der Leitfaden: {spell:48113} nach Abklingzeit, auf den Haupttank." } },
    { "id": "penance", "cast": "penance", "target": "heal", "when": [{ "targetHpBelow": 85 }],
      "notes": { "enGB": "The guide: {spell:53007} on cooldown at a low raid member. Below 85 % is ours (mod-playerbots' almost-full tier).", "deDE": "Der Leitfaden: {spell:53007} nach Abklingzeit auf ein niedriges Mitglied. Unter 85 % ist unsere Wahl (die Stufe \"fast voll\" von mod-playerbots)." } },
    { "id": "pw-shield-raid", "cast": "powerWordShield", "target": "shield", "noTanks": true, "profile": "raid",
      "notes": { "enGB": "The guide's main cast: {spell:48066} on those likely to be hit, tanks avoided. The member to shield is mod-playerbots' choice; leaving the tanks out is the guide's.", "deDE": "Der Hauptzauber des Leitfadens: {spell:48066} auf die, die wahrscheinlich getroffen werden, Tanks gemieden. Das abzuschirmende Mitglied wählt mod-playerbots; die Tanks auszulassen ist der Leitfaden." } },
    { "id": "pw-shield-tank", "cast": "powerWordShield", "target": "mainTank", "profile": "raid", "when": [{ "cooldownRunning": "rapture", "is": true }, { "debuff": "weakenedSoul", "up": false }],
      "notes": { "enGB": "The guide: a tank only while {spell:47537} is on its 12 s cooldown (a shield on a tank breaks at once and would spend the mana return).", "deDE": "Der Leitfaden: ein Tank nur, solange {spell:47537} ihre Abklingzeit von 12 s hat (ein Schild auf einem Tank bricht sofort und würde die Manarückgabe verbrauchen)." } },
    { "id": "pw-shield-main-tank", "cast": "powerWordShield", "target": "mainTank", "profile": "tank", "when": [{ "debuff": "weakenedSoul", "up": false }],
      "notes": { "enGB": "Tank healing: {spell:48066} on the tank, the guide's best emergency heal.", "deDE": "Tankheilung: {spell:48066} auf den Tank, die beste Notheilung des Leitfadens." } },
    { "id": "prayer-of-healing", "cast": "prayerOfHealing", "target": "heal", "profile": "raid", "when": [{ "membersBelow": 65, "count": 3, "group": true }],
      "notes": { "enGB": "The guide: {spell:48072} when a whole group is hurt (10-man). At least 3 members of the target's group at or below 65 % is ours.", "deDE": "Der Leitfaden: {spell:48072}, wenn eine ganze Gruppe verletzt ist (10 Spieler). Mindestens 3 Mitglieder der Gruppe des Ziels bei höchstens 65 % ist unsere Wahl." } },
    { "id": "binding-heal", "cast": "bindingHeal", "target": "heal", "profile": "raid", "when": [{ "targetHpBelow": 45 }, { "healthBelow": 85 }],
      "notes": { "enGB": "{spell:48120} when we are both hurt. Below 45 % is ours (mod-playerbots' low tier).", "deDE": "{spell:48120}, wenn wir beide verletzt sind. Unter 45 % ist unsere Wahl (die niedrige Stufe von mod-playerbots)." } },
    { "id": "flash-heal", "cast": "flashHeal", "target": "heal", "profile": "raid", "when": [{ "targetHpBelow": 45 }],
      "notes": { "enGB": "{spell:48071} as the spot heal. Below 45 % is ours (mod-playerbots' low tier).", "deDE": "{spell:48071} als gezielte Heilung. Unter 45 % ist unsere Wahl (die niedrige Stufe von mod-playerbots)." } },
    { "id": "binding-heal-tank", "cast": "bindingHeal", "target": "heal", "profile": "tank", "when": [{ "targetHpBelow": 85 }, { "healthBelow": 85 }],
      "notes": { "enGB": "Tank healing: {spell:48120} when I am hurt (the guide). Below 85 % is ours.", "deDE": "Tankheilung: {spell:48120}, wenn ich verletzt bin (der Leitfaden). Unter 85 % ist unsere Wahl." } },
    { "id": "flash-heal-tank", "cast": "flashHeal", "target": "heal", "profile": "tank", "when": [{ "targetHpBelow": 85 }],
      "notes": { "enGB": "Tank healing: {spell:48071} as the default filler (the guide). Below 85 % is ours.", "deDE": "Tankheilung: {spell:48071} als Standardfüller (der Leitfaden). Unter 85 % ist unsere Wahl." } },
    { "id": "hymn-of-hope", "cast": "hymnOfHope", "target": "self", "when": [{ "manaBelow": 15 }],
      "notes": { "enGB": "{spell:64901} below 15 % of my mana (mod-playerbots' \"low mana\"); the guide pairs it with Shadowfiend, which is not built.", "deDE": "{spell:64901} unter 15 % meines Manas (\"low mana\" von mod-playerbots); der Leitfaden kombiniert sie mit dem Schattengeist, der nicht gebaut ist." } },
    { "id": "renew", "cast": "renew", "target": "heal", "off": true,
      "notes": { "enGB": "Off: the guide calls {spell:48068} hardly ever worth it for Discipline.", "deDE": "Aus: der Leitfaden nennt {spell:48068} für Disziplin kaum je lohnend." } },
    { "id": "greater-heal", "cast": "greaterHeal", "target": "heal", "off": true, "when": [{ "buff": "borrowedTime", "up": true }],
      "notes": { "enGB": "Off: the guide casts {spell:48063} only with Heroism and {spell:59891} together; the default raid has no shaman.", "deDE": "Aus: der Leitfaden wirkt {spell:48063} nur mit Heldentum und {spell:59891} zusammen; der Standardschlachtzug hat keinen Schamanen." } },
    { "id": "power-infusion", "cast": "powerInfusion", "target": "self", "off": true,
      "notes": { "enGB": "Off: {spell:10060} belongs to the tactics (its rule names the target); the guide gives it to the damage dealer who gains most.", "deDE": "Aus: {spell:10060} gehört zur Taktik (ihre Regel nennt das Ziel); der Leitfaden gibt sie dem Schadensverursacher, der am meisten gewinnt." } },
    { "id": "inner-fire", "cast": "innerFire", "target": "self", "when": [{ "buff": "innerFire", "up": false }],
      "notes": { "enGB": "The guide: {spell:48168} always up. It comes from the build; this recasts it when its charges are gone.", "deDE": "Der Leitfaden: {spell:48168} immer aktiv. Es kommt vom Aufbau; dies wirkt es neu, wenn seine Aufladungen verbraucht sind." } }
  ]
}
```

  - The German spell names in the notes come from Spell.dbc through `{spell:id}`. The only plain-text game names are "Heroism" /
    "Heldentum" and "Shadowfiend" / "Schattengeist", which are not in her kit. Replace each with `{spell:32182}` and `{spell:34433}` if
    the notes' renderer takes any exported record (grep `{spell:` in src/tactics/rotationWords.ts), else keep the text and name it in the
    report.
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical: not in ROTATIONS).

---

### Task 7: The playbook rules' shared firing (`ruleCast.ts`)

divineSacrifice.ts holds the firing that the two priest rules repeat: the moment, the caster's request before his own decision
(`requestCast(…, { first: true })` at `max(now, readyAt)`), and "spent at the launch". It is extracted once, unchanged.

**Files:** `src/engine/ruleCast.ts` (create), `src/engine/divineSacrifice.ts`; test `tests/engine-rule-cast.test.ts` (create). The
Divine Sacrifice tests (`tests/engine-divine-sacrifice-rule.test.ts`, `tests/engine-divine-sacrifice-models.test.ts`) must pass unchanged.

- [ ] **Step 1: Write the failing test:** `ruleMomentHolds` (difficulty, stage, health at or below); `ruleSpent` (false before the first
  ask; true once a unit of the rule's slots logged a launch of the spell at or after the ask, with the launch ms recorded); `askRuleCast`
  (one pending request at most; the first ask recorded once).
- [ ] **Step 2: Build it.**

```ts
// The playbook's cast rules (S6c1's Divine Sacrifice, S7c1's Power Infusion and Pain Suppression): the firing they share, taken from
// divineSacrifice.ts unchanged. A rule fires once per attempt when its moment holds (heroism.ts's: the difficulty, the stage, the boss's
// health at or below); its caster's request goes to the runner at his next decision, before it (requestCast `first`, the trigger's priority
// above the rotation's); refused there it is dropped, and the rule asks again at a later step while none is pending, until the caster's
// cast has launched (its runner log, from the first ask on): only then is it spent.

import type { Mechanic } from "./playbook.ts";
import type { RunState, Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { inWorld } from "./world.ts";
import { casterState } from "./spells/state.ts";
import { requestCast } from "./spells/runner.ts";
import type { Intent } from "./spells/castable.ts";

/** Where a rule kind keeps its spent and asked moments in RunState. */
export interface RuleKeys { spent: "divineSacrifice" | "priestRules"; asked: "divineSacrificeAsked" | "priestRulesAsked" }

export function ruleMomentHolds(world: World, rule: Mechanic, boss: Unit): boolean {
  const run = world.run!;
  if (rule.difficulty && (rule.difficulty === "heroic") !== isHeroic(world)) return false;
  if (rule.stage !== undefined && run.stage !== rule.stage) return false;
  if (rule.health !== undefined && boss.hp * 100 > rule.health * boss.maxHp) return false;
  return true;
}

export function ruleSpent(world: World, rule: Mechanic, spell: number, keys: RuleKeys): boolean {
  const run: RunState = world.run!;
  if (run[keys.spent]?.[rule.id] !== undefined) return true;
  const asked = run[keys.asked]?.[rule.id];
  if (asked === undefined) return false;
  const launch = inWorld(world).flatMap((u) => (rule.slots.includes(run.slotOf[u.id] ?? "") ? casterState(u)?.log ?? [] : []))
    .find((l) => l.spell === spell && l.launched >= asked);
  if (!launch) return false;
  (run[keys.spent] ??= {})[rule.id] = launch.launched;
  return true;
}

export function askRuleCast(world: World, rule: Mechanic, caster: Unit, intent: Intent, keys: RuleKeys): void {
  const state = casterState(caster)!;
  if (!state.requests.some((r) => r.kind === "cast" && r.intent.spell === intent.spell))
    requestCast(caster, intent, Math.max(world.time, state.readyAt), { first: true });
  (world.run![keys.asked] ??= {})[rule.id] ??= world.time;
}
```

  divineSacrificeRules becomes: skip a spent rule (`ruleSpent`), check the moment (`ruleMomentHolds`), find the caster (its own
  `casterOf`), then `askRuleCast(world, rule, caster, { spell: DIVINE_SACRIFICE, target: caster.id }, { spent: "divineSacrifice", asked:
  "divineSacrificeAsked" })`. The order of these steps stays as today: spent, then moment, then caster, then ask. RunState gains
  `priestRules?` and `priestRulesAsked?` (Task 8 uses them; declared here so RuleKeys type-checks).
- [ ] **Step 3: Run** the new test, both Divine Sacrifice test files (unchanged), `npm test`, tsc, golden (identical).

---

### Task 8: The Power Infusion and Pain Suppression rules (engine)

[Fable, 6 Dec 2026, Q3; correction 7]: playbook rules shaped like Heroism's, set by the owner; no rule, no cast. `target` is a slot or
`mainTank`, never a member's name. Its caster is a runner priest of the rule's slots with the spell ready. A model target is allowed; its
output ignores haste (S5 question 3). The priority is PB's: "power infusion" at 41 (GenericPriestStrategy.cpp l.64), "pain suppression on
party" at ACTION_EMERGENCY (DiscPriestStrategy.cpp l.112–118), both above the rotation: `requestCast` `first`. Fable's answers 1 and 2
apply as Fable answered them: once per rule per attempt (a second moment is a second rule); the slot's first living member in raid order
(the raid order ours), waiting while that member cannot be targeted, the next living one only when it is dead.

**Files:** `src/engine/priestRules.ts` (create), `src/engine/playbook.ts` (`Mechanic.target`), `src/engine/types.ts` (RunState),
`src/engine/raidMechanics.ts`, `src/engine/character/providers.ts` (`POWER_INFUSION = 10060, PAIN_SUPPRESSION = 33206`),
`src/engine/bosses/index.ts` (icons), `src/engine/scenario.ts` (`checkPriestRules(book)` beside checkHeroismRules), `src/engine/bots.ts`
(`if (fighting) priestRules(world);` after divineSacrificeRules); test `tests/engine-priest-rules.test.ts` (create).

- [ ] **Step 1: Write the failing test** (Saurfang 10n, seed 1, the disc rotation passed as a test rotation; the playbook read from
  `server/playbooks/saurfang.json` and changed **in memory only**):

```ts
test("no rule: Stalorent casts no 10060 in 120 s, and 33206 only from the rotation's emergency entry", ...);
test("power-infusion at the pull, target 'ranged': one 10060 at Almaamanar (the slot's first living member) within 2 s of the pull; never again", ...);
test("pain-suppression at boss health 30 (Saurfang's Frenzy, boss_deathbringer_saurfang.cpp l.441–447), target mainTank: one 33206 at run.mainTank once the boss is at or below 30 %", ...);
test("the request comes before her own decision of that ms (REQUEST_FIRST): the cast launches at her next decision", ...);
test("the slot's first living member out of range or charmed: the rule waits, with no cast at another member of the slot", ...);
test("the slot's first member dead (Almaamanar killed before the pull's ask): the rule takes the next living one, Stellena", ...);
test("once per rule per attempt: after its launch no second 10060 from that rule; a second rule at a later stage casts again once ready", ...);
test("a model target (target 'melee': Teresa): 10060 held on her, no error (held and inert, S7a2 Q2)", ...);
test("buildScenario throws: no target; a target neither mainTank nor a slot; an unknown stage; health outside 1–99", ...);
test("the human's priest (controlled) never casts by rule", ...);
```

- [ ] **Step 2: Run it to see it fail.**
- [ ] **Step 3: Build it.**
  - playbook.ts `Mechanic`: `/** power-infusion, pain-suppression: whom it is cast at: a slot id (its first living member in raid order,
    the order ours) or "mainTank" (S7c1 [Fable, 6 Dec 2026, Q3; correction 7; answer 2]). */ target?: string;` The `stage` and `health` comments name the two
    new kinds. If playbook.ts or the editor's save path validates mechanic fields (grep `lead` and `distance` in src/engine/playbook.ts and
    src/tactics/), add `target` there.
  - types.ts RunState: `/** The priest rules spent this attempt (priestRules.ts, S7c1): the ms its cast launched, by rule id. */
    priestRules?: Record<string, number>; priestRulesAsked?: Record<string, number>;`
  - `src/engine/priestRules.ts`:

```ts
// Power Infusion and Pain Suppression as playbook rules (stage S7c1, spec "Playbook-driven cooldowns" [Fable, 6 Dec 2026, Q3]): engine-wide
// mechanic kinds every boss module carries (raidMechanics.ts), fired by bots.ts each step through ruleCast.ts. Each names its target, a
// slot or the main tank [correction 7]; its caster is a runner priest of its slots whose kit holds the spell. The priority is mod-playerbots'
// trigger's, above the rotation: "power infusion" 41 (PB Ai/Class/Priest/Strategy/GenericPriestStrategy.cpp l.64), "pain suppression on
// party" ACTION_EMERGENCY (DiscPriestStrategy.cpp l.112–118). Without a rule no bot casts Power Infusion; the rotation's emergency Pain
// Suppression entry stays (correction 6).

import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { inWorld } from "./world.ts";
import { PAIN_SUPPRESSION, POWER_INFUSION } from "./character/providers.ts";
import { KITS } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast } from "./spells/runner.ts";
import { askRuleCast, ruleMomentHolds, ruleSpent, type RuleKeys } from "./ruleCast.ts";

/** The rule kinds and their spells. */
export const PRIEST_RULES: Readonly<Record<string, number>> = { "power-infusion": POWER_INFUSION, "pain-suppression": PAIN_SUPPRESSION };
const KEYS: RuleKeys = { spent: "priestRules", asked: "priestRulesAsked" };

/** Throws on a priest rule that cannot fire as written (buildScenario): a stage the playbook lacks, a health outside 1–99, no target, a target that is neither mainTank nor a slot. */
export function checkPriestRules(book: Playbook): void {
  for (const rule of book.mechanics ?? []) {
    if (PRIEST_RULES[rule.kind] === undefined) continue;
    const where = `the playbook "${book.boss}": ${rule.kind} rule ${rule.id}`;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`${where}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`${where}: health must be 1–99`);
    if (rule.target === undefined) throw new Error(`${where}: no target (a slot or mainTank)`);
    if (rule.target !== "mainTank" && !book.slots.some((s) => s.id === rule.target)) throw new Error(`${where}: target "${rule.target}" is neither mainTank nor a slot`);
  }
}

/**
 * The rule's target [Fable, 6 Dec 2026, answer 2]: the living main tank, or the slot's first living player in raid order (the raid order
 * ours). A dead member is passed over to the next living one; a living one that cannot be targeted (range, a charm: ruleCaster's canCast)
 * makes the rule wait, never passing to the next member.
 */
function ruleTarget(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  if (rule.target === "mainTank") { const t = run.mainTank === null ? undefined : world.units[run.mainTank]; return t?.alive ? t : undefined; }
  return inWorld(world).find((u) => u.kind === "player" && u.alive && run.slotOf[u.id] === rule.target);
}

/** The first living runner priest of the rule's slots (raid order), not the human's, whose kit holds the spell and who may cast it now or after his GCD. */
function ruleCaster(world: World, rule: Mechanic, spell: number, target: Unit): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "priest" && u.alive && !u.ai.controlled && casterState(u) !== undefined
    && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[`${u.cls}:${u.role}`]?.includes(spell)
    && [null, "gcd"].includes(canCast(world, u, { spell, target: target.id }, world.time)));
}

/** The priest rules at this step: once per rule per attempt [Fable, 6 Dec 2026, answer 1], at its moment, through ruleCast.ts. While no target or caster qualifies it waits. */
export function priestRules(world: World): void {
  const run = world.run;
  if (!run || world.combatStart === null) return;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss?.alive) return;
  for (const rule of world.playbook?.mechanics ?? []) {
    const spell = PRIEST_RULES[rule.kind];
    if (spell === undefined || ruleSpent(world, rule, spell, KEYS) || !ruleMomentHolds(world, rule, boss)) continue;
    const target = ruleTarget(world, rule);
    const caster = target && ruleCaster(world, rule, spell, target);
    if (target && caster) askRuleCast(world, rule, caster, { spell, target: target.id }, KEYS);
  }
}
```

    `RunState.mainTank` is `number | null` (types.ts l.239). `POWER_INFUSION` and `PAIN_SUPPRESSION` are new in providers.ts, beside
    `DIVINE_SACRIFICE` (l.107); grep first and reuse a constant if another module already names 10060 or 33206.
  - raidMechanics.ts gains (labels ours; the German is the planner's):

```ts
  "power-infusion": {
    rule: "power-infusion", icon: "powerInfusion",
    label: {
      enGB: "{spell:10060}: a living priest bot of these slots casts it once per attempt at the rule's target (the first living member of a slot, or the main tank), at the pull or at the rule's stage or boss health. A model member's output ignores haste. Without this rule no bot casts it.",
      deDE: "{spell:10060}: Ein lebender Priester-Bot dieser Gruppen wirkt den Zauber einmal pro Versuch auf das Ziel der Regel (das erste lebende Mitglied einer Gruppe oder den Haupttank), beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel. Die Leistung eines nachgebildeten Mitglieds liest kein Tempo. Ohne diese Regel wirkt ihn kein Bot.",
    },
  },
  "pain-suppression": {
    rule: "pain-suppression", icon: "painSuppression",
    label: {
      enGB: "{spell:33206}: a living priest bot of these slots casts it once per attempt at the rule's target (the first living member of a slot, or the main tank), at the pull or at the rule's stage or boss health, for a planned burst. The rotation's emergency entry (below 25 %) spends the same cooldown.",
      deDE: "{spell:33206}: Ein lebender Priester-Bot dieser Gruppen wirkt den Zauber einmal pro Versuch auf das Ziel der Regel (das erste lebende Mitglied einer Gruppe oder den Haupttank), beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, für einen geplanten Schadensstoß. Der Notfalleintrag der Rotation (unter 25 %) verbraucht dieselbe Abklingzeit.",
    },
  },
```

  - bosses/index.ts icons: `powerInfusion: POWER_INFUSION, painSuppression: PAIN_SUPPRESSION`.
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical: no playbook holds either rule).

---

### Task 9: The two rules in the editor

**Files:** `src/tactics/editing.ts` (`addPriestRule(book, kind)`), `src/tactics/Lists.ts`, `src/tactics/Inspector.ts`,
`src/tactics/TacticsPage.ts`, `src/tactics/labels.ts`, `docs/BROWSER-TEXT.md`; tests beside the Divine Sacrifice editor tests (grep
`addDivineSacrificeRule` in tests/).

- [ ] **Step 1: Write the failing tests:** `addPriestRule(book, "power-infusion")` adds `{ id: "power-infusion", kind, slots: every slot,
  target }` with the default target (ours: the playbook's first slot whose `who.role` is `ranged`, else `mainTank`); `"pain-suppression"`
  defaults to `mainTank`; a second rule of a kind gets `-2`; TacticsPage names a rule without the owner's label by Spell.dbc's name.
- [ ] **Step 2: Build it.**
  - Lists.ts: `Add {spell}` (the existing `addHeroism` words) for each kind while the raid holds a priest healer
    (`m.cls === "priest" && m.role === "healer"`). Unlike Heroism, a second rule of a kind may be added: a second moment is a second rule [Fable, 6 Dec 2026, answer 1].
  - Inspector.ts: the two kinds get Heroism's moment fields and the remove button, plus a `Target` select: `[["mainTank",
    l.members.mainTank], ...slots]`. The hints: no priest healer in the raid; for Power Infusion, that a model member's output ignores
    haste.
  - TacticsPage.ts: the Spell.dbc name for a rule without a label (10060, 33206).
  - labels.ts, both locales (ours; the German is the planner's): `ruleTarget: "At"` / `"Auf"`; `noPriestHealer: "No priest healer in the
    raid: the rule does nothing."` / `"Kein Priester-Heiler im Schlachtzug: die Regel tut nichts."`; `modelHaste: "A model member's output
    ignores haste."` / `"Die Leistung eines nachgebildeten Mitglieds liest kein Tempo."`.
  - docs/BROWSER-TEXT.md: the row of Task 5 gains these words and the two raidMechanics.ts descriptions.
- [ ] **Step 3: Run** the tests, `npm test`, tsc, golden (identical).

---

### Task 10: The mana test (it may stop the plan here)

The spec (l.568–572) [Fable, 6 Dec 2026, correction 12]: in the three 10N fights (seeds 1, 7, 42) and in Deathwhisper 10H, can she still
cast her cheapest rotation spell without a precondition until the boss dies? Ours: Flash Heal 48071, Binding Heal 48120, Renew 48068, Prayer
of Healing 48072. PW:S needs a target without Weakened Soul; Penance, PoM and Divine Hymn have cooldowns.

[Fable, 6 Dec 2026, answer 3]: in Deathwhisper 10H the test runs to the run's end (the wipe, the kill or 600 s) and counts her margin while
she lives. A wipe is not a FAIL; a negative margin is. Every run reports how many seconds it covered: her time alive from the pull, beside
the run's length. If she dies before the run ends, the rest of that run is "not verified", not a pass, and the report says so per run.

**Files:** `tools/healer-mana.ts`; its test where Durgur's is (grep `MANA_UNITS` in tests/).

- [ ] **Step 1: Generalise:**
  - `MANA_UNITS.Stalorent = { spec: "priest:healer", file: "server/rotations/disc-priest.json", cheapest: [48071, 48120, 48068, 48072] }`
    (ours, the spec's list);
  - `--difficulty <10n|10h|25n|25h>` (default 10n), passed to buildScenario; the output line names it;
  - the Innervate line prints only for the druid; for the priest it prints her Hymn of Hope casts (64901) and Rapture's mana (47755
    energize events from her: their count and sum);
  - `ManaRun` gains `covered` (seconds from the pull while she lived) and `diedAt` (seconds, or null). Each run's line prints `covered
    <s> of <run s>` and, when she died before the run's end, `NOT VERIFIED after <diedAt> s (she died)`. Such a run is neither PASS nor
    FAIL on its own: its verdict is `FAIL` with a negative margin in the covered part, else `PARTIAL`; the closing line counts PASS,
    PARTIAL and FAIL separately. A PARTIAL does not stop the plan; it is listed under "not verified" in the night report.
  - A test: `cheapestHeal(stalorent, MANA_UNITS.Stalorent.cheapest)` in the lab picks the lowest of the four costs (Renew, an instant,
    with Mental Agility).
- [ ] **Step 2: Run** (controller's CPU window):

```bash
node tools/healer-mana.ts --unit Stalorent --rotations-only
node tools/healer-mana.ts --unit Stalorent --rotations-only --bosses deathwhisper --difficulty 10h
```

  **A FAIL stops the plan before Task 13.** Report the covered seconds, the margins, the first short ms and the casts by spell per run, and stop. No constant is
  retuned [Fable, 6 Dec 2026, Q4]. The Shadowfiend 34433 and its glyph 58228 come first then (spec l.62, l.572), as a new question to
  Fable through the controller. A FAIL is first suspected as an engine bug (a cost without Mental Agility or Soul Warding, Rapture not
  firing on models, the five-second rule never ending), checked against S7b's mana comparisons before it is reported.

---

### Task 11: The no-double-count tests in the fights

[Fable, 6 Dec 2026, Q6]: one path each for Renewed Hope 63944 and Inspiration 15359; FIXED_SHARE holds her three cast buffs; keepDebuff's
Infinity never touches a runner's own aura (S6c1's test stands). S7a2 Task 13 built the paths. These tests pin them in the fights with her on
the runner.

**Files:** `tests/engine-pri-provisions-fight.test.ts` (create). No engine change unless a test fails; then fix at the source and report.

- [ ] **Step 1: Write the tests** (Marrowgar 10n and Deathwhisper 10n, seed 1, 180 s, the disc rotation as a test rotation; step the world
  with `buildScenario` and watch `world.run.buffs.cast` after each step):

```ts
test("the build: her 48162, 48074, 48170 are fixed shares (owner Stalorent, fixed: true); 63944 and 15359 are proc provisions, not fixed", ...);
test("no 15 s timer for her: run.renewedHopeReady has no entry for Stalorent at any step", ...);
test("every 63944 entry from her starts at a step where her PW:S 48066 landed (an aura event, source her); two starts are ≥ 15 s apart", ...);
test("every 15359 entry from her starts at the ms of a crit heal from her on that member (heal event, crit); at least one in 180 s", ...);
test("no model heal from her: every heal event from her names a spell; modelHeal never ran (it throws for a runner healer)", ...);
test("after her death (killed at 60 s): her 63944 entries keep their end (start + 60 s) and are not renewed", ...);
test("each member's cast list holds at most one 63944 and one 15359 from her at any step", ...);
```

  If the first seed holds no Inspiration in 180 s, pick the first seed that does, and say so in the test's comment (as the druid's decurse
  test did).
- [ ] **Step 2: Run** them, `npm test`, tsc, golden (identical).

---

### Task 12: The sims with Stalorent, before golden

**Files:** `tools/sim.ts` (`--rotation <file>` for `--dps`: loads the file and passes `{ ...ROTATIONS, [spec]: loadRotation(…) }` to
`simulate`'s `rotations`).

- [ ] **Step 1:** Add the option, with one line in the usage comment.
- [ ] **Step 2:** Run the stage's sims (the "Rules" list) with `--rotation server/rotations/disc-priest.json`, seeds 1, 7, 42.
  - Fix every throw at its source, each named in the report with its AzerothCore line.
  - Watch especially:
    - a melee hit on her under Inner Fire (the armour prerequisite);
    - Dispel Magic at a boss aura (Saurfang's Mark of the Fallen Champion 72293 and Rune of Blood 72410: their Dispel type and
      attributes decide; dispel.ts);
    - Prayer of Mending jumping from a model holder;
    - a charmed Stalorent in Deathwhisper 10h and 25: bots.ts keeps the model heal at the boss, as for Khaonan.
  - A boss that stops dying is reported with the numbers and never tuned. The plan stops before Task 13 then.
- [ ] **Step 3:** The table before (Task 0) → after, per fight and seed: the kill time or the wipe, deaths, Stalorent's healing per second
  (before: the model's), her casts by spell, the PW:S absorbed on models.

---

### Task 13: Stalorent on (the declared golden step)

**Files:** `src/engine/rotations.ts`, `src/engine/casters.ts` (head comment: Stalorent since S7c1), `src/engine/character/specs.ts`
(the KITS comment: "on the runner since S7c1"), `tests/engine-pri-kills.test.ts` (create), `tests/golden/marrowgar.json`.

- [ ] **Step 1: The kill test** (before the switch, with the rotation passed; after it, through ROTATIONS):

```ts
for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1: the boss dies; Stalorent cast her rotation; no model heal from her; a PW:S on a model member`, () => {
    // simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 }):
    // r.summary.over === "boss"; ≥ 50 decisions with a spell from her; every heal event from her names a spell (no spell 0);
    // an aura event 48066 on, source her, on a unit that is no runner (a model member: Teresa, Ocnan, Stellena, Kalexand or Yegos).
  });
}
```

- [ ] **Step 2:** `rotations.ts` loads `disc-priest.json` (`ROTATION_SOURCES` gains `"disc-priest": discPriest`).
- [ ] **Step 3: The declared change.**
  - `node tools/golden.ts --first-diff-from .golden-before/stalorent --own Stalorent`. Every changed run's first difference is her own
    event or follows from her play. Expected:
    - her first decision at the pull;
    - the models' 15359 and 63944 that came from her model rolls and timer are gone;
    - a shield's absorb on a model member;
    - a Renewed Hope from her first PW:S instead of the build's timer;
    - an Inspiration from a real crit instead of a model roll.
  - **The diff report for the controller, before `--write`:**
    - the first changed event per run, grouped into these categories with counts, and any run whose first difference is NOT own, named;
    - the sims' before-and-after table (Task 12);
    - every boss that died before still dies;
    - no constant retuned.
  - `npm test`: each test that changes is named with its cause. Expected: engine-casters-bosses (she is enabled), engine-rotation-store
    (the file list), engine-recording (she carries mana), and the S7a2 fight tests that assumed her model (engine-pri-power-infusion's
    "on a model in a fight").
  - `node --test tests/engine-speed.perf.ts` passes (the 30 s criterion).
- [ ] **Step 4:** When the controller has seen the report: `node tools/golden.ts --write`, then `node tools/golden.ts` (`all 36 runs
  identical`), then save `.golden-before/stalorent-on`. Otherwise stop and report.

---

### Task 14: The open points, the browser check, the night report, the gates

- [ ] **Step 1: runner.ts "Open points S7c1 adds"** (docs/superpowers/plans/2026-12-07-disc-priest-s7c1.md):
  - `shield` is PB's chooser inside the pool; ties go to the later member (MinValueCalculator `>=`); charmed members are not skipped,
    and castability refuses them;
  - `noTanks` leaves every role tank out, the off tank included (ours, accepted by Fable); the rule's target is a slot's first living
    member in raid order (the raid order ours), waiting while that member cannot be targeted, the next living one when it is dead
    [Fable, 6 Dec 2026, answer 2];
  - "Weakened Soul down" reads only her own Weakened Soul (the `debuff` condition); another priest's is refused by castability. Revisit
    it when a second priest can be in a raid [Fable, 6 Dec 2026, answer 4];
  - the `group` flag reads the target's subgroup within 100 yd (mod-playerbots' AoeHealValue, AoeHealValues.cpp l.32–36); that the
    slot's pool is not applied is ours [Fable, 6 Dec 2026, answer 5];
  - the priest rules fire once per rule per attempt; a second moment is a second rule [Fable, 6 Dec 2026, answer 1];
  - mana-test runs in which she died early are "not verified" after her death [Fable, 6 Dec 2026, answer 3];
  - Inner Focus can be spent by a higher entry between its cast and Divine Hymn (ours, as written);
  - no pre-pull casts, no Shadowfiend (unless the mana test reopened it).
- [ ] **Step 2: The browser check** (headless, the scratchpad's `shoot.mjs`, against the running `web` server; no dev-server restart;
  one worktree at a time; nothing saved):
  - tactics page, boss Saurfang, deDE then enGB;
  - the Rotation tab "Priest (Healer)": the entries, the target "the member to shield" / "das abzuschirmende Mitglied" with "leave the
    tanks out" ticked, the condition "Rapture is on its cooldown" (deDE with Spell.dbc's name), the group flag on Prayer of Healing;
  - the rules list: "Add Power Infusion", "Add Pain Suppression" (Spell.dbc names), and the Inspector's target select and hints.

  Say what was checked. The training page as the healer is S7c2's.
- [ ] **Step 3: `docs/NIGHT-REPORT.md`**: "Discipline Priest S7c1: Stalorent on the runner, and the fights (date)". It holds:
  - what was built, and where the code differed from the plan;
  - Fable's decisions used;
  - the mana table;
  - the sims table;
  - the golden step's categories;
  - open [I] points, what was not verified, the checks.
  - **Proposals for the owner's playbooks** (not applied; the owner adds them in the editor if he wants them):
    - **Marrowgar:** `power-infusion`, slots `healers`, target `ranged` (Almaamanar, a runner mage, whose haste counts), at the pull.
      No Pain Suppression rule: Bone Storm hits the raid, not the tank; the emergency entry covers him.
    - **Deathwhisper:** `power-infusion`, target `ranged`, at the pull (the mana barrier phase); `pain-suppression`, target `mainTank`,
      at stage `phase-two` (she turns to melee the tank).
    - **Saurfang:** `power-infusion`, target `ranged`, at the pull; `pain-suppression`, target `mainTank`, at boss health 30 (Frenzy
      72737, boss_deathbringer_saurfang.cpp l.441–447).
- [ ] **Step 4: The gates:** `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical` after the write), the
  five mutant suites (dk, druid, buffs, paladin, priest; each exit 0), and the stage's sims at seeds 1, 7, 42 once more after the write
  (identical to Task 12's "after"). Stage only this plan's files.

---

## What stays open after S7c1

- The human's priest (S7c2): the bar, the frames (shields with their absorb, Weakened Soul, PoM's charges), Penance and Dispel Magic at the
  hostile selection (the Wow.exe trace), the refusal texts, the browser as the healer.
- Pre-pull casts for every class (spec l.63–64); the Shadowfiend unless the mana test needed it.
- "Weakened Soul down" with a second priest in the raid (Fable's answer 4: revisit then).
- Mana-test runs that ended in her death: their rest is not verified (Fable's answer 3).
- The open points of S7a1, S7a2 and S7b that stay open against Rising Gods (44416, Improved Flash Heal's crit part).

## Self-review against the spec

- **Stalorent on the runner:** ROTATION_SPELLS and the rotation file (Task 6); enableCasters takes her once ROTATIONS holds the file
  (Task 13; casters.ts is generic). Her model goes because a runner unit never reaches MODELS in bots.ts (l.504–509); `models.ts healer`
  stays for model healers. The healer aim `{ heal: true }`, the slot's pool, PB's chooser for `heal` and `cure` for the cures are S3c1's,
  unchanged.
- **The shield's target** with its visible "leave tanks out" option: Task 2; its words: Task 5.
- **The Rapture condition:** Task 3 (`cooldownRunning` on 47537), used by `pw-shield-tank` (Task 6); its words: Task 5.
- **The `group` flag** for Prayer of Healing: Task 4, words Task 5.
- **Two dispel types:** Task 1 (the existing code refused them).
- **The rotation, its deviations and its guide source:** Task 6. All 17 spec items are entries or `off` entries, and the tank profile's
  list is there. The deviations (no pre-pull, no Shadowfiend, PB's chooser, Inspiration not pursued, PI and planned PS by rule) are in
  the notes.
- **The Pain Suppression and Power Infusion rules by slot:** Tasks 7–9; correction 6 is in the emergency entry's note.
- **No double count in the fights:** Task 11.
- **The mana test with Deathwhisper 10H:** Task 10. It stops the plan on a FAIL.
- **The declared golden step:** Task 13, with the categories, the sims table, kills, no retuning and the 30 s criterion.
- **No priest in the lab:** dummy.json untouched.
- **Owner's files:** no playbook is edited; the rules are proposals (Task 14).

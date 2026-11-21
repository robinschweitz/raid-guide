# Boss module: recommendation and design

Status: agreed (21 Nov 2026); all ten questions of §5 are decided. Written by a Fable review at the owner's request ("frag am besten fable
und er soll auch sicherstellen, dass dadurch der beste Weg bereitet ist, um für den nächsten Boss danach
im besten Fall keine großen Änderungen an der Training-Engine machen zu müssen"). Nothing is decided
until the owner answers the questions in §5, one at a time. Line numbers of our code are from commit
94c4f14; AzerothCore lines from `.pb-build/src/server/scripts/Northrend/IcecrownCitadel/`.

## 1. Next boss: Lady Deathwhisper, Saurfang as the acceptance test

Deathwhisper forces almost every recurring mechanic family through the boundary at once; Saurfang
about half. Saurfang then proves the boundary: his change set should touch only
`src/engine/bosses/saurfang/**`, his playbook and his texts; anything else is a boundary bug.

| Family | Deathwhisper (`boss_lady_deathwhisper.cpp`) | Saurfang (`boss_deathbringer_saurfang.cpp`) | Recurs in |
| --- | --- | --- | --- |
| Adds with their own AI, waves from spawn points | waves l.570–607, 7 positions l.200–208, fanatic/adherent AIs l.670–903, entry changes l.695, 751, 808, 872 | Blood Beasts l.517–527, 1909–1951 | Valithria, Lich King, Zarithrian, Rotface, Putricide, Baltharus |
| Phase by something other than a timer | Mana Barrier breaks in `DamageTaken` l.299–331; phase-scoped timers l.288–290, 320–328 | Frenzy at 30 % l.441–449 | Putricide 80/35 %, Sindragosa 35 %, Lich King 70/40/10 %, Halion 75/50 % |
| Shield / second resource bar | mana as shield l.1127–1135 | Blood Power l.355, 567 | Valithria, Halion corporeality |
| Ground effect to leave | Death and Decay 71001, l.369–372 (a dynamic object) | none | Putricide, Rotface, Lich King, Halion, Sindragosa |
| A unit that hunts one player | Vengeful Shade l.473–483, 928–938 | beast victim l.453 | Putricide oozes, Rotface, Val'kyr |
| Tank swap on a debuff | Touch of Insignificance l.433–436; taunt-immune in heroic l.326–327 | Rune of Blood l.538–541 | Festergut, Rotface, Sindragosa, Lich King |
| Interrupt | Frostbolt l.425–428 | none | Valithria adds, Princes |
| Loss of control | Dominate Mind 0/1/1/3 targets l.403 | none | Blood Queen |
| Spread for a targeted hit | none | Blood Nova 12 yd l.1816–1840 | Festergut, Blood Queen, Sindragosa |
| Encounter-wide Berserk | 10 min l.284 | 6/8 min l.392 | all |
| Room off Marrowgar's floor | z ≈ 51 and 62.9 (l.202–208) | z ≈ 539 (l.267) | all |

Cover generically now: boss-declared conditions, unit kinds, ground zones, pursuits, incapacitating
auras, target rules, reactions by capability, starts, room, damage hook, checks, texts. Later, as
optional hooks: several bosses or a non-boss anchor (Princes, Valithria, Halion), vehicles, air phases,
line of sight.

## 2. Coupling found beyond the first survey

- The boss is assumed to be unit 0: `recording.ts`, `Timeline.ts`.
- Charges are recognised by "speed 25": `recording.ts`, `Timeline.ts`, `training/Overlay.ts`.
- `recording.ts` hard-codes the slot ids `melee/ranged/healers` as "the stack".
- A unit has no creature entry; kind → entry/display in `unitObject.ts`, `Looks.ts`, `training/main.ts`;
  `Hud.ts` filters yells by one creature id.
- Threat only towards "the boss": `abilities.ts`, `bots.ts`; "enemy" is `kind !== "player" && kind !==
  "coldflame"` in `abilities.ts`, boss-or-spike for Tab in `training/main.ts`.
- Storm state lives in the director's run state (`types.ts`, `director.ts`).
- The start leaks into a trigger and the boss script (`director.ts`, `marrowgar.ts`, `scenario.ts`).
- `playbook.ts` hard-codes the entrance; `Inspector.ts` hard-codes which triggers take `lead`.
- Floor 42 and probe 46/47 are literals in `Adapter.ts`, `FrameObjects.ts`, `WorldMap.ts`,
  `Overlay.ts`, `Visuals.ts`, `training/main.ts`.
- Unused: the playbook's `hazards` and its English-only `triggers` dictionary.
- Not covered by the 36 reference hashes: the triggers `after-storm` and `spikes`.
- Fallbacks against the locale rule: `training/main.ts` (`?? String(id)`, `?? "631"`),
  `tactics/main.ts` (`?? key`); `tools/boss-texts.ts` writes `""` for a missing deDE row.

## 3. The module

One module per boss, pure TypeScript without DOM, looked up by id (state stays serialisable).

```
src/engine/boss.ts              the interfaces below
src/engine/conditions.ts        holds(condition, ctx): the closed condition set
src/engine/creature.ts          shared creature helpers (victim, chase, swing, cast/finish)
src/engine/bosses/index.ts      BOSSES registry, bossOf(id)
src/engine/bosses/marrowgar/    index.ts (the module), script.ts (today's marrowgar.ts), texts.json
src/engine/bosses/deathwhisper/ the same
```

World gains `boss: string` (registry id = `playbook.boss`) and `encounter: Record<string, unknown>`
for the boss's fight-wide plain state.

```ts
export interface BossModule {
  id: string;
  room: RoomDef;
  units: Record<string, UnitDef>;               // key = Unit.kind
  spells: Record<string, number>;
  timers: Record<string, number>;               // name → EventMap id, for {timer} conditions
  counters?: Record<string, (world: World) => number>;
  spawn(world: World, at: Vec, facing: number): Unit;
  engage(world: World, boss: Unit, by: Unit): void;
  systems: { ai: readonly System[]; effects: readonly System[] };
  track?(world: World): void;
  hooks?: { damage?(world: World, source: Unit, unit: Unit, amount: number): number };
  triggers: TriggerDef[];
  starts: StartDef[];                           // besides the engine's "pull"
  zones(world: World): Zone[];
  pursuits(world: World): Pursuit[];
  incapacitating: readonly number[];
  targets: TargetRule[];
  mechanics: Record<string, MechanicDef>;
  reactions: Record<string, ReactionDef>;
  berserk: { spell: number; after: (d: World["difficulty"]) => number };
  cap: number;
  checks: CheckDef[];
  marks(world: World): Mark[];
  show: ShowDef;
  texts: BossTexts;
}
```

### Triggers as data

```ts
type Condition =
  | { casting: string } | { aura: string }
  | { timer: string; within: "lead" | number }
  | { alive: string }
  | { hpBelow: number } | { counter: string; below?: number; atLeast?: number }
  | { ended: string; within: number }
  | { engaged: true } | { all: Condition[] } | { any: Condition[] } | { not: Condition };
interface TriggerDef { id: string; when: Condition; edge?: true; lead?: number; label: Words }
```

- The engine keeps `normal`, `countdown`, `pull`; Marrowgar's six become data
  (`storm-first = all[{aura:"boneStorm"}, {counter:"charges", below:1}]`).
- `edge: true` replaces the `EDGE` set, explicit rather than derived.
- `ended` keeps its memory in `world.encounter` through the module's `track()`.
- A start may name a trigger that holds through its countdown (`StartDef.holds`).
- Editor: the trigger list is the engine's three plus `module.triggers`; `label` in enGB and deDE with
  `{spell:id}` / `{unit:entry}` placeholders filled from game data; `lead` on the definition.

### Units and frame extras

- `Kind` becomes `"player" | "boss" | string`; `UnitDef { entry, display?, attackable, shown,
  staysDead?, icon? }`; `Unit` gains `entry` and `attackable` at spawn. Marrowgar keeps "spike" and
  "coldflame", so the hashes stay.
- `Unit.power?` (optional, absent from JSON while undefined) arrives with Deathwhisper.
- `Frame.patches` and `Frame.charge` become `Frame.marks` (`zone` and `line` primitives); the maps,
  the overlay and the visuals draw them by spell id.

### Bot reflexes, rules, reactions

- Cannot act: holds an aura in `module.incapacitating`.
- "avoid aoe" stays the playbook's `allow` name and reads `module.zones(world)`.
- Targets: the first rule with a living unit in reach, nearest, tie by id, else the boss. The playbook
  gains a `target` rule (kill order is the owner's tactics).
- Reactions: `Placement.react` names a `module.reactions` entry; the engine handles "a pursuit aims at
  this bot within reactDistance, once per pursuit key".
- Mechanic rules: the playbook keeps `far-spike`; the module maps it to the engine rule type `reach`.
  Deathwhisper adds `taunt-at-stacks` and `flee-pursuit`, each built once in the engine.

### Starts, room, cap, checks, text

- `StartDef { id, label, countdown, holds?, prepare? }`; `Start` becomes `string`.
- `RoomDef { map, home, facing, entrance, floor, probe, cut, lines, loadingScreen, castBarHeight }`.
- `cap` replaces `FIGHT_CAP`.
- `Summary` = generic part + `checks: { id, value }[]`; `CheckDef { id, label, measure, shownFor?,
  bad?, batch: "sum" | "tally" | "none" }`.
- `ShowDef { casts, swings, hudAuras, timeline, icons }` replaces the editor's and training page's
  spell lists; `GameNames` shrinks to `spell(id)`, `creature(entry)`, `normal`, `heroic`.
- Text sources unchanged: Spell.dbc (names, icons), `tools/boss-texts.ts` → `bosses/<id>/texts.json`
  (creature names, yells), GlobalStrings and Map.dbc, `Words` for tool sentences. Yells resolve by the
  speaking unit's entry. One test fails on any text without both locales; the fallbacks in §2 go.

## 4. Migration order

Steps 1–6 and 8 keep the 36 reference hashes identical; step 7 through a legacy projection in the
harness.

1. Registry and shell: `boss.ts`, `bosses/index.ts`, `bosses/marrowgar/{index,script}.ts`,
   `world.boss`; `scenario.ts` reads the module; `boss(world)` instead of unit 0.
2. Triggers: `conditions.ts`, `director.ts`, `types.ts`, `scenario.ts`; unit tests for `after-storm`
   and `spikes`.
3. Zones, pursuits, incapacitated, targets, reactions, mechanics: `bots.ts`, `director.ts`,
   `playbook.ts`.
4. Unit flags: `types.ts`, `world.ts`, `abilities.ts`, `training/unitObject.ts`, `Looks.ts`,
   `tactics/frameUnits.ts`, `training/main.ts`.
5. Starts, room, cap: `scenario.ts`, `playbook.ts`, the editor and training page files, `tools/sim.ts`.
6. Names, spells, texts, labels; the locale test.
7. The one shape change: `Frame.marks`, `Summary.checks`, a generic `Why`; new golden hashes after the
   legacy projection matches.
8. `engine/creature.ts` from the script. Gate: no "marrowgar|spike|coldflame|storm" in `src` outside
   `bosses/marrowgar/` and tests.
9. Deathwhisper 10N phase 1 (threat for any attackable unit, `hooks.damage`, `Unit.power`, the
   `target` rule).
10. Phase 2 (`taunt-at-stacks`, `flee-pursuit`, interrupt, the Shade, starts "phase 2" and "wave").
11. Heroic (Dominate Mind, phase-2 waves, taunt immunity).
12. Saurfang as the acceptance test.

Marrowgar's hashes stay identical through steps 9–12.

## 5. Questions for the owner (one at a time)

1. Next boss: Lady Deathwhisper, then Saurfang as the proof. Recommended. **Decided (owner, 21 Nov
   2026): yes, Deathwhisper.**
2. Triggers as data conditions rather than per-boss functions. Recommended. **Decided (owner, 21 Nov
   2026): yes, as data.**
3. One declared shape change (step 7), proven through a legacy projection, then new golden hashes.
   Recommended. **Decided (owner, 21 Nov 2026): yes, change it.**
4. Commit the reference harness (e.g. `tools/golden.ts` plus a test). Recommended. **Decided (owner,
   21 Nov 2026): yes, keep it.**
5. Kill order belongs to the playbook (`target` rule). Recommended. **Decided (owner, 21 Nov 2026):
   yes, in the plan.**
6. Deathwhisper scope: 10N first, 10H with Dominate Mind last, 25 not yet; Darnavan left out.
   Recommended. **Decided (owner, 21 Nov 2026): yes, that order.** The owner's notes on normal against
   heroic, checked against `boss_lady_deathwhisper.cpp` and Spell.dbc:
   - "the boss cannot be taunted" in heroic: yes, from the barrier's break on (l.324–327, taunt state
     and attack-me effect immune).
   - "adds spawn even in phase 2" in heroic: yes, `EVENT_SUMMON_WAVE_P2` every 45 s only `IsHeroic()`
     (l.324, 328, 437–439); 10-player waves in phase 2 are one add at position 6 (l.594–605).
   - "the ghost's explosion does way more damage" in heroic: Vengeful Blast per hit is about the same
     (Spell.dbc base points 10N 71544: 17853–19147; 10H 72011: 17370–18630), but 10H has a 15 yd radius
     (25H 20 yd) where 10N has none, so in heroic it hits everyone near the target. Implicit targets
     not yet read from Spell.dbc.
   - "mind control happens in both": not in AzerothCore. Dominate Mind (71289, 12 s) is scheduled
     only when the difficulty is not 10N (l.286–287), for RAID_MODE(0, 1, 1, 3) targets (l.403: 10N 0,
     25N 1, 10H 1, 25H 3), every 40–45 s (l.410). **Decided (owner, 21 Nov 2026): follow AzerothCore
     (none in 10N) until a Rising Gods log shows otherwise; then it becomes that server profile's
     difference.**
7. Damage schools on the bots' output models for the adherents' and fanatics' auras, once Spell.dbc
   confirms them. Checked (Spell.dbc through `tools/spell-dump.ts`, `boss_lady_deathwhisper.cpp`): only
   the reanimated cultists carry them, cast at their revive after Dark Martyrdom (l.755, 876).
   Fanatic's Determination 71235: aura 87 (damage taken), school mask 1 (physical), −99 %. Adherent's
   Determination 71234: aura 87, school mask 126 (every magic school), −99 %. Shroud of the Occult
   70768 (adherents, l.865): absorbs 50000 of any school (aura 69, mask 127) plus aura 28 and a
   mechanic immunity (aura 147). Dark Transformation 70900 (deformed fanatic): +100 % damage done
   (aura 79). Dark Empowerment 70901 (empowered adherent): mechanic immunity (aura 147, mask 1794).
   **Decided (owner, 21 Nov 2026): a school per role** (tank, melee, hunter physical; ranged magic;
   [I] like the other model figures until calibrated).
8. Keep the Coldflame "stack" check's slot ids inside Marrowgar's check until playbook v3. **Decided
   (owner, 21 Nov 2026): yes, keep for now.**
9. Height. First proposal (stay 2D) withdrawn after the owner's point that Valithria's healers fly.
   Fable's revised survey: z with flight is needed for rules by Valithria (clouds in the dream within
   5 yd, `boss_valithria_dreamwalker.cpp` l.833, 843), Sindragosa (air z 247.9 against 203.4, l.172–173;
   Frost Bomb line of sight l.944, only against the Ice Tombs she spawns), the Lich King (platform z band
   840–875 l.359, death below z 700 l.985, Val'kyr carrying l.2505–2525), the Blood Princes' Kinetic Bomb
   (l.1274, 1335–1336) and the Blood Queen's and Saviana's flight; Deathwhisper only for drawing and
   the stairs; Halion and Valithria need a realm (phase), not height; no recurring rule needs line of
   sight against map geometry. Revised recommendation (b):
   - `Unit.z?` and `Unit.fly?`, optional `to.z` on point moves; `Vec` stays `{x, y}`; `dist` stays 2D and
     a `dist3` serves the rules AzerothCore checks in 3D (equal to `dist` while z is undefined);
   - movement: a walker's z follows the room's ground after each step, a flier's z moves towards `to.z`;
   - optional `z` on spawn, move, stop and FrameUnit (omitted from JSON while undefined);
   - `RoomDef.ground?(x, y, nearZ)` from a baked height field per room: a 0.5 yd grid of floor-height
     lists (stairs, balconies, two decks), the highest floor at most a step above `nearZ` (the rule of
     `WorldView.groundAt`), an empty cell meaning off the floor (the Lich King's edge); baked now from
     the dev tactics page through `view.groundAt` and a dev endpoint, shipped in the per-boss bundle;
   - reserved, not built: `Unit.realm?` (Valithria, Halion) and `BossModule.occluders?` (Sindragosa);
   - Marrowgar's room declares no ground, so every z stays undefined and his 36 hashes stay identical;
   - migration: step 4 adds z, fly, `dist3`, `to.z`; step 5 adds `RoomDef.ground` and optional z on
     zones, marks and spots; a new step 8b bakes Deathwhisper's room and proves a walker climbs her
     stairs in a node test.
   Not verified: `groundAt` on her dais and the Lich King's platform, the dream clouds' heights, the
   largest rooms' field size. **Decided (owner, 21 Nov 2026): yes, carry height (b).**
10. Make the three text fallbacks errors in step 6. **Decided (owner, 21 Nov 2026): yes, errors**,
   together with `tools/boss-texts.ts` writing `""` for a missing deDE row, and a test that every text
   of a boss module has both locales.

Not verified: Death and Decay's radius and the cultists' aura effects (Spell.dbc not read),
Deathwhisper's room in the 3D view, whether 150 s reaches a second Bone Storm on every seed.

# Boss module plan D5: Lady Deathwhisper in 10-player heroic (spec step 11)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Her fight in 10-player heroic:
- her and her cultists' 10H figures (creature_template's difficulty entries, SpellDifficulty.dbc);
- Dominate Mind;
- no taunting her after the barrier;
- phase-2 waves;
- Vengeful Blast's 15 yd radius.

The bots answer as the guides say:
- they crowd-control a mind-controlled player and do not kill them;
- without taunts, the off tank keeps its threat close enough to take her when the main tank's Touch stacks lower his;
- everyone turns on the phase-2 adds.

**Architecture:**
- **Her figures by difficulty.** Her script keeps a figure table by difficulty: health and weapon modifiers per creature entry, and spell ranges per spell.
  - **Stream ids:** The stream keeps the 10-normal spell ids. AzerothCore sends the difficulty variant, but the name and icon are the same [I]. So the pages, checks and rules need no second id.
  - **A fix:** The Empowered and Reanimated Adherent are class 2 (paladin), not 8. Their health and weapon come from class 2's row, in both difficulties.
- **Engine pieces** (built once, none of them about her):
  - `Unit.tauntImmune?` (IMMUNITY_STATE SPELL_AURA_MOD_TAUNT): `taunt()` refuses on such a creature. A `taunt-at-stacks` rule's tanks then both play for full threat on the boss, and the main tank is whoever she attacks. This is the guides' threat swap.
  - **The charm.** `BossModule.charms` lists the aura spells that turn a player against the raid (AzerothCore's charm auras).
    - A charmed player follows no order. It attacks the nearest other living player with its output model (a healer heals the boss), scaled by the charm's damage and healing auras. No bot attacks it.
    - A new rule kind, `crowd-control`, names the charm auras. A bot of its slots with a ready class crowd control (Spell.dbc: range, cast time, duration, cooldown) casts it on a charmed player not yet controlled. The charmed player then does nothing for the control's duration, at most 10 s on a player (AzerothCore `GetDiminishingReturnsLimitDuration`, SpellMgr.cpp l.324–377).
    - The training page ignores the human's input while their unit is charmed.

**AzerothCore** (`boss_lady_deathwhisper.cpp`):
- **Dominate Mind** is scheduled at 30 s after the engage, unless 10N (l.286–287). Each time she yells (l.381) and charms RAID_MODE(0, 1, 1, 3) players (l.403), then repeats every 40–45 s (l.410). The targets are players within 150 yd, alive, not her victim, and not the victim of any of her summons (l.385–399), shuffled.
- **Heroic from the break on** (l.324–328): taunt immunity (taunt state and the attack-me effect), and `EVENT_SUMMON_WAVE_P2` every 45 s.
- **SummonWaveP2 in 10-player** (l.594–605): one cultist of a random entry at position 7, the landing above the stairs.

**Creature figures, 10H** (creature_template difficulty_entry_2, creature_classlevelstats):

| Unit | Health | Weapon |
| --- | --- | --- |
| Lady Deathwhisper 38296 | 11156 × 600 (her mana stays 9328 × 350) | 165.503 × 68.3 |
| Cult Fanatic 38628 | 13481 × 15 | 173.024 × 53.8 |
| Deformed Fanatic 38634 | 13481 × 15 | 173.024 × 161.4 |
| Reanimated Fanatic 38630 | 13481 × 15 | 173.024 × 7.5 |
| Cult Adherent 38625 (class 8) | 10784 × 14 | 161.187 × 24.8 |
| Empowered Adherent 38632 (class 2) | 13481 × 14 | 173.266 × 7.5 |
| Reanimated Adherent 39000 (class 2) | 13481 × 14 | 173.266 × 7.5 |

In 10N the class-2 adherents are 13481 × 10 health and 173.266 × 7.5 weapon.

**Spells 10H** (SpellDifficulty.dbc field 3; `tools/spell-dump.ts`):

| Spell | 10N | 10H |
| --- | --- | --- |
| Shadow Bolt 71254 | 7438–9562 | 72503: 9188–11812 |
| Frostbolt 71420 | 40950–43050 | 72501: 50700–53300 |
| Frostbolt Volley 72905 | 8550–10450 | 72907: 10800–13200 |
| Death and Decay 71001 | 4500 a second | 72109: 6000 |
| Vengeful Blast 71544 | 17853–19147, no radius | 72011: 17370–18630 within 15 yd of its target |
| Necrotic Strike 70659 | 70 % weapon (heal absorb 9000) | 72491: 70 % weapon (heal absorb 14000) |
| Shadow Cleave 70670 | 14250–15750 | 72493: 19000–21000 |
| Dark Martyrdom 71236 / 70903 | 12000 | 72496 / 72499: 25000 |
| Deathchill Bolt 70594 | 6938–8062 | 72488: 8788–10212 |
| Deathchill Blast 70906 | 9250–10750 | 72486: 11563–13437 |
| Frost Fever 67767 | 1388–1612 | 67933: 1850–2150 |

Dominate Mind 71289 (no difficulty variant) lasts 12 s, with +200 % damage done (aura 79) and +500 % healing done (aura 118).

**Class crowd control** (Spell.dbc):

| Spell | Range | Cast | Duration on a player | Cooldown |
| --- | --- | --- | --- | --- |
| Polymorph 12826 | 30 yd | 1.5 s | 10 s | none |
| Cyclone 33786 | 20 yd | 1.5 s | 6 s | none |
| Hex 51514 | 20 yd | 1.5 s | 10 s | 45 s |
| Fear 6215 | 20 yd | 1.5 s | 10 s | none |
| Blind 2094 | 10 yd | instant | 10 s | 180 s |

**Guides** (Warcraft Tavern Lady Deathwhisper 10, WoW.com 2010; no heroic guide could be read: 404/403):
- Crowd-control the mind-controlled player ("Sheep, Cyclone"); do not kill them.
- Without taunts the off tank keeps threat close to take over.
- Turn on the phase-2 adds at once.
- Run from the Shades.

---

### Task 1: Figures by difficulty

**Files:** `src/engine/bosses/deathwhisper/script.ts`. Test: `tests/engine-deathwhisper.test.ts`.

- [ ] Replace the single figures with tables keyed by `"10n" | "10h"`. Name the difficulty `tier(world)`: 10N for "10n" and 25N [I: 25 is not in scope], 10H for "10h" and 25H [I].
  - `DEATHWHISPER.health`, the cultists' `CULTIST[kind].health` and `.weapon`;
  - the spell ranges `RANGES[spell][tier]` for every spell above;
  - Vengeful Blast's radius (0 in 10N, 15 in 10H).
- [ ] The class-2 adherents' figures as above, in both tiers.
- [ ] **Test:**
  - in 10H her health is 6693600 and a Cult Fanatic's 202215;
  - in 10N an Empowered Adherent's maximum health is 134810;
  - a 10H Shadow Bolt lands between 9188 and 11812.

### Task 2: Taunt immunity

**Files:** `src/engine/types.ts` (`Unit.tauntImmune?: boolean`), `src/engine/combat.ts`, `src/engine/bots.ts`, her script. Test: `tests/engine-combat.test.ts`, her tests.

- [ ] `taunt()` returns `boolean`: `false` (nothing happens, no aura, no target change) on a `tauntImmune` creature. Callers emit the taunt's `spell` event before it as now; an immune target simply ignores it.
- [ ] `bots.ts`:
  - the boss's threat factor for a tank becomes `model.threat` when `b.tauntImmune` and the tank is in the slots of a `taunt-at-stacks` rule;
  - `run.mainTank` follows `b.target` while she is immune and her target is a tank;
  - the rule's taunt is not tried on an immune boss.
- [ ] Her break in heroic sets `boss.tauntImmune = true` (l.324–327).
- [ ] Golden unchanged.

### Task 3: Charm and crowd control

**Files:**
- `src/engine/boss.ts`: `charms: readonly number[]`, and `MechanicDef` gains `{ rule: "crowd-control"; auras: readonly string[]; icon: string; label: Words }`.
- `src/engine/bots.ts`.
- Marrowgar's module: `charms: []`.
- `src/training/main.ts` (input).

- [ ] **The class crowd controls** in `bots.ts`:

```ts
/** The class crowd controls (Spell.dbc: range, cast time, cooldown; on a player at most 10 s, SpellMgr.cpp GetDiminishingReturnsLimitDuration). */
export const CROWD_CONTROL: Record<string, { spell: number; range: number; cast: number; duration: number; cooldown: number }> = {
  mage: { spell: 12826, range: 30, cast: 1500, duration: 10000, cooldown: 0 },     // Polymorph
  druid: { spell: 33786, range: 20, cast: 1500, duration: 6000, cooldown: 0 },     // Cyclone
  shaman: { spell: 51514, range: 20, cast: 1500, duration: 10000, cooldown: 45000 }, // Hex
  warlock: { spell: 6215, range: 20, cast: 1500, duration: 10000, cooldown: 0 },   // Fear
  rogue: { spell: 2094, range: 10, cast: 0, duration: 10000, cooldown: 180000 },   // Blind
};
```

- [ ] **A charmed player** holds one of `module.charms`:
  - The bots' loop gives it no orders and no reactions.
  - Unless it holds a crowd-control aura, it attacks the nearest other living player in reach, at `model.dps × 3` (+200 %); a healer instead heals the boss at `model.hps × 6` (+500 %), within its range. That is how the charm's AI uses its spells [I].
  - The charmed unit is skipped by the other bots' healing and targeting.
  - Her random targets (Shadow Bolt, Death and Decay, Summon Shade) and her cultists' first target skip charmed players. They are her allies then.
- [ ] **The crowd-control rule.**
  - Once per step, for each charmed player not under a crowd-control aura and not being controlled already, take the first bot of the rule's slots (by unit id) that is alive, not charmed, not busy, has a class control ready, and has the charmed player within range plus both hitboxes.
  - That bot emits `cast` with the cast time (or `spell` for an instant), is busy for the cast (`bot.ai.busyUntil`; it does not attack), then emits `spell` and puts the control's aura on the charmed player for the control's duration (or until the charm ends, whichever comes first).
  - The control's cooldown starts.
- [ ] **The human player.** `src/training/main.ts` ignores the human's movement and ability input while their unit holds a charm aura of the module. Find where the input is applied, and gate it there.
- [ ] Golden unchanged (no charm in Marrowgar's fight).

### Task 4: Her heroic

**Files:** her script and module, playbook.

- [ ] **Dominate Mind** (`EVENT_DOMINATE_MIND = 9`):
  - at engage, unless 10N, schedule it at 30 s;
  - it yells (text 10);
  - it charms 1 (10H) of the valid targets, shuffled, with aura 71289 for 12 s;
  - it repeats every 40–45 s;
  - the module's `charms: [S.dominateMind]`.
- [ ] **Phase-2 waves:** at the heroic break, schedule `EVENT_SUMMON_WAVE_P2 = 17` at 45 s. Each one summons a single cultist of a random entry at the landing (`doors[6]`) and repeats every 45 s.
- [ ] **Vengeful Blast** in 10H hits every player within 15 yd of its target.
- [ ] **Module:**
  - `mechanics["control-mind"]`: `{ rule: "crowd-control", auras: ["dominateMind"], icon: "dominateMind", label: … }`;
  - `show.hud` and icons gain Dominate Mind;
  - a check `charmed` (Dominate Mind auras applied, count) and a check `controlled` (crowd controls on charmed players, count).
- [ ] **Playbook:**
  - a rule `control` of kind `control-mind` for `ranged, healers`, heroic only: the mage's Polymorph, the druids' Cyclone, the warlock's Fear;
  - the swap rule's note says that in heroic the tanks swap by threat.

### Task 5: Tests, measure, check

- [ ] Her tests:
  - 10H: Dominate Mind at 30 s, a ranged or healer controls the charmed player within 3 s, and the charmed player hits no one after that;
  - the heroic break makes her taunt-immune, and Touch's stacks hand her to the other tank by threat;
  - a phase-2 wave cultist comes at the landing 45 s after the break;
  - a 10H Vengeful Blast hits players within 15 yd of its target.
- [ ] Measure 10H on six seeds for the pull, wave and phase-2 starts. A wipe is a finding: read the deaths before changing anything.
- [ ] `npm run typecheck`, `npm test`, golden, the gate.
- [ ] **Browser, the editor's heroic:**
  - the control rule;
  - a mind-controlled player in the preview (the aura on the unit);
  - the checks.
- [ ] **Browser, the training page in 10H:** the mind control and its crowd control.
- [ ] `docs/NIGHT-REPORT.md`; ask the owner to commit.

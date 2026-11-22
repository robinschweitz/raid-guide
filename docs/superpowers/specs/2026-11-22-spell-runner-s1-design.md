# Real characters, stage S1: the spell runner and the Fire Mage (design)

Owner, 22 Nov 2026: S1 as planned in the S0 design (a spell runner and the Fire Mage); the Fire Mage
played by bots only, with a rotation lab ("Bots + Labor"); the full rotation editor in S1 (after
asking Fable: "ich habe das gefühl es ist besser direkt mit dem vollen editor einzusteigen"); the
data-driven runner ("Ja, Ansatz A"). Fable's second opinion (22 Nov 2026) is folded in below.

## What S1 delivers

The raid's Fire Mage bot casts its real spells: cast times, the global cooldown, mana, travel time,
hit, crit, partial resists, Ignite, Hot Streak and Living Bomb, as AzerothCore does them. What it casts
comes from a rotation that is data, chosen by one pure function with a trace that says why. A target
dummy in the tactics editor is the lab: the owner edits the rotation there and the preview replays at
once, with a meter by spell. Every other bot keeps its output model (`MODELS`) until its stage.

## The runner (generic, reused by S2–S4)

Spells are data, as in AzerothCore; no hand-written kit with guessed numbers (`abilities.ts` stays as
it is until S2).

- **Data** (`tools/character-data.ts` into `src/generated/characters.json`): each kit spell's Spell.dbc
  record (cast time, duration and range indexes, power cost, cooldowns, GCD category, speed, effects
  with base points, die sides, aura types, trigger spells, class masks, family flags), and from the
  live `acore_world` the rows of `spell_bonus_data` (direct and DoT coefficients: Fireball 42833 1.0,
  Pyroblast 42891 1.15 / 0.05, Scorch 42859 0.4286, Fire Blast 42873 0.4286, Living Bomb 55360 DoT
  0.2, its explosion 55362 0.4) and `spell_proc` (e.g. Hot Streak −44445, Master of Elements −29074).
  A spell without a `spell_bonus_data` row takes `CalculateDefaultCoefficient` (Unit.cpp l.13283).
- **Casting** (Spell.cpp): cast time and GCD scaled by the caster's cast speed (haste), the GCD's floor
  (l.9293–9301); cooldowns; mana cost; range; a projectile's travel time,
  `floor(max(distance, 5) / speed × 1000)` ms (l.2468–2478), its hit result decided at launch (l.2462),
  its damage and procs on arrival. Times are kept in milliseconds inside the 50 ms step: a cast of
  2,143 ms ends at 2,143 ms, not at the next step (rounding would cost 1–2 % systematically).
- **Rolls** (each player's own random stream, `unitRng`): spell hit against the target's level
  (`WorldObject::MagicSpellHitResult`, Object.cpp l.3541), crit (Unit.cpp l.8892, l.8982), partial
  resists (`GetEffectiveResistChance` l.2306: 5 resistance per level above the caster for non-binary
  spells, about 3.6 % average loss at level 83; the split in `CalcAbsorbResist` l.2344).
- **Effects:** school damage (base points + die sides + spell power × coefficient, then the spell
  modifiers), periodic damage auras (ticks, their haste only where the spell's attribute says so,
  Spell.cpp l.4256), dummy auras, proc-trigger auras. A kit spell with an effect or aura type the
  runner does not know is an error at load, never skipped.
- **Spell modifiers** by family and class mask, as S0's sheet already applies them to passive auras
  (Fire Power, Spell Impact, World in Flames, Empowered Fire), now on cast
  spells: damage, crit chance, crit damage, cast time, cost.
- **Procs** (`Unit::ProcDamageAndSpell`): a check driven by `spell_proc` (family mask, spell type and
  phase, hit mask, chance, cooldown, charges) on each hit, crit, periodic tick.
- **Scripts:** where AzerothCore has a SpellScript or AuraScript, a TypeScript function keyed by spell
  id, cited by line of `scripts/Spells/spell_mage.cpp`.
- **Threat:** damage × the spell's and the caster's threat modifiers (talent auras), into the existing
  threat lists.

## The Fire Mage

The spec's talents and glyphs are S0's (mod-playerbots' premade, its sheet checked against the
server). In S1:

- Fireball, Pyroblast, Living Bomb (its explosion only on expiry or dispel, not on refresh,
  spell_mage.cpp l.766–789), Scorch, Fire Blast; Molten Armor as the self buff (already on the sheet).
- Ignite (l.710–757): 8 % per talent rank of the crit's damage spread over its ticks, the unticked
  rest of a running Ignite added (Unit.cpp l.15935–15946), applied 400 ms later
  (`MunchingBlizzlike.Enabled = 1` on the reference server).
- Hot Streak (l.1264): two crits in a row of the spells `spell_proc` names give an instant Pyroblast
  at the talent's chance; a non-crit resets the count.
- Improved Scorch's debuff on the target, Master of Elements (l.822) for mana.
- Mana: costs and the sheet's regeneration while casting, and Evocation (a channel the rotation
  casts when mana runs low).

Not in S1 (a rotation without them stays exact): Combustion, Mirror Image (needs pets, S4), the mana
gem, Molten Armor's own proc damage, interrupts and movement casting rules beyond "cannot cast while
moving".

## Rotations

A rotation is data, one per spec (`server/rotations/<spec>.json`, saved by the dev server like the
playbooks):

```ts
interface Rotation { spec: string; entries: Entry[] }
interface Entry { id: string; cast: string; when?: Cond[]; off?: true }   // when: all must hold
type Cond =
  | { buff: string; up: boolean } | { buff: string; remainsBelow: number } | { buff: string; stacksAtLeast: number }
  | { debuff: string; mine?: true; up: boolean } | { debuff: string; remainsBelow: number }
  | { cooldownReady: string } | { manaBelow: number } | { targetHpBelow: number } | { moving: boolean };
```

- Names resolve against the spec's kit; an unknown name is an error. "Or" is two entries.
- Castability (cooldown, mana, range, moving) is implicit, never written.
- A debuff on its way (a cast under way or a projectile in flight) counts as applied, so the bot does
  not cast Scorch or Living Bomb twice.
- `decide(view, rotation)` is pure: the view is what a player can know (its buffs, the target's
  debuffs, cooldowns, mana, moving), no random numbers, no world. It returns the chosen entry and a
  trace: per entry above it, why not (`off`, `not castable: <why>`, the first failing condition and
  its value).
- At each decision point (GCD or cast end) the stream gets one `decision` event (the chosen entry and
  the first reason of each entry above it), read by the timeline and the Rotation tab. The human's
  hint and scoring later call the same `decide()`.
- The Fire Mage's starting rotation follows a raid guide (source recorded in the file): Hot Streak →
  Pyroblast; Living Bomb missing on the target → Living Bomb; Improved Scorch's debuff missing or
  ending → Scorch; else Fireball.

## In the fight

- A bot whose spec has a kit and a rotation (S1: the Fire Mage) casts through the runner; its target
  is still the director's (kill order, playbook), its place too. Others keep `MODELS`.
- The human's character is unchanged in S1.
- Declared change: the reference runs change once (the mage's output); renewed after checking the
  change is only that.

## The lab and the editor

- **The target dummy** is its own entry in the editor's boss list: the Heroic Training Dummy (creature
  31146, level 83, boss rank, AzerothCore's `npc_training_dummy`), standing in Lord Marrowgar's room
  (map and floor exist; Chill of the Throne applies there, which touches only dodge); it never attacks
  and has health enough not to die within the lab's run (ten minutes). The raid setup
  works there too, so one mage or a whole raid can be tested.
- **The meter** gains rows by spell for a player's damage (Fireball, Pyroblast, Ignite, Living Bomb
  and its explosion, …), with casts, hits, crits and misses.
- **The Rotation tab** (right side, for a member with a rotation): the list of entries and, at the
  timeline's cursor, the decision and its trace. Then the full editor as a flat form: add, remove,
  reorder, toggle entries; per entry a spell and a list of conditions (kind, subject, comparison,
  number) from the closed list above; every change replays the preview. Labels in enGB and deDE
  (docs/BROWSER-TEXT.md); spell names from Spell.dbc.

## Checking it

1. **Against the reference server** (as S0's sheets): Paritymag (the Fire Mage's reference character)
   casts a fixed sequence at a Heroic Training Dummy spawned with `.npc add 31146`, through the
   client's real cast path (`CastSpellByName` by `tools/agent.ts lua`; GM `.cast` skips cast times).
   A tool captures the combat log (the client's combat log event if the reference client fires it,
   else the damage log packets through `packets --match`) and stores it as a fixture
   (`tests/fixtures/spells/`).
   - Exact: each spell's non-crit range, the crit multiplier, each Ignite tick against the crit before
     it, Living Bomb's ticks and explosion, cast and GCD durations, mana per cast.
   - Statistical, over at least 2,000 casts: hit, crit, Hot Streak and resist rates within binomial
     intervals.
2. Tests of the runner's rules with hand-worked cases citing the lines above; `decide()` tests on
   views.
3. The lab in the browser: the dummy, the trace, an edit that changes the casts, the meter by spell;
   the bosses still die.

## Build order

1. Data export (Spell.dbc fields of the kit, `spell_bonus_data`, `spell_proc`).
2. The cast pipeline: millisecond timing, GCD, haste, cooldowns, mana, travel time.
3. Hit, crit, partial resists; direct and periodic damage with spell modifiers; threat.
4. Procs and the mage's scripts (Ignite with its 400 ms delay, Hot Streak, Living Bomb, Improved
   Scorch, Master of Elements).
5. The reference capture tool, the fixtures and the tests against them.
6. Rotations, `decide()`, the trace and the `decision` event; the Fire Mage bot casts through them.
7. The target dummy in the editor and the meter by spell.
8. The Rotation tab: the list and trace first, then the full editor.
9. The reference runs renewed (declared), checked in the browser.

## Not in S1

The human playing the mage (S2, with the Death Knight); Combustion, Mirror Image, the mana gem;
nested or/not conditions in the editor; other specs (S2–S4); Rising Gods overrides (once logs exist).

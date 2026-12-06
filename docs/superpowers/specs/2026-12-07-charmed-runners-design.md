# Real characters, the stage between S7 and S8: charmed runners (design)

Owner: every class is to be really playable on the spell runner. Done: the Fire Mage (S1), the Blood DK (S2), the Restoration
Druid (S3), the raid buffs (S5), the Protection Paladin (S6); the Discipline Priest (S7) is being built. In S6c1 Fable decided
(Q3, answer B) that a charmed runner's stand-in hit raises no procs for now, and that "charmed runners" is its own stage, before
the next melee class. This is that stage. **It comes after S7 and before S8** (the hunter). Every later class adds its own row to
the charm spell table (its premade's table, its spells built, its test) as a task of its own stage. Design questions are settled
with Fable, not the owner. The owner is not interrupted.

**As reviewed: Fable approved this spec on 6 Dec 2026 after the corrections below.** Her answers stand in place of the questions
at the end and are marked [Fable, 6 Dec 2026, Qn]; her corrections are folded into the text and marked [Fable, 6 Dec 2026].
Our own choices are marked "ours"; models and guesses are marked [I].

Fable's verification of the two central claims [Fable, 6 Dec 2026]:
1. `SimpleCharmedAI` is dead code. It appears only at its definition (UnitAI.h l.447–451, UnitAI.cpp l.471), and
   `Unit::UpdateCharmAI` returns at once for a player (U l.12318–12321). The player path is `Player::Update` →
   `UpdateCharmedAI` on the 1 s timer (PU l.92–103, l.1977).
2. MOD_HEALING_PCT is aura 118 and is read only in `Unit::SpellHealingBonusTaken` (U l.9483–9499).

Abbreviations, all under `.pb-build/src/server` unless named otherwise:
- U = game/Entities/Unit/Unit.cpp; P = game/Entities/Player/Player.cpp; PH = game/Entities/Player/Player.h;
  PU = game/Entities/Player/PlayerUpdates.cpp; PS = game/Entities/Player/PlayerStorage.cpp; O = game/Entities/Object/Object.cpp;
- UAI = game/AI/CoreAI/UnitAI.cpp (UnitAI.h beside it); SAE = game/Spells/Auras/SpellAuraEffects.cpp;
- DW = scripts/Northrend/IcecrownCitadel/boss_lady_deathwhisper.cpp; BQL = .../boss_blood_queen_lana_thel.cpp;
  ICC = .../icecrown_citadel.cpp;
- PB = .pb-build/modules/mod-playerbots/src; SP = .pb-build/data/sql (base/db_world, updates/db_world).

Spell.dbc values were read from the client's enGB Spell.dbc through the gateway's SpellRecords reader (spell-dump).

## Why

Lady Deathwhisper's Dominate Mind takes one player in 10H and 25N and three in 25H. Since S1 the taken player may be a runner
character with a real spell kit (Valdris, Durgur, Khaonan, Almaamanar, and soon Stalorent), or the human. Today a charmed runner
does what a model bot does: bots.ts swaps in a model stand-in. That is wrong in four ways, all found while writing this design:

1. **The stand-in is not what the server does.** A charmed player on AzerothCore runs `Player::UpdateCharmedAI` once a second
   (PU l.92–103, l.1977–2199): it chases a raid member, swings at it, and casts its own damage, stun, root/fear and immunity
   spells. The stand-in strikes the nearest player with `model.dps × 3` and raises no procs (NIGHT-REPORT, S6c1).
2. **The cited path was wrong.** The S6c1 answer cited `SimpleCharmedAI` (UAI l.471, UnitAI.h l.447–451). That class is defined
   but never instantiated, and `Unit::UpdateCharmAI` (U l.12318–12321) returns at once for a player. The player path is
   `Player::UpdateCharmedAI`.
3. **"A charmed healer heals the boss" is a misreading.** bots.ts l.419–437 lets a charmed model healer heal the boss
   (`heal(world, bot, b, 0, model.hps*6*seconds)`), and deathwhisper/script.ts l.66 comments "+500 % healing". Spell 71289's
   effect 2 is `SPELL_AURA_MOD_HEALING_PCT` (118, +500), which is **healing taken**, read only in `Unit::SpellHealingBonusTaken`
   (U l.9483–9499; SAE l.183 "implemented in Unit::SpellHealingBonus"). The charmed player takes six times the healing; he does
   not heal the boss. `UpdateCharmedAI` has no healing branch at all (PU l.1977–2199).
4. **The charm's own auras are missing.** 71289 is not in characters.json; its +200 % damage done (effect 1, MOD_DAMAGE_PERCENT_DONE
   79, all schools, misc 127) and its scale aura 73261 (DW l.651–655, removed by spell_linked_spell (−71289, −73261),
   SP base l.52) are not applied.

The Deathwhisper 25H sims show why it matters: the raid wipes at 100 % after 245 / 138 / 118 s because the charm on the healers
and the stand-ins' hits kill the healers (NIGHT-REPORT, S6c1). Whether that wipe is right can only be said once the charmed
players behave as the server's do.

## What this stage delivers

- A charmed **runner** unit (bot or human) runs the server's charm AI, `Player::UpdateCharmedAI`, on a 1 s timer, with its own
  spells, a player-versus-player hit table, and the charm aura's effects.
- 71289 (and its scale aura 73261) exported and applied; the +500 % read as healing taken.
- Tree of Life and every other shapeshift removed at the charm, as the server does.
- Raid members may hit a charmed member (AoE, cleave, chains) and he may hit them; heals and cures skip him (already built).
- The model bots keep their stand-in (they have no spells), without the "heal the boss" branch.
- Two corrections of earlier text, as tasks of this stage [Fable, 6 Dec 2026, Q1]: the S6 spec's Q3 answer
  (docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md l.423–427) and runner.ts's open point (l.447–455) both cite
  `SimpleCharmedAI` and describe the charmed player as only swinging; both are corrected to `Player::UpdateCharmedAI`.

## Not in this stage

- Blood-Queen Lana'thel's Uncontrollable Frenzy 70923 (BQL l.741–755) and the charm AI's kill-on-evade branch (PU l.1977–2199
  step 1, BQL l.559–566): built with Lana'thel, not now; untested code does not go in [Fable, 6 Dec 2026, Q10].
- Arnath's Dominate Mind 14515 (ICC l.135, l.1451–1454): trash, not trained.
- Ruby Sanctum has no charm. The Lich King's `OnCharmed` overrides (his script l.2440, l.2970) concern vehicles, not players.
- PvP resilience: PvE gear has none, `ApplyResilience` (U l.14888) gives 0. Not built; a check refuses resilience on the sheet.
- Boss spells reading player resistances: a separate declared golden step, put to Fable with the Rising Gods check
  [Fable, 6 Dec 2026, Q6].

## How charm works today in the engine

- `charmed(module, unit)` (bots.ts l.151–152): any of the module's `charms` on the unit. Deathwhisper's module has
  `charms: [S.dominateMind]`; every other module has `charms: []`.
- Deathwhisper's script (deathwhisper/script.ts l.329–339) picks the targets on EVENT_DOMINATE_MIND (heroic 3 / normal 1 in 25,
  1 in 10H, none in 10N, l.201–202), shuffles with the seeded rng, adds the aura for 12 s and stops movement. `players()` skips
  charmed members (l.172).
- bots.ts l.419–437, the charmed branch: cancelCast, stopAttack, `setAim({hold: "charmed"})` (citing U l.14345–14346). An
  uncontrolled model healer heals the boss; everyone else strikes the nearest in-reach non-charmed player through
  `strike(world, bot, victim, model.dps*3*seconds, 0, { charmedStandIn: true })` (combat.ts l.104–126).
- combat.ts l.53–88 `rollMelee` has an [I] PvP table for that swing; procs.ts l.914–934 `procModelMelee` gives a stand-in hit no
  actor side and throws for a creature stand-in.
- friendly.ts: `charmerOf` (l.51–57) is the charm aura's source and throws without one; `isValidAssistTarget` is charm-aware
  (U l.14735–14778); a charmed player is hostile to the raid both ways. healTarget.ts l.77–101 drops charmed members from heal
  and cure picks; areaAura.ts l.47–55 compares charmers.
- The human: training/inputs.ts l.21–31 and training/main.ts l.239–252 drop the human's inputs while charmed.
- rotation.ts l.268–270 has the hold "charmed"; tactics/labels.ts has its enGB and deDE text.
- What is **not** built: a spell from a player at a player. checkCast (cast.ts l.1825–1849) skips enemy spells at players
  (`enemy && unit.kind !== "player" && isAttackable`), castable.ts l.158 throws for a hostile spell at a player, melee.ts's
  `creatureOf` throws for a player victim (l.55) and `playerTable` needs a creature victim (l.192). Ranged attacks are not built
  (melee.ts l.40).

## What AzerothCore does with a charmed player

### The charm itself

- Dominate Mind 71289: 12 s; effect 0 `SPELL_AURA_AOE_CHARM` (177), effect 1 MOD_DAMAGE_PERCENT_DONE +200 % (misc 127), effect 2
  MOD_HEALING_PCT +500 % (healing taken, above).
- Deathwhisper's choice (DW l.374–411): alive, not a GM, within 150 yd, not her current victim, not a summon's victim; the list is
  shuffled with `std::random_device`; `RAID_MODE(0, 1, 1, 3)` targets; the event repeats every 40–45 s; the cast is triggered.
  On hit she casts 73261, +100 % scale (DW l.651–655). Her cultists are immune to MECHANIC_CHARM (DW l.238).
- AOE_CHARM goes through `HandleCharmConvert` (SAE l.3787–3799, CHARM_TYPE_CONVERT); MOD_CHARM through `HandleModCharm`
  (SAE l.3772–3785). Both call `Unit::SetCharmedBy`.

### SetCharmedBy and RemoveCharmedBy

`Unit::SetCharmedBy` (U l.14297–14499):
- `CastStop()` and `AttackStop()` (l.14345–14346);
- the charmed unit takes the charmer's faction (l.14377–14378);
- a player loses client control, `SetClientControl(false)` (l.14417);
- `InitCharmInfo` and `InitCharmCreateSpells` (l.14427–14440);
- **a player charmed by a non-player loses every shapeshift**, `RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT)` (l.14487–14488):
  Khaonan leaves Tree of Life; a bear or cat form would go too;
- `UNIT_STATE_CHARMED` (l.14490).

`Unit::RemoveCharmedBy` (U l.14501–14626): the faction back, `CastStop()` and `AttackStop()` again (l.14532–14533),
`RevalidateCombat` (l.14567), the threat restored.

### The timer

`Player::Update` (PU l.92–103): while charmed and not possessed, `m_charmUpdateTimer` adds the frame's diff; at ≥ 1000 ms it calls
`UpdateCharmedAI()` if the charmer is alive, then resets the timer to 0. The timer starts at 0 (P l.410) when the player object is
built and is reset only after an update; nothing clears it when a charm ends. So the first decision of a charm comes after
1000 ms minus whatever the last charm left over, and the remainder carries across charms [I: our reading of PU l.92–103; capture 1
times it].

### Player::UpdateCharmedAI (PU l.1977–2199)

In order:
1. A creature charmer that is evading with a permanent charm kills the player (Lana'thel's Uncontrollable Frenzy, also
   BQL l.559–566). Dominate Mind lasts 12 s, so this branch does not apply to it (not built now, Q10).
2. With a victim: `SetInFront(victim)`.
3. While casting: return.
4. The class mask "Mages" = mage, warlock, druid, hunter, priest.
5. **No valid victim**, or the victim no longer valid: with a creature charmer, `SelectCharmedAIGroupTarget` (PU l.2196–2220),
   the nearest member of the player's group within the distance (100 yd in a dungeon, else 30 yd), in line of sight, hostile and
   a valid attack target (`GetDistanceOrder`, O l.1446); else `SelectNearbyTarget` (U l.13059–13092), a random unfriendly unit
   near the player. With no target at all the player follows the charmer (`MoveFollow`, PET_FOLLOW_DIST). With a target:
   `MoveChase(target, Mages ? 15 : 4)` and `Attack(target, true)` (white swings); **no spell in this decision** (PU l.2048–2073).
6. **Casters** (the Mages mask), from the next decision on: mana below 10 % → chase to 4 yd and melee. Within 3 yd of the victim:
   50 % a stun, else a root/fear, else an immunity (self, triggered), each only if off cooldown; the other 50 %: an instant or
   a DoT. Beyond 3 yd: one of high-damage, instant, DoT (`urand(0, 2)`). The instant and high-damage slots are pairs; a
   `urand(0, 1)` picks which of the two (PU l.2077–2152).
7. **Melee classes**: beyond 10 yd `MoveChase(target, 2)` and a charge, else a fast-run spell on itself; then, if not casting, one
   of instant, high-damage, DoT (PU l.2153–2192).
8. Every cast except the immunity is `CastSpell(target, id, false)`: not triggered, so it costs power, takes its cast time and is
   refused when it cannot be cast (cooldown, range, creature type). `urand` drives every choice.

### The spell table: Player::PrepareCharmAISpells (P l.15893–16004)

Called at login (PS l.5717), not at the charm. It walks `m_spells`, a `std::unordered_map` (PH l.194), so the order is
unspecified. It skips removed, inactive and other-spec spells, spells without a spell family, passives, combo-point spells,
spells needing a form, and spells whose `CalcCastTime()` (no caster) is over 3 s. For each effect in turn it stops at the first
that matches:

| Match | Slot (PH l.907–920) |
| --- | --- |
| effect SCHOOL_DAMAGE | instant 1/2 (cast 0) or high-damage 1/2 (by damage per second of cast); a better spell moves the old one to slot 2; rank ties by urand |
| attribute SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT | charge |
| aura MOD_INCREASE_SPEED | fast run |
| aura SCHOOL_IMMUNITY | immunity |
| aura PERIODIC_DAMAGE | DoT (the comparison value `periodic_damage` is never raised, so the last such spell in map order wins) |
| aura MOD_STUN | stun |
| aura MOD_ROOT or MOD_FEAR | root or fear |

Then every slot climbs its rank chain to the highest rank known. **The table holds spells outside our kits**, by the effect
lists: a paladin's Divine Shield and Hammer of Justice, a mage's Frost Nova, Ice Block and Frostbolt, a druid's Moonfire and
Entangling Roots, and likely the priest's Psychic Scream (fear) [I: the real list comes from step 2 of the build].

### mod-playerbots while charmed

- `PlayerbotAI::CanMove` is false while charmed (PB Bot/PlayerbotAI.cpp l.6244–6261); `SetFacingTargetAction::isPossible` too
  (PB …/MovementActions.cpp l.2684–2690).
- A mind-controlled teammate is an invalid target for the others (PB …/InvalidTargetValue.cpp l.28–29); `PartyMemberToHeal`
  skips charmed members (l.144).
- `LossOfControlTrigger` and `FearCharmSleepTrigger` fire (PB …/GenericTriggers.cpp l.415–428).
- `PlayerbotAI::UpdateAI` has no `IsCharmed` gate that we found. Whether the bot's own strategies still cast spells while the
  core's charm AI runs is **not settled from the source**; capture 2 decides it.
- The training patch (server/patches/mod-playerbots-training.patch) has no charm handling.

### Hits between players

- `_IsValidAttackTarget` (U l.10554–10684): a charmed player has no affecting player, so the raid and he may attack each other,
  and raid AoE hits him.
- Melee: `RollMeleeOutcomeAgainst` (U l.2990–3175) with a player victim: no dodge for a player hit from behind (l.3046–3050);
  no glancing, which needs a non-player victim (l.3130–3134); no crushing, which needs a non-player-controlled attacker four
  levels above (l.3151–3155); dodge, parry and block from the victim's own sheet.
- Spells: `MagicSpellHitResult` (O l.3541) with the player-victim miss chance; partial resists through
  `GetEffectiveResistChance` (U l.2306–2342), which needs the victim's resistances (Gift of the Wild, Prayer of Shadow Protection
  give them; no sheet carries them yet).
- Armour: the victim player's armour from the sheet.

## The design

### Charm AI for runner units (ours, following PU l.1977–2199)

**The timer lives on the unit, outside the charm state** [Fable, 6 Dec 2026]: each runner unit carries a serialisable
`charmTimer` (ms), 0 when the unit is built, never cleared, as `m_charmUpdateTimer`. While the unit is charmed every engine step
adds the step's ms; at ≥ 1000 it runs one decision and resets to 0, exactly as PU l.92–103. The per-charm state `charmAi` (the
current victim id and its chase distance) is cleared at the charm's end; the timer is not.

The decision follows the eight steps above. Choices that the server makes with `urand` draw from the world's seeded random stream
in the same order [I: the stream replaces urand; the distribution is the same].

- **Target:** with a creature charmer, the nearest raid member within 100 yd, in line of sight, hostile and attackable (charmed
  members are hostile to each other through their charmer's faction, as on the server); else a random unfriendly unit; with none,
  follow the charmer. Charmed units are never their own target. The decision that picks a target casts nothing.
- **Movement:** `MoveChase` at 15 yd (Mages mask) or 4 yd, 2 yd for a melee class beyond 10 yd. This is the core's movement: it
  bypasses the playbook's plan, and the unit returns to the plan when the charm ends [Fable, 6 Dec 2026, Q5].
- **White swings:** the unit's swing timer runs against a player victim through a new player-versus-player melee table.
- **Spells:** from the unit's charm spell table (below), cast through the normal runner path (`requestCast` with a forced
  target), so cost, cast time, cooldowns, procs and talents all apply.
- **Ends:** at the charm CastStop and AttackStop (already built), remove shapeshift auras, set the faction; at the end CastStop,
  AttackStop, faction back, `charmAi` cleared (not `charmTimer`), the rotation resumes the next step.

### The charm spell table (ours, following P l.15893–16004)

`tools/character-data.ts` exports `charmSpells` per premade: the seven slots (instant and high-damage as pairs), filled as
`PrepareCharmAISpells` does from the premade's known spells (class spells, talents and rank chains already exported).
- **Order:** the server's order is the unordered map's; ours walks spell ids in ascending order, and ties that the server breaks
  with urand are broken by the lowest id [I] [Fable, 6 Dec 2026, Q3].
- **Alternatives:** for each slot the export also lists every spell the server could have put there under some map order or urand
  outcome, so the S-b capture is compared against that set, not against our one pick [Fable, 6 Dec 2026, Q3].
- **Staged** [Fable, 6 Dec 2026, Q2]: the export comes first (build step 2) and its real list per premade is reported to Fable
  before any of its spells is built. A spell in the table that the runner cannot build is an **export error that names it**; it
  is never dropped.
- **Fear on a player** (Psychic Scream is likely in the priest's table) needs fleeing movement for a player victim; that is its
  own task in this stage [Fable, 6 Dec 2026, Q2].

### Spells at a player

- checkCast and castable allow a hostile spell at a player **only** when the player is charmed (or the caster is): the server's
  `_IsValidAttackTarget` decides it, and the engine's version of it already exists in friendly.ts.
- Magic hit against a player victim (O l.3541) and partial resists (U l.2306–2342) need player resistances. The sheet gains the
  five resistances from items, buffs (Gift of the Wild, Prayer of Shadow Protection, Shadow/Frost/Fire Resistance Aura, Elemental
  Resistance totems when a shaman comes) and racials. **In this stage only hits from a player attacker read them**; boss spells
  keep ignoring player resistances, because reading them would change every fight. That change is a separate declared golden
  step, put to Fable with the Rising Gods check [Fable, 6 Dec 2026, Q6].
- Melee and ranged physical hits against a player use the victim's armour, dodge, parry and block from its sheet; no glancing, no
  crushing.

### 71289 and 73261

Both are exported to characters.json and applied by the script as the server does: 71289 on the targets, triggered; 73261 at its
hit (DW l.651–655); 73261 removed with 71289 (spell_linked_spell, SP base l.52). Effect 1 multiplies damage done by 3; effect 2
multiplies healing taken by 6. The deathwhisper/script.ts comment is corrected [Fable, 6 Dec 2026, Q8].

### Model bots

The model bots keep the stand-in, because they have no spells: one strike a second at the nearest player, the +200 % applied
through the charm aura instead of the fixed ×3. The "heal the boss" branch goes (the server has no such branch). A model healer
(models.ts `healer`: dps 0) gets an explicit damage figure in models.ts for this strike, marked [I]; it must not strike for 0
without saying so [Fable, 6 Dec 2026, Q9].

### The human

The human's character is a runner unit: it gets the same charm AI; inputs stay dropped (U l.14417, `SetClientControl(false)`).
The HUD shows the charm (the aura on the player frame and the hold text "charmed" already exist); no extra HUD
[Fable, 6 Dec 2026, Q11].

### What else changes

- The "charmed runner: stand-in hit, no procs" deviation in runner.ts's open points (l.447–455) goes, with its `SimpleCharmedAI`
  citation; the stand-in remains for models only [Fable, 6 Dec 2026, Q1].
- The S6 spec's Q3 answer gets a correction note citing `Player::UpdateCharmedAI` [Fable, 6 Dec 2026, Q1].
- `HitOpts.charmedStandIn` stays for models; a runner never passes it.
- healTarget.ts, areaAura.ts and friendly.ts need no change.

## Build order

1. Export 71289 and 73261; apply them in Deathwhisper's script; drop the "heal the boss" branch; the model healer's damage figure
   [I]. Tests: damage ×3 on a charmed unit's hit, healing ×6 on a heal at him, the scale aura removed with the charm, a charmed
   model healer's strike not 0.
2. `charmSpells` per premade in tools/character-data.ts, with the alternatives per slot. Test: the hand-counted table for each
   premade (DK, mage, druid, paladin, priest). **Report the real list to Fable before step 4b.**
3. Shapeshift removal at a non-player charm (U l.14487–14488). Test: Khaonan out of Tree of Life when charmed, the form not back
   on release (the server does not re-apply it; the rotation recasts) [Fable, 6 Dec 2026, Q7].
4. a. The player-versus-player hit: melee table, magic hit with the player-victim miss chance, resistances on the sheet (read only
   by player attackers), armour. Tests per table against hand computation.
   b. The table's spells the runner lacks, one task per spell, after Fable has seen the list.
   c. Fear on a player victim: fleeing movement.
5. The charm AI: the unit's timer, targeting, follow, chase, white swing, spell choice by class mask and distance. Tests: first
   decision at 1000 ms with no spell, a timer remainder carried into the next charm, 15 / 4 / 2 yd chase, caster below 10 % mana
   melees, a melee class beyond 10 yd uses its charge, else fast-run slot, stun within 3 yd on the 50 % branch.
6. The human path: inputs dropped, the AI runs, control back at the end.
7. The two corrections of earlier text (S6 spec, runner.ts).
8. Golden, sims, lab.

## Checks

- **Golden:** Marrowgar has no charm (`charms: []`), so the 36 runs stay identical. Not a declared step; it runs to prove it.
- **Sims** (`tools/sim.ts`, seeds 1, 7, 42), before and after, in a table in NIGHT-REPORT:
  - Deathwhisper 10N: no charm (DW `RAID_MODE(0, …)`), results identical;
  - Deathwhisper 10H, 25N, 25H: results change; each change is explained by the charmed units' own actions (log lines).
- **Mutants:** the timer at 999 ms, the timer cleared at the charm's end, the chase distances swapped, healing taken not ×6, the
  shapeshift not removed, a boss spell reading player resistances: each must fail a test.
- **Lab:** a charmed Khaonan, Durgur and Almaamanar each in the lab, watched in the browser (deDE then enGB): the unit leaves its
  spot, chases, swings and casts its table's spells; the raid's AoE hits it.

### S-b: parity captures on the reference server

On the reference server (AzerothCore with mod-playerbots), Deathwhisper 25N or 10H, a playerbot charmed (a natural charm, or the
GM command `.cast target 71289` with Deathwhisper selected and the bot as her victim, cs_cast.cpp l.187), recording packets with
`node tools/agent.ts packets` and the world server log:
1. one charmed caster bot (mage) and one charmed melee bot (DK): the spells it casts and their order, its chase distance, the
   time from charm to the first action; each spell compared against the slot's set of alternatives;
2. whether the bot's own strategies cast during the charm (Q4); any bot cast goes back to Fable;
3. healing at a charmed player: the amount ×6.
The coarse statistics (spells per charm, hits per charm) are compared at 4.5 σ as in S6b/S7b.

## Fable's answers

1. **The path to follow** [Fable, 6 Dec 2026, Q1]: follow `Player::UpdateCharmedAI` (PU l.1977–2199). Correct the S6 answer's
   citation and runner.ts's open point; both are named as tasks of this stage (build step 7).
2. **Charm spells outside the kits** [Fable, 6 Dec 2026, Q2]: build them, but staged. The table export (step 2) comes first, and
   the real list per premade is reported before anything is built. A spell that cannot be built is an export error naming it,
   never dropped. Fear on a player (Psychic Scream is likely in the priest's table) needs fleeing movement and is its own task.
3. **Order and randomness of the table** [Fable, 6 Dec 2026, Q3]: ascending ids, the lowest id on ties, marked [I]. The export
   also lists, per slot, the alternatives the server could have picked, so the capture is compared against a set.
4. **Does the playerbot's own AI act while charmed?** [Fable, 6 Dec 2026, Q4]: the core's charm AI only. Capture 2 decides; bot
   casts come back to Fable.
5. **Charm movement and the playbook** [Fable, 6 Dec 2026, Q5]: yes, the chase bypasses the playbook. The unit returns to the
   plan when the charm ends.
6. **Player resistances on the sheet** [Fable, 6 Dec 2026, Q6]: put them on the sheet, but in this stage only player-attacker
   hits read them. Boss spells reading player resistances would change every fight; that is a separate declared golden step,
   put to Fable with the Rising Gods check.
7. **Tree of Life at the charm** [Fable, 6 Dec 2026, Q7]: yes, remove shapeshifts at the charm (U l.14488) and leave them off;
   the rotation recasts.
8. **The healers' "heal the boss" and the +500 %** [Fable, 6 Dec 2026, Q8]: yes, remove the branch and correct the comment.
9. **The model bots' stand-in** [Fable, 6 Dec 2026, Q9]: keep the stand-in for models, with the aura's +200 %. A model healer
   needs an explicit damage figure in models.ts, marked [I]; it must not silently strike for 0.
10. **Uncontrollable Frenzy** [Fable, 6 Dec 2026, Q10]: no. Build the kill branch with Lana'thel; untested code does not go in.
11. **The human** [Fable, 6 Dec 2026, Q11]: yes, the same AI for the human, and no extra HUD.

Fable's corrections [Fable, 6 Dec 2026], applied above:
- The timer "carries across charms", but the draft cleared `charmAi` at the charm's end. The timer now lives outside that state
  (`charmTimer` on the unit).
- The stage's place is stated plainly: after S7, before S8; every later class adds its own charm-table row as a task.

Found while applying the answers (ours, from PU l.2048–2192 and P l.15893–16004): the target-picking decision casts nothing; with
no target the player follows the charmer; a melee class beyond 10 yd chases to 2 yd; the charge slot is matched by
SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT, not by an effect; the DoT slot keeps the last periodic spell in map order; the target search
radius is 30 yd outside a dungeon.

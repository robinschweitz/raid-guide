# Real characters, stage S7: the Discipline Priest (design)

Owner: every class is to be really playable on the spell runner. Done: the Fire Mage (S1), the Blood DK (S2), the Restoration
Druid (S3), the raid buffs (S5) and the Protection Paladin (S6). S7 is the Discipline Priest Stalorent, the default raid's second
healer (raid.ts DEFAULT_RAID, `priest:healer`, premade 0, self buff Inner Fire 48168). Today she is a model bot (models.ts
`healer`: 8000 healing per second, 40 yd). S3 is the pattern, because she is also a healer; S6 is the pattern for depth and for
the playbook-driven cooldowns. Design questions are settled with Fable, not the owner. The owner is not interrupted.

**Status: approved by Fable after corrections (6 Dec 2026).** Fable answered all 13 questions and gave 12 corrections; both are applied
below and marked [Fable, 6 Dec 2026]. The questions and their answers are collected at the end. Our own choices are marked "ours";
models and guesses are marked [I].

**Every spell_proc row is cited in its final state,** after the base file and all updates (SP updates are applied in name order; a
later UPDATE or DELETE wins). That state is what `src/generated/characters.json` `spellProc` holds, keyed by rank after spell_ranks
[Fable, 6 Dec 2026, correction 4].

Abbreviations, all under `.pb-build/src/server` unless named otherwise:
- PRI = scripts/Spells/spell_priest.cpp; GEN = scripts/Spells/spell_generic.cpp;
- S = game/Spells/Spell.cpp, SE = SpellEffects.cpp, SI = SpellInfo.cpp, SIC = SpellInfoCorrections.cpp, SA = Auras/SpellAuras.cpp,
  SAE = Auras/SpellAuraEffects.cpp;
- U = game/Entities/Unit/Unit.cpp, GN = game/Grids/Notifiers/GridNotifiers.h, TM = game/Combat/ThreatManager.cpp;
- PB = .pb-build/modules/mod-playerbots/src; PBC = .pb-build/modules/mod-playerbots/conf/playerbots.conf.dist;
- SP = .pb-build/data/sql (base/db_world, updates/db_world).

Spell.dbc values below were read on 6 Dec 2026 from the client's enGB Spell.dbc through the gateway's SpellRecords reader, and from
`src/generated/characters.json` (tools/character-data.ts) where the spell is already exported.

## Why

The priest is the last model healer in the default raid. While she is a model, half of the raid's healing is a number per second
with no spells, no mana and no target choice, and the human cannot play her. Discipline is also the first healer whose main tool
is prevention: absorbs that break, a debuff that blocks the next shield, mana from broken shields, a charge that bounces between
members. These are new engine parts, and they are generic: later healers and tanks (Sacred Shield is already built) reuse them.

## What S7 delivers

Stalorent heals with her real spells on S1's runner, as S1–S3 and S6 did, for both the bot and the human in the training page.
The new parts are:
- **absorbs on every raid member**, model units included, with their order, their countdown and what happens when they break
  (Rapture);
- **Weakened Soul** and the precast debuff of Spell::PrepareTriggersExecutedOnHit (S l.9172–9180), generalised;
- **a bouncing charge aura** (Prayer of Mending, SPELL_AURA_RAID_PROC_FROM_CHARGE_WITH_VALUE 225, today HANDLE_NOT_BUILT in procs.ts);
- **Penance**: an instant whose script casts a channel at a friend or an enemy;
- **heal-crit procs** that act on the healed target: Divine Aegis, Inspiration, Grace;
- **raid cooldowns as playbook rules**: Pain Suppression, Power Infusion;
- **cures**: Dispel Magic and Abolish Disease.

All of it follows AzerothCore and is checked against the reference server. Stalorent's model goes. The buffs she gives as a model
become her real spells' or her named fixed share (S5 decision C, "later classes take theirs over"), without double count.

**Not in S7** (each with its reason; checkKit names them):
- **Fade 586:** SPELL_AURA_MOD_TOTAL_THREAT 103 is not built, and none of the three fights is threat-sensitive for a healer. The
  guide names it for threat-sensitive fights only. Glyph of Fading 57985 is therefore inert.
- **Mass Dispel, Shackle Undead, Mind Control, Mind Soothe, Mind Vision, Levitate, Psychic Scream, Mana Burn, Holy Nova,
  Resurrection, Cure Disease** (Abolish Disease is the cure, as in PB's PriestCureStrategy, PB Ai/Class/Priest/Strategy/
  GenericPriestStrategy.cpp l.49–59), **Lesser Heal and Heal** (low ranks in `known`).
- **The healer's damage spells** (Smite, Holy Fire, Shadow Word: Pain, Mind Blast, Shadow Word: Death, Devouring Plague, Mind Sear):
  PB's PriestHealerDpsStrategy (GenericPriestStrategy.cpp l.74–89) is an opt-in strategy; the guide does not mention damage.
- **Power Word: Fortitude, Prayer of Fortitude, Divine Spirit, Prayer of Spirit, Shadow Protection** as casts: they stay her fixed
  share (below), as Khaonan's Gift of the Wild and Almaamanar's Arcane Brilliance did. Glyph of Fortitude 58009 (their cost) is
  therefore inert.
- **The Shadowfiend 34433 and its glyph 58228**, unless the mana test fails [Fable, 6 Dec 2026, Q4].
- **Pre-pull casts** (the guide's pre-shielding, Prayer of Mending and Penance before the pull): deferred to a cross-class stage
  "before the pull" and recorded as a deviation [Fable, 6 Dec 2026, Q7].
- **Fear Ward 6346:** no fear exists in the three fights [Fable, 6 Dec 2026, correction 8]. It is not in the kit, the rotation or
  the bar.
- **Holy and Shadow** (the other priest specs; Stellena-style ranged priests stay models), Circle of Healing, Lightwell, Guardian
  Spirit (not in the premade).
- **Reflective Shield:** PW:S's AfterEffectAbsorb (PRI l.717–732) reads the talent 33201, which the premade does not take, so it
  does nothing; the hook is built as a no-op test case, as S3 built Swiftmend's consuming path.

## The premade and the kit

**The premade:** mod-playerbots `PremadeSpecName.5.0 = disc pve` (PBC l.1996–1999):
- link `0503203130300512331323231251-03520103`;
- glyphs (PBC l.1997 as item ids; characters.json `specs["priest:healer"].glyphs` as spells, read 6 Dec 2026): Power Word: Shield
  55672, Fortitude 58009, Flash Heal 55679, Shadowfiend 58228, Fading 57985, Penance 63235.

The talent ranks come from Talent.dbc through tools/character-data.ts (characters.json `specs["priest:healer"]`, read 6 Dec 2026).
Decoded against the 28 Discipline and 8 Holy digits, each rank confirmed by the rank spell's effects in Spell.dbc:
- **Discipline:** Twin Disciplines 5 (52803: +5 % to instant spells' damage and healing, SPELLMOD_DAMAGE and SPELLMOD_DOT), Improved
  Inner Fire 3 (14771: +45 % ALL_EFFECTS, +12 charges), Improved Power Word: Fortitude 2 (14767: +30 %, +4 % stamina), Meditation 3
  (14777: 50 % regeneration while casting), Inner Focus, Improved Power Word: Shield 3 (14769: +15 % ALL_EFFECTS), Mental Agility 3
  (14781: −10 % cost of instants), Mental Strength 5 (18555: +15 % intellect), Soul Warding (63574: PW:S cooldown −4 s, cost −15 %),
  Focused Power 2 (33190: +4 % damage done and healing done; Mass Dispel's cast time, inert), Enlightenment 3 (34910: +6 % spirit,
  +6 % spell haste), Focused Will 3 (45244: +3 % spell crit; 45242 on taking a crit), Power Infusion, Improved Flash Heal 3 (63506:
  −15 % cost; +10 % crit at or below 50 % health, see below), Renewed Hope 2 (57472), Rapture 3 (47537), Aspiration 2 (47508: −20 %
  cooldown of Inner Focus, Power Infusion, Pain Suppression and Penance), Divine Aegis 3 (47515: 30 %), Pain Suppression, Grace 2
  (47517: 100 %), Borrowed Time 5 (52800: +25 % haste, +40 % of spell power on PW:S), Penance;
- **Holy:** Improved Renew 3 (17191: +15 %), Holy Specialization 5 (15011: +5 % holy crit), Spell Warding 2 (27901: −4 % spell damage
  taken), Desperate Prayer, Inspiration 3 (15363: 15359, −10 % physical damage taken).
- Divine Spirit is a trainer spell in 3.3.5a (48073 and 48074 are in `known`), not a talent of this link.

S7a re-checks only the talents' order in the DBC, as Fable decided for the paladin (S6, answer 10).

**Her gear** is training/Gear.ts `priest:healer`:
- Crimson Acolyte Raiment (item set 885: the T10 2P 70770, the 4P 70798; the items 50765–50769 carry `itemset` 885);
- the trinkets Althor's Abacus (71611 → Echoes of Light 71610, built in S3a2, scripts/items.ts) and Purified Lunar Dust (71585 →
  Revitalized 71584, MOD_POWER_REGEN 304 for 15 s: runner.ts regenerate already reads MOD_POWER_REGEN of mana, cast.ts l.129);
- the neck, rings and wand (Corpse-Impaling Spike) have stats only.

**Her race:** Human, female (training/Looks.ts `Stalorent`, race 1): The Human Spirit 20598 (+3 % spirit) and the sword and mace
passives (specs.ts RACIALS 1).

**The kit, at level-80 ranks** (KITS `"priest:healer"`; the ids come from the premade's `known` list and the talents):
- **Shields and heals:** Power Word: Shield 48066, Penance 53007 (its heal channel 52988 → 52985, its damage channel 53003 → 53000 [Fable, 6 Dec 2026: spell_ranks.sql l.3110–3112]),
  Prayer of Mending 48113 (→ 48111, heal 33110), Flash Heal 48071, Binding Heal 48120, Greater Heal 48063, Renew 48068, Prayer of
  Healing 48072, Desperate Prayer 48173, Divine Hymn 64843 (→ 64844).
- **Cooldowns:** Pain Suppression 33206 (linked 44416), Power Infusion 10060, Inner Focus 14751, Hymn of Hope 64901 (→ 64904)
  [Fable, 6 Dec 2026, Q4].
- **Cures:** Dispel Magic 988 (rank 2, removes 2), Abolish Disease 552 (→ 10872).
- **Self:** Inner Fire 48168 [Fable, 6 Dec 2026, Q5].
- **Triggered by her talents and items:** Weakened Soul 6788, Borrowed Time 59891, Renewed Hope 63944, Rapture 47755 and 63652–63655,
  Divine Aegis 47753, Grace 47930, Inspiration 15359, Focused Will 45242, the PW:S glyph heal 56160, Blessed Healing 70772 (T10 2P),
  Echoes of Light 71610, Revitalized 71584.

**Missing from the export today:** the kit's records (48066, 53007, 48113, 48111, 33110, 48071 and the others above show `absent` in
characters.json, read 6 Dec 2026); Weakened Soul 6788; Divine Aegis 47753. They come in when the kit enters KITS, as every kit spell's
record does (tools/character-data.ts `castIds`). The export also lacks `ExcludeTargetAuraSpell` (tools/character-data.ts l.783 notes
it for Heroism): S7a exports ExcludeCasterAuraSpell and ExcludeTargetAuraSpell.

**Talents, glyphs and procs, each built or named under "Not in S7".** checkKit refuses to start on a gap.

## S7a: the engine and the kit

### The premade and the sheet against the reference first

As S6a did:
- the reference character with Stalorent's race, premade and gear (tools/parity-character.ts);
- its fixture `tests/fixtures/sheets/priest-healer.json`;
- the sheet test's row: stats (Mental Strength, Enlightenment, The Human Spirit, Improved PW:F's stamina), spell power with Inner
  Fire (120 × 1.45 = 174, the guide's figure, through Improved Inner Fire's ALL_EFFECTS), spell crit (Holy Specialization is holy
  only, Focused Will is all), spell haste (Enlightenment 6 %), mana, regeneration in and out of the five-second rule (Meditation 50 %,
  aura 134), armour, Spell Warding.

### Power Word: Shield, Weakened Soul and Borrowed Time

**The shield** (48066: SCHOOL_ABSORB 69 of all schools, base 2230, 30 s, category 56 with a 4 s category cooldown, GCD 1.5 s):
- **The amount** is CalculateSpellAmount (PRI l.660–699), PW:S's DoEffectCalcAmount (spell_pri_power_word_shield_aura, PRI
  l.701–739):
  - the base value already holds Improved PW:S and the T10 4P through CalculateSpellDamage (the comment at l.672–673);
  - bonus = 0.8068, + Borrowed Time's effect 1 as a percent (GetDummyAuraEffect(SPELLFAMILY_PRIEST, icon 2899, EFFECT_1), l.666–668:
    +0.40; the talent's own DUMMY, so always on with the talent), × SpellBaseHealingBonusDone of the school, through ApplyEffectModifiers (Improved PW:S and T10 4P again, on the bonus only),
    × CalculateLevelPenalty (l.670–675);
  - + int32(bonus); then AddPct of Twin Disciplines' ADD_PCT_MODIFIER of family mask 0x400000 (l.679–681) and of the largest positive
    MOD_HEALING_DONE_PERCENT (Focused Power, l.683–685); the dampening auras are battleground and arena only.
  - The engine's absorbs read DoEffectCalcAmount (absorb.ts, auraScripts `calcAmount`) since S6a; PW:S is its first script with a
    caster's spell power.
- **CheckCast** (spell_pri_power_word_shield, PRI l.740–768): a target holding a PW:S of the same family and icon whose amount is above
  the new amount refuses with SPELL_FAILED_AURA_BOUNCED (l.757).
- **Weakened Soul 6788** (15 s, MECHANIC_IMMUNITY 77 of MECHANIC_SHIELD 19): PW:S's record names it as ExcludeTargetAuraSpell.
  - SpellInfo::CheckTarget refuses a target that holds it (SI l.1860: SPELL_FAILED_TARGET_AURASTATE).
  - PrepareTriggersExecutedOnHit (S l.9172–9180): for a spell of a family, a negative ExcludeCasterAuraSpell or ExcludeTargetAuraSpell
    becomes m_preCastSpell; DoTriggersOnSpellHit (S l.3363–3376) AddAuras it at the hit unit.
  - cast.ts preCastSpell (l.1199–1209) builds only the paladin case today and says the exclude case "is not built (no kit spell's record
    carries them in the export)". S7a builds it from the exported fields, with 6788's positivity checked (procs.ts POSITIVITY_CHECKED).
- **"Spellcasting will not be interrupted by damage"** (the tooltip) is moot: the runner has no pushback (cast.ts, REDUCE_PUSHBACK's
  note), recorded as before.
- **Its cooldown:** 4000 ms category recovery − Soul Warding's 4000 ms (SPELLMOD_COOLDOWN flat) = 0. Its cost: −15 % Soul Warding,
  −10 % Mental Agility (an instant).
- **The glyph** (Aura::HandleAuraSpecificMods SA l.1549–1558): at the shield's apply, the caster casts 56160 at the holder with 20 %
  of the absorb amount as its base point (CastCustomSpell, triggered). 56160 can crit, so Divine Aegis procs on it, as the guide notes.
- **Renewed Hope** 57472:
  - effect 0, OVERRIDE_CLASS_SCRIPTS misc 7998: +4 % crit chance on Flash Heal, Greater Heal and Penance at a target holding Weakened
    Soul (Unit::SpellTakenCritChance U l.8982, the case at l.9037–9041 reads `HasAura(6788)` on the victim);
  - effect 1, PROC_TRIGGER_SPELL of 63944 on PW:S. The row is spell_proc −57470 (final: SP updates 2026_02_18_01 l.510; family mask
    [1, 0, 0], hit phase, cooldown 15000), reaching 57472 through spell_ranks. It goes through S5's cast list [Fable, 6 Dec 2026, Q6].
- **Borrowed Time** 52800:
  - effect 0, PROC_TRIGGER_SPELL of 59891 on PW:S. The row is spell_proc −52795 (final: 2026_02_18_01 l.523; family mask [1, 0, 0],
    hit phase).
  - effect 1, the DUMMY of icon 2899 that CalculateSpellAmount reads.
  - The buff 59891: +25 % MOD_CASTING_SPEED_NOT_STACK 65, 6 s, 1 charge.
  - **The buff's proc row** [Fable, 6 Dec 2026, correction 1] is spell_proc −59887:
    - in the base file at SP base spell_proc.sql l.60, rewritten by 2026_02_18_01 l.1300 (ProcFlags 0, SpellPhaseMask 1, the cast
      phase);
    - it reaches 59891 through spell_ranks 59887–59891 (2026_10_15_03 l.3–9).
    - ProcFlags 0 means the DBC's procFlags apply, 0x14000 (DONE_SPELL_MAGIC_DMG_CLASS_POS | _NEG). So only a spell of
      DMG_CLASS_MAGIC consumes it.
    - 2026_02_18_01 also inserts a positive row 59891 (l.1264: ProcFlags 87040, phase 0), labelled "Frostfire Orb Rank 5" there.
      Fable names SpellMgr's duplicate check (SpellMgr.cpp l.2107–2111: the query has no ORDER BY, and the first row for an id
      wins). As read here, that file also deletes the row again before the ranks are chained: l.1718 deletes 59887 and l.1750
      deletes 59888–59891 ("Borrowed Time ranks"). So in the final state only −59887 is left. characters.json's 59891 (phase 1,
      ProcFlags 0) confirms this.
    - S7a's test pins the export's row. If a later update brings the positive row back, the duplicate rule decides.
  - **The guide says** only cast-time spells consume it. **AzerothCore as written** agrees: the next magic spell consumes it at its
    cast phase, but an instant does not, because AuraEffect::CheckEffectProc skips instants for MOD_CASTING_SPEED_NOT_STACK
    (SpellAuraEffects.cpp l.1249–1253). An earlier version of this text said "an instant included"; that was wrong [Fable,
    6 Dec 2026, S7b review]. S7a follows AzerothCore [Fable, 6 Dec 2026, Q10]. S7b checks it on the reference with an instant
    PW:S after a PW:S (not consumed), then a Flash Heal (consumed), and also with non-magic instants, which must not consume it
    either.

### Absorbs on every raid member

The guide's core is shielding everyone a mechanic will hit. Most of them are model units (Ocnan, Teresa, Stellena, Kalexand, Yegos).
Today absorb.ts serves runner victims only, and model damage takes only the split (absorb.ts splitModelDamage, built in S6c1 under
Fable's "no general CalcAbsorbResist for models", 6 Dec 2026).

**Absorbs on model victims** [Fable, 6 Dec 2026, Q1]:
- **One function.** absorb.ts absorbDamage serves runner and model victims alike. It is not copied for models, and
  splitModelDamage is retired into it.
- **The order is CalcAbsorbResist's:** the model's taken modifier (combat.ts takenModifier), then SCHOOL_ABSORB (U l.2414–2490), then
  S6c1's SPLIT_DAMAGE_PCT part (U l.2620–2690).
- **Within the absorbs:**
  - AbsorbAuraOrderPred's order (Divine Aegis before PW:S, absorb.ts orderRank);
  - the countdown, and the removal by AURA_REMOVE_BY_ENEMY_SPELL at 0;
  - the scripts' hooks.
- **Still unbuilt for models:** the resist part and the mana shields.
- The model's school per damage source is already required data (S6c1 Task 9b).
- Without this, PW:S on a model would hold forever and Rapture would never fire.

### Rapture

Rapture is not a proc of the talent; it is the shield's removal (Aura::HandleAuraSpecificMods' remove part, SA l.1773–1832):
- **When:** PW:S (family flags [0] 0x1) removed by AURA_REMOVE_BY_ENEMY_SPELL (fully absorbed or dispelled by an enemy), with the
  caster holding a rank of 47535 (l.1774–1777).
- **The internal cooldown** (l.1779–1790): a player caster's spell cooldown of 12 s on the aura's id, GetAuraOfRankedSpell(47535)'s
  rank, 47537 for rank 3.
  - It is held as the server holds it: in the caster's cooldowns (state.ts `cooldowns[47537]`), serialisable, in world time. The
    rotation's Rapture condition reads that entry [Fable, 6 Dec 2026, Q2].
  - It is added only by the first proc. While it runs, a further proc is refused unless the cooldown is at most 500 ms old
    (`GetSpellCooldownDelay <= 11500` breaks). A proc inside that window gives mana without adding the cooldown again; the
    source's comment says this is for "all bubbles broken by a single damage source". This is the guide's "several shields
    breaking at once".
- **The caster:** 47755 at herself with CalculatePct(max mana, amount + 0.5) for rank 3, 2.5 % (l.1792–1804; CanRestoreMana lists 47755,
  U l.16999).
- **The target:** a roll of effect 1 (100 % at rank 3, l.1806–1808), then by the target's power type: mana 63654 with 2 % of its max
  mana; rage 63653; energy 63655 (not with 70405); runic power 63652 (l.1810–1830). SIC l.4103–4108 gives 63652–63655 NO_THREAT,
  IGNORE_LINE_OF_SIGHT and SUPPRESS_TARGET_PROCS. Valdris (a runner DK) gets runic power; a model unit keeps no power and gets nothing
  (Fable's decision 5, 25 Nov 2026).
- **Tests** [Fable, 6 Dec 2026, correction 3]:
  - a shield that expires after its 30 s (AURA_REMOVE_BY_EXPIRE) gives nothing, and neither does one dispelled by a friend or
    replaced;
  - a shield on herself gives both 47755 and 63654, since she is caster and target;
  - two shields broken within 500 ms both give mana, and the cooldown's end is the first proc's time + 12 s;
  - a third break 1 s later gives nothing.

### Divine Aegis

spell_pri_divine_aegis (PRI l.202–237; spell_script_names −47509, SP base l.111):
- spell_proc −47509, reaching 47515 through spell_ranks. Its rows [Fable, 6 Dec 2026, correction 4]:
  - the base file has SpellTypeMask 2 (SP base spell_proc.sql l.128);
  - 2026_02_18_01 l.545 inserts it again with SpellTypeMask 0;
  - the same file's l.1407 then sets SpellTypeMask 2, SpellPhaseMask 2, HitMask 2.
  - **The final state** is therefore heal spells (SpellTypeMask 2), hit phase, critical hits, as characters.json holds it. Fable's
    correction read l.545 as final; l.1407 comes after it. The rule of citing the final row stands.
- CheckProc needs a proc target (l.211–214);
- the absorb is 30 % of `GetHeal()` (the full heal, overheal included, not GetEffectiveHeal), plus the target's existing 47753 amount,
  capped at the target's level × 125, 10 000 at level 80 (l.218–226);
- cast at the target as 47753 with that base point, refreshing (l.228); 12 s.
- absorb.ts orderRank already ranks 47753 before PW:S (rank 3, SpellAuraEffects.h l.351–404).
- Every priest heal crit procs it: Flash Heal, Binding Heal (both targets), Penance's ticks, Prayer of Mending's 33110, Prayer of
  Healing, Divine Hymn, the glyph's 56160, Desperate Prayer. A crit of Echoes of Light 71610 is an item's; whether it procs is read from
  the proc entry's masks (heal, any family).

### The direct heals and their procs

- **Flash Heal** 48071 (1.5 s), **Greater Heal** 48063 (3 s), **Binding Heal** 48120 (two HEAL effects: the target and the caster),
  **Desperate Prayer** 48173 (on herself), **Renew** 48068 (PERIODIC_HEAL, 15 s, every 3 s; spell_pri_renew's Empowered Renew branch,
  PRI l.819–854, needs icon 3021, not in the premade), **Prayer of Healing** 48072 (3 s; the target's party within 30 yd).
- **spell_bonus_data** (SP base, keyed by first rank): Flash Heal 2061 0.8057, Binding Heal 32546 0.8057, Desperate Prayer 19236
  0.8057, Renew 139 dot 0.207, Prayer of Healing 596 0.526, Penance heal 47750 0.5362, Penance damage 47666 0.1905, Prayer of Mending
  33110 0.8057, Divine Hymn 64844 0.5362. S7a re-reads the updates for later rows, as every stage did.
- **spell_threat** 32546 (Binding Heal): pct 0.5 ("Low threat"). Healing threat is S3a's: 0.5 × the effective heal, split over the
  enemies threatening the target (TM l.772–797).
- **Grace** 47517: PROC_TRIGGER_SPELL of 47930 on Flash Heal, Greater Heal and Penance. The row is spell_proc −47516: family mask
  [0x1800, 0x10000]; final state 2026_02_18_01 l.544 with l.1406 (SpellTypeMask 0, hit phase, AttributesMask 2). 47930 is MOD_HEALING_RECEIVED 283 from the caster, +3 % per stack, 3 stacks, 15 s, "only one target
  at a time". healingTaken already reads MOD_HEALING_RECEIVED of the caster (heal.ts). S7a reads 47930's SPELL_ATTR5_LIMIT_N
  (SpellInfo::IsSingleTarget SI l.1397–1404) and builds the single-target rule if the record carries it.
- **Inspiration** 15363: PROC_TRIGGER_SPELL of 15359 at the healed target on a crit of Flash Heal, Heal, Greater Heal, Binding Heal,
  Penance, Prayer of Mending, Prayer of Healing or Circle of Healing. The row is spell_proc −14892: family mask [0x10001E00, 0x10004];
  final state 2026_02_18_01 l.599 with l.1436 (hit phase, HitMask 2, AttributesMask 2). It goes through S5's cast list [Fable, 6 Dec
  2026, Q6].
- **The T10 2P** 70770: a 33 % proc on Flash Heal (spell_proc 70770: family mask [0x800, 0, 0], heal, hit phase; final state
  2026_02_18_01 l.230); spell_pri_t10_heal_2p_bonus (PRI
  l.1337–1374): CheckProc needs a heal; 33 % of `GetHeal()` divided by Blessed Healing 70772's max ticks (3: 9 s every 3 s), cast at the
  action target. Its done bonus follows the druid's T10 4P precedent (70691, S3a2 Task 18): read from 70772's bonus row and damage class.
- **The T10 4P** 70798: +5 % PW:S (ALL_EFFECTS); +10 % Circle of Healing (inert).
- **Improved Flash Heal's crit part** (63506 effect 0) is a DUMMY 4 with misc 7997 (Spell.dbc, read 6 Dec 2026: `E6 A4 misc7997`).
  - Unit::SpellTakenCritChance walks the OVERRIDE_CLASS_SCRIPTS 112 effects only. There, case 7997 sits beside 7998 under the
    comment "Renewed Hope" (U l.9037–9041). 7997 is Renewed Hope rank 1's misc (57470 effect 0 is A112 misc 7997), and 7998 is
    rank 2's.
  - So Improved Flash Heal's +10 % crit at or below 50 % health is inert in AzerothCore as written. Only its cost part acts
    (effect 1, SPELLMOD_COST −15 %).
  - S7a's task confirms effect 0's aura type from the DBC.
  - We follow AzerothCore; the point is open against Rising Gods [Fable, 6 Dec 2026, Q9; correction 5].
- **Twin Disciplines and Focused Power:** spell mods and MOD_HEALING_DONE_PERCENT, already read by heal.ts; Twin Disciplines' class
  mask covers the instants (PW:S through its script, Renew, Penance, PoM through SIC l.1246–1253, Desperate Prayer).
- **Focused Will** 45244: +3 % crit on the sheet; 45242 (−4 % damage taken, +5 % healing taken, 8 s, 3 stacks) on taking a crit. The
  row is spell_proc −45234: final state 2026_02_18_01 l.554 with l.1412 (damage, HitMask 2; procFlags from the DBC). Boss melee rarely reaches her; Saurfang's Blood Beasts and
  Deathwhisper's adds can.

### Penance

spell_pri_penance (PRI l.589–655):
- 53007 is an instant DUMMY at TARGET_UNIT_TARGET_ANY 25 (30 yd, category 1230, 12 s category cooldown, GCD 1.5 s).
- **CheckCast** (l.634–652): no explicit target refuses BAD_TARGETS; a hostile target must be a valid attack target and in front.
- **HandleDummy** (l.617–632, OnEffectHitTarget): at a living hit unit, the caster casts the rank's heal channel 52988 at a friend, the
  damage channel 53003 at an enemy, **not triggered** (`CastSpell(..., false)`): a real cast through the checks, with the channel's
  own cost 0 and no GCD.
- **The channel** (52988: 2 s, effect 0 DUMMY at TARGET_UNIT_TARGET_ALLY 21, effect 1 PERIODIC_TRIGGER_SPELL 23 at the caster, every
  1000 ms, of 52985 at TARGET_UNIT_CHANNEL_TARGET 77): the guide's and the tooltip's "instantly and every 1 sec for 2 sec", three heals.
  Whether the first comes from SPELL_ATTR5_EXTRA_INITIAL_PERIOD or the channel's start is read from the records (SAE GetTotalTicks
  l.7092–7106 counts it). The heal's travel (the guide: "some travel time") is 52985's speed, read from the record (cast.ts travelTime).
- The runner has channels (Evocation, Tranquility) and PERIODIC_TRIGGER_SPELL. New: a script's non-triggered cast of a second spell
  from a hit, and the channel target 77.
- **Both branches are built** [Fable, 6 Dec 2026, Q8]: the bot only heals; the human can press Penance with the boss selected (TARGET_UNIT_TARGET_ANY:
  the client sends it at the hostile selection, below under S7c2).
- **Its cooldown:** (12 000 − 2000 Glyph of Penance) × 0.8 Aspiration = 8000 ms, by ApplySpellMod's order (flat, then percent; mods.ts).
  S7b confirms it.

### Prayer of Mending

- **The cast:** 48113 has SPELL_EFFECT_TRIGGER_SPELL_WITH_VALUE 142 of 48111 with 1043 at TARGET_UNIT_TARGET_RAID 57, and a
  TRIGGER_SPELL of the visual 41637 (40 yd, category 1181, 10 s cooldown). How the value reaches 48111 (done bonus at the cast or at the
  heal) is read in SE's EffectTriggerSpell (SE l.808 on) and the heal's bonus row.
- **The aura** 48111: RAID_PROC_FROM_CHARGE_WITH_VALUE 225, 5 charges, 30 s, radius 20; spell_proc −41635 (SP updates 2026_02_18_01
  l.558, changed by l.1415: SpellTypeMask 1 damage, AttributesMask 2, ProcFlags 0, so the DBC's procFlags: the holder taking damage).
- **The proc** is AuraEffect::HandleRaidProcFromChargeWithValueAuraProc (SAE l.1336–1337 → l.7044–7090):
  - only PoM (family priest, flags [1] 0x20, l.7054–7059);
  - the jumps are the aura's charges; the current aura's charges go to 0 (it expires at the proc's end, l.7063–7067);
  - with jumps left, the next holder is MostHPMissingGroupInRange from the holder within the effect's radius (GN l.1540–1586). It
    accepts a unit that is:
    - not the holder;
    - a player, or a player's pet, in the holder's group. Group::IsMember is the whole raid, not the subgroup (GN l.1568–1569)
      [Fable, 6 Dec 2026, correction 2];
    - alive, not hostile, and within 20 yd;
    - missing at least as much health as the best so far (`>=`, so a member at full health qualifies).
  - UnitLastSearcher keeps the last match, so among equals the later one in raid order wins. The grid's visiting order is not
    modelled; raid order stands in for it [I];
  - the holder casts 41637 and recasts 48111 at the next holder with the value, from the original caster, and sets its charges to the
    jumps (l.7076–7083);
  - then the holder casts 33110 at itself with the value, the priest as the original caster (l.7087).
- **The heal** 33110, spell_pri_prayer_of_mending_heal (PRI l.769–817): OnEffectLaunchTarget adds T9 2P (not worn), Twin Disciplines,
  Spiritual Healing and Divine Providence (not taken) to the effect value, as AddPct of each. SIC l.1246–1253 also adds PoM's mask to
  Twin Disciplines' effect 0, so the spell mod acts again in the done bonus. AzerothCore applies Twin Disciplines twice as written;
  S7a follows it, S7b's exact PoM heal confirms it, and a mutant applies it once.
- The engine's charges (procs.ts PrepareProcToTrigger, S6a) take one per proc; aura 225 leaves HANDLE_NOT_BUILT.

### Cooldowns

- **Pain Suppression** 33206 (on the GCD, 40 yd, 8 s): MOD_DAMAGE_PERCENT_TAKEN −40 % and MOD_DISPEL_RESIST 235 +65 %, both at the
  friend. spell_linked_spell 33206 → 44416 (type 2; SP base spell_linked_spell.sql l.303): SPELL_EFFECT_MODIFY_THREAT_PERCENT 125 −5 %
  (Spell::EffectModifyThreatPercent SE l.5639), so the target loses 5 % of its threat on the enemies, a tank included. MOD_DISPEL_RESIST
  is read by dispel.ts already (l.24). Its cooldown 180 s × 0.8 = 144 s.
- **Power Infusion** 10060 (no GCD, 30 yd, 15 s): MOD_CASTING_SPEED_NOT_STACK +20 %, MOD_POWER_COST_SCHOOL_PCT 72 −20 % of the magic
  schools. Aura 72 is not built (mods.ts names it); S7a builds it in the cost (SpellInfo::CalcPowerCost's school modifier). Spell group
  1122 with Heroism and Bloodlust, rule 3: the highest haste wins (stacking.ts, heroism.ts header). Its cooldown 120 s × 0.8 = 96 s.
- **Inner Focus** 14751 (no GCD): SPELLMOD_COST −100 % and SPELLMOD_CRITICAL_CHANCE +25 % with 1 charge, consumed by the next spell
  (procs.ts's REQ_SPELLMOD charges, as the druid's Clearcasting in S3a2). Its cooldown 180 s × 0.8 = 144 s.
- **Divine Hymn** 64843 (8 s channel, 8 min): PERIODIC_TRIGGER_SPELL every 2 s of 64844 (HEAL, and MOD_HEALING_PCT +10 % for 8 s, 40 yd);
  spell_pri_divine_hymn (PRI l.239–261): raid members only (RaidCheck), the 3 lowest by health percent (HealthPctOrderPred).
- **Hymn of Hope** 64901 (8 s channel, 6 min; built, model units count as holding no mana [I]) [Fable, 6 Dec 2026, Q4]: every 2 s 64904 (ENERGIZE_PCT 3 % and MOD_INCREASE_ENERGY 35 +20 %
  of max mana, 8 s); spell_pri_hymn_of_hope (PRI l.338–368): mana users only (PowerCheck), raid members, the 3 lowest by mana percent.

### Cures

- **Dispel Magic** 988 (TARGET_UNIT_TARGET_ANY, 30 yd): DISPEL of DISPEL_MAGIC, 2 auras: harmful ones from a friend, beneficial ones
  from an enemy. dispel.ts (S3a2) builds both reactions; a boss module's magic aura is an error there (its positivity). None of the
  three fights puts a magic aura on a player today: Deathwhisper's Frostbolt and Frostbolt Volley slows are not modelled
  (bosses/deathwhisper/script.ts l.61–62); the module's buffs have no dispel type, so an offensive Dispel Magic meets
  SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330, dispelRefusal).
- **Abolish Disease** 552 (40 yd, 12 s): DISPEL of DISPEL_DISEASE 1 at once, and PERIODIC_TRIGGER_SPELL of 10872 every 3 s. Its target in
  the fights is Deathwhisper's adherents' Frost Fever 67767 (dispel 3).
  - **A module fault found:** the cultists' Frost Fever ticks come from the cultist's own list (bosses/deathwhisper/script.ts l.593–595,
    l.652–658), not from the aura on the player, so a dispelled Frost Fever would keep ticking. On the server it is a periodic aura whose
    removal ends its ticks. S7a fixes it at its source: a tick needs the target to hold that cultist's 67767 [Fable, 6 Dec 2026, Q11].
  - **Tests** [Fable, 6 Dec 2026, correction 11]:
    - Abolish Disease ends the ticks;
    - a second cultist's Frost Fever on the same target is handled as the server stacks it. 67767 from two casters makes two
      auras, unless its record makes it one per target: the task reads the stacking rule (stacking.ts, SpellInfo::IsSingleTarget
      and the aura's caster check) and pins it.
  - **The Deathwhisper sims must stay identical after the fix,** because nothing dispels a disease yet: Khaonan cures curses and
    poisons only. A difference means the fix changed more than the dispel case.

### Inner Fire and her mana

- **Inner Fire** 48168 (30 min): armour +2440, spell power +120 (MOD_HEALING_DONE and MOD_DAMAGE_DONE), each × 1.45 with Improved Inner
  Fire; 20 + 12 charges, one lost per melee or ranged hit taken (procFlags 0x2A8; spell_proc 48168: damage). Today it is a sheet self
  buff (SPECS.self). A sheet passive with charges is an error in procs.ts (passiveChargesNotBuilt).
  - **Decided** [Fable, 6 Dec 2026, Q5]: for a runner priest, Inner Fire is a held aura from the build (full charges, its 30 min).
    It loses charges to melee and ranged hits as on the server and is recast by the rotation when gone.
  - SPECS.self keeps it as the sheet buff of model priests.
  - The sheet test reads it from the held aura.
- **Mana:** the costs with their base-mana share (Mental Agility on instants, Soul Warding on PW:S, Improved Flash Heal and its glyph on
  Flash Heal, Inner Focus, Power Infusion); spirit regeneration with Meditation 50 % in the five-second rule (S3a); Rapture; Revitalized;
  Hymn of Hope if built.

### The provisions of S5, moved onto real spells

Stalorent's provisions as a model (characters.json `providers["priest:healer"]`, raidBuffs.ts raidProvisions):
- **Prayer of Fortitude 48162, Prayer of Spirit 48074, Prayer of Shadow Protection 48170** (cast buffs, trainer spells): her kit does not
  cast them, so they become her fixed share: `FIXED_SHARE["priest:healer"] = [48162, 48074, 48170]` (ours, after the S5 precedent:
  Khaonan, Almaamanar, Valdris). raidBuffs.ts l.69–71 throws without it. Their amounts keep her talents (castAmounts: Improved PW:F +30 %).
- **Renewed Hope 63944 and Inspiration 15359** (DEFERRED in providers.ts, given today by modelProcs.ts's priestRates and modelHeal, and
  refused for a runner priest by raidBuffs.ts l.85–86). **Decided** [Fable, 6 Dec 2026, Q6], one path each, pinned by tests:
  - Renewed Hope: her real proc (57472 on PW:S, 15 s cooldown) calls the existing renewedHopeFrom (the S5 cast list), instead of
    priestRates' 15 s timer; priestRates already skips a runner (casterState). After her death it runs its 60 s, as today.
  - Inspiration: her real proc (15363 on a crit) writes the target's cast list as modelHeal does today, for runner and model targets
    alike, so both read it as they do now; modelHeal is not called for her (she is no model healer).
  - The provision stays (not fixed share, not a held aura), so `byHolderOrder` and the S5 resolution work unchanged.
  - Tests pin: no 15 s timer for a runner priest, no model roll, exactly one 63944 and one 15359 path.
- **Spell group 1122:** Power Infusion is now a real cast; the default raid has no shaman, so no Heroism meets it; the test raid with
  Stellena as a shaman (S5b) checks rule 3.
- **The blessing planner:** RENEWED_HOPE (providers.ts l.192–193) still reads her talents; nothing changes.

### Each spell joins KITS in its own task

The full premade then enables, with and without the ICC buffs, and every guess is marked [I].

**S7a is two plans** [Fable, 6 Dec 2026, corrections 9 and 10]. Each ends with:
- its tests passing;
- golden identical;
- a commit by the controller. Implementers never commit.

**S7a1** (plan `docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md`). Step 3 comes before PW:S, so that PW:S is tested on model
and runner victims from its first task:
1. the premade and the sheet against the reference;
3. absorbs on model victims: one absorb function [Fable, 6 Dec 2026, Q1];
2. the exclude-aura export and the precast; PW:S with Weakened Soul and Borrowed Time; then the glyph heal and the T10 4P;
4. Rapture;
5. the direct heals, Renew and Prayer of Healing; Grace, the T10 2P, Renewed Hope's crit part, Improved Flash Heal's cost;
6. Divine Aegis.

Renewed Hope's 63944 proc and Inspiration's 15359 proc reach S5's cast list. They stay out of S7a1's lab (the `keep` pattern) and
come with the provisions in step 11.

**S7a2** (plan `docs/superpowers/plans/2026-12-06-disc-priest-s7a2.md`):
7. Penance, both branches [Fable, 6 Dec 2026, Q8];
8. Prayer of Mending and aura 225;
9. Pain Suppression (with 44416), Power Infusion (aura 72), Inner Focus, Divine Hymn, Hymn of Hope [Fable, 6 Dec 2026, Q4];
10. the cures, and the Frost Fever fix with its tests [Fable, 6 Dec 2026, Q11; correction 11];
11. Inner Fire as a held aura [Fable, 6 Dec 2026, Q5], Focused Will, mana. Then the S5 provisions: Renewed Hope and Inspiration
    from her procs [Fable, 6 Dec 2026, Q6]. Then items, glyphs and the full premade.

**Golden stays identical through all of S7a.** No priest casts through the runner in a fight before S7c1.
- The model absorb function changes nothing while no runner puts an absorb on a model. In the default raid that is Durgur's
  Sacred Shield: it goes only on himself, a runner (checked in S7a1).
- The Frost Fever fix does not touch Marrowgar, golden's boss. The Deathwhisper sims must also stay identical, because nothing
  dispels a disease yet [Fable, 6 Dec 2026, Q11].

## S7b: parity with the reference server

This follows S3b and S6b. A priest character with Stalorent's race, premade and gear runs on the AzerothCore reference server, and her
packets are captured (tools/agent.ts, the decoders of tools/parity-spells-decode.ts, a new tools/parity-priest.ts). The owner's rule
holds: statistics are coarse checks only. The sheet was checked in S7a.

**The captures,** about 12–20 minutes each:
1. **Raid healing:** raid members brought down with `.damage` (a controlled curve) in two groups, two NPCs from `.npc add temp`
   threatening the healed member (healing threat's split), the priest shielding, mending and healing: PW:S, Weakened Soul, Borrowed
   Time, the glyph heal, Renewed Hope, Grace, Inspiration, Divine Aegis, Prayer of Mending's bounces, Penance, Flash Heal, Binding Heal,
   Prayer of Healing, Renew, Divine Hymn.
2. **Shields breaking:** an attacking level 83 NPC on a shielded bot and on the priest (Rapture, its 12 s cooldown and its 500 ms window,
   with two shields broken by one hit where a cleave or `.damage` allows; Inner Fire's charges; Focused Will).
3. **Cooldowns:** Pain Suppression on a tank under an NPC (−40 %, the −5 % threat), Power Infusion (haste and cost), Inner Focus, Hymn of
   Hope on mana users, each cooldown's length.
4. **Cures:** a disease and a magic debuff put on a party member with `.aura` (Frost Fever 67767; a magic slow), then Abolish Disease and
   Dispel Magic.

**Exact comparisons:**
- each heal and tick, with crits and overheal: Flash Heal, Binding Heal (both), Greater Heal, Renew's ticks, Prayer of Healing (its party
  only), Penance's three heals and their timing, PoM's 33110 (Twin Disciplines once or twice), the glyph's 56160, Blessed Healing's ticks,
  Divine Hymn's targets and ticks, Desperate Prayer;
- PW:S's absorb amount, with the Borrowed Time talent's +40 %, and its CheckCast refusals (AURA_BOUNCED, TARGET_AURASTATE). The +40 %
  is the talent's effect 1 (52800's DUMMY at icon 2899), so it is always on with the talent, not only under the 59891 buff;
- Divine Aegis's amount from a crit (overheal included), its stacking and its 10 000 cap;
- the absorb order (Divine Aegis before PW:S) and each shield's countdown;
- Rapture's mana on the priest and on the target (2 % mana, runic power for a DK), its cooldown and its window;
- Prayer of Mending's jump target per bounce (the most health missing within 20 yd) and its charges;
- Borrowed Time's consumption: by the next cast-time magic spell after PW:S, not by an instant magic spell (SpellAuraEffects.cpp
  l.1249–1253) [Fable, 6 Dec 2026, S7b review], and not by a non-magic instant [Fable, 6 Dec 2026, Q10; correction 1];
- the mana costs (Mental Agility, Soul Warding, Improved Flash Heal, the glyph, Inner Focus, Power Infusion), regeneration with Meditation
  in and out of the five-second rule, Rapture, Revitalized, Hymn of Hope, with the S3b tolerances;
- the cooldowns: PW:S 0 s, Penance 8 s, Power Infusion 96 s, Pain Suppression 144 s, Inner Focus 144 s;
- healing threat on the NPCs, Binding Heal's half, PW:S's cast threat (HandleThreatSpells, S l.5790–5845), and who gets PoM's threat;
- Pain Suppression's threat drop;
- Renewed Hope's 63944 timing and its 15 s cooldown.

**Coarse statistics only** (4.5 σ bands, n recorded):
- crit rate with Holy Specialization and Focused Will; Renewed Hope's +4 % against Weakened Soul;
- Improved Flash Heal's crit at or below 50 % health (inert in AzerothCore as written; with the n reachable a 10 % difference is
  visible only coarsely, recorded as such) [Fable, 6 Dec 2026, Q9: open against Rising Gods];
- Grace 100 %, the T10 2P 33 %, Althor's Abacus 30 %, Purified Lunar Dust 10 %.

**Deliberate engine errors must fail the tests.** `tools/parity-mutants.ts --suite priest` holds them, for example:
- PW:S without Borrowed Time's 40 %;
- no Weakened Soul after PW:S;
- Divine Aegis from the effective heal instead of the full heal, or without its cap;
- Rapture without its 500 ms window, or without its cooldown;
- PoM jumping to the lowest health percent instead of the most missing health;
- Penance with two heals;
- Twin Disciplines once on PoM (if the capture shows twice);
- Grace counted on another healer's heals.

## S7c1: Stalorent on the runner, and the fights

**Stalorent on the runner:**
- `server/rotations/disc-priest.json` and ROTATION_SPELLS `"priest:healer"`;
- `enableCasters` takes her, and her model goes (models.ts `healer` stays for other model healers);
- the healer aim of S3c1 (`{ heal: true }`), her slot's pool (healTarget.ts `healPool`; the default playbooks give the healers' slot no
  pool: the whole raid, the raid profile), PB's chooser (PartyMemberToHeal, healTarget.ts) for `heal`, `cure` for the cures.

**The shield's target** [Fable, 6 Dec 2026, Q2]. PB's Disc strategy does not shield only its heal target:
- PB's "power word: shield on not full" (PB Ai/Class/Priest/PriestActions.cpp l.83–112) picks the group member with the lowest
  health percent who is alive, not at full health, within SpellDistance, and holds neither Weakened Soul nor PW:S.
- The guide shields "everyone expected to take damage", and avoids tanks unless Rapture has just gone on its cooldown.

What S7c1 builds:
- **A new entry target `shield`:** PB's not-full chooser (PriestActions.cpp l.83–107) inside the slot's pool. Its editor words are
  in enGB and deDE, with rows in BROWSER-TEXT.md.
- **"Leave tanks out" is a visible option on the entry,** not hidden in the target [Fable, 6 Dec 2026]. Its editor words are in both
  locales. The guide's rotation sets it on `pw-shield-raid` (ours, after the guide).
- **A separate PW:S entry at the main tank** with a new condition "Rapture is cooling down". The condition reads the caster's
  cooldown on 47537 (state.ts `cooldowns`), held as the server holds it (SA l.1779–1790). Its editor words are in both locales
  (ours, after the guide's "unless Rapture has just gone on ICD").

**The rotation** follows the guide (below); its order follows PB's priorities where the guide gives none (PB Strategy.h l.55–66: dispel
40 above the critical heals 30–37, Abolish Disease 30, the medium heals 20–28, the light heals 10–19; DiscPriestStrategy.cpp l.22–119).
Every threshold that is not the guide's is PB's health tier (conf l.445–448: 25, 45, 65, 85 %) or mana tier (PBC l.449–450: low 15 %,
medium 40 %), marked ours. The first draft, raid profile:
1. `pain-suppression` at `heal` below 25 %, with the playbook rule below for planned bursts. The sources: PB's "protect party
   member", ACTION_EMERGENCY, DiscPriestStrategy.cpp l.104–118; the guide's emergency use; the threshold is ours. Its note says
   that it spends the 144 s cooldown a playbook rule may plan on, and that the owner can switch it off [Fable, 6 Dec 2026,
   correction 6].
2. `desperate-prayer` on herself below 25 % of her health (PB GenericPriestStrategy.cpp l.21–22).
3. `dispel-magic` at `cure` (magic) (PB l.52–54, 40).
4. `pw-shield-critical`: PW:S at `heal` below 25 %, Weakened Soul down (the guide's first emergency; PB critical +5).
5. `penance-critical`: Penance at `heal` below 25 % (the guide's second; PB critical +4).
6. `binding-heal-critical` at `heal` below 25 % while she is below 85 % herself; else `flash-heal-critical` (the guide's third; PB +2).
7. `inner-focus` when Divine Hymn is ready and at least 5 members of her pool are at or below 65 % (ours: PB's "medium group heal
   setting", half the near group capped at 5 in a 10-man, HealthTriggers.cpp l.34–50, TriggerContext.h l.166 and l.293); then
   `divine-hymn` with Inner Focus up (the guide: Inner Focus on Divine Hymn; PB critical +7). Same pattern as the druid's Nature's
   Swiftness and Healing Touch.
8. `abolish-disease` at `cure` (disease) (PB l.57–58, 30).
9. `prayer-of-mending` at the main tank (the guide: on cooldown, on the main tank).
10. `penance` at `heal` below 85 % (the guide: on cooldown, at a low raid member; ours: the almost-full tier).
11. `pw-shield-raid` at `shield`, tanks left out (the guide's main cast) [Fable, 6 Dec 2026, Q2].
12. `pw-shield-tank` at the main tank while Rapture cools down, Weakened Soul down [Fable, 6 Dec 2026, Q2].
13. `prayer-of-healing` when at least 3 members of the heal target's group are at or below 65 %: membersBelow with the new `group`
    flag (the guide: 10-man group damage; ours: the count and tier) [Fable, 6 Dec 2026, Q12].
14. `binding-heal` at `heal` below 45 % while she is below 85 %; else `flash-heal` at `heal` below 45 % (PB low tier).
15. `hymn-of-hope` below 15 % of her mana (PB "low mana", GenericPriestStrategy.cpp l.34–35) [Fable, 6 Dec 2026, Q4].
16. `renew`, `greater-heal`, `power-infusion` (on herself) `off`: Renew "hardly ever worth using" (the guide), Greater Heal only with
    Bloodlust and Borrowed Time together (no shaman in the default raid), Power Infusion through the playbook rule.
17. `inner-fire` on herself when it is down [Fable, 6 Dec 2026, Q5].

Tank profile (a pool of tanks only, healTarget.ts healProfileOf): PoM at the main tank, Penance at `heal`, PW:S at the main tank with
Weakened Soul down, Binding Heal while she is hurt, Flash Heal below 85 %, Greater Heal `off` (the guide's tank list).

**Playbook-driven cooldowns** [Fable, 6 Dec 2026, Q3]. Precedent: Heroism (heroism.ts) and Divine Sacrifice (divineSacrifice.ts), "a
playbook rule shaped like Heroism's, set by the owner. With no rule there is no cast" [Fable, 5 Dec 2026, S6 answer 5]. Two rules:
- **`power-infusion`:** a mechanic kind with stage and health as Heroism's, plus a `target`.
  - The target is a playbook slot or `mainTank`, never a member's name [Fable, 6 Dec 2026, Q3; correction 7].
  - Its caster is a runner priest of the rule's slots with Power Infusion ready. No rule, no cast.
  - Its priority over the rotation is PB's boost trigger's (GenericPriestStrategy.cpp l.61–66: 41).
  - The guide's target is the DPS that gains most; its example is an affliction warlock.
  - A model target is allowed. The editor says that a model's output ignores haste [Fable, 5 Dec 2026, S5 question 3; Fable, 6 Dec
    2026, Q3].
- **`pain-suppression`:** the same shape, with `target` a slot or `mainTank`, for a planned burst (the guide's "predict large damage
  bursts"). The emergency entry above stays (correction 6).
- Both through runner.ts requestCast, as Divine Sacrifice; the human casts them from the bar.

**No double count** (S5's rules):
- raidBuffs.ts's deferred loop no longer throws for a runner priest; Renewed Hope and Inspiration come only from her procs
  [Fable, 6 Dec 2026, Q6];
- FIXED_SHARE holds her three cast buffs;
- `keepDebuff`'s Infinity never touches a runner's own aura (S6c1's test stands).

**The mana test:** `tools/healer-mana.ts --unit Stalorent` (S3c1's, generalised in S6c1) in the three 10N sims (seeds 1, 7, 42) and in
Deathwhisper 10H [Fable, 6 Dec 2026, correction 12]: can she
still cast her cheapest rotation spell without a precondition until the boss dies? Ours: Flash Heal, Binding Heal, Renew, Prayer of
Healing (PW:S needs a target without Weakened Soul; PoM, Penance and Divine Hymn have cooldowns). If she cannot, the stage stops before
golden and reports the margins per run; the Shadowfiend comes first then [Fable, 6 Dec 2026, Q4]. No constant is retuned.

**A declared golden step,** as S2c1, S3c1 and S6c1:
- every changed run's first difference is Stalorent's own event, or follows from her play: her first decision, a shield on a model, a
  Renewed Hope from her first PW:S instead of the build's timer, an Inspiration from a real crit instead of a model roll;
- every boss that died before still dies in the sims;
- no constant is retuned;
- the categories are listed, with the sims' before-and-after table;
- the 30 s speed criterion (`tests/engine-speed.perf.ts`) still passes.

**No priest in the lab** (ours, after the owner's decision for the druid in S3c2: a lab target hurts nobody, so a healer has nothing to
do there).

## S7c2: the human's Discipline Priest

- **The human's spec:** `HUMAN_SPECS` holds `priest:healer`; the start page's healer slot is playable as the priest (`&slot=…&cls=priest`,
  through S3c2's `controlledClass`, the slot Stalorent shares with Khaonan).
- **The bar:** our layout after the rotation's priority, on the keys of defaultbindings.wtf (as S2c2, S3c2 and S6c2): PW:S, Penance, PoM,
  Flash Heal, Binding Heal, Prayer of Healing, Renew, Greater Heal, Divine Hymn, Pain Suppression, Power Infusion, Inner Focus, Hymn of
  Hope, Dispel Magic, Abolish Disease, Desperate Prayer, Inner Fire. It is recorded, and its labels are in docs/BROWSER-TEXT.md.
- **The frames:**
  - mana as numbers;
  - on the raid frames: her PW:S (with the absorb left as a number on the icon [Fable, 6 Dec 2026, Q13]), Weakened Soul from anyone, PoM with its charges, Renew,
    Grace's stacks, Divine Aegis, with their time left (as the druid's HoTs in S3c2);
  - on the player frame: Inner Fire's charges, Borrowed Time, Inner Focus, Power Infusion.
- **Targeting:**
  - PW:S, PoM, Flash Heal, Renew, Greater Heal, Prayer of Healing, Pain Suppression, Power Infusion and Abolish Disease
    are friendly spells: S3c2's friendly targeting and autoSelfCast (with the boss selected they land on her, 0x80cbd1).
  - **Binding Heal** is a friendly spell without a self-cast (corrected 7 Dec 2026 in S7c2, [Fable, 6 Dec 2026]: the binary wins). Its
    AttributesEx1 0x80000 SPELL_ATTR1_EXCLUDE_CASTER fails the self-cast try at her (Wow.exe 0x80bda9–0x80bdc8), so with the boss, herself
    or nothing selected the client enters targeting mode (0x80d7ad); it goes out only at a friend (clientInput.ts head, S7c2 Task 1).
  - **Penance and Dispel Magic** are TARGET_UNIT_TARGET_ANY 25: with the boss selected the client sends them at the boss (the damage
    channel; an offensive dispel), not at herself [Fable, 6 Dec 2026, Q8]. S7c2 traces from Wow.exe, with the addresses cited, that the
    autoSelfCast path is taken only when the spell cannot target the selection (S3c2's and S6c2's traces are the starting points). No
    native-client session.
  - Divine Hymn, Hymn of Hope, Desperate Prayer, Inner Focus and Inner Fire need no target.
- **The client:** any press rule not yet in clientInput.ts's table is traced from Wow.exe with the addresses cited. None is expected
  beyond the TARGET_ANY check.
- **The error texts** come from GlobalStrings: Weakened Soul's refusal (SPELL_FAILED_TARGET_AURASTATE), AURA_BOUNCED, NOTHING_TO_DISPEL,
  Penance's UNIT_NOT_INFRONT and BAD_TARGETS.
- **Browser checks, deDE then enGB:**
  - the start page;
  - the training page as the healer (shields on the raid frames, Weakened Soul blocking a second PW:S with the error text, PoM bouncing,
    Penance's three heals, Rapture's mana when a shield breaks, Pain Suppression from the bar);
  - `tools/check-text.ts`.

## The rotation's guide

**The source,** recorded in `server/rotations/disc-priest.json`: Wowhead, "Discipline Priest Healer Rotation, Cooldowns, and Abilities –
Wrath of the Lich King Classic", by Wowhead (no named author), updated 2023-11-11 (patch 3.4.3), read 2026-12-06 in the Browser pane
(WebFetch received only the page shell):
`https://www.wowhead.com/wotlk/guide/classes/priest/discipline/healer-rotation-cooldowns-abilities-pve`.
The summary is in scratchpad/guide-disc-priest.md.

**The guide, paraphrased:**
- **The role:** a raid healer who prevents damage with PW:S and spot-heals; keeping Inspiration on the main tank is optional.
- **Before the pull:** PW:S on everyone (not tanks) expected to take damage; PoM on the main tank; Penance on the main tank just before
  the pull.
- **Raid healing:** PoM on cooldown (main tank, or a mechanic's targets); Penance on cooldown (a low raid member, or the tank for
  Inspiration); PW:S on those likely to be hit, tanks avoided unless Rapture is on its cooldown, most casts; Prayer of Healing for a hurt
  group in 10-man; Renew hardly ever.
- **Emergencies:** PW:S, then Penance (travel time), then Flash Heal; Binding Heal instead when she is hurt too.
- **Tank healing:** PoM, Penance, PW:S (the best emergency), Binding Heal when hurt, Flash Heal as the default, Greater Heal only with
  Bloodlust and Borrowed Time.
- **Cooldowns:** Power Infusion on the DPS that gains most (not with Arcane Power; its haste not with Heroism); Pain Suppression for
  predicted bursts, else emergencies; Inner Focus on Divine Hymn; Shadowfiend at or below 45 % mana; Hymn of Hope with Shadowfiend;
  Divine Hymn as an emergency (3 lowest per tick).
- **Procs:** Rapture 2.5 % per proc, several at once, then a 12 s cooldown; Borrowed Time consumed only by cast-time spells (AzerothCore
  agrees, SpellAuraEffects.cpp l.1249–1253 [Fable, 6 Dec 2026, S7b review]); Grace on one target only; Divine Aegis stacks to 10 000, smaller shields first.
- **Utility:** Inner Fire always up; Desperate Prayer as a free healthstone.

**The rotation for S7c1:** the list under S7c1. **Deviations from the guide,** recorded in the rotation's notes:
- no pre-pull casts, deferred to a cross-class stage [Fable, 6 Dec 2026, Q7];
- no Shadowfiend unless the mana test needs it [Fable, 6 Dec 2026, Q4];
- (no longer a deviation) Borrowed Time is consumed as AzerothCore consumes it [Fable, 6 Dec 2026, Q10], and that is what the guide
  says: only cast-time spells consume it [Fable, 6 Dec 2026, S7b review];
- the shield chooser is PB's, inside the pool (the guide names no chooser);
- Inspiration on the tank is not pursued (the guide calls it optional);
- Power Infusion and planned Pain Suppression are the owner's playbook rules, not the rotation's.

**mod-playerbots' Disc list, for comparison** (DiscPriestStrategy.cpp l.22–119): PoM and PW:S on a not-full member at "group heal
setting"; Divine Hymn, PoM, PW:S and Prayer of Healing at "medium group heal setting"; by the heal target's tier, PW:S > PoM or Penance
> Flash Heal (critical, low, medium), PW:S > PoM > Renew (almost full); Pain Suppression on herself at critical health and on a party
member to protect; Shadowfiend and Inner Focus at medium mana, Hymn of Hope at low mana (GenericPriestStrategy.cpp l.29–35).

## Build order

1. **S7a1 and S7a2:** the eleven steps above, in the two plans `docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md` (steps 1–6) and
   `-s7a2.md` (steps 7–11). Each ends tested, with golden identical, and the controller commits it [Fable, 6 Dec 2026, correction 9].
2. **S7b:** the decoders for absorbs, Weakened Soul, PoM's jumps and the channels; the four captures; the exact and coarse comparisons; the
   `priest` mutants.
3. **S7c1:**
   - the `shield` target with its "leave tanks out" option and the Rapture condition [Fable, 6 Dec 2026, Q2], their editor words;
   - the `group` flag on membersBelow [Fable, 6 Dec 2026, Q12];
   - the guide's rotation, Stalorent on the runner;
   - the no-double-count tests in the fights (the provisions themselves are S7a2's) [Fable, 6 Dec 2026, Q6];
   - the Power Infusion and Pain Suppression rules, targets by slot or `mainTank` [Fable, 6 Dec 2026, Q3];
   - the mana test (three 10N sims and Deathwhisper 10H), which may stop here;
   - the declared golden step.
4. **S7c2:** the human's priest, the HUD, the Wow.exe check, the browser.

## Fable's answers (6 Dec 2026)

Each question as put, with Fable's answer. All are applied in the sections above.

1. **Absorbs on model victims.** Built. There is one absorb function for runner and model victims, not a copy. The order is
   CalcAbsorbResist's: the taken modifier, then SCHOOL_ABSORB, then S6c1's split.
2. **The shield's target and Rapture.** Yes to `shield`, PB's chooser (PriestActions.cpp l.83–107).
   - "Tanks left out" is a visible option on the entry, not hidden in the target.
   - Rapture's state is held as the server holds it, as a spell cooldown on 47537, and the condition reads that.
3. **Power Infusion and Pain Suppression.** Playbook rules.
   - `target` is a slot or `mainTank`, not a member's name.
   - A model target is allowed, and the editor says that its output ignores haste.
   - Correction 6: the emergency Pain Suppression entry's note says that it spends the cooldown a rule may plan on.
4. **The Shadowfiend and Hymn of Hope.** As recommended: Hymn of Hope is built; the Shadowfiend comes only if the mana test fails.
5. **Inner Fire.** As recommended: a held aura for a runner priest. SPECS.self stays for models.
6. **Renewed Hope and Inspiration.** As recommended, one path each, pinned by tests.
7. **Pre-pull casts.** As recommended: deferred to a cross-class stage and recorded as a deviation.
8. **Penance's and Dispel Magic's enemy branches.** Both are built.
9. **Improved Flash Heal's crit part.** We follow AzerothCore; the point is open against Rising Gods.
10. **Borrowed Time.** We follow AzerothCore and check it in S7b, also with a non-magic instant.
    - Correction [Fable, 6 Dec 2026, S7b review]: AzerothCore does not let an instant consume it (AuraEffect::CheckEffectProc skips
      instants for MOD_CASTING_SPEED_NOT_STACK, SpellAuraEffects.cpp l.1249–1253), which matches the guide.
11. **The Frost Fever fix.** In S7a, with tests. The Deathwhisper sims must stay identical after the fix, because nothing dispels
    yet.
12. **Prayer of Healing.** A `group` flag on membersBelow.
13. **The absorb on the raid frames.** As recommended: a number on the aura's icon, in our HUD.

**Fable's corrections** (6 Dec 2026), and where each is applied:
1. Borrowed Time's proc row: in "Power Word: Shield, Weakened Soul and Borrowed Time". The positive 59891 row is deleted again in the
   same update file (l.1750), so no duplicate is left in the final state.
2. PoM's group is the whole raid, and among equals the later in raid order wins: in "Prayer of Mending".
3. Rapture's tests: in "Rapture".
4. Every spell_proc row in its final state: in the header and at each row. For Divine Aegis the final row is l.1407's (SpellTypeMask
   2), not l.545's.
5. Case 7997 "Renewed Hope": in "The direct heals and their procs".
6. The emergency Pain Suppression note: in S7c1's rotation, entry 1.
7. The rule's target is a slot: in S7c1's playbook rules.
8. Fear Ward is out of S7: in "Not in S7", the kit, the rotation, the bar and step 10.
9. S7a is split into S7a1 and S7a2: in "Each spell joins KITS in its own task" and "Build order".
10. Model absorbs come before PW:S: in S7a1's order.
11. The Frost Fever tests: in "Cures".
12. The mana test also runs Deathwhisper 10H: in S7c1.

# Real characters, stage S3: the Restoration Druid (design)

Owner, 25 Nov 2026: the druid comes before raid buffs ("Ja erst druide"). The owner's decisions are marked [Owner]. Decisions
taken with Fable are marked [Fable]; the owner asked that design sections and technical questions be settled with Fable
("Ja klare sowas immer mit Fable", 25 Nov 2026).

## What S3 delivers

The Restoration Druid in Tree of Life heals with his real spells on the spell runner, as S1 (Fire Mage) and S2 (Blood DK) did.
He serves both the healer bot Khaonan and the human in the training page.
- His spells, talents, glyphs and procs follow AzerothCore.
- Healing, HoTs, mana and healing threat are new engine parts. They are generic, so later healers reuse them.
- Khaonan replaces the healer model in his slot. He chooses whom to heal within the pool his playbook gives him, and what to
  cast after a guide.
- The human heals by clicking raid frames, in the training HUD.
- Everything is checked against the AzerothCore reference server.

**Not in S3:**
- Abolish Poison and Rebirth (a battle res needs its own playbook rule).
- Raid buffs and boss debuffs, except the mana buffs if the druid runs out of mana (below).
- Mouseover casting [Owner: later, like DBM].
- The other healers (Stalorent, priest) stay on the model.
- Balance and Feral (Yegos stays on the model).

## S3a: spells and engine

**The kit, at level-80 ranks:**
- Rejuvenation, Regrowth (a direct heal plus a HoT), Lifebloom, Wild Growth, Nourish, Healing Touch, Swiftmend, Tranquility;
- Nature's Swiftness, Innervate, Barkskin;
- Remove Curse [Owner: in S3, for Deathwhisper's Curse of Torpor];
- Tree of Life (33891), held as a sheet buff like the other forms, not a castable spell [Fable, S3a plan].

**The premade:** mod-playerbots PremadeSpecLink.11.2.80 `05320031--230033312031502431053313051`, with glyphs of Swiftmend
54824, Wild Growth 62970 and Nourish 62971, plus three minor glyphs. The talent ranks come from Talent.dbc through
tools/character-data.ts (characters.json specs "druid:healer": Nature's Majesty 2, Nature's Grace 3, Nature's Bounty 4;
checked by Fable). Tranquility is in the kit (a channel, as the mage's Evocation); the rotation decides whether it is used.
Every talent with a proc or a script is built, or listed under "not in S3" with its reason; checkKit refuses to start on a
gap. Lunar Guidance and Nurturing Instinct are not taken.

**The rules, each from AzerothCore** [Fable's review, 25 Nov 2026]. Abbreviations: S = Spell.cpp, SE = SpellEffects.cpp,
SA = SpellAuras.cpp, SAE = SpellAuraEffects.cpp, U = Unit.cpp, D = spell_druid.cpp, all under .pb-build/src/server.
- **Haste does not change HoT ticks** in this build. Interval and duration scale together only with
  SPELL_AURA_PERIODIC_HASTE (316) or ATTR5 0x2000 (SAE l.650, SA l.944, l.988). The premade has no Glyph of Rapid
  Rejuvenation.
- **Lifebloom:**
  - stacks to 3, and a recast at 3 stacks only refreshes the duration (SA l.1088–1109);
  - blooms only on expiry or dispel (D l.653–702);
  - the bloom heals by the stack count and returns half the base cost per stack (D l.661–667).
- **Swiftmend:**
  - heals 4 Rejuvenation ticks or 6 Regrowth ticks of the caster's own aura with the shortest time left (SE l.1577–1627);
  - with Glyph 54824 it consumes nothing (SE l.1633–1635). The consuming path is built anyway, as a test case.
- **Nourish:** ×1.2 on the taken side if the target has the caster's own Rejuvenation, Regrowth, Lifebloom or Wild Growth
  (U l.9512–9529); its glyph adds +6 % per HoT effect of the caster's (D l.2048–2060).
- **Wild Growth:**
  - targets the raid, not the group: the 5 lowest-health-percent members within 15 yd of the target, 6 with the glyph
    (D l.1209–1220);
  - ticks start at +6 % and fall by 2 % each (D l.2092–2098).
- **Tranquility** heals the caster's group only (48447, effect 35).
- **Tree of Life:**
  - its aura 34123 is raid-wide, +6 % healing taken (SAE l.1381);
  - 5420 lowers the cost by 20 % for Rejuvenation, Regrowth, Lifebloom and Wild Growth only;
  - the armour (+200 %) and the spell power from 15 % of Spirit come from Improved Tree of Life (48537);
  - Master Shapeshifter casts 48422 (SAE l.1602–1607);
  - which spells the form allows: CheckShapeshift (SpellInfo.cpp l.1468–1520), with Stances, StancesNot and ATTR2 0x80000.
- **Gift of the Earthmother:** 10 % spell haste and Lifebloom's GCD −150 ms (51183). It does not touch the bloom.
- **Healing:** one heal event with crit, overheal and the healing-taken modifiers. It extends S2's heal path; Vampiric Blood and
  the Tree aura act on it.
- **Healing threat:**
  - 0.5 × the effective healing (S l.2861–2865, SAE l.6701–6705), split over the enemies that threaten the healed target,
    leaving out controlled ones (ThreatManager.cpp l.772–797);
  - plus the spell's SpellLevel as flat threat, divided by the target count (S l.5803–5832);
  - Subtlety −30 % through SPELLMOD_THREAT (17120). Tree of Life has no threat modifier.
- **Mana:**
  - costs, including a share of base mana;
  - regeneration `sqrt(Int) × Spirit × ratio` (StatSystem.cpp l.948–970);
  - the five-second rule, 5000 ms (U l.13330), ticking every 2 s (Player.cpp l.1920–1928);
  - Intensity 50 % in combat (aura 134); Living Spirit +15 % Spirit;
  - Innervate: 225 % of the caster's base mana over 10 ticks (D l.618–633).
- **Procs** (spell_proc.sql; later updates in the reference database to be checked):
  - Omen of Clarity: 3.5 PPM, only from casts of at least 1.5 s, also in Tree form, never from Revitalize (D l.243–275,
    SA l.2406–2420);
  - Living Seed: crits of Healing Touch, Regrowth, Nourish and Swiftmend, 30 % (l.123, D l.722–733);
  - Revitalize: ticks of Rejuvenation and Wild Growth, 15 %, on the target's own resource (l.120, D l.1578–1603);
  - Nature's Grace: heal crits too (l.204).
- **Casting at raid members:** range and line of sight as for any other target; friendly targeting in canCast.

**Prepared in S3a for S3b:** the reference setup needs a hurt raid member and an enemy threatening it on the server.

## S3b: parity with the reference server

As in S1b2 and S2b: Khaonan on the AzerothCore reference server, his packets captured.
- **Setup:** his gear and premade, with the sheet re-checked (stats, spell power, mana). He heals raid members hurt with
  `.damage` (a controlled curve): several of them in two groups, so that Wild Growth's raid-wide choice and Tranquility's
  group limit both show. Two enemies from `.npc add temp` threaten the healed member, so that healing threat's split shows
  [Fable].
- **Exact comparisons:**
  - every direct heal and HoT tick, with crits and overheal;
  - Lifebloom's bloom at 1–3 stacks; Swiftmend; Nourish with and without HoTs; Tranquility's ticks, on its own group only;
  - Wild Growth's decay and its target choice;
  - the Tree aura on healing taken;
  - mana costs, refunds, and regeneration in and out of combat, with the five-second rule; Innervate;
  - healing threat on the enemy.
- **Coarse statistics only** (as the owner decided for S2): crit rate, Omen of Clarity, Living Seed, Revitalize.
- **Deliberate engine errors must fail the tests:** for example a wrong bloom factor, haste on HoTs, or threat on the healer
  instead of the target's enemies.

## S3c1: the bot and the fights

**Whom to heal [Owner: "C"; Fable's review, 25 Nov 2026].** mod-playerbots' choice (PB = .pb-build/modules/mod-playerbots/src):
- PartyMemberToHeal.cpp l.77–136: in a raid every living member counts (l.85). A member's value is its health percent plus
  distance / 10, or health percent + 30 beyond 38.5 yd (l.87–95, HealDistance, conf l.422). The member must not be charmed,
  must be within 77 yd and in line of sight (l.144–145); pets and charms count (l.108–134). The lowest value wins.
- There is no tank priority, and HoTs already on the target do not change the choice. A HoT matters only in the action:
  CastAuraSpellAction::isUseful (GenericSpellActions.cpp l.276–283) makes that action not useful, so PB takes its next action
  on the same target. The rotation's own-HoT condition does exactly that.
- PB's chooser checks line of sight (l.144–145). The engine's runner checks none for any target (casters.ts); the chooser
  follows the runner, a declared gap.
- The health tiers (conf l.445–448: critical 25 %, low 45 %, medium 65 %, almost full 85 %) are nested: every party trigger
  has minValue 0 (HealthTriggers.h l.87–127).

**The pool.** A playbook field on a healer slot, `healPool`, names a set of members: `mainTank`, `tanks`, `raid`, or a group written
`group:N` (N = 1–5).
It mirrors PB's "focus heal targets" (l.48–75), which is a set, not a ranking. Inside the pool PB's value picks the target.
An absent field means `["raid"]` with PB's chooser, a declared change from the model's chooser (the lowest health percent
within 40 yd, no line of sight, ties by id: bots.ts l.465–467). The model healers (Stalorent) keep their own chooser. The
tactics editor edits the field, labelled in enGB and deDE.

**What to cast, and at whom.** The rotation format gains a target per entry: `heal` (PB's chooser inside the pool),
`mainTank`, or `self`. It also gains a condition "own HoT X on the target". The guide decides the entries and their order,
for example Lifebloom on the main tank or Rejuvenation on the heal target; PB's chooser only fills `heal`. This follows PB
too, which picks the target per action: Lifebloom on the main tank (RestoDruidStrategy.cpp l.45–46, GenericSpellActions.cpp
l.675). casters.ts decideFor and rotation.ts (one target per decision today, l.200) change accordingly. The threat hold
(threatHold.ts) does not apply to a heal on a friend.

**The rotation:** `server/rotations/resto-druid.json` follows Wowhead's WotLK Classic Restoration Druid healing guide, read in
the Browser pane with the author, the update date and the reading date recorded. Icy Veins' page is the second source,
consulted only where Wowhead is silent. Each of our own choices is marked as ours, as in blood-dk.json. Mana use (Innervate)
follows the guide; PB's ConserveManaStrategy is not used.

**Mana [Owner: "A"].** With Khaonan on the runner in the sims (Marrowgar, Deathwhisper and Saurfang 10N; seeds 1, 7 and 42),
the test is: can he still cast his cheapest heal until the boss dies? If not, the mana buffs (Replenishment, Blessing of
Wisdom, Mana Spring) come forward as the first part of the raid-buff stage, and golden is not written until then.

**Khaonan on, a declared golden step,** as S2c1's Valdris:
- every changed run's first difference is an event of Khaonan's, or follows from his healing (the S1c rule, tools/golden.ts
  l.49);
- every boss that died before still dies in the sims;
- no constant is retuned.

## S3c2: the human's druid

- **Targeting [Owner: "A"]:** a click on a raid frame targets that member, and the key casts. A heal at an enemy or with no
  target follows the client: autoSelfCast and its friendly-target rules, reverse-engineered from Wow.exe with the addresses
  cited (AGENTS.md).
- **The bar:** the client gives the keys (defaultbindings.wtf, as S2c2), not a layout for a level-80 premade. We set the layout
  ourselves, after the rotation's priority, and record it.
- **The frames** show the druid's own HoTs on each member, with their time left, and his mana.
- **Error texts** come from GlobalStrings. Presses go through clientInput.ts's gate and the server queue, as for the DK.
- **Browser checks:** the lab, and the training page as the healer, in deDE and enGB.

## Build order

1. **S3a:**
   - the heal event, HoTs, mana and healing threat;
   - the kit, Tree of Life and the form rules;
   - talents, glyphs and procs;
   - Remove Curse.
2. **S3b:** the decoders for heals and mana, the captures, the exact and coarse comparisons, and the deliberate errors.
3. **S3c1:**
   - the pool field and its editor;
   - the per-entry target and the HoT condition in the rotation format;
   - PB's chooser;
   - the guide's rotation;
   - Khaonan on the runner in the sims;
   - the mana test, which may stop here for the mana buffs;
   - the golden step.
4. **S3c2:**
   - the Wow.exe work on self-cast;
   - the human's druid in the HUD;
   - the browser.

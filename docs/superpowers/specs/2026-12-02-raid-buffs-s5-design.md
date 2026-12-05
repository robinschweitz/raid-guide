# Raid buffs and boss debuffs, stage S5 (design)

Owner, 2 Dec 2026: the raid-buff stage comes after the Restoration Druid. The owner's decisions are marked [Owner]; design
and technical questions are settled with Fable ([Fable]), as the owner asked.

## Why

The runner characters (Fire Mage, Blood DK, Restoration Druid) fight without most of a raid's buffs and without the boss
debuffs. Their damage, threat and healing are therefore below a real ICC raid's. Valdris's threat lead, the kill times and
the 25H wipes all show it.

Today every player sheet holds a fixed S0 set, `RAID_BUFFS` in specs.ts: Kings, Might, Wisdom, Gift of the Wild,
Fortitude, Arcane Brilliance, Spirit, Devotion Aura and Horn of Winter. That set ignores who is in the raid. It is marked
[I], a model.

## What S5 delivers

- **Buffs and debuffs come from the raid's composition [Owner: A].** Each member brings what its class, spec and premade
  give, read from the data: its spells, its talents and its forms in Spell.dbc. Nothing else is added.
  - A member without a provider's class means the raid lacks that buff or debuff. For example, there is no
    Bloodlust/Heroism without a shaman. The default raid has none; that is the owner's raid setup.
  - Changing the raid in the editor changes the buffs.
- **They are up from the pull [Owner: C, first part]:**
  - a buff or debuff lies from the pull on, for as long as its provider lives and holds its range, as auras and totems do in
    the game;
  - a dead provider's buffs and debuffs go, a debuff by its own duration;
  - Replenishment is up for as long as its provider lives;
  - the build-up at the pull, such as Sunder Armor's five stacks, is not modelled; that is part of the model, marked [I].
- **Later classes take theirs over [Owner: C, second part].** A class on the spell runner gives its buffs and debuffs through
  its real spells, and the fixed share for it goes away.
  - This applies at once to the three runner characters. Valdris's Abomination's Might 53138 becomes a real owned raid aura;
    this closes S3a's open point. His Frost Fever slow and Icy Touch's improvements work through his kit. Khaonan's Mark of
    the Wild and Tree of Life aura do too.
  - Whatever their kit does not cast yet, such as a buff applied before the pull, stays in the fixed share, named per spell.
- **Blessings are set in the tactics editor [Owner: B]:**
  - a paladin gives each member one Greater Blessing, and the playbook records which, per member or per role;
  - an absent field means the guides' default per role, with the source recorded;
  - with no paladin in the raid there are no blessings.
- **Bloodlust/Heroism is a playbook rule,** with its timing set by the owner. It is only possible with a shaman in the raid.
  The rule's shape follows the existing mechanic rules.

## What the default raid has [Fable, from the premades in characters.json, 2 Dec 2026]

- **Buffs:**
  - Gift of the Wild, Fortitude, Spirit, Arcane Brilliance, Horn of Winter;
  - Devotion Aura with its improvement (+6 % healing);
  - Abomination's Might and Trueshot Aura;
  - Improved Icy Talons;
  - Moonkin Aura with Improved Moonkin Form;
  - Tree of Life;
  - Renewed Hope, Inspiration, Focus Magic, Fel Intelligence.
- **Boss debuffs:**
  - Faerie Fire (improved), Earth and Moon, Improved Scorch and Improved Shadow Bolt;
  - Heart of the Crusader, Savage Combat;
  - Frost Fever with Improved Icy Touch;
  - Judgements of the Just, Vindication;
  - Expose Armor as the one large armour reduction.
- **Missing:**
  - Bloodlust/Heroism and all totems (5 % spell haste, spell power);
  - Replenishment (no provider);
  - 3 % damage, 5 % melee crit, the bleed debuff, the shouts.
- **Blessings:** one paladin means one blessing per member; Kings, Might, Wisdom and Sanctuary exclude each other.

So the raid will be stronger in some ways and weaker in others than with today's fixed set. Some kills may get slower, and a
boss may stop dying; every such change is explained in the golden step.

## How

- **The provider table is derived from the data,** not written by hand. For each class:role premade (mod-playerbots' talent
  link and glyphs), tools/character-data.ts finds the spells, talents and forms whose effects are raid buffs or boss
  debuffs: area auras, and auras cast on raid members or on enemies. Only proc providers, which no effect shows, are named by
  hand, with their AzerothCore script. The talent list above is the expected result, not the input.
- **Stack rules come from two sources:**
  - AzerothCore's spell groups: `spell_group` and `spell_group_stack_rules` in data/sql/base/db_world, plus the updates
    2026_02_25_14 and 2026_10_26_00, and SpellMgr (SpellMgr.cpp l.823–868).
    - Rule 1 (for example group 1029, the attack-power percent buffs): the aura already there blocks the new one
      (SpellAuras.cpp l.689, l.715).
    - Rule 3 removes nothing. Both auras stay, and only the highest amount counts (Unit::GetTotalAuraModifier,
      Unit.cpp l.5998–6050). This belongs in sheet.ts's sums and products. It affects 1101 (Curse of the Elements and Earth
      and Moon), 1037, and 1094 (Tree of Life against Improved Devotion Aura, both in the default raid).
  - SpellSpecific per caster (SpellInfo.cpp l.1454–1461): one curse per warlock, one judgement and one aura per paladin.
- **Lifetimes:**
  - area auras (Devotion, Trueshot, Moonkin, Tree, Abomination's Might) end with their provider's death or range;
  - cast buffs (blessings, Fortitude, Gift of the Wild, Brilliance, Horn of Winter) stay when the provider dies and end with
    the receiver's death;
  - debuffs on the boss and its adds end by their own duration.
- **One sheet path for everyone:** the set of received buffs stays an input of `sheetOf`. When it changes mid-fight, the
  sheet is made again (memoised, as avoidance.ts `sheetWith` does), and health is capped as SetMaxHealth does. The same path
  serves runner and model units; there are no handlers per aura type.
- **Ownership:** areaAura.ts today knows only runner owners. Model providers (Durgur, Ocnan, Yegos) need ownership without a
  casterState. Its RECEIVED and SELF_ONLY_OWN lists give way to the provider table.
- **Model bots keep their output models;** the buffs reach them through the sheet, so their numbers move only where a model
  reads a stat.

## S5b: the playbook's choices

- **Blessings [Owner: B]:** the tactics editor sets which Greater Blessing each member or role gets. An absent field means
  the guides' default per role, with the source recorded.
- **Judgements [Fable]:** the playbook's choice sits beside the blessings; the default is Wisdom, because the default raid
  has no Replenishment. Runner units get the real proc; model units get a rate, marked [I].
- **Heroism/Bloodlust:** a rule shaped like a mechanic rule. Heroism 32182 with Exhaustion 57723 (spell_shaman.cpp
  l.888–900) for the Alliance:
  - once per attempt, cast by a living shaman;
  - its targets are those without Exhaustion;
  - spell group 1122 with Power Infusion.

  Whether Exhaustion survives death is to be checked. The default raid has no shaman, so the tests use a test raid with
  one.
- **Focus Magic, Fel Intelligence and Hunter's Mark** belong here: Focus Magic's target is set in the playbook.
- **Not in S5 (later, as playbook steps):** Hysteria, Power Infusion, Pain Suppression, Divine Sacrifice/Guardian, Tricks
  of the Trade, Mana Tide and Hymn of Hope. Spell groups 1107 and 1123 are ready for them.

## Checks

- Each provider entry is tested against the data, and each stack rule against AzerothCore.
- **A reference capture of a fully buffed sheet (Valdris) [Fable]** checks rules 3 and 4 against the server.
- **The golden steps:** every first difference is explained by the new set. "No boss stops dying" does not hold as a gate,
  because Might and Wisdom no longer reach everyone. Every boss that stops dying, every new wipe and every slower kill is
  explained and reported, and nothing is tuned.
- **Follow-ups this stage unlocks,** each its own decision:
  - Khaonan's Rejuvenation blanket after the guide;
  - the models' threat hold presets.

## Build order

1. **S5a1:** data only: the providers, the spell groups, and the tests. Golden unchanged.
2. **S5a2:** the new sheet path, fed with the old RAID_BUFFS content; golden identical, which proves the path.
3. **S5a3:** buffs from the composition, with Abomination's Might as an owned aura. The first declared golden step.
4. **S5a4:** boss debuffs. The second declared golden step.
5. **S5b:** blessings and judgements in the playbook and the editor; Heroism; Focus Magic and Fel Intelligence; the
   reference capture; the night report.

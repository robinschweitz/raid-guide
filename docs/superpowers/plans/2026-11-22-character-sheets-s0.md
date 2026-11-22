# Real characters S0: character sheets, plan

Spec: `docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md`. Steps in order; each ends
with its tests and, where it changes a run, the golden check.

1. **Data tool** `tools/character-data.ts` → `src/generated/characters.json` (git-ignored, made like
   the other generated files; the engine imports it):
   - `player_class_stats` level 80 and `player_race_stats` (acore_world);
   - every Gear.ts item: armour, stats, block, item set, equip spells (item_template);
   - item sets: items and bonus spells with thresholds (ItemSet.dbc);
   - the GT tables' level-80 values: gtCombatRatings, gtChanceToMeleeCrit(Base),
     gtChanceToSpellCrit(Base), gtOCTClassCombatRatingScalar, gtRegenMPPerSpt;
   - the effects of every passive spell the sheets use (talents, glyphs, buffs, set bonuses, equip
     spells, racial and class passives): effect, aura, base points, misc value (Spell.dbc through
     SpellRecords).
   Test: the file's figures for one class, one race, one item and one GT value against the sources.
2. **Talents**: the premade builds (playerbots.conf.dist) per class and role, resolved through
   TalentTab.dbc and Talent.dbc to their rank spells; glyph ids to their spells (GlyphProperties.dbc).
3. **Sheet** `src/engine/sheet.ts`: `sheetOf(member)` from base stats, race, items, set bonuses and
   the auras' effects through one table by aura type; derived values after StatSystem.cpp; formula
   tests with hand-worked cases.
4. **Combat**: health and mana from the sheet; bosses' and adds' swings roll the attack table against
   the player (miss, dodge, parry, block, crit, crushing; Chill of the Throne −20 % dodge), then
   armour and block value. `physicalTaken`, `armourFactor`, `avoidChance` and `ROLE_HEALTH` go.
   Golden renewed (declared).
5. **Spec and random streams**: `RaidMember.spec`; one random stream per player unit for its rolls.
6. **Editor**: a raid member's sheet in the inspector; labels in both locales.
7. **Parity**: the same characters on the AzerothCore reference server through the reference client
   (`tools/agent.ts`), their stats read and stored as fixtures; a test against our sheets.
8. **Checks**: tests, typecheck, golden, Saurfang measured again, the editor in the browser, the
   night report.

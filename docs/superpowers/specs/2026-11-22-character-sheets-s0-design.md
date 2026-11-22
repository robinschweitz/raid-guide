# Real characters, stage S0: character sheets (design)

Owner, 22 Nov 2026: "eigentlich will ich direkt die echten Fähigkeiten" (no combat logs at hand);
discussed with Fable; plan S0–S4 approved ("klingt gut"). Later goal, to keep the engine ready for:
helping people learn their rotations, with rotations as testable as tactics are today.

The whole plan: S0 character sheets; S1 a spell runner and the Fire Mage; S2 the Blood Death Knight
(the human's kit and the bot's become one); S3 the Restoration Druid and the healer AI; S4 the other
specs, one at a time. Until a spec has its kit, its bots keep the [I] output model (`MODELS`), shown
as such.

## What S0 delivers

Every player of the raid gets a real character sheet, and the fight uses it: real health, mana and
armour instead of the [I] figures (`ROLE_HEALTH` 60k/30k, `armourFactor`, `avoidChance`), and the
bosses' swings roll the real attack table against the player's miss, dodge, parry and block.

## The character

A member of the raid (raid.ts) is a name, class and role. S0 adds what the sheet needs, as data per
class and role (one spec each, e.g. paladin:tank = Protection):

- **Race:** from its look (Looks.ts `lookFor`), so look and stats agree.
- **Talents and glyphs:** mod-playerbots' level-80 premade builds
  (`modules/mod-playerbots/conf/playerbots.conf.dist`, e.g. "blood pve" l.2029–2032), checked
  against a raid guide per spec; resolved through Talent.dbc to their spells.
- **Gear:** Gear.ts's items (T10, item level 251); no gems and no enchants in S0 (marked in the
  editor as missing, about 8–12 % of the stats).
- **Raid buffs:** a fixed 10-player set as their spells (Gift of the Wild, Prayer of Fortitude,
  Arcane Brilliance, Greater Blessing of Kings, Might, Wisdom; the exact ranks from Spell.dbc), and
  Chill of the Throne (69127: `spell_area`, area 4812, autocast) in ICC.

## The sheet

`sheetOf(character)` is pure and computed at the run's start (again when an aura that changes it
comes or goes). Its rules follow AzerothCore, each cited by file and line:

- base stats: `player_class_stats` level 80 + `player_race_stats` (ObjectMgr.cpp l.4765, l.4791);
- items: stats, armour and set bonuses (Player::_ApplyItemBonuses, Player.cpp l.6804; Item.cpp l.33);
- auras of talents, glyphs, buffs and set bonuses through one generic path by aura type (stat,
  stat percentage, armour percentage, health percentage, rating, attack power, spell power of a
  stat …), never per-talent numbers;
- derived values (StatSystem.cpp): health and mana l.293–326, armour l.269, attack power l.347,
  spell power l.194, crit l.698 (Player::GetMeleeCritFromAgility l.5284,
  GetSpellCritFromIntellect l.5354), miss l.726, parry l.753, dodge l.799 with diminishing returns
  (l.711), hit l.871/883, expertise l.895, mana regeneration l.939; ratings through
  gtCombatRatings.dbc (Player::GetRatingMultiplier l.5371).

The data comes from tools: `tools/character-data.ts` writes `src/generated/characters.json` (class
and race stats, the items' records, item sets, the GT tables' level-80 rows, the talents' spells), as
the other generated files are made.

## In the fight

- A player's maximum health and mana are the sheet's.
- A boss's or add's swing rolls the attack table against the player (Unit::RollMeleeOutcomeAgainst,
  Unit.cpp l.2990–3146: miss, dodge, parry, glancing does not apply to creatures, block, crit,
  crushing), then armour (Unit::CalcArmorReducedDamage l.2233) and block value. This replaces
  `avoidChance` and `armourFactor` for every boss; `physicalTaken`'s lump goes.
- The bots' output (`MODELS`) stays as it is until S1–S4.
- Declared change: Marrowgar's reference runs change once (new health and armour); renewed with
  `node tools/golden.ts --write` after checking the change is only that.

## In the editor

A raid member in the inspector shows its sheet: race, talents (as a link to the build), health,
mana, armour, the primary stats, attack and spell power, crit, hit, haste, expertise, dodge, parry,
block, and its avoidance against a level-83 boss. Stat names from GlobalStrings where the game has
them; our own labels otherwise, in enGB and deDE (docs/BROWSER-TEXT.md).

## Checking it

1. **Parity with the reference server (exact):** the same characters (race, class, level 80,
   talents, the same items) made on the AzerothCore reference server through the reference client
   (`tools/agent.ts`: GM commands, then `lua` reads of the character's stats, e.g. `UnitStat`,
   `UnitArmor`, `GetCritChance`, `GetDodgeChance`); the read values stored once as fixtures
   (`tests/fixtures/sheets/<class>-<role>.json`), and a test that our sheets equal them.
2. Formula tests with hand-worked cases citing the lines above.
3. The fights: health and avoidance in the meter and the raid frames; Saurfang's runs measured
   again.

## Ready for the rotation trainer (owner's later goal; Fable's second opinion, 22 Nov 2026)

Rotations will be data (a priority list per spec, a closed condition vocabulary like
src/engine/conditions.ts) that one pure function evaluates for the bot, the lab, the human's hint
and the scoring; the list format, the decision trace, a target-dummy boss and per-spell meter rows
come with S1. S0 prepares two things:

- **A spec on every raid member** (`RaidMember.spec`, one per class and role for now), which the
  sheet, the gear and later the rotation read.
- **One random stream per unit** (from the run's seed and the unit's id) for the players' combat
  rolls, so a change to one player's rotation or sheet does not reshuffle the others' rolls or the
  boss's; comparisons of two rotations then need fewer seeds.

## Not in S0

Gems, enchants, consumables, partial resists, pets; the spell runner and the kits (S1–S4).

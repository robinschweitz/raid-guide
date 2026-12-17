# Shadow Priest b (the Shadow Priest against the AzerothCore reference server) Plan

**Goal:** the Shadow Priest's kit (specs.ts SPECS `priest:ranged`: mod-playerbots' premade 2 "shadow pve", Shadowform, Inner Fire held)
checked against the AzerothCore reference server, as the Fire Mage (S1b2), Blood DK (S2b), Resto Druid (S3b), Prot Paladin (S6b), Disc
Priest (S7b) and Frost DK (S12b) were. One reference character, one capture session at Heroic Training Dummies, one fixture; exact
comparisons for what is deterministic, coarse bands for rates.

**The shortcut rule** (owner, 6 Dec 2026): only what no earlier stage checked is captured. Left out, with the stage that covers it:

| Mechanic | Covered by |
| --- | --- |
| Spell hit and crit rolls, the crit bonus of a caster, partial resists of a level 83 dummy | S1b2 `tests/engine-spell-parity.test.ts` |
| Mana cost at full mana (`powerCostOf`), cast times, the GCD | S1b2 (same file), S7b |
| The proc engine (chance, cooldown, charges), the trinkets' procs (Phylactery 71605, Dislodged Foreign Object 71600/71601) | S1b2 replay, S3b, S6b, S7b |
| Inner Fire's charges, Power Word: Shield, Fade's threat | S7b `tests/engine-pri-parity.test.ts` |
| Threat | S6b, S3b, S7b |
| Replenishment's ticks (57669, the raid buff's) | S5b `tests/engine-raid-buffs-parity.test.ts` |
| The sheet of a Human Priest with the Discipline premade | S7a1 `tests/engine-sheet-parity.test.ts` (priest:healer) |

**What is new and captured:**
- the Shadow sheet (premade 2's talents and glyphs, the `priest:ranged` gear): `tests/fixtures/sheets/priest-ranged.json`, read by
  `tools/parity-character.ts read priest:ranged`, compared by `tests/engine-sheet-parity.test.ts`;
- Mind Blast 48127, Shadow Word: Death 48158 (and its backlash 32409 on the priest), Mind Flay 48156's ticks 58381 (PERIODIC_TRIGGER_SPELL_WITH_VALUE
  227), Mind Sear 53023's ticks 49821 on the second dummy (the channel target left out, spell_pri_mind_sear), each hit a roll of the engine's
  range at its launch, a crit its crit bonus (Shadow Power);
- Shadow Word: Pain 48125, Vampiric Touch 48160 ticks exact at their apply (Shadowform's periodic crit), Devouring Plague 48300's leech
  ticks (logged as SMSG_SPELLNONMELEEDAMAGELOG, SAE l.6459–6569) and its heal on the priest, Improved Devouring Plague's 63675 and its heal;
- the spell mods of the talents that no earlier premade had: Darkness, Shadow Focus, Focused Mind, Twisted Faith (spirit to spell power,
  +2 % Mind Flay and Mind Blast with SW:P up), Misery 33198 on the dummy, Shadow Weaving 15258 on the priest (its stacks read from the log;
  the stacking itself waits for SPELL_AURA_ADD_TARGET_TRIGGER 109, built on another branch), Glyph of Mind Flay, Glyph of Shadow's Shadowy
  Insight 61792;
- Vampiric Embrace's heal 15290 on the priest from her shadow damage;
- Pain and Suffering's refresh of SW:P by Mind Flay;
- Improved Spirit Tap 59000;
- Dispersion 47585's mana (6 % of the maximum a second);
- the costs of the kit at full mana (Focused Mind, Shadow Focus, Mental Agility on instants).

Not in the capture (to docs/GAPS.md): the Shadowfiend's swings and its mana return 34650 (a guardian's sheet, built 17 Dec 2026, has its own
parity), Psychic Scream, Dispel Magic, Abolish Disease, Fear Ward (no new number), the party part of Vampiric Embrace (no party at the dummy).

**The character:** Paritysha, a Human Priest (Stalorent's race; the Shadow Priest has no named raid member), level 80, made by
`tools/parity-create.sh` and set up by `tools/parity-character.ts setup priest:ranged`. Gems and enchants stay off (`enhancements: false`).

**The units:** two Heroic Training Dummies 31146 (level 83): A, 20 yd in front, the target; B, 3 yd beside A (inside Mind Sear's 10 yd).

**The program** (`nextShadow`, pure): Vampiric Embrace if not up; Vampiric Touch if A lacks the priest's VT; Shadow Word: Pain if missing;
Devouring Plague if missing; Mind Blast when ready; Shadow Word: Death when ready (every second chance, so Mind Flay keeps its share);
Mind Sear every 8th step; Dispersion below 25 % mana when ready; else Mind Flay. A `costs` segment first: each kit spell once at full mana.

**The tool:** `tools/parity-shadow.ts` (setup, units, capture costs|rotation, restore), on the shared drive, the lock, S7b's snapshot and
undo list. The fixture `tests/fixtures/spells/paritysha.json` holds the collector's combat log rows (S1b2's), the player's SMSG_SPELL_GO
misses merged (GoMerger), the casts of the costs segment.

**The tests:** `tests/parity-shadow-view.ts` (S1b2's View for the priest: her sheet, the dummy, the auras of each moment from the log),
`tests/engine-sha-parity.test.ts` (exact), `tests/engine-sha-parity-stats.test.ts` (bands).

**Rules:** as S7b's and S12b's: AzerothCore's code wins (file and line), the reference server shared (lock, snapshot, restore), no god mode,
no `.cheat power`, no engine change before the capture; each mismatch fixed at its source or recorded in docs/GAPS.md.

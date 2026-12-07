# Gap ledger: what the training product still lacks

This file lists everything still missing in the training product's classes and shared systems, so the owner can add it
later. It is collected from the night reports, the specs and plans in docs/superpowers/, and the open-points header of
src/engine/spells/runner.ts (state of 6 Dec 2026, branch training-engine, plus branch frost-dk).

**The rule.** Each entry is one bullet: **what is missing** — kind — where it would be added — source. The kinds are
*not modelled*, *simplified*, *not checked*, *known wrong* and *owner decision pending*; [I] marks a model or a guess.
Only gaps with evidence in a source are listed. **A closed gap is deleted with the commit that closes it.**

**Abbreviations.**
- NR = docs/NIGHT-REPORT.md, by section; FNR = docs/night-report-frost-dk.md, HNR = docs/night-report-hunter.md (both merged
  into training-engine; the branches frost-dk and hunter carry the newer stages).
- RT = the open-points header above `checkKit` in src/engine/spells/runner.ts, by block ("RT S2a1" = "Open points S2a1
  adds"; "RT not-in-S2" = "Not in S2").
- Spec Sn = docs/superpowers/specs/<date>-<name>-sn-design.md; plan Sn = docs/superpowers/plans/<date>-<name>-sn.md.
- AzerothCore files as in the specs: S = Spell.cpp, SE = SpellEffects.cpp, SA / SAE = SpellAuras / SpellAuraEffects.cpp,
  SI = SpellInfo.cpp, U = Unit.cpp, P = Player.cpp, PU = PlayerUpdates.cpp, PB = mod-playerbots' src.

## Status per class and spec

| Class / spec (unit) | Engine kit | Parity on the reference server | Bot on the runner | Human in the HUD |
| --- | --- | --- | --- | --- |
| Blood DK (Valdris) | done (S2a1–S2a3) | done (S2b) | done (S2c1) | done (S2c2) |
| Fire Mage (Almaamanar) | done (S1a, S1b) | done (S1b2) | done (S1c) | missing (no bar; start page "soon") |
| Resto Druid (Khaonan) | done (S3a1, S3a2) | done (S3b) | done (S3c1) | done (S3c2) |
| Prot Paladin (Durgur) | done (S6a) | done (S6b) | done (S6c1) | done (S6c2) |
| Disc Priest (Stalorent) | done (S7a1, S7a2) | done (S7b) | done (S7c1, S7c1b) | done (S7c2) |
| MM Hunter (Ocnan) | done (S8a1, S8a2; traps out) | missing (S8b) | missing (S8c1); model | missing (S8c2) |
| Rogue (Teresa) | missing (no stage) | missing | missing; model | missing |
| Warlock (Stellena) | missing (no stage) | missing | missing; model | missing |
| Frost DK (Kalexand) | done (S12a1, S12a2) | done (S12b) | missing (S12c1); model | missing (S12c2) |
| Balance Druid (Yegos) | missing (no stage) | missing | missing; model | missing |
| Warrior (not in the raid) | missing (premades only) | missing | missing | missing |
| Shaman (not in the raid) | missing (premades only) | missing | missing | missing |

"Model" means the unit plays as models.ts MODELS (a damage or healing figure per second, no spells). The sheet itself is
captured for deathknight-tank, druid-healer, mage-ranged, paladin-tank, priest-healer (tests/fixtures/sheets/) and
deathknight-melee. Shared stages built: the pet unit (S8a2, the hunter's wolf), the channel guard. Not yet built: charmed
runners (spec and plan approved; next on main), the combo trainer (spec approved), "before the pull" (named in spec S7), multiplayer.

## Blood Death Knight (Valdris)

- **Dancing Rune Weapon, Army of the Dead** — not modelled — the pet unit (S8a2), then KITS `deathknight:tank` — spec S2
  "Not in S2" (owner: pets later); RT not-in-S2.
- **Horn of Winter 57623 as a cast** — simplified (FIXED_SHARE on Valdris) — providers.ts FIXED_SHARE; moves in S12c1 with
  the one-source test — RT not-in-S2; spec S12 §S12c1; FNR "Fable's decision on Task 10".
- **Death Grip 49576** — not modelled — kit and an add-pickup rule — RT not-in-S2 [Fable, 24 Nov 2026]; NR "S2c2 end".
- **Presence switches; Frost Presence 48263 cast in the fight (its 61261, aura 137 of stamina)** — not modelled — scripts/
  deathknight.ts spell_dk_presence, cast.ts checkEffects — RT not-in-S2; FNR S12a2 "Gaps" (137 of stamina refused).
- **Mark of Blood 49005, Hysteria 49016, Lichborne 49039** — not modelled — kit; Hysteria as a playbook step — RT
  not-in-S2; spec S5 §S5b ("later, as playbook steps").
- **Death Coil's heal at a friendly undead; Sigil of the Vengeful Heart** — not modelled — scripts/deathknight.ts — NR S2c1
  "Open points".
- **Talents and glyphs outside the premade** (Butchery, Scent of Blood, Bloody Vengeance, Reaping, Glyphs of Icebound
  Fortitude and Blood Tap; Pestilence's Ebon Plague / Crypt Fever refresh) — not modelled (their scripts throw) —
  scripts/deathknight.ts — RT not-in-S2 (Blood-Caked Blade and Improved Blood Presence come with S12a2).
- **Rune Strike passed over while queued** — simplified (mod-playerbots' rule, not AzerothCore's) — rotation decider — RT
  S2c1 (PB SpellCastUsefulValue.cpp l.21–28).
- **Heart Strike as the blood-rune spender, not the guides' Blood Strike** — owner decision pending (recommended: keep) —
  server/rotations/blood-dk.json — NR "S2c2 end", "For the owner to decide" 1.
- **Death Rune Mastery's 30 s timer starts at enableCaster** — simplified (our phase) — runner passive ticks — RT S2a2.
- **Spell Deflection and Will of the Necropolis absorb in the sheet's order** — simplified (AbsorbAuraOrderPred leaves them
  equal, std::sort is not stable) — spells/absorb.ts — RT S2a2.
- **Icebound Fortitude's stun immunity** — not modelled for the modules' stuns (held, read by nobody) — boss modules — RT
  S2a2.
- **Blood Tap's health cost logs nothing; rune activation at the exact ms** — simplified — runes.ts — RT S2a3.
- **Valdris against a live mod-playerbots Blood DK on the reference server** — not checked — S2c1 — NR S2c1, "S2c2 end".
- **The human DK by hand: the "-" key on a real keyboard, "Not enough runes", Icebound Fortitude, Death and Decay** — not
  checked — browser — NR "S2c2 end", "Not verified in the browser".
- **Trainer hints for tank defensives and taunt timing** — not modelled — training HUD — spec S2 "Not in S2"; NR "S2c2 end".
- **The server's own GCD for the DK** — not checked (only the client's was captured) — parity-dk — NR S2b "Not verified".
- **Two late swings after Rune Strike (66 ms, 2389 ms)** — not checked (probably the range and facing retry, PU
  l.175–195, unproven) — parity-dk — NR S2b "Open for S2c".

## Fire Mage (Almaamanar)

- **The human mage** — not modelled — actionBar.ts ACTION_BARS (barOf throws), training start page ("soon") — RT S3c2;
  plan S3c2 and S6c2 "What stays open".
- **Combustion 11129, Mirror Image, the mana gem** — not modelled — KITS `mage:ranged`, fire-mage.json — spec S1 "Not in
  S1"; RT not-in-S1b.
- **The T10 4P 70748 (Mirror Image's family mask)** — not checked (never procs without Mirror Image) — procs.ts — RT head.
- **Torment the Weak 55340** — not modelled (nothing in the kit or the fights snares) — damage.ts — RT not-in-S1b
  (U l.8424–8428).
- **Molten Armor's damage proc 43044 (taken melee and spell hits)** — not checked — procs.ts — RT not-in-S1b.
- **Damage 3,000–4,500 per second against the plan's 5,500–7,500** — not checked against Rising Gods; Replenishment, the
  mana gem and Bloodlust are still missing — NR S1c "The mage's DPS".
- **The interrupt's and the crowd control's cancel of his cast** — not checked (no test of their own) — tests — NR S1c.
- **His cast bar on the training page** — not checked (not clearly seen) — browser — NR S1c "Not verified".
- **The −2.1 crit penalty against level 83** — not checked (n = 1000 cannot see 2 points; about 14k hits needed) —
  parity-spells — NR S1b2 "Known limits" (U l.9109–9116).
- **Ignite's 400 ms slots on the event clock** — simplified (phase 0; measured for one login only) — CasterState.eventOffset
  — RT S1b reviews; NR S1b2.
- **One Surging Power removal 0.67 s early** — not checked (unexplained, after `.aura` re-buffs) — NR S1b2 "Known limits".
- **Cast time by buff order** — simplified (the server's cast-speed field depends on apply/remove order; up to 1 ms) —
  damage.ts — NR S1a.

## Restoration Druid (Khaonan)

- **Rebirth 48477, Abolish Poison 2893** — not modelled (a battle res needs its own playbook rule) — KITS `druid:healer`,
  a playbook rule — spec S3 "Not in S3"; RT not-in-S3.
- **The guide's blanket of Rejuvenation (raid rule 1)** — simplified (`rejuvenation-hurt`, PB l.73–79), to follow after
  the mana buffs — server/rotations/resto-druid.json — plan S3c1 Fable's decision 2; NR S3c1.
- **Revitalize's rage and energy 48541, 48540** — not modelled (no runner unit has rage or energy) — scripts/druid.ts —
  RT not-in-S3.
- **Natural Shapeshifter, Nature's Focus, Subtlety's dispel resist; Intensity's rage** — not modelled (no reader in the kit)
  — RT not-in-S3.
- **Tree of Life 33891 as a cast** — simplified (the sheet's self buff) — SPECS.self — RT not-in-S3 (Fable's decision 4).
- **Survival Instincts for the healer** — simplified (skipped) — defensiveTable.ts — RT S3a (Fable's decision 6).
- **Barkskin's Dazed 50411 proc (chance 0)** — not checked (no test walks its event path) — procs.ts — RT S3a.
- **Revitalize at a model unit** — simplified (rolls and gives nothing: a model keeps no power [I]) — RT S3a.
- **Khaonan against a live mod-playerbots Restoration Druid** — not checked — S3c1 — NR S3c1 "Not verified".
- **Wild Growth at its target with a spread raid** — not checked against the reference — NR "Wild Growth at its target".
- **Remove Curse and its dispel bloom; range and line of sight** — not checked (not captured; the raid stood stacked) —
  parity-druid — NR S3b "Not verified".
- **Crits of the bloom 33778 (z 2.9) and of Regrowth (z 2.5)** — not checked (watch in a larger capture) — NR S3b.
- **Rates of the T10 4P and Echoes of Light; the passive bots' regeneration** — not checked (n small; read, not compared)
  — NR S3b.
- **Six raid threat additions differ** (the relic's Soothing 71184 between updates; Shockwave stun edges) — simplified
  (update granularity) — NR S3b "Open".
- **Fel Intelligence 57567 inert beside Brilliance and Prayer of Spirit** — not checked (from evidence only) — NR S3b.
- **The human druid: the targeting hand at a dead member, Swiftmend's error text, Innervate on the bar** — not checked by
  hand — browser — NR S3c2.

## Protection Paladin (Durgur)

- **Reckoning; Divine Shield, Avenging Wrath, Hammer of Justice, the Hands; Cleanse, Turn Evil, Divine Intervention,
  Redemption** — not modelled — KITS `paladin:tank` — spec S6 "Not in S6" [Fable, 5 Dec 2026, answer 7]; RT not-in-S6.
- **Seal of Command and its cleave** — not modelled (a deviation from the guide's AoE part) — scripts/paladin.ts (PAL
  l.178–229, l.996–1010) — spec S6 "Not in S6"; RT not-in-S6.
- **A paladin interrupt** (Deathwhisper's interrupt rule names the off-tank slot) — not modelled — bots.ts INTERRUPT —
  spec S6 "Not in S6".
- **Seal of Wisdom at low mana** — not modelled — prot-paladin.json — spec S6 [Fable, answer 8].
- **Holy and Retribution; Seal of Corruption; T5 holy 2P, Glyph of Divinity, T8 holy 4P** — not modelled (branches throw)
  — RT not-in-S6.
- **The guide's Hands before the rotation and the Indestructible Potion before the pull** — not modelled (rotation notes
  only) — spec S6 "Not in S6", "The rotation's guide".
- **Divine Sacrifice's split of a magic school's damage** — not modelled (needs player resistances; the rule is refused at
  the build in Marrowgar and Deathwhisper) — divineSacrifice.ts — RT S6a; plan S6c1 "Results" (U l.2357).
- **Divine Sacrifice's group size** — simplified (players in a group [I]) — RT S6a.
- **Righteous Defense's attackers in unit id order** — simplified [I] (AzerothCore's std::set by pointer) — RT S6a; NR S6b.
- **Blood Draining's heal twice under 35 %** — not checked against Rising Gods; not captured (no GM command for the
  enchant) — scripts/items.ts — RT S6a (I l.1234–1245); NR S6b.
- **A silence on an add (Shield of the Templar 63529), Holy Wrath's stun** — not modelled (errors) — auras.ts applyAura —
  RT S6a.
- **Sacred Shield's cooldown on world time** — simplified (AzerothCore: steady_clock) — RT S6a [Fable, 5 Dec 2026].
- **`lastCast` for the 969 rhythm** — simplified (our bookkeeping, not a server field) — state.ts — RT S6c1.
- **The judgement: the editor names it by Wisdom, the bar's key is fixed at Wisdom** — simplified — rotation.ts
  withJudgement, actionBar.ts — RT S6c1, S6c2.
- **Holy Wrath's TargetCreatureType 36 left out of the client's range test** — simplified — clientTargets.ts — RT S6c2.
- **IMPLIED_TARGETING only for the press and the range test** (0x803a50 untraced) — simplified — clientTargets.ts — RT S6c2.
- **The frames' counts and the sheet's self buffs shown without time** — simplified (our reading) — unitFrames.ts — RT S6c2.
- **Shield of Righteousness at the block value cap** — not checked (Paritypal stays below the cap) — NR S6b.
- **The Hammer of Wrath button under 20 %, Righteous Defense's targeting mode** — not checked in the browser — NR S6c2.
- **A Divine Sacrifice rule in an owner playbook** — not checked (no playbook holds one) — NR S6c1.
- **The bar's taunt key and Lay on Hands' place** — owner decision pending (ours by analogy, listed for confirmation) —
  actionBar.ts — plan S6c2 "Self-review notes".

## Discipline Priest (Stalorent)

- **0x7283a0's test whether a held aura of type 262 affects the spell** (0x72aaf0's exception in IsUsableAction) — not
  traced — clientInput.ts head, actionBar.ts buttonState — Wow.exe 0x7283a0 (loop from 0x7283d3); NR S7c2.
- **A dead target's SPELL_FAILED_TARGETS_DEAD reads BAD_TARGETS** — known wrong, unreachable by presses (the client
  refuses a dead target first) — castable.ts planCast — SI l.1807; NR S7c2.
- **FacingCasterFlags in the server's CheckRange** (Penance's damage channel 53003 has facing 1; the client's own facing
  test is built) — not modelled — castable.ts / cast.ts inRange — S l.7406; NR S7c2.
- **The raid frames' absorb number** — simplified (ours) — raidFrames.ts — [Fable, 6 Dec 2026, Q3]; NR S7c2.
- **Another priest's PW:S, Renew or PoM on the raid frames** — not shown — actionBar.ts ACTION_BARS raid list — NR S7c2.
- **The client's local power and reagent tests before its range test** (0x8091d0, 0x8093d0) — not modelled —
  clientInput.ts — NR S7c2.
- **Binding Heal's self-cast; the bar's layout** — open points — runner.ts "Open points S7c2 adds" — NR S7c2.
- **Rapture's mana, Divine Hymn, Hymn of Hope, Inner Focus, Binding Heal's heal, Prayer of Healing, Abolish Disease** —
  not checked in the browser (tests only) — NR S7c2 browser checks.
- **The human's position jumped once** (19 m → 42 m from Saurfang, autorun off, no move of hers; not reproduced) — not
  understood — world3d Mover / training page — NR S7c2 browser checks.
- **Fade 586** (SPELL_AURA_MOD_TOTAL_THREAT 103) — not modelled — cast.ts — spec S7 "Not in S7".
- **Mass Dispel, Shackle Undead, Mind Control, Psychic Scream, Holy Nova, Resurrection, Fear Ward, Lesser Heal, Heal** —
  not modelled — spec S7 "Not in S7".
- **The healer's damage spells** (Smite, Holy Fire, SW:Pain, Mind Blast, SW:Death, Devouring Plague, Mind Sear) — not
  modelled — spec S7 "Not in S7".
- **Fortitude, Spirit and Shadow Protection as casts** — simplified (FIXED_SHARE 48074, 48162, 48170) — providers.ts —
  spec S7 "Not in S7".
- **The Shadowfiend 34433 and its glyph** — not modelled (unless the mana test fails) — spec S7 [Fable, Q4].
- **Pre-pull shields, PoM and Penance** — not modelled (a cross-class stage "before the pull") — spec S7 [Fable, Q7].
- **Holy and Shadow; Circle of Healing, Lightwell, Guardian Spirit** — not modelled — spec S7 "Not in S7".
- **Reflective Shield, Empowered Renew, Rapture's rage and energy 63653/63655, a CONTROL_VEHICLE aura** — not modelled
  (errors where reached) — scripts/priest.ts, cast.ts EffectEnergize — RT S7a1.
- **Pain Suppression's 44416 (−5 % threat) does nothing; Improved Flash Heal's crit part inert** — not checked against
  Rising Gods (AzerothCore's behaviour, confirmed on the reference) — RT S7a2, S7b [Fable].
- **Rapture's roll from her own stream; Prayer of Healing's party, PoM's and the hymns' ties by id or raid order** —
  simplified [I] (AzerothCore: one generator, the grid's order) — RT S7a1, S7a2.
- **ImplicitTargetConditions not exported** — simplified (a shared selection compares target pair, radius and hook) — RT
  S7a2.
- **Hymn of Hope never chosen for models; Power Infusion on a model inert** — simplified (models hold no mana and read no
  haste) [I] — RT S7a2 [Fable, Q2, Q4].
- **A heal's value from the original caster, not m_caster (PoM's 33110)** — simplified (no number differs today) — RT S7a2.
- **Rapture's 500 ms window, its 12 s refusal; Divine Aegis at its cap** — not checked — NR S7b "Not verified".
- **Hymn of Hope's targets and mana; PoM chains in shields; Focused Will's rate** — not checked (the bots' mana spread
  failed; the segment did not finish; n too small) — NR S7b "Open", "Not verified".
- **Prayer of Healing heals pets on the reference** — not modelled (a run has no pets) — RT S7b.
- **Her wand (Shoot 5019) and her swing outside a charm** — not modelled: a priest runner does not swing (swing.ts
  MELEE_SPECS; the charm AI's Attack does) and Shoot is not exported, so a silenced Stalorent does nothing — swing.ts, KITS —
  tests/engine-charm-silence.test.ts.
- **Deathwhisper 10H: she runs short of mana on seeds 1, 7, 42** — open (Hymn of Hope fired before each shortfall) — rerun
  `node tools/healer-mana.ts --unit Stalorent --rotations-only --bosses deathwhisper --difficulty 10h` once (a) the pet unit
  is merged (S8a2) so Shadowfiend 34433 and glyph 58228 join her kit — NR S7c1 "Deathwhisper 10H record".
- **She is still idle about a third of the time when anyone is hurt (the 65–85 % band: only Penance and shields)** —
  open (the guide's style, Fable 6 Dec 2026) — disc-priest.json — NR S7c1 time-use table.
- **Her effective healing is about half the model's; Marrowgar 25H and Deathwhisper 10N seed 1 are worse with her** — cause
  not yet separated (kit weaker than the guess, or the rotation idles; see S7c1's time-use breakdown) — disc-priest.json —
  NR S7c1 [Fable, 6 Dec 2026].
- **UpdateChanneledTargetList's range part** — not modelled — cast.ts finishLostChannel — S l.3526–3531.
- **T9 healer 2P 67201** — not modelled (error where reached) — scripts/priest.ts — PRI l.790–793; NR S7b "Gaps".
- **Twin Disciplines twice on PoM's 33110; Penance's cooldown 7600 against the spec's 8000** — not checked against Rising
  Gods (the reference agrees with AzerothCore: (e), ≤7981–8261 ms) — P l.10109–10112; NR S7b.

## Marksmanship Hunter (Ocnan)

- **Explosive Trap 49067 and Frost Trap 13809** — not built: they need summoned game objects as casters (GO l.556–1000, SE
  l.4787–4848; the templates are exported) — out of Ocnan's kit [Fable, 7 Dec 2026]. S8c1 first reports where bots.ts lays a
  trap today, per fight: none → no trap rule, this entry stands; any → the traps become their own small stage before S8c1's
  golden step (the model reaction is not kept alive for a runner unit). The rotation names no trap until the spell exists.
- **A disarm landing on a non-immune unit** (the training dummy 31146: Scorpid Sting plus Chimera Shot) — not built (throws) —
  **an S8c2 prerequisite** [Fable]: build it or refuse it cleanly before the human hunter ships — scripts/hunter.ts.
- **Feign Death's feigned-state readers and the cast interrupts aimed at him; Disengage on a floor with height (flat model);
  the deflect in hit rolls (a boss hit at a deflecting hunter throws); the take-damage interrupt on damage paths; Viper Sting at
  a creature whose mana the fight does not keep; Scorpid Sting's hit at model victims; runner rules for these spells** — not
  modelled / simplified — feignDeath.ts, melee.ts, scripts/hunter.ts — HNR "S8a2 Tasks 14–18" Gaps.
- **Monkey Speed 60798** — inert as AzerothCore is written (proc chance 0 in spell_proc and the DBC, SM l.2124–2125).
- **Call Pet 883 and Revive Pet 982** (with CastPetAuras; by S8c2) and **Mend Pet 48990 with its glyph 57870** (S8c1) —
  not modelled — KITS, pet.ts, scripts/hunterPet.ts — PET l.676, l.2388–2408; HUN l.1475–1499 [Fable].
- **Furious Howl at model party members** — not modelled (none until S8c1) — providers.ts / received.ts — SSN -24604.
- **Procs per minute with a ranged attack time for a caster without a ranged weapon** (a paladin's JoW/JoL met by a
  hunter's shot) — not modelled — melee.ts, swing.ts, sheet.ts — SA l.2406–2413; P l.7180–7189.
- **A creature's silence on a player (a boss silencing a player); a silence on a pet** — not modelled (errors; a player's
  silence on a player is built) — creature.ts silenceApplied — SAE l.3167–3194 [Fable, 7 Dec 2026, silence bound 6].
- **A silence of a held next-melee spell or of an auto-repeat spell** — not modelled (errors; Auto Shot is PreventionType PACIFY
  and never meets one) — creature.ts silenceApplied — S l.7222–7223.
- **Misdirection at a model party member; two redirects at once** — not modelled (an error) — combat.ts addThreat — TM
  l.947–963. **The engage ignores redirects; its threat modifiers unchanged** — simplified [I] — combat.ts ENGAGE.
- **Volley's area aura has no effect (DUMMY); a lost channel keeps the dynamic object to its duration** — simplified —
  area.ts — S l.3886–3891.
- **A pet's bounding radius, resistances, flags_extra, 61017 immunity; pets in the heal pool; Predatory Instincts' AoE
  avoidance for players; Bite without a cooldown (as the DBC); HandleAuraSpecificMods on a restack** — open points — HNR
  "S8a2" open points.
- **The premade's item procs on a ranged attacker** (70727, 70730, 71519, 71402) and Monkey Speed 60798 — not modelled
  (LATER) — held.ts folds, procs.ts — HNR "Gaps" 9 [Q5].
- **Auto Shot's retry after a failed check (50 ms) and the shot after a blocking cast's end** — simplified [I] —
  autoRepeat.ts — U l.3822–3879; HNR "Gaps" 13 [Q7].
- **Chimera Shot's Serpent part, Piercing Shots' bleed total, Wild Quiver's rate; the arrow 52021** — not checked — S8b
  captures 6, 7; Gear.ts AMMO — HNR "Gaps" 14–15 [Q4].
- **Rapid Killing's proc on ICC adds** (REQ_EXP_OR_HONOR; the gray level and NO_XP built) — not captured — HNR "Gaps" 16 [Q2].
- **The hunter's melee timers** (written, never read); **ranged weapon PPM** (built, unused by the premade) — HNR "Gaps"
  22–23.
- **Aspect of the Viper's T7 4P parts; RANGED_AMMO_HASTE 141 and MOD_RANGED_ATTACK_POWER_PCT 167 held; victim-side ranged
  auras** — not modelled (errors where met) — held.ts, auras.ts — HUN l.429–443; HNR "Gaps" 24–26.
- **Hunter's Mark 53338** — not modelled (DEFERRED) — providers.ts DEFERRED, S8 — NR S5b "Gaps".
- **Minimum ranges** (Auto Shot's SpellRange row) — not modelled — cast.ts, castable.ts — spec S8c2; cast.ts head.
- **The equipment check's ranged case** — not modelled (an error) — procs.ts equipmentFits — FNR "Fable's decision on
  Task 10".
- **Traps and Disengage as bots.ts model reactions** — simplified — S8c1 rules, same triggers — spec S8 [Fable, Q11].
- **His charm-table row and his pet while he is charmed; the whole spellbook in the export** — not modelled — moved from
  S8a2 Task 17 to the charmed-runners stage / S8c1 (the charm table does not exist yet) — spec S8 [Fable, correction 7].
- **Captures: Auto Shot timing, ranged speed, the pet, Misdirection, Kill Command, Chimera, Piercing Shots, charmed** —
  not checked — S8b — spec S8 §S8b.
- **Ocnan on the runner: mm-hunter.json, aspect swaps, mana test, declared golden step** — not modelled — S8c1.
- **The human hunter: pet frame, pet bar, auto-repeat traces** — not modelled — S8c2 — spec S8 §S8c2.
- **Taming, feeding, happiness, stable, loyalty; pet talents beyond the link (always happy)** — not modelled — spec S8
  "Not in S8" [Fable, Q2].
- **Beast Mastery, Survival; tracking other than Track Undead; Raptor Strike, Wing Clip; a quiver** — not modelled — spec
  S8 "Not in S8".
- **Explosive Trap at his feet** — simplified (no Trap Launcher on 3.3.5a; an `off` entry for a rule) — spec S8 [Q5].

## Rogue (Teresa)

- **The rogue on the runner** — not modelled (model `melee`, 5,000 per second; no KITS entry, no stage designed) —
  specs.ts KITS, a new stage — raid.ts DEFAULT_RAID; models.ts.
- **Her poisons; Savage Combat kept while she lives, her last poison's 12 s after death** — simplified [I] —
  scripts/rogue.ts, raidBuffs.ts keepDebuff — scripts/rogue.ts head (ROG l.69–93).
- **Energy** — not modelled (EffectEnergize builds mana and runic power only) — cast.ts — RT S7a1; RT not-in-S3.
- **Tricks of the Trade** — not modelled (a later playbook step) — spec S5 §S5b.
- **Kick through bots.ts's table** — simplified (no GCD, no cost) — bots.ts INTERRUPT — RT S1c.
- **Expose Armor and Savage Combat from the provider table, not her casts** — simplified — providers.ts — spec S5.

## Warlock (Stellena)

- **The warlock on the runner** — not modelled (model `ranged`; no KITS entry, no stage designed) — specs.ts KITS.
- **The felhunter's Fel Intelligence, at its warlock's place** — simplified [I] (hand-named, no pet unit) — providers.ts
  HAND_PROVIDERS — NR S5b; spec S8 (pet unit reused by the warlock).
- **Spell Lock through bots.ts's table** — simplified (the felhunter's, no GCD, no cost) — bots.ts INTERRUPT — RT S1c.
- **Focus Magic on her** — simplified (a model target crits every 2.5 s at its sheet crit [I]) — NR S5b Task 27.
- **Power Infusion on her** (the guide's example target) — simplified (inert on a model) — RT S7a2.

## Frost Death Knight (Kalexand)

- **Death's Verdict's choice, the T10 4P, a foreign disease cast by another player, threat at the dummies** — not checked
  (S12b checked the other S12a2 procs: Improved Blood Presence, Necrosis, Blood-Caked Blade, Razorice, Fallen Crusader's
  Unholy Strength, the sigil, Deathbringer's Will) — FNR "Frost DK S12b" "Not verified".
- **The server's melee crit field 2–3 float steps under the engine's** (27.015804 vs 27.015809) — NEEDS_CONTEXT (rolls use
  hundredths, nothing changes) — sheet.ts meleeCrit — SS l.685; P l.5297–5298, l.5387–5390; FNR "Frost DK S12b".
- **Short S12b samples** (Howling Blast 24 of 30 hits, Frost Strike at D 13/16 of 20, Obliterate below 35 % 9 of 10, the
  DBW buff split at n 18) — not checked beyond them — a longer capture if wanted — FNR "Frost DK S12b".
- **The parity view's go-less auras** (only Indomitable, Advantage, 56817; other trigger phases an error) and its fixed
  30 s warm-up — simplified — tests/parity-fdk-view.ts — U l.12531–12566.
- **Parityfdk's residual character_spell rows 51411 and 55268 (specMask 0)** on the shared reference server — left by
  `.unlearn`, removed only by hand — P l.3550–3562.
- **Fallen Crusader's crit re-roll answers only for the caster's own target entry** — simplified (nothing differs today)
  — cast.ts hitTarget / hooks.ts onHitCrit — DK l.569–587; FNR "Gaps".
- **GetWeaponProcChance; temporary weapon enchants, Shiv, enchant charges; an enchant spell with a cooldown; an item's own
  chance-on-hit spell** — not modelled (errors or refused at enable) — procs.ts castItemCombatSpell, runner.ts checkKit —
  P l.7476–7519, l.7570–7602; FNR "Gaps".
- **Blood-Caked Blade's Shadowmourne branch** — not modelled (an error with 71903) — scripts/deathknight.ts — DK
  l.623–636.
- **procMelee's TAKEN_DAMAGE reads the damage after absorbs** (item procs read it before, U l.1974–1978) — known wrong,
  the fix moves golden — procs.ts procMelee — FNR "Gaps".
- **MOD_RATING other than avoidance, crit or haste held; a mix in one effect; spell crit/haste on a changed sheet** —
  refused / simplified — held.ts, cast.ts checkEffects — Unit.h l.232–255; FNR "Gaps".
- **Death's Verdict's heroic 67771, Deathbringer's Will's heroic 71562 and other classes' lists; the T8 4P 64736 in the
  disease bonuses** — not modelled (errors when held) — scripts/items.ts, melee.ts — I l.4609–4614, l.5311–5344; SE
  l.3720–3771.
- **His charm-table row; Kalexand on the runner; frost-dk.json** — not modelled (after S7c1 and charmed runners) — S12c1.
- **The rotation** — owner decision pending (Fable: not approved until the guides are read in full) — spec S12 [Q6].
- **Horn of Winter cast with its provision hook, 30 yd or raid-wide stated** — not modelled — S12c1 — FNR "Fable's
  decision on Task 10".
- **Improved Icy Talons as his owned area aura** — not modelled (a provision today) — areaAura.ts, S12c1 — spec S12.
- **Whether his slot stands behind the boss (parry haste)** — owner decision pending (playbook edits wait) — spec S12 [Q8].
- **The human Frost DK** — not modelled — S12c2 — spec S12 §S12c2.
- **Raise Dead, Army of the Dead, Ghoul Frenzy, Death Pact; Glyph of Raise Dead inert** — not modelled (pets) — spec S12.
- **Presence switches; Chains of Ice, Strangulate, Anti-Magic Shell** — not modelled — spec S12 "Not in S12".
- **Threat of Thassarian casts Plague Strike's off-hand rank 1 (66216) for every rank** — not checked against Rising Gods
  — FNR open points [Fable Q4].
- **One aura's proc scripts in spell_script_names' export order** — simplified [I] — procs.ts runProcScripts — FNR.
- **Heroic Presence 6562 on the server, RACIALS[11] 28878** — not checked (effects identical) — FNR open points.
- **Unbreakable Armor against the reference** — not checked (lab only) — FNR S12a2 "Gaps".
- **Two Havoc's Call 50012 on the live reference character; its look in the browser** — not checked — NR "Kalexand's
  weapons".
- **MELEE_SPECS holds `deathknight:melee` from S12a1, not S12c1** — simplified (changes no fight) — FNR open points.

## Balance Druid (Yegos)

- **The Balance Druid on the runner** — not modelled (model `ranged`; no stage) — spec S3 "Not in S3"; specs.ts KITS.
- **The Balance T10 bonus 70718 (Omen of Clarity's 70721)** — not modelled (its script throws where held) — RT not-in-S3.
- **Moonkin Aura, Earth and Moon, Faerie Fire from the provider table** — simplified (not his casts) — spec S5.
- **Feral (premades `druid:tank`, `druid:melee`)** — not modelled — no stage — spec S3 "Not in S3".

## Warrior

- **The warrior on the runner** (premades `warrior:tank`, `warrior:melee`; not in DEFAULT_RAID) — not modelled — no stage.
- **Rage** — not modelled (EffectEnergize builds mana and runic power only) — cast.ts — RT S7a1; RT not-in-S3.
- **Thunder Clap and Demoralizing Shout (and a druid tank's Demoralizing Roar)** — not modelled (`notBuilt` events) —
  providers, raidBuffs.ts — NR S5a4.
- **Sunder Armor's build-up** — simplified (five stacks from the pull [I]) — raidBuffs.ts — engine-raid-debuffs.test.ts
  l.113; spec S5.
- **Pummel through bots.ts's table** — simplified — bots.ts INTERRUPT — RT S1c.

## Shaman

- **The shaman on the runner** (premades healer, melee, ranged; not in DEFAULT_RAID) — not modelled — no stage.
- **Totems** — not modelled (a `notBuilt` event each) — raidBuffs.ts — NR S5a4; spec S5 "Missing".
- **A runner shaman's Heroism** — not modelled (throws: no shaman kit) — raidBuffs.ts l.98.
- **Bloodlust (Horde); Mana Tide** — not modelled — NR S5b "Gaps"; spec S5 §S5b.
- **Heroism's moment** (no playbook has a rule; no shaman in the default raid) — owner decision pending (recommended: wait
  for a shaman in a raid setup) — playbooks — NR S5b "Owner questions" 2.
- **Whether Exhaustion survives death** — not checked (no result recorded) — heroism.ts — spec S5 §S5b.
- **The Enhancement premade wears two unique-equippable Cudgels of Furious Justice 50050** — known wrong — src/training/
  Gear.ts `shaman:melee` — tests/gear-unique.test.ts OPEN (open with Fable).

## Shared systems

### Engine

- **Held MOD_RESISTANCE_PCT 101 of a magic school (the resistances)** — not modelled (cast.ts checkEffects refuses it) — held.ts
  — SAE l.4166–4186; FNR S12a2 Task 1.
- **Held MOD_TOTAL_STAT_PERCENTAGE 137 of stamina or all stats** — not modelled (refused) — held.ts, spells/stamina.ts —
  SAE l.4366–4400; FNR S12a2 Task 1.
- **Other held armour auras on a player (142, 143; 22/101 from a model's aura)** — not modelled (melee.ts armorOf throws) —
  held.ts — SS l.269–291 (UpdateArmor); FNR S12a2 Task 1.
- **Glyph of Unbreakable Armor 58635** — not modelled (not in the premade) — FNR S12a2 Task 1.
- **Line of sight** — not modelled (no arena has walls) — cast.ts, castable.ts — RT S1b (S l.6131–6150, l.8417–8429).
- **Spell facing (FacingCasterFlags) and minimum ranges** — not modelled — castable.ts — RT S2a1 (S l.7398–7400).
- **Spell pushback (REDUCE_PUSHBACK held, read by nobody)** — not modelled — runner — RT S3a.
- **Other pets and guardians** (DRW, Army, ghoul, Shadowfiend, Mirror Image, warlock pets) — not modelled; the pet unit exists
  since S8a2 (pet.ts, petAI.ts, petSheet.ts) — each in its class's stage — spec S8.
- **Rage and energy; runic power for other classes stays 0 (GetCreatePowers gives 1000)** — not modelled — cast.ts,
  runes.ts — RT S2a1, S7a1.
- **"In combat" is the fight's, not Unit::IsInCombat per unit** — simplified — world.combatStart — RT S2a1.
- **Server ticks at exact ms** (runes, swings, the delayed queue, client requests; AzerothCore at its updates) —
  simplified — runner — RT S1b, S2a1, S2c2 (EventProcessor.cpp l.46).
- **A kill removes auras at the step's time; a module's auras stay on a dead unit** — simplified — combat.ts kill — RT S1b.
- **Proc cooldowns on world time** (AzerothCore: the real clock) — simplified — procs.ts — RT S1b (SA l.2216–2224).
- **Aura::RefreshSpellMods; m_spellModTakingSpell for triggered casts** — not modelled — mods.ts, cast.ts — RT S1b.
- **isPositiveSpell is a checked list, not SpellInfo::_IsPositiveEffect** — simplified — procs.ts — RT S1b.
- **A channel whose aura went with > 300 ms left; channel interrupts other than MOVE** — not modelled (throws) — runner — RT
  S1b (S l.4620–4626).
- **A dead caster's damage still adds threat** — known wrong (AzerothCore skips it) — threat.ts — RT S1b (S l.3616–3621).
- **TRIGGERED_DONT_ENTER_COMBAT; Aura::CalcMaxCharges' uint8 truncation** — not modelled — RT S1b.
- **Scripts' own state never pruned when its aura goes** — simplified — scripts scriptState — RT S1b.
- **Area targets, dispel picks and ties by unit id or raid order, not the grid's** — simplified [I] — cast.ts
  effectTargets, friendly.ts — RT S1b, S3a, S7a2.
- **Immunities from auras and scripts (ApplySpellImmune: the cultists in Dark Martyrdom)** — not modelled (errors) —
  spells/immunity.ts — RT S2a3.
- **Partial immunity masks; interrupts of a player's cast or a module channel** — not modelled (errors) — RT S2a3.
- **A creature's cast through the runner** — not modelled — RT S3a.
- **Bouncing chains and chain heals** — not modelled (only a melee chain) — cast.ts — RT S2a2.
- **Healing power shares, MOD_HEALING, MOD_HEALING_RECEIVED, heal absorbs** — not modelled (errors) — heal.ts, taken.ts —
  RT S2a2, S2c1.
- **Melee: unarmed swings, a weapon's second damage, a complete block, held item-dependent armour penetration, the class
  scripts of MeleeDamageBonusDone, removing a spent CONVERT_RUNE aura** — not modelled (errors) — melee.ts — RT S2a1.
- **A dual-wield off hand facing away retries every ms** — simplified — swing.ts — RT S2a1.
- **Held stats: all stats at once, Defense skill, agility percents, MOD_RATING_FROM_STAT, armour 142/143, resistance 101
  of a magic school, 137 of stamina** — not modelled (errors) — character/held.ts, cast.ts — RT S2c1; FNR S12a2 "Gaps".
- **Divine Sacrifice's magic split by the victim's resistances** — not modelled (the sheet carries resistances since the
  charmed runners; the split does not read them) — divineSacrifice.ts — plan S6c1; spec charmed runners [Fable, Q6].
- **On-use item spells** (trinkets: no item cooldowns, no shared trinket category; potions) — not modelled — runner — RT
  not-in-S6 [Fable, 5 Dec 2026, answer 9].
- **Category cooldowns kept by spell, not by SpellCategory** — simplified — state.ts — RT S2c2.
- **The shield (armour-class) equipment check; sheet.ts itemFits' INVTYPE_WEAPON case** — not modelled — procs.ts,
  sheet.ts — FNR open points (Item.cpp l.902–906).
- **canCast does not ask whether the spell is in the caster's kit** — simplified (deciders are per unit) — castable.ts —
  RT S7a1.
- **Resilience at a player victim (crit chance and damage of a player's hit, CanApplyResilience U l.1628–1634)** — built,
  not checked against the reference (no capture) — melee.ts resilienceReduced, cast.ts — charmed runners Task 7.
- **Cone targets (TARGET_UNIT_CONE_ENEMY_104 built for Cone of Cold): a pet inside a cone, CU_CONE_BACK / CU_CONE_LINE and the
  other cone targets** — not modelled (errors; a pet's bounding radius is not built, as in the swing) — cast.ts cone — S
  l.1272–1335, l.9558–9573 (charmed runners Task 11).
- **The slowed caster's leeway radius (GetLeewayBonusRadius) reads the run speed without UpdateSpeed's float steps; a jumping
  caster** — simplified [I]; an error — movement.ts — O l.1791–1812 (charmed runners Task 11).
- **A destination spell with a cast time and a unit target; a destination spell's minimum range** — not modelled (errors) —
  cast.ts — S l.810–822, l.7433–7439 (charmed runners Task 11).
- **Self-target procs when a split spell (Arcane Blast's 36032) hits the caster** — not checked one by one (the general proc
  path) — cast.ts split, scripts/mage.ts — MAGE l.85–111.
- **Hand of Protection's CheckCast "selection"** — simplified [I]: the unit its caster attacks, else the explicit target —
  scripts/paladin.ts — PAL l.1452–1479.
- **Dash 33357 (a charmed druid's fast-run slot)** — not modelled (left out of the buildable table spells) — charm.ts — spell_dru_dash
  [Fable, 7 Dec 2026].

### Runner and bots

- **PB's save-mana gate for every healer** — simplified (only Stalorent's two 65 % raid entries carry `manaAtLeast 61`) —
  resto-druid.json, prot-paladin.json — ConserveManaStrategy.cpp l.92–127; NR S7c1b.
- **A charmed model's stand-in hit (spell 0: its model damage × the charm's +200 %, models.ts CHARMED_STRIKE)** — known
  wrong; witness Deathwhisper 25N seed 42: Dominate Mind on the model druid Yegos at 200.9 s, his stand-in kills Khaonan (204.0 s,
  13k), Stalorent (206.3 s, 11k) and Almaamanar (207.8 s, 20k), with the Frostbolt Volley. Seed 42 is the declared exception to the
  S7 criterion "every boss that died before still dies"; it closes class by class as the remaining models become runners (no
  thin step and no [I] stand-in figure in the charmed runners) — bots.ts, models.ts — NR "Charmed runners" [Fable, 6 and 7 Dec
  2026]. (25N seed 7, the same exception after the channel guard, is killed again: 443.8 s.) The same stand-in path lets a
  charmed model run bots.ts's interrupt rule at its own charmer (25N seed 7: a charmed Ocnan's Silencing Shot 34490 at
  Deathwhisper, 348.6 s; a charmed runner is refused by canCast) — bots.ts interrupts.
- **Deathwhisper 10H is not killed by the raid (before S7 too)** — owner decision pending (a playbook question): the first
  deaths come before any charm, at HEAD too, to the Fanatics' and Reanimated Fanatics' Shadow Cleave 70670 (seed 42: Teresa at
  21.1 s; seed 7: Ocnan, Stellena and Yegos at 85.3 s, beside a fanatic hitting Durgur after an avoid-aoe step out of Death and
  Decay; seed 1: Teresa at 114.1 s); the raid's answer to the adds and to a charmed tank is the playbook's —
  server/playbooks/deathwhisper.json — NR "Charmed runners" [Fable, 7 Dec 2026].
- **avoid aoe does not weigh a cleave's cone, as PB** — not modelled: the step out of a ground area can land beside a cleaving
  add (witness Deathwhisper 10H seed 7 at 85.3 s: three deaths to a Reanimated Fanatic's Shadow Cleave 70670) — bots.ts avoid
  aoe — PB AvoidAoeAction [Fable, 7 Dec 2026].
- **isInRaidWith is not charm-aware (dispel.ts)** — known wrong: a charmed priest's Dispel Magic treats raid players as
  friends (the positivity of his dispel by raid membership, not by the charmed faction). It matters once Stalorent can be
  charmed (Deathwhisper 25N and 10H can), so it should not wait long. The raid's area spells already filter with
  isValidAssistTarget and the adds use their own lists — spells/dispel.ts, friendly.ts — S l.5688–5689 [Fable, 7 Dec 2026].
- **A creature of another faction with a charmed player on its threat list** — not modelled (throws): ShouldBeOffline is
  built for the charmer's faction template only (GetFactionReactionTo) — combat.ts — TM l.112–121; Creature.cpp l.2624–2630.
- **Whether a silence stops a model's output, by class and role** — simplified [I]: casters and healers (mage, warlock, priest,
  druid, shaman, a paladin healer) deal none, physical models (hunter, rogue, warrior, DK, paladin and druid tanks and melee,
  shaman melee) keep theirs; a pair in neither list throws — bots.ts castsSpells — [Fable, 7 Dec 2026, Q3a].
- **CheckCasterAuras: the pacify on a triggered cast, the state part (stun, confuse, fear) of an untriggered script cast, and
  the immunity exemption for stun, confuse and fear** — not modelled (the silence's exemption is built) — cast.ts checkCast,
  castable.ts silenceExempt — S l.6267–6271, l.7180–7217, l.7244–7264.
- **Decision cadence: the 50 ms step, not mod-playerbots' react delay** — simplified — casters.ts — RT S1c (PB
  PlayerbotAI.cpp l.253–447, l.6879–6932).
- **Interrupts and crowd controls from bots.ts's table** — simplified (no GCD, no cost; retry next step with whoever is
  ready) — bots.ts — RT S1c, S2a3.
- **The crowd-control rule cancels a runner's cast under way, a channel included, where PB would refuse the CC cast during a
  channel** — known wrong — bots.ts `crowdControl` (`cancelCast` before the CC) — PB PlayerbotAI.cpp l.3448–3454
  (CanCastSpell); U l.3911–3912; NR channel guard [Fable, 7 Dec 2026: its own entry].
- **The reference server's training move cuts every channel (no channel check), unlike PB's formation moves and our channel
  guard** — known wrong (not patched [Fable, 7 Dec 2026: revisit with the next playerbots patch]) —
  server/patches/mod-playerbots-training.patch, WotlkTraining.cpp `WotlkTrainingMoveAction::Execute` l.39–47 — PB
  MovementActions.cpp l.2263–2264; NR channel guard.
- **The reference module's Disengage reflex interrupts a channel first; ours waits for it (PB)** — not checked in a fight
  (the bot hunter's Volley 58434 would be the first case) — bots.ts `disengage`; server/mod-wotlk-training
  MarrowgarTraining.cpp l.1593 — U l.4090–4091; PB PlayerbotAI.cpp l.3448–3454; NR channel guard.
- **A move waited during a long channel (Hymn of Hope, Divine Hymn, Tranquility, Evocation, Volley: 6–8 s) leaves the bot
  off its spot that long; PB's CancelChannelAction is not in our bots** — not modelled — bots.ts, channelGuard.ts — PB
  Ai/Base/Actions/CancelChannelAction.cpp l.11–15; NR channel guard.
- **Tranquility, Evocation and Volley have no channel-guard test of their own (the guard does not look at the spell; its
  `preparing` state is caught only by the golden runs, no unit test)** — not checked — tests/engine-channel-guard.test.ts —
  NR channel guard.
- **The trap rule lays its Frost Trap (a cast) during the hunter's own channel, where PB would refuse it** — not modelled
  (no hunter channels at a trap yet) — bots.ts `layTrap` — PB PlayerbotAI.cpp l.3448–3454; NR channel guard.
- **A request while casting or channelling is refused** (a bot's server-side cast would end the cast) — simplified —
  runner requestCast — RT S1c, S2a3, S2c2 (U l.3911–3912).
- **The bots' threat share 90 % (mod-playerbots 80 %)** — owner decision pending — bots.ts — NR S1c "Open points for the
  owner"; RT S1c (PB ThreatStrategy.cpp l.32–34).
- **The models' threat cap only while the boss targets a tank** (PB compares the highest tank's threat always) — known
  wrong (cause of 25H storm-end deaths) — bots.ts — RT S2c1; NR "S2c2 end".
- **Marrowgar's threat hold** (no `threatHold`, classic 90 % rule) — owner decision pending (recommended: "off") —
  server/playbooks/marrowgar.json — NR S5b "Owner questions" 1.
- **run.mainTank moves when a bot's taunt is requested, not when it lands** — simplified — bots.ts — RT S2c1.
- **Model units ignore haste, crit and mana** — simplified [I] — models.ts — NR S5b "Gaps".
- **Model heals read MOD_HEALING_PCT only, carry no overheal, and multiply on top of the runner Tree aura** — simplified
  [I] — spells/taken.ts modelHeal — RT S2c1, S3a; NR S3c1.
- **The modules' damage figures and a creature's done steps** — simplified [I] until Rising Gods logs — melee.ts
  checkCreatureDone — RT S2c1; plan S2c1 "What stays open".
- **The heal chooser: line of sight, the party branch (raid ≤ 5), pets and charms, focus list, ties by raid order, "reach
  party member to heal"** — not modelled — healTarget.ts — NR S3c1 "Open points S3c1 adds" (PB PartyMemberToHeal.cpp).
- **The count condition counts the pool with a 2D distance, not the group; the member to cure ignores 3D** — simplified
  — healTarget.ts — NR S3c1 (AoeHealValues.cpp l.28–41).
- **Valdris and Khaonan against live mod-playerbots bots** — not checked — NR S2c1, S3c1.
- **The Death Knight presences stay on at a charm** — as the server (recorded): no presence carries SPELL_AURA_MOD_SHAPESHIFT
  (Frost 48263: auras 142, 10, 87; Unholy 48265: 138, 107, 10; Blood 48266: 79, 118, 10), so SetCharmedBy's
  RemoveAurasByType (U l.14487–14488) leaves them; the form rule covers Tree of Life only — charmAi.ts formBuffsOf, specs.ts
  FORM_RECASTS — [Fable, 7 Dec 2026, Checkpoint A Q1].
- **A form back after a charm has no button (the human's too)** — simplified: bots.ts's form rule casts it for the human as
  for a bot; forms are not castable from the HUD — bots.ts, specs.ts FORM_RECASTS — [Fable, 7 Dec 2026, Q1].
- **Frost Fever's slow counts once per target (HandleModMeleeSpeedPct's group value, SAE l.4840–4857)** — built (charmed
  runners Task 6): with Kalexand on the runner beside Valdris (S12c1) two Frost Fevers meet on one target and the rule goes
  live: an expected difference for S12c1, not a regression — swing.ts attackSpeedOf, creature.ts creatureAttackTime —
  [Fable, 7 Dec 2026, Q3].
- **The resistance racials** — not built: the resistance racials are aura 186 (attackers' spell hit −2 %), not resistances;
  kept out because boss spells reading them is its own declared golden step — sheet.ts — [Fable, 7 Dec 2026].
- **A transform (SPELL_AURA_TRANSFORM 56) broken by damage** — not built (throws): its damage cap is set as the server's other
  four (CalculateAmount SAE l.488–522), its proc check and break are not — procs.ts CHECK_NOT_BUILT, HANDLE_NOT_BUILT —
  [Fable, 7 Dec 2026, Q2].
- **Glyph of Fear and the like (OVERRIDE_CLASS_SCRIPTS misc 7801 raising the damage cap, SAE l.507–518)** — not built: a held
  one throws — auras.ts calculateAmounts — [Fable, 7 Dec 2026, Q2].
- **Diminishing returns of a creature's control on a player** — not built: only a player's control on a player diminishes (the charm
  tables' four groups); a creature's DRTYPE_ALL stun on a player would (SpellMgr.cpp l.294–311, S l.3200–3221); no trained fight has one —
  spells/diminishing.ts — [Fable, 7 Dec 2026].
- **The victim's duration mods on a control (Unit::ModSpellDuration: MECHANIC_DURATION_MOD, the talents shortening a stun or fear)** —
  not built, as for every aura (auras.ts auraDurations) — charmed runners Task 11.
- **A feared player's path** — simplified [I]: the flee point is clipped to the floor in 0.5 yd steps and capped at 30 yd; no
  line-of-sight or path-generator check (FleeingMovementGenerator's PathGenerator) — movement.ts fleeTarget — charmed runners
  Task 8.
- **Fear on a creature, and on a stunned or confused player** — not built (throws) — cast.ts fearHeld — charmed runners Task 8.
- **Spell penetration items, pet resistances and pet crit resilience** — not built: no item of the runners carries
  penetration; pets' resistances are zero and unread — rolls.ts victimResistance, petSheet.ts — charmed runners Task 7.
- **The physical resist skip for creature victims at non-melee sites** — unchecked: built for a player victim
  (CalcAbsorbResist U l.2359) — rolls.ts rollSpellResist — charmed runners Task 7.
- **Pre-pull casts for every class** — not modelled — a cross-class stage "before the pull" — spec S7 [Fable, Q7].
- **TRAINING-DESIGN §7's decisions 4 (bot mistakes) and 11 (trainee guidance) are not in §8** — owner decision pending —
  docs/TRAINING-DESIGN.md §7, §8.

### Raid buffs and boss debuffs

- **Replenishment** — not modelled (no provider; its sources are procs) — providers, raidBuffs.ts — spec S5 "Missing";
  plan S5a3 self-review.
- **Hysteria, Tricks of the Trade, Mana Tide as playbook steps** — not modelled — spec S5 §S5b.
- **The 3 % damage, 5 % melee crit and bleed debuffs; the shouts** — not modelled for the default raid (no provider) —
  spec S5 "Missing".
- **The small blessing's 10 minutes held while its paladin lives (no rebuff)** — simplified [I] — raidBuffs.ts — NR S5a3.
- **Two area auras of one rule-1 group at the same map: the lower unit id first** — simplified [I] — NR S5a3.
- **The spawn event's `hp` is the member's own sheet; the received set at the build is in no event** — simplified — NR
  S5a3.
- **Vindication applied and read nowhere** — known wrong (the boss's melee slightly too high) — UNREAD_ON_CREATURES — NR
  S5a4 [Fable, decision 6].
- **The models' damage reads no debuff; a debuff application causes no threat; a creature's MELEE_SLOW** — not modelled
  — raidBuffs.ts, creature.ts — NR S5a4.
- **The judgement default Wisdom** — owner decision pending (recommended: keep) — playbooks — NR S5b "Owner questions" 3.

### HUD, client input and the editor

- **The training HUD's player and raid frames show no received buffs** — not modelled — unitFrames.ts — NR S5b "Gaps".
- **The tactics editor's boss frames show only the module's auras, not the raid's debuffs** — not modelled — NR S5a4.
- **Mouseover casting, the Alt self-cast modifier** — not modelled [Owner: later, with DBM] — clientInput.ts — RT S3c2;
  spec S3.
- **An options page for autoSelfCast and stopAutoAttackOnTargetChange** — not modelled (defaults only) — RT S3c2.
- **Ground targeting (Death and Decay's cursor)** — simplified (the target's feet) — clientInput.ts — RT S3c2; NR S2c2.
- **The client's power and reagent tests (0x8091d0, 0x8093d0) and 0x739650's other codes** — not modelled (the server's
  refusal shows instead) — clientInput.ts — RT S3c2.
- **SPELLMOD_RANGE in the client's range test (0x7fd970)** — not modelled (the adapter throws) — spellRange.ts — RT S3c2.
- **The range edge: client inclusive, server strict** — simplified (a press at the edge is refused) — RT S3c2 [Fable, 5].
- **The reaction table 0x7251c0; the pet, game-object and corpse branches; SpellCanTargetUnit 0x804190; whether
  SMSG_CAST_FAILED clears the client's GCD** — not checked (untraced) — clientTargets.ts — RT S3c2.
- **Targeting mode's cursor switch over a valid unit and its hot spot** — not checked (untraced) — RT S3c2.
- **ATTACKSWING on Tab during an attack (0x6e2610 under +0xa2c / +0xa20 / +0xa28)** — not checked (may contradict S2c2;
  not re-traced) — clientInput.ts — NR S3c2 "Open".
- **The training HUD has no DOM test; check-text.ts walks the reference client, not the training page** — not checked —
  tests, tools/check-text.ts — NR S3c2, S1d.
- **The rotation editor's save through the page** — not checked (never pressed; the first save reformats fire-mage.json)
  — rotationStore.ts — NR S1d.
- **The German condition words in the editor** — owner decision pending (the planner's words) — NR S1d.
- **`…_U.blp` armour textures 404 on the training page (DK and paladin T10)** — not checked (not investigated) — NR S1c.
- **The world ran slower than the wall clock in the browser pane** — not checked (probably throttled) — NR "S2c2 end".
- **DBM (its timers; a DBM-compatible pull countdown)** — not modelled [Owner: later] — HUD — spec S3 "Not in S3".

### Boss modules and scope

- **ICC bosses after Saurfang and Ruby Sanctum** — not modelled (modules: Marrowgar, Deathwhisper, Saurfang, dummy) —
  src/engine/bosses — AGENTS.md (product scope).
- **Raids of more than ten** — not modelled (RAID_MAX 10, "25-player raids come later") — raid.ts l.26–27.
- **Multiplayer; the raid leader's time controls; network latency** — not modelled (after the Marrowgar product) — AGENTS.md
  owner decisions; plan S2c2 "What stays open".
- **Rising Gods timers and damage** — not checked (no logs recorded yet; the modules' figures stay [I]) — AGENTS.md;
  plan S2c1.
- **Deathwhisper: Necrotic Strike's heal absorb, Vampiric Might's self-heal, Curse of Torpor's cooldown increase, the
  Frostbolt's and the Volley's slows** — not modelled [I] — bosses/deathwhisper/script.ts l.47–62.
- **Saurfang's beasts' Resistant Skin (−95 % area damage)** — not modelled [I] (the bots deal none) — bosses/saurfang/
  script.ts l.59.
- **Heroic Deathwhisper's taunt immunity from spawn (row −287)** — not checked against Rising Gods — RT S2c1 [Fable].
- **The modules' instant casts other than the Frostbolt Volley and the school lock** — not modelled — creature.ts — RT S2a3.
- **Marrowgar's spike selector leaves out GetVictim (l.551)** — not checked (10H storm 7 impales Ocnan) — NR "Engine
  fixes after S2".
- **Boss spells reading player resistances** — not modelled (a separate declared golden step) — spec charmed runners [Q6].
- **Lana'thel's Uncontrollable Frenzy 70923 and the charm AI's kill-on-evade** — not modelled (with Lana'thel) — spec
  charmed runners "Not in this stage".
- **Deathwhisper: move the stack from the reanimated fanatics, or focus them, before Dark Martyrdom** — owner decision
  pending (recommended: yes); the wave test stays `todo` — server/playbooks/deathwhisper.json — NR "S2c2 end" 2;
  tests/engine-deathwhisper.test.ts l.177.
- **Deathwhisper: the ranged stack's Death and Decay spot lies 2 yd in front of the off tank's add spot** — owner
  decision pending — server/playbooks/deathwhisper.json — NR "Wild Growth at its target".

### Parity tooling

- **The mage has no suite in tools/parity-mutants.ts** (suites dk, druid, buffs, paladin, priest) — not checked (S1b2's
  five mutants were run by hand) — tools/parity-mutants.ts SUITES — NR S1b2.
- **The parity tool does not read GetSpellHitModifier()** — not checked (hit rating only) — tools/parity-character.ts —
  NR S1a "Open".
- **The reference client: casts by name at rank 1, misses talent range, logs no SPELL_MISSED, an unhasted 1500 ms GCD;
  keeps a cooldown after SMSG_CLEAR_COOLDOWN** — known wrong (worked around in the tools) — NR S1b2, S3b.
- **The reference page no longer logs in after a language switch; check-text in enGB in the world** — not checked —
  tools/agent.ts, tools/check-text.ts — NR "S6c2 continued".
- **The charm captures' charmer and place: a "[PH] Icecrown Shade" 37128 (faction 21) at the Vault of Archavon's entrance, not Lady
  Deathwhisper in her room** — simplified (declared: her script needs the instance) — tools/parity-charm.ts head — plan charmed
  runners Task 16 Step 3.
- **The charm parity statistics: 200 engine runs per class, not the plan's 1000** — simplified (the suite's time) —
  tests/engine-charm-parity.test.ts ENGINE_RUNS.
- **A player's combat reach in the chase-stop check: 1.5 for every race** — simplified [I] (the capture does not read
  UNIT_FIELD_COMBATREACH) — tests/engine-charm-parity.test.ts PLAYER_REACH.
- **The chase's path: the server shortens it to the victim's centre with a guesstimate and can stop short of its range (mage
  17.93–17.96 of 18, DK 4.96–5.08 of 5, victims on the floor)** — not modelled (the engine has no path generator and stops at the range;
  the test allows 0.25 yd short [I]) — movement.ts chase — PathGenerator.cpp l.1215–1218.
- **Dominate Mind's aura shows about 1 s before its effects (every captured charm, mage and DK: 71289 sent without its effects, 0xA0,
  then with them, 0xA7, about 1 s later; the bot's AttackStop comes with the second, and in that second it still plays as itself:
  the mage's Frostbolt at the shade in 10 of 25)** — not modelled, no [I] delay (a guessed constant would have no source) [Fable,
  7 Dec 2026]. Lead: the second is about the charm AI's own update timer, filled by mod-playerbots still playing the bot before the
  core's first charm decision; if so it is bot-only, and the human's path must not get it (the server takes a human's control at
  once, SetClientControl(false)). Trace together with Capture 2 and the DK swings below — deathwhisper/script.ts applyDominateMind —
  tests/fixtures/charm.
- **Capture 2: the bot's own mod-playerbots strategies inside the charm** — not reproduced, not built [Fable, 7 Dec 2026]; may be the
  same thing as the 1 s aura delay above seen from another angle, so the two are traced together. None in the kept captures (mage
  and DK, victims on the floor; the test's `todo` stays for a later capture). A first mage capture with its victims floating out of
  reach (thrown away) had Arcane Brilliance 43002, Molten Armor 43046, Focus Magic 54646 and Conjure Mana Gem 42985 inside 6 of 25
  charms (its own cast holds the charm AI, PU l.2010–2011) — tests/engine-charm-parity.test.ts — PlayerbotAI.cpp l.6259.
- **Paritypri found dead at the Vault's entrance after a restore and a setup (twice, 7 Dec 2026)** — not checked (cause not known;
  setup revives her and prints the step) — tools/parity-charm.ts aliveHere. The next capture meets it, as it meets the Wintergrasp
  window (the Vault is closed during the battle and the 10 minutes before; captures run between battles).
- **The charmed DK's melee chase stops at the melee boundary (4.96–5.08 yd of MoveChase 2 + 3; IsWithinMeleeRange is a strict `<`,
  U l.790–805), so the server's swings per charm are bimodal (0 in 15 of 25 charms, 3–10 in 10); the engine swings once per charm
  on its approach (0.99 ± 0.07)** — not matched: the swing count per charm is bimodal on the server and constant in the engine; the
  cause is not investigated [Fable, 7 Dec 2026]. A band on the mean passes only because the capture's spread is large; the shapes
  differ, and a charmed melee's swings carry 71289's +200 %, so it sets how hard a charmed tank hits the raid. Look first at whether
  the swing needs melee range and facing while the chase is still closing; trace with the 1 s aura delay above —
  movement.ts chase, swing.ts — tests/fixtures/charm/charm-dk.json.
- **The charmed human in the browser (charmed runners Task 13 Step 3, Task 17 Step 3)** — not verified: two tries on 7 Dec 2026
  (25N seed 1 as Valdris, who must pull himself; 25N seed 9 as Stalorent) stalled because the browser pane was hidden or throttled —
  training/main.ts movedBy — docs/NIGHT-REPORT.md "Charmed runners".

## Combo trainer (T1)

The next-button hint (docs/superpowers/specs/2026-12-07-combo-trainer-design.md, plan 2026-12-07-combo-trainer-t1.md).

- **`next` reads the conditions at `at`, the castability at the free moment, without the cost of the cast under way** — simplified
  [I] — src/engine/advice.ts adviceFor — spec "The advisor".
- **The human's aim is ours: his selection, not the playbook's kill order; the opener rule before the pull** [Fable, 7 Dec 2026] —
  simplified — advice.ts humanAim — spec "The advisor".
- **The hold words are the bots' ("waits for the fight", "no living target") shown to a human; only `pull` is new** — simplified —
  src/tactics/labels.ts holds — spec Gaps.
- **A human's rotation drifts from the bot's by step timing** (the human is one step behind his press; the client has no queue during
  its GCD). Example: the paladin's fifth cast on the dummy (bot free at 15924 ms → Divine Plea; human free at 16000 → Shield of
  Righteousness). The scripted-human check compares 6 casts for the DK and 4 for the paladin, and asserts this cause for the fifth
  [Fable, 7 Dec 2026] — simplified — tests/engine-advice-follow.test.ts. For T2: the review grades agreement against the advice at the
  human's own cast moment; the output comparison against the bot stays per attempt.
- **The 25-man healer cost is measured on an enlarged built world, not in a fight (RAID_MAX 10), and only in free moments** (a locked
  moment runs two decisions, not measured). Figures: DK dummy 14/30 µs, Disc Priest Marrowgar 10 92/181 µs, 25-man healer case
  50/95 µs (median/p95; they vary by run) — not checked beyond — tools/advice-cost.ts, raid.ts l.27 — [Fable, 7 Dec 2026].
- **A pet target glows its owner's raid row (the frames have no pet rows)** — simplified — training/Hud.ts #advise — Task 8.
- **A dead human has `ai.advice = null`, no `advice` event, and the HUD hides the line** — simplified — engine/coach.ts.
- **The hint says "warten: kein gültiges Ziel" when the human healer stands out of range of the raid** (seen in the browser: the
  priest left at the gate on Marrowgar, the raid 44–64 yd away). A learner is not told to move — missing (a range or place hint) —
  advice.ts humanAim, Hud.ts — browser check 7 Dec 2026.
- **The player frame's glow for a self entry was not seen in the browser** (the priest died before one came) — not verified —
  Hud.ts #advise.
- **The human's requests and movement are not in the stream: a human run is not yet replay and rewind** (owner decision 8). T2's
  `clientCast` is the first half; the rest is its own stage after T3 — not modelled — stream.ts, training/main.ts beforeStep — spec
  Gaps [Fable, 7 Dec 2026].
- **The Fire Mage, Frost DK and hunter have no bar: no hint for them** — missing — training/actionBar.ts ACTION_BARS — the status
  table above.

## Left out by the shortcut rule (6 Dec 2026)

Parity from S8 on captures only new mechanics; each entry here names the earlier test that covers the left-out mechanic.

(none yet)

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
| Fire Mage (Almaamanar) | done (S1a, S1b) | done (S1b2) | done (S1c) | done (dummy, 12 Dec 2026) |
| Arcane Mage (`mage:ranged:arcane`, further spec) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Frost Mage (`mage:ranged:frost`, further spec) | done (full kit 18 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Resto Druid (Khaonan) | done (S3a1, S3a2) | done (S3b) | done (S3c1) | done (S3c2) |
| Prot Paladin (Durgur) | done (S6a) | done (S6b) | done (S6c1) | done (S6c2) |
| Disc Priest (Stalorent) | done (S7a1, S7a2) | done (S7b) | done (S7c1, S7c1b) | done (S7c2) |
| MM Hunter (Ocnan) | done (S8a1, S8a2; full bar 17 Dec 2026: Freezing and Immolation Trap built; Explosive and Frost Trap 17 Dec 2026, cast by the trap object) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations); traps in the kit 17 Dec 2026, not in the rotation | partial (bar on the dummy, 12 Dec 2026; pet frame and pet bar 18 Dec 2026, tests only, not seen in the browser; S8c2's auto-repeat traces and checks open) |
| Survival Hunter (key hunter:hunter:survival, not in the raid) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Beast Mastery Hunter (key hunter:hunter:beast-mastery, not in the raid) | partial (full kit 17 Dec 2026; the wolf's Charge without its root and attack power) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026, mod-playerbots' order; the guide unread) | bar only (not checked in the browser) |
| Rogue (Teresa) | done (Combat, manual starter, 11 Dec 2026; full bar with Stealth and Vanish 17 Dec 2026; Instant and Deadly Poison IX and the axes 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy) |
| Assassination Rogue (rogue:melee:assassination) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Subtlety Rogue (a second rogue spec, `rogue:melee:subtlety`; not in the default raid) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Warlock (Stellena) | done (Affliction, manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy); pet frame and pet bar 18 Dec 2026 (tests only, not seen in the browser) |
| Destruction Warlock (warlock:ranged:destruction) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Demonology Warlock (warlock:ranged:demonology) | done (full kit 18 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (18 Dec 2026) | missing (start page spec choice) |
| Frost DK (Kalexand) | done (S12a1, S12a2) | done (S12b) | rotation (13 Dec 2026; Horn of Winter 17 Dec 2026; Rising Gods check: see Bot rotations) | partial (bar on the dummy, 12 Dec 2026; S12c2 rest) |
| Unholy Death Knight (deathknight:melee:unholy) | done (full kit 18 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (18 Dec 2026) | missing (start page spec choice) |
| Balance Druid (Yegos) | done (manual starter, 11 Dec 2026; full bar 17 Dec 2026, commit 2ca94c5) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy) |
| Fury Warrior (stand-in for a melee) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy) |
| Protection Warrior (stand-in for a tank) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; reported, not judged) | done (dummy) |
| Arms Warrior (spec key warrior:melee:arms; not in the raid) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Elemental Shaman (stand-in for Yegos) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations); totems (17 Dec 2026) | done (dummy) |
| Restoration Shaman (stand-in for Khaonan) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; reported, not judged); totems and Mana Tide (17 Dec 2026) | done (dummy) |
| Enhancement Shaman (stand-in for a melee) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations); totems and Fire Nova (17 Dec 2026) | done (dummy) |
| Retribution Paladin (not in the raid) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy) |
| Holy Paladin (not in the raid) | done (manual starter, 11 Dec 2026; full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations); reported, not judged | done (dummy) |
| Shadow Priest (not in the raid) | done (manual starter, 11 Dec 2026; full bar 17 Dec 2026, commit 49f63c3) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (13 Dec 2026; Rising Gods check: see Bot rotations); not passed | done (dummy) |
| Holy Priest (not in the raid; spec key priest:healer:holy) | done (full kit 17 Dec 2026) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026) | missing (start page spec choice) |
| Feral Druid, cat (stand-in for a melee) | done (manual starter, 11 Dec 2026; full bar and form changes in the fight 17 Dec 2026, commit 2ca94c5) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; Rising Gods check: see Bot rotations) | done (dummy) |
| Feral Druid, bear (stand-in for a tank) | done (manual starter, 11 Dec 2026; full bar and form changes in the fight 17 Dec 2026, commit 2ca94c5) | done: sheet and kit, spell by spell (20 Dec 2026; "Kit parity") | rotation (17 Dec 2026; reported, not judged) | done (dummy) |

"Model" means the unit plays as models.ts MODELS (a damage or healing figure per second, no spells). The sheet itself is
captured for deathknight-tank, druid-healer, mage-ranged, paladin-tank, priest-healer (tests/fixtures/sheets/) and
deathknight-melee. Shared stages built: the pet unit (S8a2, the hunter's wolf), the channel guard, charmed runners (commit befcbc9),
the combo trainer's T1 (the next-button hint, commit 2e4e065), the bots' time before the pull (17 Dec 2026: rotation.ts Entry.prePull;
see "Before the pull" under Runner and bots). In progress: the combo trainer's T2 (the review; plan 2026-12-07-combo-trainer-t2.md).
Not yet built: multiplayer.

"Engine kit: done (... full bar/kit ...)" means: every spell a raider of the spec has on the bar is built (the class guides cited at
specs.ts KITS) and the kit was compared with the reference server spell by spell ("Kit parity" names what was not). "Human in the HUD: done (dummy)" means: a bar and a start-page entry, played by hand on the dummy in the browser; no boss fight
played with it. The start page lists every spec of SPECS (src/training/startCharacters.ts startSpecs, 17 Dec 2026): each class and role, then
each of its specs, the default first, with the spec's own TalentTab.dbc name and icon (the tree of the premade build's most points,
sheet.ts talentTabOf); a spec without a human HUD (HUMAN_SPECS) is shown "soon". The choice carries the spec's name to the address
(`spec=`, beside `slot=` and `cls=`; an unknown one is an error) and to the run (scenario.ts controlledSpec; a stand-in's RaidMember.spec,
raid.ts standInOf), so the bar, HUD and unit frames read the spec's key (specs.ts specKeyOf). Tested with a test-only spec only
(tests/training-start-spec.test.ts): no further spec existed in SPECS when it was built, and the page was not checked in the browser
with one. Every spec of SPECS has one since 11 Dec 2026 (the mage, hunter and Frost DK bars checked in the browser on
12 Dec 2026). A bot rotation (server/rotations/) exists for Blood DK, Disc Priest, Fire Mage, Prot Paladin and Resto Druid, and since 13 Dec 2026
for Affliction, Marksmanship, Frost DK, Balance, Shadow, Elemental, Enhancement, Retribution and Holy Paladin, since 17 Dec 2026 for
Fury, Protection Warrior, Combat Rogue, the cat, the bear and Restoration Shaman (see Bot rotations): every spec of SPECS has one.
Since the rogue's, every member of the default raid is a runner (no model players left).

## Unholy Death Knight (deathknight:melee:unholy, 18 Dec 2026)

Built on branch worktree-agent-a893cdc28ace66611 (training-engine merged in): SpecDef (premade "unholy pve", Blood Presence), gear (T10
melee set, Shadowmourne 49623, Wowhead P4 jewellery in lowest versions), enhancements (the Frost DK's with Fallen Crusader on the
two-hander), KITS, ACTION_BARS (with the pet ghoul's Gnaw, Leap, Huddle), ROTATION_SPELLS, server/rotations/unholy-dk.json (Wowhead's
Scourge Strike variant, wowtbc.gg's pre-pull), charm row, Summon Gargoyle (src/engine/gargoyle.ts), Master of Ghouls' pet ghoul
(src/engine/petSummon.ts, PET_KINDS ghoul), Shadowmourne's procs (scripts/items.ts), Unholy Blight, Wandering Plague, Scourge Strike
(70890 with SI l.1661–1667's aura filter) and Butchery (scripts/deathknightUnholy.ts), Rage of Rivendare 7293 (damage.ts rageOfRivendare),
the positivity of 55271, 70890, 49222, 66803, 51206, 50163. Smoke run (tests/engine-spec-unholy.test.ts): the bot on the dummy casts its
strikes, Death Coil and the Gargoyle without an error, about 6.8k damage per second in the default raid; golden identical.

Unfinished:
- The guide's opener in Unholy Presence for the Gargoyle, then the swap to Blood Presence: the rotation stays in Blood Presence.
- Death and Decay is on in the rotation (Wowhead: "keep it down at all times"); its ground placement by a bot not checked in the browser.
- Not compared with the reference server: Butchery's runic power on a kill, Desolation, Night of the Dead on the pet ghoul; the Glyph of
  Scourge Strike's refresh (not in the premade) throws.
- Hit: the sheet's melee hit is 7.80 % against the 8 % cap (Draenei, no hit talents in the premade): a 0.2 % shortfall, items not swapped.
- Shadowmourne is item level 284 (the guide's and mod-playerbots' two-hander for this 2H premade), above the other premades' 251–271.

## Blood Death Knight (Valdris)

- **Death Pact 48743** (both DK specs) — not modelled — spec S2 "Not in S2"; all classes goal 17 Dec 2026. Army of the Dead 42650 and
  Raise Dead 46584 are built since 17 Dec 2026 on both DK kits and bars (src/engine/ghouls.ts; what is left: "The full-kits merge",
  Guardians). Dancing Rune Weapon 49028, Bone
  Shield 49222, Hungering Cold 49203 and Anti-Magic Zone 51052: neither premade has the talent (characters.json specs), so none is on a bar.
- **Chains of Ice 45524** (every DK spec) — built 25 Dec 2026 with its Frost Fever on a hit. Not modelled: the Frost Fever on an immune target and
  spell_dk_chains_of_ice_aura's periodic recovery of the snare (ChangeAmount of effect 0, DK l.418–463) — scripts/deathknight.ts — all
  classes goal 17 Dec 2026.
- **Anti-Magic Shell 48707** (every DK spec) — built 25 Dec 2026 (spell_dk.cpp l.1075–1131: the absorb, the runic power; it refuses new harmful
  magic, Unit.cpp l.9936–9957). Not modelled: the Cyclone immunity; a boss module's own debuffs do not ask it, so they still land on its bearer.
- **Mark of Blood 49005** — not modelled: spell_dk_mark_of_blood's proc on the marked boss heals its victim (DK l.2507–2525); a proc of a
  boss module unit's aura — scripts/deathknight.ts, procs.ts — all classes goal 17 Dec 2026.
- **Hysteria 49016** — not modelled: its PERIODIC_DUMMY tick, 1 % of the holder's maximum health as damage each second
  (HandlePeriodicDummyAuraTick SAE l.6008–6011) — cast.ts periodic ticks — all classes goal 17 Dec 2026.
- **Presences in the fight** — built 17 Dec 2026 (stance.ts setStance: the sheet's swap with spell_dk_presence's triggers). Not checked against
  a reference run: the rune cost, the 1 s category cooldown, the swing timer when the haste of Unholy Presence comes or goes.
- **Horn of Winter 57623 as his cast** — simplified (FIXED_SHARE on Valdris, `deathknight:tank`) — providers.ts FIXED_SHARE. Since
  17 Dec 2026 it yields to a runner Frost DK whose kit holds 57623 (raidBuffs.ts raidProvisions; the one-source test,
  tests/engine-dk-horn-of-winter.test.ts), so it is read only in a raid without one; Valdris himself does not cast it (not in
  `deathknight:tank`'s kit) — RT not-in-S2; spec S12 §S12c1; FNR "Fable's decision on Task 10".
- **Death Grip 49576** — not modelled — kit and an add-pickup rule — RT not-in-S2 [Fable, 24 Nov 2026]; NR "S2c2 end".
- **Hysteria as a playbook step** (the bot's) — not modelled (Hysteria itself above) — spec S5 §S5b ("later, as playbook steps").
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

The full bar (17 Dec 2026, KITS `mage:ranged`, tests/engine-priest-mage-bars.test.ts; the list from Wowhead's Fire Mage abilities guide and
mod-playerbots' FireMageStrategy/GenericMageStrategy) adds Frostfire Bolt (spell_mage_frostfire_bolt: Permafrost 68391 at every apply and
reapply, hooks.ts afterReapply), Flamestrike (the client's A[0] 16 for a ground spell), Combustion (spell_mage_combustion and _proc: the
stack 1 ms on, Queued.ifHolds; crits take the 3 charges), Ice Block, Counterspell, Remove Curse, Frost Nova, Cone of Cold, Arcane
Explosion, Fire Ward and Frost Ward (spell_mage_fire_frost_ward's spell power; a 0 % reflect rolls nothing, taken.ts), Ice Lance,
Frostbolt, Arcane Missiles (spell_mage_arcane_missiles: no T10 2P without Missile Barrage) and Arcane Blast. Not on it:
- **Mirror Image 55342** — built 17 Dec 2026 (src/engine/mirrorImage.ts; tests/engine-guardians.test.ts), on the kit and the bar (clicked
  last). In fire-mage.json since the same day (see Bot rotations, "Guardians in the rotations"). What is left out: "The full-kits
  merge", Guardians.
- **The mana gem (Mana Sapphire 33312, Replenish Mana 42987) and Conjure Mana Gem 42985** — the item's three charges are built since
  17 Dec 2026 (items.ts takeItems, Spell::TakeCastItem; the Arcane Mage carries one, see "Arcane Mage"); the Fire Mage carries none. The
  conjure's DUMMY 3 → 54409 CREATE_MANA_GEM (SE l.6597 EffectRechargeManaGem) is not built.
- **Blink 1953** — not built: SPELL_EFFECT_LEAP 29 at TARGET_DEST_CASTER_FRONT_LEAP 55 (the collision-checked destination).
- **Spellsteal 30449** — not built: SPELL_EFFECT_STEAL_BENEFICIAL_BUFF 126.
- **Polymorph 12826** — on the bar since the crowd control stage (17 Dec 2026): on a charmed player built (the confused walk, the fast
  regeneration); on Deathwhisper's cultists built (the confused walk, the 2 s regeneration block, the kept victim: "The crowd control on the
  cultists"); on another creature with an AI not built.
- **Invisibility 66** — not built: its threat drop 35009 (SPELL_EFFECT 125 at the caster's area) and the expiry's 32612 (SpellAuras.cpp
  l.1697–1701: MOD_INVISIBILITY, CombatStop).
- **Mana Shield 43020** — not built: MANA_SHIELD 97 (CalcAbsorbResist U l.2490–2545: the mana per point by EffectValueMultiplier, not exported).
- **Slow Fall 130** — not on the bar: its reagent Light Feather 17056 is not carried (specs.ts RAID_CARRY holds the healthstone only).
- **Focus Magic 54646** — not on the bar: a playbook provision (deferred, providers.ts); its cast at a chosen raider is not built.
- **Arcane Intellect / Arcane Brilliance** — not on the bar: the raid's fixed-share provision (providers.ts FIXED_SHARE); a cast `via` would
  move the share and the bots' fights.
- **Molten Armor / Mage Armor / Ice Armor as casts** — not on the bar: Molten Armor is the sheet's self buff (SPECS self); a swap is not built.
- **Ice Block's press while held** — its cancel (ActiveIconID 122, UseAction 0x80da80 → 0x802cb0) is not built; the 5 min cooldown refuses
  the press meanwhile.
- **Dragon's Breath, Blast Wave, Icy Veins, Presence of Mind** — not the premade's talents (characters.json specs).
- **Portals, teleports, Conjure Food/Water, Ritual of Refreshment, Amplify/Dampen Magic, Remove Curse's party use by the bots** — no
  training use.
- **The bot (fire-mage.json)** casts none of the new spells; its rotation is unchanged.
- **The T10 4P 70748 (Mirror Image's family mask)** — checked since Mirror Image is on the kit (17 Dec 2026): Quad Core 70747 at its cast
  (tests/engine-guardians.test.ts); its 18 % haste for 30 s is not compared against Rising Gods.
- **Torment the Weak 55340** — built 18 Dec 2026 (damage.ts pctDone, U l.8422–8426, HasAuraWithMechanic U l.5892–5907): the boss holds
  SLOW_ATTACK auras in the default raid (Frost Fever 55095's and Judgements of the Just 68055's effect 1, Effect Mechanic 8), so Almaamanar's
  Fireball, Pyroblast, Scorch, Fire Blast, Living Bomb and Frostfire Bolt deal the talent's +% from then on. It moved every golden run (the
  hashes are the owner's to rewrite; with it off, all 36 runs identical). Not checked against the reference server.
  (U l.8424–8428).
- **Molten Armor's damage proc 43044 (taken melee and spell hits)** — not checked — procs.ts — RT not-in-S1b.
- **Damage 3,000–4,500 per second against the plan's 5,500–7,500** — not checked against Rising Gods; Replenishment, the
  Bloodlust is still missing (the bots use the mana gem since 25 Dec 2026, below 65 %) — NR S1c "The mage's DPS".
- **The interrupt's and the crowd control's cancel of his cast** — not checked (no test of their own) — tests — NR S1c.
- **His cast bar on the training page** — not checked (not clearly seen) — browser — NR S1c "Not verified".
- **The −2.1 crit penalty against level 83** — not checked (n = 1000 cannot see 2 points; about 14k hits needed) —
  parity-spells — NR S1b2 "Known limits" (U l.9109–9116).
- **Ignite's 400 ms slots on the event clock** — simplified (phase 0; measured for one login only) — CasterState.eventOffset
  — RT S1b reviews; NR S1b2.
- **One Surging Power removal 0.67 s early** — not checked (unexplained, after `.aura` re-buffs) — NR S1b2 "Known limits".
- **Cast time by buff order** — simplified (the server's cast-speed field depends on apply/remove order; up to 1 ms) —
  damage.ts — NR S1a.

## Arcane Mage (`mage:ranged:arcane`, 17 Dec 2026)

The further spec under the Fire Mage's class and role (specs.ts specKey): mod-playerbots' "arcane pve" premade (PremadeSpecName.8.0),
Molten Armor, one Mana Sapphire carried. Kit and bar (specs.ts KITS, actionBar.ts ACTION_BARS): Arcane Blast, Arcane Missiles, Arcane
Barrage, Arcane Power, Presence of Mind, Icy Veins, Evocation, Replenish Mana, Mirror Image and the Fire Mage's utility. Built for it
(tests/engine-spec-arcane.test.ts): Missile Barrage (spell_mage_missile_barrage, _proc: Arcane Blast always passes the script, another spell
50 %), Arcane Missiles' T10 2P after a barrage channel (spell_mage_arcane_missiles, 70753), Arcane Potency (spell_mage_arcane_potency: 57529
or 57531 on Clearcasting's or Presence of Mind's spend), Reign of the Unliving (spell_item_toc25_caster_trinket_normal: three Motes of Flame
67713, then Pillar of Flame 67714 at the target) and the Mana Sapphire's three charges (items.ts takeItems). The bot: server/rotations/
arcane-mage.json (wowtbc.gg's Arcane Mage PvE guide, read 17 Dec 2026, and mod-playerbots' ArcaneMageStrategy); about 8,100 damage per
second on the dummy (seed 1, 110 s), not compared with anything. Not built or not checked:

- **Human in the HUD** — missing: the start page offers one spec per class and role; the Arcane bar exists (actionBar.ts) but no page
  picks it.
- **Rising Gods check** — missing: the bot's damage is not compared with Rising Gods logs.
- **Frostbolt 42842 and Cone of Cold 42931** — not on the kit. The premade's Frostbite 12496 (SPELL_AURA_ADD_TARGET_TRIGGER 109: 10 % per
  hit to cast 12494) is built since 18 Dec 2026 (cast.ts prepareHitTriggers and doTriggersOnSpellHit, Spell::PrepareTriggersExecutedOnHit
  S l.9214–9238, DoTriggersOnSpellHit l.3378–3409), so the two would work; they join the kit only where the guides put them (wowtbc.gg's
  Arcane guide names neither; mod-playerbots casts Frostbolt only at an arcane-immune target, none in the fights). Not decided.
- **Focus Magic 54646** — not on the bar: a playbook provision (providers.ts deferred), as the Fire Mage's.
- **Conjure Mana Gem 42985** — not built (see the Fire Mage); the gem is carried from the start, one per fight. With one gem of three
  charges the item's charges are kept per entry (Unit.itemCharges): two gems of one entry with more than one charge each throw.
- **Arcane Intellect, Blink, Slow Fall, Spellsteal, Invisibility, Mana Shield** — as the Fire Mage's.
- **Torment the Weak 55340** — built (see the Fire Mage): Frost Fever's and Judgements of the Just's SLOW_ATTACK on the boss trigger it.
- **Arcane Empowerment 31583** — its raid aura (+3 % damage, APPLY_AREA_AURA_RAID) is derived as a provision (providers.ts) but the
  Arcane Mage is in no default raid; not checked in a fight.
- **Missile Barrage with the T8 4P** — the proc script throws (spell_mage_missile_barrage_proc's T8 4P branch, MAGE l.1588–1600); no set
  of T8 is worn.
- **Conserve phase** — the rotation's "conserve" entry (Arcane Missiles at three stacks) is off: the guide names no mana level for
  switching from burn to conserve, mod-playerbots none either. The bot burns (Arcane Blast to four stacks, Missiles on a barrage) and
  refills with the gem (below 65 % mana, mod-playerbots' high mana) and Evocation (below 15 %, its low mana).
- **Gear sources** — Wowhead's Arcane Phase 4 best-in-slot and rotation pages render by script and could not be read, Icy Veins refused
  the fetch (403); the cloak and weapons are mod-playerbots' playerbots_bis_gear Arcane rows (Gear.ts), the cloak confirmed by Warcraft
  Tavern's list. The second ring and second trinket are the Fire Mage's (the Phase 4 rows name none).
- **Gems and enchants** — the Fire Mage's but for the main hand (Enchant Weapon - Mighty Spellpower for the one-hander); no Arcane enchant
  or gem guide was read.
- **Spell hit** — the sheet's 12.45 % (9.45 % from rating, Precision 3 %); Arcane Focus adds 3 % to the arcane spells: 15.45 % against
  the 17 % a level-83 boss needs, 1.55 % short. A raid's spell hit debuff (Misery, Improved Faerie Fire: 3 %) covers it; without one the
  items are kept (no sourced swap).

## Frost Mage (`mage:ranged:frost`, 17–18 Dec 2026)

The further spec under the Fire Mage's class and role (specs.ts specKey): mod-playerbots' "frost pve" premade (PremadeSpecName.8.2), Molten
Armor, the glyphed Water Elemental 37994 as its pet unit (specs.ts PET_KINDS waterElemental, pet.ts, petSheet.ts, petAI.ts petMeleeReach,
scripts/mageWaterElemental.ts). Kit and bar (specs.ts KITS, actionBar.ts ACTION_BARS): Frostbolt, Frostfire Bolt, Deep Freeze, Ice Lance,
Icy Veins, Cold Snap, Summon Water Elemental, Mirror Image, Blizzard, Ice Barrier and the Fire Mage's utility. Built for it:
- the frozen aura state (AURA_STATE_FROZEN 4, frozen.ts hasFrozenState: SpellInfo::LoadAuraState SI l.2044–2049, Unit::HasAuraState
  U l.7463–7487 with Fingers of Frost's ABILITY_IGNORE_AURASTATE 262): Deep Freeze's TargetAuraState (cast.ts, castable.ts), Shatter's crit
  (rolls.ts classScriptCrit, OVERRIDE_CLASS_SCRIPTS 849/910/911, U l.9014–9033), Ice Lance's ×3 (×4 with its glyph at a higher-level victim)
  and Torment the Weak (damage.ts pctDone, U l.8406–8426);
- Fingers of Frost (44544 adds and refreshes the two-charge 74396, SAU l.1479–1490, l.1703–1706; spell_mage_fingers_of_frost's
  PrepareProc and AfterEffectRemove, MAG l.966–1007; the new AuraScript prepareProc hook, procs.ts prepare), Brain Freeze
  (spell_mage_brain_freeze), Deep Freeze Immunity State 71761 as a mage class passive (specs.ts CLASS_PASSIVES; the Fire and Arcane Mage hold
  it too: SkillLineAbility row 21382) and its 71757 at a stun-immune creature (spell_mage_deep_freeze_immunity_state, MAG l.1620–1639),
  Cold Snap (MAG l.486–520), Ice Barrier (MAG l.628–707), Magic Absorption (MAG l.1398–1427), Improved Blizzard's Chilled and its Fingers of
  Frost roll (spell_mage_imp_blizzard, MAG l.1304–1346), the Glyph of Frostbolt's chill of duration 0 (auras.ts, SAU l.1453–1458);
- Summon Water Elemental 31687's DUMMY at TARGET_DEST_CASTER_FRONT 47 as a no-unit spell (cast.ts targetKind "summon"; its script at
  HANDLE_HIT).
The bot: server/rotations/frost-mage.json (Wowhead's Frost Mage rotation guide by Foolipe, updated 2 Mar 2023, and wowtbc.gg's Frost Mage
PvE guide, both read 17 Dec 2026; mod-playerbots' FrostMageStrategy agrees on the order). No new rotation conditions. Not built or not
checked:

- **Human in the HUD** — missing: the start page lists the spec (startCharacters.ts) but no fight with it has been played by hand.
- **Rising Gods check** — missing: the bot's damage is not compared with Rising Gods logs. No dummy run of the bot was measured.
- **Frostbite (11071, 12496, 12497)** — the premade has no point in it (PremadeSpecName.8.2's talent string), so Frostbolt roots nothing; the ADD_TARGET_TRIGGER
  it would need is not built (see the Arcane Mage). With no Frostbite and the Glyph of Frostbolt (no chill) only Fingers of Frost freezes
  for Shatter, Deep Freeze and Ice Lance; a boss is immune to the freeze effects anyway (its mechanic immunity), so Deep Freeze on a boss
  deals 71757 through Deep Freeze Immunity State.
- **Torment the Weak 55340** — built (damage.ts): the boss's Frost Fever and Judgements of the Just (SLOW_ATTACK effect mechanic) trigger it
  for Frostbolt, Frostfire Bolt and Fire Blast; the glyph removes Frostbolt's own chill.
- **The 45 s Water Elemental 70907 (guardian 510)** — not built: the script throws without the Glyph of Eternal Water 70937, which the premade
  holds. Not in characters.json either.
- **No resummon in the rotation** — the elemental starts out (SpecDef pet); after its death the bot does not cast 31687 again: no pet
  condition exists in rotation.ts, and the brief allows new conditions only in a separate block (none added).
- **Charred Twilight Scale 54572** — its proc 75465 and Twilight Flames 75466 are checked for positivity (procs.ts) but the proc's damage
  in a fight is not checked.
- **Blizzard** — on the kit; the rotation does not cast it (single target). Its persistent area, Chilled ranks and Improved Blizzard's Fingers
  of Frost roll are not checked in a fight.
- **Icy Veins' pushback immunity and Cold Snap's reset in a fight** — built from the scripts, not checked in a fight.
- **SpellVisual** — the Glyph of Frostbolt's check reads SpellVisual 13 of Frostbolt 42842 from a fixed set (auras.ts FROSTBOLT_VISUAL_13):
  Spell.dbc field 131 is not exported; another rank under the glyph throws.
- **Gear sources** — Wowhead's "Frost Mage DPS Phase 4 Best in Slot Gear" (Foolipe, updated 5 Jan 2024) and its gems and enchants page
  (updated 29 May 2023), each first row in its lowest version (Gear.ts, enhancements.json).
- **Spell hit** — the sheet's 12.45 % (gear 248 rating = 9.45 %, Precision 3 %): 1.55 % short of 14 % with a raid's 3 % spell hit debuff,
  4.55 % short of the 17 % a level-83 boss needs without one. The items are kept (no sourced swap).
- **Tests** — the owner's "weniger tests, mehr entwickeln" (17 Dec 2026): only the pet's tests (tests/engine-spec-frost-mage-pet.test.ts) and
  a kit smoke check; no spec test of the rotation or the talents.

## Restoration Druid (Khaonan)

- **Rebirth 48477** — built 23 Dec 2026 for every druid spec (spells/resurrect.ts, bots.ts comeBack, ownRules.ts "fallen"; tests/engine-resurrect.test.ts).
  Left:
  - The offer's 60 s timeout and the line of sight to the dead.
  - A raised druid, priest, warrior or Death Knight stands in the form or stance he died in; on the server the form goes at death (RemoveAllAurasOnDeath) and
    he casts it again. The same as with a Soulstone or Reincarnation before.
  - The bots use no Soulstone (mod-playerbots GenericWarlockNonCombatStrategy.cpp l.92; seen in 2 of 6 kills at 25H on Rising Gods).
  - The rule is in Lady Deathwhisper's playbook only; Marrowgar's and Saurfang's have none (used in 3 and 2 of 6 kills at 25H on Rising Gods).
  - No AzerothCore reference run.
- **Abolish Poison 2893** — in every druid's kit since 17 Dec 2026; no bot casts it (server/rotations unchanged).
- **Nature's Grasp 53312, Thorns 53307, Hibernate 18658, Mark/Gift of the Wild 48469/48470** — left out of the bars: no training use in
  ICC (no attackers to root, no beast or dragonkin to sleep; the Wild and Thorns come from the raid buffs before the pull, raidBuffs.ts) —
  all classes goal 17 Dec 2026.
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

- **The full kit** (17 Dec 2026; tests/engine-paladin-kit.test.ts): Divine Shield, Hammer of Justice, Avenging Wrath, the Hands of
  Protection, Freedom, Sacrifice and Salvation, Cleanse, the seals of Righteousness, Justice, Light and Wisdom, Turn Evil are in the kit
  and on the bar's clicked rows (actionBar.ts). A seal cast takes the sheet's Seal of Vengeance off (charmAi.ts: the sheet remade
  `without` it, U l.4731–4752); a held seal replaces another (stacking.ts). Hand of Salvation's threat cut 53055 lands on the holder's
  attackers through the area target 22/16 (cast.ts atDestArea). Not checked in the browser or in a boss fight.
- **Reckoning; Divine Intervention, Redemption; the blessings and auras as casts** — not modelled — KITS `paladin:tank` — spec S6
  "Not in S6" [Fable, 5 Dec 2026, answer 7]; RT not-in-S6. Blessings and auras stay the raid's provisions (providers.ts FIXED_SHARE).
- **Righteous Fury's recast** — not in the kit (a sheet self buff all fight).
- **Turn Evil and Repentance at a creature of the right type** — the client and the server refuse them at the dummy (its type 9,
  SPELL_FAILED_BAD_TARGETS); the hit on an undead or a humanoid (fear, incapacitate) is not tested.
- **Seal of Command and its cleave** — built 18 Dec 2026 (scripts/paladin.ts; PAL l.178–246, l.996–1010, l.1023–1040) and on the
  Retribution kit and bar, but not in the Protection rotation or kit and not checked in a fight.
- **A paladin interrupt** (Deathwhisper's interrupt rule names the off-tank slot) — not modelled — bots.ts INTERRUPT —
  spec S6 "Not in S6".
- **Seal of Wisdom at low mana** — not modelled — prot-paladin.json — spec S6 [Fable, answer 8].
- **Seal of Corruption; T5 holy 2P, Glyph of Divinity, T8 holy 4P** — not modelled (branches throw) — RT not-in-S6. Holy and
  Retribution are manual starters now (below).
- **The guide's Hands before the rotation and the Indestructible Potion before the pull** — not modelled (rotation notes
  only) — spec S6 "Not in S6", "The rotation's guide".
- **Divine Sacrifice's split of a magic school's damage** — simplified since 24 Dec 2026 (the paladin's part ignores his resistances, as every
  boss's spell does; until then a rule was refused in a fight with magic damage) — divineSacrifice.ts, absorb.ts — RT S6a; plan S6c1 (U l.2357).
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

## Retribution and Holy Paladin (manual starters, 11 Dec 2026)

- **Retribution** (tests/training-ret-paladin.test.ts; the premade's talents and glyphs; the human plays the melee slot). Built:
  Crusader Strike, Divine Storm (spell_pal_divine_storm: 25 % of its damage as a raid heal over up to 3 targets, _dummy, the
  cooldown reset of the T7/Libram procs), the judgements of Light and Wisdom with Seal of Vengeance (its stacks, expertise through
  character/held.ts), Judgements of the Wise (25 % of the base mana, EffectEnergize's case; Replenishment, spell_gen_replenishment),
  Exorcism, Consecration, Hammer of Wrath, Avenging Wrath with Sanctified Wrath 57318 (its MOD_IGNORE_TARGET_RESIST_MODIFIERS in the
  taken step of spells and melee, melee.ts ignoreTargetResistModifiers), Divine Plea, Hammer of Justice, Divine Shield, Flash of Light
  (Sheath of Light's HoT, The Art of War), Sacred Shield, Lay on Hands, Righteous Vengeance's DoT (castDelayedWithPeriodicAmount),
  Sanctified Retribution's aura (providers.ts, needs any of the paladin's auras), the Tiny Abomination in a Jar's motes.
  The full kit (17 Dec 2026; tests/engine-paladin-kit.test.ts): Seal of Righteousness (spell_pal_seal_of_righteousness, PAL l.1187–1236:
  the weapon's speed × (2.2 % AP + 4.4 % holy power), twice for a judgement with Judgements of the Just, the judgement 20187), the seals of
  Justice, Light (its heal 20167 with spell_bonus_data's AP share, heal.ts) and Wisdom, Judgement of Justice, Divine Protection, the
  Hands of Protection, Freedom, Sacrifice and Salvation (spell_pal_hand_of_salvation), Cleanse, Repentance, Turn Evil (the client's
  creature type test, clientTargets.ts clientCreatureType, Wow.exe 0x71f300).
  Missing:
  - **Seal of Command** (18 Dec 2026, unchecked: no smoke test, golden not run, not seen in the browser) — built:
    spell_pal_seal_of_command_aura's CheckProc/HandleProc (PAL l.182–218: icon 3025 refused; 3 targets, 1 for flags[1] 0x60000; 20424
    not triggered, with the aura effect), the 20424 FilterTargets on the chain (l.231–246: MaxAffectedTargets 1 clears the jumps;
    cast.ts effectTargets "chain" now runs OnObjectAreaTargetSelect with ctx.maxAffectedTargets from TriggerOptions.maxTargets),
    Judgements of the Just's cleave (l.996–1010, castTriggered 20424 with 3 targets), spell_pal_judgement_of_command (20425 DUMMY →
    20467, l.1023–1040). The judgement script's silent fallback to 54158 for a seal whose EFFECT_2 judgement is not exported is now an
    error. On the Retribution kit and bar (Warcraft Tavern's Retribution guide, cleave); the rotation keeps Seal of Vengeance. Not
    checked: the chain's jump order and range against AzerothCore's, 20467's WEAPON_DAMAGE + 24% WEAPON_PERCENT_DAMAGE in the runner,
    the proc's phase and spell-type masks (spell_proc 20375) against the runner's proc table.
  - **Seal of Righteousness with Libram of Valiance's icon 2025 or a holy MOD_DAMAGE_TAKEN on the target** — an error where met
    (scripts/paladin.ts).
  - **Divine Intervention, Redemption, the blessings and auras as casts** — not in the kits (out-of-fight or the raid's provisions).
  - **MOD_TARGET_ABSORB_SCHOOL (Sanctified Wrath's absorb bypass) against a victim with a SCHOOL_ABSORB aura** — an error (absorb.ts);
    the dummy holds none.
- **Holy** (tests/training-holy-paladin.test.ts; the human plays the healer slot). Built: Holy Light, Flash of Light, Holy Shock
  (spell_pal_holy_shock: heal or damage by the target, the facing refusal "Ziel nicht vor dir"), Beacon of Light (spell_pal_beacon_of_light's
  tick by the beacon itself, Light's Beacon over the raid in 60 yd, spell_pal_light_s_beacon's copies 53652/53653/53654 of the heal
  before the taken modifiers: HealInfo's healBeforeTaken from TargetInfo::damageBeforeTakenMods), Sacred Shield, Divine Favor, Divine
  Illumination, Seal of Wisdom (spell_pal_seal_of_light's CheckProc), the judgements of Light and Wisdom with Judgements of the Pure
  (MELEE_SLOW 193: attack and cast speed, swing.ts and damage.ts castSpeedOf), Cleanse, Divine Plea, Hand of Protection, Hand of
  Sacrifice (its Divine Sacrifice refusal), Hand of Freedom, Divine Shield, Lay on Hands (Improved Lay on Hands' armour). Procs:
  Illumination (30 % of the base cost), Infusion of Light (and its Flash of Light HoT 66922 on a Sacred Shield holder), Light's Grace,
  the Glyph of Holy Light's area heal (spell_pal_glyph_of_holy_light), Soul Preserver, the T10 Holy 4P.
  The full kit (17 Dec 2026): Avenging Wrath, Divine Protection, Hammer of Justice, Hand of Salvation, Seal of Light, Judgement of
  Justice, Divine Sacrifice, Turn Evil, Holy Wrath.
  Missing:
  - **Aura Mastery** — not in the kit: its 64364 is an area aura on the holders of the paladin's own Concentration Aura, which the
    raid's received auras do not model; for the same reason Improved Concentration Aura's 63510 reaches no one.
  - **Beacon of Light's copy of Lay on Hands and of a HoT tick** — built as AzerothCore writes them, not checked in a test.
  - No bot rotation, no boss fight played; the browser check is the dummy.

## Shadow Priest (manual starter, 11 Dec 2026)

tests/training-shadow-priest.test.ts; the premade's talents and glyphs (priest:ranged); the human plays the ranged slot. Built:
Vampiric Touch (spell_pri_vampiric_touch: the dispel backfire 64085, Replenishment on Mind Blast), Devouring Plague (PERIODIC_LEECH 53,
cast.ts leechTick after HandlePeriodicHealthLeechAuraTick: the caster's heal by EffectValueMultiplier, no spell power on it),
Shadow Word: Pain, Mind Blast, Mind Flay (PERIODIC_TRIGGER_SPELL_WITH_VALUE 227: its 58381 at the channel target with the aura's
amount; our auras.ts had named 227 FROM_CLIENT, which is 48), Shadow Word: Death, Mind Sear (spell_pri_mind_sear: the channel target
left out of its area; a channel's area hook in cast.ts enemyAreaAtChannel), Vampiric Embrace (15290: the party at
TARGET_UNIT_CASTER_AREA_PARTY and the priest at TARGET_UNIT_CASTER, each effect its own list), Dispersion (MOD_PACIFY_SILENCE 60),
Fade (MOD_TOTAL_THREAT 103: the threat references' temporary modifier, combat.ts threatValue and updateMyTempModifiers), Power Word:
Shield; Improved Devouring Plague (specificMods.ts, SAU l.1534–1547: 63675 and its heal 75999 at every apply and reapply). Procs:
Misery (spell_gen_proc_on_victim), Pain and Suffering's refresh, Improved Spirit Tap, Spirit Tap (MOD_MANA_REGEN_INTERRUPT
134 held: runner.ts regenerate with the sheet's manaRegenParts), Improved Shadowform (its two scripts on 47570, whose order cannot be
seen: procs.ts ORDER_FREE_PREVENTS), Shadowy Insight; Shadow Weaving 15332 (SPELL_AURA_ADD_TARGET_TRIGGER 109, built 18 Dec 2026:
its 15258 stacks on the priest from Mind Blast, Shadow Word: Pain, Vampiric Touch, Devouring Plague, Shadow Word: Death and each Mind
Flay and Mind Sear tick, cast.ts doTriggersOnSpellHit; before that date it never landed).
Missing:
- **The full bar (17 Dec 2026)** adds Psychic Scream (a fear landing on a module creature is an error naming it, auras.ts; the bosses are
  immune), Fear Ward, Dispel Magic, Abolish Disease and Inner Fire (Wowhead's Shadow Priest abilities guide; mod-playerbots'
  ShadowPriestStrategy). A fear on a pet (a charmed priest's scream at a hunter's wolf) makes it flee since
  22 Dec 2026.
- **Shadowfiend 34433** — built 17 Dec 2026 (src/engine/guardians.ts; tests/engine-guardians.test.ts), on the Shadow and Discipline
  kits and bars; in shadow-priest.json since the same day (Bot rotations, "Guardians in the rotations"), in disc-priest.json at 45 %
  mana since the same day (Discipline Priest). See "The full-kits merge", Guardians.
- **Hymn of Hope, Divine Hymn, Holy Nova, Smite, the other heals** — not on the bar (Shadowform refuses them: StancesNot FORM_SHADOW,
  SpellInfo::CheckShapeshift SI l.1468–1520). Leaving Shadowform is built (17 Dec 2026, the toggles: Shadowform 15473 on the bar, a
  stance of the sheet, stance.ts; Flash Heal 48071 and Renew 48068 on the bar, whose press in the form cancels it by autoUnshift); the
  rest can join the same way.
- **Shackle Undead 10955** — on the bar since the crowd control stage (17 Dec 2026): TargetCreatureType 32 against the units' creature
  types; the trained undead (the bosses, the risen cultists) are immune to MECHANIC_SHACKLE, so it lands on none of them.
- **Mass Dispel 32375** — not built: its negative E64 at TARGET_UNIT_DEST_AREA_ENEMY 16 and the 32592/39897 dispels of the area.
- **Power Word: Fortitude, Divine Spirit, Shadow Protection and their Prayers** — not on the bar: the raid's fixed-share provisions
  (providers.ts FIXED_SHARE); a cast `via` would move the share. Shadow Protection's MOD_RESISTANCE_EXCLUSIVE 143 is not built either.
- **Silence, Psychic Horror** — not the premade's talents. **Mind Control, Mind Soothe, Mind Vision, Levitate, Resurrection** — no training
  use.
- **A health leech's killing tick** — built as AzerothCore writes it (ModifyDamage adds damage − health), not checked in a test.
- **The pacified melee under Dispersion** — not met: a caster runner does not swing.
- No bot rotation, no boss fight played; the browser check is the dummy.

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
- **The full bar (17 Dec 2026)**: Fear Ward, Psychic Scream, Fade, Holy Nova and the healer's damage spells (Smite, Holy Fire, SW:Pain,
  Mind Blast, SW:Death, Devouring Plague, Mind Sear) are on her bar, clicked (actionBar.ts; Wowhead's Discipline abilities guide,
  mod-playerbots' DiscPriestStrategy). Her bot (disc-priest.json) casts none of them.
- **Mass Dispel, Mind Control, Resurrection, Lesser Heal, Heal** — not on the bar (Mass Dispel as the Shadow Priest's; the rest no
  training use or lower ranks). Shackle Undead is on it since the crowd control stage.
- **Fortitude, Spirit and Shadow Protection as casts** — simplified (FIXED_SHARE 48074, 48162, 48170) — providers.ts —
  spec S7 "Not in S7".
- **The Shadowfiend 34433 and its glyph** — the human's since 17 Dec 2026 (the Discipline bar; guardians.ts); the bot's since the same
  day [Fable]: disc-priest.json casts it below 45 % mana at the boss (Wowhead's Discipline guide: "whenever you are at 45% mana or
  below"; mod-playerbots' 40 %, GenericPriestStrategy.cpp l.29–33, playerbots.conf.dist l.450, only where no guide says). A healer's aim
  names no enemy, so the entry's target is the new `boss` (rotation.ts ENTRY_TARGETS; casters.ts targetOf: the living boss).
  tests/engine-rotation-cast-since.test.ts. Measured (Rising Gods profile): Saurfang 10N seeds 1–5 it never fires (lowest mana 56.3 /
  78.8 / 65.0 / 70.3 / 51.8 %, unchanged); Deathwhisper 10H seeds 1 and 42, lowest mana 0.0 → 21.0 % and 1.1 → 43.6 % (seed 1 twice,
  Mana Leech 9.3k), seed 7 43.8 % with it (without it seed 7 threw "a silence on Wolf (a pet's casts) is not built", Deathwhisper's
  charm area: a charmed rogue's Improved Kick at the hunter's wolf, built 20 Dec 2026). Not checked in the browser; no AzerothCore reference run.
- **Stalorent's mana at Saurfang 10N, checked 17 Dec 2026: no engine error** (Rising Gods profile, seeds 1–5, 143–153 s). Costs as
  AzerothCore's CalcPowerCost (SpellInfo.cpp l.2847–2911; damage.ts powerCostOf) from base mana 3863: Power Word: Shield 23 % = 888 ×
  (1 − Mental Agility 10 % − Soul Warding 15 %) = 666, Penance 16 % = 618, Prayer of Mending 15 % × 0.9 = 521, Flash Heal 18 % × 0.75
  (Improved Flash Heal, Glyph) = 521, Binding Heal 27 % = 1043. Regeneration as Player::UpdateManaRegen (StatSystem.cpp l.939–971;
  sheet.ts l.834–841, runner.ts regenerate): 460 mp5 casting, 875 resting, under the five-second rule 91–98 % of the fight. Rapture as
  SpellAuras.cpp l.1773–1832 (2.5 % of 30898 = 772, 12 s cooldown). She casts 13.7–17.0k mana a minute (PW:S 6.9–12.2, Penance 6.0–6.9,
  PoM 5.8–6.1, Flash Heal 2.0–4.6 a minute) and receives 7.7–14.2k a fight (Revitalize 4.3–7.1k, Rapture 2.3–4.6k + 0–1.2k, the meta
  gem's Mana Restore 55382 1.2–2.4k). Rising Gods: the committed fixtures (tests/fixtures/uwu) hold only tank auras; data/uwu-cache's per-player
  casts hold one Discipline Priest at 10N Saurfang (Kiitos, 136.5 s): PW:S 14.5, Flash Heal 2.6, PoM 2.2, Penance about 3.5 a minute,
  Hymn of Hope at 104 s, Shadowfiend at 125 s, a Runic Mana Potion; about 14.6k a minute at our costs, the same as ours. Combat logs carry
  no power values, so his pool (ours 30.9k) cannot be compared: one player, not a pattern. The high floor is the pool, Revitalize and
  the short fight, not a cost or regeneration error.
- **Pre-pull shields, PoM and Penance** — not modelled — spec S7 [Fable, Q7]. The mechanism exists since 17 Dec 2026 (rotation.ts
  Entry.prePull, at a friend only: PW:S and PoM fit, Penance at the tank too); disc-priest.json does not use it yet, and the guide's
  section names no seconds before the pull (each entry needs them).
- **Holy and Shadow; Circle of Healing, Lightwell, Guardian Spirit** — not modelled (not the Discipline premade's talents) — spec S7 "Not in S7". Circle of Healing and Guardian Spirit are built since 17 Dec 2026 for the Holy Priest (see Holy Priest); Lightwell is not.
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

## Holy Priest (spec key priest:healer:holy, 17 Dec 2026)

mod-playerbots' "holy pve" premade (PremadeSpecName.5.1); the kit, bar and gear in specs.ts KITS, actionBar.ts, Gear.ts; the bot
server/rotations/holy-priest.json (Wowhead's Holy rotation guide, updated 2023-08-12, read 17 Dec 2026); tests/engine-spec-holy.test.ts.
Built for it (each with the AzerothCore lines in its comment): Circle of Healing's target filter (spell_pri_circle_of_healing),
Guardian Spirit (spell_pri_guardian_spirit, the heal 48153), Empowered Renew (spell_pri_renew's branch, 63544), Test of Faith's class
scripts 21/6935/6918 and the T9 4P case of 63544 in SpellPctHealingModsDone (heal.ts), Holy Concentration's held MOD_POWER_REGEN_PERCENT
of mana (runner.ts manaAdd), Val'anyr (spell_item_valanyr_hammer_of_ancient_kings, spell_item_blessing_of_ancient_kings, 64413),
Spirit of Redemption 20711 (spells/spiritOfRedemption.ts, 18 Dec 2026: Unit::Kill U l.13786–13831, 27827 with its form 32, 27792, 27795,
62371; a player's DAMAGE_IMMUNITY in immunity.ts, MOD_UNATTACKABLE as an offline threat reference in combat.ts).

- **Spirit of Redemption, the open points** — built and tested in the lab and on the dummy (tests/engine-spec-holy.test.ts), not in a
  boss fight and not against the reference server. In the spirit she casts only the spells whose Stances hold form 32 (her heals); the
  bot's other entries (dispels, Power Word: Shield, Hymn of Hope, Inner Focus, Shadowfiend) are refused and skipped, as AzerothCore's
  CheckShapeshift refuses them. The boss modules leave her out of their area spells, aggro and threat-list targets (combat.ts
  isUnattackable); their map-player lists keep her as AzerothCore's do (Bone Spike Graveyard, Dominate Mind, a Shade's target), whose
  damage her 62371 makes immune: what such a spell does to the spirit besides its damage is unchecked. The run's wipe check
  (world.ts outcome) counts the spirit as alive, AzerothCore's alive count leaves her out (Map::GetPlayersCountExceptGMs(true), Map.cpp
  l.1879; no caller in the fights): a raid whose last living member is the spirit wipes 15 s later here. A boss module's auras on her
  (no `since`) stay through the spirit as through a death (combat.ts removeAllAurasOnDeath). WATER_BREATHING 82 is held and inert (no
  breath timer).
- **Out of the kit** — Desperate Prayer 48173 and Lightwell 48087 (neither is a talent of the premade; the guide too says Lightwell is
  rarely used), Mass Dispel and the single-target raid buffs (as the Discipline Priest's). Fortitude, Spirit and Shadow Protection stay
  FIXED_SHARE (providers.ts), as hers.
- **Spell hit 2.75 %** (46 rating, 1.75 %, and the Draenei's Heroic Presence 1 %) against the 17 % spell cap: 14.25 % short. Only her
  damage spells can miss; the guide asks for no hit. No item swapped for it.
- **Gear** — the neck is the first throughput row (Blood Queen's Crimson Choker): the guide's two "Best - Utility" necks above it (Eye
  of the Night 24116, Chain of the Twilight Owl 24121) give the party spell power or crit, a provision not built. Glowing Twilight
  Scale's use 75490 is not built (its 190 spell power is). Val'anyr has one version in item_template; the other items are each list's
  first row in its lowest version (Gear.ts).
- **Human in the HUD** — the bar exists (ACTION_BARS) and the spec is in HUMAN_SPECS, but the start page has no spec choice: a human
  cannot pick it yet; not played in the browser.
- **Bot rotation** — not run against Rising Gods logs and not judged by the training monitor; mod-playerbots' save-mana gate
  is modelled as the Discipline Priest's (two health tiers), not its estAmount test. No casts before the pull (Prayer of Mending,
  Renew on the tanks in the guide).

## Marksmanship Hunter (Ocnan)

- **The full bar (17 Dec 2026)** — built for the human hunter (KITS, actionBar.ts; tests/engine-hun-traps.test.ts, engine-hun-kit):
  Wing Clip, Concussive Shot, Distracting Shot, Tranquilizing Shot, Mend Pet (spell_hun_check_pet_los; the Glyph of Mend Pet's happiness
  57894, cast.ts energizeHappinessPct: the always happy wolf gains nothing), Aspect of the Cheetah, **Freezing Trap 14311 and Immolation
  Trap 49056** (spells/traps.ts: the object before the hunter, arming with startDelay in combat, the nearest unit within the diameter,
  the spell cast for the owner, trap type 1's delete, the 30 s respawn timer). Not checked against a reference run; the bots' rotation
  names none of them. Simplified [I]: one object update per world step, its first a step after the summon; the trap's cast is the
  owner's own triggered cast with the object's place (cast.ts castFromObject; no GameObject unit); line of sight always (flat ground);
  the respawn timer in ms, not whole seconds.
- **Explosive Trap 49067 and Frost Trap 13809 (17 Dec 2026)** — built, on KITS and the hunter bar (tests/engine-traps.test.ts): the
  trap's spell cast by the object (cast.ts castFromObject: m_caster the GameObject, m_originalCaster the hunter, S l.608–680, GO
  l.836–914). Explosive Trap Effect 49065: its impact at TARGET_SRC_CASTER 22 / 15 around the object (no target reach and no leeway
  from a GameObject caster, S l.9503–9519, O l.1791–1793), its value without a unit caster (SI l.409–448: no per-level), the done bonus
  by the hunter (SE l.677–684), MAGIC damage class (SIC l.670–681, tools/character-data.ts CORRECTIONS), and its burning ground (the
  hunter's dynamic object at 28, SE l.1937–1971). Frost Trap 63487: 67035 at the unit that set it off (6), 13810 at the object (18):
  one dynamic object for its three persistent-area effects (area.ts: MOD_DECREASE_SPEED and MOD_CRIT_CHANCE_FOR_CASTER held by the
  units inside as `dynamic` aura entries, SA l.3013–3071; the PERIODIC_TRIGGER_SPELL's Dummy Trigger 18350 every 2 s, which has no
  handler in AzerothCore: cast.ts DUMMY_NO_EFFECT). One trap per category: the shared cooldown of categories 411 and 1250 (cast.ts
  shareCategoryCooldown, P l.11198–11240). Traps are laid at the hunter's feet (TARGET_DEST_CASTER_FRONT 47, as Freezing Trap): no
  ground cursor, so no Wow.exe trace was needed. The rotation names no trap (server/rotations/marksmanship-hunter.json's note: the
  guide's Explosive Trap is thrown with Trap Launcher, which 3.3.5a's Spell.dbc does not hold; the bots keep their range).
  Not checked: a reference run, Rising Gods, the browser. Simplified or not built:
  - **The immunity of a unit inside a persistent area** (Aura::UpdateTargetMap SA l.596–700) is asked only for areas whose effects are
    held (Frost Trap's); the older areas (Death and Decay, Consecration, Volley, Blizzard, Explosive Trap's burning ground) keep their
    behaviour, so the golden runs do not move. [I]
  - **Procs of a spell cast by a trap object** — simplified [I]: the object is no unit here; its spells are the hunter's triggered
    casts with the object's place and value rules (cast.ts castFromObject), so the hunter's triggered-cast proc rules apply.
  - **Lock and Load, Entrapment, T.N.T., Trap Mastery, Resourcefulness** — not the Marksmanship premade's talents; Lock and Load built
    for the Survival Hunter (17 Dec 2026, below); Entrapment not built.
  - **movement.ts** reads a `dynamic` aura entry's held MOD_DECREASE_SPEED (one guarded line in pace and walkPace): merge attention
    with the crowd control stage, which owns movement.ts.
  - **The Saurfang trap rule** (bots.ts layTrap/traps, director.ts) still lays its own model of Frost Trap (a 2 yd trigger, a 10 yd
    slow on `aura.speed`, the bot's trapReady) with a model Disengage, not the runner's cast of 13809 and 781. Moving it onto the trap
    object changes the Saurfang runs and their seeds (tests/engine-saurfang.test.ts "his beasts"); left for its own stage.
- **Left out of the bar (17 Dec 2026)**, no training use on the trained fights or not the premade's: Raptor Strike and Mongoose Bite
  (the hunter's melee swing and the dodge state are not built), Flare (no stealthed enemies), Scare Beast (no beasts in the trained
  fights' scope), Master's Call 53271 (the pet's charge 54216 and the freedom auras; low use), Aspects of the Hawk, Pack, Wild and
  Monkey (Dragonhawk covers the raid's play), Call Pet, Revive Pet, Dismiss Pet (the pet's lifecycle), Snake Trap, Freezing Arrow,
  Trueshot Aura (the raid's provision, providers.ts), Scatter Shot (not the premade's talent), Track Humanoids and the other trackings.
- **Pet bar and pet frame** (18 Dec 2026; training/petBar.ts, Hud.ts, inputs.ts; engine petAI.ts petCommand, petSetReact,
  petToggleAutocast) — built, for every pet kind: the frame (CreatureFamily.dbc's name and icon, health, focus or mana or energy) under the
  player frame, hidden without a live pet; the bar Attack, Follow, Stay, the pet's spells, Aggressive, Defensive, Passive (CharmInfo::
  InitPetActionBar's order), a right click toggles autocast (Pet::ToggleAutocast). Checked by tests/training-hud-pet.test.ts only: the
  preview servers serve the main checkout, so the branch was **not seen in the browser** — missing. Simplified or missing:
  - the bar holds every built non-passive pet spell, not the client's four slots [I]; Cower 1742 (spell_hun_cower) and Growl 61676 (its
    positivity unchecked) are left off the bar, their casts not built; the Felhunter's Fel Intelligence 57567 likewise;
  - Aggressive is dim for the wolf: a tamed wolf's creature entry (detection_range 20, 18, 10 or 2 by the wolf) is not one value — open
    question for Fable; the Felhunter's and the Imp's are read (18);
  - the pet's name is its family's (CreatureFamily.dbc: "Wolf", "Teufelsjäger"), not a hunter pet's own or a demon's generated name [I];
  - not built: the owner's pacify check on Attack, ClearInPetCombat, the pet's sounds, the client's IsPetAttackActive (read as the server's
    IsCommandAttack), PetStopAttack and Dismiss, keyboard bindings (BONUSACTIONBUTTON), the AutoCastable/shine textures (drawn in CSS),
    the client's dead-pet frame, the pet's auras on its frame, SMSG_PET_CAST_FAILED's error line.
  - Open for the owner: the warlock's Spell Lock and Devour Magic are both on her own bar (clicked, Fable 10 Dec 2026) and on the pet bar.
- **A disarm landing on a non-immune unit** (the training dummy 31146: Scorpid Sting plus Chimera Shot) — not built (throws) —
  **an S8c2 prerequisite** [Fable]: build it or refuse it cleanly before the human hunter ships — scripts/hunter.ts.
- **Feign Death's feigned-state readers; a charmed raid member's cast at him is not interrupted (a creature's is, 20 Dec 2026); Disengage on a floor with height (flat model);
  the deflect in hit rolls (a boss hit at a deflecting hunter throws); Viper Sting at
  a creature whose mana the fight does not keep; Scorpid Sting's hit at model victims; runner rules for these spells** — not
  modelled / simplified — feignDeath.ts, melee.ts, scripts/hunter.ts — HNR "S8a2 Tasks 14–18" Gaps.
- **Monkey Speed 60798** — inert as AzerothCore is written (proc chance 0 in spell_proc and the DBC, SM l.2124–2125).
- **Call Pet 883 and Revive Pet 982** (with CastPetAuras; by S8c2) — not modelled — KITS, pet.ts, scripts/hunterPet.ts — PET l.676,
  l.2388–2408 [Fable]. Mend Pet and its glyph are built (17 Dec 2026, above).
- **Furious Howl at model party members** — not modelled (none until S8c1) — providers.ts / received.ts — SSN -24604.
- **Procs per minute with a ranged attack time for a caster without a ranged weapon** (a paladin's JoW/JoL met by a
  hunter's shot) — not modelled — melee.ts, swing.ts, sheet.ts — SA l.2406–2413; P l.7180–7189.
- **A creature's silence on a player (a boss silencing a player); a silence on a pet off the runner** — not modelled (errors; a player's
  silence on a player or on a runner pet is built, 20 Dec 2026) — creature.ts silenceApplied — SAE l.3167–3194 [Fable, 7 Dec 2026, silence bound 6].
- **A silence of a held next-melee spell or of an auto-repeat spell** — not modelled (errors; Auto Shot is PreventionType PACIFY
  and never meets one) — creature.ts silenceApplied — S l.7222–7223.
- **Misdirection at a model party member; two redirects at once** — not modelled (an error) — combat.ts addThreat — TM
  l.947–963. **The engage ignores redirects; its threat modifiers unchanged** — simplified [I] — combat.ts ENGAGE.
- **Volley's area aura has no effect (DUMMY); a lost channel keeps the dynamic object to its duration** — simplified —
  area.ts — S l.3886–3891.
- **A pet's resistances, flags_extra, 61017 immunity; pets in the heal pool; Predatory Instincts' AoE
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
  S8a2 Task 17 to the charmed-runners stage / S8c1 (the charm tables exist since the charmed runners, commit befcbc9; his row
  there is not checked) — spec S8 [Fable, correction 7].
- **Captures: Auto Shot timing, ranged speed, the pet, Misdirection, Kill Command, Chimera, Piercing Shots, charmed** —
  not checked — S8b — spec S8 §S8b.
- **Ocnan on the runner: mm-hunter.json, aspect swaps, mana test, declared golden step** — not modelled — S8c1.
- **The human hunter: auto-repeat traces, browser checks** — not modelled — S8c2 — spec S8 §S8c2. His bar and start-page
  entry exist (Auto Shot, the shots, the wolf at his side; browser, 12 Dec 2026); the pet frame and pet bar since 18 Dec 2026 (above).
- **Taming, feeding, happiness, stable, loyalty; pet talents beyond the link (always happy)** — not modelled — spec S8
  "Not in S8" [Fable, Q2].
- **Tracking other than Track Undead; Raptor Strike; a quiver** — not modelled — spec S8 "Not in S8". Survival and Beast Mastery: their
  own sections below (17 Dec 2026).
- **Explosive Trap at his feet** — simplified (no Trap Launcher on 3.3.5a; an `off` entry for a rule) — spec S8 [Q5].

## Survival Hunter (17 Dec 2026)

Key `hunter:hunter:survival` (specs.ts SPECS, premade 2 "surv pve", mod-playerbots' PremadeSpecName.3.2), the wolf (Wowhead's Survival
rotation guide lists "Furious Howl - (Wolf pet only)"). Gear (src/training/Gear.ts): T10 as the default, the weapons, trinkets, cloak and
jewellery from Wowhead's Survival Phase 4 BiS guide (Veramos, updated 2024-01-06, read 17 Dec 2026), the lowest item_template version;
enchants and gems as the Marksmanship Hunter's (Wowhead's Survival enchants and gems guide, updated 2023-06-13, names the same).
Rotation: server/rotations/survival-hunter.json (Wowhead's Survival rotation guide, Veramos, updated 2023-11-05, read 17 Dec 2026).
Tests: tests/engine-spec-survival.test.ts. Not checked: a reference run, Rising Gods, the browser.

- **Hit below the cap** — the sheet's ranged hit is 4.39 % (the gear's hit rating; a Night Elf has no racial hit), the guide says "Aim
  for 8% Hit Rating", of which 3 % come from Focused Aim in its full BiS build; the premade "surv pve" has no Focused Aim. The items are
  not swapped (no sourced choice); about 3.6 % short.
- **Built for it (17 Dec 2026)**, each with AzerothCore's file and line in the code: Explosive Shot's PERIODIC_DUMMY tick casting 53352
  with the aura's amount (HandlePeriodicDummyAuraTick SAE l.5979–5986; cast.ts tick, casts.ts PERIODIC_DUMMY_CASTS; 53352 always hits,
  SIC l.43–58); Lock and Load (spell_hun_lock_and_load HUN l.1215–1282, the new AuraScript `checkEffectProc` hook, DoCheckEffectProc
  SAE l.1214–1218; ABILITY_CONSUME_NO_AMMO 274 inert, no ammunition is consumed); Thrill of the Hunt (HUN l.1365–1425); Hunting Party
  (HUN l.1428–1447); Sniper Training (HUN l.747–791); Wyvern Sting's DoT at the removal (HUN l.139–153); Hunter vs. Wild in the pet's
  attack power share (HUN l.217–221, petSheet.ts); Expose Weakness's held MOD_(RANGED_)ATTACK_POWER_OF_STAT_PERCENT (held.ts,
  SAE l.4982–5009); the positivity of the new spells and of Piercing Twilight 75458 (procs.ts POSITIVITY_CHECKED). bots.ts skips a
  class interrupt that is a talent the premade lacks (specs.ts INTERRUPT `talent`: Silencing Shot).
- **The guide's "434"** (a rank-3 Explosive Shot between two of rank 4 during Lock and Load, so the periodic effects do not overwrite)
  — not built: the kit holds rank 4 only; a second rank-4 shot refreshes the first's aura as AzerothCore does.
- **Explosive Trap and trap weaving in the rotation** — left out, as for Marksmanship: the guide throws it with Trap Launcher, which
  3.3.5a does not have; Black Arrow is the guide's alternative and the rotation casts it. Lock and Load's trap trigger (effect 0, trap
  activation) is built but no bot lays a trap.
- **Misdirection on cooldown** — the Survival guide's own advice; the Marksmanship rotation casts it only at the pull and after
  Readiness [Fable, 17 Dec 2026], which Survival lacks. A question for Fable whether Survival should follow the Marksmanship choice.
- **Arcane Shot, Chimera Shot, Readiness, Silencing Shot** — not in the kit (Arcane Shot shares Explosive Shot's cooldown and the guide
  never casts it; the others are not the premade's talents). So the Survival Hunter has no interrupt.
- **Noxious Stings' OVERRIDE_CLASS_SCRIPTS 7989** and **T.N.T.'s DUMMY** — inert: no AzerothCore code reads them (grep of
  src/server, 17 Dec 2026). Not checked against a capture.
- **Charm table row** — exported (charm.ts CHARM_PREMADES), not checked against a reference run.
- **Human in the HUD** — missing: the bar exists (actionBar.ts), the start page has no
  spec choice.

## Beast Mastery Hunter (17 Dec 2026)

Key `hunter:hunter:beast-mastery` (specs.ts SPECS, premade 0 "bm pve", mod-playerbots' PremadeSpecName.3.0), his wolf
`wolf-beast-mastery` (specs.ts PET_KINDS: the Beast Mastery talent's +4 pet talent points make 20, so mod-playerbots'
PremadeHunterPetLink.0.20, playerbots.conf.dist l.1947). Gear (src/training/Gear.ts): the Marksmanship premade's, because mod-playerbots'
best-in-slot table gives Beast Mastery's Phase 4 the same rows as Marksmanship's (playerbots_bis_gear class 3, tabs 0 and 1, l.1908–1921 and
l.2117–2131; no Beast Mastery main hand, so Hersir's Greatspear stays); enchants and gems as the Marksmanship Hunter's. Hit: melee and
ranged 9.16 % (a Night Elf, the gear's rating), above the 8 % cap; no shortfall. Rotation: server/rotations/beast-mastery-hunter.json.
Tests: tests/engine-spec-beast-mastery.test.ts. Not checked: a reference run, Rising Gods, the browser.

- **The guides could not be read** (17 Dec 2026): Wowhead's /wotlk/ Beast Mastery pages (rotation, pet, BiS) answer 404 or serve
  Cataclysm Classic; Icy Veins answers 403; archive.org is refused by the web tool. The kit, the rotation's order and the gear follow
  mod-playerbots (BeastMasteryHunterStrategy.cpp, GenericHunterStrategy.cpp, playerbots_bis_gear) instead. To check against Wowhead's
  guide when it can be read: the order (Multi-Shot's place, Arcane Shot against Steady Shot), the pet family, the gear.
- **The pet family** — a wolf (Furious Howl; mod-playerbots' Playerbots.HunterWolfPet, "Only set wolf pets for hunters for optimal raid
  performance", playerbots.conf.dist l.1245–1247). An exotic family (a devilsaur or core hound, the usual Beast Mastery raid pets) is not
  built: its CreatureFamily data, abilities (Monstrous Bite, Lava Breath) and Ferocity link would be new. A question for the owner or
  Fable if the guide names an exotic pet.
- **The wolf's Charge 61685** (the 20-point link's Ferocity talent) — learned but its autocast off (PET_KINDS `autocastOff`, ours; a
  deviation from mod-playerbots, which autocasts it): the charge itself is built (19 Dec 2026, charge.ts); its root 53148 with the trigger
  57627 at TargetA 0
  and the +25 % attack power until its next attack are not built.
- **Built for it (17 Dec 2026)**, each with AzerothCore's file and line in the code (scripts/hunterBeastMastery.ts unless named):
  Bestial Wrath's check (spell_hun_bestial_wrath HUN l.1305–1338); The Beast Within 34471 cast and removed with Bestial Wrath on the pet
  (Aura::HandleAuraSpecificMods SA l.1963–1978; casts.ts SPECIFIC_MOD_CASTS); a hunter pet's MOD_SCALE (Bestial Wrath's +50 %: its native
  scale, Pet::GetNativeObjectScale PET l.2502–2551, in characters.json `pets[].scale`; its reach, Creature::SetObjectScale CR l.3591–3606;
  scale.ts); Cobra Strikes (spell_hun_cobra_strikes and _triggered HUN l.939–980) with the spell-mod owner's auras proccing on the pet's
  event (Unit::TriggerAurasProcOnEvent U l.12581–12595; procs.ts modOwnerProcs); Invigoration's talent branch (spell_hun_invigoration HUN
  l.560–582, hunterPet.ts); Animal Handler's amount (spell_hun_animal_handler HUN l.155–171); Intimidation's proc check
  (spell_hun_intimidation HUN l.1284–1303; its SCRIPT_EFFECT does nothing, cast.ts SCRIPT_NO_EFFECT); the positivity of the new spells
  (procs.ts POSITIVITY_CHECKED). Kill Command, Ferocious Inspiration, Kindred Spirits, Spirit Bond, Serpent's Swiftness, Longevity and the
  pet talents ride the premade and the existing pet code (spell_pet_auras, petSheet.ts).
- **The Beast Within's talent 34692** holds a passive MOD_DAMAGE_PERCENT_DONE +10 % in Spell.dbc as exported, besides the buff 34471's
  own +10 % while Bestial Wrath lasts; both apply as AzerothCore reads them. Not checked against a capture.
- **Intimidation** — in the kit and on the bar (clicked), not in the rotation: the bosses are stun immune and mod-playerbots casts it only
  when a target attacks the hunter.
- **Multi-Shot and Volley** — in the kit and on the bar, not in the single-target rotation (mod-playerbots' area strategy casts them at
  two or more enemies).
- **No interrupt** — the premade lacks Silencing Shot (bots.ts skips the talent interrupt, specs.ts INTERRUPT `talent`).
- **Focus Fire** — does not exist in 3.3.5 (a Cataclysm spell).
- **His damage on the dummy is not checked** — the bot on the training dummy (seed 7, 120 s, 18 Dec 2026): 4.2k damage per second and
  the wolf 1.2k, against the Marksmanship bot's 6.6k and 0.5k under the same seed; both go to Aspect of the Viper once and stay in it.
  Not compared with Rising Gods logs or a reference run (tools/uwu-dps.ts has no Beast Mastery entry).
- **Charm table row** — exported (charm.ts CHARM_PREMADES), the Marksmanship premade's slots; not checked against a reference run.
- **Human in the HUD** — the bar exists (actionBar.ts) and HUMAN_SPECS holds the key; the
  start page's spec choice with him is not checked in the browser.

## Rogue (Teresa)

- **Combat, manual starter** (11 Dec 2026; tests/training-rogue.test.ts; the human plays Teresa's slot). Built:
  - **Energy** (runner.ts regenerateEnergy): 100, 10 a second × MOD_POWER_REGEN_PERCENT (Vitality) + MOD_POWER_REGEN, the cost (its
    percentage of the maximum, SI l.2863–2867) and the refund on a miss (irand(0, cost / 4), S l.5519–5563), "nicht genug Energie", the
    HUD's yellow bar; EffectEnergize of energy (Combat Potency).
  - **Combo points** (spells/combo.ts): ADD_COMBO_POINTS (Sinister Strike, Ruthlessness, the T10 4P's Mayhem), 5 at most, a new target
    starts over; a finishing move needs them ("Für diese Fähigkeit sind Combopunkte erforderlich.") and spends them after its hits (not on a
    miss of its target); EffectPointsPerComboPoint in CalcValue, the duration's scaling (CalcSpellDuration); five lamps in the player frame.
  - **The kit**: Sinister Strike, Eviscerate (its attack power part), Slice and Dice, Rupture (spell_rog_rupture), Expose Armor, Kick,
    Adrenaline Rush, Blade Flurry (the proc's search; its copy of the damage is an error, see below), Feint (its negative threat; −50 % of a
    module's area damage: aoe.ts moduleAoeAtPet now also for a runner player), Evasion, Cloak of Shadows, Sprint, Kidney Shot. Scripts: Combat
    Potency, Prey on the Weak, the T10 2P/4P (spell_gen_proc_on_self, spell_gen_proc_not_self). A triggered cast without a target takes the
    player's selection (InitExplicitTargets S l.784–807: Ruthlessness).
  - **The full bar (17 Dec 2026; tests/training-rogue-kit.test.ts)**: Gouge (the target must face her: REQ_TARGET_FACING_CASTER, castable.ts),
    Blind (MOD_CONFUSE on the inert dummy and a player), Sap (back on the kit since the crowd control stage, tested against creature types), Stealth
    (spells/stealth.ts: FORM_STEALTH held as the CheckCast form, MOD_STEALTH, refused in combat, AURA_STATE_FAERIE_FIRE; broken by a cast
    without ALLOW_WHILE_STEALTHED, a swing, a taken hostile hit's proc charge, a hostile negative spell's hit), Vanish (its buff, Vanish
    Purge's script, EffectSanctuary's threat at 0, Stealth cast triggered), Cheap Shot, Ambush and Garrote (ONLY_STEALTHED and the stealth
    form; Ambush, Garrote and Backstab from behind: REQ_CASTER_BEHIND_TARGET), Backstab (a dagger: refused with the premade's axes since 17 Dec
    2026, CheckItems' HasItemFitToSpellRequirements, items.ts; Ambush too), Shiv (the weapon speed cost,
    spell_rog_shiv's 5940), Fan of Knives (the dagger +50 % of EffectWeaponDmg, SE l.3622–3626, and its off-hand cast link 52874). The
    crowd controls break on damage (combat.ts applyDamage: AURA_INTERRUPT_FLAG_TAKE_DAMAGE, U l.1037–1048).
  - **Her weapons and poisons (17 Dec 2026; tests/engine-rogue-poisons.test.ts)**: Havoc's Call 50012 (2.6 s axe) and Scourgeborne
    Waraxe 50411 (1.5 s axe), the lowest versions of mod-playerbots' own Combat BiS pair (playerbots_bis_gear, 2026_04_28_00 l.2774–2775;
    Gear.ts), which fit the premade's Hack and Slash 5/5. Instant Poison IX on the main hand, Deadly Poison IX on the off hand before the
    pull (specs.ts SPECS imbues; Warcraft Tavern's Combat consumables guide): temporary enchants 3769 and 3771, after the permanent enchant
    in Player::CastItemCombatSpell (procs.ts castItemCombatSpell, P l.7430–7604): Instant's 8.53 PPM, Deadly's 30 %, Improved Poisons'
    +30 % PPM and +12 %, Vile Poisons' damage; Shiv's 100 % (P l.7584–7586); the castItem of the triggered poison (cast.ts TriggerOptions).
    spell_rog_deadly_poison (ROG l.217–304): at 5 stacks a Deadly hit casts the other weapon's rogue poisons. Savage Combat 58683 from
    Deadly Poison's proc, its 1 s check (spell_rog_savage_combat: DoEffectCalcPeriodic on an applied aura, auras.ts scriptedPeriodics;
    OnEffectUpdatePeriodic ends it without her poison on the target). Extra attacks (extraAttacks.ts: Hack and Slash 66923; Unit's
    AddExtraAttacks, the next update's swings, the chain guard SAE l.1278–1299). CheckItems' weapon parts at a player's own cast
    (items.ts: HasItemFitToSpellRequirements, S l.7595–7602; REQUIRES_MAIN/OFF_HAND_WEAPON, S l.8059–8090).
  Missing:
  - **Wound Poison VII** (3773, 57975, 21.43 PPM) — its data is exported but no premade carries it (the guide's choice is Instant and
    Deadly); a rotation to switch poisons (an item use in the fight) — not built. **Master Poisoner, Envenom, Mutilate** (Assassination)
    — not in the premade's talents or kit. **Anesthetic, Crippling, Mind-numbing Poison** — not built.
  - **Extra attacks off the runner** (a model unit's Sword Specialization, Windfury) — an error (addExtraAttacks). The extra swing comes
    one world step after the proc (the next Unit::Update) [I]; its line of sight test is not modelled (as for every swing).
  - **HasItemFitToSpellRequirements for an armour class** (a shield spell) and for a triggered cast — not applied (unchanged) [I].
  - **Blade Flurry's copy** — an error when a second enemy stands within 5 yd (the unmitigated damage is not carried); the dummy fights alone.
  - **Dismantle** (the disarm auras 67, 254, 278 on a creature), **Deadly Throw**
    (a thrown weapon; the premade's ranged slot is a crossbow), **Distract**, **Envenom** (Assassination) — not in the kit.
  - **Stealth's visibility** (Unit::CanSeeOrDetect: the creatures' target choices, a boss's random targets skipping a stealthed rogue) and
    **EvaluateSuppressed** — not built. **A confuse on anything but the inert dummy** (the random movement) — an error. **Stealth's
    break by a triggered hostile spell**: a triggered cast is never told apart as an aura's [I].
  - **The combo points' clear at the target's death, Premeditation (RETAIN_COMBO_POINTS), Envenom, Mutilate's and Hemorrhage's cases** (SE
    l.3612–3653) — not built (an error where reached).
  - No bot rotation, no boss fight played; the browser check is the dummy (energy, combo lamps, Sinister Strike, Rupture's
    ticks, Slice and Dice, Adrenaline Rush, the combo refusal's text).
- **The rogue's bot on the runner** — not modelled (model `melee`, 5,000 per second; no stage designed) — raid.ts DEFAULT_RAID; models.ts.
- **A model rogue's poisons; her Savage Combat kept while she lives, her last poison's 12 s after death** — simplified [I] (a runner
  rogue's poisons and Savage Combat are built, 17 Dec 2026) — scripts/rogue.ts, raidBuffs.ts keepDebuff — scripts/rogue.ts (ROG l.69–93).
- **Killing Spree 51690 and Tricks of the Trade 57934** — built 17 Dec 2026 (kit, bar, combat-rogue.json; scripts/rogue.ts
  spell_rog_killing_spree ROG l.305–421, spell_rog_tricks_of_the_trade(_proc) ROG l.620–698). Open points:
  - Killing Spree's teleport behind the target (SPELL_EFFECT_TELEPORT_UNITS at TARGET_DEST_TARGET_BACK, cast.ts) has no collision and
    no ground height (the target's z); FORCE_DESELECT 93 is a no-op (the runner keeps no client selection to clear); the mechanic
    immunity mask 147 (61851) is held but inert on a player, as Icebound Fortitude's 77.
  - Killing Spree's CheckCast (the Kologarn arm vehicle case) is not built: no such vehicle in the trainer.
  - Tricks of the Trade's target is the playbook's main tank (rotation `target: "mainTank"`); a human picks it on the bar. Its
    threat redirect is the hunter's Misdirection path (common.ts registerRedirect/unregisterRedirect, TM l.849–856).
  - **Open: Tricks of the Trade at the pull** (17 Dec 2026) — guides cast it on the tank before the pull (wowtbc.gg's Wrath Combat guide:
    "Use Tricks of the Trade pre-pull"); mod-playerbots casts it at ACTION_HIGH + 7 once the rogue's threat passes half the main tank's
    (LowTankThreatTrigger, GenericTriggers.cpp l.178–192; GenericRogueStrategy.cpp l.105–107). Ours is the sixth entry of
    combat-rogue.json, after Adrenaline Rush, Blade Flurry and Killing Spree, and the threat hold holds it as well (as mod-playerbots'
    ThreatMultiplier does: a CastBuffSpellAction is Single threat). In the 5 s storm start (10N, seeds 1–12) she still takes Marrowgar from
    the main tank in seeds 3 and 10 before her Tricks (the Frost DK in seed 1), even with Rogue Passive 21184. rotation.ts has no
    `prePull` on this branch; moving the entry first, or a "low tank threat" condition, is a rotation choice for Fable (the Rising Gods
    rate check, tools/rotation-check.ts, then the golden copy tests/golden/server/rotations/combat-rogue.json with it).
  - Not checked in the browser.
- **Kick through bots.ts's table** — simplified (no GCD, no cost) — bots.ts INTERRUPT — RT S1c.
- **Expose Armor and Savage Combat from the provider table, not her casts** — simplified — providers.ts — spec S5.

## Subtlety Rogue (17 Dec 2026)

A second rogue spec beside the Combat default (specs.ts SPECS["rogue:melee:subtlety"], mod-playerbots' PremadeSpecName.4.2 "subtlety pve",
premade 2); tests/engine-spec-subtlety.test.ts. Its gear is the T10 set and Wowhead's Phase 4 BiS (src/training/Gear.ts), its rotation
Wowhead's Subtlety guide (Simonize, updated 2022-08-09, read 17 Dec 2026; server/rotations/subtlety-rogue.json). Built for it:
Hemorrhage (its combo point and the dagger's +50 %, SE l.3612–3627; its debuff's flat +75, ×1.4 with the glyph, as damage taken:
damage.ts spellBaseDamageBonusTaken, U l.8764–8890), Shadow Dance (FORM_SHADOW_DANCE 13 and MOD_IGNORE_SHAPESHIFT), Premeditation
(RETAIN_COMBO_POINTS 148: spells/combo.ts), Preparation, Shadowstep, Master of Subtlety (SAU l.1928–1946, SE l.4180–4192), Honor Among
Thieves (the rogue's party aura as a provision, received.ts PROC_BUILT, the scripts ROG l.957–1036), Cheat Death, Dirty Deeds (U l.8389–8402,
l.10107–10117), Heartpierce's Invigoration (IT l.5462–5507; PERIODIC_ENERGIZE of energy), and a bot's selection (bots.ts: mod-playerbots'
SetSelection, AttackAction.cpp l.177–178), which a triggered cast without a target takes (51699, Ruthlessness 14157). Golden unchanged.

- **The bot's selection changes the default raid's fights (open, for a decision):** with it Teresa's Ruthlessness 14157 lands (12 casts in
  Saurfang 10N seed 1, none before), and the run diverges. Golden stays identical, but three Saurfang tests that pick seeds or floors by
  the fight's length fail: tests/engine-druid-kills.test.ts (Saurfang seed 1: 12.46 decisions a minute, the floor 13.25),
  tests/engine-pal-tank-bot.test.ts (Saurfang seed 1: no Divine Protection) and tests/engine-saurfang.test.ts (the tanks' cooldowns, seed 2).
  Each passes with the selection line in bots.ts taken out (checked for the second).
- **Expertise 16 of 26** against a level-83 boss (the hit 8.02 %, at the cap): 10 short with the guide's gear (no expertise gem or
  enchant in it); the Combat Rogue has 19.
- **Not built or not checked:**
  - Find Weakness and Ghostly Strike: not in the premade's talents (Ghostly Strike's EffectWeaponDmg case still an error).
  - Overkill (SAU l.1947–1958): the Assassination Rogue's; specificMods.ts runs both branches of Stealth's case, as the server.
  - The form a shapeshift aura leaves when another is still held (stealth.ts heldForm takes the last applied held one; the server keeps the
    last applied form after its aura goes): not built.
  - The taken flat benefit's level penalty for a player victim (CalculateLevelPenalty U l.3248–3267) and CalculateDefaultCoefficient for a
    creature caster: errors where met.
  - Honor Among Thieves from a model member (a unit without the runner): none (every member of the default raid is a runner).
  - Whether the T10 items 50087–50090 and 50105 are ItemSet 890's (the set bonuses 70803, 70805) is read from the export, not checked
    against the client.
  - Shadowstep's +20 % (36563's ADD_PCT_MODIFIER on the next ability) and its speed 44373: built by the generic spell mods and auras, not
    checked against a reference run; its charges' use by a later ability is not tested.
  - Serrated Blades (MOD_ARMOR_PENETRATION_PCT 280), Initiative and Relentless Strikes (ADD_TARGET_TRIGGER 109), Improved Ambush, Sinister
    Calling, Slaughter from the Shadows: generic auras and spell mods, passed the kit check, not checked on their own.
  - The rotation's thresholds are ours where the guide gives none: Vanish and Shadow Dance at 100 energy ("near maximum"), the 6 s
    refresh window of Expose Armor and Slice and Dice at 4 combo points. Fan of Knives (6+ targets), Premeditation and Preparation are
    left out of the rotation (the guide's rotation names none of them). No Rising Gods check (0.02 % of the rows are Subtlety).
  - In the dance the bot casts Hemorrhage when Ambush's cost is not there (seen once in a dummy run, not traced to the decider): the
    guide's four Ambushes a dance are one or two in the dummy run.
  - The human's start-page spec choice (the HUD's bar exists: actionBar.ts).

## Assassination Rogue (rogue:melee:assassination, 17 Dec 2026)

A second spec beside the Combat default (specs.ts specKey; mod-playerbots' "as pve" premade, PremadeSpecName.4.0). Tests:
tests/engine-spec-assassination.test.ts.

- **Built** (every kit spell passes enableCaster; AzerothCore cited in the code):
  - Mutilate 48666 and its strikes 48664/48665: the dagger strikes' +20 % on a poisoned target (melee.ts mutilatePoisoned, SE l.3628–3651);
    spell_rog_mutilate's AfterCast and spell_rog_cold_blood's CheckProc (ROG l.1106–1141, l.1178–1212: Cold Blood's crit for both strikes,
    then removed); Remorseless Attacks' branch throws (not in a premade).
  - Envenom 57993: SpellInfoCorrections' Dispel = DISPEL_NONE (SIC l.745–749) and LoadSpellInfoCustomAttributes' swap of effects 0 and 2
    (SM l.3541–3553) in tools/character-data.ts; its damage (SE l.515–556: doses, Master Poisoner's roll, 0.09 × AP a point, 37169); its
    TargetAuraState AURA_STATE_DEADLY_POISON, per caster (cast.ts hasDeadlyPoisonState, U l.7476–7483); its spell_custom_attr
    POSITIVE_EFF0–2 (procs.ts POSITIVE_AT_TARGET); its two caster auras beside the enemy's damage (cast.ts split targets).
  - Hunger for Blood 51662: TargetAuraState AURA_STATE_BLEEDING (cast.ts hasBleedingState) and EffectDummy's 63848 (SE l.769–776).
  - Overkill: Stealth's apply/remove case (SAU l.1948–1959, specificMods.ts), 58428's SCRIPT_EFFECT (SIC l.729–735, SE l.4194–4206);
    spell_rog_overkill registered as inert (its handlers bind an aura effect 58428 no longer has). Master of Subtlety's branch is the
    Subtlety Rogue's (merged 18 Dec 2026).
  - Cut to the Chase (ROG l.860–882), Focused Attacks (ROG l.1082–1104); Seal Fate, Master Poisoner's 45176, Murder, Find Weakness and
    the glyphs through the generic proc and spell-mod paths. Relentless Strikes 58425 is an ADD_TARGET_TRIGGER 109 (20 % per combo point
    for 14181's 25 energy, effect 0 of the finisher only: CanExecuteTriggersOnHit's SpellIconID 559, S l.9153–9154): it never fired
    before 18 Dec 2026 (cast.ts doTriggersOnSpellHit).
- **Gear** (Gear.ts, Wowhead Phase 4 BiS, Simonize, read 17 Dec 2026): T10 as Combat; Lungbreaker 50183 (main hand, 1.4 s) and Heaven's
  Fall 50426 (off hand, 1.8 s); Deadly Poison IX on the main hand, Instant Poison IX on the off hand (the guide's weapon table). The red gem
  Bright Cardinal Ruby (the guide's raw attack power gem).
- **Hit and expertise below the caps** — the sheet: melee hit 11.77 % (cap 8 %, met), spell (poison) hit 13.46 % (cap 17 %: 3.54 % short,
  about 93 hit rating), expertise 9 (cap 26: 17 short, about 139 expertise rating). The guide gems hit and expertise up to the caps before
  attack power; enhancements.json holds one gem per spec, so its AP gem fills every socket (not modelled).
- **Not built or not checked**:
  - Fan of Knives is in the kit but not the rotation (the guide: from six enemies; rotation.ts counts no enemies).
  - Cold Blood's RestoreSpellMods on a missed, dodged or parried combo point spell (S l.2761–2769) is not modelled itself: Cold Blood has a
    generated proc entry, so its charge goes only by a proc on a hit (removeSpellMods leaves it), which keeps it on a miss as well [I].
  - Envenom without the caster's Deadly Poison (SE l.515–556's other path) cannot be cast (its TargetAuraState), so it is untested.

  - Rising Gods rate check of the rotation: not done. On the dummy (no warrior) Expose Armor at 4–5 points takes about a third of her
    finishers, as the guide orders; Envenom about 1–2 a minute there.
  - The human: the start page offers no spec choice yet (the HUD bar exists: actionBar.ts). Not checked in the browser.
  - Left out of the kit as for Combat: Dismantle, Deadly Throw, Distract.

## Warlock (Stellena)

- **The warlock on the runner** — not modelled (model `ranged`; no KITS entry, no stage designed) — specs.ts KITS.
- **The felhunter's Fel Intelligence, at its warlock's place** — simplified [I] (hand-named, no pet unit) — providers.ts
  HAND_PROVIDERS — NR S5b; spec S8 (pet unit reused by the warlock).
- **Spell Lock through bots.ts's table** — simplified (the felhunter's, no GCD, no cost) — bots.ts INTERRUPT — RT S1c.
- **Focus Magic on her** — simplified (a model target crits every 2.5 s at its sheet crit [I]) — NR S5b Task 27.
- **Power Infusion on her** (the guide's example target) — simplified (inert on a model) — RT S7a2.
- **The full Affliction kit** (17 Dec 2026; tests/training-full-kits.test.ts; lists: Wowhead's Affliction abilities guide and mod-playerbots'
  warlock strategies, cited at specs.ts KITS): Drain Life, Immolate (its effect 2's SCRIPT_EFFECT has no handler, cast.ts SCRIPT_NO_EFFECT),
  Incinerate, Searing Pain, Soul Fire, Rain of Fire, Hellfire, and the Felhunter's Devour Magic join the starter (clicked buttons after the
  keyed row), and the charm stage's Curse of Doom 47867 and Shadowflame 61290 (built there, on the bar since the merge). Left out:
  - **Death Coil 47860** — its fear at a creature is not built (cast.ts: "a fear on a boss ... is not built", the training dummy included);
    it stays the charm table's (a charmed warlock at a player).
  - **Banish 18647** — no demon or elemental in the ICC and Ruby Sanctum fights to banish.
  - **Health Funnel 47856** — not built: its channel's effects target the pet (0, 2) and the caster (1: MOD_HEALTH_REGEN_PERCENT −100), a
    split of TARGET_UNIT_PET beside TARGET_UNIT_CASTER (cast.ts targetKind throws); spell_hun_check_pet_los's CheckCast (HUN l.92–121:
    SPELL_FAILED_NO_PET, the custom PET_IS_DEAD, line of sight) and spell_warl_health_funnel (WARL l.1100–1139, Improved Health Funnel: not
    in the premade) are not written; its per-tick cost to the warlock is HandlePeriodicHealAurasTick l.6710–6725 (ManaPerSecond 182, at most
    the gain when above 0; SPELL_ATTR2_NO_TARGET_PER_SECOND_COST skips Aura::Update's cost, SA l.367) and ManaPerSecond is not exported.
    Little raid use (the Felhunter rarely takes damage in ICC).
  - **Fear 6215, Howl of Terror 17928** — not built: a creature's fear (cast.ts fearHeld is a player's only); the bosses are immune, but the
    adds the warlock might fear (Vengeful Shades, Risen Reavers, the dummies) are not.
  - **The pet bar's commands** (attack, follow, stay; passive, defensive, aggressive; autocast toggles) — built 18 Dec 2026 for the
    human's pet (petAI.ts petCommand, petSetReact, petToggleAutocast; the hunter's section "Pet bar and pet frame"); bots' pets stay
    mod-playerbots' defensive following pets.
  - **Ritual of Souls 58887, Ritual of Summoning 698** — not built: game objects that other players click (every player starts with a Fel
    Healthstone instead, RAID_CARRY).
  - **Summon Felhunter 691 and the other demons, Fel Domination 18708, Enslave Demon 61191, Demon Armor 47889, Detect Invisibility 132,
    Unending Breath 5697, Eye of Kilrogg 126, Sense Demons 5500, Drain Mana 5138, Create Firestone 60220, Create Spellstone 47888, the
    mounts** — no training use in an ICC fight (the Felhunter is summoned at the pull; its re-summon after a death is missing, above).
  - **Dark Pact, Shadowfury, Curse of Exhaustion** — not the premade's talents.

## Destruction Warlock (17 Dec 2026)

The second warlock spec, `warlock:ranged:destruction` (mod-playerbots' premade 9.2 "destro pve"), with the Imp; tests/engine-spec-destruction.test.ts.
Built for it: Conflagrate (SE l.398–441, its DoT's base points from the launch, the Glyph of Conflagrate kept), Incinerate's Immolate bonus
(SE l.388–397), Fire and Brimstone (U l.8491–8501), AURA_STATE_CONFLAGRATE per caster (U l.7463–7487), Chaos Bolt Passive 58284 (SIC
l.4003–4012: the partial resist undone, U l.2388–2401, and the attacker's absorb ignore, U l.2416–2467, now built for every attacker), Soul Leech
with Improved Soul Leech, Fel Synergy, spell_warl_shadowburn, Empowered Imp's chance from the owner's spell mods (SA l.2425–2427: a pet's
SPELLMOD_CHANCE_OF_SUCCESS is its owner's), the Imp (pet_levelstats 416, Guardian multiplicators 8.4 and 4.95, attack power str − 10, no melee,
the chase at Firebolt's range: PAI l.91–144, l.663–674).

- **Gear** — the Affliction warlock's (Dark Coven's Regalia, Abracadaver, the same jewellery): Wowhead's Destruction Phase 4 BiS page renders by
  script and Icy Veins refused (17 Dec 2026); mod-playerbots' playerbots_bis_gear gives both specs the same items (Gear.ts). Not checked
  against a readable Destruction BiS list.
- **Hit** — 236 hit rating, 9.0 % spell hit; no hit talent for the Destruction spells (Suppression's +3 % reaches its class mask only:
  Corruption, the curses, Drain Life and Drain Soul; Spell.dbc 18176). Against a level 83 boss (17 % cap) Immolate, Conflagrate, Chaos Bolt,
  Incinerate, Shadowburn and Soul Fire are 8.0 points short (about 210 rating), the curses and Corruption 5.0; a raid's Misery or Improved
  Faerie Fire (+3 %) is not in the dummy lab. No item swapped (no source).
- **Blood Pact 47982** — not built: its APPLY_AREA_AURA_RAID of SPELL_AURA_MOD_INCREASE_HEALTH_2 230 (as Commanding Shout's); off the Imp's
  autocast. Fire Shield 47983 and Phase Shift 4511 are off its autocast too [I].
- **The Firestone** — mod-playerbots' "firestone" strategy for the Destruction tab (AiFactory.cpp l.563–564); Create Firestone 60220 and the
  weapon's fire stone imbue are not built: the Destruction warlock's weapon has no imbue.
- **A Soul Shard from a kill under Shadowburn** (CHANNEL_DEATH_ITEM's default, AuraEffect::HandleChannelDeathItem) — not built, as Drain
  Soul's; spell_warl_shadowburn only prevents it otherwise.
- **Not in the premade, so not built:** Improved Shadow Bolt's debuff, Molten Core, Decimation (Soul Fire is plain), Summon Infernal.
- **Generic procs not checked by their own test:** Backdraft (cast time and GCD −30 %, its GCD mod only with its cast time mod applied,
  P l.10081–10086), Backlash, Pyroclasm, Aftermath's daze, Improved Immolate's ABILITY_PERIODIC_CRIT on Conflagrate's DoT.
- **The Imp's re-summon after its death** — missing, as the Felhunter's (the pet is summoned at the pull).
- **Death Coil 47860, Banish 18647, Health Funnel 47856** — off the bar as on the Affliction bar (above).
- **Bot** — not checked against Rising Gods logs. **Human** — plays from the bar in
  the tests; the start page has no spec choice yet.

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
- **Shadowmourne's Chaos Bane 71904 with no enemy in its area** (a triggered missile without a target) — not modelled (an
  error) — cast.ts castTriggeredNow — S l.4148–4176, handle_delayed S l.4310–4385. The rest of Shadowmourne (71903, 71905,
  73422, the Death Knight branch DK l.622–636) is built (scripts/items.ts, 18 Dec 2026).
- **procMelee's TAKEN_DAMAGE reads the damage after absorbs** (item procs read it before, U l.1974–1978) — known wrong,
  the fix moves golden — procs.ts procMelee — FNR "Gaps".
- **MOD_RATING other than avoidance, crit or haste held; a mix in one effect; spell crit/haste on a changed sheet** —
  refused / simplified — held.ts, cast.ts checkEffects — Unit.h l.232–255; FNR "Gaps".
- **Death's Verdict's heroic 67771, Deathbringer's Will's heroic 71562 and other classes' lists; the T8 4P 64736 in the
  disease bonuses** — not modelled (errors when held) — scripts/items.ts, melee.ts — I l.4609–4614, l.5311–5344; SE
  l.3720–3771.
- **His charm-table row; Kalexand on the runner; frost-dk.json** — not modelled (after S7c1 and charmed runners) — S12c1.
- **The rotation** — owner decision pending (Fable: not approved until the guides are read in full) — spec S12 [Q6].
- **Horn of Winter cast with its provision hook** — built 17 Dec 2026: his kit and bar (13th button), frost-dk.json
  (kept up when missing, then as the last filler), the cast through cast.ts's provision branch (castProvisions: cost, runic power,
  cooldown, GCD, no held aura) writing the raid's cast lists from the cast (raidBuffs.ts castProvisionFrom: 30 yd + combat reach,
  TARGET_CHECK_RAID, S l.1341–1424, l.9433–9442, l.9521–9524). Open points:
  - The cast before the pull reaches the whole raid regardless of distance (the rule of every pre-pull buff in initRaidBuffs).
  - [I] Not given to the raid's pets; the targets' HIT procs and the positive threat of the buff are not applied.
  - Not checked in the browser.
- **Improved Icy Talons as his owned area aura** — not modelled (a provision today) — areaAura.ts, S12c1 — spec S12.
- **Whether his slot stands behind the boss (parry haste)** — owner decision pending (playbook edits wait) — spec S12 [Q8].
- **The human Frost DK, beyond his bar** — not checked against spec S12 §S12c2 — S12c2. His bar and start-page entry exist (Icy
  Touch, Plague Strike, Obliterate and the diseases on the dummy; browser, 12 Dec 2026).
- **Ghoul Frenzy, Death Pact** — not modelled (pets) — spec S12. Raise Dead and Army of the Dead are built since 17 Dec 2026 and the
  Glyph of Raise Dead 60200 works (Raise Dead without a corpse casts 48289 with no Corpse Dust; "The full-kits merge", Guardians).
- **Presence switches; Chains of Ice, Strangulate** — not modelled — spec S12 "Not in S12".
- **Threat of Thassarian casts Plague Strike's off-hand rank 1 (66216) for every rank** — not checked against Rising Gods
  — FNR open points [Fable Q4].
- **One aura's proc scripts in spell_script_names' export order** — simplified [I] — procs.ts runProcScripts — FNR.
- **Heroic Presence 6562 on the server, RACIALS[11] 28878** — not checked (effects identical) — FNR open points.
- **Unbreakable Armor against the reference** — not checked (lab only) — FNR S12a2 "Gaps".
- **Two Havoc's Call 50012 on the live reference character; its look in the browser** — not checked — NR "Kalexand's
  weapons".
- **MELEE_SPECS holds `deathknight:melee` from S12a1, not S12c1** — simplified (changes no fight) — FNR open points.

## Balance Druid (Yegos)

- **The Balance Druid, a manual starter** (11 Dec 2026; tests/training-balance-druid.test.ts, browser on the dummy as Yegos through the
  start page): the premade's talents, glyphs and gear; Moonkin Form held. Built: Wrath, Starfire, Moonfire, Insect Swarm
  (spell_dru_insect_swarm: the T8 relic's share), Starfall (spell_dru_starfall_dummy: two stars at random, cast.ts randomResize; its
  splash spell_dru_starfall_aoe without the star's target: cast.ts areaHook, the area hooks on enemy areas at the caster and at a
  target, which no path ran before; the splash 53190 at TARGET_DEST_TARGET_ENEMY 53 cast at each hit target, launchTriggerNeedsTarget),
  Faerie Fire, Innervate, Barkskin. Procs: Eclipse (spell_dru_eclipse: Wrath 60 %, Starfire 100 %, 30 s per side in the holder's
  script state), the Glyph of Starfire (Moonfire + 3 s up to + 9 s), Owlkin Frenzy (the class's base mana), Moonkin Form's passive proc
  (not from area spells), the T10 2P Omen of Doom 70721 and 4P Languish 71023 (castDelayedWithPeriodicAmount).
- **Hurricane 48467** — built 22 Dec 2026 (area.ts: a persistent area of held effects only, MOD_DECREASE_SPEED and MOD_MELEE_HASTE, beside
  its damage tick 48466; bots.ts stopThinHurricane: mod-playerbots' "hurricane channel check"; tests/engine-hurricane.test.ts): on the
  kit and the bar, ground-targeted, and in balance-druid.json at 3 enemies. No AzerothCore reference run.
- **Typhoon 61384** — built 24 Dec 2026 (tests/engine-typhoon.test.ts): its trigger 53227 is launched at the druid (a 104° cone, 30 yd,
  1190 nature damage, a knockback of 15 yd/s, about 11 yd, −50 % speed for 6 s; bosses and the rooted are not thrown). The press sends no
  point: its SpellMissile row 1263 has Flags 1 (Wow.exe 0x80c821–0x80c83c). On the kit and the bar; the bots cast it by a playbook rule
  only (Saurfang, 25 players), it is not in balance-druid.json. The premade's Glyph of Typhoon, which stops the knockback, is out for the Glyph of Dash
  (our choice, from the other druid premades). Not built: the trajectory's own range (SIC l.5279–5294; the effect there is a DUMMY without a
  script). No AzerothCore reference run.
- **Force of Nature 33831** — built 17 Dec 2026 (src/engine/guardians.ts; tests/engine-guardians.test.ts): on the kit and the bar, a
  ground-targeted press. In balance-druid.json since the same day, at the target's position (Bot rotations, "Guardians in the
  rotations"). See "The full-kits merge", Guardians.
- **Starfall in an animal form** (its aura removed, DRU l.1027–1032) — an error where met; a Balance Druid in cat or bear form is not
  played.
- **The Balance Druid's bot** — built 13 Dec 2026 (server/rotations/balance-druid.json; see Bot rotations).
- **Moonkin Aura, Earth and Moon, Faerie Fire from the provider table** — simplified (not his casts) — spec S5.
- **The Feral Druid in cat form, a manual starter** (11 Dec 2026; tests/training-feral-druid.test.ts; stand-in for a melee). Built: the form held
  from the build; energy as her power (InitDataForForm); the form's weapon (SpellShapeshiftForm.dbc attackSpeed 1000 ms, the level-60 range
  × the attack speed, normalized 2.4: sheet.ts Weapon.formLevel); the feral attack power (every weapon's getFeralBonus, Predatory Strikes'
  level and weapon shares); auto attack, Mangle (Cat) (its combo point in EffectWeaponDmg, its +30 % bleed debuff: MOD_MECHANIC_DAMAGE_TAKEN_
  PERCENT in both damage-taken paths, Shred and Maul counted as bleeds), Shred (behind the target only: spell_custom_attr, the new refusal
  `behind` with SPELL_FAILED_NOT_BEHIND; Rend and Tear on a bleeding target), Rake, Rip (spell_dru_rip), Ferocious Bite (its extra energy and
  combo point share, Rend and Tear's crit), Savage Roar (its buff 62071), Tiger's Fury (King of the Jungle's energy; its +80 physical damage
  folded into the weapon: held.ts MOD_DAMAGE_DONE of the physical school), Berserk, Faerie Fire (Feral), Swipe (Cat), Claw, Maim; Leader of
  the Pack's heal (Improved), Glyph of Shred, Feral Swiftness's dodge (a talent's script cast in the sheet), Predatory Strikes (its
  ADD_TARGET_TRIGGER 109 since 18 Dec 2026: a finisher's 20 % per combo point for Predator's Swiftness 69369, cast.ts prepareHitTriggers). Wrath's
  Improved Insect Swarm (the Balance Druid's) came with Ferocious Bite's EffectSchoolDMG case. Missing:
  - **Prowl, Pounce, Ravage** — not in the kit: Prowl cannot be cast in combat (Spell.dbc Attributes 0x1a140010 holds SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL 0x10000000), so the two openers
    have no use once the boss is pulled.
  - **Dash 33357** — not in the kit: spell_dru_dash (its speed only in cat form) and a speed aura on the human's mover.
  - **Feral Charge - Cat 49376 and - Bear 16979** — not in the kit: the leap (SPELL_EFFECT_CHARGE 96 and JUMP_DEST 42 at the target's back)
    and its triggers (root 45334, interrupt 19675, daze 50259, the leap 61138).
  - **Weapon enchants in the form**: AzerothCore lets them proc in cat (CastItemCombatSpell P l.7435–7438); ours follow the sheet's hand as
    before — not checked against a reference run.
  - No bot rotation, no boss fight played.
- **The Feral Druid as a bear, a manual starter** (11 Dec 2026; tests/training-feral-druid.test.ts; stand-in for a tank). Built: Dire Bear
  Form held from the build; rage from 0 at the pull (Unit::setPowerType; the pre-pull refill now goes by the power type, not the class);
  Mangle (Bear), Lacerate, Maul, Swipe (Bear), Faerie Fire (Feral), Demoralizing Roar, Growl, Challenging Roar, Barkskin, Berserk; Enrage
  (spell_dru_enrage: King of the Jungle's 51185, the T10 4P's Enraged Defense 70725; the armour cut of spell_dru_bear_form_passive folded
  into the sheet: held.ts SCRIPT_HELD), Frenzied Regeneration (spell_dru_frenzied_regeneration), Survival Instincts (its health 50322 with
  the glyph's 45 %), Savage Defense (a class passive now, specs.ts CLASS_PASSIVES gated by the form; spell_dru_savage_defense's one-hit
  absorb of 25 % attack power). Missing:
  - **Feral Charge (Bear)** — not in the kit (above); Maul is not checked as an on-next-swing replacement against a reference run (it hits
    through the runner's Heroic Strike path).
  - **The bear's threat** (the form's threat modifier, Maul's and Lacerate's bonus threat) — read from the generic paths, not checked
    against a reference run; no tank swap or boss fight played.
- **A druid's forms in the fight** — built 17 Dec 2026 (stance.ts setStance, spells/power.ts, clientInput.ts): every druid's bar has her
  other form (Dire Bear for Restoration, Balance and cat; Cat for the bear) and, through autoUnshift, her caster-form spells. Built from the
  source: HandleAuraModShapeshift's apply and removal (SAE l.2009–2270: the movement impairing auras, IsRemovedOnShapeLost, the next-swing
  spell's cancel, rage from 0, energy kept, Furor's 17099 and 17057), the kept mana and energy with their regeneration (Player::RegenerateAll),
  the form's cost from the kept mana, Innervate in a form, HandleCancelAuraOpcode, the client's toggle of an active form (0x80da80 →
  0x802cb0) and its autoUnshift (0x80ac90, 0x72bac0, 0x71b130, 0x726ce0). Missing:
  - **secureAbilityToggle's 1.5 s guard** (0x807d40 over the client's cooldown history at 0xd3f5ac: an entry of the spell started less than
    1500 ms ago; 0x805d70 adds one at the press of a spell with a GCD): when an entry leaves the list is not traced; a press of a held
    toggle always cancels it — simplified — clientInput.ts clientPress.
  - **The toggle of other spells with an activeIconID** — built 17 Dec 2026 (clientInput.ts clientToggleHeld, clientCancelAura; see the
    full-kits merge's entry).
  - **Nordrassil Harness's and Regalia's bonuses at the form's end, the Improved Barkskin armour, Dash's recalculation, a disarm in a form**
    (SAE l.2186–2198, l.1517–1522, l.2260–2270) — not modelled: none of the premades holds them; the Master Shapeshifter and Heart of the Wild
    boosts come with the sheet.
  - **The swing timer at a form change**: kept (InitDataForForm's SetAttackTime leaves m_attackTimer), moved only by a change of the attack
    speed percentage — not checked against a reference run.
  - **The bots never shift** (server/rotations unchanged); a bot's cast of another form would work through the same path.
  - **No reference run** of a shift (the power values, Furor's rolls, the kept mana's regeneration) — not checked.
  - **The form's model**: cat and bear show the druid's own model in the 3D view, not the form's display (SpellShapeshiftForm.dbc
    creature display by race) — seen in the browser, 11 Dec 2026.
  - No bot rotation.

## Warrior

- **Fury and Protection, manual starters** (11 Dec 2026; tests/training-warrior.test.ts; stand-ins for a melee or a tank). Built:
  - **Rage** (spells/rage.ts): Unit::RewardRage for the swings dealt (dodge, parry and full block give the clean damage, a crit doubles the
    hit factor) and the damage taken (Berserker Rage triples it), −2 every 2 s out of combat, the cost and refusal "nicht genug Wut", the
    HUD's red bar. Rage keeps its maximum when the sheet is remade (held.ts, received.ts, charmAi.ts read mana users only).
  - **The Attack button** (6603) on both bars: a warrior starts at 0 rage and needs the white swing first.
  - **Fury**: Bloodthirst (and its heal 23885), Whirlwind (both hands' strikes: the off hand's 44949 is refused without an off-hand weapon,
    CheckItems S l.8059–8090), Slam, Heroic Strike (+35 % on dazed), Cleave, Execute (the rage it eats, the glyph), Berserker Rage,
    Recklessness, Death Wish, Heroic Fury, Bloodrage, Battle Shout, Pummel, Sunder Armor. Scripts: Deep Wounds, the T10 2P/4P's extra charge
    (Slam!); default procs: Flurry, Unbridled Wrath, Blood Drinker.
  - **Protection** (Defensive Stance): Shield Slam (its capped block value, SE l.360–369), Revenge (AURA_STATE_DEFENSE: set 5 s by a dodge,
    parry or block of a melee-based hit, procs.ts reactives), Devastate (its Sunder Armor and the stacks' bonus, the glyph's extra stack),
    Thunder Clap, Shockwave (+ the attack power's percent, SE l.373–379), Concussion Blow, Shield Block, Shield Wall, Last Stand, Taunt,
    Demoralizing Shout, Shield Bash (a complete block: SPELL_MISS_BLOCK now rolled, melee.ts meleeSpellHit), Spell Reflection's aura.
    Scripts: Sword and Board, Damage Shield, Glyph of Blocking, the T10 4P's Stoicism.
  - The training dummy is inert (UnitDef.inert): a stun or root lands and only removes its dodge, parry and block.
  Missing:
  - **Spell Reflection's reflect roll** — built for a boss module's direct spell (19 Dec 2026, taken.ts reflected: of the bosses' spells only
    Deathchill Blast 70906 can be reflected; the rest have NO_REFLECTION or another class); a runner's spell at a holder (a dominated
    player's) is still an error (cast.ts rollHit).
  - **Sudden Death and the T10 4P's Sudden Death path** — built for the Arms Warrior (17 Dec 2026, below).
  - **The full kits** (17 Dec 2026; tests/engine-warrior-kit.test.ts). Built: the stances as casts (specs.ts STANCE_SPELLS, stance.ts setStance:
    the sheet remade with CharacterInput.stance, rage cut to Stance Mastery's and Tactical Mastery's 250 by keptRage, SAE l.2203–2242; the
    stance's own held auras dropped by IsRemovedOnShapeLost; the client drops a press of the held stance, Wow.exe 0x802cb0/0x802f80,
    clientInput.ts clientToggleHeld and clientCancelAura); SPELL_EFFECT_CHARGE (spells/charge.ts: a spline at 42 yd/s to the target's reach, the attack on arrival, SE
    l.5164–5203) for Intercept (both specs) and Charge (Protection in any stance and in combat through Warbringer: MOD_IGNORE_SHAPESHIFT
    and ABILITY_IGNORE_AURASTATE, castable.ts; Fury in Battle Stance out of combat, runes.ts inCombatAt); the client's minimum range (8 yd, clientTargets.ts); Enraged Regeneration's
    AURA_STATE_ENRAGE (castable.ts hasEnrageState); Heroic Throw, Shattering Throw (spell_warr_shattering_throw), Demoralizing Shout,
    Challenging Shout, Taunt, Thunder Clap for Fury, Retaliation (spell_warr_retaliation), Mocking Blow (spell_warr_mocking_blow),
    Vigilance (spell_warr_vigilance: 68066 and the threat redirect 59665, the Taunt reset 50725), Recklessness and Pummel for Protection.
  - **Commanding Shout and Blood Pact** (18 Dec 2026, unchecked: no smoke test, golden not run, not seen in the browser):
    MOD_INCREASE_HEALTH_2 230's HandleAuraModIncreaseMaxHealth (SAE l.4511–4532) is built (stamina.ts updateMaxHealth2 /
    reapplyMaxHealth2, auras.ts refresh, cast.ts AURAS_BUILT, petSheet.ts fold). Commanding Shout 47440 is on the Fury, Arms and
    Protection kits and bars (Warcraft Tavern's warrior guides: with paladins on Battle Shout, or no warlock with Blood Pact); Blood
    Pact 47982 autocasts on the Imp (Warcraft Tavern's Destruction guide). Missing: the received/provider path (providers.ts BUFF_AURAS
    lacks 230, so a raid without a warrior or Imp gets no 230 provision), the 230 stacking rule against Blood Pact (the same
    SPELL_SPECIFIC group in AzerothCore, not checked here), the bots' use of Commanding Shout (the rotation is unchanged).
  - **Intervene** — not in the kit: its aura 59667 (SPELL_AURA_ADD_CASTER_HIT_TRIGGER 111, the intercept of the next attack) is not built.
  - **Victory Rush, Piercing Howl, Intimidating Shout, Disarm** — not in the kits (no raid use in the premades' play: the
    guides' lists name none of them for an ICC raider of these specs). Overpower and Rend are in the Arms kit (17 Dec 2026, below).
  - **Defensive Tactics** (override 831) — an error at a stance change (stance.ts keptRage); no premade holds it.
  - **Glyphs of Vigilance and of Salvation** — errors where met (scripts); no premade holds them.
  - **A charge's path** — straight, no collision or path (an open room only).
  - **Retaliation across a stance change** — stays, as AzerothCore's SPELL_ATTR0 0x10000 keeps it (IsRemovedOnShapeLost).
  - **The attacker's reactive states** — built 17 Dec 2026 for a warrior (procs.ts attackerReactives, U l.12506–12517): a dodged
    melee-based hit gives one combo point on the target, cleared 5 s later (runner.ts, UpdateReactives U l.13038–13043). Fury and
    Protection gain it too and cast no Overpower; golden unchanged. A hunter pet's Wolverine Bite (l.12519–12523) is not built.
  - **The Hunter's parry state** (AURA_STATE_HUNTER_PARRY) — not built (a hunter's parry sets nothing).
  - **A stun or root on a creature that acts** (a boss) — still an error; only the inert dummy takes one (and since 17 Dec 2026 the
    Blood Beasts, the controlled creatures and the pets and guardians: see Bot rotations, "Guardians in the rotations").
  - In the lab the Protection Warrior replaces Durgur (raid.ts labStandInPool [Fable, 11 Dec 2026]: the dummy raid's last tank when the
    default raid's pool has no tank; tests/engine-raid-stand-in.test.ts).
  - Fury has a bot rotation since 17 Dec 2026 (see Bot rotations); Protection none yet. No boss fight played by hand;
    the browser check is the dummy only (Fury as Kalexand, Protection as Durgur: rage, Bloodthirst, Whirlwind, Shield Slam, Devastate's
    Sunder Armor, Revenge refused without the defense state; 17 Dec 2026 Fury again with two Glorenzelg: 13 white swings of both hands
    in about 12 s, Bloodthirst, Whirlwind's main- and off-hand strikes).
  - **Titan's Grip** (17 Dec 2026): the Fury premade holds two Glorenzelg 50070 (Wowhead's Phase 4 BiS list names only two-handers;
    the lowest version, as Fable's Frost DK rule of 6 Dec 2026), the talent's effect 155 adds 49152, whose −10 % damage AzerothCore
    sets in AuraEffect::CalculateAmount (SAE l.528–547) when both hands hold a weapon or shield and one is a two-hander (sheet.ts).
- **Arms Warrior** (spec key `warrior:melee:arms`, 17 Dec 2026; tests/engine-spec-arms.test.ts; not in the default raid). The
  premade `PremadeSpecName.1.0 = arms pve`, Battle Stance held (mod-playerbots' ArmsWarriorStrategy.cpp l.100–107; Wowhead's PvE rotation
  has no stance dance). Gear from Wowhead's Arms Phase 4 BiS list (Babyhoof, updated 2024-01-07, read 17 Dec 2026): the T10 set, Oathbinder
  50425 (a polearm: Poleaxe Specialization), Lana'thel's Chain, Ashen Band of Vengeance, Frostbrood Sapphire Ring, Deathbringer's Will,
  Death's Verdict, Fal'inrush; enchants and gems as Fury's (the Arms enchant guide agrees). Built:
  - Mortal Strike, Rend (spell_warr_rend: the weapon part, +35 % above 75 % health), Overpower (the dodge's combo point; Taste for Blood
    60503 by ABILITY_IGNORE_AURASTATE: no combo point needed, none taken, S l.5978–5990; Unrelenting Assault's 64849/64850 at a casting
    player, spell_warr_overpower), Bladestorm (its Whirlwind 50622, ALLOW_ONLY_ABILITY), Sweeping Strikes (spell_warr_sweeping_strikes:
    12723 with the unmitigated damage at a nearby enemy, 26654 for Execute above 20 %), Sudden Death (spell_warr_extra_proc and
    spell_warr_weapon_required_proc; 52437 lets Execute go above 20 %, U l.7469–7472, and Execute keeps the talent's 10 rage), the T10 4P's
    Sudden Death path (70849, 52437, 71069), Juggernaut (spell_warr_charge's 65156; Charge in combat by its ABILITY_IGNORE_AURASTATE of
    misc 1). Trauma 46857, Wrecking Crew's Enrage 57522, Taste for Blood, Deep Wounds as default procs.
  - Bot rotation server/rotations/arms-warrior.json (Wowhead's Arms rotation, Babyhoof, read 17 Dec 2026; mod-playerbots for Battle Shout,
    Bloodrage and Heroic Strike's 60 rage). On the dummy (seed 1, 120 s): about 6,700 damage per second, Overpower 17, Execute by Sudden
    Death 8, Mortal Strike 12, Slam 18, Bladestorm 2.
  Missing:
  - **Hit and expertise** — the BiS list's gear gives 6.215 % melee hit (171 rating and the race's 1 %) against the 8 % cap of a level 83
    boss, 1.785 % short, and 19 expertise (125 rating and Strength of Arms' 4) against 26 for dodge, 7 short. No item swapped (the
    brief's rule); the premade misses and is dodged more than a capped Arms Warrior.
  - **Blood Frenzy** (29859) — built 18 Dec 2026 (SPELL_AURA_ADD_TARGET_TRIGGER 109, cast.ts doTriggersOnSpellHit): Rend and Deep Wounds'
    12721 put 30070 (+4 % physical damage taken) on the target at 100 %, its endless duration set to the cast spell's own aura's (S
    l.3392–3405); tests/engine-add-target-trigger.test.ts. Its 138 haste part is the sheet's. 30070 and a rogue's Savage Combat 58683 share
    spell_group 1108 (their first ranks 30069 and 58684, rule 4), which stacking.ts applies; not checked in a fight holding both.
    Unfinished (18 Dec 2026): after the second merge of training-engine (Holy Priest, Subtlety Rogue, Beast Mastery Hunter) the export,
    tsc, golden and tests/engine-add-target-trigger.test.ts were not run again; the new specs' 109 auras (a Subtlety Rogue's Relentless
    Strikes?) are not listed or checked.
  - **Not in the kit**: Commanding Shout (MOD_INCREASE_HEALTH_2 not built, as above), Intervene (as above), Piercing Howl,
    Intimidating Shout, Victory Rush, Disarm (the guide names none for a raid); Bloodthirst, Death Wish and Heroic Fury (Fury talents).
  - **The rotation** leaves out Recklessness (Berserker Stance only: no stance dance), Sweeping Strikes (the guide's AoE rotation) and
    Shattering Throw, and the guide's check that Rend outlasts Bladestorm (no condition reads a debuff's time left as at least).
  - **Left out of the gear**: Shadowmourne (a legendary) and the Ruby Sanctum items (Penumbra Pendant, Sharpened Twilight Scale), as for
    every premade.
  - No browser check; the start page has no spec choice, so a human cannot pick Arms.
- **Fury against the reference server: rage** — not compared (Kit parity compares hits, costs and auras, not rage per swing or hit taken):
  - **Rage edge cases where the engine differs, with no effect against a boss**. AzerothCore gives the attacker rage for fully absorbed
    spell and periodic damage too (U l.1146–1154); the engine gives it for white swings only. AzerothCore gives the victim rage only
    when it survives the hit (U l.1292–1297); the engine's takenRage runs before the death check (combat.ts l.578).
  - **Enrage and Wrecking Crew**: the premade holds neither talent (characters.json specs warrior:melee), so neither is captured.
- **Thunder Clap and Demoralizing Shout (and a druid tank's Demoralizing Roar)** — not modelled (`notBuilt` events) —
  providers, raidBuffs.ts — NR S5a4.
- **Sunder Armor's build-up** — simplified (five stacks from the pull [I]) — raidBuffs.ts — engine-raid-debuffs.test.ts
  l.113; spec S5.
- **Pummel through bots.ts's table** — simplified — bots.ts INTERRUPT — RT S1c.

## Shaman

- **The Elemental Shaman, a manual starter** (11 Dec 2026; tests/training-shaman.test.ts, browser on the dummy as Yegos): Lightning Bolt,
  Chain Lightning (a magic chain: 10 yd jumps, bouncing far, SearchChainTargets S l.2204–2238), Flame Shock, Lava Burst (its sure crit on
  her Flame Shock, U l.9096–9103), Earth Shock, Frost Shock, Elemental Mastery, Wind Shear, Purge, Water Shield, Lightning Shield. Scripts
  built (scripts/shaman.ts): Flame Shock's Lava Flows, Lightning Shield's charge damage, Elemental Focus, Lightning Overload, Clearcasting's
  Elemental Oath, the T10 2P (Elemental Mastery's cooldown) and 4P (Flame Shock longer, its ticks with it), the Thunderstorm glyph and the
  Totem of Wrath glyph's checks. Thunderstorm is built since 17 Dec 2026; the bots use it for mana since 25 Dec 2026;
  totems (built 17 Dec 2026: see "The shaman's totems" below); Heroism and the heals are on her bar since 17 Dec 2026 (below);
  **Bloodlust, Fire Nova, Hex, Earth Shield** (other specs); **the shoulder visual 72958** (a cosmetic
  periodic trigger, skipped by runner.ts COSMETIC_PASSIVE_TRIGGERS); spell_jump_distance (not exported; no kit spell has a row checked);
  no bot rotation.
- **The Restoration Shaman, a manual starter** (11 Dec 2026; tests/training-shaman.test.ts; stand-in for Khaonan): Riptide, Chain Heal
  (its largest-deficit jumps and Riptide's × 1.25), Healing Wave, Lesser Healing Wave, Earth Shield, Nature's Swiftness, Tidal Force,
  Cleanse Spirit, Water Shield, Wind Shear. Ancestral Awakening 52759 is helpful (its target 56, read as harmful before 11 Dec 2026).
  Missing (Mana Tide, the totems and Healing Stream built 17 Dec 2026: see below; Earthliving's weapon proc too): the browser
  check of the stand-in for Khaonan is still owed.
- **The Enhancement Shaman, a manual starter** (11 Dec 2026; tests/training-enhancement-shaman.test.ts; stand-in for a melee): auto attack,
  Stormstrike (its strikes 32175 and 32176; melee.ts weaponEffectDamage's shaman case), Lava Lash (spell_sha_lava_lash), Earth, Flame and Frost
  Shock, Lightning Bolt, Chain Lightning, Shamanistic Rage (spell_sha_shamanistic_rage), Wind Shear, Lightning Shield (held from the build with its
  charges). The weapon imbues put on before the pull (specs.ts SPECS imbues: Windfury Weapon on the main hand, Flametongue Weapon on the off hand;
  their ITEM_ENCHANTMENT_TYPE_EQUIP_SPELL auras held with the slot as the cast item, sheet.ts imbueSlots): spell_sha_windfury_weapon (two strikes
  a proc, 3 s cooldown), spell_sha_flametongue_weapon. Procs: Maelstrom Weapon (its stacks; the T10 4P's Maelstrom Power on the fifth: a new
  OnEffectApply CHANGE_AMOUNT hook, hooks.ts changeAmount), Static Shock (spends a Lightning Shield charge), Flurry (not from Windfury, Stormstrike
  or Lava Lash), Elemental Devastation (MOD_WEAPON_CRIT_PERCENT held: melee.ts playerCritPercentage), Improved Stormstrike. Missing:
  - **Casting an imbue at a weapon** (the item target, the 30 min, a new imbue replacing the old) — not built: the imbues hold the whole attempt.
  - **Windfury's attack power bonus** — AzerothCore reads Windfury Weapon rank 1's 46 a second of weapon speed (SHA l.2160–2161) whatever rank
    enchanted; the rank the premade enchants with, 58804, has 1250 there (its tooltip's attack power). Built as AzerothCore; to check
    against Rising Gods [Fable].
  - **The +25 % of every shaman weapon spell with Flametongue held** (SE l.3678–3680: AzerothCore's comment says Lava Lash, its code takes
    Stormstrike and Windfury Attack too; Lava Lash's own script adds its 25 % again) — built as AzerothCore; to check against Rising Gods [Fable].
  - **Feral Spirit** (two wolves) — built 17 Dec 2026, on the kit and the bar (see "The full-kits merge", Guardians); in the bot's
    enhancement rotation since the same day (Bot rotations, "Guardians in the rotations").
  - No bot rotation, no boss fight played.
- **A human in a class, role or spec the raid does not hold** (shaman, and later warrior and other specs) — provisional [Fable, 11 Dec 2026]:
  raid.ts standInOf puts the character in the last member of that role (name, role, place kept; class and spec changed; in the lab from
  labChoices' pool). A member of the same class and role in another spec does not hold the spec (17 Dec 2026): the last such member plays
  it in the chosen spec, before any other member of the role (ours [I]: the raid keeps its classes). The start page shows "ersetzt Yegos
  (Druide)"; the address carries `role=` and `spec=`, and the run's playbook holds the changed raid (recorded, replayed). Not done: a playbook step or `allow` entry bound to the replaced class (a decurse, a misdirect) is not
  remapped or listed per fight; raid buffs follow the new composition (the replaced class's buffs go).
- **The full shaman kits** (17 Dec 2026; tests/training-full-kits.test.ts; lists: Wowhead's Restoration, Elemental and Enhancement
  abilities guides and mod-playerbots' shaman strategies, cited at specs.ts KITS). New on every shaman bar (clicked, after the keyed row):
  - **Heroism 32182** (the raid is Alliance): spell_sha_heroism (SHA l.882–909) leaves out the raid members with Exhaustion 57723 or Sated
    57724 and gives each target Exhaustion; its MOD_MELEE_RANGED_HASTE (aura 192, swing.ts attackSpeedOf) and MOD_CASTING_SPEED_NOT_STACK
    (damage.ts castSpeedOf) are the runner's; on a model member they are held inert (a model's output reads no haste). The playbook's
    heroism rule (heroism.ts) stays for the model shamans.
  - **Purge 8012** (Restoration, Enhancement), **Cure Toxins 526** (Elemental, Enhancement: neither has Cleanse Spirit).
  - **The healing spells** Healing Wave, Lesser Healing Wave, Chain Heal on Elemental and Enhancement; **the damage spells** Lightning Bolt,
    Chain Lightning, Flame, Earth and Frost Shock on Restoration.
  - **Earthliving Weapon 51994** on the healer's main hand and **Flametongue Weapon 58790** on the Elemental's (SPECS imbues, held the whole
    attempt): spell_sha_earthliving_weapon (SHA l.712–755: 20 %, + Blessing of the Eternals' effect 1 below 35 % health, not from Earth
    Shield's heal) procs the HoT 52000.
  - **Reincarnation 21169** (spells/selfRes.ts): at death GetResurrectionSpellId's prio 1 (P l.12998–13000: the known 20608, no cooldown,
    the Glyph of Renewed Life 58059, which every premade has, or an Ankh); the death dialog's button names it; its use takes the Ankh unless
    the glyph's NO_REAGENT_USE covers it (P l.12900–12915) and starts its 30 min cooldown, so a second death in the attempt has none. It
    lives with 20 % health and mana. Bot shamans keep it at death but never use it — missing.
  - **Thunderstorm 59159** (Elemental) and **Ghost Wolf 2645** (every shaman): the charm stage's (17 Dec 2026), on the bars since its merge.
  - Left out: **the totems, Fire Nova, Mana Tide, Call of the Elements** (another stage, 17 Dec 2026);
    **Hex 51514** (a creature's polymorph is not built; the bosses are immune, adds are not);
    **Bloodlust** (Horde); **Ancestral Spirit, Water Walking, Water Breathing, Astral Recall, Far Sight,
    Rockbiter Weapon** (no use in an ICC fight); **Earth Shield and Riptide on Elemental and Enhancement** (talents they lack); **casting an
    imbue at a weapon** (above).
- **The shaman on the runner as a bot** (premades healer, melee, ranged; not in DEFAULT_RAID) — not modelled — no stage.
- **The shaman's totems** (17 Dec 2026; tests/engine-shaman-totems.test.ts) — built for a runner shaman. src/engine/summons.ts is the
  generic temporary summon (Spell::EffectSummonType SE l.2448–2557 with SummonProperties' category, type and slot; TempSummon's timed
  despawn TS l.66–90, its slot replacement TS l.229–244 and UnSummon TS l.292–330; the creature's name, reach and spells from
  creature_template, tools/character-data.ts `summonCreatures`, `summonProperties`); src/engine/totems.ts the totem layer (Totem.cpp:
  the owner's level, a passive totem casts its spells at itself, an active one is TotemAI's; its area auras are raid buff provisions
  owned by the totem, so a real totem and an abstract buff are never both counted; the owner's death or absence unsummons it);
  scripts/totems.ts Fire Nova (needs the fire totem: SPELL_FAILED_CUSTOM_ERROR_83, the shaman casts the burst at it), Totem of Wrath's
  glyph (63283, the AfterCast and the proc), Mana Tide (16191 → 39610 → 39609; the totem's health 10 % of the owner's, SE l.2548–2549) and Healing Stream (58761 →
  52042 with Restorative Totems and the glyph); the totems' spell power, hit and crit from the owner (U l.8216–8224, l.8544–8552,
  l.8892–8980, l.9280–9370; O l.3614–3620). The rotation condition `totem` ("My totem": mod-playerbots' slot rule, ShamanTriggers.cpp
  l.287–412: this totem within 30 yd, or Mana Tide in the water slot). Gaps:
  - **The model shamans' totems** (a shaman that is no runner) — still `notBuilt` provisions; a runner's kit totems leave that list.
  - **Not drawn** (no totem model or effect in the client view); no nameplate or target frame.
  - **Not targetable, not damageable**: no unit targets a totem; a boss that took a totem on its threat list (Magma's or Searing's
    damage) and swung at it would throw. Totem immunities (Totem::IsImmunedToSpellEffect TT l.182–217) are not built.
  - **Totemic Recall, Call of the Elements 66842, Fire Elemental Totem 2894, Earthbind, Stoneclaw, Grounding, Tremor, Cleansing** — not in
    the kits; Call of the Elements' action bar setup with it.
  - **Searing Totem's attack** — TotemAI's victim and range rules (TotemAI.cpp l.63–127) without the owner's getAttackerForHelper
    fallback; its 2.2 s cast is a wait then a triggered cast [I].
  - **Mana Tide at a model member** — a member without runner state keeps no mana: it gets nothing [I].
  - **MovePositionToFirstCollision** (S l.1769) for the place, and the totem's fall — not modelled (no walls near the casters) [I].
  - **The other guardians** — the guardian layer since 17 Dec 2026 (guardians.ts): the Shadowfiend, Force of Nature, Feral Spirit and
    Mirror Image, Raise Dead and Army of the Dead built; the Gargoyle not (see "The full-kits merge", Guardians).
- **Bloodlust (Horde); a model shaman's Mana Tide** (a runner's is built, 17 Dec 2026) — not modelled — NR S5b "Gaps"; spec S5 §S5b.
- **The raid's Heroism without a playbook rule** (raidHeroism.ts, 20 Dec 2026; profile "rising-gods") — 3 s after the pull; at Deathwhisper at the
  start of phase 2 [I]: the guides save it for then, most Rising Gods kills have none there. It falls away when the human plays a shaman and does
  not cast it; the HUD gives no hint for the moment.
- **The bots' consumables** (character/consumables.ts, consumables.ts, 20 Dec 2026) — chosen by Rising Gods' logs; where no log shows a spec, the
  choice is [I] (marked there). Not modelled: elixirs, scrolls, the mixology of alchemists, Feasts placed in the raid (Well Fed is held from
  the build), engineers' bombs, drums. A second potion goes 123 s after the pull (the logs' median) whatever the boss does.
- **The bots' threat drops** (threatDrops.ts, 20 Dec 2026) — at the threat hold already [I], where mod-playerbots waits until two enemies attack the bot.
  Invisibility is in no mage's kit; the shaman, the balance druid and the death knight have no drop and only wait. The Frost DK can therefore
  hold heroic Deathwhisper for the first seconds of phase 2.
- **Whether Exhaustion survives death** — not checked (no result recorded) — heroism.ts — spec S5 §S5b.

## Bot rotations (13 Dec 2026)

Nine rotations from Wowhead's Wrath Classic guides (author and date in each file's `source`), each checked with
`node tools/rotation-check.ts <spec>`: the bot's casts a minute on Saurfang 10N (rising-gods profile, seeds 1–5, the median) against
the Rising Gods players' (tools/uwu-rotations.ts, the uwu-logs fixtures). Fable's rule: a spell the players cast at a median of 0.5 a
minute or more passes inside their quartiles ×0.75…×1.25 (or ±1 cast a fight); healers and tanks are reported only. A spell neither
in the kit nor in the rotation (Hyperspeed Accelerators, racials) is informational. The rotations follow the guides; nothing is fitted
to the logs.

- **Passed:** Marksmanship (every judged spell), Retribution (every judged spell), Elemental except Chain Lightning, Enhancement's
  Stormstrike, Lava Lash, Lightning Bolt, Flame Shock, Shamanistic Rage.
- **Not passed, and why:**
  - **Affliction** — Drain Soul 0.66 a minute (band 1.17–2.92): the raid often wipes before 25 %.
  - **Frost DK** — Pestilence low, Icy Touch and Plague Strike high (Rising Gods spreads the diseases to the Blood Beasts with
    Pestilence; the rotation sees one target). Horn of Winter passes since 17 Dec 2026: 0.57 a minute (Rising Gods 1.08, band
    0.41–1.79); the filler entry rarely finds an empty global, so the buff's lapse paces it.
  - **Balance** — Moonfire 0.25 (Rising Gods 2.34; the guide casts it only while moving); Insect Swarm high (recast on the beasts).
  - **Shadow** — Mind Flay and Vampiric Touch low, Shadow Word: Pain high (the beasts), Mind Blast 3.88 where Rising Gods' median is
    0 (the Wowhead guide against the 3.3 play; no 3.3-era source was reachable: web.archive.org is not allowed from this machine).
  - **Elemental** — Chain Lightning: Rising Gods 3.83 a minute single target, the guide says Lightning Bolt (same open source question).
  - **Enhancement** — Fire Nova (Rising Gods 8.9 a minute) needs a fire totem: totems are not built; Earth Shock high as its stand-in;
    Lightning Shield low (recast only when gone); Chain Lightning on Maelstrom not in the rotation.
    **17 Dec 2026, with the totems** (server/rotations/enhancement-shaman.json, Warcraft Tavern's totems and Fire Nova): Fire Nova 6.87
    passes (band 2.76–12.75); Magma Totem 2.69 is high (Rising Gods 0.89, band 0.19–1.38: the guide keeps it up at all times, 21 s each;
    the players also drop it with Call of the Elements, 0.55, not built); Earth Shock 6.87 still high (band 0.94–4.14); the 300 s totems
    (Strength of Earth, Healing Stream, Windfury) once a fight, which the players place with Call of the Elements (no row of their own).
  - **Elemental, 17 Dec 2026, with the totems** (wowtbc.gg: Totem of Wrath, Mana Spring, Wrath of Air, each once a fight): Elemental
    Mastery 0.69 now just under its band (0.70–1.33); Flame Shock 1.68 and Chain Lightning as before.
  - **Restoration, 17 Dec 2026, with the totems** (wowtbc.gg: Stoneskin, Healing Stream, Wrath of Air, Flametongue; Mana Tide below 40 %
    mana, mod-playerbots' medium mana): reported, not judged; seed 1 casts Mana Tide once at 150 s and recasts Stoneskin once after
    walking more than 30 yd from it at the pull.
  - **Holy Paladin** (reported) — Holy Light 18 a minute against 38 (the bot heals below 85 % only, mod-playerbots' AlmostFullHealth);
    no judgement at all (a healer at range; Judgement is 10 yards); Beacon and Sacred Shield recast about twice as often (the main tank
    changes on Saurfang). Cleanse is in since 23 Dec 2026.
- **The common cause of the misses** — the bots dot and debuff every Blood Beast. mod-playerbots' DebuffTrigger casts a debuff only
  when the target lives its trigger's time at the group's estimated damage (GenericTriggers.cpp l.223–231, EstimatedLifetimeValue.cpp
  l.31–90). **Built (13 Dec 2026, later the same day):** src/engine/lifetime.ts with the rotation condition `lifetimeAtLeast`
  (editor: "My target's lifetime", enGB and deDE). The gear score reads item level and quality from AzerothCore's world dump
  (`node tools/item-levels.ts` writes src/generated/item-levels.json; no update in .pb-build/data/sql/updates changes either; Fable
  found the route). Each class trigger's own time is in the rotations: Faerie Fire 25 s, Moonfire's and Insect Swarm's 8 s, Shadow
  Word: Pain, Vampiric Touch, Devouring Plague and Serpent Sting 8 s, Flame Shock 6 s, Corruption, Unstable Affliction, Curse of
  Agony and Hunter's Mark 0.5 s; Icy Touch, Plague Strike and Haunt have none. tests/engine-lifetime-13dec.test.ts. The human's
  character counts as not a bot (PB leaves real players out); CanUseItem is taken as passing for the premades' own items.
  **Rotation check rerun with it** (Saurfang 10N RG, with the far-spike walk below): Balance's Insect Swarm 3.17 and Shadow Word: Pain
  0.61 now pass (were high); Drain Soul 1.32 passes. Now low where Rising Gods' players dot the beasts more than mod-playerbots' rule
  lets the bot: Vampiric Touch 3.43 (band 5.21–13.85), Devouring Plague 2.14 (2.67–5.28), Flame Shock 1.73 (1.80–4.12), Lava Burst
  4.01 (4.32–7.87), Corruption 2.37 (2.55–9.15). Unchanged misses: Moonfire, Mind Blast, Chain Lightning, Pestilence, Icy Touch and
  Plague Strike high; the hunter's Aspect of the Viper 0.53 is judged a miss now. The rule is mod-playerbots', not fitted: whether
  the bots should dot like the Rising Gods players instead is the owner's question.
- **The far-spike rule's walk** (found by the same failing test, 13 Dec 2026): its spot lay in Coldflame in 10H seed 7, the ranged
  stepped out (avoid aoe) and back every 100 ms and finished no cast; a spike lived 13.2 s. A reach rule's order now walks only while
  the spike is out of reach from where the bot stands (Order.reach, bots.ts), longest spike life over seeds 1–12 6.6 s. Not done: the
  rule's spot itself still ignores burning ground (a bot pushed out of reach by a zone walks back into it).
- **Fury** (17 Dec 2026, server/rotations/fury-warrior.json; mod-playerbots' FuryWarriorStrategy, the Wowhead guide's Sunder rule
  through mod-playerbots' CastSunderArmorAction): Bloodthirst, Whirlwind, Bloodrage, Death Wish pass. Not passed:
  - **Heroic Strike** 16.9 a minute (band 19.6–37.5) — checked first, per Fable, on our side: Flurry is up 88–89 % of the fight (the
    stream's aura events only show its first application, the refreshes are `spell` events); the rage per swing is Unit::RewardRage's.
    The bot swings about 40 times a minute against Rising Gods' players' about 58: the stand-in takes the Frost DK's place, so the raid
    has no 20 % melee haste (Improved Icy Talons or Windfury) and the bot fewer swings and less rage. The rage dump stays mod-playerbots'
    40 ("medium rage available", GenericTriggers.h l.53–75): the Wowhead guide names no figure ("when excess rage is present … will
    not delay the more important spells").
  - **Sunder Armor** 4.82 (band 0.68–4.35) — the bot sunders when no warrior tanks (PB WarriorActions.cpp l.48–73), as in this raid; its
    target is Saurfang, as the owner's playbook keeps the melee on him (beasts only in reach): the target choice is the playbook's.
  - Built for it: the rotation condition `anyDebuff` (anyone's debuff on the target: up, time left, stacks; editor and words in enGB and
    deDE), Revitalize's rage 48541 and energy 48540 (their value from the record: EffectEnergize's own case is the mana 48542's only),
    Titan's Grip (see Warrior).
- **Combat Rogue** (17 Dec 2026, server/rotations/combat-rogue.json; Wowhead, Simonize, 2023-03-15): Sinister Strike 22.1 (Rising Gods
  22.4), Slice and Dice 2.6 (2.5), Blade Flurry and Adrenaline Rush pass; since the same day Killing Spree 0.85 (0.80) and Tricks of
  the Trade on the main tank 1.71 (2.03) pass too. Not passed: Eviscerate 0.28 (4.45). The bot spends as many
  finishers (6.9 a minute against 7.0) but on Expose Armor 2.4 (no warrior sunders in this raid; the guide: the rogue keeps it up then)
  and Rupture 1.6 (the guide's finisher); Rising Gods' players use neither (fewer than a quarter cast them). The guide wins (Fable's
  rule). Built for it: Blade Flurry's script (spell_rog_blade_flurry: a random second target, 22482 with the unmitigated amount and the
  first hit's crit), the condition `comboBelow`, a targetless cast's check (Ruthlessness 14157: CheckExplicitTarget SI l.1873–1878).
  Fixed on the way: Slice and Dice, Adrenaline Rush and Blade Flurry named the target "self", and a finisher at "self" was never cast.
- **Protection Warrior** (17 Dec 2026, server/rotations/prot-warrior.json; Wowhead, Beanna, 2022-09-03; reported, not judged): Heroic
  Strike 12.5 (Rising Gods 20.9), Devastate 6.1 (13.3), Shield Slam 6.9, Revenge 4.2, Thunder Clap 1.3 (3.2), Shockwave 1.8, Shield
  Block 1.1, Demoralizing Shout 1.4. The rates are diluted: on Saurfang 10N (RG) the warrior dies at 98–221 s over seeds 1–5, earlier
  than the Protection Paladin. It blocks about a quarter of the hits (the paladin almost all, Holy Shield) and takes 3.07k a second to
  his 2.25k at about equal healing; its sheet (armour 31193, dodge 8.7, parry 20.4, block 18.8, block value 1520) is not checked against
  a reference character. Not tuned. Fixed on the way: Demoralizing Shout and Thunder Clap were cast out of reach at the pull (now with
  `targetInMeleeRange`). Built for it: stuns and roots on Saurfang's Blood Beasts (Shockwave; their creature_immunities −205 hold no
  stun or root): the beast stops, does not swing (AttackerStateUpdate U l.2776–2779) and cannot dodge, parry or block while controlled
  (U l.3067–3069, l.3099–3101, l.3116–3118).
- **Feral cat** (17 Dec 2026, server/rotations/feral-cat.json; Wowhead, NerdEgghead, 2022-09-16): Shred, Rake, Rip, Savage Roar,
  Tiger's Fury and Mangle pass. Not passed: Ferocious Bite 0 (Rising Gods 1.56; the guide's decision tree has none), Faerie Fire (Feral)
  0 (1.87; the guide: only when the raid asks). Shred follows mod-playerbots' triggers (combo points not full, or 90 energy): the
  guide's energy reserve needs the debuffs' timers. Built for it: an aura made of the effects the target is not immune to (Infected
  Wounds 58181 on a beast immune to snares: AddUnitTarget S l.2413–2416, the effect mask at S l.3252).
- **Feral bear** (17 Dec 2026, server/rotations/feral-bear.json; NerdEgghead, 2022-09-16; reported, not judged): Maul 13.8 (Rising
  Gods 20.3), Mangle 7.1 (9.1), Lacerate 6.4 (6.9), Swipe 3.5 (5.5), Faerie Fire 4.4 (1.9), Growl 2.1, Barkskin 0.8, Demoralizing Roar
  0.8 (0.0). Not in the rotation: Enrage (Rising Gods 0.76; the guide uses it at the pull only, and no condition reads the fight's
  start).
- **Restoration Shaman** (17 Dec 2026, server/rotations/resto-shaman.json; Wowhead, Woah, 2022-08-18; reported, not judged): Riptide
  6.6 (Rising Gods 4.9), Healing Wave 2.1 (4.4), Earth Shield 2.7 (1.3), Lesser Healing Wave 14.0 (0.0), **Chain Heal 0** (19.4). The
  guide: Chain Heal "whenever multiple people are injured, as long as it hits the maximum amount of targets": 4 with the premade's
  Glyph of Chain Heal; injured is mod-playerbots' 85 %. Checked on our side (Saurfang 10N RG, seed 1, 200 s): never 4 members at or
  below 85 %, 3 for 16 s; the likely cause was ours, the Blood Beasts' weak hits (calibrated 17 Dec 2026: recheck). Totems and Mana Tide in since
  17 Dec 2026 (see "Restoration, 17 Dec 2026" above). Left out: Cleanse Spirit (a cure entry could take it since 23 Dec 2026), Wind Shear (the playbook's interrupts).
- **Guardians in the rotations** (17 Dec 2026; tests/engine-guardian-rotations.test.ts). Each where its guide puts it, with
  mod-playerbots compared (read only, .pb-build/modules/mod-playerbots/src/Ai/Class/…):
  - Enhancement: Feral Spirit 51533 on cooldown after the totems and Lightning Shield, before Earth Shock (Warcraft Tavern's Enhancement
    guide, Venesh: "as soon as possible", opener Flame Shock, totems, Feral Spirit, Stormstrike; mod-playerbots EnhancementShamanStrategy.cpp
    l.41–44, Feral Spirit between Stormstrike and Earth Shock).
  - Fire: Mirror Image 55342 on cooldown before Fireball (wowtbc.gg's Fire Mage guide: the opener's first cast; mod-playerbots
    MageBoostStrategy GenericMageStrategy.cpp l.156–157, the "boost" trigger GenericTriggers.cpp l.315–325, which holds at every boss:
    AttackerCountValues.cpp l.54–108).
  - Shadow: Shadowfiend 34433 after Vampiric Touch and Devouring Plague, on cooldown (Warcraft Tavern's Shadow guide, Passion, the same
    author as the Wowhead guide: "at the start of the fight, or just before Bloodlust"; wowtbc.gg: before Bloodlust). mod-playerbots casts
    it at medium mana (GenericPriestStrategy.cpp l.29–33): the guide wins.
  - Balance: Force of Nature 33831 after Faerie Fire, on cooldown, at the target's position (wowtbc.gg's Balance opener; mod-playerbots
    DruidBoostStrategy GenericDruidStrategy.cpp l.100–103, its ground cast at the target's position PlayerbotAI.cpp l.3799–3804). No
    language change: a TARGET_FLAG_DEST_LOCATION spell with an aim and no point takes the target's position (castable.ts).
  - Measured (scratch, the spec in the default raid or a stand-in, Saurfang 10N, Rising Gods' profile, seeds 1–5, medians; Rising Gods'
    own counts not compared: tools/rotation-check.ts and tools/uwu-dps.ts found no Rising Gods players in data/uwu-cache, its /top answers
    missing): Feral Spirit 0.40 a minute (first at 5.5 s), own damage 8.37k → 9.05k a second, guardians and totems 0.47k → 0.67k;
    Mirror Image 0.41 (at 1.1 s), the images 0.08k a second, own 7.63k → 7.92k (in the spread); Shadowfiend 0.33 (at 6.8 s), own 6.14k →
    6.07k, lowest mana 11–31 % → 26–41 %; Force of Nature 0.41 (at 4.2 s), the treants 0.13k a second, own 8.99k → 9.45k (the spread).
  - Built for it: PetAI's owner victim of a bot (his aim's target: mod-playerbots' AttackAction calls Unit::Attack for a ranged bot too,
    AttackAction.cpp l.175–199, U l.7193–7202) and PetAI's auto selection for the guardians (SelectNearestTargetInAttackDistance with
    CanStartAttack and GetAggroRange, Creature.cpp l.1921–1960, l.2469–2482, l.3475–3518; the Treant's, Shadowfiend's and Spirit Wolf's
    detection_range from the world dump; factions' reactions, line of sight and the grid's order [I]); a missile keeps its target's
    effect mask (Mirror Image's Frostbolt 59638 at a boss immune to its snare; TargetInfo::effectMask S l.2413–2416, l.2632); a jump lands
    on a room's floor (movement.ts moveJump; the Spirit Wolves' Leap at Deathwhisper); a stun or root and a school immunity on a pet or
    guardian as on a player (auras.ts applyAura, cast.ts stunOrRootHeld, immunity.ts auraImmune: a dominated Yegos cyclones his own treant,
    an enemy to him under the charm, GetReactionTo U l.6894–6960; a creature's reaction to a pet is hostile, U l.7014–7040).
  - The throw sweep (scratch, Marrowgar, Deathwhisper and Saurfang × 10N, 10H, 25N × the default raid and the Enhancement and Shadow
    stand-ins × seeds 1–3, 240 s, Rising Gods' profile): before the change 3 of 81 runs threw (10H Shadow seed 3, 25N Enhancement seeds 1
    and 2), after it 3 (10H default seed 2, 10H Shadow seed 3, 25N Enhancement seed 2); every throw at
    Deathwhisper, from gaps the charms and adds reach with other draws (a charmed hunter's Steady Shot 49052 suspending a melee timer, a Cult Fanatic's melee at a totem, CanPierceImmuneAura of Abolish Disease 552 at a cycloned tank, Deathwhisper's
    71001 at a holder of MOD_ATTACKER_SPELL_HIT_CHANCE).
  - **The three throws fixed (17 Dec 2026; the sweep rebuilt as a scratch script: 0 of 81 throw; tests/engine-hun-steady.test.ts,
    tests/engine-charm-immunity.test.ts):**
    - The melee timers under a SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS cast (Unit::Update U l.588–624, a player only): held from the cast's
      start to its end, finished, cancelled or lost (swing.ts holdMeleeTimers, releaseMeleeTimers): a dominated hunter swings (Player::
      UpdateCharmedAI's Attack PU l.2072) and casts Steady Shot from its charm table. What reads or rescales a held timer meanwhile (haste,
      a sheet's haste, a form's, parry haste, Unit::Attack's off-hand delay) reads its value frozen at the hold (swing.ts timerClock); the
      ranged timer under a 0x20000 channel (Volley) now does too, where before it read it as running.
    - CanPierceImmuneAura with CanSpellProvideImmunityAgainstAura (SI l.1375–1382, l.2605–2685) and _LoadImmunityInfo's simple aura types
      (SI l.2256–2512): Abolish Disease 552 (IMMUNITY_PURGES_EFFECT, no immunity effect) pierces nothing, so at a cycloned player it is
      immune. Not built, errors: SPELL_AURA_MECHANIC_IMMUNITY_MASK's info (l.2277–2414), the MECHANIC_IMMUNITY spells with their own mask
      (l.2422–2440), the per-effect positivity (IsPositiveEffect) for MOD_IMMUNE_AURA_APPLY_SCHOOL (l.2665–2671).
    - mod-playerbots' own immunity refusal (PlayerbotAI::CanCastSpell PB l.3495–3509: `IsImmunedToSpell(spellInfo)`, no caster, so no
      friendly exception; Deep Freeze 44572 excepted): a bot's rotation passes over a spell its target is immune to, refused "immune"
      (view.ts ViewRefusal, after CheckCast; the tactics editor's trace words it in enGB and deDE). Every rotation target; the HUD's view of
      the human's buttons does not ask it. So the Restoration Druid no longer casts Abolish Disease at a cycloned tank (mod-playerbots
      picks the first member to cure and the action is impossible: no other target is tried).
    - **A module's direct spell lands every hit [I]** (taken.ts holderHitRoll) unless the victim holds Deterrence, Cloak of Shadows (a
      MOD_ATTACKER_SPELL_HIT_CHANCE sum below 0) or a reflect aura (19 Dec 2026: the server's own roll for those). So a boss spell never
      has its base miss (1 % at equal levels + 3), Bone Storm 69075 (the melee class) is never dodged, parried or blocked, and an Evasion
      does not help against it; building the roll for every victim changes the golden runs (its own declared step).
  - tests/engine-druid-bot.test.ts (17 Dec 2026): its Saurfang seed 1 and its decurse seed 11 failed since the ICC zone buff (30 % more
    health, damage and healing on the azerothcore profile; with World.iccBuff left unset both pass at 9bd9b7b). Re-picked by the tests'
    own rules: Saurfang seed 2 (the first with 20 casts or more in 120 s), the decurse seed 13 (the first in 1–20 whose adherents curse a
    member within 180 s). Not changed: tests/training-warlock.test.ts's Felhunter health (17560 for 13508 = × 1.3) fails at 9bd9b7b too,
    the ICC buff on the pet (Pet::AddToWorld).
  - tests/engine-pri-kills.test.ts (17 Dec 2026): Marrowgar 10N seed 1 had 48 of the 50 decisions with a spell the test asked of
    Stalorent since the ICC zone buff (the fight 167.05 s → 123.25 s; with World.iccBuff unset 71 decisions, at the same rate). No seed of
    1–16 reaches 50 in the shorter fight (44–49), so the count became a rate over the fight's own clock: 17.96 a minute, the strictest
    the count asked of the three fights without the buff (50 in Marrowgar's 167.05 s). Saurfang seed 1 stood at exactly 50 (19.0 a
    minute now).
  - tests/engine-scenario.test.ts's storm start (seed 7): the Combat Rogue took Marrowgar from the main tank 4 s after the pull since her
    axes and poisons, so the off tank's taunt walked him to the bait spot and charge 1 went to the main tank. Cause: her runner lacked
    Rogue Passive (DND) 21184 (MOD_THREAT -29 %, every rogue's with the skill line Combat 38): her threat was her full damage. Built
    (specs.ts CLASS_PASSIVES; tests/engine-rog-threat.test.ts); regenerate src/generated/characters.json (node tools/character-data.ts).

  - Discipline: Shadowfiend 34433 below 45 % mana at the boss since the same day (Wowhead's Discipline guide; see Discipline Priest).
    Not checked in the browser; no AzerothCore reference run.
- Horn of Winter, Killing Spree and Tricks of the Trade are in the kits and the rotations since 17 Dec 2026.
- **Combat Rogue's Eviscerate, checked 17 Dec 2026, unchanged:** the rotation's guide (Wowhead, Simonize), mod-playerbots
  (CombatRogueStrategy.cpp l.95–99: at 5 combo points Rupture ACTION_HIGH + 1 before Eviscerate ACTION_HIGH; Expose Armor ACTION_HIGH + 3,
  l.114–117) and Icy Veins' WotLK Combat guide (with Expose Armor duty the rogue keeps Expose Armor and Slice and Dice and spends the rest
  on Rupture; without it on Eviscerate) agree with the rotation: the low Eviscerate follows from Expose Armor and Rupture. Fable kept
  Expose Armor (17 Dec 2026). The guides state it as conditional on a warrior: Wowhead "In raids without Warriors for Sunder Armor, you
  will want to apply Expose Armor"; Icy Veins "If there is a Warrior in your group or another Rogue applying Expose Armor, then you will
  not need to use it yourself". combat-rogue.json already reads so (unchanged): Expose Armor only while no Sunder Armor 58567 is on the
  target (Sunder Armor 7386 has one rank in 3.3.5a, no spell_ranks chain, and triggers the aura 58567; Devastate casts 58567 too). Measured
  at Saurfang 10N (Rising Gods, seeds 1–5): this raid (no warrior) Expose Armor 2.0–2.4, Eviscerate 0–0.41, Rupture 1.2–2.0 a minute; with
  a Fury warrior stand-in for Kalexand, Expose Armor 0–0.39 (before the first Sunder), Eviscerate 0–0.78, Rupture 1.2–2.3.
  **The Rising Gods gap (Eviscerate 0.2 a minute against 3.7) is raid composition:** in data/uwu-cache's per-player casts 46 Combat
  rogues (ICC lower spire, all modes) cast Eviscerate 3.7 a minute (median) and Expose Armor 0 (one cast in all 46), and 45 of their 46
  fights show Sunder Armor or Devastate casts in the cached answers: their raids had a warrior. Ours has none, so the rogue holds Expose
  Armor. With a warrior the rest of the gap is the guide's Rupture at 5 combo points (most of Rising Gods' rogues cast none); the guide
  wins (Fable's rule). Whether this raid gets a warrior is the owner's.
- **Marksmanship's Hunter's Mark and Misdirection, decided 17 Dec 2026 [Fable]:** Misdirection at the pull and once after each
  Readiness, as Warcraft Tavern's Marksmanship guide (Nevermore). Wowhead says to use it "as much as possible on cooldown"; three of four
  sources make it conditional: Warcraft Tavern, mod-playerbots (only at low tank threat, GenericHunterStrategy.cpp l.68; LowTankThreatTrigger
  GenericTriggers.cpp l.178–192: the bot's threat above half the main tank's) and wowtbc.gg ("if appropriate"). Hunter's Mark on the boss
  only: Warcraft Tavern calls the mark mandatory; WoW Insider's lower-spire guide (Brian Wood, 21 Jan 2010) leaves it off Marrowgar's Bone
  Spikes and Deathwhisper's adds; wowtbc.gg "if assigned"; the boss only is our reading. mod-playerbots marks every target
  (GenericHunterStrategy.cpp l.62, HuntersMarkTrigger HunterTriggers.h l.148). Built for it: the conditions `castSince` (my cast of the
  entry's spell since my last cast of another, by the order of my own casts, state.ts castOrder, counted in cast.ts launch and launchNow)
  and `targetIsBoss` (view.ts targetBoss), with the tactics editor's forms and words in enGB and deDE; tests/engine-rotation-cast-since
  .test.ts. Measured at Saurfang 10N (Rising Gods, seeds 1–5): Misdirection 2.0–2.4 → 0.76–0.81 a minute (10.0 s and 27.4 s, after
  Readiness at 26.4 s; Rising Gods 0.2), Hunter's Mark 2.8–3.5 → 0.38–0.41 (once, on Saurfang at 11.5 s; Rising Gods 0.3), own damage
  8.0k → 8.2k a second (mean; seeds 7.2–8.7k → 7.9–8.4k). **For the owner:** saurfang.json sends the ranged and the hunters to the Blood
  Beasts first (targets: beast, slots ranged and hunters, pick farthest; the hunters' note "kill the Blood Beasts first"); the old
  rotation marked each beast, the new one marks none. Whether the hunter marks the beasts is the playbook's; no source above says.
- **Charm tables for every spec** (17 Dec 2026; a charmed hunter and a charmed Balance Druid had none, Deathwhisper 10H's Dominate
  Mind): charm.ts CHARM_PREMADES lists all 20. Built for them: the spell_linked_spell hit links (Repentance's −61840, Spell::
  DoTriggersOnSpellHit S l.3411–3424), the positivity of seven slot spells, every spec form cast back after a charm (Moonkin, Cat, Dire
  Bear, Shadowform, Defensive and Berserker Stance; Tree of Life before). The warlock's four table spells are built (17 Dec 2026,
  tests/engine-warlock-charm-spells.test.ts): Banish 18647 and Curse of Doom 47867 are refused at a raid player (TARGET_IS_PLAYER;
  Curse of Doom's case first, SI l.1908–1916), Death Coil 47860 (HEALTH_LEECH 9 with its 300 % heal, DIMINISHING_HORROR), Shadowflame
  61290 with its DoT 61291. Left: Curse of Doom's Doomguard 18662 (21 Dec 2026: its last tick killing a boss casts 18662 as an event only,
  the fight ends with his death; the Doomguard 11859, a SmartAI guardian, is not built; at any other XP target it throws, spell_warl_curse_of_doom);
  Banish's second cast at a banished creature never misses as immune (a creature holding a runner's school immunity is not built), so
  spell_warl_banish's removal is reached only by the script call; nothing checked in the browser or against an AzerothCore run.
  **Not built, in a table:** the Elemental Shaman's Thunderstorm 59159 (effect 98, knock back) and every shaman's Ghost Wolf 2645
  (shapeshift aura 36); the warriors' Intimidating Shout 5246 (implicit targets 22/15) and the druids' Dash 33357 are never asked (the
  melee branch and the Mages group skip those slots, PU l.2155–2191). A charmed Elemental Shaman that rolls one throws.
- **Browser** — seen in Saurfang 10N (13 Dec 2026): Ocnan, Stellena, Kalexand and Yegos decide their rotations' entries. The
  shamans, Retribution, Holy and Shadow are not in the default raid; they were checked in the tool only.
- **Built for these rotations:** conditions on energy, combo points and rage, "a buff came onto me after another" (Balance's eclipse
  order), the auto-repeat pass-over (PB HunterActions.cpp l.62–75); fixes found on the way: a pet's mana energize, a player's ranged
  attack time without a ranged weapon, Readiness resetting its own cooldown (category 0), Elemental Oath at a non-shaman,
  Water Shield's charges held, Improved Lay on Hands' trigger read from its record (tests/engine-rotation-conditions-13dec.test.ts
  covers the conditions; tests/engine-hun-rapid.test.ts Readiness after Chimera Shot and the 2000 ranged attack time; the other
  fixes have no own test yet). Found by the full suite after the rotations went in: a heal at a player's pet (castable.ts: a raid-side
  unit needs no unit definition, PB PartyMemberToHeal.cpp l.108–118), Kill Command with a dead pet (it passes, SI l.1806–1807),
  Unit::IsInPartyWith for a pet (its owner's group, U l.14735–14747), the meters' page names for proc spells and the cast bar's
  instants (only the boss's own casts). No own test yet for these but the suites they broke.
- **Tests pinned to the five reference rotations** (tests/reference-rotations.ts): every test whose subject is not the new bots runs
  with Blood DK, Fire, Restoration, Protection and Discipline only, as golden does, so the nine new runners do not move their figures.
  Two tests moved seeds instead (Deathwhisper 10H's bolt on a model player, Saurfang's Frost Trap slowing a beast: seed 13 → 1, 29 of
  seeds 1–60 slow one now).
- **Engine speed (criterion 2, tests/engine-speed.perf.ts):** 312 ms of thread CPU for a 30 s Marrowgar storm run at ca479ed,
  609 ms at 306102d (measured alone 13 Dec 2026): the new runners and their two pets take part in every fight (five casters before,
  nine and two pets now), and that work is real. **Speed work merged** (17 Dec 2026, commits 8def1bd–74452b3, "Engine speed, part
  1–4"; golden hashes unchanged, no test moved): caches that change no result (aura views per unit and per aura type, proc candidates,
  spell infos and proc entries, the spell mods of each op, passive buffs and their stack clashes, GCD categories, the cast item index,
  spell groups without key strings), the runner's scan without a closure per offer, and fewer views per decision (the off-GCD probe
  asks only entries that could be cast). Where the time goes now: the runner's own work (casts, hits, procs, ticks) about 45 %, the
  bots' rotation decisions about 25 %, the runner's scan about 8–10 % (so a due-time queue alone cannot reach the limit), bots.ts 8 %,
  raid buffs 3 %; the profile is flat. **The limit** is 1 s for the 12 units that cast through the runner (owner, 19 Dec 2026); a run takes
  about 590–770 ms of CPU at the least (12 runs three times on a quiet machine, 19 Dec 2026). A larger raid is a new decision.
- **Still open:** Holy Wrath at a stun-immune boss (its missile path is not built),
  charmer faction reactions across factions (Fire Nova and the totems: built 17 Dec 2026, see Shaman).

## Damage dealers against Rising Gods (17 Dec 2026; measured again 20 Dec 2026)

`node tools/uwu-dps.ts [spec ...] [--modes 10N,25N] [--seeds 1-3]` puts a damage spec on Saurfang (rising-gods) beside Rising Gods' players
of that spec in the cached Saurfang kills (6 a mode since the cache was refetched): damage to the boss a second (own, no pets), per spell
casts and hits a minute, crit rate, mean non-crit and crit, misses, share; the debuffs, idle time and buffs. A spec the default raid lacks
plays as a stand-in (raid.ts withStandIn) in runs of its own. Nothing below is tuned; the numbers are the tool's.

- **Damage a second (20 Dec 2026; ours in 10N, seeds 1-3, median | Rising Gods 10N | 25N, players in brackets; no pets):** Frost DK 10.6k |
  13.6k (2) | 11.1k (4); Unholy 8.1k | 7.9k (1) | 10.1k (6); Balance 9.4k | 7.8k (3) | 9.2k (12); Feral 8.1k | 18.5k (1) | 12.1k (3);
  Marksmanship 8.6k | 5.1k (4) | 8.9k (6); Beast Mastery 6.3k | - | 9.7k (1); Survival 8.5k | - | 7.9k (2); Fire 8.9k | 11.0k (4) | 13.2k (12);
  Arcane 9.8k | 9.4k (1) | 10.0k (4); Frost mage 6.2k | 8.5k (1) | 10.5k (1); Retribution 9.7k | 7.7k (1) | 10.3k (7); Shadow 7.5k | 10.6k (3) |
  11.6k (14); Assassination 9.7k | - | 8.8k (2); Combat 8.5k | 8.4k (1) | 14.9k (3); Subtlety 7.7k | none; Elemental 7.6k | 12.6k (1) | 10.1k (3);
  Enhancement 9.5k | - | 12.2k (3); Affliction 9.0k | 8.3k (1) | 11.4k (3); Demonology 7.3k | 7.4k (3) | 10.3k (4); Destruction 7.8k | none; Arms
  7.9k | 5.3k (1) | 7.6k (1); Fury 8.4k | 12.9k (2) | 14.0k (13). Most groups hold one to four players: their spread is wide.
  **10H (seeds 1-5, before the fixes of 20 Dec; ours | Rising Gods):** Balance 7.1k | 11.0k (4); Marksmanship 5.9k | 10.8k (3); Fire 6.2k | 12.8k (3);
  Combat 6.2k | 9.8k (1); Affliction 6.2k | 11.3k (1).
- **Why the rest is open, as far as the logs show it:**
  - Gear: the premades wear item level 251; the logs do not show the players' gear, their crit (the 10H casters about 75 %) and hits do. With
    the same casts a minute, Elemental's Lightning Bolt is 23 % stronger there, Shadow's Mind Flay 31 %.
  - Heroism or Bloodlust: in every Rising Gods kill, not in these numbers (a shaman in the default raid since 20 Dec 2026). With a Restoration Shaman for the druid healer
    (10N, seeds 1-5; without | with Heroism): Frost DK 10.5 | 10.5k, Balance 9.6 | 10.1k, Affliction 8.7 | 9.8k, Fire 9.5 | 10.1k,
    Marksmanship 8.2 | 8.8k, Combat 8.4 | 8.5k.
  - Flask, food, potions and a shaman's Heroism: none in these numbers; the bots have them since 20 Dec 2026 (after it; not measured again here).
  - A melee stand-in replaces the Frost DK and with it Improved Icy Talons' 20 % melee haste: fewer white swings for Feral and Fury. Feral's and
    Fury's bleeds lack another player's +30 % (Mangle, Trauma).
  - One paladin: mod-playerbots' planner gives the physical damage dealers Might; on Rising Gods the DK, the rogue and the cat had Kings (3 of 3).
  - Elemental's Lava Burst crits 13.9k | 18.4k, beside Lightning Bolt 1.08 | 1.17 times: the Glyph of Lava, which the premade does not wear, would
    do that [inferred: the logs do not show glyphs].
- **Not seen in the logs: whether an overloaded Chain Lightning overloads again on Rising Gods** - as AzerothCore (no) - scripts/shaman.ts - 138 hits of
  49269 on 425 of 49271, which fits both.
- **Not built, no spec of ours holds them:** Starfire's 5481, Brambles on Thorns, MOD_DAMAGE_DONE_VERSUS_AURASTATE (damage.ts pctDone), the crits by the Glyph
  of Fire Blast, Shiv and Sacred Shield (rolls.ts critChance). tests/engine-class-scripts.test.ts fails for a class script value it does not know.
- **The engine's formulas, checked on the way (consistent with AzerothCore, nothing found):** our mean non-crit Fireball matches the
  AzerothCore formula from the sheet within about 5 % (SP 2715 at 20 s, Empowered Fire's 1.15, Fire Power and Spell Impact added as
  spell mods, Playing with Fire, Earth and Moon, Molten Fury below 35 %); a spell crit is 1.80 × (1.5 × the meta gem's 1.03, Burnout on
  the bonus, U l.9200–9237); the crit chances at the boss are the sheet's less the level-83 suppression of 4.8 (U l.3693–3705, melee.ts
  critFromSkillDiff) plus Heart of the Crusader, as the hits show; the boss's armour 9589 → 7287 with Expose Armor and Faerie Fire
  (melee.ts creatureArmor); Killing Machine procs 5.2–7.0 a minute (Rising Gods 6.0), Freezing Fog 1.6–2.2 (1.5).
- **Not added: mod-playerbots' Life Tap at priority 95 below Playerbots.LowMana** (GenericWarlockStrategy.cpp l.23–30).
- **Built: the ICC zone buff (17 Dec 2026)** — src/engine/iccBuff.ts, a server-profile value (ICC_BUFF_PERCENT): "azerothcore" 30 % in
  every mode, the reference server's own setting (container wotlk-browser-ac-worldserver, /azerothcore/env/dist/etc/worldserver.conf
  l.4739–4740 `ICC.Buff.Alliance = 73828`, `ICC.Buff.Horde = 73822`, its log ">> Using ICC Buff Alliance: 73828"; the source default the
  same, WorldConfig.cpp l.657–658); "rising-gods" 15 % in normal and heroic [Fable, 17 Dec 2026; see the two open points below]. Each
  player takes its race's rank (ICC_RACEMASK_ALLIANCE 1101 → Strength of Wrynn, ICC_RACEMASK_HORDE 690 → Hellscream's Warsong, SpellMgr.h
  l.520–522, SpellMgr.cpp l.3037–3058) as its own held aura at the run's build (OnPlayerEnter instance_icecrown_citadel.cpp l.370–383); a
  pet takes its owner's when summoned (Pet::AddToWorld Pet.cpp l.84–95; casters.ts enableCompanion). A guardian (Shadowfiend, treants,
  Army of the Dead) and a totem take none in AzerothCore: OnCreatureCreate's branch (l.388–399) needs CanHaveThreatList, false for a
  player's TempSummon, a pet and a totem (ThreatManager.cpp l.189–214, Unit.cpp l.11248–11263). The ranks are death-persistent
  (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD), so a death keeps it and a resurrection needs none. All three parts from Spell.dbc (the 12 ranks
  exported by tools/character-data.ts): maximum health (MOD_INCREASE_HEALTH_PERCENT, folded by character/held.ts and petSheet.ts, the
  health percent kept, SAE l.4583–4605; Vampiric Blood's MOD_INCREASE_HEALTH now scales with it, stamina.ts increaseHealthMax), damage
  done of every school (MOD_DAMAGE_PERCENT_DONE misc 127: the weapons' TOTAL_PCT and damage.ts/melee.ts), healing done
  (MOD_HEALING_DONE_PERCENT: heal.ts). tests/engine-icc-buff.test.ts.
  - **Measured (tools/uwu-dps.ts, Saurfang rising-gods 10N, seeds 1–5, median; before | after the 15 % buff | Rising Gods):** Frost DK
    7.59k | 9.17k | 11.0k; Balance 6.67k | 7.88k | 9.3k; Affliction 5.70k | 7.20k | 8.3k; Fire 5.29k | 6.68k | 11.3k; Marksmanship
    4.93k | 5.94k | 6.1k; Combat 2.99k | 3.67k | 8.6k. The kills 201–232 s → 188–196 s. Per hit: Obliterate 3850 → 4407 (RG 5782),
    Starfire 7392 → 8435 (9719), Shadow Bolt 5660 → 6552 (7772), Fireball 6165 → 7487 (10877). The per-hit gaps stay (gear, flask and
    food, the raid's buffs: below).
  - **Changed by it (every fight's damage, healing and health):** tests/engine-saurfang.test.ts "his tanks' cooldowns" fails: with 30 %
    (azerothcore, seed 3, reference rotations) Saurfang dies at 175.9 s with his Blood Power at 68 at most, so the tanks' rule of 70 never
    fires (before: 236 s, 99). The test's fight needs a longer run or another seed: for the owner. Every golden and recording changes.
- **Rising Gods' rank: 30 % in normal, 15 % in heroic** — built 17 Dec 2026 [measured; Fable] — iccBuff.ts ICC_BUFF_PERCENT —
  `node tools/uwu-icc-buff.ts` over every cached player answer: the rows that put the buff on are 30 % in 46 of 51 in normal and 15 % in
  74 of 74 in heroic; the 15 % rows behind the earlier "27 of 33 normal kills" take it off at a map change (AURA_INTERRUPT_FLAG_CHANGE_MAP,
  SpellDefines.h l.70; a difficulty switch is a map change). **Open:** the 5 normal rows at 15 % (leftovers of a preceding heroic kill?
  not checked: the encounter before, the Gunship Battle, is not in the cache). The log cache was lost on 17 Dec 2026 (a worktree
  removal followed its junction) and refetched for the 72 fixture fights only; the calibration evenings are not in it again.
- **Open: Rising Gods' rank in heroic** — 15 % [measured in 6 of 35 heroic kills, not observable in the rest] — iccBuff.ts — the
  application rows above (74 of 74 at 15 %) support it; the 30 % rows in heroic windows (47, all removals: 10H 15 and 19 Nov, 25H 5 and
  11 Dec among others) are taken off at a switch from normal. The tool's by-date table: 15 % and 30 % on every evening of both modes, in that pattern.
- **Not observable: the buff on Rising Gods' guardians and re-summoned pets** — follows AzerothCore (guardians none, pets their owner's)
  — the logs' answers hold only rows whose source or target is the player; the buff's rows on a guardian have the source "nil", so no
  answer holds them. In-fight battle resurrections: 60, none with the buff removed at the death or applied after (the ranks are
  death-persistent, as in AzerothCore).
- **Not built: the zone buff on a model bot and on a human without a kit** — not modelled — iccBuff.ts applyIccBuffToPlayers takes runner
  players only (a model's sheet folds no held aura; `casters: false` runs, tools/golden.ts --no-casters).
- **Not built: the raid leader's switch at Varian / Garrosh (DATA_BUFF_AVAILABLE false, instance_icecrown_citadel.cpp l.1620–1640)** —
  the buff is always on — iccBuff.ts.
- **Not fixed: the raid's buffs (facts of the composition, not to be fixed by adding players)**: every Rising Gods kill had Bloodlust
  or Heroism (33 of 33; the default raid has a shaman since 20 Dec 2026, after these numbers); a shaman in 0.69 of the kills (Wrath of Air, Totem of Wrath, Windfury,
  Flametongue: hidden auras, not logged), a Shadow Priest in 0.73 (Misery: 23 of 33 kills, up about 97 % there; our casters miss 2–3 %
  of their spells at the boss, Rising Gods' 0–1 %), a Retribution Paladin in 0.55 (Sanctified and Swift Retribution), Demonic Pact in
  14 of 33, Leader of the Pack in 14 of 33, Commanding Shout in 16 of 33.
- **Not fixed: gear and consumables** — the premades wear T10 at item level 251 with 251–264 jewellery (src/training/Gear.ts); flask,
  food and potions are there since 20 Dec 2026, after these numbers; Rising Gods' gear is not in the logs. Fish Feast's Well Fed (57399) shows on 54 of 263 players inside the log's
  window (12 of 33 kills); flasks are put up before it and show 11 times. The per-hit gaps above (Fireball 1.65 ×, Shadow Bolt 1.33 ×,
  Starfire 1.43 ×, Obliterate 1.52 ×) are what gear, consumables, Totem of Wrath, Demonic Pact and the 3 % damage buffs leave together;
  the logs cannot split them.
- **Not fixed, the playbook's and the guides' choices:** the hunter's Auto Shots on the boss 18.2 a minute against 25.2 (23.7 on all
  targets, seed 1): he turns to each Blood Beast (the playbook) and holds for threat at each new target. Since 17 Dec 2026 Hunter's Mark
  on the boss only (0.4 a minute against 0.3) and Misdirection at the pull and after Readiness (0.8 against 0.2), Warcraft Tavern's guide
  (Bot rotations). Balance's Moonfire as before ("Bot rotations").
- **Idle as measured** (nothing cast 1.5 s after an instant or 3 s after a cast start; deaths, waits out of reach and channels count):
  ours 9 / 5 / 15 / 6 / 5 / 28 % (Frost DK, Balance, Affliction, Fire, Marksmanship, Combat), Rising Gods' medians 12 / 1 / 7 / 1 / 7 /
  30 %. Not split further.

## Shared systems

### Engine

- **Temporary summoned guardians** — the layer is built (17 Dec 2026, src/engine/guardians.ts on summons.ts: SummonGuardian, InitStatsForLevel's
  default branch per entry, several controlled units per owner, PetAI for a controllable guardian, a creature script for the Mirror Image:
  guardianScripts.ts); built guardians: the Shadowfiend, Force of Nature's treants, Feral Spirit's wolves and the Mirror Images. The rest:
  "The full-kits merge", Guardians.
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
- **Other pets and guardians** (DRW) — not modelled; the pet unit exists since S8a2 (pet.ts, petAI.ts,
  petSheet.ts), the guardian layer since 17 Dec 2026 (guardians.ts: the Shadowfiend, the treants, the Spirit Wolves, the Mirror Images,
  the Risen Ghoul and the Army's ghouls, the Ebon Gargoyle; its Creature::SelectVictim and evade since 23 Dec 2026) —
  each in its class's stage — spec S8.
- **Rage and energy; runic power for other classes stays 0 (GetCreatePowers gives 1000)** — not modelled — cast.ts,
  runes.ts — RT S2a1, S7a1.
- **"In combat" is the fight's, not Unit::IsInCombat per unit** — simplified — world.combatStart — RT S2a1.
- **Server ticks at exact ms** (runes, swings, the delayed queue, client requests; AzerothCore at its updates) —
  simplified — runner — RT S1b, S2a1, S2c2 (EventProcessor.cpp l.46).
- **A kill removes auras at the step's time; a module's auras stay on a dead unit** — simplified — combat.ts kill — RT S1b.
- **Proc cooldowns on world time** (AzerothCore: the real clock) — simplified — procs.ts — RT S1b (SA l.2216–2224).
- **Aura::RefreshSpellMods; m_spellModTakingSpell for triggered casts** — not modelled — mods.ts, cast.ts — RT S1b.
- **A channel whose aura went with > 300 ms left; channel interrupts other than MOVE** — not modelled (throws) — runner — RT
  S1b (S l.4620–4626).
- **A dead caster's damage still adds threat** — known wrong (AzerothCore skips it) — threat.ts — RT S1b (S l.3616–3621).
- **TRIGGERED_DONT_ENTER_COMBAT; Aura::CalcMaxCharges' uint8 truncation** — not modelled — RT S1b.
- **Scripts' own state never pruned when its aura goes** — simplified — scripts scriptState — RT S1b.
- **Area targets, dispel picks and ties by unit id or raid order, not the grid's** — simplified [I] — cast.ts
  effectTargets, friendly.ts — RT S1b, S3a, S7a2.
- **Immunities from auras and scripts** — not modelled (errors) — spells/immunity.ts — RT S2a3. The cultists' mechanic immunity in Dark
  Martyrdom (ApplyMechanicImmune) is built since 17 Dec 2026 (Unit.scriptMechanicImmune).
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
- **Category cooldowns kept by spell, not by SpellCategory** — simplified — state.ts — RT S2c2. Shared only for the hunter's traps
  (411, 1250; cast.ts SHARED_CATEGORIES, P l.11198–11240, 17 Dec 2026); the shaman's shocks (19), the paladin's judgements (1210), Aimed
  Shot and Multi-Shot (85) and the warrior's 132 and 88 are still kept per spell: sharing them changes the damage dealers' rotations
  and the reference runs (an owner decision).
- **The shield (armour-class) equipment check; sheet.ts itemFits' INVTYPE_WEAPON case** — not modelled — procs.ts,
  sheet.ts — FNR open points (Item.cpp l.902–906).
- **canCast does not ask whether the spell is in the caster's kit** — simplified (deciders are per unit) — castable.ts —
  RT S7a1.
- **Resilience at a player victim (crit chance and damage of a player's hit, CanApplyResilience U l.1628–1634)** — built,
  not checked against the reference (no capture) — melee.ts resilienceReduced, cast.ts — charmed runners Task 7.
- **Cone targets (TARGET_UNIT_CONE_ENEMY_104 built for Cone of Cold): a pet inside a cone, CU_CONE_BACK / CU_CONE_LINE and the
  other cone targets** — not modelled (errors) — cast.ts cone — S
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
  aoe — PB AvoidAoeAction [Fable, 7 Dec 2026]. Since 23 Dec 2026 the playbooks allow "set behind", which takes the melee out of the
  cone once the add stands still.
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
- **Interrupts, and a model's crowd control, from bots.ts's table** — simplified (no GCD, no cost; retry next step with whoever is
  ready) — bots.ts — RT S1c, S2a3. A runner bot whose kit holds its control casts the spell through the runner since 20 Dec 2026.
- **The mind-controlled's first moments and a second control** (20 Dec 2026) — simplified [I]: the crowd-control rule reacts 0.5 s after the
  charm, so the charmed player acts for 1.3–1.7 s (his instant spells: Thunderstorm, Holy Nova, Chain Lightning's first cast); after a
  Cyclone's 6 s the next control starts only then (no cast timed to land as the first ends), and diminishing returns halve it. A Tree of
  Life's druid cannot cast Cyclone (its form's refusal, castable.ts), so in the default raid the Balance druid controls and the others
  follow when he is dead or charmed — bots.ts crowdControl.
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
- **Before the pull** (17 Dec 2026; the design names the countdown stage only for placing, TRAINING-DESIGN §3.4, and leaves the casts
  open, spec S7 [Fable, Q7]; built as the smallest general mechanism, ours): a rotation entry's `prePull` (seconds) makes it an entry of
  the run's countdown only (rotation.ts decide, casters.ts rotationDecision / prePullLeftOf): a bot that waits for the fight (hold
  `fight`) asks the entries whose seconds before the pull have come, during a `pull` start's countdown before the fight (scenario.ts
  starter; also the up to 3 s it waits for the puller), and never in the fight; without a cast among them it holds `fight` as before, so
  a rotation without such an entry decides exactly as it did (the golden copies have none: golden runs unchanged). Built:
  frost-dk.json's Army of the Dead 42650 10 s and Horn of Winter 57623 1 s before the pull, blood-dk.json's Army 6 s before it
  (wowtbc.gg's Frost and Blood DK openers, read 17 Dec 2026; tests/engine-pre-pull.test.ts). Rising Gods agrees on the Army: in the
  uwu-logs answers of data/uwu-cache (git-ignored; tools/uwu-fetch.ts), 42 of 51 Army casts came before the pull (t 0 the kill
  segment's start), medians 8.5 s (Blood, n 5; Frost, n 5) and 7.6 s (Unholy, n 30) before it. Not built or left out:
  - **A cast at the enemy before the pull** (the guides' pre-cast Fireball, Lightning Bolt, Starfire, Shadow Bolt) — not built: loadRotation
    refuses a `prePull` entry at the aim (it would hit the boss before the tank's pull); a ground cast (Blood's Death and Decay "10 seconds
    before pull for Runic Power", wowtbc.gg) the same.
  - **Pre-pull casts without stated seconds** (wowtbc.gg: Fire's "Pre-cast" Mirror Image, Elemental's Call of the Elements and Water
    Shield "pre-pull"; Restoration Shaman and Balance name none but a potion) — not added: an entry needs its seconds, and none is
    guessed. Hunter Misdirection at the pull and the Discipline Priest's shields: their files are not this change's.
  - **Presences, potions, flasks** (Frost's "Blood Presence 6 seconds before pull", Blood's Frost Presence, every pre-pot) — not modelled
    as casts: the presence and the flask are held from the build (specs.ts, consumables.ts); the potion before the pull is drunk (20 Dec 2026).
  - **The human gets no hint for an entry before the pull** (advice.ts humanAim holds `pull` or aims at his selection; decide passes the
    entries before the pull over in the fight) — not built — the combo trainer's [Fable, 7 Dec 2026, Q4] covers only the opener.
  - **The tactics editor has no field for `prePull`** (kept in the file through its edits; its entry line says "before the pull, from n s
    before it") — not built — src/tactics/RotationTab.ts.
  - **A later start (Marrowgar's storm, spikes) has no time before the pull** [ours]: its fight is the owner's chosen moment, so no entry
    before the pull is cast there (prePullLeftOf).
  - **The Blood tank pulls with his runes on cooldown**: Army 6 s before the pull costs a rune of each kind (10 s), so at Saurfang 10N
    (rising-gods, seed 1) Valdris holds 1001 threat at the pull instead of 18832, Saurfang turns to a healer for one 50 ms step and the
    tank taunts him back (tauntBack) at 10.95 s — measured, kept (the guide's timing).
  - **Not checked against an AzerothCore reference run**; checked in the browser once (training.html, Saurfang 10N, seed 1, `watch`: the
    same casts at 50, 4050 and 9000 ms, the pull at 10000 ms, 16 ghouls, 8 with threat on him at 15.65 s).
- **TRAINING-DESIGN §7's decisions 4 (bot mistakes) and 11 (trainee guidance) are not in §8** — owner decision pending —
  docs/TRAINING-DESIGN.md §7, §8.

### Raid buffs and boss debuffs

- **Replenishment** — not modelled (no provider; its sources are procs) — providers, raidBuffs.ts — spec S5 "Missing";
  plan S5a3 self-review.
- **Hysteria, Mana Tide as playbook steps** (Tricks of the Trade is the rogue's rotation entry on the main tank, 17 Dec 2026) — not modelled — spec S5 §S5b.
- **The 3 % damage, 5 % melee crit and bleed debuffs; the shouts** — not modelled for the default raid (no provider) —
  spec S5 "Missing".
- **The small blessing's 10 minutes held while its paladin lives (no rebuff)** — simplified [I] — raidBuffs.ts — NR S5a3.
- **Two area auras of one rule-1 group at the same map: the lower unit id first** — simplified [I] — NR S5a3.
- **The spawn event's `hp` is the member's own sheet; the received set at the build is in no event** — simplified — NR
  S5a3.
- **Vindication applied and read nowhere** — fixed 13 Dec 2026: a creature's attack power reads its MOD_ATTACK_POWER auras
  (creature.ts creatureAttackPower), and the AP debuffs keep the strongest (IsHighestExclusiveAura, auras.ts
  removeNoStackAuras; before, two of them were an error). A runner's MOD_ATTACK_POWER is still refused (melee.ts).
- **The models' damage reads no debuff; a debuff application causes no threat; a creature's MELEE_SLOW** — not modelled
  — raidBuffs.ts, creature.ts — NR S5a4.
- **The judgement default Wisdom** — owner decision pending (recommended: keep) — playbooks — NR S5b "Owner questions" 3.

### HUD, client input and the editor

- **The owner's own rules (22 Dec 2026, engine/ownRules.ts, the editor's "+ Neue Anweisung")** — built and tested
  (tests/engine-own-rules.test.ts), checked in the browser (deDE, Deathwhisper and Saurfang 25H). Still open:
  - A cast rule at a fixed target (self, boss, the boss's target, the main tank, a slot) fires once each time its conditions begin to hold;
    a spell to keep up (a shield, a HoT) needs a condition that ends, e.g. a health threshold [I]. No condition "the target lacks the aura".
  - A cast rule at a unit kind ("the nearest", "the nearest that attacks no tank") counts a unit as done only by the rule's caster's cast at
    it; the rotation's own cast of the spell at it does not [I].
  - A move rule's spread around a point keeps its own frame (`steady`), not the boss's facing [I]; the playbook's mechanic moves still turn
    with him.
  - Conditions on another player than the rule's member, on the raid's health, on a player's debuff count, and "not" are not built.
  - The editor's spell list for a cast rule is the slots' members' kits (KITS); a rule whose slots change keeps a spell nobody has, with a
    hint.
- **The easy editor (27 Dec 2026, src/tactics/orders.ts, NewOrder.ts, OrderPanel.ts)** — built and tested. Open:
  - Fable could not be asked about the design; the alternatives were weighed, not built as prototypes. Nobody but Claude has used it.
  - Two orders with the very same place are not told apart on the map: the frames keep why a bot stands there, not which order sent it.
  - The timeline goes to a moment an order holds in as far as the frames tell: timers, counters, casts and the boss's target are not in them.
  - "Before and now" compares one fight each, on one seed; a change that helps there may be chance.
- **The bots' built-in behaviour in the editor (27 Dec 2026, src/engine/builtin.ts, src/tactics/builtins.ts, builtinWords.ts, BuiltinPanel.ts)** — built and tested. Open:
  - The steps are our own words for the code, written by hand: a change of the code needs a change of its words. The tests check that every kind and habit has steps, names and settable numbers, not that they say what the code does.
  - What stands under "Fest eingebaut" / "Built in" is shown and cannot be changed; a habit has a switch and no numbers.
  - Only some kinds may name other spells (interrupt, taunt at stacks, gather, stand, meet, outward) or adds (reach, kite, taunt near); the others keep their boss module's.
  - What a member casts and how it heals is in its rotation, whether a group flees from something in its place's settings: the "built in" entry says where.
  - The switches and numbers were tried one by one at Lady Deathwhisper and Marrowgar only; which of them make a fight better or worse was not measured.
- **The owner's own groups (23 Dec 2026, editing.ts addSlot, raiseSlot, removeSlot; the editor's "+ Neue Gruppe")** — built and tested
  (tests/tactics-editing.test.ts), checked in the browser (deDE, Saurfang 25H: a group cut from the healers takes both paladins, then the
  first with class paladin and n 1; its heal pool). A new group copies its source's places and its rule, kill order and own rule memberships
  [I]. Still open:
  - A group named by another (a place "same as" it, a mechanic's target, an own rule's cast at it) cannot be deleted; the editor says why but
    does not offer to move those references.
  - Slots have no notes of their own; the tank healer group's reason sits in docs/NIGHT-REPORT.md (23 Dec 2026).
  - A group's `who` by name only lists the members of the raid setup shown; a name nobody in the raid has stays in the file.
- **The HUD's auras (18 Dec 2026)** — built, not checked in the browser (the preview serves the main checkout) and without a test:
  training/auraFrames.ts (visible auras by Aura::CanBeSentToClient SA l.1210–1213; SecondsToTimeAbbrev; DebuffTypeColor; the flash; own
  dispels; raid debuffs), Hud.ts (the player's BuffFrame and debuffs top right, right click to cancel; target and boss auras in TargetFrame's
  order and sizes with the sweep; a raid row's debuff strip, the human's dispellable ones highlighted; the aura tooltip with the
  AuraDescription), main.ts (records loaded as met, gateway SpellRecords dispel / implicitTargetsB / auraDescription), inputs.ts cancelAura
  (Lua CancelUnitBuff 0x804220 → 0x802f80). Still open:
  - Helpful or harmful by the whole spell (positiveAura: POSITIVITY_CHECKED, else the enemy targets of the client record), not
    _IsPositiveEffect per effect (SI l.3057–3262) — simplified.
  - The `|4singular:plural;` escape's rule (the number before it) — not traced in Wow.exe.
  - Slot order: sheet auras first, then fight auras; a freed slot reused (SA l.65–75) — not modelled.
  - The raid buffs on the sheet show without time (their casts' durations before the pull are not modelled).
  - The buff tooltip's time line (SPELL_TIME_REMAINING_*), the dispel type's name in it, its own placeholder rules — not traced, left out.
  - The cancel of a received raid buff, a sheet self buff other than a stance, a spell without a cast record or unchecked positivity:
    nothing is sent (inputs.ts cancellable) — not built.
  - TemporaryEnchantFrame (the imbues: sheet.imbueSlots), ConsolidatedBuffs, the colour-blind symbols, the buffDurations option (shown on)
    — not built. No focus frame: the engine has no focus.
  - The player frame's own aura row (the bar's auras) is gone: BuffFrame shows them, as in 3.3.5.
- **The tactics editor's boss frames show only the module's auras, not the raid's debuffs** — not modelled — NR S5a4.
- **Mouseover casting, the Alt self-cast modifier** — built 28 Dec 2026 (macros.ts, keys.ts) — clientInput.ts — RT S3c2;
  spec S3.
- **An options page for autoSelfCast and stopAutoAttackOnTargetChange** — not modelled (defaults only) — RT S3c2.
- **Ground targeting (18 Dec 2026)** — built (clientInput.ts clientCastTarget, clientTargetGround, clientGroundDecal; training/main.ts,
  inputs.ts), from Wow.exe: a ground spell's press enters targeting mode (0x80c790 has no case for its A[0], 0x80bc80 fits no unit,
  0x80cce0 0x80d7ad → 0x80d7f1); the left click on the 3D view places it (0x527360 → 0x80c340: the point into the cast, flag 0x40, the send;
  no client range test, the server's CheckRange refuses); the decal per frame (0x4f66c0; 0x803ee0: in [min², max²] → Cast cursor,
  beyond max² × 16 → none, else UnableCast; radius 0x8019c0: effects 0 and 1, SPELLMOD_RADIUS, at most 20 yd). The bots keep their
  placement (golden identical). Checked headless for every KITS ground spell that builds: Death and Decay (blood, unholy), Flamestrike,
  Rain of Fire, Force of Nature, Volley, Blizzard, Shadowfury (each cast at the clicked point); seen in the browser 19 Dec 2026 (the Frost
  Mage: the circle under the pointer, Blizzard placed by the click). Not in the kits: Flare, traps (thrown at the caster). Left:
  - **The decal's look** — simplified: our ring (green in range, red out of it) in place of Interface\SpellShadow\Spell-Shadow-Acceptable.blp
    / -Unacceptable.blp projected (0x780240, 0x77f2f0 not traced); its rotation (0x7fff60 → 0x4c3380) not built.
  - **The right button in targeting mode** — SpellStopTargeting by the owner's request; the client's right-click path is not traced.
  - **0x801650's pair choice without a unit (0x7fe1b0)** — not built (an error when a ground spell's friendly and hostile ranges differ).
  - **The decal radius's RadiusPerLevel without RadiusMax** — simplified [I]: the export's level-80 CalcRadius (no kit ground spell has a per-level radius).
  - **The ground point** — simplified: the decal and the click take WorldView.groundPoint's x and y; the height is the room's floor
    (castable.ts destOf), as the server's, not the client's hit height.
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
- **The tactics editor's runs (26 Dec 2026, src/engine/liveRun.ts, src/tactics/simWorker.ts)** — built and tested. Open:
  - A preview is not the final run: it starts from the old run's world 4 s before the moment shown, so what the change does earlier is not in it until the run has come there. Its events (timeline marks) are the
    old run's until then.
  - A change that matters from the pull on (most places) plays the whole fight again: 20 to 35 s in 25H, in the background.
  - Finished runs are kept only with the dev server, which knows what each boss's runs depend on (tools/run-versions.ts); a built page plays each fight anew.
  - The first time a fight is seen it is played: 4 to 6 s with 10 players, 17 to 40 s with 25. Only the open boss's other modes are played ahead, not other bosses and not other seeds.
  - A change to the engine's own code plays every boss anew, one in a boss's folder only his; a run left before its end is not kept.
  - The store is the browser's own: another browser, or cleared site data, begins empty. What it does in a real IndexedDB was checked in the browser only (tests/sim-worker.test.ts has a stand-in).
  - That a changed mode, seed or start asks for another fight (TacticsPage.ts #asks) has no test of its own: the page needs a DOM.
  - Opening another boss with unsaved changes loads the page anew, so that the browser asks first; that question was not tried.
- **The rotation editor's save through the page** — not checked (never pressed; the first save reformats fire-mage.json)
  — rotationStore.ts — NR S1d.
- **The German condition words in the editor** — owner decision pending (the planner's words) — NR S1d.
- **`…_U.blp` armour textures 404 on the training page (DK and paladin T10)** — not checked (not investigated) — NR S1c.
- **The world ran slower than the wall clock in the browser pane** — not checked (probably throttled) — NR "S2c2 end".
- **DBM (its timers; a DBM-compatible pull countdown)** — built 28 Dec 2026 ("Boss timers and the threat meter"); the countdown is the page's own, a raid's shared one comes with multiplayer — HUD.

### Boss modules and scope

- **ICC bosses after Saurfang and Ruby Sanctum** — not modelled (modules: Marrowgar, Deathwhisper, Saurfang, dummy) —
  src/engine/bosses — AGENTS.md (product scope).
- **The 25-player raid** (21 Dec 2026, owner: "25iger fertig machen also mit 25 bots") — built: raid.ts DEFAULT_RAID_25 (the ten, then
  two Holy Paladins, two Restoration Shamans, four melee and seven ranged; Rising Gods' 25-player kills: 2 tanks, about 6 healers, 17
  damage dealers, the classes by their frequency there), the playbook's own `raid25` and `buffs25` (raid.ts sizedBook), the four modes on
  the start page and in the editor (GlobalStrings RAID_DIFFICULTY1–4). Open:
  - **the playbooks have no slots of their own for 25**: each bot takes the first slot that matches (director.ts); the owner's Marrowgar
    playbook has two tank slots, as Rising Gods' 25-player kills have two tanks (Bone Slice hit exactly two players a cast in 12 kills);
  - **the raid frames show 25 rows in one column**, not five groups (training/Hud.ts) — simplified;
  - **25H is lost by the bots on all three bosses** (see "The heroic fights" for the numbers and the open causes);
  - **a totem's template level for its armour** is drawn from the totem's own stream at the first creature swing at it, not at the summon
    from the server's one generator (melee.ts totemCreature) [I], so that the golden streams stay unchanged;
  - **404s for some model files in a 25-player watch run** (browser console, 21 Dec 2026) — not investigated;
  - the healer and buff choices for 25 (four paladins' blessings, two mages' Focus Magic) are the planner's, not checked against Rising Gods.
- **Multiplayer; the raid leader's time controls; network latency** — not modelled (after the Marrowgar product) — AGENTS.md
  owner decisions; plan S2c2 "What stays open".
- **A module's persistent area ticks (17 Dec 2026, Fable: Coldflame 69146, Death and Decay 71001)** — built: periodic damage as
  SpellEffectInfo::IsAura reads it (SI l.363–366; spells/aoe.ts isPeriodicDamage), every module periodic spell dealt as a tick
  (combat.ts dealDamage: DOT taken step, absorbs, procs, AoE reduction, no OwnerAttackedBy, the event's `tick`), and each
  persistent area tick's SpellHitResult (SAE l.6318–6321, O l.3541–3748; spells/rolls.ts persistentAreaTickHit, on the caster's own
  stream; tests/engine-module-periodic.test.ts). Still open:
  - Coldflame's damage source stays Lord Marrowgar (the module's attribution) where AzerothCore's attacker is the Coldflame NPC 36672
    (69147's TRIGGER_SPELL 69146); only the hit roll reads the NPC (HitOpts.caster) — simplified — bosses/marrowgar/script.ts.
  - In the tick's roll: a binary spell's resist (O l.3661–3662), a melee or ranged class tick (MeleeSpellHitResult), a victim's
    CR_HIT_TAKEN_SPELL (O l.3606–3608) — not modelled (errors; no module spell or sheet has them) — spells/rolls.ts.
  - A pet victim's immunities on a module's hit (IsImmunedToDamage SAE l.6312, IsImmunedToSpell O l.3695) — not modelled (a player's
    only, as before) — spells/immunity.ts isImmuneToOutsideHit.
  - Death and Decay hits every unit within 8 yd (bosses/deathwhisper/script.ts, the ground tick); whether a dominated player is among
    the dynamic object's targets (DynObjAura::FillTargetMap SA l.3013–3045) — not checked.
  - tools/golden.ts's stored hashes: this change moves 36 of 36 runs (the `tick` field of Impaled's and Coldflame's events) and 24
    with the field ignored (Coldflame's ticks) — re-recorded by the main session.
- **The three bosses against Rising Gods (12 Dec 2026)** — checked against uwu-logs kills of November and December 2026 in
  all four modes (tests/fixtures/uwu/: 6 kills of each boss in each of 10N, 25N, 10H and 25H;
  tests/engine-{marrowgar,deathwhisper,saurfang}-rising-gods.test.ts) [Fable, 12 Dec 2026]. `node tools/uwu-fetch.ts
  list|modes|fetch` gets more kills from uwu-logs.xyz (it fails now and then: fetch again). The melee modifiers are
  calibrated (13 Dec 2026; `node tools/uwu-calibrate.ts`, tests/engine-uwu-calibration.test.ts): each tank's share of a
  physical hit from Saurfang's Blood Nova on it that evening (0.19–0.31), applied to its swings from all three bosses; 67
  more fights of 23 evenings, trimmed to what the calibration reads, are in tests/fixtures/uwu/*/calibration/. A value
  replaces AzerothCore's where at least 3 tanks give it and AzerothCore's lies outside their medians' range [Fable].
  - **Fixed in the AzerothCore baseline (both profiles):**
    - the creature weapon formula (creature.ts weaponBounds: attack power and attack time) for all three bosses, the Blood
      Beasts and every cultist; before, base × DamageModifier;
    - per-difficulty health, DamageModifier and spell variants in all four modes (Deathwhisper and Saurfang were 10-player
      only); Saurfang's 25-player Boiling Blood on 3, five beasts, ten Blood Nova targets; Deathwhisper's 25-player waves of
      seven, two or three Shades, 20 yd Vengeful Blast in 25H;
    - Saurfang's Mark and Rune leech not through armour (spell_custom_attr; update 2026_07_25_06);
    - Marrowgar's Bone Storm first tick at apply (11 ticks in 20 s);
    - Saurfang (17 Dec 2026): no Blood Power from a Blood Beast's wholly blocked swing and no Rune leech from his (the default
      proc hit mask NORMAL | CRITICAL | ABSORB, SpellMgr.cpp l.941–950; a full block has none, U l.115–180: creature.ts
      procsOnDoneHit, combat.ts strikeHit); the leech heals him what the victim lost (after its taken modifiers and absorbs,
      capped at its health) times 10, in heroic 20 (Spell.cpp l.2925–2945; Spell.dbc 72448/72449 EffectMultipleValue 20), not
      10 × the roll; heroic Scent of Blood (l.525–531, l.1924–1928): 10 s after each summon every living, uncontrolled beast
      gains 72771 for 10 s, +300 % physical damage done (tests/engine-saurfang-rising-gods.test.ts).
  - **Rising Gods only (World.profile "rising-gods", each script's RISING_GODS):**
    - Marrowgar: the first spikes at a fixed 15 s; storms 20 s in normal and 30 s in heroic; DamageModifier 127.2 in 10N and
      203.6 in 25N (10H and 25H keep AzerothCore's 177.82 and 352, which lie inside the tanks' medians); Coldflame 13000 in
      25H.
    - Deathwhisper: the first Death and Decay at 13–19 s, the Volley every 20 s, Touch every 9–13 s; melee (10N, 25N, 10H,
      25H) her 106.2, 144.4, 102.9, 181.1; a Fanatic 41.5, AzerothCore's 56.3, 46.5, 64.0; an Adherent AzerothCore's 10.1,
      54.4, AzerothCore's 24.8, 62.4; a Deformed Fanatic the Fanatic's (with Dark Transformation's ×2 as an aura).
    - Saurfang: fixed timers (Boiling Blood 15 s then 16 s, Nova 20 s, Rune 21 s, beasts first at 40 s); DamageModifier
      150.5, 212.7, 224.5, 320.9 (10N, 25N, 10H, 25H); heroic Blood Power gains (#39091); the Blood Beasts' DamageModifier
      40.7, 47.7, 102.5 (10N, 25N, 25H; AzerothCore 18.4 everywhere; 17 Dec 2026, tools/uwu-calibrate.ts beastEstimates:
      the rule below; a beast swing while any beast holds an attack-power debuff is left out, as the log does not name the
      beast, and a heroic one in a Scent of Blood window; the debuffs are Fixture.beastAuras, backfilled from data/uwu-cache by
      `node tools/uwu-fetch.ts beast-auras`, and the calibration fixtures gained Scent of Blood's rows).
  - **How the modifiers are measured (13 Dec 2026, tools/uwu-calibrate.ts, 180 fights of 36 evenings):** each creature's own
    swings (uwu-logs asked by its guid) before mitigation, over its tank's share of a physical hit from Saurfang's Blood Nova
    that evening, over the weapon's mean at the attack power its debuffs leave (Vindication −574), divided by its own
    damage buffs (Vampiric Might ×1.25, Dark Transformation ×2, Blood Power). Left out: swings under a talent-dependent AP
    debuff (Demoralizing Shout and Roar, Curse of Weakness, Demoralizing Screech) or two debuffs, within 100 ms of an aura
    change, and whole absorbs (MISSED ABSORB logs less than the hit: Blood Nova 258 and 773 against 2100 and more). The value
    is the median of the tanks' medians; it replaces AzerothCore's with 3 tanks or more, 10 swings or more and AzerothCore's
    outside the tanks' medians, with 6 tanks or more the farthest one left out [Fable, 13 Dec 2026].
  - **Still uncertain:** the tanks' medians lie 5–30 % apart (each script's comment gives the range per cell). Kept at
    AzerothCore's, by the rule: Marrowgar 10H (seen 214, 3 tanks, 17 swings) and 25H (351, inside); the Fanatic 25N (57.3,
    inside); the Adherent 10N (4 swings) and 10H (inside). The Deformed Fanatic takes the Fanatic's from 6 swings in three
    modes (each within 25 % of the Fanatic's, none near AzerothCore's 3 ×); 10N has none. The Empowered and Reanimated kinds
    are not calibrated. The Blood Beasts' tank shares come from his level-83 Nova; armour takes slightly more of a level-82
    beast's swing, so their values read about 2 % low (not corrected, as for the level-82 cultists). One death knight tank (Deathwhisper 25N, evening c0e6c10ba0) shows two
    clusters of hits, about 7k and 14k, in one fight, unexplained (left out by the rule). Marrowgar's Bone Storm damage
    (falls off with distance; positions are not in the logs). Fights whose kill the site cannot answer by guid add nothing.
  - **Saurfang's Blood Beasts in 10H keep AzerothCore's 18.4** — not checked: of the 6 landed swings on a calibrated tank in
    16 kills, each lies in a Scent of Blood window or while a beast held Vindication (the rule leaves them out; raw values
    3922–5229 and, under Scent, 4010 and 15717). More 10H kills, or the beasts asked for by guid (uwu-fetch's creature query:
    network), would settle it.
  - **Saurfang's Rune leech per Rune** — checked (17 Dec 2026), not a gap: AzerothCore leeches once for each of his swings
    that lands on the runed tank (72408 procFlags 0x4, chance 100; 72409 TargetAuraSpell 72410), as the engine; Rising
    Gods' kills show 0–14 leeches per Rune, median 1 in 10-player and 0 in 25-player (the count is the taunt's timing, the
    owner's playbook: "taunt at 1"); the engine's seeds 0–13.
  - **Saurfang 10H and 10N (rising-gods) in the engine: why the raid wipes** — measured, not fixed (17 Dec 2026, `node tools/uwu-tanks.ts
    logs deathbringer-saurfang 10H|10N` against `node tools/uwu-tanks.ts engine saurfang 10h|10n rising-gods 1-5`; the logs' side from
    every player's cached answer of 16 10H and 16 10N kills). 10H: every seed wipes, the first death (a tank) at 86–155 s; 10N: seeds
    1, 3, 4 wipe (first death 187–211 s), 2 and 5 kill at 231–233 s. The tanks' side matches Rising Gods on average: his melee on the
    tank who holds him 7.9–9.7k/s (DK) and 6.6–8.7k/s (paladin) in 10H, Rising Gods 5.5–9.5k/s and 5.0–11.5k/s; the healing it receives
    meanwhile 6.9–8.6k/s and 5.2–7.3k/s, Rising Gods 5.1–8.6k/s and 5.1–10.9k/s; the cooldowns as theirs (DK Vampiric Blood, Icebound
    Fortitude and Blood Armor once each; paladin Holy Shield 71–80 % of the fight, Rising Gods 28–93 %, Divine Protection once); the
    first Mark at 80–106 s (Rising Gods 82–181 s or none). What differs:
    - **the raid's damage**: on the boss 37–39k a second (10H and 10N alike) against Rising Gods' 66–115k (10H) and 49–83k (10N; the
      players' own damage, pets left out; two fights with few players' answers, 28k and 42k, and one at 125k left out); each
      damage dealer about half of their class's (Frost DK 7.5–8.1k, Balance 6.0–7.2k, Affliction 5.5–6.2k, Fire 5.3–5.7k, Marksmanship
      4.6–5.4k, Combat 2.9–3.4k; Rising Gods' players mostly 8–16k). 10H's 12.3M would take about 330 s; the 10N fights last 187–233 s
      against 115–232 s, long enough for a second Mark. Why, per spec: "Damage dealers against Rising Gods" below (17 Dec 2026);
    - **the healers' idle time**: Khaonan decides nothing (entry null) at 97 % mana while the paladin tank is at 30–55 % (10H seed 1,
      110–111 s): server/rotations/resto-druid.json has Nourish, Regrowth, Healing Touch after Nature's Swiftness, Rejuvenation on the
      main tank and every tank-profile entry `off`, so raid healing is Wild Growth, Rejuvenation on the hurt, Lifebloom on clearcasting
      and Swiftmend below 45 % (his 4.0k a second effective, 4.9k overheal). Stalorent waits too (Flash Heal below 45 % once her mana is
      at or below 60 %, mod-playerbots' save-mana tiers). The tanks' health therefore runs 2.6–17k below full at the median (engine)
      where Rising Gods' tanks are at full at the median (rebuilt from damage and healing, full at each overheal); a burst of two or
      three swings (15–22k each before absorbs) kills from there. Measured then with
      nourish-raid, regrowth-raid, rejuvenation-main-tank and healing-touch-swiftness on in memory: 10N kills in 4 of 5 seeds (2 then);
      in 10H the first death came at 126–194 s (86–155 s then; seed 4 earlier), Khaonan out of mana in four seeds. The owner switched
      the four on (20 Dec 2026): "The heroic fights" below;
    - **the healers' number and kind**: two (Disc, Restoration) where 13 of 16 Rising Gods 10H kills have a Holy Paladin (6–12k a
      second, most of it on the tanks), and no Replenishment in the default raid;
    - **the tanks' health and avoidance**: Valdris 47.1k, Durgur 47.8k; Rising Gods' 10H tanks lived through dips of 50–65k in 11 of
      32 tank-fights (their health is at least that), and their Rune Taps in the cached Saurfang answers (any mode, mostly
      13.6–18.1k, against Valdris' 10.1k, 21.5 % of his health) suggest about 60–85k if their talents are the premade's. Their DKs
      avoid 43 % of his swings (median), Valdris 33 % (his sheet: dodge 5.9, parry 20.1, defence 532). The gear is the owner's
      (src/training/Gear.ts, T10 251).
    Not tested: the owner's choices this needs (a dedicated tank healer by healPool, the druid's entries, the raid's composition).
  - **Saurfang's Scent of Blood slow (72769: −80 % speed for 10 s on every enemy within 100 yd)** — not modelled (no module
    slows a player) — bosses/saurfang/script.ts scentOfBlood.
  - **Deathwhisper 10N kills: 10 of 10 seeds in both profiles from the pull (the owner's playbook)** — checked 17 Dec 2026 (seeds
    1–10, 600 s): azerothcore kills in 208–258 s, rising-gods in 210–288 s, after the Killing Spree fix below (rising-gods seed 5 threw:
    spell_rog_killing_spree's teleport failed at Deathwhisper 18.6 yd away and the engine asked for the triggering aura effect the
    script never passes; ROG l.339, l.345, Unit.h l.1692; tests/engine-rog-killing-spree.test.ts). The earlier wipes of seeds 1 and 7
    do not happen any more. A new cultist attacks a random player from her list (JustSummoned l.488–491), then, at the next victim
    update, whoever has most threat on it: the healers' healing threat reaches every creature with the healed player on its list
    (DoZoneInCombat), as in AzerothCore; a tank holds it after a median 1.8 s (90th percentile 7.5–9.8 s; 8–10 of about 70 cultists
    per profile never reach a tank). Teresa dies in the first wave in 3 (azerothcore) and 4 (rising-gods) of 10 seeds: her Killing
    Spree and Blade Flurry take a fanatic's threat; each tank has one taunt per 8 s (mod-playerbots' "taunt"), three cultists come per
    wave, and the left wave spawns 45–60 yd from the main tank's spot. The rule that would shorten it is the owner's: in the
    "wave-soon" phase, the tank of the wave's side meets it at its doors (the playbook has fixed places only; the side alternates).
    The whole-run tests still use PULL_KILLS (tests/engine-deathwhisper.test.ts).
  - **The spikes after a storm** — not modelled (in 9 of 12 normal kills the next Impaled lands 19.1–19.3 s after the last
    storm tick, which looks like a fixed 15 s rather than AzerothCore's 15–20 s, l.247).
  - **The tank swings' attack table** (RG: a third of slices dodged, parried or missed) and Marrowgar's second storm
    interval (RG 91.8–96.7 s from tick to tick) — not checked in detail.
- **Deathwhisper: Necrotic Strike's heal absorb, Vampiric Might's self-heal, Curse of Torpor's cooldown increase** — not modelled
  [I] — bosses/deathwhisper/script.ts. The Frostbolt's and the Volley's slows are built (23 Dec 2026, "Hunted players" below).
- **Saurfang's beasts' Resistant Skin (−95 % area damage)** — not modelled [I] (the bots deal none) — bosses/saurfang/
  script.ts l.59.
- **Heroic Deathwhisper's taunt immunity from spawn (row −287)** — not checked against Rising Gods — RT S2c1 [Fable].
- **The modules' instant casts other than the Frostbolt Volley's and the cultists' (Necrotic Strike, Shadow Cleave, Vampiric Might, Frost
  Fever, Shroud of the Occult: CheckCasterAuras since 17 Dec 2026)** — not modelled — creature.ts moduleCastRefusal — RT S2a3.
- **Marrowgar's spike selector leaves out GetVictim (l.551)** — not checked (10H storm 7 impales Ocnan) — NR "Engine
  fixes after S2".
- **Boss spells reading player resistances** — built 24 Dec 2026 ("Partial resists of the bosses' spells" below); model units (no sheet) still take none.
- **Lana'thel's Uncontrollable Frenzy 70923 and the charm AI's kill-on-evade** — not modelled (with Lana'thel) — spec
  charmed runners "Not in this stage".
- **Deathwhisper: move the stack from the reanimated fanatics, or focus them, before Dark Martyrdom** — owner decision
  pending (recommended: yes); the wave test stays `todo` — server/playbooks/deathwhisper.json — NR "S2c2 end" 2;
  tests/engine-deathwhisper.test.ts l.177.
- **Deathwhisper: the ranged stack's Death and Decay spot lies 2 yd in front of the off tank's add spot** — owner
  decision pending — server/playbooks/deathwhisper.json — NR "Wild Growth at its target".

### Parity tooling

- **Kit parity (20 Dec 2026): what it does not compare** — tools/parity-kit.ts (capture on the reference server, unbuffed against a Heroic
  Training Dummy), tests/kit-parity-lab.ts (KNOWN names each accepted difference and why), tests/engine-kit-parity-1..4.test.ts,
  tests/fixtures/kits/. Every spec's sheet and every spell of its kit match: amounts with crits, misses, cast time, mana cost, auras with
  stacks and duration. Not compared — not checked:
  - **Spells the server refused in the capture** (the engine refuses them too, so nothing of their effect is seen): with no pet Kill Command,
    Mend Pet, Bestial Wrath, Intimidation, Demonic Empowerment; with nothing to dispel Purge, Tranquilizing Shot, Dispel Magic and the
    cleanses; at a raid member only Hand of Sacrifice, Righteous Defense, Misdirection, Vigilance, Tricks of the Trade, Binding Heal; on a
    wrong creature type Hex, Polymorph, Sap, Hibernate, Shackle Undead, Turn Evil, Repentance; on a reaction Overpower, Revenge, Rune
    Strike; the Combat Rogue's Backstab and Ambush (his axes); Demonic Circle: Teleport, Disengage, Enhancement's Fire Nova; a spell the
    spec's form forbids.
  - **Energy, rage and runic power costs, cooldowns and the GCD**: the capture fills the bar and cheats the cooldowns.
  - **Totem buffs, Inspiration, Renewed Hope**: the raid's buff system (raidBuffs.ts) has no part in the lab.
  - **The procs' chances** (trinkets, talents): only that they come, not how often.
  - **One millisecond of weapon speed**: the server's floats carry each item's haste put on and taken off (Enhancement: 2600 ms there, 2599
    here, 0.03 % of the weapon damage); the comparison allows it — simplified — sheet.ts weaponOf.
  - tools/parity-ret.ts, parity-shadow.ts and parity-balance.ts were planned for the same comparison and never run; parity-kit.ts does it.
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

## Manual Affliction Warlock starter

Stellena's manual bar has 20 spells, the Felhunter's Spell Lock, and the raid's Fel Healthstone (the same 47875, already in her kit). The dummy start and the first three attacks were checked in deDE. `tests/training-warlock.test.ts` exercises:

- Unstable Affliction, Haunt's return heal, Life Tap, Drain Soul's execute threshold
- Seed of Corruption's area burst, curse replacement, Shadow Ward's absorb amount, Soulshatter's threat reduction
- the Soul Shard reagents, Healthstone and Soulstone creation and use, and Fel Armor's health tick
- the Soulstone's self-resurrection and Demonic Circle's summon, range permission and teleport
- the Felhunter's sheet, Shadow Bite with Improved Felhunter, and Spell Lock from the bar

Seed has no terrain line-of-sight filter. The three raid curses apply, but encounter-specific boss immunities and the effect on scripted boss casts and swings have not been verified. Full encounter runs and numerical parity with AzerothCore remain unverified.

Decisions on the ICC kit's rest [Fable, 10 Dec 2026; the owner asked for the gaps on 10 Dec 2026]:

- **The carried items are a small model** — simplified — src/engine/spells/items.ts.
  - A count per item on the unit; reagents, cast items, CREATE_ITEM and the item limits (maxcount, ItemLimitCategory) follow Spell::CheckItems, TakeReagents and TakeCastItem.
  - Not modelled: bags and free space (EQUIP_ERR_INVENTORY_FULL), items with positive charges, item flags such as NO_REAGENT_COST, soulbound and trade.
  - A category cooldown shared by several item spells (the healthstones' 1153) is kept per spell.
- **The warlock starts every attempt with 3 Soul Shards** — ours — specs.ts SpecDef.carry. Drain Soul's shard on a kill is not built (spell_warl_drain_soul prevents its trigger).
- **Every player starts with one Fel Healthstone (36892)** [Fable] — ours — specs.ts RAID_CARRY, as if a warlock's Ritual of Souls supplied it before the pull.
  - Ritual of Souls itself is not built.
  - Its use 47875 is the last, clicked button of every human bar (actionBar.ts barOf).
  - The bots carry it but never use it — missing (a playbook or rotation step).
- **The Soulstone's self-resurrection is applied directly, not cast** — simplified — src/engine/spells/selfRes.ts.
  - At death, Player::setDeathState keeps Use Soulstone 47882 (GetResurrectionSpellId, Player.cpp l.12966–13003).
  - The death dialog's button (GlobalStrings USE_SOULSTONE) applies HandleSelfResOpcode and EffectSelfResurrect (SpellHandler.cpp l.715–729, SpellEffects.cpp l.5090–5131) without the cast path: a dead caster's cast (SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD) is not built.
  - Not built: Twisting Nether, other resurrections clearing the field, and corpse release. Reincarnation is built (17 Dec 2026, the shamans' section).
  - The button's text is the self-resurrection spell's Spell.dbc name (HasSoulstone 0x51acd0 returns it; StaticPopup DEATH's OnShow sets button2 to it): "Use Soulstone", "Reincarnation".
  - A bot never uses its stone — missing.
  - A wipe (every player dead) ends the attempt even with a stone on someone (world.ts fightOver).
- **Demonic Circle's object has no model in the 3D view** — missing — src/world3d.
  - The object is engine state (Unit.objects; cast.ts summonObject, a GAMEOBJECT_TYPE_GENERIC object only) with `object` stream events; its own respawn timer is not kept, as its aura removes it.
  - The player frame shows the summon's aura and its time; the teleport's button dims beyond 40 yd (the missing 62388).
  - Range: 3D distance plus both object sizes (_IsWithinDist).
- **A near teleport is a stream `teleport` event** — ours — scripts/warlock.ts nearTeleport.
  - The human's mover follows it (main.ts beforeStep) and the adapter moves other units.
  - Not modelled: MSG_MOVE_TELEPORT_ACK's latency and the client's own handling.
- **The Felhunter is a thin pet** [Fable, 10 Dec 2026] — simplified — specs.ts PET_KINDS `felhunter`, petSheet.ts, runner.ts enablePet, petAI.ts petAction. `tests/training-warlock.test.ts` pins its sheet, Shadow Bite and Spell Lock; checked in deDE in the browser (Shadow Bite every 2 s, Spell Lock's silence on the dummy, the button's cooldown).
  - Summoned with the human warlock at the pull, like the hunter's wolf. Its sheet is Guardian's: pet_levelstats 417 (health, mana, weapon damage), health 9.5 and mana 11.5 per point over the create stat, AP 2 × str − 20, no happiness bonus.
  - spell_warl_generic_scaling's amounts: 75 % stamina, 30 % intellect, 35 % armour, 40 % resistances, 57 % AP and 15 % spell power of the higher of fire and shadow, recalculated every 2 s; 61013's hit and expertise from the warlock's spell hit.
  - Its mana regenerates every 2 s as a controlled creature's (spirit / 5 + 17, not within 5 s of a spend); its spell crit is the creature's base 5 %.
  - Shadow Bite autocasts with +15 % per DoT effect of the warlock on the target; Improved Felhunter (in the premade) shortens it to 2 s and returns 8 % mana (54425).
  - Spell Lock is the last clicked button of the warlock's bar: the pet casts it at her target (HandlePetActionHelper ACT_ENABLED). The pet's refusal (SMSG_PET_CAST_FAILED) is not shown in the HUD — missing. The client's CastPetAction target is assumed to be "target" [I], not traced in Wow.exe.
  - Demonic Pact's passive is scripted to do nothing; an owner holding the Demonic Pact talent is an error (not built).
  - Devour Magic 48011 is the bar's second pet button (17 Dec 2026): the pet dispels one magic aura at the selection, friend or enemy, and on a success heals itself with 19658 for effect 1's 1150 (SE l.2822–2832, dispel.ts devourMagicHeal); the Glyph of Felhunter's heal of the owner is built but no premade holds it. Its autocast stays off (the pet data's autocastOff).
  - Missing: Fel Intelligence from the pet (it stays the hand provider, providers.ts, without Improved Felhunter's +10 %), the Void Star Talisman's resistances (an error), re-summon after its death, its model in the 3D view and a raid-frame row, its localized name in the world (the engine's "Felhunter"; the HUD's pet frame shows CreatureFamily.dbc's since 18 Dec 2026), and bot warlocks' pets (golden runs keep Stellena without one: no warlock rotation).
  - Numerical parity of the pet with AzerothCore is unverified.
- **The Healthstone and Soulstone buttons show the spell's icon, not the item's** — simplified — training/Hud.ts. The count bottom right is the item's (or the first reagent's: the shards on Create Healthstone, Create Soulstone and Soulshatter).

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
- **The 25-man healer cost is measured on an enlarged built world, not in a fight (measured before the 25-player raid), and only in free moments** (a locked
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
- **No hint for a spec without a bot rotation** (the hint is the bots' own decision): since 13 Dec 2026 fourteen specs have one; the
  rogue, the warriors, the cat, the bear and the Restoration Shaman have none — missing — server/rotations/, advice.ts — the status
  table above. The hint of the nine new rotations was not looked at in the browser.

## The full-kits merge (17 Dec 2026)

Ten worktree branches (charm spells, totems, Saurfang, kit spells, and the five two-class full bars) merged into training-engine.
Full suite 2978 tests green, golden "all 36 runs identical" after the merge; browser: the Protection Warrior on the dummy (Devastate,
Sunder Armor, the rage and its refusals), the Restoration Shaman's totems (Healing Stream, Mana Spring, Flametongue: spawned, their buffs
and ticks). Not seen in the browser: every other new bar, the stance and form switches, Stealth, the traps, the Paladin's Hands.

- **Sap 51724** — back on the rogue kit and bar (the crowd control stage below).
- **The toggles** — built 17 Dec 2026 (clientInput.ts clientToggleHeld = Wow.exe 0x802cb0, clientCancelAura = 0x802f80, autoUnshift's
  0x726ce0; HandleCancelAuraOpcode SH l.575–608; actionBar.ts lit = GetActionTexture's ActiveIconID, 0x5a995f; tests/engine-toggles.test.ts):
  the press of a spell whose own positive aura the player holds sends CMSG_CANCEL_AURA, before the cast path: Stealth (also Vanish's
  Stealth; Vanish holds no aura of its own id, so its button never lights), Ghost Wolf, the aspects (Dragonhawk, Viper, Cheetah), Ice Block,
  Shadowform (specs.ts STANCE_SPELLS; stance.ts's priest branch, its COOLDOWN_ON_EVENT), the stances as before; the button is lit while
  the aura is held; autoUnshift now cancels a held form aura too (Ghost Wolf, Stealth), not only a sheet's stance. Paladin auras and
  Track Humanoids are on no bar (no kit spell). Not built (each throws where reached, or is named): the critter's toggle
  (CMSG_DISMISS_CRITTER), a mount's, TOGGLE_FAR_SIGHT's and a vehicle's cancel; the possessed unit's CMSG_PET_CANCEL_AURA; the client's
  pending-unshift flag +0x9f4 (no latency: the runner handles the cancel at the press's ms); secureAbilityToggle's 1.5 s guard (above, the
  druid's forms); AFLAG_POSITIVE read as SpellInfo::IsPositive [I]; Auto Shot's press while it repeats (0x80da80's 0x6d71e0 and 0xd397d0
  branches: CMSG_CANCEL_AUTO_REPEAT_SPELL, the auto-ranged CVar at 0xbd091c); a sheet's Shadowform from the build carries no infinite
  cooldown [I]; the default UI's checked state (IsCurrentAction 0x5aa240). Not seen in the browser.
- **Rain of Fire 47820** — checked 17 Dec 2026; since 18 Dec it waits for its ground point like every ground spell (**Ground targeting**,
  above; tests/training-full-kits.test.ts). The bar tests' disagree sets for the ground spells (Targets 0x40) were not re-run.
- **A charmed model shaman's passive shield charges** — throw (procs.ts passiveChargesNotBuilt); only reachable with model shamans.
- **Totems** — not drawn in 3D, not targetable; Searing Totem's fallback target untraced.
- **Shapeshift, pet and game object models in the 3D view** — missing (research done 18 Dec 2026, nothing built; the session ended).
  Findings for whoever builds it:
  - A form's display is the server's (AuraEffect::HandleAuraModShapeshift SAE l.2066 SetDisplayId(GetModelForForm)): Unit::GetModelForForm
    (U l.15129–15167) asks ObjectMgr::GetModelForShapeshift (ObjectMgr.cpp l.1889–1918: acore_world player_shapeshift_model by form, race,
    Alliance hair colour PLAYER_BYTES byte 3 / Horde skin byte 0, gender, then 255 and GENDER_NONE 2), else SpellShapeshiftForm.dbc field 23
    (Alliance) / 24 (Horde). Displays: cat 892 / 29405–29408 (Creature\DRUIDCAT\DruidCat.m2), bear and dire bear 2281 / 29413–29417
    (DruidBear.m2), Tree of Life 864 (Ent.m2), Moonkin 15374 (DruidOwlBear.m2), Ghost Wolf 4613 (Wolf.m2), Metamorphosis 22 → 25277
    (Creature\DemonForm\DemonForm.m2). Shadowform 28 has no display: its look is 15473's state kit 3129 (SpellVisual 3619): base effect 1703,
    CharProc 14 alpha 0.65 (built in SpellVisuals.alpha) and CharProc 1 (a tint, not built); the stance spell is a sheet aura, so
    training/Visuals.ts `auras` must add stanceOf(unit) for the kit to play.
  - Plan: the Adapter sets UNIT_FIELD_DISPLAYID from the unit's sheet.form (native when dead); UnitRenderer draws a player whose display is
    not its native one as a creature (no composed body, geosets or held items) [I, not traced in Wow.exe].
  - Pets (creature_template_model Idx order): Felhunter 417 → 850, Imp 416 → 4449, Felguard 17252 → 14255, Risen Ghoul 26125 → 24992–24995
    (four, random: GetRandomValidModel), Water Elemental 510 → 525, Shadowfiend 19668 → 19110, Treant 1964 → 18922, Spirit Wolf 29264 →
    21114, Army ghoul 24207 → 26079. The hunter's wolf is a random tameable wolf (PB PlayerbotFactory::InitPet l.1496–1586): an entry must be
    chosen (owner/Fable). Pet units are not drawn today (unitObject.ts createUnitObject returns undefined for kind "pet").
  - Demonic Circle 191083: gameobject_template displayId 8050 → World\Goober\G_DemonicCircleSummon_Base.m2; Unit.objects are not turned into
    world objects by the Adapter yet.
  - Assets: there is no packer or per-boss manifest yet (TRAINING-DESIGN §8 decision 11 is unbuilt); the gateway serves Creature\, World\
    and Spells\ files by path (ClientFiles.ts ROOTS), and the models above load through tools/m2-info.ts.
- **Guardians on the summons module** (17 Dec 2026, src/engine/guardians.ts, character/guardianKinds.ts; tests/engine-guardians.test.ts).
  Built: **the Shadowfiend 34433** (19668 at the target: pet_levelstats, the shadow white swing with its partial resists, Mana Leech 28305 →
  34650, Glyph of Shadowfiend 57989 → 58227, Shadowcrawl 63619 and its Warp 35779, spell_pri_shadowfiend_scaling) on the Shadow and
  Discipline kits and bars; **Force of Nature 33831** (three treants 1964 at the ground point, the class's base stats, spell_dru_treant_scaling,
  Brambles 50419 held, effect 1's PERIODIC_DUMMY without a tick) on the Balance kit and bar. The guardians follow PetAI (OwnerAttacked to every
  controlled unit, SelectNextTarget, KilledUnit, their own follow angle). Not checked in the browser; no AzerothCore reference run.
  Built later the same day: **Feral Spirit 51533** (two Spirit Wolves 29264 before the shaman, TARGET_DEST_CASTER_FRONT 47; the ×4 weapon of
  InitStatsForLevel's case; spell_sha_feral_spirit_scaling 35674–35676 every 1 s from the owner's attack power, with the Glyph of Feral Spirit;
  Spirit Hunt 58877 → 58879 at the owner and the wolf, spell_sha_spirit_hunt; Bash 58861 autocast at the victim; Spirit Wolf Leap 58867, whose
  SPELL_EFFECT_JUMP_DEST 42 is a generic engine effect: spells/jump.ts, EffectJumpDest at HANDLE_LAUNCH SE l.1145–1210, CalculateJumpSpeeds
  SE l.1212–1239, the place at TARGET_DEST_TARGET_BACK 65 / DEST_DEST_RANDOM 86, movement.ts moveJump keeping the chase under the jump) on
  the Enhancement kit and bar; **Mirror Image 55342** (src/engine/mirrorImage.ts on guardianScripts.ts: npc_pet_mage_mirror_image,
  pet_mage.cpp l.59–249, with CasterAI's InitializeAI and JustEngagedWith, CombatAI.cpp l.105–173: the 1.2 s delay, the follow angles and
  the urand(1, 5) teleport, the owner's threat copied onto every creature whose list holds him, Frostbolt 59638 and Fire Blast 59637 on
  AISpellInfo's cooldowns and the 2.5 s / 6.5 s reschedules, the chase to Fire Blast's 15 yd, MySelectNextTarget, EnterEvadeMode, the
  Frostbolt interrupt at a Polymorphed victim, Kill(me, me) at 29.5 s; spell_mage_mirror_image: 58836 at the apply of 55342's effect 2, a
  tick-less PERIODIC_DUMMY, with its conditions' entry and owner and its aura 279; Initialize Images' FORCE_DESELECT moving a module
  creature's generic cast at the mage to a random image, SE l.5040–5086; spell_mage_pet_scaling 35657–35660; the summons at
  TARGET_DEST_CASTER 18 and the SpellInfoCorrections for 58831/58833/58834/58836/59637/59638 in tools/character-data.ts) on the Fire Mage
  kit and bar. Small engine changes with it: a creature
  caster (kind "pet") is neither refused nor cancelled for moving (S l.3690 and l.4566–4573 read IsPlayer), a triggered spell's creature
  summons run (castTriggeredNow, as landAll's), a script's CalcPeriodic may make a PERIODIC_DUMMY not periodic (auras.ts).
  Not built or left out:
  - **Feral Spirit**: the orc owner's Command 65223 on the wolves (PET l.1351–1354; no premade is an orc) throws; EffectJumpDest's speed
    overrides by id (SE l.1171–1193) and a module creature's jump throw; SPELL_EFFECT_JUMP 41 is not built (no kit spell has it); the flight's
    height (speedZ) is not kept and the random point's draws (the caster's stream) are [I]. Bash on the cultists meets the crowd-control
    stage's stun guards.
  - **Mirror Image**: Clone Me! 45204 and the weapon copies 41054/45205 (spell_gen_clone, spell_gen_clone_weapon_aura) change only what the
    client draws: not cast, so the images look like Mirror Image's model, not the mage's [I]; the visible-aura copy (PM l.119–139) copies
    nothing and is left out; the Ebon Gargoyle's attack on the first image (an owner holding 49206) throws; the Glyph of Mirror Image 65047
    (a fourth image) is not on the premade; a runner caster's (a charmed player's) cast at the mage at Initialize Images throws; the images'
    combat (the world's fight and their references), their sight (every unit seen), their rand()/urand draws (their own stream) and the
    chase paused while they cast are [I]; the boss test of FORCE_DESELECT reads CreatureCombat.worldBoss and flags_extra, not the rank [I].
  - **Raise Dead 46584 and Army of the Dead 42650** — built 17 Dec 2026 (src/engine/ghouls.ts, spells/scripts/deathknight.ts
    spell_dk_raise_dead and spell_dk_aotd_taunt, character/petSheet.ts spell_dk_pet_scaling and the passives; tests/engine-guardians.test.ts),
    on both DK kits and bars (clicked last; wowtbc.gg's Frost and Blood DK guides: "Use Raise Dead", Army of the Dead before the pull).
    spell_dk_raise_dead (DK l.2055–2196): the corpse check (dead, above the gray level, a player or a humanoid/undead non-critter creature
    within 30 yd at effect 1's TARGET_UNIT_DEST_AREA_ENTRY; TargetInfo::alive carried to the hit, S l.2446/l.2663), a random corpse, else
    the Glyph of Raise Dead 60200 (both premades) or Corpse Dust 37201 (SPELL_FAILED_REAGENTS without), 48289, 46585 at the corpse or the
    Death Knight. The Risen Ghoul 26125 (npc_pet_dk_ghoul PD l.273–318 on CombatAI: Claw 47468, Huddle 47484, Gnaw 47481 on AISpellInfo's
    cooldowns, stunned 4.5 s by 47466, the owner's victim saved, 60 s), the Army's 8 ghouls 24207 (42651 every 500 ms at
    TARGET_DEST_DEST_RANDOM 86, npc_pet_dk_army_of_the_dead PD l.334–389, Periodic Taunt 43264 → Ghoul Taunt 43263 without world bosses,
    40 s, 42650's damage taken halved while channelling); both with 100 energy (Unit::SetMinion U l.7663–7665; Creature::Regenerate's 20
    per 2 s), no GCD (Guardian::Guardian TS l.424–432: no CharmInfo for summon properties 829 and 687, so Spell::HasGlobalCooldown is false
    — this now holds for the Mirror Images too), MoveInLineOfSight's aggro inside the world's fight (GetAggroRange C l.3475–3518 from
    creature_template.detection_range, now exported by tools/character-data.ts), OwnerAttackedBy (Unit::DealDamage U l.1014–1021).
    Not built or left out:
    - **AzerothCore leaves Raise Dead without a cooldown**: HandleRaiseDead calls RemoveSpellCooldown(46584) (DK l.2174–2182 in today's
      checkout; Spell::_cast sends the cooldown at S l.4082, before handle_immediate at l.4176, so the removal takes it), so the guardian
      ghoul can be raised again at once (retail: 46584's category 1245, 180 s). Built as AzerothCore. Rising Gods, checked 17 Dec 2026: the
      committed fixtures (tests/fixtures/uwu/) hold no player's own cast and no ghoul row (tools/uwu-fetch.ts l.110–112 drops them), so
      the check read the same fetches' raw answers in data/uwu-cache (git-ignored, 2262 answers): 46584 cast 31 times in the 62 answers with a
      ghoul spell, one Death Knight twice in one fight: a Blood DK (Heart Strike, Dancing Rune Weapon, Hysteria; so no Night of the Dead),
      a 232 s kill, 46584 → 46585 at 51.4 s and again at 215.8 s: 164.4 s apart, under the 180 s cooldown and 104.4 s after the
      first ghoul's 60 s ran out. One interval: Rising Gods does not hold the 3 min cooldown there, consistent with AzerothCore; the
      engine stays as built. The 52150 casts of Unholy DKs without a 46584 cast or a summon (gaps 5.5–64.5 s, before the pulls) are read
      as the permanent pet's resummons, not Raise Dead [I], and are not counted.
    - **Corpse Dust's take without the glyph** (ConsumeReagents, a raider with Corpse Dust and no glyph) throws; no premade needs it (both
      carry the glyph; RAID_CARRY unchanged). **Master of Ghouls 52143** (the pet ghoul) throws; no premade is Unholy. A guardian corpse of
      a humanoid creature entry throws; Ghoul Frenzy, Death Pact and the Glyph of the Ghoul 58686 held mid-fight throw.
    - **Leap 47482 is never cast** (as in AzerothCore: its AI target is SELF, CheckRange at itself fails the minimum range, S l.7413–7421).
    - **MoveInLineOfSight outside the world's fight** (a ghoul pulling a creature) throws; AITARGET_ENEMY/AICOND_AGGRO/AICOND_DIE spells of
      CombatAI are not built (the ghouls have none); the creatures' mechanic immunities (CreatureImmunitiesId) are not read.
    - **OwnerAttackedBy for PetAI and the Mirror Images** — not built (only the ghouls' scripts take it).
    - **The ghoul's death unsummons at the next step; its events and its swing in one ms run events first [I].**
    - **Bot rotations**: Army of the Dead before the pull since 17 Dec 2026 (see "Before the pull", Runner and bots); Raise Dead is in
      neither DK rotation yet (wowtbc.gg's "Use Raise Dead" in the fight is not built in them).
    - **Not checked in the browser; no AzerothCore reference run** for the ghouls.
  - **PetAI's auto-select** (SelectNextTarget's allowAutoSelect) — built for the guardians on 17 Dec 2026 (petAI.ts nearestStartable: the
    Treant's, Shadowfiend's and Spirit Wolf's detection_range; another guardian's throws); the factions' reactions (every attackable module
    creature counts as hostile), line of sight and the grid's visiting order are [I]; a hunter pet's auto selection throws.
  - **A guardian at the owner's death unsummons one step late [I]** (the layer's update); the units at Force of Nature's point within radius
    0 (effect 0's TARGET_UNIT_DEST_AREA_ENTRY) are not selected [I]; GetRandomPoint's draws come from the owner's random source [I].
  - **Guardians' magic resistances from their creature_template** — not read (the dummy's spells are physical); the totems are not in
    pet.ts controlledOf (OwnerAttacked reaches no totem: AC's totems have their own AI).
  - **Bot rotations** — the Shadow Priest, Balance Druid, Enhancement Shaman and Fire Mage cast their guardians since 17 Dec 2026 (Bot
    rotations, "Guardians in the rotations"); the Discipline Priest since the same day below 45 % mana (Discipline Priest).
  - **Not checked in the browser**; no AzerothCore reference run for the wolves or the images.
- The Mana Gem's charges; the pets' command bars; Fear, Hex and Polymorph on
  creatures with an AI other than Deathwhisper's cultists — not built (the crowd control stage below).
- **Horn of Winter in the default raid has one source** (the runner Frost DK); the takeover test runs in a raid of two Blood DK tanks.
- **The Warbringer client-side shapeshift skip** uses the server's affect test as a stand-in; the client's own (0x7283a0) is untraced.
- **All modes, 21 Dec 2026** (the 25-player raid, the product's rotations, consumables, profile "rising-gods", bots only, seeds 1–10; the
  measurements before this one ran with `--conditions=reference-rotations`, so with the frozen golden rotations, not the product's):
  Marrowgar 10N 10, 10H 10, 25N 10, 25H 1; Lady Deathwhisper 10N 10, 10H 6 of 9, 25N 10, 25H 0 (two runs crashed on the polymorph beside
  Deathbringer's Will's transform, fixed since: spells/polymorph.ts's active transform); Saurfang 10N 10, 10H 5, 25N 10, 25H 0 (boss health
  left 39–73 %). Rising Gods' 25-player kills have no deaths. Found, left to the owner's playbooks (positions are his):
  - **Marrowgar 25H**: 21 of the 25 stand within 5 yd of him when Bone Storm begins and stay stacked; he moves onto the stack. Bone Storm
    deals 1.07 M in its first 10 s against 0.31 M in a Rising Gods kill (the ticks after that match: 320–360k each 5 s, and so do one
    tick's size, its timing at 51–81 s and Coldflame's ticks, 8.4–8.8k median), and 13 die at 75–100 s.
  - **Lady Deathwhisper 25H**: six adds a wave; untanked Cult Fanatics' Shadow Cleave (70670: an 8 yd cone of 104° without a target limit,
    Spell.dbc, as built) hits 13 players at once for about 20k; her Mana Barrier never falls (boss 100 %) before the wipe at 75–222 s.
  - **Saurfang 25H**: traced 22 Dec 2026 (below).
- **The heroic tactics (22 Dec 2026, the owner's "spiele … verschiedene taktiken … durch")**, seeds 1–10, product rotations. Adopted:
  Marrowgar's `storm-spread` (25 players: 25H 1 → 10 of 10; in 10H it cost one kill, so not there) and Saurfang's six cooldown rules (25H
  boss health left 52 → 45 %, 10H 5 of 10 as before, the normal modes unchanged to the second). Tried and not adopted: at Deathwhisper the
  ranged on her during the barrier (10H 7 of 10 against 6, noise; 25H wipes sooner), every damage dealer on her with the melee up her stairs
  (10H 0, 25H 0: the adds kill the raid by 70–100 s), the ranged spread 15 or 20 yd while fanatics live, the tanks taunting loose fanatics
  (all 25H 0); at Saurfang the paladin and priest healers on the tanks (25H 0). What no playbook fixed:
  - **Lady Deathwhisper: our damage on her is a third to half of Rising Gods'.** Her barrier falls at 42 s (25N), 57 s (10N), 49–124 s (25H)
    in Rising Gods' kills; ours takes about 120 s in 25N (93k on her: 11.19 M mana) and never in 25H (33–97k on her, 13.99 M). Her spells
    cost no mana (Spell.dbc), so only damage drains it. Our Fire Mage moves 11.8 of the first 45 s in 10N and does 4.8k on her. The cause
    (movement, target changes, the bots' uptime) is not found.
  - **Saurfang heroic: the healers react to damage, they do not heal ahead.** The 25H main tank (56k health) dies at 56 s to 102k in 6 s;
    Rising Gods' tanks live through 104–163k in 6 s. In the 6 s before, a Holy Paladin heals a ranged player at 94 %; the six healers' effective
    healing is about 14k a second in the first 50 s, with much overheal (the druid 12k overheal a second). mod-playerbots' heal chooser
    (healTarget.ts, PartyMemberToHeal.cpp) heals the lowest by percent after the damage; players heal the tank ahead.
- **The tank healer, the area spells and Lady Deathwhisper's pull to her (23 Dec 2026, the owner's "probier mal bei lady …")**, seeds 1–10,
  product rotations. Adopted: the tank healer group in all three playbooks (the raid's first Holy Paladin, heal pool the tanks; his
  rotation's tank profile casts Holy Light at the boss's target at any health, as Rising Gods' 25H paladins chain-cast it: 55–158 a kill on
  the tanks, 64–80 % overheal), and the area spells in five ranged rotations (mod-playerbots' AoE strategies: Flamestrike, Seed of
  Corruption, Mind Sear, Volley, Multi-Shot at its 3 or 2 enemies within 8 yd of the target). With both: Marrowgar 10 of 10 in every mode;
  Lady Deathwhisper 10N 10, 10H 8 (6 before), 25N 9 (10 before: one wipe to an untanked fanatic's Shadow Cleave in the ranged stack at
  81 s), 25H 0; Saurfang 10N 10, 10H 4 (5), 25N 10, 25H 0 with 39 % left (45 %). Tried, not adopted: the owner's pull at Lady Deathwhisper
  (tanks taunt loose fanatics and hold them at her feet, the melee on the fanatics, the ranged on her). With the ranged stacked at her stairs
  it is worse everywhere (the fanatics cleave the stack); with the ranged 24.7 yd back the normal modes are faster (10N 114 s against 140,
  25N 155 against 178; her barrier falls at about 70 s in 25N, Rising Gods' 42 s) but 10H 4 of 10 and 25H wipes by about 95 s: the melee
  stand in her Death and Decay and the adherents' Dark Martyrdom 70903 among the adds. Open:
  - **Since 23 Dec 2026 the melee leave Death and Decay and a Dark Martyrdom and step behind their target** (bots.ts exit, the burning
    spot's hold, behindPoint: mod-playerbots' "behind" strategy, allowed by the playbooks' `allow`, editor "Eigene Bewegungen der
    Bots"). The pull is in Lady Deathwhisper's playbook for 10 players only (its rules' size 10): 10H 9 of 10, 10N 114–142 s. In 25 it
    stays out: 25H 0 of 10 either way, 25N 9 against 10. Open in 25H: the second wave (six adds at the side doors and the stairs) walks
    to the healers and the ranged untanked: the tanks at her feet taunt one fanatic each every 8 s, no adherent, and have no area threat
    in the playbook's play; the healers die from 60 s. In 25N seed 6 the melee died at 22 s to a fanatic's Shadow Cleave before they
    stood behind it (set behind waits while the target moves).
  - **Since 21 Dec 2026 the tanks pick up the waves at their doors** (the owner: "In der ersten Phase bringt es den tanks nichts am Boss
    zu sein"). The pull's tanks-to-her rules are gone; Lady Deathwhisper's playbook has, for every mode: the main tank at the left doors
    (AzerothCore's "Left Door" 1–3) and the off tank at the right from 5 s before a wave until 8 s after it, else each on its side 26 yd
    from the ranged; both at her and on her below 20 % of her mana (her threat is reset as the barrier breaks, DamageTaken l.299–311, and
    heroic she cannot be taunted); the taunts of loose fanatics now in 25 too. Four counters of the module (leftWaveIn, rightWaveIn,
    leftWaveAgo, rightWaveAgo; script.ts waveIn, waveAgo) make the doors' timing an own rule's condition. The tanks' area spells are on:
    the Blood DK's Death and Decay, Pestilence (only with both diseases on the target [I]) and Blood Boil at 3 enemies within 8 yd of his
    target, the Protection Paladin's Avenger's Shield at 2 (mod-playerbots' medium and light aoe). Seeds 1–20: 10H 14 of 20 (the
    previous playbook with the tanks' area spells 11, the doors without the end rule 9, with the main tank only 10), 10N and 25N 20 of
    20; 25H 0 of 10 (wipes at 127–326 s; the previous playbook 186–278 s). Open:
    - **25H is lost on damage, not on the tanks' places:** her mana falls about 0.26 % a second (to 10 % at 340 s), adds stand nearly all
      the time (seven a wave every 45 s) and pile up until the raid dies. The bots' damage on her and the adds is the cause, as in the
      22 Dec stage.
    - **10H is lost in phase 2:** a 10H kill takes 300–500 s against her 10-minute berserk; whoever she hits first as the barrier breaks
      can die at once (a melee damage dealer, 32.5k), and one death decides the seed. The 10H numbers move with any change by a few seeds.
    - Death Grip is not in the Blood DK's kit (BloodDKStrategy's dark command node's alternative).
    - The door spots, the hold spots 26 yd from the ranged, the 8 s after a wave and the 20 % of her mana are the playbook's [I], measured,
      not from a guide.
  - **Set behind [I]:** no collision check of the point (CheckCollisionAndGetValidCoords) and no recent-flee memory (CheckLastFlee); a
    point in a burning zone is not taken (ours). A burning order spot is not walked to while it burns (ours); a bot out of burning
    ground with no spot to reach steps away from the zone's middle, else the first free turn of 45° or 90° (ours).
  - **The tank healer pre-heals but the tank healing barely changes**: 34 against 19 Holy Lights on the tanks in 60 s of 25H Saurfang, the
    six healers' effective healing on the tanks about 11.4k a second with or without him; the main tank still dies to 102k in 6 s.
  - Only the Holy Paladin has a tank profile that heals ahead; the shamans' Earth Shield and Riptide, the priests' shields on the tank
    are the raid profile's as before. The other healers' tank profiles were not built.
  - The area spells: since 22 Dec 2026 also the balance druid's Hurricane, the fire mage's Blizzard, the elemental shaman's Chain Lightning
    (at 2 [I]), the combat rogue's Fan of Knives, the fury warrior's Cleave (at 2, rage 40 [I]) and the frost Death Knight's Howling Blast.
    Without one: the elemental shaman's Fire Nova (not in his kit), the priest's Mind Sear, the arcane, frost and destruction rotations;
    Seed of Corruption "on attacker" (another
    attacker without a seed) is not built, only at the target. The threat hold of an area spell is the existing one (threatHold.ts
    aoeShare). enemiesNear counts in 3D since 25 Dec 2026, as AzerothCore's GetDistance (before, mages cast at spirits 13 yd up).
- **Lady Deathwhisper 25H against Rising Gods, class by class** (22 Dec 2026, tools/uwu-lady.ts: 5 kills with at least 15 players cached;
  ours with the new rules, seeds 1–2). The raid's players on her and on the adds, thousand a second: 0–50 s ours 75 and 54 (before this stage
  24 and 51), Rising Gods 200 and 48; 50–110 s ours 89 and 53, Rising Gods 143 and 45. In the first 50 s every class does about half of
  Rising Gods' (the rogue 7.8 against 17.6k, the warriors 8.9 against 16.1k, the mages 6.2 against 16.0k); after that 0.55–1.1 of it.
  - **Built:** the area spells above; one helper for each mind-controlled player (bots.ts controlsAnother: one druid went round all three in
    25 heroic, and each new Cyclone freed the one before, SPELL_ATTR5_LIMIT_N; tests/engine-charm-control-three.test.ts); a waiting
    next-swing spell is not replaced by a lower entry's (rotation.ts: Cleave and Heroic Strike took turns until the runner threw).
  - **Playbook, 25 players only:** the tanks gather all adds at (-612, 2211), the raid stands in a ring of 15 yd round it, the melee are on
    her until 4 s after a wave and from 20 s before the next. 25N 10 of 10 in 150–181 s (162–198 s before). 25H seeds 1–30, against the
    commit before: her barrier breaks in 5 fights (0), the living at 120 s 18.6 (17.6), at 180 s 9.7 (9.5), at 240 s 3.4 (5.0): **no fight
    is won and the raid lives no longer.** The place, the radius and the times are [I], measured.
  - **Tried, not adopted:** the raid stacked beside the gathered adds (two Shadow Cleaves at once kill 12), the ranged on her for 8–10 s after
    a wave (more deaths), the ring kept in phase 2, the melee or everyone on her in phase 2, Heroism at the pull (her barrier went at 49 and
    50 s in the two kills that had it there; ours no better in 8 seeds).
  - **The tanks hold the waves** (later the same day, bots.ts tankTarget; tests/engine-tank-target.test.ts): the adds were on no tank about half
    of the first 110 s (0.46–0.55 of it, seeds 1, 2, 3, 5). A tank now turns first to an add no tank holds, also one 20 yd away, then to
    his own with the lowest threat (mod-playerbots' FindTankTargetSmartStrategy; ours counts another tank's add as held [I]): 0.20–0.31.
    With the playbook's switch to her at 5 % of her mana for 25 players (20 % for 10) and Misdirection and Tricks of the Trade on the main
    tank below 3 %, her barrier breaks in 12 of 14 fights at 25H (5 of 30 before); the living at 180 s 16.8 (9.7). **No fight is won.** Tried
    without gain: Misdirection and Tricks on the tanks at each wave, 30 yd in place of 20, no taunt at the other tank's add.
  - **Death Grip** — not built — 49576 → 49560 → 57604 (spell_dk.cpp l.1468–1585): the last is a module creature's jump, which jump.ts lacks.
    Rising Gods' raids use it once or twice in 5 of 12 kills.
  - **Phase 2 at 25H** (later the same day; seeds 1–24, the commit before | now; tests/engine-threat-hold.test.ts, engine-channel-guard.test.ts):
    deaths in the first 60 s after the break 10.2 | 7.6 a fight, the living 100 s after it 6.3 | 10.2; the barrier breaks in 17 of 23 | 18 of
    24; her health left at the end of the runs (400 s at most) 85 | 81 %. **No fight is won.** Built: a damage dealer waits for the tanks' threat on a
    taunt-immune boss, area spells at adds too (threatHold.ts; mod-playerbots' ThreatValue::Calculate l.74–75 and ThreatMultiplier's area share);
    the run from a Vengeful Shade cuts a cast or channel (channelGuard.ts; mod-playerbots' IccShadeLadyDeathwhisperAction resets the bot first);
    the tank healer runs from a Shade too. Playbook, 25 players: the main tank only on her in phase 2, the off tank holds the adds at
    (-606, 2228), the melee stay on the adds below 12 % of her mana. The place and the 12 % are [I], measured.
    Tried, not adopted: the off tank at (-612, 2211); the melee on her all phase 2.
  - **Three tanks at 25H, and who holds her after the break** (22 Dec 2026, the owner: "es gibt wohl viele die lady in hc mit 3 tanks spielen";
    seeds 1–20, whole fights up to 640 s; tests/engine-shade-flight.test.ts, engine-threat-hold.test.ts, engine-bots.test.ts,
    engine-own-rules.test.ts): **one fight in 20 is won (seed 9, 492 s), the first at all**; her barrier breaks in 19 of 20 (median 146 s). Of the
    fights lost at least three (seeds 3, 7, 10) end at her Berserk after 600 s with 16–20 living.
    - **Why she was not held:** the main tank stood on his fixed place up to 28 m from her while she walked to a caster (a target rule needs
      reach), and casts under way landed before any tank's threat.
    - **Built:** threatHold.ts counts the hit under way at a taunt-immune boss (BURST, 30k melee, 45k others [I], against ThreatMgr's 110 and
      130 %); the condition "the boss attacks a tank / no tank / the player" (playbook.ts bossTarget); the melee leave every fanatic's front,
      not only their target's (boss.ts fronts, bots.ts frontPoint: ours [I], no such move in mod-playerbots); an own rule's place
      keeps the run from a Shade; no crowd control and no Killing Spree begins that a Shade would catch (bots.ts hunted, casters.ts
      huntersIn; a spree cannot be cancelled: a negative spell, SpellHandler.cpp l.603).
    - **Playbook, 25 players, both modes:** Morthen is a Protection Warrior and the third tank: he meets the stairs' cultist and holds the adds in
      phase 2 (at (-618, 2224)); main and off tank are on her and follow her; whom she attacks runs to them; ranged and healers stand
      together at (-608, 2205). Two tanks on her and one on the adds in heroic: Icy Veins, Warcraft Tavern. Rising Gods' tank count was not
      looked up. The places and the 11 s of the drag are [I], measured.
    - **Tried, not adopted** (10 fights each): two camps 38 yd apart (0 won), Misdirection and Tricks on the main tank all phase 2 (2 won, but
      her health left no better: within chance), a share of 115 % for the ranged out of her melee range (0 won), a hold at 60 or 75 %.
    - **Three crashes** the longer fights reached: a confuse or a fear on a stunned player (cast.ts controlTail; SetControlled, Unit.cpp
      l.14068–14096), Shield Slam's dispel of Vampiric Might 70674, a Mirror Image taking an adherent's Curse of Torpor.
    - **The tank swap** (22 Dec 2026, the owner: "Ja, Tankwechsel"; tests/engine-threat-hold.test.ts, engine-own-rules.test.ts): the second tank
      himself waited at 90 % of the first's threat (casters.ts asks threatHold.ts overThreat for tanks too), so her Touch of Insignificance
      stayed at five on one tank for up to six minutes. The models had the exception since 62e5f7e (bots.ts); the
      runner's tanks have it now: threatHold.ts swapsByThreat, for the slots of the playbook's taunt-at-stacks rule in this mode at
      a boss no tank can taunt. In the six 25H logs of tests/fixtures/uwu the next tank takes her over after four to twelve applications,
      40–130 s. **Measured, the commit before | now:** 25H 2 | 7 of 40 won (seeds 1–40, whole fights), her mean health left on seeds 21–40
      54 | 47 %; 10H 15 | 19 of 20; 25N 10 of 10 and 10N 5 of 5 now (she can be taunted there: the rule does nothing).
      - **Own cast rules** can aim at "the next tank" (of the tanks the boss does not attack, the one with the most threat) and
        cast again each time the spell is ready.
      - **Tried, not adopted:** Misdirection and Tricks on the next tank all phase 2 (seeds 1–20: 4 won, as without, her mean health left 44 against
        36 %); the melee on her alone in phase 2 (seeds 11–20: 0 won, 65 % left against 40 %); hunted melee and tanks bending
        their way back round the Shade in place of standing (seeds 1–20: 2 won, 36 % left as without).
    - **The melee's ways in phase 2 at 25H** (22 Dec 2026, the owner: "Ja, Laufwege verkürzen"; tests/engine-deathwhisper.test.ts,
      engine-shade-flight.test.ts). The entry before this one said the adds stand 30 yd off: wrong. They spawn about 48 yd from her at the doors and are within
      5–20 yd of her after 10–15 s. What cost the melee time (seeds 11, 13, 16, 20): walking to adds just spawned (7–10 % of phase 2) and
      standing out of her reach beside a Death and Decay (3–4 %). Built:
      - **Wave counters in phase 2** (deathwhisper/script.ts waveClock): 25H's EVENT_SUMMON_WAVE_P2 counts now; still none in 10H's phase 2, whose one cultist
        has no doors. Playbook, 25 players: the melee stay on her for 12 s after a phase 2 wave (melee-her-p2-*; the 12 s are measured, [I]).
      - **A clear place beside burning ground** (director.ts besideBurning): a melee bot out of reach whose place round the boss burns takes the
        nearest clear one round him, at most a quarter turn off [I]. It acts at Marrowgar's Coldflame too: 10 of the 36 golden runs changed and were
        written anew; with this branch alone switched off all 36 are identical.
      - **The run from a Shade stays in the room** (bots.ts fleePoint): with a wall at its back a bot ran straight on, through the wall, up to 156 yd
        away; now along the floor. It bends to one side for the whole hunt in place of left and right in turn [I].
      - **Measured, before | the fixes | with the rule:** 25H 7 | 10 | 12 of 40 won (seeds 1–40, whole fights), her mean health left 41 | 41 | 43 %: the
        wins of one variant over another are within chance. What the rule does is plain: the melee are in reach of her 46 % of phase 2 (35 % without),
        walking to her 9 % (15 %) (8 fights). 10H 19 of 20, 25N, 10N and all four Marrowgar modes 10 of 10, Saurfang 10H 8 and 25H 5 of 10: as before.
      - **Tried, not adopted:** adds only within 12, 20 or 28 yd of her for the melee, in both phases (seeds 1–10: 3, 2 and 2 won, 4 before; her barrier broke
        up to 100 s later).
      - **The add tank's place matters little** (asked for by the owner): 6, 16 (as it is) and 26 yd from her camp won 6, 7 and 5 of 20 (seeds 1–20).
        It stays.
      - **Open:** a Shade hunts the melee 29 % of phase 2. (This entry also said slowed players are caught, from one fight: wrong, see the next.)
    - **Hunted players at 25H** (23 Dec 2026, the owner: the healers take slows off hunted players; tests/engine-deathwhisper.test.ts,
      engine-cure-target.test.ts, engine-cure-types.test.ts). In nine fights hunted players were slowed at most 0.3 % of the time: her own
      slows were not built. Nearly every blast that hit five or more had a target that stood still because he was mind-controlled or in the
      Cyclone that held him. Built:
      - **A Shade that loses its target despawns** (script.ts lostTarget; boss_lady_deathwhisper.cpp l.977–983): at once when he is mind-controlled
        (her faction; six 25H logs of Rising Gods: 48 blasts, 108 charms, no blast on a charmed player), at its next look at the threat list when
        he is suppressed (Ice Block, Divine Shield, Cyclone, Polymorph) and another player is not. The phase of that 1 s look is [I].
      - **Her slows:** Frostbolt Volley 72905 −30 %, Frostbolt 71420 −50 %, 4 s, Magic (Spell.dbc). In the logs the Volley's lies on the raid after each cast.
      - **The cures:** a hunted player's slow comes before everything a healer cures, the nearest Shade's target first; on anyone else a slow alone is
        left [I] (mod-playerbots would dispel all 25 after each Volley). Cleanse 4987 is in the Holy Paladin's rotation, above the heals as in
        mod-playerbots, in every fight: a cure entry takes a spell with several dispel effects now. A fleeing healer casts his instants on the way [I].
      - **Measured, seeds 1–40, whole fights, the commit before | the slows without the cures | all:** 12 | 3 | 15 won, her mean health left 43 | 62 | 34 %, dead by a
        Shade's blast 3.4 | 6.8 | 2.1 a fight. 15 against 12 is within chance; 15 against 3 is not. 10H 18 of 20 (19 before), 10N, 25N and all four Marrowgar
        modes 10 of 10, Saurfang 10H 8 and 25H 5 of 10: as before. Hunted players are slowed 0.8–3.4 s in place of 4 s (means of 10 fights).
      - **Open:** a Shade still kills 2.1 a fight; who they hit now was not looked at. Fanatics' swings and Shadow Cleave kill 6.5. A Hand of Freedom on the
        hunted is not built.
    - **Fanatics at 25H** (23 Dec 2026, the owner: why do they kill so many, and fix it; tests/engine-own-rules.test.ts, engine-class-scripts.test.ts).
      Not solved: 5.9 dead a fight before, 5.1 now; 38 of 99 fights won before, 42 of 100 now (seeds 1–100; seed 48 crashed before). Both are within chance.
      - **Causes seen:** in seeds 4, 12 and 14 the Army of the Dead's taunts turn the first wave's Shadow Cleaves into the melee; in phase 2 adds are
        on a non-tank about half the time, because the add tank waits at his spot while the wave runs to healers and ranged.
      - **A rule action "do not cast"** (`{ hold: spell }`, ownRules.ts heldByRules): the rule's groups leave the spell of their rotation out, before the pull too.
      - **The playbook, 25 players:** no Army of the Dead (Rising Gods: 0 of 7 Death Knight tanks and 0 of 2 Frost cast it at her, but 4 of 5 Unholy
        at 25H: theirs is left out by our measurement only, [I]); the add tank stands at the doors of a phase 2 wave from 7 s before to 7 s after it [I].
      - **The Army's effect is small:** dead in the first 45 s 41 | 15 on seeds 1–40, but 24 | 33 on seeds 61–100. Only her barrier falls a little faster on both
        (3–4 % of her mana after 45 s; the break after 144 | 140 s).
      - **The doors:** adds on a non-tank 48 | 30 % (seeds 1–20) and 46 | 31 % (61–80) of their time in the first 150 s of phase 2; the deaths there do not fall.
      - **Tried, not taken:** the tanks 6.5–8.5 yd apart at the gathering spot, so that a cleave hits one of them (1.1 in place of 2.8): about 3 dead in place of 1.4
        before the break, and it comes 10–25 s later.
      - **Whole fights, before | without the Army | without it and with the doors, fresh seeds 61–100:** 14 | 14 | 15 won. 10H 9 of 10, 25N 10 of 10.
      - **Built on the way:** Moonkin Form's 15 % less damage while stunned (spell_druid.cpp l.784–789); a stunned moonkin ended the fight with an error (seed 48).
      - **Open:** a won or a lost fight is still a coin toss; she (3.0), the Fanatics' cleaves (2.5) and swings (2.3) and the Shades (2.3) kill about alike.
  - **Open: the raid's gear at 25H** — the premades wore item level 251 (10H and 25N gear) when this was measured; 264 since (the entry below). At the same casts a minute Rising Gods' 25H raids hit
    harder: Sinister Strike 1.5, Bloodthirst 1.4, Steady Shot 1.4, Fireball 1.2, Shadow Bolt 1.1 times (0–110 s, pooled averages, crits
    included; the logs do not show the gear, so that it is gear is inferred). A throwaway copy of the engine with the players' damage × 1.4 and the damage
    they take ÷ 1.2 (seeds 1, 2, 3, 5, 6, 9, 13, 15): her barrier breaks after 91–107 s with no add left in 5 of 8, 19 live 100 s later, her
    health is 7–59 % after 400 s; with × 1.7, 3 of 8 are won within 400 s. The factors are a test, no measured gear.
  - **The melee's damage in the first 50 s at 25H** (23 Dec 2026, the owner: why it is half of Rising Gods', and fix it): explained, nothing changed.
    - **Time at her:** over 0–110 s (8 fights) they are in reach of her 53 % of the time, of an add 21 %, and walk 21 %. In the logs warriors and rogues
      hit only her in the first 50 s and in the second wave mostly her, the adds by Cleave and Fan of Knives. A warrior swings (white and Heroic Strike
      or Cleave) 42 times a minute, 57 in the logs: about the same for the time in reach. Deep Wounds ticks 2.2 times smaller because it rolls up from
      crits, and about 22 a minute land on her in place of 54; it follows spell_warrior.cpp l.265–278 and l.1058–1075.
    - **Size of a hit on her:** the Unholy Death Knight's hits are the logs' for most of his spells; warriors' and rogues' main hits are 1.1–1.4 times
      smaller, crits less frequent. That it is gear is inferred, as above. Rupture's tick is half of the logs' (one rogue, 27 ticks): not looked into.
    - **Staying on her, measured, not taken** (won, present | variant, fresh seeds): all of phase 1 15 | 9 of 20 (seeds 161–180; the barrier breaks at 117 in
      place of 132 s, but into the third wave with 3–7 adds alive); the first 50 s only 10 of 20, with an earlier return before the second wave 6 of 20;
      until her mana is at 45 %, then the adds, 19 | 17 of 40 (seeds 181–220; the break 7 s earlier, 1.9 in place of 0.7 dead in the 30 s after it).
      Leaving her 7 or 10 s after a wave in place of 4: the break 4 or 9 s earlier with 1.2 or 1.6 adds alive in place of none (10 fights, not whole ones).
    - **Phase 2, the idle melee:** found and fixed, the entry below.
  - **The Vengeful Shades** (23 Dec 2026, the owner: why the melee do nothing for so long in phase 2; tests/engine-shade-flight.test.ts). The threat hold took
    4–9 % of the melee's time only; the rogue was out of her reach 46 % of the first 200 s of phase 2 and the first Death Knight 32 %, nearly always hunted by a
    Shade. Of 384 Shades 78 and 74 hunted the same two healers, 57 one mage, 41 the rogue. Four faults of ours (script.ts summonSpirit, summonShade; bots.ts fleeFromAll):
    - **The victim:** the player nearest to the Shade, but of several at the same distance always the lowest id, and our bots stand on one point. A random one
      of them now [I]; on a server no two stand at the very same point.
    - **The life:** 30 s here; in AzerothCore the summon's own 7 s (71426's duration, TEMPSUMMON_TIMED_DESPAWN) end it before the script's 30 s. In 14
      Rising Gods logs all Shades' swings of a fight lie within 2–7 s of her 12 s period.
    - **The place:** at once on the summons' target here; now 12 yd from him at a random angle when the missile (12 yd/s) has landed.
    - **Two Shades at one player** (about 5 times a fight): he ran from the first in the list only, often into the other. He takes the leg that keeps the nearest
      of them farthest off, and runs it to its end [I].
    - **Won at 25H, before | the first three | all four, fresh seeds:** 24 | 29 | – of 40 (221–260), 18 | – | 30 of 40 (261–300). Dead a fight 14.8 | 8.2, by Shades
      3.0 | 0.3 (261–300). 10H 19 of 20, 10N and 25N 10 of 10.
    - **Not as on Rising Gods:** 3 of 379 of our Shades caught someone (8 fights). In six 25H logs there about 56 swings of Shades reached a player: our bots
      run away more surely than players do.
    - **Not looked into:** a mind-controlled rogue's Blade Twisting 51585 slows by 70 %, and the hunted one is caught (1 in 8 fights).
  - **The lost fights at 25H** (23 Dec 2026, the owner: played as planned the tactic must always win; go on until 100 of 100). Each lost fight was followed to
    where it turned. The causes, in the order found, each with the fights won on fresh seeds after it:
    - **The melee ran into the fanatics' Shadow Cleave** (8 of the first 10 losses): the step out of a front was off while the bot walked or its target moved.
      The director gives a clear place at once and the walk goes round the fronts (fronts.ts, director.ts outOfFronts, bots.ts clearWay). 53 of 60.
    - **Ranged and healers stood on one point in phase 2:** a mind-controlled mage or one Shade's blast killed up to 17. Four groups 15 yd or more apart (the playbook's
      p2-spread rules), her zones left from 14 yd on: 28 of 30 (seeds 361–390).
    - **Threat drops at the wrong moment:** Fade and Soulshatter went in the first second after the break, before there was a threat to drop; a faded
      priest cast on and stood at 130 % when it ran out (threatHold.ts lastingThreat, needsThreatDrop). 40 of 40 (391–430), 94 of 100 (431–530).
    - **Her second tank stood 11 yd from her** on his place and gained a fifth of the first one's threat, so nobody took her over; the melee's white hits
      then took her (mt-chase always at her, threatHold.ts restsWeapon). 38 of 40 (531–570).
    - **Shades noticed after 1 s:** a player slowed by her volley could not get away any more. 0.5 s of their 2 s root now [I]. 38 of 40 (571–610).
    - **The dead stayed dead:** both last losses. Rebirth (above): in six kills at 25H on Rising Gods five used it, 1–3 times each.
      The same two fights are won with it. On fresh seeds 50 of 50 (611–660, two of
      them crashed at first: a raised Balance druid's Moonkin Aura, fixed in cast.ts and won in the rerun), then **100 of 100 (661–760, never used before, no crash)**.
    - **[I], our own values:** the places of the four groups, 14 yd, 0.5 s to see a Shade, 1.5 s to see a dead player, 1 s to accept, 3 s before
      an own resurrection, tanks before healers before damage dealers, Fade from 110 % of the tank's threat on.
    - **More than a real raid:** the bots answer every Shade in 0.5 s and every death in 1.5 s, each time. Their win rate is not a measure for players.
  - **The casters' casts at 25H** (23 Dec 2026, the owner: why they land so few, and fix it; tests/engine-charm-cyclone.test.ts). Hits and ticks counted apart, the
    gap is real: in the first 50 s 72 % of a mage's Fireballs were finished and 65 % hit; in the logs 92 % of the started ones hit. Causes:
    - **The raid waited 75 yd from her** and cast 5–10 s after the pull. In 5 kills at 25H the melee first hit her after 1.1 s and the casters after 2.0 s
      (medians; 25N and 10H alike). The playbook's countdown places are just outside her aggro range now (25 yd from her; the place is [I]), in every mode.
    - **Polymorph on the mind-controlled:** the raid's areas and bleeds broke 38 of 45 within 3 s (Cyclone: 2 of 53); the mage cancelled a Fireball for
      each new one, and went on when diminishing returns had made the victim immune. A control broken under a charm is not cast again under it [I], and none
      at a victim it would find immune (bots.ts crowdControl, diminishing.ts diminishedToImmune).
    - **The target dies under the cast** (7–16 %): not changed. mod-playerbots' casters leave a target that will not outlive the cast; built and measured over 20
      fights: the barrier breaks up to 35 s earlier (98 s), but the adds live longer: 3 of 20 won in place of 13, 20.6 dead in place of 8.4. Taken out again.
    - **Now, first 50 s:** mages cast 74 % of the time (67 before), warlocks 84–85 % (69–73), priests 84 (73), Balance druids 78 (71). Fireball hits 11.3
      a minute (10.2), Shadow Bolt 14.7–15.9 (12.6–12.9). Her mana after 45 s 65 | 74 %, the break after 133 | 140 s.
    - **Wins do not move measurably, before | now:** 25H seeds 101–120 8 | 13 of 20, seeds 121–160 25 | 22 of 40; together 33 | 35 of 60. 10H 19 of 20, 10N and
      25N 10 of 10.
    - **Open:** the raid does 104 thousand a second on her in the first 50 s, Rising Gods' cached players 200. Fireball lands 11 against 18 a minute, partly
      because our mages also cast Flamestrike and Living Bomb at the adds; the melee do half of Rising Gods' damage (warriors 6.4 against 15.9 on her).
    In phase 2 she still kills a ranged player in most fights in the first 20 s: areas and damage over time under way as the barrier breaks.
  - **Saurfang's lost fights at 25H** (23–24 Dec 2026, the owner: every loss to its cause, until 100 of 100; tests/engine-saurfang-25.test.ts). Before: 23 of 40
    (seeds 801–840). His damage, his health and the raid's gear are unchanged. The causes, in the order found:
    - **The Blood Beasts swung too soon:** 1.5 s after their summon. In 24 Rising Gods kills none swings before 2.77 s (script.ts RISING_GODS.beastRoot 2.75 s;
      AzerothCore's profile keeps 1.5 s). 37 of 40.
    - **The free tank had spent his taunt** on a beast just before the Rune of Blood, and the swap came 3–8 s late (bots.ts keepsTaunt). With a place for every ranged
      player and healer (Blood Nova hit 6.6 players on the 10-player places): 38 and 36 of 40 (801–840, 841–880).
    - **Nobody ran from the beasts:** each hit gives 6 Blood Power. Ranged, healers and hunter run from the one after them (`flee-beast`), as the guides have it:
      39 and 40 of 40 (841–880, 881–920), 5.1 marks a fight. The melee and the tank running too was worse (36).
    - **Beacon of Light on a marked player** and Rebirth: 40 of 40 (881–920), then 94 of 100 on seeds 1001–1100.
    - **Three of the six healers did not reach the two southern places** (44–51 yd): the first to die there in 68 of 300 fights. Marked players go to the middle now
      (`marked-to-middle`), inside the 12 yd in which Blood Nova picks nobody. With him hitting 12 % harder 50 of 50 (1141–1190), without it 46; 0.4 dead a win, was 3.3.
    - **Divine Sacrifice** near the end, as in all six Rising Gods kills at 25H (once or more each, mostly 165–246 s): 76 of 80 with it, 70 of 80 without (him
      8 % harder, 1101–1140; may be chance).
    - **Tried, not taken:** healers who heal ahead of the marks' damage (31 of 40, with the tank's too 25, against 36: the healing only moves), the tanks' cooldowns kept
      for the last phase (73 of 80 either way).
    - **[I], our own values:** all places, the middle (-498.5, 2212), 12 yd to run from a beast, 28 % and 18 % for Divine Sacrifice.
    - **Not built:** Scent of Blood's 80 % slow on players (72769). A hit on an immune player still gives Blood Power here; not checked against AzerothCore.
    - **More than a real raid:** the bots do all this every time. Their win rate is not a measure for players.
  - **The owner's 25-player heroic tactic at Saurfang** (24 Dec 2026, from the owner's picture; tests/engine-saurfang-tactic.test.ts): in the playbook for 25 players in place
    of our spread. Five ranged pairs, each player his fixed crossed Blood Beast (`each`), the two Balance druids furthest back who throw the wave back with Typhoon in turns
    (at 3 beasts within 28 yd), healers and melee behind him, both tanks on one spot in front of him.
    - **The beasts' places were wrong:** they come at his right, left, behind him left and right, and in front of him (Spell.dbc 72172, 72173, 72356–72358, targets 49, 50,
      43, 42, 47; 7 yd), as in the owner's picture. All win rates before this day had them elsewhere. Both tanks on one spot, or he turns by 41° at each swap and the
      places turn with him.
    - **Measured, 25H, seeds 2001–2024, all variants 24 of 24:** our spread | the owner's tactic: 0.8 | 0.2 deaths a fight, 24.5 | 15.4 hits by beasts, won after 220 | 212 s.
      Without Typhoon 1.0 deaths and 23.9 hits. A player whose own beast is out of reach hits the boss (0.2 deaths); helping with the others' beasts instead gives 0.9.
      Then **100 of 100** on seeds 2201–2300, 0.6 deaths a fight. 10N and 25N 10 of 10 each (2101–2110).
    - **In 10H Typhoon does harm** (26 of 40 against 36, seeds 1621–1660: the two beasts live longer), so the rule is for 25 players.
    - **[I], our own values:** the spots measured off the picture, 28 yd, 3 beasts, 2 s between two druids' casts.
  - **Saurfang 10H: 100 of 100 with the 264 gear** (seeds 1721–1820, 24 Dec 2026); in item level 251 86 of 100 (seeds 1621–1720; 73 of 80 on other seeds). New for 10 players: the tanks' cooldowns below 33 % of his health, Heroism at 32 %, Divine
    Sacrifice at 29 %, Hand of Sacrifice for both tanks. Before: about 84 % with the old playbook, on other seeds. The losses: a tank dies in his Frenzy after about 170–230 s, most often after early marks.
    - **Tried, not taken:** Nourish and Innervate rules (73 of 80 either way), a Holy Paladin in place of the Discipline Priest (10 of 40 at best), a third healer.
    - **With item level 264, as 10H drops itself, 80 of 80** (a test copy, seeds 1541–1580, two playbooks); the owner decided on 24 Dec 2026 that 10H wears it.
- **Festergut** (24 Dec 2026; src/engine/bosses/festergut, server/playbooks/festergut.json, tests/engine-festergut.test.ts) — the fourth boss, all four modes, from
  AzerothCore's boss_festergut.cpp with Rising Gods' timers from 11 kills (script.ts RISING_GODS).
  - **Measured, bots only, profile "rising-gods":** 25H 100 of 100 and 10H 100 of 100 (seeds 1101–1200), 25N and 10N 20 of 20 each (1101–1120). Median win after
    251, 195, 183 and 130 s; Rising Gods' kills 206–237, 151–168, 179–190 and 134–202 s: our 25H and 10H take a little longer. The damage a spell does agrees with the logs within a few percent.
  - **The tactic** is the guides' (playbook "sources"): groups at the spores, each with a holder, so that everybody has three Inoculated before Pungent Blight; the tanks
    swap at nine Gastric Bloats; 8 yd apart for Vile Gas; out of the Malleable Goo together. Its places and the way spare holders are shared out are ours [I].
  - **Not built:** Stinky and the trash; Professor Putricide's body on the balcony and his lines (he is no unit); the gas in the room is not drawn as a fog.
  - **Not checked:** no AzerothCore reference run of the fight, of Malleable Goo's cast and attack slow (mods.ts moduleCombatSpeed) or of Gastric Bloat's +10 % damage (hooks.ts doneHooks).
- **The 264 gear of the heroic modes** — built 22 Dec 2026 for 25H (the owner: "ja 264 ausrüstung"), for 10H too since 24 Dec 2026 ("Ja ist okay") — training/Gear.ts GearTier, gearTierOf,
  gear264.json; tests/engine-gear264.test.ts — each premade's own items in their highest version up to item level 264 (T10's Sanctified pieces, the
  10-player heroic belts, boots, bracers, weapons and trinkets; Trial of the Crusader's heroic trinkets 258, the Ashen Verdict rings' second tier
  259), for bots and the human, in 10H and 25H. Items at 264 and above stay. It adds 4–8 % to most damage dealers' values. The heroic trinkets' spells are
  their normal versions' scripts and rows with their own amounts.
  - **[I], no guide's choice:** the weapons without a 264 version: Bonebreaker Scepter 51937 (the shield tanks), Lockjaw 51875 (the Holy
    Paladin, the Restoration Shaman), Citadel Enforcer's Claymore 51936 (the Blood Death Knight, the Retribution Paladin).
  - **Open in the normal modes: the Holy Paladin's and the Restoration Shaman's mace** is Cudgel of Furious Justice 50050, an agility mace without
    spell power (paladin 1858 spell power in place of about 2600). Lockjaw has a 251 version, 51004. Not changed: every mode's fights would move.
  - **Measured, 25H, the commit before | now, same seeds:** Marrowgar (1–20) 16 | 20 of 20; Saurfang (1–10) 0 | 5 of 10, the healers' maces
    not needed for it (5 of 10 with the old ones); Lady Deathwhisper (1–20) 0 | 0, her barrier breaks after 189 | 155 s in the median (18 of
    24 fights both), 10.2 | 12.4 live 100 s later, 7.6 | 6.3 deaths a fight in the first 60 s. Her own swings still kill the most (45 of 113).
- **The win rates of 22 Dec 2026** (seeds 1–10 unless said): Marrowgar 10H 10, 25N 10; **25H 20 of 20 with the 264 gear (seeds 1–20); before it 16 of 20 (seeds 11–30), and before that stage 16 of the
  same 20: the "10 of 10" above was those ten seeds' luck**; Lady Deathwhisper 10N 10, 10H 14 of 20 (13 of 20 before the phase 2 stage and before the
  tanks' target choice; 19 of 20 since the tank swap), 25N 10, 25H 0 (7 of 40 since the tank swap, 12 of 40 since the melee's ways; 42 of 100 and then 100 of 100 on 23 Dec); Saurfang 10H 8 (31 of 40, later 86 of 100 on 24 Dec), 25N 10, 25H 5 with the 264 gear, before it 0 (100 of 100 on 24 Dec)
  with 39 % of his health left. Marrowgar 10N and Saurfang 10N were not measured again.
- **A fear on a pet or guardian** — built 22 Dec 2026 (cast.ts fearHeld, movement.ts startFleeing; tests/engine-pet-fear.test.ts): it flees
  and goes back to its chase or follow at the end. Reached in the product: a mind-controlled priest's Psychic Scream at the Army of the
  Dead's ghouls. Not built: a stun, root or confuse on a fleeing pet, and a fear on a stunned or confused one (each an error, as on a
  player). No AzerothCore reference run.
- **Bot runs behind the old tests** (22 Dec 2026): tests that run a whole raid on the product's rotations move with every change of a
  rotation or playbook (twenty had moved since b9cb4c1 and be31a7b; NIGHT-REPORT "The twenty failing tests").
- **A model player's Water Shield** — not built — a sheet's passive aura with proc charges throws (procs.ts passiveChargesNotBuilt);
  reached when a charmed player's spell hits a model Elemental or Restoration Shaman (the reference rotations' models only; every
  product bot is a runner and holds Water Shield as an aura). The 10H Dominate Mind test runs on the product's rotations for it.
- **The heroic fights** (20 Dec 2026, the default raid with the shaman, flasks, food and potions, profile "rising-gods", bots only, seeds 1–10):
  kills Marrowgar 10N 10, 10H 10; Lady Deathwhisper 10N 10, 10H 5; Saurfang 10N 10, 10H 4 of 10 (before the shaman and the consumables: 10, 8;
  10, 0; 10, 0; with them, before the owner's two changes below: 10, 10; 10, 2; 10, 1). The owner's changes (20 Dec 2026): Khaonan's
  nourish-raid, regrowth-raid, rejuvenation-main-tank and healing-touch-swiftness switched on in server/rotations/resto-druid.json, and the
  druids first in Lady Deathwhisper's crowd-control rule (playbook `firstClass`), each control now the spell through the runner. Left in 10H:
  - **Saurfang 10H**: the tanks die to 5–6 swings in 6 s (78–113k) after 160–216 s, or to the Marks' damage on the ranged; the raid follows
    (boss health left 0–58 %, mean 14 %).
  - **Lady Deathwhisper 10H**: single deaths at 100–135 s, before the charm plays a part (the Vengeful Shades on the healers, phase 2's
    Cult Fanatics in melee on damage dealers, her Frostbolt Volley); once the Balance druid, the mage and the shaman are dead or charmed
    nobody controls the next charm; a charmed player's instants in the 1.3–1.7 s before his Cyclone (Thunderstorm, Holy Nova, Chain
    Lightning: "The mind-controlled's first moments" above).
- **Rotation checks, the speed limit (criterion 2) and the reference runs** for the new spells — not rerun after the merge.

## The crowd control stage (17 Dec 2026)

The controls raiders use on ICC's trash and adds. Built: Sap 51724 back on the rogue kit and bar; Fear 6215 (warlock), Polymorph 12826
(mage), Hex 51514 (every shaman), Hibernate 18658 (Restoration and Balance druid), Shackle Undead 10955 (both priests) on the kits and bars;
the diminishing returns for every unit (spells/diminishing.ts: GetDiminishingReturnsGroupForSpell's family cases and mechanic branch,
SpellMgr.cpp l.107–292, its types and limits l.294–401; the "all" groups count on a creature, the "player" groups on a player, a pet or an
ALL_DIMINISH creature, Spell.cpp l.3200–3221); MOD_CONFUSE on a player (cast.ts confuseHeld, movement.ts's confused move from
ConfusedMovementGenerator.cpp l.24–154, the walk speed 2.5 slowed only, U l.10933–11105); the polymorph's fast health regeneration of a
player (spells/polymorph.ts: SAE l.2882–2891, P l.1835–1848, l.2044–2045); TRANSFORM 56 in the damage-break procs (procs.ts, SAE
l.1220–1240, l.1316–1322: Hex's break). Tests: tests/engine-crowd-control.test.ts, tests/training-rogue-kit.test.ts (Sap).

Who takes what (creature_immunities, tests/engine-crowd-control.test.ts): the Cult Adherent and Fanatic (humanoids) are immune to sapped,
sleep, shackle, turn, root and disoriented, not to fear, polymorph, knockout, stun or freeze; their risen forms (undead) also to fear and
polymorph; Saurfang's Blood Beast takes only stun, root and knockout; the bosses take none; the dummy (mechanical) all but grip.

- **A control on a creature with an AI other than the cultists** (a fear, confuse or sleep on a Blood Beast, which is immune to them anyway;
  any control on another module's kind) — not built: auras.ts throws for a fear, confuse, pacify-silence (Hex) or stun on a module kind
  without UnitDef.controlled, other than the Blood Beast's stun and root and the inert dummy. Built for Deathwhisper's cultists: below.

### The crowd control on the cultists (17 Dec 2026)

A player's Fear, Polymorph, Hex, Hammer of Justice, Repentance, Blind, Cheap Shot and the other controls land on every cultist kind
(UnitDef.controlled in bosses/deathwhisper/index.ts); their creature_immunities still decide which mechanics land (immunity.ts). Built:
- **CheckCast's caster auras for a module cast** (creature.ts moduleCastRefusal, Spell::CheckCasterAuras S l.7138–7226 called from
  CheckCast l.6269–6273): stunned → SPELL_FAILED_STUNNED unless SPELL_ATTR5_ALLOW_WHILE_STUNNED and every stun's mechanic is stun, freeze
  or horror (l.7185–7212); confused, fleeing unless their ATTR5 bits; silenced with PreventionType SILENCE, pacified with PACIFY; the school
  lock as before; SPELL_ATTR6_NOT_AN_ATTACK skips. startCast asks it (a cultist's Deathchill Bolt and Blast, Curse of Torpor, Dark
  Martyrdom, Dark Transformation, Dark Empowerment) and so do the cultists' instants (Necrotic Strike, Shadow Cleave, Vampiric Might, Frost
  Fever, Shroud of the Occult: bosses/casts.ts MODULE_INSTANTS with AttributesEx to AttributesEx7 now exported, tools/character-data.ts);
  a refused cast does nothing and its event repeats (UpdateAI's events.Repeat after CastSpell, boss_lady_deathwhisper.cpp l.736–745,
  l.849–866). The bots' crowd control choice asks it too (bots.ts, PB PlayerbotAI.cpp l.3534).
- **SetControlled on a cultist** (spells/creatureControl.ts, U l.13983–14290): a stun stops it and ends its cast under way (SetStunned,
  CastStop l.14102–14120); a root stops it; a confuse (not under a stun) starts the confused walk (MoveConfused in the controlled slot,
  movement.ts startConfused) and a fear (not under a stun or confuse) the flight from its caster (MoveFleeing, startFleeing), both ending
  its cast; a removal re-applies what is still held (l.14068–14096). The chase does not override the controlled move (creature.ts melee);
  a cast pauses the controlled move without ending it (movement.ts, IsMovementPreventedByCasting U l.4118–4140); a stunned or rooted unit
  of any kind does not move (movement.ts moveAll).
- **The swings**: DoMeleeAttackIfReady loses a swing that comes due while the unit is pacified or controlled (AttackerStateUpdate returns,
  U l.2767–2779; resetAttackTimer regardless, UnitAI.cpp l.41–62); the Blood Beasts' stunned swings now go the same way (before, the swing
  waited for the stun's end, which AzerothCore does not do).
- **Hex ends a cast of PreventionType SILENCE under way** (HandleAuraModPacifyAndSilence → HandleAuraModSilence, SAE l.3174–3185,
  l.3217–3231: auras.ts silenceApplied for aura 60 too).
- **A polymorphed cultist keeps its victim** (Unit::Attack refuses a polymorphed creature, U l.7133–7137); with none left, UpdateVictim is
  false and its events wait (CreatureAI.cpp l.350–381, UpdateAI l.725–728).
- **A polymorphed cultist's regeneration** (script.ts regenerate: Creature::Update CR l.907–935 every 2000 ms from its summon,
  RegenerateHealth CR l.1052–1083: maxHealth / 3; RegenHealth 1 for every cultist entry, acore_world read 17 Dec 2026).
- **Dark Martyrdom's mechanic immunity** (ApplyMechanicImmune l.226–239 at the 70897 hit l.700–710, removed at the martyrdom's hit
  l.711–717: Unit.scriptMechanicImmune read by immunity.ts where U l.9845–9853 and l.9926–9934 read m_spellImmune); a stunned cultist's
  martyrdom fails (SPELL_FAILED_STUNNED) and it stays passive and immune, as in AzerothCore; a feared or confused one's MovementExpired
  clears the flag and the martyrdom is cast.
Tests: tests/engine-cultist-control.test.ts (Fear, Polymorph and its regeneration, Hammer of Justice, Hex, the adherent's interrupted
Deathchill Bolt, the risen forms' and the martyrdom's immunities), tests/engine-dk-s2a3-data.test.ts (the instants' fields).
Not built or not checked:
- **A creature's polymorph regeneration with MOD_REGEN or MOD_HEALTH_REGEN_PERCENT** (CR l.1075–1080) — throws (script.ts regenerate).
- **A control under which the revive event's Determination is cast** — throws (a fallen cultist holds none: its debuffs cleared l.762,
  l.883; Determination's PreventionType is not exported).
- **SetTarget under a control** (UNIT_FIELD_TARGET, U l.14103, l.14229, l.14264) — not modelled [I], as for a player.
- **ThreatManager::EvaluateSuppressed for a controlled cultist** (SAE l.3642–3644, l.3665–3667) — does nothing here: the cultists hold no
  threat list anyone reads for suppression (recorded in spells/creatureControl.ts).
- **The confused walk's line-of-sight and water tests** on a creature (CMG l.54–75) — as for a player, not built.
- **A player's cast pause under his own controlled move** — the player's movement is his input's; unchanged.
- **Not seen in the browser**: a human player's controls on the cultists; the golden and reference runs were not rerun (the task's limits).
- **Sap** — lands only out of combat (SPELL_ATTR1_ONLY_PEACEFUL_TARGETS; the engine's combat is the world's, runes.ts inCombatAt) on a
  humanoid, beast, demon or dragonkin: no trained target qualifies (the dummy is mechanical, the cultists are immune to MECHANIC_SAPPED and
  spawn in the fight). Tested with the dummy given a humanoid type.
- **A confuse on a stunned or fleeing player, a stun under a confuse** — throw (cast.ts confuseHeld; U l.14002, l.14072–14080).
  The confused walk has no line-of-sight or water test on the engine's floors (CMG l.54–75: every waypoint stands on a flat room).
- **Polymorph from a creature caster** (m_regenTimerCount kept, SAE l.2886–2887), **a second transform beside a polymorph** — throw
  (spells/polymorph.ts). m_baseHealthRegen is 0 (no premade item has ITEM_MOD_HEALTH_REGEN).
- **Whether an aura triggered a stun or root** (m_triggeredByAuraSpell, the stun/root group's "triggered" branch, S l.3201) — throws for a
  stun or root triggered by anything but a TRIGGER_SPELL/TRIGGER_MISSILE effect or a proc/periodic trigger aura (cast.ts triggeredByAura).
- **A creature's control on a diminished victim** (an NPC caster reads the victim's level, U l.11458–11535) — throws (drHitOf); the
  taunt group on a creature with CREATURE_FLAG_EXTRA_OBEYS_TAUNT_DIMINISHING_RETURNS (Deathwhisper 0x80080001 and Saurfang 0x80009 carry it,
  U l.11483–11503) — not built: a taunt has no diminishing on them yet.
- **Explosive Trap 49067 and Frost Trap 13809** — built 17 Dec 2026 (Marksmanship Hunter section above). Trap Launcher is not in 3.3.5a.
- **Wyvern Sting, Repentance on the Holy Paladin, Entangling Roots and Hibernate on the feral druids** — not added: Wyvern Sting is a
  Survival talent (not the Marksmanship premade's); the others are not their specs' raid utility in the guides quoted at the kits.
- **Not seen in the browser**: every new bar button, the confused walk of a charmed human player (inputs.ts movedBy "confused"), Sap's
  press; the golden runs and the reference runs were not rerun (the task's limits).

## Left out by the shortcut rule (6 Dec 2026)

Parity from S8 on captures only new mechanics; each entry here names the earlier test that covers the left-out mechanic.

(none yet)

## Demonology Warlock (`warlock:ranged:demonology`, 18 Dec 2026)

Engine kit: full kit (18 Dec 2026) but the items below. Parity: missing. Bot: rotation (18 Dec 2026, server/rotations/demonology-warlock.json,
Wowhead's rotation guide). Human in the HUD: bar (ACTION_BARS) and HUMAN_SPECS.
Built: the premade 9.1 "demo pve", the Felguard (17252) with its sheet, Cleave, Anguish, Demonic Frenzy, Avoidance, Glyph of Felguard;
Demonic Empowerment, Master Demonologist, Demonic Knowledge, Demonic Pact 48090, Fel Synergy, Improved Demonic Tactics; Metamorphosis 47241
with Immolation Aura 50589; Decimation (spell_warl_decimation) with its NO_REAGENT_USE 256 (items.ts canNoReagentCast); Molten Core's 71165;
the Charred Twilight Scale's 75466; Demonic Aegis (its script has nothing to do for a runner). Smoke runs only (the bot on the dummy, 180 s,
at full and at 30 % health; the human's first keys): no dedicated tests beyond tests/engine-demo-felguard and engine-demo-metamorphosis.
Not built or not checked:
- Shadow Cleave 50581 (ON_NEXT_SWING) and Demon Charge 54785 (its arrival starts an auto-attack): the warlock has no white swing. Soul Link
  19028/25228 (SPLIT_DAMAGE_PCT 81) is not built.
- 54817's mechanic durations and 54879's −6 % melee crit taken are read only partly (runner spells; melee.ts, not the boss modules' melee).
- Demonic Empowerment for the other demons (54435, 54443, 54509, 54444) throws "not built".
- The scripted custom-value casts drop AzerothCore's +1 of DieSides 1 (SpellInfo l.412–440) in older scripts (Life Tap's 31818); 48090 and
  54181 add it; Demonic Knowledge gives AzerothCore's 13 %, not the tooltip's 12 %.
- Hit: the sheet's spell hit is 10.98 % (the smoke run's sheet) against 17 % for a level 83 boss; the guide counts Misery or Improved Faerie
  Fire and a Draenei (14 % / 13 %): a shortfall of about 2–3 % with the raid's debuff; the items were kept as the guide lists them.
- The rotation's Metamorphosis is cast on cooldown (the guide saves it for AoE, Bloodlust and the Decimation phase when the fight allows);
  Immolation Aura only in melee range, which the playbook's ranged spots never give.

## Every spec's buttons (19 Dec 2026)

tests/training-every-button-*.test.ts (tests/every-button.ts): each of the 31 playable specs presses every button of its bar, then buttons and
pet buttons at random, through the page's input path, 60 s on the dummy and 20 s in each of the three rooms; longer runs with two random
sequences by hand. The first such run found eighteen "not built" errors, all built since (tests/engine-press-rules.test.ts,
engine-module-hit-roll.test.ts, engine-demo-felguard.test.ts). What it does not check: whether the amounts are right, and the buttons' looks.
- **Auto Shot stopping at a charm** (tests/engine-charm-run.test.ts) — the test is still an empty skipped one from when the hunter was a
  model; the hunter is a runner since 13 Dec 2026, so it can be written now.
- **A pet's combat reach** was the model's (Felhunter 0.75, Felguard 2.3); the server's is 1.5 × the template's scale (Creature.cpp
  l.3602–3605). Corrected in characters.json (the golden runs, which have no such pet, are identical).
- **The refresh of a held MOD_INCREASE_HEALTH aura** (Vampiric Blood 55233, Last Stand 12976) — an error (auras.ts); only reachable with a
  cooldown taken away, since each lasts shorter than it.
- **A charge and a knockback on uneven ground** — simplified [I]: a straight line at its speed that keeps to the floor; the server's path
  generator and the client's flight and collision are not built. A knockback ends where the room's floor does.
- **A player's melee at a player holding Deterrence's 67801** (melee.ts playerTable, meleeSpellHit: a dominated player) reads the facing only.

## Partial resists of the bosses' spells (24 Dec 2026)

taken.ts moduleDamage rolls CalcAbsorbResist's partial resist (U l.2356–2412) for every module spell on a runner, before the absorbs. Measured in the logs of 60 Rising Gods
kills: 24–25.5 % of shadow damage and 15–17.5 % of the other schools is resisted, which is a level 80 caster's constant (400), not a level 83 creature's (506.5).
- **Rising Gods resists spells AzerothCore calls binary** (Frostbolt Volley, 15–23 %) and not Unbound Plague (0 of 619): taken from the logs as they are; the reason is not known.
- **AzerothCore's binary spells**: zero-value effects are counted as effects, which SpellMgr.cpp l.3441–3492 leaves out [I].
- **Divine Sacrifice's share** still ignores the paladin's own resistances. Units without a sheet (models, pets) resist nothing.

## The healers after Rising Gods (24 Dec 2026)

From 60 kills of six bosses: healer paladins judge Light (three times a minute) and cast Holy Light almost without a break on whoever does not bear their beacon (target
"beaconed", healTarget.ts beaconedTarget; the order of choice is ours [I]); restoration shamans heal mostly with Chain Heal (`chain-heal-ahead`: three below 95 %, mana above 30 % [I]).
- server/rotations/resto-druid.json was not touched.
- The fights of the earlier bosses were measured again with it, 8 each in 25H and 10H: all won. The larger series of their own stages are from before it.

## Rotface (24 Dec 2026)

src/engine/bosses/rotface, from boss_rotface.cpp; timers and damage of Rising Gods from 12 kills (tests/fixtures/uwu/rotface).
- **Not all won in heroic mode:** 25H 57 of 60, 10H 56 of 60 (seeds 101–160, before the resists and healers above). The losses were not all traced.
- **Our own figures [I]:** how far everyone keeps from the exploding Big Ooze (13 yd), how long the healers leave Mutated Infection on, the kiter's distances (kite.ts), the places in the room.
- **Not built:** Precious and the trash; Professor Putricide on his balcony is no unit, his lines are left out.
- No AzerothCore reference run.

## Professor Putricide (24 Dec 2026)

src/engine/bosses/putricide, from boss_professor_putricide.cpp; timers and damage of Rising Gods from 12 kills (tests/fixtures/uwu/professor-putricide).
- **25H is seldom won:** 3 of 24 (seeds 6101–6124, 25 Dec 2026; 1 of 24 on seeds 6001–6024 before, so the gain may be chance). 22 of those fights ended after 330 s, six of the lost
  ones at 4–12 % of his health.
  Known causes: an Expunged Gas early in a change of phase, eruptions while the raid is not healed up, phase three begun with oozes alive (the raid then does about 48k a second
  to him instead of 155–190k), and Mutated Plague's 9th or 10th stack on a tank, whose death heals him. Rising Gods' three 25H kills reach their second change at 180–275 s, ours at 275–390 s.
- **Tried on 25H, no better (series of 11 fights, too short for small gains):** the camp 24–32 yd in front of the green ooze between the phases (fewer deaths on seeds 11–21, not on 22–32), the
  ranged who cannot hurt the ooze going after the cloud, Divine Shield and Ice Block as personal defences (their Forbearance and Hypothermia are then missing on whom the ooze holds),
  four or five healers, drawing the oozes off to the side.
- **The playbook's `helpers`** (a share rule: how many come to whom the ooze holds) has no field in the tactics editor and is not checked when a playbook is loaded.
- **Our own choices for 25 [I]:** the camp behind him in phase two, 9 helpers, from how far healers go on healing (20 yd), the health at which each defence is used, Divine Hymn and Divine
  Sacrifice kept for 8 stacks of the plague in phase three.
- **A human as the abomination** (27 Dec 2026: `use` and `drive` in script.ts, the bar in Hud.ts `#vehicle`): he drinks at the table, turns, moves it and has its three spells. Missing or ours: no
  right click to attack (Mutated Slash starts the attack); the armour Mutated Slash takes is not counted; a human off tank is the one the plan sends and nobody goes in his place [I]; one cannot leave it
  by oneself, as in the client (seat 6966 has no "can leave" flag); for a bot, where he stands at the table, its reach (1.5), one action a second, how it chooses
  puddles, and its armour without the raid's debuffs are ours [I].
- **Choking Gas's −75 % chance to hit** (71278, 71279, aura 54) is not applied; the damage is.
- **Our own distances [I]:** sharing the eruption, running from the cloud, handing on the plague (oozes.ts); working places between puddles (withinRange.ts); how far places lie apart (apart.ts).
- No AzerothCore reference run.

## The Blood Prince Council (24 Dec 2026)

src/engine/bosses/council, from boss_blood_prince_council.cpp; timers and damage of Rising Gods from 12 kills (tests/fixtures/uwu/blood-prince-council).
- **Two death lines are missing:** Valanar's and Taldaram's last texts have no BroadcastTextId and so no German text in AzerothCore's database; they are left out in both languages.
- **Our own figures [I]:** from where the tank on Keleseth draws the Dark Nuclei and when he stands still under Shadow Prison (collect.ts); how a player leads the Ball of Inferno
  Flame past the raid (lure.ts); when and by how many the Kinetic Bombs are hit; that the sparks' path may be crossed as the raid spreads for the Empowered Shock Vortex; that the ball's
  prey is healed first.
- **The tanks changed places** in this playbook: the paladin holds Valanar and Taldaram, the death knight Keleseth, as in five of the six heroic kills.
- **Rules of ours in the playbook [I]:** the tanks take Taldaram and Valanar back with Hand of Reckoning and Dark Command when one runs loose (`loose-…`), and the death knight keeps
  Death and Decay to himself where it would pull a prince off the other tank.
- **Not built:** the intro with Blood-Queen Lana'thel, and the trash before them.
- A chaser that stopped a rounding error short of its target went on "moving" for good (movement.ts, 24 Dec 2026). It is corrected for every boss; twelve of the 36 Marrowgar reference
  runs changed by it, each first in his stop 50 ms earlier.
- No AzerothCore reference run.

## Blood-Queen Lana'thel (24 Dec 2026)

src/engine/bosses/lanathel, from boss_blood_queen_lana_thel.cpp; timers and damage of Rising Gods from 12 kills (tests/fixtures/uwu/blood-queen-lanathel).
- **Our own figures [I]:** whom the bots bite and how long they look for him, the way round the burning shadows to him, where the Pact's bearers meet, how the shadows are led along the
  wall (blood.ts). A vampire's damage to whom he bites counts as the queen's.
- **Tremor Totem (8143)** is new for every shaman: its pulse as it is placed and every 3 s (8145, 8146), the fear of his own party within 30 yd. In the playbook the shamans place it as
  she is about to take off. AzerothCore's data and code only, no reference run. A shaman who is feared himself cannot place it, and two of the five groups have no shaman.
- **The priests against the fear** (the owner, 24 Dec 2026): each wards himself with Fear Ward as she is about to take off, and then dispels one feared player after the other
  (playbook rules `fear-ward`, `dispel-fear`). A player's immunity to a mechanic (Fear Ward, Berserker Rage) now holds against the hostile spells that ask for it (spells/immunity.ts
  mechanicWard); her fear uses the ward up. Seen in one fight per size, not measured. Mass Dispel 32375 is not built, and Berserker Rage is not used against the fear.
- **Not tested when committed:** the whole test suite stopped after a third of its files (210 passed, none failed); the Council and the older bosses were not measured again after the
  last shared changes (a rule's cast on oneself during another cast; a ward against a mechanic).
- A playbook rule "cast on yourself" is now asked for while another cast runs: a caster without a pause never got to it (ownRules.ts). It holds for every boss.
- **Not built:** Minchar's quest (Blood Quickening, Blood Infusion).
- No AzerothCore reference run.

## The engine's speed (24 Dec 2026)

- Within a step the spell runner looks at every aura once, then only at units with one due or touched (src/engine/spells/auraDue.ts). A place that brings an aura's end or tick forward must call `touchAuras`, or it runs one step late. All places found by a search of the source do; no test guards a new one.
- The event streams of nine fights (one per boss, 200 s) are the same as before; one fight each took 7–32 % less time. Lady Deathwhisper 25H runs at about 12 times real time on this computer when alone.
- The full test suite was not run after it.

## Valithria Dreamwalker (24 Dec 2026)

Built: the healed boss (Unit.raidUnit: no target, heal pool "boss", `over` when she is whole), phases (phase.ts), the dream and its flight (dream.ts, the
human too: Space up, X down, F or the button for a portal), her seven waves, the portals and clouds, the rule "portal", bots' interrupts on adds.
One fight per mode so far (the owner, 24 Dec 2026: implement first, test later): 10N and 25N won (10N 2 of 2, 25N 1 of 2), 10H 0 of 3, 25H 0 of 2.

- **Heroic is lost**: she reaches 55–75 %. The tanks fall to Gut Spray and two Abominations at once from about 130 s, after them the raid.
- The adds' damage modifiers on Rising Gods are estimated [I] from the class medians of the tanks' damage taken (script.ts ADDS.risingGods).
- Bots take 9–10 clouds a trip, Rising Gods' healers 6–8 (stacks after the first trip in 11 kills).
- Percent heals on her (HEAL_PCT, OBS_MOD_HEALTH, 56131) are not cut to nothing.
- Under Heroism she keeps her size (scale.ts, raidUnit).
- Not verified: no AzerothCore reference run; the flight, the portal button and her HUD bar not looked at in the browser; golden and the suite not run
  since the shared changes (friendly.ts, combat.ts, healTarget.ts, view.ts, world.ts, bots.ts, director.ts); the boss lists of the tests lack her.
- Not reliable in 25N: 7 of 10 won, 7 of 12 in the last commit (26 Dec 2026).

## Sindragosa (25 Dec 2026)

Built: src/engine/bosses/sindragosa from boss_sindragosa.cpp, Rising Gods' timers and damage from 11 kills; the ice as cover (shelter.ts: whoever stands
behind a tomb is out of sight, for bombs, for Mystic Buffet and for every cast), the rules "stand" and "shelter", rest rules that stop everything (`all`).
A few fights per mode so far: 10N won 3 of 4, 25N 2 of 4 (seed 3, the code changing in between), **10H and 25H lost each time** (she keeps 25–65 %).

- **Heroic is lost**: tanks in the second ground phase, Backlash beside the raid, bombs on whoever has just been freed; not tuned yet (the owner, 24 Dec 2026: implement first).
- **Our own figures [I]:** a tomb's cover of 3 yd, the places of the marked and of Unchained Magic's bearers, which tombs the raid keeps for the bombs (the place of the last one
  frozen) and for how long in the last phase, the raid's places at her flank.
- Tail Smash strikes the raid 7 to 16 times a fight in 10N, on Rising Gods 1 to 3: in the last phase whoever runs from Blistering Cold runs behind her.
- **Not built:** Frost Breath's −50 % attack speed on the tank (only its slow), Rimefang, Spinestalker and her flight in.
- The tombs have no threat list, so the bots do not count them as enemies for their area spells.
- Not verified: the test suite and golden not run since; the boss lists of the tests lack her; not looked at in the browser; no AzerothCore reference run.

## The Lich King (25 Dec 2026)

Built: src/engine/bosses/lichking from boss_the_lich_king.cpp, all three phases, both transitions, the falling outer ring, the Val'kyrs' grip, Necrotic Plague's jumps, Defile, Frostmourne's
room in normal (Terenas and the Spirit Warden) and heroic (bombs and spirits). He is won at 10 %: his outro is not played. Rising Gods' 13 kills (10H, 10N, 25N; their last three minutes)
gave one override, the Raging Spirits' 18 s in the second transition.

- **Normal is won mostly, not reliably; heroic not yet.** Seeds 101 to 140: 25N 27 of 40, 10N 25 of 40. Heroic was not tuned.
- What decides the lost fights in normal: Vile Spirits that burst among the players (70503), the tanks in phase three (his melee and Soul Reaper), whoever dies in Frostmourne, the Raging Spirits of both winters, a Shambling Horror whose tank dies in the first winter.
- Fights in normal scatter: variants of one playbook won between 12 and 17 of 24, so a change of two or three fights says nothing.
- **Tried and taken back (25 Dec 2026; seeds 101–140 in both sizes, 25N / 10N):** the state before won 30 / 27 of 40, the bug fixes alone (what is in the code now) 27 / 25; none of these differences is more than chance. Gathering behind him before each Val'kyr wave, the dealers shared out on the Val'kyrs by need, healers who follow whom Infest eats, and rules for mana, for Frostmourne and for the tank with the Shambling Horrors: 29 / 26. The same with the tanks taking him away from the Vile Spirits (25 players) and the melee fleeing from them: 25 / 24. With these rules fewer died in the first winter of 25N (0.8 against 1.6 a fight), more in phase three.
- [I] The bots' way in his winter: round the ring 53 to 65 yd from the middle, the raid's place away from the gap in the west, the main tank behind the raid. [I] Which team takes which Vile Spirit (the first three within 31 yd each in turn).
- **Phase 3 and Frostmourne ran only in a forced test:** the players' health held or multiplied by ten, his health set to each threshold. All four modes then ran to the win without an error.
- **Our own figures [I]:** one aura id for the plague and its jumps, 1.5 s from the edge to the death, where Harvest Soul sets the players down again, the Val'kyr's way straight outward to 66 yd,
  Terenas' share of the warden's hate, 0.25 s before an Ice Sphere moves, whom a horror attacks first (the nearest), the gap in the ring's west counted as floor, every place in the playbook.
- **Not built:** Fury of Frostmourne and the outro, his intro, the immunity of Terenas' and the warden's blows to dodge and parry, the raid's debuffs in the plague's damage on his own adds.
- [I] Which mana spells the bots keep for him and when: Innervate on the healer lowest on mana (below 50 %), Thunderstorm below 65 %, the Mana Sapphire below 65 %, Dispersion below 15 %. The balance druid still runs dry in phase three.
- Mind Sear hit round the caster instead of the target in every fight before 25 Dec 2026, so earlier results of raids with shadow priests were measured with too little area damage.
- The deDE rows lack Terenas Menethil's name; it is the same in both languages (tools/boss-texts.ts --same).
- Not verified: his tests (tests/engine-lichking.test.ts) cover the ways round the Defiles and out of the winter, not the turns on the Vile Spirits, Frostmourne or Chains of Ice; the whole suite not run; seen in the browser only up to the first winter; no AzerothCore reference run.

## Halion (25 Dec 2026)

Built from AzerothCore's boss_halion.cpp, with Rising Gods' timers where its logs differ (Soul Consumption every 25 s, AzerothCore 20 s). Three phases, both realms, the shared health and Corporeality.

- **Not won in heroic yet.** 10H 0 of 6 (seeds 1–6, two of them lost below 6 % of his health), 25H never past phase 1 when last run: the Living Infernos and Embers overrun the raid.
- Not reliable in 25N: 14 of 24 won (26 Dec 2026); in 10N 21 of 24.
- What decides the lost fights: his Twilight Cutter hits those inside who are slowed or late (74769); one tank a realm dies to a breath and two hits at once; when the inside is dead he heals until the berserk.
- [I] The orbs turn evenly round the ring; AzerothCore moves them along a waypoint path.
- [I] A realm without players does not reset the fight. AzerothCore evades.
- Simplified: the fire ring's damage, Soul Consumption's pull and slow, Tail Lash's stun, Cleave's exact arc. The Combustion's throw ends at the ring.
- [I] Twilight Mending heals 2 % a tick. 
- [I] The raid's places, the walk with the orbs (rule "wheel"), the carrying of the marks to the edge (rule "outward") and the time the dispels wait (8 s at most).
- The dispels are playbook rules for every class that has one; the druid's stays off in his rotation, as the owner set it.
- No AzerothCore reference run, no test of its own, no look in the browser.
- The Ruby Sanctum's three mini bosses are not built.

## Icecrown Gunship Battle (25 Dec 2026)

Built from AzerothCore's boss_icecrown_gunship_battle.cpp, the Alliance's side only. Open:
- **Not checked:** no AzerothCore reference run, no comparison with the Rising Gods kills (tests/fixtures/uwu/gunship; the 10-player logs hold a Horde raid and time before the fight), no look at a fight in the browser. No tests of its own, and the boss is not yet in the boss lists of the tests and of tools/uwu-*.ts. Golden and the suite were not run after the shared changes (bots.ts, director.ts, movement.ts, portals.ts).
- **Player:** a cannon the human sits in fires by itself; there is no vehicle bar. The human's rocket pack works at the pads only and puts him over at once, without a flight.
- **Not built:** the Horde's side, the rocket pack's landing damage and Rocket Burst, the fall between the ships.
- **[I] values:** the pads' places, the lower arc of a cannon shot (90 yd/s, 30 yd/s² from SpellMissile.dbc), one shot a second, Bladestorm's 8 yd, the bots' places on both decks, the rocketeers' first shot on arrival, Muradin drawing no boarder.

## What the views show (26 Dec 2026)

Built: ground effects by the helper creatures that carry them, the rooms' objects by their state (ice, doors, the Lich King's platform, Tirion in the ice), the places of a fight (realms, the dream, Frostmourne), the ways in of the
Lich King and Sindragosa, missiles by their motion scripts. src/training/props.ts, src/engine/roomObjects.ts, src/data/MissileMotion.ts.

- Passengers hang on their seats (src/training/seats.ts): a Val'kyr's (Vehicle.dbc 532), whom a Bone Spike impales (533); the gunship's gunners (554) and the abomination's driver (591) are hidden by theirs. Let go by a Val'kyr
  over the platform he stands on it at once: the 4 to 5 yd down are not timed [I].
- After a jump on the timeline a missile in flight starts at its caster's place of that moment, not of its throw. Some lightning and lava missiles wait a while for their target's place (cause not looked for).
- The client files answered 404 are the clothes' texture variants (`_U` before `_M`/`_F`) that the client tries in turn too.
- [I] The height from which a unit counts as in the air (2 yd), the cut of the top view over the gunships (18 yd), the waits before a failed file is asked for again (0.3, 1 and 3 s).
- Room objects make no sound of their own (GameObjectDisplayInfo.dbc columns 2 to 11): the Lich King's ice shards break without theirs (Open, 17179). Doors were not looked at.
- The Lich King's platform the owner saw missing: most probably a file whose request failed once and was never asked for again. It is asked for again now; the cause is not proven.
- The editor once stayed without a fight after a change of boss, while source files were being changed; 18 changes in a row afterwards worked.
- Marrowgar starts 9.4 yd from the playbook's middle and stops where the tank comes into his reach, 4 to 6.5 yd off it. The playbook allows it ("near his spot"); a placement's "Brings the boss back to the spot" would bring him onto it.

Checked against the client's tables, Wow.exe, AzerothCore's creature tables and pictures from the web (26 Dec 2026). Built from it: the beams of spells (SpellChainEffects.dbc: src/data/ChainEffects.ts, src/world3d/Beam.ts, src/engine/links.ts),
body colours, flashes and stopped bodies (CharProc 1, 11, 13, 14), the material switches of M2 batches (src/world3d/M2Material.ts), bones that face the camera, creatures' weapons, the look of three spells by the mode, players' looks on the
Lich King's Raging Spirits, and about twenty spells the scripts cast only for show. Still open:

- Players' pets, guardians and totems are drawn since the evening of 26 Dec 2026 (src/engine/companions.ts, src/training/companions.ts). Still open of them:
  - [I] The hunters' wolf is a Sinewy Wolf 31233 (mod-playerbots draws any tameable wolf). Of the four Risen Ghoul and three Ebon Gargoyle models the unit's number picks one, where the server draws at random.
  - Totems and pets rise or fade in and fade out (27 Dec 2026, "Coming and going"). A totem has no death: Totem::UnSummon (Totem.cpp l.130-172) only takes it away.
- White swings (src/world3d/MeleeAnimation.ts, src/training/swings.ts):
  - A swing, parry, dodge, block or flinch during a spell's animation is left out; the client lays some of them on the upper body.
  - A unit's flinch is that of a fight (9) if it swung in the last 5 s, else the standing one (8) [I]; the client asks for its attack target.
  - The editor's swings run on wall time and only while it plays: a jump on the timeline shows none.
  - The model bots' damage each second carries spell 0 as a creature's swing at a creature does, and would show as a swing; no raid of ours has a model bot.
  - Not built: the victim's kit flags that hold back a parry (0x71f560, 0x722180), feigned death at a dodge.
  - Not seen in the browser: the Imp, the Water Elemental, the Spirit Wolves.
- Of the indoor light not built: the wall batches between inside and outside, the wall materials' flags 0x1, 0x10 and 0x20, the shining and metal wall shaders, a figure's light fading as it walks, half the sun in the terrain's shadow.
- [I] The direction of the light on furniture is the figures' (0xaeedf0). Furniture is not solid: the camera and bodies pass through it.
- Skies: how several are blended and their flags (Wow.exe 0x7f3230, 0x7f30c0) are not followed, and the client shows the sky and other rooms' furniture only through doorways (portals), ours without that test.
- Models with two textures take the first texture's opacity track alone, as read in our parser; whether the client uses the second's was not read in Wow.exe [I]. A single texture on the second coordinates takes its own transform [I].
- A frame of the 3D view in 25-player fights takes 11 to 19 ms on the owner's computer (measured back to back at 424 x 612 and 640 x 480, the pane hidden; not watched playing at full size).
- With edge smoothing a few hundred of 307 200 pixels vary between two drawings of the same moment, most by 1 to 4 of 255 and at most by 29 (NVIDIA, Direct3D 11). They began to with the bone texture that
  holds every pose at once; without edge smoothing the picture is the same as before. Why the smoothing varies was not found.
- Buildings (WMO) are drawn from both sides; whether the client leaves out their back faces by the material was not read in Wow.exe.
- Spells cast only for show: see "Sounds, scenes and show spells" at the end.
- [I] A creature with several displays takes one by its unit number (UnitDef.looks), where the server draws at random (ObjectMgr.cpp l.1644-1657).
- The Lich King's Life Siphon (73489, heroic) was not seen in a run.
- The colour fog fades to on modulating batches (white, grey) is the neutral one, not read in Wow.exe [I].

## The second audit against the game (26 Dec 2026)

Every boss's creatures, spells, damage and timers once more against AzerothCore, the client's tables, Wow.exe and the Rising Gods logs. What was wrong is corrected (docs/NIGHT-REPORT.md, "Everything checked once more"). Still open:

- **The strength of the bosses' swings on Rising Gods** (src/engine/bosses/risingGodsMelee.ts):
  - The Lich King's comes from Soul Reaper, half a swing no armour lessens: 10N 3 hits of one kill, 25N 13 of four, 10H 27 of eight. His plain swings agree: medians 17 200 to 18 200 there and 17 300 here in 10N, 33 600 and 32 200 in 25N,
    28 800 and 27 400 in 10H. No 25H log: AzerothCore's value stays.
  - Halion 10N keeps AzerothCore's: 11 swings at one tank are no evidence, and older logs are gone (404).
- The gunship's captain swings at about 7000 at one tank in 10N; the one 10N log has 17 234. Not adopted: one tank, his armour unknown.
- [I] The strength of the gunship's crew on Rising Gods (CREW_RISING_GODS 45).
- **The bots win less with the true numbers:** on seeds 1 to 10 the Lich King 10N 4 (before 9), 25N 4 (5; one fight ran into the measuring limit and counts as lost), Halion 25N 3 (5). The Lich King's lost fights end in his last phase at 10 to 20 %: a tank falls to his swings, or the raid to the Vile Spirits' bursts.
- Putricide: the first abomination after the pull sprays 12 to 18 players with Gut Spray, on Rising Gods 1 to 4: he stands in the crowd, partly because the Army of the Dead taunts him.
- The size of the gunship captain's Cleave was not compared.
- Valithria's adds live longer than on Rising Gods. Rotface's Radiating Ooze comes at another rate. Halion's fights in the Twilight Realm last longer.
- **The Twilight Realm's screen effect** (src/world3d/ScreenFog.ts): the client steps its fog once a frame, ours 60 times a second; [I] the noise's gradients are not the client's, its picture is drawn unblended and smoothed. Its ambience (505, ScreenEffect.dbc field 8) is played since 27 Dec 2026.
- Spells cast only for show: see "Sounds, scenes and show spells" at the end.
- Developing: vite.config.ts imports the engine's playbook code, so each edit of a boss script restarts the page server; many at once left it hanging once.

## Sounds, scenes and show spells (27 Dec 2026)

Sounds (src/world/Sounds.ts, src/training/soundscape.ts), the talks before the fights and the Lich King's ending (src/engine/scene.ts and each boss's scene.ts), and the spells cast only for show are built. Still open:

- **Sounds not built:** fidgets, EAX, steps in water. Steps, falling bodies, the models' own events, missiles and the aggro cry are ("Trails, steps and endings").
- [I] In the editor the point looked at listens. [I] A room whose building group has no ambience takes the building's (group -1).
- Nobody listened to the pages: which entries start, and when, was read from the page (Sounds.played); how loud they are beside each other was not judged by ear.
- **The mixer** (src/training/Mixer.ts, src/world/Volumes.ts): the levels are our own, 100 % is the client's loudness. A single sound is set by its SoundEntries id, so spells that share one share its level. A spell whose
  caster is not known (an aura, a patch on the ground) counts as the enemy's if it is one of the boss module's spells, else as the raid's [I]. In the editor a friendly creature (Valithria, the gunship's crew) counts as the enemy's side.
- **The talks:** Festergut, Rotface, Putricide, Lana'thel, Valithria and Sindragosa have no talk before the pull here. The Horde's versions and Orgrim's Hammer flying in are not built.
- **The Lich King's ending:** the falling snow of the snowstorm and the soulstorm's black snow (SetZoneWeather), the knock 72405 gives the dead, and the closing film are not built; Tirion's blows are his emote 38 every 2 s, not real swings. While a human plays, the ending can be skipped.
- The batch simulator, the measurements and the reference runs play no scenes: the fight alone.
- **Show spells that stay out.** Nothing to see in the client's tables (no visual): 71952, 70994, 71445, 71039, 70122, 70913 to 70915, 70936, 70397, 70403, 71201, 74809, 74800, 72178, 70753, 78861, 74758, 40031, 71596, 55891, 69125. Not in our fights: 72132, 72154 (a quest),
  71322 (an evade). 72259 looks as 68981, which is shown. The gunship's Burning Pitch 69660 is thrown only while no player can be struck on the ship, which our fights never have.
- **The gunship:** the ranged at the rail shoot the Axethrowers, not the Rocketeers beyond; the place at the rail and who shoots whom are the playbook's (server/playbooks/gunship.json).
- The scene creatures (Muradin 37200, a marine 37830, Lana'thel 38004, the blood orb 30298, Tirion 38995, Frostmourne's trigger 38584, Terenas 38579, Halion's controller 40146) are not in the export of immunities and combat data: nobody can strike them.

## Sizes, heights and the start after the talk (27 Dec 2026)

- **Sizes** (src/engine/size.ts): the auras with MOD_SCALE of the bosses' fights are drawn with the client's two seconds of growing or shrinking (Wow.exe 0x7441d0, 0x743ec0). A boss's own reach and hitbox do not grow with
  him, as Creature::SetObjectScale (Creature.cpp l.3591-3608) has it: only Lady Deathwhisper's does.
- **The Council's bombs and balls:** the bomb's height is the script's, not a physical flight. Raids on Rising Gods keep them up by hitting them, the bots do so too; nobody compared the speed of rise and fall with a recording.
- **The aggro range before the pull** (src/tactics/aggro.ts, scenario.ts pulledEarly): 23 yd for every boss (level 83 against 80). Bots never pull early. [I] Whoever stands where the playbook has him wait does not pull, although Lord
  Marrowgar's tanks wait 14 yd from him.
- After their talk the Council, Halion, Marrowgar and Lady Deathwhisper stand and wait for the pull; the Lich King and Saurfang attack of themselves (boss_the_lich_king.cpp l.1466, boss_deathbringer_saurfang.cpp l.1156).
- Still silent in the stream: 70751 at Valithria was not checked.

## Bursts, ground effects and shapes (27 Dec 2026)

Every spell the thirteen fights cast was compared with the client's visual tables, and every boss looked at in the editor. Built: particles that are models of their own, the shards about ground effects, players' own ground effects,
shapes (forms, sheep, the mutated professor), effects at the size the client gives them, bursts cast by a helper creature at its place, seats, and the loading of a fight's effects before they are due. Still open:

- **Particles that emit particles** (M2 emitter +0x20, Wow.exe 0x97aeb0): 19 emitters of the client's effects, not built.
- Glows and smoke are cut off hard where they meet the floor. The client draws particles with the same depth test (0x821040, 0x81fe90), so it is left as it is.
- **Cast but not seen in the runs looked at:** Dark Transformation and Dark Martyrdom's ranks at Lady Deathwhisper (71193, 71195, 72525), the Lich King's Life Siphon (73488, 73489), Festergut's Gastric Explosion, the bombs in Frostmourne in heroic mode.
- **Not shown:** the drawing-in of Healing Touch and Flash Heal cast before the pull.
- Festergut's room gas (69126, 69152, 69154) is not drawn thicker or thinner as he breathes.
- Adds and the Bone Spike rise or fade in and fade out (27 Dec 2026, "Coming and going").
- The training page was looked at with Marrowgar (a mage, up to the Coldflame) and Sindragosa (up to the pull), not with the other bosses. [I] In a narrow window fewer buffs stand in a row, so that they end before the target's frame.

## Coming and going (27 Dec 2026)

Built (src/world3d/appearing.ts, with the addresses in Wow.exe; src/tactics/comings.ts; src/training/Adapter.ts): a creature made in the fight
plays its model's Birth, or fades in over 1 s when it has none; one that leaves fades out over 2 s. In the editor the dead lie as long as in
AzerothCore (UnitDef.corpse), where they vanished at once before.

- **Which creatures come as made anew** is the server's word (UPDATETYPE_CREATE_OBJECT2). TrinityCore gives it to every creature added in sight,
  AzerothCore (Object.cpp l.192-232) only to a player's own pet and some objects. We follow TrinityCore; Rising Gods was not checked. For the Lich King's
  ghouls and horrors AzerothCore plays the same rise as an emote (boss_the_lich_king.cpp l.861).
- **Corpses** without a time of their own in the script lie until the engine removes them. The blood beasts' 10 s are ours [I].
- A creature that comes into sight without being new (a scene's actors at its start) is there at once; the client fades it in as well.

## Trails, steps and endings (27 Dec 2026)

Built: ribbons and weapon trails (src/world3d/Ribbon.ts, WeaponTrail.ts), the weapons a unit has drawn (src/training/weaponsDrawn.ts), the models' own
events with steps, thuds and missile sounds (src/world3d/ModelEvents.ts), a view clear of trees (src/world3d/ClearView.ts), Saurfang's ending, the Lich King's
skies, cannon shots in an arc, creatures with several looks. The addresses stand in the files.

- **Found to be no gap:** the presences 48266, 48263, 48265 and Fel Armor 47893 have only impact kits; the totems' 39609 and 52042 are no auras; Summon
  Gargoyle 49206 and Desolation 66803 have no ground kit; Festergut's gas 69126, 69152, 69154 and 72405 have empty kits (72405 a sound); no spell of our fights uses CharProc 3, 5, 6,
  10, 15 or 16; 38308 and 38309 at Putricide are invisible triggers; the rooms of our fights name no intro music (WMOAreaTable.dbc field 8). A swing or a shot
  draws a weapon at once and without a sound (Wow.exe 0x736d30's second argument): the sheathing sound is for the server's sheath state and the player's key.
- **Saurfang's ending:** Orgrim's Hammer (the airship 201834, about 50 s of flight) is not shown, and the one line in Orcish has its voice but no words.
- **Not built:** the kits that stow a weapon (0x73a6c0) and the precast missile's model on it; particles that emit particles (19 emitters); a swing on the upper body
  during a spell's animation; the falling snow at the Lich King; his closing film.
- **Not seen in the browser:** the gargoyle flying off, Feign Death, the ice tomb, pets fading in. Steps, thuds, missile sounds and the Twilight Realm's ambience were
  followed in the data only: nobody listened to them.
- [I] Which of its looks a creature has goes by its unit number.
- No AzerothCore reference run.

## The list by phases, own groups and an order's ways (27 Dec 2026, src/tactics/chapters.ts, effects.ts, orderMarks.ts)

- **Which signs belong to a chapter** was read from a few runs of each boss and written by hand [I]; the tests check that the names exist, not that a spell is never seen in another chapter.
- **What an order did** is matched to the recording: a ready-made rule by its name at a unit's order; an own move by its place; a cast by who cast what at which kind of target. A cast the rotation made by itself at the same
  target in the same moment counts as the order's.
- Orders that forbid or only hold something ("do not cast", habits) show when they hold or nothing, no places.
- The habits (leaving burning ground, stepping behind the target) show no ways on the map.
- An own order's place is still one ring for the group; places as numbered rings exist for the ready-made gather and stand rules only.
- Saving a playbook with own groups through the page was not tried; the save route keeps every field of the file (vite.config.ts).
- The places' coordinates in the panel are the game's own; they are meant to be dragged, not typed.

## The player's own controls and WeakAuras (28 Dec 2026, src/training/pointer.ts, keys.ts, macros.ts, auras/)

- **Camera:** its pitch does not come back by itself; the model under the mouse is not brightened. The mouse's way is taken in pixels, the wheel turned the other way starts its glide anew [I].
- **Macros:** [@cursor], /use with an equipment slot (13, 14), chat, emotes and /script do nothing; the macro's window says so. /castrandom picks by the clock, so that a macro does not change what the seed gives the fight [I].
  Alt on a key without a binding of its own casts at oneself [I].
- **WeakAuras that cannot show:** those with a trigger, an untrigger or a region made by Lua; models and stop motion; load conditions for an encounter, a zone, a name or worn items; triggers besides those in auras/model.ts
  (`EVENTS`). They are listed with the reason.
- **WeakAuras that show with less:** the addon's own pictures are the spell's icon or a glow; its fonts are the page's; no animations, sounds, chat messages or group borders; GRID and some text formats are simplified; an icon number
  the 3.3.5a client does not know is the spell's icon.
- **WeakAuras' rules** were read from the addon's source (5.20.2); none of its code was taken.
- **Not tried:** the bite's button with the new bars, full screen, an export string from the addon itself (a string written by the test after the addon's own format is read).
- Everything lies in the browser's own storage: another browser or computer starts without it.

## Boss timers and the threat meter (28 Dec 2026, src/engine/alerts.ts, bosses/*/alerts.ts, src/training/bossmod/)

- **Not the addons:** no Lua runs here (AGENTS.md), so DBM and Omen themselves are not loaded. Their rules and times were read from the files of DBM (DBM-Icecrown, DBM-ChamberOfAspects) and Omen 3.0.9; no code, picture or sound
  of theirs was taken (DBM's licence is non-commercial and share-alike). The sounds are the client's own.
- **Times:** DBM's where they fit our fight, else the fight's own (Rising Gods' logs, AzerothCore); each boss's file says so. A bar whose spell comes at a random time shows the earliest: the spell may come up to some seconds later
  (the Meteor's landing, Rotface's gas and the first pact at Lana'thel by the most).
- **Not built of DBM:** the arrow, raid icons, the boss health frame, the chat's lines and whispers, the special warning's flash of the screen, the pull and break timers sent by a player, statistics.
- **Not built of Omen:** its skins, columns, the title's menu, the test mode; a target's threat is listed for players and their pets that are on it.
- The bars count the fight as it happens: they show on the training page only, not in the tactics editor.
- With the timers on, the page's own warnings of a boss's cast are off, so that nothing is said twice.
- **Not heard:** the four alarms were checked by their sound entries' names alone. **Not seen:** the alarms that no run looked at brought up (each boss's keys were run through for their words; which came is printed by a run).
- A companion's name: the Treant 1964 has no German row in AzerothCore's world database, its English name stands [I].
- **Found, not part of this:** a fight that runs on for about an hour after the raid is dead ends in an error (Halion 25N seed 3, Sindragosa 25H): src/engine/combat.ts cleanupTriggered, aura 53758 triggers 53902, which the
  export of the characters' spells does not hold.

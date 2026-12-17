# Balance Druid parity (Yegos against the AzerothCore reference server) Implementation Plan

**Goal:** The Balance Druid of `druid:ranged` (specs.ts SPECS: premade 0, Moonkin Form 24858; Yegos in the default raid) checked against
the AzerothCore reference server: the sheet of the reference character with the premade's talents, glyphs and gear, and each kit
spell's outcomes at a Heroic Training Dummy, as S1b2 (the Fire Mage) and S3b (the Resto Druid) did.

**Models:** S1b2 (tools/parity-spells.ts, tests/parity-view.ts, tests/engine-spell-parity*.test.ts) for a caster at a dummy through the
combat log; S12b and S7b (tools/parity-frostdk.ts, tools/parity-priest.ts) for the lock, the snapshot and the restore.

## The character

- **Paritybal**, a new Night Elf (race 4) male druid on the test account, like Yegos (training/Looks.ts). Made with
  `bash tools/parity-create.sh Paritybal 4 <druid button> male`, then `tools/parity-character.ts setup druid:ranged` (level 80, the
  premade's 27 talents and 6 glyphs as spells, the gear of Gear.ts GEAR and JEWELRY: Lasherweave Regalia T10 5 pieces, Abracadaver,
  the caster cloak, the Idol of the Lunar Eclipse; the buffs). Gems and enchants cannot be put on by command: both sides go without.
- Moonkin Form is cast through the client (CastSpellByID 24858), not put on with `.aura`, so its passives come as the server gives them.
- `parity-character.ts read druid:ranged` → `tests/fixtures/sheets/druid-ranged.json`; tests/engine-sheet-parity.test.ts REFERENCE gains
  `{ key: "druid:ranged", race: 4 }`.

## The capture (tools/parity-balance.ts → tests/fixtures/spells/paritybal-*.json)

The lock (tools/parity-lock.ts) in `setup`, released by `restore`. The snapshot on disk before the first change (parity-priest.ts
newSnapshot/recordChange/undoList: learned kit spells, the dummy, `.cheat power`).

- `setup`: the lock, the snapshot, `.gm off`, `.cheat god off`, the kit's level-80 ranks `.learn`ed (recorded), the buffs (`.aura` of
  RAID_BUFFS), Moonkin Form cast, a Heroic Training Dummy 31146 (level 83) 20 yd ahead (parity-drive.ts placeDummy), recorded.
- `exact`: at full mana, without `.cheat power`: one cast of each kit spell (Wrath 48461, Starfire 48465, Moonfire 48463, Insect Swarm
  48468, Faerie Fire 770, Starfall 53201), the cost from SMSG_SPELL_START / _GO's power (S1b2's), cast times from SMSG_SPELL_START,
  Clearcasting noted (a sample with it is taken again). Starfall's cooldown as the client shows it (GetSpellCooldown, from the server's
  SMSG_SPELL_COOLDOWN).
- `stats [--casts n]`: `.cheat power on` (recorded), a fixed program for n casts (default 1,000): Faerie Fire when the dummy lacks the
  player's; Insect Swarm, Moonfire when missing; Starfall when ready; Starfire while Lunar Eclipse is up, Wrath while Solar is; without
  an Eclipse the spell of the last Eclipse seen (Wrath before the first), as the guide's rotation (server/rotations/balance-druid.json).
  Resumable, written every 50 casts.
- `restore`: the dummy deleted, `.cheat power off`, the auras the snapshot did not hold removed, the learned kit spells unlearned, the
  spot; the lock released.

What the combat log carries (S1b2's collector, tools/parity-spells.ts collectorFor): every hit, miss, tick, aura apply and removal,
energize and cast success with the server's clock; the cast bars (C rows) and UI errors.

## The comparisons

Exact (tests/engine-bal-parity.test.ts):
- every Wrath, Starfire, Moonfire (direct), Starfall star 53195 and splash 53190 hit is a roll of the engine's range at its launch
  (effectValue, damageDone, damageTaken with the player's and the dummy's auras then: Eclipse, Earth and Moon 60433, Faerie Fire,
  Omen of Doom 70721), a crit the engine's crit bonus (Vengeance's); the resist a step;
- every Moonfire and Insect Swarm tick at its apply (Glyph of Insect Swarm), Languish 71023 ticks from their crit;
- cast times of Wrath and Starfire per cast bar, with Nature's Grace 16886 when it was up;
- costs per spell (Moonglow, Clearcasting);
- Moonkin Form's mana return (24905's energize) amounts; the Eclipse rules: each proc after a crit of the right spell, never inside its
  side's 30 s, never while one is up (spell_dru_eclipse DRU l.1490–1560); Nature's Grace after each crit (a refresh logged as a cast);
- Starfall: its stars per cast, its cooldown (Glyph of Starfall).

Rates (tests/engine-bal-parity-stats.test.ts, z < 3.29 as S1b2): misses (Balance of Power, Improved Faerie Fire), crits per spell
(Lunar Eclipse's Starfire crit), Eclipse procs, Clearcasting and Omen of Doom procs, partial resists.

## Left out (shortcut rule and kit)

- Typhoon and Owlkin Frenzy: not in the premade (no Typhoon 50516, no Owlkin Frenzy 48389 among its talents); Hurricane and Typhoon are
  not in the kit (docs/GAPS.md).
- Force of Nature: ground-targeted; captured only if the reference client's click at the dummy places it (else a gap).
- Innervate, Barkskin, Cyclone, Hibernate, the heals, Abolish Poison, Remove Curse, Dire Bear Form: no Balance mechanic; the shared
  rules are S3b's (Innervate, Barkskin, Rejuvenation, Regrowth, Tranquility).
- The general rules S1b2 already checked (miss table, partial resists, GCD) are compared only where Balance's auras enter.

## Status (18 Dec 2026)

Stopped early by the owner ("fewer tests, more development"): the sheet is captured and equal; the spell capture and its comparisons are
not done (docs/GAPS.md, Balance Druid, "Parity on the reference server").

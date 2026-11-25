# Real characters, stage S2: the Blood Death Knight (design)

Owner, 23 Nov 2026: S2 after the Fire Mage. The owner deferred pets ("Später"): no Dancing Rune Weapon and no Army of
the Dead in S2; they come with pets in S4. The owner said "frag einmal fable und mach weiter bis der dk fertig ist":
ask Fable once, then build until the DK is done, and settle open questions with Fable. Fable's second opinion
(23 Nov 2026) is folded in below. Decisions taken with Fable are marked [Fable].

## What S2 delivers

The Blood DK plays its real spells, for the tank bot Valdris and for the human in the training page, on S1's runner:
- melee (auto attack, weapon damage, the player's attack table against a creature);
- runes and runic power;
- the Blood kit with its talents and procs;
- tank threat.

Everything follows AzerothCore and is checked against the reference server. The human's old hand-written kit
(`src/engine/abilities.ts` DK_KIT, guessed numbers) goes away.

**Not in S2:**
- Dancing Rune Weapon and Army of the Dead (pets, S4);
- the Frost DK Kalexand (S4);
- raid buffs and boss debuffs (their own stage);
- the rotation trainer's hints.

## Melee (general, serves later warriors, rogues, paladins)

- `src/engine/spells/melee.ts` holds both attack tables behind one chance interface. The boss's `rollMelee` in
  `combat.ts` becomes a caller, not a copy.
  - **White swings** use the one-roll table, `Unit::RollMeleeOutcomeAgainst` (Unit.cpp l.2990–3175): miss, dodge,
    parry, glancing (only here, l.3146), block, crit, crushing. It covers expertise, level 83 and weapon skill.
  - **Melee-class spells** use two rolls: `MeleeSpellHitResult` (U l.3359) for miss, dodge and parry; crit as its
    own roll (S l.8758–8760); block separately (U l.1551). They never glance.
- **Armour:** the target's armour reduction from the attacker's level (`CalcArmorReducedDamage`).
- **The swing timer** per unit, in exact ms inside the runner's loop: main hand and an optional off hand. A swing out
  of range or facing retries after 100 ms (PlayerUpdates.cpp l.175–225). A spell with a cast time resets the swing
  timers; an instant does not (S l.4095–4196).
- **A next-melee slot** (`CURRENT_MELEE_SPELL`): the main-hand swing casts it in place of the white hit
  (U l.2814–2840). If the slot's check fails for power, the white swing happens anyway. It has no GCD and no cast
  time.
- **Weapon-damage effects** (`EffectWeaponDmg`, SpellEffects.cpp about l.3560–3800): percent of the weapon,
  normalised, plus the bonus. Also the AP coefficients from `spell_bonus_data`.
- **Damage taken by players:** the double counting found in S1a is fixed first. Today `dealDamage` applies
  `takenModifier` on top of the runner's damage-taken step.

## Runes and runic power

- **Six rune slots** (blood, blood, frost, frost, unholy, unholy). The base cooldown is 10 000 ms, changed only by
  `SPELL_AURA_MOD_POWER_REGEN_PERCENT` with misc `POWER_RUNE` (`GetRuneBaseCooldown`, Player.cpp l.13742–13757).
  **Haste does not speed up runes in 3.3.5.**
- **Grace** (P l.1815–1833): up to 2500 ms, in combat only, the first 250 ms free; reset at PlayerUpdates.cpp
  l.1576–1577. It shortens the next cooldown.
- **Rune choice:** slots are taken in index order; death runes are spent in two passes (S l.5691–5727).
- **A miss costs:** a missed, dodged or parried rune spell puts its runes on a 1500 ms cooldown, gives no runic power
  and keeps a death rune (S l.5522–5534, l.5696, l.5714–5722, l.5733–5736).
- **Death runes:** Death Rune Mastery, Reaping and Blood of the North share one script (spell_dk.cpp l.2651–2730). It
  converts only runes that just went on cooldown (cooldown equals the base cooldown) and reverts them after 30 s. The
  proc runs after `TakeRunePower`.
- **Runic power** is stored ×10, at most 1000. It does not decay in combat; out of combat it loses 30 per 2 s tick
  (P l.1951–1957).
- **Server ticks:** runes count down per player update (PlayerUpdates.cpp l.314–315). Our exact-ms engine can differ
  by up to one server tick, so the reference comparison uses a stated tolerance for rune-ready times.

## The Blood kit

**Spells:**
- Plague Strike, Icy Touch, Heart Strike (per-disease bonus SE l.3765–3774, a second target by the DBC chain);
- Death Strike (damage SE l.3732–3757, heal by diseases spell_dk.cpp l.1637–1665);
- Blood Boil (disease bonus U l.8637), Death and Decay (spell_dk.cpp about l.352);
- Rune Strike: enabled by the 56816 proc on dodge or parry (hit mask 48), consumed by family 15 flag 0x20000000
  (spell_proc.sql l.680–681), +15 % AP (SE l.3776–3780);
- Dark Command, Rune Tap, Vampiric Blood, Icebound Fortitude, Frost Presence;
- the diseases Blood Plague and Frost Fever.

**Talents and procs of the premade:**
- Butchery (spell_dk.cpp l.2484–2503);
- Blade Barrier (l.2631–2650: needs a spell and both base blood slots on cooldown);
- Will of the Necropolis (absorb, l.2361–2416);
- Spell Deflection (l.2308);
- Scent of Blood (l.770, l.2216);
- Improved Blood Presence (l.498, l.1786);
- Blood-Caked Blade (l.608);
- Glyph of Icebound Fortitude (l.1769);
- Bloody Vengeance, a DBC proc, to be read;
- each premade talent with a proc is built or named in "not in S2", as checkKit enforces.

**Threat:** `spell_threat`, Frost Presence's threat modifier and the threat of every kit spell, after AzerothCore.

## Rotation, bots and the human

- **A Blood tank rotation as data** (`server/rotations/blood-dk.json`), after a raid guide, with the source recorded.
  It is the same format, decide() and trace as S1c, and editable in the lab.
- **Valdris** casts through the runner (casters.ts). Durgur (paladin) and the other MODELS bots stay as they are.
- **Defensives [Fable]:** the playbook rule "defensive-at-power" stays the trigger, because timing is tactics. Its
  action becomes a real cast through the runner, with cooldown and aura from data. `defensiveTable.ts` stays only as
  the per-class priority list of spell ids. Units on MODELS keep `applyDefensive`, branched in one place.
- **The human's DK** plays through the same runner in the training page:
  - the action bar casts the kit's spells, with real cooldowns, runes and runic power in the HUD;
  - DK_KIT and `abilities.ts`'s ability code are removed.
- **Client input** comes from Wow.exe reverse engineering, with addresses cited:
  - whether a press during the GCD or a cast is refused locally or sent;
  - whether 3.3.5a has any lag-tolerance window;
  - next-melee toggles;
  - auto attack starting on a melee ability (expected: the client sends CMSG_ATTACKSWING).

  AzerothCore's own server-side spell queue (400 ms, worldserver.conf.dist l.2282–2294, `CanRequestSpellCast`)
  applies to what the client sends [Fable: follow AzerothCore; whether Rising Gods has it is checked later against
  their server].

## Checking it

- **Reference capture:** Valdris on the AzerothCore reference server, with the S1b2 tool extended for melee logs and
  rune packets.
  - **On the Heroic Training Dummy:** exact hits and ticks, rune and runic-power timing within the stated tolerance,
    and the rates of miss, dodge, parry, glancing and crit.
  - **Against an attacking level 83 NPC** spawned with `.npc add temp` [Fable]: the 56817 window, Rune Strike, Blade
    Barrier's timing against the rune state, Will of the Necropolis, Spell Deflection, and the dodge and parry rates.
  - **Source only, with the reason:** Scent of Blood's charges if the capture gets long.
- **Deliberate engine errors** must fail the tests, as in S1b2.
- **The fights:** the bosses still die; the golden runs are renewed once, declared.
- **The browser:** the lab with Valdris, the training page with the human's DK.

## Build order

1. **S2a1:**
   - fix the double taken-modifier;
   - `melee.ts` with both tables, glancing, expertise and armour;
   - the swing timer and next-melee slot;
   - weapon-damage effects and AP coefficients;
   - runes (slots, grace, miss cooldown, death runes) and runic power.
2. **S2a2:**
   - diseases;
   - the strikes;
   - Blood Boil and Death and Decay;
   - Rune Strike;
   - talents and procs;
   - presence, Rune Tap, Vampiric Blood, Icebound Fortitude, Dark Command;
   - threat.
3. **S2b:**
   - the decoders for melee and rune packets;
   - the dummy capture;
   - the attacking-NPC capture;
   - deliberate-error tests.
4. **S2c:**
   - the Wow.exe input work;
   - the tank rotation;
   - Valdris on the runner;
   - defensives as real casts;
   - the human's DK on the runner and HUD;
   - the golden renewal;
   - the browser.

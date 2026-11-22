# Boss module plan S1: Deathbringer Saurfang, the acceptance test (spec step 12)

> Written as built: the acceptance test's point is which files the new boss needed, so the code lives in
> his folder and this plan records the design, the sources, the boundary and the checks.

**Goal:** Deathbringer Saurfang, 10-player normal, as the boss module's acceptance test (spec §1). His change set should touch only:
- `src/engine/bosses/saurfang/**`;
- his playbook;
- his texts.

Anything else is a boundary finding. The registry's one line is the expected exception.

## What he is

All of this comes from `boss_deathbringer_saurfang.cpp` ("l."), Spell.dbc and acore_world. The intro and outro are left out; the run starts with him engaged.

- **Health and attacks:**
  - 13945 × 630 = 8785350 health (creature guid 201122), with 1 s swings of damage_exp2 177.074 × 50.5 [I].
  - He fights at deathbringerPos (−496.354, 2211.33, 541.114, l.267), at the top of his stairs, where the intro walks him out of the door (l.679, 1019).
  - His spawn (creature 201122, −461.512, 2211.11) lies inside the doorway behind it. A first version used the spawn: the owner saw the tanks standing in the doorway, and the video shows him on the stairs.
- **Blood Power** (his energy, 0–100):
  - his damaging hits give +1, Blood Nova +2, a Blood Beast's hit +3 (Blood Link, l.1693–1745, l.1954–1972);
  - it gives +1 % damage per point (72371).
- **Mark of the Fallen Champion:** at 100 he marks a random non-tank with a 1.5 s cast, and his Blood Power drops to 0 (l.545–556).
  - Every swing of his also hits each marked player for 4275–4725 (72256 → 72255).
  - A marked player's death heals him 5 % (72293 → 72260).
- **Rune of Blood** (72410), on his victim, at 20 s and then every 20–25 s: for 20 s his swings at that victim leech 5100–6900 and heal him tenfold (72409, EffectMultipleValue 10).
- **Boiling Blood** (72385), at 15.5 s and then every 15–20 s: one random player who is not his victim, 5000 every 3 s for 15 s.
- **Blood Nova** (72378 → 72380), at 17 s and then every 20–25 s: a 1 s cast, then 7600–8400 to its target and everyone within 12 yd of it. The target is random among the players at least 12 yd from him, or at least the 4 farthest (l.1805–1858).
- **Blood Beasts:** two at 30 s, then every 40 s (72172, 72173), at radius 7 from him.
  - Each is rooted 1.5 s, then attacks a random non-tank.
  - Figures: 13481 × 7.425 health, 1 s swings, combat reach 2.
- **Frenzy** at 31 % (DamageTaken, l.410–418): +30 % attack speed.
- **Berserk** at 8 min (6 in heroic).
- **His platform** (ground.json, baked): 539.3 with the raised part at his spot at 541.1. East of x −457.5 it ends 26 yd above a floor at 514.8, which the bake leaves out (zLow 530).

## The playbook (guides)

Source: Warcraft Tavern Deathbringer Saurfang 10. Engadget's guide is gone (404) and Icy Veins refused the fetch (403).

- The tanks stand in front of him and swap on every Rune of Blood. This uses `taunt-at-stacks` at 1: "never miss a taunt swap".
- The ranged spread 12 yd apart for Blood Nova and kill the Blood Beasts first. The beasts are never face-tanked; the melee hit one only when it comes into their reach.
- The healers stand close, inside 12 yd, so that Blood Nova picks the ranged.
- The guide says the beasts give no Blood Power in Normal. AzerothCore's script gives them +3 in every mode, and AzerothCore is followed (owner, 21 Nov 2026).

## Files

- **His folder:** `src/engine/bosses/saurfang/{index,script,ground}.ts`, `ground.json` (baked: tacticsBake("saurfang", …)), `texts.json` (`node tools/boss-texts.ts saurfang 37813 38508 --skip 37813:3`).
- **His playbook:** `server/playbooks/saurfang.json`.
- **His tests:** `tests/engine-saurfang.test.ts` (6 tests).
- **The registry:** one import and one entry in `src/engine/bosses/index.ts`.

## Boundary findings

Changes outside his folder, each made generically:

1. **`tools/boss-texts.ts --skip <entry>:<group>`.** His script never speaks group 3, a narration row that has no deDE row. The tool refused it, as decision 10 wants, so it can now leave out a group the script never speaks.
2. **`UnitDef.power?: "mana" | "energy"`.**
   - Before: the HUD and the editor's map drew every unit's power as mana, so his Blood Power came out blue.
   - Now: frames carry `powerType`, and the HUD and the map colour the bar by the client's PowerBarColor (MANA (0, 0, 1), ENERGY (1, 1, 0)).

No change to the engine's rules was needed. The conditions, director, bots, threat, taunt, damage hook, power, ground, starts, checks and pages all took him as data.

## Checks

- **Tests:** 6 of his. All tests pass and the 36 reference runs are identical.
- **Browser, the editor:** the boss chooser, his platform in 2D, his rules, kill order, stages and the four checks in deDE.
- **Browser, the training page:** him, his yell, the bots on his platform (z 539.3–541.1), and his Blood Power as a yellow energy bar.
- **The outcome:** the raid wipes in 10N on all six seeds, with him at 69–82 %.
  - The Marks (5–6) do it, through 931000 damage in seed 1. His 8.8 million health at the bots' 5000 damage a second [I] makes a fight of over 5 minutes, in which Blood Power fills again and again.
  - This is the same [I] output-model calibration as Lady Deathwhisper's 10H (decision 10). It is not his mechanics, which follow AzerothCore.

# Engine spike, part 2: seeing and playing it — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The part 1 engine runs Marrowgar on a training page in the browser.
- The ICC room is drawn in 3D with the real models; the owner plays the Blood Death Knight (main tank slot) beside nine bots.
- A minimal HUD and our own overlays are shown.
- This covers go/no-go criteria 6 (median fight frame time ≤ 16 ms on the owner's PC) and 7 (the owner finds the Death Knight plausible to play).

**Architecture:** A second page, `training.html`, with `src/training/main.ts`. It reuses what does not depend on FrameXML or the network:
- `WorldView` (terrain, WMOs, M2s, units, particles, camera);
- `Mover` (the player's movement from Wow.exe);
- the gateway's file and DBC reading;
- `WorldTables`, `ModelTables`, `CharacterModels`.

The pieces:
- **Engine driver:** steps the engine in real time (fixed 50 ms steps, an accumulator).
- **Adapter:** turns engine units into the client's `WorldObject`s. Fields: display, health, race/class/gender and looks, target, in combat. Positions are interpolated between steps; the height comes from `view.groundAt`.
- **Player:** the Mover moves the controlled unit and writes its position into the engine every step, client-authoritative as in WoW. Abilities go into the engine as inputs, so a run with a human is still a seed plus an input log.
- **Overlays:** a 2D canvas over the GL canvas with ground rings for patches, spots and zones, and charge lines, projected through `view.project`.
- **HUD:** DOM and CSS.

**Tech stack:** TypeScript, Vite (a second HTML entry), WebGL2 (existing renderer), DOM/CSS for the HUD.

## Files

| File | Responsibility |
| --- | --- |
| `training.html` | The page: a canvas, an overlay canvas, the HUD root |
| `src/training/main.ts` | Boot: gateway files, tables, WorldView, engine scenario, frame loop |
| `src/training/Driver.ts` | Real-time stepping, input queue, previous/current unit positions for interpolation |
| `src/training/Adapter.ts` | Engine units → `WorldObject` (fields, position, display ids) |
| `src/training/Looks.ts` | Display ids: boss 31119, Bone Spike, the ten characters' race/gender/looks (preset) |
| `src/training/Controls.ts` | Keys and mouse: WASD and turning through the Mover; camera drag and zoom; Tab; 1–9 abilities |
| `src/training/Overlay.ts` | Projected ground rings and lines: Coldflame patches, the player's planned spot, the charge |
| `src/training/hud/*.ts` | Player, target, boss and raid frames, action bar with cooldowns, cast bar, countdown and raid warnings |
| `src/engine/abilities.ts` | The player's ability use: GCD, cooldowns, runes and runic power (simplified), damage and threat from Spell.dbc |
| `src/engine/classes/deathknight.ts` | The Blood Death Knight kit (data plus small rules) |
| `tests/engine-abilities.test.ts` | Ability rules: GCD 1.5 s, cooldowns, rune costs, threat |

## Tasks

1. **Page and boot.** Add `training.html` (Vite serves it beside `index.html`). Boot as `main.ts` does: gateway file reading, `WorldTables` and `WorldView` with a minimal host (read, mapDirectory, log, objects, itemDisplay, halfMinutes), and a camera at the boss's spot on map 631.
   - Check: the ICC room renders at `http://localhost:5174/training.html?locale=deDE`.
2. **Driver and adapter.** Build the scenario (part 1) and step it in real time. Each frame, sync the engine units into `WorldObject`s, interpolated.
   - Looks: Marrowgar display 31119; Bone Spike and Coldflame displays from `creature_template_model`; the players as their races and genders with preset looks. Gear comes later.
   - Check: a watch run (`?watch`) shows the countdown, the pull and the storm, with the bots walking to their spots.
3. **Player control.** The main tank slot becomes the player, and the bots system skips a controlled unit. The Mover drives the player, and the engine reads its position each step. WoW-like camera and keys.
   - Check: the owner can walk, turn and target.
4. **Abilities.** Engine-side ability use for the Blood Death Knight: auto attack, Plague Strike, Icy Touch, Heart Strike, Death Strike, Rune Strike, Dark Command, Death and Decay, Icebound Fortitude, Vampiric Blood.
   - Runes: 2/2/2, 10 s each. Runic power. GCD 1.5 s.
   - Figures from Spell.dbc via `tools/spell-dump.ts`; threat per AzerothCore (Blood Presence, the abilities' threat modifiers). The rest is [I].
   - Tests first (`tests/engine-abilities.test.ts`).
5. **HUD.**
   - The frames: player, target, boss and raid (ten).
   - An action bar with keys 1–0, cooldown sweeps and rune/runic power.
   - The boss's cast bar, the countdown and raid warnings, and the current stage with the player's order ("your spot").
6. **Overlays.** Coldflame patches (3 yd) as red rings, the player's planned spot as a green ring, Bone Storm's charge line, and Bone Spikes marked.
7. **Check in the browser.**
   - `perf`-like frame time measurement in the fight (median, p95).
   - A pull and a storm start, played as the Death Knight.
   - The owner's verdict on criterion 7.
   - Record in NIGHT-REPORT.

# Tactics editor, increment 1: plan, map and live simulation

> Status: done (20 Nov), checked in the browser in deDE and enGB. Design: docs/TRAINING-DESIGN.md §4.2 (the workspace) and §9 (simulator).

**Goal:** a full page `/tactics.html?locale=…` where the owner edits Marrowgar's playbook on a map
and sees at once what the bots do with it: the real engine replays the fight in a fraction of a
second after every change.

**Architecture:** the engine already runs in the browser and is deterministic. A recorder runs a
scenario headless and keeps a frame every 250 ms (units, orders, stage, hazards, the charge). The
page draws a frame on a 2D top-down map, with a timeline to scrub and play. Editing a placement
re-runs the simulation (debounced). The checks are the batch simulator's summary, shared between
`tools/sim.ts` and the page. Saving goes to the dev server's existing store (`/__playbook/marrowgar`),
which the training page and the bots read.

**Format:** today's playbook v2 (phases with placements). v3 (stages, mechanic rules, steps) comes
later; the page is built so that only its inspector changes then.

## Files

- `src/engine/recording.ts`: `simulate(options)` gives `{ frames, summary, events }`; `summarise(…)`
  is the shared check summary. `tools/sim.ts` uses it.
- `src/engine/director.ts`: exports `bossFrame` and `resolvePlacement` (the editor places the same
  way the director does).
- `src/tactics/main.ts`: boot. The locale is required; the playbook comes from the store; game names
  come from game data (Spell.dbc through the gateway, the boss from AzerothCore's locale table).
- `src/tactics/TacticsPage.ts`: the layout. Top bar (difficulty, start, seed, undo, save, play in 3D),
  stages and slots on the left, inspector and checks on the right, timeline at the bottom.
- `src/tactics/MapCanvas.ts`: the top-down map.
  - It draws yard rings around his spot, the room's storm line (x = −337), the entrance, the units in
    their slot colours, the bots' orders, Coldflame and the charge.
  - Dragging the selected slot's handle edits its placement: fixed → `at`, boss → `distance`/`angle`
    in his frame at that moment, spread → `radius`.
- `src/tactics/labels.ts`: our own labels, enGB and deDE.
- `tactics.html`; a "Edit tactics" button on the training start page.
- `tests/engine-recording.test.ts`.

## Steps

1. Recorder and shared summary, with tests (determinism; storm start 10N: charge 1 to the off tank;
   frames every 250 ms). Switch `tools/sim.ts` to it and check its output is unchanged.
2. Export `bossFrame` / `resolvePlacement` from the director.
3. Map canvas: draw a frame; hit-test and drag the handle; turn a drag into placement fields.
4. Page: panels, inspector (mode, fields, notes, tolerance, "same as"), timeline (stage bands, his
   casts, deaths, scrub, play ×1/×4), checks in words, undo, save, a batch of 10 seeds on request.
5. Start page link; labels in both locales (docs/BROWSER-TEXT.md).
6. Check in the browser: move the off tank's right bait spot and see charge 1 follow; undo; save
   and reload; the training page plays the saved plan. Typecheck and tests.

## Not in this increment

v3 mechanic sentences, paths and zones, the 3D map, "record me", versions and diff, sharing,
replays of real runs.

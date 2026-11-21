# Tactics editor: a 3D view of the recorded run, and a tidier layout

Owner, 21 Nov 2026: "The UI is better now but still looks off in places. I'd also like the 3D viewer
to really be a viewer and not just run the whole thing in game: I should be able to go through it with
a timeline, and adjustments should be possible in the 3D view too."

Owner decisions in this design:
- The 3D view is a **2D | 3D switch in the editor** (not a separate page, not side by side).
- The four places that look off: **top bar, timeline, right panel, left lists**.
- The 3D view is built **from the editor's recording** (approach A, §3).

Reviewed by a second model (Fable) before planning; its points are worked in (stable unit objects,
plane picking, handles on the 2D overlay, a fuller map interface, one owner of the shared canvas,
ordered steps).

## 1. What the owner gets, in four steps

Each step is checked in the browser before the next. Steps 1–2 are one plan, steps 3–4 a second.

1. **Split and one map interface** (no visible change): `TacticsPage.ts` (788 lines) is split into
   `TopBar.ts`, `Lists.ts`, `Inspector.ts`, `Timeline.ts`; the 2D map is reached only through the
   `MapSurface` interface (§4.4).
2. **The four layout places** (§5).
3. **3D as a viewer**: the switch, the real hall and models, the timeline scrubbing it, Play running it.
4. **Editing in 3D**: drag the selected group's spot ring and the entrance on the floor, click a bot
   to select its group.

"In 3D ansehen" goes; "Im Training spielen" opens the training page (§5.1).

## 2. Approaches for the 3D view (A chosen)

- **A. From the recording.** The editor already has a frame every 250 ms (units with position, facing,
  health, alive; orders; Coldflame patches; the charge). The 3D view takes the moment t, interpolates
  between the two frames around it and gives the renderer world objects. 2D and 3D cannot disagree,
  scrubbing is free.
- B. Snapshots of the whole engine, replayed with the live visuals: spell effects, but much more data
  and code, and slow scrubbing.
- C. The live run with only a pause: no going back.

## 3. The 3D view (steps 3–4)

### 3.1 Units

- `src/tactics/FrameObjects.ts`, two layers:
  - `unitsAt(recording, t)`, pure and unit-tested: per unit its position (linear between the two
    frames), its facing (the frames' `facing`, interpolated on the shorter arc; the engine sets it on
    every move), whether it moves and how fast (from the frames' positions), and whether it shows.
  - `FrameObjects`, the thin layer: **one stable `WorldObject` per unit id**, kept across scrubs and
    across re-simulations (`UnitRenderer` keys its model and animation state on the object's identity,
    UnitRenderer.ts:265, and runs animations on wall time). Each draw sets the object's position and
    facing, and `moveFlags` 0x1 (run) or 0x100 with it (walk) while it moves, 0 when not, with no
    movement path and `movedAt` unset (ObjectMovement.ts `currentPosition` would extrapolate).
- The objects' looks and fields come from the training's `Adapter.#create` (Adapter.ts:110–134),
  extracted into a shared function both use; the frame unit has the name, class and kind it needs.
  The gear needs the item records (`/v1/<locale>/items`) loaded as the training page does
  (training/main.ts:160–161), and `itemDisplay`/`itemLook` passed to the view.
- **Paused means standing**: while the timeline is not playing, no unit moves or runs on the spot
  (the animation clock is wall time).
- Shown: players and the boss always (dead ones lie dead, `alive` false); a spike or Coldflame only
  while alive (in the engine a despawned unit is also `alive` false, so a dead spike is absent, as in
  2D). Scrubbing across a death replays the death animation; that is accepted.
- **Bone Storm**: he moves with the run animation in this step. The whirl and the boss's spin come
  with the spell effects in the air, a later step (from the recording's aura events through
  `host.kitAnimation`).
- The 2D handles and orders follow the nearest frame (TacticsPage `#frame`), the 3D models the
  interpolated moment; the difference is at most 125 ms and accepted.

### 3.2 On the floor and over it

- Ground marks (`WorldView.marks`, `GroundMarks`): the Coldflame patches (3 yd), the selected group's
  spot rings, the Bone Storm charge line, the dashed selection circles of the boss and the spikes.
- **Over the 3D picture, on the 2D overlay canvas**, placed with `WorldView.project()`: the handles
  (the selected spot's ring, the entrance square), the entrance's name, the selected group's names,
  the stack counts. Ground marks are depth-tested, so the boss or a pillar would hide a handle.

### 3.3 Camera

- The existing perspective `Camera`, orbiting the boss's spot. Start from the training's watch view
  (distance 45, pitch 0.75; training/main.ts:198), which stays under the hall's ceiling; `render()`
  pulls a camera in that meets the ceiling (WorldView.ts:355–372). Right mouse drag rotates (the
  context menu blocked), the wheel zooms within 15–90 yd, left drag on free floor pans the target.
  Checked in the browser at the start, fully out and fully in.

### 3.4 Picking

- **Floor**: the mouse ray (inverse view-projection, as `WorldView.pick` builds it) met with the plane
  at the floor under the boss's spot (`groundAt(middle, 47)`, about z 42), then the point's height
  refined once with `groundAt(x, y, 47)` and the plane met again. Not `groundPoint`: its ray stops at
  pillars and walls, which a drag must pass. Unit-tested against a flat floor.
- **Units**: `WorldView.pick()` (the models' own boxes), not the foot point; the handles by their
  projected screen point within 12 px, before units.

## 4. The shared canvas and the map interface

### 4.1 One owner of the WebGL canvas

`RoomView` becomes `WorldMap` with a mode, `top` (2D: the room under the map, as now) or `3d`, and one
draw loop. It owns the `WorldView`, its host (objects come from `FrameObjects` in 3D, none in 2D) and
the canvas size (from the map area's own box, not from the 2D map's last view). A mode switch resets
its draw key, so the other picture is drawn at once. In 3D the canvas takes the full brightness and
the pointer; in 2D it keeps the dimming filter and lets the pointer through. The "show room" switch
applies to 2D only.

### 4.2 Draw cost

The 3D picture draws every animation frame while the 3D view is shown, and stops in 2D (top-down
redraws on change, as now). The stage list is no longer rebuilt on every play tick (today
`#renderStages` runs in `#showMoment`); only its active marker moves.

### 4.3 Re-simulating while dragging

A drag re-simulates every 60 ms today. In step 4 this is measured in 3D; if a re-simulation shows as a
hitch, the 3D drag re-simulates on drop only while its handle follows the mouse live.

### 4.4 `MapSurface`

Both `MapCanvas` (2D) and the 3D view implement it; `TacticsPage` and the inspector talk only to it:
- `show(moment)`: the recording, the continuous time t, playing or not, the selected slot, its handle
  and anchor, the entrance, the pull line;
- `onDrag(to, done, grip)`, `onPick(slot)`;
- `icons`, `selection` (radii) when they arrive;
- `fit(points)` (2D: the view's area; 3D: the camera's target and distance);
- `activate()` / `deactivate()`: listeners and loops on or off when the switch changes.

## 5. Layout (step 2)

### 5.1 Top bar

One row: title; difficulty; start; seed | spacer | status (small, muted); Undo; Save;
"Im Training spielen" / "Play in training" (opens `training.html` with the locale, start,
difficulty, seed and the selected slot; disabled with "Erst speichern" / "Save first" while unsaved).
At 1280 px it does not wrap; narrower, the status hides first.

### 5.2 Timeline

- The stage bar spans the run's full width; above it one line with Play/Pause, the time and the stage
  at the cursor.
- The seconds readable on the bar (light on dark, every 10 s). Markers in one row under it, each with
  its own shape: charges (red ticks), deaths (a cross), spikes (the spike's icon), the storm as its
  band.

### 5.3 Right panel

Three tabs, the choice remembered in the browser:
- **Anweisung / Order**: where (mode and fields), tolerance, holds the boss, reaction, the drag hint,
  the why lines. For a rule: its slots and difficulty.
- **Texte / Texts**: the player's note and the group's and stage's names, each in both languages. The
  tab carries a marker (an orange dot) while any of them lacks a language, so the both-languages rule
  stays visible.
- **Ergebnis / Results**: what the bots did, and "10 Seeds testen" / "Test 10 seeds".

### 5.4 Left lists

- Every row on one grid: colour, icon (20 px, full brightness), name, badge right-aligned.
- The active stage: a coloured bar on its left edge instead of the dot.
- Stages that do not apply to the chosen difficulty move into a collapsed section at the end of the
  list, "Nur heroisch" / "Heroic only" or "Nur normal" / "Normal only".

### 5.5 Words

New labels in both locales in `labels.ts` and `docs/BROWSER-TEXT.md`: "2D", "3D"; the tabs
(Anweisung/Order, Texte/Texts, Ergebnis/Results); "Im Training spielen"/"Play in training";
"Nur heroisch"/"Heroic only", "Nur normal"/"Normal only"; the 3D switch's tooltip while it cannot be
used, "3D lädt …"/"3D is loading …" and "Kein WebGL2"/"No WebGL2".

## 6. Errors and limits

- Without WebGL2, or while the hall loads, the 3D switch is disabled with its tooltip; 2D works.
- A display or model the client lacks is an error in the console; the unit is not drawn.
- Not in these steps: spell effects in the air (Bone Storm's whirl and spin, Coldflame's fire).

## 7. Testing

- `unitsAt`: the position halfway between two frames; facing across ±π; standing versus moving and
  walk versus run; a spike before it rises, while it stands and after it dies; a dead player; the first
  and last moment of a run.
- Floor picking: a ray against a flat floor at z 42 from the start camera.
- In the browser, deDE and enGB:
  - steps 1–2: the editor unchanged in behaviour; the four places at 1280 px and at the pane's width;
  - step 3: 2D and 3D at several moments of a pull, a storm and a spike run; Play and scrub; the camera
    at its start and limits;
  - step 4: dragging a spot and the entrance in 3D, seen in 2D after switching; undo after a 3D drag;
    the drag's smoothness.

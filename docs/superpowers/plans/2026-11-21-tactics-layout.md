# Tactics editor: split and layout (plan 1 of 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the 788-line tactics editor page into focused parts behind a map interface (no visible change), then fix the four places that look off: the top bar, the timeline, the right panel and the left lists.

**Architecture:** `TacticsPage` keeps the state (plan, run, selection, undo, saving, simulation) and implements an `Editor` interface. Four parts render from it and call its actions: `TopBar`, `Lists`, `Inspector`, `Timeline`. The map is reached only through `MapSurface`, so plan 2 can add a 3D view beside `MapCanvas`. Pure helpers live in `editing.ts` and are unit-tested; DOM parts are checked in the browser.

**Tech Stack:** TypeScript, the browser DOM and 2D canvas, Vite dev server (`web` preview on port 5174, `gateway` on 8092), `node --test` for tests, `npx tsc --noEmit -p .` for types.

**Spec:** `docs/superpowers/specs/2026-11-21-tactics-3d-viewer-design.md` (steps 1–2 here; steps 3–4 are plan 2).

**Project rules that apply (AGENTS.md):**
- Commit only when the owner asks. Where a step says "Checkpoint", run the checks instead of committing.
- Every label exists in enGB and deDE (`src/tactics/labels.ts`); new ones are listed in `docs/BROWSER-TEXT.md`.
- Say a step is done only after checking it in the running browser. Name what was not checked.
- Comments and docs are in English.

**Checking in the browser:** start the preview servers `gateway` and `web` (`.claude/launch.json`), open `http://localhost:5174/tactics.html?locale=deDE` and `?locale=enGB`. The page needs about 8 s to load the room.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/tactics/Editor.ts` (new) | `PageData`, `GameNames`, run lengths, stage colours, and the `Editor` interface the parts use |
| `src/tactics/editing.ts` (new) | Pure helpers: rounding, missing words, stage split, timeline marks and bands |
| `src/tactics/MapSurface.ts` (new) | `MapPoint`, `Grip`, `MapMoment`, `MapSurface`: what any map view (2D now, 3D in plan 2) offers |
| `src/tactics/styles.ts` (new) | The editor's CSS |
| `src/tactics/TopBar.ts` (new) | Title, difficulty, start, seed, status, undo, save, play in training |
| `src/tactics/Lists.ts` (new) | Stages, groups, rules on the left |
| `src/tactics/Inspector.ts` (new) | The right panel: order, texts, results |
| `src/tactics/Timeline.ts` (new) | The bottom bar: play, time, the stage bar with marks, scrubbing |
| `src/tactics/MapCanvas.ts` (modify) | Implements `MapSurface` (`show` instead of `set`) |
| `src/tactics/TacticsPage.ts` (rewrite) | State and actions; builds the parts; implements `Editor` |
| `src/tactics/labels.ts` (modify) | New labels in both locales |
| `docs/BROWSER-TEXT.md` (modify) | The new labels |
| `tests/tactics-editing.test.ts` (new) | Tests for `editing.ts` |

---

## Step 1: split, no visible change

### Task 1: Pure helpers with tests

**Files:**
- Create: `src/tactics/editing.ts`
- Test: `tests/tactics-editing.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/tactics-editing.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { degrees, halfMissing, round1, secondMarks, splitStages, stageBands, textsMissing } from "../src/tactics/editing.ts";
import type { Phase, Playbook } from "../src/engine/playbook.ts";
import type { Frame } from "../src/engine/recording.ts";

test("a dragged point keeps one decimal, an angle whole degrees in (-180, 180]", () => {
  assert.equal(round1(-424.44), -424.4);
  assert.equal(round1(2211.36), 2211.4);
  assert.equal(degrees(Math.PI), 180);
  assert.equal(degrees(-Math.PI), 180);
  assert.equal(degrees((3 * Math.PI) / 2), -90);
});

test("a half of the owner's words is missing only when the other half is written", () => {
  assert.equal(halfMissing(undefined, "deDE"), false);
  assert.equal(halfMissing({ enGB: "", deDE: "" }, "deDE"), false);
  assert.equal(halfMissing({ enGB: "Stack", deDE: "" }, "deDE"), true);
  assert.equal(halfMissing({ enGB: "Stack", deDE: "Stack" }, "enGB"), false);
});

test("the texts tab's marker: the slot's note, the slot's and stage's names, or the rule's words", () => {
  const book = {
    boss: "marrowgar", middle: [0, 0],
    slots: [{ id: "mt", who: { role: "tank" }, label: { enGB: "Main tank", deDE: "Haupttank" } }],
    phases: [{ id: "normal", when: "normal", label: { enGB: "Normal", deDE: "Normal" },
      places: { mt: { mode: "stay", notes: { enGB: "Hold him", deDE: "" } } } }],
    mechanics: [{ id: "r", kind: "far-spike", slots: ["mt"], label: { enGB: "R", deDE: "R" } }],
  } as unknown as Playbook;
  assert.equal(textsMissing(book, "normal", "mt", null), true);
  book.phases[0]!.places["mt"]!.notes = { enGB: "Hold him", deDE: "Halte ihn" };
  assert.equal(textsMissing(book, "normal", "mt", null), false);
  book.mechanics![0]!.notes = { enGB: "", deDE: "Geh hin" };
  assert.equal(textsMissing(book, "normal", "mt", "r"), true);
});

test("stages split by difficulty keep their order and their index (for the colours)", () => {
  const phases = [
    { id: "a", when: "normal", places: {} },
    { id: "b", when: "storm", difficulty: "heroic", places: {} },
    { id: "c", when: "storm", difficulty: "normal", places: {} },
  ] as Phase[];
  const heroic = splitStages(phases, true);
  assert.deepEqual(heroic.fits.map((s) => [s.phase.id, s.index]), [["a", 0], ["b", 1]]);
  assert.deepEqual(heroic.other.map((s) => [s.phase.id, s.index]), [["c", 2]]);
  assert.deepEqual(splitStages(phases, false).other.map((s) => s.phase.id), ["b"]);
});

test("the timeline labels every 10 s of the fight, from the first inside the run", () => {
  assert.deepEqual(secondMarks(10000, 90000), [-10, 0, 10, 20, 30, 40, 50, 60, 70, 80]);
  assert.deepEqual(secondMarks(0, 30000), [0, 10, 20, 30]);
  assert.deepEqual(secondMarks(3000, 45000), [0, 10, 20, 30, 40]);
});

test("stage bands run from one stage change to the next, the last to the run's end", () => {
  const frames = [{ t: 0, stage: null }, { t: 250, stage: "a" }, { t: 500, stage: "a" }, { t: 750, stage: "b" }] as Frame[];
  assert.deepEqual(stageBands(frames, 1000), [
    { stage: null, from: 0, to: 250 }, { stage: "a", from: 250, to: 750 }, { stage: "b", from: 750, to: 1000 },
  ]);
  assert.deepEqual(stageBands([], 1000), []);
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `node --test tests/tactics-editing.test.ts`
Expected: FAIL, `Cannot find module '…/src/tactics/editing.ts'`.

- [ ] **Step 3: Write the helpers**

```ts
// src/tactics/editing.ts
// The tactics editor's pure helpers (no page, no DOM): rounding what a drag sets, the owner's words in
// both languages, the stages split by the chosen difficulty, and the timeline's marks and bands.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { Phase, Playbook, Words } from "../engine/playbook.ts";
import type { Frame } from "../engine/recording.ts";

/** A dragged coordinate or distance: one decimal (a tenth of a yard). */
export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** An angle in whole degrees in (-180, 180]. */
export function degrees(radians: number): number {
  let d = Math.round((radians * 180) / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** A half of the owner's words that is still empty while the other half is written. */
export function halfMissing(words: Words | undefined, locale: ClientLocale): boolean {
  return !!words && !words[locale] && CLIENT_LOCALES.some((other) => !!words[other]);
}

const anyHalfMissing = (words: Words | undefined) => CLIENT_LOCALES.some((locale) => halfMissing(words, locale));

/**
 * Whether a text the Texts tab shows lacks a language: for a rule its name and note; otherwise the
 * slot's note in the stage, the slot's name and the stage's name.
 */
export function textsMissing(book: Playbook, stage: string, slot: string, rule: string | null): boolean {
  if (rule) {
    const m = book.mechanics?.find((each) => each.id === rule);
    return anyHalfMissing(m?.label) || anyHalfMissing(m?.notes);
  }
  const phase = book.phases.find((p) => p.id === stage);
  return anyHalfMissing(phase?.places[slot]?.notes)
    || anyHalfMissing(book.slots.find((s) => s.id === slot)?.label)
    || anyHalfMissing(phase?.label);
}

export interface IndexedStage { phase: Phase; index: number }

/** The stages that apply to the chosen difficulty and those that do not, each in the plan's order. */
export function splitStages(phases: readonly Phase[], heroic: boolean): { fits: IndexedStage[]; other: IndexedStage[] } {
  const fits: IndexedStage[] = [], other: IndexedStage[] = [];
  phases.forEach((phase, index) => {
    const applies = !phase.difficulty || (phase.difficulty === "heroic") === heroic;
    (applies ? fits : other).push({ phase, index });
  });
  return { fits, other };
}

/** The fight's seconds the timeline labels: every 10 s whose moment lies within the run (zero: the pull, ms). */
export function secondMarks(zero: number, total: number): number[] {
  const marks: number[] = [];
  for (let s = Math.ceil(-zero / 10000) * 10 || 0; s * 1000 + zero <= total; s += 10) marks.push(s);
  return marks;
}

export interface StageBand { stage: string | null; from: number; to: number }

/** The run's stages as bands: each from where it began to where the next began (the last to `total`). */
export function stageBands(frames: readonly Frame[], total: number): StageBand[] {
  const bands: StageBand[] = [];
  for (const frame of frames) {
    const last = bands.at(-1);
    if (last && last.stage === frame.stage) continue;
    if (last) last.to = frame.t;
    bands.push({ stage: frame.stage, from: frame.t, to: total });
  }
  return bands;
}
```

- [ ] **Step 4: Run the tests to see them pass**

Run: `node --test tests/tactics-editing.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: no output.

### Task 2: The map interface

**Files:**
- Create: `src/tactics/MapSurface.ts`
- Modify: `src/tactics/MapCanvas.ts` (lines 1–34 the types, line 41 the state, lines 86–89 `set`)

- [ ] **Step 1: Write the interface**

```ts
// src/tactics/MapSurface.ts
// What a map view of the tactics editor offers: the 2D map (MapCanvas) now, the 3D view in plan 2
// (docs/superpowers/specs/2026-11-21-tactics-3d-viewer-design.md §4.4). The page talks only to this.

import type { Frame, Recording } from "../engine/recording.ts";
import type { Icons } from "./Icons.ts";

export interface MapPoint { x: number; y: number }

/** What a drag holds: the selected slot's spot or the entrance. */
export type Grip = "slot" | "entrance";

/** One moment of the run as a map shows it. */
export interface MapMoment {
  recording: Recording | null;
  /** The timeline's moment (ms of the run), the recorded frame nearest it, and whether it plays. */
  t: number;
  frame: Frame | null;
  playing: boolean;
  selectedSlot: string | null;
  /** The selected slot's spot in the selected stage, when it has one to drag. */
  handle: MapPoint | null;
  /** The handle's anchor (the boss for a boss-relative spot): a line from it to the handle. */
  anchor: MapPoint | null;
  /** The playbook's entrance: the raid waits there in rows before the pull. */
  entrance: MapPoint | null;
  /** The selected slot's spot follows the entrance (the pull spot): a line from his spot towards it. */
  pullLine: boolean;
}

export interface MapSurface {
  show(moment: MapMoment): void;
  /** A handle was dragged to a point (live), and let go. */
  onDrag: ((to: MapPoint, done: boolean, grip: Grip) => void) | undefined;
  /** A unit was clicked: its slot. */
  onPick: ((slot: string) => void) | undefined;
  /** The game's icons once loaded. */
  icons: Icons | undefined;
  /** The selection circles' radii (yd) under the boss and a spike, once known. */
  selection: { boss: number; spike: number } | undefined;
  /** Shows these points (2D: the view's area). */
  fit(points: readonly MapPoint[]): void;
  draw(): void;
  /** The view is switched on or off (listeners and drawing). */
  activate(): void;
  deactivate(): void;
}
```

- [ ] **Step 2: Make `MapCanvas` implement it**

In `src/tactics/MapCanvas.ts`, replace lines 6–34 (from `import type { Frame }` through `export type Grip = "slot" | "entrance";`) with:

```ts
import { Icons } from "./Icons.ts";
import type { Grip, MapMoment, MapPoint, MapSurface } from "./MapSurface.ts";

export type { Grip, MapPoint } from "./MapSurface.ts";

export interface MapOptions {
  middle: MapPoint;
  /** The entrance handle's name on the map. */
  entranceLabel: string;
  /** The room's line for Bone Storm's targets (boss_lord_marrowgar.cpp: x ≤ −337). */
  gateX: number;

  slotColor(slot: string | null): string;
}
```

Replace `export class MapCanvas {` with `export class MapCanvas implements MapSurface {`.

Replace the state line

```ts
  #state: MapState = { frame: null, selectedSlot: null, handle: null, anchor: null, entrance: null, pullLine: false };
```

with

```ts
  #state: MapMoment = { recording: null, t: 0, frame: null, playing: false, selectedSlot: null, handle: null, anchor: null, entrance: null, pullLine: false };
```

Replace

```ts
  set(state: MapState): void {
    this.#state = state;
```

with

```ts
  show(moment: MapMoment): void {
    this.#state = moment;
```

and add after the `show` method:

```ts
  activate(): void { this.canvas.hidden = false; this.draw(); }

  deactivate(): void { this.canvas.hidden = true; }
```

- [ ] **Step 3: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: one error, in `TacticsPage.ts`, `Property 'set' does not exist on type 'MapCanvas'` (fixed in Task 8).

### Task 3: The editor interface and shared data

**Files:**
- Create: `src/tactics/Editor.ts`

- [ ] **Step 1: Write it**

```ts
// src/tactics/Editor.ts
// What the tactics editor's parts (top bar, lists, inspector, timeline) read and do. The page
// (TacticsPage) holds the state and implements this; each part renders from it and calls its actions.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Phase, Placement, Playbook } from "../engine/playbook.ts";
import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import type { Frame, Recording } from "../engine/recording.ts";
import type { Icons } from "./Icons.ts";
import type { Labels } from "./labels.ts";
import type { MapPoint } from "./MapSurface.ts";
import type { MapView } from "./RoomView.ts";

export interface GameNames {
  boss: string;
  boneStorm: string;
  boneSpikes: string;
  coldflame: string;
  boneSpike: string;
  /** GlobalStrings RAID_DIFFICULTY1 / RAID_DIFFICULTY3 (10 normal / heroic). */
  normal: string;
  heroic: string;
}

export interface PageData {
  locale: ClientLocale;
  labels: Labels;
  book: Playbook;
  names: GameNames;
  save(book: Playbook): Promise<void>;
  initial: { difficulty: World["difficulty"]; start: Start; seed: number };
  /** Draws the room from above into this canvas, under the map; it is given the area the map shows. */
  room?(canvas: HTMLCanvasElement): Promise<(view: MapView) => void>;
  /** The game's icons (boss mark, spikes, classes, roles), once loaded. */
  icons?: Promise<Icons>;
  /** The selection circles' radii (yd) under the boss and a spike, from the client's model tables. */
  selection?: Promise<{ boss: number; spike: number }>;
}

/** How long each start is simulated (s): long enough for one Bone Storm and what follows. */
export const LENGTH: Record<Start, number> = { pull: 90, storm: 45, spikes: 30 };
export const STAGE_COLORS = ["#4c78a8", "#e45756", "#f58518", "#54a24b", "#b279a2", "#72b7b2", "#eeca3b", "#9d755d", "#ff9da6"];
export const stageColor = (index: number): string => STAGE_COLORS[index % STAGE_COLORS.length]!;

export interface Editor {
  readonly locale: ClientLocale;
  readonly l: Labels;
  readonly names: GameNames;
  readonly book: Playbook;
  readonly recording: Recording | null;
  /** The recorded frame nearest the timeline's moment. */
  readonly frame: Frame | null;
  /** The timeline's moment (ms of the run) and whether it plays. */
  readonly t: number;
  readonly playing: boolean;
  readonly difficulty: World["difficulty"];
  readonly start: Start;
  readonly seed: number;
  readonly stage: string;
  readonly slot: string;
  /** The mechanic rule shown instead of the slot's order, if one is picked. */
  readonly rule: string | null;
  readonly icons: Icons | undefined;
  readonly canUndo: boolean;
  readonly dirty: boolean;
  /** The last save's outcome, or "". */
  readonly saveStatus: string;
  /** How long the last simulation took (ms). */
  readonly simMs: number;
  /** The ten-seed test: null, "running", or its result line. */
  readonly batch: string | null;

  /** A change to the plan: remembered for undo, then the run is simulated again. */
  edit(apply: () => void): void;
  setRun(change: Partial<{ difficulty: World["difficulty"]; start: Start; seed: number }>): void;
  selectStage(id: string): void;
  selectSlot(id: string): void;
  selectRule(id: string): void;
  seek(t: number): void;
  togglePlay(): void;
  undo(): void;
  save(): void;
  runBatch(): void;
  playInTraining(): void;

  phase(id?: string): Phase | undefined;
  /** Whether a stage applies to the chosen difficulty. */
  fits(phase: Phase): boolean;
  /** The selected slot's own placement in the selected stage. */
  place(): Placement | undefined;
  /** Where the selected slot's spot is drawn in a frame, and what it hangs on. */
  handle(frame: Frame | null): { handle: MapPoint | null; anchor: MapPoint | null };
  entrance(): MapPoint;

  num(value: number, digits?: number, fixed?: boolean): string;
  stageLabel(id: string): string;
  slotLabel(id: string): string;
  ruleLabel(id: string): string;
  /** Both languages, the page's own first. */
  languages(): ClientLocale[];
}
```

- [ ] **Step 2: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: still only the `set` error from Task 2.

### Task 4: The styles in their own file

**Files:**
- Create: `src/tactics/styles.ts`

- [ ] **Step 1: Move the CSS**

Create `src/tactics/styles.ts` with the CSS of `TacticsPage.ts` lines 49–98 unchanged, exported:

```ts
// src/tactics/styles.ts
// The tactics editor's look (one dark theme; the game's gold for the title and pressed buttons).

export const CSS = `
body { margin: 0; background: #0b0e13; color: #dde3ea; font: 13px system-ui, sans-serif; }
#tactics { position: fixed; inset: 0; display: grid; grid-template-rows: auto 1fr auto; }
#tactics .top { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #131820; border-bottom: 1px solid #262e3a; flex-wrap: wrap; }
#tactics .top h1 { font-size: 16px; margin: 0 8px 0 0; color: #ffd200; }
#tactics .group { display: flex; gap: 2px; }
#tactics button { font: inherit; color: #dde3ea; background: #1c232d; border: 1px solid #333d4b; border-radius: 5px; padding: 4px 10px; cursor: pointer; }
#tactics button:hover:not(:disabled) { border-color: #8fb3d9; }
#tactics button[aria-pressed="true"] { border-color: #ffd200; color: #fff; background: #2a2614; }
#tactics button:disabled { opacity: .45; cursor: default; }
#tactics button.primary { border-color: #ffd200; }
#tactics .status { margin-left: auto; color: #9aa4b2; }
#tactics .status.dirty { color: #ffcc55; }
#tactics .body { display: grid; grid-template-columns: 250px 1fr 330px; min-height: 0; }
#tactics aside { overflow: auto; padding: 8px 10px; background: #10141b; }
#tactics aside.left { border-right: 1px solid #262e3a; }
#tactics aside.right { border-left: 1px solid #262e3a; }
#tactics h3 { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #8fb3d9; margin: 12px 0 6px; }
#tactics ul { list-style: none; margin: 0; padding: 0; }
#tactics li { display: flex; align-items: center; gap: 6px; padding: 5px 6px; border-radius: 4px; cursor: pointer; }
#tactics li:hover { background: #1a212b; }
#tactics li.selected { background: #26303d; outline: 1px solid #4a5a70; }
#tactics li.off { opacity: .4; }
#tactics li.active::after { content: "●"; color: #54d36a; margin-left: auto; font-size: 10px; }
#tactics .chip { width: 10px; height: 10px; border-radius: 50%; flex: none; }
#tactics .badge { font-size: 10px; color: #9aa4b2; border: 1px solid #3a4452; border-radius: 3px; padding: 0 4px; }
#tactics main { position: relative; min-width: 0; background: #0d1117; }
#tactics main canvas[hidden], #tactics .room-toggle[hidden] { display: none; }
#tactics main canvas.room { filter: brightness(0.62) saturate(0.85); pointer-events: none; }
#tactics .room-toggle { position: absolute; left: 10px; top: 8px; font-size: 12px; background: rgba(13,17,23,.75); border: 1px solid #333d4b; border-radius: 5px; padding: 3px 8px; cursor: pointer; }
#tactics main canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
#tactics .field { display: grid; gap: 3px; margin: 7px 0; }
#tactics .field label { color: #9aa4b2; font-size: 11px; }
#tactics input, #tactics select, #tactics textarea { box-sizing: border-box; width: 100%; min-width: 0; font: inherit; color: #dde3ea; background: #0b0e13; border: 1px solid #333d4b; border-radius: 4px; padding: 4px 6px; }
#tactics input[type="checkbox"] { width: auto; }
#tactics textarea { min-height: 52px; resize: vertical; }
#tactics .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
#tactics .hint { color: #8b95a3; font-size: 11px; margin: 6px 0; }
#tactics li canvas.icon { flex: none; border-radius: 3px; }
#tactics .chip.rule { background: #d8d0b8; border-radius: 2px; }
#tactics .checks-list { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 12px; }
#tactics .missing { color: #ffb36b; font-size: 11px; margin-top: 2px; }
#tactics .why { color: #b9c4d0; font-size: 12px; margin: 3px 0; }
#tactics .check { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-bottom: 1px solid #1d242e; }
#tactics .check span:last-child { text-align: right; color: #fff; }
#tactics .check.bad span:last-child { color: #ff7b7b; }
#tactics .bottom { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; padding: 6px 12px; background: #131820; border-top: 1px solid #262e3a; }
#tactics .bottom canvas { width: 100%; height: 58px; display: block; cursor: pointer; }
#tactics .time { font-variant-numeric: tabular-nums; color: #9aa4b2; min-width: 120px; text-align: right; }
`;
```

- [ ] **Step 2: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: still only the `set` error.

### Task 5: The timeline part

**Files:**
- Create: `src/tactics/Timeline.ts`

- [ ] **Step 1: Write it (the drawing as `TacticsPage.#drawTimeline` does it today)**

```ts
// src/tactics/Timeline.ts
// The bottom bar: play/pause, the run's stages as coloured bands, his casts, the charges and deaths as
// marks, the fight's seconds and the cursor; a click or drag on the bar moves the moment.

import { MARROWGAR } from "../engine/bosses/marrowgar.ts";
import { stageColor, type Editor } from "./Editor.ts";
import { secondMarks, stageBands } from "./editing.ts";

export class Timeline {
  readonly #editor: Editor;
  readonly #canvas: HTMLCanvasElement;
  readonly #play: HTMLButtonElement;
  readonly #time: HTMLElement;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    root.innerHTML = `<button class="playpause"></button><canvas class="timeline"></canvas><span class="time"></span>`;
    this.#play = root.querySelector(".playpause")!;
    this.#canvas = root.querySelector(".timeline")!;
    this.#time = root.querySelector(".time")!;
    this.#play.addEventListener("click", () => editor.togglePlay());
    this.#canvas.addEventListener("pointerdown", (event) => { this.#canvas.setPointerCapture(event.pointerId); this.#scrub(event); });
    this.#canvas.addEventListener("pointermove", (event) => { if (event.buttons) this.#scrub(event); });
    new ResizeObserver(() => this.draw()).observe(this.#canvas);
  }

  #scrub(event: PointerEvent): void {
    const r = this.#editor.recording;
    if (!r) return;
    const box = this.#canvas.getBoundingClientRect();
    this.#editor.seek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * r.seconds * 1000);
  }

  draw(): void {
    const e = this.#editor, l = e.l, r = e.recording, frame = e.frame;
    this.#play.textContent = e.playing ? `❚❚ ${l.pause}` : `▶ ${l.play}`;
    const zero = r?.summary.engaged ?? 0;
    this.#time.textContent = `${e.num((e.t - zero) / 1000, 1, true)} s · ${frame?.stage ? e.stageLabel(frame.stage) : "—"}`;
    const c = this.#canvas;
    const box = c.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d")!;
    g.fillStyle = "#0b0e13"; g.fillRect(0, 0, w, h);
    if (!r) return;
    const total = r.seconds * 1000;
    const x = (t: number) => (t / total) * w;
    const band = h * 0.42;
    for (const b of stageBands(r.frames, total)) {
      const index = e.book.phases.findIndex((p) => p.id === b.stage);
      g.fillStyle = index < 0 ? "#222" : stageColor(index);
      g.globalAlpha = b.stage === e.stage ? 1 : 0.55;
      g.fillRect(x(b.from), 0, x(b.to - b.from), band);
      g.globalAlpha = 1;
    }
    g.font = `${10 * ratio}px system-ui, sans-serif`;
    for (const ev of r.events) {
      if (ev.e === "cast" && ev.unit === 0) {
        g.fillStyle = ev.spell === MARROWGAR.spells.boneStorm ? "#ff6b6b" : "#e8d8a8";
        g.fillRect(x(ev.t), band + 3 * ratio, Math.max(2 * ratio, x(ev.ms)), 7 * ratio);
      }
      if (ev.e === "move" && ev.unit === 0 && ev.speed === 25) { g.fillStyle = "#ff3b3b"; g.fillRect(x(ev.t) - ratio, band + 13 * ratio, 2 * ratio, 7 * ratio); }
      if (ev.e === "death" && r.frames[0]!.units.find((u) => u.id === ev.unit)?.kind === "player") { g.fillStyle = "#fff"; g.fillText("✝", x(ev.t) - 3 * ratio, h - 3 * ratio); }
    }
    g.fillStyle = "#6b7685";
    for (const s of secondMarks(zero, total)) g.fillText(`${s}`, x(s * 1000 + zero) + 2 * ratio, h - 3 * ratio);
    g.fillStyle = "#ffd200"; g.fillRect(x(e.t) - ratio, 0, 2 * ratio, h);
  }
}
```

- [ ] **Step 2: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: still only the `set` error.

### Task 6: The top bar part

**Files:**
- Create: `src/tactics/TopBar.ts`

- [ ] **Step 1: Write it (as `TacticsPage.#renderTop` does today, the play button moved to the timeline)**

```ts
// src/tactics/TopBar.ts
// The top bar: the title, the difficulty and start, the seed, the status, undo, save, and the button
// that opens the training page.

import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import type { Editor } from "./Editor.ts";

export class TopBar {
  readonly #editor: Editor;
  readonly #difficulty: HTMLElement;
  readonly #start: HTMLElement;
  readonly #seed: HTMLInputElement;
  readonly #undo: HTMLButtonElement;
  readonly #save: HTMLButtonElement;
  readonly #training: HTMLButtonElement;
  readonly #status: HTMLElement;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    const l = editor.l;
    root.innerHTML = `<h1></h1><div class="group difficulty"></div><div class="group start"></div>
      <label class="seed"><span></span> <input type="number" style="width: 70px"></label>
      <button class="undo"></button><button class="save primary"></button><button class="training"></button><span class="status"></span>`;
    root.querySelector("h1")!.textContent = `${l.title} · ${editor.names.boss}`;
    root.querySelector(".seed span")!.textContent = l.seed;
    this.#difficulty = root.querySelector(".difficulty")!;
    this.#start = root.querySelector(".start")!;
    this.#seed = root.querySelector(".seed input")!;
    this.#undo = root.querySelector(".undo")!;
    this.#save = root.querySelector(".save")!;
    this.#training = root.querySelector(".training")!;
    this.#status = root.querySelector(".status")!;
    this.#undo.textContent = l.undo;
    this.#save.textContent = l.save;
    this.#training.textContent = l.play3d;
    this.#seed.addEventListener("change", () => editor.setRun({ seed: Number(this.#seed.value) || 1 }));
    this.#undo.addEventListener("click", () => editor.undo());
    this.#save.addEventListener("click", () => editor.save());
    this.#training.addEventListener("click", () => editor.playInTraining());
  }

  render(): void {
    const e = this.#editor, l = e.l, n = e.names;
    const group = (el: HTMLElement, items: [string, string][], current: string, set: (v: string) => void) => {
      el.innerHTML = "";
      for (const [value, label] of items) {
        const b = document.createElement("button");
        b.textContent = label;
        b.setAttribute("aria-pressed", String(value === current));
        b.addEventListener("click", () => set(value));
        el.append(b);
      }
    };
    group(this.#difficulty, [["10n", n.normal], ["10h", n.heroic]], e.difficulty, (v) => e.setRun({ difficulty: v as World["difficulty"] }));
    group(this.#start, [["pull", l.pull], ["storm", n.boneStorm], ["spikes", n.boneSpikes]], e.start, (v) => e.setRun({ start: v as Start }));
    if (document.activeElement !== this.#seed) this.#seed.value = String(e.seed);
    this.#undo.disabled = !e.canUndo;
    this.#save.disabled = !e.dirty;
    this.#training.disabled = e.dirty;
    this.#training.title = e.dirty ? l.saveFirst : "";
    this.#status.textContent = e.dirty ? l.unsaved : e.saveStatus || `${l.simulated} ${e.num(e.simMs, 0)} ms`;
    this.#status.classList.toggle("dirty", e.dirty);
  }
}
```

- [ ] **Step 2: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: still only the `set` error.

### Task 7: The lists and the inspector parts

**Files:**
- Create: `src/tactics/Lists.ts`
- Create: `src/tactics/Inspector.ts`

- [ ] **Step 1: Write `Lists.ts` (as `#renderStages`, `#renderSlots`, `#renderRules`, `#slotIcon` today; the active marker moves without rebuilding the list)**

```ts
// src/tactics/Lists.ts
// The left column: the stages (first match wins), the groups with their members, the rules over every
// stage. A click selects; the stage active at the timeline's moment is marked.

import { Icons, type Sprite } from "./Icons.ts";
import { stageColor, type Editor } from "./Editor.ts";

export class Lists {
  readonly #editor: Editor;
  readonly #stages: HTMLElement;
  readonly #slots: HTMLElement;
  readonly #rules: HTMLElement;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    const l = editor.l;
    root.innerHTML = `<h3 class="h-stages"></h3><ul class="stages"></ul><h3 class="h-slots"></h3><ul class="slots"></ul><h3 class="h-rules"></h3><ul class="rules"></ul>`;
    root.querySelector(".h-stages")!.textContent = l.stages;
    root.querySelector(".h-slots")!.textContent = l.slots;
    root.querySelector(".h-rules")!.textContent = l.rules;
    this.#stages = root.querySelector(".stages")!;
    this.#slots = root.querySelector(".slots")!;
    this.#rules = root.querySelector(".rules")!;
  }

  render(): void {
    this.#renderStages();
    this.#renderSlots();
    this.#renderRules();
  }

  /** Only the active stage's marker and the groups' members (each moment of a playing run). */
  markActive(): void {
    const active = this.#editor.frame?.stage ?? null;
    for (const li of this.#stages.querySelectorAll<HTMLElement>("li[data-stage]")) li.classList.toggle("active", li.dataset["stage"] === active);
  }

  #renderStages(): void {
    const e = this.#editor, l = e.l, names = e.names;
    const ul = this.#stages;
    ul.innerHTML = "";
    e.book.phases.forEach((phase, i) => {
      const li = document.createElement("li");
      li.dataset["stage"] = phase.id;
      li.classList.toggle("selected", phase.id === e.stage && !e.rule);
      li.classList.toggle("off", !e.fits(phase));
      const trigger = (l.triggers[phase.when] ?? phase.when).replace("{storm}", names.boneStorm).replace("{spike}", names.boneSpike);
      li.title = e.fits(phase) ? trigger : `${trigger} · ${l.notThisDifficulty}`;
      const chip = document.createElement("span");
      chip.className = "chip"; chip.style.background = stageColor(i);
      const name = document.createElement("span");
      name.textContent = e.stageLabel(phase.id);
      li.append(chip, name);
      if (phase.difficulty) { const b = document.createElement("span"); b.className = "badge"; b.textContent = phase.difficulty === "heroic" ? l.heroicOnly : l.normalOnly; li.append(b); }
      li.addEventListener("click", () => e.selectStage(phase.id));
      ul.append(li);
    });
    this.markActive();
  }

  #renderSlots(): void {
    const e = this.#editor;
    const ul = this.#slots;
    ul.innerHTML = "";
    const frame = e.frame;
    for (const slot of e.book.slots) {
      const li = document.createElement("li");
      li.classList.toggle("selected", slot.id === e.slot && !e.rule);
      const chip = document.createElement("span");
      chip.className = "chip"; chip.style.background = slot.color ?? "#888";
      const icon = this.#slotIcon(slot.who);
      const name = document.createElement("span");
      const members = frame?.units.filter((u) => u.slot === slot.id).map((u) => u.name) ?? [];
      name.textContent = `${e.slotLabel(slot.id)}${members.length ? ` (${members.join(", ")})` : ""}`;
      li.append(chip, ...(icon ? [Icons.element(icon, 18)] : []), name);
      li.addEventListener("click", () => e.selectSlot(slot.id));
      ul.append(li);
    }
  }

  #renderRules(): void {
    const e = this.#editor, l = e.l;
    const ul = this.#rules;
    ul.innerHTML = "";
    for (const rule of e.book.mechanics ?? []) {
      const li = document.createElement("li");
      li.classList.toggle("selected", rule.id === e.rule);
      li.classList.toggle("off", !!rule.difficulty && (rule.difficulty === "heroic") !== e.difficulty.endsWith("h"));
      const chip = document.createElement("span"); chip.className = "chip rule";
      const spike = e.icons?.spell("spike");
      const name = document.createElement("span");
      name.textContent = `${e.ruleLabel(rule.id)} (${rule.slots.map((s) => e.slotLabel(s)).join(", ")})`;
      li.append(...(spike ? [Icons.element(spike, 18)] : [chip]), name);
      if (rule.difficulty) { const b = document.createElement("span"); b.className = "badge"; b.textContent = rule.difficulty === "heroic" ? l.heroicOnly : l.normalOnly; li.append(b); }
      li.addEventListener("click", () => e.selectRule(rule.id));
      ul.append(li);
    }
  }

  /** A group's icon: its class's when it names one or takes hunters, else its role's (LFG role icons). */
  #slotIcon(who: { role?: string; class?: string }): Sprite | undefined {
    const icons = this.#editor.icons;
    if (!icons) return undefined;
    if (who.class) return icons.classIcon(who.class);
    if (who.role === "hunter") return icons.classIcon("hunter");
    return icons.role(who.role === "tank" ? "TANK" : who.role === "healer" ? "HEALER" : "DAMAGER");
  }
}
```

- [ ] **Step 2: Write `Inspector.ts` (as `#renderInspector`, `#renderRule`, `#renderWhy`, `#renderChecks` today)**

```ts
// src/tactics/Inspector.ts
// The right column: the selected group's order in the selected stage (or the selected rule), the
// owner's texts in both languages, the bots' reasons at this moment, and what the bots did in the run.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { Placement, Words } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import { halfMissing } from "./editing.ts";
import { whyText } from "./labels.ts";

const MODES: Placement["mode"][] = ["fixed", "boss", "spread", "stay", "same", "same-phase", "pull"];

export class Inspector {
  readonly #editor: Editor;
  readonly #order: HTMLElement;
  readonly #checks: HTMLElement;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    root.innerHTML = `<h3 class="h-order"></h3><div class="inspector"></div><h3 class="h-checks"></h3><div class="checks"></div>`;
    root.querySelector(".h-order")!.textContent = editor.l.inspector;
    root.querySelector(".h-checks")!.textContent = editor.l.checks;
    this.#order = root.querySelector(".inspector")!;
    this.#checks = root.querySelector(".checks")!;
  }

  render(): void {
    this.#renderOrder(this.#order);
    this.renderChecks();
  }

  /** A field: a label over an input, appended to a box. */
  #field(box: HTMLElement, label: string, input: HTMLElement): HTMLElement {
    const f = document.createElement("div"); f.className = "field";
    const lab = document.createElement("label"); lab.textContent = label;
    f.append(lab, input); box.append(f); return f;
  }

  /** Flags a half of the owner's words that is still empty while the other is written. */
  #missing(field: HTMLElement, words: Words | undefined, locale: ClientLocale): void {
    if (!halfMissing(words, locale)) return;
    const note = document.createElement("div"); note.className = "missing";
    note.textContent = this.#editor.l.missingIn.replace("{language}", this.#editor.l.languages[locale]);
    field.append(note);
  }

  #number(value: number | undefined, set: (v: number | undefined) => void, step = 0.1): HTMLInputElement {
    const i = document.createElement("input"); i.type = "number"; i.step = String(step);
    i.value = value === undefined ? "" : String(value);
    i.addEventListener("change", () => this.#editor.edit(() => set(i.value === "" ? undefined : Number(i.value))));
    return i;
  }

  #select(options: readonly (readonly [string, string])[], value: string, set: (v: string) => void): HTMLSelectElement {
    const s = document.createElement("select");
    for (const [v, label] of options) { const o = document.createElement("option"); o.value = v; o.textContent = label; s.append(o); }
    s.value = value;
    s.addEventListener("change", () => this.#editor.edit(() => set(s.value)));
    return s;
  }

  /** The owner's words of one thing in both languages, the page's first; empty in both is none. */
  #words(box: HTMLElement, label: string, get: () => Words | undefined, set: (w: Words | undefined) => void, area: boolean): void {
    const e = this.#editor;
    for (const locale of e.languages()) {
      const input = document.createElement(area ? "textarea" : "input");
      input.value = get()?.[locale] ?? "";
      input.addEventListener("change", () => e.edit(() => {
        const next = { ...(get() ?? { enGB: "", deDE: "" }), [locale]: input.value.trim() } as Words;
        set(CLIENT_LOCALES.every((other) => !next[other]) ? undefined : next);
      }));
      this.#missing(this.#field(box, `${label} (${e.l.languages[locale]})`, input), get(), locale);
    }
  }

  /** A pair of name inputs (both languages, the page's first) with the missing flags under them. */
  #names(box: HTMLElement, label: string, owner: { label?: Words }): void {
    const e = this.#editor;
    const pair = document.createElement("div"); pair.className = "pair";
    for (const locale of e.languages()) {
      const input = document.createElement("input"); input.type = "text";
      input.placeholder = e.l.languages[locale];
      input.value = owner.label?.[locale] ?? "";
      input.addEventListener("change", () => e.edit(() => { owner.label = { ...(owner.label ?? { enGB: "", deDE: "" }), [locale]: input.value.trim() } as Words; }));
      pair.append(input);
    }
    const f = this.#field(box, label, pair);
    for (const locale of CLIENT_LOCALES) this.#missing(f, owner.label, locale);
  }

  #renderOrder(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    box.innerHTML = "";
    if (e.rule) { this.#renderRule(box); return; }
    const phase = e.phase();
    if (!phase) return;
    const head = document.createElement("div");
    head.className = "why";
    head.innerHTML = `<b></b> · <span></span>`;
    head.querySelector("b")!.textContent = e.slotLabel(e.slot);
    head.querySelector("span")!.textContent = e.stageLabel(phase.id);
    box.append(head);
    const field = (label: string, input: HTMLElement) => this.#field(box, label, input);
    const number = (value: number | undefined, set: (v: number | undefined) => void, step = 0.1) => this.#number(value, set, step);
    const select = (options: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => this.#select(options, value, set);

    if (phase.when === "storm-soon" || phase.when === "pull") field(l.lead, number(phase.lead, (v) => { if (v === undefined) delete phase.lead; else phase.lead = v; }, 1));

    const place = phase.places[e.slot];
    const modeOptions: [string, string][] = [["", `— ${l.noOrder}`], ...MODES.map((m): [string, string] => [m, l.modes[m]])];
    field(l.mode, select(modeOptions, place?.mode ?? "", (v) => {
      if (!v) { delete phase.places[e.slot]; return; }
      const next: Placement = { mode: v as Placement["mode"] };
      if (place?.notes) next.notes = place.notes;
      if (v === "fixed") next.at = [e.book.middle[0], e.book.middle[1]];
      if (v === "boss") { next.distance = 5; next.angle = 180; }
      if (v === "same") next.as = e.book.slots.find((s) => s.id !== e.slot)?.id ?? e.slot;
      if (v === "same-phase") next.phase = e.book.phases.find((p) => p.id !== phase.id)?.id ?? phase.id;
      if (v === "spread") { next.center = "boss"; next.distance = 0; next.angle = 0; next.radius = 8; }
      phase.places[e.slot] = next;
    }));
    if (!place) return;

    if (place.mode === "fixed") {
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(number(place.at?.[0], (v) => { place.at = [v ?? 0, place.at?.[1] ?? 0]; }), number(place.at?.[1], (v) => { place.at = [place.at?.[0] ?? 0, v ?? 0]; }));
      field("x · y", pair);
    }
    if (place.mode === "spread") {
      field(l.center, select([["boss", l.centerBoss], ["point", l.centerPoint]], place.center ?? "point", (v) => { place.center = v as "boss" | "point"; }));
      field(l.radius, number(place.radius, (v) => { place.radius = v ?? 0; }));
    }
    if (place.mode === "boss" || (place.mode === "spread" && place.center === "boss")) {
      field(l.distance, number(place.distance, (v) => { place.distance = v ?? 0; }));
      field(l.angle, number(place.angle, (v) => { place.angle = v ?? 0; }, 1));
    }
    if (place.mode === "same") field(l.as, select(e.book.slots.filter((s) => s.id !== e.slot).map((s): [string, string] => [s.id, e.slotLabel(s.id)]), place.as ?? "", (v) => { place.as = v; }));
    if (place.mode === "same-phase") field(l.phase, select(e.book.phases.filter((p) => p.id !== phase.id).map((p): [string, string] => [p.id, e.stageLabel(p.id)]), place.phase ?? "", (v) => { place.phase = v; }));
    if (place.mode !== "same" && place.mode !== "same-phase") field(l.tolerance, number(place.tolerance, (v) => { if (!v) delete place.tolerance; else place.tolerance = v; }));

    const hold = document.createElement("label");
    const check = document.createElement("input"); check.type = "checkbox"; check.checked = !!place.holdBoss;
    check.addEventListener("change", () => e.edit(() => { if (check.checked) place.holdBoss = true; else { delete place.holdBoss; delete place.holdOff; } }));
    hold.append(check, ` ${l.holdBoss}`);
    box.append(hold);
    if (place.holdBoss) field(l.holdOff, number(place.holdOff ?? 10, (v) => { place.holdOff = v ?? 10; }, 1));
    field(l.react, select([["", l.reactNone], ["disengage", l.reactDisengage]], place.react ?? "", (v) => { if (v) { place.react = v; place.reactDistance ??= 10; } else { delete place.react; delete place.reactDistance; } }));

    this.#words(box, l.notes, () => place.notes, (w) => { if (w) place.notes = w; else delete place.notes; }, true);
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot) this.#names(box, l.slotName, slot);
    this.#names(box, l.stageName, phase);

    this.#hint(box, phase.when, place.mode);
    const why = document.createElement("div");
    why.className = "whys";
    box.append(why);
    this.renderWhy();
  }

  /** What dragging does for this order, and the entrance's numbers where an order hangs on it. */
  #hint(box: HTMLElement, when: string, mode: Placement["mode"]): void {
    const e = this.#editor, l = e.l;
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = e.handle(e.frame).handle ? l.drag
      : mode === "pull" ? l.pullHint
      : mode === "stay" ? (when === "countdown" ? `${l.stayHint} ${l.gateHint}` : l.stayHint)
      : l.noHandle;
    box.append(hint);
    if (mode === "pull" || (mode === "stay" && when === "countdown")) {
      const at = e.entrance();
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(
        this.#number(at.x, (v) => { e.book.entrance = [v ?? at.x, e.entrance().y]; }),
        this.#number(at.y, (v) => { e.book.entrance = [e.entrance().x, v ?? at.y]; }),
      );
      this.#field(box, `${l.entrance} x · y`, pair);
    }
  }

  /** A mechanic rule: what it does, its slots, its difficulty, its name and the note for the player. */
  #renderRule(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    const rule = e.book.mechanics?.find((m) => m.id === e.rule);
    if (!rule) return;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>"; head.querySelector("b")!.textContent = e.ruleLabel(rule.id);
    box.append(head);
    const what = document.createElement("div"); what.className = "hint";
    what.textContent = (l.ruleKinds[rule.kind] ?? rule.kind).replace("{spike}", e.names.boneSpike);
    box.append(what);
    const slots = document.createElement("div"); slots.className = "checks-list";
    for (const slot of e.book.slots) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = rule.slots.includes(slot.id);
      check.addEventListener("change", () => e.edit(() => { rule.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? check.checked : rule.slots.includes(id))); }));
      label.append(check, ` ${e.slotLabel(slot.id)}`);
      slots.append(label);
    }
    this.#field(box, l.ruleSlots, slots);
    this.#field(box, l.ruleDifficulty, this.#select([["", l.bothDifficulties], ["normal", l.normalOnly], ["heroic", l.heroicOnly]], rule.difficulty ?? "",
      (v) => { if (v) rule.difficulty = v as "normal" | "heroic"; else delete rule.difficulty; }));
    this.#words(box, l.ruleName, () => rule.label, (w) => { if (w) rule.label = w; else delete rule.label; }, false);
    this.#words(box, l.notes, () => rule.notes, (w) => { if (w) rule.notes = w; else delete rule.notes; }, true);
  }

  /** What the director told the selected slot's bots at this moment, and why. */
  renderWhy(): void {
    const e = this.#editor;
    const box = this.#order.querySelector(".whys");
    if (!box) return;
    const frame = e.frame;
    box.innerHTML = "";
    if (!frame) return;
    for (const u of frame.units.filter((x) => x.slot === e.slot && x.kind === "player")) {
      const order = frame.orders[u.id];
      const line = document.createElement("div");
      line.className = "why";
      const off = order ? Math.hypot(order.x - u.x, order.y - u.y) : 0;
      line.textContent = `${e.l.why} · ${u.name}: ${order ? `${whyText(e.l, order.why, { coldflame: e.names.coldflame, spike: e.names.boneSpike, rule: (id) => e.ruleLabel(id) })} (${e.num(off, 1, true)} ${e.l.yd})` : "—"}`;
      box.append(line);
    }
  }

  renderChecks(): void {
    const e = this.#editor, l = e.l, n = e.names;
    const box = this.#checks;
    const s = e.recording?.summary;
    box.innerHTML = "";
    if (!s) return;
    const row = (label: string, value: string, bad = false) => {
      const d = document.createElement("div"); d.className = `check${bad ? " bad" : ""}`;
      const a = document.createElement("span"); a.textContent = label;
      const b = document.createElement("span"); b.textContent = value;
      d.append(a, b); box.append(d);
    };
    const slot = (id: string | null) => (id ? e.slotLabel(id) : "?");
    if (e.start === "pull") row(`${n.boneStorm}: ${l.stormAt}`, s.storm === null ? l.none : `${e.num(s.storm / 1000, 1, true)} s`);
    row(`${n.boneStorm}: ${l.charges}`, s.charges.length ? s.charges.slice(0, 4).map((c) => `${c.name} (${slot(c.slot)})`).join(" → ") : l.none);
    if (e.difficulty.endsWith("h")) row(l.disengages, String(s.disengages));
    if (e.start === "pull") row(l.bossOff, `${e.num(s.bossOff, 1, true)} ${l.yd}`, s.bossOff > 12);
    row(`${n.coldflame}: ${l.stackFlame}`, String(s.stackFlame), s.stackFlame > 0);
    row(l.deaths, s.deaths.length ? s.deaths.join(", ") : l.none, s.deaths.length > 0);
    row(`${n.boneSpike}: ${l.killed}`, String(s.spikesKilled));
    row(l.bossHp, `${e.num(s.bossHp, 0)} %`);
    const batch = document.createElement("button");
    batch.textContent = e.batch === "running" ? l.batchRunning : l.batch;
    batch.disabled = e.batch === "running";
    batch.style.marginTop = "10px";
    batch.addEventListener("click", () => e.runBatch());
    box.append(batch);
    if (e.batch && e.batch !== "running") {
      const d = document.createElement("div"); d.className = "hint"; d.textContent = e.batch; box.append(d);
    }
  }
}
```

- [ ] **Step 3: Checkpoint**

Run: `npx tsc --noEmit -p .`
Expected: still only the `set` error.

### Task 8: The page as state and composition

**Files:**
- Rewrite: `src/tactics/TacticsPage.ts`
- Modify: `src/tactics/main.ts` (the import of `PageData`/`GameNames` if any; `TacticsPage` stays the default entry)

- [ ] **Step 1: Rewrite `TacticsPage.ts`**

```ts
// src/tactics/TacticsPage.ts
// The tactics editor's workspace (docs/TRAINING-DESIGN.md §4.2): stages, groups and rules on the left
// (Lists), the map in the middle (a MapSurface), the order, texts and results on the right
// (Inspector), the timeline below (Timeline), the top bar (TopBar). This page holds the state: the
// plan with undo and saving, the run (every change simulates the fight again in the engine,
// src/engine/recording.ts), the selection and the timeline's moment. The parts render from it.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import { entranceOf, type Phase, type Placement, type Playbook, type Words } from "../engine/playbook.ts";
import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import { simulate, type Frame, type Recording, type Summary } from "../engine/recording.ts";
import { MARROWGAR } from "../engine/bosses/marrowgar.ts";
import { angleTo, dist, offset } from "../engine/geometry.ts";
import { MapCanvas } from "./MapCanvas.ts";
import type { MapPoint, MapSurface } from "./MapSurface.ts";
import type { Icons } from "./Icons.ts";
import { formatNumber, type Labels } from "./labels.ts";
import { LENGTH, type Editor, type GameNames, type PageData } from "./Editor.ts";
import { degrees, round1 } from "./editing.ts";
import { CSS } from "./styles.ts";
import { TopBar } from "./TopBar.ts";
import { Lists } from "./Lists.ts";
import { Inspector } from "./Inspector.ts";
import { Timeline } from "./Timeline.ts";

export type { GameNames, PageData } from "./Editor.ts";

const ROOM_KEY = "wotlk-tactics.room";

export class TacticsPage implements Editor {
  readonly locale: ClientLocale;
  readonly l: Labels;
  readonly names: GameNames;
  readonly #data: PageData;
  #book: Playbook;
  readonly #history: string[] = [];
  #saved: string;
  #difficulty: World["difficulty"];
  #start: Start;
  #seed: number;
  #recording: Recording | null = null;
  #simMs = 0;
  #t = 0;
  #stage: string;
  #slot: string;
  #rule: string | null = null;
  #playing = false;
  #lastTick = 0;
  #resimTimer: number | undefined;
  #saveStatus = "";
  #dragStarted = false;
  #icons: Icons | undefined;
  #batch: string | null = null;

  readonly #map: MapSurface;
  readonly #top: TopBar;
  readonly #lists: Lists;
  readonly #inspector: Inspector;
  readonly #timeline: Timeline;

  constructor(root: HTMLElement, data: PageData) {
    this.#data = data;
    this.locale = data.locale;
    this.l = data.labels;
    this.names = data.names;
    this.#book = structuredClone(data.book);
    this.#saved = JSON.stringify(this.#book);
    this.#difficulty = data.initial.difficulty;
    this.#start = data.initial.start;
    this.#seed = data.initial.seed;
    this.#stage = this.#book.phases.find((p) => p.when === "normal")?.id ?? this.#book.phases[0]!.id;
    this.#slot = this.#book.slots[0]!.id;

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const page = document.createElement("div");
    page.id = "tactics";
    page.innerHTML = `
      <div class="top"></div>
      <div class="body">
        <aside class="left"></aside>
        <main><canvas class="room"></canvas><canvas class="map"></canvas><label class="room-toggle" hidden><input type="checkbox" checked> <span></span></label></main>
        <aside class="right"></aside>
      </div>
      <div class="bottom"></div>`;
    root.append(page);
    const l = this.l;
    this.#top = new TopBar(page.querySelector(".top")!, this);
    this.#lists = new Lists(page.querySelector("aside.left")!, this);
    this.#inspector = new Inspector(page.querySelector("aside.right")!, this);
    this.#timeline = new Timeline(page.querySelector(".bottom")!, this);

    const map = new MapCanvas(page.querySelector(".map") as HTMLCanvasElement, {
      middle: { x: this.#book.middle[0], y: this.#book.middle[1] },
      entranceLabel: l.entrance,
      gateX: MARROWGAR.gateX,
      slotColor: (slot) => this.#book.slots.find((s) => s.id === slot)?.color ?? "#888",
    });
    this.#map = map;
    // Open on his room (the bait and hunter spots lie within about 40 yd of his spot) and the
    // entrance; the raid's rows stand up to 5 yd behind it.
    const [mx, my] = this.#book.middle;
    const gate = this.entrance(), away = angleTo({ x: mx, y: my }, gate);
    map.fit([{ x: mx - 42, y: my - 42 }, { x: mx + 42, y: my + 42 }, gate, offset(gate, away, 8)]);
    // The room under the map, once the hall has loaded; until then (or without WebGL2) the map is plain.
    if (data.room) {
      const canvas = page.querySelector(".room") as HTMLCanvasElement;
      const toggle = page.querySelector(".room-toggle") as HTMLLabelElement;
      const box = toggle.querySelector("input")!;
      toggle.querySelector("span")!.textContent = l.showRoom;
      // The switch is remembered in this browser; a blocked store keeps the room on.
      try { box.checked = localStorage.getItem(ROOM_KEY) !== "0"; } catch { /* default */ }
      canvas.hidden = !box.checked;
      box.addEventListener("change", () => {
        canvas.hidden = !box.checked;
        try { localStorage.setItem(ROOM_KEY, box.checked ? "1" : "0"); } catch { /* not remembered */ }
      });
      void data.room(canvas).then((show) => {
        toggle.hidden = false;
        map.onView = show;
        map.draw();
      }, (error: unknown) => console.error("the room", error));
    }
    if (data.selection) void data.selection.then((radii) => { this.#map.selection = radii; this.#map.draw(); }, (error: unknown) => console.error("the selection circles", error));
    if (data.icons) void data.icons.then((icons) => { this.#icons = icons; this.#map.icons = icons; this.#render(); }, (error: unknown) => console.error("the icons", error));
    this.#map.onPick = (slot) => this.selectSlot(slot);
    this.#map.onDrag = (to, done, grip) => (grip === "entrance" ? this.#dragEntrance(to, done) : this.#drag(to, done));

    window.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "z") { event.preventDefault(); this.undo(); }
      if ((event.ctrlKey || event.metaKey) && event.key === "s") { event.preventDefault(); this.save(); }
    });
    window.addEventListener("beforeunload", (event) => { if (this.dirty) event.preventDefault(); });
    const tick = (now: number) => {
      if (this.#playing && this.#recording) {
        this.#t = Math.min(this.#recording.seconds * 1000, this.#t + (now - this.#lastTick));
        if (this.#t >= this.#recording.seconds * 1000) { this.#playing = false; this.#top.render(); }
        this.#showMoment();
      }
      this.#lastTick = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.#simulate();
    this.#render();
  }

  // ---- Editor: state ----
  get book(): Playbook { return this.#book; }
  get recording(): Recording | null { return this.#recording; }
  get frame(): Frame | null {
    const r = this.#recording;
    if (!r) return null;
    const i = Math.max(0, Math.min(r.frames.length - 1, Math.round(this.#t / (r.frames[1]?.t ?? 250))));
    return r.frames[i] ?? null;
  }
  get t(): number { return this.#t; }
  get playing(): boolean { return this.#playing; }
  get difficulty(): World["difficulty"] { return this.#difficulty; }
  get start(): Start { return this.#start; }
  get seed(): number { return this.#seed; }
  get stage(): string { return this.#stage; }
  get slot(): string { return this.#slot; }
  get rule(): string | null { return this.#rule; }
  get icons(): Icons | undefined { return this.#icons; }
  get canUndo(): boolean { return this.#history.length > 0; }
  get dirty(): boolean { return JSON.stringify(this.#book) !== this.#saved; }
  get saveStatus(): string { return this.#saveStatus; }
  get simMs(): number { return this.#simMs; }
  get batch(): string | null { return this.#batch; }

  // ---- Editor: actions ----
  edit(apply: () => void): void { this.#remember(); apply(); this.#changed(true); }

  setRun(change: Partial<{ difficulty: World["difficulty"]; start: Start; seed: number }>): void {
    if (change.difficulty) this.#difficulty = change.difficulty;
    if (change.start && change.start !== this.#start) { this.#start = change.start; this.#t = 0; }
    if (change.seed !== undefined) this.#seed = change.seed;
    this.#changed(true);
  }

  selectStage(id: string): void {
    const phase = this.phase(id);
    if (!phase) return;
    this.#stage = id;
    this.#rule = null;
    // Jump to the first moment the stage holds in this run. The pull's stages hold only in a run
    // that starts with the pull, so a later start switches to it.
    let first = this.#recording?.frames.find((f) => f.stage === id);
    if (!first && (phase.when === "countdown" || phase.when === "pull") && this.#start !== "pull") {
      this.#start = "pull";
      this.#simulate();
      first = this.#recording?.frames.find((f) => f.stage === id);
    }
    if (first) this.#t = first.t;
    this.#render();
  }

  selectSlot(id: string): void { this.#slot = id; this.#rule = null; this.#render(); }
  selectRule(id: string): void { this.#rule = id; this.#render(); }

  seek(t: number): void {
    this.#t = t;
    this.#playing = false;
    this.#showMoment();
    this.#top.render();
  }

  togglePlay(): void {
    this.#playing = !this.#playing;
    this.#lastTick = performance.now();
    this.#render();
  }

  undo(): void {
    const last = this.#history.pop();
    if (!last) return;
    this.#book = JSON.parse(last) as Playbook;
    this.#changed(true);
  }

  save(): void {
    void this.#data.save(this.#book).then(() => {
      this.#saved = JSON.stringify(this.#book);
      this.#saveStatus = this.l.saved;
    }, (error: unknown) => {
      this.#saveStatus = `${this.l.saveFailed}: ${String(error)}`;
    }).then(() => this.#render());
  }

  /** Ten seeds of the same start, one after the other without freezing the page. */
  runBatch(): void {
    const l = this.l;
    const results: Summary[] = [];
    this.#batch = "running";
    this.#inspector.renderChecks();
    const book = structuredClone(this.#book);
    const next = () => {
      if (results.length === 10) {
        const firsts = new Map<string, number>();
        for (const r of results) { const c = r.charges[0]; const key = c ? this.slotLabel(c.slot ?? "?") : l.none; firsts.set(key, (firsts.get(key) ?? 0) + 1); }
        const deaths = results.reduce((a, r) => a + r.deaths.length, 0);
        const flame = results.reduce((a, r) => a + r.stackFlame, 0);
        this.#batch = `${l.batchResult}: ${l.firstCharge} ${[...firsts].map(([k, v]) => `${k} ${v}×`).join(", ")} · ${l.deaths} ${deaths} · ${this.names.coldflame} ${flame}`;
        this.#inspector.renderChecks();
        return;
      }
      results.push(simulate({ playbook: book, seed: this.#seed + results.length + 1, start: this.#start, difficulty: this.#difficulty, seconds: LENGTH[this.#start], every: 1000 }).summary);
      window.setTimeout(next, 0);
    };
    window.setTimeout(next, 0);
  }

  playInTraining(): void {
    const q = new URLSearchParams({ locale: this.locale, start: this.#start, mode: this.#difficulty, seed: String(this.#seed), watch: "1" });
    window.open(`/training.html?${q.toString()}`, "_blank");
  }

  // ---- Editor: reading the plan ----
  phase(id = this.#stage): Phase | undefined { return this.#book.phases.find((p) => p.id === id); }

  fits(phase: Phase): boolean {
    const heroic = this.#difficulty.endsWith("h");
    return !phase.difficulty || (phase.difficulty === "heroic") === heroic;
  }

  place(): Placement | undefined { return this.phase()?.places[this.#slot]; }

  handle(frame: Frame | null): { handle: MapPoint | null; anchor: MapPoint | null } {
    const place = this.place();
    const boss = frame?.units[0];
    if (!place || !frame || !boss) return { handle: null, anchor: null };
    const middle = { x: this.#book.middle[0], y: this.#book.middle[1] };
    const relative = (p: Placement) => offset(boss, frame.bossFrame + ((p.angle ?? 0) * Math.PI) / 180, p.distance ?? 0);
    if (place.mode === "fixed") return { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    if (place.mode === "boss") return { handle: relative(place), anchor: boss };
    if (place.mode === "spread") return place.center === "boss" ? { handle: relative(place), anchor: boss } : { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    return { handle: null, anchor: null };
  }

  entrance(): MapPoint { return entranceOf(this.#book); }

  num(value: number, digits = 1, fixed = false): string { return formatNumber(this.l, value, digits, fixed); }
  #words(words: Words | undefined): string | undefined { return words?.[this.locale]; }
  stageLabel(id: string): string { return this.#words(this.phase(id)?.label) ?? id; }
  slotLabel(id: string): string { return this.#words(this.#book.slots.find((s) => s.id === id)?.label) ?? id; }
  ruleLabel(id: string): string { return this.#words(this.#book.mechanics?.find((m) => m.id === id)?.label) ?? id; }
  languages(): ClientLocale[] { return [this.locale, ...CLIENT_LOCALES.filter((other) => other !== this.locale)]; }

  // ---- inside ----
  /** Before a change: the plan as it was, for undo. */
  #remember(): void {
    this.#history.push(JSON.stringify(this.#book));
    if (this.#history.length > 200) this.#history.shift();
  }

  #changed(now = false): void {
    window.clearTimeout(this.#resimTimer);
    if (now) { this.#simulate(); this.#render(); return; }
    this.#resimTimer = window.setTimeout(() => { this.#simulate(); this.#render(); }, 60);
    this.#render();
  }

  #simulate(): void {
    const t0 = performance.now();
    this.#recording = simulate({ playbook: this.#book, seed: this.#seed, start: this.#start, difficulty: this.#difficulty, seconds: LENGTH[this.#start] });
    this.#simMs = performance.now() - t0;
    this.#t = Math.min(this.#t, this.#recording.seconds * 1000);
    this.#batch = null;
  }

  #drag(to: MapPoint, done: boolean): void {
    const place = this.place();
    const frame = this.frame;
    const boss = frame?.units[0];
    if (!place || !frame || !boss) return;
    if (!this.#dragStarted) { this.#remember(); this.#dragStarted = true; }
    if (place.mode === "fixed" || (place.mode === "spread" && place.center !== "boss")) place.at = [round1(to.x), round1(to.y)];
    else {
      place.distance = round1(dist(boss, to));
      place.angle = degrees(angleTo(boss, to) - frame.bossFrame);
    }
    if (done) this.#dragStarted = false;
    this.#changed(done);
  }

  /** The entrance: where the raid waits before the pull, and the line the pull spot lies on. */
  #dragEntrance(to: MapPoint, done: boolean): void {
    if (!this.#dragStarted) { this.#remember(); this.#dragStarted = true; }
    this.#book.entrance = [round1(to.x), round1(to.y)];
    if (done) this.#dragStarted = false;
    this.#changed(done);
  }

  /** The map, the timeline, the active stage and the selected group's reasons at the current moment. */
  #showMoment(): void {
    const frame = this.frame;
    this.#map.show({
      recording: this.#recording, t: this.#t, frame, playing: this.#playing, selectedSlot: this.#slot,
      ...this.handle(frame), entrance: this.entrance(), pullLine: this.place()?.mode === "pull",
    });
    this.#timeline.draw();
    this.#lists.markActive();
    this.#inspector.renderWhy();
  }

  #render(): void {
    this.#top.render();
    this.#lists.render();
    this.#inspector.render();
    this.#showMoment();
  }
}
```

- [ ] **Step 2: Check `main.ts` still compiles**

Run: `npx tsc --noEmit -p .`
Expected: no output. (`main.ts` imports `TacticsPage`; `PageData`/`GameNames` are re-exported from `TacticsPage.ts`.)

- [ ] **Step 3: Run all tests**

Run: `npm test`
Expected: all pass (as before plus the 6 new ones), 2 skipped.

- [ ] **Step 4: Check in the browser that nothing changed**

Open `http://localhost:5174/tactics.html?locale=deDE`, wait about 8 s, and compare with before:
- the stages, groups and rules lists with icons; clicking a stage jumps the timeline; clicking a group selects it;
- dragging the main tank's ring and the entrance; Ctrl+Z undoes; Save enables when dirty;
- Play runs the moment, the active stage's dot moves, the why lines change;
- difficulty, start and seed buttons re-simulate; "10 Seeds testen" gives a result line;
- the room switch and the training button work.
Run `mcp__Claude_Browser__read_console_messages` with `onlyErrors: true`: expected no new errors (404s for absent client files existed before).

- [ ] **Step 5: Checkpoint**

Report step 1 to the owner as done once the browser check passed (no commit unless asked).

---

## Step 2: the four places

### Task 9: New labels

**Files:**
- Modify: `src/tactics/labels.ts` (enGB block and deDE block)
- Modify: `docs/BROWSER-TEXT.md` (the `src/tactics/labels.ts` row)

- [ ] **Step 1: Replace `play3d` and add the new words**

In the enGB block replace `  play3d: "Watch in 3D",` with:

```ts
  playInTraining: "Play in training",
  tabOrder: "Order",
  tabTexts: "Texts",
  tabResults: "Results",
  onlyHeroic: "Heroic only",
  onlyNormal: "Normal only",
```

In the deDE block replace `  play3d: "In 3D ansehen",` with:

```ts
  playInTraining: "Im Training spielen",
  tabOrder: "Anweisung",
  tabTexts: "Texte",
  tabResults: "Ergebnis",
  onlyHeroic: "Nur heroisch",
  onlyNormal: "Nur normal",
```

In `src/tactics/TopBar.ts` replace `this.#training.textContent = l.play3d;` with `this.#training.textContent = l.playInTraining;`.

- [ ] **Step 2: Name them in the text register**

In `docs/BROWSER-TEXT.md`, in the `src/tactics/labels.ts` row, after `` `Show the room` / `Raum anzeigen` `` add:
`` , `Play in training` / `Im Training spielen`, the right panel's tabs `Order` / `Anweisung`, `Texts` / `Texte`, `Results` / `Ergebnis`, and the collapsed stage sections `Heroic only` / `Nur heroisch`, `Normal only` / `Nur normal` ``.

- [ ] **Step 3: Check that both locales still have the same labels**

Run: `node --test tests/tactics-labels.test.ts`
Expected: PASS (the test compares the two locales' keys).
Run: `npx tsc --noEmit -p .`
Expected: no output.

### Task 10: Top bar in one row, and play in training

**Files:**
- Modify: `src/tactics/styles.ts` (the `.top`, `.status` rules)
- Modify: `src/tactics/TopBar.ts` (the order of the elements)
- Modify: `src/tactics/TacticsPage.ts` (`playInTraining`)

- [ ] **Step 1: The order: title, difficulty, start, seed | status, undo, save, training**

In `TopBar.ts` replace the `root.innerHTML = …` assignment with:

```ts
    root.innerHTML = `<h1></h1><div class="group difficulty"></div><div class="group start"></div>
      <label class="seed"><span></span> <input type="number" style="width: 70px"></label>
      <span class="status"></span><button class="undo"></button><button class="save primary"></button><button class="training"></button>`;
```

- [ ] **Step 2: One row, the status small and the first to go**

In `styles.ts` replace the `.top` rule and the two `.status` rules with:

```css
#tactics .top { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #131820; border-bottom: 1px solid #262e3a; flex-wrap: nowrap; white-space: nowrap; }
#tactics .status { margin-left: auto; color: #7d8794; font-size: 11px; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
#tactics .status.dirty { color: #ffcc55; }
@media (max-width: 1279px) { #tactics .status { display: none; } }
```

- [ ] **Step 3: The training page plays the selected group**

In `TacticsPage.ts` replace the body of `playInTraining()` with:

```ts
    // The training page: the same start, difficulty and seed, the selected group played by the owner
    // (training/main.ts reads `slot`; without `watch` it is played, not watched).
    const q = new URLSearchParams({ locale: this.locale, start: this.#start, mode: this.#difficulty, seed: String(this.#seed), slot: this.#slot });
    window.open(`/training.html?${q.toString()}`, "_blank");
```

- [ ] **Step 4: Check in the browser**

Run: `npx tsc --noEmit -p .` (expected: no output). Then open the editor in deDE and enGB:
- at the pane's width and at 1280 px (`mcp__Claude_Browser__resize_window` with width 1280, height 800), the top bar is one row;
- under 1280 px the status hides;
- "Im Training spielen" is disabled with "Erst speichern" while unsaved, and opens `training.html?…&slot=<group>` when saved.
Reset the window with `preset: "desktop"` afterwards.

### Task 11: The timeline

**Files:**
- Modify: `src/tactics/Timeline.ts` (constructor markup, `draw`)
- Modify: `src/tactics/styles.ts` (the `.bottom` rules)

- [ ] **Step 1: The markup: a head line over the bar**

In `Timeline.ts` replace the `root.innerHTML = …` line with:

```ts
    root.innerHTML = `<div class="tl-head"><button class="playpause"></button><span class="time"></span></div><canvas class="timeline"></canvas>`;
```

- [ ] **Step 2: The styles**

In `styles.ts` replace the `.bottom`, `.bottom canvas` and `.time` rules with:

```css
#tactics .bottom { display: grid; grid-template-rows: auto auto; gap: 4px; padding: 6px 12px 8px; background: #131820; border-top: 1px solid #262e3a; }
#tactics .tl-head { display: flex; align-items: center; gap: 12px; }
#tactics .bottom canvas { width: 100%; height: 64px; display: block; cursor: pointer; border-radius: 4px; }
#tactics .time { font-variant-numeric: tabular-nums; color: #c9d2dc; }
```

- [ ] **Step 3: The drawing: full-width bands, seconds on the bar, one marker row with shapes**

In `Timeline.ts` replace everything in `draw()` from `const g = c.getContext("2d")!;` to the end of the method with:

```ts
    const g = c.getContext("2d")!;
    g.fillStyle = "#0b0e13"; g.fillRect(0, 0, w, h);
    if (!r) return;
    const total = r.seconds * 1000;
    const x = (t: number) => (t / total) * w;
    const px = (n: number) => n * ratio;
    // The stages: bands over the full run; a moment without a stage is neutral grey.
    const band = px(30);
    for (const b of stageBands(r.frames, total)) {
      const index = e.book.phases.findIndex((p) => p.id === b.stage);
      g.fillStyle = index < 0 ? "#2b323c" : stageColor(index);
      g.globalAlpha = b.stage === e.stage ? 1 : 0.6;
      g.fillRect(x(b.from), 0, Math.max(1, x(b.to - b.from)), band);
      g.globalAlpha = 1;
    }
    // The fight's seconds on the bar: a thin line and the number, light on the bands.
    g.font = `bold ${px(10)}px system-ui, sans-serif`;
    for (const s of secondMarks(zero, total)) {
      const at = x(s * 1000 + zero);
      g.fillStyle = "rgba(0, 0, 0, 0.45)"; g.fillRect(at, 0, px(1), band);
      g.fillStyle = "#000"; g.fillText(`${s}`, at + px(3), px(12));
      g.fillStyle = "#f2f5f8"; g.fillText(`${s}`, at + px(2), px(11));
    }
    // One row of marks under the bar: his casts (Bone Storm red, the spikes their icon), the
    // charges (red ticks), players' deaths (a white cross).
    const row = band + px(4), rowH = h - row - px(2);
    const spike = e.icons?.spell("spike");
    for (const ev of r.events) {
      if (ev.e === "cast" && ev.unit === 0) {
        if (ev.spell === MARROWGAR.spells.boneStorm) { g.fillStyle = "#ff6b6b"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
        else if (spike) Icons.draw(g, spike, x(ev.t) + px(7), row + rowH / 2, Math.min(rowH, px(16)));
        else { g.fillStyle = "#e8d8a8"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
      }
      if (ev.e === "move" && ev.unit === 0 && ev.speed === 25) { g.fillStyle = "#ff3b3b"; g.fillRect(x(ev.t) - px(1), row + px(7), px(2), rowH - px(7)); }
      if (ev.e === "death" && r.frames[0]!.units.find((u) => u.id === ev.unit)?.kind === "player") {
        g.font = `bold ${px(13)}px system-ui, sans-serif`; g.fillStyle = "#fff"; g.fillText("✝", x(ev.t) - px(4), h - px(4));
      }
    }
    // The cursor over everything.
    g.fillStyle = "#ffd200"; g.fillRect(x(e.t) - px(1), 0, px(2), h);
```

and add `import { Icons } from "./Icons.ts";` to the imports.

- [ ] **Step 4: Check in the browser**

Run: `npx tsc --noEmit -p .` (expected: no output). In the editor (deDE, start Knochensturm, then Pull, then 10 Spieler (Heroisch)):
- the bands reach the right edge; a stretch without a stage is grey, not near-black;
- the seconds read on the bar; Bone Storm a red bar, charges red ticks, spikes their icon, deaths a cross;
- the head line shows Play, the time and the stage; scrubbing and Play work.

### Task 12: The right panel in three tabs

**Files:**
- Modify: `src/tactics/Inspector.ts`
- Modify: `src/tactics/styles.ts` (append tab rules)

- [ ] **Step 1: Tabs in the markup, the choice remembered**

In `Inspector.ts`, add under the imports:

```ts
import { textsMissing } from "./editing.ts";

type Tab = "order" | "texts" | "results";
const TAB_KEY = "wotlk-tactics.tab";
```

(merge `textsMissing` into the existing `import { halfMissing } from "./editing.ts";` line). Replace the fields and constructor:

```ts
  readonly #editor: Editor;
  readonly #tabs: HTMLElement;
  readonly #body: HTMLElement;
  #tab: Tab = "order";

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    const l = editor.l;
    root.innerHTML = `<div class="tabs"><button data-tab="order"></button><button data-tab="texts"></button><button data-tab="results"></button></div><div class="tab-body"></div>`;
    this.#tabs = root.querySelector(".tabs")!;
    this.#body = root.querySelector(".tab-body")!;
    const names: Record<Tab, string> = { order: l.tabOrder, texts: l.tabTexts, results: l.tabResults };
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      const tab = button.dataset["tab"] as Tab;
      button.textContent = names[tab];
      button.addEventListener("click", () => {
        this.#tab = tab;
        try { localStorage.setItem(TAB_KEY, tab); } catch { /* not remembered */ }
        this.render();
      });
    }
    // The tab chosen last in this browser; a blocked store opens on the order.
    try { const saved = localStorage.getItem(TAB_KEY); if (saved === "order" || saved === "texts" || saved === "results") this.#tab = saved; } catch { /* default */ }
  }

  render(): void {
    const e = this.#editor;
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset["tab"] === this.#tab));
      // The texts tab is marked while any text it shows lacks a language.
      if (button.dataset["tab"] === "texts") button.classList.toggle("missing-dot", textsMissing(e.book, e.stage, e.slot, e.rule));
    }
    const box = this.#body;
    box.innerHTML = "";
    if (this.#tab === "order") this.#renderOrder(box);
    else if (this.#tab === "texts") this.#renderTexts(box);
    else this.renderChecks();
  }
```

- [ ] **Step 2: Split order and texts**

In `#renderOrder`, delete these lines (they move to the texts tab):

```ts
    this.#words(box, l.notes, () => place.notes, (w) => { if (w) place.notes = w; else delete place.notes; }, true);
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot) this.#names(box, l.slotName, slot);
    this.#names(box, l.stageName, phase);
```

and remove its first line `box.innerHTML = "";` (render clears the body). In `#renderRule`, delete the two `this.#words(…)` lines at its end (they move too).

Add the texts tab:

```ts
  /** The owner's texts: the player's note and the names, or the rule's name and note, in both languages. */
  #renderTexts(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    if (e.rule) {
      const rule = e.book.mechanics?.find((m) => m.id === e.rule);
      if (!rule) return;
      this.#words(box, l.ruleName, () => rule.label, (w) => { if (w) rule.label = w; else delete rule.label; }, false);
      this.#words(box, l.notes, () => rule.notes, (w) => { if (w) rule.notes = w; else delete rule.notes; }, true);
      return;
    }
    const phase = e.phase();
    if (!phase) return;
    const head = document.createElement("div");
    head.className = "why";
    head.innerHTML = `<b></b> · <span></span>`;
    head.querySelector("b")!.textContent = e.slotLabel(e.slot);
    head.querySelector("span")!.textContent = e.stageLabel(phase.id);
    box.append(head);
    const place = phase.places[e.slot];
    if (place) this.#words(box, l.notes, () => place.notes, (w) => { if (w) place.notes = w; else delete place.notes; }, true);
    else { const d = document.createElement("div"); d.className = "hint"; d.textContent = l.noOrder; box.append(d); }
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot) this.#names(box, l.slotName, slot);
    this.#names(box, l.stageName, phase);
  }
```

- [ ] **Step 3: Results into the tab body**

In `renderChecks()` replace `const box = this.#checks;` with:

```ts
    if (this.#tab !== "results") return;
    const box = this.#body;
```

and add, right after `box.innerHTML = "";`, a heading:

```ts
    const h = document.createElement("h3"); h.textContent = l.checks; box.append(h);
```

In `renderWhy()` replace `const box = this.#order.querySelector(".whys");` with `const box = this.#body.querySelector(".whys");`. Delete the now unused `#order`/`#checks` fields if any remain.

- [ ] **Step 4: Tab styles**

Append to `CSS` in `styles.ts`:

```css
#tactics .tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; margin: 2px 0 8px; position: sticky; top: -8px; background: #10141b; padding-top: 6px; z-index: 1; }
#tactics .tabs button { padding: 5px 4px; position: relative; }
#tactics .tabs button.missing-dot::after { content: ""; position: absolute; top: 4px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: #ffb36b; }
```

- [ ] **Step 5: Check in the browser**

Run: `npx tsc --noEmit -p .` (expected: no output). In deDE and enGB:
- three tabs Anweisung/Texte/Ergebnis (Order/Texts/Results); the order tab has where, fields, hint, why lines; the texts tab notes and names; the results tab checks and the 10-seed button;
- reloading keeps the chosen tab;
- clearing one language of a note shows the orange dot on Texte and "fehlt noch auf …" in the tab; undo removes both;
- a selected rule shows its slots and difficulty under Anweisung and its name and note under Texte.

### Task 13: The left lists

**Files:**
- Modify: `src/tactics/Lists.ts`
- Modify: `src/tactics/styles.ts` (the `li`, `.chip` rules)

- [ ] **Step 1: One grid per row, the active stage as a bar**

In `styles.ts` replace the `li`, `li.active::after`, `.chip` and `li canvas.icon` rules with:

```css
#tactics li { display: grid; grid-template-columns: 4px 20px 1fr auto; align-items: center; column-gap: 8px; padding: 5px 6px; border-radius: 4px; cursor: pointer; }
#tactics li.active { box-shadow: inset 3px 0 0 #54d36a; }
#tactics .chip { width: 4px; height: 18px; border-radius: 2px; }
#tactics li canvas.icon { border-radius: 3px; }
#tactics li .noicon { width: 20px; }
#tactics details.other-stages summary { color: #8b95a3; font-size: 11px; cursor: pointer; margin: 6px 0 2px; }
```

- [ ] **Step 2: Every row: colour, icon (or an empty cell), name, badge**

In `Lists.ts` add a helper to the class:

```ts
  /** A list row on the shared grid: colour bar, icon (or an empty cell), name, an optional badge. */
  #row(color: string, icon: HTMLElement | undefined, name: string, badge: string | undefined): HTMLLIElement {
    const li = document.createElement("li");
    const chip = document.createElement("span"); chip.className = "chip"; chip.style.background = color;
    const label = document.createElement("span"); label.textContent = name;
    const empty = document.createElement("span"); empty.className = "noicon";
    li.append(chip, icon ?? empty, label);
    if (badge) { const b = document.createElement("span"); b.className = "badge"; b.textContent = badge; li.append(b); }
    return li;
  }
```

Replace `#renderStages()` with (stages that do not apply go into a collapsed section):

```ts
  #renderStages(): void {
    const e = this.#editor, l = e.l, names = e.names;
    const ul = this.#stages;
    ul.innerHTML = "";
    const heroic = e.difficulty.endsWith("h");
    const { fits, other } = splitStages(e.book.phases, heroic);
    const item = ({ phase, index }: { phase: Phase; index: number }) => {
      const li = this.#row(stageColor(index), undefined, e.stageLabel(phase.id), phase.difficulty ? (phase.difficulty === "heroic" ? l.heroicOnly : l.normalOnly) : undefined);
      li.dataset["stage"] = phase.id;
      li.classList.toggle("selected", phase.id === e.stage && !e.rule);
      const trigger = (l.triggers[phase.when] ?? phase.when).replace("{storm}", names.boneStorm).replace("{spike}", names.boneSpike);
      li.title = e.fits(phase) ? trigger : `${trigger} · ${l.notThisDifficulty}`;
      li.addEventListener("click", () => e.selectStage(phase.id));
      return li;
    };
    for (const stage of fits) ul.append(item(stage));
    if (other.length) {
      // The stages of the other difficulty, collapsed; open while one of them is selected.
      const details = document.createElement("details"); details.className = "other-stages";
      details.open = other.some((s) => s.phase.id === e.stage);
      const summary = document.createElement("summary");
      summary.textContent = `${heroic ? l.onlyNormal : l.onlyHeroic} (${other.length})`;
      const inner = document.createElement("ul");
      for (const stage of other) inner.append(item(stage));
      details.append(summary, inner);
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(details);
      ul.append(li);
    }
    this.markActive();
  }
```

and add `import { splitStages } from "./editing.ts";` and `import type { Phase } from "../engine/playbook.ts";` to the imports.

Replace the body of the `for (const slot of e.book.slots)` loop in `#renderSlots()` with:

```ts
      const icon = this.#slotIcon(slot.who);
      const members = frame?.units.filter((u) => u.slot === slot.id).map((u) => u.name) ?? [];
      const li = this.#row(slot.color ?? "#888", icon ? Icons.element(icon, 20) : undefined, `${e.slotLabel(slot.id)}${members.length ? ` (${members.join(", ")})` : ""}`, undefined);
      li.classList.toggle("selected", slot.id === e.slot && !e.rule);
      li.addEventListener("click", () => e.selectSlot(slot.id));
      ul.append(li);
```

Replace the body of the `for (const rule of e.book.mechanics ?? [])` loop in `#renderRules()` with:

```ts
      const spike = e.icons?.spell("spike");
      const li = this.#row("#d8d0b8", spike ? Icons.element(spike, 20) : undefined, `${e.ruleLabel(rule.id)} (${rule.slots.map((s) => e.slotLabel(s)).join(", ")})`,
        rule.difficulty ? (rule.difficulty === "heroic" ? l.heroicOnly : l.normalOnly) : undefined);
      li.classList.toggle("selected", rule.id === e.rule);
      li.classList.toggle("off", !!rule.difficulty && (rule.difficulty === "heroic") !== e.difficulty.endsWith("h"));
      li.addEventListener("click", () => e.selectRule(rule.id));
      ul.append(li);
```

The `.chip.rule` CSS rule in `styles.ts` is no longer used; delete it.

- [ ] **Step 3: Check in the browser**

Run: `npx tsc --noEmit -p .` (expected: no output). In deDE and enGB, 10 Spieler and 10 Spieler (Heroisch):
- every row aligns: colour bar, icon (or space), name, badge at the right;
- the stage active at the cursor has the green bar at its left; Play moves it;
- the other difficulty's stages sit in "Nur heroisch (n)" / "Nur normal (n)", collapsed; selecting one there keeps it open;
- icons are 20 px.

### Task 14: Final checks

- [ ] **Step 1: Types and tests**

Run: `npx tsc --noEmit -p .`
Expected: no output.
Run: `npm test`
Expected: all pass, 2 skipped.

- [ ] **Step 2: Browser, both locales**

Open `?locale=deDE` and `?locale=enGB`. Check every place of Tasks 10–13 again together, at the pane's width and at 1280 × 800, plus: drag a spot and the entrance, undo, save, and the room switch. Read the console for errors.

- [ ] **Step 3: Night report**

Append to `docs/NIGHT-REPORT.md` a section "Tactics editor: split and layout (plan 1)" listing what changed (the parts and the map interface; the four places) and what was not checked.

- [ ] **Step 4: Report to the owner**

Report step 2 as done with what was checked in the browser and what was not. No commit unless the owner asks.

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
import type { WorldMap } from "./WorldMap.ts";

export interface GameNames {
  boss: string;
  boneStorm: string;
  boneSpikes: string;
  coldflame: string;
  boneSpike: string;
  /** GlobalStrings RAID_DIFFICULTY1 / RAID_DIFFICULTY3 (10 normal / heroic). */
  normal: string;
  heroic: string;
  /** The names of the boss's spells a cast bar shows (castBar.ts: CAST_SPELLS), from Spell.dbc. */
  spells: ReadonlyMap<number, string>;
}

export interface PageData {
  locale: ClientLocale;
  labels: Labels;
  book: Playbook;
  names: GameNames;
  save(book: Playbook): Promise<void>;
  initial: { difficulty: World["difficulty"]; start: Start; seed: number };
  /** The hall and the 3D view's world in this canvas (under the map), once loaded. */
  world?(canvas: HTMLCanvasElement): Promise<WorldMap>;
  /** The game's icons (boss mark, spikes, classes, roles), once loaded. */
  icons?: Promise<Icons>;
  /** The selection circles' radii (yd) under the boss and a spike, from the client's model tables. */
  selection?: Promise<{ boss: number; spike: number }>;
}

/**
 * The whole fight is simulated, to his death or the raid's (recording.ts: toEnd). This caps it (s of the
 * run): his Berserk comes at 10 min (boss_lord_marrowgar.cpp EVENT_ENRAGE, 600000 ms; +500 % damage), a
 * fight still going then ends within a minute; the pull start adds its countdown.
 */
export const FIGHT_CAP = 700;
/** While a spot is dragged, the run is simulated only this far past the moment shown (ms); the whole fight once let go. */
export const DRAG_AHEAD = 15000;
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
  /** The timeline's length (ms): the last whole run's (a drag's shorter runs keep it). */
  readonly span: number;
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

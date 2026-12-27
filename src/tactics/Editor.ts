// What the tactics editor's parts (top bar, lists, inspector, timeline) read and do. The page
// (TacticsPage) holds the state and implements this; each part renders from it and calls its actions.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { OwnRule, Phase, Placement, Playbook, TargetOrder } from "../engine/playbook.ts";
import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import type { Frame, Recording } from "../engine/recording.ts";
import type { HabitKey } from "./builtins.ts";
import type { Occurrence } from "./effects.ts";
import type { Icons } from "./Icons.ts";
import type { Labels } from "./labels.ts";
import type { MapPoint } from "./MapSurface.ts";
import type { WorldMap } from "./WorldMap.ts";
import type { Runs } from "./runs.ts";
import type { GameNameLookup } from "../engine/names.ts";
import type { RaidMember } from "../engine/raid.ts";
import type { ResolvedRotation, Rotation, RotationProblem } from "../engine/rotation.ts";

export interface GameNames extends GameNameLookup {
  boss: string;
  /** GlobalStrings RAID_DIFFICULTY1–4 (10 normal, 25 normal, 10 heroic, 25 heroic). */
  normal: string;
  normal25: string;
  heroic: string;
  heroic25: string;
  /** The names of the spells the module's pages name (names.ts spellsNamed), from Spell.dbc. */
  spells: ReadonlyMap<number, string>;
  /** A class's localized name (ChrClasses.dbc, by the engine's class key). */
  className(cls: string): string;
  /** A race's localized name (ChrRaces.dbc). */
  raceName(race: number, female: boolean): string;
  /** A GlobalStrings.lua text by key; a missing one is an error. */
  gameString(key: string): string;
}

export interface PageData {
  /** The names of these spells, from the locale's data (the mixer's list). */
  spellNames(ids: number[]): Promise<Iterable<readonly [number, string]>>;
  locale: ClientLocale;
  labels: Labels;
  book: Playbook;
  names: GameNames;
  save(book: Playbook): Promise<void>;
  /** The rotations (S1d) by KITS key, as their files hold them (the dev server's /__rotation/<file>). */
  rotations: readonly { spec: string; file: string; raw: Rotation }[];
  saveRotation(file: string, rotation: Rotation): Promise<void>;
  initial: { difficulty: World["difficulty"]; start: Start; seed: number };
  /** The simulators, kept from boss to boss. */
  runs: Runs;
  /** Opens another boss in this page's place (main.ts). */
  open(boss: string, difficulty: World["difficulty"], seed: number): void;
  /** The bosses to pick from, with their names in this locale. */
  bosses: readonly { id: string; name: string }[];
  /** The hall and the 3D view's world in this canvas (under the map), once loaded. */
  world?(canvas: HTMLCanvasElement): Promise<WorldMap>;
  /** The game's icons (boss mark, spikes, classes, roles), once loaded. */
  icons?: Promise<Icons>;
  /** The selection circles' radii (yd) by unit kind and its size, from the client's model tables. */
  selection?: Promise<Record<string, (size: number) => number>>;
}

export const STAGE_COLORS = ["#4c78a8", "#e45756", "#f58518", "#54a24b", "#b279a2", "#72b7b2", "#eeca3b", "#9d755d", "#ff9da6"];
export const stageColor = (index: number): string => STAGE_COLORS[index % STAGE_COLORS.length]!;

/** The raid buffs' views (the playbook's `buffs`, S5b): the blessings, the judgements, Focus Magic. */
export type BuffsPart = "blessings" | "judgements" | "focusMagic";

/** How a run ended: who won, when (ms since the pull), the boss's health left (%), who died. */
export interface Outcome { over: "boss" | "raid" | null; time: number; hp: number; deaths: number }

export interface Editor {
  readonly locale: ClientLocale;
  readonly l: Labels;
  readonly names: GameNames;
  readonly book: Playbook;
  readonly recording: Recording | null;
  /** The stages in the order the last whole run came to them (their ids). */
  readonly met: readonly string[];
  /** The recorded frame nearest the timeline's moment. */
  readonly frame: Frame | null;
  /** The timeline's length (ms): the run's, while it plays the last whole one's of this fight. */
  readonly span: number;
  /** How far the run is played with the plan as it is now (ms); null: to its end. What lies after it is the run before the last change. */
  readonly playedTo: number | null;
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
  /** The owner's own rule (the playbook's `rules`, ownRules.ts) shown instead of the slot's order, if one is picked. */
  readonly own: string | null;
  /** The kill order's entry shown instead of the slot's order, if one is picked (its index). */
  readonly target: number | null;
  /** The habit of the raid shown instead of the slot's order (builtins.ts), if one is picked. */
  readonly habit: HabitKey | null;
  /** The raid member shown instead of the slot's order, if one is picked (its index in the raid). */
  readonly member: number | null;
  /** Whether the threat hold (the playbook's threatHold) is shown instead of the slot's order. */
  readonly threat: boolean;
  /** The raid buffs' view shown instead of the slot's order (the playbook's `buffs`, S5b), if one is picked. */
  readonly buffs: BuffsPart | null;
  readonly icons: Icons | undefined;
  readonly canUndo: boolean;
  readonly dirty: boolean;
  /** The last save's outcome, or "". */
  readonly saveStatus: string;
  /** How long the run took to play (ms); null: it came from the store of finished runs. */
  readonly simMs: number | null;
  /** Why the plan cannot be run, or null; the run shown is the last one that could. */
  readonly runError: string | null;
  /** A run is asked for and nothing of it has come yet. */
  readonly runAsked: boolean;
  /** The ten-seed test: null, "running", or its result line. */
  readonly batch: string | null;
  /** Whether a rotation draft is not valid (nothing can be saved). */
  readonly invalid: boolean;

  /** The last whole run before the last change and the one with it, side by side; null: none yet. */
  readonly compared: { before: Outcome | null; after: Outcome | null };
  /** Each time the picked order did something in the run (effects.ts), and the one at or nearest the moment shown (-1: none); null: no order that the run has. */
  readonly effect: { all: readonly Occurrence[]; index: number } | null;
  /** The timeline goes to one of them. */
  showEffect(index: number): void;
  /** Takes the timeline to the nearest moment at which these conditions hold, if the run has one. */
  showWhen(rule: Pick<OwnRule, "when" | "match" | "slots">): void;
  /** Draws the lists and the panel again; the plan has not changed. */
  refresh(): void;
  /** A change to the plan: remembered for undo, then the run is simulated again. */
  edit(apply: () => void): void;
  readonly bosses: readonly { id: string; name: string }[];
  /** Opens another boss's page, in the same mode. */
  openBoss(id: string): void;
  setRun(change: Partial<{ difficulty: World["difficulty"]; start: Start; seed: number; scenes: boolean }>): void;
  /** Whether the run has the talk before the fight and the ending after it (engine/scene.ts). */
  readonly scenes: boolean;
  /** Whether the 3D view is heard while it plays. */
  sound: boolean;
  /** The window with every sound's volume, and the text of its button. */
  readonly mixerLabel: string;
  openMixer(): void;
  selectStage(id: string): void;
  selectSlot(id: string): void;
  selectRule(id: string): void;
  selectTarget(index: number): void;
  selectHabit(habit: HabitKey): void;
  selectOwn(id: string): void;
  selectMember(index: number): void;
  selectThreat(): void;
  selectBuffs(part: BuffsPart): void;
  /** The raid: the playbook's own, or the ten of before. */
  raid(): readonly RaidMember[];
  /** The playbook's own raid, made from the ten on first use; call it inside edit(). */
  ownRaid(): RaidMember[];
  /** The kill order: the playbook's own, or the boss module's default as slots (isDefault). */
  targets(): (TargetOrder & { isDefault: boolean })[];
  /** The playbook's own kill order, made from the default on first use; call it inside edit(). */
  ownTargets(): TargetOrder[];
  seek(t: number): void;
  togglePlay(): void;
  undo(): void;
  save(): void;
  runBatch(): void;
  playInTraining(): void;
  /** A spec's rotation draft (KITS key), as its file would hold it; undefined when the spec has none. */
  rotation(spec: string): Rotation | undefined;
  /** Its file's name (server/rotations/<file>.json). */
  rotationFile(spec: string): string;
  /** A change to a draft: remembered for undo, checked (rotationEdit.ts checkRotation); when valid the run is simulated again. */
  editRotation(spec: string, change: (draft: Rotation) => Rotation): void;
  /** Why the draft is not valid, or null. */
  rotationProblem(spec: string): RotationProblem | null;
  /** The rotation the shown run used: the last valid draft. */
  usedRotation(spec: string): ResolvedRotation | undefined;
  /** A raid member's unit in the shown run (by its name), or null. */
  memberUnit(index: number): number | null;

  phase(id?: string): Phase | undefined;
  /** Whether a stage applies to the chosen difficulty. */
  fits(phase: Phase): boolean;
  /** The selected slot's own placement in the selected stage. */
  place(): Placement | undefined;
  /** Where the selected slot's spot is drawn in a frame, and what it hangs on. */
  handle(frame: Frame | null): { handle: MapPoint | null; anchor: MapPoint | null };
  /** Whether a drag of the selected order turns it into a fixed spot (its mode has no spot of its own to move). */
  dragFixes(): boolean;
  /** Where the slot's members stand now, a little apart where they share a spot: the start of mode "each". */
  memberSpotsNow(): [number, number][];
  entrance(): MapPoint;

  num(value: number, digits?: number, fixed?: boolean): string;
  stageLabel(id: string): string;
  slotLabel(id: string): string;
  ruleLabel(id: string): string;
  /** An own rule's name: the owner's, else its id. */
  ownLabel(id: string): string;
  /** A phase trigger's name: the engine's own label, or the boss module's with game names filled in. */
  triggerLabel(when: string): string;
  /** Both languages, the page's own first. */
  languages(): ClientLocale[];
}

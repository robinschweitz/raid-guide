// The tactics editor's workspace (docs/TRAINING-DESIGN.md §4.2): stages, groups and rules on the left
// (Lists), the map in the middle (a MapSurface), the order, texts and results on the right
// (Inspector), the timeline below (Timeline), the top bar (TopBar). This page holds the state: the
// plan with undo and saving, the run (every change plays the fight again in the engine, off the page's
// thread, runs.ts), the selection and the timeline's moment. The parts render from it.

import { gearTierOf } from "../training/Gear.ts";
import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import { entranceOf, type OwnRule, type Phase, type Placement, type Playbook, type TargetOrder, type Words } from "../engine/playbook.ts";
import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import { type Frame, type Recording, type Summary, checkValue } from "../engine/recording.ts";
import { bossOf, hasScenes } from "../engine/bosses/index.ts";
import { fillNames } from "../engine/names.ts";
import { angleTo, dist, offset } from "../engine/geometry.ts";
import { MapCanvas } from "./MapCanvas.ts";
import type { Grip, MapOrder, MapPoint, MapSurface } from "./MapSurface.ts";
import type { Icons } from "./Icons.ts";
import type { WorldMap } from "./WorldMap.ts";
import { Map3D } from "./Map3D.ts";
import { frameIn, unitIn } from "./frameUnits.ts";
import { isLord, type RealmDef } from "../engine/boss.ts";
import { formatNumber, type Labels } from "./labels.ts";
import { type BuffsPart, type Editor, type GameNames, type PageData, type Outcome } from "./Editor.ts";
import { goalsOf, mechanicSubject, nearest, occurrencesOf, ownSubject, RULE_SPELLS, showAt, targetSubject, waysAt, type Occurrence, type Subject } from "./effects.ts";
import { defaultTargets, degrees, round1, stageEntry } from "./editing.ts";
import { CSS } from "./styles.ts";
import { TopBar } from "./TopBar.ts";
import { Mixer } from "../training/Mixer.ts";
import { lineOf } from "../training/soundscape.ts";
import { orderTitle } from "./NewOrder.ts";
import { follows, momentFor, ruleIn } from "./orders.ts";
import { planOf } from "./chapters.ts";
import { Picker } from "./Picker.ts";
import { Lists } from "./Lists.ts";
import { Inspector } from "./Inspector.ts";
import { Timeline } from "./Timeline.ts";
import { Runs, type RunNews } from "./runs.ts";
import type { RunOptions } from "./runMessages.ts";
import { RaidFrames } from "./RaidFrames.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { bookRaid, DEFAULT_RAID_25, defaultRaid, raidField, sizedBook, sizeOf, type RaidMember } from "../engine/raid.ts";
import type { ResolvedRotation, Rotation, RotationProblem } from "../engine/rotation.ts";
import { checkRotation } from "./rotationEdit.ts";
import { BossFrames } from "./BossFrames.ts";
import type { AuraShow } from "./auraIcons.ts";
import { kindName, mechanicMoment, type HabitKey } from "./builtins.ts";

export type { GameNames, PageData } from "./Editor.ts";

const ROOM_KEY = "wotlk-tactics.room";
const SCENES_KEY = "wotlk-tactics.scenes";
const SOUND_KEY = "wotlk-tactics.sound";
const AURAS_KEY = "wotlk-tactics.auras-over-heads";
/** The lengths of the whole fights seen, by boss, mode and start: the timeline's length while one plays. */
const SPAN_KEY = "wotlk-tactics.spans";
/** A spot being dragged is sent to the simulator at most this often (ms). */
const DRAG_EVERY = 40;
/** How long the plan stays as it is before the boss's other modes are played ahead (ms) [I]. */
const AHEAD_AFTER = 4000;
const MODES: readonly World["difficulty"][] = ["10n", "25n", "10h", "25h"];
const ADD_HEALTH_KEY = "wotlk-tactics.health-over-adds";

/** A timeline a minute or so longer than `at`, in whole minutes, for a run whose end is not known. */
const longer = (at: number): number => Math.ceil((at + 60_000) / 60_000) * 60_000;

export class TacticsPage implements Editor {
  readonly locale: ClientLocale;
  readonly l: Labels;
  readonly names: GameNames;
  readonly #data: PageData;
  #book: Playbook;
  readonly #history: string[] = [];
  #saved: string;
  /** The rotation drafts (S1d) by KITS key, their saved text, their files, their problems, and the valid ones the run uses. */
  readonly #rotations: Record<string, Rotation> = {};
  readonly #savedRotations: Record<string, string> = {};
  readonly #rotationFiles: Record<string, string> = {};
  readonly #problems: Record<string, RotationProblem | null> = {};
  readonly #used: Record<string, ResolvedRotation> = {};
  #difficulty: World["difficulty"];
  #start: Start;
  #seed: number;
  #scenes = false;
  #sound = true;
  readonly #mixer: Mixer;
  #recording: Recording | null = null;
  #simMs: number | null = null;
  readonly #runs: Runs;
  readonly #closed = new AbortController();
  readonly #page: HTMLElement;
  readonly #style: HTMLElement;
  #world: WorldMap | undefined;
  /** The timeline's length (ms): the run's, while it plays the last whole one's of this fight. */
  #span = 0;
  #playedTo: number | null = 0;
  #runError: string | null = null;
  /** A run is asked for and nothing of it has come yet. */
  #runAsked = false;
  /** A stage picked that the run has not come to yet: the timeline goes there when it does. */
  #wanted: string | null = null;
  #aheadTimer: number | undefined;
  #t = 0;
  #stage: string;
  /** Until the owner picks a stage, the one that holds at the moment shown is picked. */
  #stagePicked = false;
  #slot: string;
  #rule: string | null = null;
  #own: string | null = null;
  #target: number | null = null;
  #habit: HabitKey | null = null;
  #member: number | null = null;
  #threat = false;
  #buffs: BuffsPart | null = null;
  #playing = false;
  #lastTick = 0;
  #resimTimer: number | undefined;
  #saveStatus = "";
  #dragStarted = false;
  #icons: Icons | undefined;
  #batch: string | null = null;

  readonly #map2d: MapCanvas;
  #map3d: Map3D | undefined;
  /** The place of the fight the maps show, and what the 2D map opens on. */
  #realm: RealmDef | undefined;
  #roomView: readonly MapPoint[] = [];
  #map: MapSurface;
  readonly #top: TopBar;
  readonly #picker: Picker;
  readonly #lists: Lists;
  /** The outcome of the last whole run, and of the one before the last change (the strip over the timeline). */
  #outcome: Outcome | null = null;
  #before: Outcome | null = null;
  #met: string[] = [];
  /** A moving order picked whose moment the run has not come to yet. */
  #wantedOwn: string | null = null;
  readonly #inspector: Inspector;
  readonly #timeline: Timeline;
  readonly #raid: RaidFrames;
  readonly #bossFrames: BossFrames;
  #aurasOverHeads = false;
  #healthOverAdds = false;
  readonly #auraShow: AuraShow;

  constructor(root: HTMLElement, data: PageData) {
    this.#data = data;
    this.locale = data.locale;
    this.l = data.labels;
    this.names = data.names;
    this.#book = structuredClone(data.book);
    this.#saved = JSON.stringify(this.#book);
    for (const { spec, file, raw } of data.rotations) {
      this.#rotations[spec] = structuredClone(raw);
      this.#savedRotations[spec] = JSON.stringify(raw);
      this.#rotationFiles[spec] = file;
      this.#check(spec);
      if (this.#problems[spec]) throw new Error(`the rotation file ${file} is not valid: ${JSON.stringify(this.#problems[spec])}`);
    }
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
    this.#page = page;
    this.#style = style;
    page.innerHTML = `
      <div class="top"></div>
      <div class="body">
        <aside class="left"></aside>
        <main><canvas class="room"></canvas><canvas class="map"></canvas><canvas class="overlay3d" hidden></canvas><div class="map-toggles"><label class="room-toggle" hidden><input type="checkbox" checked> <span></span></label><label class="aura-toggle"><input type="checkbox"> <span></span></label><label class="add-toggle"><input type="checkbox"> <span></span></label></div>
          <div class="view-switch"><button class="v2d" aria-pressed="true"></button><button class="v3d" disabled></button></div><div class="realm-switch" hidden></div></main>
        <aside class="right"></aside>
      </div>
      <div class="bottom"></div>`;
    root.append(page);
    const l = this.l;
    this.#mixer = new Mixer({ locale: this.locale, sounds: () => this.#world?.sounds, spellNames: (ids) => data.spellNames(ids), line: lineOf(bossOf(this.#book.boss), this.locale) });
    this.#top = new TopBar(page.querySelector(".top")!, this);
    this.#picker = new Picker(page, l);
    this.#lists = new Lists(page.querySelector("aside.left")!, this, this.#picker);
    this.#inspector = new Inspector(page.querySelector("aside.right")!, this, this.#picker);
    this.#timeline = new Timeline(page.querySelector(".bottom")!, this);
    // The raid's frames over the map: his debuffs and the tanks' defensives on everyone at the moment shown.
    this.#auraShow = { shown: new Set([...bossOf(this.#book.boss).show.hud, ...DEFENSIVE_SPELLS]), own: new Set(DEFENSIVE_SPELLS) };
    this.#raid = new RaidFrames(page.querySelector("main")!, { ...this.#auraShow, spellName: (spell) => this.names.spells.get(spell) ?? "" });
    // The boss's and his adds' frames: health, his power, his auras.
    this.#bossFrames = new BossFrames(page.querySelector("main")!, {
      module: bossOf(this.#book.boss), creature: (entry) => this.names.creature(entry), spellName: (spell) => this.names.spells.get(spell) ?? "",
      auras: this.#auraShow, numbers: l.numbers, more: l.bossMore,
    });
    // The players' auras over their heads on the maps: a switch, remembered in this browser (off by default).
    const auraToggle = page.querySelector(".aura-toggle") as HTMLLabelElement;
    const auraBox = auraToggle.querySelector("input")!;
    auraToggle.querySelector("span")!.textContent = l.aurasOverHeads;
    try { this.#scenes = localStorage.getItem(SCENES_KEY) === "1"; this.#sound = localStorage.getItem(SOUND_KEY) !== "0"; } catch { /* default */ }
    try { this.#aurasOverHeads = localStorage.getItem(AURAS_KEY) === "1"; } catch { /* default */ }
    auraBox.checked = this.#aurasOverHeads;
    auraBox.addEventListener("change", () => {
      this.#aurasOverHeads = auraBox.checked;
      try { localStorage.setItem(AURAS_KEY, auraBox.checked ? "1" : "0"); } catch { /* not remembered */ }
      this.#showMoment();
    });
    // The adds' health over their heads: a switch, remembered likewise (off by default).
    const addToggle = page.querySelector(".add-toggle") as HTMLLabelElement;
    const addBox = addToggle.querySelector("input")!;
    addToggle.querySelector("span")!.textContent = l.healthOverAdds;
    try { this.#healthOverAdds = localStorage.getItem(ADD_HEALTH_KEY) === "1"; } catch { /* default */ }
    addBox.checked = this.#healthOverAdds;
    addBox.addEventListener("change", () => {
      this.#healthOverAdds = addBox.checked;
      try { localStorage.setItem(ADD_HEALTH_KEY, addBox.checked ? "1" : "0"); } catch { /* not remembered */ }
      this.#showMoment();
    });

    const map = new MapCanvas(page.querySelector(".map") as HTMLCanvasElement, {
      middle: { x: this.#book.middle[0], y: this.#book.middle[1] },
      entranceLabel: l.entrance,
      aggroLabel: l.aggro,
      lines: bossOf(this.#book.boss).room.lines,
      slotColor: (slot) => this.#book.slots.find((s) => s.id === slot)?.color ?? "#888",
      spellNames: this.names.spells,
    });
    this.#map2d = map;
    this.#map = map;
    const v2d = page.querySelector(".v2d") as HTMLButtonElement, v3d = page.querySelector(".v3d") as HTMLButtonElement;
    // The places of the fight (BossModule.realms): Halion's Twilight Realm, the dream, Frostmourne.
    const realms = bossOf(this.#book.boss).realms ?? [], places = page.querySelector(".realm-switch") as HTMLElement;
    places.hidden = realms.length === 0;
    this.#realm = realms[0];
    if (import.meta.env.DEV) Object.assign(window, { tacticsPage: this });
    for (const realm of realms) {
      const button = document.createElement("button");
      button.dataset["realm"] = realm.id;
      button.addEventListener("click", () => this.#switchRealm(realm));
      places.append(button);
    }
    v2d.textContent = l.view2d; v3d.textContent = l.view3d;
    v3d.title = data.world ? l.view3dLoading : l.noWebGL;
    v2d.addEventListener("click", () => this.#switchView("2d"));
    v3d.addEventListener("click", () => this.#switchView("3d"));
    // Open on his room (the bait and hunter spots lie within about 40 yd of his spot) and the
    // entrance; the raid's rows stand up to 5 yd behind it.
    const [mx, my] = this.#book.middle;
    const gate = this.entrance(), away = angleTo({ x: mx, y: my }, gate);
    this.#roomView = [{ x: mx - 42, y: my - 42 }, { x: mx + 42, y: my + 42 }, gate, offset(gate, away, 8)];
    map.fit(this.#roomView);
    // The hall under the map, once loaded; until then (or without WebGL2) the map is plain.
    if (data.world) {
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
      void data.world(canvas).then((world) => {
        this.#world = world;
        world.sound = this.#sound;
        if (this.#closed.signal.aborted) { world.close(); return; }
        toggle.hidden = false;
        map.onView = (view) => world.showTop(view);
        map.draw();
        this.#worldReady(world);
      }, (error: unknown) => { console.error("the hall", error); this.#worldFailed(error); });
    }
    if (data.selection) void data.selection.then((radii) => { this.#map2d.selection = radii; if (this.#map3d) this.#map3d.selection = radii; this.#map2d.draw(); }, (error: unknown) => console.error("the selection circles", error));
    if (data.icons) void data.icons.then((icons) => { this.#icons = icons; this.#map2d.icons = icons; this.#raid.icons = icons; this.#bossFrames.icons = icons; if (this.#map3d) this.#map3d.icons = icons; this.#render(); }, (error: unknown) => console.error("the icons", error));
    this.#map2d.onPick = (slot) => this.selectSlot(slot);
    this.#map2d.onDrag = (to, done, grip) => (grip === "entrance" ? this.#dragEntrance(to, done) : grip.startsWith("place:") ? this.#dragPlace(to, done, Number(grip.slice("place:".length))) : this.#drag(to, done, grip));

    const signal = this.#closed.signal;
    window.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "z") { event.preventDefault(); this.undo(); }
      if ((event.ctrlKey || event.metaKey) && event.key === "s") { event.preventDefault(); this.save(); }
    }, { signal });
    window.addEventListener("beforeunload", (event) => { if (this.dirty) event.preventDefault(); }, { signal });
    const tick = (now: number) => {
      if (signal.aborted) return;
      if (this.#playing && this.#recording) {
        this.#t = Math.min(this.#span, this.#t + (now - this.#lastTick));
        if (this.#t >= this.#span) { this.#playing = false; this.#top.render(); }
        this.#showMoment();
      }
      this.#world?.listen(this.#playing, bossOf(this.#book.boss), this.#realm?.id);
      this.#lastTick = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.#runs = data.runs;
    this.#runs.hear((news) => this.#arrived(news), (message) => { this.#runError = message; this.#top.renderStatus(); });
    this.#span = this.#knownSpan();
    this.#simulate();
    this.#render();
  }

  // ---- Editor: state ----
  /**
   * The playbook as the editor's parts read and change it: in a 25-player mode its raid and buffs are raid25 and buffs25 (raid.ts sizedBook;
   * an absent raid25 reads as DEFAULT_RAID_25, and the first change writes its own copy through ownRaid). Saving and the runs use the whole
   * playbook.
   */
  get book(): Playbook {
    if (sizeOf(this.#difficulty) === 10) return this.#book;
    const field = (k: string | symbol) => (k === "raid" ? "raid25" : k === "buffs" ? "buffs25" : k) as keyof Playbook;
    return new Proxy(this.#book, {
      get: (t, k, r) => (k === "raid" ? t.raid25 ?? DEFAULT_RAID_25 : Reflect.get(t, field(k), r)),
      set: (t, k, v) => Reflect.set(t, field(k), v),
      deleteProperty: (t, k) => Reflect.deleteProperty(t, field(k)),
      has: (t, k) => Reflect.has(t, field(k)),
    });
  }
  get recording(): Recording | null { return this.#recording; }
  get frame(): Frame | null {
    const r = this.#recording;
    if (!r) return null;
    const i = Math.max(0, Math.min(r.frames.length - 1, Math.round(this.#t / (r.frames[1]?.t ?? 250))));
    return r.frames[i] ?? null;
  }
  get t(): number { return this.#t; }
  get span(): number { return this.#span; }
  get playedTo(): number | null { return this.#playedTo; }
  get runError(): string | null { return this.#runError; }
  get runAsked(): boolean { return this.#runAsked; }
  get playing(): boolean { return this.#playing; }
  get difficulty(): World["difficulty"] { return this.#difficulty; }
  get start(): Start { return this.#start; }
  get seed(): number { return this.#seed; }
  get scenes(): boolean { return this.#scenes; }
  get mixerLabel(): string { return this.#mixer.label; }
  openMixer(): void { this.#mixer.toggle(); }
  get sound(): boolean { return this.#sound; }
  set sound(on: boolean) {
    this.#sound = on;
    if (this.#world) this.#world.sound = on;
    try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* not remembered */ }
  }
  get stage(): string { return this.#stage; }
  get slot(): string { return this.#slot; }
  get rule(): string | null { return this.#rule; }
  get own(): string | null { return this.#own; }
  get target(): number | null { return this.#target; }
  get habit(): HabitKey | null { return this.#habit; }
  get member(): number | null { return this.#member; }
  get threat(): boolean { return this.#threat; }
  get buffs(): BuffsPart | null { return this.#buffs; }
  /** The raid of the mode's size (raid.ts: raid or raid25, else the size's default). */
  raid(): readonly RaidMember[] { return bookRaid(sizedBook(this.#book, sizeOf(this.#difficulty)), sizeOf(this.#difficulty)); }
  ownRaid(): RaidMember[] {
    const size = sizeOf(this.#difficulty);
    return (this.#book[raidField(size)] ??= defaultRaid(size).map((m) => ({ ...m })));
  }
  targets(): (TargetOrder & { isDefault: boolean })[] {
    const own = this.#book.targets;
    return (own ?? defaultTargets(this.#book, bossOf(this.#book.boss))).map((t) => ({ ...t, isDefault: !own }));
  }
  ownTargets(): TargetOrder[] { return (this.#book.targets ??= defaultTargets(this.#book, bossOf(this.#book.boss))); }
  get icons(): Icons | undefined { return this.#icons; }
  get canUndo(): boolean { return this.#history.length > 0; }
  get dirty(): boolean {
    return JSON.stringify(this.#book) !== this.#saved || Object.keys(this.#rotations).some((spec) => JSON.stringify(this.#rotations[spec]) !== this.#savedRotations[spec]);
  }
  get invalid(): boolean { return Object.values(this.#problems).some((p) => p !== null); }
  get saveStatus(): string { return this.#saveStatus; }
  get simMs(): number | null { return this.#simMs; }
  get batch(): string | null { return this.#batch; }

  // ---- Editor: actions ----
  get effect(): { all: readonly Occurrence[]; index: number } | null {
    const all = this.#occurrences();
    return all && { all, index: nearest(all, this.#t) };
  }
  showEffect(index: number): void {
    const o = this.#occurrences()?.[index];
    if (o) this.seek(showAt(o));
  }

  /** The picked order, when the run has it: not switched off, and of this mode. */
  #subject(): { of: object; read: (r: Recording) => Subject } | null {
    const heroic = this.#difficulty.endsWith("h"), size = sizeOf(this.#difficulty), runs = (held: { off?: true; difficulty?: "normal" | "heroic"; size?: 10 | 25 }) => !held.off && ruleIn(held, heroic, size);
    const own = this.#own ? this.#book.rules?.find((x) => x.id === this.#own) : undefined;
    if (own) return runs(own) ? { of: own, read: (r) => ownSubject(r, own) } : null;
    const rule = this.#rule ? this.#book.mechanics?.find((x) => x.id === this.#rule) : undefined;
    if (rule) return runs(rule) ? { of: rule, read: (r) => mechanicSubject(r, rule) } : null;
    const target = this.#target === null ? undefined : this.targets()[this.#target];
    return target && runs(target) ? { of: target, read: (r) => targetSubject(r, target) } : null;
  }

  /** Each time the picked order did something in the run (effects.ts), read once for a run and an order; null: no such order. */
  #occurrences(): readonly Occurrence[] | null {
    const r = this.#recording, subject = r && this.#subject();
    if (!subject) return null;
    const key = `${r.frames.length} ${JSON.stringify(subject.of)}`;
    if (this.#effect?.run !== r || this.#effect.key !== key) this.#effect = { run: r, key, all: occurrencesOf(r, subject.read(r)) };
    return this.#effect.all;
  }
  #effect: { run: Recording; key: string; all: Occurrence[] } | null = null;

  /** What the map shows of the picked order at the moment shown (`frame`: as the map has it, one place of the fight). */
  #mapOrder(frame: Frame | null): MapOrder | null {
    const rule = this.#rule ? this.#book.mechanics?.find((x) => x.id === this.#rule) : undefined, places = (rule?.groups ?? []).map((g) => ({ x: g.at[0], y: g.at[1], who: [] as string[] }));
    const all = this.#occurrences(), i = all ? nearest(all, this.#t) : -1;
    if (!all || !frame || !this.#recording) return places.length ? { places, goals: [], ways: [] } : null;
    // An own order with a place for each: the rings of its members name them.
    const named = this.#own !== null && this.place()?.mode === "each";
    const ways = (all[i] ? waysAt(this.#recording, all[i], frame) : []).map((way) => {
      const unit = frame.units.find((u) => u.id === way.unit)!;
      const place = way.to && way.kind === "walk" ? places.find((p) => Math.hypot(p.x - way.to!.x, p.y - way.to!.y) < 1) : undefined;
      place?.who.push(unit.name);
      return { path: way.path, to: way.to, kind: way.kind, slot: unit.slot, name: unit.name, placed: place !== undefined || named };
    });
    const goals = goalsOf(all).filter((g) => !places.some((p) => Math.hypot(p.x - g.x, p.y - g.y) < 1));
    return { places, goals, ways };
  }

  get met(): readonly string[] { return this.#met; }
  get compared(): { before: Outcome | null; after: Outcome | null } { return { before: this.#before, after: this.#outcome }; }
  refresh(): void { this.#render(); }
  edit(apply: () => void): void { this.#remember(); apply(); this.#changed(true); }

  get bosses(): readonly { id: string; name: string }[] { return this.#data.bosses; }
  openBoss(id: string): void { this.#data.open(id, this.#difficulty, this.#seed); }
  /** The page goes for another boss's (main.ts): nothing of it runs on. */
  close(): void {
    this.#closed.abort();
    this.#playing = false;
    window.clearTimeout(this.#resimTimer);
    window.clearTimeout(this.#aheadTimer);
    this.#aheadTimer = undefined;
    this.#runs.hear(() => {}, () => {});
    this.#mixer.dispose();
    this.#world?.close();
    this.#page.remove();
    this.#style.remove();
  }

  setRun(change: Partial<{ difficulty: World["difficulty"]; start: Start; seed: number; scenes: boolean }>): void {
    // Another fight: its outcome is not compared with this one's.
    this.#before = this.#outcome = null;
    if (change.difficulty) {
      // Another raid size is another raid (raid or raid25): its member selection does not carry over.
      if (sizeOf(change.difficulty) !== sizeOf(this.#difficulty)) this.#member = null;
      this.#difficulty = change.difficulty;
    }
    if (change.start && change.start !== this.#start) { this.#start = change.start; this.#t = 0; }
    if (change.seed !== undefined) this.#seed = change.seed;
    if (change.scenes !== undefined && change.scenes !== this.#scenes) {
      this.#scenes = change.scenes;
      this.#t = 0;
      try { localStorage.setItem(SCENES_KEY, change.scenes ? "1" : "0"); } catch { /* not remembered */ }
    }
    this.#changed(true);
  }

  selectStage(id: string): void {
    const phase = this.phase(id);
    if (!phase) return;
    this.#stagePicked = true;
    this.#stage = id;
    this.#clear();
    // The timeline goes to the moment nearest now at which the stage holds (stageEntry). The pull's
    // stages hold only in a run that starts with the pull, so a later start switches to it.
    const at = this.#entry(id);
    this.#wanted = null;
    if (at !== null) this.#t = at;
    else if ((phase.when === "countdown" || phase.when === "pull") && this.#start !== "pull") {
      this.#start = "pull";
      this.#t = 0;
      this.#simulate();
      this.#wanted = id;
    } else if (this.#playedTo !== null) this.#wanted = id;
    this.#runs.look(this.#t);
    this.#render();
  }

  /** Nothing is picked but what the caller sets: the panel shows one thing. */
  #clear(): void { this.#own = null; this.#rule = null; this.#target = null; this.#habit = null; this.#member = null; this.#threat = false; this.#buffs = null; }
  selectSlot(id: string): void { this.#clear(); this.#slot = id; this.#render(); }
  selectTarget(index: number): void {
    this.#clear(); this.#target = index;
    const unit = this.targets()[index]?.unit;
    if (!this.#goEffect() && unit !== undefined) this.#goWhere({ when: [{ if: "alive", unit }], slots: [] });
    this.#render();
  }
  selectHabit(habit: HabitKey): void { this.#clear(); this.#habit = habit; this.#render(); }
  selectMember(index: number): void { this.#clear(); this.#member = index; this.#render(); }
  selectThreat(): void { this.#clear(); this.#threat = true; this.#render(); }
  selectBuffs(part: BuffsPart): void { this.#clear(); this.#buffs = part; this.#render(); }
  selectRule(id: string): void {
    this.#clear(); this.#rule = id;
    // The map shows its first group, at a moment its add lives or somebody has its debuff.
    const rule = this.#book.mechanics?.find((r) => r.id === id);
    if (rule?.slots.length && !rule.slots.includes(this.#slot)) this.#slot = rule.slots[0]!;
    const at = rule && mechanicMoment(bossOf(this.#book.boss), rule), sign = at?.unit !== undefined ? { if: "alive" as const, unit: at.unit } : at?.spell !== undefined ? { if: "raidAura" as const, spell: at.spell } : undefined;
    if (!this.#goEffect() && rule && sign) this.#goWhere({ when: [sign], slots: rule.slots });
    this.#render();
  }

  selectOwn(id: string): void {
    this.#clear(); this.#own = id;
    // The map shows its first group; a place's ring is its own, at a moment the group stands by it.
    const rule = this.#book.rules?.find((r) => r.id === id);
    if (rule?.slots.length && !rule.slots.includes(this.#slot)) this.#slot = rule.slots[0]!;
    this.#intoOwn(id);
    this.#render();
  }

  /** The picked order's place, if it is one that places its groups. */
  #ownMove(): { move: Placement } | undefined {
    const act = this.#own ? this.#book.rules?.find((r) => r.id === this.#own)?.do : undefined;
    return act && "move" in act ? act : undefined;
  }

  /** The timeline goes to the moment nearest now at which an order holds (orders.ts momentFor); later, when the run has none yet. */
  #intoOwn(id: string): void {
    this.#wantedOwn = null;
    const rule = this.#book.rules?.find((r) => r.id === id);
    if (rule && !this.#goEffect() && !this.#goWhere(rule) && (this.#runAsked || this.#playedTo !== null)) this.#wantedOwn = id;
  }
  /** The timeline goes to the nearest time the picked order did something, if it did; in the middle of one it stays. */
  #goEffect(): boolean {
    const all = this.#occurrences(), o = all?.[nearest(all, this.#t)];
    if (!o) return false;
    if (this.#t < o.from || this.#t > o.to) { this.#t = Math.min(this.#span, showAt(o)); this.#playing = false; this.#runs.look(this.#t); }
    return true;
  }
  showWhen(rule: Pick<OwnRule, "when" | "match" | "slots">): void { if (this.#goWhere(rule)) this.#showMoment(); }

  #goWhere(rule: Pick<OwnRule, "when" | "match" | "slots">): boolean {
    if (!this.#recording) return false;
    // A little into it (up to 3 s, as a stage: editing.ts stageEntry), so that the bots have walked, where it still holds then.
    const at = (t: number) => momentFor(bossOf(this.#book.boss), this.#recording!.frames, rule, t, this.#recording!.summary.engaged);
    const first = at(this.#t);
    if (first === null) return false;
    if (first === this.#nearest(this.#t)) return true;
    const later = at(first + 3000) ?? first;
    this.#t = Math.min(this.#span, Math.abs(later - first) <= 3500 ? later : first);
    this.#playing = false;
    this.#runs.look(this.#t);
    return true;
  }
  #nearest(t: number): number | undefined { const f = this.#recording?.frames; return f?.[Math.max(0, Math.min(f.length - 1, Math.round(t / (f[1]?.t ?? 250))))]?.t; }

  seek(t: number): void {
    this.#t = t;
    this.#wanted = null;
    this.#playing = false;
    this.#runs.look(t);
    this.#showMoment();
    this.#top.render();
  }

  togglePlay(): void {
    this.#playing = !this.#playing;
    if (!this.#playing) this.#runs.look(this.#t);
    this.#lastTick = performance.now();
    this.#render();
  }

  undo(): void {
    const last = this.#history.pop();
    if (!last) return;
    const { book, rotations } = JSON.parse(last) as { book: Playbook; rotations: Record<string, Rotation> };
    this.#book = book;
    if (this.#own && !book.rules?.some((r) => r.id === this.#own)) this.#own = null;
    if (this.#rule && !book.mechanics?.some((r) => r.id === this.#rule)) this.#rule = null;
    if (this.#target !== null && this.#target >= this.targets().length) this.#target = null;
    this.#newChange = true;
    for (const spec of Object.keys(rotations)) { this.#rotations[spec] = rotations[spec]!; this.#check(spec); }
    this.#changed(true);
  }

  /** Writes what is dirty; the saved marks take the text that was sent, so an edit made while saving stays dirty. */
  save(): void {
    if (this.invalid) { this.#saveStatus = this.l.rotation.invalidStatus; this.#render(); return; }
    const book = JSON.stringify(this.#book);
    const rotations = Object.keys(this.#rotations).map((spec) => [spec, JSON.stringify(this.#rotations[spec])] as const).filter(([spec, text]) => text !== this.#savedRotations[spec]);
    void Promise.all([
      ...(book !== this.#saved ? [this.#data.save(JSON.parse(book) as Playbook).then(() => { this.#saved = book; })] : []),
      ...rotations.map(([spec, text]) => this.#data.saveRotation(this.rotationFile(spec), JSON.parse(text) as Rotation).then(() => { this.#savedRotations[spec] = text; })),
    ]).then(() => { this.#saveStatus = this.l.saved; }, (error: unknown) => {
      this.#saveStatus = `${this.l.saveFailed}: ${String(error)}`;
    }).then(() => this.#render());
  }

  /** Ten seeds of the same start, side by side in the helpers. */
  runBatch(): void {
    this.#batch = "running";
    this.#inspector.renderChecks();
    const book = structuredClone(this.#book), rotations = { ...this.#used };
    const seeds = Array.from({ length: 10 }, (_, i) => this.#seed + i + 1);
    void Promise.all(seeds.map((seed) => this.#runs.summary({ ...this.#options(this.#difficulty), scenes: false, playbook: book, seed, every: 1000 }, rotations)))
      .then((results) => this.#batchLine(results), (error: unknown) => String(error))
      .then((line) => {
        // The plan has changed since: these are another's numbers.
        if (this.#batch !== "running") return;
        this.#batch = line;
        this.#inspector.renderChecks();
      });
  }

  /** The boss module's checks that aggregate (BossModule.checks' batch), then the deaths. */
  #batchLine(results: readonly Summary[]): string {
    const l = this.l, parts: string[] = [];
    for (const check of bossOf(this.#book.boss).checks) {
      const label = fillNames(check.label[this.locale], this.names);
      if (check.batch === "first-slot") {
        const firsts = new Map<string, number>();
        for (const r of results) {
          const chain = checkValue(r, check.id);
          const first = Array.isArray(chain) ? (chain as readonly { slot: string | null }[])[0] : undefined;
          const key = first ? this.slotLabel(first.slot ?? "?") : l.none;
          firsts.set(key, (firsts.get(key) ?? 0) + 1);
        }
        parts.push(`${label}, ${l.first}: ${[...firsts].map(([k, v]) => `${k} ${v}×`).join(", ")}`);
      } else if (check.batch === "sum") {
        parts.push(`${label} ${results.reduce((a, r) => a + Number(checkValue(r, check.id) ?? 0), 0)}`);
      }
    }
    parts.push(`${l.deaths} ${results.reduce((a, r) => a + r.deaths.length, 0)}`);
    // What the raid's members would bring that S5a does not build (Summary.notBuilt, the same for every seed) [Fable, 2 Dec 2026].
    const missing = results[0]?.notBuilt ?? [];
    if (missing.length) parts.push(`${l.notBuilt}: ${missing.map((m) => `${m.unit} ${this.names.spells.get(m.spell) ?? ""}`).join(", ")}`);
    return `${l.batchResult}: ${parts.join(" · ")}`;
  }

  playInTraining(): void {
    // The training page: the same start, difficulty and seed, the selected group played by the owner
    // (training/main.ts reads `slot`; without `watch` it is played, not watched).
    const q = new URLSearchParams({ locale: this.locale, boss: this.#book.boss, start: this.#start, mode: this.#difficulty, seed: String(this.#seed), slot: this.#slot });
    window.open(`/training.html?${q.toString()}`, "_blank");
  }

  // ---- Editor: rotations (S1d) ----
  rotation(spec: string): Rotation | undefined { return this.#rotations[spec]; }
  rotationFile(spec: string): string {
    const file = this.#rotationFiles[spec];
    if (!file) throw new Error(`no rotation file for ${spec}`);
    return file;
  }
  rotationProblem(spec: string): RotationProblem | null { return this.#problems[spec] ?? null; }
  usedRotation(spec: string): ResolvedRotation | undefined { return this.#used[spec]; }

  editRotation(spec: string, change: (draft: Rotation) => Rotation): void {
    const draft = this.#rotations[spec];
    if (!draft) return;
    this.#remember();
    this.#rotations[spec] = change(draft);
    this.#check(spec);
    // An invalid draft is shown, not run: the preview keeps the last valid rotation.
    if (this.#problems[spec]) { this.#render(); return; }
    this.#changed(true);
  }

  memberUnit(index: number): number | null {
    const name = this.raid()[index]?.name;
    return this.#recording?.frames[0]?.units.find((u) => u.kind === "player" && u.name === name)?.id ?? null;
  }

  /** A draft checked: the run's rotation when valid, its problem otherwise. */
  #check(spec: string): void {
    const result = checkRotation(this.#rotations[spec]!);
    if (result.ok) { this.#used[spec] = result.rotation; this.#problems[spec] = null; } else this.#problems[spec] = result.problem;
  }

  // ---- Editor: reading the plan ----
  phase(id = this.#stage): Phase | undefined { return this.#book.phases.find((p) => p.id === id); }

  fits(phase: Phase): boolean {
    const heroic = this.#difficulty.endsWith("h");
    return !phase.difficulty || (phase.difficulty === "heroic") === heroic;
  }

  /** The place shown and dragged: the picked order's own, else the group's in the stage. */
  place(): Placement | undefined { return this.#ownMove()?.move ?? this.phase()?.places[this.#slot]; }

  #noPlace(): boolean { return (this.#own !== null && !this.#ownMove()) || this.#rule !== null || this.#target !== null || this.#habit !== null; }
  handle(frame: Frame | null): { handle: MapPoint | null; anchor: MapPoint | null } {
    const place = this.place();
    const boss = frame?.units.find((u) => u.id === frame.focus);
    // An order that places nobody has no ring: a drag would move the group's place in the stage behind the owner's back.
    if (!frame || !boss || this.#noPlace()) return { handle: null, anchor: null };
    const middle = { x: this.#book.middle[0], y: this.#book.middle[1] };
    const relative = (p: Placement) => offset(boss, frame.bossFrame + ((p.angle ?? 0) * Math.PI) / 180, p.distance ?? 0);
    if (place?.mode === "fixed") return { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    if (place?.mode === "boss") return { handle: relative(place), anchor: boss };
    if (place?.mode === "spread") return place.center === "boss" ? { handle: relative(place), anchor: boss } : { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    // Every member on its own spot: the group's ring in their middle (it moves them all).
    if (place?.mode === "each" && place.spots?.length) {
      const n = place.spots.length;
      return { handle: { x: place.spots.reduce((a, p) => a + p[0], 0) / n, y: place.spots.reduce((a, p) => a + p[1], 0) / n }, anchor: null };
    }
    // Any other order (the pull spot, stay, as another slot or stage, none): the ring where the slot
    // stands now (its first member's order, else the member), so every slot can be moved in every
    // stage; a drag makes it a fixed spot of its own (#drag).
    const member = frame.units.find((u) => u.slot === this.#slot && u.alive);
    const order = member ? frame.orders[member.id] : null;
    return { handle: order ? { x: order.x, y: order.y } : member ? { x: member.x, y: member.y } : middle, anchor: null };
  }

  /** Whether a drag of the selected order turns it into a fixed spot (its mode has no spot of its own to move). */
  dragFixes(): boolean {
    const place = this.place();
    return !place || !(place.mode === "fixed" || place.mode === "boss" || place.mode === "spread" || place.mode === "each");
  }

  /** Each member's own spot (mode "each"), in member order: one ring each on the map. */
  memberSpots(): MapPoint[] {
    const place = this.#noPlace() ? undefined : this.place();
    return place?.mode === "each" ? (place.spots ?? []).map((p) => ({ x: p[0], y: p[1] })) : [];
  }

  /**
   * The spots the slot's members stand on in this frame (their orders, else where they are), in member
   * order, a little apart where they share one: the start of "each" (every member placed by hand).
   */
  memberSpotsNow(): [number, number][] {
    const frame = this.frame;
    const units = (frame?.units ?? []).filter((u) => u.slot === this.#slot).sort((a, b) => a.id - b.id);
    const at = units.map((u): [number, number] => { const o = frame!.orders[u.id]; return o ? [o.x, o.y] : [u.x, u.y]; });
    const shared = at.some((p, i) => at.some((q, j) => j > i && Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5));
    if (!shared) return at.map((p) => [round1(p[0]), round1(p[1])]);
    // Several on one spot: round it, 3 yd out.
    const cx = at.reduce((a, p) => a + p[0], 0) / at.length, cy = at.reduce((a, p) => a + p[1], 0) / at.length;
    return at.map((_, i): [number, number] => [round1(cx + 3 * Math.cos((i * 2 * Math.PI) / at.length)), round1(cy + 3 * Math.sin((i * 2 * Math.PI) / at.length))]);
  }

  entrance(): MapPoint { return entranceOf(this.#book, bossOf(this.#book.boss).room); }

  num(value: number, digits = 1, fixed = false): string { return formatNumber(this.l, value, digits, fixed); }
  #words(words: Words | undefined): string | undefined { const text = words?.[this.locale]; return text === undefined ? undefined : fillNames(text, this.names); }
  stageLabel(id: string): string { return this.#words(this.phase(id)?.label) ?? id; }
  slotLabel(id: string): string { return this.#words(this.#book.slots.find((s) => s.id === id)?.label) ?? id; }
  ruleLabel(id: string): string {
    const rule = this.#book.mechanics?.find((m) => m.id === id);
    // A heroism, divine-sacrifice, power-infusion or pain-suppression rule without the owner's name is named by its spell's Spell.dbc name
    // (heroism.ts, S5b; divineSacrifice.ts, S6c1; priestRules.ts, S7c1).
    const spell = rule === undefined ? undefined : RULE_SPELLS[rule.kind], def = rule && bossOf(this.#book.boss).mechanics[rule.kind];
    return this.#words(rule?.label) ?? (spell === undefined ? undefined : this.names.spells.get(spell)) ?? (rule && def ? kindName(this, def) : id);
  }
  ownLabel(id: string): string { const rule = this.#book.rules?.find((r) => r.id === id); return rule ? orderTitle(this, rule) : id; }
  languages(): ClientLocale[] { return [this.locale, ...CLIENT_LOCALES.filter((other) => other !== this.locale)]; }

  // ---- inside ----
  /** The hall loaded: the 3D view can be switched on. */
  #worldReady(world: WorldMap): void {
    // The 3D characters' gear is their class and role's (the playbook's raid, read at each draw).
    world.units.roleOf = (name) => this.raid().find((m) => m.name === name)?.role;
    world.units.gear = () => gearTierOf(this.#difficulty);
    const page = this.#map2d.canvas.closest("#tactics")!;
    const overlay = page.querySelector(".overlay3d") as HTMLCanvasElement;
    const map3d = new Map3D(overlay, world, {
      middle: { x: this.#book.middle[0], y: this.#book.middle[1] },
      entranceLabel: this.l.entrance,
      aggroLabel: this.l.aggro,
      slotColor: (slot) => this.#book.slots.find((s) => s.id === slot)?.color ?? "#888",
      spellNames: this.names.spells,
    });
    map3d.icons = this.#map2d.icons;
    map3d.selection = this.#map2d.selection;
    map3d.onPick = (slot) => this.selectSlot(slot);
    map3d.onDrag = (to, done, grip) => (grip === "entrance" ? this.#dragEntrance(to, done) : grip.startsWith("place:") ? this.#dragPlace(to, done, Number(grip.slice("place:".length))) : this.#drag(to, done, grip));
    this.#map3d = map3d;
    const v3d = page.querySelector(".v3d") as HTMLButtonElement;
    v3d.disabled = false;
    v3d.title = "";
  }

  triggerLabel(when: string): string {
    const own = this.l.triggers[when];
    if (own) return own;
    const trigger = bossOf(this.#book.boss).triggers.find((t) => t.id === when);
    if (!trigger) throw new Error(`boss module "${this.#book.boss}" has no trigger "${when}"`);
    return fillNames(trigger.label[this.locale], this.names);
  }

  /** The hall or WebGL2 failed: the 3D switch says why. */
  #worldFailed(error: unknown): void {
    const v3d = this.#map2d.canvas.closest("#tactics")!.querySelector(".v3d") as HTMLButtonElement;
    v3d.disabled = true;
    v3d.title = String(error).includes("WebGL2") ? this.l.noWebGL : String(error);
  }

  /** 2D or 3D: the other view is switched off, the chosen one shows this moment. */
  #switchView(view: "2d" | "3d"): void {
    const next = view === "3d" ? this.#map3d : this.#map2d;
    if (!next || next === this.#map) return;
    this.#map.deactivate();
    this.#map = next;
    const page = this.#map2d.canvas.closest("#tactics")!;
    page.querySelector(".v2d")!.setAttribute("aria-pressed", String(view === "2d"));
    page.querySelector(".v3d")!.setAttribute("aria-pressed", String(view === "3d"));
    // The room switch is the top view's; in 3D the hall always shows.
    (page.querySelector(".room-toggle") as HTMLElement).hidden = view === "3d";
    const room = page.querySelector(".room") as HTMLCanvasElement;
    if (view === "3d") room.hidden = false;
    else room.hidden = !(page.querySelector(".room-toggle input") as HTMLInputElement).checked;
    next.activate();
    this.#showMoment();
  }

  /** Another place of the fight on both maps. */
  #switchRealm(realm: RealmDef): void {
    if (realm === this.#realm) return;
    const moved = (this.#realm?.at?.x ?? null) !== (realm.at?.x ?? null);
    this.#realm = realm;
    this.#world?.look(realm);
    if (moved) {
      const at = realm.at, r = 30;
      const points = at ? [{ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y + r }] : this.#roomView;
      this.#map2d.fit(points);
      this.#map3d?.fit(at ? points : [{ x: this.#book.middle[0], y: this.#book.middle[1] }]);
    }
    this.#showMoment();
  }

  /** The switch's words: each place's name, with how many players are there now. */
  #nameRealms(frame: Frame | null): void {
    const module = bossOf(this.#book.boss);
    for (const realm of module.realms ?? []) {
      const button = this.#page.querySelector(`.realm-switch [data-realm="${realm.id}"]`) as HTMLButtonElement;
      const there = frame ? frameIn(module, realm, frame).units.filter((u) => u.kind === "player" && u.alive).length : 0;
      const text = `${fillNames(realm.label[this.locale], this.names)}${frame ? ` (${there})` : ""}`;
      if (button.textContent !== text) button.textContent = text;
      button.setAttribute("aria-pressed", String(realm === this.#realm));
    }
  }

  /** Before a change: the plan as it was, for undo. */
  #remember(): void {
    this.#history.push(JSON.stringify({ book: this.#book, rotations: this.#rotations }));
    this.#newChange = true;
    if (this.#history.length > 200) this.#history.shift();
  }
  /** The run asked for last (#asks), and whether a change since #remember has not been played yet. */
  #played = "";
  #newChange = false;

  /** The plan has changed: the run of it is asked for at once, or while a spot is dragged (`now` false) every DRAG_EVERY ms. */
  #changed(now = false): void {
    // Only the list's order has changed: the run stands.
    if (now && this.#resimTimer === undefined && this.#asks() === this.#played) { this.#render(); return; }
    if (this.#newChange) { this.#newChange = false; if (this.#outcome) { this.#before = this.#outcome; this.#outcome = null; } }
    if (now) {
      window.clearTimeout(this.#resimTimer);
      this.#resimTimer = undefined;
      this.#simulate();
    } else this.#resimTimer ??= window.setTimeout(() => { this.#resimTimer = undefined; this.#simulate(); }, DRAG_EVERY);
    this.#render();
  }

  /** All that makes the run: the plan, the rotations, and the mode, the seed, the start and the scenes. */
  #asks(): string { return JSON.stringify([this.#options(this.#difficulty), this.#rotations]); }

  #options(difficulty: World["difficulty"]): RunOptions {
    return { profile: "rising-gods", consumables: true, playbook: planOf(this.#book), seed: this.#seed, start: this.#start, difficulty, seconds: bossOf(this.#book.boss).cap, toEnd: true, ...(this.#scenes && this.#start === "pull" && hasScenes(this.#book.boss) ? { scenes: true } : {}) };
  }

  /** Asks for the run of the plan as it stands; it comes in parts (#arrived). */
  #simulate(): void {
    this.#played = this.#asks();
    this.#runs.play(this.#options(this.#difficulty), this.#used, this.#t);
    this.#batch = null;
    this.#runError = null;
    this.#runAsked = true;
    this.#top.renderStatus();
    window.clearTimeout(this.#aheadTimer);
  }

  /** A part of the run is there. The lists and the orders do not depend on it: they are not drawn again under the owner's hands. */
  #arrived(news: RunNews): void {
    this.#recording = news.recording;
    if (!news.preview) {
      this.#runAsked = false;
      this.#simMs = news.ms;
      this.#playedTo = news.done ? null : news.at;
      if (news.first) { this.#span = this.#knownSpan(); this.#t = Math.min(this.#t, this.#span); }
      if (news.done) {
        this.#span = news.at;
        this.#t = Math.min(this.#t, this.#span);
        this.#keepSpan();
        // A win counts to the boss's last death (the run goes on a little after it); one won without his death, or a wipe, to its end.
        const s = news.recording.summary, module = bossOf(this.#book.boss), lords = new Set(news.recording.frames.at(-1)?.units.filter((u) => isLord(module, u.kind)).map((u) => u.id));
        const fell = s.over === "boss" ? news.recording.events.findLast((ev) => ev.e === "death" && lords.has(ev.unit))?.t : undefined;
        this.#outcome = { over: s.over, time: Math.max(0, (fell ?? news.at) - (s.engaged ?? 0)), hp: s.bossHp, deaths: s.deaths.length };
        this.#timeline.renderOutcome();
        const met = [...new Set(news.recording.frames.map((f) => f.stage).filter((id) => id !== null))];
        if (met.join() !== this.#met.join()) { this.#met = met; this.#lists.render(); } else this.#lists.renderTimes();
        this.#playAhead();
      } else if (news.at > this.#span) this.#span = longer(news.at);
    }
    if (this.#wanted !== null) {
      const at = this.#entry(this.#wanted);
      if (at !== null) { this.#t = at; this.#wanted = null; this.#runs.look(at); }
      else if (news.done) this.#wanted = null;
    }
    if (this.#wantedOwn !== null && !news.preview) { const id = this.#wantedOwn; if (id === this.#own) this.#intoOwn(id); else this.#wantedOwn = null; if (news.done) this.#wantedOwn = null; }
    const holding = this.frame?.stage;
    if (!this.#stagePicked && !news.preview && holding && this.phase(holding)) { this.#stagePicked = true; this.#stage = holding; this.#render(); return; }
    if (news.first) { this.#render(); return; }
    this.#showMoment();
    this.#top.renderStatus();
    if (news.summary) this.#inspector.runChecks();
  }

  #spanName(): string { return `${this.#book.boss}:${this.#difficulty}:${this.#start}`; }
  #spans(): Record<string, number> {
    try { return JSON.parse(localStorage.getItem(SPAN_KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
  }
  /** The last whole length of this fight, or a first guess. */
  #knownSpan(): number { return this.#spans()[this.#spanName()] ?? longer(0); }
  #keepSpan(): void {
    try { localStorage.setItem(SPAN_KEY, JSON.stringify({ ...this.#spans(), [this.#spanName()]: this.#span })); } catch { /* storage is off: the next one is guessed */ }
  }

  /** With a saved plan at rest, the boss's other modes are played into the store, one after the other: a click on one then shows it at once. */
  #playAhead(): void {
    window.clearTimeout(this.#aheadTimer);
    if (this.dirty) return;
    this.#aheadTimer = window.setTimeout(() => {
      const mine = this.#aheadTimer, rotations = { ...this.#used };
      void (async () => {
        for (const mode of MODES) if (mode !== this.#difficulty && this.#aheadTimer === mine && !this.dirty) await this.#runs.store(this.#options(mode), rotations);
      })().catch((error: unknown) => console.warn("the other modes", error));
    }, AHEAD_AFTER);
  }

  #drag(to: MapPoint, done: boolean, grip: Grip = "slot"): void {
    const place = this.place();
    const frame = this.frame;
    const boss = frame?.units.find((u) => u.id === frame.focus);
    const phase = this.phase();
    if (!phase || !frame || !boss) return;
    if (this.#own && !this.#ownMove()) return;
    if (!this.#dragStarted) { this.#remember(); this.#dragStarted = true; }
    if (place?.mode === "each" && place.spots) {
      if (grip.startsWith("member:")) {
        const i = Number(grip.slice("member:".length));
        if (place.spots[i]) place.spots[i] = [round1(to.x), round1(to.y)];
      } else {
        // The group's ring: every member's spot moves with it.
        const n = place.spots.length;
        const cx = place.spots.reduce((a, p) => a + p[0], 0) / n, cy = place.spots.reduce((a, p) => a + p[1], 0) / n;
        place.spots = place.spots.map((p) => [round1(p[0] + to.x - cx), round1(p[1] + to.y - cy)]);
      }
    } else if (!place || this.dragFixes()) {
      // A slot without a spot of its own here (none, the pull spot, stay, as another): it gets a fixed
      // spot where it is dropped; its notes, reaction and tolerance stay.
      const { mode: _mode, as: _as, phase: _phase, at: _at, distance: _distance, angle: _angle, radius: _radius, center: _center, ...kept } = place ?? { mode: "fixed" as const };
      const fixed: Placement = { ...kept, mode: "fixed", at: [round1(to.x), round1(to.y)] }, own = this.#ownMove();
      if (own) own.move = fixed; else phase.places[this.#slot] = fixed;
    } else if (place.mode === "fixed" || (place.mode === "spread" && place.center !== "boss")) place.at = [round1(to.x), round1(to.y)];
    else {
      place.distance = round1(dist(boss, to));
      place.angle = degrees(angleTo(boss, to) - frame.bossFrame);
    }
    if (done) this.#dragStarted = false;
    this.#changed(done);
    if (done) { if (this.#own) this.#wantedOwn = this.#own; else this.#intoStage(); }
  }

  /**
   * After a drop: if the selected stage does not hold at this moment, the timeline goes to the nearest
   * moment it does, a little into it (up to 3 s) so its bots have walked to the moved spot.
   */
  #intoStage(): void {
    const at = this.#entry(this.#stage);
    if (at === null) { if (this.#playedTo !== null) this.#wanted = this.#stage; return; }
    if (at === this.#t) return;
    this.#t = at;
    this.#runs.look(at);
    this.#showMoment();
    this.#top.render();
  }

  /** The moment the timeline shows a stage at, from the current one (stageEntry). */
  #entry(stage: string): number | null {
    const r = this.#recording;
    return r ? stageEntry(r.frames, this.#span, stage, this.#t) : null;
  }

  /** Whether the picked order's place is what its group follows at this moment. */
  #ownHolds(frame: Frame | null): boolean {
    const move = this.#ownMove()?.move;
    return !!frame && !!move && frame.units.some((u) => { const o = frame.orders[u.id]; return u.slot === this.#slot && !!o && follows(o, move); });
  }

  /** One of the picked ready-made order's places (gather, stand). */
  #dragPlace(to: MapPoint, done: boolean, index: number): void {
    const group = this.#book.mechanics?.find((x) => x.id === this.#rule)?.groups?.[index];
    if (!group) return;
    if (!this.#dragStarted) { this.#remember(); this.#dragStarted = true; }
    group.at = [round1(to.x), round1(to.y)];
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
    const frame = this.frame, module = bossOf(this.#book.boss), realm = this.#realm;
    this.#nameRealms(frame);
    const shown = frame && frameIn(module, realm, frame);
    if (this.#world) {
      this.#world.showProps(module, shown?.marks ?? [], frame?.objects, realm, this.#playing, frame?.grounds);
      if (this.#map === this.#map2d) this.#world.visuals.show([], this.#world.props);
    }
    this.#map.show({
      recording: this.#recording, realm, t: this.#t, frame: shown, playing: this.#playing, selectedSlot: this.#slot,
      ...this.handle(frame), members: this.memberSpots(), handleActive: this.#ownMove() ? this.#ownHolds(frame) : frame?.stage === this.#stage, entrance: this.entrance(), pullLine: !this.#noPlace() && this.place()?.mode === "pull",
      auras: this.#aurasOverHeads ? this.#auraShow : null,
      addHealth: this.#healthOverAdds ? this.l.numbers : null,
      order: this.#mapOrder(shown),
    });
    this.#timeline.draw();
    this.#raid.show(frame, this.#t);
    this.#bossFrames.show(frame && { ...frame, units: frame.units.filter((u) => isLord(module, u.kind) || unitIn(module, realm, u)) }, this.#t);
    this.#lists.markActive();
    this.#inspector.renderWhy();
    this.#inspector.renderEffect();
    this.#inspector.renderMeter();
    this.#inspector.renderRotation();
  }

  #render(): void {
    this.#top.render();
    this.#timeline.renderOutcome();
    this.#lists.render();
    this.#inspector.render();
    this.#showMoment();
  }
}

// The tactics editor's workspace (docs/TRAINING-DESIGN.md §4.2): stages, groups and rules on the left
// (Lists), the map in the middle (a MapSurface), the order, texts and results on the right
// (Inspector), the timeline below (Timeline), the top bar (TopBar). This page holds the state: the
// plan with undo and saving, the run (every change simulates the fight again in the engine,
// src/engine/recording.ts), the selection and the timeline's moment. The parts render from it.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import { entranceOf, type Phase, type Placement, type Playbook, type TargetOrder, type Words } from "../engine/playbook.ts";
import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import { simulate, type Frame, type Recording, type Summary, checkValue } from "../engine/recording.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { fillNames } from "../engine/names.ts";
import { angleTo, dist, offset } from "../engine/geometry.ts";
import { MapCanvas } from "./MapCanvas.ts";
import type { MapPoint, MapSurface } from "./MapSurface.ts";
import type { Icons } from "./Icons.ts";
import type { WorldMap } from "./WorldMap.ts";
import { Map3D } from "./Map3D.ts";
import { formatNumber, type Labels } from "./labels.ts";
import { DRAG_AHEAD, type Editor, type GameNames, type PageData } from "./Editor.ts";
import { defaultTargets, degrees, round1, stageEntry } from "./editing.ts";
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
  /** The timeline's length (ms): the last whole run's. */
  #span = 0;
  #t = 0;
  #stage: string;
  #slot: string;
  #rule: string | null = null;
  #target: number | null = null;
  #playing = false;
  #lastTick = 0;
  #resimTimer: number | undefined;
  #saveStatus = "";
  #dragStarted = false;
  #icons: Icons | undefined;
  #batch: string | null = null;

  readonly #map2d: MapCanvas;
  #map3d: Map3D | undefined;
  #map: MapSurface;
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
        <main><canvas class="room"></canvas><canvas class="map"></canvas><canvas class="overlay3d" hidden></canvas><label class="room-toggle" hidden><input type="checkbox" checked> <span></span></label>
          <div class="view-switch"><button class="v2d" aria-pressed="true"></button><button class="v3d" disabled></button></div></main>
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
      lines: bossOf(this.#book.boss).room.lines,
      slotColor: (slot) => this.#book.slots.find((s) => s.id === slot)?.color ?? "#888",
      spellNames: this.names.spells,
    });
    this.#map2d = map;
    this.#map = map;
    const v2d = page.querySelector(".v2d") as HTMLButtonElement, v3d = page.querySelector(".v3d") as HTMLButtonElement;
    v2d.textContent = l.view2d; v3d.textContent = l.view3d;
    v3d.title = data.world ? l.view3dLoading : l.noWebGL;
    v2d.addEventListener("click", () => this.#switchView("2d"));
    v3d.addEventListener("click", () => this.#switchView("3d"));
    // Open on his room (the bait and hunter spots lie within about 40 yd of his spot) and the
    // entrance; the raid's rows stand up to 5 yd behind it.
    const [mx, my] = this.#book.middle;
    const gate = this.entrance(), away = angleTo({ x: mx, y: my }, gate);
    map.fit([{ x: mx - 42, y: my - 42 }, { x: mx + 42, y: my + 42 }, gate, offset(gate, away, 8)]);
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
        toggle.hidden = false;
        map.onView = (view) => world.showTop(view);
        map.draw();
        this.#worldReady(world);
      }, (error: unknown) => { console.error("the hall", error); this.#worldFailed(error); });
    }
    if (data.selection) void data.selection.then((radii) => { this.#map2d.selection = radii; if (this.#map3d) this.#map3d.selection = radii; this.#map2d.draw(); }, (error: unknown) => console.error("the selection circles", error));
    if (data.icons) void data.icons.then((icons) => { this.#icons = icons; this.#map2d.icons = icons; if (this.#map3d) this.#map3d.icons = icons; this.#render(); }, (error: unknown) => console.error("the icons", error));
    this.#map2d.onPick = (slot) => this.selectSlot(slot);
    this.#map2d.onDrag = (to, done, grip) => (grip === "entrance" ? this.#dragEntrance(to, done) : this.#drag(to, done));

    window.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "z") { event.preventDefault(); this.undo(); }
      if ((event.ctrlKey || event.metaKey) && event.key === "s") { event.preventDefault(); this.save(); }
    });
    window.addEventListener("beforeunload", (event) => { if (this.dirty) event.preventDefault(); });
    const tick = (now: number) => {
      if (this.#playing && this.#recording) {
        this.#t = Math.min(this.#span, this.#t + (now - this.#lastTick));
        if (this.#t >= this.#span) { this.#playing = false; this.#top.render(); }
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
  get span(): number { return this.#span; }
  get playing(): boolean { return this.#playing; }
  get difficulty(): World["difficulty"] { return this.#difficulty; }
  get start(): Start { return this.#start; }
  get seed(): number { return this.#seed; }
  get stage(): string { return this.#stage; }
  get slot(): string { return this.#slot; }
  get rule(): string | null { return this.#rule; }
  get target(): number | null { return this.#target; }
  targets(): { unit: string; slots: string[]; isDefault: boolean }[] {
    const own = this.#book.targets;
    return (own ?? defaultTargets(this.#book, bossOf(this.#book.boss))).map((t) => ({ unit: t.unit, slots: [...t.slots], isDefault: !own }));
  }
  ownTargets(): TargetOrder[] { return (this.#book.targets ??= defaultTargets(this.#book, bossOf(this.#book.boss))); }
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
    this.#target = null;
    // The timeline goes to the moment nearest now at which the stage holds (stageEntry). The pull's
    // stages hold only in a run that starts with the pull, so a later start switches to it.
    let at = this.#entry(id);
    if (at === null && (phase.when === "countdown" || phase.when === "pull") && this.#start !== "pull") {
      this.#start = "pull";
      this.#t = 0;
      this.#simulate();
      at = this.#entry(id);
    }
    if (at !== null) this.#t = at;
    this.#render();
  }

  selectSlot(id: string): void { this.#slot = id; this.#rule = null; this.#target = null; this.#render(); }
  selectRule(id: string): void { this.#rule = id; this.#target = null; this.#render(); }
  selectTarget(index: number): void { this.#target = index; this.#rule = null; this.#render(); }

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
        // The boss module's checks that aggregate (BossModule.checks' batch), then the deaths.
        const parts: string[] = [];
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
        const deaths = results.reduce((a, r) => a + r.deaths.length, 0);
        this.#batch = `${l.batchResult}: ${[...parts, `${l.deaths} ${deaths}`].join(" · ")}`;
        this.#inspector.renderChecks();
        return;
      }
      results.push(simulate({ playbook: book, seed: this.#seed + results.length + 1, start: this.#start, difficulty: this.#difficulty, seconds: bossOf(this.#book.boss).cap, toEnd: true, every: 1000 }).summary);
      window.setTimeout(next, 0);
    };
    window.setTimeout(next, 0);
  }

  playInTraining(): void {
    // The training page: the same start, difficulty and seed, the selected group played by the owner
    // (training/main.ts reads `slot`; without `watch` it is played, not watched).
    const q = new URLSearchParams({ locale: this.locale, boss: this.#book.boss, start: this.#start, mode: this.#difficulty, seed: String(this.#seed), slot: this.#slot });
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
    const boss = frame?.units.find((u) => u.kind === "boss");
    if (!place || !frame || !boss) return { handle: null, anchor: null };
    const middle = { x: this.#book.middle[0], y: this.#book.middle[1] };
    const relative = (p: Placement) => offset(boss, frame.bossFrame + ((p.angle ?? 0) * Math.PI) / 180, p.distance ?? 0);
    if (place.mode === "fixed") return { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    if (place.mode === "boss") return { handle: relative(place), anchor: boss };
    if (place.mode === "spread") return place.center === "boss" ? { handle: relative(place), anchor: boss } : { handle: place.at ? { x: place.at[0], y: place.at[1] } : middle, anchor: null };
    return { handle: null, anchor: null };
  }

  entrance(): MapPoint { return entranceOf(this.#book, bossOf(this.#book.boss).room); }

  num(value: number, digits = 1, fixed = false): string { return formatNumber(this.l, value, digits, fixed); }
  #words(words: Words | undefined): string | undefined { return words?.[this.locale]; }
  stageLabel(id: string): string { return this.#words(this.phase(id)?.label) ?? id; }
  slotLabel(id: string): string { return this.#words(this.#book.slots.find((s) => s.id === id)?.label) ?? id; }
  ruleLabel(id: string): string { return this.#words(this.#book.mechanics?.find((m) => m.id === id)?.label) ?? id; }
  languages(): ClientLocale[] { return [this.locale, ...CLIENT_LOCALES.filter((other) => other !== this.locale)]; }

  // ---- inside ----
  /** The hall loaded: the 3D view can be switched on. */
  #worldReady(world: WorldMap): void {
    const page = this.#map2d.canvas.closest("#tactics")!;
    const overlay = page.querySelector(".overlay3d") as HTMLCanvasElement;
    const map3d = new Map3D(overlay, world, {
      middle: { x: this.#book.middle[0], y: this.#book.middle[1] },
      entranceLabel: this.l.entrance,
      slotColor: (slot) => this.#book.slots.find((s) => s.id === slot)?.color ?? "#888",
      spellNames: this.names.spells,
    });
    map3d.icons = this.#map2d.icons;
    map3d.selection = this.#map2d.selection;
    map3d.onPick = (slot) => this.selectSlot(slot);
    map3d.onDrag = (to, done, grip) => (grip === "entrance" ? this.#dragEntrance(to, done) : this.#drag(to, done));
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

  /** Before a change: the plan as it was, for undo. */
  #remember(): void {
    this.#history.push(JSON.stringify(this.#book));
    if (this.#history.length > 200) this.#history.shift();
  }

  #changed(now = false): void {
    window.clearTimeout(this.#resimTimer);
    if (now) { this.#simulate(); this.#render(); return; }
    // Live while dragging: only up to a little past the moment shown (the whole fight once let go).
    this.#resimTimer = window.setTimeout(() => { this.#simulate(true); this.#render(); }, 60);
    this.#render();
  }

  /**
   * The run again: the whole fight, or (`ahead`, while a spot is dragged) only up to DRAG_AHEAD past the
   * moment shown, keeping the timeline's length.
   */
  #simulate(ahead = false): void {
    const t0 = performance.now();
    const part = ahead && this.#span > 0 ? Math.min(bossOf(this.#book.boss).cap * 1000, this.#t + DRAG_AHEAD) : null;
    this.#recording = simulate({ playbook: this.#book, seed: this.#seed, start: this.#start, difficulty: this.#difficulty, seconds: (part ?? bossOf(this.#book.boss).cap * 1000) / 1000, toEnd: true });
    this.#simMs = performance.now() - t0;
    if (part === null) this.#span = this.#recording.seconds * 1000;
    this.#t = Math.min(this.#t, this.#span);
    this.#batch = null;
  }

  #drag(to: MapPoint, done: boolean): void {
    const place = this.place();
    const frame = this.frame;
    const boss = frame?.units.find((u) => u.kind === "boss");
    if (!place || !frame || !boss) return;
    if (!this.#dragStarted) { this.#remember(); this.#dragStarted = true; }
    if (place.mode === "fixed" || (place.mode === "spread" && place.center !== "boss")) place.at = [round1(to.x), round1(to.y)];
    else {
      place.distance = round1(dist(boss, to));
      place.angle = degrees(angleTo(boss, to) - frame.bossFrame);
    }
    if (done) this.#dragStarted = false;
    this.#changed(done);
    if (done) this.#intoStage();
  }

  /**
   * After a drop: if the selected stage does not hold at this moment, the timeline goes to the nearest
   * moment it does, a little into it (up to 3 s) so its bots have walked to the moved spot.
   */
  #intoStage(): void {
    const at = this.#entry(this.#stage);
    if (at === null || at === this.#t) return;
    this.#t = at;
    this.#showMoment();
    this.#top.render();
  }

  /** The moment the timeline shows a stage at, from the current one (stageEntry). */
  #entry(stage: string): number | null {
    const r = this.#recording;
    return r ? stageEntry(r.frames, this.#span, stage, this.#t) : null;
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
      ...this.handle(frame), handleActive: frame?.stage === this.#stage, entrance: this.entrance(), pullLine: this.place()?.mode === "pull",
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

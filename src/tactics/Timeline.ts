// The bottom bar: play/pause, the run's stages as coloured bands, his casts, the charges and deaths as
// marks, the fight's seconds and the cursor; a click or drag on the bar moves the moment, and a click
// (no drag) also selects the stage holding there, so the lists and the map show that stage's orders.

import { bossOf } from "../engine/bosses/index.ts";
import { isLord } from "../engine/boss.ts";
import type { Recording } from "../engine/recording.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { stageColor, type Editor, type Outcome } from "./Editor.ts";
import { compareOutcomes } from "./orders.ts";
import { markStep, secondMarks, stageBands } from "./editing.ts";
import { Icons } from "./Icons.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { auraIconKey } from "./RaidFrames.ts";

export class Timeline {
  readonly #editor: Editor;
  readonly #canvas: HTMLCanvasElement;
  readonly #play: HTMLButtonElement;
  readonly #time: HTMLElement;
  readonly #outcome: HTMLElement;
  /** Where a press began (CSS px) and whether it has moved into a drag. */
  #press: { x: number; dragged: boolean } | null = null;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    root.innerHTML = `<div class="tl-head"><button class="playpause"></button><span class="time"></span><span class="spacer"></span><span class="outcome"></span></div><canvas class="timeline"></canvas>`;
    this.#play = root.querySelector(".playpause")!;
    this.#canvas = root.querySelector(".timeline")!;
    this.#time = root.querySelector(".time")!;
    this.#outcome = root.querySelector(".outcome")!;
    this.#play.addEventListener("click", () => editor.togglePlay());
    this.#canvas.addEventListener("pointerdown", (event) => {
      try { this.#canvas.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer */ }
      this.#press = { x: event.clientX, dragged: false };
      this.#scrub(event);
    });
    this.#canvas.addEventListener("pointermove", (event) => {
      if (!event.buttons) return;
      if (this.#press && Math.abs(event.clientX - this.#press.x) > 4) this.#press.dragged = true;
      this.#scrub(event);
    });
    this.#canvas.addEventListener("pointerup", () => {
      const press = this.#press;
      this.#press = null;
      // A click on a stretch selects its stage (a rule shown stays shown); a drag only scrubs.
      const stage = editor.frame?.stage;
      if (press && !press.dragged && stage && stage !== editor.stage && !editor.rule) editor.selectStage(stage);
    });
    new ResizeObserver(() => this.draw()).observe(this.#canvas);
  }

  /** What the last change did: the run before it and the one with it, better in green, worse in red; and the way back. */
  renderOutcome(): void {
    const e = this.#editor, w = e.l.board, box = this.#outcome, { before, after } = e.compared;
    box.innerHTML = "";
    box.title = w.oneFight;
    const words = (o: Outcome): string => {
      const s = Math.round(o.time / 1000), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      const end = (o.over === "boss" ? w.won : o.over === "raid" ? w.lost : w.open).replace("{time}", time).replace("{hp}", e.num(o.hp, 0));
      return `${end} · ${w.deadCount.replace("{n}", String(o.deaths))}`;
    };
    const part = (label: string, o: Outcome | null, name: string) => {
      const span = document.createElement("span"); span.className = name; span.textContent = `${label}: ${o ? words(o) : "…"}`; box.append(span);
    };
    if (before) part(w.before, before, "was");
    if (before || after) part(w.after, after, before && after ? { 1: "better", 0: "same", [-1]: "worse" }[Math.sign(compareOutcomes(after, before))]! : "same");
    if (!before) { const hint = document.createElement("span"); hint.className = "hint"; hint.textContent = w.noBefore; box.append(hint); }
    else if (e.canUndo) { const b = document.createElement("button"); b.textContent = w.takeBack; b.addEventListener("click", () => e.undo()); box.append(b); }
  }

  #scrub(event: PointerEvent): void {
    const r = this.#editor.recording;
    if (!r) return;
    const box = this.#canvas.getBoundingClientRect();
    this.#editor.seek(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * this.#editor.span);
  }

  /** The few of a run's events that have a mark, read once a recording: a draw is every frame of the playback. */
  #marksOf(r: Recording): readonly StreamEvent[] {
    if (this.#marks.of !== r) this.#marks = { of: r, events: r.events.filter((ev) => ev.e === "cast" || ev.e === "death" || (ev.e === "spell" && DEFENSIVE_SPELLS.includes(ev.spell))) };
    return this.#marks.events;
  }
  #marks: { of: Recording | null; events: readonly StreamEvent[] } = { of: null, events: [] };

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
    const total = e.span;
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
      // The selected stage's stretches: a light strip under the band (where its orders hold).
      if (b.stage === e.stage && !e.rule) { g.fillStyle = "#f2f5f8"; g.fillRect(x(b.from), band - px(3), Math.max(1, x(b.to - b.from)), px(3)); }
    }
    // The fight's seconds on the bar: a thin line and the number, light on the bands.
    g.font = `bold ${px(10)}px system-ui, sans-serif`;
    for (const s of secondMarks(zero, total, markStep(total, w, px(36)))) {
      const at = x(s * 1000 + zero);
      g.fillStyle = "rgba(0, 0, 0, 0.45)"; g.fillRect(at, 0, px(1), band);
      g.fillStyle = "#000"; g.fillText(`${s}`, at + px(3), px(12));
      g.fillStyle = "#f2f5f8"; g.fillText(`${s}`, at + px(2), px(11));
    }
    // Each time the picked order did something: yellow, on the bands' lower edge.
    for (const o of e.effect?.all ?? []) {
      const from = x(o.from), width = Math.max(px(3), x(o.to) - from);
      g.fillStyle = "#000"; g.fillRect(from - px(1), band - px(7), width + px(2), px(7));
      g.fillStyle = "#ffd200"; g.fillRect(from, band - px(6), width, px(5));
    }
    // One row of marks under the bar: his casts (as his module marks them), the tanks' defensive
    // cooldowns (green), the charges (red ticks), players' deaths (a white cross).
    const row = band + px(4), rowH = h - row - px(2);
    const show = bossOf(r.boss).show;
    const lords = (r.frames[0]?.units ?? []).filter((u) => isLord(bossOf(r.boss), u.kind)).map((u) => u.id);
    for (const ev of this.#marksOf(r)) {
      if (ev.e === "cast" && lords.includes(ev.unit)) {
        // His casts as the module marks them: a coloured bar over the cast time, or an icon.
        const mark = show.timeline.find((m) => m.spell === ev.spell);
        const sprite = mark?.mark === "icon" ? e.icons?.spell(mark.icon) : undefined;
        if (mark?.mark === "bar") { g.fillStyle = mark.color; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
        else if (sprite) Icons.draw(g, sprite, x(ev.t) + px(7), row + rowH / 2, Math.min(rowH, px(16)));
        else { g.fillStyle = "#e8d8a8"; g.fillRect(x(ev.t), row, Math.max(px(2), x(ev.ms)), px(5)); }
      }
      // A tank's defensive cooldown (defensives.ts): its icon on a green ground at the moment he uses it.
      if (ev.e === "spell" && DEFENSIVE_SPELLS.includes(ev.spell)) {
        const sprite = e.icons?.spell(auraIconKey(ev.spell));
        const size = Math.min(rowH, px(14));
        g.fillStyle = "#40e040"; g.fillRect(x(ev.t), row + px(1), size + px(2), size + px(2));
        if (sprite) Icons.draw(g, sprite, x(ev.t) + px(1) + size / 2, row + px(2) + size / 2, size);
      }
      if (ev.e === "death") {
        const kind = r.frames[0]!.units.find((u) => u.id === ev.unit)?.kind;
        if (kind === "player") { g.font = `bold ${px(13)}px system-ui, sans-serif`; g.fillStyle = "#fff"; g.fillText("✝", x(ev.t) - px(4), h - px(4)); }
        // His death, the fight's end: his skull mark.
        if (kind === "boss" && e.icons) Icons.draw(g, e.icons.raidTarget(8), x(ev.t), row + rowH / 2, Math.min(rowH, px(16)));
      }
    }
    // A charge's line beginning in a frame (BossModule.marks): a red tick.
    let line: string | null = null;
    for (const f of r.frames) {
      const m = f.marks.find((each) => each.kind === "line");
      const key = m && m.kind === "line" ? `${m.to.x},${m.to.y}` : null;
      if (key && key !== line) { g.fillStyle = "#ff3b3b"; g.fillRect(x(f.t) - px(1), row + px(7), px(2), rowH - px(7)); }
      line = key;
    }
    // What the run has not come to yet: the run before the last change, or nothing, under a veil.
    if (e.playedTo !== null) { g.fillStyle = "rgba(11, 14, 19, 0.6)"; g.fillRect(x(e.playedTo), 0, w - x(e.playedTo), h); }
    // The cursor over everything.
    g.fillStyle = "#ffd200"; g.fillRect(x(e.t) - px(1), 0, px(2), h);
  }
}

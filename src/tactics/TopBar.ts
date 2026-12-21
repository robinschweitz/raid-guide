// The top bar: the title, the difficulty and start, the seed, the status, undo, save, and the button
// that opens the training page.

import type { Start } from "../engine/scenario.ts";
import type { World } from "../engine/types.ts";
import type { Editor } from "./Editor.ts";
import { bossOf } from "../engine/bosses/index.ts";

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
      <span class="spacer"></span><span class="status"></span><button class="undo"></button><button class="save primary"></button><button class="training"></button>`;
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
    this.#training.textContent = l.playInTraining;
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
    group(this.#difficulty, [["10n", n.normal], ["25n", n.normal25], ["10h", n.heroic], ["25h", n.heroic25]], e.difficulty, (v) => e.setRun({ difficulty: v as World["difficulty"] }));
    // The engine's pull, then the boss's starts by their spell's name (Spell.dbc) or our words.
    const starts: [string, string][] = [["pull", l.pull], ...bossOf(e.book.boss).starts.map((s): [string, string] =>
      [s.id, !s.label ? s.id : "spell" in s.label ? n.spell(s.label.spell) : s.label.words[e.locale]])];
    group(this.#start, starts, e.start, (v) => e.setRun({ start: v as Start }));
    if (document.activeElement !== this.#seed) this.#seed.value = String(e.seed);
    this.#undo.disabled = !e.canUndo;
    this.#save.disabled = !e.dirty || e.invalid;
    // A lab target (the dummy) has no training run (BossModule.lab); a change must be saved before the training reads it.
    const lab = bossOf(e.book.boss).lab === true;
    this.#training.disabled = e.dirty || lab;
    this.#training.title = lab ? l.labNoTraining : e.dirty ? l.saveFirst : "";
    this.#status.textContent = e.invalid ? l.rotation.invalidStatus : e.dirty ? l.unsaved : e.saveStatus || `${l.simulated} ${e.num(e.simMs, 0)} ms`;
    this.#status.classList.toggle("dirty", e.dirty || e.invalid);
  }
}

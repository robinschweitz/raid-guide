// The raid's frames over the map (owner, 22 Nov 2026: "ich würde gerne auch in der Preview die Debuffs,
// die auf den Charakteren sind, sehen"): one per player at the moment shown, the name in its class
// colour, a health bar, and its auras of note as icons with the seconds left: the boss's debuffs
// outlined red, the raid's own defensives green. Names and icons from the locale's Spell.dbc.

import type { Frame } from "../engine/recording.ts";
import { CLASS_COLOR } from "../training/Looks.ts";
import { Icons } from "./Icons.ts";

export interface RaidFramesOptions {
  /** The auras shown (the module's HUD spells and the engine's defensives), by spell, and which are the raid's own. */
  shown: ReadonlySet<number>;
  own: ReadonlySet<number>;
  spellName(spell: number): string;
}

/** The icon key a shown aura's sprite is loaded under (main.ts). */
export const auraIconKey = (spell: number): string => `aura:${spell}`;

const MAX_AURAS = 4;

export class RaidFrames {
  readonly #root: HTMLElement;
  readonly #options: RaidFramesOptions;
  icons: Icons | undefined;
  /** What the frames show now, so an unchanged moment rebuilds nothing. */
  #key = "";

  constructor(parent: HTMLElement, options: RaidFramesOptions) {
    this.#options = options;
    this.#root = document.createElement("div");
    this.#root.className = "raid-frames";
    parent.append(this.#root);
  }

  set hidden(value: boolean) { this.#root.hidden = value; }

  show(frame: Frame | null, t: number): void {
    const players = frame ? frame.units.filter((u) => u.kind === "player") : [];
    const rows = players.map((u) => {
      const auras = u.auras.map((spell, i) => ({ spell, end: u.auraEnds[i] ?? null })).filter((a) => this.#options.shown.has(a.spell)).slice(0, MAX_AURAS);
      return { u, auras };
    });
    const key = `${this.icons ? 1 : 0}|${rows.map(({ u, auras }) => `${u.id}:${u.name}:${u.cls ?? ""}:${Math.round((u.hp / u.maxHp) * 100)}:${u.alive}:${auras.map((a) => `${a.spell}/${a.end === null ? "" : Math.ceil((a.end - t) / 1000)}`).join(",")}`).join(";")}`;
    if (key === this.#key) return;
    this.#key = key;
    this.#root.replaceChildren(...rows.map(({ u, auras }) => {
      const row = document.createElement("div");
      row.className = `raid-frame${u.alive ? "" : " dead"}`;
      const share = u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
      const bar = document.createElement("div");
      bar.className = "hp";
      bar.innerHTML = `<i style="width:${(share * 100).toFixed(1)}%;background:${CLASS_COLOR[u.cls ?? ""] ?? "#888"}"></i><span></span>`;
      bar.querySelector("span")!.textContent = u.name;
      row.append(bar);
      const list = document.createElement("div");
      list.className = "auras";
      for (const a of auras) {
        const cell = document.createElement("div");
        cell.className = `aura ${this.#options.own.has(a.spell) ? "own" : "debuff"}`;
        cell.title = this.#options.spellName(a.spell);
        const sprite = this.icons?.spell(auraIconKey(a.spell));
        if (sprite) cell.append(Icons.element(sprite, 18));
        if (a.end !== null) {
          const left = document.createElement("span");
          left.textContent = String(Math.max(0, Math.ceil((a.end - t) / 1000)));
          cell.append(left);
        }
        list.append(cell);
      }
      row.append(list);
      return row;
    }));
  }
}

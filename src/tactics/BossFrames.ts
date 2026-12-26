// The boss's and his adds' frames over the map (owner, 22 Nov 2026: "eine Sicht über das Leben und die
// Runenmacht des Bosses, selbes für die Adds"): at the moment shown, the boss first, then his living
// creatures that have a body: the name (AzerothCore's locale tables), a health bar with its share, the
// boss's power when he has some (Saurfang's Blood Power, Deathwhisper's mana), and his auras of note.

import type { Frame, FrameUnit } from "../engine/recording.ts";
import { isLord, type BossModule } from "../engine/boss.ts";
import { Icons } from "./Icons.ts";
import { auraIconKey } from "./RaidFrames.ts";
import { auraItems, type AuraShow } from "./auraIcons.ts";

export interface BossFramesOptions {
  module: BossModule;
  /** A creature's name by entry (the locale's creature names). */
  creature(entry: number): string;
  spellName(spell: number): string;
  auras: AuraShow;
  /** The number format of the page's locale. */
  numbers: string;
  /** "+{count} more" for adds past the last frame. */
  more: string;
}

const MAX_ADDS = 8;

export class BossFrames {
  readonly #root: HTMLElement;
  readonly #o: BossFramesOptions;
  icons: Icons | undefined;
  #key = "";

  constructor(parent: HTMLElement, options: BossFramesOptions) {
    this.#o = options;
    this.#root = document.createElement("div");
    this.#root.className = "boss-frames";
    parent.append(this.#root);
  }

  show(frame: Frame | null, t: number): void {
    const units = this.#o.module.units;
    const all = (frame?.units ?? []).filter((u) => u.alive && u.kind !== "player" && (isLord(this.#o.module, u.kind) || (units[u.kind]?.display !== undefined && !units[u.kind]!.inert)))
      .sort((a, b) => (isLord(this.#o.module, a.kind) ? 0 : 1) - (isLord(this.#o.module, b.kind) ? 0 : 1) || a.id - b.id);
    const shown = all.slice(0, 1 + MAX_ADDS);
    const key = `${this.icons ? 1 : 0}|${all.length}|${shown.map((u) => `${u.id}:${Math.round((u.hp / u.maxHp) * 1000)}:${u.power ?? ""}:${auraItems(u, this.#o.auras).map((a) => `${a.spell}/${a.end === null ? "" : Math.ceil((a.end - t) / 1000)}`).join(",")}`).join(";")}`;
    if (key === this.#key) return;
    this.#key = key;
    const format = new Intl.NumberFormat(this.#o.numbers, { maximumFractionDigits: 0 });
    const rows = shown.map((u) => this.#frame(u, t, format));
    if (all.length > shown.length) {
      const more = document.createElement("div"); more.className = "more";
      more.textContent = this.#o.more.replace("{count}", String(all.length - shown.length));
      rows.push(more);
    }
    this.#root.replaceChildren(...rows);
  }

  #frame(u: FrameUnit, t: number, format: Intl.NumberFormat): HTMLElement {
    const def = this.#o.module.units[u.kind];
    const box = document.createElement("div");
    box.className = `boss-frame${isLord(this.#o.module, u.kind) ? " boss" : ""}`;
    const share = u.maxHp > 0 ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
    const hp = document.createElement("div"); hp.className = "bar hp";
    hp.innerHTML = `<i style="width:${(share * 100).toFixed(1)}%"></i><span class="n"></span><span class="v"></span>`;
    hp.querySelector(".n")!.textContent = def ? this.#o.creature(def.entry) : u.name;
    hp.querySelector(".v")!.textContent = `${new Intl.NumberFormat(this.#o.numbers, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(share * 100)} %`;
    hp.title = `${format.format(u.hp)} / ${format.format(u.maxHp)}`;
    box.append(hp);
    if (u.power !== undefined && u.maxPower) {
      const power = document.createElement("div"); power.className = `bar power ${u.powerType ?? "mana"}`;
      power.innerHTML = `<i style="width:${((u.power / u.maxPower) * 100).toFixed(1)}%"></i><span class="v"></span>`;
      power.querySelector(".v")!.textContent = `${format.format(u.power)} / ${format.format(u.maxPower)}`;
      box.append(power);
    }
    const items = auraItems(u, this.#o.auras, 6);
    if (items.length) {
      const list = document.createElement("div"); list.className = "auras";
      for (const a of items) {
        const cell = document.createElement("div"); cell.className = "aura";
        cell.title = this.#o.spellName(a.spell);
        const sprite = this.icons?.spell(auraIconKey(a.spell));
        if (sprite) cell.append(Icons.element(sprite, 16));
        if (a.end !== null) { const left = document.createElement("span"); left.textContent = String(Math.max(0, Math.ceil((a.end - t) / 1000))); cell.append(left); }
        list.append(cell);
      }
      box.append(list);
    }
    return box;
  }
}

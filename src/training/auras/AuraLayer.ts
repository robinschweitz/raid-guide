// The WeakAuras over the view: icons, bars, textures and texts as their displays describe them, drawn from what state.ts finds each frame. On the
// setup window's page every switched-on aura shows with made-up values, and a group is dragged to its place.

import type { Unit, World } from "../../engine/types.ts";
import type { ShownAura } from "../auraFrames.ts";
import type { AuraStore } from "./auraStore.ts";
import { list, num, str, table, triggersOf, type Aura, type Data } from "./model.ts";
import { placed, textPoint, type Placed } from "./layout.ts";
import { auraNow, filled, loads, spellOf, type AuraMoment, type Fired, type Shown, type State } from "./state.ts";

export interface AuraHost {
  store: AuraStore;
  /** The moment, without what the combat log set off. */
  moment(): Omit<AuraMoment, "fired">;
  fired: Fired;
  /** A spell's title and icon file; undefined while its record loads. */
  spell(id: number): { name: string; icon: string | undefined } | undefined;
  /** Load the records of spells the auras name. */
  want(ids: readonly number[]): void;
  iconUrl(icon: string): Promise<string | undefined>;
}

const CSS = `
.weakauras { position: fixed; left: 50%; top: 50%; width: 0; height: 0; z-index: 15; pointer-events: none; font-family: system-ui, sans-serif; }
.weakauras > div { position: absolute; transform-origin: center; } .weakauras .pic { position: absolute; inset: 0; background-size: cover; background-position: center; background-repeat: no-repeat; }
.weakauras .fill { position: absolute; } .weakauras .text { position: absolute; white-space: pre; line-height: 1.1; font-weight: 600; } .weakauras .frame { position: absolute; box-sizing: border-box; }
.weakauras .glow { position: absolute; inset: -3px; border-radius: 3px; border: 2px solid; animation: aura-glow .8s ease-in-out infinite alternate; }
.weakauras.editing { z-index: 59; } .weakauras.editing > div { pointer-events: auto; cursor: move; touch-action: none; } .weakauras.editing > div:hover { outline: 1px dashed #ffd200; }
@keyframes aura-glow { from { opacity: .45; } to { opacity: 1; } }
`;

const colour = (value: Data[string] | undefined, other: string): string => { const c = list(value); return c.length < 3 ? other : `rgba(${c.slice(0, 3).map((v) => Math.round(num(v) * 255)).join(",")},${num(c[3], 1)})`; };
const style = (el: HTMLElement, values: Partial<Record<string, string>>): void => { for (const [key, value] of Object.entries(values)) if (el.style.getPropertyValue(key) !== value) el.style.setProperty(key, value!); };

class Element_ {
  readonly root = document.createElement("div");
  readonly #parts = new Map<string, HTMLElement>();
  #used = new Set<string>();
  picture = "";
  at: Placed | null = null;
  begin(): void { this.#used = new Set(); }
  part(name: string, cls: string): HTMLElement {
    let el = this.#parts.get(name);
    if (!el) { el = document.createElement("div"); el.className = cls; this.#parts.set(name, el); this.root.append(el); }
    this.#used.add(name);
    el.hidden = false;
    return el;
  }
  end(): void { for (const [name, el] of this.#parts) if (!this.#used.has(name)) el.hidden = true; }
}

export class AuraLayer {
  readonly #host: AuraHost;
  readonly #root = document.createElement("div");
  readonly #elements = new Map<string, Element_>();
  /** The pictures that came in: they are drawn at once. */
  #loaded = 0;
  readonly #urls = new Map<string, string | null>();
  #editing = false;
  #wanted = false;
  /** What the last drawing was made for: the world stands between its steps, and so do the auras. */
  #drawn = "";
  #changes = 0;

  constructor(host: AuraHost) {
    this.#host = host;
    const css = document.createElement("style");
    css.textContent = CSS + ".weakauras [hidden] { display: none !important; }";
    this.#root.className = "weakauras";
    document.body.append(css, this.#root);
    host.store.onChange(() => { this.#wanted = false; this.#changes++; });
    this.#root.addEventListener("pointerdown", (event) => this.#drag(event));
  }

  get editing(): boolean { return this.#editing; }
  set editing(on: boolean) { this.#editing = on; this.#root.classList.toggle("editing", on); this.update(); }

  /** CSS pixels an interface unit has: the client's interface is 768 units high at scale 1. */
  get #scale(): number { return (window.innerHeight / 768) * this.#host.store.scale; }

  /** Drawn afresh for the world's moment. */
  update(world?: World): void {
    const { store, fired } = this.#host, active = store.active();
    if (!active.length) { if (this.#elements.size) { this.#elements.clear(); this.#root.replaceChildren(); } return; }
    if (!this.#wanted) { this.#wanted = true; this.#host.want([...new Set(active.flatMap(namedSpells))]); }
    const base = this.#host.moment(), known = new Map<Unit, readonly ShownAura[]>();
    const drawn = [base.moment.world.time, base.moment.me.target, base.moment.side.focus, this.#changes, this.#loaded, window.innerWidth, window.innerHeight].join();
    if (drawn === this.#drawn && !this.#editing) return;
    this.#drawn = drawn;
    const at: AuraMoment = { ...base, fired, auras: (unit) => { let list = known.get(unit); if (!list) known.set(unit, (list = base.auras(unit))); return list; } };
    if (world) fired.read(world.events, active, base);
    const shown = new Map<string, readonly Shown[]>();
    for (const aura of active) shown.set(aura.id, this.#editing ? [preview(aura, at)] : loads(aura, at) ? auraNow(aura, at) : []);
    const scale = this.#scale, half = { x: window.innerWidth / 2 / scale, y: window.innerHeight / 2 / scale }, seen = new Set<string>();
    for (const each of placed(store.auras, shown, store.moved, half)) {
      const key = `${each.aura.id}|${each.shown.key}`;
      seen.add(key);
      let el = this.#elements.get(key);
      if (!el) { el = new Element_(); this.#elements.set(key, el); this.#root.append(el.root); }
      el.at = each;
      this.#draw(el, each, scale, at.moment.world.time);
    }
    for (const [key, el] of this.#elements) if (!seen.has(key)) { el.root.remove(); this.#elements.delete(key); }
  }

  #draw(el: Element_, each: Placed, scale: number, now: number): void {
    const { aura, shown } = each, { data, active } = shown, k = scale * each.scale, width = each.width * k, height = each.height * k;
    el.begin();
    style(el.root, { left: `${(each.x * scale - width / 2).toFixed(1)}px`, top: `${(-each.y * scale - height / 2).toFixed(1)}px`, width: `${width.toFixed(1)}px`, height: `${height.toFixed(1)}px`, opacity: String(num(data.alpha, 1)) });
    // Its progress: what is left of the time, or a value of its whole; full without either.
    const left = active.expires !== undefined && active.duration ? Math.max(0, Math.min(1, (active.expires - now) / active.duration)) : active.total ? Math.max(0, Math.min(1, (active.value ?? 0) / active.total)) : 1;
    let iconBox: { x: number; size: number } | undefined;
    if (aura.region === "icon") {
      this.#picture(el, el.part("pic", "pic"), this.#iconOf(aura, shown), data, `${1 + num(data.zoom) * 0.5}`);
      if (data.cooldown === true && active.expires !== undefined && data.cooldownSwipe !== false) {
        const gone = (data.inverse === true ? left : 1 - left) * 100, dark = "rgba(0,0,0,.62)";
        style(el.part("swipe", "pic"), { background: data.inverse === true ? `conic-gradient(${dark} ${(100 - gone).toFixed(1)}%, transparent 0)` : `conic-gradient(transparent ${gone.toFixed(1)}%, ${dark} 0)` });
      }
    } else if (aura.region === "aurabar") {
      const way = str(data.orientation, "HORIZONTAL"), flat = /^HORIZONTAL/.test(way), share = data.inverse === true ? 1 - left : left, square = data.icon === true ? (flat ? height : width) : 0, right = str(data.icon_side, "RIGHT") === "RIGHT";
      const inset = flat ? (right ? `0 ${square}px 0 0` : `0 0 0 ${square}px`) : right ? `0 0 ${square}px 0` : `${square}px 0 0 0`;
      const back = el.part("back", "fill");
      style(back, { inset, background: colour(data.backgroundColor, "rgba(0,0,0,.5)") });
      const bar = el.part("bar", "fill"), long = flat ? width - square : height - square, size = long * share, before = right ? 0 : square, from = /INVERSE$/.test(way) === flat;
      style(bar, flat ? { top: "0px", bottom: "0px", width: `${size.toFixed(1)}px`, left: `${(before + (from ? long - size : 0)).toFixed(1)}px`, background: colour(data.barColor, "#f00") }
        : { left: "0px", right: "0px", height: `${size.toFixed(1)}px`, top: `${(before + (from ? long - size : 0)).toFixed(1)}px`, background: colour(data.barColor, "#f00") });
      if (square) {
        const pic = el.part("pic", "pic");
        style(pic, flat ? { inset: right ? `0 0 0 ${width - square}px` : `0 ${width - square}px 0 0` } : { inset: right ? `${height - square}px 0 0 0` : `0 0 ${height - square}px 0` });
        this.#picture(el, pic, this.#iconOf(aura, shown), data, `${1 + num(data.zoom) * 0.5}`);
        if (flat) iconBox = { x: ((right ? 1 : -1) * (each.width - each.height)) / 2, size: each.height };
      }
    } else if (aura.region === "progresstexture") {
      const picture = str(data.foregroundTexture), own = /^Interface\\/i.test(picture) && !/^Interface\\AddOns\\/i.test(picture) ? picture.replace(/\.(blp|tga)$/i, "") : undefined, way = str(data.orientation), part = ((1 - left) * 100).toFixed(1);
      const pic = el.part("pic", "pic");
      const file = own ?? this.#iconOf(aura, shown);
      if (file) this.#picture(el, pic, file, data, "1");
      // The addon's own pictures are files of its folder, and no spell stands for this one: a glow in its colour.
      style(pic, { "background-size": "contain", ...(file ? {} : { background: `radial-gradient(closest-side, ${colour(data.foregroundColor, "#ffd200")}, transparent)` }), "clip-path": way === "VERTICAL" ? `inset(${part}% 0 0 0)` : way === "VERTICAL_INVERSE" ? `inset(0 0 ${part}% 0)` : way === "HORIZONTAL" ? `inset(0 ${part}% 0 0)` : way === "HORIZONTAL_INVERSE" ? `inset(0 0 0 ${part}%)` : "none" });
    } else if (aura.region === "text") this.#text(el, "own", str(data.displayText), data, "displayText_format_", shown, now, { x: 0, y: 0, point: pointOfText(data) }, num(data.fontSize, 12) * k, colour(data.color, "#fff"), { width, height }, k);
    list(data.subRegions).map(table).forEach((part, i) => {
      if (part.type === "subborder" && part.border_visible !== false) {
        const thick = Math.max(1, num(part.border_size, 1) * k), out = num(part.border_offset) * k;
        style(el.part(`border${i}`, "frame"), { inset: `${(-out - thick / 2).toFixed(1)}px`, border: `${thick.toFixed(1)}px solid ${colour(part.border_color, "#000")}` });
      } else if (part.type === "subglow" && part.glow === true) style(el.part(`glow${i}`, "glow"), { "border-color": part.useGlowColor === true ? colour(part.glowColor, "#ffd200") : "#ffe26b", "box-shadow": "0 0 8px 2px #ffd200aa, inset 0 0 6px #ffd200aa" });
      else if (part.type === "subtext" && part.text_visible !== false) this.#text(el, `text${i}`, str(part.text_text), part, "text_text_format_", shown, now, textPoint(part, aura.region, each, iconBox), num(part.text_fontSize, 12) * k, colour(part.text_color, "#fff"), { width, height }, k);
    });
    el.end();
  }

  #text(el: Element_, key: string, text: string, from: Data, prefix: string, shown: Shown, now: number, at: { x: number; y: number; point: [number, number] }, size: number, paint: string, box: { width: number; height: number }, k: number): void {
    const words = filled(text, from, prefix, shown, now, (id) => this.#host.spell(id)?.name);
    if (!words) return;
    const div = el.part(key, "text");
    if (div.textContent !== words) div.textContent = words;
    style(div, { left: `${(box.width / 2 + at.x * k).toFixed(1)}px`, top: `${(box.height / 2 - at.y * k).toFixed(1)}px`, transform: `translate(${-50 - at.point[0] * 50}%, ${-50 + at.point[1] * 50}%)`, "font-size": `${size.toFixed(1)}px`, color: paint,
      "text-shadow": /OUTLINE/.test(str(from.text_fontType ?? from.outline, "OUTLINE")) ? "1px 0 #000, -1px 0 #000, 0 1px #000, 0 -1px #000" : "1px 1px 1px #000" });
  }

  /** The file its icon is: its own, a trigger's, or that of the spell it names. */
  #iconOf(aura: Aura, { states, active, data }: Shown): string | undefined {
    const source = num(data.iconSource, -1), own = str(data.displayIcon).replace(/\.(blp|tga)$/i, ""), at = this.#host.moment();
    const file = /^Interface\\/i.test(own) ? own : undefined, of = (state: State | undefined): string | undefined => (state?.spell === undefined ? undefined : this.#host.spell(state.spell)?.icon);
    // Newer clients' icon numbers mean nothing in 3.3.5a: the aura's spell stands in.
    return (source === 0 ? file : source > 0 ? of(states[source - 1]) : of(active)) ?? of(active) ?? file ?? this.#guess(aura, at);
  }
  #guess(aura: Aura, at: Omit<AuraMoment, "fired">): string | undefined {
    for (const id of namedSpells(aura)) { const icon = this.#host.spell(id)?.icon; if (icon) return icon; }
    for (const t of triggersOf(aura.data)) for (const name of [t.spellName, ...(t.useName === true ? list(t.auranames) : [])]) { const spell = spellOf(name, at), icon = spell === undefined ? undefined : this.#host.spell(spell)?.icon; if (icon) return icon; }
    return undefined;
  }
  #picture(el: Element_, pic: HTMLElement, icon: string | undefined, data: Data, zoom: string): void {
    style(pic, { filter: data.desaturate === true ? "grayscale(1)" : "none", "background-size": `${(Number(zoom) * 100).toFixed(0)}%` });
    const file = icon ?? "Interface\\Icons\\INV_Misc_QuestionMark", url = this.#urls.get(file);
    if (url === undefined) { this.#urls.set(file, null); void this.#host.iconUrl(file).then((u) => { if (u) { this.#urls.set(file, u); this.#loaded++; } }); }
    if (url && el.picture !== url) { el.picture = url; pic.style.backgroundImage = `url(${url})`; }
  }

  #drag(event: PointerEvent): void {
    if (!this.#editing) return;
    const el = [...this.#elements.values()].find((e) => e.root.contains(event.target as Node));
    if (!el?.at) return;
    event.preventDefault();
    const root = el.at.root;
    let last = { x: event.clientX, y: event.clientY };
    const move = (e: PointerEvent): void => { const scale = this.#scale; this.#host.store.move(root, { x: (e.clientX - last.x) / scale, y: -(e.clientY - last.y) / scale }); last = { x: e.clientX, y: e.clientY }; this.update(); };
    const up = (): void => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
}

const pointOfText = (data: Data): [number, number] => (str(data.justify) === "RIGHT" ? [1, 0] : str(data.justify) === "LEFT" ? [-1, 0] : [0, 0]);

/** The spells an aura names by number. */
export const namedSpells = (aura: Aura): number[] => [...triggersOf(aura.data).flatMap((t) => [
  ...(t.useExactSpellId === true ? list(t.auraspellids) : []), ...(t.useName === true ? list(t.auranames).filter((n) => /^\d+$/.test(str(n))) : []),
  ...(t.type !== "aura2" ? [typeof t.spellName === "object" ? list(t.spellName)[0] : t.spellName, ...list(t.spellId), ...list(t.spellIds)] : []),
]), table(aura.data.load).use_spellknown === true ? table(aura.data.load).spellknown : 0].map((v) => num(v as number)).filter((n) => n > 0);

/** An aura as if its triggers held, for the page: its own spell with a third of its time left. */
function preview(aura: Aura, at: AuraMoment): Shown {
  const states = triggersOf(aura.data).map((t): State => ({ spell: namedSpells(aura)[0] ?? spellOf(t.spellName, at), name: aura.id, expires: at.moment.world.time + 7000, duration: 20000, stacks: 3, unit: at.moment.me, caster: at.moment.me, value: 70, total: 100 }));
  return { key: "preview", states, active: states[0] ?? { name: aura.id }, data: aura.data };
}

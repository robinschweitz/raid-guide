// The boss timers and the threat meter over the view. Bars run down at the side and move to the middle as they are about to end; warnings come in the
// client's raid warning frame; alarms stand large in the middle with a flash at the screen's edge; who stands too near is listed. How it all looks
// and moves follows Deadly Boss Mods 4.x and Omen 3.0.9 in the owner's client (DBT.lua, DBM-Core.lua, Omen.lua: values read, the code and pictures are
// ours) and the client's RaidWarning.lua and FadingFrame. Everything runs on the fight's time: it stands while the fight stands.

import { Alerts, barOf, type AlertSet, type AlertSink, type BarDef, type CallDef, type For, type Said, type ShoutDef } from "../../engine/alerts.ts";
import { dist } from "../../engine/geometry.ts";
import type { Unit, World } from "../../engine/types.ts";
import type { ClientLocale } from "../../locale/ClientLocale.ts";
import { CLASS_COLOR } from "../Looks.ts";
import { entryWords, MOD_LABELS, spellsOf, type ModLabels, type Names } from "./modLabels.ts";
import { PIECES, type ModStore, type Piece } from "./modStore.ts";
import { threatMob, ThreatLog, threatRows, WARN_AT, type ThreatRow } from "./threat.ts";

/** SoundEntries.dbc: BellTollNightElf, PVPFlagTakenAlliance, A_HoodWolfTransformPlayer, BlazeToLight (SeepingGaseous_Fel_Nova.wav). */
export const MOD_SOUNDS = { call: 6674, shout: 8174, flee: 9278, threat: 12358 } as const;

export interface ModHost {
  locale: ClientLocale;
  world: World;
  me: Unit | undefined;
  /** The registry id of the boss, for the switches' names. */
  boss: string;
  alerts: AlertSet | undefined;
  store: ModStore;
  /** The boss the player fights. */
  target(): Unit | undefined;
  name(unit: Unit): string;
  creature(entry: number): string;
  spell(id: number): { name: string; icon: string | undefined } | undefined;
  want(ids: readonly number[]): void;
  iconUrl(icon: string): Promise<string | undefined>;
  play(sound: number): void;
  /** Whether the fight has ended. */
  over(): boolean;
}

/** DBT.lua's defaults: a bar goes to the middle with 8 s or an eighth of its time left, in 1 s; it flashes from 7.75 s. */
const LARGE = { seconds: 8, share: 0.125, move: 1000 }, FLASH_FROM = 7.75, FADE_IN = 500;
/** RaidWarning.lua and its FadingFrame: 20 to 30 units high within 0.2 s and back by 0.4 s; in 0.2 s, 10 s, out 3 s. */
const CALL = { low: 20, high: 30, up: 200, down: 400, fadeIn: 200, hold: 10_000, fadeOut: 3000 };
const SHOUT = { stay: 5000, fade: 2000, flash: 2000 };
const COLORS = { 1: "rgb(105,204,240)", 2: "rgb(242,242,0)", 3: "rgb(255,128,0)", 4: "rgb(255,26,26)" } as const;
/** How much later than its moment a warning still shows (a world that ran ahead of the page). */
const STALE = CALL.hold;

const CSS = `
.bossmod { position: fixed; inset: 0; z-index: 14; pointer-events: none; font-family: system-ui, sans-serif; color: #fff; overflow: hidden; } .bossmod [hidden] { display: none !important; }
.bossmod > section { position: absolute; transform-origin: top right; }
.bossmod .mbar { position: absolute; left: 0; height: 20px; box-sizing: border-box; background: rgba(0,0,0,.6); border: 1px solid #000; border-radius: 2px; box-shadow: 0 0 0 1px rgba(150,150,160,.35); }
.bossmod .mbar > i { position: absolute; left: 0; top: 0; bottom: 0; background-image: linear-gradient(rgba(255,255,255,.35), rgba(255,255,255,0) 45%, rgba(0,0,0,.28)); }
.bossmod .mbar > u { position: absolute; right: calc(100% + 3px); top: -1px; width: 20px; height: 20px; background: #222 center/cover; border: 1px solid #000; box-sizing: border-box; }
.bossmod .mbar > span { position: absolute; left: 4px; right: 40px; top: 0; line-height: 18px; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 0 2px #000, 0 1px 1px #000; }
.bossmod .mbar > b { position: absolute; right: 4px; top: 0; line-height: 18px; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; text-shadow: 0 0 2px #000, 0 1px 1px #000; }
.bossmod .calls { transform-origin: top center; text-align: center; } .bossmod .calls > div { position: absolute; left: 0; right: 0; line-height: 1.2; font-weight: 600; text-shadow: 0 0 3px #000, 0 1px 2px #000; }
.bossmod .calls u, .bossmod .shouts u { display: inline-block; width: 1.05em; height: 1.05em; margin: 0 .25em; vertical-align: -.18em; background: center/cover; border-radius: 2px; }
.bossmod .shouts { transform-origin: center; text-align: center; font-weight: 800; color: #6f9dff; -webkit-text-stroke: 5px #000; paint-order: stroke fill; line-height: 1.1; }
.bossmod .near, .bossmod .threat { background: rgba(8,10,14,.72); border: 1px solid #3a3f4a; border-radius: 4px; font-size: 11px; padding: 3px; box-sizing: border-box; }
.bossmod .near header, .bossmod .threat header { font-weight: 600; padding: 0 3px 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #ffd200; }
.bossmod .near div { padding: 0 3px; } .bossmod .near.bad { border-color: #ff4040; }
.bossmod .threat .cols, .bossmod .threat .trow { position: relative; display: flex; height: 14px; line-height: 14px; margin-top: 1px; } .bossmod .threat .cols { color: #9aa6b5; font-size: 10px; }
.bossmod .threat .trow > i { position: absolute; left: 0; top: 0; bottom: 0; opacity: .85; background-image: linear-gradient(rgba(255,255,255,.3), rgba(255,255,255,0) 45%, rgba(0,0,0,.3)); transition: width .25s linear; }
.bossmod .threat span { position: relative; flex: 1; padding-left: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 0 2px #000, 0 1px 1px #000; }
.bossmod .threat b { position: relative; width: 58px; text-align: right; padding-right: 4px; font-weight: 500; text-shadow: 0 0 2px #000, 0 1px 1px #000; } .bossmod .threat b:last-child { width: 40px; }
.bossmod .threat .own span { font-weight: 800; }
.bossmod .edge { position: absolute; inset: 0; opacity: 0; }
.bossmod.editing { z-index: 59; } .bossmod.editing > section { pointer-events: auto; cursor: move; touch-action: none; outline: 1px dashed #ffd200; }
.bossmod > section > em { display: none; position: absolute; left: 0; bottom: 100%; font-style: normal; font-size: 11px; color: #ffd200; white-space: nowrap; text-shadow: 0 0 2px #000, 0 0 2px #000; } .bossmod.editing > section > em { display: block; }
`;

interface Bar { id: string; key: string; def: BarDef; who: number | undefined; start: number; end: number; words: string; large: boolean; movedAt: number | null; el: HTMLElement | null; from: { x: number; y: number } | null }
interface Line { html: string; color: string; at: number }
const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** The time as the addon writes it (DBT.lua stringFromTimer). */
export const timeText = (s: number): string => (s <= 60 ? s.toFixed(1) : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const short = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n.toFixed(0));
/** Sizes in interface units: the client's interface is 768 high. */
const SIZE: Record<Piece, { width: number; height: number }> = {
  bars: { width: 183, height: 20 }, big: { width: 200, height: 20 }, calls: { width: 700, height: 60 }, shouts: { width: 900, height: 56 }, range: { width: 128, height: 30 }, threat: { width: 210, height: 60 },
};

export class ModLayer implements AlertSink {
  readonly #host: ModHost;
  readonly #l: ModLabels;
  readonly #root = document.createElement("div");
  readonly #parts = {} as Record<Piece, HTMLElement>;
  readonly #edge = document.createElement("div");
  /** What reads the fight; the settings' page asks it for a mode's value. */
  readonly #alerts: Alerts | undefined;
  #bars: Bar[] = [];
  #calls: Line[] = [];
  #shout: (Line & { flee: boolean }) | null = null;
  #range: { yards: number } | null = null;
  readonly #log = new ThreatLog();
  #rows: ThreatRow[] = [];
  #warned = false;
  #careful = -Infinity;
  #now = 0;
  #pull: { start: number; end: number } | null = null;
  readonly #icons = new Map<string, string | null>();
  #editing = false;
  #sounded = new Map<number, number>();

  constructor(host: ModHost) {
    this.#host = host;
    this.#l = MOD_LABELS[host.locale];
    const css = document.createElement("style");
    css.textContent = CSS;
    this.#root.className = "bossmod";
    this.#edge.className = "edge";
    this.#root.append(this.#edge);
    for (const piece of PIECES) {
      const part = document.createElement("section"), name = document.createElement("em");
      part.className = piece === "range" ? "near" : piece;
      part.dataset.piece = piece;
      name.textContent = piece === "threat" ? this.#l.threatPage.title : this.#l.timerPage.pieces[piece];
      part.append(name);
      this.#parts[piece] = part;
      this.#root.append(part);
    }
    document.body.append(css, this.#root);
    this.#root.addEventListener("pointerdown", (event) => this.#drag(event));
    if (host.alerts) {
      this.#alerts = new Alerts(host.alerts, host.world, host.me, this);
      host.want([...new Set([...spellsOf([...Object.values(host.alerts.bars), ...Object.values(host.alerts.calls), ...Object.values(host.alerts.shouts)]), 26662])]);
    }
  }

  /** How near is too near in this mode; undefined: it does not matter here. */
  get yards(): number | undefined { const range = this.#host.alerts?.range; return range && this.#alerts!.of(range.yards); }
  get editing(): boolean { return this.#editing; }
  set editing(on: boolean) { this.#editing = on; this.#root.classList.toggle("editing", on); this.#clearDrawn(); this.update(); }
  /** What shows now, for checks. */
  get shown(): { bars: { key: string; words: string; left: number; large: boolean }[]; calls: string[]; shout: string | null; rows: readonly ThreatRow[]; near: number | null } {
    const plain = (html: string): string => { const e = document.createElement("div"); e.innerHTML = html; return e.textContent ?? ""; };
    return { bars: this.#bars.map((b) => ({ key: b.key, words: b.words, left: (b.end - this.#now) / 1000, large: b.large })), calls: this.#calls.map((c) => plain(c.html)), shout: this.#shout && plain(this.#shout.html), rows: this.#rows, near: this.#range?.yards ?? null };
  }

  // What the alerts say.
  readonly names: Names = { spell: (id) => this.#name(id), unit: (entry) => this.#host.creature(entry) };
  #name(spell: number): string { return this.#host.spell(spell)?.name ?? ""; }
  usual(def: { off?: true; for?: For }): boolean { return !def.off && (!this.#alerts || this.#alerts.suits(def.for)); }
  #wanted(kind: "bars" | "calls" | "shouts", key: string, def: { off?: true; for?: For }): boolean { return this.#host.store.isOn(`${this.#host.boss}/${kind}/${key}`, this.usual(def)); }
  #who(unit: number): string { const u = this.#host.world.units[unit]; return u ? this.#host.name(u) : this.#l.someone; }
  /** The words with the players in their classes' colours, as the addon has them between >< . */
  #html(words: string, said: Said): string {
    const names = (said.who ?? []).map((id) => { const u = this.#host.world.units[id]; return `<span style="color:${CLASS_COLOR[u?.cls ?? ""] ?? "#fff"}">${escape(this.#who(id))}</span>`; });
    const text = escape(words).replace("%n", said.n === undefined ? "" : String(said.n));
    const many = said.who && said.n !== undefined && !words.includes("%n") && said.n > 1 ? ` (${said.n})` : "";
    return (text.includes("%s") ? text.replace("%s", names.join(", ") || this.#l.someone) : text) + many;
  }
  #sound(id: number): void {
    // Several at once sound once.
    if (!this.#host.store.settings.timerSounds || this.#now - (this.#sounded.get(id) ?? -Infinity) < 300) return;
    this.#sounded.set(id, this.#now);
    this.#host.play(id);
  }

  bar(key: string, def: BarDef, start: number, s: number, who?: number): void {
    if (!this.#wanted("bars", key, def)) return;
    const id = `${key}/${who ?? ""}`, words = entryWords(this.#host.locale, "bars", def, this.names).replace("%s", who === undefined ? this.#l.someone : this.#who(who));
    const was = this.#bars.find((b) => b.id === id);
    was?.el?.remove();
    this.#bars = this.#bars.filter((b) => b !== was);
    this.#bars.push({ id, key, def, who, start, end: start + s * 1000, words, large: s <= LARGE.seconds, movedAt: null, el: null, from: null });
  }
  stop(key: string, who?: number): void {
    // Without a player: every player's.
    for (const bar of this.#bars) if (bar.key === key && (who === undefined || bar.who === who)) bar.el?.remove();
    this.#bars = this.#bars.filter((bar) => bar.key !== key || (who !== undefined && bar.who !== who));
  }
  call(key: string, def: CallDef, at: number, said: Said): void {
    if (!this.#wanted("calls", key, def) || this.#host.world.time - at > STALE) return;
    // Berserk comes in minutes at first.
    const minutes = def.kind === "before" && (def.s ?? 0) >= 60, n = said.n ?? (minutes ? def.s! / 60 : def.s);
    const words = minutes ? this.#l.minutes.replace("{x}", this.#name(def.spell)) : entryWords(this.#host.locale, "calls", def, this.names);
    this.#line(this.#pic(def.spell) + this.#html(words, { ...said, n }) + this.#pic(def.spell), COLORS[def.color], at);
    this.#sound(MOD_SOUNDS.call);
  }
  #line(html: string, color: string, at: number): void { this.#calls = [...this.#calls, { html, color, at }].slice(-2); }
  #pic(spell: number): string { return `<u data-icon="${spell}"></u>`; }
  shout(key: string, def: ShoutDef, at: number, said: Said): void {
    if (!this.#wanted("shouts", key, def) || this.#host.world.time - at > SHOUT.stay) return;
    const words = entryWords(this.#host.locale, "shouts", def, this.names);
    this.#shout = { html: this.#html(words, said), color: "", at, flee: def.flee === true };
    this.#sound(def.flee ? MOD_SOUNDS.flee : MOD_SOUNDS.shout);
  }
  range(yards: number | null): void { this.#range = yards === null ? null : { yards }; }
  clear(): void { this.#bars = []; this.#calls = []; this.#shout = null; this.#range = null; this.#clearDrawn(); }

  // Drawing.
  #clearDrawn(): void {
    for (const bar of this.#bars) bar.el = null;
    for (const piece of PIECES) for (const el of [...this.#parts[piece].children]) if (el.tagName !== "EM") el.remove();
  }
  /** CSS pixels an interface unit has. */
  get #unit(): number { return window.innerHeight / 768; }
  #scaleOf(piece: Piece): number { const s = this.#host.store.settings; return this.#unit * (piece === "threat" ? s.threatScale : s.timerScale); }
  /** Where a piece's upper left corner stands (interface units from the window's), without the player's own moving. */
  #place(piece: Piece): { x: number; y: number } {
    const w = window.innerWidth / this.#unit, size = SIZE[piece], own = this.#host.store.moved(piece), grown = piece === "threat" ? this.#host.store.settings.threatScale : this.#host.store.settings.timerScale;
    const at = piece === "bars" ? { x: w - 14 - size.width * grown, y: 212 }
      : piece === "big" ? { x: w / 2 - (size.width * grown) / 2, y: 344 }
      : piece === "calls" ? { x: w / 2 - (size.width * grown) / 2, y: 158 }
      : piece === "shouts" ? { x: w / 2 - (size.width * grown) / 2, y: 384 - 75 - (size.height * grown) / 2 }
      : piece === "range" ? { x: w - 14 - 183 * grown - 40 - size.width * grown, y: 212 }
      : { x: w - 14 - size.width * grown, y: 352 };
    return { x: at.x + own.x, y: at.y + own.y };
  }

  /** Reads the fight on and draws its moment; `ahead`: how far (ms) the view is past the world's last step. */
  update(ahead = 0): void {
    const { world, store, me } = this.#host, settings = store.settings;
    this.#now = world.time + ahead;
    this.#alerts?.read(this.#host.over());
    const run = world.run;
    this.#pull = run?.counting ? { start: this.#pull?.end === run.countdownEnd ? this.#pull.start : world.time, end: run.countdownEnd } : null;
    const timers = settings.timers || this.#editing, threat = settings.threat || this.#editing;
    for (const piece of PIECES) {
      const part = this.#parts[piece], at = this.#place(piece), unit = this.#unit;
      part.hidden = !(piece === "threat" ? threat : timers);
      part.style.cssText = `left:${(at.x * unit).toFixed(1)}px;top:${(at.y * unit).toFixed(1)}px;width:${SIZE[piece].width}px;transform:scale(${this.#scaleOf(piece).toFixed(3)});transform-origin:top left`;
      if (this.#editing) part.style.minHeight = `${SIZE[piece].height}px`;
    }
    if (timers) { this.#drawBars(); this.#drawCalls(); this.#drawShout(); this.#drawRange(); } else this.#edge.style.opacity = "0";
    if (threat) this.#drawThreat(world, me);
    for (const el of this.#root.querySelectorAll<HTMLElement>("u[data-icon]")) this.#picture(el, Number(el.dataset.icon));
  }

  #picture(el: HTMLElement, spell: number): void {
    const icon = this.#host.spell(spell)?.icon;
    if (!icon || el.dataset.shown === icon) return;
    const url = this.#icons.get(icon);
    if (url === undefined) { this.#icons.set(icon, null); void this.#host.iconUrl(icon).then((u) => { this.#icons.set(icon, u ?? ""); }); }
    else if (url) { el.style.backgroundImage = `url(${url})`; el.dataset.shown = icon; }
  }

  #examples(): Bar[] {
    const set = this.#host.alerts, now = this.#now, defs = set ? Object.keys(set.bars).filter((key) => this.#wanted("bars", key, set.bars[key]!)).slice(0, 5) : [];
    return defs.map((key, i): Bar => {
      const def = barOf(set!, key), left = [4.2, 7, 18, 34, 75][i]!, total = Math.max(def.s, left * 1.4);
      return { id: `${key}/example`, key, def, who: undefined, start: now + left * 1000 - total * 1000, end: now + left * 1000, words: entryWords(this.#host.locale, "bars", def, this.names).replace("%s", this.#l.you), large: i < 2, movedAt: null, el: null, from: null };
    });
  }
  #drawBars(): void {
    const now = this.#now;
    for (const bar of this.#bars) if (bar.end <= now) bar.el?.remove();
    this.#bars = this.#bars.filter((bar) => bar.end > now);
    let bars = this.#bars;
    if (this.#editing) { this.#clearPiece("bars"); this.#clearPiece("big"); bars = this.#examples(); }
    else if (this.#pull) bars = [this.#pullBar(this.#pull), ...bars];
    const place = { small: this.#place("bars"), big: this.#place("big") }, k = this.#scaleOf("bars") / this.#unit, rows = { small: 0, big: 0 };
    for (const bar of bars) {
      const left = bar.end - now, total = bar.end - bar.start;
      if (!bar.large && (left <= LARGE.seconds * 1000 || left / total <= LARGE.share)) { bar.large = true; bar.movedAt = now; }
      if (!bar.el) { bar.el = document.createElement("div"); bar.el.className = "mbar"; bar.el.innerHTML = `<i></i><u data-icon="${bar.def.spell}"></u><span></span><b></b>`; (bar.el.children[2] as HTMLElement).textContent = bar.words; }
      const group = bar.large ? this.#parts.big : this.#parts.bars, el = bar.el, row = bar.large ? rows.big++ : rows.small++;
      if (el.parentElement !== group) group.append(el);
      const share = Math.max(0, Math.min(1, 1 - left / total)), step = bar.large ? 25 : 23;
      let x = 0, y = row * step, width = bar.large ? SIZE.big.width : SIZE.bars.width;
      // On its way to the middle.
      const moving = bar.movedAt === null ? 1 : Math.min(1, (now - bar.movedAt) / LARGE.move);
      if (moving < 1) {
        bar.from ??= { x: (place.small.x - place.big.x) / k, y: (place.small.y - place.big.y) / k + this.#lastRow(bar) * 23 };
        x = bar.from.x * (1 - moving); y = bar.from.y * (1 - moving) + y * moving; width = SIZE.bars.width + (SIZE.big.width - SIZE.bars.width) * moving;
      }
      // The flash: out and in within half a second, every 1.25 s.
      const phase = (FLASH_FROM - left / 1000) % 1.25, flash = left / 1000 <= FLASH_FROM && total > FLASH_FROM * 1000 && phase < 0.5 ? (phase < 0.25 ? 1 - phase / 0.25 : (phase - 0.25) / 0.25) : 1;
      const born = bar.movedAt === null ? Math.min(1, Math.max(0, now - bar.start) / FADE_IN) : 1;
      el.style.cssText = `width:${width.toFixed(1)}px;transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px);opacity:${(born * (0.35 + 0.65 * flash)).toFixed(2)}`;
      const fill = el.children[0] as HTMLElement;
      fill.style.width = `${(share * 100).toFixed(2)}%`;
      fill.style.backgroundColor = `rgb(255,${Math.round(178 * (1 - share))},0)`;
      el.children[3]!.textContent = timeText(left / 1000);
      if (!bar.large) this.#rowsOf.set(bar.id, row);
    }
  }
  readonly #rowsOf = new Map<string, number>();
  #lastRow(bar: Bar): number { return this.#rowsOf.get(bar.id) ?? 0; }
  #pullKept: Bar | null = null;
  #pullBar(pull: { start: number; end: number }): Bar {
    if (this.#pullKept?.end !== pull.end) {
      this.#pullKept?.el?.remove();
      // No spell stands for it: Charge's picture.
      this.#pullKept = { id: "pull/", key: "pull", def: { kind: "cast", spell: 100, s: (pull.end - pull.start) / 1000 }, who: undefined, start: pull.start, end: pull.end, words: this.#l.pull, large: pull.end - pull.start <= LARGE.seconds * 1000, movedAt: null, el: null, from: null };
      this.#host.want([100]);
    }
    return this.#pullKept!;
  }
  #clearPiece(piece: Piece): void { for (const el of [...this.#parts[piece].children]) if (el.tagName !== "EM") el.remove(); }

  #drawCalls(): void {
    const now = this.#now, root = this.#parts.calls;
    if (this.#pullKept && !this.#pull) { this.#pullKept.el?.remove(); this.#pullKept = null; }
    this.#calls = this.#calls.filter((line) => now - line.at < CALL.fadeIn + CALL.hold + CALL.fadeOut);
    const set = this.#host.alerts, lines = this.#editing && set
      ? Object.entries(set.calls).filter(([key, def]) => this.#wanted("calls", key, def)).slice(0, 2).map(([, def]): Line => ({ html: this.#pic(def.spell) + this.#html(entryWords(this.#host.locale, "calls", def, this.names), { who: this.#host.me ? [this.#host.me.id] : [], n: def.s }) + this.#pic(def.spell), color: COLORS[def.color], at: now - 1000 }))
      : this.#calls;
    while (root.children.length - 1 > lines.length) root.lastElementChild!.remove();
    lines.forEach((line, i) => {
      let el = root.children[i + 1] as HTMLElement | undefined;
      if (!el) { el = document.createElement("div"); root.append(el); }
      if (el.dataset.html !== line.html) { el.dataset.html = line.html; el.innerHTML = line.html; }
      const t = Math.max(0, now - line.at), high = t <= CALL.up ? CALL.low + ((CALL.high - CALL.low) * t) / CALL.up : t <= CALL.down ? CALL.high - ((CALL.high - CALL.low) * (t - CALL.up)) / (CALL.down - CALL.up) : CALL.low;
      const seen = t < CALL.fadeIn ? t / CALL.fadeIn : t < CALL.fadeIn + CALL.hold ? 1 : 1 - (t - CALL.fadeIn - CALL.hold) / CALL.fadeOut;
      el.style.cssText = `top:${i * 30}px;font-size:${high.toFixed(1)}px;color:${line.color};opacity:${Math.max(0, seen).toFixed(2)}`;
    });
  }

  #drawShout(): void {
    const now = this.#now, root = this.#parts.shouts, set = this.#host.alerts;
    if (this.#shout && now - this.#shout.at >= SHOUT.stay) this.#shout = null;
    const example = this.#editing && set ? Object.entries(set.shouts).find(([key, def]) => this.#wanted("shouts", key, def))?.[1] : undefined;
    const shout = example ? { html: this.#html(entryWords(this.#host.locale, "shouts", example, this.names), { n: 5 }), at: now - 2500 } : this.#shout;
    let el = root.children[1] as HTMLElement | undefined;
    if (!shout) { el?.remove(); this.#edge.style.opacity = this.#carefulFlash().toFixed(2); return; }
    if (!el) { el = document.createElement("div"); root.append(el); }
    if (el.dataset.html !== shout.html) { el.dataset.html = shout.html; el.innerHTML = shout.html; }
    const t = Math.max(0, now - shout.at), letters = el.textContent?.length ?? 0;
    // 50 units high, as the addon has it; longer words shrink to stay on the screen.
    el.style.cssText = `font-size:${Math.min(50, 1500 / Math.max(1, letters)).toFixed(1)}px;opacity:${Math.min(1, (SHOUT.stay - t) / SHOUT.fade).toFixed(2)}`;
    const flash = t < SHOUT.flash / 2 ? 1 : Math.max(0, 1 - (t - SHOUT.flash / 2) / (SHOUT.flash / 2));
    this.#edge.style.background = "radial-gradient(ellipse at center, transparent 55%, rgba(70,110,255,.55) 100%)";
    this.#edge.style.opacity = (example ? 0 : Math.max(flash, this.#carefulFlash())).toFixed(2);
  }
  /** Two pulses of 1.3 s as the threat nears the tank's. */
  #carefulFlash(): number {
    const t = this.#now - this.#careful;
    if (t < 0 || t > 2600) return 0;
    this.#edge.style.background = "radial-gradient(ellipse at center, transparent 55%, rgba(255,40,30,.55) 100%)";
    return Math.sin(((t % 1300) / 1300) * Math.PI);
  }

  #drawRange(): void {
    const root = this.#parts.range, { world, me, store, boss, alerts } = this.#host;
    const yards = this.#editing ? this.yards : this.#range?.yards;
    const on = yards !== undefined && me !== undefined && store.isOn(`${boss}/range/list`, this.usual(alerts?.range ?? {}));
    root.hidden = !on || (!this.#editing && !store.settings.timers);
    if (!on) return;
    const near = world.units.filter((u) => u.kind === "player" && u.alive && u !== me && dist(u.pos, me.pos) <= yards), html = near.slice(0, 5).map((u) => `<div style="color:${CLASS_COLOR[u.cls ?? ""] ?? "#fff"}">${escape(this.#host.name(u))}</div>`).join("");
    root.classList.toggle("bad", near.length > 0);
    this.#fill(root, `<header>${escape(this.#l.range.replace("%n", String(yards)))}</header>${html}`);
  }
  /** Everything after a piece's own name, only where it changed. */
  #fill(root: HTMLElement, html: string): void {
    if (root.dataset.html === html && root.children.length > 1) return;
    root.dataset.html = html;
    for (const el of [...root.children]) if (el.tagName !== "EM") el.remove();
    root.insertAdjacentHTML("beforeend", html);
  }

  #drawThreat(world: World, me: Unit | undefined): void {
    const root = this.#parts.threat, { store } = this.#host, settings = store.settings, l = this.#l.threat, mob = world.run?.counting ? undefined : threatMob(world, me, this.#host.target());
    const looked = this.#log.look(world, mob);
    if (looked) {
      this.#rows = mob ? threatRows(world, mob, me, this.#log, settings.threatRows, l.pull) : [];
      const own = this.#rows.find((r) => r.own), near = own !== undefined && !own.tanking && own.percent >= WARN_AT && me?.role !== "tank" && this.#rows.length > 2;
      if (near && !this.#warned && settings.threat) {
        this.#careful = world.time;
        if (settings.threatSounds) this.#host.play(MOD_SOUNDS.threat);
        this.#line(escape(l.warn.replace("%n", own.percent.toFixed(0))), COLORS[4], world.time);
      }
      // Warned again only once it had fallen well below.
      this.#warned = near || (this.#warned && own !== undefined && own.percent >= WARN_AT - 5);
    }
    const rows = this.#editing ? this.#exampleRows() : this.#rows;
    root.hidden = !rows.length;
    if (!rows.length) return;
    const title = this.#editing || !mob ? l.none : this.#host.name(mob), key = `${title}|${rows.length}`;
    if (root.dataset.key !== key || root.children.length < 3) {
      root.dataset.key = key;
      for (const el of [...root.children]) if (el.tagName !== "EM") el.remove();
      root.insertAdjacentHTML("beforeend", `<header>${escape(title)}</header><div class="cols"><span>${l.name}</span><b>${l.percent}</b><b>${l.tps}</b></div>${rows.map(() => `<div class="trow"><i></i><span></span><b></b><b></b></div>`).join("")}`);
    } else if (!looked && !this.#editing) return;
    rows.forEach((row, i) => {
      const el = root.children[i + 3] as HTMLElement, [fill, name, percent, tps] = [...el.children] as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
      el.classList.toggle("own", row.own);
      fill.style.width = `${(row.share * 100).toFixed(1)}%`;
      fill.style.backgroundColor = row.unit === null ? "#e01818" : row.faded ? "#777" : row.cls === "pet" ? "rgb(196,0,255)" : CLASS_COLOR[row.cls ?? ""] ?? "#888";
      name.textContent = row.name;
      percent.textContent = `${row.percent.toFixed(0)}%`;
      tps.textContent = row.unit === null ? "--" : row.tps === null ? "??" : short(row.tps);
    });
  }
  #exampleRows(): ThreatRow[] {
    const { world, me } = this.#host, players = world.units.filter((u) => u.kind === "player"), tank = players.find((u) => u.role === "tank"), list = [tank, me === tank ? undefined : me, ...players.filter((u) => u !== tank && u !== me && u.role !== "healer")].filter((u) => u !== undefined);
    const row = (u: Unit | null, percent: number): ThreatRow => ({ unit: u?.id ?? null, name: u?.name ?? this.#l.threat.pull, cls: u?.cls, percent, tps: 4200 * (percent / 100), share: percent / 130, tanking: u === tank, faded: false, own: u === me });
    return [row(null, 130), ...list.map((u, i) => row(u, Math.max(8, 100 - i * 14)))].slice(0, this.#host.store.settings.threatRows);
  }

  /** A piece is dragged while the settings are open. */
  #drag(event: PointerEvent): void {
    const part = (event.target as HTMLElement).closest<HTMLElement>("section[data-piece]");
    if (!this.#editing || !part || event.button !== 0) return;
    event.preventDefault();
    const piece = part.dataset.piece as Piece;
    let last = { x: event.clientX, y: event.clientY };
    const move = (e: PointerEvent): void => { this.#host.store.move(piece, { x: (e.clientX - last.x) / this.#unit, y: (e.clientY - last.y) / this.#unit }); last = { x: e.clientX, y: e.clientY }; this.update(); };
    const up = (): void => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
}

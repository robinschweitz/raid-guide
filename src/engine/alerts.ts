// What a boss mod shows of a fight: bars that run down, warnings in the raid's middle, and the player's own alarms. As the addons do, it knows
// nothing of the server's plans: it hears what the combat log says (the stream) and reckons from there, so its times are estimates.
//
// Which bars and warnings a boss has, and when they start, stands in his own folder (alerts.ts) as data and a few lines of rules. The values are
// those of Deadly Boss Mods in the owner's client (DBM-Core, DBM-Icecrown, DBM-ChamberOfAspects), read as data and cited there; the code is ours.

import { dist } from "./geometry.ts";
import type { Words } from "./playbook.ts";
import type { StreamEvent } from "./stream.ts";
import type { Role, Unit, World } from "./types.ts";

/** Whom an entry is for, by role (a hunter is ranged); absent: everybody. */
export type For = readonly Role[];
export const TANKS: For = ["tank"], HEALERS: For = ["healer"], TANKS_AND_HEALERS: For = ["tank", "healer"], MELEE: For = ["tank", "melee"], RANGED: For = ["healer", "ranged"];
interface Entry {
  /** The spell whose name and icon it bears. */
  spell: number;
  /** Its own words in place of the kind's: "{spell:N}" a spell's and "{unit:N}" a creature's name (by its entry), %s the players, %n the number. */
  label?: Words;
  for?: For;
  /** Off until the player switches it on. */
  off?: true;
}
/**
 * A bar. `cd`: the earliest the spell can come again; `next`: when it comes; `cast`: until it is cast; `active`: while it lasts; `target`: while
 * it lasts on the one named.
 */
export interface BarDef extends Entry { kind: "cd" | "next" | "cast" | "active" | "target"; s: number }
/** A warning to the raid. `color`: 1 to 4, the more urgent the higher; `s`: the seconds a `cast` takes or a `before` comes ahead. */
export interface CallDef extends Entry { kind: "now" | "cast" | "on" | "soon" | "before" | "phase"; color: 1 | 2 | 3 | 4; s?: number }
/** An alarm for this player. `flee`: the louder sound, for what kills. */
export interface ShoutDef extends Entry { kind: "now" | "dispel" | "interrupt" | "you" | "on" | "near" | "move" | "run" | "stack"; flee?: true }

/** One value, or one for each mode (absent: none there). */
export type ByMode = number | { normal?: number; heroic?: number };

export interface AlertSet {
  bars: Readonly<Record<string, BarDef>>;
  calls: Readonly<Record<string, CallDef>>;
  shouts: Readonly<Record<string, ShoutDef>>;
  /** When he goes berserk (s after the pull), as the addon counts it. */
  berserk?: ByMode;
  /** How far apart (yd) the players should stand, and who sees the list of those too near. */
  range?: { yards: ByMode; for?: For };
  /** At the pull. */
  start(a: Alerts): void;
  /** At each event from the pull on. */
  hear(a: Alerts, e: StreamEvent): void;
  /** Each time the page asks: what no event tells (his health). */
  watch?(a: Alerts): void;
}

export interface Said { who?: readonly number[] | undefined; n?: number | undefined }
/** What takes the bars and warnings: the page (training/bossmod/ModLayer.ts), or a test. */
export interface AlertSink {
  bar(key: string, def: BarDef, start: number, s: number, who?: number): void;
  stop(key: string, who?: number): void;
  call(key: string, def: CallDef, at: number, said: Said): void;
  shout(key: string, def: ShoutDef, at: number, said: Said): void;
  /** The range list opens, or closes (null). */
  range(yards: number | null): void;
  /** The fight ended: nothing runs on. */
  clear(): void;
}

/** The addon's own bar and warnings before he goes berserk (DBM-Core.lua, enragePrototype:Start): the seconds left, and how urgent. */
export const BERSERK_BAR: BarDef = { kind: "active", spell: 26662, s: 600 };
const BERSERK_CALLS: readonly [number, 1 | 4][] = [[600, 1], [300, 1], [180, 4], [60, 4], [30, 4], [10, 4]];

export const barOf = (set: AlertSet, key: string): BarDef => {
  const def = key === "berserk" ? BERSERK_BAR : set.bars[key];
  if (!def) throw new Error(`no bar "${key}" in this boss's alerts`);
  return def;
};

interface Due { at: number; name: string; run: () => void }

/** One run of a boss's alerts: it reads the stream on from where it was. */
export class Alerts {
  readonly #set: AlertSet;
  readonly #sink: AlertSink;
  readonly world: World;
  /** The one who sees them; undefined for a watcher, who sees what is for everybody and for every role. */
  readonly me: Unit | undefined;
  /** The time of what is being heard (ms of the world). */
  now = 0;
  /** The rules' own notes (the phase, a count). */
  mem: Record<string, number> = {};
  #read = 0;
  #pulled = false;
  #ended = false;
  #due: Due[] = [];
  #groups = new Map<string, number[]>();
  #once = new Map<string, number>();

  constructor(set: AlertSet, world: World, me: Unit | undefined, sink: AlertSink) { this.#set = set; this.world = world; this.me = me; this.#sink = sink; }

  get heroic(): boolean { return /h$/.test(this.world.difficulty); }
  of(value: ByMode): number | undefined { return typeof value === "number" ? value : this.heroic ? value.heroic : value.normal; }
  /** The raid of 25. */
  get big(): boolean { return /^25/.test(this.world.difficulty); }
  get running(): boolean { return this.#pulled && !this.#ended; }

  /** Everything up to the world's moment, in order. `over`: the fight has ended. */
  read(over = false): void {
    const { events, combatStart } = this.world, pull = combatStart ?? Infinity;
    for (; this.#read < events.length && !this.#ended; this.#read++) {
      const e = events[this.#read]!;
      if (!this.#pulled && e.t >= pull) this.#start(pull);
      if (!this.#pulled) continue;
      this.#until(e.t);
      this.#set.hear(this, e);
    }
    if (!this.#pulled && this.world.time >= pull) this.#start(pull);
    if (!this.running) return;
    this.#until(this.world.time);
    this.#set.watch?.(this);
    if (over) { this.#ended = true; this.#due = []; this.#sink.clear(); }
  }

  #start(at: number): void {
    this.#pulled = true;
    this.now = at;
    const { berserk, range } = this.#set, s = berserk === undefined ? undefined : this.of(berserk), yards = range && this.of(range.yards);
    if (s) this.berserk(s);
    if (yards) this.range(yards);
    this.#set.start(this);
  }
  #until(t: number): void {
    for (;;) {
      let next: Due | undefined;
      for (const each of this.#due) if (each.at <= t && (!next || each.at < next.at)) next = each;
      if (!next) break;
      this.#due.splice(this.#due.indexOf(next), 1);
      this.now = next.at;
      next.run();
    }
    this.now = Math.max(this.now, t);
  }

  suits(who: For | undefined): boolean { return !who || !this.me || who.includes(this.me.role === "hunter" ? "ranged" : this.me.role!); }

  /** Starts a bar (again): its own time unless `s` says another; `who`: the player it is about, each with a bar of his own. */
  bar(key: string, s?: number, who?: number): void { const def = barOf(this.#set, key); this.#sink.bar(key, def, this.now, s ?? def.s, who); }
  /** Ends a bar, and one put off with `barIn`. */
  stop(key: string, who?: number): void { this.drop(`bar ${key}`); this.#sink.stop(key, who); }
  barIn(wait: number, key: string, s?: number): void { this.later(`bar ${key}`, wait, () => this.bar(key, s)); }
  call(key: string, said: Said = {}): void { const def = this.#set.calls[key]; if (!def) throw new Error(`no warning "${key}" in this boss's alerts`); this.#sink.call(key, def, this.now, said); }
  /** A warning that comes later; asked again, only the last one comes. */
  callIn(wait: number, key: string): void { this.later(`call ${key}`, wait, () => this.call(key)); }
  uncall(key: string): void { this.drop(`call ${key}`); }
  shout(key: string, said: Said = {}): void { const def = this.#set.shouts[key]; if (!def) throw new Error(`no alarm "${key}" in this boss's alerts`); this.#sink.shout(key, def, this.now, said); }
  range(yards: number | null): void { this.#sink.range(yards); }

  berserk(s: number): void {
    this.#sink.bar("berserk", BERSERK_BAR, this.now, s);
    for (const [left, color] of BERSERK_CALLS) if (s > left + (left === 600 ? 60 : 0)) this.later(`berserk ${left}`, s - left, () => this.#sink.call("berserk", { kind: "before", spell: BERSERK_BAR.spell, color, s: left }, this.now, {}));
  }
  calm(): void { for (const [left] of BERSERK_CALLS) this.drop(`berserk ${left}`); this.#sink.stop("berserk"); }

  /** Runs in `wait` s; a new one of the same name takes its place. */
  later(name: string, wait: number, run: () => void): void { this.drop(name); this.#due.push({ at: this.now + wait * 1000, name, run }); }
  drop(name: string): void { this.#due = this.#due.filter((d) => d.name !== name); }
  /** Gathers the players one spell takes at about the same time: told once `most` are named, or `wait` s after the last. */
  together(name: string, unit: number, most: number, wait: number, run: (who: number[]) => void): void {
    const list = [...(this.#groups.get(name) ?? []), unit];
    const tell = (): void => { this.drop(`group ${name}`); this.#groups.delete(name); run(list); };
    this.#groups.set(name, list);
    if (list.length >= most) tell(); else this.later(`group ${name}`, wait, tell);
  }
  /** True at most once in `s` seconds. */
  once(name: string, s: number): boolean {
    const last = this.#once.get(name);
    if (last !== undefined && this.now - last < s * 1000) return false;
    this.#once.set(name, this.now);
    return true;
  }

  isMe(unit: number | null | undefined): boolean { return this.me !== undefined && unit === this.me.id; }
  unit(id: number | null | undefined): Unit | undefined { return id === null || id === undefined ? undefined : this.world.units[id]; }
  kind(id: number | null | undefined): string | undefined { return this.unit(id)?.kind; }
  isPlayer(id: number | null | undefined): boolean { return this.kind(id) === "player"; }
  /** Whether that player stands within `yards` of this one (and is not he). */
  near(id: number | null | undefined, yards: number): boolean { const u = this.unit(id); return !!u && !!this.me && u !== this.me && dist(u.pos, this.me.pos) <= yards; }
  /** A creature's health, as a share of its whole; 1 before it is there. */
  health(kind: string): number { const u = this.world.units.find((x) => x.kind === kind); return u ? u.hp / u.maxHp : 1; }
}

/** An event's spell where it is of this kind and one of these; for the rules' conditions. */
export const heard = (e: StreamEvent, kind: "cast" | "spell" | "damage" | "auraOn" | "auraOff" | "auraStack", ...spells: number[]): boolean => {
  if (kind === "auraOn" || kind === "auraOff" || kind === "auraStack") {
    if (e.e !== "aura" || !spells.includes(e.spell)) return false;
    return kind === "auraOff" ? !e.on : e.on && (kind === "auraStack" || (e.stacks ?? 1) <= 1);
  }
  return e.e === kind && spells.includes(e.spell);
};

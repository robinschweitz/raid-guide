// What the world sounds like, as the client plays it (Wow.exe 0x4c6a40 plays every sound entry):
// - Of an entry's files one is drawn by their frequencies, like cards from a pack that is filled anew once empty, never the same twice in a
//   row where there are more than two (0x4cbac0).
// - Its volume is the entry's; flag 0x800 varies it by up to 0.15 either way, flag 0x400 its pitch between 0.85 and 1.15 (0x9f23cc–0x9f23d8).
//   Flag 0x200 loops it, flag 0x20 keeps it from playing twice at once.
// - A sound in the world fades with its distance as FMOD's default does: full up to the entry's minimum distance, then minimum / distance,
//   no quieter beyond the cutoff (0x8785a0 sets both; 0x87ee60 asks for no other rolloff).
// - The listener is the player's character (Sound_ListenerAtCharacter, on by default); his own sounds play without a place at 0.65 (0x9f2818).
// - So many of a kind play at once at most (0x9f2268): two swings, four impacts, one cry of effort, two of pain.
// - Volumes by default (0x4d1600): effects 1, music 0.4, ambience 0.6.
//
// A swing: at its model's $CSS the weapon's swing, half as loud when it misses, none when it is dodged (0x756240); at the hit the weapon on
// the armour, the parrying weapon or the shield, or the miss, and the victim's cry (0x755a60, 0x755e40).
// Not built: footsteps, the thud of a falling body, fidgets, sounds of the models' own events, EAX, and the zone's intro music.

import type { SoundEntry, SoundTables, VoiceSounds } from "../data/SoundTables.ts";
import type { WorldObject } from "./WorldState.ts";
import { TYPE_ID } from "./WorldState.ts";
import { currentPosition } from "./ObjectMovement.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import type { ActiveKit } from "./SpellVisuals.ts";
import type { Swing, SwingTimes } from "../world3d/MeleeAnimation.ts";

export interface Place { x: number; y: number; z: number }
/** Where one hears from, and the way one faces (radians). */
export interface Listener extends Place { facing: number }

const FLAG = { single: 0x20, loop: 0x200, pitch: 0x400, volume: 0x800 } as const;
const OWN_VOLUME = 0.65, MISSED_SWING = 0.5, CHEST = 2;

/** The client's channels used here, how many of each play at once, and their volume. */
const CHANNELS = {
  effect: { most: Infinity, volume: 1 }, swing: { most: 2, volume: 1 }, impact: { most: 4, volume: 1 }, effort: { most: 1, volume: 1 }, pain: { most: 2, volume: 1 },
  speech: { most: Infinity, volume: 1 }, music: { most: Infinity, volume: 0.4 }, ambience: { most: Infinity, volume: 0.6 },
} as const;
export type Channel = keyof typeof CHANNELS;

/** How often a unit cries out, of 100 (0xadb5d8 a creature, 0xadba74 a player): effort, its critical, pain, its critical. */
const CRIES = { creature: [70, 100, 60, 100], player: [35, 100, 30, 100] } as const;
/** What a creature's hide counts as (0xa37170, by its impact type). */
const HIDE = [0, 8, 7, 9] as const;
const TWO_HANDED = new Set([1, 5, 6, 8, 10, 12, 17, 20]), UNARMED = 13;

/** A sound under way. */
export interface Playing { set(gain: number, pan: number): void; stop(fadeMs: number): void; done(): boolean }
export interface Output {
  /** Whether anything can be heard now (a page may not play before the viewer's first click). */
  ready(): boolean;
  start(path: string, options: { gain: number; pan: number; rate: number; loop: boolean; stream: boolean; /** Not worth playing later than this (ms). */ within: number }): Playing;
  prepare(path: string): void;
}

export interface HeldItem { itemClass?: number; subclass?: number; material?: number; soundSubclass?: number }
export interface SoundHost {
  tables: SoundTables;
  output: Output;
  now(): number;
  random(): number;
  object(guid: bigint): WorldObject | undefined;
  listener(): Listener;
  /** The player's own character, if there is one. */
  own(): bigint | undefined;
  item(entry: number): HeldItem | undefined;
}

/** How loud a sound is at a distance. */
export const falloff = (distance: number, min: number, cutoff: number): number =>
  min <= 0 ? 1 : distance <= min ? 1 : min / Math.max(min, cutoff > min ? Math.min(distance, cutoff) : distance);

/** How far to the right (-1 to 1) a place is heard. */
export function panOf(listener: Listener, place: Place): number {
  const dx = place.x - listener.x, dy = place.y - listener.y, d = Math.hypot(dx, dy);
  // Facing 0 is +x, and left is +y.
  return d < 0.5 ? 0 : -(dy * Math.cos(listener.facing) - dx * Math.sin(listener.facing)) / d;
}

/** Draws an entry's files as the client does. */
export class Deck {
  readonly #weights: readonly number[];
  #left: number[];
  #last = -1;
  constructor(weights: readonly number[]) { this.#weights = weights; this.#left = [...weights]; }
  draw(random: () => number): number {
    const n = this.#weights.length;
    if (n === 1) return 0;
    if (n === 2) this.#last = -1;
    const sum = () => this.#left.reduce((s, w, i) => (i === this.#last ? s : s + w), 0);
    if (sum() <= 0) this.#left = [...this.#weights];
    if (sum() <= 0) this.#left = this.#weights.map(() => 1);
    let at = Math.floor(random() * sum());
    for (let i = 0; i < n; i++) {
      if (i === this.#last) continue;
      at -= this.#left[i]!;
      if (at < 0) { this.#left[i]!--; this.#last = i; return i; }
    }
    return (this.#last = 0);
  }
}

interface Active { entry: SoundEntry; channel: Channel; gain: number; at: Place | bigint | undefined; own: boolean; sound: Playing }

export class Sounds {
  readonly #host: SoundHost;
  readonly #decks = new Map<number, Deck>();
  #active: Active[] = [];
  #due: { at: number; run: () => void }[] = [];
  readonly #loops = new Map<ActiveKit, Active>();
  #room: { ambience: number; music: number } = { ambience: 0, music: 0 };
  #ambience: Active | undefined;
  #music: Active | undefined;
  /** Until when it is silent between two pieces of the zone's music; a script's music takes its place. */
  #silent = 0;
  #script = 0;
  #enabled = true;
  /** Whether the world moves: a paused timeline makes no sound. */
  running = true;
  /** The entries started so far, the newest last (for checks: the page cannot be listened to). */
  readonly played: number[] = [];

  constructor(host: SoundHost) { this.#host = host; }

  get enabled(): boolean { return this.#enabled; }
  set enabled(on: boolean) { this.#enabled = on; if (!on) this.silence(); }

  /** Stops everything (switched off, paused). */
  silence(): void {
    for (const a of this.#active) a.sound.stop(50);
    this.#active = [];
    this.#due = [];
    this.#loops.clear();
    this.#ambience = this.#music = undefined;
  }

  /** Another moment of the same fight: what sounded is past, the room's ambience and music go on, with the script's music of that moment (0 none). */
  jump(script: number): void {
    const stay = new Set([this.#ambience, this.#music]);
    for (const a of this.#active) if (!stay.has(a)) a.sound.stop(50);
    this.#active = this.#active.filter((a) => stay.has(a));
    this.#due = [];
    this.#loops.clear();
    this.script(script);
  }

  prepare(ids: readonly number[]): void { for (const id of ids) for (const file of this.#host.tables.entry(id)?.files ?? []) this.#host.output.prepare(file.path); }

  /** What one hears in a room: ids of SoundAmbience.dbc and ZoneMusic.dbc (0 none). */
  room(ambience: number, music: number): void {
    if (ambience === this.#room.ambience && music === this.#room.music) return;
    this.#room = { ambience, music };
    for (const a of [this.#ambience, this.#music]) if (a) { a.sound.stop(1500); this.#active = this.#active.filter((other) => other !== a); }
    this.#ambience = this.#music = undefined;
    this.#silent = 0;
  }

  /** A script's music (SMSG_PLAY_MUSIC) in place of the zone's until it ends; 0 ends it. */
  script(id: number): void {
    if (id === this.#script) return;
    this.#script = id;
    if (this.#music) { this.#music.sound.stop(1500); const music = this.#music; this.#active = this.#active.filter((a) => a !== music); }
    this.#music = undefined;
    this.#silent = 0;
  }

  /** Plays an entry at a place or a unit (or everywhere). */
  play(id: number, at?: Place | bigint, channel: Channel = "effect", factor = 1, own = false): Active | undefined {
    const host = this.#host, entry = host.tables.entry(id);
    if (!entry || !this.#enabled || !this.running || !host.output.ready()) return undefined;
    // A unit that is not there to see is not heard.
    if (typeof at === "bigint" && !host.object(at)) return undefined;
    const own2 = own || (typeof at === "bigint" && at === host.own());
    this.#active = this.#active.filter((a) => !a.sound.done());
    if (this.#active.filter((a) => a.channel === channel).length >= CHANNELS[channel].most) return undefined;
    if (entry.flags & FLAG.single && this.#active.some((a) => a.entry.id === id)) return undefined;
    let deck = this.#decks.get(id);
    if (!deck) this.#decks.set(id, (deck = new Deck(entry.files.map((f) => f.weight))));
    const vary = (from: number, to: number) => from + host.random() * (to - from);
    const gain = Math.max(0, entry.volume * factor + (entry.flags & FLAG.volume ? vary(-0.15, 0.15) : 0)) * CHANNELS[channel].volume * (own2 ? OWN_VOLUME : 1);
    const heard = this.#heard(entry, gain, own2 ? undefined : at);
    const stream = channel === "music" || channel === "ambience";
    const active: Active = {
      entry, channel, gain, at: own2 ? undefined : at, own: own2,
      sound: host.output.start(entry.files[deck.draw(host.random)]!.path, {
        ...heard, rate: entry.flags & FLAG.pitch ? vary(0.85, 1.15) : 1, loop: channel === "ambience" || (entry.flags & FLAG.loop) !== 0, stream,
        within: channel === "speech" || stream ? Infinity : 400,
      }),
    };
    this.#active.push(active);
    this.played.push(id);
    if (this.played.length > 400) this.played.splice(0, 200);
    return active;
  }

  #place(at: Place | bigint | undefined): Place | undefined {
    if (typeof at !== "bigint") return at;
    const object = this.#host.object(at);
    return object ? currentPosition(object, this.#host.now()) ?? object.position : undefined;
  }
  #heard(entry: SoundEntry, gain: number, at: Place | bigint | undefined): { gain: number; pan: number } {
    const place = this.#place(at);
    if (!place) return { gain, pan: 0 };
    const ear = this.#host.listener();
    return { gain: gain * falloff(Math.hypot(place.x - ear.x, place.y - ear.y, place.z - ear.z), entry.min, entry.cutoff), pan: panOf(ear, place) * 0.8 };
  }

  /** A spell kit began (SpellVisualKit.dbc field 15). */
  kit(kit: ActiveKit): void {
    const id = kit.kit.sound;
    if (!id || (this.#host.tables.entry(id)?.flags ?? 0) & FLAG.loop) return; // a loop belongs to the kit's life (update)
    this.play(id, kit.unit ?? kit.point);
  }

  /** A swing's animation began: what is heard at its events (the moments on the host's clock). */
  swing(attacker: WorldObject, swing: Swing, times: SwingTimes, since: number): void {
    const { tables } = this.#host, victim = swing.victim, crit = swing.crit === true;
    const held = this.#hand(attacker, swing.offhand ? 1 : 0), weapon = held?.itemClass === 2 ? held : undefined, voice = this.#voice(attacker);
    if (times.swing !== undefined && swing.avoided !== "dodge") this.#at(since + times.swing, () => {
      // Bare hands swing as a light weapon (0x746360).
      const size = weapon ? tables.weaponSize(weapon.subclass!) : 0;
      if (size !== undefined && size < 3) this.play(tables.swing(size, crit), attacker.guid, "swing", swing.avoided === "miss" ? MISSED_SWING : 1);
      this.#cry(attacker, voice, crit ? 1 : 0);
    });
    const own = times.custom === undefined ? 0 : voice?.attacks[times.custom] ?? 0;
    if (times.hit === undefined || victim === undefined) return;
    this.#at(since + times.hit, () => {
      const object = this.#host.object(victim);
      if (!object) return;
      const strikes = weapon ? weapon.soundSubclass ?? weapon.subclass! : UNARMED, metal = weapon ? (tables.material(weapon.material ?? 0) & 1) !== 0 : false;
      const impact = (on: number) => this.play(tables.impact(strikes, metal, on, crit), victim, "impact");
      if (swing.avoided === "miss" || swing.avoided === "dodge") { this.play(tables.named(weapon && TWO_HANDED.has(weapon.subclass!) ? "Combat Miss 2H" : "Combat Miss 1H"), attacker.guid); return; }
      if (swing.avoided === "immune") return;
      if (swing.avoided === "parry" || swing.blocked) {
        const main = this.#hand(object, 0), off = this.#hand(object, 1);
        const with_ = swing.avoided === "parry" && main?.itemClass === 2 ? main : off, shiny = with_ !== undefined && (tables.material(with_.material ?? 0) & 1) !== 0;
        impact(swing.blocked && with_?.itemClass === 4 ? (shiny ? 3 : 4) : shiny ? 5 : 6);
        if (swing.avoided === "parry") return;
      }
      if (own) this.play(own, victim, "impact"); else impact(this.#armour(object));
      this.#cry(object, this.#voice(object), crit ? 3 : 2);
    });
  }

  /** A unit fell, or began to fight (0x7474b0). */
  falls(guid: bigint): void { this.#voiced(guid, "death"); }
  fights(guid: bigint): void { this.#voiced(guid, "aggro"); }
  #voiced(guid: bigint, what: "death" | "aggro"): void { const object = this.#host.object(guid), id = object && this.#voice(object)?.[what]; if (id) this.play(id, guid); }

  #cry(object: WorldObject, voice: VoiceSounds | undefined, which: 0 | 1 | 2 | 3): void {
    if (!voice || this.#host.random() * 100 >= CRIES[object.type === TYPE_ID.player ? "player" : "creature"][which]) return;
    this.play([voice.exertion, voice.exertionCritical, voice.injury, voice.injuryCritical][which]!, object.guid, which < 2 ? "effort" : "pain");
  }
  #voice(object: WorldObject): VoiceSounds | undefined { return this.#host.tables.voice(object.fields.get(F.UNIT_FIELD_DISPLAYID) ?? 0); }
  #hand(object: WorldObject, hand: 0 | 1): HeldItem | undefined {
    const entry = object.type === TYPE_ID.player ? object.fields.get(F.PLAYER_VISIBLE_ITEM_1_ENTRYID + (15 + hand) * 2) : object.fields.get(F.UNIT_VIRTUAL_ITEM_SLOT_ID + hand);
    return entry ? this.#host.item(entry) : undefined;
  }
  /** What a hit on it sounds like (0x7463e0 a creature's hide; 0x7634f0 the player's chest piece, of which the client knows only one's own: another's is flesh). */
  #armour(object: WorldObject): number {
    if (object.type !== TYPE_ID.player) return HIDE[this.#voice(object)?.impact ?? 0] ?? 0;
    const chest = object.guid === this.#host.own() ? this.#host.item(object.fields.get(F.PLAYER_VISIBLE_ITEM_1_ENTRYID + 4 * 2) ?? 0) : undefined;
    const flags = chest ? this.#host.tables.material(chest.material ?? 0) : 0;
    return flags & 2 ? CHEST : flags & 4 ? 1 : 0;
  }

  #at(at: number, run: () => void): void { if (this.#enabled && this.running) this.#due.push({ at, run }); }

  /** Once a frame: what is due, where the sounds are now, the kits' loops, the room's ambience and music. */
  update(kits: readonly ActiveKit[]): void {
    const host = this.#host, now = host.now();
    if (!this.#enabled || !host.output.ready()) return;
    if (!this.running) { if (this.#active.length || this.#due.length) this.silence(); return; }
    const due = this.#due.filter((d) => d.at <= now);
    this.#due = this.#due.filter((d) => d.at > now);
    // One that waited in a hidden page is past.
    for (const d of due) if (now - d.at < 500) d.run();
    const alive = new Set(kits.filter((k) => k.ended === undefined && !k.done));
    for (const [kit, active] of this.#loops) if (!alive.has(kit)) { active.sound.stop(200); this.#loops.delete(kit); }
    for (const kit of alive) {
      const id = kit.kit.sound;
      if (!id || this.#loops.has(kit) || !((host.tables.entry(id)?.flags ?? 0) & FLAG.loop)) continue;
      const active = this.play(id, kit.unit ?? kit.point);
      if (active) this.#loops.set(kit, active);
    }
    if (this.#room.ambience && !this.#ambience) this.#ambience = this.play(host.tables.ambience(this.#room.ambience), undefined, "ambience");
    if (this.#music?.sound.done()) {
      this.#music = undefined;
      const silence = host.tables.music(this.#room.music)?.silence ?? [0, 0];
      this.#silent = this.#script ? 0 : now + silence[0] + host.random() * (silence[1] - silence[0]);
    }
    if (!this.#music && now >= this.#silent) {
      const id = this.#script || (host.tables.music(this.#room.music)?.sound ?? 0);
      if (id) this.#music = this.play(id, undefined, "music");
    }
    this.#active = this.#active.filter((a) => !a.sound.done());
    for (const a of this.#active) if (a.at !== undefined) { const heard = this.#heard(a.entry, a.gain, a.at); a.sound.set(heard.gain, heard.pan); }
  }
}

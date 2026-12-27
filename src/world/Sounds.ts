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
// The viewer's own levels (Volumes.ts) multiply all of it: by kind, by whose sound it is, and by the single sound.
// What a unit's model tells at moments of its animations (0x732650): a foot set down on the kind of ground under it (0x747240, 0x4cf170), its body falling on
// it (0x746610), fidgets, diving, birth, sounds named by id; a spell effect's model names its own ($SND, 0x6f7b00). A missile sounds as long as it flies.
// Not built: steps in water, EAX, and the zone's intro music.

import type { SoundEntry, SoundTables, VoiceSounds } from "../data/SoundTables.ts";
import type { WorldObject } from "./WorldState.ts";
import { TYPE_ID } from "./WorldState.ts";
import { currentPosition } from "./ObjectMovement.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import type { ActiveKit, Missile } from "./SpellVisuals.ts";
import type { ModelEvent } from "../world3d/ModelEvents.ts";
import type { Swing, SwingTimes } from "../world3d/MeleeAnimation.ts";
import { Volumes, type Kind, type Side } from "./Volumes.ts";

export interface Place { x: number; y: number; z: number }
/** Where one hears from, and the way one faces (radians). */
export interface Listener extends Place { facing: number }

const FLAG = { single: 0x20, loop: 0x200, pitch: 0x400, volume: 0x800 } as const;
const OWN_VOLUME = 0.65, MISSED_SWING = 0.5, CHEST = 2;

/** The client's channels used here, how many of each play at once, and their volume. */
const CHANNELS = {
  effect: { most: Infinity, volume: 1 }, swing: { most: 2, volume: 1 }, impact: { most: 4, volume: 1 }, effort: { most: 1, volume: 1 }, pain: { most: 2, volume: 1 }, step: { most: 6, volume: 1 }, ownStep: { most: 4, volume: 1 },
  speech: { most: Infinity, volume: 1 }, music: { most: Infinity, volume: 0.4 }, ambience: { most: Infinity, volume: 0.6 },
} as const;
export type Channel = keyof typeof CHANNELS;
/** The kind a channel's sound is, unless said otherwise, and the channel a kind is tried out on. */
const KIND_OF: Record<Channel, Kind> = { effect: "scenes", swing: "swings", impact: "hits", effort: "cries", pain: "cries", step: "steps", ownStep: "steps", speech: "speech", music: "music", ambience: "ambience" };
const CHANNEL_OF: Partial<Record<Kind, Channel>> = { music: "music", ambience: "ambience", speech: "speech" };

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
  /** Whose a unit's sounds are, and whether a spell is the fight's own (one whose caster is not known). */
  side(guid: bigint): Side;
  foreign(spell: number): boolean;
  volumes: Volumes;
}

/** What a sound is, for the viewer's levels. */
interface What { kind?: Kind; side?: Side | undefined; spell?: number | undefined }
/** A sound heard so far: as what, by which spells, how often and when last (the host's clock). */
export interface Heard { id: number; kind: Kind; side: Side | undefined; spells: Set<number>; count: number; at: number }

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

interface Active { entry: SoundEntry; channel: Channel; kind: Kind; side: Side | undefined; /** Before the viewer's levels. */ gain: number; at: Place | bigint | undefined; own: boolean; sound: Playing }

export class Sounds {
  readonly #host: SoundHost;
  readonly #decks = new Map<number, Deck>();
  #active: Active[] = [];
  #due: { at: number; run: () => void }[] = [];
  readonly #loops = new Map<ActiveKit | Missile, Active>();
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
  /** Each sound heard so far, for the mixer. */
  readonly heard = new Map<number, Heard>();
  #preview: Active | undefined;

  constructor(host: SoundHost) { this.#host = host; }

  get tables(): SoundTables { return this.#host.tables; }

  /** The viewer moved a level: what sounds now follows at once. */
  remix(): void { for (const a of [...this.#active, ...(this.#preview ? [this.#preview] : [])]) { const heard = this.#heard(a, a.at); a.sound.set(heard.gain, heard.pan); } }

  /** Tries a sound out, also while the fight stands: without a place, once; the one tried before ends. */
  preview(id: number, kind: Kind, side: Side | undefined): void {
    this.endPreview();
    const host = this.#host, entry = host.tables.entry(id), channel = CHANNEL_OF[kind] ?? "effect";
    if (!entry) return;
    const base = { entry, channel, kind, side, gain: entry.volume * CHANNELS[channel].volume * (side === "own" ? OWN_VOLUME : 1), at: undefined, own: false };
    const file = entry.files[Math.floor(host.random() * entry.files.length)]!;
    this.#preview = { ...base, sound: host.output.start(file.path, { ...this.#heard(base, undefined), rate: 1, loop: false, stream: channel === "music" || channel === "ambience", within: Infinity }) };
  }
  endPreview(): void { this.#preview?.sound.stop(50); this.#preview = undefined; }
  /** The sound being tried out, if one still sounds. */
  get previewing(): number | undefined { return this.#preview && !this.#preview.sound.done() ? this.#preview.entry.id : undefined; }

  /** A sound to try a kind out with: the last one heard of it, else the room's or a sword's; none before the first is heard. */
  example(kind: Kind): Heard | { id: number; side: Side | undefined } | undefined {
    let last: Heard | undefined;
    for (const one of this.heard.values()) if (one.kind === kind && (!last || one.at >= last.at)) last = one;
    if (last) return last;
    const { tables } = this.#host;
    const id = kind === "music" ? tables.music(this.#room.music)?.sound ?? 0 : kind === "ambience" ? tables.ambience(this.#room.ambience)
      : kind === "swings" ? tables.swing(1, false) : kind === "hits" ? tables.impact(7, true, 0, false) : 0;
    return id ? { id, side: undefined } : undefined;
  }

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
  play(id: number, at?: Place | bigint, channel: Channel = "effect", factor = 1, what: What = {}): Active | undefined {
    const host = this.#host, entry = host.tables.entry(id);
    if (!entry || !this.#enabled || !this.running || !host.output.ready()) return undefined;
    // A unit that is not there to see is not heard.
    if (typeof at === "bigint" && !host.object(at)) return undefined;
    const own = typeof at === "bigint" && at === host.own();
    const kind = what.kind ?? KIND_OF[channel], side = what.side ?? (typeof at === "bigint" ? host.side(at) : undefined);
    this.#active = this.#active.filter((a) => !a.sound.done());
    if (this.#active.filter((a) => a.channel === channel).length >= CHANNELS[channel].most) return undefined;
    if (entry.flags & FLAG.single && this.#active.some((a) => a.entry.id === id)) return undefined;
    let deck = this.#decks.get(id);
    if (!deck) this.#decks.set(id, (deck = new Deck(entry.files.map((f) => f.weight))));
    const vary = (from: number, to: number) => from + host.random() * (to - from);
    const gain = Math.max(0, entry.volume * factor + (entry.flags & FLAG.volume ? vary(-0.15, 0.15) : 0)) * CHANNELS[channel].volume * (own ? OWN_VOLUME : 1);
    const base = { entry, channel, kind, side, gain, at: own ? undefined : at, own }, heard = this.#heard(base, base.at);
    const stream = channel === "music" || channel === "ambience";
    const active: Active = {
      ...base,
      sound: host.output.start(entry.files[deck.draw(host.random)]!.path, {
        ...heard, rate: entry.flags & FLAG.pitch ? vary(0.85, 1.15) : 1, loop: channel === "ambience" || (entry.flags & FLAG.loop) !== 0, stream,
        within: channel === "speech" || stream ? Infinity : 400,
      }),
    };
    this.#active.push(active);
    this.played.push(id);
    const known = this.heard.get(id) ?? { id, kind, side, spells: new Set<number>(), count: 0, at: 0 };
    Object.assign(known, { kind, side, count: known.count + 1, at: host.now() });
    if (what.spell !== undefined) known.spells.add(what.spell);
    this.heard.set(id, known);
    if (this.played.length > 400) this.played.splice(0, 200);
    return active;
  }

  #place(at: Place | bigint | undefined): Place | undefined {
    if (typeof at !== "bigint") return at;
    const object = this.#host.object(at);
    return object ? currentPosition(object, this.#host.now()) ?? object.position : undefined;
  }
  #heard(sound: Pick<Active, "entry" | "gain" | "kind" | "side">, at: Place | bigint | undefined): { gain: number; pan: number } {
    const entry = sound.entry, gain = sound.gain * this.#host.volumes.factor(sound.kind, sound.side, entry.id);
    const place = this.#place(at);
    if (!place) return { gain, pan: 0 };
    const ear = this.#host.listener();
    return { gain: gain * falloff(Math.hypot(place.x - ear.x, place.y - ear.y, place.z - ear.z), entry.min, entry.cutoff), pan: panOf(ear, place) * 0.8 };
  }

  /** A spell kit began (SpellVisualKit.dbc field 15). */
  kit(kit: ActiveKit): void {
    const id = kit.kit.sound;
    if (!id || (this.#host.tables.entry(id)?.flags ?? 0) & FLAG.loop) return; // a loop belongs to the kit's life (update)
    this.play(id, kit.unit ?? kit.point, "effect", 1, this.#ofKit(kit));
  }
  #ofKit(kit: ActiveKit): What {
    const { caster, spell, unit } = kit, host = this.#host;
    const side = caster !== undefined ? host.side(caster) : spell !== undefined ? (host.foreign(spell) ? "foe" : unit !== undefined && unit === host.own() ? "own" : "raid") : unit !== undefined ? host.side(unit) : "foe";
    return { kind: kit.casting ? "casting" : kit.stage === "oneShot" ? "spells" : "lasting", side, spell };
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
    // A blow is the striker's, wherever it lands.
    const side = this.#host.side(attacker.guid);
    const own = times.custom === undefined ? 0 : voice?.attacks[times.custom] ?? 0;
    if (times.hit === undefined || victim === undefined) return;
    this.#at(since + times.hit, () => {
      const object = this.#host.object(victim);
      if (!object) return;
      const strikes = weapon ? weapon.soundSubclass ?? weapon.subclass! : UNARMED, metal = weapon ? (tables.material(weapon.material ?? 0) & 1) !== 0 : false;
      const impact = (on: number) => this.play(tables.impact(strikes, metal, on, crit), victim, "impact", 1, { side });
      if (swing.avoided === "miss" || swing.avoided === "dodge") { this.play(tables.named(weapon && TWO_HANDED.has(weapon.subclass!) ? "Combat Miss 2H" : "Combat Miss 1H"), attacker.guid, "effect", 1, { kind: "swings" }); return; }
      if (swing.avoided === "immune") return;
      if (swing.avoided === "parry" || swing.blocked) {
        const main = this.#hand(object, 0), off = this.#hand(object, 1);
        const with_ = swing.avoided === "parry" && main?.itemClass === 2 ? main : off, shiny = with_ !== undefined && (tables.material(with_.material ?? 0) & 1) !== 0;
        impact(swing.blocked && with_?.itemClass === 4 ? (shiny ? 3 : 4) : shiny ? 5 : 6);
        if (swing.avoided === "parry") return;
      }
      if (own) this.play(own, victim, "impact", 1, { side }); else impact(this.#armour(object));
      this.#cry(object, this.#voice(object), crit ? 3 : 2);
    });
  }

  /** A moment of a unit's animation; `ground` tells the kind of ground it stands on. */
  modelEvent(object: WorldObject, event: ModelEvent, ground: () => number | undefined): void {
    const { tables } = this.#host, voice = this.#voice(object), { guid } = object, fidget = Number(event.tag[3]);
    if (event.tag === "$FSD" || event.tag === "$DTH") {
      const kind = ground();
      if (kind === undefined) return;
      if (event.tag === "$DTH") this.play(tables.thud(object.fields.get(F.UNIT_FIELD_DISPLAYID) ?? 0, kind), guid, "effect", 1, { kind: "steps" });
      else this.play(tables.footstep(voice?.feet ?? 0, kind), guid, guid === this.#host.own() ? "ownStep" : "step");
      return;
    }
    const id = event.tag === "$CSD" ? event.data : event.tag === "$BRT" ? voice?.birth : event.tag === "$SCD" ? voice?.letGo : event.tag === "$SMG" ? voice?.dive : event.tag === "$SMD" ? voice?.under
      : event.tag.startsWith("$FD") ? voice?.fidgets[fidget - 1] : undefined;
    if (id) this.play(id, guid, "effect", 1, { kind: "cries" });
  }

  /** A sound a spell effect's model asks for. */
  effect(kit: ActiveKit, id: number): void { this.play(id, kit.unit ?? kit.point, "effect", 1, this.#ofKit(kit)); }

  /** A unit fell, or began to fight (0x7474b0). */
  falls(guid: bigint): void { this.#voiced(guid, "death"); }
  fights(guid: bigint): void { this.#voiced(guid, "aggro"); }
  #voiced(guid: bigint, what: "death" | "aggro"): void { const object = this.#host.object(guid), id = object && this.#voice(object)?.[what]; if (id) this.play(id, guid, "effect", 1, { kind: "deaths" }); }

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
  update(kits: readonly ActiveKit[], missiles: readonly Missile[] = []): void {
    const host = this.#host, now = host.now();
    if (!this.#enabled || !host.output.ready()) return;
    if (!this.running) { if (this.#active.length || this.#due.length) this.silence(); return; }
    const due = this.#due.filter((d) => d.at <= now);
    this.#due = this.#due.filter((d) => d.at > now);
    // One that waited in a hidden page is past.
    for (const d of due) if (now - d.at < 500) d.run();
    const alive = new Set<ActiveKit>(kits.filter((k) => k.ended === undefined && !k.done)), flying = new Set<Missile>(missiles.filter((m) => m.sound > 0 && m.at && !m.arrived));
    for (const missile of flying) {
      if (this.#loops.has(missile)) continue;
      const place = { get x() { return missile.at![0]; }, get y() { return missile.at![1]; }, get z() { return missile.at![2]; } };
      const active = this.play(missile.sound, place, "effect", 1, { kind: "spells", side: host.side(missile.source), spell: missile.spell });
      if (active) this.#loops.set(missile, active);
    }
    for (const [kit, active] of this.#loops) if (!alive.has(kit as ActiveKit) && !flying.has(kit as Missile)) { active.sound.stop(200); this.#loops.delete(kit); }
    for (const kit of alive) {
      const id = kit.kit.sound;
      if (!id || this.#loops.has(kit) || !((host.tables.entry(id)?.flags ?? 0) & FLAG.loop)) continue;
      const active = this.play(id, kit.unit ?? kit.point, "effect", 1, this.#ofKit(kit));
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
    for (const a of this.#active) if (a.at !== undefined) { const heard = this.#heard(a, a.at); a.sound.set(heard.gain, heard.pan); }
  }
}

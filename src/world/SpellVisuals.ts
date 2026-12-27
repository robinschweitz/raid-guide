// What spells show, from the packets: the kits that play on units and in the world, the missiles
// in flight, and the animations casting units play. The 3D view (src/world3d/SpellEffects.ts) draws
// them.
//
// The stages, after the client as Onixaz/benilla-wotlk traced it (creature_anim/spell_visual.rs):
// SMSG_SPELL_START plays the visual's precast kit on the caster, held until the cast ends
// (SMSG_SPELL_GO, SMSG_SPELL_FAILURE, SMSG_SPELL_FAILED_OTHER); SMSG_SPELL_GO plays the cast kit
// on the caster once, then for each hit target the impact kit, at once, or where the spell has a
// speed (Spell.dbc 47, yards per second) when its missile arrives; the missile flies from the
// caster to each target, hit or missed. A ground spell's destination gets the impact area kit (or,
// with a missile, on its landing). MSG_CHANNEL_START holds the channel kit on the caster until
// MSG_CHANNEL_UPDATE says 0 ms are left. An aura shows its visual's state kit while it lasts, and its
// state-done kit once as it goes; a detection aura's only to a player with that vision (a guard's
// stealth detection eye shows to whoever detects stealth). A dynamic object (a spell's area on the
// ground: DYNAMICOBJECT_SPELLID field 9) shows its spell's persistent area kit's world effect, else
// its base slot, at its place for as long as it exists (the client's 0x704b30, benilla-wotlk
// entities/dest_fx.rs). SMSG_PLAY_SPELL_VISUAL and SMSG_PLAY_SPELL_IMPACT (a GUID, a kit)
// play a kit once on a unit.
//
// Packet layouts from AzerothCore (Spell::SendSpellStart / SendSpellGo, SpellCastTargets::Write):
// the item or caster and the caster (packed GUIDs), cast count u8, spell u32, cast flags u32, then
// the cast time i32 (start) or a time u32, the hit GUIDs (u8 count, u64 each) and the misses (u8
// count, u64 and a reason u8, a reflect result u8 after reason 11) (go); then the targets: mask u32,
// a packed unit or object GUID under 0x2 | 0x4 | 0x8 | 0x80 | 0x100 | 0x200 | 0x400 | 0x800 |
// 0x8000 | 0x10000 | 0x100000, a packed item GUID under 0x10 | 0x1000, the source (packed GUID,
// x, y, z) under 0x20, the destination (packed GUID, x, y, z) under 0x40.
//
// Not yet: the caster and target impact kits of ranged weapons (the weapon's own visual merged in),
// missile arcs of SpellMissile.dbc, weapon trails, the missiles' own sounds and camera shakes.
//
// A kit's beams (CharProc 0 and 12, Wow.exe 0x7265c0 on to 0x7fc5f0) run from the caster over the units its go hit, or from a channel's
// caster to its object for as long as it lasts. The training's views tell the lasting ones as states (`links`), which a timeline can scrub;
// so are channels without a beam.

import { OPCODES } from "../generated/protocol.ts";
import { PacketReader } from "../net/PacketReader.ts";
import { readPackedGuid } from "../net/UpdateObject.ts";
import type { Motion } from "../data/MissileMotion.ts";
import type { SessionPort } from "../net/WorldSession.ts";
import { KIT_SLOT_ATTACHMENTS, WORLD_EFFECT, type BeamDef, type Colour, type SpellVisualKit, type SpellVisualTables } from "../data/SpellVisualTables.ts";

/** The base slot's attachment (kit column 5): an area's model when its kit has no world effect. */
const BASE_SLOT = KIT_SLOT_ATTACHMENTS[2]!;

export interface Point { x: number; y: number; z: number; facing: number }

/**
 * A kit playing: on a unit or at a point. `oneShot` plays its models' animation once; `hold`
 * (precast, channel) repeats until ended; `state` (an aura) plays birth, then holds, then decays
 * once ended.
 */
export interface ActiveKit {
  kit: SpellVisualKit;
  unit: bigint | undefined;
  point: Point | undefined;
  start: number;
  stage: "oneShot" | "hold" | "state";
  /** The spell it belongs to and who cast it, where known (its sound's volume goes by them). */
  spell?: number;
  caster?: bigint;
  /** The kit held while its spell is being cast. */
  casting?: boolean;
  /** Its colour does not show on this unit (a harmful spell on an `untinted` one). */
  plain?: boolean;
  /** When it was ended (a hold or state stops; what is left plays out). */
  ended: number | undefined;
  /** The renderer is finished with it. */
  done: boolean;
}

/** A missile: its model flies from the caster to a unit or a point at the spell's speed. */
export interface Missile {
  model: string;
  scale: number;
  source: bigint;
  sourceAttachment: number | undefined;
  target: bigint | undefined;
  targetAttachment: number | undefined;
  /** Where it lands without a target unit. */
  to: Point | undefined;
  start: number;
  /** Yards per second. */
  speed: number;
  /** Its motion off the straight way (SpellMissileMotion), which of its missiles it is, and its three random numbers. */
  motion: { run: Motion; index: number; count: number; rand: readonly [number, number, number]; spell: number } | undefined;
  /** How far along its straight way it is (yd), and when that was. */
  travelled: number;
  last: number;
  /** Where it started (the renderer sets it on its first frame) and where it is. */
  from: [number, number, number] | undefined;
  at: [number, number, number] | undefined;
  /** It arrived: its impact plays. */
  arrived: boolean;
  onArrive: () => void;
}

/** A beam: from its caster over the units it reaches (each hop ends on the next, or all leave the caster). */
export interface ActiveBeam {
  def: BeamDef;
  /** The caster, then whom it reaches. */
  nodes: readonly bigint[];
  sourceAttachment: number | undefined;
  sourceOffset: readonly [number, number, number];
  targetAttachment: number | undefined;
  targetOffset: readonly [number, number, number];
  start: number;
  /** Over: a lasting one's channel ended, or its last hop burnt out (the renderer says so). */
  done: boolean;
}

/** What holds between units now: a channel (its kit on the caster, its beams to its objects), or an aura whose state kit is a beam from its caster. */
export interface Link { from: bigint; to: readonly bigint[]; spellId: number; kit: "channel" | "state" }

/** What the visuals read of a spell (the gateway's SpellRecord). */
export interface VisualSpell {
  visual: number;
  speed: number;
  auraVision: number;
  /** Targets (field 16) and EffectImplicitTargetA and B, by which the client tells a harmful spell. */
  targets?: number;
  implicitTargets?: readonly number[];
  implicitTargetsB?: readonly number[];
}

/** The implicit targets that make a spell harmful, and the target masks before them: an ally's (0x100) never is, an enemy's (0x80) is. */
const HARMFUL_TARGETS: ReadonlySet<number> = new Set([2, 6, 0xf, 0x10, 0x18, 0x1c, 0x35, 0x36, 0x5d]);
/** Wow.exe 0x7fe1b0 answers 2. */
export const harmful = (spell: VisualSpell): boolean => !((spell.targets ?? 0) & 0x100)
  && (((spell.targets ?? 0) & 0x80) !== 0 || [...(spell.implicitTargets ?? []), ...(spell.implicitTargetsB ?? [])].some((target) => HARMFUL_TARGETS.has(target)));

export interface SpellVisualsHost {
  readonly session: Pick<SessionPort, "on">;
  now(): number;
  /** A spell's visual, missile speed and the aura vision its state kit needs, once its record is there. */
  spell(id: number): VisualSpell | undefined;
  /** The player's aura vision (PLAYER_FIELD_BYTES2 byte 3): which detection auras' kits it sees. */
  vision(): number;
  /** Asks for spell records. */
  want(ids: number[]): Promise<void>;
  tables(): SpellVisualTables | undefined;
  /** Each unit's auras' spells. */
  auras(): Iterable<[bigint, Iterable<number>]>;
  /** The dynamic objects in view: their spell and place. */
  areas(): Iterable<{ guid: bigint; spellId: number; position: Point | undefined }>;
  /** The channels and beams that hold now (absent: channels come as packets). */
  links?(): Iterable<Link>;
  /** Whether a harmful spell's colour or flash leaves this unit's body alone (creature_template.type_flags 0x40: Wow.exe 0x7265c0). */
  untinted?(guid: bigint): boolean;
  /** A kit began (its sound). */
  began?(kit: ActiveKit): void;
  log(message: string, error?: unknown): void;
}

const UNIT_OR_OBJECT = 0x2 | 0x4 | 0x8 | 0x80 | 0x100 | 0x200 | 0x400 | 0x800 | 0x8000 | 0x10000 | 0x100000;
const SPELL_MISS_REFLECT = 11;

interface Targets { unit: bigint | undefined; destination: Point | undefined }

function readTargets(reader: PacketReader): Targets {
  const targets: Targets = { unit: undefined, destination: undefined };
  if (reader.remaining < 4) return targets;
  const mask = reader.u32();
  if (mask & UNIT_OR_OBJECT && reader.remaining >= 1) targets.unit = readPackedGuid(reader);
  if (mask & (0x10 | 0x1000) && reader.remaining >= 1) readPackedGuid(reader);
  if (mask & 0x20 && reader.remaining >= 1) { readPackedGuid(reader); reader.f32(); reader.f32(); reader.f32(); }
  if (mask & 0x40 && reader.remaining >= 1) {
    readPackedGuid(reader);
    if (reader.remaining >= 12) targets.destination = { x: reader.f32(), y: reader.f32(), z: reader.f32(), facing: 0 };
  }
  return targets;
}

export class SpellVisuals {
  readonly #host: SpellVisualsHost;
  readonly kits: ActiveKit[] = [];
  readonly missiles: Missile[] = [];
  readonly beams: ActiveBeam[] = [];
  /** The links that hold, by what they are. */
  readonly #links = new Map<string, { link: Link; beams: ActiveBeam[] }>();
  /** The flash running on each unit's body (CharProc 13). */
  readonly #flashes = new Map<bigint, { colour: Colour; until: number; fade: number }>();
  /** Each caster's held kit (precast, channel), by kind. */
  readonly #holds = new Map<string, ActiveKit>();
  /** Each dynamic object's area kit. */
  readonly #areas = new Map<bigint, ActiveKit | undefined>();
  /** Each unit's body alpha ramp (CharProc 14 of its auras' state kits). */
  readonly #alphas = new Map<bigint, { from: number; to: number; start: number; ramp: number }>();
  /** Each unit's aura state kits by spell. */
  readonly #states = new Map<bigint, Map<number, ActiveKit>>();
  /** Auras' spells whose records were asked for (an aura put on without a cast, as Lady Deathwhisper's Mana Barrier, has none yet). */
  readonly #askedAuras = new Set<number>();
  /** The animations casting units play: a hold's (repeating) or a cast's (once). */
  readonly #animations = new Map<bigint, { id: number; since: number; loop: boolean; hold: string | undefined }>();

  readonly #unsubscribe: (() => void)[] = [];

  constructor(host: SpellVisualsHost) {
    this.#host = host;
    const session = { on: (opcode: number, handler: (packet: { payload: Uint8Array }) => void) => { this.#unsubscribe.push(host.session.on(opcode, handler)); } };
    session.on(OPCODES.SMSG_SPELL_START, (packet) => {
      const reader = new PacketReader(packet.payload);
      readPackedGuid(reader);
      const caster = readPackedGuid(reader);
      reader.u8();
      const spellId = reader.u32();
      reader.u32();
      const castTime = reader.i32();
      if (castTime <= 0) return;
      this.#withSpell(spellId, (visual) => this.#hold(caster, "precast", spellId, visual.precast));
    });
    session.on(OPCODES.SMSG_SPELL_GO, (packet) => {
      const reader = new PacketReader(packet.payload);
      readPackedGuid(reader);
      const caster = readPackedGuid(reader);
      reader.u8();
      const spellId = reader.u32();
      reader.u32(); reader.u32();
      const hits: bigint[] = [];
      const misses: bigint[] = [];
      const hitCount = reader.remaining >= 1 ? reader.u8() : 0;
      for (let i = 0; i < hitCount && reader.remaining >= 8; i++) hits.push(reader.u64());
      const missCount = reader.remaining >= 1 ? reader.u8() : 0;
      for (let i = 0; i < missCount && reader.remaining >= 9; i++) {
        misses.push(reader.u64());
        if (reader.u8() === SPELL_MISS_REFLECT && reader.remaining >= 1) reader.u8();
      }
      const targets = readTargets(reader);
      this.#release(caster, "precast", spellId);
      this.#withSpell(spellId, (visual, speed) => this.#go(caster, spellId, visual, speed, hits, misses, targets));
    });
    const failed = (packet: { payload: Uint8Array }) => {
      const reader = new PacketReader(packet.payload);
      const caster = readPackedGuid(reader);
      reader.u8();
      this.#release(caster, "precast", reader.u32());
    };
    session.on(OPCODES.SMSG_SPELL_FAILURE, failed);
    session.on(OPCODES.SMSG_SPELL_FAILED_OTHER, failed);
    session.on(OPCODES.MSG_CHANNEL_START, (packet) => {
      const reader = new PacketReader(packet.payload);
      const caster = readPackedGuid(reader);
      const spellId = reader.u32();
      this.#withSpell(spellId, (visual) => this.#hold(caster, "channel", spellId, visual.channel));
    });
    session.on(OPCODES.MSG_CHANNEL_UPDATE, (packet) => {
      const reader = new PacketReader(packet.payload);
      const caster = readPackedGuid(reader);
      if (reader.remaining >= 4 && reader.u32() === 0) this.#release(caster, "channel", undefined);
    });
    const kitOnce = (packet: { payload: Uint8Array }) => {
      const reader = new PacketReader(packet.payload);
      const unit = reader.u64();
      this.#play(reader.u32(), unit, undefined, "oneShot");
    };
    session.on(OPCODES.SMSG_PLAY_SPELL_VISUAL, kitOnce);
    session.on(OPCODES.SMSG_PLAY_SPELL_IMPACT, kitOnce);
  }

  /** A spell's visual row, once the record and the tables are there (asked for otherwise, then `then` runs). */
  #withSpell(spellId: number, then: (visual: NonNullable<ReturnType<SpellVisualTables["visual"]>>, speed: number) => void): void {
    const run = () => {
      const record = this.#host.spell(spellId);
      const visual = record ? this.#host.tables()?.visual(record.visual) : undefined;
      if (record && visual) then(visual, record.speed);
    };
    if (this.#host.spell(spellId)) { run(); return; }
    this.#host.want([spellId]).then(run, (error: unknown) => this.#host.log(`spell ${spellId} for its visual`, error));
  }

  #play(kitId: number, unit: bigint | undefined, point: Point | undefined, stage: ActiveKit["stage"], spellId?: number, caster?: bigint, casting = false): ActiveKit | undefined {
    const kit = this.#host.tables()?.kit(kitId);
    if (!kit) return undefined;
    const record = spellId === undefined ? undefined : this.#host.spell(spellId);
    const plain = (kit.flash ?? kit.tint) !== undefined && unit !== undefined && record !== undefined && harmful(record) && (this.#host.untinted?.(unit) ?? false);
    const active: ActiveKit = { plain, kit, unit, point, start: this.#host.now(), stage, ended: undefined, done: false, casting,
      ...(spellId === undefined ? {} : { spell: spellId }), ...(caster === undefined ? {} : { caster }) };
    this.kits.push(active);
    this.#host.began?.(active);
    if (kit.flash && unit !== undefined && !plain) this.#flashes.set(unit, { colour: kit.flash.colour, until: active.start + kit.flash.stay, fade: kit.flash.fade });
    // A unit plays the kit's animation: a hold's while held, an aura's state kit's while the aura
    // lasts (the unit's live state kit anims, Wow.exe 0x73b30d; benilla-wotlk creature_anim
    // StateKitAnims: Bone Storm's kit 6464 whirls the boss, AnimationData 126, for the whole storm),
    // else once.
    const id = kit.animation || kit.startAnimation;
    if (unit !== undefined && id) {
      const hold = stage === "hold" ? `${unit}` : stage === "state" ? `state:${spellId}` : undefined;
      const current = this.#animations.get(unit);
      if (!current?.hold || hold) this.#animations.set(unit, { id, since: active.start, loop: hold !== undefined, hold });
    }
    return active;
  }

  #hold(caster: bigint, kind: "precast" | "channel", spellId: number, kitId: number): void {
    this.#release(caster, kind, undefined);
    const active = this.#play(kitId, caster, undefined, "hold", spellId, caster, kind === "precast");
    if (active) this.#holds.set(`${kind}:${caster}`, Object.assign(active, { spellId }));
  }

  #release(caster: bigint, kind: "precast" | "channel", spellId: number | undefined): void {
    const key = `${kind}:${caster}`;
    const held = this.#holds.get(key) as (ActiveKit & { spellId?: number }) | undefined;
    if (!held || (spellId !== undefined && held.spellId !== spellId)) return;
    this.#holds.delete(key);
    held.ended = this.#host.now();
    const animation = this.#animations.get(caster);
    if (animation?.hold === `${caster}`) this.#animations.delete(caster);
  }

  #go(caster: bigint, spell: number, visual: NonNullable<ReturnType<SpellVisualTables["visual"]>>, speed: number, hits: bigint[], misses: bigint[], targets: Targets): void {
    const cast = this.#play(visual.cast, caster, undefined, "oneShot", spell, caster);
    if (cast) this.#beam(cast.kit, visual, [caster, ...hits.filter((each) => each !== caster)]);
    const tables = this.#host.tables();
    const missileModel = tables?.effect(visual.missileModel);
    const flies = speed > 0 && missileModel !== undefined;
    const impact = (unit: bigint | undefined, point: Point | undefined) => {
      if (unit !== undefined) this.#play(visual.impact, unit, undefined, "oneShot", spell, caster);
      else if (point) this.#play(visual.impactArea || visual.impact, undefined, point, "oneShot", spell, caster);
    };
    const launch = (target: bigint | undefined, to: Point | undefined, hit: boolean) => {
      if (!flies || !missileModel) { if (hit) impact(target, to); return; }
      const motion = tables?.motion(visual.missileMotion), start = this.#host.now();
      for (let index = 0; index < (motion?.count ?? 1); index++) this.missiles.push({
        model: missileModel.model, scale: missileModel.scale, source: caster, sourceAttachment: visual.missileSource,
        target, targetAttachment: visual.missileDestination, to, start, speed, from: undefined, at: undefined, arrived: false,
        motion: motion && { run: motion.run, index, count: motion.count, rand: [Math.random(), Math.random(), Math.random()], spell }, travelled: 0, last: start,
        onArrive: () => { if (hit && index === 0) impact(target, to); },
      });
    };
    for (const unit of hits) launch(unit, undefined, true);
    for (const unit of misses) launch(unit, undefined, false);
    if (targets.destination) {
      if (visual.instantArea) this.#play(visual.instantArea, undefined, targets.destination, "oneShot", spell, caster);
      if (hits.length === 0 && misses.length === 0) launch(undefined, targets.destination, true);
    }
  }

  /** A spell met a unit without a go of its own in what we are fed (training/gos.ts): its impact kit on the unit. */
  impact(unit: bigint, spellId: number): void {
    this.#withSpell(spellId, (visual) => { if (visual.impact) this.#play(visual.impact, unit, undefined, "oneShot", spellId); });
  }

  /** A kit's beams over these units, if it has any and there is someone to reach. */
  #beam(kit: SpellVisualKit, visual: NonNullable<ReturnType<SpellVisualTables["visual"]>>, nodes: readonly bigint[]): ActiveBeam[] {
    if (!kit.beams || nodes.length < 2) return [];
    const beams = kit.beams.map((def): ActiveBeam => ({
      def, nodes, sourceAttachment: visual.missileSource, sourceOffset: visual.sourceOffset,
      targetAttachment: visual.missileDestination, targetOffset: visual.targetOffset, start: this.#host.now(), done: false,
    }));
    this.beams.push(...beams);
    return beams;
  }

  /** Brings the channels and lasting beams to those that hold now. */
  #follow(links: Iterable<Link>, tables: SpellVisualTables): void {
    const present = new Set<string>();
    for (const link of links) {
      const key = `${link.kit}:${link.spellId}:${link.from}:${link.to.join(",")}`;
      present.add(key);
      if (this.#links.has(key)) continue;
      const record = this.#host.spell(link.spellId);
      if (!record) { void this.#host.want([link.spellId]).catch((error: unknown) => this.#host.log(`spell ${link.spellId} for its channel`, error)); continue; }
      const visual = tables.visual(record.visual), kit = visual && tables.kit(visual[link.kit]);
      if (link.kit === "channel" && visual) this.#hold(link.from, "channel", link.spellId, visual.channel);
      this.#links.set(key, { link, beams: kit && visual ? this.#beam(kit, visual, [link.from, ...link.to]) : [] });
    }
    for (const [key, { link, beams }] of this.#links) {
      if (present.has(key)) continue;
      this.#links.delete(key);
      for (const beam of beams) beam.done = true;
      if (link.kit === "channel") this.#release(link.from, "channel", link.spellId);
    }
  }

  /** The kits a unit's spells hold on it now (its auras' states, its cast and channel), the newest with `what` last. */
  #newest<K extends "tint" | "rate">(guid: bigint, what: K): SpellVisualKit[K] | undefined {
    let newest: ActiveKit | undefined;
    const held = [...(this.#states.get(guid)?.values() ?? []), this.#holds.get(`precast:${guid}`), this.#holds.get(`channel:${guid}`)];
    for (const active of held) if (active && active.ended === undefined && active.kit[what] !== undefined && !(what === "tint" && active.plain) && (!newest || active.start >= newest.start)) newest = active;
    return newest?.kit[what];
  }

  /** The colour a unit's body is multiplied with: its flash while one runs, else its newest spell's (0x720db0). */
  tint(guid: bigint): Colour | undefined {
    const flash = this.#flashes.get(guid);
    if (flash) {
      const gone = this.#host.now() - flash.until;
      if (gone < flash.fade) {
        const left = gone <= 0 ? 1 : 1 - gone / flash.fade;
        return flash.colour.map((c) => 1 + (c - 1) * left) as unknown as Colour;
      }
      this.#flashes.delete(guid);
    }
    return this.#newest(guid, "tint");
  }

  /** How fast a unit's body moves (0: an Ice Tomb holds it still). */
  rate(guid: bigint): number { return this.#newest(guid, "rate") ?? 1; }

  /**
   * A unit's body alpha now: its newest live aura state kit with a CharProc alpha (only the head of
   * the client's list counts), eased to over the proc's fade as clamp01(t)³ (benilla-wotlk
   * aura_visual.rs, model_fade); 1 without one.
   */
  alpha(guid: bigint): number {
    let newest: ActiveKit | undefined;
    for (const active of this.#states.get(guid)?.values() ?? []) {
      if (active.ended === undefined && active.kit.alpha && (!newest || active.start >= newest.start)) newest = active;
    }
    const target = newest?.kit.alpha?.factor ?? 1;
    const now = this.#host.now();
    const at = (ramp: { from: number; to: number; start: number; ramp: number }) => ramp.from + (ramp.to - ramp.from) * Math.min(1, Math.max(0, (now - ramp.start) / ramp.ramp)) ** 3;
    let ramp = this.#alphas.get(guid);
    if (!ramp && target === 1) return 1;
    if (!ramp || ramp.to !== target) {
      ramp = { from: ramp ? at(ramp) : 1, to: target, start: now, ramp: newest?.kit.alpha?.fadeMs ?? 1000 };
      this.#alphas.set(guid, ramp);
    }
    const value = at(ramp);
    if (target === 1 && value >= 1) this.#alphas.delete(guid);
    return value;
  }

  /** The animation a casting unit plays now, if any. */
  animation(guid: bigint): { id: number; since: number; loop: boolean } | undefined {
    const animation = this.#animations.get(guid);
    if (animation && !animation.loop && this.#host.now() - animation.since > 10_000) { this.#animations.delete(guid); return undefined; }
    return animation;
  }

  /** Once a frame: auras' state kits follow the auras; what the renderer finished goes. */
  update(): void {
    const now = this.#host.now();
    const seen = new Set<bigint>();
    // Until the tables are there no aura can be looked up (nor remembered as showing nothing).
    const tables = this.#host.tables();
    for (const [unit, spells] of tables ? this.#host.auras() : []) {
      seen.add(unit);
      let states = this.#states.get(unit);
      const current = new Set<number>();
      for (const spellId of spells) {
        current.add(spellId);
        if (states?.has(spellId)) continue;
        const record = this.#host.spell(spellId);
        if (!record) {
          // No cast brought its record: ask for it once; its state kit starts when it is there.
          if (!this.#askedAuras.has(spellId)) {
            this.#askedAuras.add(spellId);
            void this.#host.want([spellId]).catch((error: unknown) => this.#host.log(`spell ${spellId} for its aura`, error));
          }
          continue;
        }
        // A detection aura's kit shows only to a player who shares its vision (looked at again each frame).
        if (record.auraVision && !(record.auraVision & this.#host.vision())) continue;
        const visual = tables?.visual(record.visual);
        if (!states) this.#states.set(unit, (states = new Map()));
        const active = visual?.state ? this.#play(visual.state, unit, undefined, "state", spellId) : undefined;
        // An aura without a state kit is remembered too, so it is not looked up every frame.
        states.set(spellId, active ?? { kit: { startAnimation: undefined, animation: undefined, effects: [] }, unit, point: undefined, start: now, stage: "state", ended: undefined, done: true });
      }
      if (states) for (const [spellId, active] of states) if (!current.has(spellId)) this.#endState(unit, spellId, active);
    }
    // Dynamic objects: their area model while they exist.
    const present = new Set<bigint>();
    for (const area of tables ? this.#host.areas() : []) {
      present.add(area.guid);
      if (this.#areas.has(area.guid) || !area.position) continue;
      const record = this.#host.spell(area.spellId);
      if (!record) { void this.#host.want([area.spellId]).catch((error: unknown) => this.#host.log(`spell ${area.spellId} for its area`, error)); continue; }
      const kit = tables?.kit(tables.visual(record.visual)?.persistentArea ?? 0);
      const effect = kit?.effects.find((each) => each.attachment === WORLD_EFFECT) ?? kit?.effects.find((each) => each.attachment === BASE_SLOT);
      if (!kit || !effect) { this.#areas.set(area.guid, undefined); continue; }
      const active: ActiveKit = { kit: { startAnimation: undefined, animation: undefined, effects: [effect], ...(kit.sound ? { sound: kit.sound } : {}) }, unit: undefined, point: area.position, spell: area.spellId, start: now, stage: "hold", ended: undefined, done: false };
      this.kits.push(active);
      this.#host.began?.(active);
      this.#areas.set(area.guid, active);
    }
    for (const [guid, active] of this.#areas) {
      if (present.has(guid)) continue;
      if (active) active.ended = now;
      this.#areas.delete(guid);
    }
    if (tables && this.#host.links) this.#follow(this.#host.links(), tables);
    for (let i = this.beams.length - 1; i >= 0; i--) if (this.beams[i]!.done) this.beams.splice(i, 1);
    if (tables) for (const [unit, states] of this.#states) if (!seen.has(unit)) for (const [spellId, active] of states) this.#endState(unit, spellId, active);
    for (let i = this.kits.length - 1; i >= 0; i--) if (this.kits[i]!.done) this.kits.splice(i, 1);
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const missile = this.missiles[i]!;
      if (missile.arrived) { this.missiles.splice(i, 1); missile.onArrive(); }
    }
  }

  #endState(unit: bigint, spellId: number, active: ActiveKit): void {
    this.#states.get(unit)?.delete(spellId);
    if (active.ended === undefined) active.ended = this.#host.now();
    if (this.#animations.get(unit)?.hold === `state:${spellId}`) this.#animations.delete(unit);
    const record = this.#host.spell(spellId);
    const visual = record ? this.#host.tables()?.visual(record.visual) : undefined;
    if (visual?.stateDone) this.#play(visual.stateDone, unit, undefined, "oneShot", spellId);
  }

  /** Leaving the world: the packets are no longer read. */
  dispose(): void {
    for (const off of this.#unsubscribe.splice(0)) off();
  }

  /** A unit left the client's view: what played on it goes. */
  forget(guid: bigint): void {
    for (const active of this.kits) if (active.unit === guid) active.done = true;
    this.#states.delete(guid);
    this.#alphas.delete(guid);
    this.#flashes.delete(guid);
    this.#animations.delete(guid);
    for (const beam of this.beams) if (beam.nodes.includes(guid)) beam.done = true;
    for (const kind of ["precast", "channel"]) this.#holds.delete(`${kind}:${guid}`);
    for (const missile of this.missiles) if (missile.target === guid) missile.target = undefined;
  }
}

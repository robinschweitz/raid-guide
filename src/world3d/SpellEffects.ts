// Draws what spells show (src/world/SpellVisuals.ts): each playing kit's effect models on their
// units' attachment points or in the world, with their particles, and the missiles in flight.
//
// The models' animation by stage, after the client as Onixaz/benilla-wotlk traced it
// (entities/spell_fx/lifecycle.rs): every effect model starts on its Stand (AnimationData 0); a
// one-shot kit (cast, impact) ends after one pass; a held kit (precast, channel) repeats it until
// the hold ends; an aura's state kit plays its birth, then Hold (158) repeating if the model has
// it, and Decay (159) once when the aura goes. A model without the attachment its slot names
// draws nothing, as in the client. Once a model ends, its emitters stop and the particles still
// alive play out. A world effect is planted once at the unit's feet with its facing. A missile
// flies from the caster's source attachment to the target's destination attachment
// (both from SpellVisual; the middle of the unit when it has none), turned along its flight, off the
// straight way by its motion script (MissileMotion.ts: Malleable Goo's three bounces).

import { Beam } from "./Beam.ts";
import { CASTING_HAND, findSequence } from "./M2Animation.ts";
import { frustumPlanes, multiply, sphereVisible, type Mat4 } from "./Matrix.ts";
import { Vertices, type ParticleDraw, type ParticleRenderer } from "./Particles.ts";
import { WeaponTrail } from "./WeaponTrail.ts";
import { passed, type Watched } from "./ModelEvents.ts";
import { RibbonEmitter, sendsOut, sourcesOf, type Source } from "./Ribbon.ts";
import type { EffectModel, UnitRenderer } from "./UnitRenderer.ts";
import type { Furniture } from "./WmoRenderer.ts";
import { WORLD_EFFECT, drawnScale, type KitEffect } from "../data/SpellVisualTables.ts";
import { motionOffset } from "../data/MissileMotion.ts";
import type { ActiveBeam, ActiveKit, Missile } from "../world/SpellVisuals.ts";

const ANIMATION = { stand: 0, hold: 158, decay: 159 } as const;
/** How long a model without animations shows, in ms. */
const FALLBACK_SPAN = 1000;
/** How long an effect may wait for its model before it is given up, in ms. */
const PENDING_TIMEOUT = 10_000;

interface Instance {
  model: string;
  effect: KitEffect;
  attachment: number;
  offset: KitEffect["offset"];
  /** A world effect's place, fixed at its first frame. */
  planted: Mat4 | undefined;
  emitters: Source[] | undefined;
  /** The model's part being played: birth (Stand), hold, decay; over once its model has ended. */
  phase: "birth" | "hold" | "decay" | "over";
  since: number;
  watched?: Watched;
  /** The last frame the emitters were placed in (for the particles that outlive the model). */
  frame: Mat4[];
}

/** One shard about a ground effect: a model that plays its Stand once where it fell. */
interface Shard { at: Mat4; start: number; emitters: Source[] | undefined; frame: Mat4[]; over: boolean }
/** A kit met later than this after its start (a jump, a hidden page) leaves no streak, ms. */
const TRAIL_LATE = 500;
/** At most this much time counts for the shards of one frame, in s (0xa4209c). */
const SHARD_STEP = 1 / 15;

interface Flight { emitters: Source[] | undefined; frames: Mat4[]; ended: boolean }

export interface EffectView {
  viewProjection: Mat4;
  /** The camera's right and up axes in the world. */
  right: readonly number[];
  up: readonly number[];
  /** Where the camera is. */
  eye: readonly number[];
}

/** One hop of a beam: its rows' bands and when it burns (0x7fa4d0). */
interface Hop { from: number; to: number; bands: { band: Beam; texture: string; blend: number; layer: number; starts: number; ends: number }[] }

export class SpellEffects {
  readonly #units: UnitRenderer;
  readonly #particles: ParticleRenderer;
  /** The particles' vertices, kept from frame to frame. */
  readonly #vertices = new Vertices();
  readonly #instances = new WeakMap<ActiveKit, Instance[]>();
  readonly #shards = new WeakMap<ActiveKit, { due: number; falling: Shard[] }>();
  readonly #hops = new WeakMap<ActiveBeam, Hop[]>();
  readonly #flights = new WeakMap<Missile, Flight>();
  /** The emitters of each body and held item drawn (UnitRenderer.emitting). */
  readonly #bodies = new WeakMap<object, Source[]>();
  /** Emitters whose model is gone: their particles play out. */
  readonly #leftovers: { emitters: Source[]; frames: Mat4[] }[] = [];
  #last = performance.now();
  /** The streaks behind weapons, by unit and hand, and the kits that began theirs. */
  readonly #trails = new Map<string, WeaponTrail>();
  readonly #trailed = new WeakSet<ActiveKit>();
  /** A sound an effect's model asks for at a moment of its animation ($SND, 0x6f7b00). */
  sounded: (kit: ActiveKit, sound: number) => void = () => undefined;
  /** How many effect models, particles and weapon trails were drawn last frame. */
  drawn = { models: 0, particles: 0, trails: 0 };

  constructor(units: UnitRenderer, particles: ParticleRenderer) {
    this.#units = units;
    this.#particles = particles;
  }

  /** `beforeParticles`: runs once the effect models are queued, before the particles draw (the frame's blended list). */
  render(kits: readonly ActiveKit[], missiles: readonly Missile[], beams: readonly ActiveBeam[], view: EffectView, beforeParticles?: () => void, furniture: readonly Furniture[] = []): void {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.#last) / 1000));
    this.#last = now;
    const vertices = this.#vertices;
    vertices.clear();
    const draws: ParticleDraw[] = [];
    this.drawn = { models: 0, particles: 0, trails: 0 };
    const emit = (emitters: Source[], frames: Mat4[], alpha = 1) => {
      emitters.forEach((emitter, i) => {
        const frame = frames[i];
        if (!frame) return;
        if (emitter instanceof RibbonEmitter) { emitter.draw(alpha, vertices, draws); return; }
        const own = emitter.def.model;
        if (own) {
          // Particles that are models: each plays its Stand from its birth.
          const model = this.#units.effectModel(own);
          if (!model) return;
          const stand = Math.max(0, findSequence(model.skeleton, ANIMATION.stand)), span = model.skeleton.sequences[stand]?.duration || FALLBACK_SPAN;
          emitter.models(frame, alpha, (matrix, color, opacity, age) => { this.#units.drawEffect(own, matrix, stand, age % span, undefined, { color, alpha: opacity }); });
        }
        const first = vertices.quads;
        emitter.quads(frame, view.right, view.up, alpha, vertices);
        const count = vertices.quads - first;
        if (count > 0) draws.push({ texture: emitter.def.texture, blend: emitter.def.blend, first, count });
        this.drawn.particles += emitter.particles.length;
      });
    };
    // The particles of the bodies themselves and of what they hold (a fire elemental's flames, a glowing blade).
    for (const body of this.#units.emitting) {
      const { effects } = body.model;
      let emitters = this.#bodies.get(body.owner);
      if (!emitters || emitters.length !== effects.emitters.length + effects.ribbons.length || emitters.some((emitter, i) => emitter.def !== (effects.emitters[i] ?? effects.ribbons[i - effects.emitters.length]))) this.#bodies.set(body.owner, (emitters = sourcesOf(effects)));
      const frames = emitters.map(({ def }) => def.bone < body.model.skeleton.bones.length ? multiply(body.matrix, body.bones.subarray(def.bone * 16, def.bone * 16 + 16)) : body.matrix);
      emitters.forEach((emitter, i) => emitter.update(dt, frames[i]!, body.sequence, body.time, body.model.skeleton.globalSequences, false));
      emit(emitters, frames, body.alpha);
    }
    this.#streak(kits, now, draws);
    this.#furnish(furniture, view, now, dt, emit);
    for (const active of kits) {
      let instances = this.#instances.get(active);
      if (!instances) {
        instances = active.kit.effects.map((effect) => ({
          model: effect.model, effect, attachment: effect.attachment, offset: effect.offset, planted: undefined, emitters: undefined, phase: "birth" as const, since: active.start, frame: [],
        }));
        this.#instances.set(active, instances);
      }
      let alive = false;
      for (const instance of instances) {
        if (this.#instance(active, instance, now, dt, emit)) alive = true;
      }
      if (active.kit.shards && active.point && this.#scatter(active, active.kit.shards, active.point, now, dt, emit)) alive = true;
      if (!alive && (active.ended !== undefined || active.stage === "oneShot" || instances.length === 0)) active.done = true;
    }
    for (const missile of missiles) this.#missile(missile, now, dt, emit);
    const bands: (ParticleDraw & { layer: number })[] = [];
    for (const beam of beams) this.#beam(beam, now, dt, view.eye, bands);
    draws.push(...bands.sort((a, b) => a.layer - b.layer));
    for (let i = this.#leftovers.length - 1; i >= 0; i--) {
      const left = this.#leftovers[i]!;
      for (const [k, emitter] of left.emitters.entries()) emitter.update(dt, left.frames[k]!, 0, 0, [], true);
      emit(left.emitters, left.frames);
      if (left.emitters.every((emitter) => !emitter.alive)) this.#leftovers.splice(i, 1);
    }
    beforeParticles?.();
    this.#particles.render(vertices, draws, view.viewProjection);
  }

  /** A kit's streak begins on each weapon in its unit's hands, in place of one under way there (0x7e4ff0), and follows the blades. */
  #streak(kits: readonly ActiveKit[], now: number, draws: ParticleDraw[]): void {
    const { blades } = this.#units;
    for (const kit of kits) {
      if (!kit.kit.trail || kit.unit === undefined || this.#trailed.has(kit)) continue;
      this.#trailed.add(kit);
      if (now - kit.start < TRAIL_LATE) for (const blade of blades) if (blade.owner === kit.unit) this.#trails.set(`${blade.owner}:${blade.hand}`, new WeaponTrail(kit.kit.trail, now));
    }
    if (this.#trails.size === 0) return;
    const held = new Map(blades.map((blade) => [`${blade.owner}:${blade.hand}`, blade]));
    for (const [key, trail] of this.#trails) {
      const blade = held.get(key);
      if (blade && trail.update(now, blade.base, blade.tip)) { trail.draw(now, blade.alpha, this.#vertices, draws); this.drawn.trails++; } else this.#trails.delete(key);
    }
  }

  readonly #fires = new WeakMap<Furniture, Source[]>();

  /** The furniture that moves or burns (braziers, fog, chains), as far as M2Renderer draws the still ones. */
  #furnish(pieces: readonly Furniture[], view: EffectView, now: number, dt: number, emit: (emitters: Source[], frames: Mat4[]) => void): void {
    if (pieces.length === 0) return;
    const planes = frustumPlanes(view.viewProjection);
    for (const piece of pieces) {
      const model = this.#units.effectModel(piece.model);
      if (!model) continue;
      const [x, y, z] = piece.at, radius = Math.max(4, model.mesh.reach * piece.scale);
      if (Math.hypot(x - view.eye[0]!, y - view.eye[1]!, z - view.eye[2]!) - radius > 60 + radius * 30 || !sphereVisible(planes, x, y, z, radius)) continue;
      const time = now % (model.skeleton.sequences[0]?.duration || 1);
      const bones = this.#units.drawEffect(piece.model, piece.matrix, 0, time, piece.light);
      this.drawn.models++;
      if (!bones || !sendsOut(model.effects)) continue;
      let emitters = this.#fires.get(piece);
      if (!emitters) this.#fires.set(piece, (emitters = sourcesOf(model.effects)));
      const frames = emitters.map(({ def }) => def.bone < model.skeleton.bones.length ? multiply(piece.matrix, bones.subarray(def.bone * 16, def.bone * 16 + 16)) : piece.matrix);
      emitters.forEach((emitter, i) => emitter.update(dt, frames[i]!, 0, time, model.skeleton.globalSequences, false));
      emit(emitters, frames);
    }
  }

  /** A beam for this frame: each hop between its two units as they stand, lasting or for its row's life. */
  #beam(beam: ActiveBeam, now: number, dt: number, eye: readonly number[], draws: (ParticleDraw & { layer: number })[]): void {
    let hops = this.#hops.get(beam);
    if (!hops) {
      hops = beam.nodes.slice(1).map((_, i) => ({
        from: beam.def.fromCaster ? 0 : i, to: i + 1,
        bands: beam.def.rows.map((row) => {
          const starts = beam.start + row.delay + i * row.stagger;
          return { band: new Beam(row), texture: /\.blp$/i.test(row.texture) ? row.texture : `${row.texture}.blp`, blend: row.blend, layer: row.layer, starts, ends: starts + row.life };
        }),
      }));
      this.#hops.set(beam, hops);
    }
    const end = (node: number, source: boolean): [number, number, number] | undefined => {
      const unit = beam.nodes[node]!, frame = this.#units.unitFrame(unit, true);
      if (!frame) return undefined;
      const [x, y, z] = source ? beam.sourceOffset : beam.targetOffset;
      const wanted = source ? beam.sourceAttachment : beam.targetAttachment;
      // Its attachment, the caster's casting hand, else three quarters up the body (0x7faa40, 0x7fabf0).
      const at = (wanted !== undefined ? this.#units.attachmentMatrix(unit, wanted, true) : undefined) ?? (source ? this.#units.attachmentMatrix(unit, CASTING_HAND, true) : undefined);
      const m = at ?? frame.matrix, up = at ? 0 : frame.top * 0.75;
      return [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]! + up];
    };
    for (const hop of hops) {
      const from = end(hop.from, hop.from === 0), to = end(hop.to, false);
      if (!from || !to) continue;
      for (const { band, texture, blend, layer, starts, ends } of hop.bands) {
        if (!beam.def.lasting && (now < starts || now >= ends)) continue;
        band.from = from;
        band.to = to;
        band.step(dt);
        const first = this.#vertices.quads;
        band.draw(eye, this.#vertices);
        const count = this.#vertices.quads - first;
        if (count > 0) draws.push({ texture, blend, first, count, beam: true, layer });
      }
    }
    if (!beam.def.lasting && hops.every((hop) => hop.bands.every((each) => now >= each.ends))) beam.done = true;
  }

  /** One effect model of a kit for this frame; false once it has ended and its particles are gone. */
  #instance(active: ActiveKit, instance: Instance, now: number, dt: number, emit: (emitters: Source[], frames: Mat4[]) => void): boolean {
    const model = this.#units.effectModel(instance.model);
    if (!model) return now - active.start < PENDING_TIMEOUT;
    // Where it is.
    let place: Mat4 | undefined;
    // How large: at a place its own size; at a unit's feet as wide as the body asks for (0x6f8ae0); on a body the body's size times what its model says for effects (0x6f8c50).
    let scale = drawnScale(instance.effect.scale, instance.effect);
    if (active.point) {
      const { x, y, z, facing } = active.point;
      place = rotationAt(x, y, z, facing);
    } else if (active.unit !== undefined) {
      if (instance.attachment === WORLD_EFFECT) {
        if (!instance.planted) {
          const unit = this.#units.unitFrame(active.unit);
          const m = unit?.matrix;
          if (m) instance.planted = multiply(rotationAt(m[12]!, m[13]!, m[14]!, Math.atan2(m[1]!, m[0]!)), scaling(drawnScale(unit.footprint * instance.effect.scale, instance.effect)));
        }
        place = instance.planted;
        scale = 1;
      } else {
        const sizes = this.#units.effectSizes(active.unit);
        if (sizes?.bareHands && (instance.attachment === 1 || instance.attachment === 2)) return false;
        place = this.#units.attachmentMatrix(active.unit, instance.attachment);
        if (place) {
          const body = Math.hypot(place[0]!, place[1]!, place[2]!), own = (sizes?.attached ?? 1) * instance.effect.scale;
          scale = body > 0 ? drawnScale(own * body, instance.effect) / body : own;
        }
      }
    }
    if (!place) return now - active.start < PENDING_TIMEOUT && instance.phase !== "over";
    if (instance.offset) place = multiply(place, offsetMatrix(instance.offset));
    const matrix = scale !== 1 ? multiply(place, scaling(scale)) : place;
    // Which part of its animation plays.
    const { sequence, time, over } = this.#pose(active, instance, model, now);
    instance.emitters ??= sourcesOf(model.effects);
    const ending = over || instance.phase === "over" || (active.replaced === true && instance.attachment !== WORLD_EFFECT);
    let bones: Float32Array | undefined;
    if (!ending) {
      bones = this.#units.drawEffect(instance.model, matrix, sequence, time);
      this.drawn.models++;
      if (model.events.length > 0) {
        for (const event of passed(model.events, instance.watched ?? (now - active.start < TRAIL_LATE ? { sequence: -1, time: 0 } : undefined), sequence, time)) if (event.tag === "$SND") this.sounded(active, event.data);
        instance.watched = { sequence, time };
      }
    }
    instance.frame = instance.emitters.map(({ def }, i) => {
      if (!bones) return instance.frame[i] ?? matrix;
      const b = def.bone * 16;
      return def.bone < model.skeleton.bones.length ? multiply(matrix, bones.subarray(b, b + 16)) : matrix;
    });
    instance.emitters.forEach((emitter, i) => emitter.update(dt, instance.frame[i]!, sequence, time, model.skeleton.globalSequences, ending));
    emit(instance.emitters, instance.frame);
    if (ending) {
      instance.phase = "over";
      return instance.emitters.some((emitter) => emitter.alive);
    }
    return true;
  }

  /**
   * The shards about a ground effect (Death and Decay's skulls, Volley's arrows, Blizzard's ice): `rate` a second while it lies there (0x7fc220),
   * each on the floor somewhere within the radius, the middle likelier (a random direction times a random part of it), begun within the next half second
   * and seen through once. False once it is over and the last has gone.
   */
  #scatter(active: ActiveKit, { model: path, rate }: { model: string; rate: number }, centre: { x: number; y: number; z: number }, now: number, dt: number, emit: (emitters: Source[], frames: Mat4[]) => void): boolean {
    let all = this.#shards.get(active);
    if (!all) this.#shards.set(active, (all = { due: 0, falling: [] }));
    const model = this.#units.effectModel(path);
    if (active.ended === undefined) {
      for (all.due += Math.min(dt, SHARD_STEP) * rate; all.due > 1; all.due--) {
        const angle = Math.random() * 2 * Math.PI, far = Math.random() * (active.radius ?? 0);
        const x = centre.x + Math.cos(angle) * far, y = centre.y + Math.sin(angle) * far;
        all.falling.push({ at: rotationAt(x, y, this.#units.floor(x, y, centre.z + SHARD_PROBE) ?? centre.z, 0), start: now + Math.floor(Math.random() * 256) * 2, emitters: undefined, frame: [], over: false });
      }
    }
    if (model) {
      const span = model.skeleton.sequences[Math.max(0, findSequence(model.skeleton, ANIMATION.stand))]?.duration || FALLBACK_SPAN;
      for (const shard of all.falling) {
        if (now < shard.start) continue;
        const time = now - shard.start;
        shard.over ||= time >= span;
        shard.emitters ??= sourcesOf(model.effects);
        if (!shard.over) {
          const bones = this.#units.drawEffect(path, shard.at, Math.max(0, findSequence(model.skeleton, ANIMATION.stand)), time);
          this.drawn.models++;
          shard.frame = shard.emitters.map(({ def }) => bones && def.bone < model.skeleton.bones.length ? multiply(shard.at, bones.subarray(def.bone * 16, def.bone * 16 + 16)) : shard.at);
        }
        shard.emitters.forEach((emitter, i) => emitter.update(dt, shard.frame[i] ?? shard.at, 0, time, model.skeleton.globalSequences, shard.over));
        emit(shard.emitters, shard.frame);
      }
      all.falling = all.falling.filter((shard) => !shard.over || shard.emitters!.some((emitter) => emitter.alive));
    }
    return all.falling.length > 0;
  }

  /** The sequence and time an effect model plays now, and whether it has ended. */
  #pose(active: ActiveKit, instance: Instance, model: EffectModel, now: number): { sequence: number; time: number; over: boolean } {
    const sequences = model.skeleton.sequences;
    const find = (id: number) => findSequence(model.skeleton, id);
    let stand = find(ANIMATION.stand);
    if (stand < 0 && sequences.length > 0) stand = 0;
    const length = (index: number) => sequences[index]?.duration || FALLBACK_SPAN;
    const loops = (index: number) => ((sequences[index]?.flags ?? 0) & 1) === 0;
    if (instance.phase === "over") return { sequence: stand, time: 0, over: true };
    if (active.stage === "oneShot") {
      const time = now - active.start;
      return { sequence: stand, time: Math.min(time, length(stand) - 1), over: time >= length(stand) };
    }
    if (active.stage === "hold") {
      if (active.ended !== undefined) return { sequence: stand, time: 0, over: true };
      return { sequence: stand, time: (now - active.start) % length(stand), over: false };
    }
    // An aura's state: birth, hold, decay.
    const hold = find(ANIMATION.hold), decay = find(ANIMATION.decay);
    if (active.ended !== undefined && instance.phase !== "decay") {
      if (decay < 0) return { sequence: stand, time: 0, over: true };
      instance.phase = "decay";
      instance.since = active.ended;
    }
    if (instance.phase === "decay") {
      const time = now - instance.since;
      return { sequence: decay, time: Math.min(time, length(decay) - 1), over: time >= length(decay) };
    }
    if (instance.phase === "birth" && hold >= 0 && now - active.start >= length(stand)) {
      instance.phase = "hold";
      instance.since = active.start + length(stand);
    }
    if (instance.phase === "hold") return { sequence: hold, time: (now - instance.since) % length(hold), over: false };
    const time = now - active.start;
    return { sequence: stand, time: loops(stand) ? time % length(stand) : Math.min(time, length(stand) - 1), over: false };
  }

  /** A missile for this frame: where it is now, its model turned along its flight, its trail. */
  #missile(missile: Missile, now: number, dt: number, emit: (emitters: Source[], frames: Mat4[]) => void): void {
    const point = (unit: bigint | undefined, attachment: number | undefined): [number, number, number] | undefined => {
      if (unit === undefined) return undefined;
      const at = attachment !== undefined ? this.#units.attachmentMatrix(unit, attachment, true) : undefined;
      if (at) return [at[12]!, at[13]!, at[14]!];
      const frame = this.#units.unitFrame(unit, true);
      return frame && [frame.matrix[12]!, frame.matrix[13]!, frame.matrix[14]! + frame.top / 2];
    };
    missile.from ??= point(missile.source, missile.sourceAttachment);
    const to = point(missile.target, missile.targetAttachment) ?? (missile.to && [missile.to.x, missile.to.y, missile.to.z]) ?? missile.at;
    if (!missile.from || !to) {
      if (now - missile.start > PENDING_TIMEOUT) missile.arrived = true;
      return;
    }
    const total = Math.hypot(to[0] - missile.from[0], to[1] - missile.from[1], to[2] - missile.from[2]);
    const straight = (f: number): [number, number, number] => [missile.from![0] + (to[0] - missile.from![0]) * f, missile.from![1] + (to[1] - missile.from![1]) * f, missile.from![2] + (to[2] - missile.from![2]) * f];
    const motion = missile.motion;
    const moved = motion?.run({
      progress: total > 0 ? Math.min(1, missile.travelled / total) : 1, time: (now - missile.start) / 1000, missileIndex: motion.index, missileCount: motion.count,
      distanceToFirePos: Math.min(total, missile.travelled), distanceToImpactPos: Math.max(0, total - missile.travelled), startDistance: total, totalDistance: total,
      rand1: motion.rand[0], rand2: motion.rand[1], rand3: motion.rand[2], spellID: motion.spell,
    });
    // The script's speed (0x700350): its own, the spell's times a factor, or the spell's and something.
    const speed = moved ? (moved.speedOffset ? Math.max(0.01, missile.speed + moved.speedOffset) : moved.speedScalar > 0 ? missile.speed * moved.speedScalar : moved.speedAbs > 0 ? moved.speedAbs : missile.speed) : missile.speed;
    missile.travelled += ((now - missile.last) / 1000) * speed;
    missile.last = now;
    const f = total > 0 ? Math.min(1, missile.travelled / total) : 1;
    const at = straight(f);
    const flat = Math.hypot(to[0] - missile.from[0], to[1] - missile.from[1]) || 1;
    if (moved && f < 1) motionOffset(moved, [(to[0] - missile.from[0]) / flat, (to[1] - missile.from[1]) / flat]).forEach((v, i) => { at[i]! += v; });
    // Under a pull g a flight of T seconds rises g/2 · t (T − t) over the straight way.
    if (missile.gravity && f < 1 && speed > 0) at[2] += (missile.gravity / 2) * (missile.travelled / speed) * ((total - missile.travelled) / speed);
    const before = missile.at;
    missile.at = at;
    let flight = this.#flights.get(missile);
    if (!flight) this.#flights.set(missile, (flight = { emitters: undefined, frames: [], ended: false }));
    const model = this.#units.effectModel(missile.model);
    if (f >= 1) {
      missile.arrived = true;
      if (flight.emitters && !flight.ended) this.#leftovers.push({ emitters: flight.emitters, frames: flight.frames });
      flight.ended = true;
      return;
    }
    if (!model) return;
    // Along its way; one with a motion along the way it really takes.
    const along = (moved || missile.gravity) && before && Math.hypot(at[0] - before[0], at[1] - before[1], at[2] - before[2]) > 1e-3 ? before : undefined;
    const [dx, dy, dz] = along ? [at[0] - along[0], at[1] - along[1], at[2] - along[2]] : [to[0] - missile.from[0], to[1] - missile.from[1], to[2] - missile.from[2]];
    const yaw = Math.atan2(dy, dx), pitch = Math.atan2(dz, Math.hypot(dx, dy));
    const turned = multiply(rotationAt(at[0], at[1], at[2], yaw), pitchMatrix(pitch));
    const own = moved && (moved.modelYaw || moved.modelPitch || moved.modelRoll) ? multiply(turned, turns(moved.modelYaw * RAD, moved.modelPitch * RAD, moved.modelRoll * RAD)) : turned;
    const matrix = multiply(own, scaling(missile.scale * (moved && moved.scale > 0 ? moved.scale : 1)));
    let stand = findSequence(model.skeleton, ANIMATION.stand);
    if (stand < 0 && model.skeleton.sequences.length > 0) stand = 0;
    const time = (now - missile.start) % (model.skeleton.sequences[stand]?.duration || FALLBACK_SPAN);
    const bones = this.#units.drawEffect(missile.model, matrix, stand, time);
    this.drawn.models++;
    flight.emitters ??= sourcesOf(model.effects);
    flight.frames = flight.emitters.map(({ def }) => {
      const b = def.bone * 16;
      return bones && def.bone < model.skeleton.bones.length ? multiply(matrix, bones.subarray(b, b + 16)) : matrix;
    });
    flight.emitters.forEach((emitter, i) => emitter.update(dt, flight.frames[i]!, stand, time, model.skeleton.globalSequences, false));
    emit(flight.emitters, flight.frames);
  }
}

const RAD = Math.PI / 180;

/** Turns about the model's own z (yaw), y (pitch, forward over its nose) and x (roll), in that order (0x6feb20). */
function turns(yaw: number, pitch: number, roll: number): Mat4 {
  const c = Math.cos(roll), s = Math.sin(roll);
  return multiply(multiply(rotationAt(0, 0, 0, yaw), pitchMatrix(-pitch)), Float32Array.of(1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1));
}

/** An attached effect's own place on its attachment: x, y, z, then yaw, pitch and roll (radians: the table holds 1.57 and 0.79). */
function offsetMatrix([x, y, z, yaw, pitch, roll]: NonNullable<KitEffect["offset"]>): Mat4 {
  return multiply(Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1), turns(yaw, pitch, roll));
}

/** From how far above the ground effect a shard's floor is sought: the client looks along a line up from the middle, so not over a ceiling. */
const SHARD_PROBE = 3;

/** A place in the world turned about z by `facing`. */
function rotationAt(x: number, y: number, z: number, facing: number): Mat4 {
  const c = Math.cos(facing), s = Math.sin(facing);
  return Float32Array.of(c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, z, 1);
}

/** A turn about y that lifts +x by `pitch`. */
function pitchMatrix(pitch: number): Mat4 {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  return Float32Array.of(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
}

function scaling(k: number): Mat4 {
  return Float32Array.of(k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1);
}

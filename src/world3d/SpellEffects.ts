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
import { ParticleEmitter, Vertices, type ParticleDraw, type ParticleRenderer } from "./Particles.ts";
import type { EffectModel, UnitRenderer } from "./UnitRenderer.ts";
import type { Furniture } from "./WmoRenderer.ts";
import { WORLD_EFFECT, type KitEffect } from "../data/SpellVisualTables.ts";
import { motionOffset } from "../data/MissileMotion.ts";
import type { ActiveBeam, ActiveKit, Missile } from "../world/SpellVisuals.ts";

const ANIMATION = { stand: 0, hold: 158, decay: 159 } as const;
/** How long a model without animations shows, in ms. */
const FALLBACK_SPAN = 1000;
/** How long an effect may wait for its model before it is given up, in ms. */
const PENDING_TIMEOUT = 10_000;

interface Instance {
  model: string;
  scale: number;
  attachment: number;
  offset: KitEffect["offset"];
  /** A world effect's place, fixed at its first frame. */
  planted: Mat4 | undefined;
  emitters: ParticleEmitter[] | undefined;
  /** The model's part being played: birth (Stand), hold, decay; over once its model has ended. */
  phase: "birth" | "hold" | "decay" | "over";
  since: number;
  /** The last frame the emitters were placed in (for the particles that outlive the model). */
  frame: Mat4[];
}

interface Flight { emitters: ParticleEmitter[] | undefined; frames: Mat4[]; ended: boolean }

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
  readonly #hops = new WeakMap<ActiveBeam, Hop[]>();
  readonly #flights = new WeakMap<Missile, Flight>();
  /** The emitters of each body and held item drawn (UnitRenderer.emitting). */
  readonly #bodies = new WeakMap<object, ParticleEmitter[]>();
  /** Emitters whose model is gone: their particles play out. */
  readonly #leftovers: { emitters: ParticleEmitter[]; frames: Mat4[] }[] = [];
  #last = performance.now();
  /** How many effect models and particles were drawn last frame. */
  drawn = { models: 0, particles: 0 };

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
    this.drawn = { models: 0, particles: 0 };
    const emit = (emitters: ParticleEmitter[], frames: Mat4[], scale: number, alpha = 1) => {
      emitters.forEach((emitter, i) => {
        const frame = frames[i];
        if (!frame) return;
        const first = vertices.length / 9;
        emitter.quads(frame, view.right, view.up, scale, alpha, vertices);
        const count = vertices.length / 9 - first;
        if (count > 0) draws.push({ texture: emitter.def.texture, blend: emitter.def.blend, first, count });
        this.drawn.particles += emitter.particles.length;
      });
    };
    // The particles of the bodies themselves and of what they hold (a fire elemental's flames, a glowing blade).
    for (const body of this.#units.emitting) {
      const { emitters: defs } = body.model.effects;
      let emitters = this.#bodies.get(body.owner);
      if (!emitters || emitters.length !== defs.length || emitters.some((emitter, i) => emitter.def !== defs[i])) this.#bodies.set(body.owner, (emitters = defs.map((def) => new ParticleEmitter(def))));
      const frames = defs.map((def) => def.bone < body.model.skeleton.bones.length ? multiply(body.matrix, body.bones.subarray(def.bone * 16, def.bone * 16 + 16)) : body.matrix);
      emitters.forEach((emitter, i) => emitter.update(dt, frames[i]!, body.sequence, body.time, body.model.skeleton.globalSequences, false));
      emit(emitters, frames, body.scale, body.alpha);
    }
    this.#furnish(furniture, view, now, dt, emit);
    for (const active of kits) {
      let instances = this.#instances.get(active);
      if (!instances) {
        instances = active.kit.effects.map((effect) => ({
          model: effect.model, scale: effect.scale, attachment: effect.attachment, offset: effect.offset, planted: undefined, emitters: undefined, phase: "birth" as const, since: active.start, frame: [],
        }));
        this.#instances.set(active, instances);
      }
      let alive = false;
      for (const instance of instances) {
        if (this.#instance(active, instance, now, dt, emit)) alive = true;
      }
      if (!alive && (active.ended !== undefined || active.stage === "oneShot" || instances.length === 0)) active.done = true;
    }
    for (const missile of missiles) this.#missile(missile, now, dt, emit);
    const bands: (ParticleDraw & { layer: number })[] = [];
    for (const beam of beams) this.#beam(beam, now, dt, view.eye, bands);
    draws.push(...bands.sort((a, b) => a.layer - b.layer));
    for (let i = this.#leftovers.length - 1; i >= 0; i--) {
      const left = this.#leftovers[i]!;
      for (const [k, emitter] of left.emitters.entries()) emitter.update(dt, left.frames[k]!, 0, 0, [], true);
      emit(left.emitters, left.frames, 1);
      if (left.emitters.every((emitter) => emitter.particles.length === 0)) this.#leftovers.splice(i, 1);
    }
    beforeParticles?.();
    this.#particles.render(vertices, draws, view.viewProjection);
  }

  readonly #fires = new WeakMap<Furniture, ParticleEmitter[]>();

  /** The furniture that moves or burns (braziers, fog, chains), as far as M2Renderer draws the still ones. */
  #furnish(pieces: readonly Furniture[], view: EffectView, now: number, dt: number, emit: (emitters: ParticleEmitter[], frames: Mat4[], scale: number) => void): void {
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
      const { emitters: defs } = model.effects;
      if (!bones || defs.length === 0) continue;
      let emitters = this.#fires.get(piece);
      if (!emitters) this.#fires.set(piece, (emitters = defs.map((def) => new ParticleEmitter(def))));
      const frames = defs.map((def) => def.bone < model.skeleton.bones.length ? multiply(piece.matrix, bones.subarray(def.bone * 16, def.bone * 16 + 16)) : piece.matrix);
      emitters.forEach((emitter, i) => emitter.update(dt, frames[i]!, 0, time, model.skeleton.globalSequences, false));
      emit(emitters, frames, piece.scale);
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
        const first = this.#vertices.length / 9;
        band.draw(eye, this.#vertices);
        const count = this.#vertices.length / 9 - first;
        if (count > 0) draws.push({ texture, blend, first, count, beam: true, layer });
      }
    }
    if (!beam.def.lasting && hops.every((hop) => hop.bands.every((each) => now >= each.ends))) beam.done = true;
  }

  /** One effect model of a kit for this frame; false once it has ended and its particles are gone. */
  #instance(active: ActiveKit, instance: Instance, now: number, dt: number, emit: (emitters: ParticleEmitter[], frames: Mat4[], scale: number) => void): boolean {
    const model = this.#units.effectModel(instance.model);
    if (!model) return now - active.start < PENDING_TIMEOUT;
    // Where it is.
    let place: Mat4 | undefined;
    if (active.point) {
      const { x, y, z, facing } = active.point;
      place = rotationAt(x, y, z, facing);
    } else if (active.unit !== undefined) {
      if (instance.attachment === WORLD_EFFECT) {
        if (!instance.planted) {
          const unit = this.#units.unitFrame(active.unit);
          if (unit) instance.planted = unit.matrix;
        }
        place = instance.planted;
      } else place = this.#units.attachmentMatrix(active.unit, instance.attachment);
    }
    if (!place) return now - active.start < PENDING_TIMEOUT && instance.phase !== "over";
    if (instance.offset) place = multiply(place, offsetMatrix(instance.offset));
    const matrix = instance.scale !== 1 ? multiply(place, scaling(instance.scale)) : place;
    // Which part of its animation plays.
    const { sequence, time, over } = this.#pose(active, instance, model, now);
    if (!instance.emitters) instance.emitters = model.effects.emitters.map((def) => new ParticleEmitter(def));
    const ending = over || instance.phase === "over";
    let bones: Float32Array | undefined;
    if (!ending) {
      bones = this.#units.drawEffect(instance.model, matrix, sequence, time);
      this.drawn.models++;
    }
    instance.frame = model.effects.emitters.map((def, i) => {
      if (!bones) return instance.frame[i] ?? matrix;
      const b = def.bone * 16;
      return def.bone < model.skeleton.bones.length ? multiply(matrix, bones.subarray(b, b + 16)) : matrix;
    });
    instance.emitters.forEach((emitter, i) => emitter.update(dt, instance.frame[i]!, sequence, time, model.skeleton.globalSequences, ending));
    emit(instance.emitters, instance.frame, instance.scale);
    if (ending) {
      instance.phase = "over";
      return instance.emitters.some((emitter) => emitter.particles.length > 0);
    }
    return true;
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
  #missile(missile: Missile, now: number, dt: number, emit: (emitters: ParticleEmitter[], frames: Mat4[], scale: number) => void): void {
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
    const along = moved && before && Math.hypot(at[0] - before[0], at[1] - before[1], at[2] - before[2]) > 1e-3 ? before : undefined;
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
    flight.emitters ??= model.effects.emitters.map((def) => new ParticleEmitter(def));
    flight.frames = model.effects.emitters.map((def) => {
      const b = def.bone * 16;
      return bones && def.bone < model.skeleton.bones.length ? multiply(matrix, bones.subarray(b, b + 16)) : matrix;
    });
    flight.emitters.forEach((emitter, i) => emitter.update(dt, flight.frames[i]!, stand, time, model.skeleton.globalSequences, false));
    emit(flight.emitters, flight.frames, missile.scale);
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

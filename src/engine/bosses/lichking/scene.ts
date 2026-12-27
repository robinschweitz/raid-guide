// The talk before the Lich King and his end (boss_the_lich_king.cpp, npc_tirion_fordring_tft): the intro is DoAction and UpdateAI's EVENT_INTRO_*
// (l.1304–1330, l.1398–1468), the ending ACTION_OUTRO (l.1324–1346) and EVENT_OUTRO_* (l.1476–1640); the places l.307–313.

import { hasAura, kill, removeAura } from "../../combat.ts";
import { shuffle } from "../../rng.ts";
import { reviveUnit } from "../../spells/selfRes.ts";
import { despawn, emit, inWorld } from "../../world.ts";
import { isCompanion } from "../../companions.ts";
import { arrives, type Place, type SceneActor, type SceneDef, type SceneStart } from "../../scene.ts";
import { soulstorm } from "./script.ts";
import type { Unit, World } from "../../types.ts";

const FURY = 72350, RAISE = 71769, BLESSING = 71797, JUMP = 71809, BARRAGE = 72305, ICE = 71614, SIT = 73220, SHOUT = 73213, QUESTION = 73330;
const BREAK = 74081, BREAK_CAST = 72406, SUMMON_BROKEN = 73017, BROKEN = 72398, KNOCK = 72405, SUMMON_TERENAS = 72420, MASS_RESURRECTION = 72429;
/** The ticks of 71769 on everybody lying there (each half second), of 71797 on Tirion (each 5 s), and the blow of 71809. */
const RAISES = 72376, BLESSED = 71773, STRIKES = 71811;
/** EMOTE_ONESHOT_TALK_NO_SHEATHE, EMOTE_ONESHOT_POINT_NO_SHEATHE, EMOTE_STATE_READY2H; EMOTE_ONESHOT_ATTACK2HTIGHT. */
const TALK = 396, POINT = 397, READY2H = 375, ATTACK2H = 38;
const ASHBRINGER = 13262, ASHBRINGER_GLOWING = 50442, FROSTMOURNE_BROKEN = 50840;
/** SetZoneMusic: MUSIC_FROZEN_THRONE, MUSIC_FURY_OF_FROSTMOURNE, MUSIC_FINAL. */
const MUSIC = { throne: 17457, fury: 17459, final: 17460 };
const SOUND_PAIN = 17360, SOUND_DEATH = 17374;

/** creature guid 150211; LichKingIntro; TirionSpawn, TirionIntro, TirionCharge. */
const THRONE: Place = [428.597, -2123.88, 864.959];
const DOWN: readonly Place[] = [[432.0851, -2123.673, 864.6582], [457.8351, -2123.423, 841.1582], [465.073, -2123.47, 840.8569]];
const TIRION: Place = [505.2118, -2124.353, 840.9403], TIRION_INTRO: Place = [488.297, -2124.84, 840.8569], TIRION_CHARGE: Place = [472.85, -2124.35, 840.857];
/** creature_template: the Lich King walks 2 × 2.5 yd/s; Tirion walks 2.5 and runs 7 × 1.14286. */
const LK_WALK = 5, WALK = 2.5, RUN = 8;

/** Tirion is in his place (POINT_TIRION_INTRO): everything after hangs on it. */
const T = Math.round((Math.hypot(TIRION[0] - TIRION_INTRO[0], TIRION[1] - TIRION_INTRO[1]) / WALK) * 1000);
/** Ice Lock flies 30 yd/s at him, who has run for a second then; where it stops him. */
const FROZEN = (() => {
  const long = Math.hypot(TIRION_CHARGE[0] - TIRION_INTRO[0], TIRION_CHARGE[1] - TIRION_INTRO[1]);
  const at = (ran: number): Place => [TIRION_INTRO[0] + ((TIRION_CHARGE[0] - TIRION_INTRO[0]) * ran) / long, TIRION_INTRO[1] + ((TIRION_CHARGE[1] - TIRION_INTRO[1]) * ran) / long, 840.857];
  const flight = (at(RUN)[0] - DOWN[2]![0]) / 30;
  return { pos: at(RUN * (1 + flight)), facing: 3.085098, flight: Math.round(flight * 1000) };
})();
/** Where Tirion stands in his ice through the fight. */
export const frozenTirion = FROZEN;

export const intro: SceneDef = {
  length: T + 55000,
  untouchable: true,
  attacks: true, // EVENT_INTRO_FINISH: SetInCombatWithZone (l.1466)
  actors: [
    { id: "boss", at: THRONE, facing: 0, ways: DOWN.map((to) => ({ from: T + 3000, to, speed: LK_WALK })) },
    {
      id: "tirion", kind: "tirion", at: TIRION, facing: Math.PI,
      ways: [{ from: 0, to: TIRION_INTRO, speed: WALK }, { from: T + 53000, to: FROZEN.pos, speed: RUN }], faces: [{ at: T + 54000 + FROZEN.flight, facing: FROZEN.facing }],
    },
  ],
  acts: [
    // Reset: UNIT_STAND_STATE_SIT and 73220, Frostmourne in his hand.
    { at: 0, who: "boss", shows: { stand: 1 } }, { at: 0, who: "boss", aura: SIT, on: true },
    { at: T, who: "tirion", shows: { emote: READY2H } },
    { at: T, who: "boss", shows: { stand: 0 } }, { at: T, who: "boss", aura: SIT, on: false },
    { at: T, who: "boss", say: 0 }, { at: T, music: MUSIC.throne },
    { at: T + 14000, who: "tirion", say: 0 },
    { at: T + 23000, who: "boss", say: 1 }, { at: T + 23000, who: "boss", emote: TALK },
    { at: T + 30000, who: "boss", spell: SHOUT },
    { at: T + 36000, who: "boss", emote: POINT },
    { at: T + 41000, who: "boss", spell: SHOUT },
    { at: T + 48000, who: "tirion", say: 1 },
    { at: T + 50000, who: "tirion", emote: POINT },
    { at: T + 54000, who: "boss", say: 2 }, { at: T + 54000, who: "boss", spell: ICE, target: "tirion" },
    { at: T + 54000 + FROZEN.flight, who: "tirion", aura: ICE, on: true }, { at: T + 54000 + FROZEN.flight, who: "tirion", shows: { emote: 0 } },
  ],
};

/** CenterPosition, OutroPosition1, OutroFlying. */
const CENTRE: Place = [503.6282, -2124.655, 840.8569], OUTRO_1: Place = [488.61, -2124.62, 840.8569], FLYING: Place = [509.6897, -2124.561, 845.3565];
/**
 * The broken blade falls in front of him (73017, TARGET_DEST_CASTER_FRONT: his reach away), his father appears in front of the blade (72420, the
 * same). [I] Tirion lands three yards behind him.
 */
const LANDS: Place = [500.6, -2124.65, 840.8569], BLADE: Place = [509.13, -2124.56, 840.8569], FATHER: Place = [511.1, -2124.52, 840.8569];
const TIRION_FIGHTS: Place = [512.16, -2120.25, 840.86];

const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player");

/** EVENT_OUTRO_LK_TALK_1: everyone dies (72351: nobody can be raised). No Spirit of Redemption: the scene has no use for a healer's ghost [I]. */
function killAll(world: World): void {
  for (const p of players(world)) if (p.alive) kill(world, p, undefined, { spiritOver: true });
  // Their guardians and totems go with them (Player::setDeathState, UnsummonAllTotems and the summons' own check of their owner).
  for (const u of inWorld(world)) if (isCompanion(u)) despawn(world, u);
}

/** 72429 (72423): the dead stand up again. Its effect is EffectResurrect 77's script here with their whole health and mana. */
function raiseAll(world: World): void {
  const terenas = inWorld(world).find((u) => u.kind === "terenasFree");
  for (const p of players(world)) {
    if (p.alive || (p.z !== undefined && p.z < CENTRE[2] - 20)) continue;
    reviveUnit(p, p.maxHp, p.maxPower ?? 0);
    if (terenas) emit(world, { e: "spell", unit: terenas.id, spell: MASS_RESURRECTION, target: p.id });
    emit(world, { e: "resurrect", unit: p.id, spell: MASS_RESURRECTION, source: terenas?.id ?? p.id });
  }
}

/** 71769's tick: four of the dead glow (72376, MaxAffectedTargets 4: SpellInfoCorrections.cpp l.3132–3136). */
function raises(world: World, boss: Unit): void {
  for (const p of shuffle(world.rng, players(world).filter((u) => !u.alive)).slice(0, 4)) emit(world, { e: "spell", unit: boss.id, spell: RAISES, target: p.id });
}

/** A line he says only while he stands. */
const says = (at: number, text: number) => ({ at, act: (world: World, boss: Unit) => { if (boss.alive && boss.hp > 1) emit(world, { e: "say", unit: boss.id, text }); } });

/** He falls at his last hit point and dies 2.5 s later (DamageTaken l.822–833, LichKingDeathEvent). */
export const outro = (_world: World, start: SceneStart): SceneDef => {
  const walk = { from: 65000, to: CENTRE, speed: LK_WALK };
  /** EVENT_OUTRO_LK_TALK_4, once he is in the middle. */
  const C = Math.round(arrives({ id: "boss", ways: [walk] }, start)) + 1000;
  const five = C + 29000;
  const step = { from: five + 25000, to: OUTRO_1, speed: RUN };
  const tirionAt = { id: "tirion", at: FROZEN.pos, facing: FROZEN.facing };
  const leaps = Math.round(arrives({ ...tirionAt, ways: [step] }, start));
  /** 71811 hits 0.8 s after the leap (71809's periodic trigger): Frostmourne breaks. */
  const J = leaps + 800;
  const S = J + 6500, father = S + 9000, rise = father + 14000, up = rise + 3000;
  const attack = up + 1500;
  const toTirion = Math.atan2(FROZEN.pos[1] - start.at[1], FROZEN.pos[0] - start.at[0]);
  const actors: SceneActor[] = [
    { id: "boss", ways: [walk, { from: S, to: FLYING, speed: 7 * 1.71429, glides: true }], faces: [{ at: 39000, facing: toTirion }, { at: C, facing: 0.01745329 }] },
    {
      ...tirionAt, kind: "tirion",
      ways: [step, { from: leaps, to: LANDS, speed: Math.hypot(LANDS[0] - OUTRO_1[0], LANDS[1] - OUTRO_1[1]) / 0.8, glides: true }, { from: rise, to: TIRION_FIGHTS, speed: RUN }],
      faces: [{ at: five + 23000, facing: 0 }, { at: leaps, facing: 0 }, { at: rise + 2500, facing: -2.1 }],
    },
    { id: "blade", kind: "brokenBlade", at: BLADE, facing: 0, appears: J + 2500 },
    { id: "father", kind: "terenasFree", at: FATHER, facing: Math.PI, appears: father },
  ];
  return {
    length: up,
    rests: up,
    actors,
    done: (_w, boss) => !boss.alive,
    acts: [
      { at: 0, who: "tirion", aura: ICE, on: true },
      { at: 0, music: MUSIC.fury },
      { at: 0, who: "boss", cast: FURY, ms: 2600 },
      { at: 2600, who: "boss", say: 14 }, { at: 2600, act: killAll },
      { at: 6600, who: "boss", emote: TALK }, { at: 17600, who: "boss", emote: TALK },
      { at: 30000, who: "boss", say: 15 }, { at: 30000, who: "boss", spell: QUESTION },
      { at: 39000, who: "boss", say: 16 },
      { at: 50000, who: "boss", spell: SHOUT },
      { at: 54000, who: "boss", emote: TALK },
      { at: C, who: "boss", say: 17 },
      { at: C + 1000, who: "boss", spell: RAISE }, { at: C + 1000, who: "boss", aura: RAISE, on: true }, { at: C + 1000, music: MUSIC.final },
      ...Array.from({ length: Math.floor((J - C - 1000) / 500) }, (_, i) => ({ at: C + 1500 + i * 500, act: raises })),
      { at: five, who: "boss", say: 18 },
      { at: five + 7000, who: "tirion", say: 2 },
      { at: five + 18000, who: "tirion", spell: BLESSING }, { at: five + 18000, who: "tirion", aura: BLESSING, on: true },
      { at: five + 23000, who: "tirion", aura: ICE, on: false }, { at: five + 23000, who: "tirion", shows: { holds: ASHBRINGER_GLOWING } },
      ...Array.from({ length: Math.floor((J + 5500 - five - 18000) / 5000) }, (_, i) => ({ at: five + 23000 + i * 5000, who: "tirion", spell: BLESSED, target: "tirion" })),
      { at: leaps, who: "tirion", spell: JUMP, target: "boss" },
      { at: J, who: "tirion", spell: STRIKES, target: "boss" },
      { at: J, who: "boss", aura: RAISE, on: false }, { at: J, who: "boss", shows: { holds: FROSTMOURNE_BROKEN } },
      { at: J, who: "boss", spell: BREAK }, { at: J, who: "boss", cast: BREAK_CAST, ms: 2500 },
      { at: J + 2500, who: "boss", say: 19 }, { at: J + 2500, who: "boss", shows: { holds: 0 } }, { at: J + 2500, who: "boss", spell: SUMMON_BROKEN },
      { at: J + 3500, who: "blade", aura: BROKEN, on: true },
      { at: J + 5500, who: "blade", spell: KNOCK }, { at: J + 5500, who: "tirion", aura: BLESSING, on: false }, { at: J + 5500, who: "tirion", shows: { holds: ASHBRINGER } },
      { at: S, act: soulstorm },
      { at: S, who: "boss", spell: BARRAGE }, { at: S, who: "boss", aura: BARRAGE, on: true }, { at: S, who: "boss", sound: SOUND_PAIN },
      { at: S + 3000, who: "tirion", say: 3 },
      { at: father, who: "blade", spell: SUMMON_TERENAS },
      { at: father + 2000, who: "father", say: 0 },
      { at: rise, who: "father", say: 1 }, { at: rise, who: "father", cast: MASS_RESURRECTION, ms: 3000 }, { at: rise, who: "tirion", shows: { emote: 0 } },
      { at: up, act: raiseAll },
      ...[...Array.from({ length: 60 }, (_, i) => ({ at: attack + i * 2000, who: "tirion", emote: ATTACK2H })), says(rise + 7000, 20), says(rise + 17000, 21)],
    ].sort((a, b) => a.at - b.at),
  };
};

/** The last blows (DamageTaken l.818–845): Tirion's word at 500 000 health, then his fall and death. */
export function falls(world: World, boss: Unit, state: { fellAt?: number; called?: true }): void {
  const of = (kind: string) => inWorld(world).find((u) => u.kind === kind);
  if (!state.called && boss.hp < 500000) {
    state.called = true;
    const tirion = of("tirion");
    if (tirion) emit(world, { e: "say", unit: tirion.id, text: 4 });
  }
  if (boss.hp > 1) return;
  if (state.fellAt === undefined) {
    state.fellAt = world.time;
    if (hasAura(boss, BARRAGE)) removeAura(world, boss, BARRAGE);
    for (const kind of ["brokenBlade", "terenasFree"]) { const unit = of(kind); if (unit) despawn(world, unit); }
  }
  const s = (world.time - state.fellAt) / 1000;
  // MoveFall (Movement::gravity 19.29 yd/s²).
  boss.z = Math.max(CENTRE[2], FLYING[2] - (19.29110527 * s * s) / 2);
  if (s < 2.5) return;
  // JustDied (l.688).
  emit(world, { e: "sound", unit: boss.id, sound: SOUND_DEATH });
  kill(world, boss);
}

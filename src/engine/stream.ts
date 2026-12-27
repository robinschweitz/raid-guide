// The engine's typed stream (docs/TRAINING-DESIGN.md §8, decision 8): what happened, in order. It is the
// run log, the replay, and later the client's only input. Every event carries the world time (ms).

import type { Vec } from "./geometry.ts";
import type { Hold, TraceItem } from "./rotation.ts";
import type { CastRefusal } from "./spells/castable.ts";
import type { PlanMoveKind } from "./channelGuard.ts";

/** A cast the combo trainer advises (coach.ts): the rotation's entry, its spell and its target. */
export interface AdviceCast { entry: string; spell: number; target: number }

/**
 * What the combo trainer advised at a client cast's exact ms (T2, advice.ts clientCastAdvice): the entry and its cast, or none (`entry`
 * null) and, for a hold, why.
 */
export interface AdvisedCast { entry: string | null; spell?: number; target?: number; hold?: Hold }

export type StreamEvent =
  // `z`: the height, only when the unit has one (a flat room's events are as before).
  | { t: number; e: "spawn"; unit: number; name: string; kind: string; pos: Vec; z?: number; hp: number }
  | { t: number; e: "despawn"; unit: number }
  | { t: number; e: "move"; unit: number; to: Vec; z?: number; speed: number; target?: number }
  | { t: number; e: "stop"; unit: number; pos: Vec; z?: number }
  | { t: number; e: "face"; unit: number; facing: number }
  | { t: number; e: "cast"; unit: number; spell: number; target: number | null; ms: number }
  // `at`: a spell cast at a destination names its point, `z` its height in a room with a floor (castable.ts planCast).
  // `from`: a helper creature that is no unit of the fight cast it, standing there (a bomb, an orb); `unit` is whose it is.
  | { t: number; e: "spell"; unit: number; spell: number; target: number | null; at?: Vec; z?: number; from?: { x: number; y: number; z?: number } }
  | { t: number; e: "aura"; unit: number; spell: number; on: boolean; source: number; stacks?: number }
  /** A unit's received buff came or went (S5a3, character/received.ts setReceived): its spell, its provider (null: a fixed set). */
  | { t: number; e: "received"; unit: number; spell: number; from: number | null; on: boolean }
  /** A provision a member would bring that S5a does not build (S5a3, raidBuffs.ts missingProvisions): the member, the spell, why. */
  | { t: number; e: "notBuilt"; unit: number; spell: number; why: string }
  | { t: number; e: "interrupt"; unit: number; by: number; spell: number }
  /** A dispel's success (SMSG_SPELLDISPELLOG, SE l.2799–2811): `source` dispelled `aura` off `unit` with `spell`. */
  | { t: number; e: "dispel"; source: number; unit: number; spell: number; aura: number }
  /**
   * `crit`: a critical hit; `resisted`: the points a partial resist took; `tick`: a periodic effect's tick (the spell
   * runner's spells); `blocked`: the points a block took off; `glancing`: a glancing blow (the melee code); `absorbed`: the
   * points an absorb took (CalcAbsorbResist; a fully absorbed hit logs an amount of 0); `crushing`: a creature's crushing blow
   * (HITINFO_CRUSHING, U l.1941); `offhand`: a white swing of the off hand (HITINFO_OFFHAND, U l.1723). A creature's white swing is spell 6603, as a player's.
   */
  | { t: number; e: "damage"; source: number; unit: number; spell: number; amount: number; crit?: true; resisted?: number; tick?: true; blocked?: number; glancing?: true; absorbed?: number; crushing?: true; offhand?: true }
  /**
   * A spell or swing that missed its target (the spell runner's hit roll, the melee table); `outcome`: a dodge or parry, or the target's
   * immunity (SPELL_MISS_IMMUNE, spells/immunity.ts), absent for a plain miss.
   */
  | { t: number; e: "miss"; source: number; unit: number; spell: number; outcome?: "dodge" | "parry" | "block" | "immune" | "resist" | "deflect" | "reflect"; offhand?: true }
  /**
   * `tick`: a HoT's tick (SPELL_PERIODIC_AURA_LOG of a PERIODIC_HEAL, SAE l.6694; S3a1). `overheal`: heal − gain, SendHealSpellLog's
   * overheal (U l.8152–8167); absent at 0; the runner's heals only: a model heal emits its gain alone (S3c1).
   */
  | { t: number; e: "heal"; source: number; unit: number; spell: number; amount: number; overheal?: number; crit?: true; tick?: true }
  /** A spell changed a unit's mana: a gain (SPELL_ENERGIZE, SPELL_PERIODIC_ENERGIZE) or, negative, a drain (Burnout). */
  | { t: number; e: "power"; source: number; unit: number; spell: number; amount: number }
  /**
   * A cast's runes, as SMSG_SPELL_GO's CAST_FLAG_RUNE_LIST carries them (Spell.cpp l.5006–5015, l.5055–5076; runes.ts
   * emitRuneList), just before the cast's `spell` event: the ready mask Spell::m_runesState held (bit i: slot i had no
   * cooldown; 0 for a cast that took no runes) and the mask now, and for each slot that went on cooldown, in slot order, the
   * share of its base cooldown (without grace) already passed, × 255 (a grace or a miss's 1500 ms shows here).
   */
  | { t: number; e: "runes"; unit: number; spell: number; before: number; after: number; passed: { rune: number; value: number }[] }
  /** A rune slot's new type (SMSG_CONVERT_RUNE, Player::ConvertRune P l.13790–13798). */
  | { t: number; e: "runeType"; unit: number; index: number; type: number }
  /**
   * A power's new value (SMSG_POWER_UPDATE, Unit::SetPower U l.12105–12131). Runic power only (power 6): the mana's would
   * change every reference run (S2b's rule), and nothing compares it yet.
   */
  | { t: number; e: "powerUpdate"; unit: number; power: number; value: number }
  | { t: number; e: "death"; unit: number }
  /** A unit's game object appears or goes (spells/cast.ts summonObject, removeObject). */
  | { t: number; e: "object"; unit: number; entry: number; spell: number; on: boolean; pos: { x: number; y: number } }
  /** A near teleport (Player::NearTeleportTo): the unit's new place, at once (scripts/warlock.ts Demonic Circle). */
  | { t: number; e: "teleport"; unit: number; pos: { x: number; y: number }; z?: number; facing: number }
  /** A dead player lives again: by its self-resurrection spell (spells/selfRes.ts), or by another's (`source`; spells/resurrect.ts). */
  | { t: number; e: "resurrect"; unit: number; spell: number; source?: number }
  | { t: number; e: "target"; unit: number; target: number | null }
  | { t: number; e: "combat"; on: boolean }
  | { t: number; e: "countdown"; left: number }
  /** The director's stage changed; null once the fight is over (no stage holds). */
  | { t: number; e: "stage"; stage: string | null }
  /**
   * A rotation's decision (casters.ts, rotation.ts decide) at `at` (exact ms; `t` is the step's): the chosen entry with
   * its cast, or none; `hold`: why the bot did not decide; `above`: the first reason of each entry above the chosen one.
   * One per cast; while it waits, one when the reasons change.
   */
  | { t: number; e: "decision"; unit: number; at: number; entry: string | null; spell?: number; target?: number; hold?: Hold; above: TraceItem[] }
  | { t: number; e: "say"; unit: number; text: number }
  // A gesture (SMSG_EMOTE; Emotes.dbc) and the zone's music (Map::SetZoneMusic, SMSG_PLAY_MUSIC; SoundEntries.dbc), 0 for its end.
  | { t: number; e: "emote"; unit: number; emote: number }
  /** A sound of its own at a unit (SoundEntries.dbc), without words. */
  | { t: number; e: "sound"; unit: number; sound: number }
  | { t: number; e: "music"; sound: number }
  /**
   * A client's cast request the server refused (SMSG_CAST_FAILED, Spell::SendCastResult; spells/spellQueue.ts): its spell and
   * castable.ts's reason. A bot's refused request logs nothing (no client to answer).
   */
  | {
      t: number; e: "castFailed"; unit: number; spell: number; reason: CastRefusal;
      /** The SpellCastResult where the refusing check names one (castable.ts RefusalDetail, S7c2); else the HUD's SERVER_ERROR. */
      result?: string;
    }
  /**
   * A bot's plan move held back by its own channel (channelGuard.ts, the channel guard [Fable, 7 Dec 2026]): the move's kind and the
   * channel's spell, once per channel and kind. The move goes once the channel ends; tools/healer-mana.ts lists every unit's waited
   * moves and a death after a waited `flee` (channelGuard.ts waitedMoves, waitedKites).
   */
  | { t: number; e: "channelWait"; unit: number; move: PlanMoveKind; spell: number }
  /**
   * A charmed runner's decision (charmAi.ts, Player::UpdateCharmedAI PU l.1977–2194) at its 1 s tick, one event per thing done: "target" (a
   * new victim: chase and attack, no spell), "follow" (no target: the charmer), "chase" (a caster below 10 % mana, or a melee class's 2 yd
   * chase without a charge or fast run), "cast" (the slot and spell asked), "none" (casting, the slot empty or on cooldown, a crowd control).
   */
  | { t: number; e: "charmAi"; unit: number; act: "target" | "follow" | "chase" | "cast" | "none"; target: number | null; slot?: string; spell?: number }
  /**
   * The combo trainer's advice for a human's character (coach.ts, T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md): at
   * the end of a step, when it changed. `locked`: a cast or a GCD holds him; `now`: what the bots would cast now (locked: an off-GCD
   * spell only); `next`: what they would cast once he is free (locked only); `hold`: why none. Only a controlled unit has one.
   */
  | { t: number; e: "advice"; unit: number; at: number; locked: boolean; now?: AdviceCast; next?: AdviceCast; hold?: Hold }
  /**
   * A cast a client's request began (CMSG_CAST_SPELL, direct or from the spell queue: spellQueue.ts; combo trainer T2): its exact ms, spell
   * and target (null: none named), and the combo trainer's advice at that ms, asked before it began (advice.ts clientCastAdvice: the bots'
   * decision there). `fit`, a healer's: he cast the advised spell and the advised entry's conditions also hold at his target [ours; Fable,
   * 7 Dec 2026, Q3]. The first half of the human's requests in the stream (spec Gaps). Only a world whose runner has the advise has it.
   */
  | { t: number; e: "clientCast"; unit: number; at: number; spell: number; target: number | null; advised: AdvisedCast; fit?: boolean };

type WithoutTime<E> = E extends unknown ? Omit<E, "t"> : never;
export type StreamEventBody = WithoutTime<StreamEvent>;

/** The events of one kind, typed (for tests, checks and the replay). */
export function eventsOf<K extends StreamEvent["e"]>(events: readonly StreamEvent[], kind: K): Extract<StreamEvent, { e: K }>[] {
  return events.filter((event): event is Extract<StreamEvent, { e: K }> => event.e === kind);
}

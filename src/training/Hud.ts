// Our own HUD (decision 7), drawn in the DOM over the 3D view: the player's frame with runes and
// runic power, or mana, the target, the boss with his cast bar, the raid, the action bar with the spells' own
// icons and cooldowns, the client's error line, the countdown, the boss's warnings, and the player's
// order from the plan. Game text (spell and unit names, the errors) comes from the game data; our own
// labels are in both locales. The player's frame and bar read the runner's view of the character
// (spells/view.ts casterView, the one the bots decide over; S2c2 Task 5). S3c2 Task 6: the bar is the
// human's spec's (actionBar.ts barOf); the raid rows are clickable (a raid frame's click, inputs.ts), mark the
// selection and show the human's own HoTs (raidFrames.ts); a friendly target's frame is green; targeting mode
// shows the client's targeting cursor. The human's pet (18 Dec 2026, petBar.ts): its frame under the player's and its bar above the action bar,
// for any pet kind.

import { textParts } from "./markup.ts";
import { bossFor, bossUnit, inWorld } from "../engine/world.ts";
import type { World, Unit } from "../engine/types.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";
import { eventsOf } from "../engine/stream.ts";
import { casterView, type CasterView } from "../engine/spells/view.ts";
import { casterState } from "../engine/spells/state.ts";
import { RUNE_BASE_COOLDOWN, type RuneType } from "../engine/spells/runes.ts";
import { buttonStates, errorText, serverError, type ActionBar } from "./actionBar.ts";
import { Bars, type BarsHost } from "./Bars.ts";
import { DEFAULT_KEYS, keysOf, shortKey, slotCommand } from "./keys.ts";
import { raidAuras, type RaidAuraView } from "./raidFrames.ts";
import { BUFF_DURATION_WARNING_TIME, BUFF_MAX_DISPLAY, BUFF_WARNING_TIME, BUFFS_PER_ROW, buffFlashAlpha, clientFormat, debuffColor, DEBUFF_MAX_DISPLAY,
  MAX_TARGET_BUFFS, MAX_TARGET_DEBUFFS, ownDispels, raidDebuffs, timeAbbrev, unitAuras, type ClientSpell, type ShownAura, type UnitAuras } from "./auraFrames.ts";
import { spellDescription } from "../world/SpellText.ts";
import { lookFor } from "./Looks.ts";
import { isValidAssistTarget } from "../engine/spells/friendly.ts";
import { POWER } from "../engine/spells/data.ts";
import { dist } from "../engine/geometry.ts";
import { CLASS_COLOR } from "./Looks.ts";
import type { BossText } from "../engine/boss.ts";
import { isAttackable, unitDef } from "../engine/units.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { biting, drivenBy, portalAhead, usable } from "./inputs.ts";
import { skippable } from "../engine/scene.ts";
import { LABELS as TACTICS_LABELS } from "../tactics/labels.ts";
import { HINT_WORDS, hintLine, shownDecision } from "./adviceWords.ts";
import { fillNames } from "../engine/names.ts";
import type { Advice } from "../engine/advice.ts";
import type { ResolvedRotation } from "../engine/rotation.ts";
import type { Words } from "../engine/playbook.ts";
import type { ButtonState } from "./actionBar.ts";
import { PET_NAME_KEY, PET_TEXTURE_KEY, petBarOf, petButtonStates, petFrameOf, type PetButton } from "./petBar.ts";

/** Our own labels (decision 9: enGB and deDE, listed in docs/BROWSER-TEXT.md). */
const LABELS: Record<ClientLocale, Record<string, string>> = {
  enGB: { yourSpot: "Your place", onSpot: "on your place", away: "yd off", yards: "yd", clickOff: "right-click the buff to turn now", assistFull: "Full", assistHints: "Hints only", assistNone: "None (exam)", skipScene: "Skip" },
  deDE: { yourSpot: "Dein Platz", onSpot: "auf deinem Platz", away: "m daneben", yards: "m", clickOff: "Rechtsklick auf den Buff verwandelt dich sofort", assistFull: "Voll", assistHints: "Nur Hinweise", assistNone: "Keine (Prüfung)", skipScene: "Überspringen" },
};

/** A spell's name and icon from the locale's Spell.dbc; `record`: the gateway's whole record (the aura frames read it: SpellRecords.ts). */
export interface SpellInfo { name: string; icon: string | undefined; record?: ClientSpell }


export interface HudOptions {
  locale: ClientLocale;
  spells: Map<number, SpellInfo>;
  iconUrl(icon: string): Promise<string | undefined>;
  /** A unit's name in this locale (the boss and spikes from AzerothCore's creature_template_locale). */
  nameOf(unit: Unit): string;
  /** GlobalStrings (CHAT_MONSTER_YELL_GET, ...). */
  strings: ReadonlyMap<string, string>;
  /** The boss's yells and emotes (his module's texts). */
  texts: readonly BossText[];
  /** A unit's creature entry (its boss module's definition), for its yells; undefined for a player. */
  entryOf(unit: Unit): number | undefined;
  /** A yell's voice (SoundEntries id), when sound is on. */
  voice?(sound: number): void;
  /** Whether the boss's casts show as the page's own warnings: not while the boss timers do it (bossmod/). */
  castWarnings?(): boolean;
  /** The button of the setup window (SetupWindow.ts). */
  setup?: { label: string; open(): void };
  /** The sound switch (labelled ENABLE_SOUND, GlobalStrings): its state and a change. */
  sound?: { on: boolean; set(on: boolean): void; mixer: { label: string; open(): void } };
  /** The human's bar (actionBar.ts barOf): its buttons, and the order of his HoTs on the raid frames; null for a watcher. */
  bar: ActionBar | null;
  /** The player's own setup of his bars, keys and macros, and the moment a macro's button is read at. Required with a bar. */
  play?: Pick<BarsHost, "setup" | "book" | "moment">;
  /**
   * The client's cursor while a spell waits for a unit (targeting mode), as a CSS image URL: 0x80cce0 sets cursor 0x1c at 0x80d7fc
   * (0x616800), which the client's cursor table (0xad2808, read by 0x6163f0 into "Interface\Cursor\%s.blp") names UnableCast.
   * Required with a bar.
   */
  targetingCursor?: string;
  /**
   * The combo trainer's hint (T1): the human's advisor's rotation and its entries' notes; null for a watcher or a human without a
   * rotation. The advice itself is the coach's (coach.ts, unit.ai.advice).
   */
  advice: { rotation: ResolvedRotation; notes: ReadonlyMap<string, Words> } | null;
  /**
   * The pet's frame and bar (petBar.ts): the command and react textures (PetActionBarFrame.lua's PET_<name>_TEXTURE, petBar.ts loadPetTextures)
   * and a pet family's name and icon (CreatureFamily.dbc, the locale's: WorldTables creatureFamilyName and creatureFamilyIcon). Required for a
   * human whose character has a pet.
   */
  pet?: { textures: ReadonlyMap<string, string>; family(id: number, entry: number | undefined): { name: string; icon: string | undefined } };
  /**
   * The gateway's records of spells the frames meet that the page did not load (a received buff's, a boss's debuff's; SpellRecords.ts): the
   * aura frames ask for them once; a spell the answer leaves out has no row in the client's Spell.dbc and is not shown.
   */
  fetchSpells?(ids: readonly number[]): Promise<ClientSpell[]>;
}

/**
 * The runes' colours by type (RuneFrame.lua l.21–26, read as data: runeColors by RUNETYPE_BLOOD 1, UNHOLY 2, FROST 3, DEATH 4,
 * which are runes.ts RUNE + 1).
 */
const RUNE_COLOR: Readonly<Record<RuneType, string>> = { 0: "rgb(255,0,0)", 1: "rgb(0,128,0)", 2: "rgb(0,255,255)", 3: "rgb(204,26,255)" };
/**
 * UIErrorsFrame (UIErrorsFrame.xml l.4–21, UIErrorsFrame.lua l.13–14, read as data): a MessageFrame at the screen's top, 122 px
 * down, 512 × 60, insertMode TOP (the newest on top), displayDuration 5 s; UI_ERROR_MESSAGE in (1.0, 0.1, 0.1). At most three
 * lines: what its 60 px hold of ErrorFont (our reading of the size, not traced).
 */
const ERROR_LINE = { duration: 5000, lines: 3 };

/** TRAINING-DESIGN §2.6's assist levels: full = the button and the line, hints only = the button, none (exam) = nothing. */
type Assist = "full" | "hints" | "none";
const ASSIST_KEY = "wotlk-training.assist";
const storedAssist = (): Assist => { try { const v = localStorage.getItem(ASSIST_KEY); return v === "hints" || v === "none" ? v : "full"; } catch { return "full"; } };

const CSS = `
#hud .over { position: absolute; right: 14px; bottom: 156px; padding: 5px 10px; border-radius: 6px; background: rgba(10,12,16,.82); border: 1px solid #3a3f4a; color: #8fe08f; font-weight: 600; white-space: pre; }
#hud .over.foe { color: #ff6a5a; }
#hud .frame.small { width: 140px; padding: 4px 6px; cursor: pointer; pointer-events: auto; } #hud .frame.small .name { font-size: 12px; margin-bottom: 2px; }
#hud .frame.small[hidden] { display: none; }
#hud .frame { position: absolute; background: rgba(10,12,16,.78); border: 1px solid #3a3f4a; border-radius: 6px; padding: 6px 8px; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
#hud .name { font-weight: 600; font-size: 13px; margin-bottom: 4px; text-shadow: 0 1px 2px #000; display: flex; justify-content: space-between; gap: 8px; }
#hud .bar { position: relative; height: 18px; background: #1b1e24; border-radius: 3px; overflow: hidden; margin-top: 3px; }
#hud .bar > i { position: absolute; inset: 0 auto 0 0; display: block; transition: width .15s linear; }
#hud .bar > span { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 11px; text-shadow: 0 1px 2px #000; }
#hud .hp > i { background: linear-gradient(#3fd04a, #1f8a28); }
#hud .enemy > i { background: linear-gradient(#e0473a, #8e1f17); }
/* Runic power in PowerBarColor["RUNIC_POWER"] (0.00, 0.82, 1.00), FrameXML UnitFrame.lua l.9. */
#hud .rp > i { background: linear-gradient(rgb(0,209,255), rgb(0,120,150)); }
/* Rage in PowerBarColor["RAGE"] (1.00, 0.00, 0.00), FrameXML UnitFrame.lua. */
#hud .rage > i { background: linear-gradient(rgb(255,0,0), rgb(140,0,0)); }
/* Energy in PowerBarColor["ENERGY"] (1.00, 1.00, 0.00), FrameXML UnitFrame.lua; the combo points as five lamps (ComboFrame). */
#hud .penergy > i { background: linear-gradient(rgb(255,255,0), rgb(150,150,0)); }
#hud .combo { display: flex; gap: 4px; margin-top: 3px; }
#hud .combo > b { width: 11px; height: 11px; border-radius: 50%; background: #2a2a2a; border: 1px solid #000; }
#hud .combo > b.on { background: radial-gradient(#ffe36a, #d23c00); }
/* A unit's power bar in the client's PowerBarColor (FrameXML UnitFrame.lua): MANA (0, 0, 1), ENERGY (1, 1, 0). */
#hud .mana > i { background: linear-gradient(#3050ff, #0010c0); }
#hud .mana.energy > i { background: linear-gradient(#ffff50, #b8b800); }
#hud .cast > i { background: linear-gradient(#ffd34a, #c78a10); }
#hud .runes { display: flex; gap: 4px; margin-top: 5px; }
#hud .rune { position: relative; width: 30px; height: 10px; border-radius: 5px; background: #222; overflow: hidden; }
#hud .rune > i { position: absolute; inset: 0 auto 0 0; display: block; background: currentColor; opacity: .45; }
#hud .rune.ready > i { opacity: 1; }
#hud .rune.ready { box-shadow: 0 0 6px currentColor; }
#hud .actions { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 6px; padding: 6px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 8px; }
#hud .actions .row { display: flex; gap: 6px; }
#hud .actions .bars { display: flex; flex-direction: column; gap: 6px; }
#hud .action.empty { background: rgba(20,24,30,.55); cursor: default; }
#hud .action .macro { position: absolute; bottom: 0; left: 1px; right: 1px; font-size: 9px; text-align: center; white-space: nowrap; overflow: hidden; text-shadow: 0 0 2px #000, 0 0 2px #000; pointer-events: none; }
#hud .bars.editing .action { cursor: grab; } #hud .bars.editing .action:hover { outline: 2px solid #8fd0ff; } #hud .bars.editing .action.over { outline: 3px solid #3cf06e; }
#hud .action { position: relative; width: 46px; height: 46px; border-radius: 5px; border: 1px solid #555; background: #222 center/cover no-repeat; overflow: hidden; cursor: pointer; }
#hud .action.lit { outline: 2px solid #fff6a0; box-shadow: 0 0 8px #fff6a0; }
#hud .action .cd { position: absolute; inset: 0; background: conic-gradient(rgba(0,0,0,.72) var(--cd, 0deg), transparent 0); }
#hud .action .key { position: absolute; top: 1px; right: 3px; font-size: 11px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .offer { position: absolute; left: 50%; top: 38%; transform: translateX(-50%); padding: 12px 18px; text-align: center; background: rgba(10,12,16,.85); color: #ffd100; border: 1px solid #7a6a2a; border-radius: 6px; }
#hud .offer button { font: 14px system-ui, sans-serif; margin: 10px 6px 0; padding: 6px 16px; background: #2a2418; color: #ffd100; border: 1px solid #7a6a2a; border-radius: 6px; cursor: pointer; }
#hud .bite { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); }
#hud .bite button { font: 16px system-ui, sans-serif; padding: 10px 20px; background: rgba(60,8,12,.9); color: #ffd6d6; border: 1px solid #c03040; border-radius: 6px; cursor: pointer; }
#hud .selfres { position: absolute; left: 50%; top: 42%; transform: translateX(-50%); }
#hud .skip { position: absolute; right: 14px; bottom: 112px; }
#hud .skip button, #hud .selfres button { font: 14px system-ui, sans-serif; padding: 8px 18px; background: rgba(10,12,16,.85); color: #ffd100; border: 1px solid #7a6a2a; border-radius: 6px; cursor: pointer; }
#hud .action .count { position: absolute; bottom: 1px; right: 3px; font-size: 11px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .action .left { position: absolute; bottom: 1px; left: 0; right: 0; text-align: center; font-size: 13px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .action.unusable { filter: grayscale(.85) brightness(.55); }
#hud .action.far { box-shadow: inset 0 0 0 99px rgba(200,30,30,.35); }
#hud .action.flash { outline: 2px solid #ffd200; }
#hud .raid { position: absolute; left: 14px; top: 170px; display: grid; gap: 3px; }
#hud .member { width: 150px; height: 26px; position: relative; background: #1b1e24; border-radius: 3px; overflow: hidden; border: 1px solid #333; }
#hud .member > i { position: absolute; inset: 0 auto 0 0; display: block; opacity: .85; }
#hud .member > span { position: absolute; inset: 0 6px; display: flex; align-items: center; justify-content: space-between; font-size: 11px; text-shadow: 0 1px 2px #000; }
#hud .member.dead { filter: grayscale(1); opacity: .5; }
#hud .member.aggro { border-color: #ff3b3b; }
#hud .raid.interactive .member { cursor: pointer; }
#hud .member.selected { outline: 2px solid #f2f2f2; outline-offset: -1px; }
#hud .raid.hots-on .member { width: calc(152px + var(--icons) * 22px + var(--debuffs) * 19px); }
#hud .raid.hots-on .member > span { right: calc(var(--icons) * 22px + var(--debuffs) * 19px + 6px); }
#hud .raid.hots-on .member .mark { right: calc(var(--icons) * 22px + var(--debuffs) * 19px + 36px); }
#hud .member .hots { position: absolute; right: 2px; top: 2px; display: flex; gap: 2px; }
#hud .member .hot { position: relative; width: 20px; height: 20px; border-radius: 3px; border: 1px solid #000; background: #222 center/cover; }
#hud .member .hot > span { position: absolute; bottom: -2px; right: 0; font-size: 10px; font-weight: 700; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#hud .member .hot > b { position: absolute; top: -2px; left: 1px; font-size: 10px; font-weight: 700; color: #9f9; text-shadow: 0 0 2px #000, 0 0 2px #000; white-space: nowrap; }
body.targeting, body.targeting * { cursor: var(--targeting-cursor) !important; }
#hud .big { position: absolute; left: 0; right: 0; top: 22%; text-align: center; font-size: 72px; font-weight: 800; color: #ffd200; text-shadow: 0 0 12px #000, 0 2px 4px #000; }
#hud .warn { position: absolute; left: 0; right: 0; top: 14%; text-align: center; font-size: 26px; font-weight: 700; color: #ff5a3a; text-shadow: 0 0 8px #000, 0 2px 3px #000; }
#hud .auras { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 5px; }
#hud .aura { position: relative; width: 26px; height: 26px; border-radius: 4px; border: 1px solid #000; background: #222 center/cover; }
#hud .aura.debuff { box-shadow: 0 0 0 1px #c22; }
#hud .aura span { position: absolute; bottom: -1px; right: 1px; font-size: 10px; font-weight: 700; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#hud .aura b { position: absolute; top: -2px; left: 1px; font-size: 11px; font-weight: 700; color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#hud .member .mark { position: absolute; right: 30px; top: 3px; width: 18px; height: 18px; border-radius: 3px; background: center/cover; }
#hud .chat { position: absolute; left: 50%; top: 31%; transform: translateX(-50%); width: min(820px, 90vw); text-align: center; display: flex; flex-direction: column; gap: 4px; }
#hud .chat div { font-size: 17px; font-weight: 600; text-shadow: 0 0 6px #000, 0 1px 2px #000; transition: opacity .6s; }
#hud .chat .yell { color: #ff4040; } #hud .chat .emote { color: #ffb34a; }
#hud .soundrow { position: absolute; right: 14px; bottom: 14px; display: flex; gap: 6px; }
#hud .soundrow .levels { font: inherit; font-size: 12px; color: inherit; padding: 4px 8px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 6px; pointer-events: auto; cursor: pointer; }
#hud .sound { display: flex; align-items: center; gap: 6px; font-size: 12px; padding: 4px 8px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 6px; pointer-events: auto; cursor: pointer; }
#hud .errors { position: absolute; left: 50%; top: 122px; transform: translateX(-50%); width: 512px; max-width: 90vw; text-align: center; display: flex; flex-direction: column; }
#hud .errors div { font-size: 16px; font-weight: 600; color: rgb(255,26,26); text-shadow: 0 0 4px #000, 0 1px 2px #000; transition: opacity .6s; }
#hud .order { position: absolute; left: 50%; bottom: calc(26px + var(--bar, 110px)); transform: translateX(-50%); background: rgba(10,30,14,.78); border: 1px solid #3c8a46; border-radius: 6px; padding: 5px 12px; font-size: 13px; max-width: 640px; text-align: center; }
#hud .action.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 12px #3cf06e; }
#hud .action.advised-now { animation: advise-pulse .6s ease-in-out infinite alternate; }
@keyframes advise-pulse { from { box-shadow: 0 0 0 2px rgba(60,240,110,.3); } to { box-shadow: 0 0 0 3px #3cf06e, 0 0 14px #3cf06e; } }
#hud .member.advised, #hud .frame.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 10px rgba(60,240,110,.7); }
#hud .hint { position: absolute; left: 50%; bottom: calc(32px + var(--order, 28px) + var(--bar, 110px)); transform: translateX(-50%); background: rgba(10,26,16,.82); border: 1px solid #3cf06e; border-radius: 6px; padding: 4px 12px; font-size: 13px; max-width: 720px; text-align: center; }
/* The player's buffs and debuffs (BuffFrame.xml: BuffFrame at UIParent TOPRIGHT −205, −13, our boss frame standing where the minimap is;
   AuraButtonTemplate 30 × 30, the count at BOTTOMRIGHT −2, 2 in NumberFontNormal, the duration under it in GameFontNormalSmall; BUFFS_PER_ROW 8, 5 px
   apart, BUFF_ROW_SPACING 15 with durations shown). */
#hud .bufframe { position: absolute; right: 326px; top: 13px; width: ${BUFFS_PER_ROW * 30 + (BUFFS_PER_ROW - 1) * 5}px; pointer-events: none; }
#hud .bufframe > div { position: absolute; right: 0; left: 0; display: flex; flex-direction: row-reverse; flex-wrap: wrap; column-gap: 5px; row-gap: 15px; }
#hud .buff { position: relative; width: 30px; height: 30px; background: #222 center/cover; pointer-events: auto; }
#hud .buff > b { position: absolute; right: 2px; bottom: 2px; font-size: 12px; font-weight: 700; color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000; }
#hud .buff > span { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); font-size: 10px; white-space: nowrap; text-shadow: 0 1px 1px #000; }
#hud .buff.debuff, #hud .aura.debuff, #hud .member .rdebuff { box-shadow: 0 0 0 2px var(--border, rgb(204,0,0)); }
/* A target's auras (TargetFrame.lua: LARGE_AURA_SIZE 21 for the player's own, SMALL_AURA_SIZE 17; buffs 3 px apart, debuffs 4; the cooldown sweep). */
#hud .auras > div { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 3px; margin-top: 3px; }
#hud .auras > .ad { gap: 4px; }
#hud .aura { pointer-events: auto; }
#hud .aura.small { width: 17px; height: 17px; }
#hud .aura.large { width: 21px; height: 21px; }
#hud .aura .sweep { position: absolute; inset: 0; background: conic-gradient(rgba(0,0,0,.6) var(--elapsed, 0deg), transparent 0); }
#hud .member .debuffs { position: absolute; right: calc(var(--icons) * 22px + 4px); top: 4px; display: flex; gap: 3px; }
#hud .member .rdebuff { position: relative; width: 16px; height: 16px; background: #222 center/cover; }
#hud .member .rdebuff.mine { box-shadow: 0 0 0 2px var(--border), 0 0 6px var(--border); }
#hud .member.dispel { border-color: var(--dispel); box-shadow: inset 0 0 6px var(--dispel); }
/* GameTooltip for an aura (SetUnitAura): the name in HIGHLIGHT_FONT_COLOR, the aura's text in NORMAL_FONT_COLOR (1, 0.82, 0). */
#hud .auratip { position: fixed; max-width: 260px; padding: 6px 8px; background: rgba(0,0,10,.92); border: 1px solid #8a8a9a; border-radius: 4px; z-index: 10; pointer-events: none; }
#hud .auratip > b { display: block; color: #fff; font-size: 14px; }
#hud .auratip > div { color: rgb(255,209,0); font-size: 12px; margin-top: 2px; }
#hud .assist { position: absolute; right: 14px; bottom: 46px; display: flex; gap: 4px; pointer-events: auto; }
/* A window too narrow for the bar and the controls beside it: they stand above the bar. */
@media (max-width: 1420px) {
  #hud .soundrow { bottom: calc(26px + var(--bar, 110px)); }
  #hud .assist { bottom: calc(58px + var(--bar, 110px)); }
  #hud .skip { bottom: calc(124px + var(--bar, 110px)); }
  #hud .over { bottom: calc(168px + var(--bar, 110px)); }
  #hud:has(.actions.driving) .attempt-end { bottom: 40px; }
}
#hud .assist button { font: 12px system-ui, sans-serif; padding: 3px 8px; background: rgba(10,12,16,.7); color: #ccc; border: 1px solid #3a3f4a; border-radius: 5px; cursor: pointer; }
#hud .assist button[aria-pressed="true"] { color: #3cf06e; border-color: #3cf06e; }
/* The player's and the pet's frames in one column (PetFrame.xml: the pet frame under the player frame). */
#hud .leftcol { position: absolute; left: 14px; top: 14px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
#hud .leftcol > .frame { position: relative; }
#hud .frame.pet { width: 170px; margin-left: 30px; padding: 4px 6px; cursor: pointer; }
#hud .frame.pet .name { font-size: 12px; margin-bottom: 2px; justify-content: flex-start; align-items: center; }
#hud .frame.pet .portrait { width: 22px; height: 22px; border-radius: 50%; border: 1px solid #000; background: #222 center/cover; flex: none; }
/* PowerBarColor (FrameXML UnitFrame.lua l.3–9): FOCUS (1.00, 0.50, 0.25). */
#hud .petpower.focus > i { background: linear-gradient(rgb(255,128,64), rgb(150,70,30)); }
#hud .petpower.manapet > i { background: linear-gradient(#3050ff, #0010c0); }
#hud .petpower.energypet > i { background: linear-gradient(#ffff50, #b8b800); }
/* The pet bar (PetActionBarFrame.xml l.4–6: 30 × 30 buttons, 8 apart). */
#hud .actions .petrow { gap: 8px; }
#hud .actions.driving .bars, #hud .actions.driving .row:not(.vehiclerow) { display: none !important; }
#hud .action.petaction { width: 30px; height: 30px; border-radius: 4px; }
#hud .action.petaction.checked { box-shadow: inset 0 0 0 2px #ffe36a; }
#hud .action.petaction.flashing { animation: pet-flash 1s step-end infinite; }
@keyframes pet-flash { 50% { box-shadow: inset 0 0 0 2px rgba(255,40,40,.9); } }
/* AutoCastable (PetActionBarFrame.xml l.10: UI-AutoCastableOverlay's corners) and the autocast shine (AutoCastShineTemplate): ours, drawn in CSS. */
#hud .action.petaction.castable::after { content: ""; position: absolute; inset: 0; border: 2px dashed rgba(255,210,80,.45); border-radius: 4px; pointer-events: none; }
#hud .action.petaction.autocast::after { border: 2px dashed #ffd24a; animation: pet-shine 1.2s linear infinite; }
@keyframes pet-shine { 50% { border-color: #fff6c0; } }
`;

export class Hud {
  readonly #labels: Record<string, string>;
  readonly #spells: Map<number, SpellInfo>;
  readonly #els: Record<string, HTMLElement> = {};
  /** The player's bars. */
  bars: Bars | undefined;
  #lastWarning = 0;
  #warningUntil = 0;
  #flash = new Map<number, number>();
  #errors: { el: HTMLElement; until: number }[] = [];
  /** A button clicked (1-based, as its key's number): main.ts's press (the controls are visual, not keys only). */
  onAction: ((n: number) => void) | undefined;
  /** A button of the bars pressed with the mouse: its slot, and the mouse button (1 left, 2 right). */
  onSlot: ((slot: number, button: number) => void) | undefined;
  /** A raid row clicked: its member's unit (main.ts's input "target"). */
  onMember: ((unit: number) => void) | undefined;
  /** The answer to a resurrection clicked (main.ts's input "resurrect"). */
  onResurrect: ((accept: boolean) => void) | null = null;
  /** The death dialog's Use Soulstone clicked (main.ts's input "selfRes"). */
  onSelfRes: (() => void) | undefined;
  /** The scene's skip button. */
  onSkip: (() => void) | undefined;
  /** The portal button. */
  onPortal: (() => void) | undefined;
  /** A pet bar button's left click (CastPetAction; main.ts's input "pet"). */
  onPet: ((button: PetButton) => void) | undefined;
  /** A pet bar spell's right click (TogglePetAutocast; main.ts's input "petAutocast"). */
  onPetAutocast: ((spell: number) => void) | undefined;
  /** The pet frame's unit while shown (its click targets it). */
  #petUnit: number | null = null;
  /** The pet bar's buttons as drawn (petBar.ts petBarOf), and their key. */
  #petButtons: { key: string; buttons: PetButton[]; els: HTMLElement[] } = { key: "", buttons: [], els: [] };
  /** A buff right-clicked in the buff frame (BuffButton_OnClick: CancelUnitBuff; main.ts's input "cancelAura"). */
  onCancelAura: ((spell: number) => void) | undefined;
  /** Spells whose records are asked for (fetchSpells), and those the client's Spell.dbc has no row for. */
  readonly #loading = new Set<number>();
  readonly #absent = new Set<number>();
  /** The dispel types the human's bar removes (auraFrames.ts ownDispels): his raid rows highlight them. */
  readonly #dispels: ReadonlySet<number>;
  readonly #bar: ActionBar | null;
  /** The boss module's own spells. */
  #fight: ReadonlySet<number> | undefined;

  readonly #options: HudOptions;
  readonly #iconCache = new Map<string, Promise<string | undefined>>();
  #seenEvents = 0;
  #chat: { el: HTMLElement; until: number }[] = [];
  #assist: Assist = storedAssist();

  constructor(root: HTMLElement, options: HudOptions) {
    const { locale, spells } = options;
    this.#options = options;
    this.#labels = LABELS[locale];
    this.#spells = spells;
    this.#bar = options.bar;
    this.#dispels = ownDispels(options.bar?.spells ?? []);
    if (options.bar && !options.targetingCursor) throw new Error("the HUD with a bar needs the client's targeting cursor (Interface\\Cursor\\UnableCast.blp)");
    if (options.targetingCursor) document.body.style.setProperty("--targeting-cursor", `url(${options.targetingCursor}) 0 0, crosshair`);
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const el = (cls: string, html = "") => { const e = document.createElement("div"); e.className = cls; e.innerHTML = html; root.append(e); return e; };
    const leftcol = el("leftcol");
    this.#els.player = el("frame", `<div class="name"></div><div class="bar hp"><i></i><span></span></div><div class="bar mana pmana" style="height:12px"><i></i><span></span></div><div class="bar rp" style="height:12px"><i></i><span></span></div><div class="bar rage" style="height:12px"><i></i><span></span></div><div class="bar penergy" style="height:12px"><i></i><span></span></div><div class="combo"><b></b><b></b><b></b><b></b><b></b></div><div class="runes"></div><div class="bar cast player-cast" style="height:18px" hidden><i></i><span></span></div>`);
    Object.assign(this.#els.player.style, { width: "230px" });
    leftcol.append(this.#els.player);
    // The pet frame (PetFrame.xml: under the player frame; a SecureUnitButton of "pet", whose click targets the pet as a raid row's does).
    this.#els.pet = el("frame pet", `<div class="name"><div class="portrait"></div><span></span></div><div class="bar hp" style="height:12px"><i></i><span></span></div><div class="bar petpower" style="height:10px"><i></i><span></span></div>`);
    this.#els.pet.hidden = true;
    this.#els.pet.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); if (this.#petUnit !== null) this.onMember?.(this.#petUnit); });
    leftcol.append(this.#els.pet);
    this.#els.target = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="bar cast" style="height:14px;visibility:hidden"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.target.style, { left: "262px", top: "14px", width: "230px" });
    // The target's target (TargetofTargetFrame) and the focus (FocusFrame), each clicked to select its unit.
    const small = (left: string, top: string, cast: string): HTMLElement => {
      const frame = el("frame small", `<div class="name"></div><div class="bar enemy" style="height:12px"><i></i><span></span></div>${cast}`);
      Object.assign(frame.style, { left, top });
      frame.hidden = true;
      frame.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); if (frame.dataset.unit) this.onMember?.(Number(frame.dataset.unit)); });
      return frame;
    };
    this.#els.tot = small("504px", "14px", "");
    this.#els.focus = small("504px", "70px", `<div class="bar cast" style="height:12px;visibility:hidden"><i></i><span></span></div>`);
    this.#els.boss = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="bar cast" style="height:14px"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.boss.style, { right: "14px", top: "14px", width: "280px" });
    // The raid rows take clicks (and show the HoTs) only for a human with a bar; a watcher's clicks go to the 3D view.
    this.#els.raid = el(options.bar ? "raid interactive hots-on" : "raid");
    // The row's width follows the spec's raid list (S7c2: the priest's eight; the druid's four HoTs as before: 240 px).
    // A raid list's row has room for one more of the human's own HoTs after it (raidFrames.ts raidAuras), and for the debuffs (auraFrames.ts
    // RAID_DEBUFFS).
    this.#els.raid.style.setProperty("--icons", String(options.bar?.raid ? options.bar.raid.length + 1 : 4));
    this.#els.raid.style.setProperty("--debuffs", "3");
    // The player's buff frame (BuffFrame) and debuffs under it; the aura tooltip.
    this.#els.buffs = el("bufframe", `<div class="fb"></div><div class="fd"></div>`);
    this.#els.tip = el("auratip");
    this.#els.tip.hidden = true;
    this.#els.over = el("over");
    this.#els.over.hidden = true;
    this.#els.big = el("big");
    this.#els.warn = el("warn");
    this.#els.chat = el("chat");
    const corner = el("soundrow");
    const opener = (label: string, open: () => void): void => {
      const button = document.createElement("button");
      button.className = "levels";
      button.type = "button";
      button.textContent = label;
      button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
      button.addEventListener("click", () => { open(); button.blur(); });
      corner.append(button);
    };
    if (options.setup) opener(options.setup.label, options.setup.open);
    if (options.sound) {
      const sound = options.sound;
      const label = document.createElement("label");
      label.className = "sound";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = sound.on;
      box.addEventListener("change", () => sound.set(box.checked));
      // Keys typed while the box has focus belong to the game, not the box.
      box.addEventListener("keydown", (event) => event.preventDefault());
      label.append(box, options.strings.get("ENABLE_SOUND") ?? "ENABLE_SOUND");
      opener(sound.mixer.label, sound.mixer.open);
      corner.append(label);
    }
    const order = this.#els.order = el("order");
    // Its height (one or two lines), for the hint above it.
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => order.parentElement?.style.setProperty("--order", `${order.offsetHeight}px`)).observe(order);
    this.#els.hint = el("hint");
    this.#els.hint.hidden = true;
    if (options.advice) {
      // The assist switch (visual, never chat-only): TRAINING-DESIGN §2.6's three levels.
      const box = document.createElement("div");
      box.className = "assist";
      const levels: [Assist, string][] = [["full", this.#labels.assistFull!], ["hints", this.#labels.assistHints!], ["none", this.#labels.assistNone!]];
      for (const [level, text] of levels) {
        const b = document.createElement("button");
        b.textContent = text;
        b.dataset.level = level;
        b.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
        b.addEventListener("click", () => {
          this.#assist = level;
          try { localStorage.setItem(ASSIST_KEY, level); } catch { /* a blocked store keeps the choice for this page */ }
          for (const other of box.children) (other as HTMLElement).setAttribute("aria-pressed", String((other as HTMLElement).dataset.level === level));
        });
        b.setAttribute("aria-pressed", String(level === this.#assist));
        box.append(b);
      }
      root.append(box);
    }
    this.#els.errors = el("errors");
    // The death dialog's self-resurrection (FrameXML StaticPopup DEATH: button2 USE_SOULSTONE when HasSoulstone()), shown while the
    // dead player keeps a self-resurrection spell (Unit.selfRes, spells/selfRes.ts).
    const selfRes = el("selfres interactive");
    const useStone = document.createElement("button");
    useStone.textContent = errorText(options.strings, "USE_SOULSTONE");
    useStone.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onSelfRes?.(); });
    selfRes.append(useStone);
    selfRes.hidden = true;
    this.#els.selfres = selfRes;
    // The talk before the fight, or the ending, is left out (engine/scene.ts).
    const skip = el("skip interactive");
    const skipButton = document.createElement("button");
    skipButton.textContent = LABELS[options.locale].skipScene!;
    skipButton.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onSkip?.(); });
    skip.append(skipButton);
    skip.hidden = true;
    this.#els.skip = skip;
    // The bite a thirsty vampire has to give (inputs.ts biting): the first button's place while the thirst lasts.
    const bite = el("bite interactive");
    const biteButton = document.createElement("button");
    biteButton.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onAction?.(1); });
    bite.append(biteButton);
    bite.hidden = true;
    this.#els.bite = bite;
    // The portal to step through (inputs.ts portalAhead), with the seconds until it opens.
    const portal = el("selfres interactive");
    const portalButton = document.createElement("button");
    portalButton.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onPortal?.(); });
    portal.append(portalButton);
    portal.hidden = true;
    this.#els.portal = portal;
    // Another's resurrection (FrameXML StaticPopup RESURRECT_NO_SICKNESS: RESURRECT_REQUEST_NO_SICKNESS with the caster's name, ACCEPT and
    // DECLINE), shown while the dead player has the offer (Unit.resRequest, spells/resurrect.ts). Its 60 s timeout is not built.
    const offer = el("offer interactive");
    offer.append(document.createElement("div"));
    for (const [key, accept] of [["ACCEPT", true], ["DECLINE", false]] as const) {
      const button = document.createElement("button");
      button.textContent = errorText(options.strings, key);
      button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onResurrect?.(accept); });
      offer.append(button);
    }
    offer.hidden = true;
    this.#els.offer = offer;
    // The bar (actionBar.ts): the clicked rows above the keyed first, as the client's bottom bars sit over its main bar; twelve buttons a row,
    // as the main bar's, each further row above the last (17 Dec 2026: the full warrior and paladin kits fill two or three).
    const bar = el("actions interactive");
    const rows = document.createElement("div");
    rows.className = "bars";
    bar.append(rows);
    // The pet bar's row, above the others (PetActionBarFrame sits over the main bar), filled while a pet lives (#petBar).
    const petRow = document.createElement("div");
    petRow.className = "row petrow";
    petRow.style.display = "none";
    petRow.addEventListener("contextmenu", (event) => event.preventDefault());
    bar.prepend(petRow);
    this.#els.petRow = petRow;
    // The bar of the creature he drives, in place of the others (BossModule.drive; VehicleMenuBar.lua: ACTIONBUTTON1–6 press its buttons).
    const vehicleRow = document.createElement("div");
    vehicleRow.className = "row vehiclerow";
    vehicleRow.style.display = "none";
    bar.append(vehicleRow);
    this.#els.vehicleRow = vehicleRow;
    for (const spell of options.bar?.spells ?? []) if (!spells.get(spell)) throw new Error(`the action bar's spell ${spell} has no Spell.dbc record`);
    if (options.bar) {
      if (!options.play) throw new Error("the HUD with a bar needs the player's setup (HudOptions.play)");
      this.bars = new Bars(rows, {
        ...options.play, name: (spell) => spells.get(spell)?.name ?? "", icon: (button, spell) => this.#setIcon(button, spell),
        tip: (anchor, spell) => { if (spell === null) this.#els.tip!.hidden = true; else this.#showTip(anchor, spell, true); },
      });
      this.bars.onPress = (slot, button) => this.onSlot?.(slot, button);
    }
    // The bar's height, for what stands above it (--bar): it has one to four rows by class and pet.
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => bar.parentElement?.style.setProperty("--bar", `${bar.offsetHeight}px`)).observe(bar);
    const runes = this.#els.player.querySelector(".runes")!;
    for (let i = 0; i < 6; i++) { const r = document.createElement("div"); r.className = "rune"; r.innerHTML = "<i></i>"; runes.append(r); }
  }

  /** The player's focus (a macro's, or the FOCUSTARGET key's). */
  focus: (() => number | null) | undefined;

  /** A unit's cast on a frame's `.cast` bar: a creature's, or a player's (or a pet's) own. */
  #castOf(world: World, frame: HTMLElement, unit: Unit): void {
    const own = casterState(unit)?.casting, bar = frame.querySelector(".cast") as HTMLElement;
    const now = unit.cast ? { spell: unit.cast.spell, from: unit.cast.started ?? eventsOf(world.events, "cast").findLast((e) => e.unit === unit.id)?.t ?? world.time, to: unit.cast.until }
      : own && own.ends > world.time && own.ends > own.started ? { spell: own.spell, from: own.started, to: own.ends } : null;
    bar.style.visibility = now ? "visible" : "hidden";
    if (!now) return;
    (bar.querySelector("i") as HTMLElement).style.width = `${Math.max(0, Math.min(100, ((world.time - now.from) / Math.max(1, now.to - now.from)) * 100))}%`;
    this.#load([now.spell]);
    bar.querySelector("span")!.textContent = this.#spells.get(now.spell)?.name ?? "";
  }

  /** The small frames beside the target's: his target, and the player's focus. */
  #small(world: World, me: Unit | undefined, frame: HTMLElement, id: number | null): void {
    const unit = id === null ? undefined : world.units[id];
    frame.hidden = !unit || !me;
    if (!unit || !me) return;
    frame.dataset.unit = String(unit.id);
    const name = this.#options.nameOf(unit), text = frame.querySelector(".name")!, health = frame.querySelector(".bar") as HTMLElement, friendly = isValidAssistTarget(world, me, unit);
    if (text.textContent !== name) text.textContent = name;
    health.classList.toggle("hp", friendly);
    health.classList.toggle("enemy", !friendly);
    (health.querySelector("i") as HTMLElement).style.width = `${(unit.hp / unit.maxHp) * 100}%`;
    health.querySelector("span")!.textContent = `${((unit.hp / unit.maxHp) * 100).toFixed(0)} %`;
    if (frame.querySelector(".cast")) this.#castOf(world, frame, unit);
  }

  /** The unit under the pointer in the world, named in the corner as the client's tooltip does. */
  hover(world: World, unit: Unit | undefined): void {
    const el = this.#els.over!;
    el.hidden = !unit;
    if (!unit) return;
    const text = `${this.#options.nameOf(unit)}${unit.alive ? `  ${((unit.hp / unit.maxHp) * 100).toFixed(0)} %` : ""}`;
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle("foe", isAttackable(world, unit));
  }

  /** The client's error line (UIErrorsFrame): the text of a GlobalStrings key, the newest on top; a missing key is an error. */
  error(key: string, now: number): void {
    const div = document.createElement("div");
    div.textContent = errorText(this.#options.strings, key);
    this.#els.errors!.prepend(div);
    this.#errors.unshift({ el: div, until: now + ERROR_LINE.duration });
    for (const old of this.#errors.splice(ERROR_LINE.lines)) old.el.remove();
  }

  /** A server text with its colours and textures (markup.ts). */
  #say(line: HTMLElement, text: string): void {
    for (const part of textParts(text)) {
      const el = document.createElement("icon" in part ? "img" : "span");
      if ("icon" in part) {
        el.style.cssText = `height: ${part.height || 16}px; vertical-align: middle;`;
        void this.#options.iconUrl(part.icon).then((url) => { if (url) (el as HTMLImageElement).src = url; });
      } else {
        el.textContent = part.text;
        if (part.color) el.style.color = part.color;
      }
      line.append(el);
    }
  }

  #setIcon(el: HTMLElement, spell: number): void {
    const icon = this.#options.spells.get(spell)?.icon;
    if (!icon) return;
    let url = this.#iconCache.get(icon);
    if (!url) { url = this.#options.iconUrl(icon); this.#iconCache.set(icon, url); }
    void url.then((u) => { if (u) el.style.backgroundImage = `url(${u})`; });
  }

  /** The client's record of a spell: undefined while not loaded (asked for once), null when the client's Spell.dbc has none. */
  #record(spell: number): ClientSpell | null | undefined {
    const info = this.#spells.get(spell);
    if (info?.record) return info.record;
    if (this.#absent.has(spell)) return null;
    this.#load([spell]);
    return undefined;
  }

  #load(ids: readonly number[]): void {
    const fetch = this.#options.fetchSpells;
    const want = ids.filter((id) => !this.#loading.has(id) && !this.#absent.has(id) && !this.#spells.get(id)?.record);
    if (!want.length) return;
    if (!fetch) { for (const id of want) this.#absent.add(id); return; }
    for (const id of want) this.#loading.add(id);
    void fetch(want).then((records) => {
      for (const r of records) this.#spells.set(r.id, { name: r.name, icon: r.icon || undefined, record: r });
      for (const id of want) { this.#loading.delete(id); if (!records.some((r) => r.id === id)) this.#absent.add(id); }
    }, (error: unknown) => { for (const id of want) this.#loading.delete(id); console.warn("[training] spell records", error); });
  }

  #buttons: ButtonState[] | null = null;
  /** One of the player's spells as its button showed it last, for the WeakAuras; null for a spell he does not have. */
  buttonOf(spell: number): ButtonState | null { const i = this.#bar?.spells.indexOf(spell) ?? -1; return i < 0 ? null : this.#buttons?.[i] ?? null; }
  /** A unit's auras as the client shows them, for the WeakAuras. */
  aurasOf(unit: Unit): UnitAuras { return this.#unitAuras(unit); }
  #unitAuras(unit: Unit): UnitAuras { return unitAuras(unit, (spell) => this.#record(spell)); }

  /**
   * An aura's button, kept while its key (its slot: the spell and its caster) stays: the icon when its record is there, the tooltip on hover
   * (GameTooltip:SetUnitAura: the name, then the AuraDescription filled as world/SpellText.ts fills a description).
   */
  #button(box: HTMLElement, i: number, key: string, spell: number, cls: string, html: string): HTMLElement {
    let el = box.children[i] as HTMLElement | undefined;
    if (!el || el.dataset.key !== key) {
      const fresh = document.createElement("div");
      fresh.className = cls;
      fresh.dataset.key = key;
      fresh.dataset.spell = String(spell);
      fresh.innerHTML = html;
      fresh.addEventListener("mouseenter", () => this.#showTip(fresh, spell));
      fresh.addEventListener("mouseleave", () => { this.#els.tip!.hidden = true; });
      if (el) el.replaceWith(fresh); else box.append(fresh);
      el = fresh;
    }
    if (el.dataset.icon !== "1" && this.#spells.get(spell)?.icon) { this.#setIcon(el, spell); el.dataset.icon = "1"; }
    return el;
  }

  #trim(box: HTMLElement, n: number): void { while (box.childElementCount > n) box.lastElementChild!.remove(); }

  /** The tooltip of an aura, or of a spell on the bars (`ability`: its own description, over the button). */
  #showTip(anchor: HTMLElement, spell: number, ability = false): void {
    const record = this.#record(spell);
    const tip = this.#els.tip!;
    if (!record) { tip.hidden = true; return; }
    const strings = this.#options.strings;
    const me = this.#me;
    const gender = me?.cls ? (lookFor(me.name, me.cls).female ? 1 : 0) : 0;
    const text = spellDescription(ability ? record : { ...record, text: { ...record.text, description: record.text.auraDescription ?? "" } }, {
      spell: (id) => { const r = this.#record(id); return r ?? undefined; },
      text: (name) => strings.get(name),
      format: (pattern, ...args) => clientFormat(pattern, ...args),
      player: { gender },
      home: () => undefined,
    });
    tip.innerHTML = "";
    const name = document.createElement("b");
    name.textContent = record.name;
    tip.append(name);
    if (text) { const d = document.createElement("div"); d.textContent = text; tip.append(d); }
    tip.hidden = false;
    // ANCHOR_BOTTOMLEFT (AuraButtonTemplate's OnEnter): the tooltip's top right at the button's bottom left, kept on the screen.
    const r = anchor.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, ability ? r.right : r.left - w))}px`;
    tip.style.top = `${Math.max(4, Math.min(window.innerHeight - h - 4, ability ? r.top - h - 4 : r.bottom))}px`;
  }

  #me: Unit | undefined;

  /**
   * The player's buff frame (BuffFrame_Update, AuraButton_Update): his HELPFUL auras from the top right, BUFFS_PER_ROW a row, then his HARMFUL
   * ones under them (DebuffButton_UpdateAnchors: the first at 2 × BUFF_ROW_SPACING + the button's height under the first row while there are
   * fewer than two rows, else rows × (spacing + height)), each with its count above 1, its time (SecondsToTimeAbbrev; white under 60 s), the
   * flash under 31 s, a debuff's border by its dispel type; a right click on a buff cancels it (BuffButton_OnClick).
   */
  #buffsPerRow = BUFFS_PER_ROW;
  #buffFrame(me: Unit | undefined, time: number, now: number): void {
    const frame = this.#els.buffs!;
    frame.hidden = !me;
    if (!me) return;
    const { buffs, debuffs } = this.#unitAuras(me);
    const [fb, fd] = [frame.children[0] as HTMLElement, frame.children[1] as HTMLElement];
    const strings = this.#options.strings;
    const draw = (box: HTMLElement, list: readonly ShownAura[], max: number, helpful: boolean) => {
      const shown = list.slice(0, max);
      this.#trim(box, shown.length);
      shown.forEach((aura, i) => {
        const el = this.#button(box, i, `${aura.spell}:${aura.source}`, aura.spell, helpful ? "buff" : "buff debuff", "<b></b><span></span>");
        if (helpful && !el.dataset.cancel) {
          el.dataset.cancel = "1";
          el.addEventListener("contextmenu", (event) => event.preventDefault());
          el.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
          el.addEventListener("mouseup", (event) => { if (event.button === 2) this.onCancelAura?.(aura.spell); });
        }
        if (!helpful) el.style.setProperty("--border", debuffColor(aura.dispel));
        (el.querySelector("b") as HTMLElement).textContent = aura.count > 1 ? String(aura.count) : "";
        const span = el.querySelector("span") as HTMLElement;
        const left = aura.until === null ? null : Math.max(0, (aura.until - time) / 1000);
        span.textContent = left === null ? "" : timeAbbrev(strings, left);
        span.style.color = left !== null && left < BUFF_DURATION_WARNING_TIME ? "#fff" : "rgb(255,209,0)";
        el.style.opacity = left !== null && left < BUFF_WARNING_TIME ? String(buffFlashAlpha(now)) : "1";
      });
    };
    draw(fb, buffs, BUFF_MAX_DISPLAY, true);
    draw(fd, debuffs, DEBUFF_MAX_DISPLAY, false);
    fb.style.top = "0px";
    // [I] In a narrow window fewer stand in a row: they end before the target's frame (262 + 230 px and a gap; the frame's own right is 326 px).
    const perRow = Math.max(3, Math.min(BUFFS_PER_ROW, Math.floor((window.innerWidth - 326 - 500 + 5) / 35)));
    if (perRow !== this.#buffsPerRow) { this.#buffsPerRow = perRow; frame.style.width = `${perRow * 30 + (perRow - 1) * 5}px`; }
    const rows = Math.ceil(Math.min(buffs.length, BUFF_MAX_DISPLAY) / perRow);
    fd.style.top = `${30 + (rows < 2 ? 2 * 15 + 30 : rows * (15 + 30))}px`;
  }

  /**
   * A target's auras (TargetFrame_UpdateAuras): its buffs (MAX_TARGET_BUFFS) and debuffs (MAX_TARGET_DEBUFFS), the buffs first on a friend or a
   * unit without debuffs, the debuffs first on an enemy; LARGE_AURA_SIZE for the player's (or his pet's) own (a buff only when the unit is not
   * the player), SMALL_AURA_SIZE else; the count above 1, the cooldown sweep, a debuff's border by its dispel type; the seconds under 60 s
   * (S3c2's reading, beside the sweep).
   */
  #targetAuras(world: World, frame: HTMLElement, unit: Unit, me: Unit | undefined, friendly: boolean): void {
    const time = world.time;
    const row = frame.querySelector(".auras") as HTMLElement;
    if (row.childElementCount !== 2) row.innerHTML = `<div class="ab"></div><div class="ad"></div>`;
    const [ab, ad] = [row.children[0] as HTMLElement, row.children[1] as HTMLElement];
    const { buffs, debuffs } = this.#unitAuras(unit);
    const own = (source: number | null) => me !== undefined && source !== null && (source === me.id || world.units[source]?.owner === me.id);
    ab.style.order = friendly || debuffs.length === 0 ? "0" : "1";
    ad.style.order = friendly || debuffs.length === 0 ? "1" : "0";
    const draw = (box: HTMLElement, list: readonly ShownAura[], max: number, helpful: boolean) => {
      const shown = list.slice(0, max);
      this.#trim(box, shown.length);
      shown.forEach((aura, i) => {
        const large = own(aura.source) && (!helpful || unit.id !== me?.id);
        const el = this.#button(box, i, `${aura.spell}:${aura.source}`, aura.spell, "aura", `<i class="sweep"></i><b></b><span></span>`);
        el.className = `aura ${large ? "large" : "small"}${helpful ? "" : " debuff"}`;
        if (!helpful) el.style.setProperty("--border", debuffColor(aura.dispel));
        const left = aura.until === null ? null : aura.until - time;
        (el.querySelector(".sweep") as HTMLElement).style.setProperty("--elapsed", `${left !== null && aura.total ? Math.max(0, Math.min(1, 1 - left / aura.total)) * 360 : 0}deg`);
        (el.querySelector("span") as HTMLElement).textContent = left !== null && left < 60000 ? String(Math.ceil(left / 1000)) : "";
        (el.querySelector("b") as HTMLElement).textContent = aura.count > 1 ? String(aura.count) : "";
      });
    };
    draw(ab, buffs, MAX_TARGET_BUFFS, true);
    draw(ad, debuffs, MAX_TARGET_DEBUFFS, false);
  }

  /** A raid row's debuffs (auraFrames.ts raidDebuffs): the dispellable by the human highlighted, and the row framed in the first one's colour. */
  #raidDebuffs(row: HTMLElement, world: World, member: Unit): void {
    let box = row.querySelector(".debuffs") as HTMLElement | null;
    if (!box) { box = document.createElement("div"); box.className = "debuffs"; row.append(box); }
    const list = raidDebuffs(world, this.#unitAuras(member).debuffs, this.#dispels);
    this.#trim(box, list.length);
    list.forEach((d, i) => {
      const el = this.#button(box, i, `${d.spell}:${d.source}`, d.spell, "rdebuff", "");
      el.classList.toggle("mine", d.mine);
      el.style.setProperty("--border", debuffColor(d.dispel));
    });
    const first = list.find((d) => d.mine);
    row.classList.toggle("dispel", first !== undefined);
    if (first) row.style.setProperty("--dispel", debuffColor(first.dispel));
  }

  /** The button lights up when pressed (also when the press was refused). */
  pressed(n: number, now: number): void { this.#flash.set(n, now + 150); }
  /** The key of the main bar's button (0-based), as the vehicle's bar shows it. */
  #keyOfButton(i: number): string { const key = keysOf(this.#options.play?.setup.keys ?? DEFAULT_KEYS, slotCommand(i))[0]; return key ? shortKey(key) : ""; }

  update(world: World, me: Unit | undefined, now: number): void {
    const boss = (me && bossFor(world, me)) ?? bossUnit(world)!;
    const bar = (frame: HTMLElement, selector: string, value: number, max: number, text: string) => {
      const b = frame.querySelector(selector) as HTMLElement;
      (b.firstElementChild as HTMLElement).style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
      const span = b.querySelector("span");
      if (span) span.textContent = text;
    };
    // A unit's mana under its health, only for a unit that has some (Unit.power: her Mana Barrier). A player's Unit.power is the
    // power of his runner state's type (a DK's runic power): shown only for a mana user.
    const mana = (frame: HTMLElement, unit: Unit) => {
      const el = frame.querySelector(".mana") as HTMLElement;
      el.classList.toggle("energy", unit.kind !== "player" && unitDef(world, unit)?.power === "energy");
      const has = unit.power !== undefined && (unit.kind !== "player" || casterState(unit)?.powerType === POWER.MANA);
      el.style.display = has ? "" : "none";
      if (!has || unit.power === undefined) return;
      const max = unit.maxPower ?? unit.power;
      bar(frame, ".mana", unit.power, max, `${max > 0 ? ((unit.power / max) * 100).toFixed(1) : "0"} %`);
    };
    const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1000)}k` : `${Math.round(n)}`);

    // The player.
    this.#els.skip!.hidden = !skippable(world);
    const player = this.#els.player!;
    player.hidden = !me;
    this.#me = me;
    this.#buffFrame(me, world.time, now);
    if (me) {
      (player.querySelector(".name") as HTMLElement).innerHTML = `<span style="color:${CLASS_COLOR[me.cls ?? ""]}">${me.name}</span><span>${fmt(me.hp)}</span>`;
      bar(player, ".hp", me.hp, me.maxHp, `${Math.round((me.hp / me.maxHp) * 100)} %`);
      this.#els.selfres!.hidden = me.alive || me.selfRes === undefined;
      const vehicle = drivenBy(world, me);
      const ahead = vehicle ? null : portalAhead(world, me), use = !vehicle && usable(world, me) ? bossOf(world.boss!).use! : null;
      this.#els.portal!.hidden = !ahead && !use;
      if (use) {
        const text = `[F] ${use.name[this.#options.locale]}`, button = this.#els.portal!.querySelector("button")!;
        if (button.textContent !== text) button.textContent = text;
      } else if (ahead) {
        const spell = this.#spells.get(bossOf(world.boss!).portals!.spell)?.name, wait = Math.ceil((ahead.opens - world.time) / 1000);
        if (spell === undefined) throw new Error("the portal's Spell.dbc record is not loaded (its module's show.hud)");
        const text = `[F] ${spell}${wait > 0 ? ` (${wait})` : ""}`, button = this.#els.portal!.querySelector("button")!;
        if (button.textContent !== text) button.textContent = text;
      }
      const bites = biting(world, me);
      this.#els.bite!.hidden = !bites;
      if (bites) {
        const spell = this.#spells.get(bossOf(world.boss!).bites!.spell)?.name, whom = world.run?.orders[me.id]?.bite;
        if (spell === undefined) throw new Error("the bite's Spell.dbc record is not loaded (its module's show.hud)");
        // Whom the plan has him bite: click that raid frame, go there, press 1.
        const text = `[1] ${spell}${whom === undefined ? "" : `: ${world.units[whom]!.name}`}`, button = this.#els.bite!.querySelector("button")!;
        if (button.textContent !== text) button.textContent = text;
      }
      this.#els.offer!.hidden = me.alive || me.resRequest === undefined;
      if (me.resRequest && !me.alive) {
        const text = errorText(this.#options.strings, "RESURRECT_REQUEST_NO_SICKNESS").replace("%s", world.units[me.resRequest.by]?.name ?? "");
        const words = this.#els.offer!.querySelector("div")!;
        if (words.textContent !== text) words.textContent = text;
      }
      // The DEATH popup's OnShow sets button2 to HasSoulstone()'s text (StaticPopup.lua), which is the self-resurrection spell's Spell.dbc name
      // (lua HasSoulstone 0x51acd0: PLAYER_SELF_RES_SPELL's record read by 0x4cfd20, its name at record offset 0x220, field 136): "Use
      // Soulstone" for 47882, "Reincarnation" for 21169 (17 Dec 2026). hudSpells loads both.
      if (me.selfRes !== undefined && !me.alive) {
        const name = this.#spells.get(me.selfRes)?.name;
        if (name === undefined) throw new Error(`the self-resurrection spell ${me.selfRes}'s Spell.dbc record is not loaded (actionBar.ts hudSpells)`);
        const button = this.#els.selfres!.querySelector("button")!;
        if (button.textContent !== name) button.textContent = name;
      }
      // A character without a kit (scenario.ts) has no runner state: no power, runes or bar to show. The power from the caster's
      // part (casterView without spells); the buttons each at the target its press would take (actionBar.ts buttonStates).
      const state = casterState(me);
      const cast = state?.casting;
      const active = cast && cast.ends > world.time && cast.ends > cast.started;
      (player.querySelector(".player-cast") as HTMLElement).hidden = !active;
      if (active) {
        const progress = cast.channel === "casting" ? cast.ends - world.time : world.time - cast.started;
        bar(player, ".player-cast", progress, cast.ends - cast.started, this.#spells.get(cast.spell)?.name ?? "");
      }
      const view = state ? casterView(world, me, me.target, world.time, []) : null;
      this.#power(player, view, bar);
      this.#buttons = state && this.#bar ? buttonStates(world, me, this.#bar, world.time) : null;
      this.bars?.update(me, this.#buttons, state?.client.targeting ?? null, now);
      document.body.classList.toggle("targeting", (state?.client.targeting ?? null) !== null);
      // The player's order from the plan: where to stand, and the owner's note.
      const order = world.run?.orders[me.id];
      const order_ = this.#els.order!;
      order_.hidden = !order;
      if (order && !vehicle) {
        const off = dist(me.pos, order.spot);
        const words = order.rule
          ? world.playbook?.mechanics?.find((m) => m.id === order.rule)?.notes
          : world.playbook?.phases.find((p) => p.id === order.stage)?.places[order.slot]?.notes;
        const wanted = bossOf(world.boss!).use;
        const drunk = me.auras.some((a) => bossOf(world.boss!).clickedOff?.includes(a.spell));
        const note = drunk ? this.#labels.clickOff : wanted?.wanted(world, me) ? wanted.name[this.#options.locale] : words?.[this.#options.locale] ?? "";
        order_.textContent = `${this.#labels.yourSpot}: ${off <= order.leash ? this.#labels.onSpot : `${off.toFixed(0)} ${this.#labels.away}`}${note ? ` — ${note}` : ""}`;
      }
    }

    this.#pet(world, me, now);
    if (me) player.dataset.unit = String(me.id);
    const pet = this.#els.pet!;
    if (this.#petUnit === null) delete pet.dataset.unit; else pet.dataset.unit = String(this.#petUnit);
    this.#small(world, me, this.#els.focus!, this.focus?.() ?? null);
    const aim = me && me.target !== null ? world.units[me.target] : undefined;
    this.#small(world, me, this.#els.tot!, aim?.target ?? null);

    // The target.
    const targetUnit = me && me.target !== null ? world.units[me.target] : undefined;
    const target = this.#els.target!;
    target.hidden = !targetUnit;
    if (targetUnit) {
      (target.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(targetUnit)}</span><span>${fmt(targetUnit.hp)}</span>`;
      // A friendly target (UnitCanAssist, 0x7293d0: the engine's isValidAssistTarget) has the green health bar, an enemy the red.
      const health = target.querySelector(".bar") as HTMLElement;
      const friendly = isValidAssistTarget(world, me!, targetUnit);
      this.#targetAuras(world, target, targetUnit, me, friendly);
      health.classList.toggle("hp", friendly);
      health.classList.toggle("enemy", !friendly);
      bar(target, ".bar", targetUnit.hp, targetUnit.maxHp, `${((targetUnit.hp / targetUnit.maxHp) * 100).toFixed(0)} %`);
      mana(target, targetUnit);
      target.dataset.unit = String(targetUnit.id);
      this.#castOf(world, target, targetUnit);
    }

    // The boss and his cast.
    const bossFrame = this.#els.boss!;
    const victim = boss.target === null ? undefined : world.units[boss.target], bossTarget = victim ? this.#options.nameOf(victim) : "";
    (bossFrame.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(boss)}</span><span style="opacity:.8">${bossTarget}</span>`;
    this.#targetAuras(world, bossFrame, boss, me, false);
    bar(bossFrame, ".enemy", boss.hp, boss.maxHp, `${((boss.hp / boss.maxHp) * 100).toFixed(1)} %`);
    mana(bossFrame, boss);
    const cast = boss.cast;
    const castBar = bossFrame.querySelector(".cast") as HTMLElement;
    castBar.style.visibility = cast ? "visible" : "hidden";
    if (cast) {
      const total = eventsOf(world.events, "cast").findLast?.((e) => e.unit === boss.id)?.ms ?? 3000;
      bar(bossFrame, ".cast", total - (cast.until - world.time), total, this.#spells.get(cast.spell)?.name ?? "");
    }

    // The raid.
    const raid = this.#els.raid!;
    const members = inWorld(world).filter((u) => u.kind === "player");
    if (raid.childElementCount !== members.length || members.some((m, i) => (raid.children[i] as HTMLElement).dataset.unit !== String(m.id))) {
      raid.innerHTML = "";
      for (const m of members) {
        const e = document.createElement("div");
        e.className = "member";
        e.dataset.unit = String(m.id);
        e.innerHTML = `<i style="background:${CLASS_COLOR[m.cls ?? ""]}"></i><span><b></b><em></em></span><div class="hots"></div>`;
        // A raid frame's click (SecureTemplates.lua SECURE_ACTIONS.target): TargetUnit, or SpellTargetUnit in targeting mode (inputs.ts).
        if (this.#bar) e.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onMember?.(m.id); });
        raid.append(e);
      }
    }
    members.forEach((m, i) => {
      const e = raid.children[i] as HTMLElement;
      e.classList.toggle("selected", me?.target === m.id);
      if (me && this.#bar) {
        this.#hots(e.querySelector(".hots") as HTMLElement, raidAuras(m, me.id, world.time, this.#bar, this.#fight ??= new Set(Object.values(bossOf(world.boss!).spells))));
        this.#raidDebuffs(e, world, m);
      }
      (e.firstElementChild as HTMLElement).style.width = `${(m.hp / m.maxHp) * 100}%`;
      (e.querySelector("b") as HTMLElement).textContent = m.name + (m.id === me?.id ? " ★" : "");
      (e.querySelector("em") as HTMLElement).textContent = m.alive ? `${Math.round((m.hp / m.maxHp) * 100)}%` : "†";
      e.classList.toggle("dead", !m.alive);
      e.classList.toggle("aggro", boss.target === m.id);
      // Impaled: the spike's mark on the member (69065, its icon from Spell.dbc).
      const impaled = m.auras.some((a) => a.spell === 69065);
      let mark = e.querySelector(".mark") as HTMLElement | null;
      if (impaled && !mark) { mark = document.createElement("div"); mark.className = "mark"; e.append(mark); this.#setIcon(mark, 69065); }
      if (!impaled && mark) mark.remove();
    });

    // The countdown, then the boss's casts as warnings (the spell's own name, as the raid warning).
    const run = world.run;
    const big = this.#els.big!;
    big.textContent = run?.counting && run.announced > 0 ? String(run.announced) : "";
    const casts = eventsOf(world.events, "cast");
    const latest = casts.at(-1);
    if (latest && latest.t !== this.#lastWarning && latest.unit === boss.id && this.#options.castWarnings?.() !== false) {
      this.#lastWarning = latest.t;
      this.#els.warn!.textContent = this.#spells.get(latest.spell)?.name ?? "";
      this.#warningUntil = now + 3000;
    }
    if (now > this.#warningUntil) this.#els.warn!.textContent = "";

    // The boss's yells and emotes as the client shows them ("%s schreit: ...", GlobalStrings), with the
    // voice when sound is on; a group's variant by the event's time (the stream stays the source).
    const events = world.events;
    for (; this.#seenEvents < events.length; this.#seenEvents++) {
      const event = events[this.#seenEvents]!;
      // The server's refusal of the player's cast (SMSG_CAST_FAILED), shown as the client words it.
      if (event.e === "castFailed" && event.unit === me?.id) { this.error(serverError(event.reason, event.spell, event.result), now); continue; }
      if (event.e !== "say") continue;
      const speaking = world.units[event.unit];
      const entry = speaking && this.#options.entryOf(speaking);
      const group = this.#options.texts.filter((t) => t.creature === entry && t.group === event.text);
      if (!group.length) continue;
      const text = group[Math.floor(event.t / 50) % group.length]!;
      // Every text has both languages (checked when the page loads them): never the other one.
      const line = text[this.#options.locale];
      const speaker = text.speaker?.[this.#options.locale] ?? this.#options.nameOf(world.units[event.unit]!);
      const div = document.createElement("div");
      if (text.type === 41 || text.type === 16) { div.className = "emote"; this.#say(div, line.replace("%s", speaker)); }
      else { div.className = "yell"; this.#say(div, (this.#options.strings.get(text.type === 14 ? "CHAT_MONSTER_YELL_GET" : "CHAT_MONSTER_SAY_GET") ?? "%s: ").replace("%s", speaker) + line); }
      this.#els.chat!.append(div);
      this.#chat.push({ el: div, until: now + 6000 });
      if (text.sound) this.#options.voice?.(text.sound);
    }
    for (const line of this.#chat) if (now > line.until) { line.el.style.opacity = "0"; if (now > line.until + 700) line.el.remove(); }
    this.#chat = this.#chat.filter((line) => now <= line.until + 700);
    for (const line of this.#errors) if (now > line.until) { line.el.style.opacity = "0"; if (now > line.until + 700) line.el.remove(); }
    this.#errors = this.#errors.filter((line) => now <= line.until + 700);
    if (me) this.#advise(world, me);
    this.#vehicle(world, me, now);
  }

  /**
   * The combo trainer's hint (T1): the advised button glows (next's while locked, now's when free), an off-GCD spell castable during the
   * GCD pulses [Fable, 7 Dec 2026, Q6]; the advised target's frame glows (a raid row for a member to heal, shield or cure and the main
   * tank, a pet's by its owner's row; the player frame for himself; the target frame for his aim); the line at level "full".
   */
  #advise(world: World, me: Unit): void {
    const options = this.#options.advice;
    const advice = this.#assist === "none" || !options ? null : (me.ai.advice as Advice | null | undefined) ?? null;
    const shown = advice ? shownDecision(advice) : null;
    const offGcd = advice?.locked && advice.now?.intent ? advice.now : null;
    this.bars?.advise(shown?.intent?.spell, offGcd?.intent?.spell);
    const kind = shown?.entry ? options!.rotation.entries.find((e) => e.id === shown.entry)?.target ?? null : null;
    const target = shown?.intent?.target ?? null;
    const unit = target === null ? undefined : world.units[target];
    const rowOf = unit?.kind === "pet" && unit.owner !== undefined ? unit.owner : target;
    const onRow = kind === "heal" || kind === "beaconed" || kind === "shield" || kind === "cure" || kind === "mainTank";
    for (const row of this.#els.raid!.children) (row as HTMLElement).classList.toggle("advised", onRow && (row as HTMLElement).dataset.unit === String(rowOf));
    this.#els.player!.classList.toggle("advised", kind === "self");
    this.#els.target!.classList.toggle("advised", kind === "aim");
    const hint = this.#els.hint!;
    hint.hidden = !advice || this.#assist !== "full";
    if (hint.hidden || !advice) return;
    const l = TACTICS_LABELS[this.#options.locale];
    const spellName = (id: number) => { const s = this.#spells.get(id); if (!s) throw new Error(`the hint names spell ${id}, whose Spell.dbc record is not loaded (actionBar.ts hudSpells)`); return s.name; };
    const line = hintLine(l, HINT_WORDS[this.#options.locale], advice, options!.rotation, { spell: spellName, unit: (id) => this.#options.nameOf(world.units[id]!) });
    hint.textContent = line.text;
    const notes = line.entry ? options!.notes.get(line.entry)?.[this.#options.locale] : undefined;
    hint.title = notes ? fillNames(notes, { spell: spellName, creature: (entry) => { throw new Error(`a rotation note names creature ${entry}: not built`); } }) : "";
  }

  /** Whether the player wants hints (the marks on the floor follow it). */
  get guided(): boolean { return this.#assist !== "none"; }

  /**
   * At the controls of a creature of the fight (inputs.ts drivenBy): its buttons in place of his bars (BonusActionBarFrame's in VehicleMenuBar.lua),
   * its name, health and power in his frame (PlayerFrame_ToVehicleArt, PlayerFrame.lua), and in the order's line what the bot at its controls would
   * do now, as the hints' switch allows.
   */
  #vehicle(world: World, me: Unit | undefined, now: number): void {
    const vehicle = me ? drivenBy(world, me) : null, row = this.#els.vehicleRow!;
    row.parentElement!.classList.toggle("driving", vehicle !== null);
    row.style.display = vehicle ? "" : "none";
    if (!vehicle) return;
    const drive = bossOf(world.boss!).drive!, locale = this.#options.locale;
    if (row.childElementCount !== drive.spells.length) {
      row.innerHTML = "";
      drive.spells.forEach((spell, i) => {
        const button = document.createElement("div");
        button.className = "action";
        button.innerHTML = `<div class="cd"></div><div class="key">${this.#keyOfButton(i)}</div><div class="left"></div>`;
        button.title = this.#spells.get(spell)?.name ?? "";
        this.#setIcon(button, spell);
        button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onAction?.(i + 1); });
        row.append(button);
      });
    }
    const advice = this.guided ? drive.advice(world, vehicle) : null;
    drive.spells.forEach((spell, i) => {
      const button = row.children[i] as HTMLElement, state = drive.button(world, vehicle, spell), far = state.refused === "SPELL_FAILED_OUT_OF_RANGE";
      (button.querySelector(".cd") as HTMLElement).style.setProperty("--cd", `${(state.left / state.total) * 360}deg`);
      button.classList.toggle("unusable", state.refused !== null && !far);
      button.classList.toggle("far", far);
      button.classList.toggle("advised", advice?.spell === spell);
      button.classList.toggle("flash", (this.#flash.get(i + 1) ?? 0) > now);
    });
    const player = this.#els.player!, fill = (selector: string, value: number, max: number, text: string) => {
      const bar = player.querySelector(selector) as HTMLElement;
      bar.style.display = "";
      (bar.firstElementChild as HTMLElement).style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
      bar.querySelector("span")!.textContent = text;
    };
    for (const own of [".rp", ".runes", ".pmana", ".rage", ".combo"]) (player.querySelector(own) as HTMLElement).style.display = "none";
    (player.querySelector(".name > span") as HTMLElement).textContent = this.#options.nameOf(vehicle);
    (player.querySelector(".name > span + span") as HTMLElement).textContent = `${Math.round(vehicle.hp / 1000)}k`;
    fill(".hp", vehicle.hp, vehicle.maxHp, `${Math.round((vehicle.hp / vehicle.maxHp) * 100)} %`);
    fill(".penergy", vehicle.power ?? 0, vehicle.maxPower ?? 0, `${vehicle.power ?? 0} / ${vehicle.maxPower ?? 0}`);
    this.#els.hint!.hidden = true;
    const line = this.#els.order!;
    line.hidden = !advice || this.#assist !== "full";
    if (line.hidden || !advice) return;
    const whom = advice.target === null ? undefined : world.units[advice.target], off = advice.at ? dist(vehicle.pos, advice.at) : 0;
    const text = `[${drive.spells.indexOf(advice.spell) + 1}] ${this.#spells.get(advice.spell)?.name ?? ""}${whom ? `: ${this.#options.nameOf(whom)}` : ""}${off > 2.5 ? ` — ${off.toFixed(0)} ${LABELS[locale].yards}` : ""}`;
    if (line.textContent !== text) line.textContent = text;
  }

  /**
   * The human's pet (petBar.ts): its frame (petFrameOf: the family's name and icon from CreatureFamily.dbc, health, power in its type's
   * PowerBarColor) and its bar (petBarOf, petButtonStates), both hidden without a live pet. The raid list moves below the frames' column
   * while the pet frame shows.
   */
  #pet(world: World, me: Unit | undefined, now: number): void {
    const frame = this.#els.pet!, row = this.#els.petRow!;
    const view = me && this.#bar ? petFrameOf(world, me) : null;
    const options = this.#options.pet;
    if (view && !options) throw new Error("the HUD shows a pet without its textures and family names (HudOptions.pet)");
    frame.hidden = !view;
    this.#petUnit = view?.unit ?? null;
    const raid = this.#els.raid!;
    if (!view || !options) {
      raid.style.top = "";
    } else {
      const family = options.family(view.family, view.entry);
      const name = frame.querySelector(".name > span") as HTMLElement;
      if (name.textContent !== family.name) name.textContent = family.name;
      const portrait = frame.querySelector(".portrait") as HTMLElement;
      if (family.icon && portrait.dataset.icon !== family.icon) {
        portrait.dataset.icon = family.icon;
        void this.#options.iconUrl(family.icon).then((url) => { if (url) portrait.style.backgroundImage = `url(${url})`; });
      }
      const fill = (selector: string, value: number, max: number, text: string) => {
        const b = frame.querySelector(selector) as HTMLElement;
        (b.firstElementChild as HTMLElement).style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
        (b.querySelector("span") as HTMLElement).textContent = text;
      };
      fill(".hp", view.hp, view.maxHp, `${Math.round((view.hp / view.maxHp) * 100)} %`);
      const power = frame.querySelector(".petpower") as HTMLElement;
      power.style.display = view.maxPower > 0 ? "" : "none";
      power.classList.toggle("focus", view.powerType === POWER.FOCUS);
      power.classList.toggle("energypet", view.powerType === POWER.ENERGY);
      power.classList.toggle("manapet", view.powerType !== POWER.FOCUS && view.powerType !== POWER.ENERGY);
      if (view.maxPower > 0) fill(".petpower", view.power, view.maxPower, `${Math.floor(view.power)} / ${Math.floor(view.maxPower)}`);
      // The pet frame's column grows under the player frame: the raid list starts below it.
      const column = frame.parentElement!;
      raid.style.top = `${Math.max(170, column.offsetTop + column.offsetHeight + 10)}px`;
    }
    const buttons = me && this.#bar ? petBarOf(world, me) : null;
    const key = buttons ? JSON.stringify(buttons) : "";
    if (key !== this.#petButtons.key) {
      row.innerHTML = "";
      const els = (buttons ?? []).map((button) => this.#petButton(button));
      row.append(...els);
      this.#petButtons = { key, buttons: buttons ?? [], els };
    }
    row.style.display = buttons ? "" : "none";
    if (!buttons || !me) return;
    petButtonStates(world, me, buttons, world.time).forEach((state, i) => {
      const el = this.#petButtons.els[i]!;
      (el.querySelector(".cd") as HTMLElement).style.setProperty("--cd", `${state.left > 0 ? (state.left / state.total) * 360 : 0}deg`);
      (el.querySelector(".left") as HTMLElement).textContent = state.left > 1500 ? `${Math.ceil(state.left / 1000)}` : "";
      el.classList.toggle("unusable", state.unusable);
      el.classList.toggle("far", state.far);
      el.classList.toggle("checked", state.checked);
      el.classList.toggle("flashing", state.flash);
      el.classList.toggle("castable", state.autocastAllowed);
      el.classList.toggle("autocast", state.autocast);
      el.classList.toggle("flash", (this.#flash.get(-1 - i) ?? 0) > now);
    });
  }

  /**
   * A pet bar button: a spell's name and icon from Spell.dbc, a command's or react state's from its globals (petBar.ts PET_NAME_KEY in
   * GlobalStrings, PET_TEXTURE_KEY in PetActionBarFrame.lua). A left click is CastPetAction, another TogglePetAutocast (PetActionButton_OnClick).
   */
  #petButton(button: PetButton): HTMLElement {
    const el = document.createElement("div");
    el.className = "action petaction";
    el.innerHTML = `<div class="cd"></div><div class="left"></div>`;
    if (button.kind === "spell") {
      const record = this.#spells.get(button.spell);
      if (!record) throw new Error(`the pet bar's spell ${button.spell} has no Spell.dbc record (actionBar.ts hudSpells)`);
      el.title = record.name;
      this.#setIcon(el, button.spell);
    } else {
      const word = button.kind === "command" ? button.command : button.react;
      el.title = errorText(this.#options.strings, PET_NAME_KEY[word]);
      const texture = this.#options.pet?.textures.get(PET_TEXTURE_KEY[word]);
      if (!texture) throw new Error(`PetActionBarFrame.lua has no ${PET_TEXTURE_KEY[word]} (HudOptions.pet)`);
      void this.#options.iconUrl(texture).then((url) => { if (url) el.style.backgroundImage = `url(${url})`; });
    }
    el.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const i = this.#petButtons.els.indexOf(el);
      this.#flash.set(-1 - i, performance.now() + 150);
      if (event.button === 0) this.onPet?.(button);
      else if (button.kind === "spell") this.onPetAutocast?.(button.spell);
    });
    return el;
  }

  /**
   * A raid row's auras (raidFrames.ts raidAuras: the spec's raid list, else the human's own HoTs): each spell's icon, its whole seconds
   * left (Math.ceil) at the bottom right, and its text at the top left (an absorb left, or a count above 1; S7c2).
   */
  #hots(box: HTMLElement, hots: readonly RaidAuraView[]): void {
    while (box.childElementCount > hots.length) box.lastElementChild!.remove();
    hots.forEach((hot, i) => {
      let el = box.children[i] as HTMLElement | undefined;
      if (!el || el.dataset.spell !== String(hot.spell)) {
        const fresh = document.createElement("div");
        fresh.className = "hot";
        fresh.dataset.spell = String(hot.spell);
        fresh.title = this.#options.spells.get(hot.spell)?.name ?? "";
        fresh.innerHTML = "<b></b><span></span>";
        this.#setIcon(fresh, hot.spell);
        if (el) el.replaceWith(fresh); else box.append(fresh);
        el = fresh;
      }
      (el.querySelector("span") as HTMLElement).textContent = String(Math.ceil(hot.left / 1000));
      (el.querySelector("b") as HTMLElement).textContent = hot.text;
    });
  }

  /**
   * Runic power (stored × 10, UNIT_FIELD_POWER7: shown ÷ 10, with its number) and the six runes in slot order (blood, blood,
   * unholy, unholy, frost, frost: Player::InitRunes P l.13819–13827): each in its current type's colour, filled by the time to
   * ready over the base 10 s (RUNE_BASE_COOLDOWN).
   */
  #power(player: HTMLElement, view: CasterView | null, bar: (frame: HTMLElement, selector: string, value: number, max: number, text: string) => void): void {
    const rp = player.querySelector(".rp") as HTMLElement, runes = player.querySelector(".runes") as HTMLElement;
    const mana = player.querySelector(".pmana") as HTMLElement;
    rp.style.display = view && view.maxRunicPower > 0 ? "" : "none";
    runes.style.display = view?.runes ? "" : "none";
    // A mana user's mana (S3c2): {now} / {max} as numbers, in PowerBarColor MANA; runic power and runes stay hidden for him.
    mana.style.display = view && view.maxMana > 0 ? "" : "none";
    // A warrior's rage (stored × 10, UNIT_FIELD_POWER2: shown ÷ 10, with its number), in PowerBarColor RAGE.
    const rage = player.querySelector(".rage") as HTMLElement;
    rage.style.display = view?.maxRage ? "" : "none";
    // A rogue's energy (its number, in PowerBarColor ENERGY) and her combo points (ComboFrame's five, lit by the count).
    const energy = player.querySelector(".penergy") as HTMLElement, combo = player.querySelector(".combo") as HTMLElement;
    energy.style.display = view?.maxEnergy ? "" : "none";
    combo.style.display = view?.maxEnergy ? "" : "none";
    if (!view) return;
    if (view.maxEnergy) {
      bar(player, ".penergy", view.energy!, view.maxEnergy, `${view.energy} / ${view.maxEnergy}`);
      [...combo.children].forEach((b, i) => b.classList.toggle("on", i < (view.combo ?? 0)));
    }
    if (view.maxRage) bar(player, ".rage", view.rage! / 10, view.maxRage / 10, `${Math.floor(view.rage! / 10)} / ${Math.floor(view.maxRage / 10)}`);
    if (view.maxMana > 0) bar(player, ".pmana", view.mana, view.maxMana, `${Math.floor(view.mana)} / ${Math.floor(view.maxMana)}`);
    if (view.maxRunicPower > 0) bar(player, ".rp", view.runicPower / 10, view.maxRunicPower / 10, `${Math.floor(view.runicPower / 10)} / ${Math.floor(view.maxRunicPower / 10)}`);
    view.runes?.forEach((rune, i) => {
      const el = runes.children[i] as HTMLElement;
      el.style.color = RUNE_COLOR[rune.type];
      el.classList.toggle("ready", rune.remains === 0);
      (el.firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, 1 - rune.remains / RUNE_BASE_COOLDOWN)) * 100}%`;
    });
  }
}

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

import { inWorld } from "../engine/world.ts";
import type { World, Unit } from "../engine/types.ts";
import type { ClientLocale } from "../locale/ClientLocale.ts";
import { eventsOf } from "../engine/stream.ts";
import { casterView, type CasterView } from "../engine/spells/view.ts";
import { casterState } from "../engine/spells/state.ts";
import { RUNE_BASE_COOLDOWN, type RuneType } from "../engine/spells/runes.ts";
import { BAR_KEYS, buttonStates, errorText, serverError, type ActionBar, type ButtonState } from "./actionBar.ts";
import { raidAuras, type RaidAuraView } from "./raidFrames.ts";
import { frameAuras } from "./unitFrames.ts";
import { isValidAssistTarget } from "../engine/spells/friendly.ts";
import { POWER } from "../engine/spells/data.ts";
import { dist } from "../engine/geometry.ts";
import { CLASS_COLOR } from "./Looks.ts";
import type { BossText } from "../engine/boss.ts";
import { unitDef } from "../engine/units.ts";
import { LABELS as TACTICS_LABELS } from "../tactics/labels.ts";
import { HINT_WORDS, hintLine, shownDecision } from "./adviceWords.ts";
import { fillNames } from "../engine/names.ts";
import type { Advice } from "../engine/advice.ts";
import type { ResolvedRotation } from "../engine/rotation.ts";
import type { Words } from "../engine/playbook.ts";
import { PET_NAME_KEY, PET_TEXTURE_KEY, petBarOf, petButtonStates, petFrameOf, type PetButton } from "./petBar.ts";

/** Our own labels (decision 9: enGB and deDE, listed in docs/BROWSER-TEXT.md). */
const LABELS: Record<ClientLocale, Record<string, string>> = {
  enGB: { yourSpot: "Your place", onSpot: "on your place", away: "yd off", assistFull: "Full", assistHints: "Hints only", assistNone: "None (exam)" },
  deDE: { yourSpot: "Dein Platz", onSpot: "auf deinem Platz", away: "m daneben", assistFull: "Voll", assistHints: "Nur Hinweise", assistNone: "Keine (Prüfung)" },
};

export interface SpellInfo { name: string; icon: string | undefined }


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
  /** The sound switch (labelled ENABLE_SOUND, GlobalStrings): its state and a change. */
  sound?: { on: boolean; set(on: boolean): void };
  /** The human's bar (actionBar.ts barOf): its buttons, and the order of his HoTs on the raid frames; null for a watcher. */
  bar: ActionBar | null;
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
  pet?: { textures: ReadonlyMap<string, string>; family(id: number): { name: string; icon: string | undefined } };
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
#hud .action { position: relative; width: 46px; height: 46px; border-radius: 5px; border: 1px solid #555; background: #222 center/cover no-repeat; overflow: hidden; cursor: pointer; }
#hud .action.lit { outline: 2px solid #fff6a0; box-shadow: 0 0 8px #fff6a0; }
#hud .action .cd { position: absolute; inset: 0; background: conic-gradient(rgba(0,0,0,.72) var(--cd, 0deg), transparent 0); }
#hud .action .key { position: absolute; top: 1px; right: 3px; font-size: 11px; font-weight: 700; text-shadow: 0 0 3px #000, 0 0 3px #000; }
#hud .selfres { position: absolute; left: 50%; top: 30%; transform: translateX(-50%); }
#hud .selfres button { font: 14px system-ui, sans-serif; padding: 8px 18px; background: rgba(10,12,16,.85); color: #ffd100; border: 1px solid #7a6a2a; border-radius: 6px; cursor: pointer; }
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
#hud .raid.hots-on .member { width: calc(152px + var(--icons) * 22px); }
#hud .raid.hots-on .member > span { right: calc(var(--icons) * 22px + 6px); }
#hud .raid.hots-on .member .mark { right: calc(var(--icons) * 22px + 36px); }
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
#hud .sound { position: absolute; right: 14px; bottom: 14px; display: flex; align-items: center; gap: 6px; font-size: 12px; padding: 4px 8px; background: rgba(10,12,16,.7); border: 1px solid #3a3f4a; border-radius: 6px; pointer-events: auto; cursor: pointer; }
#hud .errors { position: absolute; left: 50%; top: 122px; transform: translateX(-50%); width: 512px; max-width: 90vw; text-align: center; display: flex; flex-direction: column; }
#hud .errors div { font-size: 16px; font-weight: 600; color: rgb(255,26,26); text-shadow: 0 0 4px #000, 0 1px 2px #000; transition: opacity .6s; }
#hud .order { position: absolute; left: 50%; bottom: 136px; transform: translateX(-50%); background: rgba(10,30,14,.78); border: 1px solid #3c8a46; border-radius: 6px; padding: 5px 12px; font-size: 13px; max-width: 640px; text-align: center; }
#hud .action.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 12px #3cf06e; }
#hud .action.advised-now { animation: advise-pulse .6s ease-in-out infinite alternate; }
@keyframes advise-pulse { from { box-shadow: 0 0 0 2px rgba(60,240,110,.3); } to { box-shadow: 0 0 0 3px #3cf06e, 0 0 14px #3cf06e; } }
#hud .member.advised, #hud .frame.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 10px rgba(60,240,110,.7); }
#hud .hint { position: absolute; left: 50%; bottom: 166px; transform: translateX(-50%); background: rgba(10,26,16,.82); border: 1px solid #3cf06e; border-radius: 6px; padding: 4px 12px; font-size: 13px; max-width: 720px; text-align: center; }
#hud .assist { position: absolute; right: 14px; bottom: 46px; display: flex; gap: 4px; pointer-events: auto; }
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
  readonly #actions: HTMLElement[] = [];
  #lastWarning = 0;
  #warningUntil = 0;
  #flash = new Map<number, number>();
  #errors: { el: HTMLElement; until: number }[] = [];
  /** A button clicked (1-based, as its key's number): main.ts's press (the controls are visual, not keys only). */
  onAction: ((n: number) => void) | undefined;
  /** A raid row clicked: its member's unit (main.ts's input "target"). */
  onMember: ((unit: number) => void) | undefined;
  /** The death dialog's Use Soulstone clicked (main.ts's input "selfRes"). */
  onSelfRes: (() => void) | undefined;
  /** A pet bar button's left click (CastPetAction; main.ts's input "pet"). */
  onPet: ((button: PetButton) => void) | undefined;
  /** A pet bar spell's right click (TogglePetAutocast; main.ts's input "petAutocast"). */
  onPetAutocast: ((spell: number) => void) | undefined;
  /** The pet frame's unit while shown (its click targets it). */
  #petUnit: number | null = null;
  /** The pet bar's buttons as drawn (petBar.ts petBarOf), and their key. */
  #petButtons: { key: string; buttons: PetButton[]; els: HTMLElement[] } = { key: "", buttons: [], els: [] };
  readonly #bar: ActionBar | null;

  readonly #options: HudOptions;
  readonly #iconCache = new Map<string, Promise<string | undefined>>();
  #seenEvents = 0;
  #chat: { el: HTMLElement; until: number }[] = [];
  #assist: Assist = storedAssist();

  constructor(root: HTMLElement, options: HudOptions) {
    const { locale, spells, iconUrl } = options;
    this.#options = options;
    this.#labels = LABELS[locale];
    this.#spells = spells;
    this.#bar = options.bar;
    if (options.bar && !options.targetingCursor) throw new Error("the HUD with a bar needs the client's targeting cursor (Interface\\Cursor\\UnableCast.blp)");
    if (options.targetingCursor) document.body.style.setProperty("--targeting-cursor", `url(${options.targetingCursor}) 0 0, crosshair`);
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const el = (cls: string, html = "") => { const e = document.createElement("div"); e.className = cls; e.innerHTML = html; root.append(e); return e; };
    const leftcol = el("leftcol");
    this.#els.player = el("frame", `<div class="name"></div><div class="bar hp"><i></i><span></span></div><div class="bar mana pmana" style="height:12px"><i></i><span></span></div><div class="bar rp" style="height:12px"><i></i><span></span></div><div class="bar rage" style="height:12px"><i></i><span></span></div><div class="bar penergy" style="height:12px"><i></i><span></span></div><div class="combo"><b></b><b></b><b></b><b></b><b></b></div><div class="runes"></div><div class="bar cast player-cast" style="height:18px" hidden><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.player.style, { width: "230px" });
    leftcol.append(this.#els.player);
    // The pet frame (PetFrame.xml: under the player frame; a SecureUnitButton of "pet", whose click targets the pet as a raid row's does).
    this.#els.pet = el("frame pet", `<div class="name"><div class="portrait"></div><span></span></div><div class="bar hp" style="height:12px"><i></i><span></span></div><div class="bar petpower" style="height:10px"><i></i><span></span></div>`);
    this.#els.pet.hidden = true;
    this.#els.pet.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); if (this.#petUnit !== null) this.onMember?.(this.#petUnit); });
    leftcol.append(this.#els.pet);
    this.#els.target = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.target.style, { left: "262px", top: "14px", width: "230px" });
    this.#els.boss = el("frame", `<div class="name"></div><div class="bar enemy"><i></i><span></span></div><div class="bar mana" style="height:8px"><i></i><span></span></div><div class="bar cast" style="height:14px"><i></i><span></span></div><div class="auras"></div>`);
    Object.assign(this.#els.boss.style, { right: "14px", top: "14px", width: "280px" });
    // The raid rows take clicks (and show the HoTs) only for a human with a bar; a watcher's clicks go to the 3D view.
    this.#els.raid = el(options.bar ? "raid interactive hots-on" : "raid");
    // The row's width follows the spec's raid list (S7c2: the priest's eight; the druid's four HoTs as before: 240 px).
    this.#els.raid.style.setProperty("--icons", String(options.bar?.raid?.length ?? 4));
    this.#els.big = el("big");
    this.#els.warn = el("warn");
    this.#els.chat = el("chat");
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
      root.append(label);
    }
    this.#els.order = el("order");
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
    // The bar (actionBar.ts): the clicked rows above the keyed first, as the client's bottom bars sit over its main bar; twelve buttons a row,
    // as the main bar's, each further row above the last (17 Dec 2026: the full warrior and paladin kits fill two or three).
    const bar = el("actions interactive");
    const keyed = document.createElement("div");
    keyed.className = "row";
    bar.append(keyed);
    // The pet bar's row, above the others (PetActionBarFrame sits over the main bar), filled while a pet lives (#petBar).
    const petRow = document.createElement("div");
    petRow.className = "row petrow";
    petRow.style.display = "none";
    petRow.addEventListener("contextmenu", (event) => event.preventDefault());
    bar.prepend(petRow);
    this.#els.petRow = petRow;
    const clickedRows: HTMLDivElement[] = [];
    const clickedRow = (n: number): HTMLDivElement => {
      while (clickedRows.length <= n) { const row = document.createElement("div"); row.className = "row"; petRow.after(row); clickedRows.push(row); }
      return clickedRows[n]!;
    };
    (options.bar?.spells ?? []).forEach((spell, i) => {
      const button = document.createElement("div");
      button.className = "action";
      button.innerHTML = `<div class="cd"></div><div class="key">${BAR_KEYS[i]?.label ?? ""}</div><div class="count"></div><div class="left"></div>`;
      const record = spells.get(spell);
      if (!record) throw new Error(`the action bar's spell ${spell} has no Spell.dbc record`);
      button.title = record.name;
      if (record.icon) void iconUrl(record.icon).then((url) => { if (url) button.style.backgroundImage = `url(${url})`; });
      button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); this.onAction?.(i + 1); });
      (i < BAR_KEYS.length ? keyed : clickedRow(Math.floor((i - BAR_KEYS.length) / BAR_KEYS.length))).append(button);
      this.#actions.push(button);
    });
    const runes = this.#els.player.querySelector(".runes")!;
    for (let i = 0; i < 6; i++) { const r = document.createElement("div"); r.className = "rune"; r.innerHTML = "<i></i>"; runes.append(r); }
  }

  /** The client's error line (UIErrorsFrame): the text of a GlobalStrings key, the newest on top; a missing key is an error. */
  error(key: string, now: number): void {
    const div = document.createElement("div");
    div.textContent = errorText(this.#options.strings, key);
    this.#els.errors!.prepend(div);
    this.#errors.unshift({ el: div, until: now + ERROR_LINE.duration });
    for (const old of this.#errors.splice(ERROR_LINE.lines)) old.el.remove();
  }

  #setIcon(el: HTMLElement, spell: number): void {
    const icon = this.#options.spells.get(spell)?.icon;
    if (!icon) return;
    let url = this.#iconCache.get(icon);
    if (!url) { url = this.#options.iconUrl(icon); this.#iconCache.set(icon, url); }
    void url.then((u) => { if (u) el.style.backgroundImage = `url(${u})`; });
  }

  /**
   * A frame's auras (unitFrames.ts frameAuras: his own, and his spec's self buffs held on his sheet) as their spells' icons with the
   * seconds left and, above 1, the count at the top left (auraCount: stacks or charges, S6c2); an enemy's outlined red.
   */
  #auras(frame: HTMLElement, unit: Unit, time: number): void {
    const row = frame.querySelector(".auras") as HTMLElement;
    const shown = frameAuras(unit, time, (spell) => this.#options.spells.has(spell));
    while (row.childElementCount > shown.length) row.lastElementChild!.remove();
    shown.forEach((aura, i) => {
      let el = row.children[i] as HTMLElement | undefined;
      if (!el || el.dataset.spell !== String(aura.spell)) {
        const fresh = document.createElement("div");
        fresh.className = "aura";
        fresh.dataset.spell = String(aura.spell);
        fresh.title = this.#options.spells.get(aura.spell)?.name ?? "";
        fresh.innerHTML = "<b></b><span></span>";
        this.#setIcon(fresh, aura.spell);
        if (el) el.replaceWith(fresh); else row.append(fresh);
        el = fresh;
      }
      el.classList.toggle("debuff", aura.debuff);
      (el.querySelector("span") as HTMLElement).textContent = aura.left === null ? "" : String(Math.ceil(aura.left / 1000));
      (el.querySelector("b") as HTMLElement).textContent = aura.count > 1 ? String(aura.count) : "";
    });
  }

  /** The button lights up when pressed (also when the press was refused). */
  pressed(n: number, now: number): void { this.#flash.set(n, now + 150); }

  update(world: World, me: Unit | undefined, now: number): void {
    const boss = world.units.find((u) => u.kind === "boss")!;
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
    const player = this.#els.player!;
    player.hidden = !me;
    if (me) {
      (player.querySelector(".name") as HTMLElement).innerHTML = `<span style="color:${CLASS_COLOR[me.cls ?? ""]}">${me.name}</span><span>${fmt(me.hp)}</span>`;
      bar(player, ".hp", me.hp, me.maxHp, `${Math.round((me.hp / me.maxHp) * 100)} %`);
      this.#els.selfres!.hidden = me.alive || me.selfRes === undefined;
      // The DEATH popup's OnShow sets button2 to HasSoulstone()'s text (StaticPopup.lua), which is the self-resurrection spell's Spell.dbc name
      // (lua HasSoulstone 0x51acd0: PLAYER_SELF_RES_SPELL's record read by 0x4cfd20, its name at record offset 0x220, field 136): "Use
      // Soulstone" for 47882, "Reincarnation" for 21169 (17 Dec 2026). hudSpells loads both.
      if (me.selfRes !== undefined && !me.alive) {
        const name = this.#spells.get(me.selfRes)?.name;
        if (name === undefined) throw new Error(`the self-resurrection spell ${me.selfRes}'s Spell.dbc record is not loaded (actionBar.ts hudSpells)`);
        const button = this.#els.selfres!.querySelector("button")!;
        if (button.textContent !== name) button.textContent = name;
      }
      this.#auras(player, me, world.time);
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
      this.#buttons(state && this.#bar ? buttonStates(world, me, this.#bar, world.time) : null, state?.client.targeting ?? null, now);
      document.body.classList.toggle("targeting", (state?.client.targeting ?? null) !== null);
      // The player's order from the plan: where to stand, and the owner's note.
      const order = world.run?.orders[me.id];
      const order_ = this.#els.order!;
      order_.hidden = !order;
      if (order) {
        const off = dist(me.pos, order.spot);
        const words = order.rule
          ? world.playbook?.mechanics?.find((m) => m.id === order.rule)?.notes
          : world.playbook?.phases.find((p) => p.id === order.stage)?.places[order.slot]?.notes;
        const note = words?.[this.#options.locale] ?? "";
        order_.textContent = `${this.#labels.yourSpot}: ${off <= order.leash ? this.#labels.onSpot : `${off.toFixed(0)} ${this.#labels.away}`}${note ? ` — ${note}` : ""}`;
      }
    }

    this.#pet(world, me, now);

    // The target.
    const targetUnit = me && me.target !== null ? world.units[me.target] : undefined;
    const target = this.#els.target!;
    target.hidden = !targetUnit;
    if (targetUnit) {
      (target.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(targetUnit)}</span><span>${fmt(targetUnit.hp)}</span>`;
      this.#auras(target, targetUnit, world.time);
      // A friendly target (UnitCanAssist, 0x7293d0: the engine's isValidAssistTarget) has the green health bar, an enemy the red.
      const health = target.querySelector(".bar") as HTMLElement;
      const friendly = isValidAssistTarget(world, me!, targetUnit);
      health.classList.toggle("hp", friendly);
      health.classList.toggle("enemy", !friendly);
      bar(target, ".bar", targetUnit.hp, targetUnit.maxHp, `${((targetUnit.hp / targetUnit.maxHp) * 100).toFixed(0)} %`);
      mana(target, targetUnit);
    }

    // The boss and his cast.
    const bossFrame = this.#els.boss!;
    const bossTarget = boss.target === null ? "" : world.units[boss.target]?.name ?? "";
    (bossFrame.querySelector(".name") as HTMLElement).innerHTML = `<span>${this.#options.nameOf(boss)}</span><span style="opacity:.8">${bossTarget}</span>`;
    this.#auras(bossFrame, boss, world.time);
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
      if (me && this.#bar) this.#hots(e.querySelector(".hots") as HTMLElement, raidAuras(m, me.id, world.time, this.#bar));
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
    if (latest && latest.t !== this.#lastWarning && latest.unit === boss.id) {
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
      const speaker = this.#options.nameOf(world.units[event.unit]!);
      const div = document.createElement("div");
      if (text.type === 41 || text.type === 16) { div.className = "emote"; div.textContent = line.replace("%s", speaker); }
      else { div.className = "yell"; div.textContent = (this.#options.strings.get(text.type === 14 ? "CHAT_MONSTER_YELL_GET" : "CHAT_MONSTER_SAY_GET") ?? "%s: ").replace("%s", speaker) + line; }
      this.#els.chat!.append(div);
      this.#chat.push({ el: div, until: now + 6000 });
      if (text.sound) this.#options.voice?.(text.sound);
    }
    for (const line of this.#chat) if (now > line.until) { line.el.style.opacity = "0"; if (now > line.until + 700) line.el.remove(); }
    this.#chat = this.#chat.filter((line) => now <= line.until + 700);
    for (const line of this.#errors) if (now > line.until) { line.el.style.opacity = "0"; if (now > line.until + 700) line.el.remove(); }
    this.#errors = this.#errors.filter((line) => now <= line.until + 700);
    if (me) this.#advise(world, me);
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
    (this.#bar?.spells ?? []).forEach((spell, i) => {
      this.#actions[i]!.classList.toggle("advised", shown?.intent?.spell === spell);
      this.#actions[i]!.classList.toggle("advised-now", offGcd?.intent?.spell === spell);
    });
    const kind = shown?.entry ? options!.rotation.entries.find((e) => e.id === shown.entry)?.target ?? null : null;
    const target = shown?.intent?.target ?? null;
    const unit = target === null ? undefined : world.units[target];
    const rowOf = unit?.kind === "pet" && unit.owner !== undefined ? unit.owner : target;
    const onRow = kind === "heal" || kind === "shield" || kind === "cure" || kind === "mainTank";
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
      const family = options.family(view.family);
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

  /**
   * The bar's buttons (actionBar.ts buttonStates): the sweep, the seconds of a cooldown past the GCD, dim, far, lit. The spell waiting
   * for a unit (targeting mode, `targeting`) is lit [Owner, 30 Nov 2026].
   */
  #buttons(states: ButtonState[] | null, targeting: number | null, now: number): void {
    (this.#bar?.spells ?? []).forEach((spell, i) => {
      const button = this.#actions[i]!;
      const state = states?.[i] ?? { left: 0, total: 0, unusable: true, far: false, lit: false };
      (button.querySelector(".cd") as HTMLElement).style.setProperty("--cd", `${state.left > 0 ? (state.left / state.total) * 360 : 0}deg`);
      (button.querySelector(".left") as HTMLElement).textContent = state.left > 1500 ? `${Math.ceil(state.left / 1000)}` : "";
      (button.querySelector(".count") as HTMLElement).textContent = state.count === undefined ? "" : String(state.count);
      button.classList.toggle("unusable", state.unusable);
      button.classList.toggle("far", state.far);
      button.classList.toggle("lit", state.lit || targeting === spell);
      button.classList.toggle("flash", (this.#flash.get(i + 1) ?? 0) > now);
    });
  }
}

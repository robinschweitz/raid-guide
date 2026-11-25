// The human's action bar as data (stage S2c2 Tasks 4–5, docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md): its spells in
// their order, the keys of its first row, a button's look from the caster's view (spells/view.ts casterView, the same view the
// bots decide over) and the client's error text for a refused press. Pure: the HUD (Hud.ts) draws it, the tests read it.

import type { CasterView } from "../engine/spells/view.ts";
import type { CastRefusal } from "../engine/spells/castable.ts";
import type { ClientRefusal } from "../engine/clientInput.ts";
import { spellInfo } from "../engine/spells/data.ts";
import { spellsNamed } from "../engine/names.ts";
import type { BossModule } from "../engine/boss.ts";

/**
 * The Blood Death Knight's bar (the kit, specs.ts KITS["deathknight:tank"]): the first row on keys, the second clicked.
 * - The first row (ACTIONBUTTON1–12) holds the guide's spells (server/rotations/blood-dk.json, S2c1 Task 9) and, in Empower
 *   Rune Weapon's place, Dark Command (Fable, 24 Nov 2026): Rune Strike, Icy Touch, Plague Strike, Pestilence, Death Strike,
 *   Heart Strike, Rune Tap, Blood Boil, Death and Decay, Blood Tap, Dark Command, Mind Freeze.
 * - The second row, clicks only until the owner binds them: Empower Rune Weapon, Vampiric Blood, Icebound Fortitude, Blood Strike
 *   (an `off` entry of the rotation: the guides' blood-rune spender, which the owner may switch to) and Death Coil.
 * Frost Presence 48263 is the sheet's self buff, not a kit spell (runner.ts "Not in S2").
 */
export const ACTION_BAR: readonly number[] = [
  56815, 49909, 49921, 50842, 49924, 55262, 48982, 49941, 49938, 45529, 56222, 47528,
  47568, 55233, 48792, 49930, 49895,
];

/**
 * The spells whose names and icons the training page loads from the locale's Spell.dbc (game text from game data, decision 9):
 * the bar's spells, the auras the frames show of them (the diseases Blood Plague 55078 and Frost Fever 55095, Blade Barrier
 * 64859), and the boss's spells (names.ts spellsNamed, which holds the start page's spells). Rune Strike's window 56817 is not
 * one: the client's Spell.dbc has no row for it (a server-only spell, data.ts isServerOnlySpell), so the client never shows it as
 * an aura; it shows only as Rune Strike's button becoming usable (buttonState).
 */
export function hudSpells(module: BossModule): number[] {
  return [...new Set([...ACTION_BAR, 55078, 55095, 64859, ...spellsNamed(module)])];
}

/**
 * The first row's keys: the client's default bindings, `bind 1 ACTIONBUTTON1` … `bind 0 ACTIONBUTTON10`, `bind - ACTIONBUTTON11`,
 * `bind = ACTIONBUTTON12` (WTF\defaultbindings.wtf l.39–50 in the client's archives, the same in enGB and deDE; the binding names
 * are Interface\FrameXML\Bindings.xml l.132–215). As KeyboardEvent codes, and as the button shows them.
 */
export const BAR_KEYS: readonly { code: string; label: string }[] = [
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d) => ({ code: `Digit${d}`, label: d })),
  { code: "Minus", label: "-" }, { code: "Equal", label: "=" },
];

/** The button for a key code (1-based), or undefined. */
export const buttonOfKey = (code: string): number | undefined => {
  const i = BAR_KEYS.findIndex((k) => k.code === code);
  return i < 0 ? undefined : i + 1;
};

/** A button's look: its sweep (ms left of the running cooldown or GCD, and the sweep's whole), unusable, out of range, lit. */
export interface ButtonState { left: number; total: number; unusable: boolean; far: boolean; lit: boolean }

/** The refusals that dim a button: its cost not met (runes, runic power, mana, health), or Rune Strike's window not open. */
const DIMS: ReadonlySet<CastRefusal> = new Set(["runes", "runicPower", "power", "health", "aura"]);

/**
 * A button's look from the view (pure). The sweep is the spell's own cooldown when one runs that ends after the GCD, else the
 * GCD of its StartRecoveryCategory; its whole is the spell's recovery (or the GCD's length), at least the ms left. `castable`
 * maps: runes, runicPower, power, health and aura dim it (aura: Rune Strike without 56817, so it brightens after a dodge or
 * parry); range marks it far. Lit is IsCurrentSpell (0x541500 → 0x806030, clientInput.ts): the spell waiting for the next swing.
 */
export function buttonState(view: CasterView, spell: number): ButtonState {
  const info = spellInfo(spell).cast;
  const cd = view.cooldowns[spell] ?? 0;
  const gcd = info.gcdCategory !== 0 ? view.gcd[info.gcdCategory] ?? 0 : 0;
  const own = cd > 0 && cd >= gcd;
  const left = own ? cd : gcd;
  const total = left <= 0 ? 0 : own ? Math.max(cd, info.recovery, info.categoryRecovery) : Math.max(gcd, info.gcd);
  const refusal = view.castable[spell];
  if (refusal === undefined) throw new Error(`spell ${spell}: the view was built without it; buttonState needs its castability`);
  return { left, total, unusable: refusal !== null && DIMS.has(refusal), far: refusal === "range", lit: view.nextMelee?.spell === spell };
}

/**
 * The GlobalStrings key the client shows (UI_ERROR_MESSAGE) for a server's refusal (SMSG_CAST_FAILED, the stream's castFailed),
 * by its SpellCastResult. S = Spells/Spell.cpp, SI = Spells/SpellInfo.cpp under .pb-build/src/server/game/.
 * - runes, runicPower, power: SPELL_FAILED_NO_POWER (CheckRuneCost S l.5658–5659, CheckPower S l.7486–7488), which the client
 *   words by the power type through its game message table (0xac8af0 rows 314–315, src/generated/game-messages.ts):
 *   ERR_OUT_OF_RUNES, ERR_OUT_OF_RUNIC_POWER, ERR_OUT_OF_MANA.
 * - casting: SPELL_FAILED_SPELL_IN_PROGRESS (S l.3638–3642); dead: SPELL_FAILED_CASTER_DEAD (S l.5877–5878); cooldown and gcd:
 *   SPELL_FAILED_NOT_READY (S l.5901–5925); aura: SPELL_FAILED_CASTER_AURASTATE (S l.6003–6006); health: the same (CheckPower
 *   S l.7463–7468); range: SPELL_FAILED_OUT_OF_RANGE (S l.7401); moving: SPELL_FAILED_MOVING (S l.3695).
 * - shapeshift: SPELL_FAILED_NOT_SHAPESHIFT and SPELL_FAILED_ONLY_SHAPESHIFT (SI l.1477–1518), one refusal of ours; the line shows
 *   NOT_SHAPESHIFT (ONLY_SHAPESHIFT's text takes the form's name, `Must be in %s`: an open point while no kit spell is refused in a form).
 * - dispel: SPELL_FAILED_NOTHING_TO_DISPEL (S l.6326–6327).
 * - target: SPELL_FAILED_BAD_TARGETS (SI l.1780–1811). Our "target" also holds a dead target, which the server words
 *   SPELL_FAILED_TARGETS_DEAD (SI l.1807): not told apart here (an open point).
 */
export const SERVER_ERROR: Readonly<Record<CastRefusal, string>> = {
  casting: "SPELL_FAILED_SPELL_IN_PROGRESS", dead: "SPELL_FAILED_CASTER_DEAD", cooldown: "SPELL_FAILED_NOT_READY", gcd: "SPELL_FAILED_NOT_READY",
  aura: "SPELL_FAILED_CASTER_AURASTATE", target: "SPELL_FAILED_BAD_TARGETS", range: "SPELL_FAILED_OUT_OF_RANGE",
  runes: "ERR_OUT_OF_RUNES", runicPower: "ERR_OUT_OF_RUNIC_POWER", power: "ERR_OUT_OF_MANA",
  health: "SPELL_FAILED_CASTER_AURASTATE", moving: "SPELL_FAILED_MOVING", shapeshift: "SPELL_FAILED_NOT_SHAPESHIFT",
  dispel: "SPELL_FAILED_NOTHING_TO_DISPEL",
};

/** The client's own refusals (clientInput.ts clientPress, through 0x808200) are shown by their SpellCastResult's GlobalStrings key. */
export const clientError = (refusal: ClientRefusal): string => refusal;

/** A GlobalStrings text by its key; a key the locale's GlobalStrings lacks is an error, never another language's text. */
export function errorText(strings: ReadonlyMap<string, string>, key: string): string {
  const text = strings.get(key);
  if (text === undefined) throw new Error(`GlobalStrings.lua has no ${key}`);
  return text;
}

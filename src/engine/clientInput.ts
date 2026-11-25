// The 3.3.5a client's own handling of a press (stage S2c2, docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md Task 1): what it
// refuses locally and what it sends to the server. Read from Wow.exe 12340 by reverse engineering (tools/re: decompile.sh, dis.py,
// xref.py, strref.py, strings.py; read 24 Nov 2026), no session in the native client. Engine side and pure, so a run stays seed plus
// inputs. What the client sends goes to AzerothCore's handlers: spells/spellQueue.ts (CMSG_CAST_SPELL, CMSG_CANCEL_CAST) and
// swing.ts (CMSG_ATTACKSWING, CMSG_ATTACKSTOP).
//
// The cast path: Lua CastSpellByID 0x53e060 → 0x80da40 (call at 0x53e177) → 0x80cce0, the client's cast function (asserts name
// .\Spell_C.cpp l.0x110e, 0x1140). A local refusal goes through 0x808200(spell, record, SpellCastResult, …): it shows the error and
// sends nothing. The send is 0x80cce0 → 0x80c790 (call at 0x80d727, the target) → 0x80ac90, which writes CMSG_CAST_SPELL 0x12E
// (push at 0x80b2f5) and sends it (call 0x6b0b50 at 0x80b4ee). The client's spell record in memory has the DBC's fields with each
// localised string as one pointer: Attributes at +0x10, AttributesEx1 +0x14, Ex2 +0x18, Ex3 +0x1c, StartRecoveryCategory at index
// 0x8d, StartRecoveryTime 0x8e, DmgClass 0x95 (Spell.dbc 205, 206, 213 less the 64 string slots).
//
// | Question | Answer | Where it shows (Wow.exe 12340) |
// | --- | --- | --- |
// | A press while its cooldown or the GCD runs | Refused locally, SPELL_FAILED_NOT_READY 0x43; no packet | 0x80cce0 calls the client CheckCast 0x739650 (at 0x80d6d1), which asks 0x809000 → 0x807980 (call at 0x739773) and refuses with 0x43 (0x808200 at 0x73978c). 0x807980 walks the client's spell history ("AUSPELLHISTORY", entries made by 0x805230): an entry of the same spell (start +0x10, recovery +0x14, or its "on event" flag +0x24), of the same Category (+0x18/+0x20, or a category with flag 2), or of the same StartRecoveryCategory (+0x28, its GCD +0x2c) whose end is after now (0x86ae20) refuses. Ready at exactly the end (end − now = 0 does not count). |
// | (b) The GCD's clock | The press: the client writes the GCD into its history right after the send | 0x80ac90 sends (0x80b4ee), then 0x805d70 (call at 0x80b583) adds the entry with start = now (0x86ae20 at 0x805e9e, 0x805ea8; 0x805230 at 0x805ebe). SMSG_SPELL_COOLDOWN (0x806dd0) can write it again from the server. |
// | (c) The GCD's length | StartRecoveryTime with SPELLMOD_GLOBAL_COOLDOWN (0x7fd970(record, 0x15)); for category 133 and 1500 ms, DmgClass neither MELEE nor RANGED and no ATTR0 0x12, × UNIT_MOD_CAST_SPEED (unit field +0x128) − 0.5 rounded, kept within 1000–1500 | 0x805d70, 0x805e09–0x805e39 (the 0.5 at 0xaf523c). AzerothCore's TriggerGlobalCooldown (S l.9264–9305) is the same rule (it truncates; it clamps every 1000–1500 GCD). The DK's strikes are DmgClass MELEE: 1500 ms, as S2b measured. |
// | A press during a cast | Not refused locally for the cast: 0x80cce0 and 0x739650 never read the current cast (player +0xa60, set by 0x715a80 from 0x805330, cleared by 0x72e430). The press is gated by its GCD (above), so a press during a cast longer than its GCD is sent, and the server decides (spellQueue.ts). | The plan's lead, `param_1[0x273] != 0` → 0x69 SPELL_IN_PROGRESS (0x80d2ff, 0x80d318), is not the cast: player +0x9cc is written only by 0x7193f0 from an Effect_C (0x6f9670, .\Effect_C.cpp, for a spell with APPLY_AURA SPELL_AURA_MOUNTED, 6/0x4e) and cleared by 0x7fec00; the mount's own effect. |
// | Lag tolerance, a client queue window | None in 3.3.5a | strref.py finds no SpellQueue, SpellQueueWindow, spellQueueWindow, LagTolerance, lagTolerance, reducedLagTolerance, maxSpellStartRecoveryOffset, SpellStartRecovery. The spell CVars registered beside autoSelfCast (0x51dbee) hold none. The cooldown test compares with now, with no offset (0x807980). The only re-cast is a spell's modalNextSpell (record +0xc0, 0x8054f0) at a cast's end. |
// | A next-swing spell pressed again | Not a toggle: dropped, nothing sent | 0x80cce0 at 0x80d34b: the same spell of the same caster still pending in the client's list of casts (0x805f60, the list at 0xaf5254) and (its cooldown running, 0x809000 at 0x80d36d, or Attributes 0x404, ON_NEXT_SWING_NO_DAMAGE 0x4 or ON_NEXT_SWING 0x400) → 0x805100, return; a sound (igPlayerInviteDecline, 0x80d3b2) only under a UI state. |
// | Cancelling a next-swing spell | SpellStopCasting (Lua 0x809ea0): the current cast (+0xa60, which a sent next-swing spell takes, 0x805330) is cancelled by 0x809a80 → 0x806200, which sends CMSG_CANCEL_CAST 0x12F with its spell (push at 0x8062bb, send 0x8062fe) when it has a cast time left or Attributes 0x404 | 0x806200 |
// | IsCurrentSpell (0x541500), the button's lit state | 0x806030: the spell in the client's list of casts (0x805f30), or Auto Attack (effect ATTACK 78) while attacking (+0xa20), or an auto-repeat or tradeskill state | 0x806030 |
// | Auto attack on a melee ability | Sent after the cast: CMSG_ATTACKSWING 0x141 at the cast's target, when the spell has ATTR0 0x404 or ATTR1_INITIATE_COMBAT 0x200 (0x7fcc70 tests 0x404, 0x200 and ATTR2 0x100000), not ATTR2_INITIATE_COMBAT_POST_CAST 0x100000, and the player does not attack already (+0xa20, 0x71af90) | 0x80cce0: the test at 0x80d62d/0x80d648, after the send 0x80d940 calls 0x6e2610, which writes 0x141 (push at 0x6e27dc) and sends it (0x6e2806) for a valid target when not attacking. The DK's strikes, Icy Touch, Rune Strike and Mind Freeze have ATTR1 0x200. |
// | A target change during an attack | At the CVar stopAutoAttackOnTargetChange's default 0 ("Whether to stop attacking when changing targets", registered at 0x51dc1b, default "0" at 0x9e14a0): the attack follows the new target, CMSG_ATTACKSWING at it (Task 4, clientTarget) | The target setter 0x524bf0 reads the CVar (0xbd0924 +0x30 at 0x524f59) and, attacking, calls 0x6e4950 (0x524f98) → 0x6e2610 (0x6e4a99). 0x6e4950's distance test (0x6e4a1a–0x6e4a34) is not traced. |
// | Clearing the target (Escape) | No CMSG_ATTACKSTOP: the attack goes on (Task 4, clientClearTarget) | ClearTarget 0x525fc0 cancels only an auto-repeat spell (0x807560 at 0x526010, CMSG_CANCEL_AUTO_REPEAT_SPELL 0x26D). Escape is FrameXML's ToggleGameMenu: SpellStopCasting first, then ClearTarget (UIParent.lua l.2901, l.2904). |
//
// Unproven, named: the client's other local refusals in 0x80cce0's path (its range and target test 0x809610, its power and reagent tests
// 0x8091d0 and 0x8093d0, and 0x739650's other codes: charmed, stunned, silenced, pacified, shapeshift) are not built here: the server's
// CheckCast refuses the same casts (castFailed), with the server's code, after the packet. Whether SMSG_CAST_FAILED clears the client's
// GCD entry (0x7fecc0 sends the failure events; no history write was found) is not traced; with no latency the server's GCD is the
// same as the client's. That the list of casts keeps a next-swing spell until its swing's SMSG_SPELL_GO is read from 0x805100's
// removal at a cast's end (0x8054f0), not traced from the SPELL_GO handler (0x80fee0). Where WoWee or benilla-wotlk state these rules
// was not compared.

import type { Unit, World } from "./types.ts";
import { hasAttr, spellInfo, type SpellInfo } from "./spells/data.ts";
import type { Intent } from "./spells/castable.ts";
import { casterState } from "./spells/state.ts";
import { serverAttack, serverAttackStop, serverCancelCast, serverCastRequest } from "./spells/spellQueue.ts";

/** Attributes 0x4 | 0x400 (ON_NEXT_SWING_NO_DAMAGE, ON_NEXT_SWING); AttributesEx1 0x200 INITIATE_COMBAT; AttributesEx2 0x100000 INITIATE_COMBAT_POST_CAST (SharedDefines.h l.372, 380, 416, 464). */
const NEXT_SWING = { ex: 0, bit: 0x404 }, INITIATE_COMBAT = { ex: 1, bit: 0x200 }, INITIATE_COMBAT_POST_CAST = { ex: 2, bit: 0x100000 };
/** Attributes 0x800000 SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD (SharedDefines.h l.393): 0x80cce0's CASTER_DEAD test skips it. */
const ALLOW_CAST_WHILE_DEAD = { ex: 0, bit: 0x800000 };

/** The client's local refusals that are built, by their SpellCastResult names (src/generated/protocol.ts). */
export type ClientRefusal = "SPELL_FAILED_CASTER_DEAD" | "SPELL_FAILED_NOT_READY";
/** A press's outcome: sent (and whether an attack swing followed), refused locally with the client's error, or dropped without a word. */
export type PressResult = { sent: true; attack: boolean } | { sent: false; refused: ClientRefusal } | { sent: false; dropped: "pending" };

/**
 * The client's cooldown test (0x807980 through 0x809000): the spell's own cooldown, or the GCD of its StartRecoveryCategory, ends
 * after `at`. The engine's caster state is the history the client holds: with no latency its GCD starts at the press (0x805d70) and
 * its cooldowns are the server's (SMSG_SPELL_COOLDOWN). Category cooldowns are not kept apart by the runner (its cooldowns are by
 * spell), so the category test reads the spell's.
 */
function onCooldown(unit: Unit, spell: SpellInfo, at: number): boolean {
  const state = casterState(unit)!;
  if ((state.cooldowns[spell.id] ?? 0) > at) return true;
  return spell.cast.gcdCategory !== 0 && (state.gcd[spell.cast.gcdCategory] ?? 0) > at;
}

/**
 * A press of `intent.spell` at `at` (CastSpellByID 0x53e060 → 0x80cce0): the client's gate in 0x80cce0's order, then what it sends.
 * - Dead without SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD: SPELL_FAILED_CASTER_DEAD (0x808200 at 0x80d1d8), nothing sent.
 * - The same next-swing spell still waiting (CURRENT_MELEE_SPELL, the client's pending cast): dropped (0x80d34b–0x80d3b2).
 * - Its cooldown or GCD running: SPELL_FAILED_NOT_READY (0x73978c), nothing sent.
 * - Else CMSG_CAST_SPELL (0x80b4ee) to the server (spellQueue.ts serverCastRequest), then, for a spell that starts the attack and a
 *   player not attacking, CMSG_ATTACKSWING at the cast's target (0x80d940 → 0x6e2610).
 */
export function clientPress(world: World, unit: Unit, intent: Intent, at: number): PressResult {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} presses spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  if (!unit.alive && !hasAttr(spell, ALLOW_CAST_WHILE_DEAD)) return { sent: false, refused: "SPELL_FAILED_CASTER_DEAD" };
  if (hasAttr(spell, NEXT_SWING) && state.melee.next?.spell === spell.id) return { sent: false, dropped: "pending" };
  if (onCooldown(unit, spell, at)) return { sent: false, refused: "SPELL_FAILED_NOT_READY" };
  serverCastRequest(world, unit, intent, at);
  const startsAttack = (hasAttr(spell, NEXT_SWING) || hasAttr(spell, INITIATE_COMBAT)) && !hasAttr(spell, INITIATE_COMBAT_POST_CAST);
  if (!startsAttack || state.melee.target !== null || intent.target === unit.id) return { sent: true, attack: false };
  serverAttack(world, unit, intent.target, at);
  return { sent: true, attack: true };
}

/**
 * SpellStopCasting (Lua 0x809ea0, Escape): the current cast, a sent next-swing spell included (+0xa60), is cancelled with
 * CMSG_CANCEL_CAST naming it (0x809a80 → 0x806200, 0x8062bb). Nothing is sent without one. Returns whether it sent.
 */
export function clientCancel(world: World, unit: Unit, at: number): boolean {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} cancels a cast but is not a caster (enableCaster)`);
  const current = state.casting?.spell ?? state.melee.next?.spell;
  if (current === undefined) return false;
  serverCancelCast(world, unit, current, at);
  return true;
}

/** Lua StartAttack (0x523090) or the Auto Attack button: CMSG_ATTACKSWING 0x141 at `target` (0x6e2610), unless it attacks already (0x71af90). */
export function clientAttack(world: World, unit: Unit, target: number, at: number): boolean {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} attacks but is not a caster (enableCaster)`);
  if (state.melee.target === target) return false;
  serverAttack(world, unit, target, at);
  return true;
}

/** Lua StopAttack: CMSG_ATTACKSTOP (CombatHandler.cpp l.68–71). */
export function clientStopAttack(world: World, unit: Unit, at: number): void {
  serverAttackStop(world, unit, at);
}

/**
 * The CVar stopAutoAttackOnTargetChange (registered at 0x51dc1b, default "0" at 0x9e14a0, its object kept at 0xbd0924). Only its
 * default is built: the training page has no options for it.
 */
const STOP_AUTO_ATTACK_ON_TARGET_CHANGE = false;

/**
 * A target change (Tab, TARGETNEARESTENEMY in WTF\defaultbindings.wtf l.81): the client's target setter 0x524bf0 (S2c2 Task 4, read
 * 24 Nov 2026) writes the selection (0xbd07b0 at 0x524f38) and signals PLAYER_TARGET_CHANGED (0x9d, 0x81b530 at 0x524f54). Then:
 * - with stopAutoAttackOnTargetChange set (0x524f59–0x524f65), only an auto-repeat spell is cancelled (0x807560: none is built);
 * - at its default 0, a player who attacks (0x5140e0 → 0x71af90, at 0x524f02) attacks the new target: 0x6e4950 at it (call at
 *   0x524f98), which sends CMSG_ATTACKSWING through 0x6e2610 (call at 0x6e4a99, push 0x141 at 0x6e27dc).
 * Not traced: 0x6e4950's distance test (ERR_OUT_OF_RANGE 0x86 at 0x6e4a2f) and its branch on the CVar at 0xbd091c (+0x30,
 * 0x6e4995); the engine sends the swing for every new target, and the server's HandleAttackSwingOpcode decides (spellQueue.ts).
 * Returns whether an attack swing was sent.
 */
export function clientTarget(world: World, unit: Unit, target: number, at: number): boolean {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} changes its target but is not a caster (enableCaster)`);
  const attacking = state.melee.target !== null;
  unit.target = target;
  if (STOP_AUTO_ATTACK_ON_TARGET_CHANGE || !attacking) return false;
  return clientAttack(world, unit, target, at);
}

/**
 * Lua ClearTarget (0x525fc0): the selection is cleared (0xbd07b0 written to 0xbd07b8, 0x5241b0 at 0x525ffd). It cancels an
 * auto-repeat spell (0x7fe130, then 0x807560 at 0x526010: CMSG_CANCEL_AUTO_REPEAT_SPELL 0x26D; none is built) and sends no
 * CMSG_ATTACKSTOP: a running melee attack goes on at the server. Returns whether there was a target to clear.
 */
export function clientClearTarget(unit: Unit): boolean {
  if (unit.target === null) return false;
  unit.target = null;
  return true;
}

/**
 * Escape (ESCAPE TOGGLEGAMEMENU, WTF\defaultbindings.wtf l.126; Bindings.xml l.670–672): FrameXML's ToggleGameMenu
 * (Interface\FrameXML\UIParent.lua l.2876–2911, read as data) tries in order, and stops at the first that acts: SpellStopCasting
 * (l.2901, clientCancel), then ClearTarget (l.2904, clientClearTarget). The menus and windows it closes before (l.2877–2900) and
 * the game menu it opens last (l.2908–2909) are not in the training page.
 */
export function clientEscape(world: World, unit: Unit, at: number): "cancel" | "clear" | null {
  if (clientCancel(world, unit, at)) return "cancel";
  return clientClearTarget(unit) ? "clear" : null;
}

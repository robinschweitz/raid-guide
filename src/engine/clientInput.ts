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
// | Clearing the target (Escape) | No CMSG_ATTACKSTOP: the attack goes on (Task 4, clientClearTarget) | ClearTarget 0x525fc0 cancels only an auto-repeat spell (0x807560 at 0x526010, CMSG_CANCEL_AUTO_REPEAT_SPELL 0x26D). Escape is FrameXML's ToggleGameMenu: SpellStopCasting, then SpellStopTargeting, then ClearTarget (UIParent.lua l.2893, l.2894, l.2896 in both locales, re-read 30 Nov 2026; S2c2 cited l.2901 and l.2904). |
//
// S3c2 Task 1 (docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md, read 30 Nov 2026): the press's target, autoSelfCast and
// targeting mode. A key press is UseAction; its cast is 0x80cce0's, and the target choice is 0x80c790 (call at 0x80d727) with its try
// 0x80bc80. The record as above; EffectImplicitTargetA[0] at +0x158, Targets +0x40, AttributesEx5 +0x24, Ex6 +0x28.
//
// | Question | Answer | Where it shows (Wow.exe 12340) |
// | --- | --- | --- |
// | The CVar autoSelfCast | "Whether spells should automatically be cast on you if you don't have a valid target", default "1", flags 0x20; built at its default | Registered by 0x767fc0 at 0x51dbf8 (name 0xa025e4 pushed at 0x51dbee, help 0xa025f8, default 0x9e1464 = "1"); the object stored at 0xbd0920 (0x51dc02); the value at +0x30 (as stopAutoAttackOnTargetChange's, 0x524f61). Readers: 0x80cbd1 (in 0x80c790) and 0x80b9d0 (in 0x80b5d0), no other. |
// | (a) The press's mask | Targets adjusted by EffectImplicitTargetA[0] alone, one switch; 0x809610's loop over all three differs, so the press has its own (clientTargets.ts clientMask) | 0x80c790 reads +0x158 (0x80c79f) and +0x40 (0x80c7a5), switch at 0x80c7c5 (table 0x80cc44), the mask kept at 0xd3f4e0. Beside 0x809610's cases: 16 skips the unit (to targeting mode), 89 and 90. |
// | (b) A mask of 0 | Sent at once with no unit; the server takes the caster | 0x80ac90(0) at 0x80c8a3. Kits: Rune Tap, Blood Boil, Vampiric Blood, Icebound Fortitude, Blood Tap, Empower Rune Weapon; Tranquility, Nature's Swiftness, Barkskin. Innervate (A[0] 21) takes a unit, Death Coil (25) and Wild Growth (63) any unit (2); Death and Decay has Targets 0x40 (a ground spell). |
// | (c) The unit tried | The press's unit; 0 takes the selection; -1/-1 and -2/-1 skip the unit | 0x80c790, the selection 0xbd07b0 at 0x80cb48. UseAction and CastSpellByID pass the selection themselves when no unit is named (0x60abf0: 0x60ac17 → 0x60b029). |
// | (d) The try 0x80bc80 | By the mask: 8 party and assisted, 4 raid and assisted, 0x100 assisted, 0x80 attackable, 2 any, 0x8000/0x200 dead players; a dead unit (+0x48 below 1) only with UNIT_DYNFLAG_DEAD (+0x124 bit 0x20), the mask 0x8600 or AttributesEx2 0x1; the unit that fits is measured (squared 3D distance, inclusive at both ends) and refused with 0x61 SPELL_FAILED_OUT_OF_RANGE (0x803850's far flag) or 0x80 SPELL_FAILED_TOO_CLOSE | 0x80bc80: the dead test 0x80be2f–0x80be78, the mask tests 0x80be8e–0x80c136, 0x803850 at 0x80c2b1 (its flag in [ebp+0xb]), 0x808200 at 0x80c2de; 0x803850 compares min² and max² (decompiled). clientTargets.ts pressTargetFits. |
// | (e) The self-cast at 0x80cbd1 | When the try fails, autoSelfCast is set, and there is no unit, or the unit is a unit (OBJECT_FIELD_TYPE bit 0x8) that 0x7293d0(unit, 0) does not assist: the active player (0x4038f0) is tried with the same 0x80bc80, so its range always fits and a spell that cannot take the player still fails; then, the caster being the active player, 0 | 0x80cbd1–0x80cc00, 0x80bc80 at 0x80cc0c; 0x4cee50 (ecx = the caster: the active player?) at 0x80cc21 → 0 at 0x80cc3b; another caster (a pet) tries itself (0x80cc2c): not built. A named unit the client does not know, with a maximum above 100 yd, is sent untested (0x80cb6c–0x80cbab): not built. |
// | (f) A friend out of range | SPELL_FAILED_OUT_OF_RANGE (or TOO_CLOSE) locally, nothing sent, no self-cast, no targeting mode; before the cooldown test | 0x80cce0 calls 0x809610 with errors on the press's unit at 0x80d6ad, before 0x739650 at 0x80d6d1: a unit 0x809610 can take and 0x803850 refuses ends the press (0x80d6bd → 0x80d249); 0x61 at 0x8098fa, 0x80 at 0x8099c7. A unit 0x809610 cannot take goes on unmeasured. |
// | (g) A dead friend | Targeting mode, nothing sent | 0x809610 cannot take it (no UNIT_DYNFLAG_DEAD, below); 0x80bc80 fails at its dead test without an error (0x80be5a); 0x7293d0 reads no health and still assists: no self-cast; 0x80c790 returns 0 and the mask has no 0x80: 0x80d7f1. |
// | (h) An enemy targeted, an ally spell | The player | 0x80bc80 fails (0x100 and 0x7293d0 false); 0x7293d0 false at 0x80cbf9 → the player at 0x80cc0c. |
// | (i) No target, an ally spell | The player | 0x80cbdd: no unit → 0x80cc02. |
// | (j) autoSelfCast 0 (not offered) | (h) and (i) enter targeting mode | 0x80cbd7 → 0x80cc3b → 0, then 0x80d7ad. |
// | (k) Party and raid | 8 is party, 4 is raid, as SpellInfo.h's TARGET_FLAG_UNIT_PARTY 0x8 and _RAID 0x4 and spellRange.ts; the planner's note (8 raid) was wrong | 0x718ca0 (mask 8, at 0x80be8e and 0x8097f2) asks 0x5129f0 → 0x52c680: the player or the four party GUIDs at 0xbd1948; 0x718d70 (mask 4, at 0x80beed and 0x809815) asks 0x512a00: 0x52c680 or the raid roster 0x5726f0. |
// | (l) 0x80bc80 beside 0x809610 (spellRange.ts canTarget) | Different: the press has its own test (clientTargets.ts pressTargetFits); canTarget stays 0x809610's, for the press's range test and the buttons | Only 0x80bc80: the self test with AttributesEx1 0x80000 EXCLUDE_CASTER (0x80bda9–0x80bdc8); the mask 2 also with AttributesEx3 0x10000000 or Ex5 0x200000 (0x80bfae); 0x10000 a creature of type 12; 0x100 with AttributesEx6 0x200 (0x4f5f00 at 0x80c122); the mask from A[0] alone. Only 0x809610: the pet (implicit 5) as the unit. The same: UNIT_FLAG 0x10000 against Ex6 0x1000000 (0x80bddd), TargetCreatureType, the dead test, 8, 4, 0x100 with Ex6 >> 3 & 1 (0x80bf38, 0x80984b: spellRange.ts corrected), 0x80, 0x8000, 0x200. The plan's "shapeshift fields" are the creature-type test. |
// | (m) UseAction | The bar's key: UseAction 0x5ac000 → 0x5abbc0 (0x5ac05f) → 0x80da80 (0x5abe54) → 0x80da40 (0x80dba8) → 0x80cce0 with the selection as the unit. 0x80da80 adds before the cast: the spell waiting for a unit, pressed again, only ends targeting mode; a spell with ActiveIconID or a MOUNTED aura whose own aura the player holds is cancelled instead (clientToggleHeld, clientCancelAura: CMSG_CANCEL_AURA, a warrior's stance dropped; the critter and MOUNTED cases not built; 17 Dec 2026); the auto-ranged and auto-repeat spells toggle (0x6d71e0, 0xd397d0 → 0x807560: CMSG_CANCEL_AUTO_REPEAT_SPELL; not built) | 0x60abf0 with no unit token writes the selection (0x60b029); 0x80da80: 0x802cb0 at 0x80dae0 (0x8009b0: field 134, effect 28 or aura 78; then 0x802f80), 0x6d71e0, 0xd397d0, 0x7fd630 at 0x80db7a → 0x809a60 at 0x80db83. |
// | Targeting mode | 0x80c790's 0 in 0x80cce0: a unit -2/-1 is SPELL_FAILED_BAD_IMPLICIT_TARGETS 0xB; Attributes 0x200 without a main hand 0x32; a mask without 0x80 (or a unit -1/-1, or Ex5 0x800 with 0x10c) keeps the cast waiting for a unit; else 0xC SPELL_FAILED_BAD_TARGETS with a selection, 0xB without | 0x80d72f–0x80d7ea; 0xd3f4e4 = the cast at 0x80d7f1, the cursor 0x616270(2), 0x616800(0x1c). It ends at the send (0x80b4f6), at any local refusal of the waiting cast (0x808200 → 0x7fecc0 at 0x808b75; 0x7fee74–0x7fee85 clears 0xd3f4e4, 0xd3f4e0 and the cursor), at SpellStopTargeting, and at every later press that passes the dead test and the pending next-swing test (0x809a60 at 0x80d3ce). SpellIsTargeting 0x7fdcd0: 0xd3f4e4 set. |
// | SpellTargetUnit (0x80dc00) | The waiting spell tried at the unit with 0x80bc80: it fits and is sent (the mode ends), or is refused for its range (the error ends the mode), or does not fit (nothing; the mode stays). No 0x809610 and no cooldown test; a token naming no unit: 0x61 | 0x5191c0(2) and 0xd3f4e4; 0x80dbd0 → 0x80bc80(unit, 0 → 0xd3f4e4); 0x808200 with 0x61 for no unit. SpellCanTargetUnit 0x804190 → 0x803a50: not traced (not used). |
// | SpellStopTargeting (0x809e30) | Ends the mode; nothing is sent for the waiting cast | 0x806200(0xd3f4e4, 1, 1, 0x1b): CMSG_CANCEL_CAST only for a cast other than 0xd3f4e4; 0x7fecc0 at 0x806358 clears it. ToggleGameMenu calls it after SpellStopCasting (UIParent.lua l.2894); SECURE_ACTIONS.stop (SecureTemplates.lua l.395–400). |
// | A raid frame's click | SECURE_ACTIONS.target: in targeting mode SpellTargetUnit(unit), else TargetUnit(unit) | SecureTemplates.lua l.402–415 (enGB and deDE, read through ClientArchives 30 Nov 2026): "none" ClearTarget, SpellIsTargeting → SpellTargetUnit, CursorHasItem → DropItemOnUnit, else TargetUnit. |
// | TargetUnit (0x525a30) | Sets the selection through the target setter | 0x520190 (the token) → 0x5259e0 → 0x524bf0 at 0x525a20 (a known object, a party member 0x52d310 or a raid member 0x573200). |
// | A target change to a unit the player cannot attack, while attacking | The attack stops: CMSG_ATTACKSTOP 0x142, then CMSG_CANCEL_CAST 0x12F for a pending next-swing spell (Attributes 0x404); the selection stays on the new unit (clientTarget) | 0x524bf0 → 0x6e4950(sel, 0, 0) (0x524f98) → 0x6e2610 (0x6e4a99, without an auto-ranged spell). 0x6e2610 asks 0x729a70 (0x6e26a8): a player not mounted (+0x9c0, UNIT_FIELD_MOUNTDISPLAYID copied from descriptor +0xfc at 0x73fde8; tests 0x729ace–0x729b00) is answered by the target's health or UNIT_DYNFLAG_DEAD (0x729b02–0x729b1c) and then UnitCanAttack 0x729740 (0x729b21; Lua UnitCanAttack 0x60d730 calls it at 0x60d786). Failing it while attacking (0x71af90 at 0x6e26b3) → 0x6e1660 (0x6e26c2): attacking (or a swing sent, +0xa28) → 0x7559e0 (0x6e1690), which writes 0x142 (push 0x7559ec) and sends it (0x6b0b50 at 0x755a1a); then 0x806480 (0x6e1695) walks the list of casts (0xaf5254) and calls 0x806200(cast, 0, 1, 0x1b) for each with Attributes 0x404, which sends 0x12F (push 0x8062bb). The rest of 0x6e1660 is the auto-repeat spell (0x7fe180, 0x807560: none built), local flags (+0x1858) and a tutorial (0x530840(0x37), level above 1): no packet. 0x6e4950's distance test (ERR_OUT_OF_RANGE 0x86, 0x6e49a9–0x6e4a34) runs only mounted, without +0xa30 0x10000000 or a vehicle seat that can attack (0x715f70): no mount in the training. |
// | The bar's range (IsActionInRange 0x5a9d50) | The selection only, by 0x809610 without errors: an ally spell with an enemy selected is nil (not drawn far); no self-cast | 0x5a9d50 → 0x5a94c0 (unit 0 unless named) → 0x809610 (errors off), which takes the selection for 0. |
// | The bar's usable state (IsUsableAction 0x5a7e60) | A cache written by the bar's update: 0x5a9e20 calls 0x80b5d0 (at 0x5aa1f7) with unit 0; 0x80b5d0's target aura tests (TargetAuraState and the others) read the player when autoSelfCast is set and there is no selection, or A[0] is 21, 35, 57 or 61 and the selection is not assisted | Writes at 0x5aa3c4 and 0x5aa3cb (0xc1ded8, 0xc1dc98), read at 0x5a7e96; 0x80b9d0–0x80ba1c. Swiftmend with the dummy selected is usable by the player's own aura state. |
// | The dead player's dynamic flags | A dead raid player has no UNIT_DYNFLAG_DEAD 0x20: AzerothCore sets it only in HandleFeignDeath | SpellAuraEffects.cpp l.3053, cleared l.3070; Player.cpp l.4672 clears all (grep of .pb-build/src/server/game, 30 Nov 2026). clientTargets.ts rangeTargetOf: dynamicFlags 0. |
//
// S6c2 Task 1 (docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md, read 6 Dec 2026): the Protection Paladin's presses. One rule was
// not built: Righteous Defense 31789 carries AttributesEx5 0x800 SPELL_ATTR5_IMPLIED_TARGETING (record +0x24; SharedDefines.h l.566,
// "client only"), which clientMask refused until now. The descriptor pointer at unit +0xd0 points past the six object fields, so +0x30
// is UNIT_FIELD_TARGET (index 0x12), as +0x48 is the health (0x18) and +0xd4 UNIT_FIELD_FLAGS (0x3b).
//
// | Question | Answer | Where it shows (Wow.exe 12340) |
// | --- | --- | --- |
// | 0x7ffc40, the implied target (ECX the unit, EBX the needed-target mask, EAX the record, the stack argument the caster) | A mask with 0x10c (ally, party, raid): a unit the caster can attack gives way to its UNIT_FIELD_TARGET, if the caster assists that one and it passes the mask (8 a party member, 4 a raid member, or 0x100), else 0; a unit it cannot attack stays. A mask with 0x80 and none of 0x10c: a unit the caster assists gives way to its target if the caster can attack that one, else 0; any other unit stays. Any other mask: the unit | 0x7ffc44 tests 0x10c; UnitCanAttack 0x729740 at 0x7ffc5a; the target's GUID from +0xd0 → +0x30/+0x34, looked up by 0x4d4db0 at 0x7ffc81 (0x7ffd34); UnitCanAssist 0x7293d0 at 0x7ffcae (with AttributesEx6 >> 3 & 1, 0x7ffc8f–0x7ffc97) and 0x7ffd11; 0x718ca0 at 0x7ffcbf, 0x718d70 at 0x7ffcd4, 0x100 at 0x7ffcdd; 0 at 0x7ffce5 and 0x7ffd4e; the unit at 0x7ffd56. Its callers (xref.py calls 7ffc40): 0x80973f, 0x80c8f0, 0x80bd73 and 0x803b1f (SpellCanTargetUnit's 0x803a50, not used). clientTargets.ts impliedTarget. |
// | The range test 0x809610 | For a unit and a spell with Ex5 0x800 the unit becomes 0x7ffc40's (with the 16-bit mask); 0 ends the test unmeasured, so no range refusal | 0x809730 tests +0x24 0x800; 0x7ffc40 at 0x80973f; 0 → 0x8099be (return 0); else edi = the new unit (0x809752) |
// | The target choice 0x80c790 | Before the try: the press's unit (UseAction's selection) looked up and given to 0x7ffc40; another unit answered is taken (its GUID); no unit, or 0, adds 0x80 to the mask. `(mask & 8) \| 0x104` (0x80c912–0x80c915) is never 0, so the 0x80 always comes and the 0x100 branch at 0x80c924 is dead | 0x80c8b4 (+0x24 0x800), 0x4d4db0 at 0x80c8d1, 0x7ffc40 at 0x80c8f0, 0x80c901–0x80c909, 0x80c90b–0x80c92d |
// | The try 0x80bc80 | The unit becomes 0x7ffc40's (0 fails silently); the mask (the global 0xd3f4e0, so the later self-cast try and 0x80cce0's answer see it) loses 0x80 if it has 0x10c, else 0x100 if it has 0x80; the fit writes the new unit into the cast's target, so the send goes there | 0x80bd52 (+0x24 0x800), 0x7ffc40 at 0x80bd73, 0 → 0x80c2f5 (return 0); 0x80bd83–0x80bda4; the target written at 0x80c143–0x80c15f (and the other fits) from edi = the new unit (0x80bd86) |
// | 0x80cce0 on 0 for an implied spell | A mask with 0x80 waits for a unit (targeting mode) instead of BAD_TARGETS when the spell has Ex5 0x800 and the mask 0x10c | 0x80d7b7–0x80d7c8 (as the targeting-mode row above) |
// | Righteous Defense (mask 0x100, Ex1 0x80000 EXCLUDE_CASTER, A [21, 1, 0], range 40) | The boss selected and attacking a friend: sent at the friend. The boss attacking the paladin himself: the try at himself fails (EXCLUDE_CASTER), he assists himself so no self-cast, targeting mode. The boss without a target, or nothing selected: the mask 0x180, the try fails, the self-cast try at himself takes the 0x80 off again (0x80bd94) and fails; targeting mode. A friend selected: at the friend (the server refuses a friend without attackers, BAD_TARGETS). Himself selected: targeting mode. The spec (S6 design, S6c2) has him land on himself with the boss selected: the binary differs, and wins | the rows above; EXCLUDE_CASTER at 0x80bdbe; the self-cast at 0x80cbd1 |
// | The rest of the kit (characters.json, 6 Dec 2026) | No other new rule. Mask 0, sent with no unit: Holy Shield (A[0] 1), Consecration (18), Holy Wrath (22), Divine Plea (1), Divine Sacrifice (1), Divine Protection (0). The selection (0x80): the three judgements, Shield of Righteousness, Hammer of the Righteous, Avenger's Shield, Exorcism, Hammer of Wrath, Hand of Reckoning (6). An ally (0x100): Sacred Shield and Lay on Hands (21), self-cast with an enemy selected (0x80cbd1). Only Righteous Defense has Ex5 0x800 or Ex1 0x80000 | 0x80c790's switch (0x80c7c5) as clientMask |
// Unproven, named: 0x803a50 (SpellCanTargetUnit's use of 0x7ffc40); 0x7ffc40's lookup of a target the client does not hold (0x4d4db0 → 0:
// the engine's units are all known).
//
// S7c2 Task 1 (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md, read 7 Dec 2026): the Discipline Priest's presses. Her spells'
// Targets, A[0] and AttributesEx1–6 from characters.json (the 17 ids of KITS "priest:healer"); the try's attribute tests in 0x80bc80
// (record copy at ebp−0x2b0: Attributes −0x2a0 0x20 at 0x80bd16, Ex1 −0x29c 0x80000 at 0x80bdbe, Ex2 −0x298 0x1 at 0x80be51, Ex3 −0x294
// 0x10000000 at 0x80bfae, Ex5 −0x28c 0x800 at 0x80bd52 and 0x200000 at 0x80bfba, Ex6 −0x288 0x1000000 at 0x80bde6, 0x8 at 0x80bf21 and
// 0x200 at 0x80c110) meet only Binding Heal's Ex1 0x80000 among her spells.
//
// | Question | Answer | Where it shows (Wow.exe 12340) |
// | --- | --- | --- |
// | 0x80c790's switch for her A[0] values | Index A[0] − 1 (0x80c7a8) into the byte table 0x80cc78, then the jump table 0x80cc44 (read with pefile): 1 → 0x80c7cc (clears 0x400; her Targets 0 stay 0: no unit), 21 → 0x80c7e6 (or 0x100), 25 → 0x80c7f6 (or 2), 57 → 0x80c7e1 (or 4) | 0x80c7c5; the case bodies 0x80c7cc–0x80c7f9 |
// | Penance 53007 and Dispel Magic 988 (Targets 0, A[0] 25: mask 2) | 0x80bc80's mask-2 test takes any unit without UNIT_FLAG 0x100 (the engine's units carry none). The boss selected: the try fits once 0x809610 measured him within the hostile 30 yd (row (f)): sent at the boss, no self-cast. A friend selected: at the friend, within the friendly 40 yd (0x7ff480 picks the friendly pair for a unit the caster assists; spellRange.ts). Nothing selected: 0x80cbd1 with no unit, the try at herself fits: at herself. Their other attributes reach no test: Penance Ex5 0x2200 (0x80bfba reads 0x200000), Dispel Magic Ex6 0x800000 (0x80bde6 reads 0x1000000, 0x80c110 0x200) | 0x80bf94–0x80bfc4 (mask 2), 0x80cbd1 (the self-cast), 0x809610 at 0x80d6ad |
// | Prayer of Mending 48113 (A[0] 57: mask 4, raid) | A raid member she assists (0x718d70 at 0x80beed, row (k)); the boss selected: the self-cast at herself (0x80cbd1) | 0x80c7e1, 0x80beed |
// | Binding Heal 48120 (mask 0x100, A [21, 1, 0], Ex1 0x80000 EXCLUDE_CASTER) | The boss selected: the try at him fails (0x100, not assisted), the self-cast try at herself fails at EXCLUDE_CASTER (the unit's GUID is the player's, 0x80bda9–0x80bdc8 → 0x80c2f5); the mask has no 0x80, so the client enters targeting mode (0x80d7ad → 0x80d7f1). The same with herself or nothing selected. It goes out only at a friend: the selection, or a raid frame's click in targeting mode (SpellTargetUnit). The S7 design (S7c2) had it land on her with the boss selected (0x80cbd1): the binary differs, and wins [Fable, 6 Dec 2026] | 0x80bda9–0x80bdc8; 0x80cbd1; 0x80d7ad |
// | The other ally spells (A[0] 21, mask 0x100) | PW:S, Flash Heal, Greater Heal, Renew, Prayer of Healing, Pain Suppression, Power Infusion, Abolish Disease: at a friend; at herself with an enemy or nothing selected (rows (h), (i)) | 0x80c7e6, 0x80cbd1 |
// | No unit (mask 0) | Divine Hymn, Hymn of Hope, Inner Focus, Desperate Prayer, Inner Fire (A[0] 1): sent with no unit (row (b)) | 0x80c7cc, 0x80ac90(0) at 0x80c8a3 |
// | IsUsableAction's aura-spell tests in 0x80b5d0 (record: CasterAuraSpell +0x60, TargetAuraSpell +0x64, ExcludeCasterAuraSpell +0x68, ExcludeTargetAuraSpell +0x6c; Spell.dbc fields 24–27) | +0x60 not held by the player refuses (0x80b915–0x80b93b); +0x68 held by the player refuses (0x80b941–0x80b967); +0x64 and +0x6c are looked up at 0x80b96d–0x80b97f, the unit chosen at 0x80b9a2–0x80ba11 (the selection; under autoSelfCast the player when there is none, or when A[0] is 21, 35, 57 or 61 and 0x7293d0 does not assist the selection); +0x64 not held by that unit refuses (0x80ba7e–0x80ba9d) and +0x6c held by it refuses (0x80ba9f–0x80babe). Each refusal is lifted when 0x72aaf0(record) answers true. So PW:S's button (ExcludeTargetAuraSpell 6788) is unusable at a Weakened Soul holder, and at herself when nothing or an enemy is selected and she holds it: actionBar.ts buttonState's DIMS ("aura") matches; no change | 0x80b915–0x80babe |
// | 0x72aaf0(record), the exception | Walks from the player up the GUID at descriptor +0x28 (0x72ab10–0x72ab46, 0x4d4db0) to the top unit, then asks 0x7283a0(0x106, record) at 0x72ab4c: aura type 262 SPELL_AURA_ABILITY_IGNORE_AURASTATE (SpellAuraDefines.h l.325) affecting the spell. The priest holds no such aura | 0x72aaf0–0x72ab5a |
// | The rest | No kit spell reaches a rule that clientMask, pressTargetFits or impliedTarget does not build: no code change | as above |
// Unproven, named: 0x7283a0's test of whether a held aura of type 262 affects the record (its loop over the auras from 0x7283d3 is not
// read); which descriptor field +0x28 is (the walk's link to the controlling unit).
//
// The reference client's earlier reading (src/world/Spells.ts cast(), l.279–321) says the same for the mask-0 send, the range refusal
// before the choice (0x809610), the self-cast and the enemy spell's two refusals. It differs, and is left so: it takes 0x80bc80 as
// 0x809610's test (canTarget), its mask from all three implicit targets, and a ground spell straight into targeting mode.
//
// Unproven, named: the client's other local refusals in 0x80cce0's path (its power and reagent tests 0x8091d0 and 0x8093d0, which stand
// before the range test, and 0x739650's other codes: charmed, stunned, silenced, pacified, shapeshift) are not built here: the server's
// CheckCast refuses the same casts (castFailed), with the server's code, after the packet; so a press without mana at a friend out of
// range shows OUT_OF_RANGE where the client shows the power error. The range and target tests are traced (S3c2 Task 1), with these
// left: SPELLMOD_RANGE in the client's range (0x7fd970(record, 5)), which clientTargets.ts refuses; the reaction table of 0x7251c0 that
// UnitCanAssist reads (the engine's isValidAssistTarget stands for it); the pet and game-object branches. A ground spell (Targets 0x40)
// waits for its point (clientTargetGround, clientGroundDecal; 18 Dec 2026). Whether SMSG_CAST_FAILED clears the client's GCD entry
// (0x7fecc0 sends the failure events; no history write was found) is not traced; with no latency the server's GCD is the same as the
// client's. That the list of casts keeps a next-swing spell until its swing's SMSG_SPELL_GO is read from 0x805100's removal at a cast's
// end (0x8054f0), not traced from the SPELL_GO handler (0x80fee0). Where WoWee or benilla-wotlk state these rules was not compared.

import type { Unit, World } from "./types.ts";
import { hasAttr, spellInfo, type SpellInfo } from "./spells/data.ts";
import { applyModF, auraEffectsOfType, isAffected, OP } from "./spells/mods.ts";
import { destOf } from "./spells/castable.ts";
import type { Intent } from "./spells/castable.ts";
import { casterState } from "./spells/state.ts";
import { serverAttack, serverAttackStop, serverCancelAura, serverCancelCast, serverCastRequest } from "./spells/spellQueue.ts";
import { formFlagsOf, recordOf } from "./spells/data.ts";
import { isPositiveSpell } from "./spells/procs.ts";
import { summonPropertiesOf } from "./spells/summonData.ts";
import { heldForm } from "./spells/stealth.ts";
import { spellRange, spellReach, targetMask } from "./spellRange.ts";
import { clientMask, impliedTarget, isImpliedTargeting, pressTargetFits, rangeSpellOf, rangeTargetOf, rangeUnitOf } from "./clientTargets.ts";
import { isValidAssistTarget } from "./spells/friendly.ts";
import { isAttackable } from "./units.ts";

/** Attributes 0x4 | 0x400 (ON_NEXT_SWING_NO_DAMAGE, ON_NEXT_SWING); AttributesEx1 0x200 INITIATE_COMBAT; AttributesEx2 0x100000 INITIATE_COMBAT_POST_CAST (SharedDefines.h l.372, 380, 416, 464). */
const NEXT_SWING = { ex: 0, bit: 0x404 }, INITIATE_COMBAT = { ex: 1, bit: 0x200 }, INITIATE_COMBAT_POST_CAST = { ex: 2, bit: 0x100000 };
/** Attributes 0x800000 SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD (SharedDefines.h l.393): 0x80cce0's CASTER_DEAD test skips it. */
const ALLOW_CAST_WHILE_DEAD = { ex: 0, bit: 0x800000 };

/** The client's local refusals that are built, by their SpellCastResult names (src/generated/protocol.ts). */
export type ClientRefusal = "SPELL_FAILED_CASTER_DEAD" | "SPELL_FAILED_NOT_READY" | "SPELL_FAILED_OUT_OF_RANGE" | "SPELL_FAILED_TOO_CLOSE"
  | "SPELL_FAILED_BAD_TARGETS" | "SPELL_FAILED_BAD_IMPLICIT_TARGETS" | "SPELL_FAILED_NOT_SHAPESHIFT" | "SPELL_FAILED_ONLY_SHAPESHIFT";
/**
 * A press's outcome: sent (and whether an attack swing followed), refused locally with the client's error, dropped without a word (the
 * pending next-swing spell; the spell waiting for a unit pressed again, which only ends targeting mode), or waiting for a unit
 * (targeting mode).
 */
export type PressResult = { sent: true; attack: boolean } | { sent: false; refused: ClientRefusal } | { sent: false; dropped: "pending" | "stopTargeting" | "heldForm" | "heldAura" }
  | { sent: false; targeting: true };
/** A press: its spell and, when it names one, its unit (UseAction's or CastSpellByID's unit argument); none takes the selection. */
export type PressIntent = Omit<Intent, "target"> & { target?: number };

/** CVar autoSelfCast (registered at 0x51dbee, default "1" at 0x9e1464, its object at 0xbd0920, value +0x30). Only its default is built. */
const AUTO_SELF_CAST = true;
/** Targets 0x40 TARGET_FLAG_DEST_LOCATION (SpellInfo.h): a ground spell. */
const DEST_LOCATION = 0x40;

/** A unit of the world by id; one the world does not hold is an error (0x80c790's unknown-object send, 0x80cb6c–0x80cbab, is not built). */
function unitOf(world: World, id: number): Unit {
  const u = world.units[id];
  if (!u) throw new Error(`the client names unit ${id}, which the world does not hold (0x80c790 at 0x80cb6c: not built)`);
  return u;
}

/**
 * The press's range test (0x80cce0 → 0x809610 with errors, at 0x80d6ad, before the cooldown test at 0x80d6d1): the press's unit, else
 * the selection, measured when 0x809610 can take it (spellRange.ts canTarget, 0x7ff480, 0x803850): SPELL_FAILED_OUT_OF_RANGE 0x61
 * (0x8098fa) or SPELL_FAILED_TOO_CLOSE 0x80, and the press ends (0x80d6bd). A unit it cannot take is not measured: null. For a spell with
 * SPELL_ATTR5_IMPLIED_TARGETING (0x809730) the unit measured is 0x7ffc40's with 0x809610's own 16-bit mask (0x80973f); none ends the
 * test unmeasured (0x8099be) (S6c2 Task 1).
 */
export function clientRangeRefusal(world: World, unit: Unit, spell: SpellInfo, named: number | undefined): ClientRefusal | null {
  const id = named ?? unit.target;
  if (id === null) return null;
  const range = rangeSpellOf(spell, unit);
  let measured: Unit | null = unitOf(world, id);
  if (isImpliedTargeting(spell)) measured = impliedTarget(world, unit, spell, targetMask(range).mask & 0xffff, measured);
  if (!measured) return null;
  const reach = spellReach(range, rangeUnitOf(unit), rangeTargetOf(world, unit, measured));
  return reach === "far" ? "SPELL_FAILED_OUT_OF_RANGE" : reach === "close" ? "SPELL_FAILED_TOO_CLOSE" : null;
}

/**
 * The press's target (0x80c790 at 0x80d727, and 0x80cce0's answer to its 0 at 0x80d72f–0x80d7ea; S3c2 Task 1): `{ send: id }`
 * (CMSG_CAST_SPELL with TARGET_FLAG_UNIT), `{ send: null }` (no unit: a mask of 0, 0x80ac90(0) at 0x80c8a3), a local refusal, or
 * targeting mode. `named`: UseAction's or CastSpellByID's unit; undefined takes the selection (0xbd07b0 at 0x80cb48). In its order:
 * - the mask (clientMask: Targets with EffectImplicitTargetA[0]); 0 sends no unit;
 * - a ground spell (Targets 0x40): targeting mode, its point from the ground click (clientTargetGround, 0x80c340);
 * - 0x80bc80 at the unit (clientTargets.ts pressTargetFits) at 0x80cbc1: it fits, sent there. Its own range refusal (0x80c2de) is not
 *   reached for the kits, as 0x809610 measured the same unit with the same mask before (clientRangeRefusal): an error if it is;
 * - autoSelfCast (0x80cbd1): no unit, or a unit 0x7293d0 does not assist (isValidAssistTarget): the player tried the same way
 *   (0x80cc0c); else, the caster being the active player, 0 (0x80cc3b);
 * - 0x80cce0 on 0: a mask without 0x80 waits for a unit (0x80d7ad → 0x80d7f1); else SPELL_FAILED_BAD_TARGETS with a selection
 *   (0x80d7e1), SPELL_FAILED_BAD_IMPLICIT_TARGETS without (0x80d74b).
 * SPELL_ATTR5_IMPLIED_TARGETING (S6c2 Task 1; Righteous Defense): before the try, the unit becomes 0x7ffc40's (0x80c8b4–0x80c909), and no
 * unit or no answer adds 0x80 to the mask (0x80c90b–0x80c92d: `(mask & 8) | 0x104` is never 0); in each try the unit becomes 0x7ffc40's
 * again (none fails, 0x80bd7d) and the mask loses 0x80 if it has 0x10c, else 0x100 if it has 0x80 (0x80bd88–0x80bda4). The mask is the
 * client's global 0xd3f4e0, so the self-cast try and the answer on 0 read it as the tries left it; an implied spell whose mask has 0x10c
 * waits for a unit instead of a refusal (0x80d7b7–0x80d7c8).
 * Pure: it reads, the caller acts.
 */
export function clientCastTarget(world: World, unit: Unit, spell: SpellInfo, named: number | undefined):
  { send: number | null } | { refused: ClientRefusal } | { targeting: true } {
  let mask = clientMask(spell);
  if (mask === 0) return { send: null };
  // A ground spell (ground targeting, 18 Dec 2026): 0x80c790's switch has no case for its A[0] (28, 16, 8 in the kits), so the mask stays
  // Targets 0x40; 0x80bc80 has no test for 0x40 and fits no unit (it falls to 0x80c31e), the self-cast try fails the same way, and 0x80cce0
  // on 0 keeps a mask without 0x80 waiting (0x80d7ad → 0x80d7f1): targeting mode, the point to come from the ground click (clientTargetGround).
  // A ground spell with a unit bit beside 0x40 (0x80bc80 would fit the unit and leave 0x40 waiting) is none of the kits'.
  if (mask & DEST_LOCATION) {
    if (mask !== DEST_LOCATION) throw new Error(`spell ${spell.id}: a ground spell whose press mask has more than Targets 0x40 (${mask.toString(16)}) is not built`);
    return { targeting: true };
  }
  const implied = isImpliedTargeting(spell);
  let id = named ?? unit.target;
  if (implied) {
    const answer = id === null ? null : impliedTarget(world, unit, spell, mask, unitOf(world, id));
    if (answer === null) mask |= 0x80;
    else id = answer.id;
  }
  const target = id === null ? undefined : unitOf(world, id);
  /** 0x80bc80: the unit the press is sent at, or null. */
  const tried = (u: Unit): Unit | null => {
    let at = u;
    if (implied) {
      const answer = impliedTarget(world, unit, spell, mask, u);
      if (answer === null) return null;
      at = answer;
      if (mask & 0x10c) mask &= ~0x80;
      else if (mask & 0x80) mask &= ~0x100;
    }
    const fit = pressTargetFits(world, unit, spell, mask, at);
    if (fit === "far" || fit === "close") throw new Error(`spell ${spell.id} at ${at.name}: 0x80bc80's own range refusal (0x80c2de) after 0x809610 passed is not built`);
    return fit === "fits" ? at : null;
  };
  const sent = target ? tried(target) : null;
  if (sent) return { send: sent.id };
  if (AUTO_SELF_CAST && (!target || !isValidAssistTarget(world, unit, target))) {
    const self = tried(unit);
    if (self) return { send: self.id };
  }
  if ((mask & 0x80) === 0 || (implied && mask & 0x10c)) return { targeting: true };
  return { refused: unit.target !== null ? "SPELL_FAILED_BAD_TARGETS" : "SPELL_FAILED_BAD_IMPLICIT_TARGETS" };
}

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

/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (Attributes), SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (AttributesEx2) (SharedDefines.h). */
const NOT_SHAPESHIFTED = 0x10000, ALLOW_WHILE_NOT_SHAPESHIFTED = 0x80000;
/** SpellShapeshiftForm flags1: SHAPESHIFT_FLAG_STANCE 0x1, SHAPESHIFT_FLAG_DONT_AUTO_UNSHIFT 0x100, SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS 0x400 (UnitDefines.h l.107–117). */
const FLAG_STANCE = 0x1, DONT_AUTO_UNSHIFT = 0x100, CAN_ONLY_CAST_SHAPESHIFT_SPELLS = 0x400;
/** CVar autoUnshift (string at 0xa02868, registered at 0x51da9f, its object at [0xbd0904], value +0x30). Only its default "1" (0x9e1464) is built. */
const AUTO_UNSHIFT = true;

/**
 * The client's shapeshift check of a cast (0x72bac0): null when the spell may be cast in the player's form, else its SpellCastResult. Its form
 * is UNIT_FIELD_BYTES_2's byte (+0x1d3), none while +0x9f4 is set (not reached here). StancesNot holding the form (0x7fe890): 0x44
 * SPELL_FAILED_NOT_SHAPESHIFT; Stances holding it (0x7fe850): fine. In a form without SHAPESHIFT_FLAG_STANCE (0x721ca0): 0x44 for
 * SPELL_ATTR0_NOT_SHAPESHIFTED or a form of SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS; out of one, SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED
 * is fine. Then Stances set: 0x5e SPELL_FAILED_ONLY_SHAPESHIFT. Each refusal, 0x44 and 0x5e alike, yields to a held SPELL_AURA_MOD_IGNORE_SHAPESHIFT
 * 275 affecting the spell (0x7283a0(0x113) before each, read 17 Dec 2026): Warbringer 57499's effect 1 for the protection warrior's Charge
 * and Intercept. 0x7283a0's affect test is not traced; the server's (AuraEffect::IsAffectedOnSpell, mods.ts isAffected) stands in.
 */
function clientShapeshift(unit: Unit, spell: SpellInfo): "SPELL_FAILED_NOT_SHAPESHIFT" | "SPELL_FAILED_ONLY_SHAPESHIFT" | null {
  const failed = shapeshiftCheck(unit, spell);
  if (failed && auraEffectsOfType(unit, MOD_IGNORE_SHAPESHIFT).some((e) => isAffected(spell, e.family, e.classMask))) return null;
  return failed;
}
/** SPELL_AURA_MOD_IGNORE_SHAPESHIFT 275 (0x113). */
const MOD_IGNORE_SHAPESHIFT = 275;
function shapeshiftCheck(unit: Unit, spell: SpellInfo): "SPELL_FAILED_NOT_SHAPESHIFT" | "SPELL_FAILED_ONLY_SHAPESHIFT" | null {
  const form = unit.sheet?.form ?? 0;
  const mask = form ? (1 << (form - 1)) >>> 0 : 0;
  if (mask & (spell.stancesNot >>> 0)) return "SPELL_FAILED_NOT_SHAPESHIFT";
  if (mask & (spell.stances >>> 0)) return null;
  const flags = form ? formFlagsOf(form) : 0;
  if (form && !(flags & FLAG_STANCE)) {
    if (spell.attributes & NOT_SHAPESHIFTED) return "SPELL_FAILED_NOT_SHAPESHIFT";
    if (flags & CAN_ONLY_CAST_SHAPESHIFT_SPELLS) return "SPELL_FAILED_NOT_SHAPESHIFT";
  } else if ((spell.cast.attributesEx[1] ?? 0) & ALLOW_WHILE_NOT_SHAPESHIFTED) return null;
  return spell.stances ? "SPELL_FAILED_ONLY_SHAPESHIFT" : null;
}

/**
 * The autoUnshift predicate (0x71b130, its only reader of the CVar at 0x71b163): the active player, the CVar on, not mounted ([0xbd0900]),
 * and the current form's flags without SHAPESHIFT_FLAG_DONT_AUTO_UNSHIFT (SpellShapeshiftForm flags1 & 0x100).
 */
function autoUnshifts(unit: Unit): boolean {
  const form = unit.sheet?.form ?? 0;
  return AUTO_UNSHIFT && form !== 0 && (formFlagsOf(form) & DONT_AUTO_UNSHIFT) === 0;
}

/**
 * The cast send's shapeshift step (0x80ac90, Spell_C.cpp): the client check (0x72bac0) failing with ONLY_SHAPESHIFT, or with autoUnshift
 * off, refuses the press (0x808200); failing otherwise, 0x726ce0 cancels the form first and the cast goes on. 0x726ce0 (read 17 Dec 2026):
 * for the player moving himself, not waiting for a cancelled form (+0x9f4) and in a form (UNIT_FIELD_BYTES_2 +0x1d3), every aura entry with
 * AFLAG_POSITIVE (+0xc & 0x10, 0x726d6c) whose spell has a SPELL_AURA_MOD_SHAPESHIFT 0x24 effect of the current form (0x71af70 at 0x726db2) goes to 0x802f80 (0x726dca,
 * clientCancelAura): a druid's form or Shadowform on the sheet (specs.ts STANCE_SPELLS), a held Ghost Wolf or Stealth.
 */
function unshiftRefusal(world: World, unit: Unit, spell: SpellInfo, at: number): ClientRefusal | null {
  const failed = clientShapeshift(unit, spell);
  if (!failed) return null;
  if (failed === "SPELL_FAILED_ONLY_SHAPESHIFT" || !autoUnshifts(unit)) return failed;
  const form = heldForm(unit);
  for (const a of clientAuras(unit)) {
    const record = recordOf(a.spell);
    if (!record?.effects.some((e) => e.aura === MOD_SHAPESHIFT && e.misc === form) || !positiveFlag(a)) continue;
    // 0x71af70 reads the form again for each effect: 0 once 0x802f80 cancelled it (0x721cf0 sets +0x9f4), so no later entry matches.
    if (clientCancelAura(world, unit, spellInfo(a.spell), at) === "sent") break;
  }
  return null;
}

/**
 * The player's aura entries as the client lists them (the unit's +0xc50 array, or the one at +0xc58 when +0xdd0 is -1; 0x18 bytes each: the
 * spell id at +8, the flags at +0xc; 0x4f8850 their count): the runner's and the models' auras on the unit and the sheet's (its stance,
 * self buffs and passives), each with its caster.
 */
function clientAuras(unit: Unit): { spell: number; source: number }[] {
  return [...(unit.sheet?.auras ?? []).map((spell) => ({ spell, source: unit.id })), ...unit.auras.map((a) => ({ spell: a.spell, source: a.source }))];
}

/**
 * AFLAG_POSITIVE 0x10, the entry's flags byte +0xc that 0x802cb0 and 0x726ce0 read, as AuraApplication::_InitFlags sets it (SA l.124–159):
 * cast by the holder or an enemy, no negative effect of the applied mask; by a friend, any positive one. [I] SpellInfo::IsPositive of the
 * spell (procs.ts isPositiveSpell) stands for both, as auras.ts purgeNegative's: they differ only for a spell of mixed effects.
 */
function positiveFlag(aura: { spell: number }): boolean {
  const record = recordOf(aura.spell);
  if (!record) throw new Error(`aura ${aura.spell}: its AFLAG_POSITIVE (AuraApplication::_InitFlags SA l.124–159) needs its record, which is not exported`);
  return isPositiveSpell({ ...record, id: aura.spell });
}

/** SPELL_EFFECT_SUMMON 28; SPELL_AURA_MOD_SHAPESHIFT 36, SPELL_AURA_MOUNTED 78, SPELL_AURA_CONTROL_VEHICLE 236 (SharedDefines.h, SpellAuraDefines.h). */
const SUMMON = 28, MOD_SHAPESHIFT = 36, MOUNTED = 78, CONTROL_VEHICLE = 236;
/** SummonProperties Slot 5 (SUMMON_SLOT_MINIPET, field 4 at +0x10): 0x8009b0's critter. */
const CRITTER_SLOT = 5;
/** 0x76be10, 0x7fdf20's test of each Effect: APPLY_AURA 6, APPLY_AREA_AURA_PARTY 35, _RAID 65, _PET 119, _FRIEND 128, _ENEMY 129, _OWNER 143. */
const CLIENT_AURA_EFFECTS: ReadonlySet<number> = new Set([6, 35, 65, 119, 128, 129, 143]);
/** AttributesEx SPELL_ATTR1_TOGGLE_FAR_SIGHT 0x2000, SPELL_ATTR1_IS_CHANNELED 0x4 (SharedDefines.h). */
const TOGGLE_FAR_SIGHT = 0x2000, IS_CHANNELED = 0x4;
/** SpellShapeshiftForm.dbc flags (field 19, +0xc) bit 2: 0x802f80 keeps the form, nothing sent. */
const FORM_KEPT_ON_PRESS = 0x2;

/** 0x8009b0's effect 0: SPELL_EFFECT_SUMMON (field 71) of a SummonProperties (EffectMiscValueB[0], field 113) of slot 5. */
const summonsCritter = (spell: SpellInfo): boolean => {
  const e0 = spell.effects.find((e) => e.i === 0);
  return e0?.effect === SUMMON && summonPropertiesOf(e0.miscB).slot === CRITTER_SLOT;
};

/**
 * 0x802cb0 (record, player; read 17 Dec 2026), UseAction's toggle test (0x80da80 at 0x80dae0) and GetActionTexture's active icon (0x5a97f0 at
 * 0x5a995f: the button shows ActiveIconID while it holds): whether the player holds the spell's own aura.
 * - 0x8009b0 first (0x802cd6): a spell without ActiveIconID (field 134) is none unless its effect 0 summons a critter or its first aura
 *   (field 95) is SPELL_AURA_MOUNTED 78;
 * - each SPELL_EFFECT_SUMMON effect (0x802d20–0x802d9e): the player's vehicle of the summoned entry (+0xf60: none in the training) or, for
 *   effect 0's SummonProperties of slot 5, the critter it summoned (UNIT_FIELD_CRITTER): the critter's toggle (CMSG_DISMISS_CRITTER 0x48d in
 *   0x802f80) is not built;
 * - then the aura entries (clientAuras): one of the spell's id with AFLAG_POSITIVE is held (0x802d9e–0x802e53, the flag at 0x802e45). Its break (0x802e07–0x802e16), a MOD_SHAPESHIFT
 *   spell while the player waits for a cancelled form (+0x9f4, set by 0x721cf0 in clientCancelAura), is not reached: the runner handles the
 *   cancel at the press's ms, with no latency;
 * - else a MOUNTED spell's mount (0x802e63–0x802f62): not built (no mount in the training).
 */
export function clientToggleHeld(unit: Unit, spell: SpellInfo): boolean {
  const e0 = spell.effects.find((e) => e.i === 0);
  if (!spell.cast.activeIcon && !summonsCritter(spell) && e0?.aura !== MOUNTED) return false;
  if (spell.effects.some((e) => e.effect === SUMMON) && summonsCritter(spell)) throw new Error(`spell ${spell.id}: the critter's toggle (0x802cb0's summon loop, CMSG_DISMISS_CRITTER in 0x802f80) is not built`);
  if (clientAuras(unit).some((a) => a.spell === spell.id && positiveFlag(a))) return true;
  if (e0?.aura === MOUNTED) throw new Error(`spell ${spell.id}: a mount's toggle (0x802cb0 at 0x802e63, a held MOUNTED aura of the same mount) is not built`);
  return false;
}

/**
 * 0x802f80 (record, player, -1; read 17 Dec 2026), the cancel of a held aura: UseAction's toggle (0x80da80 at 0x80db17) and autoUnshift's
 * (0x726ce0). In its order:
 * - the player moving himself (0x4cee50 at 0x802fa6): a possessed unit's CMSG_PET_CANCEL_AURA 0x26b is not reached (the HUD's player is his own; a
 *   charmed player's presses are dropped, training/inputs.ts); UNIT_FIELD_CHARM (descriptor +0x18) 0: no player charms a unit here;
 * - the critter summon effects (0x802fe0, CMSG_DISMISS_CRITTER 0x48d): clientToggleHeld refuses them;
 * - 0x7fdf20 (0x80308f): a spell without an aura effect (0x76be10) sends nothing ("none");
 * - a held mount (MOUNTED, 0x8030ac–0x80316e): not built;
 * - in a form (0x71af70 at 0x803175; stealth.ts heldForm) with a MOD_SHAPESHIFT 0x24 spell (0x7fde50 at 0x803185): the tainted caller's guard (0xd4139c, the addon running, and
 *   0xbe8e28, the shapeshift bar's forms, 0x803195–0x8031be; "Current Addon: %s" at 0x404d86 names 0xd4139c) is not reached (the HUD is no addon); then each 0x24 effect in order: a form whose
 *   flags (SpellShapeshiftForm +0xc) hold bit 2 (0x803205) keeps it, nothing sent ("kept": the warrior's stances, flags 7); the current form ends the
 *   walk (0x721cf0 at 0x80324d: the client's own form cleared at once, +0x9f4, UPDATE_SHAPESHIFT_FORM; the runner's cancel at the same ms makes it so);
 * - SPELL_ATTR1_TOGGLE_FAR_SIGHT without SPELL_ATTR1_IS_CHANNELED (0x803258–0x803274): its far sight test (0x6e2880) is not traced, not built;
 *   Waiting to Resurrect 2584's event (0x1d2, 0x803281) is no kit spell's; a SPELL_AURA_CONTROL_VEHICLE 236 spell (0x8032a0) is not built;
 * - CMSG_CANCEL_AURA 0x136 with the spell's id (0x803424; spellQueue.ts serverCancelAura, HandleCancelAuraOpcode SH l.575–608): "sent".
 */
export function clientCancelAura(world: World, unit: Unit, spell: SpellInfo, at: number): "sent" | "kept" | "none" {
  if (!spell.effects.some((e) => CLIENT_AURA_EFFECTS.has(e.effect))) return "none";
  if (spell.effects.some((e) => e.aura === MOUNTED)) throw new Error(`spell ${spell.id}: a held mount's cancel (0x802f80 at 0x8030ac) is not built`);
  if (heldForm(unit) !== 0 && spell.effects.some((e) => e.aura === MOD_SHAPESHIFT)) {
    for (const e of [...spell.effects].sort((a, b) => a.i - b.i)) {
      if (e.aura !== MOD_SHAPESHIFT) continue;
      if (formFlagsOf(e.misc) & FORM_KEPT_ON_PRESS) return "kept";
      if (e.misc === heldForm(unit)) break;
    }
  }
  const ex1 = spell.cast.attributesEx[0] ?? 0;
  if (ex1 & TOGGLE_FAR_SIGHT && !(ex1 & IS_CHANNELED)) throw new Error(`spell ${spell.id}: SPELL_ATTR1_TOGGLE_FAR_SIGHT's cancel (0x802f80 at 0x803258, 0x6e2880) is not built`);
  if (spell.effects.some((e) => e.aura === CONTROL_VEHICLE)) throw new Error(`spell ${spell.id}: a vehicle's cancel (0x802f80 at 0x8032a0) is not built`);
  serverCancelAura(world, unit, spell.id, at);
  return "sent";
}

/**
 * A press of `intent.spell` at `at`, the bar's key (UseAction 0x5ac000 → 0x80da80 → 0x80cce0; S3c2 Task 1 (m)): the client's gate in
 * that order, then what it sends. `intent.target` is the press's unit; absent (or -1, the S2c2 page's "no selection"), the selection.
 * - A toggle whose aura the player holds (clientToggleHeld, 0x802cb0 at 0x80dae0): its cancel (clientCancelAura, 0x802f80) and nothing
 *   else, before every other step (its cooldown is not read).
 * - The spell waiting for a unit pressed again: targeting mode ends, nothing else (0x80da80: 0x7fd630 at 0x80db7a, 0x809a60).
 * - Dead without SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD: SPELL_FAILED_CASTER_DEAD (0x808200 at 0x80d1d8), nothing sent.
 * - The same next-swing spell still waiting (CURRENT_MELEE_SPELL, the client's pending cast): dropped (0x80d34b–0x80d3b2).
 * - A spell waiting for a unit ends (0x809a60 at 0x80d3ce).
 * - The range of the press's unit (clientRangeRefusal, 0x809610 at 0x80d6ad): SPELL_FAILED_OUT_OF_RANGE or _TOO_CLOSE, nothing sent.
 * - Its cooldown or GCD running: SPELL_FAILED_NOT_READY (0x739650 at 0x80d6d1, 0x73978c), nothing sent.
 * - The target (clientCastTarget, 0x80c790 at 0x80d727): a local refusal; targeting mode (the spell kept, CasterState.client, as at
 *   0xd3f4e4); or CMSG_CAST_SPELL (0x80b4ee) to the server (spellQueue.ts serverCastRequest) at the chosen unit, -1 for none (planCast
 *   takes the caster for a spell without a unit), then, for a spell that starts the attack and a player not attacking, CMSG_ATTACKSWING
 *   at the cast's target (0x80d940 → 0x6e2610).
 */
export function clientPress(world: World, unit: Unit, intent: PressIntent, at: number): PressResult {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} presses spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  // CVar secureAbilityToggle (0xa015c8, default "1" at 0x9e1464, its object at [0xbd097c], 0x80daec) skips the cancel, and sends nothing,
  // while 0x807d40 (0x80db00, this 0xd3f5ac) finds the spell in the client's cooldown history (the list at +8: the spell at +8, 0 at +0xc, its
  // start at +0x10) less than 1500 ms old. 0x805d70 adds a spell's entry at its press when it has a GCD (0x805230); when an entry leaves the
  // list is not traced: the guard is not built.
  if (clientToggleHeld(unit, spell)) {
    const cancel = clientCancelAura(world, unit, spell, at);
    return cancel === "sent" ? { sent: true, attack: false } : { sent: false, dropped: cancel === "kept" ? "heldForm" : "heldAura" };
  }
  if (state.client.targeting === spell.id) {
    state.client.targeting = null;
    return { sent: false, dropped: "stopTargeting" };
  }
  if (!unit.alive && !hasAttr(spell, ALLOW_CAST_WHILE_DEAD)) return { sent: false, refused: "SPELL_FAILED_CASTER_DEAD" };
  if (hasAttr(spell, NEXT_SWING) && state.melee.next?.spell === spell.id) return { sent: false, dropped: "pending" };
  state.client.targeting = null;
  const named = intent.target !== undefined && intent.target >= 0 ? intent.target : undefined;
  const far = clientRangeRefusal(world, unit, spell, named);
  if (far) return { sent: false, refused: far };
  if (onCooldown(unit, spell, at)) return { sent: false, refused: "SPELL_FAILED_NOT_READY" };
  const choice = clientCastTarget(world, unit, spell, named);
  if ("refused" in choice) return { sent: false, refused: choice.refused };
  if ("targeting" in choice) {
    state.client.targeting = spell.id;
    return { sent: false, targeting: true };
  }
  const unshift = unshiftRefusal(world, unit, spell, at);
  if (unshift) return { sent: false, refused: unshift };
  const target = choice.send ?? -1;
  serverCastRequest(world, unit, { ...intent, spell: spell.id, target }, at);
  const startsAttack = (hasAttr(spell, NEXT_SWING) || hasAttr(spell, INITIATE_COMBAT)) && !hasAttr(spell, INITIATE_COMBAT_POST_CAST);
  if (!startsAttack || state.melee.target !== null || target === unit.id) return { sent: true, attack: false };
  if (target < 0) throw new Error(`spell ${spell.id} starts the attack but is sent without a unit (0x80d940's target): not built`);
  serverAttack(world, unit, target, at);
  return { sent: true, attack: true };
}

/**
 * SpellTargetUnit (Lua 0x80dc00, a raid frame's click in targeting mode: SecureTemplates.lua l.407–408): the waiting spell tried at
 * `target` by 0x80bc80 (0x80dbd0): it fits and is sent, and the mode ends (0x80b4f6); out of its range the client refuses with 0x61 or
 * 0x80 (0x80c2de) and the refusal ends the mode (0x808200 → 0x7fecc0, 0x7fee85); a unit it cannot take changes nothing (the mode
 * stays). No range test of 0x809610 and no cooldown test: the press made them. Null when no spell waits (0x80dc00 does nothing).
 * An implied spell (S6c2: Righteous Defense) is tried at 0x7ffc40's unit (0x80bd73; none: the mode stays) and sent there. The mask is
 * the press's as clientMask gives it: on every path where Righteous Defense waits, the press left 0xd3f4e0 at its 0x100 (S6c2 Task 1).
 */
export function clientSpellTargetUnit(world: World, unit: Unit, target: number, at: number): PressResult | null {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} targets a spell but is not a caster (enableCaster)`);
  const waiting = state.client.targeting;
  if (waiting === null) return null;
  const spell = spellInfo(waiting);
  const mask = clientMask(spell);
  const tried = isImpliedTargeting(spell) ? impliedTarget(world, unit, spell, mask, unitOf(world, target)) : unitOf(world, target);
  if (!tried) return { sent: false, targeting: true };
  const fit = pressTargetFits(world, unit, spell, mask, tried);
  if (fit === "no") return { sent: false, targeting: true };
  state.client.targeting = null;
  if (fit === "far") return { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" };
  if (fit === "close") return { sent: false, refused: "SPELL_FAILED_TOO_CLOSE" };
  serverCastRequest(world, unit, { spell: waiting, target: tried.id }, at);
  return { sent: true, attack: false };
}

/** Whether the spell waiting for a target (0xd3f4e4) waits for a ground point: the mask has 0x60 (0x7fd750; only 0x40 is built). */
export function clientGroundTargeting(unit: Unit): number | null {
  const waiting = casterState(unit)?.client.targeting ?? null;
  return waiting !== null && clientMask(spellInfo(waiting)) & DEST_LOCATION ? waiting : null;
}

/**
 * A click on the ground in targeting mode (read 18 Dec 2026): the world frame's click handler 0x527360 hands a terrain hit (its kind 1,
 * param[5]) first to 0x80c340, which for the waiting cast (0xd3f4e4) with mask 0x40 writes the point (+0x64..+0x6c, its transport GUID
 * +0x50/+0x54), sets TARGET_FLAG_DEST_LOCATION in the cast's targets (+0x28), clears 0x40 from the mask and sends (0x80ac90(0)) when the mask is
 * left 0; the send ends the mode (0x80b4f6). 0x80c340 has no range test: a point out of range goes to the server, whose CheckRange answers
 * (castable.ts destInRange, S l.7433–7439: SPELL_FAILED_OUT_OF_RANGE as castFailed). The send's shapeshift step (0x80ac90, unshiftRefusal)
 * runs as for a press. Null when no ground spell waits (0x80c340 returns 0: the click is the handler's own, not built here). The point is
 * in the plane; its height is the room's floor (planCast's destOf), as the server takes it.
 */
export function clientTargetGround(world: World, unit: Unit, point: { x: number; y: number }, at: number): PressResult | null {
  const waiting = clientGroundTargeting(unit);
  if (waiting === null) return null;
  const spell = spellInfo(waiting);
  casterState(unit)!.client.targeting = null;
  const unshift = unshiftRefusal(world, unit, spell, at);
  if (unshift) return { sent: false, refused: unshift };
  serverCastRequest(world, unit, { spell: waiting, target: -1, dest: { x: point.x, y: point.y } }, at);
  return { sent: true, attack: false };
}

/** The decal's cap (0x4f66c0: the radius kept below 20.0f at 0x9f281c), and 0x803ee0's far factor (16.0f at 0x9e8ccc, on max²). */
const DECAL_MAX_RADIUS = 20, DECAL_FAR_FACTOR = 16;
/**
 * The ground decal under the cursor while a ground spell waits (the world frame's per-frame 0x4f66c0, read 18 Dec 2026), for the point
 * `point` (the camera's ray on the ground: WorldView.groundPoint). Null when no ground spell waits (0x7fd620, 0x7fd750: the normal cursor).
 * - 0x803ee0(point, 1): the squared 3D distance from the player to the point (0x4f61d0) against 0x801650's range without a unit (0x7ff480:
 *   the row's min and max, no combat reaches, SPELLMOD_RANGE on the max; spellRange.ts with no target): inside [min², max²], both ends
 *   inclusive, "in" (0): Interface\SpellShadow\Spell-Shadow-Acceptable.blp (the table 0xac799c, loaded by 0x4fabd0 into 0xb74350) and cursor 2
 *   "Cast" (the cursor table 0xad2808; 0x616800(2)); beyond max² × 16 "none" (2): texture index 3, no decal, cursor 0x1c "UnableCast"; else
 *   "out" (1): Spell-Shadow-Unacceptable.blp, cursor 0x1c. 0x801650 takes the friendly pair when 0x7fe1b0 answers 1: not built (an error when
 *   the two pairs differ; the kits' ground spells have one range).
 * - The radius 0x8019c0: the larger of effects 0 and 1's SpellRadius (EffectRadiusIndex, record +0x170/+0x174: Radius + RadiusPerLevel ×
 *   UNIT_FIELD_LEVEL, no RadiusMax), then SPELLMOD_RADIUS 6 (0x7fd970(record, 6): (r + flat) × pct × 0.01; mods.ts applyModF stands in), then
 *   at most 20 (0x4f66c0). [I] The export's radius is AzerothCore's CalcRadius at level 80 (with RadiusMax): the kits' ground spells have no
 *   RadiusPerLevel, so the two agree.
 */
export function clientGroundDecal(world: World, unit: Unit, point: { x: number; y: number }): { spell: number; radius: number; reach: "in" | "out" | "none" } | null {
  const waiting = clientGroundTargeting(unit);
  if (waiting === null) return null;
  const spell = spellInfo(waiting);
  const c = spell.cast;
  if (c.range !== c.rangeFriendly || (c.minRange ?? 0) !== (c.minRangeFriendly ?? 0)) throw new Error(`spell ${spell.id}: 0x801650's pair choice for a ground point (0x7fe1b0) is not built`);
  if (c.rangeFlags & 3) throw new Error(`spell ${spell.id}: a melee or ranged-flag row for a ground point (0x7ff480 without a unit) is not built`);
  const dest = destOf(world, spell, point, undefined);
  const { min, max } = spellRange(rangeSpellOf(spell, unit), rangeUnitOf(unit), undefined);
  const d2 = (dest.x - unit.pos.x) ** 2 + (dest.y - unit.pos.y) ** 2 + ((dest.z ?? 0) - (unit.z ?? dest.z ?? 0)) ** 2;
  const reach = d2 >= min * min && d2 <= max * max ? "in" : d2 > max * max * DECAL_FAR_FACTOR ? "none" : "out";
  const base = Math.max(0, ...spell.effects.filter((e) => e.i <= 1).map((e) => e.radius));
  const radius = Math.min(applyModF(unit, spell, OP.RADIUS, base), DECAL_MAX_RADIUS);
  return { spell: spell.id, radius, reach };
}

/**
 * SpellStopTargeting (Lua 0x809e30): the waiting spell is dropped (0x806200(0xd3f4e4, 1, 1, 0x1b), then 0x7fecc0 clears 0xd3f4e4);
 * nothing is sent for it (CMSG_CANCEL_CAST only for another cast). Returns whether a spell was waiting.
 */
export function clientStopTargeting(unit: Unit): boolean {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} stops targeting but is not a caster (enableCaster)`);
  if (state.client.targeting === null) return false;
  state.client.targeting = null;
  return true;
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
 * - 0x6e2610 sends the swing only at a unit 0x729a70 lets the player attack (0x6e26a8): alive (health, descriptor +0x48, above 0, or
 *   UNIT_DYNFLAG_DEAD, which AzerothCore sets only for Feign Death) and UnitCanAttack (0x729740; the engine's isAttackable stands for
 *   it). Any other unit, while attacking, stops the attack through 0x6e1660 (call at 0x6e26c2; S3c2 follow-up, read 1 Dec 2026):
 *   CMSG_ATTACKSTOP (0x7559e0 at 0x6e1690, push 0x142 at 0x7559ec), then CMSG_CANCEL_CAST for the pending next-swing spell (0x806480 at
 *   0x6e1695 → 0x806200, push 0x12F at 0x8062bb). The selection stays on the new unit.
 * 0x6e4950's distance test (ERR_OUT_OF_RANGE 0x86 at 0x6e4a2f) runs only for a mounted player (+0x9c0 at 0x6e49a9,
 * UNIT_FIELD_MOUNTDISPLAYID): not in the training. Not traced: its branch on the CVar at 0xbd091c (+0x30, 0x6e4995, an auto-ranged spell);
 * the engine sends the swing for every new target it can attack, and the server's HandleAttackSwingOpcode decides (spellQueue.ts).
 * Returns whether an attack swing was sent.
 */
export function clientTarget(world: World, unit: Unit, target: number, at: number): boolean {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} changes its target but is not a caster (enableCaster)`);
  const attacking = state.melee.target !== null;
  unit.target = target;
  if (STOP_AUTO_ATTACK_ON_TARGET_CHANGE || !attacking) return false;
  const victim = unitOf(world, target);
  if (victim.alive && isAttackable(world, victim)) return clientAttack(world, unit, target, at);
  serverAttackStop(world, unit, at);
  const next = state.melee.next?.spell;
  if (next !== undefined && hasAttr(spellInfo(next), NEXT_SWING)) serverCancelCast(world, unit, next, at);
  return false;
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
 * (Interface\FrameXML\UIParent.lua l.2868–2903 in enGB and deDE, read as data 30 Nov 2026; S2c2 cited it 8 lines later) tries in order,
 * and stops at the first that acts: SpellStopCasting (l.2893, clientCancel), SpellStopTargeting (l.2894, clientStopTargeting), then
 * ClearTarget (l.2896, clientClearTarget). The menus and windows it closes before (l.2869–2892), CloseAllWindows (l.2895) and the
 * game menu it opens last (l.2898–2902) are not in the training page.
 */
export function clientEscape(world: World, unit: Unit, at: number): "cancel" | "stopTargeting" | "clear" | null {
  if (clientCancel(world, unit, at)) return "cancel";
  if (clientStopTargeting(unit)) return "stopTargeting";
  return clientClearTarget(unit) ? "clear" : null;
}

/**
 * TargetUnit (Lua 0x525a30, a raid frame's click out of targeting mode: SecureTemplates.lua l.412): the token's unit (0x520190) to the
 * target setter 0x524bf0 (0x5259e0, call at 0x525a20); the same setter as Tab's, so clientTarget: a unit the player cannot attack
 * (a raid member) while he attacks stops the attack (0x6e2610 → 0x729a70 false → 0x6e1660). Returns whether an attack swing was sent.
 */
export function clientTargetUnit(world: World, unit: Unit, target: number, at: number): boolean {
  if (!casterState(unit)) throw new Error(`${unit.name} targets a unit but is not a caster (enableCaster)`);
  return clientTarget(world, unit, target, at);
}

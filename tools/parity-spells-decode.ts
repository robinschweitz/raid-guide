// Pure decoders for the spell parity tool (tools/parity-spells.ts, stage S1b2): the server's packets as
// AzerothCore writes them, from the payload hex `tools/agent.ts packets` gives (no opcode header), and the
// rows the Lua collector keeps. Every field follows its writer (paths under .pb-build/src/server/game/):
// - SMSG_SPELL_START: Spell::SendSpellStart, Spells/Spell.cpp l.4936–4960;
// - SMSG_SPELL_GO: Spell::SendSpellGo, Spell.cpp l.5035–5094, its hits and misses Spell::WriteSpellGoTargets
//   l.5186–5244;
// - both: the targets SpellCastTargets::Write, Spell.cpp l.216–251; the ammo Spell::WriteAmmoToPacket l.5180–5181;
// - SMSG_SPELLNONMELEEDAMAGELOG: Unit::SendSpellNonMeleeDamageLog, Entities/Unit/Unit.cpp l.6534–6547 (the same
//   order in Unit::SendSpellNonMeleeReflectLog l.6506–6519 and WorldObject::SendSpellNonMeleeDamageLog,
//   Entities/Object/Object.cpp l.3861–3874);
// - SMSG_PERIODICAURALOG: Unit::SendPeriodicAuraLog, Unit.cpp l.6628–6674;
// - SMSG_SPELLLOGMISS: WorldObject::SendSpellMiss, Object.cpp l.3840–3846;
// - SMSG_SPELLENERGIZELOG: Unit::SendEnergizeSpellLog, Unit.cpp l.8188–8192;
// - SMSG_AURA_UPDATE and SMSG_AURA_UPDATE_ALL: AuraApplication::ClientUpdate, Spells/Auras/SpellAuras.cpp l.230,
//   and Player::GetAurasForTarget, Entities/Player/Player.cpp l.12365–12371, each aura
//   AuraApplication::BuildUpdatePacket, SpellAuras.cpp l.189–221.
// Stage S2b, the Death Knight's packets:
// - SMSG_ATTACKERSTATEUPDATE: Unit::SendAttackStateUpdate, Unit.cpp l.6700–6785; its hit info and victim state per
//   outcome Unit::CalculateMeleeDamage, Unit.cpp l.1684–2020;
// - SMSG_SPELL_GO's rune list (CAST_FLAG_RUNE_LIST): Spell.cpp l.5055–5076, the flag set at l.5006–5015;
// - SMSG_CONVERT_RUNE: Player::ConvertRune, Entities/Player/Player.cpp l.13790–13798;
// - SMSG_RESYNC_RUNES: Player::ResyncRunes, Player.cpp l.13800–13810 (no caller: the one call, SpellEffects.cpp l.6161,
//   is commented out);
// - SMSG_ADD_RUNE_POWER: Player::AddRunePower, Player.cpp l.13812–13817 (no caller);
// - SMSG_POWER_UPDATE: Unit::SetPower, Unit.cpp l.12105–12131;
// - SMSG_SPELLHEALLOG: Unit::SendHealSpellLog, Unit.cpp l.8152–8167.
// Stage S3b, the Restoration Druid's packets:
// - SMSG_THREAT_UPDATE and SMSG_HIGHEST_THREAT_UPDATE: ThreatManager::SendThreatListToClients, Combat/ThreatManager.cpp
//   l.888–906; SMSG_THREAT_REMOVE: SendRemoveToClients l.880–886; SMSG_THREAT_CLEAR: SendClearAllThreatToClients l.873–878;
// - SMSG_UPDATE_OBJECT's values and create blocks: Object::BuildValuesUpdate, Entities/Object/Object.cpp l.495–519, parsed by
//   the reference client's own parser (src/net/UpdateObject.ts parseUpdateObject); SMSG_COMPRESSED_UPDATE_OBJECT:
//   EncryptableAndCompressiblePacket::CompressIfNeeded, Server/WorldSocket.cpp l.99–119, for every SMSG_UPDATE_OBJECT over
//   100 bytes (WorldSocket.h l.42).
// A packet is read to its end: a byte left over, or a flag whose data is not decoded here, is an error.

import { inflateSync } from "node:zlib";
import { PacketReader } from "../src/net/PacketReader.ts";
import { parseUpdateObject } from "../src/net/UpdateObject.ts";

/** Spells/Spell.h l.55–87. */
const CAST_FLAG = { projectile: 0x20, powerLeftSelf: 0x800, adjustMissile: 0x20000, visualChain: 0x80000, runeList: 0x200000, unknown23: 0x400000 } as const;
/** Spells/SpellInfo.h l.44–67. */
const TARGET_FLAG = {
  unit: 0x2, item: 0x10, sourceLocation: 0x20, destLocation: 0x40, corpseEnemy: 0x200, gameObject: 0x800, tradeItem: 0x1000,
  string: 0x2000, corpseAlly: 0x8000, unitMinipet: 0x10000,
} as const;
/** SpellMissInfo, shared/SharedDefines.h l.1534. */
const SPELL_MISS_REFLECT = 11;
/** SpellHitType, shared/SharedDefines.h l.1540. */
const SPELL_HIT_TYPE_CRIT = 0x2;
/** AuraFlags, Spells/Auras/SpellAuraDefines.h l.30, l.32. */
const AFLAG = { caster: 0x08, duration: 0x20 } as const;
/** AuraType, SpellAuraDefines.h l.66–152. */
const AURA = { periodicDamage: 3, periodicHeal: 8, obsModHealth: 20, obsModPower: 21, periodicEnergize: 24, manaLeech: 64, periodicDamagePercent: 89 } as const;

function reader(hex: string): PacketReader {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error(`not a hex payload: ${hex.slice(0, 40)}`);
  return new PacketReader(Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16)));
}

/** SpellCastTargets::Write (Spell.cpp l.216–251): the mask, then each part it names. Only read past here. */
function skipTargets(r: PacketReader): number {
  const mask = r.u32(); // l.218
  if (mask & (TARGET_FLAG.unit | TARGET_FLAG.corpseAlly | TARGET_FLAG.gameObject | TARGET_FLAG.corpseEnemy | TARGET_FLAG.unitMinipet)) r.packedGuid(); // l.220–221
  if (mask & (TARGET_FLAG.item | TARGET_FLAG.tradeItem)) r.packedGuid(); // l.223–229: the item's packed GUID, or a 0 byte (an empty packed GUID)
  for (const flag of [TARGET_FLAG.sourceLocation, TARGET_FLAG.destLocation]) {
    if (!(mask & flag)) continue;
    r.packedGuid(); // l.233, l.242: the transport's packed GUID
    r.f32(); r.f32(); r.f32(); // l.234–237, l.243–246: the position (or the transport offset), Position.cpp l.196–201
  }
  if (mask & TARGET_FLAG.string) r.cString(); // l.249–250
  return mask;
}

/** WriteAmmoToPacket (Spell.cpp l.5180–5181): display ID and inventory type. */
function skipAmmo(r: PacketReader): void {
  r.u32(); r.u32();
}

function finish<T>(r: PacketReader, value: T): T {
  if (r.remaining !== 0) throw new Error(`${r.remaining} unread bytes at ${r.offset}`);
  return value;
}

/** SMSG_SPELL_START (Spell::SendSpellStart, Spell.cpp l.4936–4960). */
export function decodeSpellStart(hex: string): { caster: bigint; spell: number; castMs: number; power: number | null } {
  const r = reader(hex);
  r.packedGuid(); // l.4937–4940: the cast item's packed GUID, else the caster's
  const caster = r.packedGuid(); // l.4942
  r.u8(); // l.4943: the cast count
  const spell = r.u32(); // l.4944
  const flags = r.u32(); // l.4945
  const castMs = r.i32(); // l.4946: int32(m_timer), the cast time
  skipTargets(r); // l.4948
  const power = flags & CAST_FLAG.powerLeftSelf ? r.u32() : null; // l.4950–4951: the power left
  if (flags & CAST_FLAG.projectile) skipAmmo(r); // l.4953–4954
  if (flags & CAST_FLAG.unknown23) { r.u32(); r.u32(); } // l.4956–4960
  return finish(r, { caster, spell, castMs, power });
}

export interface RuneList {
  /** The ready runes before the cast (Spell::m_runesState, taken where TakeRunePower starts) and after it (GetRunesState), bit i = slot i. */
  before: number; after: number;
  /** Per slot ready before and not after, in index order: `(baseCd − cooldown) / baseCd × 255` (l.5070–5071), the part of the base cooldown passed. */
  passed: { rune: number; value: number }[];
}

export interface SpellGo {
  caster: bigint; spell: number; time: number; hits: bigint[]; misses: { guid: bigint; reason: number }[]; power: number | null;
  runes?: RuneList;
}

/** SMSG_SPELL_GO (Spell::SendSpellGo, Spell.cpp l.5035–5094; WriteSpellGoTargets l.5186–5244). */
export function decodeSpellGo(hex: string): SpellGo {
  const r = reader(hex);
  r.packedGuid(); // l.5037–5040: the cast item's packed GUID, else the caster's
  const caster = r.packedGuid(); // l.5042
  r.u8(); // l.5043: the cast count
  const spell = r.u32(); // l.5044
  const flags = r.u32(); // l.5045
  const time = r.u32(); // l.5046: GameTime::GetGameTimeMS, the server's clock in ms
  const hits = Array.from({ length: r.u8() }, () => r.u64()); // l.5204–5221: the count, then each GUID as u64 (ObjectGuid.cpp l.71–75)
  const misses = Array.from({ length: r.u8() }, () => { // l.5224–5236
    const guid = r.u64(), reason = r.u8(); // l.5230–5231
    if (reason === SPELL_MISS_REFLECT) r.u8(); // l.5232–5233: the reflect result
    return { guid, reason };
  });
  const mask = skipTargets(r); // l.5050
  const power = flags & CAST_FLAG.powerLeftSelf ? r.u32() : null; // l.5052–5053: the power left
  let runes: RuneList | undefined;
  if (flags & CAST_FLAG.runeList) {
    // l.5055–5076: written for a player caster only (l.5059–5060); for a creature caster the flag has no data after it
    // (the TODO at l.5057–5058). That case cannot be told apart from the packet alone, so it is an error here.
    if (r.remaining < 2) throw new Error(`spell ${spell}: SMSG_SPELL_GO's rune list flag without the list (a creature caster, Spell.cpp l.5057–5060)`);
    const before = r.u8(), after = r.u8(); // l.5063–5064
    const passed: { rune: number; value: number }[] = [];
    for (let i = 0; i < 6; i++) if ((before & (1 << i)) && !(after & (1 << i))) passed.push({ rune: i, value: r.u8() }); // l.5065–5073, MAX_RUNES 6
    runes = { before, after, passed };
  }
  if (flags & CAST_FLAG.adjustMissile) { r.f32(); r.u32(); } // l.5077–5081: elevation, delay
  if (flags & CAST_FLAG.projectile) skipAmmo(r); // l.5083–5084
  if (flags & CAST_FLAG.visualChain) { r.u32(); r.u32(); } // l.5086–5090
  if (mask & TARGET_FLAG.destLocation) r.u8(); // l.5092–5095
  return finish(r, { caster, spell, time, hits, misses, power, ...(runes ? { runes } : {}) });
}

export interface SpellDamageLog {
  target: bigint; caster: bigint; spell: number; damage: number; overkill: number; school: number;
  absorbed: number; resisted: number; physical: number; blocked: number; hitInfo: number; crit: boolean;
}

/** SMSG_SPELLNONMELEEDAMAGELOG (Unit::SendSpellNonMeleeDamageLog, Unit.cpp l.6534–6547). */
export function decodeSpellNonMeleeDamageLog(hex: string): SpellDamageLog {
  const r = reader(hex);
  const target = r.packedGuid(); // l.6534
  const caster = r.packedGuid(); // l.6535
  const spell = r.u32(); // l.6536
  const damage = r.u32(); // l.6537 (under .cheat god on a player target: 0, the damage then in absorbed, l.6529–6533)
  const overkill = r.u32(); // l.6538–6539
  const school = r.u8(); // l.6540: the school mask
  const absorbed = r.u32(); // l.6541
  const resisted = r.u32(); // l.6542
  const physical = r.u8(); // l.6543
  r.u8(); // l.6544: unused
  const blocked = r.u32(); // l.6545
  const hitInfo = r.u32(); // l.6546
  r.u8(); // l.6547: the debug bits of the hit info; the debug floats after it are not written (l.6548–6566 commented out)
  return finish(r, { target, caster, spell, damage, overkill, school, absorbed, resisted, physical, blocked, hitInfo, crit: (hitInfo & SPELL_HIT_TYPE_CRIT) !== 0 });
}

export type PeriodicEntry =
  | { kind: "damage"; aura: number; damage: number; overkill: number; school: number; absorbed: number; resisted: number; crit: boolean }
  | { kind: "heal"; aura: number; heal: number; overheal: number; absorbed: number; crit: boolean }
  | { kind: "energize"; aura: number; power: number; amount: number }
  | { kind: "leech"; aura: number; power: number; amount: number; multiplier: number };

/** SMSG_PERIODICAURALOG (Unit::SendPeriodicAuraLog, Unit.cpp l.6628–6674): always one entry (count 1, l.6631). */
export function decodePeriodicAuraLog(hex: string): { target: bigint; caster: bigint; spell: number; entry: PeriodicEntry } {
  const r = reader(hex);
  const target = r.packedGuid(); // l.6628: the unit the aura is on
  const caster = r.packedGuid(); // l.6629
  const spell = r.u32(); // l.6630
  const count = r.u32(); // l.6631
  if (count !== 1) throw new Error(`SMSG_PERIODICAURALOG with ${count} entries: AzerothCore writes 1 (Unit.cpp l.6631)`);
  const aura = r.u32(); // l.6632
  let entry: PeriodicEntry;
  if (aura === AURA.periodicDamage || aura === AURA.periodicDamagePercent) { // l.6635–6653
    const damage = r.u32(), overkill = r.u32(), school = r.u32(), absorbed = r.u32(), resisted = r.u32(), crit = r.u8() !== 0; // l.6647–6652
    entry = { kind: "damage", aura, damage, overkill, school, absorbed, resisted, crit };
  } else if (aura === AURA.periodicHeal || aura === AURA.obsModHealth) { // l.6655–6661
    const heal = r.u32(), overheal = r.u32(), absorbed = r.u32(), crit = r.u8() !== 0; // l.6657–6660
    entry = { kind: "heal", aura, heal, overheal, absorbed, crit };
  } else if (aura === AURA.obsModPower || aura === AURA.periodicEnergize) { // l.6662–6666
    const power = r.u32(), amount = r.u32(); // l.6664–6665
    entry = { kind: "energize", aura, power, amount };
  } else if (aura === AURA.manaLeech) { // l.6667–6671
    const power = r.u32(), amount = r.u32(), multiplier = r.f32(); // l.6668–6670
    entry = { kind: "leech", aura, power, amount, multiplier };
  } else {
    // l.6672–6674: AzerothCore sends no packet for any other type.
    throw new Error(`SMSG_PERIODICAURALOG of aura type ${aura}: AzerothCore never sends it (Unit.cpp l.6672–6674)`);
  }
  return finish(r, { target, caster, spell, entry });
}

/** SMSG_SPELLLOGMISS (WorldObject::SendSpellMiss, Object.cpp l.3840–3846). */
export function decodeSpellLogMiss(hex: string): { spell: number; caster: bigint; misses: { target: bigint; reason: number }[] } {
  const r = reader(hex);
  const spell = r.u32(); // l.3840
  const caster = r.u64(); // l.3841: the full GUID
  r.u8(); // l.3842: 0
  const misses = Array.from({ length: r.u32() }, () => ({ target: r.u64(), reason: r.u8() })); // l.3843–3846
  return finish(r, { spell, caster, misses });
}

/** SMSG_SPELLENERGIZELOG (Unit::SendEnergizeSpellLog, Unit.cpp l.8188–8192). */
export function decodeSpellEnergizeLog(hex: string): { target: bigint; caster: bigint; spell: number; power: number; amount: number } {
  const r = reader(hex);
  const target = r.packedGuid(); // l.8188
  const caster = r.packedGuid(); // l.8189
  const spell = r.u32(); // l.8190
  const power = r.u32(); // l.8191: the power type
  const amount = r.u32(); // l.8192
  return finish(r, { target, caster, spell, power, amount });
}

/** HitInfo (Entities/Unit/Unit.h l.97–127). S12b reads affectsVictim (`.damage`'s own log, cs_misc l.3267) and offhand. */
export const HITINFO = {
  debug: 0x1, affectsVictim: 0x2, offhand: 0x4, miss: 0x10, fullAbsorb: 0x20, partialAbsorb: 0x40, fullResist: 0x80, partialResist: 0x100, crit: 0x200, block: 0x2000,
  glancing: 0x10000, crushing: 0x20000, rageGain: 0x800000,
} as const;
/** VictimState (Unit.h l.84–95). */
const VICTIM = { intact: 0, hit: 1, dodge: 2, parry: 3, interrupt: 4, blocks: 5, evades: 6, immune: 7, deflects: 8 } as const;

export type SwingOutcome = "miss" | "dodge" | "parry" | "evade" | "immune" | "deflect" | "block" | "glancing" | "crushing" | "crit" | "normal";
export interface MeleeLog {
  hitInfo: number; attacker: bigint; target: bigint;
  /** The damage after absorbs and resists (CalcAbsorbResist, U l.1983–1996), both parts. */
  damage: number; overkill: number;
  parts: { school: number; damage: number; absorbed: number; resisted: number }[]; state: number; blocked: number;
  /** The table's outcome as the packet shows it (see decodeAttackerStateUpdate). */
  outcome: SwingOutcome; absorbed: number; resisted: number;
}

/**
 * SMSG_ATTACKERSTATEUPDATE (Unit::SendAttackStateUpdate, Unit.cpp l.6700–6785). One part, or two when the second has
 * damage, absorb or resist (l.6718–6722). The outcome follows what Unit::CalculateMeleeDamage writes per MeleeHitOutcome:
 * - EVADE: HITINFO_MISS and VICTIMSTATE_EVADES (l.1803–1805), so the evade state is read before the miss bit;
 * - MISS: HITINFO_MISS, VICTIMSTATE_INTACT (l.1814–1816);
 * - immune: VICTIMSTATE_IS_IMMUNE, no other bit (l.1743–1747);
 * - PARRY, DODGE: VICTIMSTATE_PARRY, _DODGE (l.1861–1862, l.1871–1872);
 * - BLOCK: HITINFO_BLOCK with VICTIMSTATE_HIT, or VICTIMSTATE_BLOCKS on a full block (l.1881–1915); no crit bit;
 * - GLANCING, CRUSHING, CRIT: HITINFO_GLANCING, _CRUSHING, _CRITICALHIT with VICTIMSTATE_HIT (l.1918–1947, l.1827–1830);
 * - NORMAL: VICTIMSTATE_HIT alone (l.1824–1825).
 * Each outcome sets one of these bits only, so the order below matters only for the evade. VICTIMSTATE_DEFLECTS is not
 * set by the melee table (kept for completeness).
 */
export function decodeAttackerStateUpdate(hex: string): MeleeLog {
  const r = reader(hex);
  const hitInfo = r.u32(); // l.6726
  if (hitInfo & HITINFO.debug) throw new Error("SMSG_ATTACKERSTATEUPDATE with HITINFO_DEBUG: its data (Unit.cpp l.6768–6782) is not decoded");
  const attacker = r.packedGuid(), target = r.packedGuid(); // l.6727–6728
  const damage = r.u32(), overkill = r.u32(); // l.6729–6731
  const parts = Array.from({ length: r.u8() }, () => { // l.6732–6739: school mask, damage as float, damage as u32
    const school = r.u32(); r.f32();
    return { school, damage: r.u32(), absorbed: 0, resisted: 0 };
  });
  if (hitInfo & (HITINFO.fullAbsorb | HITINFO.partialAbsorb)) for (const p of parts) p.absorbed = r.u32(); // l.6741–6747
  if (hitInfo & (HITINFO.fullResist | HITINFO.partialResist)) for (const p of parts) p.resisted = r.u32(); // l.6749–6755
  const state = r.u8(); // l.6757
  r.u32(); r.u32(); // l.6758–6759: 0, the melee spell 0
  const blocked = hitInfo & HITINFO.block ? r.u32() : 0; // l.6761–6762
  if (hitInfo & HITINFO.rageGain) r.u32(); // l.6764–6765
  const outcome: SwingOutcome = state === VICTIM.evades ? "evade" : hitInfo & HITINFO.miss ? "miss"
    : state === VICTIM.immune ? "immune" : state === VICTIM.dodge ? "dodge" : state === VICTIM.parry ? "parry"
    : state === VICTIM.deflects ? "deflect" : hitInfo & HITINFO.block || state === VICTIM.blocks ? "block"
    : hitInfo & HITINFO.glancing ? "glancing" : hitInfo & HITINFO.crushing ? "crushing" : hitInfo & HITINFO.crit ? "crit" : "normal";
  return finish(r, {
    hitInfo, attacker, target, damage, overkill, parts, state, blocked, outcome,
    absorbed: parts.reduce((a, p) => a + p.absorbed, 0), resisted: parts.reduce((a, p) => a + p.resisted, 0),
  });
}

/** The hand of a melee log: HITINFO_OFFHAND, set by Unit::CalculateMeleeDamage for OFF_ATTACK (Unit.cpp l.1723; Unit.h l.102). */
export const handOf = (hitInfo: number): 0 | 1 => ((hitInfo & HITINFO.offhand) !== 0 ? 1 : 0);

/** SMSG_CONVERT_RUNE (Player::ConvertRune, Player.cpp l.13790–13798): the slot and its new RuneType. */
export function decodeConvertRune(hex: string): { index: number; type: number } {
  const r = reader(hex);
  const index = r.u8(), type = r.u8(); // l.13795–13796
  return finish(r, { index, type });
}

/**
 * SMSG_RESYNC_RUNES (Player::ResyncRunes, Player.cpp l.13800–13810): per rune its type and `255 − cooldown × 51` as u8.
 * AzerothCore never sends it (its one call, SpellEffects.cpp l.6161, is commented out): one arriving means the reading is wrong.
 */
export function decodeResyncRunes(hex: string): { runes: { type: number; passed: number }[] } {
  const r = reader(hex);
  const runes = Array.from({ length: r.u32() }, () => ({ type: r.u8(), passed: r.u8() })); // l.13803–13808
  return finish(r, { runes });
}

/** SMSG_ADD_RUNE_POWER (Player::AddRunePower, Player.cpp l.13812–13817): `1 << index`. AzerothCore never calls it. */
export function decodeAddRunePower(hex: string): { mask: number } {
  const r = reader(hex);
  const mask = r.u32(); // l.13815
  return finish(r, { mask });
}

/** SMSG_POWER_UPDATE (Unit::SetPower, Unit.cpp l.12124–12131): the unit, the power type, the new value (runic power ×10). */
export function decodePowerUpdate(hex: string): { unit: bigint; power: number; value: number } {
  const r = reader(hex);
  const unit = r.packedGuid(); // l.12127
  const power = r.u8(); // l.12128
  const value = r.u32(); // l.12129
  return finish(r, { unit, power, value });
}

/** SMSG_SPELLHEALLOG (Unit::SendHealSpellLog, Unit.cpp l.8152–8167). `heal` is the whole heal, overheal included (l.8154). */
export function decodeSpellHealLog(hex: string): { target: bigint; caster: bigint; spell: number; heal: number; overheal: number; absorbed: number; crit: boolean } {
  const r = reader(hex);
  const target = r.packedGuid(); // l.8158
  const caster = r.packedGuid(); // l.8159
  const spell = r.u32(); // l.8160
  const heal = r.u32(); // l.8161
  const overheal = r.u32(); // l.8162
  const absorbed = r.u32(); // l.8163
  const crit = r.u8() !== 0; // l.8164
  r.u8(); // l.8165: unused
  return finish(r, { target, caster, spell, heal, overheal, absorbed, crit });
}

/** SMSG_ATTACKSTART (Unit::SendMeleeAttackStart, Unit.cpp l.3269–3279): attacker and victim as full GUIDs. */
export function decodeAttackStart(hex: string): { attacker: bigint; victim: bigint } {
  const r = reader(hex);
  const attacker = r.u64(), victim = r.u64(); // l.3272–3273
  return finish(r, { attacker, victim });
}

/** SMSG_ATTACKSTOP (Unit::SendMeleeAttackStop, Unit.cpp l.3285–3297; SAttackStop::Write, Server/Packets/CombatPackets.cpp l.25–33). */
export function decodeAttackStop(hex: string): { attacker: bigint; victim: bigint; nowDead: boolean } {
  const r = reader(hex);
  const attacker = r.packedGuid(), victim = r.packedGuid(); // l.29–30: the victim 0 when none
  const nowDead = r.u32() !== 0; // l.31
  return finish(r, { attacker, victim, nowDead });
}

/**
 * SMSG_CAST_FAILED (Spell::SendCastResult, Spell.cpp l.4831–4840; Spell::WriteCastResultInfo l.4726–4829): the cast count,
 * the spell and the SpellCastResult, then data that depends on the result (l.4731–4828: a focus, an area, totems, an item
 * class, …). That data is kept as hex (`extra`), not decoded: none of the kit's refusals (no runes, no runic power, not
 * ready, out of range) writes any (the switch's default, l.4826–4827).
 */
export function decodeCastFailed(hex: string): { castCount: number; spell: number; result: number; extra: string } {
  const r = reader(hex);
  const castCount = r.u8(), spell = r.u32(), result = r.u8(); // l.4728–4730
  return { castCount, spell, result, extra: hex.slice(r.offset * 2) };
}

export type AuraSlot =
  | { slot: number; spell: number; flags: number; level: number; stacks: number; caster: bigint; maxDuration: number; duration: number }
  | { slot: number; spell: 0 };

/**
 * SMSG_AURA_UPDATE (one aura, SpellAuras.cpp l.230) and SMSG_AURA_UPDATE_ALL (all of a unit's, Player.cpp
 * l.12365–12371): the unit's packed GUID, then per aura BuildUpdatePacket (SpellAuras.cpp l.189–221). Spell 0 is a
 * removed slot (l.191–195). Under AFLAG_CASTER the caster is the unit itself and is not written (l.215–216).
 * `stacks` is the stack amount, or the charges for a spell that does not stack (l.211–213).
 */
export function decodeAuraUpdate(hex: string): { unit: bigint; auras: AuraSlot[] } {
  const r = reader(hex);
  const unit = r.packedGuid();
  const auras: AuraSlot[] = [];
  while (r.remaining > 0) {
    const slot = r.u8(); // l.189
    const spell = r.u32(); // l.194, l.200
    if (spell === 0) { auras.push({ slot, spell }); continue; }
    const flags = r.u8(); // l.209
    const level = r.u8(); // l.210: the caster's level
    const stacks = r.u8(); // l.213
    const caster = flags & AFLAG.caster ? unit : r.packedGuid(); // l.215–216
    const [maxDuration, duration] = flags & AFLAG.duration ? [r.u32(), r.u32()] : [0, 0]; // l.218–222
    auras.push({ slot, spell, flags, level, stacks, caster, maxDuration, duration });
  }
  return { unit, auras };
}

export interface ThreatList { unit: bigint; highest: bigint | null; entries: { victim: bigint; threat: number }[] }

/**
 * SMSG_THREAT_UPDATE and SMSG_HIGHEST_THREAT_UPDATE (ThreatManager::SendThreatListToClients, Combat/ThreatManager.cpp
 * l.888–906). The count is a placeholder put after the loop (l.894–895, l.905), so it counts only the references written:
 * those with IsAvailable(), online or suppressed (l.899–900; ThreatManager.h l.277). Each `threat` is
 * `uint32(ref->GetThreat() * 100)` (l.902), a float times 100 truncated; GetThreat is `max(_baseAmount + _tempModifier, 0)`
 * (ThreatManager.h l.274): the temporary modifier is in it, the taunt state is not (it orders the list only).
 */
export function decodeThreatUpdate(hex: string, highest = false): ThreatList {
  const r = reader(hex);
  const unit = r.packedGuid(); // l.891: the creature whose list it is
  const top = highest ? r.packedGuid() : null; // l.892–893: the new highest (the current victim)
  const entries = Array.from({ length: r.u32() }, () => ({ victim: r.packedGuid(), threat: r.u32() })); // l.895–904
  return finish(r, { unit, highest: top, entries });
}
export const decodeHighestThreatUpdate = (hex: string): ThreatList => decodeThreatUpdate(hex, true);

/** SMSG_THREAT_REMOVE (ThreatManager::SendRemoveToClients, ThreatManager.cpp l.880–886): the owner, the victim. */
export function decodeThreatRemove(hex: string): { unit: bigint; victim: bigint } {
  const r = reader(hex);
  const unit = r.packedGuid(), victim = r.packedGuid(); // l.883–884
  return finish(r, { unit, victim });
}

/** SMSG_THREAT_CLEAR (ThreatManager::SendClearAllThreatToClients, ThreatManager.cpp l.873–878): the owner. */
export function decodeThreatClear(hex: string): { unit: bigint } {
  const r = reader(hex);
  const unit = r.packedGuid(); // l.876
  return finish(r, { unit });
}

/** Entities/Object/Updates/UpdateFields.h l.96–97, l.104–105: OBJECT_END (0x6, l.30) + 0x12, 0x13, 0x1A, 0x1B. */
export const UNIT_FIELD = { health: 0x18, power1: 0x19, maxHealth: 0x20, maxPower1: 0x21 } as const;
/** MSG_CHANNEL_START (Spell::SendChannelStart, Spell.cpp l.5383–5405, SendMessageToSet): the caster, the spell, the duration in ms. */
export function decodeChannelStart(hex: string): { caster: bigint; spell: number; duration: number } {
  const r = reader(hex);
  const caster = r.packedGuid(), spell = r.u32(), duration = r.u32(); // l.5395–5397
  return finish(r, { caster, spell, duration });
}
/** MSG_CHANNEL_UPDATE (Spell::SendChannelUpdate, l.5364–5381): the caster, the time left in ms; 0 ends the channel (l.5370–5374). */
export function decodeChannelUpdate(hex: string): { caster: bigint; left: number } {
  const r = reader(hex);
  const caster = r.packedGuid(), left = r.u32(); // l.5377–5378
  return finish(r, { caster, left });
}
/** SMSG_COOLDOWN_EVENT (Player::SendCooldownEvent, Player.cpp l.11309–11320): the spell, the player's full GUID (not packed). */
export function decodeCooldownEvent(hex: string): { spell: number; unit: bigint } {
  const r = reader(hex);
  const spell = r.u32(), unit = r.u64(); // l.11317–11318
  return finish(r, { spell, unit });
}
/** SMSG_SPELLDISPELLOG (Spell::EffectDispel, SpellEffects.cpp l.2806–2816): victim and caster packed, the dispel spell, a 0 byte,
 *  then each removed aura's spell and a byte (0 dispelled, otherwise cleansed). */
export function decodeSpellDispelLog(hex: string): { target: bigint; caster: bigint; spell: number; removed: { spell: number; cleansed: boolean }[] } {
  const r = reader(hex);
  const target = r.packedGuid(), caster = r.packedGuid(), spell = r.u32(); // l.2808–2810
  r.u8(); // l.2811: not used
  const removed = Array.from({ length: r.u32() }, () => ({ spell: r.u32(), cleansed: r.u8() !== 0 })); // l.2812–2816
  return finish(r, { target, caster, spell, removed });
}
/** SMSG_DISPEL_FAILED (SpellEffects.cpp l.2745, l.2783–2794): caster and victim as full GUIDs, the dispel spell, then each aura
 *  that resisted. Its length is the payload's: the count is not written. */
export function decodeDispelFailed(hex: string): { caster: bigint; target: bigint; spell: number; failed: number[] } {
  const r = reader(hex);
  const caster = r.u64(), target = r.u64(), spell = r.u32(); // l.2785–2787
  const failed: number[] = [];
  while (r.remaining > 0) failed.push(r.u32()); // l.2790
  return { caster, target, spell, failed };
}

/** An SMSG_UPDATE_OBJECT payload's bytes; SMSG_COMPRESSED_UPDATE_OBJECT's inflated first (CompressIfNeeded, WorldSocket.cpp l.99–119:
 *  the plain size, l.110, then the zlib stream, l.111). */
function payloadBytes(hex: string, compressed: boolean): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error(`not a hex payload: ${hex.slice(0, 40)}`);
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  if (!compressed) return bytes;
  const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const plain = new Uint8Array(inflateSync(bytes.subarray(4)));
  if (plain.byteLength !== size) throw new Error(`SMSG_COMPRESSED_UPDATE_OBJECT inflated to ${plain.byteLength} bytes, not ${size}`);
  return plain;
}

export interface UnitValues { guid: bigint; health?: number; maxHealth?: number; mana?: number; maxMana?: number }

/**
 * The health, maximum health, mana and maximum mana that SMSG_UPDATE_OBJECT (or its zlib form) sets for `guids`, from its
 * values and create blocks (Object::BuildValuesUpdate, Object.cpp l.495–519: a u8 mask block count, the mask, one u32 per set
 * bit in field order), read by the reference client's own parser (src/net/UpdateObject.ts parseUpdateObject). A values block
 * holds the fields changed since the last update (`_changesMask`, l.510), a create block every visible non-zero field (l.510:
 * a health of 0 is not in it), and either one the fields flagged for notify (`_fieldNotifyFlags`, l.509). Mana is POWER1 (power 0): another class's POWER1 is read too and ignored by the view.
 * A unit whose block sets none of the four fields gives no entry.
 */
export function decodeUpdateValues(hex: string, compressed: boolean, guids: ReadonlySet<bigint>): { units: UnitValues[] } {
  const units: UnitValues[] = [];
  for (const block of parseUpdateObject(payloadBytes(hex, compressed))) {
    if (!block.values || !guids.has(block.guid)) continue;
    const v = block.values, u: UnitValues = { guid: block.guid };
    const health = v.get(UNIT_FIELD.health), maxHealth = v.get(UNIT_FIELD.maxHealth), mana = v.get(UNIT_FIELD.power1), maxMana = v.get(UNIT_FIELD.maxPower1);
    if (health !== undefined) u.health = health;
    if (maxHealth !== undefined) u.maxHealth = maxHealth;
    if (mana !== undefined) u.mana = mana;
    if (maxMana !== undefined) u.maxMana = maxMana;
    if (Object.keys(u).length > 1) units.push(u);
  }
  return { units };
}

/** SMSG_CLEAR_COOLDOWN (Player::SendClearCooldown, Player.cpp l.15124–15133): the spell, then the player's full GUID (not packed). */
export function decodeClearCooldown(hex: string): { spell: number; unit: bigint } {
  const r = reader(hex);
  const spell = r.u32(), unit = r.u64();
  return finish(r, { spell, unit });
}

/** The player's fields S12b compares (UpdateFields.h; absolute indexes, OBJECT_END 0x6 l.30, UNIT_END 0x94 l.175). */
const PLAYER_FIELD = {
  baseAttackTime: 0x3e, minDamage: 0x46, maxDamage: 0x47, minOffhandDamage: 0x48, maxOffhandDamage: 0x49, stat0: 0x54, stat1: 0x55,
  armor: 0x63, attackPower: 0x7b, attackPowerMods: 0x7c, attackPowerMultiplier: 0x7d, visibleEnchant16: 0x13a, visibleEnchant17: 0x13c,
  crit: 0x405, offhandCrit: 0x407,
} as const;
type Pair = [number | undefined, number | undefined];
export interface PlayerValues {
  /** UNIT_FIELD_BASEATTACKTIME main, off (ms, hasted by ApplyAttackTimePercentMod). */
  attackTime?: Pair; damage?: Pair; offhandDamage?: Pair; strength?: number; agility?: number; armor?: number; attackPower?: number;
  /** UNIT_FIELD_ATTACK_POWER_MODS: the positive and the negative short. */
  attackPowerMods?: [number, number]; attackPowerMultiplier?: number;
  /** PLAYER_VISIBLE_ITEM_16/17_ENCHANTMENT's low short: the permanent enchant of the main and the off hand. */
  enchants?: Pair; crit?: number; offhandCrit?: number;
}
const asFloat = (bits: number): number => { const v = new DataView(new ArrayBuffer(4)); v.setUint32(0, bits >>> 0, true); return v.getFloat32(0, true); };
const pairOf = (a: number | undefined, b: number | undefined): Pair | undefined => (a === undefined && b === undefined ? undefined : [a, b]);

/** The player's values in one SMSG_(COMPRESSED_)UPDATE_OBJECT, or undefined when its blocks set none of PLAYER_FIELD for him. Later
 *  blocks of the same packet win. */
export function decodePlayerValues(hex: string, compressed: boolean, player: bigint): PlayerValues | undefined {
  let out: PlayerValues | undefined;
  for (const block of parseUpdateObject(payloadBytes(hex, compressed))) {
    if (!block.values || block.guid !== player) continue;
    const v = block.values, F = PLAYER_FIELD, u: PlayerValues = {};
    const fl = (k: number) => { const x = v.get(k); return x === undefined ? undefined : asFloat(x); };
    const low = (k: number) => { const x = v.get(k); return x === undefined ? undefined : x & 0xffff; };
    const at = pairOf(v.get(F.baseAttackTime), v.get(F.baseAttackTime + 1)); if (at) u.attackTime = at;
    const dmg = pairOf(fl(F.minDamage), fl(F.maxDamage)); if (dmg) u.damage = dmg;
    const off = pairOf(fl(F.minOffhandDamage), fl(F.maxOffhandDamage)); if (off) u.offhandDamage = off;
    const set = <K extends keyof PlayerValues>(k: K, x: PlayerValues[K] | undefined) => { if (x !== undefined) u[k] = x; };
    set("strength", v.get(F.stat0)); set("agility", v.get(F.stat1)); set("armor", v.get(F.armor)); set("attackPower", v.get(F.attackPower));
    const mods = v.get(F.attackPowerMods); if (mods !== undefined) u.attackPowerMods = [mods & 0xffff, mods >>> 16];
    set("attackPowerMultiplier", fl(F.attackPowerMultiplier));
    const ench = pairOf(low(F.visibleEnchant16), low(F.visibleEnchant17)); if (ench) u.enchants = ench;
    set("crit", fl(F.crit)); set("offhandCrit", fl(F.offhandCrit));
    if (Object.keys(u).length) out = { ...out, ...u };
  }
  return out;
}

export type Row =
  /**
   * A combat log entry. `serverMs` (the tool's, not the client's): on the player's SPELL_CAST_SUCCESS, the server's
   * clock of its SMSG_SPELL_GO (GameTime::GetGameTimeMS, Spell.cpp l.5046), for the 400 ms munching slots
   * (EventProcessor::CalculateQueueTime, EventProcessor.cpp l.164–167; Unit.cpp l.15957–15962).
   */
  | { kind: "log"; t: number; event: string; source: string; dest: string; params: string[]; serverMs?: number }
  | { kind: "start"; t: number; name: string; castMs: number }
  | { kind: "succeeded"; t: number; name: string; gcdMs: number };

/** The collector's tab-separated rows (parity-spells.ts COLLECTOR): L log, C cast start, S succeeded with the GCD left. */
export function parseRows(text: string): Row[] {
  return text.split("\n").filter(Boolean).map((line): Row => {
    const [kind, t, ...rest] = line.split("\t");
    if (kind === "L") return { kind: "log", t: Number(t), event: rest[0]!, source: rest[1]!, dest: rest[2]!, params: rest.slice(3) };
    if (kind === "C") return { kind: "start", t: Number(t), name: rest[0]!, castMs: Number(rest[1]) };
    if (kind === "S") return { kind: "succeeded", t: Number(t), name: rest[0]!, gcdMs: Number(rest[1]) };
    throw new Error(`unknown row ${line}`);
  });
}

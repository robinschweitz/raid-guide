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
// A packet is read to its end: a byte left over, or a flag whose data is not decoded here, is an error.

import { PacketReader } from "../src/net/PacketReader.ts";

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

/** SMSG_SPELL_GO (Spell::SendSpellGo, Spell.cpp l.5035–5094; WriteSpellGoTargets l.5186–5244). */
export function decodeSpellGo(hex: string): { caster: bigint; spell: number; time: number; hits: bigint[]; misses: { guid: bigint; reason: number }[]; power: number | null } {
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
  // l.5055–5076: the rune states and cooldowns (a Death Knight's runes, SPELL_EFFECT_ACTIVATE_RUNE).
  if (flags & CAST_FLAG.runeList) throw new Error(`spell ${spell}: SMSG_SPELL_GO's rune list (CAST_FLAG_RUNE_LIST) is not decoded`);
  if (flags & CAST_FLAG.adjustMissile) { r.f32(); r.u32(); } // l.5077–5081: elevation, delay
  if (flags & CAST_FLAG.projectile) skipAmmo(r); // l.5083–5084
  if (flags & CAST_FLAG.visualChain) { r.u32(); r.u32(); } // l.5086–5090
  if (mask & TARGET_FLAG.destLocation) r.u8(); // l.5092–5095
  return finish(r, { caster, spell, time, hits, misses, power });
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

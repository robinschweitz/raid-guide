import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import {
  decodeAddRunePower, decodeAttackerStateUpdate, decodeAttackStart, decodeAttackStop, decodeAuraUpdate, decodeCastFailed, decodeConvertRune,
  decodeHighestThreatUpdate, decodePeriodicAuraLog, decodePowerUpdate, decodeResyncRunes, decodeSpellEnergizeLog, decodeSpellGo, decodeSpellHealLog,
  decodeSpellLogMiss, decodeSpellNonMeleeDamageLog, decodeSpellStart, decodeThreatClear, decodeThreatRemove, decodeThreatUpdate, decodeUpdateValues,
  parseRows, decodeChannelStart, decodeChannelUpdate, decodeCooldownEvent, decodeSpellDispelLog, decodeDispelFailed,
  decodeClearCooldown, decodePlayerValues, handOf, HITINFO,
} from "../tools/parity-spells-decode.ts";

// The packets are built in AzerothCore's write order (the lines are cited at each decoder in tools/parity-spells-decode.ts).

/** A packed GUID (ObjectGuid::WriteAsPacked): a mask byte, then the non-zero bytes. */
function packed(guid: bigint): number[] {
  const bytes: number[] = []; let mask = 0;
  for (let i = 0; i < 8; i++) { const b = Number((guid >> BigInt(8 * i)) & 0xffn); if (b) { mask |= 1 << i; bytes.push(b); } }
  return [mask, ...bytes];
}
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const u64 = (n: bigint) => [...u32(Number(n & 0xffffffffn)), ...u32(Number(n >> 32n))];
const f32 = (n: number) => { const v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, n, true); return [...new Uint8Array(v.buffer)]; };
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
const PLAYER = 0x0000000000000042n, DUMMY = 0xf130007992000123n;

test("SMSG_SPELL_START: spell, cast time and the power left (Spell.cpp l.4936–4951)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 1, ...u32(42833), ...u32(0x800 | 0x2), ...u32(2263), ...u32(0x2), ...packed(DUMMY), ...u32(18_000)];
  assert.deepEqual(decodeSpellStart(hex(bytes)), { caster: PLAYER, spell: 42833, castMs: 2263, power: 18_000 });
});

test("SMSG_SPELL_START: without CAST_FLAG_POWER_LEFT_SELF no power; the ammo of CAST_FLAG_PROJECTILE is read (l.4953, l.5180)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 0, ...u32(75), ...u32(0x2 | 0x20), ...u32(500), ...u32(0x2), ...packed(DUMMY), ...u32(5996), ...u32(24)];
  assert.deepEqual(decodeSpellStart(hex(bytes)), { caster: PLAYER, spell: 75, castMs: 500, power: null });
});

test("SMSG_SPELL_GO: spell, hits, misses and the power left (Spell.cpp l.5035–5053, l.5186–5244)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 1, ...u32(42873), ...u32(0x800 | 0x100), ...u32(123_456),
    1, ...u64(DUMMY), 0, ...u32(0x2), ...packed(DUMMY), ...u32(17_400)];
  assert.deepEqual(decodeSpellGo(hex(bytes)), { caster: PLAYER, spell: 42873, time: 123_456, hits: [DUMMY], misses: [], power: 17_400 });
});

test("SMSG_SPELL_GO: a miss, a reflect with its result byte, a destination target and its trailing byte (l.5229–5233, l.216–247, l.5092–5094)", () => {
  const OTHER = 0xf130007992000124n;
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 0, ...u32(42859), ...u32(0x100 | 0x40000), ...u32(9),
    0, 2, ...u64(DUMMY), 1, ...u64(OTHER), 11, 0,
    ...u32(0x40), ...packed(0n), ...f32(1.5), ...f32(-2), ...f32(3), 0];
  assert.deepEqual(decodeSpellGo(hex(bytes)), { caster: PLAYER, spell: 42859, time: 9, hits: [], misses: [{ guid: DUMMY, reason: 1 }, { guid: OTHER, reason: 11 }], power: null });
});

const VALDRIS = 0x0000000000000051n, NPC = 0xf130008056000042n;

test("SMSG_SPELL_GO: a Blood Strike's rune list after the power left (S l.4988–4992, l.5006–5012, l.5052–5076)", () => {
  // A player DK's rune spell: CAST_FLAG_UNKNOWN_9 always (l.4977), POWER_LEFT_SELF for POWER_RUNE (l.4988–4992),
  // NO_GCD and RUNE_LIST (l.5010–5011); the rune power left (l.5052–5053), then the two masks and one u8 per slot
  // that was ready before and is not now (l.5063–5073).
  const bytes = [...packed(VALDRIS), ...packed(VALDRIS), 0, ...u32(49930), ...u32(0x100 | 0x800 | 0x40000 | 0x200000), ...u32(123_456),
    1, ...u64(NPC), 0, ...u32(0x2), ...packed(NPC), ...u32(0), 0b111111, 0b111110, 24];
  const go = decodeSpellGo(hex(bytes));
  assert.deepEqual(go.runes, { before: 0b111111, after: 0b111110, passed: [{ rune: 0, value: 24 }] });
  assert.deepEqual([go.spell, go.power, go.hits], [49930, 0, [NPC]]);
});

test("SMSG_SPELL_GO: two runes spent, one slot read per rune in index order (l.5065–5073)", () => {
  const bytes = [...packed(VALDRIS), ...packed(VALDRIS), 0, ...u32(49924), ...u32(0x100 | 0x800 | 0x40000 | 0x200000), ...u32(9),
    1, ...u64(NPC), 0, ...u32(0x2), ...packed(NPC), ...u32(0), 0b111110, 0b100010, 0, 255, 128];
  assert.deepEqual(decodeSpellGo(hex(bytes)).runes, { before: 0b111110, after: 0b100010, passed: [{ rune: 2, value: 0 }, { rune: 3, value: 255 }, { rune: 4, value: 128 }] });
});

test("SMSG_SPELL_GO without the rune flag keeps S1b2's shape (no runes key)", () => {
  const bytes = [...packed(VALDRIS), ...packed(VALDRIS), 1, ...u32(42873), ...u32(0x100), ...u32(1), 1, ...u64(NPC), 0, ...u32(0x2), ...packed(NPC)];
  assert.equal("runes" in decodeSpellGo(hex(bytes)), false);
});

test("SMSG_SPELL_GO: the rune flag with no list (a creature caster, l.5057–5060) is an error, not an empty list", () => {
  const bytes = [...packed(NPC), ...packed(NPC), 0, ...u32(1), ...u32(0x100 | 0x200000), ...u32(9), 0, 0, ...u32(0)];
  assert.throws(() => decodeSpellGo(hex(bytes)), /rune list/);
});

test("SMSG_ATTACKERSTATEUPDATE: a glancing white swing with a partial absorb (U l.6726–6762)", () => {
  const hit = 0x2 | 0x40 | 0x10000;
  const bytes = [...u32(hit), ...packed(VALDRIS), ...packed(NPC), ...u32(1500), ...u32(0), 1,
    ...u32(1), ...f32(1500), ...u32(1500), ...u32(120), 1, ...u32(0), ...u32(0)];
  assert.deepEqual(decodeAttackerStateUpdate(hex(bytes)), {
    hitInfo: hit, attacker: VALDRIS, target: NPC, damage: 1500, overkill: 0,
    parts: [{ school: 1, damage: 1500, absorbed: 120, resisted: 0 }], state: 1, blocked: 0,
    outcome: "glancing", absorbed: 120, resisted: 0,
  });
});

test("SMSG_ATTACKERSTATEUPDATE: a parry, a block with its amount, a crit, a crushing blow (victim state and hit info)", () => {
  const parry = [...u32(0x2), ...packed(NPC), ...packed(VALDRIS), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 3, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(parry)).outcome, "parry");
  const block = [...u32(0x2 | 0x2000), ...packed(VALDRIS), ...packed(NPC), ...u32(900), ...u32(0), 1, ...u32(1), ...f32(900), ...u32(900), 1, ...u32(0), ...u32(0), ...u32(41)];
  assert.deepEqual([decodeAttackerStateUpdate(hex(block)).outcome, decodeAttackerStateUpdate(hex(block)).blocked], ["block", 41]);
  // A full block: VICTIMSTATE_BLOCKS (U l.1911–1915), still HITINFO_BLOCK.
  const full = [...u32(0x2 | 0x2000), ...packed(NPC), ...packed(VALDRIS), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 5, ...u32(0), ...u32(0), ...u32(300)];
  assert.deepEqual([decodeAttackerStateUpdate(hex(full)).outcome, decodeAttackerStateUpdate(hex(full)).blocked], ["block", 300]);
  const crit = [...u32(0x2 | 0x200), ...packed(VALDRIS), ...packed(NPC), ...u32(4000), ...u32(0), 1, ...u32(1), ...f32(4000), ...u32(4000), 1, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(crit)).outcome, "crit");
  const crushing = [...u32(0x2 | 0x20000), ...packed(NPC), ...packed(VALDRIS), ...u32(150), ...u32(0), 1, ...u32(1), ...f32(150), ...u32(150), 1, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(crushing)).outcome, "crushing");
  const normal = [...u32(0x2), ...packed(VALDRIS), ...packed(NPC), ...u32(2000), ...u32(0), 1, ...u32(1), ...f32(2000), ...u32(2000), 1, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(normal)).outcome, "normal");
});

test("SMSG_ATTACKERSTATEUPDATE: a miss, an evade (HITINFO_MISS too, U l.1803–1805), an immune swing (l.1743–1747)", () => {
  const miss = [...u32(0x10), ...packed(VALDRIS), ...packed(NPC), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 0, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(miss)).outcome, "miss");
  const evade = [...u32(0x10 | 0x200000), ...packed(VALDRIS), ...packed(NPC), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 6, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(evade)).outcome, "evade");
  const immune = [...u32(0), ...packed(VALDRIS), ...packed(NPC), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 7, ...u32(0), ...u32(0)];
  assert.equal(decodeAttackerStateUpdate(hex(immune)).outcome, "immune");
});

test("SMSG_ATTACKERSTATEUPDATE: two parts with absorb and resist, and the rage gain's u32 (U l.6718–6755, l.6764–6765)", () => {
  const hit = 0x2 | 0x40 | 0x100 | 0x800000;
  const bytes = [...u32(hit), ...packed(VALDRIS), ...packed(NPC), ...u32(1300), ...u32(0), 2,
    ...u32(1), ...f32(1000), ...u32(1000), ...u32(16), ...f32(300), ...u32(300),
    ...u32(50), ...u32(0), ...u32(0), ...u32(40), 1, ...u32(0), ...u32(0), ...u32(0)];
  const log = decodeAttackerStateUpdate(hex(bytes));
  assert.deepEqual(log.parts, [{ school: 1, damage: 1000, absorbed: 50, resisted: 0 }, { school: 16, damage: 300, absorbed: 0, resisted: 40 }]);
  assert.deepEqual([log.absorbed, log.resisted, log.outcome], [50, 40, "normal"]);
});

test("SMSG_ATTACKERSTATEUPDATE with debug data is refused (U l.6768–6782 not decoded)", () => {
  const bytes = [...u32(0x1 | 0x2), ...packed(VALDRIS), ...packed(NPC), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 1, ...u32(0), ...u32(0)];
  assert.throws(() => decodeAttackerStateUpdate(hex(bytes)), /HITINFO_DEBUG/);
});

test("SMSG_CONVERT_RUNE, SMSG_RESYNC_RUNES, SMSG_ADD_RUNE_POWER (P l.13790–13817)", () => {
  assert.deepEqual(decodeConvertRune(hex([4, 3])), { index: 4, type: 3 });
  assert.deepEqual(decodeResyncRunes(hex([...u32(2), 0, 255, 3, 51])), { runes: [{ type: 0, passed: 255 }, { type: 3, passed: 51 }] });
  assert.deepEqual(decodeAddRunePower(hex(u32(0b100))), { mask: 0b100 });
  assert.throws(() => decodeConvertRune(hex([4, 3, 0])), /unread/);
});

test("SMSG_ATTACKSTART, SMSG_ATTACKSTOP, SMSG_CAST_FAILED (U l.3269–3297, CombatPackets.cpp l.25–33, S l.4726–4730)", () => {
  assert.deepEqual(decodeAttackStart(hex([...u64(NPC), ...u64(VALDRIS)])), { attacker: NPC, victim: VALDRIS });
  assert.deepEqual(decodeAttackStop(hex([...packed(VALDRIS), ...packed(0n), ...u32(0)])), { attacker: VALDRIS, victim: 0n, nowDead: false });
  // SPELL_FAILED_NO_POWER (0x55) without extra data; a SPELL_FAILED_REQUIRES_SPELL_FOCUS (0x66) keeps its focus id as hex.
  assert.deepEqual(decodeCastFailed(hex([2, ...u32(49930), 0x55])), { castCount: 2, spell: 49930, result: 0x55, extra: "" });
  assert.deepEqual(decodeCastFailed(hex([0, ...u32(1), 0x66, ...u32(7)])).extra, "07000000");
});

test("SMSG_POWER_UPDATE (U l.12126–12130) and SMSG_SPELLHEALLOG (U l.8158–8165)", () => {
  assert.deepEqual(decodePowerUpdate(hex([...packed(VALDRIS), 6, ...u32(250)])), { unit: VALDRIS, power: 6, value: 250 });
  assert.deepEqual(decodeSpellHealLog(hex([...packed(VALDRIS), ...packed(VALDRIS), ...u32(45470), ...u32(5200), ...u32(1200), ...u32(0), 1, 0])),
    { target: VALDRIS, caster: VALDRIS, spell: 45470, heal: 5200, overheal: 1200, absorbed: 0, crit: true });
});

test("a byte left over is an error, not ignored", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 1, ...u32(42833), ...u32(0x2), ...u32(2263), ...u32(0x2), ...packed(DUMMY), 7];
  assert.throws(() => decodeSpellStart(hex(bytes)), /unread/);
});

test("SMSG_SPELLNONMELEEDAMAGELOG: the damage entry (Unit.cpp l.6534–6547)", () => {
  const bytes = [...packed(DUMMY), ...packed(PLAYER), ...u32(42833), ...u32(7012), ...u32(0), 4, ...u32(0), ...u32(779), 0, 0, ...u32(0), ...u32(0x2), 0];
  assert.deepEqual(decodeSpellNonMeleeDamageLog(hex(bytes)), {
    target: DUMMY, caster: PLAYER, spell: 42833, damage: 7012, overkill: 0, school: 4, absorbed: 0, resisted: 779, physical: 0, blocked: 0, hitInfo: 0x2, crit: true,
  });
});

test("SMSG_PERIODICAURALOG: a damage tick and an energize tick (Unit.cpp l.6628–6670)", () => {
  const tick = [...packed(DUMMY), ...packed(PLAYER), ...u32(12654), ...u32(1), ...u32(3), ...u32(1402), ...u32(0), ...u32(4), ...u32(0), ...u32(140), 0];
  assert.deepEqual(decodePeriodicAuraLog(hex(tick)), {
    target: DUMMY, caster: PLAYER, spell: 12654, entry: { kind: "damage", aura: 3, damage: 1402, overkill: 0, school: 4, absorbed: 0, resisted: 140, crit: false },
  });
  const evocation = [...packed(PLAYER), ...packed(PLAYER), ...u32(12051), ...u32(1), ...u32(24), ...u32(0), ...u32(3200)];
  assert.deepEqual(decodePeriodicAuraLog(hex(evocation)), { target: PLAYER, caster: PLAYER, spell: 12051, entry: { kind: "energize", aura: 24, power: 0, amount: 3200 } });
  const heal = [...packed(PLAYER), ...packed(PLAYER), ...u32(48441), ...u32(1), ...u32(8), ...u32(900), ...u32(100), ...u32(0), 1];
  assert.deepEqual(decodePeriodicAuraLog(hex(heal)).entry, { kind: "heal", aura: 8, heal: 900, overheal: 100, absorbed: 0, crit: true });
  const leech = [...packed(DUMMY), ...packed(PLAYER), ...u32(1), ...u32(1), ...u32(64), ...u32(0), ...u32(50), ...f32(0.5)];
  assert.deepEqual(decodePeriodicAuraLog(hex(leech)).entry, { kind: "leech", aura: 64, power: 0, amount: 50, multiplier: 0.5 });
  const other = [...packed(DUMMY), ...packed(PLAYER), ...u32(1), ...u32(1), ...u32(4)];
  assert.throws(() => decodePeriodicAuraLog(hex(other)), /aura type 4/);
});

test("SMSG_SPELLLOGMISS: the spell, the caster and each target's reason (Object.cpp l.3840–3846)", () => {
  const bytes = [...u32(42833), ...u64(PLAYER), 0, ...u32(1), ...u64(DUMMY), 2];
  assert.deepEqual(decodeSpellLogMiss(hex(bytes)), { spell: 42833, caster: PLAYER, misses: [{ target: DUMMY, reason: 2 }] });
});

test("SMSG_SPELLENERGIZELOG: target, caster, spell, power type and amount (Unit.cpp l.8188–8192)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), ...u32(12051), ...u32(0), ...u32(3200)];
  assert.deepEqual(decodeSpellEnergizeLog(hex(bytes)), { target: PLAYER, caster: PLAYER, spell: 12051, power: 0, amount: 3200 });
});

test("SMSG_AURA_UPDATE(_ALL): an aura from another caster with a duration, a self-cast one, a removed slot (SpellAuras.cpp l.189–221, l.230)", () => {
  const bytes = [...packed(DUMMY),
    3, ...u32(22959), 0x01 | 0x80 | 0x20, 80, 5, ...packed(PLAYER), ...u32(30_000), ...u32(29_500),
    4, ...u32(70753), 0x01 | 0x08 | 0x10, 80, 0,
    5, ...u32(0)];
  assert.deepEqual(decodeAuraUpdate(hex(bytes)), {
    unit: DUMMY,
    auras: [
      { slot: 3, spell: 22959, flags: 0xa1, level: 80, stacks: 5, caster: PLAYER, maxDuration: 30_000, duration: 29_500 },
      { slot: 4, spell: 70753, flags: 0x19, level: 80, stacks: 0, caster: DUMMY, maxDuration: 0, duration: 0 },
      { slot: 5, spell: 0 },
    ],
  });
});

test("the Lua collector's rows: a combat log entry and a cast start", () => {
  const rows = parseRows("L\t1732300000.125\tSPELL_DAMAGE\t0x0000000000000042\t0xF130007992000123\t42833\tFeuerball\t4\t7012\t-1\t4\tnil\tnil\tnil\t1\tnil\tnil\nC\t1732300001.000\tFeuerball\t2263");
  assert.deepEqual(rows[0], { kind: "log", t: 1732300000.125, event: "SPELL_DAMAGE", source: "0x0000000000000042", dest: "0xF130007992000123", params: ["42833", "Feuerball", "4", "7012", "-1", "4", "nil", "nil", "nil", "1", "nil", "nil"] });
  assert.deepEqual(rows[1], { kind: "start", t: 1732300001, name: "Feuerball", castMs: 2263 });
});

test("the Lua collector's rows: a success with the GCD left; an unknown row is an error", () => {
  assert.deepEqual(parseRows("S\t1732300002.500\tFeuerschlag\t1500\n"), [{ kind: "succeeded", t: 1732300002.5, name: "Feuerschlag", gcdMs: 1500 }]);
  assert.throws(() => parseRows("X\t1\tfoo"), /unknown row/);
});

// Packets the reference server sent in Task 3's live probe (Paritymag, GUID 0x69, at the Heroic Training Dummy
// 0xF1300079AA0060C7 20 yd ahead), as `agent.ts packets` logged them: each decoder reads them to their end.
const LIVE_PLAYER = 0x69n, LIVE_DUMMY = 0xf1300079aa0060c7n;

test("live: a Fireball's SMSG_SPELL_START, its SMSG_SPELL_GO, and one that missed (SPELL_MISS_MISS in the miss list)", () => {
  assert.deepEqual(decodeSpellStart("016901690251a7000002080000d708000002000000dbc760aa7930f119620000"),
    { caster: LIVE_PLAYER, spell: 42833, castMs: 2263, power: 25113 });
  assert.deepEqual(decodeSpellGo("016901690251a70000000900007d37bc0201c76000aa790030f10002000000dbc760aa7930f1ad5f0000"),
    { caster: LIVE_PLAYER, spell: 42833, time: 0x02bc377d, hits: [LIVE_DUMMY], misses: [], power: 24493 });
  assert.deepEqual(decodeSpellGo("016901690f51a7000000090000f64bbd020001c76000aa790030f10102000000dbc760aa7930f1025a0000"),
    { caster: LIVE_PLAYER, spell: 42833, time: 0x02bd4bf6, hits: [], misses: [{ guid: LIVE_DUMMY, reason: 1 }], power: 23042 });
});

test("live: a Fireball hit with a partial resist, a Fireball crit, an Ignite tick with a partial resist", () => {
  const hit = decodeSpellNonMeleeDamageLog("dbc760aa7930f1016951a70000300e0000000000000400000000930100000000000000000000000000");
  assert.deepEqual([hit.spell, hit.damage, hit.resisted, hit.crit, hit.school], [42833, 3632, 403, false, 4]);
  const crit = decodeSpellNonMeleeDamageLog("dbc760aa7930f1016951a70000a71e0000000000000400000000000000000000000000000200000000");
  assert.deepEqual([crit.target, crit.caster, crit.spell, crit.damage, crit.resisted, crit.hitInfo, crit.crit], [LIVE_DUMMY, LIVE_PLAYER, 42833, 7847, 0, 2, true]);
  assert.deepEqual(decodePeriodicAuraLog("dbc760aa7930f101696e31000001000000030000006b080000000000000400000000000000ef00000000"),
    { target: LIVE_DUMMY, caster: LIVE_PLAYER, spell: 12654, entry: { kind: "damage", aura: 3, damage: 2155, overkill: 0, school: 4, absorbed: 0, resisted: 239, crit: false } });
});

// Stage S3b, the Restoration Druid's packets (Paritydru GUID 0x6a, a tank bot, two NPCs 32854).
const DRUID = 0x000000000000006an, TANK = 0x0000000000000101n, MOB = 0xf130008056000042n, MOB2 = 0xf130008056000043n;

test("SMSG_HIGHEST_THREAT_UPDATE and SMSG_THREAT_UPDATE: threat × 100 per available victim (TM l.888–906)", () => {
  const highest = [...packed(MOB), ...packed(TANK), ...u32(2), ...packed(TANK), ...u32(1_234_567), ...packed(DRUID), ...u32(41_250)];
  assert.deepEqual(decodeHighestThreatUpdate(hex(highest)), { unit: MOB, highest: TANK, entries: [{ victim: TANK, threat: 1_234_567 }, { victim: DRUID, threat: 41_250 }] });
  const plain = [...packed(MOB2), ...u32(1), ...packed(DRUID), ...u32(500)];
  assert.deepEqual(decodeThreatUpdate(hex(plain)), { unit: MOB2, highest: null, entries: [{ victim: DRUID, threat: 500 }] });
  // An empty list (every reference offline, l.897–899) still writes the count 0.
  assert.deepEqual(decodeThreatUpdate(hex([...packed(MOB), ...u32(0)])), { unit: MOB, highest: null, entries: [] });
  assert.throws(() => decodeThreatUpdate(hex([...plain, 0])), /unread/);
});

test("SMSG_THREAT_REMOVE and SMSG_THREAT_CLEAR (TM l.873–886)", () => {
  assert.deepEqual(decodeThreatRemove(hex([...packed(MOB), ...packed(DRUID)])), { unit: MOB, victim: DRUID });
  assert.deepEqual(decodeThreatClear(hex(packed(MOB))), { unit: MOB });
});

/** A values block of one unit (BuildValuesUpdate): type 0, packed GUID, mask block count, mask, values in field order. */
function valuesBlock(guid: bigint, fields: Record<number, number>): number[] {
  const keys = Object.keys(fields).map(Number).sort((a, b) => a - b);
  const blocks = Math.floor(Math.max(...keys) / 32) + 1, mask = new Array<number>(blocks).fill(0);
  for (const k of keys) mask[Math.floor(k / 32)] = (mask[Math.floor(k / 32)] ?? 0) | (1 << (k % 32));
  return [0, ...packed(guid), blocks, ...mask.flatMap((m) => u32(m >>> 0)), ...keys.flatMap((k) => u32(fields[k]!))];
}

test("SMSG_UPDATE_OBJECT values: health, maximum and mana of the capture's units only (UpdateFields.h l.96–105)", () => {
  const payload = [...u32(2), ...valuesBlock(TANK, { 0x18: 21_000, 0x20: 40_000 }), ...valuesBlock(0x0000000000000999n, { 0x18: 5 })];
  assert.deepEqual(decodeUpdateValues(hex(payload), false, new Set([DRUID, TANK])), { units: [{ guid: TANK, health: 21_000, maxHealth: 40_000 }] });
  // A block of a capture unit that sets none of the four fields gives no entry.
  assert.deepEqual(decodeUpdateValues(hex([...u32(1), ...valuesBlock(TANK, { 0x4a: 7 })]), false, new Set([TANK])), { units: [] });
  // All four fields, and the druid's mana with its maximum.
  assert.deepEqual(decodeUpdateValues(hex([...u32(1), ...valuesBlock(DRUID, { 0x18: 30_000, 0x19: 22_000, 0x20: 31_000, 0x21: 23_500 })]), false, new Set([DRUID])),
    { units: [{ guid: DRUID, health: 30_000, maxHealth: 31_000, mana: 22_000, maxMana: 23_500 }] });
});

test("SMSG_COMPRESSED_UPDATE_OBJECT: the plain size, then zlib (UpdateObject.ts l.183–190; WorldSocket.cpp l.99–119)", () => {
  const plain = Uint8Array.from([...u32(1), ...valuesBlock(DRUID, { 0x19: 15_000 })]);
  const payload = [...u32(plain.byteLength), ...deflateSync(plain)];
  assert.deepEqual(decodeUpdateValues(hex(payload), true, new Set([DRUID])), { units: [{ guid: DRUID, mana: 15_000 }] });
  assert.throws(() => decodeUpdateValues(hex([...u32(plain.byteLength + 1), ...deflateSync(plain)]), true, new Set([DRUID])), /inflated to/);
});

test("the heal decoders on druid packets: a Regrowth crit with overheal, a Lifebloom tick, Innervate's tick, the bloom's mana", () => {
  assert.deepEqual(decodeSpellHealLog(hex([...packed(TANK), ...packed(DRUID), ...u32(48443), ...u32(9000), ...u32(1200), ...u32(0), 1, 0])),
    { target: TANK, caster: DRUID, spell: 48443, heal: 9000, overheal: 1200, absorbed: 0, crit: true });
  assert.deepEqual(decodePeriodicAuraLog(hex([...packed(TANK), ...packed(DRUID), ...u32(48451), ...u32(1), ...u32(8), ...u32(1500), ...u32(0), ...u32(0), 0])).entry,
    { kind: "heal", aura: 8, heal: 1500, overheal: 0, absorbed: 0, crit: false });
  assert.deepEqual(decodePeriodicAuraLog(hex([...packed(DRUID), ...packed(DRUID), ...u32(29166), ...u32(1), ...u32(24), ...u32(0), ...u32(786)])).entry,
    { kind: "energize", aura: 24, power: 0, amount: 786 });
  assert.deepEqual(decodeSpellEnergizeLog(hex([...packed(DRUID), ...packed(DRUID), ...u32(64372), ...u32(0), ...u32(279)])),
    { target: DRUID, caster: DRUID, spell: 64372, power: 0, amount: 279 });
  assert.deepEqual(decodePowerUpdate(hex([...packed(DRUID), 0, ...u32(21_734)])), { unit: DRUID, power: 0, value: 21_734 });
});

test("SMSG_AURA_UPDATE: Lifebloom at 3 stacks on the tank, the druid as caster (SA l.189–221)", () => {
  // Effects 0 and 1, AFLAG_POSITIVE (a friendly caster, SA l.124–150), AFLAG_DURATION (l.202–203); not AFLAG_CASTER
  // (the caster is not the holder, l.127), so the caster is written (l.215–216). SpellAuraDefines.h l.27–34.
  const flags = 0x01 | 0x02 | 0x10 | 0x20;
  const bytes = [...packed(TANK), 7, ...u32(48451), flags, 80, 3, ...packed(DRUID), ...u32(9000), ...u32(8820)];
  assert.deepEqual(decodeAuraUpdate(hex(bytes)).auras, [{ slot: 7, spell: 48451, flags, level: 80, stacks: 3, caster: DRUID, maxDuration: 9000, duration: 8820 }]);
});

test("SMSG_SPELL_START and SMSG_SPELL_GO carry the mana left (CAST_FLAG_POWER_LEFT_SELF, S l.4950–4951, l.5052–5053)", () => {
  // CAST_FLAG_HAS_TRAJECTORY 0x2 always (S l.4895), POWER_LEFT_SELF 0x800 for a player's spell with a mana cost (l.4912–4916); Spell.h l.55–87.
  const start = [...packed(DRUID), ...packed(DRUID), 1, ...u32(48441), ...u32(0x2 | 0x800), ...u32(0), ...u32(0x2), ...packed(TANK), ...u32(18_000)];
  assert.equal(decodeSpellStart(hex(start)).power, 18_000);
  const go = [...packed(DRUID), ...packed(DRUID), 1, ...u32(48441), ...u32(0x100 | 0x800), ...u32(77), 1, ...u64(TANK), 0, ...u32(0x2), ...packed(TANK), ...u32(17_260)];
  assert.deepEqual(decodeSpellGo(hex(go)), { caster: DRUID, spell: 48441, time: 77, hits: [TANK], misses: [], power: 17_260 });
});

// Stage S6b Task 1: the existing decoders on the Protection Paladin's packets (docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md).
const PAL = 0x000000000000006bn, PAL_DUMMY = 0xf130007a9a000101n, PAL_NPC = 0xf130008056000102n;

test("SMSG_ATTACKERSTATEUPDATE: the NPC's swing at the paladin, partly blocked (HITINFO_BLOCK, VICTIMSTATE_HIT; U l.6757–6762, l.1881–1915)", () => {
  // hit info NORMALSWING2 0x2 | BLOCK, attacker, target, damage, overkill 0, one part (school 1, f32, u32), state HIT, 0, 0, blocked
  const bytes = [...u32(0x2 | 0x2000), ...packed(PAL_NPC), ...packed(PAL), ...u32(57), ...u32(0), 1, ...u32(1), ...f32(57), ...u32(57), 1, ...u32(0), ...u32(0), ...u32(130)];
  const d = decodeAttackerStateUpdate(hex(bytes));
  assert.deepEqual([d.outcome, d.damage, d.blocked, d.absorbed, d.attacker, d.target], ["block", 57, 130, 0, PAL_NPC, PAL]);
});

test("SMSG_ATTACKERSTATEUPDATE: a full block (VICTIMSTATE_BLOCKS, damage 0) and a block with Ardent Defender's absorb (HITINFO_PARTIAL_ABSORB)", () => {
  const full = [...u32(0x2 | 0x2000), ...packed(PAL_NPC), ...packed(PAL), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), 5, ...u32(0), ...u32(0), ...u32(187)];
  const f = decodeAttackerStateUpdate(hex(full));
  assert.deepEqual([f.outcome, f.damage, f.blocked], ["block", 0, 187]);
  const absorbed = [...u32(0x2 | 0x40 | 0x2000), ...packed(PAL_NPC), ...packed(PAL), ...u32(40), ...u32(0), 1, ...u32(1), ...f32(40), ...u32(40), ...u32(10), 1, ...u32(0), ...u32(0), ...u32(120)];
  const a = decodeAttackerStateUpdate(hex(absorbed));
  assert.deepEqual([a.outcome, a.damage, a.absorbed, a.blocked], ["block", 40, 10, 120]);
});

test("SMSG_AURA_UPDATE: Holy Shield's charges and Holy Vengeance's stacks share the one byte (SA l.211–213)", () => {
  const shield = [...packed(PAL), 3, ...u32(48952), 0x01 | 0x08 | 0x20, 80, 7, ...u32(10_000), ...u32(9_800)];
  assert.deepEqual(decodeAuraUpdate(hex(shield)).auras, [{ slot: 3, spell: 48952, flags: 0x29, level: 80, stacks: 7, caster: PAL, maxDuration: 10_000, duration: 9_800 }]);
  const vengeance = [...packed(PAL_DUMMY), 9, ...u32(31803), 0x01 | 0x20, 80, 4, ...packed(PAL), ...u32(15_000), ...u32(15_000)];
  assert.deepEqual(decodeAuraUpdate(hex(vengeance)).auras, [{ slot: 9, spell: 31803, flags: 0x21, level: 80, stacks: 4, caster: PAL, maxDuration: 15_000, duration: 15_000 }]);
});

test("SMSG_SPELLNONMELEEDAMAGELOG: Shield of Righteousness blocked, and a seal crit (U l.6534–6547)", () => {
  const sor = [...packed(PAL_NPC), ...packed(PAL), ...u32(61411), ...u32(2100), ...u32(0), 2, ...u32(0), ...u32(0), 0, 0, ...u32(160), ...u32(0x0), 0];
  assert.deepEqual(decodeSpellNonMeleeDamageLog(hex(sor)), { target: PAL_NPC, caster: PAL, spell: 61411, damage: 2100, overkill: 0, school: 2, absorbed: 0, resisted: 0, physical: 0, blocked: 160, hitInfo: 0, crit: false });
  const seal = [...packed(PAL_DUMMY), ...packed(PAL), ...u32(42463), ...u32(880), ...u32(0), 2, ...u32(0), ...u32(0), 0, 0, ...u32(0), ...u32(0x2), 0];
  assert.equal(decodeSpellNonMeleeDamageLog(hex(seal)).crit, true);
});

test("SMSG_PERIODICAURALOG: a Holy Vengeance tick and Divine Plea's OBS_MOD_POWER mana (U l.6647–6666)", () => {
  const tick = [...packed(PAL_DUMMY), ...packed(PAL), ...u32(31803), ...u32(1), ...u32(3), ...u32(410), ...u32(0), ...u32(2), ...u32(0), ...u32(0), 0];
  assert.deepEqual(decodePeriodicAuraLog(hex(tick)).entry, { kind: "damage", aura: 3, damage: 410, overkill: 0, school: 2, absorbed: 0, resisted: 0, crit: false });
  const plea = [...packed(PAL), ...packed(PAL), ...u32(54428), ...u32(1), ...u32(21), ...u32(0), ...u32(454)];
  assert.deepEqual(decodePeriodicAuraLog(hex(plea)).entry, { kind: "energize", aura: 21, power: 0, amount: 454 });
});

test("SMSG_SPELLENERGIZELOG and SMSG_SPELLHEALLOG: Spiritual Attunement's mana, Ardent Defender's heal (U l.8152–8167, l.8188–8192)", () => {
  assert.deepEqual(decodeSpellEnergizeLog(hex([...packed(PAL), ...packed(PAL), ...u32(31786), ...u32(0), ...u32(212)])), { target: PAL, caster: PAL, spell: 31786, power: 0, amount: 212 });
  assert.deepEqual(decodeSpellHealLog(hex([...packed(PAL), ...packed(PAL), ...u32(66235), ...u32(10_651), ...u32(0), ...u32(0), 0, 0])),
    { target: PAL, caster: PAL, spell: 66235, heal: 10_651, overheal: 0, absorbed: 0, crit: false });
});

// Stage S7b Task 2: the priest's packets (docs/superpowers/plans/2026-12-07-disc-priest-s7b.md): the new decoders of the
// channels, the cooldown event and the dispels, and the existing decoders on priest-shaped packets.
const PRI = 0x000000000000006cn, BOT = 0x00000000000000f1n, PRI_NPC = 0xf130006ea2000201n;

test("MSG_CHANNEL_START: Penance's heal channel 52988, 2000 ms (Spell.cpp l.5394–5397)", () => {
  assert.deepEqual(decodeChannelStart(hex([...packed(PRI), ...u32(52988), ...u32(2000)])), { caster: PRI, spell: 52988, duration: 2000 });
});
test("MSG_CHANNEL_UPDATE: the time left; 0 ends it (Spell.cpp l.5370–5378)", () => {
  assert.deepEqual(decodeChannelUpdate(hex([...packed(PRI), ...u32(0)])), { caster: PRI, left: 0 });
  assert.deepEqual(decodeChannelUpdate(hex([...packed(PRI), ...u32(1250)])), { caster: PRI, left: 1250 });
});
test("SMSG_COOLDOWN_EVENT: Inner Focus 14751 and the full GUID (Player.cpp l.11317–11318)", () => {
  assert.deepEqual(decodeCooldownEvent(hex([...u32(14751), ...u64(PRI)])), { spell: 14751, unit: PRI });
});
test("SMSG_SPELLDISPELLOG: Abolish Disease removes Frost Fever (SpellEffects.cpp l.2806–2816)", () => {
  const bytes = [...packed(BOT), ...packed(PRI), ...u32(552), 0, ...u32(1), ...u32(67767), 0];
  assert.deepEqual(decodeSpellDispelLog(hex(bytes)), { target: BOT, caster: PRI, spell: 552, removed: [{ spell: 67767, cleansed: false }] });
});
test("SMSG_DISPEL_FAILED: full GUIDs, then the failed auras (SpellEffects.cpp l.2783–2794)", () => {
  const bytes = [...u64(PRI), ...u64(PRI_NPC), ...u32(988), ...u32(48161), ...u32(48073)];
  assert.deepEqual(decodeDispelFailed(hex(bytes)), { caster: PRI, target: PRI_NPC, spell: 988, failed: [48161, 48073] });
});
test("SMSG_AURA_UPDATE: PoM's 48111 charges and Inner Fire's charges share the stack byte (SA l.211–213)", () => {
  const flags = 0x01 | 0x20; // effect 0, AFLAG_DURATION; the caster written (not the holder)
  const pom = [...packed(BOT), 7, ...u32(48111), flags, 80, 4, ...packed(PRI), ...u32(30_000), ...u32(29_500)];
  assert.equal((decodeAuraUpdate(hex(pom)).auras[0] as { stacks: number }).stacks, 4);
  const innerFire = [...packed(PRI), 2, ...u32(48168), 0x01 | 0x08 | 0x20, 80, 20, ...u32(1_800_000), ...u32(1_799_000)];
  assert.deepEqual(decodeAuraUpdate(hex(innerFire)).auras, [{ slot: 2, spell: 48168, flags: 0x29, level: 80, stacks: 20, caster: PRI, maxDuration: 1_800_000, duration: 1_799_000 }]);
});
test("SMSG_CAST_FAILED: TARGET_AURASTATE 111 and AURA_BOUNCED 9 for PW:S (SD l.946, l.1048)", () => {
  assert.equal(decodeCastFailed(hex([1, ...u32(48066), 111])).result, 111);
  assert.equal(decodeCastFailed(hex([2, ...u32(48066), 9])).result, 9);
});
test("SMSG_ATTACKERSTATEUPDATE: a Reaver swing fully absorbed by PW:S (HITINFO_FULL_ABSORB, U l.1989, l.2002–2005, l.6741–6747)", () => {
  // CalculateMeleeDamage: the part's damage after the absorb is 0, its absorb the whole swing, HITINFO_FULL_ABSORB 0x20; the
  // victim state stays VICTIMSTATE_HIT of the normal outcome. Written: damage 0, one part (school 1, f32 0, u32 0), absorbed 2900.
  const bytes = [...u32(0x2 | 0x20), ...packed(PRI_NPC), ...packed(BOT), ...u32(0), ...u32(0), 1, ...u32(1), ...f32(0), ...u32(0), ...u32(2900), 1, ...u32(0), ...u32(0)];
  const d = decodeAttackerStateUpdate(hex(bytes));
  assert.deepEqual([d.outcome, d.damage, d.absorbed, d.state, d.attacker, d.target], ["normal", 0, 2900, 1, PRI_NPC, BOT]);
  // Partly absorbed (the shield's last 700 of a 2900 swing): HITINFO_PARTIAL_ABSORB 0x40, damage 2200, absorbed 700.
  const partial = [...u32(0x2 | 0x40), ...packed(PRI_NPC), ...packed(BOT), ...u32(2200), ...u32(0), 1, ...u32(1), ...f32(2200), ...u32(2200), ...u32(700), 1, ...u32(0), ...u32(0)];
  const q = decodeAttackerStateUpdate(hex(partial));
  assert.deepEqual([q.outcome, q.damage, q.absorbed], ["normal", 2200, 700]);
});

// Stage S12b, the Frost DK's packets (Parityfdk GUID 0x6d).
const FDK = 0x000000000000006dn;

test("SMSG_CLEAR_COOLDOWN: u32 spell, then the full u64 GUID (Player::SendClearCooldown P l.15124–15133)", () => {
  assert.deepEqual(decodeClearCooldown(hex([...u32(51411), ...u64(FDK)])), { spell: 51411, unit: FDK });
  assert.throws(() => decodeClearCooldown(hex([...u32(51411), ...u64(FDK), 0])), /unread/);
});

test("handOf: HITINFO_OFFHAND 0x4 is the off hand (Unit.h l.102); HITINFO_AFFECTS_VICTIM alone is `.damage`'s log (cs_misc l.3267)", () => {
  assert.equal(handOf(0x2 | 0x4), 1);
  assert.equal(handOf(0x2), 0);
  assert.equal(HITINFO.offhand, 0x4);
  assert.equal(HITINFO.affectsVictim, 0x2);
});

const f32bits = (n: number) => { const v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, n, true); return v.getUint32(0, true); };
const fr = Math.fround;

test("SMSG_UPDATE_OBJECT values: the player's stats, attack times, damage, crit and visible enchants (UpdateFields.h l.120–164, l.317–353)", () => {
  const fields = {
    0x3e: 1820, 0x3f: 1820, 0x46: f32bits(1234.5), 0x47: f32bits(1500.25), 0x48: f32bits(600.5), 0x49: f32bits(700.75),
    0x54: 2100, 0x55: 300, 0x63: 17_553, 0x7b: 3916, 0x7c: 0x0000_0064, 0x7d: f32bits(0.1),
    0x13a: 3370, 0x13c: 3368, 0x405: f32bits(27.25), 0x407: f32bits(27.5),
  };
  const payload = [...u32(1), ...valuesBlock(FDK, fields)];
  assert.deepEqual(decodePlayerValues(hex(payload), false, FDK), {
    attackTime: [1820, 1820], damage: [1234.5, 1500.25], offhandDamage: [600.5, 700.75], strength: 2100, agility: 300, armor: 17_553,
    attackPower: 3916, attackPowerMods: [100, 0], attackPowerMultiplier: fr(0.1), enchants: [3370, 3368], crit: 27.25, offhandCrit: 27.5,
  });
  // The compressed form gives the same (the inflate shared with decodeUpdateValues).
  const plain = Uint8Array.from(payload);
  const zipped = [...u32(plain.byteLength), ...deflateSync(plain)];
  assert.deepEqual(decodePlayerValues(hex(zipped), true, FDK)?.enchants, [3370, 3368]);
  // Another unit's block, or a block without any of the fields: undefined.
  assert.equal(decodePlayerValues(hex([...u32(1), ...valuesBlock(0x99n, { 0x54: 1 })]), false, FDK), undefined);
  assert.equal(decodePlayerValues(hex([...u32(1), ...valuesBlock(FDK, { 0x18: 1 })]), false, FDK), undefined);
});

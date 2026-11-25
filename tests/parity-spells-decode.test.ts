import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeAddRunePower, decodeAttackerStateUpdate, decodeAttackStart, decodeAttackStop, decodeAuraUpdate, decodeCastFailed, decodeConvertRune, decodePeriodicAuraLog, decodePowerUpdate,
  decodeResyncRunes, decodeSpellEnergizeLog, decodeSpellGo, decodeSpellHealLog, decodeSpellLogMiss, decodeSpellNonMeleeDamageLog,
  decodeSpellStart, parseRows,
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

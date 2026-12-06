import { test } from "node:test";
import assert from "node:assert/strict";
import { auraIntervals, absorbHits, pomChains, channelRuns, cooldownMeasures, type FoldPacket } from "../tools/parity-priest-folds.ts";

const PRI = "6c", A = "f1", B = "f2", NPC = "f130006ea2000201";
let seq = 0;
const p = (serverAt: number, opcode: string, d: unknown): FoldPacket => ({ seq: ++seq, at: serverAt, serverAt, opcode, d, run: 0 });
const aura = (at: number, unit: string, slot: number, spell: number, caster: string, stacks = 0, duration = 15_000) =>
  p(at, "SMSG_AURA_UPDATE", { unit, auras: spell ? [{ slot, spell, flags: 0x21, level: 80, stacks, caster, maxDuration: duration, duration }] : [{ slot, spell: 0 }] });

test("auraIntervals: Weakened Soul from its apply to its removal, a refresh kept in the same life", () => {
  const log = [aura(1000, A, 5, 6788, PRI), aura(9000, A, 5, 6788, PRI), aura(24_000, A, 5, 0, PRI)];
  const [ws] = auraIntervals(log);
  assert.equal(ws!.spell, 6788); assert.equal(ws!.fromAt, 1000); assert.equal(ws!.toAt, 24_000);
  assert.deepEqual(ws!.updates.map((u) => u.serverAt), [1000, 9000]);
  assert.equal(ws!.toSeq, log[2]!.seq); // the packet that closed it (the view's packet order)
});
test("auraIntervals: another spell in the slot ends the life before it; AURA_UPDATE_ALL closes the slots it leaves out", () => {
  const log = [aura(1000, A, 5, 6788, PRI), aura(2000, A, 5, 48066, PRI, 0, 30_000),
    p(3000, "SMSG_AURA_UPDATE_ALL", { unit: A, auras: [] })];
  const lives = auraIntervals(log);
  assert.deepEqual(lives.map((l) => [l.spell, l.toAt]), [[6788, 2000], [48066, 3000]]);
});
test("absorbHits: each absorbed hit with the absorb auras held then and the removals of that server update", () => {
  const log = [aura(1000, A, 1, 47753, PRI, 0, 12_000), aura(1010, A, 2, 48066, PRI, 0, 30_000),
    p(5000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: A, damage: 300, absorbed: 2500, outcome: "normal" }),
    aura(5000, A, 1, 0, PRI)];
  const [hit] = absorbHits(auraIntervals(log), log, A, new Set([47753, 48066]));
  assert.equal(hit!.absorbed, 2500); assert.deepEqual(hit!.held.map((h) => h.spell), [47753, 48066]);
  assert.deepEqual(hit!.removed, [47753]);
});
test("absorbHits: a removal sent before its hit's log (the shields capture: 18 ms, one server update) counts the life as held and removed by that hit", () => {
  const log = [aura(1000, B, 3, 48066, PRI, 0, 30_000),
    p(5000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: B, damage: 0, absorbed: 1100, outcome: "normal" }),
    aura(9000, B, 3, 0, PRI),
    p(9018, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: B, damage: 1003, absorbed: 298, outcome: "normal" })];
  const hits = absorbHits(auraIntervals(log), log, B, new Set([48066]), 31);
  assert.deepEqual(hits.map((h) => [h.absorbed, h.held.map((x) => x.spell), h.removed]), [[1100, [48066], []], [298, [48066], [48066]]]);
  // Without the tolerance the second hit holds nothing: the error names it.
  assert.throws(() => absorbHits(auraIntervals(log), log, B, new Set([48066])), /no absorb aura held/);
  // A hit on the holder between the removal and the absorbed one: the removal was not that hit's.
  const other = [aura(1000, B, 3, 48066, PRI, 0, 30_000), aura(9000, B, 3, 0, PRI),
    p(9005, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: B, damage: 500, absorbed: 0, outcome: "normal" }),
    p(9018, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: B, damage: 1003, absorbed: 298, outcome: "normal" })];
  assert.throws(() => absorbHits(auraIntervals(other), other, B, new Set([48066]), 31), /no absorb aura held/);
});
test("absorbHits: an absorbed hit with no absorb aura held is an error naming the packet", () => {
  const log = [p(5000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: A, damage: 0, absorbed: 300, outcome: "normal" })];
  assert.throws(() => absorbHits(auraIntervals(log), log, A, new Set([48066])), /no absorb aura held/);
});
test("pomChains: the cast, then each jump: the heal on the holder, 41637 to the next, 48111 with one charge less", () => {
  const log = [
    p(1000, "SMSG_SPELL_GO", { caster: PRI, spell: 48113, hits: [A], misses: [] }), aura(1000, A, 3, 48111, PRI, 5, 30_000),
    p(4000, "SMSG_SPELLHEALLOG", { target: A, caster: A, spell: 33110, heal: 4000, overheal: 0, absorbed: 0, crit: false }),
    p(4000, "SMSG_SPELL_GO", { caster: A, spell: 41637, hits: [B], misses: [] }), aura(4000, A, 3, 0, PRI),
    aura(4000, B, 4, 48111, PRI, 4, 30_000),
  ];
  const [chain] = pomChains(auraIntervals(log), log, PRI, 20);
  assert.deepEqual(chain!.links.map((l) => [l.holder, l.charges, l.jumpTo ?? null]), [[A, 5, B], [B, 4, null]]);
  assert.equal(chain!.links[0]!.heal!.heal, 4000);
});
test("channelRuns: Penance's 52988 from its start to the update 0", () => {
  const log = [p(1000, "MSG_CHANNEL_START", { caster: PRI, spell: 52988, duration: 2000 }), p(3010, "MSG_CHANNEL_UPDATE", { caster: PRI, left: 0 })];
  assert.deepEqual(channelRuns(log, PRI).map((r) => [r.spell, r.startAt, r.endAt]), [[52988, 1000, 3010]]);
});
test("cooldownMeasures: the queued probe marks the end; an earlier refusal bounds it below (PU l.2392–2415)", () => {
  const go = (at: number) => p(at, "SMSG_SPELL_GO", { caster: PRI, spell: 10060, hits: [PRI], misses: [] });
  const log = [go(1000), p(96_000, "SMSG_CAST_FAILED", { castCount: 1, spell: 10060, result: 67 }), go(97_010)];
  const probes = [{ spell: 10060, sentAt: 95_990, serverAt: 96_000, answer: "not-ready" as const },
    { spell: 10060, sentAt: 96_790, serverAt: 96_800, answer: "accepted" as const }];
  assert.deepEqual(cooldownMeasures(log, probes, PRI)[0], { spell: 10060, fromAt: 1000, from: "go", refusedAt: [96_000], acceptedAt: 97_010, lower: 95_000, upper: 96_010 });
});

test("absorbHits: a life left open at the end of another run's packets is not held (a stopped segment's last PW:S)", () => {
  const stopped = [aura(1000, B, 3, 48066, PRI, 0, 30_000)];
  const next = [aura(60_000, B, 4, 47753, PRI, 0, 12_000),
    p(61_000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: B, damage: 299, absorbed: 1261, outcome: "normal" })];
  const lives = [...auraIntervals(stopped), ...auraIntervals(next)];
  assert.deepEqual(absorbHits(lives, next, B, new Set([48066, 47753])).map((h) => h.held.map((x) => x.spell)), [[47753]]);
});

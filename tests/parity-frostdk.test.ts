// S12b, tools/parity-frostdk.ts's pure parts: the program, the kept packets, the fixture's segments, the decoder, the restore list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FDK, FDK_AURA, HB_RANKS, KEPT_FDK, decodeFdkKept, fdkUndo, nextFdk, phaseAt, type FdkState } from "../tools/parity-frostdk.ts";
import { KEPT } from "../tools/parity-dk.ts";
import { newSnapshot, recordChange } from "../tools/parity-priest.ts";

const ready: FdkState = {
  segment: "rotation", targetFever: true, targetPlague: true, focusFever: true, focusPlague: true, killingMachine: false, freezingFog: false,
  runic: 0, runes: { blood: 2, frost: 2, unholy: 2, death: 0 }, ready: new Set([FDK.howlingBlast, FDK.unbreakableArmor, FDK.pestilence]),
};

test("the kept packets: S2b's, SMSG_CLEAR_COOLDOWN, the update objects", () => {
  for (const op of KEPT) assert.ok(KEPT_FDK.includes(op), op);
  for (const op of ["SMSG_CLEAR_COOLDOWN", "SMSG_UPDATE_OBJECT", "SMSG_COMPRESSED_UPDATE_OBJECT"]) assert.ok(KEPT_FDK.includes(op), op);
});

test("Rime's free Howling Blast first, then the diseases, Pestilence, Unbreakable Armor", () => {
  assert.equal(nextFdk({ ...ready, freezingFog: true, targetFever: false }), FDK.howlingBlast);
  assert.equal(nextFdk({ ...ready, targetFever: false }), FDK.icyTouch);
  assert.equal(nextFdk({ ...ready, targetPlague: false }), FDK.plagueStrike);
  assert.equal(nextFdk({ ...ready, focusPlague: false }), FDK.pestilence);
  assert.equal(nextFdk(ready), FDK.unbreakableArmor);
});

test("Killing Machine: Frost Strike from 32 runic power (the glyph's cost), else Howling Blast; then Obliterate, Blood Strike, Frost Strike at 80", () => {
  const s = { ...ready, ready: new Set([FDK.howlingBlast]) };
  assert.equal(nextFdk({ ...s, killingMachine: true, runic: 32 }), FDK.frostStrike);
  assert.equal(nextFdk({ ...s, killingMachine: true, runic: 31 }), FDK.howlingBlast);
  assert.equal(nextFdk(s), FDK.obliterate);
  assert.equal(nextFdk({ ...s, runes: { blood: 2, frost: 0, unholy: 0, death: 0 } }), FDK.bloodStrike);
  assert.equal(nextFdk({ ...s, runes: { blood: 1, frost: 0, unholy: 0, death: 0 }, runic: 80 }), FDK.frostStrike);
  assert.equal(nextFdk({ ...s, runes: { blood: 1, frost: 0, unholy: 0, death: 0 }, runic: 79 }), null);
  // Death runes stand in for frost or unholy (Obliterate takes them, Spell::CheckRuneCost S l.5636–5658).
  assert.equal(nextFdk({ ...s, runes: { blood: 0, frost: 1, unholy: 0, death: 1 } }), FDK.obliterate);
});

test("foreign: only Frost Strike and Obliterate (no disease of his own reaches the dummy)", () => {
  const s: FdkState = { ...ready, segment: "foreign", targetFever: false, targetPlague: false, freezingFog: true, killingMachine: true, runic: 10 };
  assert.equal(nextFdk(s), FDK.obliterate);
  assert.equal(nextFdk({ ...s, runic: 40 }), FDK.frostStrike);
  assert.equal(nextFdk({ ...s, runes: { blood: 2, frost: 0, unholy: 0, death: 0 } }), null);
  // Without Killing Machine, Frost Strike from its cost: the segment needs Frost Strikes for (e).
  assert.equal(nextFdk({ ...s, killingMachine: false, runic: 40, runes: { blood: 2, frost: 0, unholy: 0, death: 0 } }), FDK.frostStrike);
});

test("the execute phases: above from 39 % down to 35.5 %, then below", () => {
  assert.equal(phaseAt(39.2), "above");
  assert.equal(phaseAt(35.6), "above");
  assert.equal(phaseAt(35.5), "switch");
  assert.equal(phaseAt(30), "below");
  assert.deepEqual(HB_RANKS, [49184, 51409, 51410, 51411]);
  assert.equal(FDK_AURA.killingMachine, 51124);
});

test("decodeFdkKept: SMSG_CLEAR_COOLDOWN of the player only; update objects as the player's values or a unit's health", () => {
  const me = 0x6dn;
  const clear = { seq: 1, at: 5, opcode: "SMSG_CLEAR_COOLDOWN", hex: "d3c80000" + "6d00000000000000" };
  assert.deepEqual(decodeFdkKept(clear, new Set([me]), me)?.d, { spell: 51411, unit: me });
  const other = { ...clear, hex: "d3c80000" + "6e00000000000000" };
  assert.equal(decodeFdkKept(other, new Set([me]), me), undefined);
  // An update object naming none of the capture's GUIDs is not kept (one values block of another unit's health: 0x18).
  const otherBlock = "01000000" + "00" + "01" + "99" + "01" + "00000001" + "05000000";
  assert.equal(decodeFdkKept({ seq: 2, at: 6, opcode: "SMSG_UPDATE_OBJECT", hex: otherBlock }, new Set([me]), me), undefined);
});

test("fdkUndo: the spawned units deleted, the buffs removed, the learned runeforge spells unlearned, the spot; twice is nothing", () => {
  let s = newSnapshot({ spot: { map: 0, x: 1, y: 2, z: 3 }, auras: [48266], kit: [], group: [], bots: [] }, "F:/wotlk-web-frostdk", "t");
  s = recordChange(s, { kind: "unit", entry: 31146, guid: "f130007992000123" });
  s = recordChange(s, { kind: "learn", spell: 53343 });
  const first = fdkUndo(s, { units: ["f130007992000123"], auras: [48266, 55610], known: [53343], spot: { map: 0, x: 40, y: 2, z: 3 } });
  assert.deepEqual(first, ["@f130007992000123 .npc delete", ".unaura 55610", ".unlearn 53343", ".go xyz 1.000 2.000 3.000 0"]);
  assert.deepEqual(fdkUndo(s, { units: [], auras: [48266], known: [], spot: { map: 0, x: 1, y: 2, z: 3 } }), []);
});

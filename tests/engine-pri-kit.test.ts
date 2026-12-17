// S7a2 Task 15: the kit, and the full premade enabling on the runner (enableCaster's checkKit), with and without the ICC buffs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../src/engine/character/specs.ts";
import { priestLab, priestSheet } from "./priest-helpers.ts";

test("S7a's kit: S7a1's seven, then Penance, PoM, Pain Suppression, Power Infusion, Inner Focus, Divine Hymn, Hymn of Hope, Dispel Magic, Abolish Disease, Inner Fire; then the full bar's (17 Dec 2026); Shackle Undead (the crowd control stage)", () => {
  assert.deepEqual([...KITS["priest:healer"]!].sort((a, b) => a - b),
    [48066, 48071, 48063, 48120, 48173, 48068, 48072, 53007, 48113, 33206, 10060, 14751, 64843, 64901, 988, 552, 48168,
      6346, 10890, 586, 48078, 48123, 48135, 48127, 48125, 48158, 48300, 53023, 10955, 34433].sort((a, b) => a - b)); // + Shadowfiend (the guardians)
});

for (const icc of [false, true]) {
  test(`the full premade enables on the runner (checkKit passes), ${icc ? "with" : "without"} the ICC buffs`, () => {
    priestLab(() => null, { enable: true, sheet: priestSheet(undefined, { icc }) });
  });
}

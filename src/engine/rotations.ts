// The rotations by spec (KITS key), from server/rotations/: written by hand in S1c; S1d's editor saves them through the
// dev server as the playbooks are (rotationStore.ts, vite.config.ts rotations(): /__rotation/<file>, keyed by file name). Each is loaded and checked once, at import (rotation.ts loadRotation): a rotation with
// an unknown name, a cast outside its kit or a spell the runner does not build is an error before any fight.

import fireMage from "#rotations/fire-mage.json" with { type: "json" };
import frostMage from "#rotations/frost-mage.json" with { type: "json" };
import bloodDk from "#rotations/blood-dk.json" with { type: "json" };
import restoDruid from "#rotations/resto-druid.json" with { type: "json" };
import protPaladin from "#rotations/prot-paladin.json" with { type: "json" };
import discPriest from "#rotations/disc-priest.json" with { type: "json" };
import afflictionWarlock from "#rotations/affliction-warlock.json" with { type: "json" };
import marksmanshipHunter from "#rotations/marksmanship-hunter.json" with { type: "json" };
import frostDk from "#rotations/frost-dk.json" with { type: "json" };
import unholyDk from "#rotations/unholy-dk.json" with { type: "json" };
import balanceDruid from "#rotations/balance-druid.json" with { type: "json" };
import shadowPriest from "#rotations/shadow-priest.json" with { type: "json" };
import elementalShaman from "#rotations/elemental-shaman.json" with { type: "json" };
import enhancementShaman from "#rotations/enhancement-shaman.json" with { type: "json" };
import retPaladin from "#rotations/ret-paladin.json" with { type: "json" };
import holyPaladin from "#rotations/holy-paladin.json" with { type: "json" };
import furyWarrior from "#rotations/fury-warrior.json" with { type: "json" };
import armsWarrior from "#rotations/arms-warrior.json" with { type: "json" };
import protWarrior from "#rotations/prot-warrior.json" with { type: "json" };
import combatRogue from "#rotations/combat-rogue.json" with { type: "json" };
import feralCat from "#rotations/feral-cat.json" with { type: "json" };
import feralBear from "#rotations/feral-bear.json" with { type: "json" };
import assassinationRogue from "#rotations/assassination-rogue.json" with { type: "json" };
import restoShaman from "#rotations/resto-shaman.json" with { type: "json" };
import arcaneMage from "#rotations/arcane-mage.json" with { type: "json" };
import survivalHunter from "#rotations/survival-hunter.json" with { type: "json" };
import destructionWarlock from "#rotations/destruction-warlock.json" with { type: "json" };
import holyPriest from "#rotations/holy-priest.json" with { type: "json" };
import subtletyRogue from "#rotations/subtlety-rogue.json" with { type: "json" };
import beastMasteryHunter from "#rotations/beast-mastery-hunter.json" with { type: "json" };
import demonologyWarlock from "#rotations/demonology-warlock.json" with { type: "json" };
import { loadRotation, type ResolvedRotation } from "./rotation.ts";

/** The rotation files as written (server/rotations/<file>.json), by file name. */
export const ROTATION_SOURCES: Readonly<Record<string, unknown>> = { "fire-mage": fireMage, "frost-mage": frostMage, "blood-dk": bloodDk, "resto-druid": restoDruid, "prot-paladin": protPaladin, "disc-priest": discPriest, "affliction-warlock": afflictionWarlock, "marksmanship-hunter": marksmanshipHunter, "frost-dk": frostDk, "balance-druid": balanceDruid, "shadow-priest": shadowPriest, "elemental-shaman": elementalShaman, "enhancement-shaman": enhancementShaman, "ret-paladin": retPaladin, "holy-paladin": holyPaladin, "fury-warrior": furyWarrior, "prot-warrior": protWarrior, "combat-rogue": combatRogue, "feral-cat": feralCat, "feral-bear": feralBear, "resto-shaman": restoShaman, "arcane-mage": arcaneMage, "survival-hunter": survivalHunter, "arms-warrior": armsWarrior, "assassination-rogue": assassinationRogue, "destruction-warlock": destructionWarlock, "holy-priest": holyPriest, "subtlety-rogue": subtletyRogue, "beast-mastery-hunter": beastMasteryHunter, "unholy-dk": unholyDk, "demonology-warlock": demonologyWarlock };

const loaded = Object.entries(ROTATION_SOURCES).map(([file, raw]) => ({ file, rotation: loadRotation(raw) }));

export const ROTATIONS: Readonly<Record<string, ResolvedRotation>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.rotation])));

/** Each spec's rotation file (server/rotations/<file>.json), by KITS key: the dev server's /__rotation/<file> store. */
export const ROTATION_FILES: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.file])));
if (Object.keys(ROTATION_FILES).length !== loaded.length) throw new Error("rotations.ts: two rotation files hold the same spec");

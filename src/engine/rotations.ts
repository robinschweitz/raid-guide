// The rotations by spec (KITS key), from server/rotations/: written by hand in S1c; S1d's editor saves them through the
// dev server as the playbooks are (rotationStore.ts, vite.config.ts rotations(): /__rotation/<file>, keyed by file name). Each is loaded and checked once, at import (rotation.ts loadRotation): a rotation with
// an unknown name, a cast outside its kit or a spell the runner does not build is an error before any fight.

import fireMage from "../../server/rotations/fire-mage.json" with { type: "json" };
import bloodDk from "../../server/rotations/blood-dk.json" with { type: "json" };
import restoDruid from "../../server/rotations/resto-druid.json" with { type: "json" };
import protPaladin from "../../server/rotations/prot-paladin.json" with { type: "json" };
import discPriest from "../../server/rotations/disc-priest.json" with { type: "json" };
import { loadRotation, type ResolvedRotation } from "./rotation.ts";

/** The rotation files as written (server/rotations/<file>.json), by file name. */
export const ROTATION_SOURCES: Readonly<Record<string, unknown>> = { "fire-mage": fireMage, "blood-dk": bloodDk, "resto-druid": restoDruid, "prot-paladin": protPaladin, "disc-priest": discPriest };

const loaded = Object.entries(ROTATION_SOURCES).map(([file, raw]) => ({ file, rotation: loadRotation(raw) }));

export const ROTATIONS: Readonly<Record<string, ResolvedRotation>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.rotation])));

/** Each spec's rotation file (server/rotations/<file>.json), by KITS key: the dev server's /__rotation/<file> store. */
export const ROTATION_FILES: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.file])));
if (Object.keys(ROTATION_FILES).length !== loaded.length) throw new Error("rotations.ts: two rotation files hold the same spec");

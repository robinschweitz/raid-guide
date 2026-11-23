// The rotation files' store (stage S1d): what the dev server's /__rotation/<file> (vite.config.ts rotations()) answers, as
// pure functions, so its rules are tested without a server. A file is one of rotations.ts ROTATION_FILES. A save must be
// that file's spec's rotation and pass loadRotation, the check the engine makes at import: an invalid rotation is never
// written. Written as two-space JSON with a newline, as the playbooks are.

import { loadRotation } from "./rotation.ts";
import { ROTATION_FILES } from "./rotations.ts";

export interface StoreAnswer { status: number; text: string; write?: string; spec?: string }

/** The spec a rotation file holds (status 200), or the answer refusing the name. */
export function rotationFile(name: string): StoreAnswer {
  if (!/^[a-z0-9-]+$/.test(name)) return { status: 400, text: "bad name" };
  const spec = Object.keys(ROTATION_FILES).find((s) => ROTATION_FILES[s] === name);
  if (!spec) return { status: 404, text: `no rotation file "${name}" (src/engine/rotations.ts ROTATION_FILES)` };
  return { status: 200, text: "ok", spec };
}

/** A POST's answer: the file's text to write, or why not. */
export function rotationPost(name: string, body: string): StoreAnswer {
  const file = rotationFile(name);
  if (file.status !== 200) return file;
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return { status: 400, text: "not JSON" }; }
  if ((parsed as { spec?: unknown } | null)?.spec !== file.spec) return { status: 400, text: `not the rotation of ${file.spec}` };
  try { loadRotation(parsed); } catch (error) { return { status: 400, text: error instanceof Error ? error.message : String(error) }; }
  return { status: 200, text: "ok", write: `${JSON.stringify(parsed, null, 2)}\n` };
}

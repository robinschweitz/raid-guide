import { test } from "node:test";
import assert from "node:assert/strict";
import { Automation, type AutomationHost } from "../src/browser/Automation.ts";
import type { WorldSession } from "../src/net/WorldSession.ts";

// The page's packet log (src/browser/Automation.ts attachSession): update objects whole up to 64 KiB, other payloads 4 KiB.
// The parity tools (tools/parity-drive.ts kept) refuse a cut payload of a kept opcode, and stage S3b keeps the update objects.

test("the packet log keeps update objects whole up to 64 KiB and cuts other payloads at 4096 bytes", () => {
  // The constructor listens for the page's errors; Node has no window.
  const g = globalThis as { window?: unknown };
  const hadWindow = "window" in g;
  if (!hadWindow) g.window = { addEventListener() {} };
  try {
    const automation = new Automation({} as AutomationHost);
    const session = { packetObservers: new Set<(dir: "in" | "out", opcode: number, payload: Uint8Array) => void>() };
    automation.attachSession(session as unknown as WorldSession);
    const send = (opcode: number, size: number) => { for (const observe of session.packetObservers) observe("in", opcode, new Uint8Array(size).fill(0xab)); };
    send(0x0a9, 20_000); // SMSG_UPDATE_OBJECT
    send(0x1f6, 70_000); // SMSG_COMPRESSED_UPDATE_OBJECT, over the limit
    send(0x14a, 5000); // SMSG_ATTACKERSTATEUPDATE
    const entries = automation.packets.since(0, undefined, 10).entries;
    assert.deepEqual(entries.map((e) => [e.opcode, e.size, e.hex.length / 2]), [
      ["SMSG_UPDATE_OBJECT", 20_000, 20_000],
      ["SMSG_COMPRESSED_UPDATE_OBJECT", 70_000, 65_536],
      ["SMSG_ATTACKERSTATEUPDATE", 5000, 4096],
    ]);
  } finally {
    if (!hadWindow) delete g.window;
  }
});

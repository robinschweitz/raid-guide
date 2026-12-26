import assert from "node:assert/strict";
import { test } from "node:test";
import { fileReader, spellReader } from "../src/training/readFile.ts";

const answers = (...list: (Response | Error)[]) => {
  const asked: string[] = [];
  return { asked, get: async (url: string) => { asked.push(url); const next = list.shift()!; if (next instanceof Error) throw next; return next; } };
};
const waits = () => { const ms: number[] = []; return { ms, wait: async (n: number) => { ms.push(n); } }; };

test("A file whose request fails is asked for again; one the client lacks is not", async () => {
  const a = answers(new TypeError("Failed to fetch"), new Response(null, { status: 503 }), new Response(new Uint8Array([1, 2])));
  const w = waits();
  assert.deepEqual(await fileReader("g", "deDE", a.get, w.wait)("World\\a b.m2"), new Uint8Array([1, 2]));
  assert.deepEqual(w.ms, [300, 1000]);
  assert.equal(a.asked[0], "g/v1/deDE/file?path=World%5Ca%20b.m2");
  const none = answers(new Response(null, { status: 404 }));
  assert.equal(await fileReader("g", "deDE", none.get, w.wait)("x"), undefined);
  assert.equal(none.asked.length, 1);
});

test("Spell records are asked for again too, and four failures in a row are an error", async () => {
  const a = answers(new TypeError("Failed to fetch"), Response.json([{ id: 5 }]));
  assert.deepEqual(await spellReader("g", "enGB", a.get, waits().wait)([5, 6]), [{ id: 5 }]);
  assert.equal(a.asked[1], "g/v1/enGB/spells?ids=5,6");
  const down = answers(...Array.from({ length: 4 }, () => new TypeError("Failed to fetch")));
  await assert.rejects(spellReader("g", "enGB", down.get, waits().wait)([5]), /Failed to fetch/);
  assert.equal(down.asked.length, 4);
});

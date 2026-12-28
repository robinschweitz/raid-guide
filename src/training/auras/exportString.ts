// WeakAuras' export strings ("!WA:2!…"), read as data: the text's 64 letters back to bytes (LibDeflate's DecodeForPrint), inflated, and the table
// LibSerialize wrote read back. Read from the addon's own source (WeakAuras 5.20.2: Transmission.lua l.285–340, Libs/LibDeflate, Libs/LibSerialize
// l.583–800); the code is ours. The older formats (no "!WA:2!" before the text) are refused with a word.

import type { LuaTable, LuaValue } from "./luaTable.ts";

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
const VALUE = new Map([...LETTERS].map((letter, i) => [letter, i]));

/** Six bits a letter, the lowest first. */
export function lettersToBytes(text: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let cache = 0, bits = 0;
  for (const letter of text.trim()) {
    const value = VALUE.get(letter);
    if (value === undefined) throw new Error("not a WeakAuras string");
    cache += value * 2 ** bits;
    bits += 6;
    if (bits >= 8) { out.push(cache % 256); cache = Math.floor(cache / 256); bits -= 8; }
  }
  return Uint8Array.from(out);
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** LibSerialize's first value (version 1). */
export function deserialize(bytes: Uint8Array): LuaValue | undefined {
  const text = new TextDecoder("utf-8"), strings: string[] = [], tables: LuaTable[] = [];
  let at = 0;
  const take = (n: number): Uint8Array => { if (at + n > bytes.length) throw new Error("a WeakAuras string without its end"); at += n; return bytes.subarray(at - n, at); };
  const int = (n: number): number => take(n).reduce((sum, byte) => sum * 256 + byte, 0);
  const string = (n: number): string => { const s = text.decode(take(n)); if (n > 2) strings.push(s); return s; };
  const table = (array: number, pairs: number): LuaTable => {
    const made: LuaTable = new Map();
    tables.push(made);
    for (let i = 1; i <= array; i++) { const v = value(); if (v !== undefined) made.set(i, v); }
    for (let i = 0; i < pairs; i++) { const key = value(), v = value(); if ((typeof key === "string" || typeof key === "number") && v !== undefined) made.set(key, v); }
    return made;
  };
  const value = (): LuaValue | undefined => {
    const byte = int(1);
    if (byte & 1) return byte >> 1;
    if ((byte & 3) === 2) {
      const type = (byte >> 2) & 3, count = byte >> 4;
      return type === 0 ? string(count) : type === 1 ? table(0, count) : type === 2 ? table(count, 0) : table((count & 3) + 1, (count >> 2) + 1);
    }
    if ((byte & 7) === 4) { const packed = int(1) * 256 + byte; return byte & 8 ? -(packed - 12) / 16 : (packed - 4) / 16; }
    const type = byte >> 3, width = (first: number): number => type - first + 1;
    if (type === 0) return undefined;
    if (type <= 8) { const n = int([2, 3, 4, 7][(type - 1) >> 1]!); return type % 2 ? n : -n; }
    if (type === 9) { const b = take(8); return new DataView(b.buffer, b.byteOffset, 8).getFloat64(0); }
    if (type <= 11) { const n = Number(text.decode(take(int(1)))); return type === 10 ? n : -n; }
    if (type <= 13) return type === 12;
    if (type <= 16) return string(int(width(14)));
    if (type <= 19) return table(0, int(width(17)));
    if (type <= 22) return table(int(width(20)), 0);
    if (type <= 25) { const w = width(23), array = int(w); return table(array, int(w)); }
    if (type <= 28) return strings[int(width(26)) - 1];
    return tables[int(width(29)) - 1];
  };
  if (int(1) !== 1) throw new Error("a WeakAuras string of another version");
  return value();
}

/** The displays of an export: the group or aura itself (`d`), then all below it (`c`). */
export async function readExport(text: string): Promise<LuaTable[]> {
  const hit = /^!WA:(\d+)!(.+)$/s.exec(text.trim());
  if (!hit || hit[1] !== "2") throw new Error("not a WeakAuras string");
  const root = deserialize(await inflate(lettersToBytes(hit[2]!)));
  if (!(root instanceof Map)) throw new Error("not a WeakAuras string");
  const own = root.get("d"), children = root.get("c");
  return [own, ...(children instanceof Map ? children.values() : [])].filter((v): v is LuaTable => v instanceof Map);
}

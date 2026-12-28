// The data of an addon's SavedVariables file (WTF\Account\<name>\SavedVariables\WeakAuras.lua): global assignments of Lua table constructors
// as the client writes them (`name = {`, `["key"] = value,`, `value, -- [1]`). Read as data: nothing in it runs. Numbers, strings with their
// escapes, booleans, nil and tables; anything else (a function, an expression) is an error.

export type LuaValue = string | number | boolean | LuaTable;
/** A Lua table: its keys as they are written, numbers as numbers. */
export type LuaTable = Map<string | number, LuaValue>;

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'", "\n": "\n" };

/** Every global of the file by its name; a `nil` is left out. */
export function readSavedVariables(text: string): Map<string, LuaValue> {
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const fail = (what: string): never => { throw new Error(`line ${text.slice(0, at).split("\n").length}: ${what}`); };
  const blank = /(?:\s|--\[\[[\s\S]*?\]\]|--(?!\[\[)[^\n]*)*/y, name = /[A-Za-z_][A-Za-z0-9_]*/y, number = /-?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
  const skip = () => { blank.lastIndex = at; blank.exec(text); at = Math.max(at, blank.lastIndex); };
  const take = (pattern: RegExp): string | undefined => { pattern.lastIndex = at; const hit = pattern.exec(text); if (hit) at = pattern.lastIndex; return hit?.[0]; };
  const expect = (mark: string) => { skip(); if (!text.startsWith(mark, at)) fail(`"${mark}" expected`); at += mark.length; };
  const quoted = (): string => {
    const quote = text[at++]!;
    let out = "", from = at;
    for (;;) {
      const c = text[at];
      if (c === undefined) return fail("a string without its end");
      if (c === quote) { out += text.slice(from, at++); return out; }
      if (c !== "\\") { at++; continue; }
      out += text.slice(from, at++);
      // A byte by its number; a letter outside ASCII is several of them in a row, as UTF-8.
      const bytes: number[] = [];
      for (let code = take(/\d{1,3}/y); code !== undefined; code = /^\\\d/.test(text.slice(at, at + 2)) ? (at++, take(/\d{1,3}/y)) : undefined) bytes.push(Number(code));
      if (bytes.length) out += new TextDecoder().decode(Uint8Array.from(bytes));
      else { const e = ESCAPES[text[at]!]; if (e === undefined) fail(`the escape \\${text[at]}`); out += e; at++; }
      from = at;
    }
  };
  const value = (depth: number): LuaValue | undefined => {
    skip();
    const c = text[at];
    if (c === '"' || c === "'") return quoted();
    if (c === "[" && /^\[=*\[/.test(text.slice(at, at + 12))) {
      const open = /\[(=*)\[\r?\n?/y; open.lastIndex = at;
      const hit = open.exec(text)!, close = `]${hit[1]}]`, end = text.indexOf(close, open.lastIndex);
      if (end < 0) fail("a long string without its end");
      const out = text.slice(open.lastIndex, end); at = end + close.length; return out;
    }
    if (c === "{") return table(depth + 1);
    const n = take(number);
    if (n !== undefined) return Number(n);
    const word = take(name);
    if (word === "true" || word === "false") return word === "true";
    if (word === "nil") return undefined;
    return fail(`a value expected, not ${JSON.stringify(word ?? c ?? "the end")}`);
  };
  const table = (depth: number): LuaTable => {
    if (depth > 200) fail("tables too deep");
    at++;
    const out: LuaTable = new Map();
    let next = 1;
    for (;;) {
      skip();
      if (text[at] === "}") { at++; return out; }
      let key: string | number | undefined;
      if (text[at] === "[" && !/^\[=*\[/.test(text.slice(at, at + 12))) {
        at++;
        const k = value(depth);
        if (typeof k !== "string" && typeof k !== "number") fail("a table key that is no string or number");
        key = k as string | number;
        expect("]"); expect("=");
      } else {
        const before = at, word = take(name);
        skip();
        if (word !== undefined && text[at] === "=" && text[at + 1] !== "=") { key = word; at++; } else at = before;
      }
      const v = value(depth);
      if (key === undefined) key = next++;
      if (v !== undefined) out.set(key, v);
      skip();
      if (text[at] === "," || text[at] === ";") at++;
      else if (text[at] !== "}") fail('"," or "}" expected');
    }
  };
  const globals = new Map<string, LuaValue>();
  for (;;) {
    skip();
    if (at >= text.length) return globals;
    const word = take(name);
    if (word === undefined) fail("a name expected");
    expect("=");
    const v = value(0);
    if (v !== undefined) globals.set(word!, v);
    skip();
    if (text[at] === ";") at++;
  }
}

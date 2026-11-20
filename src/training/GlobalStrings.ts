// The client's GlobalStrings.lua read as data (decision 9: game text from game data, without running
// FrameXML): its lines are plain assignments, `NAME = "text";`, with Lua's escapes.

export type Strings = ReadonlyMap<string, string>;

export function parseGlobalStrings(source: string): Map<string, string> {
  const strings = new Map<string, string>();
  const line = /^([A-Z0-9_]+)\s*=\s*"((?:[^"\\]|\\.)*)";?\s*$/gm;
  for (let match = line.exec(source); match; match = line.exec(source)) {
    // Lua's escapes: \n, \t, quotes, the backslash, and decimal codes (\32 is a space).
    const text = match[2]!.replace(/\\(\d{1,3}|n|t|"|\\|')/g, (_, c: string) =>
      (/^\d/.test(c) ? String.fromCharCode(Number(c)) : c === "n" ? "\n" : c === "t" ? "\t" : c));
    strings.set(match[1]!, text);
  }
  return strings;
}

export async function loadGlobalStrings(read: (path: string) => Promise<Uint8Array | undefined>): Promise<Strings> {
  const bytes = await read("Interface\\FrameXML\\GlobalStrings.lua");
  if (!bytes) throw new Error("The client has no Interface\\FrameXML\\GlobalStrings.lua");
  return parseGlobalStrings(new TextDecoder("utf-8").decode(bytes));
}

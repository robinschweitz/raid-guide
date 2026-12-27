// The client's text escapes in the server's texts (Professor Putricide's emotes hold them): |cAARRGGBB … |r colours, |Tpath:height…|t shows a
// texture, || is a bar. Read into parts; the HUD draws them (Hud.ts).

export type TextPart = { text: string; color: string | null } | { icon: string; height: number };

/** A text's parts in their order. The colour's first two digits (alpha) are not read, as the client draws text opaque; an unknown escape stays as it is. */
export function textParts(line: string): TextPart[] {
  const parts: TextPart[] = [];
  let color: string | null = null, last = 0;
  const say = (text: string) => { if (text) parts.push({ text, color }); };
  for (const m of line.matchAll(/\|c[0-9a-fA-F]{2}([0-9a-fA-F]{6})|\|r|\|T([^:|]+)(?::(\d+))?[^|]*\|t|\|\|/g)) {
    say(line.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) color = `#${m[1]}`;
    else if (m[2] !== undefined) parts.push({ icon: m[2].replace(/\.blp$/i, ""), height: Number(m[3] ?? 0) });
    else if (m[0] === "|r") color = null;
    else say("|");
  }
  say(line.slice(last));
  return parts;
}

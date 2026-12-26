// The fights' creatures with creature_template.type_flags 0x40 (AzerothCore's world database; CREATURE_TYPE_FLAG_SPELL_ATTACKABLE there): the
// client draws no harmful spell's body colour or flash on them (Wow.exe 0x7265c0, CharProc 1 and 13), so no boss turns red under
// the raid's debuffs.

const UNTINTED: ReadonlySet<number> = new Set([
  36597, 36612, 36626, 36627, 36678, 36789, 36853, 36855, 36897, 36899, 36939, 36948, 36957, 36960, 36968, 36980, 36982, 37117, 37215,
  37540, 37562, 37672, 37697, 37813, 37955, 37970, 37972, 37973, 38508, 39863, 40142, 40681, 40683,
]);

export const untinted = (entry: number | undefined): boolean => entry !== undefined && UNTINTED.has(entry);

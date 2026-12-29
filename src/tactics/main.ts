// The tactics editor page (docs/TRAINING-DESIGN.md §4.2):
//   /tactics.html?locale=deDE&boss=<id>[&start=<start>][&mode=10n|25n|10h|25h][&seed=7]
// The locale is required (an unset or unknown one is an error, never a fallback). The playbook comes
// from the dev server's store, which the training page and the bots read too.

import { requireClientLocale } from "../locale/ClientLocale.ts";
import { fileReader, spellReader } from "../training/readFile.ts";
import { loadGlobalStrings } from "../training/GlobalStrings.ts";
import { requireWords, type Playbook } from "../engine/playbook.ts";
import type { World } from "../engine/types.ts";
import { TacticsPage } from "./TacticsPage.ts";
import { newSimulator, Runs } from "./runs.ts";
import { WorldMap, type ItemRecord } from "./WorldMap.ts";
import { allGearEntries } from "../training/Gear.ts";
import { creatureWeaponEntries } from "../training/creatureWeapons.ts";
import { Icons } from "./Icons.ts";
import { ModelTables } from "../data/ModelTables.ts";
import { selectionRadius } from "../world3d/Selection.ts";
import { BOSSES, bossOf } from "../engine/bosses/index.ts";
import { startOf } from "../engine/boss.ts";
import { LABELS } from "./labels.ts";
import { castIconKey } from "./castBar.ts";
import { creatureName, encounterName } from "../engine/names.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { auraIconKey } from "./RaidFrames.ts";
import { pageSpells, rotationSpells, spellIconKey } from "./pageSpells.ts";
import { CharacterTables } from "../data/CharacterTables.ts";
import { CLASS_ID } from "../training/Looks.ts";
import { ROTATION_FILES } from "../engine/rotations.ts";
import { loadRotation, type Rotation } from "../engine/rotation.ts";
import type { SpellRecordLike } from "../training/Visuals.ts";

const status = document.getElementById("status")!;

/** What stays when another boss is opened: the simulators, the locale's strings and tables, the items' records. */
interface Kept { runs: Promise<Runs>; strings: ReturnType<typeof loadGlobalStrings>; tables: ReturnType<typeof CharacterTables.load>; items: Promise<Map<number, ItemRecord>> | null }
let kept: Kept | undefined;
/** The boss's page shown, and the number of the last one asked for (a slower one before it is dropped). */
let shown: TacticsPage | undefined, asked = 0;

/** Another boss in this page's place; with unsaved changes, or when it fails, as a new page (the browser asks, or the page says why). */
function open(boss: string, difficulty: World["difficulty"], seed: number): void {
  const params = new URLSearchParams({ ...Object.fromEntries(new URL(location.href).searchParams), boss, mode: difficulty, seed: String(seed) });
  params.delete("start");
  if (shown?.dirty) { location.assign(`?${params.toString()}`); return; }
  boot(params).then((opened) => { if (opened) history.pushState(null, "", `?${params.toString()}`); }, (error: unknown) => { console.error(error); location.assign(`?${params.toString()}`); });
}
window.addEventListener("popstate", () => location.reload());

/** Builds the page of the boss named; false when another was asked for meanwhile. */
async function boot(params: URLSearchParams): Promise<boolean> {
  const mine = ++asked;
  const locale = requireClientLocale(params.get("locale"), "The page's locale parameter");
  const gateway = import.meta.env.VITE_GATEWAY_ORIGIN;
  if (!gateway) throw new Error("VITE_GATEWAY_ORIGIN is not set (see .env.example)");
  const readBytes = fileReader(gateway, locale);
  const bossId = params.get("boss");
  if (!bossId) {
    // No boss named: the bosses there are, by their names in this locale (never a default boss).
    status.hidden = true;
    const app = document.getElementById("app")!;
    for (const each of Object.values(BOSSES)) {
      const a = document.createElement("a");
      a.href = `?${new URLSearchParams({ ...Object.fromEntries(params), boss: each.id }).toString()}`;
      a.textContent = encounterName(each, locale);
      a.style.cssText = "display:block;margin:12px;font:16px system-ui;color:#ffd200";
      app.append(a);
    }
    return true;
  }
  const module = bossOf(bossId);
  if (!kept) {
    const simulator = newSimulator();
    kept = {
      // Only the dev server knows what a run depends on (vite.config.ts); without it no finished run is kept.
      runs: fetch("/__run-versions").then(async (r) => new Runs(simulator, r.ok && r.headers.get("content-type") === "application/json" ? (await r.json()) as Record<string, string> : {})),
      strings: loadGlobalStrings(readBytes),
      // The classes' names for the raid setup (ChrClasses.dbc).
      tables: CharacterTables.load(locale, readBytes),
      items: null,
    };
  }
  const keep = kept;
  const askBook = fetch(`/__playbook/${module.id}`).then(async (r) => {
    if (!r.ok) throw new Error(`the playbook: ${r.status}`);
    return requireWords((await r.json()) as Playbook);
  });
  // The rotations (S1d), through the dev server's store, checked as the engine checks them; a broken file is an error.
  const askRotations = Promise.all(Object.entries(ROTATION_FILES).map(async ([spec, file]) => {
    const response = await fetch(`/__rotation/${file}`);
    if (!response.ok) throw new Error(`the rotation ${file}: ${response.status}`);
    const raw = (await response.json()) as Rotation;
    loadRotation(raw);
    return { spec, file, raw };
  }));
  // The spells' names and icons (pageSpells.ts): his (names.ts spellsNamed), the tanks' defensives (the raid frames, the
  // map) and the rotations' (the Rotation tab, the meter's lines by spell).
  const spellIds = pageSpells(module);
  const [runs, book, rotations, strings, records, tables] = await Promise.all([
    keep.runs, askBook, askRotations, keep.strings,
    fetch(`${gateway}/v1/${locale}/spells?ids=${spellIds.join(",")}`).then(async (r) => {
      if (!r.ok) throw new Error(`gateway answered ${r.status} for spell records`);
      return (await r.json()) as { id: number; name: string; icon: string }[];
    }),
    keep.tables,
  ]);
  if (mine !== asked) return false;
  // The spells' names and icons from the locale's Spell.dbc; a missing record is an error, never a stand-in.
  const record = (id: number) => { const r = records.find((each) => each.id === id); if (!r) throw new Error(`no spell record ${id}`); return r; };
  const spell = (id: number) => record(id).name;
  const name = (entry: number) => creatureName(module, entry, locale);
  // GlobalStrings' text; a missing one is an error, never its key (decision 10).
  const global = (key: string) => { const text = strings.get(key); if (text === undefined) throw new Error(`GlobalStrings has no ${key}`); return text; };
  status.hidden = true;
  shown?.close();
  shown = new TacticsPage(document.getElementById("app")!, {
    locale, labels: LABELS[locale], book, rotations, runs, open,
    bosses: Object.values(BOSSES).map((each) => ({ id: each.id, name: encounterName(each, locale) })),
    names: {
      boss: name(module.units["boss"]!.entry),
      normal: global("RAID_DIFFICULTY1"), normal25: global("RAID_DIFFICULTY2"), heroic: global("RAID_DIFFICULTY3"), heroic25: global("RAID_DIFFICULTY4"),
      spells: new Map(spellIds.map((id) => [id, spell(id)])),
      spell, creature: name,
      raceName: (race: number, female: boolean) => {
        const text = tables.raceName(race, female ? 1 : 0);
        if (text === undefined) throw new Error(`ChrRaces.dbc has no race ${race}`);
        return text;
      },
      gameString: (key: string) => global(key),
      className: (cls: string) => {
        const id = CLASS_ID[cls];
        const text = id === undefined ? undefined : tables.classBaseName(id);
        if (text === undefined) throw new Error(`ChrClasses.dbc has no class "${cls}"`);
        return text;
      },
    },
    initial: {
      // A start the boss does not have is an error (startOf throws), never another start.
      start: startOf(module, params.get("start") ?? module.starts[0]?.id ?? "pull").id,
      difficulty: (params.get("mode") as World["difficulty"] | null) ?? "10n",
      seed: Number(params.get("seed") ?? 7),
    },
    // The module's icons (by unit kind or a timeline mark's key) and his casts'.
    icons: Icons.load(readBytes, {
      ...Object.fromEntries(Object.entries(module.show.icons).map(([key, id]) => [key, record(id).icon])),
      ...Object.fromEntries(module.show.casts.map((id) => [castIconKey(id), record(id).icon])),
      // The auras the raid frames show: his debuffs (his HUD's spells) and the tanks' defensives.
      ...Object.fromEntries([...module.show.hud, ...DEFENSIVE_SPELLS].map((id) => [auraIconKey(id), record(id).icon])),
      // His module's spells (the orders' conditions), as far as the client has them, and the rotations' (the Rotation tab's list).
      ...Object.fromEntries(Object.values(module.spells).flatMap((id) => { const r = records.find((each) => each.id === id); return r?.icon ? [[spellIconKey(id), r.icon]] : []; })),
      ...Object.fromEntries(rotationSpells().map((id) => [spellIconKey(id), record(id).icon])),
    }),
    // The circles under a selected creature, by unit kind: its display's model box and scale
    // (Selection.ts), times its size at the moment (engine/size.ts).
    selection: ModelTables.load(readBytes).then((tables) => Object.fromEntries(Object.entries(module.units).flatMap(([kind, def]) => {
      if (def.display === undefined) return [];
      const box = tables.geoBox(def.display), model = tables.creature(def.display);
      if (!box || !model) throw new Error(`creature display ${def.display} is not in the client's tables`);
      return [[kind, (size: number) => selectionRadius(box, model.scale * size)]];
    }))),
    // The hall (and the 3D view's world), with the item records the characters' gear needs.
    world: async (canvas) => {
      const items = await (keep.items ??= fetch(`${gateway}/v1/${locale}/items?ids=${[...allGearEntries(), ...creatureWeaponEntries()].join(",")}`).then(async (response) => {
        if (!response.ok) throw new Error(`gateway answered ${response.status} for item records`);
        return new Map(((await response.json()) as ({ id: number } & ItemRecord)[]).map((record) => [record.id, record]));
      }));
      // The spells' visual records (state kits, area kits) from the locale's Spell.dbc.
      const fetchSpells = spellReader<SpellRecordLike>(gateway, locale);
      return WorldMap.load(canvas, readBytes, locale, { x: book.middle[0], y: book.middle[1] }, module, items, fetchSpells, (message, error) => console.warn(message, error ?? ""));
    },
    spellNames: async (ids) => (await spellReader<{ id: number; name: string }>(gateway, locale)(ids)).map((r) => [r.id, r.name] as const),
    save: async (playbook) => {
      const response = await fetch(`/__playbook/${playbook.boss}`, { method: "POST", body: JSON.stringify(playbook) });
      if (!response.ok) throw new Error(await response.text());
    },
    saveRotation: async (file, rotation) => {
      const response = await fetch(`/__rotation/${file}`, { method: "POST", body: JSON.stringify(rotation) });
      if (!response.ok) throw new Error(await response.text());
    },
  });
  return true;
}

boot(new URL(location.href).searchParams).catch((error: unknown) => {
  status.hidden = false;
  status.textContent = String(error instanceof Error ? error.message : error);
  console.error(error);
});

// The tactics editor page (docs/TRAINING-DESIGN.md §4.2):
//   /tactics.html?locale=deDE[&start=pull|storm|spikes][&mode=10n|10h][&seed=7]
// The locale is required (an unset or unknown one is an error, never a fallback). The playbook comes
// from the dev server's store, which the training page and the bots read too.

import { requireClientLocale } from "../locale/ClientLocale.ts";
import { loadGlobalStrings } from "../training/GlobalStrings.ts";
import texts from "../training/data/marrowgar.texts.json" with { type: "json" };
import { MARROWGAR } from "../engine/bosses/marrowgar/script.ts";
import { requireWords, type Playbook } from "../engine/playbook.ts";
import type { World } from "../engine/types.ts";
import { TacticsPage } from "./TacticsPage.ts";
import { WorldMap, type ItemRecord } from "./WorldMap.ts";
import { allGearEntries } from "../training/Gear.ts";
import { Icons } from "./Icons.ts";
import { ModelTables } from "../data/ModelTables.ts";
import { selectionRadius } from "../world3d/Selection.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { startOf } from "../engine/boss.ts";
import { LABELS } from "./labels.ts";
import { CAST_SPELLS, castIconKey } from "./castBar.ts";

const params = new URL(location.href).searchParams;
const status = document.getElementById("status")!;

async function boot(): Promise<void> {
  const locale = requireClientLocale(params.get("locale"), "The page's locale parameter");
  const gateway = import.meta.env.VITE_GATEWAY_ORIGIN;
  if (!gateway) throw new Error("VITE_GATEWAY_ORIGIN is not set (see .env.example)");
  const readBytes = async (path: string): Promise<Uint8Array | undefined> => {
    const response = await fetch(`${gateway}/v1/${locale}/file?path=${encodeURIComponent(path)}`);
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`gateway answered ${response.status} for ${path}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const spellIds = [...new Set([...CAST_SPELLS, MARROWGAR.spells.coldflameDamage, MARROWGAR.spells.impale])];
  const [strings, records, book] = await Promise.all([
    loadGlobalStrings(readBytes),
    fetch(`${gateway}/v1/${locale}/spells?ids=${spellIds.join(",")}`).then(async (r) => {
      if (!r.ok) throw new Error(`gateway answered ${r.status} for spell records`);
      return (await r.json()) as { id: number; name: string; icon: string }[];
    }),
    fetch("/__playbook/marrowgar").then(async (r) => {
      if (!r.ok) throw new Error(`the playbook: ${r.status}`);
      return requireWords((await r.json()) as Playbook);
    }),
  ]);
  // The spells' names and icons from the locale's Spell.dbc; a missing record is an error, never a stand-in.
  const record = (id: number) => { const r = records.find((each) => each.id === id); if (!r) throw new Error(`no spell record ${id}`); return r; };
  const spell = (id: number) => record(id).name;
  const name = (entry: "36612" | "36619") => { const n = texts.names[entry][locale]; if (!n) throw new Error(`creature ${entry} has no ${locale} name`); return n; };
  const global = (key: string) => strings.get(key) ?? key;
  status.hidden = true;
  new TacticsPage(document.getElementById("app")!, {
    locale, labels: LABELS[locale], book,
    names: {
      boss: name("36612"), boneSpike: name("36619"),
      boneStorm: spell(MARROWGAR.spells.boneStorm), boneSpikes: spell(MARROWGAR.spells.boneSpikeGraveyard), coldflame: spell(MARROWGAR.spells.coldflameDamage),
      normal: global("RAID_DIFFICULTY1"), heroic: global("RAID_DIFFICULTY3"),
      spells: new Map(CAST_SPELLS.map((id) => [id, spell(id)])),
    },
    initial: {
      // A start the boss does not have is an error (startOf throws), never another start.
      start: startOf(bossOf(book.boss), params.get("start") ?? "storm").id,
      difficulty: (params.get("mode") as World["difficulty"] | null) ?? "10n",
      seed: Number(params.get("seed") ?? 7),
    },
    // A Bone Spike shows as Impale's icon (the spell that raises it).
    icons: Icons.load(readBytes, { spike: record(MARROWGAR.spells.impale).icon, ...Object.fromEntries(CAST_SPELLS.map((id) => [castIconKey(id), record(id).icon])) }),
    // The circles under a selected boss and spike: their displays' model box and scale (Selection.ts);
    // OBJECT_FIELD_SCALE_X is 1 for both (creature_template_model scale).
    selection: ModelTables.load(readBytes).then((tables) => {
      const radius = (display: number) => {
        const box = tables.geoBox(display), model = tables.creature(display);
        if (!box || !model) throw new Error(`creature display ${display} is not in the client's tables`);
        return selectionRadius(box, model.scale);
      };
      const units = bossOf(book.boss).units;
      const display = (kind: string) => {
        const id = units[kind]?.display;
        if (id === undefined) throw new Error(`boss module "${book.boss}" has no display for "${kind}"`);
        return id;
      };
      return { boss: radius(display("boss")), spike: radius(display("spike")) };
    }),
    // The hall (and the 3D view's world), with the item records the characters' gear needs.
    world: async (canvas) => {
      const items = new Map<number, ItemRecord>();
      const response = await fetch(`${gateway}/v1/${locale}/items?ids=${allGearEntries().join(",")}`);
      if (!response.ok) throw new Error(`gateway answered ${response.status} for item records`);
      for (const record of (await response.json()) as ({ id: number } & ItemRecord)[]) items.set(record.id, record);
      // The spells' visual records (state kits, area kits) from the locale's Spell.dbc.
      const fetchSpells = async (ids: number[]) => {
        const r = await fetch(`${gateway}/v1/${locale}/spells?ids=${ids.join(",")}`);
        if (!r.ok) throw new Error(`gateway answered ${r.status} for spell records`);
        return (await r.json()) as { id: number; visual: number; speed: number; auraVision: number }[];
      };
      return WorldMap.load(canvas, readBytes, locale, { x: book.middle[0], y: book.middle[1] }, bossOf(book.boss).room, items, fetchSpells, (message, error) => console.warn(message, error ?? ""));
    },
    save: async (playbook) => {
      const response = await fetch("/__playbook/marrowgar", { method: "POST", body: JSON.stringify(playbook) });
      if (!response.ok) throw new Error(await response.text());
    },
  });
}

boot().catch((error: unknown) => {
  status.hidden = false;
  status.textContent = String(error instanceof Error ? error.message : error);
  console.error(error);
});

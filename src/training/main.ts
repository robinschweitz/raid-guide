// The training page (decision 7: browser only, our own HUD): the engine runs a boss fight in the page,
// the client's 3D renderer draws the ICC room, the units and our marks on the floor; the HUD goes on top.
//   /training.html?locale=deDE&boss=<id>&start=<start>[&mode=10n|10h][&seed=7][&watch | &slot=<slot>[&cls=<class>[&spec=<spec>]][&role=<role>]]
//   (without boss or start: the start page; cls: the human's class in a slot shared by classes, scenario.ts controlledClass; spec: his
//   spec's name, specs.ts SpecDef.spec, absent the class and role's default, scenario.ts controlledSpec; role: a stand-in's, raid.ts standInOf)

import { Props, realmOf, skiesAt } from "./props.ts";
import { fileReader, spellReader } from "./readFile.ts";
import { groundsOf } from "../engine/grounds.ts";
import { roomStates } from "../engine/roomObjects.ts";
import { trapMarks } from "../engine/bots.ts";
import { DREAM_SPEED } from "../engine/dream.ts";
import { bossFor, bossUnit, fightOver, inWorld } from "../engine/world.ts";
import { isClientLocale, requireClientLocale, type ClientLocale } from "../locale/ClientLocale.ts";
import { CharacterTables } from "../data/CharacterTables.ts";
import { loadGlobalStrings, parseGlobalStrings } from "./GlobalStrings.ts";
import { loadPetTextures } from "./petBar.ts";
import { showStartPage, type StartCharacter, type StartChoice } from "./StartPage.ts";
import { WorldTables } from "../data/WorldTables.ts";
import { Sounds } from "../world/Sounds.ts";
import { WebOutput } from "../world/WebOutput.ts";
import { SoundTables } from "../data/SoundTables.ts";
import { GUID_BASE } from "./unitObject.ts";
import { enterRoom, foreignTo, lineOf, playSounds, voices } from "./soundscape.ts";
import { Mixer, sharedVolumes } from "./Mixer.ts";
import type { ItemLook } from "../world3d/UnitRenderer.ts";
import { WorldView } from "../world3d/WorldView.ts";
import { buildScenario } from "../engine/scenario.ts";
import { BOSSES, bossOf } from "../engine/bosses/index.ts";
import { endingPlays, skipScene } from "../engine/scene.ts";
import { Gestures } from "./gestures.ts";
import { startOf } from "../engine/boss.ts";
import { requireWords, type Playbook } from "../engine/playbook.ts";
import { raidField, raidOf, sizedBook, sizeOf, withStandIn, type RaidSize } from "../engine/raid.ts";
import type { Role, World } from "../engine/types.ts";
import { CLASS_IDS, SPECS, specKeyOf } from "../engine/character/specs.ts";
import { labChoices, standInChoice, startSlot, startSpecs } from "./startCharacters.ts";
import { Driver } from "./Driver.ts";
import { Adapter } from "./Adapter.ts";
import { Overlay } from "./Overlay.ts";
import { Hud, type SpellInfo } from "./Hud.ts";
import type { ClientSpell } from "./auraFrames.ts";
import { Play } from "./Play.ts";
import { PlayerSetup } from "./playerSetup.ts";
import { SetupWindow } from "./SetupWindow.ts";
import { ModLayer, MOD_SOUNDS } from "./bossmod/ModLayer.ts";
import { modPages } from "./bossmod/modPages.ts";
import { MOD_KEY, ModStore } from "./bossmod/modStore.ts";
import { AuraLayer } from "./auras/AuraLayer.ts";
import { AuraStore } from "./auras/auraStore.ts";
import { auraPage } from "./auras/auraPage.ts";
import { Fired } from "./auras/state.ts";
import { castItemOf } from "../engine/spells/items.ts";
import { SETUP_LABELS } from "./setupLabels.ts";
import { slashCommands, type MacroBook } from "./macros.ts";
import { DEFAULT_SPEEDS, Mover } from "../world3d/Mover.ts";
import { decodeBlp } from "../render/Blp.ts";
import { allGearEntries } from "./Gear.ts";
import { creatureWeaponEntries } from "./creatureWeapons.ts";
import { barOf, errorText, hudSpells } from "./actionBar.ts";
import { rotationNotes } from "./adviceWords.ts";
import { advisorOf } from "../engine/advice.ts";
import { casterState } from "../engine/spells/state.ts";
import { clientGroundDecal, clientGroundTargeting } from "../engine/clientInput.ts";
import { applyInputs, clientSide, drivenBy, movedBy, type Input } from "./inputs.ts";
import { firstSeat } from "./seats.ts";
import { mayComeBack } from "../engine/ownRules.ts";
import { attemptSpan, reviewOf, type Review } from "../engine/review.ts";
import type { BaselineAnswer, BaselineRequest } from "../engine/baseline.ts";
import { ReviewPanel } from "./Review.ts";
import { reviewModel, type BaselineState, type ReviewNames } from "./reviewWords.ts";

/** A yell without both languages is an error, never the other language (docs/SPEC-M1.md §2). */
function requireTexts(module: BossModule): void {
  const half = module.texts.yells.filter((t) => !t.enGB || !t.deDE).map((t) => `${t.creature}/${t.group}/${t.id}`);
  if (half.length) throw new Error(`boss module "${module.id}" has yells without both enGB and deDE: ${half.join(", ")}`);
}

/** Map.dbc's name for the map; a missing one is an error, never its number. */
function requireMapName(name: string | undefined, map: number): string {
  if (!name) throw new Error(`Map.dbc has no name for map ${map}`);
  return name;
}
import { Visuals, type SpellRecordLike, spellsAhead } from "./Visuals.ts";
import petNames from "./pet-names.json" with { type: "json" };
import { creatureName, encounterName } from "../engine/names.ts";
import { unitDef } from "../engine/units.ts";
import { companionName, isCompanion } from "../engine/companions.ts";
import type { Unit } from "../engine/types.ts";
import type { BossModule } from "../engine/boss.ts";

const params = new URL(location.href).searchParams;
const status = document.getElementById("status")!;
const show = (text: string) => { status.textContent = text; status.hidden = false; };

/** No language chosen yet: the two the project supports, as the client's own codes (index.html too). */
function chooseLocale(): void {
  status.hidden = true;
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", inset: "0", display: "flex", alignItems: "center", justifyContent: "center", gap: "16px" });
  for (const locale of ["deDE", "enGB"] as const) {
    const b = document.createElement("button");
    b.textContent = locale;
    Object.assign(b.style, { font: "16px system-ui", padding: "10px 22px", cursor: "pointer" });
    b.addEventListener("click", () => { location.search = `?locale=${locale}`; });
    box.append(b);
  }
  document.body.append(box);
}

/** An image of the client's (a BLP texture) as a data URL, for the HUD and the start page. */
function blpUrl(bytes: Uint8Array, name: string): string {
  const image = decodeBlp(bytes, name);
  const c = document.createElement("canvas");
  c.width = image.width; c.height = image.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(image.pixels), image.width, image.height), 0, 0);
  return c.toDataURL();
}

async function loadPlaybook(id: string): Promise<Playbook> {
  const response = await fetch(`/__playbook/${id}`);
  if (!response.ok) throw new Error(`the playbook: ${response.status}`);
  return requireWords(await response.json() as Playbook);
}

/** The start page; its choice goes into the address, so a run can be linked and started again. */
async function startPage(locale: ClientLocale, readBytes: (path: string) => Promise<Uint8Array | undefined>, gateway: string, iconUrl: (icon: string) => Promise<string | undefined>, shown: () => void): Promise<void> {
  // The boss the address names, else the registry's first fight: the page shows him and offers the others, the lab's dummy
  // (BossModule.lab) too since S2c2 Task 7, where the human practises the Blood DK's rotation as Valdris the bot does in the
  // lab. A lab target has no start but its pull (its module.starts is empty), so the page offers the pull only.
  const fights = Object.values(BOSSES);
  const module = bossOf(params.get("boss") ?? fights[0]!.id);
  const startSpells = module.starts.flatMap((s) => (s.label && "spell" in s.label ? [s.label.spell] : []));
  const [strings, characters, world, records, book] = await Promise.all([
    loadGlobalStrings(readBytes),
    CharacterTables.load(locale, readBytes),
    WorldTables.load(locale, readBytes),
    fetch(`${gateway}/v1/${locale}/spells?ids=${startSpells.join(",")}`).then((r) => r.json() as Promise<{ id: number; name: string }[]>),
    loadPlaybook(module.id),
  ]);
  const spellName = (id: number) => { const r = records.find((each) => each.id === id); if (!r) throw new Error(`no spell record ${id}`); return r.name; };
  const classes = characters.classes(0);
  // Every spec of SPECS (startCharacters.ts startSpecs: by role, a class and role's default spec first), its class and spec names and
  // icon from the DBCs (ChrClasses, TalentTab by the premade build's tree). `cls`: the engine's class key, `spec` the spec's name; the
  // address carries slot, class and spec (scenario.ts controlledClass, controlledSpec: the healers slot holds a priest and the druid). A
  // spec the raid does not hold plays as a stand-in (startCharacters.ts startSlot, raid.ts standInOf [Fable, 11 Dec 2026]), shown with the
  // member it replaces; one without a human HUD (specs.ts HUMAN_SPECS) is shown "soon".
  const className = (key: string) => { const id = CLASS_IDS[key]; const c = id === undefined ? undefined : classes.find((x) => x.id === id); if (!c) throw new Error(`no ChrClasses name for ${key}`); return c.name; };
  const preset = (size: RaidSize) => (s: ReturnType<typeof startSpecs>[number]): StartCharacter => {
    const place = startSlot(book, module.lab === true, s.cls, s.role, s.spec, size);
    const tab = world.talentTabs(CLASS_IDS[s.cls]!).find((t) => t.order === s.tab);
    if (!tab) throw new Error(`TalentTab.dbc has no tab ${s.tab} of ${s.cls} (${s.key})`);
    return { slot: place?.slot ?? "", cls: s.cls, spec: s.spec, className: className(s.cls), specName: tab.name, icon: tab.icon, role: strings.get(s.word) ?? s.word, color: s.color,
      playable: place !== undefined && s.human, raidRole: s.role,
      ...(place?.replaced ? { replaces: { name: place.replaced.name, className: className(place.replaced.cls) } } : {}) };
  };
  const loading = await readBytes(`${module.room.loadingScreen}.blp`).then((bytes) => (bytes ? blpUrl(bytes, module.room.loadingScreen.split("\\").at(-1)!) : undefined), () => undefined);
  shown();
  const choice: StartChoice = await showStartPage(document.getElementById("hud")!, {
    locale, strings, raidName: requireMapName(world.mapName(module.room.map), module.room.map), bossName: encounterName(module, locale),
    starts: module.starts.map((s) => ({ id: s.id, name: !s.label ? s.id : "spell" in s.label ? spellName(s.label.spell) : s.label.words[locale] })),
    characters: { 10: startSpecs().map(preset(10)), 25: startSpecs().map(preset(25)) },
    background: loading, iconUrl,
    bosses: fights.map((each) => ({ id: each.id, name: encounterName(each, locale) })), boss: module.id,
    initial: {
      difficulty: (params.get("mode") as StartChoice["difficulty"] | null) ?? "10n", start: params.get("start") ?? "pull",
      ...(params.get("slot") ? { slot: params.get("slot")! } : {}), ...(params.get("cls") ? { cls: params.get("cls")! } : {}),
      ...(params.get("spec") ? { spec: params.get("spec")! } : {}),
    },
  });
  if (choice.locale !== locale) { location.search = `?locale=${choice.locale}&boss=${module.id}`; return; }
  if (choice.boss !== module.id) { location.search = `?locale=${locale}&boss=${choice.boss}`; return; }
  const next = new URLSearchParams({ locale, boss: choice.boss, start: choice.start, mode: choice.difficulty });
  if (choice.mode === "watch") next.set("watch", "1");
  else { next.set("slot", choice.slot); next.set("cls", choice.cls); next.set("spec", choice.spec); if (choice.standIn) next.set("role", choice.standIn); }
  location.search = `?${next.toString()}`;
}

async function boot(): Promise<void> {
  if (!isClientLocale(params.get("locale"))) { chooseLocale(); return; }
  const locale = requireClientLocale(params.get("locale"), "The page's locale parameter");
  const gateway = import.meta.env.VITE_GATEWAY_ORIGIN;
  if (!gateway) throw new Error("VITE_GATEWAY_ORIGIN is not set (see .env.example)");
  const readBytes = fileReader(gateway, locale);
  const log = (message: string, error?: unknown) => console.warn(`[training] ${message}`, error ?? "");
  const iconUrlOf = async (icon: string) => {
    const bytes = await readBytes(`${icon}.blp`);
    return bytes ? blpUrl(bytes, icon) : undefined;
  };
  if (!params.has("start") || !params.has("boss")) { await startPage(locale, readBytes, gateway, iconUrlOf, () => { status.hidden = true; }); return; }

  const canvas = document.getElementById("screen") as HTMLCanvasElement;
  const gl = canvas.getContext("webgl2", { antialias: true });
  if (!gl) throw new Error("This browser has no WebGL2.");

  // The gear's looks from the locale's Item.dbc (display, inventory type, sheath).
  const items = new Map<number, ItemLook>();
  const itemsReady = fetch(`${gateway}/v1/${locale}/items?ids=${[...allGearEntries(), ...creatureWeaponEntries()].join(",")}`).then(async (response) => {
    if (!response.ok) throw new Error(`gateway answered ${response.status} for item records`);
    for (const record of (await response.json()) as ({ id: number } & ItemLook)[]) items.set(record.id, record);
  });
  const [tables, savedBook] = await Promise.all([
    WorldTables.load(locale, readBytes),
    loadPlaybook(bossOf(params.get("boss")!).id),
  ]);

  const module = bossOf(savedBook.boss);
  // The human's stand-in (role= in the address; raid.ts standInOf [Fable, 11 Dec 2026]): in the lab he is the run's one member, in a fight
  // the playbook's raid holds him in the replaced member's place. The run's playbook carries it, so the recording and the replay have it.
  // The human's spec (spec= in the address: specs.ts SpecDef.spec; absent, his class and role's default): an unknown one is an error
  // (raid.ts standInOf, scenario.ts controlledSpec), never another spec.
  const humanSpec = params.has("watch") ? null : params.get("spec");
  if (humanSpec !== null && !params.get("cls")) throw new Error(`the address's spec=${humanSpec} needs its class (cls=)`);
  const standRole = params.has("watch") ? null : params.get("role") as Role | null;
  // The raid's size by the mode (raid.ts sizeOf): the 25-player modes take the playbook's raid25.
  const size = sizeOf(params.get("mode") ?? "10n");
  const stand = standRole ? standInChoice(savedBook, module.lab === true, params.get("cls")!, standRole, humanSpec ?? undefined, size) : undefined;
  if (standRole && !stand) throw new Error(`no stand-in for ${params.get("cls")}:${standRole}${humanSpec ? `:${humanSpec}` : ""} in ${savedBook.boss}`);
  const solo = module.lab && !params.has("watch") ? stand ?? labChoices(savedBook).find(c => c.slot === params.get("slot") && c.member.cls === params.get("cls")
    && (humanSpec === null || SPECS[specKeyOf(c.member)]!.spec === humanSpec)) : undefined;
  const playbook = solo ? { ...savedBook, raid: [solo.member] } : stand ? { ...savedBook, [raidField(size)]: [...withStandIn(raidOf(sizedBook(savedBook, size), { tank: true }, size), stand.member.cls, stand.member.role, humanSpec ?? undefined)] } : savedBook;
  requireTexts(module);
  // A start the boss does not have is an error (startOf throws), never another start.
  const start = startOf(module, params.get("start") ?? "pull").id;
  const difficulty = (params.get("mode") ?? "10n") as World["difficulty"];
  const seed = Number(params.get("seed") ?? Math.floor(Math.random() * 1e9));
  const watch = params.has("watch");
  const cls = params.get("cls");
  const { world, systems } = buildScenario({ profile: "rising-gods", consumables: true, scenes: true, seed, start, difficulty, playbook, ...(watch ? {} : { controlled: params.get("slot") ?? "mt", ...(cls ? { controlledClass: cls } : {}), ...(humanSpec ? { controlledSpec: humanSpec } : {}) }) });
  const me = inWorld(world).find((u) => u.ai.controlled);
  // The human's bar by his spec (actionBar.ts barOf; a spec without one is an error): none for a watcher, nor for a character
  // without a runner state (scenario.ts: no kit), who moves and nothing else.
  const spec = me && casterState(me) ? specKeyOf(me) : null;
  const bar = spec === null ? null : barOf(spec);
  const driver = new Driver(world, systems);
  const adapter = new Adapter();
  // What stands on the floor and in the room (props.ts), in the place of the fight the player is in (BossModule.realms).
  const props = new Props();
  const setProps = (): void => {
    const before = props.buildings();
    const ground = (x: number, y: number): number => view.groundAt(x, y, module.room.probe) ?? module.room.floor;
    props.update(module, [...module.marks(world), ...trapMarks(world)], module.room.objects && roomStates(module.room.objects, world), ground, realmOf(module, me), true, groundsOf(world));
    if (props.buildings() !== before) view.setBuildings(props.buildings());
  };
  if (module.realms) {
    const mine = (): number => realmOf(module, me)?.phase ?? 1;
    adapter.sees = (unit) => ((unit.phase ?? 1) & mine()) !== 0;
  }
  const visuals = new Visuals(world, module, props, readBytes, async (ids) => {
    const response = await fetch(`${gateway}/v1/${locale}/spells?ids=${ids.join(",")}`);
    if (!response.ok) throw new Error(`gateway answered ${response.status} for spell records`);
    return (await response.json()) as SpellRecordLike[];
  }, log, (kit) => sounds?.kit(kit));
  visuals.expect(spellsAhead(world, module.spells));
  // Set once its tables are read (below).
  let sounds: Sounds | undefined;

  const gestures = new Gestures((emote) => tables.emoteAnimation(emote));
  const view = new WorldView({
    gl, read: readBytes, mapDirectory: (id) => tables.mapDirectory(id), animationInTier: (id, tier) => tables.animationInTier(id, tier), animationFallbacks: (id) => tables.animationFallbacks(id), log,
    objects: () => [...adapter.objects(), ...props.objects()],
    seat: (object) => { const ride = adapter.ride(object); return ride && firstSeat(tables, ride.on, ride.vehicle); },
    itemDisplay: (entry) => items.get(entry)?.display,
    itemLook: (entry) => items.get(entry),
    halfMinutes: () => 12 * 60 * 2,
    screen: () => realmOf(module, me)?.screen,
    skies: () => skiesAt(module.skies?.(world), world.time),
    spellVisuals: () => visuals.system,
    kitAnimation: (guid) => visuals.system.animation(guid) ?? gestures.of(guid),
    emoteAnimation: (emote) => tables.emoteAnimation(emote),
    unitAlpha: (guid) => visuals.system.alpha(guid),
    unitTint: (guid) => visuals.system.tint(guid),
    unitRate: (guid) => visuals.system.rate(guid),
    weaponsDrawn: (guid) => visuals.weaponsOf(guid),
    swingBegan: (...swing) => sounds?.swing(...swing),
    modelEvent: (...moment) => sounds?.modelEvent(...moment),
    effectSounded: (kit, sound) => sounds?.effect(kit, sound),
  });
  adapter.ground = (x, y) => view.groundAt(x, y, module.room.probe) ?? module.room.floor;
  const overlay = new Overlay(view, world, module.room.probe, module);
  if (module.realms) overlay.sees = (phase) => phase === undefined || (phase & (realmOf(module, me)?.phase ?? 1)) !== 0;
  overlay.guided = () => hud.guided;
  if (me) { adapter.controlled = me.id; overlay.controlled = me.id; overlay.spots = "self"; }

  // Spell names and icons from the locale's Spell.dbc (game text from game data, decision 9): actionBar.ts hudSpells.
  const spellIds = hudSpells(module, spec);
  const spells = new Map<number, SpellInfo>();
  const fetchSpells = spellReader<ClientSpell>(gateway, locale);
  const records = await fetchSpells(spellIds);
  for (const record of records) spells.set(record.id, { name: record.name, icon: record.icon || undefined, record });
  const iconUrl = iconUrlOf;
  await itemsReady.catch((error: unknown) => log("item records", error));
  const strings = await loadGlobalStrings(readBytes);
  // The sounds (world/Sounds.ts), on unless switched off; the listener is the player's character, else the spot watched, turned as the camera is.
  const SOUND_KEY = "wotlk-training.sound";
  sounds = await SoundTables.load(readBytes).then((soundTables) => new Sounds({
    tables: soundTables, output: new WebOutput(readBytes, log), now: () => performance.now(), random: Math.random,
    object: (guid) => [...adapter.objects()].find((o) => o.guid === guid) ?? props.objects().find((o) => o.guid === guid),
    listener: () => { const [x, y, z] = view.camera.target; return { x, y, z, facing: view.camera.yaw }; },
    own: () => (me ? GUID_BASE + BigInt(me.id) : undefined),
    item: (entry) => items.get(entry),
    side: (guid) => {
      const unit = world.units[Number(guid - GUID_BASE)];
      return me && unit?.id === me.id ? "own" : unit?.kind === "player" || (unit?.kind === "pet" && unit.owner !== undefined) ? "raid" : "foe";
    },
    foreign: foreignTo(module), volumes: sharedVolumes(),
  })).catch((error: unknown) => { log("sounds", error); return undefined; });
  if (sounds) { const { tables: heardTables } = sounds; view.groundEffect = (id) => heardTables.groundEffect(id); }
  if (sounds) { sounds.enabled = storedSound(SOUND_KEY); sounds.prepare(voices(module)); }
  const mixer = sounds && new Mixer({
    locale, sounds: () => sounds, line: lineOf(module, locale),
    spellNames: async (ids) => (await fetchSpells(ids)).map((record) => [record.id, record.name] as const),
  });
  // Targeting mode's cursor (Hud.ts): cursor 0x1c of the client's table, Interface\Cursor\UnableCast.blp (0x80d7fc, 0x6163f0).
  const targetingCursor = bar ? await iconUrlOf("Interface\\Cursor\\UnableCast") : undefined;
  if (bar && !targetingCursor) throw new Error("the client's archives have no Interface\\Cursor\\UnableCast.blp (targeting mode's cursor)");
  // A ground spell's cursor over a point in range: cursor 2 of the same table, Interface\Cursor\Cast.blp (0x4f66c0: 0x616800(2)).
  const castCursor = bar ? await iconUrlOf("Interface\\Cursor\\Cast") : undefined;
  if (bar && !castCursor) throw new Error("the client's archives have no Interface\\Cursor\\Cast.blp (a ground spell's cursor in range)");
  // The pet's frame and bar (petBar.ts): the command and react icons from PetActionBarFrame.lua, the family's name and icon from CreatureFamily.dbc.
  const petTextures = bar ? await loadPetTextures(readBytes, parseGlobalStrings) : undefined;
  // A pet without a family (creature_template.family 0: the Water Elemental 37994) has its creature's name (pet-names.json, made by
  // `node tools/boss-texts.ts pets 37994`) and no icon.
  const petFamily = (id: number, entry: number | undefined) => {
    if (id === 0) {
      const creature = (petNames.names as Record<string, Record<ClientLocale, string>>)[String(entry)]?.[locale];
      if (!creature) throw new Error(`pet-names.json has no name for creature ${entry} in ${locale} (the pet frame)`);
      return { name: creature, icon: undefined };
    }
    const name = tables.creatureFamilyName(id);
    if (!name) throw new Error(`CreatureFamily.dbc has no name for family ${id} (the pet frame)`);
    return { name, icon: tables.creatureFamilyIcon(id) };
  };
  // The player's own setup (playerSetup.ts), and the words his macros are read with: the slash commands, and his spells by their names in both
  // languages, since a macro may have been written in the other one.
  const setup = bar && spec !== null ? new PlayerSetup(spec, bar, localStorage) : undefined;
  const macroNames = new Map<string, number>(), auraNames = new Map<number, string[]>();
  const nameSpells = (list: Iterable<{ id: number; name: string }>): void => {
    for (const { id, name } of list) {
      const lower = name.toLowerCase();
      if (bar?.spells.includes(id) && !macroNames.has(lower)) macroNames.set(lower, id);
      auraNames.set(id, [...(auraNames.get(id) ?? []), lower]);
    }
  };
  const book: MacroBook = { commands: slashCommands(strings), spells: macroNames, names: (id) => [...(auraNames.get(id) ?? []), ...(spells.get(id) ? [spells.get(id)!.name.toLowerCase()] : [])] };
  if (setup) {
    nameSpells(records);
    void spellReader<ClientSpell>(gateway, locale === "deDE" ? "enGB" : "deDE")(spellIds).then(nameSpells, (error: unknown) => log("the other language's spell names", error));
    window.addEventListener("storage", (event) => { if (event.key === null || event.key.startsWith("wotlk-training.")) setup.reread(); });
  }
  const side = clientSide(book);
  let play: Play | undefined;
  let setupWindow: SetupWindow | undefined;
  let auraLayer: AuraLayer | undefined;
  const modStore = new ModStore(localStorage);
  const nameOf = (unit: Unit): string => { const def = unitDef(world, unit); return def ? creatureName(module, def.entry, locale) : isCompanion(unit) ? companionName(unit, locale) : unit.name; };
  const hud = new Hud(document.getElementById("hud")!, {
    castWarnings: () => !modStore.settings.timers || !module.alerts,
    ...(setup ? { play: { setup, book, moment: () => play?.moment() ?? { world, me: me!, side, mods: { shift: false, ctrl: false, alt: false }, button: 1, mouseover: null } }, setup: { label: SETUP_LABELS[locale].open, open: () => setupWindow?.toggle() } } : {}),
    locale, spells, iconUrl, strings, texts: module.texts.yells, bar, fetchSpells, ...(targetingCursor ? { targetingCursor } : {}),
    ...(petTextures ? { pet: { textures: petTextures, family: petFamily } } : {}),
    advice: me && spec !== null && advisorOf(me) ? { rotation: advisorOf(me)!.rotation, notes: rotationNotes(spec) } : null,
    entryOf: (unit) => unitDef(world, unit)?.entry,
    nameOf,
    ...(sounds ? {
      voice: (sound: number) => { sounds!.play(sound, undefined, "speech"); },
      sound: { on: sounds.enabled, mixer: { label: mixer!.label, open: () => mixer!.toggle() }, set: (on: boolean) => { sounds!.enabled = on; try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* a blocked store keeps the default */ } } },
    } : {}),
  });

  // The boss timers and the threat meter (bossmod/), for a watcher too.
  const modAsked = new Set<number>();
  const modLayer = new ModLayer({
    locale, world, me, boss: module.id, alerts: module.alerts, store: modStore, iconUrl, spell: (id) => spells.get(id),
    creature: (entry) => creatureName(module, entry, locale),
    target: () => (me && bossFor(world, me)) ?? bossUnit(world), name: nameOf,
    want: (ids) => {
      const fresh = ids.filter((id) => !spells.get(id) && !modAsked.has(id));
      for (const id of fresh) modAsked.add(id);
      if (fresh.length) void fetchSpells(fresh).then((list) => { for (const record of list) spells.set(record.id, { name: record.name, icon: record.icon || undefined, record }); }, (error: unknown) => log("the boss timers' spells", error));
    },
    play: (sound) => { sounds?.play(sound, undefined, "effect", 1, { kind: "alarms" }); },
    over: () => fightOver(world) !== null,
  });
  sounds?.prepare(Object.values(MOD_SOUNDS));
  window.addEventListener("storage", (event) => { if (event.key === null || event.key === MOD_KEY) modStore.reread(); });

  // The combo trainer's review (T2): an attempt runs from the pull (review.ts attemptSpan) until the fight is over, the human dies for good, or he
  // ends it by the button; the world then pauses, the review opens, and the bot's run on the same seed (baseline.ts) is computed in a Web
  // Worker [Fable, 7 Dec 2026, Q5] and filled in when it comes. The client's own refusals are counted beside the stream [T2 plan Q2; Fable,
  // 7 Dec 2026]: that figure cannot be recomputed from the stream until the human-requests stage.
  const advisor = me ? advisorOf(me) : undefined;
  const clientRefusals = new Map<string, number>();
  let attempt: { review: Review; bot: BaselineState } | null = null;
  const reviewNames: ReviewNames = {
    spell: (id) => { const s = spells.get(id); if (!s) throw new Error(`the review names spell ${id}, whose Spell.dbc record is not loaded (actionBar.ts hudSpells)`); return s.name; },
    error: (key) => errorText(strings, key),
  };
  const reload = (next: number): void => { const p = new URLSearchParams(location.search); p.set("seed", String(next)); location.search = p.toString(); };
  const panel = me && spec !== null && advisor ? new ReviewPanel(document.getElementById("hud")!, {
    locale, strings, spells, iconUrl,
    onEnd: () => endAttempt(), onAgain: () => reload(seed), onNewSeed: () => reload(Math.floor(Math.random() * 1e9)),
  }) : null;
  const drawReview = (): void => { if (attempt && panel && advisor) panel.show(reviewModel(locale, attempt.review, advisor.rotation, attempt.bot, clientRefusals, reviewNames)); };
  const endAttempt = (): void => {
    if (attempt || !me || !advisor || spec === null || !panel || world.run!.counting) return;
    driver.paused = true;
    const span = attemptSpan(world.events, world.run!.countdownEnd, world.run!.wonAt ?? world.time);
    // The bot's run is the fight alone, without the talk before it: its pull comes that much sooner.
    const talk = world.run!.countdownEnd - startOf(module, start).countdown, fight = { from: span.from - talk, to: span.to - talk };
    const current = { review: reviewOf(world.events, { unit: me.id, spec, rotation: advisor.rotation, span, mainTank: world.run!.mainTank, ended: fightOver(world) }), bot: { state: "computing" } as BaselineState };
    attempt = current;
    drawReview();
    const worker = new Worker(new URL("./baselineWorker.ts", import.meta.url), { type: "module" });
    const done = (bot: BaselineState): void => { worker.terminate(); current.bot = bot; drawReview(); };
    worker.addEventListener("message", (event: MessageEvent<BaselineAnswer>) => done(event.data.ok ? { state: "done", baseline: event.data.baseline } : { state: "failed", error: event.data.error }));
    worker.addEventListener("error", (event) => done({ state: "failed", error: event.message }));
    worker.postMessage({ locale, playbook, seed, start, difficulty, profile: world.profile, consumables: true, unit: me.id, name: me.name, span: fight } satisfies BaselineRequest);
  };

  // The talk before the fight and the ending can be left out (between two steps, as the inputs are taken).
  // What was being said ends with the talk.
  hud.onSkip = () => { skipAsked = true; sounds?.jump(0); };
  let skipAsked = false;

  // The camera: in watch mode high over the room at the boss's spot; playing, behind the character.
  const spot = { x: playbook.middle[0], y: playbook.middle[1] };
  view.camera.distance = watch ? 45 : 14;
  view.camera.pitch = watch ? 0.75 : 0.35;
  view.camera.yaw = me ? me.facing : Math.PI;
  view.place({ map: module.room.map, x: me?.pos.x ?? spot.x, y: me?.pos.y ?? spot.y, z: module.room.floor, facing: view.camera.yaw }, false);
  setProps();

  // Playing: the Mover moves the character (Wow.exe's movement); the engine reads its place each step,
  // and the inputs (the bar's presses, Tab, Escape) are used in the step they fall in, so a run stays seed plus inputs.
  let mover: Mover | undefined;
  const inputs: Input[] = [];
  if (me) {
    const z = view.groundAt(me.pos.x, me.pos.y, module.room.probe) ?? module.room.floor;
    mover = new Mover({ guid: 0x1000n + BigInt(me.id), send: () => {}, ground: (x, y, zz) => view.groundAt(x, y, zz), blocked: (a, b) => view.blocked(a, b), now: () => performance.now() },
      { map: module.room.map, x: me.pos.x, y: me.pos.y, z, facing: me.facing });
    const m = mover;
    // The stream's position of the last step read for a near teleport of the human's character (teleport events).
    let teleportsSeen = 0;
    driver.beforeStep = (w) => {
      // A near teleport (Demonic Circle: Teleport; MSG_MOVE_TELEPORT_ACK) puts the player's mover where the engine put the character, before
      // the mover's place goes back to the engine.
      if (teleportsSeen > w.events.length) teleportsSeen = w.events.length;
      for (; teleportsSeen < w.events.length; teleportsSeen++) {
        const e = w.events[teleportsSeen]!;
        if (e.e === "teleport" && e.unit === me.id) m.placed({ ...m.position, x: e.pos.x, y: e.pos.y, ...(e.z !== undefined ? { z: e.z } : {}), facing: e.facing });
        // Raised by another: at that one's place (spells/resurrect.ts answerResurrect).
        if (e.e === "resurrect" && e.unit === me.id && e.source !== undefined) m.placed({ ...m.position, x: me.pos.x, y: me.pos.y, z: view.groundAt(me.pos.x, me.pos.y, module.room.probe) ?? m.position.z });
      }
      // Under a charm of the boss (Dominate Mind) the character is not the player's: no input moves it or casts its spells; the
      // character stays where the engine has it. Under a stun or root it cannot move, under a fear the server moves it; its presses
      // still go out (inputs.ts movedBy).
      const by = movedBy(me, module.charms, module.incapacitating);
      m.flying = me.fly === true;
      m.speeds.flight = m.flying ? DREAM_SPEED : 7;
      if (by === "charm") {
        inputs.splice(0);
        m.placed({ ...m.position, x: me.pos.x, y: me.pos.y });
        return;
      }
      // A Val'kyr's passenger is where she is (a vehicle moves its riders), and looks about freely.
      // At a creature's controls it goes as his Mover goes, at its speed, but for a stun (BossModule.drive).
      const vehicle = drivenBy(w, me);
      m.speeds.run = vehicle ? vehicle.runSpeed : DEFAULT_SPEEDS.run;
      if (vehicle && !module.drive!.held(w, vehicle)) {
        me.pos = { x: m.position.x, y: m.position.y };
        me.facing = m.position.facing;
      }
      else if (module.rides?.(w)[me.id] !== undefined) m.placed({ ...m.position, x: me.pos.x, y: me.pos.y, z: me.z ?? m.position.z });
      else if (by) m.placed({ ...m.position, x: me.pos.x, y: me.pos.y, ...(by === "flee" || by === "confused" || by === "charge" ? { facing: me.facing } : {}) });
      else {
        me.pos = { x: m.position.x, y: m.position.y };
        me.facing = m.position.facing;
        if (me.fly) me.z = m.position.z;
      }
      // Through the client's handling (clientInput.ts); its own refusals go to the error line, the server's come as castFailed.
      // A character without a bar has no presses, targets or Escape of the client's built (they need its runner state).
      const step = inputs.splice(0);
      if (!bar) { if (step.length) throw new Error(`${me.name} plays without a runner state (no kit): his inputs (${step[0]!.kind}) are not built`); return; }
      for (const key of applyInputs(w, me, bar, step, module.charms, side)) {
        hud.error(key, performance.now());
        // The review's count of the client's own refusals (T2), from the pull on.
        if (!w.run!.counting) clientRefusals.set(key, (clientRefusals.get(key) ?? 0) + 1);
      }
    };
    // A raid frame's click (SecureTemplates.lua SECURE_ACTIONS.target): the member as an input of the step (inputs.ts).
    hud.onMember = (unit) => { inputs.push({ kind: "target", unit }); };
    // The death dialog's Use Soulstone (CMSG_SELF_RES; inputs.ts, spells/selfRes.ts).
    hud.onPortal = () => { inputs.push({ kind: "portal" }); };
    hud.onSelfRes = () => { inputs.push({ kind: "selfRes" }); };
    // The answer to a resurrection (CMSG_RESURRECT_RESPONSE; inputs.ts, spells/resurrect.ts).
    hud.onResurrect = (accept) => { inputs.push({ kind: "resurrect", accept }); };
    // The pet bar (petBar.ts): a left click CastPetAction, a right click TogglePetAutocast, as inputs of the step (inputs.ts).
    hud.onPet = (button) => { inputs.push({ kind: "pet", button }); };
    hud.onPetAutocast = (spell) => { inputs.push({ kind: "petAutocast", spell }); };
    // A buff right-clicked (BuffButton_OnClick's CancelUnitBuff; inputs.ts cancelAura).
    hud.onCancelAura = (spell) => { inputs.push({ kind: "cancelAura", spell }); };
    if (setup) {
      play = new Play({
        world, me, view, canvas, mover: m, hud, setup, side, push: (input) => { inputs.push(input); }, ground: groundUnder, cursorUrl: (file) => iconUrl(file.replace(/\.blp$/i, "")),
        closeWindow: () => { if (!setupWindow?.open) return false; setupWindow.close(); return true; },
      });
      hud.focus = () => side.focus;
      // The fight stands while the window is open; what paused it before (the review) still does after.
      let stood = false;
      // The WeakAuras (auras/): they name spells the page did not load, and a unit's auras in either language.
      const auras = new AuraStore(localStorage), asked = new Set(spellIds);
      let asking: number[] = [];
      const ask = (ids: readonly number[]): void => {
        const fresh = ids.filter((id) => !asked.has(id));
        if (!fresh.length) return;
        for (const id of fresh) asked.add(id);
        if (!asking.length) setTimeout(() => {
          const now = asking;
          asking = [];
          for (const each of ["enGB", "deDE"] as const) void spellReader<ClientSpell>(gateway, each)(now).then((list) => {
            nameSpells(list);
            if (each === locale) for (const record of list) if (!spells.get(record.id)?.record) spells.set(record.id, { name: record.name, icon: record.icon || undefined, record });
          }, (error: unknown) => log("the WeakAuras' spells", error));
        }, 50);
        asking.push(...fresh);
      };
      const items = new Map(bar!.spells.flatMap((id) => { const item = castItemOf(id); return item === null ? [] : [[item, id] as const]; }));
      auraLayer = new AuraLayer({
        store: auras, fired: new Fired(), iconUrl, want: ask, spell: (id) => spells.get(id),
        moment: () => ({
          moment: play!.moment(), book, names: (id) => { ask([id]); return book.names(id); }, button: (id) => hud.buttonOf(id), itemSpell: (item) => items.get(item),
          auras: (unit) => { const { buffs, debuffs } = hud.aurasOf(unit); return [...buffs, ...debuffs]; },
        }),
      });
      window.addEventListener("storage", (event) => { if (event.key === null || event.key === "wotlk-training.auras") auras.reread(); });
      setupWindow = new SetupWindow({
        pages: [...modPages({ locale, boss: module.id, alerts: module.alerts, store: modStore, layer: modLayer }), auraPage(locale, auras, auraLayer)],
        locale, strings, setup, book, bars: hud.bars!, iconUrl, spell: (id) => { const s = spells.get(id); return s && { name: s.name, icon: s.icon }; },
        face: (body) => play!.face(body, book), opened: (open) => { if (open) { stood = driver.paused; driver.paused = true; } else driver.paused = stood; },
      });
    }
    me.target = 0;
  }
  // The pointer over the view, for the ground decal (0x4f66c0 takes the world frame's hit under the cursor each frame).
  let pointer: { x: number; y: number } | null = null;
  window.addEventListener("mousemove", (event) => { pointer = { x: event.clientX, y: event.clientY }; });
  /** The floor under a point of the window (CSS pixels): WorldView.groundPoint in interface units (768 high, origin bottom left). */
  function groundUnder(x: number, y: number): [number, number, number] | undefined {
    const h = window.innerHeight;
    return view.groundPoint((x * 768) / h, ((h - y) * 768) / h, (window.innerWidth * 768) / h);
  }
  let shownCursor: string | undefined;
  /** The decal and the cursor of a waiting ground spell (clientGroundDecal): a ring of its radius, ours in place of Spell-Shadow-(Un)acceptable.blp. */
  const groundDecal = (): void => {
    if (!me || !targetingCursor || !castCursor) return;
    const hit = pointer && clientGroundTargeting(me) !== null ? groundUnder(pointer.x, pointer.y) : undefined;
    const decal = hit ? clientGroundDecal(world, me, { x: hit[0], y: hit[1] }) : null;
    const cursor = decal?.reach === "in" ? castCursor : targetingCursor;
    if (cursor !== shownCursor) { document.body.style.setProperty("--targeting-cursor", `url(${cursor}) 0 0, crosshair`); shownCursor = cursor; }
    if (!hit || !decal || decal.reach === "none") return;
    const ok = decal.reach === "in";
    view.marks = [...view.marks, { kind: "ring", x: hit[0], y: hit[1], z: hit[2] + 1, radius: decal.radius, color: ok ? [0.55, 1, 0.55, 0.95] : [1, 0.3, 0.3, 0.95], fill: ok ? [0.4, 1, 0.4, 0.18] : [1, 0.2, 0.2, 0.18], width: 0.25 }];
  };
  let dragging = false;
  if (!me) canvas.addEventListener("mousedown", () => { dragging = true; });
  window.addEventListener("mouseup", () => { dragging = false; });
  window.addEventListener("mousemove", (event) => {
    if (!dragging) return;
    view.camera.yaw -= event.movementX * 0.006;
    view.camera.pitch = Math.max(-1.2, Math.min(1.45, view.camera.pitch + event.movementY * 0.006));
  });
  if (!me) canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    view.camera.distance = Math.max(4, Math.min(90, view.camera.distance * (event.deltaY > 0 ? 1.1 : 1 / 1.1)));
  }, { passive: false });

  const resize = () => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio); canvas.height = Math.round(window.innerHeight * ratio);
  };
  resize();
  window.addEventListener("resize", resize);

  const frameTimes: number[] = [];
  let last = performance.now();
  // The events already heard.
  let heard = 0;
  const frame = (now: number) => {
    const elapsed = now - last;
    last = now;
    const work = performance.now();
    // The Mover stands while the world is paused (the review, T2).
    if (mover && me?.alive && !driver.paused) {
      const facing = mover.position.facing;
      // The Mover takes seconds; a long frame (a hidden tab) is capped as the client's frame loop does.
      mover.update(Math.min(0.25, elapsed / 1000));
      play?.frame(elapsed / 1000, mover.position.facing - facing, now);
    } else play?.frame(elapsed / 1000, 0, now);
    if (skipAsked) { skipAsked = false; skipScene(world, module, startOf(module, start).countdown); }
    driver.advance(elapsed, now);
    // The attempt ends by itself when the fight is over or the human died and cannot come back (T2; ownRules.ts mayComeBack, 23 Dec 2026); the end button only between the pull and its end.
    // The Lich King's ending plays first (scene.ts), with its deaths.
    if (panel && me && !attempt && !world.run!.counting && !endingPlays(world, module) && (fightOver(world) !== null || !mayComeBack(world, me))) endAttempt();
    panel?.endable(!attempt && !world.run!.counting);
    if (me) adapter.controlled = drivenBy(world, me)?.id ?? me.id;
    adapter.sync(world, now, driver.ahead);
    setProps();
    visuals.sync((x, y) => view.groundAt(x, y, module.room.probe) ?? module.room.floor, (attacker, swing) => view.swing(attacker, swing), gestures);
    if (sounds) {
      sounds.running = !driver.paused;
      enterRoom(sounds, module, realmOf(module, me)?.id);
      playSounds(sounds, module, world.events, heard, world.events.length, (id) => GUID_BASE + BigInt(id));
      sounds.update(visuals.system.kits, visuals.system.missiles);
    }
    heard = world.events.length;
    if (mover && me) {
      adapter.steer(adapter.controlled!, mover.position, mover.flags, now);
      view.place(mover.position);
    } else {
      const z = view.groundAt(spot.x, spot.y, module.room.probe) ?? module.room.floor;
      view.place({ map: module.room.map, x: spot.x, y: spot.y, z, facing: view.camera.yaw });
    }
    overlay.update();
    const selected = play?.selection();
    if (selected) view.marks = [...view.marks, selected];
    groundDecal();
    view.render(canvas.width, canvas.height);
    hud.update(world, me, now);
    auraLayer?.update(world);
    modLayer.update(driver.paused ? 0 : driver.ahead);
    frameTimes.push(performance.now() - work);
    if (frameTimes.length > 600) frameTimes.shift();
    requestAnimationFrame(frame);
  };
  status.hidden = true;
  requestAnimationFrame(frame);
  // Development: one frame on request (a hidden browser pane pauses requestAnimationFrame), for checks.
  const renderNow = (advanceMs = 0) => {
    const now = performance.now();
    if (advanceMs) driver.advance(advanceMs, now);
    if (me) adapter.controlled = drivenBy(world, me)?.id ?? me.id;
    adapter.sync(world, now);
    if (mover && me) { adapter.steer(adapter.controlled!, mover.position, mover.flags, now); view.place(mover.position); }
    overlay.update();
    view.render(canvas.width, canvas.height);
    hud.update(world, me, now);
    auraLayer?.update(world);
    modLayer.update();
  };
  Object.assign(window, { training: { world, driver, adapter, view, frameTimes, seed, renderNow, mover, visuals, sounds, play, setup, side, auraLayer, modLayer, modStore, endAttempt, attempt: () => attempt } });
}

/** The viewer's sound switch from the browser's store; on when unset or unreadable. */
function storedSound(key: string): boolean {
  try { return localStorage.getItem(key) !== "0"; } catch { return true; }
}

boot().catch((error: unknown) => {
  console.error(error);
  show(error instanceof Error ? error.message : String(error));
});

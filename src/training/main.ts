// The training page (decision 7: browser only, our own HUD): the engine runs a boss fight in the page,
// the client's 3D renderer draws the ICC room, the units and our marks on the floor; the HUD goes on top.
//   /training.html?locale=deDE&boss=<id>&start=<start>[&mode=10n|10h][&seed=7][&watch | &slot=<slot>[&cls=<class>]]
//   (without boss or start: the start page; cls: the human's class in a slot shared by classes, scenario.ts controlledClass)

import { inWorld } from "../engine/world.ts";
import { isClientLocale, requireClientLocale, type ClientLocale } from "../locale/ClientLocale.ts";
import { CharacterTables } from "../data/CharacterTables.ts";
import { loadGlobalStrings } from "./GlobalStrings.ts";
import { showStartPage, type StartCharacter, type StartChoice } from "./StartPage.ts";
import { WorldTables } from "../data/WorldTables.ts";
import { Voice } from "./Voice.ts";
import { WorldView } from "../world3d/WorldView.ts";
import { buildScenario } from "../engine/scenario.ts";
import { BOSSES, bossOf } from "../engine/bosses/index.ts";
import { startOf } from "../engine/boss.ts";
import { requireWords, type Playbook } from "../engine/playbook.ts";
import type { World } from "../engine/types.ts";
import { Driver } from "./Driver.ts";
import { Adapter } from "./Adapter.ts";
import { Overlay } from "./Overlay.ts";
import { Hud, type SpellInfo } from "./Hud.ts";
import { installControls } from "./Controls.ts";
import { Mover } from "../world3d/Mover.ts";
import { decodeBlp } from "../render/Blp.ts";
import { allGearEntries } from "./Gear.ts";
import { barOf, hudSpells } from "./actionBar.ts";
import { rotationNotes } from "./adviceWords.ts";
import { advisorOf } from "../engine/advice.ts";
import { casterState } from "../engine/spells/state.ts";
import { applyInputs, movedBy, type Input } from "./inputs.ts";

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
import { Visuals } from "./Visuals.ts";
import { creatureName } from "../engine/names.ts";
import { unitDef } from "../engine/units.ts";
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

/** The start page; its choice goes into the address, so a run can be linked and started again. */
async function startPage(locale: ClientLocale, readBytes: (path: string) => Promise<Uint8Array | undefined>, gateway: string, iconUrl: (icon: string) => Promise<string | undefined>, shown: () => void): Promise<void> {
  // The boss the address names, else the registry's first fight: the page shows him and offers the others, the lab's dummy
  // (BossModule.lab) too since S2c2 Task 7, where the human practises the Blood DK's rotation as Valdris the bot does in the
  // lab. A lab target has no start but its pull (its module.starts is empty), so the page offers the pull only.
  const fights = Object.values(BOSSES);
  const module = bossOf(params.get("boss") ?? fights[0]!.id);
  const startSpells = module.starts.flatMap((s) => (s.label && "spell" in s.label ? [s.label.spell] : []));
  const [strings, characters, world, records] = await Promise.all([
    loadGlobalStrings(readBytes),
    CharacterTables.load(locale, readBytes),
    WorldTables.load(locale, readBytes),
    fetch(`${gateway}/v1/${locale}/spells?ids=${startSpells.join(",")}`).then((r) => r.json() as Promise<{ id: number; name: string }[]>),
  ]);
  const spellName = (id: number) => { const r = records.find((each) => each.id === id); if (!r) throw new Error(`no spell record ${id}`); return r.name; };
  const classes = characters.classes(0);
  // The owner's first characters (decision 5): class and spec names and icons from the DBCs.
  // `cls`: the engine's class key; the address carries slot and class (scenario.ts controlledClass: the healers slot holds a priest
  // and the druid). The healer is playable since S3c2, the off tank (the Protection Paladin, Durgur) since S6c2, the healers' priest
  // (the Discipline Priest, Stalorent) since S7c2 (ChrClasses 5, TalentTab order 0 Discipline; RAID_CLASS_COLORS PRIEST 1.0, 1.0, 1.0);
  // the mage has no bar yet (actionBar.ts barOf) and stays "soon".
  const preset = (slot: string, cls: string, classId: number, tab: number, role: string, color: string, playable: boolean): StartCharacter => {
    const spec = world.talentTabs(classId).find((t) => t.order === tab);
    return { slot, cls, className: classes.find((c) => c.id === classId)?.name ?? "", spec: spec?.name ?? "", icon: spec?.icon, role: strings.get(role) ?? role, color, playable };
  };
  const loading = await readBytes(`${module.room.loadingScreen}.blp`).then((bytes) => (bytes ? blpUrl(bytes, module.room.loadingScreen.split("\\").at(-1)!) : undefined), () => undefined);
  shown();
  const choice: StartChoice = await showStartPage(document.getElementById("hud")!, {
    locale, strings, raidName: requireMapName(world.mapName(module.room.map), module.room.map), bossName: creatureName(module, module.units["boss"]!.entry, locale),
    starts: module.starts.map((s) => ({ id: s.id, name: !s.label ? s.id : "spell" in s.label ? spellName(s.label.spell) : s.label.words[locale] })),
    characters: [
      preset("mt", "deathknight", 6, 0, "TANK", "#c41f3b", true),
      preset("ot", "paladin", 2, 1, "TANK", "#f58cba", true),
      preset("bait2", "mage", 8, 1, "DAMAGER", "#69ccf0", false),
      preset("healers", "druid", 11, 2, "HEALER", "#ff7d0a", true),
      preset("healers", "priest", 5, 0, "HEALER", "#ffffff", true),
    ],
    background: loading, iconUrl,
    bosses: fights.map((each) => ({ id: each.id, name: creatureName(each, each.units["boss"]!.entry, locale) })), boss: module.id,
    initial: {
      difficulty: (params.get("mode") as StartChoice["difficulty"] | null) ?? "10n", start: params.get("start") ?? "pull",
      ...(params.get("slot") ? { slot: params.get("slot")! } : {}), ...(params.get("cls") ? { cls: params.get("cls")! } : {}),
    },
  });
  if (choice.locale !== locale) { location.search = `?locale=${choice.locale}&boss=${module.id}`; return; }
  if (choice.boss !== module.id) { location.search = `?locale=${locale}&boss=${choice.boss}`; return; }
  const next = new URLSearchParams({ locale, boss: choice.boss, start: choice.start, mode: choice.difficulty });
  if (choice.mode === "watch") next.set("watch", "1"); else { next.set("slot", choice.slot); next.set("cls", choice.cls); }
  location.search = `?${next.toString()}`;
}

async function boot(): Promise<void> {
  if (!isClientLocale(params.get("locale"))) { chooseLocale(); return; }
  const locale = requireClientLocale(params.get("locale"), "The page's locale parameter");
  const gateway = import.meta.env.VITE_GATEWAY_ORIGIN;
  if (!gateway) throw new Error("VITE_GATEWAY_ORIGIN is not set (see .env.example)");
  const readBytes = async (path: string): Promise<Uint8Array | undefined> => {
    const response = await fetch(`${gateway}/v1/${locale}/file?path=${encodeURIComponent(path)}`);
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`gateway answered ${response.status} for ${path}`);
    return new Uint8Array(await response.arrayBuffer());
  };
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
  const items = new Map<number, { display: number; inventoryType: number; sheath: number }>();
  const itemsReady = fetch(`${gateway}/v1/${locale}/items?ids=${allGearEntries().join(",")}`).then(async (response) => {
    if (!response.ok) throw new Error(`gateway answered ${response.status} for item records`);
    for (const record of (await response.json()) as { id: number; display: number; inventoryType: number; sheath: number }[]) items.set(record.id, record);
  });
  const [tables, playbook] = await Promise.all([
    WorldTables.load(locale, readBytes),
    fetch(`/__playbook/${bossOf(params.get("boss")!).id}`).then(async (response) => {
      if (!response.ok) throw new Error(`the playbook: ${response.status}`);
      return requireWords((await response.json()) as Playbook);
    }),
  ]);

  const module = bossOf(playbook.boss);
  requireTexts(module);
  // A start the boss does not have is an error (startOf throws), never another start.
  const start = startOf(module, params.get("start") ?? "pull").id;
  const difficulty = (params.get("mode") ?? "10n") as World["difficulty"];
  const seed = Number(params.get("seed") ?? Math.floor(Math.random() * 1e9));
  const watch = params.has("watch");
  const cls = params.get("cls");
  const { world, systems } = buildScenario({ seed, start, difficulty, playbook, ...(watch ? {} : { controlled: params.get("slot") ?? "mt", ...(cls ? { controlledClass: cls } : {}) }) });
  const me = inWorld(world).find((u) => u.ai.controlled);
  // The human's bar by his spec (actionBar.ts barOf; a spec without one is an error): none for a watcher, nor for a character
  // without a runner state (scenario.ts: no kit), who moves and nothing else.
  const spec = me && casterState(me) ? `${me.cls}:${me.role}` : null;
  const bar = spec === null ? null : barOf(spec);
  const driver = new Driver(world, systems);
  const adapter = new Adapter();
  const visuals = new Visuals(world, module, readBytes, async (ids) => {
    const response = await fetch(`${gateway}/v1/${locale}/spells?ids=${ids.join(",")}`);
    if (!response.ok) throw new Error(`gateway answered ${response.status} for spell records`);
    return (await response.json()) as { id: number; visual: number; speed: number; auraVision: number }[];
  }, log);

  const view = new WorldView({
    gl, read: readBytes, mapDirectory: (id) => tables.mapDirectory(id), log,
    objects: () => adapter.objects(),
    itemDisplay: (entry) => items.get(entry)?.display,
    itemLook: (entry) => items.get(entry),
    halfMinutes: () => 12 * 60 * 2,
    spellVisuals: () => visuals.system,
    kitAnimation: (guid) => visuals.system.animation(guid),
    unitAlpha: (guid) => visuals.system.alpha(guid),
  });
  adapter.ground = (x, y) => view.groundAt(x, y, module.room.probe) ?? module.room.floor;
  const overlay = new Overlay(view, world, module.room.probe, module);
  if (me) { adapter.controlled = me.id; overlay.controlled = me.id; overlay.spots = "self"; }

  // Spell names and icons from the locale's Spell.dbc (game text from game data, decision 9): actionBar.ts hudSpells.
  const spellIds = hudSpells(module, spec);
  const spells = new Map<number, SpellInfo>();
  const records = await fetch(`${gateway}/v1/${locale}/spells?ids=${spellIds.join(",")}`).then((r) => r.json() as Promise<{ id: number; name: string; icon: string }[]>);
  for (const record of records) spells.set(record.id, { name: record.name, icon: record.icon || undefined });
  const iconUrl = iconUrlOf;
  await itemsReady.catch((error: unknown) => log("item records", error));
  const strings = await loadGlobalStrings(readBytes);
  // His voice: the yells' sound files from the locale's archive (SoundEntries.dbc), on unless switched off.
  const voice = await Voice.load([...new Set(module.texts.yells.map((t) => t.sound).filter((id) => id > 0))], readBytes, log)
    .catch((error: unknown) => { log("voice", error); return undefined; });
  const SOUND_KEY = "wotlk-training.sound";
  if (voice) voice.enabled = storedSound(SOUND_KEY);
  // Targeting mode's cursor (Hud.ts): cursor 0x1c of the client's table, Interface\Cursor\UnableCast.blp (0x80d7fc, 0x6163f0).
  const targetingCursor = bar ? await iconUrlOf("Interface\\Cursor\\UnableCast") : undefined;
  if (bar && !targetingCursor) throw new Error("the client's archives have no Interface\\Cursor\\UnableCast.blp (targeting mode's cursor)");
  const hud = new Hud(document.getElementById("hud")!, {
    locale, spells, iconUrl, strings, texts: module.texts.yells, bar, ...(targetingCursor ? { targetingCursor } : {}),
    advice: me && spec !== null && advisorOf(me) ? { rotation: advisorOf(me)!.rotation, notes: rotationNotes(spec) } : null,
    entryOf: (unit) => unitDef(world, unit)?.entry,
    nameOf: (unit) => { const def = unitDef(world, unit); return def ? creatureName(module, def.entry, locale) : unit.name; },
    ...(voice ? {
      voice: (sound: number) => voice.play(sound),
      sound: { on: voice.enabled, set: (on: boolean) => { voice.enabled = on; try { localStorage.setItem(SOUND_KEY, on ? "1" : "0"); } catch { /* a blocked store keeps the default */ } } },
    } : {}),
  });

  // The camera: in watch mode high over the room at the boss's spot; playing, behind the character.
  const spot = { x: playbook.middle[0], y: playbook.middle[1] };
  view.camera.distance = watch ? 45 : 14;
  view.camera.pitch = watch ? 0.75 : 0.35;
  view.camera.yaw = me ? me.facing : Math.PI;
  view.place({ map: module.room.map, x: me?.pos.x ?? spot.x, y: me?.pos.y ?? spot.y, z: module.room.floor, facing: view.camera.yaw }, false);

  // Playing: the Mover moves the character (Wow.exe's movement); the engine reads its place each step,
  // and the inputs (the bar's presses, Tab, Escape) are used in the step they fall in, so a run stays seed plus inputs.
  let mover: Mover | undefined;
  const inputs: Input[] = [];
  if (me) {
    const z = view.groundAt(me.pos.x, me.pos.y, module.room.probe) ?? module.room.floor;
    mover = new Mover({ guid: 0x1000n + BigInt(me.id), send: () => {}, ground: (x, y, zz) => view.groundAt(x, y, zz), blocked: (a, b) => view.blocked(a, b), now: () => performance.now() },
      { map: module.room.map, x: me.pos.x, y: me.pos.y, z, facing: me.facing });
    const m = mover;
    driver.beforeStep = (w) => {
      // Under a charm of the boss (Dominate Mind) the character is not the player's: no input moves it or casts its spells; the
      // character stays where the engine has it. Under a stun or root it cannot move, under a fear the server moves it; its presses
      // still go out (inputs.ts movedBy).
      const by = movedBy(me, module.charms);
      if (by === "charm") {
        inputs.splice(0);
        m.placed({ ...m.position, x: me.pos.x, y: me.pos.y });
        return;
      }
      if (by) m.placed({ ...m.position, x: me.pos.x, y: me.pos.y, ...(by === "flee" ? { facing: me.facing } : {}) });
      else {
        me.pos = { x: m.position.x, y: m.position.y };
        me.facing = m.position.facing;
      }
      // Through the client's handling (clientInput.ts); its own refusals go to the error line, the server's come as castFailed.
      // A character without a bar has no presses, targets or Escape of the client's built (they need its runner state).
      const step = inputs.splice(0);
      if (!bar) { if (step.length) throw new Error(`${me.name} plays without a runner state (no kit): his inputs (${step[0]!.kind}) are not built`); return; }
      for (const key of applyInputs(w, me, bar, step, module.charms)) hud.error(key, performance.now());
    };
    const action = (n: number) => { inputs.push({ kind: "action", n }); hud.pressed(n, performance.now()); };
    hud.onAction = action;
    // A raid frame's click (SecureTemplates.lua SECURE_ACTIONS.target): the member as an input of the step (inputs.ts).
    hud.onMember = (unit) => { inputs.push({ kind: "target", unit }); };
    installControls({
      mover: m, camera: view.camera, canvas, action,
      tab: () => inputs.push({ kind: "tab" }),
      escape: () => inputs.push({ kind: "escape" }),
    });
    me.target = 0;
  }
  let dragging = false;
  if (!me) canvas.addEventListener("mousedown", () => { dragging = true; });
  window.addEventListener("mouseup", () => { dragging = false; });
  window.addEventListener("mousemove", (event) => {
    if (!dragging) return;
    view.camera.yaw -= event.movementX * 0.006;
    view.camera.pitch = Math.max(-1.2, Math.min(1.45, view.camera.pitch + event.movementY * 0.006));
  });
  canvas.addEventListener("wheel", (event) => {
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
  const frame = (now: number) => {
    const elapsed = now - last;
    last = now;
    const work = performance.now();
    if (mover && me?.alive) {
      const facing = mover.position.facing;
      // The Mover takes seconds; a long frame (a hidden tab) is capped as the client's frame loop does.
      mover.update(Math.min(0.25, elapsed / 1000));
      view.camera.yaw += mover.position.facing - facing;
    }
    driver.advance(elapsed, now);
    adapter.sync(world, now);
    visuals.sync((x, y) => view.groundAt(x, y, module.room.probe) ?? module.room.floor);
    if (mover && me) {
      adapter.steer(me.id, mover.position, mover.flags, now);
      view.place(mover.position);
    } else {
      const z = view.groundAt(spot.x, spot.y, module.room.probe) ?? module.room.floor;
      view.place({ map: module.room.map, x: spot.x, y: spot.y, z, facing: view.camera.yaw });
    }
    overlay.update();
    view.render(canvas.width, canvas.height);
    hud.update(world, me, now);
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
    adapter.sync(world, now);
    if (mover && me) { adapter.steer(me.id, mover.position, mover.flags, now); view.place(mover.position); }
    overlay.update();
    view.render(canvas.width, canvas.height);
    hud.update(world, me, now);
  };
  Object.assign(window, { training: { world, driver, adapter, view, frameTimes, seed, renderNow, mover, visuals, voice } });
}

/** The viewer's sound switch from the browser's store; on when unset or unreadable. */
function storedSound(key: string): boolean {
  try { return localStorage.getItem(key) !== "0"; } catch { return true; }
}

boot().catch((error: unknown) => {
  console.error(error);
  show(error instanceof Error ? error.message : String(error));
});

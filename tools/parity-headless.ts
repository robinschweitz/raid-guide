// A client of the AzerothCore reference server without a page: the protocol classes of the saved client (src/net) over a plain TCP socket.
// It logs the test account in, makes and enters characters, types GM commands, casts, and keeps what the server says: each object's
// fields, each unit's auras and the decoded combat packets. tools/parity-kit.ts measures every spec's kit with it.
//   node --env-file=.env … (TEST_ACCOUNT, TEST_PASSWORD; never printed)

import { createConnection, type Socket } from "node:net";
import { inflateSync } from "node:zlib";
import { OPCODES, RESPONSE_CODES } from "../src/generated/protocol.ts";
import { ByteQueue, type ByteStream } from "../src/net/ByteStream.ts";
import { logon } from "../src/net/AuthProtocol.ts";
import { PacketReader } from "../src/net/PacketReader.ts";
import { PacketWriter } from "../src/net/PacketWriter.ts";
import { UPDATE_TYPE, parseUpdateObject, readPackedGuid } from "../src/net/UpdateObject.ts";
import { WorldSession } from "../src/net/WorldSession.ts";
import {
  decodeAttackerStateUpdate, decodeAuraUpdate, decodeCastFailed, decodePeriodicAuraLog, decodePowerUpdate, decodeSpellEnergizeLog, decodeSpellGo, decodeSpellHealLog,
  decodeSpellLogMiss, decodeSpellNonMeleeDamageLog, decodeSpellStart,
} from "./parity-spells-decode.ts";

/** The reference server's ports (AGENTS.md, Environment). */
const HOST = "127.0.0.1", AUTH_PORT = 3725, WORLD_PORT = 8086;

class TcpStream implements ByteStream {
  readonly #socket: Socket;
  readonly #queue = new ByteQueue();
  readonly #waiters: { length: number; resolve(b: Uint8Array): void; reject(e: Error): void }[] = [];
  #failure: Error | undefined;
  private constructor(socket: Socket) {
    this.#socket = socket;
    socket.setNoDelay(true);
    socket.on("data", (b: Buffer) => { this.#queue.push(new Uint8Array(b)); this.#serve(); });
    socket.on("error", (e) => this.#fail(e));
    socket.on("close", () => this.#fail(new Error("the server closed the connection")));
  }
  static connect(port: number): Promise<TcpStream> {
    return new Promise((resolve, reject) => {
      const socket = createConnection({ host: HOST, port });
      socket.once("error", reject);
      socket.once("connect", () => { socket.off("error", reject); resolve(new TcpStream(socket)); });
    });
  }
  #serve(): void { while (this.#waiters.length > 0 && this.#queue.length >= this.#waiters[0]!.length) { const w = this.#waiters.shift()!; w.resolve(this.#queue.read(w.length)); } }
  #fail(e: Error): void { this.#failure ??= e; for (const w of this.#waiters.splice(0)) w.reject(this.#failure); }
  send(bytes: Uint8Array): void { this.#socket.write(bytes); }
  readExactly(length: number): Promise<Uint8Array> {
    if (this.#waiters.length === 0 && this.#queue.length >= length) return Promise.resolve(this.#queue.read(length));
    if (this.#failure) return Promise.reject(this.#failure);
    return new Promise((resolve, reject) => { this.#waiters.push({ length, resolve, reject }); });
  }
  close(): void { this.#socket.destroy(); }
}

const DECODE = {
  SMSG_SPELL_START: decodeSpellStart, SMSG_SPELL_GO: decodeSpellGo, SMSG_SPELLNONMELEEDAMAGELOG: decodeSpellNonMeleeDamageLog,
  SMSG_PERIODICAURALOG: decodePeriodicAuraLog, SMSG_SPELLLOGMISS: decodeSpellLogMiss, SMSG_SPELLENERGIZELOG: decodeSpellEnergizeLog,
  SMSG_SPELLHEALLOG: decodeSpellHealLog, SMSG_ATTACKERSTATEUPDATE: decodeAttackerStateUpdate, SMSG_CAST_FAILED: decodeCastFailed,
} as const;
type Kind = keyof typeof DECODE;
/** One combat packet with its receive time (ms). */
export type Row = { [K in Kind]: { at: number; kind: K; d: ReturnType<(typeof DECODE)[K]> } }[Kind];
export interface HeldAura { spell: number; stacks: number; maxDuration: number; caster: bigint }

/** Update fields (UpdateFields.h: OBJECT_END 6, UNIT_END 0x94). */
export const FIELD = {
  entry: 3, summon: 8, health: 0x18, power1: 0x19, maxHealth: 0x20, maxPower1: 0x21, level: 0x36, castSpeed: 0x50, minDamage: 0x46, stat0: 0x54, resistances: 0x63,
  ap: 0x7b, apMods: 0x7c, apMult: 0x7d, rap: 0x7e, rapMods: 0x7f, rapMult: 0x80, minRanged: 0x81, baseAttackTime: 0x3e, rangedAttackTime: 0x40,
  regen: 0x28, regenInterrupted: 0x2f, talentPoints: 0x94 + 0x368, inventory: 0x94 + 0xb0, pack: 0x94 + 0xde, block: 0x94 + 0x36c, dodge: 0x94 + 0x36d, parry: 0x94 + 0x36e, expertise: 0x94 + 0x36f,
  offExpertise: 0x94 + 0x370, crit: 0x94 + 0x371, rangedCrit: 0x94 + 0x372, offCrit: 0x94 + 0x373, spellCrit1: 0x94 + 0x374, shieldBlock: 0x94 + 0x37b,
  damagePos: 0x94 + 0x3ff, damagePct: 0x94 + 0x40d, healingPos: 0x94 + 0x414, ratings: 0x94 + 0x43b,
} as const;
const floats = new DataView(new ArrayBuffer(4));
export const asFloat = (raw: number): number => { floats.setUint32(0, raw); return floats.getFloat32(0); };
export const asInt = (raw: number): number => raw | 0;
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const hexOf = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("hex");

export class Headless {
  readonly session: WorldSession;
  guid = 0n;
  /** Each known object's fields (index → raw 32 bits). */
  readonly objects = new Map<bigint, Map<number, number>>();
  readonly auras = new Map<bigint, Map<number, HeldAura>>();
  readonly rows: Row[] = [];
  readonly chat: string[] = [];
  readonly known = new Set<number>();
  comboPoints = 0;
  position: { map: number; x: number; y: number; z: number } | undefined;
  #teleports = 0;
  inventoryError = 0;

  private constructor(session: WorldSession) {
    this.session = session;
    const on = (opcode: number, f: (r: PacketReader, payload: Uint8Array) => void) => session.on(opcode, (p) => f(new PacketReader(p.payload), p.payload));
    for (const kind of Object.keys(DECODE) as Kind[]) on(OPCODES[kind], (_, b) => this.rows.push({ at: performance.now(), kind, d: DECODE[kind](hexOf(b)) } as Row));
    on(OPCODES.SMSG_UPDATE_OBJECT, (_, b) => this.#update(b));
    on(OPCODES.SMSG_COMPRESSED_UPDATE_OBJECT, (_, b) => this.#update(new Uint8Array(inflateSync(b.subarray(4)))));
    on(OPCODES.SMSG_DESTROY_OBJECT, (r) => { const g = r.u64(); this.objects.delete(g); this.auras.delete(g); });
    on(OPCODES.SMSG_POWER_UPDATE, (_, b) => { const d = decodePowerUpdate(hexOf(b)); this.objects.get(d.unit)?.set(FIELD.power1 + d.power, d.value); });
    on(OPCODES.SMSG_AURA_UPDATE, (_, b) => this.#auras(hexOf(b), false));
    on(OPCODES.SMSG_AURA_UPDATE_ALL, (_, b) => this.#auras(hexOf(b), true));
    on(OPCODES.SMSG_TIME_SYNC_REQ, (r) => session.send(OPCODES.CMSG_TIME_SYNC_RESP, new PacketWriter().u32(r.u32()).u32(Math.floor(performance.now()) >>> 0).toUint8Array()));
    on(OPCODES.MSG_MOVE_TELEPORT_ACK, (r) => {
      const guid = readPackedGuid(r), counter = r.u32();
      r.u32(); r.u16(); r.u32();
      if (this.position) this.position = { ...this.position, x: r.f32(), y: r.f32(), z: r.f32() };
      session.send(OPCODES.MSG_MOVE_TELEPORT_ACK, new PacketWriter().packedGuid(guid).u32(counter).u32(Math.floor(performance.now()) >>> 0).toUint8Array());
      this.#teleports++;
    });
    on(OPCODES.SMSG_NEW_WORLD, (r) => {
      this.position = { map: r.u32(), x: r.f32(), y: r.f32(), z: r.f32() };
      this.objects.clear(); this.auras.clear();
      session.send(OPCODES.MSG_MOVE_WORLDPORT_ACK);
      this.#teleports++;
    });
    on(OPCODES.SMSG_UPDATE_COMBO_POINTS, (r) => { readPackedGuid(r); this.comboPoints = r.u8(); });
    // EQUIP_ERR_* (Item.h InventoryResult).
    on(OPCODES.SMSG_INVENTORY_CHANGE_FAILURE, (r) => { this.inventoryError = r.u8(); });
    on(OPCODES.SMSG_LEARNED_SPELL, (r) => this.known.add(r.u32()));
    on(OPCODES.SMSG_REMOVED_SPELL, (r) => this.known.delete(r.u32()));
    // SMSG_MESSAGECHAT's CHAT_MSG_SYSTEM: type, language, sender GUID, flags, receiver GUID, length, text.
    on(OPCODES.SMSG_MESSAGECHAT, (r) => { if (r.u8() !== 0) return; r.u32(); r.u64(); r.u32(); r.u64(); r.u32(); this.chat.push(r.cString()); });
    session.onHandlerError = (opcode, error) => { throw new Error(`packet 0x${opcode.toString(16)}: ${error instanceof Error ? error.message : String(error)}`); };
  }

  /** Logged in; up to 20 tries of 10 s (a session cut off a moment ago keeps the account busy). */
  static async login(): Promise<Headless> {
    for (let i = 0; ; i++) {
      let late = false;
      const one = Headless.#login().then((h) => { if (late) h.close(); return h; });
      const result = await Promise.race([one.catch((e: unknown) => e as Error), sleep(10_000).then(() => new Error("no answer to the login in 10 s"))]);
      if (result instanceof Headless) return result;
      late = true;
      if (i === 19) throw result;
      await sleep(2000);
    }
  }
  static async #login(): Promise<Headless> {
    const account = process.env["TEST_ACCOUNT"], password = process.env["TEST_PASSWORD"];
    if (!account || !password) throw new Error("no test account: run with node --env-file=.env");
    const auth = await TcpStream.connect(AUTH_PORT);
    const result = await logon(auth, account, password, "enGB");
    auth.close();
    const session = await WorldSession.open(await TcpStream.connect(WORLD_PORT), { username: result.username, sessionKey: result.sessionKey, realmId: result.realms[0]!.id });
    return new Headless(session);
  }

  /** Into the world with the character `name`, made first when the account has none of it. */
  async enter(name: string, make: { race: number; classId: number }): Promise<void> {
    let list = await this.session.characters();
    if (!list.some((c) => c.name === name)) {
      const code = await this.session.createCharacter(name, { ...make, sex: 0, skin: 0, face: 0, hairStyle: 0, hairColor: 0, facialHair: 0 });
      if (code !== RESPONSE_CODES.CHAR_CREATE_SUCCESS) throw new Error(`the server refused to make ${name}: response ${code}`);
      list = await this.session.characters();
    }
    const c = list.find((x) => x.name === name)!;
    if (c.race !== make.race || c.classId !== make.classId) throw new Error(`${name} is race ${c.race} class ${c.classId}, not ${make.race}/${make.classId}`);
    this.guid = c.guid;
    const within = <T>(p: Promise<T>): Promise<T> => Promise.race([p, sleep(20_000).then(() => { throw new Error(`${name} did not enter the world in 20 s`); })]);
    const placed = within(this.session.waitFor(OPCODES.SMSG_LOGIN_VERIFY_WORLD)), spells = within(this.session.waitFor(OPCODES.SMSG_INITIAL_SPELLS));
    this.session.send(OPCODES.CMSG_PLAYER_LOGIN, new PacketWriter().u64(c.guid).toUint8Array());
    const at = new PacketReader((await placed).payload);
    this.position = { map: at.u32(), x: at.f32(), y: at.f32(), z: at.f32() };
    const r = new PacketReader((await spells).payload);
    r.u8();
    for (let n = r.u16(); n > 0; n--) { this.known.add(r.u32()); r.u16(); }
    await this.until(() => this.objects.has(this.guid), 15_000, "the player's object");
    this.session.send(OPCODES.CMSG_SET_ACTIVE_MOVER, new PacketWriter().u64(this.guid).toUint8Array());
    await sleep(500);
  }

  async until(done: () => boolean, ms: number, what: string): Promise<void> {
    const end = performance.now() + ms;
    while (!done()) { if (performance.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`); await sleep(5); }
  }

  /** GM commands, typed in chat one after another (Say 1, the race's language: Common 7). */
  say(...lines: string[]): void { for (const line of lines) this.session.send(OPCODES.CMSG_MESSAGECHAT, new PacketWriter().u32(1).u32(7).cString(line).toUint8Array()); }
  /** A command, and the system lines the server answered with within `ms`. */
  async ask(line: string, ms = 400): Promise<string[]> { const from = this.chat.length; this.say(line); await sleep(ms); return this.chat.slice(from); }
  /** Everything sent so far is handled: a command's answer came back (`.gps` is answered after what was sent before it). */
  async settle(): Promise<void> {
    const from = this.chat.length;
    this.say(".guid");
    await this.until(() => this.chat.length > from, 10_000, "the server's answer");
  }
  async go(x: number, y: number, z: number, map: number, o: number): Promise<void> {
    const before = this.#teleports;
    this.say(`.go xyz ${x} ${y} ${z} ${map} ${o}`);
    await this.until(() => this.#teleports > before, 20_000, "the teleport");
    await sleep(300);
  }
  select(guid: bigint): void { this.session.send(OPCODES.CMSG_SET_SELECTION, new PacketWriter().u64(guid).toUint8Array()); }
  attack(guid: bigint): void { this.session.send(OPCODES.CMSG_ATTACKSWING, new PacketWriter().u64(guid).toUint8Array()); }
  stopAttack(): void { this.session.send(OPCODES.CMSG_ATTACKSTOP); }
  #count = 0;
  /** CMSG_CAST_SPELL at a unit (none: at oneself) or at a point of the ground. */
  cast(spell: number, target?: bigint, ground?: { x: number; y: number; z: number }): void {
    const w = new PacketWriter().u8(this.#count = (this.#count + 1) & 0xff).u32(spell).u8(0);
    if (ground) w.u32(0x40).packedGuid(0n).f32(ground.x).f32(ground.y).f32(ground.z);
    else if (target !== undefined) w.u32(0x2).packedGuid(target);
    else w.u32(0);
    this.session.send(OPCODES.CMSG_CAST_SPELL, w.toUint8Array());
  }
  /** The inventory slot (23 to 38) of an item in the backpack, -1 for none. */
  packSlot(item: bigint): number { for (let i = 0; i < 16; i++) if (this.guidAt(this.guid, FIELD.pack + 2 * i) === item) return 23 + i; return -1; }
  /** CMSG_USE_ITEM of a backpack item (bag 255) on one of the own items (TARGET_FLAG_ITEM 0x10; SpellHandler.cpp l.73, S l.163–174): a poison on a weapon. */
  useOnItem(item: bigint, spell: number, target: bigint): void {
    const slot = this.packSlot(item);
    if (slot < 0) throw new Error(`item ${item} is not in the backpack`);
    this.session.send(OPCODES.CMSG_USE_ITEM, new PacketWriter().u8(255).u8(slot).u8(this.#count = (this.#count + 1) & 0xff).u32(spell).u64(item).u32(0).u8(0).u32(0x10).packedGuid(target).toUint8Array());
  }
  cancelChannel(): void { this.session.send(OPCODES.CMSG_CANCEL_CHANNELLING, new PacketWriter().u32(0).toUint8Array()); }
  equip(item: bigint, slot: number): void { this.session.send(OPCODES.CMSG_AUTOEQUIP_ITEM_SLOT, new PacketWriter().u64(item).u8(slot).toUint8Array()); }

  raw(guid: bigint, field: number): number { return this.objects.get(guid)?.get(field) ?? 0; }
  me(field: number): number { return this.raw(this.guid, field); }
  f(field: number): number { return asFloat(this.me(field)); }
  i(field: number): number { return asInt(this.me(field)); }
  guidAt(guid: bigint, field: number): bigint { return BigInt(this.raw(guid, field) >>> 0) | (BigInt(this.raw(guid, field + 1) >>> 0) << 32n); }
  aurasOf(guid: bigint): HeldAura[] { return [...this.auras.get(guid)?.values() ?? []]; }
  /** The known objects of a creature or item entry. */
  ofEntry(entry: number): bigint[] { return [...this.objects].filter(([, f]) => f.get(FIELD.entry) === entry).map(([g]) => g); }
  close(): void { this.session.close(); }
  async logout(): Promise<void> {
    const done = this.session.waitFor(OPCODES.SMSG_LOGOUT_COMPLETE);
    this.session.send(OPCODES.CMSG_LOGOUT_REQUEST);
    await Promise.race([done, sleep(25_000)]);
  }

  #update(payload: Uint8Array): void {
    for (const b of parseUpdateObject(payload)) {
      if (b.type === UPDATE_TYPE.outOfRange) { for (const g of b.guids ?? []) { this.objects.delete(g); this.auras.delete(g); } continue; }
      if (!b.values) continue;
      let fields = this.objects.get(b.guid);
      if (!fields || b.objectType !== undefined) this.objects.set(b.guid, (fields = new Map()));
      for (const [k, v] of b.values) fields.set(k, v);
    }
  }
  #auras(hex: string, all: boolean): void {
    const d = decodeAuraUpdate(hex);
    let held = this.auras.get(d.unit);
    if (!held || all) this.auras.set(d.unit, (held = new Map()));
    for (const a of d.auras) {
      if (a.spell === 0) held.delete(a.slot);
      else if ("stacks" in a) held.set(a.slot, { spell: a.spell, stacks: a.stacks, maxDuration: a.maxDuration, caster: a.caster });
    }
  }
}

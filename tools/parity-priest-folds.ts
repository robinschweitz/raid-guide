// The Discipline Priest's parity folds (docs/superpowers/plans/2026-12-07-disc-priest-s7b.md, Task 3): pure functions over a
// fixture's decoded packets that reshape the log into what the S7b comparisons read: each aura's life per unit and slot (Weakened
// Soul, Borrowed Time, PoM, Grace, Inner Fire, the shields), each absorbed hit with the absorbs held, each Prayer of Mending chain,
// each channel and each probed cooldown. They decide nothing about the engine and import none of it: they only read the log. GUIDs
// are hex text without `0x`, as parity-dk.ts guidText writes them; every packet carries its server time (parity-dk.ts stampClocks).

/** A fixture's packet, decoded (GUIDs as hex text) and stamped with its time on the server's clock (parity-dk.ts stampClocks). */
export interface FoldPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }

/** One aura's life in one slot of one unit, from SMSG_AURA_UPDATE(_ALL) (SA l.189–221). */
export interface AuraInterval {
  unit: string; slot: number; spell: number; caster: string;
  fromAt: number; toAt: number | null;
  /** The packet (seq) that closed it, or null while open: the view places a life by packet order (tests/parity-priest-view.ts). */
  toSeq: number | null;
  /** Each update of this life: its stack byte (stacks, or charges without a stack amount, SA l.211–213) and durations. */
  updates: { seq: number; serverAt: number; stacks: number; duration: number; maxDuration: number }[];
}

type AuraEntry = { slot: number; spell: number; caster?: string; stacks?: number; duration?: number; maxDuration?: number };

/**
 * Per unit and slot: a spell other than 0 that differs (spell or caster) from the open life closes it at that packet and opens a new one;
 * the same spell and caster is an update of the open life (a refresh, a stack, a charge); spell 0 closes it (l.191–195). An
 * SMSG_AURA_UPDATE_ALL lists every aura of the unit (P l.12364–12372): it closes the open lives in slots it does not list.
 */
export function auraIntervals(packets: readonly FoldPacket[]): AuraInterval[] {
  const lives: AuraInterval[] = [];
  const open = new Map<string, AuraInterval>();
  for (const p of packets) {
    if (p.opcode !== "SMSG_AURA_UPDATE" && p.opcode !== "SMSG_AURA_UPDATE_ALL") continue;
    const { unit, auras } = p.d as { unit: string; auras: AuraEntry[] };
    for (const a of auras) {
      const key = `${unit}:${a.slot}`;
      const life = open.get(key);
      if (a.spell === 0) {
        if (life) { life.toAt = p.serverAt; life.toSeq = p.seq; open.delete(key); }
        continue;
      }
      const caster = a.caster ?? unit;
      const update = { seq: p.seq, serverAt: p.serverAt, stacks: a.stacks ?? 0, duration: a.duration ?? 0, maxDuration: a.maxDuration ?? 0 };
      if (life && life.spell === a.spell && life.caster === caster) { life.updates.push(update); continue; }
      if (life) { life.toAt = p.serverAt; life.toSeq = p.seq; }
      const born: AuraInterval = { unit, slot: a.slot, spell: a.spell, caster, fromAt: p.serverAt, toAt: null, toSeq: null, updates: [update] };
      lives.push(born);
      open.set(key, born);
    }
    if (p.opcode === "SMSG_AURA_UPDATE_ALL") {
      const listed = new Set(auras.map((a) => a.slot));
      for (const [key, life] of open) {
        if (life.unit !== unit || listed.has(life.slot)) continue;
        life.toAt = p.serverAt;
        life.toSeq = p.seq;
        open.delete(key);
      }
    }
  }
  return lives.sort((a, b) => a.fromAt - b.fromAt || a.updates[0]!.seq - b.updates[0]!.seq);
}

/** One damage log with an absorb on the holder. */
export interface AbsorbHit {
  seq: number; serverAt: number; source: string; spell: number | null; damage: number; absorbed: number;
  /** The absorb auras (of `absorbSpells`) held at the hit, by the order their lives began. */
  held: AuraInterval[];
  /** The absorb auras whose life ends in the same server update as the hit (within 1 ms of its serverAt, or closed just before it: absorbHits). */
  removed: number[];
}

/**
 * The holder's SMSG_ATTACKERSTATEUPDATE (absorbed of the parts) and SMSG_SPELLNONMELEEDAMAGELOG and SMSG_PERIODICAURALOG damage
 * (absorb), each with absorbed > 0, joined with the absorb auras held. Absorbed with nothing held is an error naming the packet. The
 * logs cannot split one hit's absorb between two auras: the test does it with the engine (AbsorbAuraOrderPred, absorb.ts orderRank).
 * A life is held when an update of it came before the hit (by packet order) and it had not ended before the hit's server time; a
 * life ending in the hit's own update counts as held, since that hit used it up. The removal of a life the hit used up may come
 * before the hit's log (the slot's SMSG_AURA_UPDATE is sent at the removal, inside the absorb, U l.2474–2482; the damage log after:
 * 18 ms apart in the shields capture): a life closed at most `toleranceMs` before the hit, with no other damage log on the holder
 * between its close and the hit, is held and removed by that hit. The packets are one run's: a life begun outside them (left open at
 * the end of a stopped segment's run) is not held.
 */
export function absorbHits(lives: readonly AuraInterval[], packets: readonly FoldPacket[], holder: string, absorbSpells: ReadonlySet<number>, toleranceMs = 1): AbsorbHit[] {
  const hits: AbsorbHit[] = [];
  // Only lives begun inside these packets (one run's): a life left open at a run's end (a stopped segment) never reaches the next run.
  const seqs = new Set(packets.map((p) => p.seq));
  const mine = lives.filter((l) => l.unit === holder && absorbSpells.has(l.spell) && seqs.has(l.updates[0]!.seq));
  let lastHitSeq = -Infinity;
  for (const p of packets) {
    let hit: { source: string; spell: number | null; damage: number; absorbed: number } | undefined;
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE") {
      const d = p.d as { attacker: string; target: string; damage: number; absorbed: number };
      if (d.target === holder) hit = { source: d.attacker, spell: null, damage: d.damage, absorbed: d.absorbed };
    } else if (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG") {
      const d = p.d as { caster: string; target: string; spell: number; damage: number; absorbed: number };
      if (d.target === holder) hit = { source: d.caster, spell: d.spell, damage: d.damage, absorbed: d.absorbed };
    } else if (p.opcode === "SMSG_PERIODICAURALOG") {
      const d = p.d as { caster: string; target: string; spell: number; entry: { kind: string; damage?: number; absorbed?: number } };
      if (d.target === holder && d.entry.kind === "damage") hit = { source: d.caster, spell: d.spell, damage: d.entry.damage ?? 0, absorbed: d.entry.absorbed ?? 0 };
    }
    if (!hit) continue;
    const since = lastHitSeq;
    lastHitSeq = p.seq;
    if (!(hit.absorbed > 0)) continue;
    // Closed just before by this hit: by packet order after the holder's last damage log, within the tolerance of the hit's time.
    const closedBefore = (l: AuraInterval) => l.toSeq !== null && l.toSeq < p.seq && l.toSeq > since && l.toAt !== null && p.serverAt - l.toAt <= toleranceMs;
    const held = mine.filter((l) => l.updates[0]!.seq < p.seq && (l.toAt === null || l.toAt >= p.serverAt || closedBefore(l)));
    if (held.length === 0) throw new Error(`${p.opcode} seq ${p.seq} at ${p.serverAt}: ${hit.absorbed} absorbed on ${holder} with no absorb aura held`);
    const removed = held.filter((l) => l.toAt !== null && (Math.abs(l.toAt - p.serverAt) <= 1 || closedBefore(l))).map((l) => l.spell);
    hits.push({ seq: p.seq, serverAt: p.serverAt, ...hit, held, removed });
  }
  return hits;
}

/** Prayer of Mending's casts and their auras by rank (spell_ranks: 33076, 48112, 48113; 41635, 48110, 48111). */
const POM_AURA: Readonly<Record<number, number>> = { 33076: 41635, 48112: 48110, 48113: 48111 };
/** SAE l.7048–7049: the heal and the jump's visual cast. */
const POM_HEAL = 33110, POM_JUMP = 41637;

export interface PomLink {
  holder: string; charges: number; appliedAt: number;
  /** The 33110 heal on the holder (its log's caster as logged: the holder or the priest, U l.8152–8167). */
  heal?: { serverAt: number; heal: number; overheal: number; crit: boolean; caster: string };
  /** The 41637 go from the holder in the heal's server update, and its hit. */
  jumpTo?: string; jumpAt?: number;
  endedAt: number | null;
}
export interface PomChain { castAt: number; target: string; links: PomLink[] }

type Go = { caster: string; spell: number; hits: string[] };
type HealLog = { target: string; caster: string; spell: number; heal: number; overheal: number; crit: boolean };

/**
 * Each Prayer of Mending of `priest` from its 48113 go: the 48111 life on the go's hit, then for each 33110 heal on the holder, the
 * 41637 go from the holder in the same update and the 48111 life the priest's aura starts on its hit (SAE l.7044–7091: the holder
 * casts 41637 at the next target, l.7083, and heals itself with the priest as the original caster, l.7091). A jump whose new life
 * is not found within `toleranceMs` is an error; a chain ends at a life with no heal (expiry or removal) or a heal with no jump.
 */
export function pomChains(lives: readonly AuraInterval[], packets: readonly FoldPacket[], priest: string, toleranceMs: number): PomChain[] {
  const chains: PomChain[] = [];
  const lifeAt = (aura: number, unit: string, at: number, what: string): AuraInterval => {
    const life = lives.find((l) => l.spell === aura && l.unit === unit && l.caster === priest && Math.abs(l.fromAt - at) <= toleranceMs);
    if (!life) throw new Error(`Prayer of Mending: no ${aura} of ${priest} on ${unit} within ${toleranceMs} ms of ${what} at ${at}`);
    return life;
  };
  for (const p of packets) {
    if (p.opcode !== "SMSG_SPELL_GO") continue;
    const go = p.d as Go;
    const aura = POM_AURA[go.spell];
    if (go.caster !== priest || aura === undefined) continue;
    const target = go.hits[0];
    if (target === undefined) continue; // a missed or refused cast starts no chain
    const chain: PomChain = { castAt: p.serverAt, target, links: [] };
    let life = lifeAt(aura, target, p.serverAt, `the ${go.spell} go`);
    for (;;) {
      const link: PomLink = { holder: life.unit, charges: life.updates[0]!.stacks, appliedAt: life.fromAt, endedAt: life.toAt };
      chain.links.push(link);
      const end = (life.toAt ?? Infinity) + toleranceMs;
      const healPacket = packets.find((q) => {
        if (q.opcode !== "SMSG_SPELLHEALLOG" || q.serverAt < life.fromAt || q.serverAt > end) return false;
        const h = q.d as HealLog;
        return h.spell === POM_HEAL && h.target === life.unit && (h.caster === life.unit || h.caster === priest);
      });
      if (!healPacket) break;
      const h = healPacket.d as HealLog;
      link.heal = { serverAt: healPacket.serverAt, heal: h.heal, overheal: h.overheal, crit: h.crit, caster: h.caster };
      const jump = packets.find((q) => q.opcode === "SMSG_SPELL_GO" && Math.abs(q.serverAt - healPacket.serverAt) <= toleranceMs
        && (q.d as Go).caster === life.unit && (q.d as Go).spell === POM_JUMP);
      const next = jump ? (jump.d as Go).hits[0] : undefined;
      if (!jump || next === undefined) break;
      link.jumpTo = next; link.jumpAt = jump.serverAt;
      life = lifeAt(aura, next, jump.serverAt, `the 41637 jump from ${link.holder}`);
    }
    chains.push(chain);
  }
  return chains;
}

export interface ChannelRun { caster: string; spell: number; startAt: number; duration: number; endAt: number | null; updates: { serverAt: number; left: number }[] }
/** Each MSG_CHANNEL_START of `caster`, with its MSG_CHANNEL_UPDATEs until the one with 0 (S l.5364–5405); a new start ends an open one. */
export function channelRuns(packets: readonly FoldPacket[], caster: string): ChannelRun[] {
  const runs: ChannelRun[] = [];
  let open: ChannelRun | undefined;
  for (const p of packets) {
    if (p.opcode === "MSG_CHANNEL_START") {
      const d = p.d as { caster: string; spell: number; duration: number };
      if (d.caster !== caster) continue;
      if (open) open.endAt = p.serverAt;
      open = { caster, spell: d.spell, startAt: p.serverAt, duration: d.duration, endAt: null, updates: [] };
      runs.push(open);
    } else if (p.opcode === "MSG_CHANNEL_UPDATE") {
      const d = p.d as { caster: string; left: number };
      if (d.caster !== caster || !open) continue;
      open.updates.push({ serverAt: p.serverAt, left: d.left });
      if (d.left === 0) { open.endAt = p.serverAt; open = undefined; }
    }
  }
  return runs;
}

export interface Probe { spell: number; sentAt: number; serverAt: number; answer: "not-ready" | "accepted" }
export interface CooldownMeasure {
  spell: number; fromAt: number; from: "go" | "event"; refusedAt: number[]; acceptedAt: number | null;
  /** The server's cooldown lies in (lower, upper]: lower = the last NOT_READY's serverAt − fromAt; upper = the accepted go − fromAt. */
  lower: number; upper: number | null;
}

/** SPELL_FAILED_NOT_READY (SD l.1004). */
const NOT_READY = 67;

/**
 * The cooldown of each probed spell. It is measured from the go that started it, or from its SMSG_COOLDOWN_EVENT for
 * SPELL_ATTR0_COOLDOWN_ON_EVENT (Inner Focus, SA l.490–530). With SpellQueue on, a cast sent while the remaining cooldown is
 * within the window is held and cast when the cooldown ends (Player::CanRequestSpellCast PU l.2392–2415; ProcessSpellQueue). So
 * the accepted probe's go marks the end within one update. A probe sent earlier is refused with SPELL_FAILED_NOT_READY 67.
 * One measure per accepted probe, and one for not-ready probes after the last accepted one (acceptedAt null). The refusals are
 * the server's SMSG_CAST_FAILED packets of the spell between the start and the accepted go; without one, lower is 0.
 */
export function cooldownMeasures(packets: readonly FoldPacket[], probes: readonly Probe[], caster: string): CooldownMeasure[] {
  const measures: CooldownMeasure[] = [];
  const goes = (spell: number) => packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as Go).caster === caster && (p.d as Go).spell === spell);
  const events = (spell: number) => packets.filter((p) => p.opcode === "SMSG_COOLDOWN_EVENT"
    && (p.d as { spell: number; unit: string }).spell === spell && (p.d as { spell: number; unit: string }).unit === caster);
  const measure = (spell: number, firstProbeAt: number, accepted: Probe | undefined): CooldownMeasure => {
    const acceptedGo = accepted ? goes(spell).find((g) => g.serverAt >= accepted.serverAt) : undefined;
    const before = (p: FoldPacket) => p.serverAt < firstProbeAt && p !== acceptedGo;
    const lastGo = goes(spell).filter(before).at(-1), lastEvent = events(spell).filter(before).at(-1);
    const start = lastEvent && (!lastGo || lastEvent.serverAt >= lastGo.serverAt) ? { at: lastEvent.serverAt, from: "event" as const }
      : lastGo ? { at: lastGo.serverAt, from: "go" as const } : undefined;
    if (!start) throw new Error(`cooldown of ${spell}: no go or cooldown event of ${caster} before the probe at ${firstProbeAt}`);
    const acceptedAt = acceptedGo?.serverAt ?? null;
    const refusedAt = packets.filter((p) => p.opcode === "SMSG_CAST_FAILED" && p.serverAt > start.at && (acceptedAt === null || p.serverAt < acceptedAt)
      && (p.d as { spell: number; result: number }).spell === spell && (p.d as { spell: number; result: number }).result === NOT_READY).map((p) => p.serverAt);
    const last = refusedAt.at(-1);
    return { spell, fromAt: start.at, from: start.from, refusedAt, acceptedAt, lower: last === undefined ? 0 : last - start.at, upper: acceptedAt === null ? null : acceptedAt - start.at };
  };
  for (const spell of [...new Set(probes.map((p) => p.spell))]) {
    let pending: Probe[] = [];
    for (const probe of probes.filter((p) => p.spell === spell)) {
      pending.push(probe);
      if (probe.answer !== "accepted") continue;
      measures.push(measure(spell, pending[0]!.serverAt, probe));
      pending = [];
    }
    if (pending.length > 0) measures.push(measure(spell, pending[0]!.serverAt, undefined));
  }
  return measures;
}

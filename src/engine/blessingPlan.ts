// mod-playerbots' blessing planner (S5a3 Task 15 [Fable, 5 Dec 2026]; providers.ts BLESSING_PRIORITIES) as a pure function: the engine
// (raidBuffs.ts assignBlessings) and the tactics editor (the default it shows) share it (S5b Task 21).

import { BLESSING, BLESSING_PRIORITIES, BLESSING_SPELLS, blessingRole, RENEWED_HOPE, type BlessingCategory } from "./character/providers.ts";
import { firstRankOf, providersOf, specTalentsOf } from "./spells/data.ts";
import type { RaidMember } from "./raid.ts";
import type { RaidBuffPlan } from "./playbook.ts";
import { BLESSING_BY_NAME } from "./raidChoices.ts";
import { specKeyOf } from "./character/specs.ts";

/** A raid member as the planner sees it: its place (a unit id in a run, the raid index in the editor), name, class, role. */
export interface PlanMember { id: number; name: string; cls: string; role: string }
/** A paladin: its place, its name, the blessing spells it knows (its `blessing` provisions, providers.ts). */
export interface PlanPaladin { id: number; name: string; spells: readonly number[] }
/** One blessing given: by paladin `paladin` to member `member`; `greater` false for a small one. In cast order (the arrival order, seq). */
export interface BlessingAssignment { paladin: number; member: number; spell: number; greater: boolean }

/** The planner's inputs from a raid (the editor; a run's are its units', raidBuffs.ts): ids are the raid's indices. */
export function planInputOf(raid: readonly RaidMember[]): { members: PlanMember[]; paladins: PlanPaladin[]; renewedHope: boolean } {
  const members = raid.map((m, id) => ({ id, name: m.name, cls: m.cls, role: m.role as string }));
  const paladins = members.filter((m) => m.cls === "paladin")
    .map((m) => ({ id: m.id, name: m.name, spells: providersOf(specKeyOf(raid[m.id]!)).filter((p) => p.kind === "blessing").map((p) => p.spell) }));
  // The planner reads a priest's Renewed Hope talent (PaladinBlessingHelper.h l.25–26), which its sheet holds as a passive (raidBuffs.ts).
  const renewedHope = raid.some((m) => m.cls === "priest" && specTalentsOf(specKeyOf(m)).some((t) => RENEWED_HOPE.includes(t)));
  return { members, paladins, renewedHope };
}

/**
 * The blessings: mod-playerbots' planner [Fable, 5 Dec 2026] (providers.ts BLESSING_PRIORITIES), without its human, forced and strength
 * branches; the raid's paladins in the raid's order (PB sorts them by GUID). Per class (PaladinBlessingPlanner::PlanClass,
 * PaladinBlessingAction.cpp l.200–290; pets are not modelled):
 * - each member wants its profile's categories in order, as many as there are paladins, skipping one no paladin can cast and Sanctuary
 *   under Renewed Hope but for a paladin tank (l.236–258); each want adds its weight to the class's demand (RoleWeight);
 * - AssignClassGreaters (PaladinBlessingPlan.h l.119–245): the categories with demand that a paladin can cast, by demand (a tie to the
 *   lower category), as many as there are paladins; Sanctuary to the first paladin with its talent, Might and Wisdom to the first free one
 *   that knows them, the rest in that order;
 * - each paladin's Greater Blessing reaches the whole class (TARGET_CHECK_RAID_CLASS, Spell.cpp l.9432–9434); a member that does not
 *   want it gets the small blessing of ResolveExceptionCategory (PaladinBlessingPlan.h l.251–284) from that paladin after it: group 1010
 *   (rule 2, same caster) keeps the newer (resolveReceived). Its 10 minutes count as held while its paladin lives [I].
 * The result's order is the blessings' arrival order (seq).
 * The playbook's `plan` (S5b Task 22 [Owner: B]) overrides it: a Greater Blessing by paladin and class over the planner's (the planner's
 * exceptions then follow it), a small one by member and paladin over the planner's exception (`none`: none).
 */
export function planBlessings(members: readonly PlanMember[], paladins: readonly PlanPaladin[], renewedHope: boolean,
  plan: NonNullable<RaidBuffPlan["blessings"]> = {}): BlessingAssignment[] {
  const out: BlessingAssignment[] = [];
  if (!paladins.length) return out;
  const spellOf = (p: PlanPaladin, cat: BlessingCategory, greater: boolean): number | undefined =>
    p.spells.find((s) => firstRankOf(s) === BLESSING_SPELLS[cat][greater ? "greater" : "small"]);
  // PaladinCanCast (PaladinBlessingPlan.h l.62–72): Kings and Sanctuary by the small blessing's spell (HasSpell), Might and Wisdom by any.
  const canCast = (p: PlanPaladin, cat: BlessingCategory): boolean =>
    cat === BLESSING.KINGS || cat === BLESSING.SANCTUARY ? spellOf(p, cat, false) !== undefined : (spellOf(p, cat, true) ?? spellOf(p, cat, false)) !== undefined;
  const ALL: readonly BlessingCategory[] = [BLESSING.MIGHT, BLESSING.WISDOM, BLESSING.KINGS, BLESSING.SANCTUARY];
  const botCanCast = new Map(ALL.map((c) => [c, paladins.some((p) => canCast(p, c))]));
  for (const cls of [...new Set(members.map((u) => u.cls))]) {
    const classMembers = members.filter((u) => u.cls === cls);
    const roles = classMembers.map((u) => blessingRole(u.cls, u.role));
    const wanted = classMembers.map(() => new Set<BlessingCategory>());
    const demand = new Map<BlessingCategory, number>(ALL.map((c) => [c, 0]));
    classMembers.forEach((_, k) => {
      const list = BLESSING_PRIORITIES[roles[k]!];
      let taken = 0;
      for (const [i, cat] of list.entries()) {
        if (renewedHope && cat === BLESSING.SANCTUARY && roles[k] !== "paladinTank") continue;
        if (!botCanCast.get(cat)) continue;
        wanted[k]!.add(cat);
        demand.set(cat, demand.get(cat)! + (4 - i));
        if (++taken === paladins.length) break;
      }
    });
    // AssignClassGreaters, step 2: the categories by demand, a tie to the lower; at most one per paladin.
    const ranked = ALL.filter((c) => demand.get(c)! > 0 && botCanCast.get(c)).sort((a, b) => demand.get(b)! - demand.get(a)! || a - b).slice(0, paladins.length);
    const greaters: (BlessingCategory | 0)[] = paladins.map(() => 0);
    const claim = (cat: BlessingCategory) => {
      if (!ranked.includes(cat) || greaters.includes(cat)) return;
      const i = paladins.findIndex((p, n) => greaters[n] === 0 && canCast(p, cat));
      if (i >= 0) greaters[i] = cat;
    };
    // Step 3: Sanctuary to a talented paladin, then Might and Wisdom (the strongest: equal strengths without PB's strength branch).
    claim(BLESSING.SANCTUARY); claim(BLESSING.MIGHT); claim(BLESSING.WISDOM);
    // Step 4: the free paladins take the rest, in demand order.
    paladins.forEach((p, i) => { if (greaters[i] === 0) { const c = ranked.find((x) => !greaters.includes(x) && canCast(p, x)); if (c !== undefined) greaters[i] = c; } });
    // The playbook's Greater Blessings [Owner: B]: by paladin name and class, over the planner's. A paladin that does not know the
    // Greater one of the category is an error (the small one class-wide is not built).
    paladins.forEach((p, i) => {
      const name = plan.greater?.[p.name]?.[cls];
      if (name === undefined) return;
      const cat = BLESSING_BY_NAME[name];
      if (spellOf(p, cat, true) === undefined || !canCast(p, cat)) throw new Error(`${p.name}: Greater Blessing of ${name[0]!.toUpperCase()}${name.slice(1)} is not known`);
      greaters[i] = cat;
    });
    const covered = new Set(greaters.filter((g): g is BlessingCategory => g !== 0));
    paladins.forEach((p, i) => {
      const greater = greaters[i]!;
      if (greater === 0) return;
      const spell = spellOf(p, greater, true);
      if (spell === undefined) throw new Error(`${p.name}: the Greater Blessing of category ${greater} is not known (a small blessing class-wide is not built)`);
      for (const u of classMembers) out.push({ paladin: p.id, member: u.id, spell, greater: true });
      classMembers.forEach((u, k) => {
        // The playbook's small blessing by member and paladin [Owner: B]: over the planner's exception; `none` gives none. The Greater
        // one's own category adds nothing (the same category from the same paladin).
        const own = plan.small?.[u.name]?.[p.name];
        if (own === "none") return;
        if (own !== undefined) {
          const small = spellOf(p, BLESSING_BY_NAME[own], false);
          if (small === undefined) throw new Error(`${p.name}: the small Blessing of ${own[0]!.toUpperCase()}${own.slice(1)} is not known`);
          if (BLESSING_BY_NAME[own] !== greater) out.push({ paladin: p.id, member: u.id, spell: small, greater: false });
          return;
        }
        if (wanted[k]!.has(greater)) return;
        const want = exceptionOf(roles[k]!, wanted[k]!, covered, greaters, i, (n, c) => canCast(paladins[n]!, c));
        if (want === 0) return;
        const small = spellOf(p, want, false);
        if (small === undefined) throw new Error(`${p.name}: the small blessing of category ${want} is not known`);
        out.push({ paladin: p.id, member: u.id, spell: small, greater: false });
      });
    });
  }
  return out;
}

/** ResolveExceptionCategory (PaladinBlessingPlan.h l.251–284): the small blessing paladin `self` gives a member its Greater one is useless to. */
function exceptionOf(role: keyof typeof BLESSING_PRIORITIES, wanted: ReadonlySet<BlessingCategory>, covered: ReadonlySet<BlessingCategory>,
  greaters: readonly (BlessingCategory | 0)[], self: number, canCast: (paladin: number, cat: BlessingCategory) => boolean): BlessingCategory | 0 {
  const uncovered = BLESSING_PRIORITIES[role].filter((c) => wanted.has(c) && !covered.has(c));
  const useless = greaters.flatMap((g, i) => (g !== 0 && !wanted.has(g) ? [i] : []));
  const taken = useless.map(() => false);
  for (const want of uncovered)
    for (let j = 0; j < useless.length; j++) {
      if (taken[j] || !canCast(useless[j]!, want)) continue;
      taken[j] = true;
      if (useless[j] === self) return want;
      break;
    }
  return 0;
}

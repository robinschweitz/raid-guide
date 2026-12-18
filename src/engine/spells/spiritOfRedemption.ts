// Spirit of Redemption (the Holy Priest's talent 20711, 17 Dec 2026), from AzerothCore:
// - Unit::Kill (U l.13786–13831): a priest player holding the talent's DUMMY effect (GetAuraEffectDummy(20711), l.13791), neither holding a
//   SPIRIT_OF_REDEMPTION aura nor 27827 already (l.13794), does not die: the self-resurrection spell is kept (l.13806–13808, l.13818), the
//   auras that go at death go (RemoveAllAurasOnDeath, l.13811; combat.ts removeAllAurasOnDeath), CombatStop(false, …) takes her off every
//   threat list without interrupting her casts (l.13814–13815; combat.ts leaveThreatLists), and she casts 27827 at herself, triggered by the
//   talent (l.13821). setDeathState is not called (l.13827–13831). A priest already in the spirit dies at once.
// - 27827 (Spell.dbc, characters.json): 15 s; effect 0 HEAL of 2 (BasePoints 1 + DieSides 1) at the caster, dealt after the auras (Spell::
//   DoAllEffectOnTarget S l.2743, l.2861); effect 1 WATER_BREATHING 82 (no breath timer is built: inert); effect 2 MOD_SHAPESHIFT of
//   FORM_SPIRITOFREDEMPTION 32 (a mana form, SAE l.2060), which character/held.ts folds into her sheet's form. Its flags (0x4100,
//   SpellShapeshiftForm.dbc) make her act as shifted: CheckShapeshift (SI l.1468–1520, castable.ts) lets her cast the spells whose Stances
//   hold form 32 (her heals) and refuses the others (dispels, Power Word: Shield, Hymn of Hope …).
// - HandleShapeshiftBoosts (SAE l.1425–1428) casts the form's 27792 and 27795 at her (l.1454, l.1461) and removes them, 27792 first, when the
//   form goes (RemoveOwnedAura l.1616–1618): runner auras here, cast and removed with 27827.
// - 27792: MOD_UNATTACKABLE 93 (UNIT_FLAG_NON_ATTACKABLE, HandleModUnattackable SAE l.3076–3096; combat.ts isUnattackable: creatures hold her
//   offline and the boss modules' target lists leave her out), MOD_POWER_COST_SCHOOL_PCT 72 −100 % of holy (damage.ts powerCostOf: her holy
//   spells cost nothing), MOD_ROOT 26 (cast.ts stunOrRootHeld).
// - 27795: MOD_PACIFY 25 (castable.ts), SPIRIT_OF_REDEMPTION 176 (below), INTERRUPT_REGEN 94 (read for rage and runic power only,
//   Player::Regenerate P l.1934, l.1953: a priest's mana regenerates on).
// - HandleSpiritOfRedemption (SAE l.1887–1919) of 27795: at the apply her health 1 (SetHealth, l.1907) and 62371 cast (l.1916–1917:
//   DAMAGE_IMMUNITY 40 of every school, immunity.ts); at the removal, still alive, setDeathState(JustDied) (l.1910–1912; combat.ts kill with
//   `spiritOver`), then 62371 removed (l.1918–1919: 62371 is passive, so RemoveAllAurasOnDeath keeps it). 27827 goes at its 15 s, or with
//   her death while in the spirit (RemoveAllAurasOnDeath takes the non-passive 27827).
// - Its other readers: IsImmunedToSpell and IsImmunedToSpellEffect let a SPELL_ATTR0_NO_IMMUNITIES spell be immune to a holder (U l.920,
//   l.9835, l.9907; immunity.ts); Unit::Attack refuses her melee (U l.7154–7155; a healer has no melee victim here: MELEE_SPECS);
//   InstaKill skips her (SE l.284; no runner spell instakills a player). StopMirrorTimers and the stand state (l.1897–1904) are the client's.

import type { Aura, Unit, World } from "../types.ts";
import { kill, leaveThreatLists, removeAllAurasOnDeath, removeAuraEntry } from "../combat.ts";
import { auraHooks, castHooks, outsideScripts } from "./hooks.ts";
import { castTriggered } from "./cast.ts";
import { holdsAuraType } from "./mods.ts";
import { SPIRIT_OF_REDEMPTION as SOR } from "./scripts/casts.ts";

/** SPELL_AURA_SPIRIT_OF_REDEMPTION (SpellAuraDefines.h l.239). */
export const SPIRIT_OF_REDEMPTION_AURA = 176;

/** Unit::HasSpiritOfRedemptionAura (Unit.h l.1823): a SPIRIT_OF_REDEMPTION aura held (27795). */
export const hasSpiritOfRedemptionAura = (unit: Unit): boolean => holdsAuraType(unit, [SPIRIT_OF_REDEMPTION_AURA]);

/** Unit::Kill's Spirit of Redemption (U l.13786–13831): true when the unit became the spirit and does not die now. */
function spiritAtDeath(world: World, unit: Unit, at: number): boolean {
  if (unit.kind !== "player" || unit.cls !== "priest" || !unit.sheet?.auras.includes(SOR.talent)) return false;
  if (hasSpiritOfRedemptionAura(unit) || unit.auras.some((a) => a.spell === SOR.spell)) return false;
  // PLAYER_SELF_RES_SPELL, else GetResurrectionSpellId, kept before the auras go and set again after (l.13806–13808, l.13818): read by
  // Player::setDeathState at the real death first (P l.1104–1112; selfRes.ts reads unit.selfRes first).
  const selfRes = castHooks.selfResAtDeath?.(unit, at);
  removeAllAurasOnDeath(world, unit);
  leaveThreatLists(world, unit);
  if (selfRes !== undefined) unit.selfRes = selfRes;
  // CastSpell(victim, 27827, true, nullptr, aurEff): not a script's cast (the death can come inside one, whose casts list does not hold it).
  cast(world, unit, SOR.spell, SOR.talent, at);
  return true;
}
castHooks.spiritOfRedemption = spiritAtDeath;

const cast = (world: World, unit: Unit, id: number, by: number, at: number): void =>
  outsideScripts(() => castTriggered(world, unit, unit, id, at, { triggeredBy: by }));
const remove = (world: World, unit: Unit, id: number, at: number): void => {
  const aura = unit.auras.find((a) => a.spell === id && a.since !== undefined && a.source === unit.id);
  if (aura) removeAuraEntry(world, unit, aura, "default", at);
};

auraHooks.on((world: World, unit: Unit, aura: Aura, applied: boolean, at: number) => {
  if (unit.kind !== "player" || aura.since === undefined) return;
  // The form's boosts (HandleShapeshiftBoosts SAE l.1425–1428, l.1454, l.1461; l.1616–1618).
  if (aura.spell === SOR.spell) {
    if (applied) for (const id of SOR.form) cast(world, unit, id, SOR.spell, at);
    else for (const id of SOR.form) remove(world, unit, id, at);
    return;
  }
  // HandleSpiritOfRedemption (SAE l.1887–1919).
  if (aura.spell !== SOR.form[1]) return;
  if (applied) {
    unit.hp = 1;
    cast(world, unit, SOR.immunity, SOR.form[1], at);
    return;
  }
  if (unit.alive) kill(world, unit, undefined, { spiritOver: true });
  remove(world, unit, SOR.immunity, at);
});

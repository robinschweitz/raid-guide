// The human's pet in the HUD as data (18 Dec 2026; S8c2's pet frame and pet bar, docs/superpowers/specs/2026-12-07-hunter-s8-design.md): the
// pet frame's numbers and the pet bar's buttons for any pet of Player::GetPet (pet.ts petOf: the hunter's wolf, the warlock's Felhunter, and
// every later pet kind), from the engine's pet state (petAI.ts). Pure: the HUD (Hud.ts) draws it, the inputs (inputs.ts) send its presses,
// the tests read it.
//
// The client's pet bar (Interface\FrameXML\PetActionBarFrame.lua, read as data 18 Dec 2026): NUM_PET_ACTION_SLOTS 10 (l.4), each button
// drawn by PetActionBar_Update (l.102–150) from GetPetActionInfo (0x5d4ec0): a command's or react state's name and texture are globals
// (`isToken`: PET_ACTION_<command> and PET_MODE_<state> from GlobalStrings.lua, PET_<name>_TEXTURE from PetActionBarFrame.lua l.6–12), the
// active one checked (the attack command flashing), an autocastable spell with the AutoCastable corners (l.135–139), an autocast one with
// the shine (l.140–144). A left click is CastPetAction, any other TogglePetAutocast (PetActionButton_OnClick l.287–293).

import type { Unit, World } from "../engine/types.ts";
import { petOf } from "../engine/pet.ts";
import { casterState } from "../engine/spells/state.ts";
import { casterView } from "../engine/spells/view.ts";
import { POWER, spellInfo, type PetData } from "../engine/spells/data.ts";
import { petKindOf } from "../engine/character/petSheet.ts";
import { clientRangeRefusal } from "../engine/clientInput.ts";
import { autocastBuilt, isAutocastable, petAutocasts, petCastBuilt, petCommandAttack, petCommandOf, petReactBuilt, petReactOf, petSpellsOf, type PetOrder, type PetReact } from "../engine/petAI.ts";
import { buttonState } from "./actionBar.ts";

/** A pet bar button: a command (ACT_COMMAND), one of the pet's spells, or a react state (ACT_REACTION). */
export type PetButton = { kind: "command"; command: PetOrder } | { kind: "spell"; spell: number } | { kind: "react"; react: PetReact };

/**
 * The pet bar's buttons for a pet kind's data, in CharmInfo::InitPetActionBar's order (CharmInfo.cpp l.52–65): the first three the commands
 * COMMAND_ATTACK, COMMAND_FOLLOW, COMMAND_STAY (2 − i, l.54–56), then the spells, then the react states REACT_AGGRESSIVE, REACT_DEFENSIVE,
 * REACT_PASSIVE (2 − i, l.62–64). The client holds four spell slots (ACTION_BAR_INDEX_PET_SPELL_START 3 to _END 7, CharmInfo.h l.53–56), filled
 * by CharmInfo::AddSpellToActionBar in learning order and then by the player's dragging from the pet's spellbook; ours [I]: every spell the pet
 * knows that is not passive (petAI.ts petSpellsOf: its level-up spells, then its talents), as the human's own bar holds his full kit, less
 * those whose cast the runner does not build (petCastBuilt: the wolf's Cower and Growl, the Felhunter's Fel Intelligence, 18 Dec 2026;
 * docs/GAPS.md).
 */
export function petButtonsOf(data: PetData): PetButton[] {
  return [
    { kind: "command", command: "attack" }, { kind: "command", command: "follow" }, { kind: "command", command: "stay" },
    ...petSpellsOf(data).filter(petCastBuilt).map((spell): PetButton => ({ kind: "spell", spell })),
    { kind: "react", react: "aggressive" }, { kind: "react", react: "defensive" }, { kind: "react", react: "passive" },
  ];
}

/** The pet bar of the human `me`: his live pet's buttons (petButtonsOf), or null without one (the client hides the bar, PetActionBar_OnEvent). */
export function petBarOf(world: World, me: Unit): PetButton[] | null {
  const pet = petOf(world, me);
  return pet && casterState(pet) ? petButtonsOf(petKindOf(pet)) : null;
}

/** The GlobalStrings key of a button's name: PET_ACTION_ATTACK, _FOLLOW, _WAIT (stay), PET_MODE_AGGRESSIVE, _DEFENSIVE, _PASSIVE (0xa1a8c0, 0xa1a860). */
export const PET_NAME_KEY: Readonly<Record<PetOrder | PetReact, string>> = {
  attack: "PET_ACTION_ATTACK", follow: "PET_ACTION_FOLLOW", stay: "PET_ACTION_WAIT",
  aggressive: "PET_MODE_AGGRESSIVE", defensive: "PET_MODE_DEFENSIVE", passive: "PET_MODE_PASSIVE",
};
/** The global naming a command's or react state's icon (PetActionBarFrame.lua l.6–11): PET_<name>_TEXTURE, the stay command's WAIT. */
export const PET_TEXTURE_KEY: Readonly<Record<PetOrder | PetReact, string>> = {
  attack: "PET_ATTACK_TEXTURE", follow: "PET_FOLLOW_TEXTURE", stay: "PET_WAIT_TEXTURE",
  aggressive: "PET_AGGRESSIVE_TEXTURE", defensive: "PET_DEFENSIVE_TEXTURE", passive: "PET_PASSIVE_TEXTURE",
};

/**
 * A pet button's look: the spell's sweep, dim and far as the human's own bar shows them (actionBar.ts buttonState, from the pet's own view at
 * the owner's selection); `checked` the active command or react state (GetPetActionInfo's isActive; the attack command's while the pet attacks
 * on command, CharmInfo::IsCommandAttack: our reading of IsPetAttackActive 0xc234dc, which the client sets at its attack order and clears at
 * PetStopAttack and a new pet), `flash` the attack command's (PetActionButton_StartFlash); `autocastAllowed` a spell whose autocast the
 * engine builds (petAI.ts autocastBuilt: SpellInfo::IsAutocastable and the runner's checks), `autocast` one the pet autocasts (petAutocasts:
 * m_autospells, from PET_KINDS autocastOff until the human toggles it); `unusable` a react state the engine does not build for the pet
 * (petReactBuilt: an aggressive wolf).
 */
export interface PetButtonState { left: number; total: number; unusable: boolean; far: boolean; checked: boolean; flash: boolean; autocastAllowed: boolean; autocast: boolean }

/** The pet bar's looks (PetButtonState) for `buttons`, from `me`'s live pet; every button idle without one. */
export function petButtonStates(world: World, me: Unit, buttons: readonly PetButton[], at: number): PetButtonState[] {
  const pet = petOf(world, me);
  const idle: PetButtonState = { left: 0, total: 0, unusable: true, far: false, checked: false, flash: false, autocastAllowed: false, autocast: false };
  if (!pet || !casterState(pet)) return buttons.map(() => idle);
  const target = me.target ?? null;
  const spells = buttons.flatMap((b) => (b.kind === "spell" ? [b.spell] : []));
  const view = spells.length ? casterView(world, pet, target, at, spells) : null;
  return buttons.map((b) => {
    const base = { left: 0, total: 0, unusable: false, far: false, checked: false, flash: false, autocastAllowed: false, autocast: false };
    if (b.kind === "command") {
      const attacking = b.command === "attack" && petCommandAttack(pet) && casterState(pet)!.melee.target !== null;
      return { ...base, checked: b.command === "attack" ? attacking : petCommandOf(pet) === b.command, flash: attacking };
    }
    if (b.kind === "react") return { ...base, checked: petReactOf(pet) === b.react, unusable: !petReactBuilt(pet, b.react) };
    const state = buttonState(view!, b.spell);
    const far = target !== null && clientRangeRefusal(world, pet, spellInfo(b.spell), target) !== null;
    const allowed = isAutocastable(b.spell) && autocastBuilt(b.spell);
    return { ...base, left: state.left, total: state.total, unusable: state.unusable, far, autocastAllowed: allowed, autocast: petAutocasts(pet, b.spell) };
  });
}

/**
 * The pet frame (PetFrame.xml l.4–14: a 128 × 53 SecureUnitButton of the unit "pet", under the player frame at TOPLEFT +80, −60; PetFrame.lua
 * l.39–60: shown while UnitIsVisible("pet")): its family (CreatureFamily.dbc, whose name and icon the HUD shows; a pet without a family, the Water
 * Elemental, by its creature's name), health, and power with its
 * type (UnitFrame_Initialize's mana bar: PowerBarColor by UnitPowerType: a hunter's pet's focus, a demon's mana, a ghoul's energy). Null when
 * the human has no live pet: the frame hides, a dead pet's too (ours: the client keeps a dead hunter pet's frame until it despawns).
 */
export interface PetFrameView { unit: number; entry: number | undefined; family: number; hp: number; maxHp: number; power: number; maxPower: number; powerType: number }
export function petFrameOf(world: World, me: Unit): PetFrameView | null {
  const pet = petOf(world, me);
  if (!pet) return null;
  const state = casterState(pet);
  return {
    unit: pet.id, entry: petKindOf(pet).entry, family: petKindOf(pet).family, hp: pet.hp, maxHp: pet.maxHp,
    power: state ? pet.power ?? 0 : 0, maxPower: state ? pet.maxPower ?? 0 : 0, powerType: state?.powerType ?? POWER.MANA,
  };
}

/** The command and react textures, PET_<name>_TEXTURE, from Interface\FrameXML\PetActionBarFrame.lua (l.6–12) read as data. */
export async function loadPetTextures(read: (path: string) => Promise<Uint8Array | undefined>, parse: (source: string) => Map<string, string>): Promise<ReadonlyMap<string, string>> {
  const bytes = await read("Interface\\FrameXML\\PetActionBarFrame.lua");
  if (!bytes) throw new Error("The client has no Interface\\FrameXML\\PetActionBarFrame.lua");
  const all = parse(new TextDecoder("utf-8").decode(bytes));
  const textures = new Map([...all].filter(([key]) => Object.values(PET_TEXTURE_KEY).includes(key)));
  const missing = Object.values(PET_TEXTURE_KEY).filter((key) => !textures.has(key));
  if (missing.length) throw new Error(`PetActionBarFrame.lua has no ${missing.join(", ")}`);
  return textures;
}

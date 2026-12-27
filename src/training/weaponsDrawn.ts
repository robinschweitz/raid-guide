// Which weapons a unit holds in its hands, as the client that watches it decides (UNIT_FIELD_BYTES_2's first byte: 0 stowed, 1 the melee
// weapons, 2 the ranged one). A white swing draws the melee weapons (Wow.exe 0x756800, SMSG_ATTACKERSTATEUPDATE calls 0x736d30 with 1), the
// start or the go of a spell with Attributes 0x2 the ranged weapon (0x7fa2e0 and 0x73b140, with 2). Other spells leave them where they are: a
// caster's staff stays on its back. They stay drawn until the attempt is over. All these calls draw at once (0x736d30's second argument 1): the
// sheathing animation, and with it the sound of its $SHL/$SHR event (0x732500 → 0x4d07b0), is for the server's sheath state and the player's key alone.

import { AUTO_ATTACK } from "../engine/spells/melee.ts";
import type { StreamEvent } from "../engine/stream.ts";

export const SHEATH = { stowed: 0, melee: 1, ranged: 2 } as const;
/** Spell.dbc Attributes: it uses the ranged weapon. */
const USES_RANGED = 0x2;

interface Hands { swung: number; spells: Map<number, number> }

export class WeaponsDrawn {
  readonly #ranged: (spell: number) => boolean;
  #events: readonly StreamEvent[] | undefined;
  #read = 0;
  readonly #units = new Map<number, Hands>();

  /** `attributes` gives a spell's Attributes once its record is there. */
  constructor(attributes: (spell: number) => number | undefined) {
    this.#ranged = (spell) => ((attributes(spell) ?? 0) & USES_RANGED) !== 0;
  }

  /** Takes a run up to before event `to`; a step back or another run is read from its beginning. */
  read(events: readonly StreamEvent[], to: number): void {
    if (events !== this.#events || to < this.#read) {
      this.#units.clear();
      this.#read = 0;
      this.#events = events;
    }
    for (; this.#read < to; this.#read++) {
      const e = events[this.#read]!;
      if ((e.e === "damage" || e.e === "miss") && (e.spell === AUTO_ATTACK || e.spell === 0) && e.source !== e.unit) this.#of(e.source).swung = this.#read;
      else if (e.e === "cast" || e.e === "spell") this.#of(e.unit).spells.set(e.spell, this.#read);
    }
  }

  #of(unit: number): Hands {
    let hands = this.#units.get(unit);
    if (!hands) this.#units.set(unit, hands = { swung: -1, spells: new Map() });
    return hands;
  }

  /** What a unit last drew; undefined: nothing yet. */
  of(unit: number): number | undefined {
    const hands = this.#units.get(unit);
    if (!hands) return undefined;
    let shot = -1;
    for (const [spell, at] of hands.spells) if (at > shot && this.#ranged(spell)) shot = at;
    return shot > hands.swung ? SHEATH.ranged : hands.swung >= 0 ? SHEATH.melee : undefined;
  }
}

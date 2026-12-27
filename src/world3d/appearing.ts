// How a creature comes into sight and leaves it, as the client draws it.
//
// - Made anew (UPDATETYPE_CREATE_OBJECT2: the unit's state 10, Wow.exe 0x73fcc0 at 0x740068), a unit whose model has the animation Birth
//   (127) plays it once (0x716fd0), at full opacity from the start (0x7400e0). In the animation chain it comes right after death and before
//   walking, fighting and the stand states (0x724500).
// - Any other fades in: its opacity rises evenly over 1000 ms (0x744a50 passes 0x3e8 to 0x744030; the ramp 0x71ac30).
//   So does a game object (0x712f30 calls 0x744a50; its kind's say at 0x70b9e0 is yes but for a kind without a model, 0x712510).
// - Removed, it is drawn on for 2000 ms where it was, its animation going on (0x743d50 hands it to 0x783630; the loop 0x782f20): with
//   f = (1 - ms * 0.0005) * its opacity, it is drawn at (3 - 2f) f^2.
//
// Which creatures come as made anew is the server's: TrinityCore sends CREATE_OBJECT2 for each that is added to the map in sight
// (Object::m_isNewObject); AzerothCore (Object.cpp l.192-232) only for a player's own pet and some objects. The views take the first.

/** AnimationData.dbc's Birth. */
export const BIRTH = 127;
export const FADE_IN = 1000, FADE_OUT = 2000;

/** The opacity (0 to 1) of a unit without a Birth animation, `age` ms after it came. */
export const fadeIn = (age: number): number => Math.max(0, Math.min(1, age / FADE_IN));

/** The opacity of a unit removed `ms` ago that had `opacity` then. */
export function fadeOut(ms: number, opacity = 1): number {
  const f = Math.max(0, Math.min(1, (1 - ms / FADE_OUT) * opacity));
  return (3 - 2 * f) * f * f;
}

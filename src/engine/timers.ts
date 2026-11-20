// AzerothCore's EventMap (src/common/Utilities/EventMap.h) on world time: ScheduleEvent with a range
// (urand between min and max), Repeat (the same as scheduling again from now), CancelEvent,
// GetTimeUntilEvent and ExecuteEvent (the earliest due event first; events due together in the order
// they were scheduled, as its std::multimap keeps them).

import { range, type Rng } from "./rng.ts";

export interface Timer { id: number; at: number }

export function schedule(timers: Timer[], rng: Rng, now: number, id: number, min: number, max = min): void {
  const at = now + (max > min ? range(rng, min, max) : min);
  let i = timers.length;
  while (i > 0 && timers[i - 1]!.at > at) i--;
  timers.splice(i, 0, { id, at });
}

export function cancel(timers: Timer[], id: number): void {
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i]!.id === id) timers.splice(i, 1);
}

/** The earliest event due by `now` (removed), or null. */
export function due(timers: Timer[], now: number): number | null {
  if (!timers.length || timers[0]!.at > now) return null;
  return timers.shift()!.id;
}

/** Milliseconds until event `id` (negative when overdue), or null when it is not scheduled. */
export function timeUntil(timers: Timer[], now: number, id: number): number | null {
  const timer = timers.find((each) => each.id === id);
  return timer ? timer.at - now : null;
}

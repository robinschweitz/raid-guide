// Who hangs on whom in the views: the seat a rider has on his vehicle, out of the client's Vehicle.dbc and VehicleSeat.dbc, as the 1:1 client
// took it (UnitRenderer.seat; Wow.exe 0x74a7f0, 0x7490f0). The rider's facing on the seat is 0: AzerothCore gives a passenger the seat's
// SeatOrientationOffset (Vehicle.cpp l.427), and vehicle_seat_addon has no row for the seats used here.

import type { WorldTables } from "../data/WorldTables.ts";
import type { Seat } from "../world3d/UnitRenderer.ts";
import { GUID_BASE } from "./unitObject.ts";

/** The seat of unit `rider`, who is in the first seat of unit `on`, a vehicle of this Vehicle.dbc id. */
export function firstSeat(tables: Pick<WorldTables, "vehicle" | "vehicleSeat">, on: number, vehicle: number): Seat {
  const id = tables.vehicle(vehicle)?.seats[0], row = id ? tables.vehicleSeat(id) : undefined;
  if (!row) throw new Error(`vehicle ${vehicle} has no first seat in the client's data`);
  return {
    vehicle: GUID_BASE + BigInt(on), attachment: row.attachment, offset: row.offset, yaw: row.yaw, pitch: row.pitch, roll: row.roll,
    passengerAttachment: row.passengerAttachment, facing: 0, rideAnimation: (row.flags & 0x2) !== 0 ? row.rideAnimation : undefined,
    // VEHICLE_SEAT_FLAG_HIDE_PASSENGER (AzerothCore DBCEnums.h l.453): a gunship's cannon, the abomination.
    hidden: (row.flags & 0x200) !== 0,
  };
}

import { useEffect, useState } from "react";
import type { ScheduleFeed } from "@core/home-schedule";

export type Shifts = NonNullable<ScheduleFeed["shifts"]>;

/** The shifts, loaded again whenever `refreshKey` changes. A failed load shows none. */
export function useShifts(refreshKey: unknown): Shifts {
  const [shifts, setShifts] = useState<Shifts>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/shifts")
      .then((response) => (response.ok ? (response.json() as Promise<{ shifts: Shifts }>) : null))
      .then((body) => {
        if (live) setShifts(body ? body.shifts : []);
      })
      .catch(() => {
        if (live) setShifts([]);
      });
    return () => {
      live = false;
    };
  }, [refreshKey]);
  return shifts;
}

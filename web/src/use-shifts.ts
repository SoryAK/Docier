import { useEffect, useState } from "react";
import type { ScheduleFeed } from "@core/home-schedule";

export type Shifts = NonNullable<ScheduleFeed["shifts"]>;

/**
 * The shifts, loaded again whenever `refreshKey` changes. A failed load shows none, unless
 * `scope` (the job they're read for) is the one the shifts already shown were read for: a
 * refresh of the same job that fails keeps them, while a failed read for another job never
 * shows the shifts read before it.
 */
export function useShifts(refreshKey: unknown, scope?: string): Shifts {
  const [loaded, setLoaded] = useState<{ scope: string | undefined; shifts: Shifts }>({ scope: undefined, shifts: [] });
  useEffect(() => {
    let live = true;
    const failed = () =>
      setLoaded((current) => (scope !== undefined && current.scope === scope ? current : { scope, shifts: [] }));
    fetch("/api/shifts")
      .then((response) => (response.ok ? (response.json() as Promise<{ shifts: Shifts }>) : null))
      .then((body) => {
        if (!live) return;
        if (body) setLoaded({ scope, shifts: body.shifts });
        else failed();
      })
      .catch(() => {
        if (live) failed();
      });
    return () => {
      live = false;
    };
  }, [refreshKey, scope]);
  return loaded.shifts;
}

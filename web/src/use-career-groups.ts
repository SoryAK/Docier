import { useEffect, useState } from "react";
import { careerGroupsInUse } from "@core/career-groups";
import type { WorkMapRole } from "@core/work-map";

/**
 * The groups the occupant already uses, to offer in a Group field. Empty until loaded.
 * Loads each time `active` turns true, so a form that stays mounted (opened and closed again) sees groups saved since.
 */
export function useCareerGroups(active = true): string[] {
  const [groups, setGroups] = useState<string[]>([]);
  useEffect(() => {
    if (!active) return;
    let cancel = false;
    void fetch("/api/work-map")
      .then((response) => (response.ok ? (response.json() as Promise<{ roles: WorkMapRole[] }>) : null))
      .then((body) => {
        if (!cancel && body) setGroups(careerGroupsInUse(body.roles));
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [active]);
  return groups;
}

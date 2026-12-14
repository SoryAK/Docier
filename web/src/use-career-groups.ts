import { useEffect, useState } from "react";
import { careerGroupsInUse } from "@core/career-groups";
import type { WorkMapRole } from "@core/work-map";

/** The groups the occupant already uses, to offer in a Group field. Empty until loaded. */
export function useCareerGroups(): string[] {
  const [groups, setGroups] = useState<string[]>([]);
  useEffect(() => {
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
  }, []);
  return groups;
}

import { useMemo, useState } from "react";
import type { CareerHistorySectionKey } from "@core/career-history";
import { defaultInspectorRoleId, laneKeyOf, workspaceTimeline } from "@core/home-workspace";
import { homeNextSteps, unknownPlaceKey } from "@core/home-next-steps";
import type { MapSettings } from "@core/map-settings";
import type { RoleSearchTarget } from "@core/role-search";
import type { WorkMapRole } from "@core/work-map";
import { RoleInspector } from "./RoleInspector";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceSteps } from "./WorkspaceSteps";
import { WorkspaceTimeline } from "./WorkspaceTimeline";
import "./home-workspace.css";

/** Home with roles in it: the role you're in, your timeline by group, what to add next, and the role you pick. */
export function HomeWorkspace({
  roles,
  now,
  settings,
  onStart,
  onOpenRole,
  onOpenMap,
  onPlaced,
}: {
  roles: WorkMapRole[];
  now: Date;
  settings: MapSettings | null;
  onStart: (action: CareerHistorySectionKey | "import") => void;
  onOpenRole: (id: string, target?: RoleSearchTarget) => void;
  onOpenMap: () => void;
  /** After the place lookup, with the ids of the roles whose written place wasn't found. */
  onPlaced: (unknown: string[]) => void;
}) {
  // Home's own pick: it never moves Career History's focus, and starts over on reload.
  const [picked, setPicked] = useState<string | null>(null);
  const [unknownPlaces, setUnknownPlaces] = useState<string[]>([]);
  const selected = roles.find((role) => role.id === picked) ?? roles.find((role) => role.id === defaultInspectorRoleId(roles)) ?? null;
  const steps = useMemo(() => homeNextSteps(roles, unknownPlaces), [roles, unknownPlaces]);
  const laneLabel = useMemo(() => {
    if (!selected) return "";
    const { allLanes } = workspaceTimeline(roles, { now, range: "all" });
    const lane = allLanes.find((item) => item.key === laneKeyOf(selected));
    // A role without dates has no lane drawn; it still names its group.
    return lane?.label ?? (selected.careerGroup.trim() || (selected.kind === "school" ? "School" : "Work"));
  }, [roles, now, selected]);

  return (
    <div className="home-workspace">
      <h1 className="sr-only">Home</h1>
      <WorkspaceHeader roles={roles} now={now} onStart={onStart} onOpenRole={(id) => onOpenRole(id)} />
      <div className="home-ws-body">
        <div className="home-ws-main">
          <WorkspaceTimeline roles={roles} now={now} selectedId={selected?.id ?? null} onSelect={setPicked} />
          <WorkspaceSteps
            steps={steps}
            onSelect={(id) => onOpenRole(id)}
            onPlaced={(unknown) => {
              setUnknownPlaces(roles.filter((role) => unknown.includes(role.id)).map(unknownPlaceKey));
              onPlaced(unknown);
            }}
          />
        </div>
        {selected ? (
          <RoleInspector
            role={selected}
            laneLabel={laneLabel}
            settings={settings}
            onOpen={(target) => onOpenRole(selected.id, target)}
            onOpenMap={onOpenMap}
          />
        ) : null}
      </div>
    </div>
  );
}

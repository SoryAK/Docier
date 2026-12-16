import { useMemo, useState } from "react";
import type { CareerHistorySectionKey } from "@core/career-history";
import { defaultInspectorRoleId, laneLabelOf } from "@core/home-workspace";
import { homeNextSteps, unknownPlaceKey } from "@core/home-next-steps";
import type { MapSettings } from "@core/map-settings";
import type { RoleSearchTarget } from "@core/role-search";
import type { WorkMapRole } from "@core/work-map";
import { isHiddenArea } from "@core/release-areas";
import { RoleInspector } from "./RoleInspector";
import { ScheduleCard } from "./ScheduleCard";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { WorkspaceSteps } from "./WorkspaceSteps";
import { WorkspaceTimeline } from "./WorkspaceTimeline";
import "./home-workspace.css";

/** Whether the role panel is folded, kept on this computer. */
const FOLDED_KEY = "docier:home-role-folded";

function readFolded(): boolean {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeFolded(folded: boolean) {
  try {
    if (folded) window.localStorage.setItem(FOLDED_KEY, "1");
    else window.localStorage.removeItem(FOLDED_KEY);
  } catch {
    // Storage can be unavailable; the fold then lasts only while Home is open.
  }
}

/** Home with roles in it: the role you're in, your timeline by group, what to add next, and the role you pick. */
export function HomeWorkspace({
  roles,
  now,
  refreshKey,
  settings,
  onStart,
  onSelectRole,
  onOpenRole,
  onOpenMap,
  onPlaced,
  picked,
  onPick,
  unknownPlaces,
  onUnknownPlaces,
}: {
  roles: WorkMapRole[];
  now: Date;
  /** Changes when Home comes back into view; the schedule reloads. */
  refreshKey?: number;
  settings: MapSettings | null;
  onStart: (action: CareerHistorySectionKey | "import") => void;
  /** Opens a role in Career History, as any pick of a role does. */
  onSelectRole: (id: string) => void;
  /** Opens a role in Career History at a section. Used by the panel and the header. */
  onOpenRole: (id: string, target?: RoleSearchTarget) => void;
  onOpenMap: () => void;
  /** After the place lookup, with the ids of the roles whose written place wasn't found. */
  onPlaced: (unknown: string[]) => void;
  /** Home's own pick of a role. Kept by the page above, so the map and a role page don't clear it; it starts over on reload. */
  picked: string | null;
  onPick: (id: string) => void;
  /** Places a lookup didn't find, as `unknownPlaceKey` gives them. Kept above for the same reason. */
  unknownPlaces: string[];
  onUnknownPlaces: (keys: string[]) => void;
}) {
  const [folded, setFolded] = useState(readFolded);
  const selected = roles.find((role) => role.id === picked) ?? roles.find((role) => role.id === defaultInspectorRoleId(roles)) ?? null;
  const steps = useMemo(() => homeNextSteps(roles, unknownPlaces), [roles, unknownPlaces]);
  const laneLabel = useMemo(() => (selected ? laneLabelOf(roles, selected) : ""), [roles, selected]);

  function fold(next: boolean) {
    setFolded(next);
    writeFolded(next);
  }

  return (
    <div className="home-workspace">
      <WorkspaceHeader roles={roles} now={now} onStart={onStart} />
      <div className="home-ws-body">
        <div className="home-ws-main">
          <WorkspaceTimeline roles={roles} now={now} selectedId={selected?.id ?? null} onSelect={(id) => {
              onPick(id);
              fold(false);
            }}
          />
          <WorkspaceSteps
            steps={steps}
            onSelect={onSelectRole}
            onPlaced={(unknown) => {
              onUnknownPlaces(roles.filter((role) => unknown.includes(role.id)).map(unknownPlaceKey));
              onPlaced(unknown);
            }}
          />
        </div>
        <div className="home-ws-side">
          <ScheduleCard
            today={now}
            refreshKey={refreshKey}
            canAddApplicationItems={!isHiddenArea("opportunities")}
            onOpenOpportunities={() => {
              window.location.hash = "#opportunities";
            }}
            onSetUpShifts={(id) => onOpenRole(id, { settings: "shifts" })}
          />
          {selected ? (
            <RoleInspector
              role={selected}
              laneLabel={laneLabel}
              settings={settings}
              onOpen={(target) => onOpenRole(selected.id, target)}
              onOpenMap={onOpenMap}
              folded={folded}
              onFold={fold}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

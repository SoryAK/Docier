import { useMemo, useState } from "react";
import {
  homeNextSteps,
  setAsideSteps,
  unknownPlaceKey,
  type HomeNextStepKind,
  type HomeStepSetAside,
} from "@core/home-next-steps";
import type { RoleSearchTarget } from "@core/role-search";
import type { WorkMapRole } from "@core/work-map";
import { isHiddenArea } from "@core/release-areas";
import { ActivityCard } from "./ActivityCard";
import { ScheduleCard } from "./ScheduleCard";
import { WorkspaceSteps } from "./WorkspaceSteps";
import { WorkspaceTimeline } from "./WorkspaceTimeline";
import "./home-workspace.css";

/** The local calendar date as YYYY-MM-DD. */
function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Home with roles in it: the role you're in, your timeline by group, what to add next, and the role you pick. */
export function HomeWorkspace({
  roles,
  now,
  refreshKey,
  setAsides,
  onReloadSetAsides,
  onSelectRole,
  onOpenRole,
  onPlaced,
  onRolesChanged,
  unknownPlaces,
  onUnknownPlaces,
}: {
  roles: WorkMapRole[];
  now: Date;
  /** Changes when Home comes back into view; the schedule reloads. */
  refreshKey?: number;
  /** The set-aside next steps; null until they have loaded, and the steps card waits for them. */
  setAsides: HomeStepSetAside[] | null;
  /** Reads the set-aside steps again; `change` is what was just saved, applied if the read fails. */
  onReloadSetAsides: (change: (list: HomeStepSetAside[]) => HomeStepSetAside[]) => Promise<void>;
  /** Opens a role in Career History, as any pick of a role does. */
  onSelectRole: (id: string) => void;
  /** Opens a role in Career History at a section, or with an entry of its History open. */
  onOpenRole: (id: string, target?: RoleSearchTarget) => void;
  /** After the place lookup, with the ids of the roles whose written place wasn't found. */
  onPlaced: (unknown: string[]) => void;
  /** After a role was saved from a next step, so Home reloads its roles. */
  onRolesChanged: () => void;
  /** Places a lookup didn't find, as `unknownPlaceKey` gives them. Kept above, so a role page doesn't clear them. */
  unknownPlaces: string[];
  onUnknownPlaces: (keys: string[]) => void;
}) {
  // Counts shifts saved on the Schedule card, so Activity loads them again.
  const [shiftSaves, setShiftSaves] = useState(0);
  const today = localIsoDate(now);
  const steps = useMemo(() => homeNextSteps(roles, unknownPlaces, setAsides ?? [], today), [roles, unknownPlaces, setAsides, today]);
  const asideSteps = useMemo(() => setAsideSteps(roles, unknownPlaces, setAsides ?? [], today), [roles, unknownPlaces, setAsides, today]);

  /** Whether the step was set aside; the list reloads only when it was. */
  async function setAside(kind: HomeNextStepKind, until: string | null): Promise<boolean> {
    const response = await fetch(`/api/home-step-set-asides/${kind}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ until }),
    }).catch(() => null);
    if (!response?.ok) return false;
    await onReloadSetAsides((list) => [...list.filter((item) => item.kind !== kind), { kind, until }]);
    return true;
  }

  /** Whether the step came back; the list reloads only when it did. */
  async function bringBack(kind: HomeNextStepKind): Promise<boolean> {
    const response = await fetch(`/api/home-step-set-asides/${kind}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) return false;
    await onReloadSetAsides((list) => list.filter((item) => item.kind !== kind));
    return true;
  }

  return (
    <div className="home-workspace">
      {/* The page has no title row; its name is still there for screen readers. */}
      <h1 className="sr-only">Home</h1>
      <div className="home-ws-body">
        <div className="home-ws-main">
          {/* Picking a job on the timeline opens its page, as on Career History. */}
          <WorkspaceTimeline roles={roles} now={now} selectedId={null} onSelect={onSelectRole} />
          <WorkspaceSteps
            steps={setAsides === null ? [] : steps}
            roles={roles}
            onRolesChanged={onRolesChanged}
            setAside={setAsides === null ? [] : asideSteps}
            onSetAside={setAside}
            onBringBack={bringBack}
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
            onShiftsChanged={() => setShiftSaves((count) => count + 1)}
          />
          <ActivityCard roles={roles} now={now} refreshKey={`${refreshKey ?? 0}:${shiftSaves}`} onOpen={onOpenRole} />
        </div>
      </div>
    </div>
  );
}

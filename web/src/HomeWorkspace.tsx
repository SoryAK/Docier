import { useMemo, useState } from "react";
import { defaultInspectorRoleId, laneLabelOf } from "@core/home-workspace";
import {
  homeNextSteps,
  setAsideSteps,
  unknownPlaceKey,
  type HomeNextStepKind,
  type HomeStepSetAside,
} from "@core/home-next-steps";
import type { MapSettings } from "@core/map-settings";
import type { RoleSearchTarget } from "@core/role-search";
import type { WorkMapRole } from "@core/work-map";
import { isHiddenArea } from "@core/release-areas";
import { ActivityCard } from "./ActivityCard";
import { RoleInspector } from "./RoleInspector";
import { ScheduleCard } from "./ScheduleCard";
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
  settings,
  setAsides,
  onReloadSetAsides,
  onSelectRole,
  onOpenRole,
  onOpenMap,
  onPlaced,
  onRolesChanged,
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
  /** The set-aside next steps; null until they have loaded, and the steps card waits for them. */
  setAsides: HomeStepSetAside[] | null;
  /** Reads the set-aside steps again; `change` is what was just saved, applied if the read fails. */
  onReloadSetAsides: (change: (list: HomeStepSetAside[]) => HomeStepSetAside[]) => Promise<void>;
  /** Opens a role in Career History, as any pick of a role does. */
  onSelectRole: (id: string) => void;
  /** Opens a role in Career History at a section. Used by the panel and the header. */
  onOpenRole: (id: string, target?: RoleSearchTarget) => void;
  onOpenMap: () => void;
  /** After the place lookup, with the ids of the roles whose written place wasn't found. */
  onPlaced: (unknown: string[]) => void;
  /** After a role was saved from a next step, so Home reloads its roles. */
  onRolesChanged: () => void;
  /** Home's own pick of a role. Kept by the page above, so the map and a role page don't clear it; it starts over on reload. */
  picked: string | null;
  onPick: (id: string) => void;
  /** Places a lookup didn't find, as `unknownPlaceKey` gives them. Kept above for the same reason. */
  unknownPlaces: string[];
  onUnknownPlaces: (keys: string[]) => void;
}) {
  const [folded, setFolded] = useState(readFolded);
  const selected = roles.find((role) => role.id === picked) ?? roles.find((role) => role.id === defaultInspectorRoleId(roles)) ?? null;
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
  const laneLabel = useMemo(() => (selected ? laneLabelOf(roles, selected) : ""), [roles, selected]);

  function fold(next: boolean) {
    setFolded(next);
    writeFolded(next);
  }

  return (
    <div className="home-workspace">
      {/* The page has no title row; its name is still there for screen readers. */}
      <h1 className="sr-only">Home</h1>
      <div className="home-ws-body">
        <div className="home-ws-main">
          <WorkspaceTimeline roles={roles} now={now} selectedId={selected?.id ?? null} onSelect={(id) => {
              onPick(id);
              fold(false);
            }}
          />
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
          />
          <ActivityCard roles={roles} now={now} onOpen={(id, entry) => onOpenRole(id, entry ? { history: entry } : undefined)} />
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

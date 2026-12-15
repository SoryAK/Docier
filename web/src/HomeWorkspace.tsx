import { useCallback, useEffect, useMemo, useState } from "react";
import type { CareerHistorySectionKey } from "@core/career-history";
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
  onStart,
  onSelectRole,
  onOpenRole,
  onOpenMap,
  onPlaced,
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
}) {
  // Home's own pick: it never moves Career History's focus, and starts over on reload.
  const [picked, setPicked] = useState<string | null>(null);
  const [folded, setFolded] = useState(readFolded);
  const [unknownPlaces, setUnknownPlaces] = useState<string[]>([]);
  const selected = roles.find((role) => role.id === picked) ?? roles.find((role) => role.id === defaultInspectorRoleId(roles)) ?? null;
  // null until the first load ends, so the card doesn't flash steps that are about to be hidden.
  const [setAsides, setSetAsides] = useState<HomeStepSetAside[] | null>(null);
  const today = localIsoDate(now);
  const steps = useMemo(() => homeNextSteps(roles, unknownPlaces, setAsides ?? [], today), [roles, unknownPlaces, setAsides, today]);
  const asideSteps = useMemo(() => setAsideSteps(roles, unknownPlaces, setAsides ?? [], today), [roles, unknownPlaces, setAsides, today]);

  const loadSetAsides = useCallback(async () => {
    try {
      const response = await fetch("/api/home-step-set-asides");
      if (!response.ok) throw new Error("set-asides");
      const body = (await response.json()) as { setAsides: HomeStepSetAside[] };
      setSetAsides(body.setAsides);
    } catch {
      // A failed load counts as an empty list, so the steps still show.
      setSetAsides((current) => current ?? []);
    }
  }, []);
  useEffect(() => {
    void loadSetAsides();
  }, [loadSetAsides, refreshKey]);

  async function setAside(kind: HomeNextStepKind, until: string | null) {
    await fetch(`/api/home-step-set-asides/${kind}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ until }),
    }).catch(() => null);
    await loadSetAsides();
  }

  async function bringBack(kind: HomeNextStepKind) {
    await fetch(`/api/home-step-set-asides/${kind}`, { method: "DELETE" }).catch(() => null);
    await loadSetAsides();
  }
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
              setPicked(id);
              fold(false);
            }}
          />
          <WorkspaceSteps
            steps={setAsides === null ? [] : steps}
            setAside={setAsides === null ? [] : asideSteps}
            onSetAside={setAside}
            onBringBack={bringBack}
            onSelect={onSelectRole}
            onPlaced={(unknown) => {
              setUnknownPlaces(roles.filter((role) => unknown.includes(role.id)).map(unknownPlaceKey));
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

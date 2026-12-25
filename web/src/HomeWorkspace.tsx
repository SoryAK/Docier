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
import { HOME_PANELS, closePanel, fillPanel, restorePanel, setFold, type HomePanelId } from "@core/home-panels";
import type { PanelControls } from "./HomePanel";
import { useHomePanels, useLayoutHold } from "./home-panels-store";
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

  const [panels, changePanels] = useHomePanels();
  // A walk through the steps, or a step dialog left open, keeps Next steps while its list empties.
  const [stepsHeld, setStepsHeld] = useState(false);
  // While Schedule has a form with input or a save on its way, another window's layout waits, so it can't fold or close that work away.
  const [scheduleBusy, setScheduleBusy] = useState(false);
  // A step dialog in Next steps holds it the same way, so its input isn't lost to a close from another window.
  const [stepsDialogOpen, setStepsDialogOpen] = useState(false);
  useLayoutHold(scheduleBusy || stepsDialogOpen);
  // Next steps has nothing to show until its set-asides load, and none once nothing is missing.
  const hasSteps = stepsHeld || (setAsides !== null && (steps.length > 0 || asideSteps.length > 0));
  const shows = (id: HomePanelId) => !panels.closed.includes(id) && (id !== "steps" || hasSteps);
  // A filled panel that can't show (closed, or Next steps with nothing in it) fills nothing.
  const filled = panels.filled !== null && shows(panels.filled) ? panels.filled : null;
  function controls(id: HomePanelId): PanelControls {
    const folded = panels.folded.includes(id);
    const isFilled = filled === id;
    return {
      id,
      folded,
      filled: isFilled,
      // The others stay mounted while one fills, so what was typed or picked in them is still there after Restore.
      hidden: filled !== null && filled !== id,
      // Each button does what it showed: fold or unfold, fill or restore, whatever another window kept since.
      onFold: () => changePanels((state) => setFold(state, id, !folded)),
      onFill: () => changePanels((state) => (isFilled ? restorePanel(state, id) : fillPanel(state, id))),
      onClose: () => changePanels((state) => closePanel(state, id)),
    };
  }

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

  const timeline = shows("timeline") ? (
    // Picking a job on the timeline opens its page, as on Career History.
    <WorkspaceTimeline roles={roles} now={now} selectedId={null} onSelect={onSelectRole} panel={controls("timeline")} />
  ) : null;
  const nextSteps = shows("steps") ? (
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
      panel={controls("steps")}
      onHeldChange={setStepsHeld}
      onDialogChange={setStepsDialogOpen}
    />
  ) : null;
  const schedule = shows("schedule") ? (
    <ScheduleCard
      today={now}
      refreshKey={refreshKey}
      canAddApplicationItems={!isHiddenArea("opportunities")}
      onOpenOpportunities={() => {
        window.location.hash = "#opportunities";
      }}
      onSetUpShifts={(id) => onOpenRole(id, { settings: "shifts" })}
      onShiftsChanged={() => setShiftSaves((count) => count + 1)}
      panel={controls("schedule")}
      onBusyChange={setScheduleBusy}
    />
  ) : null;
  const activity = shows("activity") ? (
    <ActivityCard roles={roles} now={now} refreshKey={`${refreshKey ?? 0}:${shiftSaves}`} onOpen={onOpenRole} panel={controls("activity")} />
  ) : null;
  const main = timeline || nextSteps;
  const side = schedule || activity;
  const mainHidden = filled === "schedule" || filled === "activity";
  const sideHidden = filled === "timeline" || filled === "steps";

  return (
    <div className="home-workspace">
      {/* The page has no title row; its name is still there for screen readers. */}
      <h1 className="sr-only">Home</h1>
      {main || side ? (
        <div className={`home-ws-body${main && side && filled === null ? "" : " is-one-column"}${filled ? " is-filled" : ""}`}>
          {main ? (
            <div className="home-ws-main" hidden={mainHidden}>
              {timeline}
              {nextSteps}
            </div>
          ) : null}
          {side ? (
            <div className="home-ws-side" hidden={sideHidden}>
              {schedule}
              {activity}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="home-ws-all-closed">
          {panels.closed.length === HOME_PANELS.length ? "All of Home's panels are closed." : "Nothing to show here yet."} Bring them back from View.
        </p>
      )}
    </div>
  );
}

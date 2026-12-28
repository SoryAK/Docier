import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
import { HOME_PANELS, HOME_PANEL_NAMES, type HomePanelId } from "@core/home-panels";
import {
  SIZES,
  clearSize,
  closePanel,
  closedPanels,
  fillGroup,
  besideInColumn,
  fillShares,
  moveTargets,
  place,
  resizeBottom,
  resizeColumns,
  resizePanel,
  restoreGroup,
  selectTab,
  setFold,
  shareColumn,
  toggleBottom,
  type DropTarget,
  type PanelGroup,
} from "@core/workspace-layout";
import type { PanelControls } from "./HomePanel";
import { keptHomeLayout, newGroupId, useHomeLayout, useHomePanelsOnScreen, useLayoutHold, type HomeLayout } from "./home-panels-store";
import { ActivityCard } from "./ActivityCard";
import { ScheduleCard } from "./ScheduleCard";
import { WorkspaceSteps } from "./WorkspaceSteps";
import { WorkspaceTimeline } from "./WorkspaceTimeline";
import { DropZone } from "./WorkspaceDrop";
import { ResizeGap } from "./WorkspaceResize";
import { BOTTOM_EMPTY_NOTE } from "./HomeLayoutMenu";
import "./home-workspace.css";

/** The local calendar date as YYYY-MM-DD. */
function localIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The zone's key for where a dragged panel lands. */
function zoneOf(target: DropTarget): string {
  if (target.type === "tab") return `tab:${target.group}`;
  if (target.type === "split") return `${target.where}:${target.group}`;
  if (target.type === "column") return `col:${target.index}`;
  return "bottom";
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

  const { layout: kept, change, undo, note, dismissNote, say } = useHomeLayout();
  useHomePanelsOnScreen();
  // While a gap is dragged, the page shows the size it would get; it is kept only when the drag ends.
  const [preview, setPreview] = useState<HomeLayout | null>(null);
  const layout = preview ?? kept;
  // A walk through the steps, or a step dialog left open, keeps Next steps while its list empties.
  const [stepsHeld, setStepsHeld] = useState(false);
  // While Schedule has a form with input or a save on its way, another window's layout waits, so it can't fold, close or move that work away.
  const [scheduleBusy, setScheduleBusy] = useState(false);
  // A step dialog in Next steps holds it the same way, so its input isn't lost to a change from another window.
  const [stepsDialogOpen, setStepsDialogOpen] = useState(false);
  useLayoutHold(scheduleBusy || stepsDialogOpen);

  // The note after a change shows for four seconds.
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(dismissNote, 4000);
    return () => window.clearTimeout(timer);
  }, [note, dismissNote]);

  // Ctrl+Z (⌘Z on a Mac) takes back the last change to the layout, and Ctrl+J hides or shows the bottom strip.
  // A field keeps both keys for its own use.
  const keptNow = useRef(kept);
  keptNow.current = kept;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== "z" && key !== "j") || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable)) return;
      // An open dialog, pop-up or menu keeps the keys too: the layout behind it is not what the occupant is working on.
      // A native dialog counts only while open (closed ones stay in the page); a pop-up such as "Go to a month" is not modal.
      const open = document.querySelectorAll("dialog[open], [role='dialog']:not(dialog), [role='alertdialog']:not(dialog)");
      if ([...open].some((el) => !el.closest("[hidden]"))) return;
      if (target instanceof Element && target.closest("[role='menu']")) return;
      if (key === "j") {
        event.preventDefault();
        const now = keptNow.current;
        if (!now.bottom) say(BOTTOM_EMPTY_NOTE);
        else change((current) => toggleBottom(current), now.bottomHidden ? "Showed the bottom strip" : "Hid the bottom strip");
        return;
      }
      if (undo()) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, change, say]);
  // Next steps has nothing to show until its set-asides load, and none once nothing is missing.
  const hasSteps = stepsHeld || (setAsides !== null && (steps.length > 0 || asideSteps.length > 0));
  const shows = (id: HomePanelId) => id !== "steps" || hasSteps;
  const showing = (grp: PanelGroup<HomePanelId>) => grp.tabs.filter(shows);
  const groupsShown = [...layout.columns.flatMap((col) => col.groups), ...(layout.bottom && !layout.bottomHidden ? [layout.bottom] : [])].filter((grp) => showing(grp).length > 0);
  // A filled group that can't show (Next steps with nothing in it) fills nothing.
  const filled = layout.filled !== null && groupsShown.some((grp) => grp.id === layout.filled) ? layout.filled : null;

  // The panel being dragged; the drop zones show only while one is.
  const [dragging, setDragging] = useState<HomePanelId | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dragTimer = useRef<number | undefined>(undefined);
  function startDrag(panel: HomePanelId) {
    // After the browser has taken its picture of the dragged title: changing the page during dragstart can cancel the drag.
    window.clearTimeout(dragTimer.current);
    dragTimer.current = window.setTimeout(() => setDragging(panel), 0);
  }
  function endDrag() {
    window.clearTimeout(dragTimer.current);
    setDragging(null);
    setOver(null);
  }
  const targets = useMemo(() => (dragging ? moveTargets(layout, dragging, HOME_PANEL_NAMES) : []), [layout, dragging]);
  function zone(target: DropTarget, className: string, label?: string): ReactNode {
    const key = zoneOf(target);
    const known = targets.find((item) => zoneOf(item.target) === key);
    if (!dragging || (!known && target.type !== "column")) return null;
    // A drop that would change nothing gets no zone.
    if (target.type === "column" && place(layout, dragging, target, () => "probe") === layout) return null;
    const panel = dragging;
    return (
      <DropZone
        key={key}
        zone={key}
        label={known?.label ?? label ?? "New column here"}
        className={className}
        over={over === key}
        onOver={setOver}
        onLeave={(left) => setOver((current) => (current === left ? null : current))}
        onDrop={() => {
          endDrag();
          change((current) => place(current, panel, target, newGroupId), `Moved ${HOME_PANEL_NAMES[panel]}`);
        }}
      />
    );
  }

  function controls(grp: PanelGroup<HomePanelId>, id: HomePanelId): PanelControls {
    const tabs = showing(grp);
    const active = tabs.includes(grp.active) ? grp.active : tabs[0];
    return {
      id,
      folded: grp.folded,
      filled: filled === grp.id,
      // The others stay mounted while one fills or another tab shows, so what was typed or picked in them is still there.
      hidden: id !== active || (filled !== null && filled !== grp.id),
      // Each button does what it showed: fold or unfold, fill or restore, whatever another window kept since.
      onFold: () => change((current) => setFold(current, grp.id, !grp.folded)),
      onFill: () => change((current) => (filled === grp.id ? restoreGroup(current, grp.id) : fillGroup(current, grp.id))),
      onClose: () => change((current) => closePanel(current, id), `Closed ${HOME_PANEL_NAMES[id]}`),
      tabs:
        tabs.length > 1
          ? tabs.map((tab) => ({ id: tab, title: HOME_PANEL_NAMES[tab], selected: tab === active, onSelect: () => change((current) => selectTab(current, grp.id, tab)) }))
          : undefined,
      moves: moveTargets(layout, id, HOME_PANEL_NAMES).map(({ target, label }) => ({
        label,
        run: () => change((current) => place(current, id, target, newGroupId), `Moved ${HOME_PANEL_NAMES[id]}`),
      })),
      onDragStart: startDrag,
      onDragEnd: endDrag,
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

  function element(id: HomePanelId, panel: PanelControls): ReactNode {
    if (id === "timeline") {
      // Picking a job on the timeline opens its page, as on Career History.
      return <WorkspaceTimeline roles={roles} now={now} selectedId={null} onSelect={onSelectRole} panel={panel} />;
    }
    if (id === "steps") {
      return (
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
          panel={panel}
          onHeldChange={setStepsHeld}
          onDialogChange={setStepsDialogOpen}
        />
      );
    }
    if (id === "schedule") {
      return (
        <ScheduleCard
          today={now}
          refreshKey={refreshKey}
          canAddApplicationItems={!isHiddenArea("opportunities")}
          onOpenOpportunities={() => {
            window.location.hash = "#opportunities";
          }}
          onShiftsChanged={() => setShiftSaves((count) => count + 1)}
          panel={panel}
          onBusyChange={setScheduleBusy}
        />
      );
    }
    return <ActivityCard roles={roles} now={now} refreshKey={`${refreshKey ?? 0}:${shiftSaves}`} onOpen={onOpenRole} panel={panel} />;
  }

  const fill = layout.fill === true;
  // The gaps resize; they hide while a panel fills Home or is being moved.
  const resizable = filled === null && dragging === null;

  function group(grp: PanelGroup<HomePanelId>, inBottom = false, gapBelow: ReactNode = null): ReactNode {
    const tabs = showing(grp);
    if (tabs.length === 0) return null;
    // A dragged height holds in Fit to content and on the bottom strip; in Fill the column a share does.
    const height = !grp.folded && filled === null && grp.size !== undefined && (inBottom || !fill) ? grp.size : undefined;
    const share = inBottom || !fill ? undefined : shares.get(grp.id);
    const style = height !== undefined ? { height: `${height}px` } : share !== undefined ? ({ "--ws-grow": share } as CSSProperties) : undefined;
    return (
      <div className={`home-ws-group${height !== undefined ? " is-sized" : ""}`} key={grp.id} data-group={grp.id} hidden={filled !== null && filled !== grp.id} style={style}>
        {tabs.map((id) => (
          <Fragment key={id}>{element(id, controls(grp, id))}</Fragment>
        ))}
        {zone({ type: "tab", group: grp.id }, "is-tab")}
        {inBottom ? null : zone({ type: "split", group: grp.id, where: "before" }, "is-before")}
        {inBottom ? null : zone({ type: "split", group: grp.id, where: "after" }, "is-after")}
        {gapBelow}
      </div>
    );
  }

  // ---------- Resizing ----------
  // Taken when a drag starts: what the gap measured then, to apply to whatever layout is kept when it ends.
  const resizing = useRef<((on: HomeLayout, delta: number) => HomeLayout) | null>(null);
  // A change from elsewhere during a drag (Undo, another window, a panel closed) ends the drag: its preview would hide that change.
  useEffect(() => {
    resizing.current = null;
    setPreview(null);
  }, [kept]);
  const measure = (selector: string, axis: "width" | "height") => document.querySelector(selector)?.getBoundingClientRect()[axis] ?? 0;
  function gap(spec: {
    key: string;
    axis: "x" | "y";
    label: string;
    value: number | (() => number);
    min: number;
    max: number | (() => number);
    className?: string;
    /**
     * Measured from the layout as shown, what a move of `delta` px makes of a layout. It is applied to the layout as
     * kept, which another window may have changed while this one was held, so the move changes only the size.
     */
    build: (from: HomeLayout) => (on: HomeLayout, delta: number) => HomeLayout;
    reset: (from: HomeLayout) => HomeLayout;
    /** False when what the gap was drawn beside is no longer where it was in the layout as kept: it then does nothing. */
    still?: () => boolean;
  }): ReactNode {
    return (
      <ResizeGap
        key={`gap:${spec.key}`}
        axis={spec.axis}
        label={spec.label}
        value={spec.value}
        min={spec.min}
        max={spec.max}
        className={spec.className}
        onStart={() => {
          resizing.current = spec.build(kept);
        }}
        onDrag={(delta) => setPreview(resizing.current ? resizing.current(kept, delta) : null)}
        onDrop={(delta) => {
          const to = resizing.current;
          resizing.current = null;
          setPreview(null);
          if (to && (spec.still?.() ?? true)) change((current) => to(current, delta), "Resized");
        }}
        onCancel={() => {
          resizing.current = null;
          setPreview(null);
        }}
        onStep={(delta) => {
          if (spec.still?.() ?? true) change((current) => spec.build(current)(current, delta), "Resized", `gap:${spec.key}`);
        }}
        onReset={() => {
          if (spec.still?.() ?? true) change((current) => spec.reset(current), "Resized");
        }}
      />
    );
  }

  const columns = layout.columns
    .map((col, index) => ({ col, index, shown: col.groups.filter((grp) => showing(grp).length > 0) }))
    .filter((item) => item.shown.length > 0 || dragging !== null);
  // The main column takes the room the others leave; the others keep the side column's width, as Home always had.
  const wideColumn = (columns.find((item) => item.col.id === "main") ?? columns[0])?.col.id;
  // A hidden strip keeps its panels on the page, out of sight, so they come back as they were; a drop on the bottom zone shows it again.
  const strip = layout.bottom && showing(layout.bottom).length > 0 ? layout.bottom : null;
  const bottom = strip && !layout.bottomHidden ? strip : null;
  // In Fill the column, each open panel's share, scaled so the column's room is used even after a panel closes or folds.
  const shares = new Map(columns.flatMap(({ shown }) => [...fillShares(shown)]));
  // Four columns need more room than three before they stack.
  const four = columns.filter((item) => item.shown.length > 0).length >= 4;
  const panelName = (grp: PanelGroup<HomePanelId>) => {
    const tabs = showing(grp);
    return HOME_PANEL_NAMES[tabs.includes(grp.active) ? grp.active : tabs[0]];
  };

  /** The gap after column `at`, between it and the next one shown. */
  function columnGap(at: number): ReactNode {
    const left = columns[at];
    const right = columns[at + 1];
    if (!resizable || !right || left.shown.length === 0 || right.shown.length === 0) return null;
    // The column beside the gap that isn't the wide one takes the change.
    const takes = right.col.id !== wideColumn ? right.col : left.col;
    const width = (id: string, from: HomeLayout) =>
      // The width on the page comes first: a stored width the row can't give isn't what the gap is beside.
      measure(`.home-ws-col[data-col="${id}"]`, "width") || from.columns.find((col) => col.id === id)?.width || (id === wideColumn ? 2000 : 360);
    return gap({
      key: `col:${left.col.id}`,
      axis: "x",
      label: `Resize ${panelName(left.shown[0])} column`,
      value: () => width(takes.id, kept),
      min: SIZES.columnMin,
      max: () => width(left.col.id, kept) + width(right.col.id, kept) - SIZES.columnMin,
      className: "is-col",
      build: (from) => {
        const measured = { left: width(left.col.id, from), right: width(right.col.id, from) };
        return (on, delta) => resizeColumns(on, left.col.id, right.col.id, wideColumn, measured, delta);
      },
      reset: (from) => clearSize(from, { column: takes.id }),
    });
  }

  /** The gap under a panel in a column: its height in Fit to content, or the share with the next panel in Fill the column. */
  function panelGap(shown: PanelGroup<HomePanelId>[], at: number): ReactNode {
    const grp = shown[at];
    const below = shown[at + 1];
    if (!resizable || grp.folded) return null;
    const height = (id: string) => measure(`.home-ws-group[data-group="${id}"]`, "height");
    if (!fill) {
      return gap({
        key: `panel:${grp.id}`,
        axis: "y",
        label: `Resize ${panelName(grp)}`,
        value: () => grp.size ?? height(grp.id),
        min: SIZES.panelMin,
        max: 4000,
        className: "is-panel",
        build: (from) => {
          const start = from.columns.flatMap((col) => col.groups).find((item) => item.id === grp.id)?.size ?? height(grp.id);
          return (on, delta) => resizePanel(on, grp.id, start + delta);
        },
        reset: (from) => clearSize(from, { group: grp.id }, "size"),
      });
    }
    if (!below || below.folded) return null;
    return gap({
      key: `share:${grp.id}`,
      axis: "y",
      label: `Resize ${panelName(grp)}`,
      value: () => height(grp.id),
      min: SIZES.panelMin,
      max: () => height(grp.id) + height(below.id) - SIZES.panelMin,
      className: "is-panel is-share",
      build: (from) => {
        const measured = { a: height(grp.id), b: height(below.id) };
        return (on, delta) => shareColumn(on, grp.id, below.id, measured, delta);
      },
      reset: (from) => (besideInColumn(from, grp.id, below.id) ? clearSize(clearSize(from, { group: grp.id }, "grow"), { group: below.id }, "grow") : from),
      // Another window may have put a panel between the two while this one was held.
      still: () => besideInColumn(keptHomeLayout(), grp.id, below.id),
    });
  }

  function bottomGap(): ReactNode {
    if (!resizable || !bottom || bottom.folded) return null;
    const height = () => measure(".home-ws-bottom > .home-ws-group", "height");
    return gap({
      key: "bottom",
      axis: "y",
      label: "Resize the bottom strip",
      value: () => bottom.size ?? height(),
      min: SIZES.bottomMin,
      max: SIZES.bottomMax,
      className: "is-bottom",
      // Up makes the strip taller.
      build: (from) => {
        const start = from.bottom?.size ?? height();
        return (on, delta) => resizeBottom(on, start - delta, bottom.id);
      },
      reset: (from) => (from.bottom?.id === bottom.id ? clearSize(from, { group: bottom.id }, "size") : from),
      // Another window may have put a different panel on the strip while this one was held.
      still: () => keptHomeLayout().bottom?.id === bottom.id,
    });
  }
  const allClosed = closedPanels(layout, HOME_PANELS).length === HOME_PANELS.length;

  return (
    <div className="home-workspace">
      {/* The page has no title row; its name is still there for screen readers. */}
      <h1 className="sr-only">Home</h1>
      {groupsShown.length > 0 || dragging ? (
        <>
          <div
            className={`home-ws-cols${filled ? " is-filled" : ""}${fill && !filled ? " is-fill" : ""}${columns.length > 1 && !filled ? "" : " is-one-column"}${four && !filled ? " is-four" : ""}`}
            hidden={filled !== null && bottom !== null && filled === bottom.id}
          >
            {columns.map(({ col, index, shown }, at) => (
              <div
                className={`home-ws-col${col.id === wideColumn ? " is-wide" : ""}${col.width !== undefined && col.id !== wideColumn ? " has-width" : ""}`}
                key={col.id}
                data-col={col.id}
                hidden={filled !== null && !shown.some((grp) => grp.id === filled)}
                style={col.width !== undefined && col.id !== wideColumn ? ({ "--ws-col-width": `${col.width}px` } as CSSProperties) : undefined}
              >
                {shown.map((grp, n) => group(grp, false, panelGap(shown, n)))}
                {columnGap(at)}
                {index === 0 ? zone({ type: "column", index: 0 }, "is-col-start") : null}
                {zone({ type: "column", index: index + 1 }, "is-col-end", index + 1 === layout.columns.length ? "New column on the right" : undefined)}
              </div>
            ))}
          </div>
          {bottom ? null : zone({ type: "bottom" }, "is-bottom")}
        </>
      ) : (
        <p className="home-ws-all-closed">
          {layout.bottomHidden && !allClosed
            ? "Home's panels are on the hidden bottom strip. Show it with Ctrl+J."
            : `${allClosed ? "All of Home's panels are closed." : "Nothing to show here yet."} Bring them back from View.`}
        </p>
      )}
      {/* After the columns either way, so hiding or showing it, or every column emptying, keeps its panels as they are. */}
      {strip ? (
        <div className={`home-ws-bottom${filled === strip.id ? " is-filled" : ""}`} key="bottom-strip" hidden={!bottom || (filled !== null && filled !== strip.id)}>
          {group(strip, true)}
          {bottom ? bottomGap() : null}
        </div>
      ) : null}
      {note ? (
        <div className="home-ws-note" role="status">
          <span>{note.text}</span>
          {/* A note that changed nothing has nothing to undo. */}
          {note.undo === false ? null : (
            <button type="button" className="home-ws-note-undo" onClick={() => undo()}>
              Undo
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

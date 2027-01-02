/** Home's panels, and the layout Home starts with. */
import type { PanelGroup, WorkspaceLayout } from "./workspace-layout";

export type HomePanelId = "timeline" | "steps" | "schedule" | "activity";

/** In the order Home and the View menu list them. */
export const HOME_PANELS: readonly HomePanelId[] = ["timeline", "steps", "schedule", "activity"];

export const HOME_PANEL_NAMES: Record<HomePanelId, string> = {
  timeline: "Timeline",
  steps: "Next steps",
  schedule: "Schedule",
  activity: "Activity",
};

const one = (panel: HomePanelId): PanelGroup<HomePanelId> => ({ id: `g-${panel}`, tabs: [panel], active: panel, folded: false });

/** Home as it has always opened: Timeline over Next steps, and Schedule over Activity beside them. */
export const DEFAULT_HOME_LAYOUT: WorkspaceLayout<HomePanelId> = {
  columns: [
    { id: "main", groups: [one("timeline"), one("steps")] },
    { id: "side", groups: [one("schedule"), one("activity")] },
  ],
  bottom: null,
  filled: null,
};

function isPanel(value: unknown): value is HomePanelId {
  return typeof value === "string" && (HOME_PANELS as readonly string[]).includes(value);
}

/**
 * Home's panels as they were kept before layouts (which were folded, closed or
 * filling the space), as a layout; null when nothing usable was kept.
 */
export function fromPanelsState(raw: unknown): WorkspaceLayout<HomePanelId> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isPanel) : []);
  const folded = list(body.folded);
  const closed = list(body.closed);
  const columns = DEFAULT_HOME_LAYOUT.columns
    .map((col) => ({
      id: col.id,
      groups: col.groups.filter((grp) => !closed.includes(grp.active)).map((grp) => ({ ...grp, tabs: [...grp.tabs], folded: folded.includes(grp.active) })),
    }))
    .filter((col) => col.groups.length > 0);
  const filled = isPanel(body.filled) && !closed.includes(body.filled) ? `g-${body.filled}` : null;
  return { columns: columns.length > 0 ? columns : [{ id: "main", groups: [] }], bottom: null, filled };
}

/** The panels the Home tour points at: the overview on the timeline, and Schedule. */
export const TOUR_PANELS: readonly HomePanelId[] = ["timeline", "schedule"];


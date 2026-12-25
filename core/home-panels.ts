/** Home's panels: which are folded, which are closed, and which one fills the space. */

export type HomePanelId = "timeline" | "steps" | "schedule" | "activity";

/** In the order Home and the View menu list them. */
export const HOME_PANELS: readonly HomePanelId[] = ["timeline", "steps", "schedule", "activity"];

export const HOME_PANEL_NAMES: Record<HomePanelId, string> = {
  timeline: "Timeline",
  steps: "Next steps",
  schedule: "Schedule",
  activity: "Activity",
};

export type HomePanelsState = { folded: HomePanelId[]; closed: HomePanelId[]; filled: HomePanelId | null };

export const DEFAULT_HOME_PANELS: HomePanelsState = { folded: [], closed: [], filled: null };

function isPanel(value: unknown): value is HomePanelId {
  return typeof value === "string" && (HOME_PANELS as readonly string[]).includes(value);
}

function panelList(value: unknown): HomePanelId[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isPanel).filter((id, i, all) => all.indexOf(id) === i);
}

/** What was kept, made safe: unknown panels and other shapes fall back to the default. */
export function readHomePanels(raw: unknown): HomePanelsState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_HOME_PANELS, folded: [], closed: [] };
  const body = raw as Record<string, unknown>;
  return { folded: panelList(body.folded), closed: panelList(body.closed), filled: isPanel(body.filled) ? body.filled : null };
}

export function toggleFold(state: HomePanelsState, id: HomePanelId): HomePanelsState {
  const folded = state.folded.includes(id) ? state.folded.filter((x) => x !== id) : [...state.folded, id];
  return { ...state, folded };
}

/** Fills the space with one panel, unfolded; null brings the others back. */
export function fillPanel(state: HomePanelsState, id: HomePanelId | null): HomePanelsState {
  if (id === null) return { ...state, filled: null };
  return { ...state, folded: state.folded.filter((x) => x !== id), filled: id };
}

/** Folds or unfolds as the occupant asked, so a click made before another window changed the panel still does what it showed. */
export function setFold(state: HomePanelsState, id: HomePanelId, folded: boolean): HomePanelsState {
  if (state.folded.includes(id) === folded) return state;
  return { ...state, folded: folded ? [...state.folded, id] : state.folded.filter((x) => x !== id) };
}

/** Brings the others back only if this panel still fills the space; a newer choice from another window is left alone. */
export function restorePanel(state: HomePanelsState, id: HomePanelId): HomePanelsState {
  return state.filled === id ? { ...state, filled: null } : state;
}

export function closePanel(state: HomePanelsState, id: HomePanelId): HomePanelsState {
  return {
    ...state,
    closed: state.closed.includes(id) ? state.closed : [...state.closed, id],
    filled: state.filled === id ? null : state.filled,
  };
}

/** Brings a closed panel back; if another panel fills the space, the others come back too, so this one is seen. */
export function showPanel(state: HomePanelsState, id: HomePanelId): HomePanelsState {
  if (!state.closed.includes(id)) return state;
  return { ...state, closed: state.closed.filter((x) => x !== id), filled: null };
}

export function isChanged(state: HomePanelsState): boolean {
  return state.folded.length > 0 || state.closed.length > 0 || state.filled !== null;
}

/** The panels the Home tour points at: the overview on the timeline, and Schedule. */
export const TOUR_PANELS: readonly HomePanelId[] = ["timeline", "schedule"];

/** The layout with these panels open, unfolded and nothing filling the space; for showing only, never kept. */
export function revealPanels(state: HomePanelsState, ids: readonly HomePanelId[]): HomePanelsState {
  const hidden = state.filled !== null || ids.some((id) => state.closed.includes(id) || state.folded.includes(id));
  if (!hidden) return state;
  return {
    folded: state.folded.filter((id) => !ids.includes(id)),
    closed: state.closed.filter((id) => !ids.includes(id)),
    filled: null,
  };
}

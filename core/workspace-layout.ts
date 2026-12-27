/**
 * A page's workspace layout: columns of panel groups, and a strip along the bottom.
 * A group is one panel, or several stacked as tabs. Every operation returns a new
 * layout and leaves the one it was given as it was; a change that changes nothing
 * returns the same layout, so a caller can tell nothing happened.
 */

export type PanelGroup<P extends string> = {
  id: string;
  tabs: P[];
  active: P;
  folded: boolean;
  /** A height you dragged, in px: a column panel in Fit to content, or the bottom strip. */
  size?: number;
  /** In Fill the column, this panel's share of the column's height (1 when unset). */
  grow?: number;
};
export type LayoutColumn<P extends string> = {
  id: string;
  groups: PanelGroup<P>[];
  /** A width you dragged, in px. The wide column never has one. */
  width?: number;
};
export type WorkspaceLayout<P extends string> = {
  columns: LayoutColumn<P>[];
  bottom: PanelGroup<P> | null;
  /** The group that fills the space, or null. */
  filled: string | null;
  /** The bottom strip is hidden; its panels stay on it for when it shows again. */
  bottomHidden?: true;
  /** Panels share each column's height; unset means each fits its content. */
  fill?: true;
};

/** The smallest and largest sizes a drag can give. */
export const SIZES = { columnMin: 240, panelMin: 80, bottomMin: 80, bottomMax: 460 } as const;

/** Where a moved panel goes. */
export type DropTarget =
  | { type: "tab"; group: string }
  | { type: "split"; group: string; where: "before" | "after" }
  | { type: "column"; index: number }
  | { type: "bottom" };

function copy<P extends string>(layout: WorkspaceLayout<P>): WorkspaceLayout<P> {
  const next: WorkspaceLayout<P> = {
    columns: layout.columns.map((col) => ({ ...col, groups: col.groups.map((grp) => ({ ...grp, tabs: [...grp.tabs] })) })),
    bottom: layout.bottom ? { ...layout.bottom, tabs: [...layout.bottom.tabs] } : null,
    filled: layout.filled,
  };
  if (layout.fill) next.fill = true;
  if (layout.bottomHidden) next.bottomHidden = true;
  return next;
}

function groups<P extends string>(layout: WorkspaceLayout<P>): PanelGroup<P>[] {
  const all = layout.columns.flatMap((col) => col.groups);
  return layout.bottom ? [...all, layout.bottom] : all;
}

export function groupOf<P extends string>(layout: WorkspaceLayout<P>, panel: P): PanelGroup<P> | null {
  return groups(layout).find((grp) => grp.tabs.includes(panel)) ?? null;
}

function findGroup<P extends string>(layout: WorkspaceLayout<P>, id: string): PanelGroup<P> | null {
  return groups(layout).find((grp) => grp.id === id) ?? null;
}

/** The panels on the page, column by column and then the bottom strip. */
export function openPanels<P extends string>(layout: WorkspaceLayout<P>): P[] {
  return groups(layout).flatMap((grp) => grp.tabs);
}

/** The panels that aren't on the page, in the order `all` gives them. */
export function closedPanels<P extends string>(layout: WorkspaceLayout<P>, all: readonly P[]): P[] {
  const open = new Set(openPanels(layout));
  return all.filter((panel) => !open.has(panel));
}

/** Empty groups and columns go (one column always stays), and what names a gone group is mended. */
function clean<P extends string>(layout: WorkspaceLayout<P>): WorkspaceLayout<P> {
  for (const col of layout.columns) {
    col.groups = col.groups.filter((grp) => grp.tabs.length > 0);
    for (const grp of col.groups) if (!grp.tabs.includes(grp.active)) grp.active = grp.tabs[0];
  }
  if (layout.columns.length > 1) layout.columns = layout.columns.filter((col) => col.groups.length > 0);
  if (layout.columns.length === 0) layout.columns = [{ id: "main", groups: [] }];
  if (layout.bottom && layout.bottom.tabs.length === 0) layout.bottom = null;
  if (!layout.bottom) delete layout.bottomHidden;
  if (layout.bottom && !layout.bottom.tabs.includes(layout.bottom.active)) layout.bottom.active = layout.bottom.tabs[0];
  if (layout.filled && !findGroup(layout, layout.filled)) layout.filled = null;
  return layout;
}

function takeOut<P extends string>(layout: WorkspaceLayout<P>, panel: P, except: PanelGroup<P> | null) {
  for (const grp of groups(layout)) if (grp !== except) grp.tabs = grp.tabs.filter((tab) => tab !== panel);
}

/** Puts a panel where it was dropped. */
export function place<P extends string>(layout: WorkspaceLayout<P>, panel: P, target: DropTarget, makeId: () => string): WorkspaceLayout<P> {
  const from = groupOf(layout, panel);
  if (target.type === "tab") {
    const to = findGroup(layout, target.group);
    if (!to) return layout;
    if (to === from) {
      if (to.active === panel) return layout;
      return selectTab(layout, to.id, panel);
    }
  }
  if (target.type === "split") {
    const at = findGroup(layout, target.group);
    if (!at || (at === from && at.tabs.length === 1)) return layout;
    // The bottom strip holds one group; a split beside it stacks there instead.
    if (at === layout.bottom) return place(layout, panel, { type: "tab", group: at.id }, makeId);
  }
  if (target.type === "bottom" && from && from === layout.bottom) return layout;
  if (target.type === "column" && from && from.tabs.length === 1) {
    // A panel alone in its column, dropped at that column's own edge, is where it already is.
    const at = layout.columns.findIndex((col) => col.groups.length === 1 && col.groups[0] === from);
    if (at !== -1 && (target.index === at || target.index === at + 1)) return layout;
  }

  const next = copy(layout);
  // The fill follows a filled panel that is the only one in its group.
  const carriesFill = from !== null && from.id === layout.filled && from.tabs.length === 1;
  const fresh = (): PanelGroup<P> => ({ id: makeId(), tabs: [panel], active: panel, folded: false });
  let landed: PanelGroup<P> | null = null;

  if (target.type === "tab") {
    const to = findGroup(next, target.group)!;
    to.tabs.push(panel);
    to.active = panel;
    to.folded = false;
    landed = to;
  } else if (target.type === "split") {
    const col = next.columns.find((c) => c.groups.some((grp) => grp.id === target.group))!;
    const index = col.groups.findIndex((grp) => grp.id === target.group);
    landed = fresh();
    col.groups.splice(index + (target.where === "after" ? 1 : 0), 0, landed);
  } else if (target.type === "column") {
    landed = fresh();
    const index = Math.max(0, Math.min(target.index, next.columns.length));
    next.columns.splice(index, 0, { id: makeId(), groups: [landed] });
  } else {
    if (next.bottom) {
      next.bottom.tabs.push(panel);
      next.bottom.active = panel;
      next.bottom.folded = false;
    } else next.bottom = fresh();
    landed = next.bottom;
    // A panel moved onto a hidden strip shows it.
    delete next.bottomHidden;
  }
  takeOut(next, panel, landed);
  if (carriesFill) next.filled = landed.id;
  return clean(next);
}

export function closePanel<P extends string>(layout: WorkspaceLayout<P>, panel: P): WorkspaceLayout<P> {
  if (!groupOf(layout, panel)) return layout;
  const next = copy(layout);
  const from = groupOf(next, panel)!;
  // Closing the one panel of the filled group ends the fill; a stack that fills keeps filling.
  if (next.filled === from.id && from.tabs.length === 1) next.filled = null;
  takeOut(next, panel, null);
  return clean(next);
}

/**
 * Brings a closed panel back at the end of the column the defaults give it, or of the last column.
 * If another group fills the space, the others come back too, so the panel brought back is seen.
 */
export function showPanel<P extends string>(layout: WorkspaceLayout<P>, panel: P, defaults: WorkspaceLayout<P>, makeId: () => string): WorkspaceLayout<P> {
  if (groupOf(layout, panel)) return layout;
  const next = copy(layout);
  const home = defaults.columns.find((col) => col.groups.some((grp) => grp.tabs.includes(panel)));
  const col = next.columns.find((c) => c.id === home?.id) ?? next.columns[next.columns.length - 1];
  const defaultGroup = home?.groups.find((grp) => grp.tabs.includes(panel));
  const id = defaultGroup && !findGroup(next, defaultGroup.id) ? defaultGroup.id : makeId();
  col.groups.push({ id, tabs: [panel], active: panel, folded: false });
  next.filled = null;
  return next;
}

export function toggleFold<P extends string>(layout: WorkspaceLayout<P>, groupId: string): WorkspaceLayout<P> {
  if (!findGroup(layout, groupId)) return layout;
  const next = copy(layout);
  const grp = findGroup(next, groupId)!;
  grp.folded = !grp.folded;
  return next;
}

/** Folds or unfolds as the occupant asked, so a click made before another window changed the group still does what it showed. */
export function setFold<P extends string>(layout: WorkspaceLayout<P>, groupId: string, folded: boolean): WorkspaceLayout<P> {
  const grp = findGroup(layout, groupId);
  if (!grp || grp.folded === folded) return layout;
  const next = copy(layout);
  findGroup(next, groupId)!.folded = folded;
  return next;
}

/** Brings the others back only if this group still fills the space; a newer choice from another window is left alone. */
export function restoreGroup<P extends string>(layout: WorkspaceLayout<P>, groupId: string): WorkspaceLayout<P> {
  return layout.filled === groupId ? fillGroup(layout, null) : layout;
}

/**
 * The layout with these panels on the page, unfolded, each on top of its own stack and nothing filling the space;
 * for showing only, never kept. A closed one shows where the defaults put it. The same layout when nothing hides them.
 */
export function revealPanels<P extends string>(layout: WorkspaceLayout<P>, panels: readonly P[], defaults: WorkspaceLayout<P>): WorkspaceLayout<P> {
  const hidden =
    layout.filled !== null ||
    panels.some((panel, i) => {
      const grp = groupOf(layout, panel);
      // Two of them stacked together: only one tab of a stack is seen at a time.
      // A panel on a hidden bottom strip isn't on the page either.
      if (grp && grp === layout.bottom && layout.bottomHidden) return true;
      return !grp || grp.folded || grp.active !== panel || panels.slice(0, i).some((other) => groupOf(layout, other) === grp);
    });
  if (!hidden) return layout;
  let next = copy(layout);
  next.filled = null;
  const taken = new Set<string>();
  for (const panel of panels) {
    const id = () => `reveal-${panel}`;
    if (!groupOf(next, panel)) next = showPanel(next, panel, defaults, id);
    let grp = groupOf(next, panel)!;
    if (taken.has(grp.id)) {
      // Shown beside the stack instead of in it; the bottom strip holds one group, so from there it takes a column.
      const target: DropTarget = grp === next.bottom ? { type: "column", index: next.columns.length } : { type: "split", group: grp.id, where: "after" };
      next = place(next, panel, target, id);
      grp = groupOf(next, panel)!;
    }
    taken.add(grp.id);
    if (grp === next.bottom) delete next.bottomHidden;
    grp.folded = false;
    grp.active = panel;
  }
  return next;
}

/** Fills the space with one group, unfolded; null brings the others back. */
export function fillGroup<P extends string>(layout: WorkspaceLayout<P>, groupId: string | null): WorkspaceLayout<P> {
  if (groupId !== null && !findGroup(layout, groupId)) return layout;
  const next = copy(layout);
  next.filled = groupId;
  if (groupId) findGroup(next, groupId)!.folded = false;
  return next;
}

export function selectTab<P extends string>(layout: WorkspaceLayout<P>, groupId: string, panel: P): WorkspaceLayout<P> {
  const grp = findGroup(layout, groupId);
  if (!grp || !grp.tabs.includes(panel) || grp.active === panel) return layout;
  const next = copy(layout);
  findGroup(next, groupId)!.active = panel;
  return next;
}

/** Every place a panel can be moved to, as a Move menu lists them. */
export function moveTargets<P extends string>(
  layout: WorkspaceLayout<P>,
  panel: P,
  names: Record<P, string>,
): Array<{ target: DropTarget; label: string }> {
  const from = groupOf(layout, panel);
  const targets: Array<{ target: DropTarget; label: string }> = [];
  for (const col of layout.columns) {
    for (const grp of col.groups) {
      if (grp === from) continue;
      const name = grp.tabs.map((tab) => names[tab]).join(", ");
      targets.push({ target: { type: "tab", group: grp.id }, label: `Stack with ${name}` });
      targets.push({ target: { type: "split", group: grp.id, where: "before" }, label: `Above ${name}` });
      targets.push({ target: { type: "split", group: grp.id, where: "after" }, label: `Below ${name}` });
    }
  }
  // Only the one group of the only column has nowhere new to go: a new column beside it would hold the same.
  const alone = from !== null && from.tabs.length === 1 && layout.columns.length === 1 && layout.columns[0].groups.length === 1 && layout.columns[0].groups[0] === from;
  if (!alone) {
    targets.push({ target: { type: "column", index: 0 }, label: "New column on the left" });
    targets.push({ target: { type: "column", index: layout.columns.length }, label: "New column on the right" });
  }
  if (!(from && from === layout.bottom)) targets.push({ target: { type: "bottom" }, label: "Bottom strip" });
  return targets;
}

const MAX_SIZE = 4000;
const MAX_GROW = 20;
const isSize = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const clamp = (value: number, low: number, high: number) => Math.round(Math.max(low, Math.min(high, value)));

/**
 * The gap between two columns moved by `dx`. The column beside it that isn't the wide one
 * takes the change, measured from the widths both had when the drag began; both keep 240px.
 */
export function resizeColumns<P extends string>(
  layout: WorkspaceLayout<P>,
  leftId: string,
  rightId: string,
  wideId: string | undefined,
  measured: { left: number; right: number },
  dx: number,
): WorkspaceLayout<P> {
  const rightTakes = rightId !== wideId;
  const id = rightTakes ? rightId : leftId;
  const col = layout.columns.find((item) => item.id === id);
  if (!col || !layout.columns.some((item) => item.id === (rightTakes ? leftId : rightId))) return layout;
  const total = measured.left + measured.right;
  const width = clamp(rightTakes ? measured.right - dx : measured.left + dx, SIZES.columnMin, Math.min(MAX_SIZE, Math.max(SIZES.columnMin, total - SIZES.columnMin)));
  if (col.width === width) return layout;
  const next = copy(layout);
  next.columns.find((item) => item.id === id)!.width = width;
  return next;
}

/** A panel's height in Fit to content. */
export function resizePanel<P extends string>(layout: WorkspaceLayout<P>, groupId: string, height: number): WorkspaceLayout<P> {
  const grp = findGroup(layout, groupId);
  if (!grp) return layout;
  const size = clamp(height, SIZES.panelMin, MAX_SIZE);
  if (grp.size === size) return layout;
  const next = copy(layout);
  findGroup(next, groupId)!.size = size;
  return next;
}

/** In Fill the column: the gap between two panels moved by `dy`, from their heights when the drag began. Each keeps 80px. */
/** Whether group `bId` comes straight after `aId` in one column, as the two a Fill gap sits between. */
export function besideInColumn<P extends string>(layout: WorkspaceLayout<P>, aId: string, bId: string): boolean {
  return layout.columns.some((col) => {
    const at = col.groups.findIndex((grp) => grp.id === aId);
    return at !== -1 && col.groups[at + 1]?.id === bId;
  });
}

export function shareColumn<P extends string>(
  layout: WorkspaceLayout<P>,
  aId: string,
  bId: string,
  measured: { a: number; b: number },
  dy: number,
): WorkspaceLayout<P> {
  const a = findGroup(layout, aId);
  const b = findGroup(layout, bId);
  const total = measured.a + measured.b;
  // Another window may have put a panel between them since the gap was drawn: they then share nothing.
  if (!a || !b || total <= 2 * SIZES.panelMin || !besideInColumn(layout, aId, bId)) return layout;
  const share = (a.grow ?? 1) + (b.grow ?? 1);
  const height = Math.max(SIZES.panelMin, Math.min(total - SIZES.panelMin, measured.a + dy));
  const next = copy(layout);
  findGroup(next, aId)!.grow = (height / total) * share;
  findGroup(next, bId)!.grow = ((total - height) / total) * share;
  return next;
}

/**
 * How a Filled column's room is shared among its panels: each open panel's kept share, scaled so they add up to one
 * per open panel. A share kept beside a panel that has since closed or folded still fills the column. Folded panels
 * take none. Empty when no panel has a kept share, so each takes an equal part.
 */
export function fillShares(groups: readonly Pick<PanelGroup<string>, "id" | "grow" | "folded">[]): Map<string, number> {
  const open = groups.filter((grp) => !grp.folded);
  if (!open.some((grp) => grp.grow !== undefined)) return new Map();
  const total = open.reduce((sum, grp) => sum + (grp.grow ?? 1), 0);
  const scale = total > 0 ? open.length / total : 1;
  return new Map(open.map((grp) => [grp.id, (grp.grow ?? 1) * scale]));
}

/**
 * The bottom strip's height, 80 to 460px. With `groupId`, only while the strip still holds that group:
 * another window may have put a different one there.
 */
export function resizeBottom<P extends string>(layout: WorkspaceLayout<P>, height: number, groupId?: string): WorkspaceLayout<P> {
  if (!layout.bottom || (groupId !== undefined && layout.bottom.id !== groupId)) return layout;
  const size = clamp(height, SIZES.bottomMin, SIZES.bottomMax);
  if (layout.bottom.size === size) return layout;
  const next = copy(layout);
  next.bottom!.size = size;
  return next;
}

/**
 * Back to the size the page gives: a column's own width, or a panel fitting its content with an even share.
 * `only` clears just the panel's height (`size`) or just its share (`grow`), so the one the page isn't using stays.
 */
export function clearSize<P extends string>(
  layout: WorkspaceLayout<P>,
  target: { column: string } | { group: string },
  only?: "size" | "grow",
): WorkspaceLayout<P> {
  if ("column" in target) {
    const col = layout.columns.find((item) => item.id === target.column);
    if (!col || col.width === undefined) return layout;
    const next = copy(layout);
    delete next.columns.find((item) => item.id === target.column)!.width;
    return next;
  }
  const grp = findGroup(layout, target.group);
  const clears = { size: only !== "grow", grow: only !== "size" };
  if (!grp || ((!clears.size || grp.size === undefined) && (!clears.grow || grp.grow === undefined))) return layout;
  const next = copy(layout);
  const found = findGroup(next, target.group)!;
  if (clears.size) delete found.size;
  if (clears.grow) delete found.grow;
  return next;
}

/** Hides the bottom strip, or shows it again. With nothing on the strip, nothing changes. Hiding it ends a fill there. */
export function toggleBottom<P extends string>(layout: WorkspaceLayout<P>): WorkspaceLayout<P> {
  if (!layout.bottom) return layout;
  const next = copy(layout);
  if (next.bottomHidden) delete next.bottomHidden;
  else {
    next.bottomHidden = true;
    if (next.filled === next.bottom!.id) next.filled = null;
  }
  return next;
}

/** Fill the column (true), or Fit to content (false). */
export function setFill<P extends string>(layout: WorkspaceLayout<P>, fill: boolean): WorkspaceLayout<P> {
  if ((layout.fill === true) === fill) return layout;
  const next = copy(layout);
  if (fill) next.fill = true;
  else delete next.fill;
  return next;
}

/** What was kept, made safe: unknown panels go, a panel named twice keeps its first place, and anything else falls back to the defaults. */
export function readLayout<P extends string>(raw: unknown, all: readonly P[], defaults: WorkspaceLayout<P>): WorkspaceLayout<P> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return copy(defaults);
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.columns) || body.columns.length === 0) return copy(defaults);
  const seen = new Set<string>();
  const known = (value: unknown): value is P => typeof value === "string" && (all as readonly string[]).includes(value);
  const ids = new Set<string>();
  let n = 0;
  const readGroup = (value: unknown): PanelGroup<P> | null => {
    if (!value || typeof value !== "object") return null;
    const grp = value as Record<string, unknown>;
    const tabs = (Array.isArray(grp.tabs) ? grp.tabs : []).filter(known).filter((tab) => !seen.has(tab) && seen.add(tab));
    if (tabs.length === 0) return null;
    let id = typeof grp.id === "string" && grp.id ? grp.id : `group-${++n}`;
    while (ids.has(id)) id = `group-${++n}`;
    ids.add(id);
    const read: PanelGroup<P> = { id, tabs, active: tabs.includes(grp.active as P) ? (grp.active as P) : tabs[0], folded: grp.folded === true };
    if (isSize(grp.size)) read.size = clamp(grp.size, SIZES.panelMin, MAX_SIZE);
    if (typeof grp.grow === "number" && Number.isFinite(grp.grow) && grp.grow > 0) read.grow = Math.min(MAX_GROW, grp.grow);
    return read;
  };
  const columns: LayoutColumn<P>[] = [];
  for (const value of body.columns) {
    if (!value || typeof value !== "object") continue;
    const col = value as Record<string, unknown>;
    const found = (Array.isArray(col.groups) ? col.groups : []).map(readGroup).filter((grp): grp is PanelGroup<P> => grp !== null);
    const column: LayoutColumn<P> = { id: typeof col.id === "string" && col.id ? col.id : `column-${columns.length + 1}`, groups: found };
    if (isSize(col.width) && col.width >= SIZES.columnMin) column.width = clamp(col.width, SIZES.columnMin, MAX_SIZE);
    columns.push(column);
  }
  const layout: WorkspaceLayout<P> = { columns, bottom: readGroup(body.bottom), filled: typeof body.filled === "string" ? body.filled : null };
  if (layout.bottom?.size !== undefined) layout.bottom.size = clamp(layout.bottom.size, SIZES.bottomMin, SIZES.bottomMax);
  if (body.fill === true) layout.fill = true;
  if (body.bottomHidden === true) layout.bottomHidden = true;
  return clean(layout);
}

/** Whether two layouts show the same: the same columns, groups, tabs, folds, fill and sizes. */
export function sameLayout<P extends string>(a: WorkspaceLayout<P>, b: WorkspaceLayout<P>): boolean {
  if (a === b) return true;
  const sized = (grp: PanelGroup<P>) => [grp.id, grp.tabs, grp.active, grp.folded, grp.size ?? null, grp.grow ?? null];
  const key = (layout: WorkspaceLayout<P>) =>
    JSON.stringify({
      columns: layout.columns.map((col) => [col.id, col.width ?? null, col.groups.map(sized)]),
      bottom: layout.bottom ? sized(layout.bottom) : null,
      filled: layout.filled,
      fill: layout.fill === true,
      bottomHidden: layout.bottomHidden === true,
    });
  return key(a) === key(b);
}

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { formatHistoryPeriod } from "@core/career-history";
import { laneKeyOf, workspaceTimeline, type TimelineRange } from "@core/home-workspace";
import type { WorkMapRole } from "@core/work-map";
import { HomePanel, type PanelControls } from "./HomePanel";
import "./home-workspace.css";

const RANGES: Array<{ value: TimelineRange; label: string }> = [
  { value: "5y", label: "5 years" },
  { value: "10y", label: "10 years" },
  { value: "all", label: "All" },
];

const NAVY = "#0d345e";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

/** Navy on light lane colours, white on dark ones: whichever reads better. */
function laneInk(color: string): string {
  const fill = luminance(color);
  const withWhite = 1.05 / (fill + 0.05);
  const withNavy = (fill + 0.05) / (luminance(NAVY) + 0.05);
  return withWhite >= withNavy ? "#fff" : NAVY;
}

/** A school's dashed edge on its white fill: the lane colour, darkened until it shows (3:1) on white. */
function laneEdge(color: string): string {
  const channels = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  for (let keep = 1; keep > 0; keep -= 0.05) {
    const hex = `#${channels.map((value) => Math.round(value * keep).toString(16).padStart(2, "0")).join("")}`;
    if (1.05 / (luminance(hex) + 0.05) >= 3) return hex;
  }
  return NAVY;
}

export function WorkspaceTimeline({
  roles,
  now,
  selectedId,
  onSelect,
  dimmed,
  onMoveToGroup,
  hiddenOnPage,
  onTogglePage,
  pageTogglesDisabled,
  panel,
}: {
  roles: WorkMapRole[];
  now: Date;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Bars this returns true for are drawn faded (Career History's kind filter). */
  dimmed?: (role: WorkMapRole) => boolean;
  /** When given, bars can be dragged onto another lane: a group lane gives its name, Work or School gives "". */
  onMoveToGroup?: (roleId: string, group: string) => void;
  /** Group keys kept off the published page. */
  hiddenOnPage?: string[];
  /** When given, each group lane has an eye that shows or hides it on the published page. */
  onTogglePage?: (groupKey: string) => void;
  /** The eyes show but can't be used (the page settings haven't loaded). */
  pageTogglesDisabled?: boolean;
  /** On Home: fold, fill and close. */
  panel?: PanelControls;
}) {
  const [range, setRange] = useState<TimelineRange>("all");
  const [hidden, setHidden] = useState<string[]>([]);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const { lanes, allLanes, first, last, undated } = useMemo(
    () => workspaceTimeline(roles, { now, range, hidden }),
    [roles, now, range, hidden],
  );
  const byId = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles]);

  const order = lanes
    .flatMap((lane, laneIndex) => lane.rows.flat().map((bar) => ({ bar, laneIndex })))
    .sort((a, b) => a.bar.start - b.bar.start || a.laneIndex - b.laneIndex)
    .map(({ bar }) => bar.roleId);
  const tabStop = selectedId && order.includes(selectedId) ? selectedId : (order[0] ?? null);

  const width = Math.max(1, last - first);
  const nowIndex = now.getFullYear() * 12 + now.getMonth();
  const firstYear = Math.ceil(first / 12);
  const lastYear = Math.floor((last - 1) / 12);
  const step = Math.max(1, Math.ceil((lastYear - firstYear) / 6));
  const years: number[] = [];
  for (let year = firstYear; year <= lastYear; year += step) years.push(year);
  const percent = (month: number) => `${((month - first) / width) * 100}%`;

  const groupKeyOf = (laneKey: string) => (laneKey.startsWith("group:") ? laneKey.slice("group:".length) : "");
  const offPage = (lane: { key: string; kind: string }) => lane.kind === "group" && (hiddenOnPage ?? []).includes(groupKeyOf(lane.key));

  function drop(lane: { key: string; kind: string; label: string }, roleId: string) {
    const role = byId.get(roleId);
    if (!role || !onMoveToGroup || laneKeyOf(role) === lane.key) return;
    // Work and School both mean "no group": a role with none has nowhere to go between them.
    if (lane.kind !== "group" && !laneKeyOf(role).startsWith("group:")) return;
    onMoveToGroup(roleId, lane.kind === "group" ? lane.label : "");
  }

  function move(id: string, event: KeyboardEvent<HTMLButtonElement>) {
    const at = order.indexOf(id);
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(id);
      return;
    }
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const target = order[at + delta];
    if (target) refs.current.get(target)?.focus();
  }

  return (
    <HomePanel
      title="Timeline"
      ariaLabel="Career timeline"
      className="home-ws-timeline"
      tour="overview"
      panel={panel}
      tools={
        <>
        <SegmentedControl
          label="Range"
          size="sm"
          value={range}
          onChange={(value) => setRange(value === "5y" || value === "10y" ? value : "all")}
        >
          {RANGES.map((item) => (
            <SegmentedControlItem key={item.value} value={item.value} label={item.label} />
          ))}
        </SegmentedControl>
        <div className="home-ws-toggles">
          {allLanes.map((lane) => {
            const shown = !hidden.includes(lane.key);
            return (
              <button
                key={lane.key}
                type="button"
                className="home-ws-toggle"
                aria-pressed={shown}
                onClick={() => setHidden((current) => (shown ? [...current, lane.key] : current.filter((key) => key !== lane.key)))}
              >
                <span className="home-ws-swatch" style={{ background: lane.color }} aria-hidden="true" />
                {lane.label}
              </button>
            );
          })}
        </div>
        {undated.length > 0 ? (
          <button type="button" className="home-ws-pill" onClick={() => onSelect(undated[0]!)}>
            {undated.length === 1 ? "1 role without dates" : `${undated.length} roles without dates`}
          </button>
        ) : null}
        </>
      }
    >

      {lanes.length === 0 ? (
        <p className="home-ws-empty">No roles in this view.</p>
      ) : (
        <div className="home-ws-plot">
          {lanes.map((lane) => (
            <div
              key={lane.key}
              className={`home-ws-lane${offPage(lane) ? " is-off-page" : ""}`}
              data-lane-key={lane.key}
              data-lane-label={lane.label}
              onDragOver={onMoveToGroup ? (event) => event.preventDefault() : undefined}
              onDrop={onMoveToGroup ? (event) => drop(lane, event.dataTransfer.getData("text/plain")) : undefined}
            >
              <div className="home-ws-lane-label">
                <span className="home-ws-lane-name" title={lane.label}>
                  {lane.label}
                </span>
                {onTogglePage && lane.kind === "group" ? (
                  <button
                    type="button"
                    className="home-ws-eye"
                    disabled={pageTogglesDisabled}
                    aria-pressed={offPage(lane)}
                    aria-label={offPage(lane) ? `Show ${lane.label} on your page` : `Hide ${lane.label} from your page`}
                    title={offPage(lane) ? "Hidden from your page" : "Shown on your page"}
                    onClick={() => onTogglePage(groupKeyOf(lane.key))}
                  >
                    <span aria-hidden="true">{offPage(lane) ? "◌" : "◉"}</span>
                  </button>
                ) : null}
              </div>
              <div className="home-ws-rows" style={{ height: `${lane.rows.length * 22}px` }}>
                {lane.rows.map((row, rowIndex) =>
                  row.map((item) => {
                    const role = byId.get(item.roleId);
                    if (!role) return null;
                    const about = [role.title, role.organization, formatHistoryPeriod(role.startDate, role.endDate, role.isCurrent)]
                      .filter(Boolean)
                      .join(" · ");
                    const classes = ["home-ws-bar"];
                    if (item.current) classes.push("is-current");
                    if (item.school) classes.push("is-school");
                    if (item.roleId === selectedId) classes.push("is-selected");
                    if (dimmed?.(role)) classes.push("is-dimmed");
                    return (
                      <button
                        key={item.roleId}
                        ref={(node) => {
                          if (node) refs.current.set(item.roleId, node);
                          else refs.current.delete(item.roleId);
                        }}
                        type="button"
                        className={classes.join(" ")}
                        style={{
                          left: percent(item.start),
                          width: `max(0.5rem, ${((item.end - item.start + 1) / width) * 100}%)`,
                          top: `${rowIndex * 22 + 2}px`,
                          ["--lane-color" as string]: lane.color,
                          // A school is drawn on white, so its label is navy and its edge carries the lane.
                          ["--lane-ink" as string]: item.school ? NAVY : laneInk(lane.color),
                          ...(item.school ? { ["--lane-edge" as string]: laneEdge(lane.color) } : {}),
                        }}
                        title={about}
                        aria-label={about}
                        aria-current={item.roleId === selectedId ? "true" : undefined}
                        tabIndex={item.roleId === tabStop ? 0 : -1}
                        draggable={onMoveToGroup ? true : undefined}
                        onDragStart={onMoveToGroup ? (event) => { event.dataTransfer.setData("text/plain", item.roleId); event.dataTransfer.effectAllowed = "move"; } : undefined}
                        onClick={() => onSelect(item.roleId)}
                        onKeyDown={(event) => move(item.roleId, event)}
                      >
                        <span className="home-ws-bar-label" aria-hidden="true">
                          {role.organization || role.title || "Role"}
                        </span>
                      </button>
                    );
                  }),
                )}
              </div>
            </div>
          ))}
          <div className="home-ws-overlay" aria-hidden="true">
            <div className="home-ws-now" style={{ left: percent(nowIndex) }}>
              <span>Now</span>
            </div>
            <div className="home-ws-axis">
              {years.map((year) => (
                <span key={year} style={{ left: percent(year * 12) }}>
                  {year}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </HomePanel>
  );
}

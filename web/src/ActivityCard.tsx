import { useTimeFormat } from "./time-format";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuDivider, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@astryxdesign/core/DropdownMenu";
import type { RoleSearchTarget } from "@core/role-search";
import { FEED_HEIGHT } from "@core/activity-choices";
import {
  activityKindOf,
  careerActivity,
  isNewActivity,
  type ActivityDayName,
  type ActivityItem,
  type ActivityKindFilter,
} from "@core/career-activity";
import type { WorkMapRole } from "@core/work-map";
import { ArrowDownUp, CheckCheck, ListFilter, Search } from "lucide-react";
import { useActivityChoices, useLastVisit } from "./activity-choices";
import { useShifts } from "./use-shifts";
import { HomePanel, type PanelControls } from "./HomePanel";
import "./activity-card.css";

/** The Filter's Show list, in order. */
const KINDS: Array<{ value: ActivityKindFilter; label: string }> = [
  { value: "shift", label: "Shifts" },
  { value: "edit", label: "Changes" },
  { value: "note", label: "Notes" },
  { value: "milestone", label: "Milestones" },
  { value: "achievement", label: "Achievements" },
];

const ALL_KINDS = KINDS.map((kind) => kind.value);

const KIND_LABEL: Record<ActivityItem["kind"], string> = {
  now: "Now",
  shift: "Next shift",
  start: "Start",
  end: "Left",
  milestone: "Milestone",
  event: "Event",
  note: "Note",
  achievement: "Achievement",
  person: "People",
  edit: "Change",
};

/** Each kind's mark in a row; its colour is in activity-card.css. */
const KIND_MARK: Record<ActivityItem["kind"], string> = {
  now: "●",
  shift: "◷",
  start: "◆",
  end: "◆",
  milestone: "◆",
  event: "◆",
  note: "✉",
  achievement: "★",
  person: "●",
  edit: "✎",
};

/** From this width the pane sits beside the list; narrower, it covers it. Matches activity-card.css. */
const WIDE = 640;

/** How far one arrow key on the grip moves the list's edge, in pixels. */
const GRIP_STEP = 20;

/** Where Open leads: a job's shifts, its History entry, or the job itself. */
function targetOf(item: ActivityItem): RoleSearchTarget | undefined {
  if (item.kind === "shift") return { settings: "shifts" };
  if (item.kind === "now") return undefined;
  return { history: item.id };
}

const keyOf = (item: ActivityItem) => `${item.roleId}:${item.id}`;
const kindName = (item: ActivityItem) => item.label ?? KIND_LABEL[item.kind];
const jobName = (role: WorkMapRole) => role.organization.trim() || role.title.trim();

/**
 * Every job's records as one feed: what's live now, then each change, note and
 * milestone under the day it happened, one line each. What came since the last
 * visit is marked. An entry opens in a reading pane, beside the list when the
 * panel is wide and over it when narrow; the pane opens its job.
 */
export function ActivityCard({
  roles,
  now,
  refreshKey,
  onOpen,
  panel,
}: {
  roles: WorkMapRole[];
  now: Date;
  /** Changes when shifts may have changed; they load again. */
  refreshKey?: unknown;
  /** Opens the job: at an entry of its History, at its shifts, or at the top. */
  onOpen: (roleId: string, target: RoleSearchTarget | undefined) => void;
  /** On Home: fold, fill and close. */
  panel?: PanelControls;
}) {
  const shifts = useShifts(refreshKey);
  const timeFormat = useTimeFormat();
  const [choices, change] = useActivityChoices();
  const [lastVisit, markSeen] = useLastVisit(now);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  /** The feed while it is shown; folding the panel removes it, and unfolding brings a new one. */
  const [feed, setFeed] = useState<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  /** The row whose entry the occupant just opened or closed, so the keyboard follows it. */
  const focusKey = useRef<string | null>(null);
  /** Wide enough for the pane to sit beside the list (activity-card.css's container query). */
  const [wide, setWide] = useState(false);
  const focusSearch = useRef(false);
  const [scrolled, setScrolled] = useState(false);
  const [dragging, setDragging] = useState(false);

  const named = roles.filter((role) => jobName(role));
  // A job that is gone no longer narrows the feed; the choice stays for when it loads.
  const job = choices.job && roles.some((role) => role.id === choices.job) ? choices.job : "";
  const { kinds, order, query } = choices;
  const searchOpen = choices.searchOpen || Boolean(query);
  const filters = kinds.length + (job ? 1 : 0);
  const narrowed = Boolean(query.trim()) || filters > 0;

  const everything = useMemo(() => careerActivity(roles, { now, shifts, timeFormat }).flatMap((day) => day.items), [roles, now, shifts, timeFormat]);
  // What the Filter counts: the search and the job, before the kinds. Every kind is
  // asked for, so Changes counts every edit it would show, even one to a note.
  const unkinded = useMemo(
    () => careerActivity(roles, { kinds: ALL_KINDS, query, roleId: job || null, now, shifts, timeFormat }).flatMap((day) => day.items),
    [roles, query, job, now, shifts, timeFormat],
  );
  // Every edit, even one the default list leaves out, so a new one Changes shows is counted and ✓ clears it.
  const allEdits = useMemo(() => careerActivity(roles, { kinds: ["edit"], now, shifts, timeFormat }).flatMap((day) => day.items), [roles, now, shifts, timeFormat]);
  const days = useMemo(
    () => careerActivity(roles, { kinds, order, query, roleId: job || null, now, shifts, timeFormat }),
    [roles, kinds, order, query, job, now, shifts, timeFormat],
  );

  // While searching or filtering, every day is open.
  const isFolded = (day: ActivityDayName) => !narrowed && choices.folded.includes(day);
  const shown = days.flatMap((day) => day.items);
  const rowsShown = days.flatMap((day) => (isFolded(day.day) ? [] : day.items));
  const isNew = (item: ActivityItem) => isNewActivity(item, lastVisit);
  const freshCount = allEdits.filter(isNew).length;
  // An entry a filter or search now hides is not read in the pane.
  const open = shown.find((item) => keyOf(item) === choices.open) ?? null;
  const openIndex = open ? rowsShown.indexOf(open) : -1;

  useEffect(() => {
    if (!feed) return;
    const measure = (width: number) => setWide(width >= WIDE);
    measure(feed.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0));
    observer.observe(feed);
    return () => observer.disconnect();
  }, [feed]);

  // While the pane covers the list, the list is out of the keyboard's reach.
  const covered = open !== null && !wide;
  const wasCovered = useRef(covered);

  // When the panel narrows and the pane comes over the list, the keyboard goes with it
  // (before the list turns inert and drops focus).
  useLayoutEffect(() => {
    const was = wasCovered.current;
    wasCovered.current = covered;
    if (!covered || was) return;
    if (sideRef.current?.contains(document.activeElement)) backRef.current?.focus({ preventScroll: true });
  }, [covered]);

  useEffect(() => {
    const key = focusKey.current;
    if (key === null) return;
    focusKey.current = null;
    if (covered) {
      backRef.current?.focus({ preventScroll: true });
      return;
    }
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])].find((button) => button.dataset.key === key);
    if (row) {
      row.scrollIntoView?.({ block: "nearest" });
      row.focus({ preventScroll: true });
    } else listRef.current?.focus({ preventScroll: true });
  }, [choices.open]);

  useEffect(() => {
    if (!searchOpen || !focusSearch.current) return;
    focusSearch.current = false;
    searchRef.current?.focus();
  }, [searchOpen]);

  /** Opens an entry in the pane, or closes the pane. The keyboard follows: into a pane that covers the list, else to the row. */
  function select(item: ActivityItem | null) {
    focusKey.current = item ? keyOf(item) : choices.open;
    change({ open: item ? keyOf(item) : "" });
  }

  function step(by: number) {
    if (rowsShown.length === 0) return;
    const index = openIndex < 0 ? (by > 0 ? 0 : rowsShown.length - 1) : Math.max(0, Math.min(rowsShown.length - 1, openIndex + by));
    select(rowsShown[index]!);
  }

  function onFeedKey(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("input")) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      step(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Escape" && open) {
      // Handled here, so the panel's own Escape leaves its size alone.
      event.preventDefault();
      select(null);
    }
  }

  function setHeight(height: number) {
    change({ height: Math.round(Math.max(FEED_HEIGHT.min, Math.min(FEED_HEIGHT.max, height))) });
  }

  function onGripDown(event: PointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    const grip = event.currentTarget;
    grip.setPointerCapture?.(event.pointerId);
    setDragging(true);
    const startY = event.clientY;
    const startHeight = choices.height;
    const move = (moved: globalThis.PointerEvent) => setHeight(startHeight + moved.clientY - startY);
    const up = () => {
      setDragging(false);
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  }

  function onGripKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    setHeight(choices.height + (event.key === "ArrowDown" ? GRIP_STEP : -GRIP_STEP));
  }

  function toTop() {
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrolled(false);
  }

  function toggleSearch() {
    focusSearch.current = !searchOpen;
    change(searchOpen ? { searchOpen: false, query: "" } : { searchOpen: true });
  }

  const filterMenu = (
    <DropdownMenu
      renderTrigger={(props) => (
        <button
          {...props}
          type="button"
          className={`activity-tool activity-filter${filters ? " is-on" : ""}`}
          aria-label={filters ? `Filter, ${filters} on` : "Filter"}
          title={filters ? `Filter · ${filters} on` : "Filter"}
        >
          <ListFilter size={14} aria-hidden="true" />
          {filters ? (
            <span className="activity-badge" aria-hidden="true">
              {filters}
            </span>
          ) : null}
        </button>
      )}
      alignment="end"
      // Anchored on every device: the default loads a bottom sheet for touch on first open.
      presentation="popover"
    >
      <DropdownMenuGroup title="Show">
        {KINDS.map((kind) => (
          <DropdownMenuCheckboxItem
            key={kind.value}
            label={kind.label}
            value={kinds.includes(kind.value)}
            hasCloseOnSelect={false}
            onChange={(checked) =>
              change({ kinds: KINDS.map((item) => item.value).filter((value) => (value === kind.value ? checked : kinds.includes(value))) })
            }
            endContent={<span className="activity-menu-count">{unkinded.filter((item) => activityKindOf(item) === kind.value).length}</span>}
          />
        ))}
      </DropdownMenuGroup>
      <DropdownMenuDivider />
      <DropdownMenuRadioGroup label="Job" value={job || "all"} hasCloseOnSelect={false} onChange={(value) => change({ job: value === "all" ? "" : value })}>
        <DropdownMenuRadioItem value="all" label="All jobs" />
        {named.map((role) => (
          <DropdownMenuRadioItem
            key={role.id}
            value={role.id}
            label={jobName(role)}
            endContent={<span className="activity-menu-count">{everything.filter((item) => item.roleId === role.id).length}</span>}
          />
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );

  const tools = (
    <>
      <button
        type="button"
        className={`activity-tool${searchOpen ? " is-on" : ""}`}
        aria-label="Search activity"
        aria-pressed={searchOpen}
        title="Search activity"
        onClick={toggleSearch}
      >
        <Search size={14} aria-hidden="true" />
      </button>
      {filterMenu}
      <button
        type="button"
        className="activity-tool activity-order"
        aria-label={order === "oldest" ? "Oldest first" : "Newest first"}
        title={order === "oldest" ? "Oldest first · click for newest first" : "Newest first · click for oldest first"}
        onClick={() => {
          change({ order: order === "oldest" ? "newest" : "oldest" });
          toTop();
        }}
      >
        <ArrowDownUp size={13} aria-hidden="true" />
        {order === "oldest" ? "Oldest" : "Newest"}
      </button>
      <button
        type="button"
        className="activity-tool"
        aria-label="Mark all as seen"
        title={freshCount ? `Mark all ${freshCount} as seen` : "Nothing new"}
        disabled={!freshCount}
        onClick={markSeen}
      >
        <CheckCheck size={14} aria-hidden="true" />
      </button>
    </>
  );

  const jobPicked = roles.find((role) => role.id === job);
  const filterWords = [KINDS.filter((kind) => kinds.includes(kind.value)).map((kind) => kind.label).join(", "), jobPicked ? jobName(jobPicked) : ""].filter(Boolean);

  // "Seen before this" goes above the first entry already seen, reading newest first.
  let sinceShown = order === "oldest" || !shown.some(isNew);

  return (
    <HomePanel title="Activity" titleId="activity-card-title" className="activity-card" panel={panel} tools={panel?.folded ? undefined : tools}>
      <div className="activity-feed" ref={setFeed} onKeyDown={onFeedKey}>
        <div className={`activity-split${open ? " has-open" : ""}`}>
          <div className="activity-side" ref={sideRef} inert={covered}>
            {searchOpen || filters ? (
              <div className="activity-tools">
                {searchOpen ? (
                  <label className="activity-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      ref={searchRef}
                      type="search"
                      placeholder="Search activity…"
                      aria-label="Search activity"
                      value={query}
                      onChange={(event) => change({ query: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        event.preventDefault();
                        change({ query: "", searchOpen: false });
                      }}
                    />
                  </label>
                ) : null}
                {filters ? (
                  <p className="activity-active">
                    Showing <b>{filterWords.join(" · ")}</b>
                    <button type="button" onClick={() => change({ kinds: [], job: "" })}>
                      Clear
                    </button>
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="activity-box" style={{ "--feed-h": `${choices.height}px` } as CSSProperties}>
              <div className="activity-list" ref={listRef} tabIndex={0} aria-label="Activity entries" onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}>
                {days.length === 0 ? (
                  <p className="activity-empty">
                    {narrowed ? "Nothing matches." : roles.length ? "Nothing recorded yet. Changes, notes and milestones show here." : "Add a job, and what you record about it shows here."}
                  </p>
                ) : (
                  days.map((day) => {
                    const folded = isFolded(day.day);
                    const dayFresh = day.items.filter(isNew).length;
                    return (
                      <div key={day.day} role="group" aria-label={day.day} className={`activity-day${folded ? " is-folded" : ""}`}>
                        <button
                          type="button"
                          className="activity-day-head"
                          aria-expanded={!folded}
                          disabled={narrowed}
                          onClick={() => change({ folded: folded ? choices.folded.filter((name) => name !== day.day) : [...choices.folded, day.day] })}
                        >
                          <span className="activity-chev" aria-hidden="true">
                            ▾
                          </span>
                          {day.day}
                          <span className="activity-day-count">
                            {day.items.length}
                            {dayFresh ? ` · ${dayFresh} new` : ""}
                          </span>
                        </button>
                        {folded ? null : (
                          <ul>
                            {day.items.flatMap((item) => {
                              const fresh = isNew(item);
                              const since = !sinceShown && day.day !== "Now" && !fresh;
                              if (since) sinceShown = true;
                              const words = [kindName(item), item.organization, item.text, item.when].filter(Boolean).join(" · ");
                              const row = (
                                <li key={keyOf(item)}>
                                  <button
                                    type="button"
                                    data-key={keyOf(item)}
                                    className={`activity-row is-${item.kind}${fresh ? " is-new" : ""}`}
                                    aria-label={fresh ? `${words}, new` : words}
                                    aria-current={open === item ? "true" : undefined}
                                    title={`${item.organization} · ${item.text}`}
                                    onClick={() => select(item)}
                                  >
                                    <span className="activity-mark" aria-hidden="true">
                                      {KIND_MARK[item.kind]}
                                    </span>
                                    <span className="activity-job">{item.organization}</span>
                                    <span className="activity-sum">{item.text}</span>
                                    <span className="activity-when">{item.when}</span>
                                  </button>
                                </li>
                              );
                              return since
                                ? [
                                    <li key="since" className="activity-since" role="separator">
                                      Seen before this
                                    </li>,
                                    row,
                                  ]
                                : [row];
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              {panel?.filled ? null : (
                <button
                  type="button"
                  className={`activity-grip${dragging ? " is-dragging" : ""}`}
                  aria-label="Resize the list"
                  title="Drag to make the list taller or shorter · double-click for the usual size"
                  onPointerDown={onGripDown}
                  onKeyDown={onGripKey}
                  onDoubleClick={() => setHeight(FEED_HEIGHT.usual)}
                />
              )}
            </div>
            <div className="activity-foot">
              <span>
                {shown.length} of {everything.length} entries
              </span>
              {freshCount ? <span className="activity-new">· {freshCount} new</span> : null}
              {scrolled ? (
                <button type="button" onClick={toTop}>
                  Back to the top
                </button>
              ) : null}
            </div>
          </div>
          {open ? (
            <section className="activity-entry" aria-label="Entry">
              <div className="activity-entry-head">
                <button type="button" ref={backRef} className="activity-back" onClick={() => select(null)}>
                  ‹ Back
                </button>
                <span className="activity-grow" />
                <button type="button" className="activity-tool" aria-label="Previous entry" title="Previous (↑)" disabled={openIndex <= 0} onClick={() => step(-1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="activity-tool"
                  aria-label="Next entry"
                  title="Next (↓)"
                  disabled={openIndex < 0 || openIndex >= rowsShown.length - 1}
                  onClick={() => step(1)}
                >
                  ↓
                </button>
                <button type="button" className="activity-tool" aria-label="Close the entry" title="Close (Esc)" onClick={() => select(null)}>
                  ✕
                </button>
              </div>
              <div className="activity-entry-body">
                <span className={`activity-kind is-${open.kind}`}>{kindName(open)}</span>
                <h3>{open.text}</h3>
                <p className="activity-meta">{[open.organization, open.when || open.stamp, isNew(open) ? "new" : ""].filter(Boolean).join(" · ")}</p>
                {open.changes?.length ? (
                  <dl className="activity-diff">
                    {open.changes.map((field) => (
                      <div key={field.label}>
                        <dt>{field.label}</dt>
                        <dd>
                          <del>{field.was || "—"}</del> → <ins>{field.now || "—"}</ins>
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div className="activity-entry-acts">
                  <button type="button" className="is-primary" onClick={() => onOpen(open.roleId, targetOf(open))}>
                    Open {open.organization}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <div className="activity-entry is-empty">
              <p>
                Pick an entry to read it here.
                <small>
                  <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Esc</kbd> closes
                </small>
              </p>
            </div>
          )}
        </div>
      </div>
    </HomePanel>
  );
}

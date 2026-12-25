import { clock, clockRange } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useCalendarDays, useCalendarNavigation, type ISODateString } from "@astryxdesign/core/Calendar";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, TriangleAlert } from "lucide-react";
import {
  comingUp,
  filterSchedule,
  hoursLabel,
  itemsOn,
  localDay,
  kindsOn,
  scheduleFilters,
  scheduleItems,
  shiftClashes,
  weekHours,
  type ScheduleFeed,
  type ScheduleFilter,
  type ScheduleItem,
  type ScheduleKind,
} from "@core/home-schedule";
import { shiftTimes } from "@core/role-shifts";
import { nextShift, restGaps, restLabel, weekTitle } from "@core/shift-week";
import { ScheduleWeek } from "./ScheduleWeek";
import { ScheduleYear } from "./ScheduleYear";
import { holdsToday, periodStart, stepPeriod, type ScheduleView } from "@core/schedule-periods";
import { InterviewForm, OfferForm, TaskForm } from "./ScheduleForms";
import { ShiftForm, type ShiftRole } from "./ShiftForm";
import { HomePanel, type PanelControls } from "./HomePanel";
import "./schedule-card.css";

/** How many items Coming up shows before "Show all". */
const FIRST_ITEMS = 4;

/** Whether Coming up is folded, kept on this computer. */
const FOLDED_KEY = "docier:schedule-coming-up-folded";

function readFolded(): boolean {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Which of the card's filters is picked, kept on this computer. */
const FILTER_KEY = "docier:schedule-filter";

function readFilter(): ScheduleFilter {
  try {
    const saved = window.localStorage.getItem(FILTER_KEY);
    return saved === "shifts" || saved === "rest" ? saved : "all";
  } catch {
    return "all";
  }
}

function writeFilter(filter: ScheduleFilter) {
  try {
    if (filter === "all") window.localStorage.removeItem(FILTER_KEY);
    else window.localStorage.setItem(FILTER_KEY, filter);
  } catch {
    // Storage can be unavailable; the filter then lasts only while Home is open.
  }
}

/** Whether the card shows a week, a month or a year, kept on this computer: how Schedule opens. */
const VIEW_KEY = "docier:schedule-view";

const VIEW_NAMES: Record<ScheduleView, string> = { week: "Week", month: "Month", year: "Year" };
const STEP_NAMES: Record<ScheduleView, string> = { week: "week", month: "month", year: "year" };

function readView(): ScheduleView {
  try {
    const saved = window.localStorage.getItem(VIEW_KEY);
    return saved === "week" || saved === "year" ? saved : "month";
  } catch {
    return "month";
  }
}

function writeView(view: ScheduleView) {
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Storage can be unavailable; the view then lasts only while Home is open.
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

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];


function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

function shiftDay(day: string, by: number): string {
  const date = parseDay(day);
  return localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() + by));
}

/** "2026-12-15" → "2026-12-01", the first day of its month. */
function monthOf(day: string): ISODateString {
  return `${day.slice(0, 7)}-01` as ISODateString;
}

function dayName(day: string): string {
  const date = parseDay(day);
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function shortDay(day: string): string {
  const date = parseDay(day);
  return `${WEEKDAYS[date.getDay()]!.slice(0, 3)} ${date.getDate()}`;
}

function kindName(kind: ScheduleKind): string {
  return kind === "shift" ? "Shift" : kind === "interview" ? "Interview" : kind === "offer" ? "Offer decision" : "Task";
}

/** The month, and what is coming up, from shifts, interviews, offer decisions and dated tasks. */
export function ScheduleCard({
  today,
  refreshKey = 0,
  canAddApplicationItems,
  onOpenOpportunities,
  onSetUpShifts,
  onShiftsChanged,
  panel,
  onBusyChange,
}: {
  today: Date;
  /** A change reloads the schedule; while a form is open the reload waits for it to close. */
  refreshKey?: number;
  canAddApplicationItems: boolean;
  onOpenOpportunities: () => void;
  /** Opens a role's named shifts in its settings, from the shift form. */
  onSetUpShifts?: (roleId: string) => void;
  /** After a shift is added, changed or removed here, so other cards can show it. */
  onShiftsChanged?: () => void;
  /** On Home: fold, fill and close. */
  panel?: PanelControls;
  /** Whether a form has input or a save is under way, so Home can keep the panel as it is meanwhile. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const todayDay = localDay(today);
  const timeFormat = useTimeFormat();
  const [feed, setFeed] = useState<ScheduleFeed | null>(null);
  const [roles, setRoles] = useState<ShiftRole[]>([]);
  const [restMinimum, setRestMinimum] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<ScheduleView>(readView);
  // The first day of the week, month or year on show. Not remembered: Schedule opens on today's period.
  const [start, setStart] = useState(() => periodStart(mode, todayDay));
  // Home left open past midnight: a period that held today follows it into the next one,
  // and a day picked in the period it leaves goes with it.
  const seenToday = useRef(todayDay);
  const shownStart = useRef(start);
  shownStart.current = start;
  useEffect(() => {
    const before = seenToday.current;
    seenToday.current = todayDay;
    if (before === todayDay) return;
    const current = shownStart.current;
    if (!holdsToday(mode, current, before)) return;
    const following = periodStart(mode, todayDay);
    if (following === current) return;
    setStart(following);
    setStop(null);
    setPicked(null);
  }, [todayDay, mode]);
  // The month on show, as its first day; Astryx lays out its weeks and names it.
  const shownMonth = monthOf(start) as ISODateString;
  const setShownMonth = (month: string) => setStart(monthOf(month));
  const navigation = useCalendarNavigation({ focusDate: shownMonth, onFocusDateChange: setShownMonth });
  const calendarMonth = navigation.visibleCalendarMonths[0]!;
  const { days, weeks, dayNames } = useCalendarDays({ year: calendarMonth.year, month: calendarMonth.month, hasVariableRowCount: true });
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // A view picked from the menu keeps keyboard focus on the view button.
  const sectionRef = useRef<HTMLElement>(null);
  const viewSwitched = useRef(false);
  useEffect(() => {
    if (!viewSwitched.current) return;
    viewSwitched.current = false;
    sectionRef.current?.querySelector<HTMLButtonElement>('button[aria-label^="View:"]')?.focus();
  }, [mode]);
  const [folded, setFolded] = useState(readFolded);
  const listId = useId();

  function toggleFolded() {
    const next = !folded;
    setFolded(next);
    writeFolded(next);
  }
  const [focusDay, setFocusDay] = useState<string | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const cells = useRef(new Map<string, HTMLButtonElement>());
  const live = useRef(true);
  const latest = useRef(0);
  const loaded = useRef(false);
  // Each opening of a form has its own number, so a save from an earlier one can't close it.
  const [form, setForm] = useState<{ kind: ScheduleKind; id: string | null; opening: number } | null>(null);
  const openings = useRef(0);
  function openForm(kind: ScheduleKind, id: string | null) {
    setForm({ kind, id, opening: ++openings.current });
  }
  // Closes the form only if it is still the opening this render shows: a save started there
  // may land after Schedule folded and another form opened.
  const shownOpening = form?.opening;
  const closeForm = () => setForm((open) => (open?.opening === shownOpening ? null : open));
  // The opening that has been typed or chosen in; and how many saves or removals are under way.
  const [inputIn, setInputIn] = useState<number | null>(null);
  const [saves, setSaves] = useState(0);
  const onSaving = useCallback((saving: boolean) => setSaves((count) => count + (saving ? 1 : -1)), []);
  // Marks the opening shown now as having input: typed, or picked from a chooser.
  const markInput = () => setInputIn(shownOpening ?? null);
  const busy = (form !== null && inputIn === form.opening) || saves > 0;
  const reportBusy = useRef(onBusyChange);
  reportBusy.current = onBusyChange;
  useEffect(() => {
    reportBusy.current?.(busy);
  }, [busy]);
  // Gone from Home, it holds nothing.
  useEffect(() => () => reportBusy.current?.(false), []);
  // Read by a reload as it lands: with a form open, the schedule on screen stays put until it closes.
  const formOpenNow = useRef(false);
  formOpenNow.current = form !== null;
  const [stale, setStale] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      // Taken here, so a filled panel isn't also restored.
      event.preventDefault();
      setMenuOpen(false);
      triggerRef.current?.focus();
    }
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);

  /** Loads the schedule again. Forms call it after a change. */
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [response, shiftResponse, settingsResponse] = await Promise.all([
        fetch("/api/career-management"),
        fetch("/api/shifts"),
        fetch("/api/home-settings"),
      ]);
      if (!response.ok || !shiftResponse.ok || !settingsResponse.ok) throw new Error("load failed");
      const settingsBody = (await settingsResponse.json()) as { settings: { restMinimumHours: number } };
      const body = (await response.json()) as ScheduleFeed;
      const shiftBody = (await shiftResponse.json()) as { shifts: NonNullable<ScheduleFeed["shifts"]>; roles: ShiftRole[] };
      if (live.current && request === latest.current) {
        if (formOpenNow.current && loaded.current) {
          // Started before the form opened; load again once it closes.
          setStale(true);
          return;
        }
        setFeed({ ...body, shifts: shiftBody.shifts });
        setRoles(shiftBody.roles);
        setRestMinimum(settingsBody.settings.restMinimumHours);
        loaded.current = true;
        setFailed(false);
      }
    } catch {
      // A schedule already on screen stays; the failure shows only when nothing has loaded.
      if (live.current && request === latest.current) setFailed(!loaded.current);
    }
  }, []);

  useEffect(() => {
    live.current = true;
    void reload();
    return () => {
      live.current = false;
    };
  }, [reload]);

  const seenKey = useRef(refreshKey);
  useEffect(() => {
    if (refreshKey === seenKey.current) return;
    seenKey.current = refreshKey;
    setStale(true);
  }, [refreshKey]);
  // Several changes while a form is open make one reload, after it closes.
  const formOpen = form !== null;
  useEffect(() => {
    if (!stale || formOpen) return;
    setStale(false);
    void reload();
  }, [stale, formOpen, reload]);

  const [filter, setFilter] = useState<ScheduleFilter>(readFilter);
  const allItems = useMemo(() => (feed ? scheduleItems(feed) : []), [feed]);
  const filters = useMemo(() => scheduleFilters(allItems, canAddApplicationItems), [allItems, canAddApplicationItems]);
  // With nothing to tell apart, a saved filter doesn't hide anything.
  const shown = filters.length > 0 ? filter : "all";
  const items = useMemo(() => filterSchedule(allItems, shown), [allItems, shown]);
  const clashes = useMemo(() => shiftClashes(allItems), [allItems]);
  // Until the minimum arrives there are no notes, so a wrong default never flashes.
  const rest = useMemo(() => (restMinimum === null ? new Map() : restGaps(allItems, restMinimum)), [allItems, restMinimum]);
  const weekMinutes = useMemo(() => (feed ? weekHours(feed, todayDay) : 0), [feed, todayDay]);
  const upcoming = useMemo(() => comingUp(items, todayDay), [items, todayDay]);
  const next = useMemo(() => nextShift(allItems, today, timeFormat), [allItems, today, timeFormat]);

  useEffect(() => {
    if (!focusDay) return;
    const node = cells.current.get(focusDay);
    if (node) {
      node.focus();
      setFocusDay(null);
    }
  }, [focusDay, days]);

  function step(by: number) {
    setStart((current) => stepPeriod(mode, current, by));
    setStop(null);
    // A picked day belongs to the period it was picked in.
    setPicked(null);
  }

  /** Shows another view, at the period that holds what was on show (or today, when that held today).
   * Only a pick from the view menu saves how Schedule opens, so another window's pick isn't overwritten. */
  function choose(view: ScheduleView, at?: string) {
    const anchor = at ?? (holdsToday(mode, start, todayDay) ? todayDay : start);
    setMode(view);
    setStart(periodStart(view, anchor));
    setStop(null);
    setPicked(null);
  }
  const nextRef = useRef<HTMLButtonElement>(null);
  const atToday = holdsToday(mode, start, todayDay);

  const inGrid = (day: string) => days.some((cell) => cell.iso === day);
  const firstOfMonth = days.find((cell) => !cell.isOutside)?.iso ?? days[0]?.iso ?? null;
  const tabStop = stop && inGrid(stop) ? stop : picked && inGrid(picked) ? picked : inGrid(todayDay) ? todayDay : firstOfMonth;

  function move(day: string, event: KeyboardEvent<HTMLButtonElement>) {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" ? -7 : event.key === "ArrowDown" ? 7 : 0;
    if (by === 0) return;
    event.preventDefault();
    const target = shiftDay(day, by);
    if (!inGrid(target)) setShownMonth(monthOf(target));
    setStop(target);
    setFocusDay(target);
  }

  function row(item: ScheduleItem) {
    const range = item.kind === "shift" && item.time && item.until ? shiftTimes(item.time, item.until, timeFormat) : null;
    const shown = item.time ? clock(item.time, timeFormat) : null;
    const time = range ?? shown ?? "Due";
    const overlaps = clashes.get(item.id) ?? [];
    const gap = rest.get(item.id);
    const spoken = overlaps.map((c) => `, overlaps ${c.with.title} ${clockRange(c.from, c.to, timeFormat)}`).join("") + (gap ? `, ${restLabel(gap)}` : "");
    return (
      <li key={`${item.kind}-${item.id}`}>
        <button
          type="button"
          className={`sched-item is-${item.kind}${item.done ? " is-done" : ""}${overlaps.length > 0 ? " is-clash" : ""}`}
          aria-label={`${item.title}, ${item.detail}, ${range ?? shown ?? "due"}${spoken}`}
          onClick={() => openForm(item.kind, item.id)}
        >
          <span className="sched-time">{time}</span>
          <span className={`sched-mark is-${item.kind}`} title={kindName(item.kind)} aria-hidden="true" />
          <span className="sched-text">
            <span className="sched-title">{item.title}</span>
            <span className="sched-detail">{item.detail}</span>
            {overlaps.map((c) => (
              <span key={c.with.id} className="sched-clash-note" aria-hidden="true">
                <TriangleAlert size={12} aria-hidden="true" />
                {`Overlaps ${c.with.title} · ${c.with.detail}, ${clockRange(c.from, c.to, timeFormat)}`}
              </span>
            ))}
            {gap ? (
              <span className="sched-rest-note" aria-hidden="true">
                <TriangleAlert size={12} aria-hidden="true" />
                {restLabel(gap)}
              </span>
            ) : null}
          </span>
        </button>
      </li>
    );
  }

  function list() {
    if (failed) return <p className="sched-note">Could not load your schedule.</p>;
    if (!feed) return null;
    if (picked) {
      const day = itemsOn(items, picked);
      return (
        <>
          <div className="sched-list-head">
            <h3 className="sched-heading">{`${WEEKDAYS[parseDay(picked).getDay()]} ${parseDay(picked).getDate()}`}</h3>
            <button type="button" className="sched-link" onClick={() => setPicked(null)}>
              Coming up
            </button>
          </div>
          {day.length === 0 ? <p className="sched-note">Nothing on this day.</p> : <ul className="sched-items">{day.map(row)}</ul>}
        </>
      );
    }
    // With nothing ahead, the calendar says enough on its own.
    const total = upcoming.overdue.length + upcoming.days.reduce((n, d) => n + d.items.length, 0);
    if (total === 0) return null;
    const overdueCount = upcoming.overdue.length;
    const foldedLabel = `Coming up · ${total}${overdueCount > 0 ? ` · ${overdueCount} overdue` : ""}`;
    const head = (
      <div className="sched-list-head">
        <h3 className="sched-heading">
          <button
            type="button"
            className="sched-fold"
            aria-expanded={!folded}
            aria-controls={folded ? undefined : listId}
            aria-label={folded ? foldedLabel : "Coming up"}
            onClick={toggleFolded}
          >
            <ChevronDown size={14} aria-hidden="true" className={folded ? "sched-fold-icon is-folded" : "sched-fold-icon"} />
            Coming up
            {folded ? <span className="sched-fold-count">{` · ${total}`}</span> : null}
            {folded && overdueCount > 0 ? <span className="sched-fold-overdue">{` · ${overdueCount} overdue`}</span> : null}
          </button>
        </h3>
        {!folded && total > FIRST_ITEMS ? (
          <button type="button" className="sched-link" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${total}`}
          </button>
        ) : null}
      </div>
    );
    if (folded) return head;
    let room = all ? Infinity : FIRST_ITEMS;
    const take = (list: ScheduleItem[]) => {
      const part = list.slice(0, room);
      room -= part.length;
      return part;
    };
    const overdue = take(upcoming.overdue);
    const days = upcoming.days.map((d) => ({ day: d.day, items: take(d.items) })).filter((d) => d.items.length > 0);
    return (
      <>
        {head}
        <div id={listId}>
        {overdue.length > 0 ? (
          <>
            <h4 className="sched-day is-overdue">Overdue</h4>
            <ul className="sched-items">{overdue.map(row)}</ul>
          </>
        ) : null}
        {days.map((d) => (
          <div key={d.day}>
            <h4 className="sched-day">{d.day === todayDay ? `Today · ${shortDay(d.day)}` : shortDay(d.day)}</h4>
            <ul className="sched-items">{d.items.map(row)}</ul>
          </div>
        ))}
        </div>
      </>
    );
  }

  const listed = list();

  // Week, Month or Year, in the panel's header.
  const viewMenu = (
    <DropdownMenu
      // A compact picker that fits Schedule's header beside ‹ Today › and ＋.
      renderTrigger={(props) => (
        <button {...props} type="button" className="sched-view" aria-label={`View: ${VIEW_NAMES[mode]}`} title="How Schedule opens">
          {VIEW_NAMES[mode]}
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      )}
      alignment="end"
      // Anchored on every device: the default loads a bottom sheet for touch on first open.
      presentation="popover"
    >
      <DropdownMenuRadioGroup
        label="View"
        value={mode}
        onChange={(value) => {
          const chosen = value === "week" || value === "year" ? value : "month";
          if (chosen !== mode) viewSwitched.current = true;
          writeView(chosen);
          choose(chosen);
        }}
      >
        <DropdownMenuRadioItem value="week" label="Week" />
        <DropdownMenuRadioItem value="month" label="Month" />
        <DropdownMenuRadioItem value="year" label="Year" />
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );

  return (
    <HomePanel
      sectionRef={sectionRef}
      title="Schedule"
      className="sched"
      tour="schedule"
      panel={panel}
      tools={
        <>
          <span className="sched-step" role="group" aria-label="Move through the calendar">
            <button type="button" className="sched-step-btn" aria-label={`Previous ${STEP_NAMES[mode]}`} title={`Previous ${STEP_NAMES[mode]}`} onClick={() => step(-1)}>
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button type="button" className="sched-step-btn sched-today" aria-label="Back to today" title="Back to today" disabled={atToday} onClick={() => {
                choose(mode, todayDay);
                // Today turns itself off; the keyboard stays in the control.
                nextRef.current?.focus();
              }}>
              Today
            </button>
            <button ref={nextRef} type="button" className="sched-step-btn" aria-label={`Next ${STEP_NAMES[mode]}`} title={`Next ${STEP_NAMES[mode]}`} onClick={() => step(1)}>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </span>
          {/* The menu's hidden parts sit inside, so they take no gap in the header. */}
          <span className="sched-view-wrap">{viewMenu}</span>
          <div
            className="sched-add-wrap"
            ref={wrapRef}
            onBlur={(event) => {
              // Focus left the button and its list: the list closes.
              if (!wrapRef.current?.contains(event.relatedTarget as Node | null)) setMenuOpen(false);
            }}
          >
            <button
              ref={triggerRef}
              type="button"
              className="sched-add"
              aria-label="Add to schedule"
              // The forms need the schedule; until it loads, an opened form would never show.
              disabled={!feed}
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <Plus size={15} aria-hidden="true" />
            </button>
            {menuOpen ? (
              // Pressing a choice doesn't move focus first, so the list stays open for the click.
              <div className="sched-add-menu" id={menuId} onMouseDown={(event) => event.preventDefault()}>
                {(canAddApplicationItems ? (["shift", "interview", "offer", "task"] as const) : (["shift", "task"] as const)).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      // The forms sit in the panel's body, which a folded panel leaves out.
                      if (panel?.folded) panel.onFold();
                      openForm(kind, null);
                    }}
                  >
                    {kindName(kind)}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </>
      }
    >
      {next ? (
        <button type="button" className="sched-next" title={next.text} onClick={() => openForm(next.item.kind, next.item.id)}>
          {next.text}
        </button>
      ) : null}
      {filters.length > 0 ? (
        <SegmentedControl
          label="Show"
          size="sm"
          value={shown}
          onChange={(value) => {
            const next: ScheduleFilter = value === "shifts" || value === "rest" ? value : "all";
            setFilter(next);
            writeFilter(next);
          }}
        >
          {filters.map((item) => (
            <SegmentedControlItem
              key={item.value}
              value={item.value}
              label={item.label}
              icon={
                item.value === "all" ? undefined : (
                  <span aria-hidden="true" className={`sched-dot ${item.value === "shifts" ? "is-shift" : "is-task"}`} />
                )
              }
            />
          ))}
        </SegmentedControl>
      ) : null}
      <div className="sched-period-row">
        <h3 className="sched-period" aria-live="polite">
          {mode === "week" ? weekTitle(start) : mode === "year" ? start.slice(0, 4) : navigation.monthYearLabel}
        </h3>
        {weekMinutes > 0 && atToday ? <span className="sched-week-hours">{`${hoursLabel(weekMinutes)} this week`}</span> : null}
      </div>
      {mode === "week" ? (
        <ScheduleWeek items={items} today={todayDay} start={start} rest={rest} onOpen={(item) => openForm(item.kind, item.id)} />
      ) : mode === "year" ? (
        <ScheduleYear items={items} today={todayDay} year={Number(start.slice(0, 4))} onOpenMonth={(first) => {
          // The month button goes; the keyboard moves to the view button.
          viewSwitched.current = true;
          choose("month", first);
        }} />
      ) : (
        <>
      <div role="grid" className="sched-grid" aria-label={navigation.monthYearLabel}>
        <div role="row" className="sched-week">
          {dayNames.map((name, i) => (
            <span key={i} role="columnheader" className="sched-weekday" aria-label={WEEKDAYS[i]}>
              {name}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]!.iso} role="row" className="sched-week">
            {week.map((cell) => {
              const day = cell.iso;
              const onDay = itemsOn(items, day);
              const count = onDay.length;
              const clash = onDay.some((item) => clashes.has(item.id));
              const isToday = day === todayDay;
              const name = `${dayName(day)}${count > 0 ? `, ${count} ${count === 1 ? "item" : "items"}` : ""}${clash ? ", shifts overlap" : ""}`;
              const classes = ["sched-day-cell"];
              if (clash) classes.push("is-clash");
              if (cell.isOutside) classes.push("is-outside");
              if (isToday) classes.push("is-today");
              if (day === picked) classes.push("is-picked");
              return (
                <span key={day} role="gridcell" className="sched-cell">
                  <button
                    type="button"
                    className={classes.join(" ")}
                    ref={(node) => {
                      if (node) cells.current.set(day, node);
                      else cells.current.delete(day);
                    }}
                    aria-label={name}
                    aria-pressed={day === picked}
                    aria-current={isToday ? "date" : undefined}
                    tabIndex={day === tabStop ? 0 : -1}
                    onClick={() => {
                      setPicked(day === picked ? null : day);
                      setStop(day);
                    }}
                    onKeyDown={(event) => move(day, event)}
                  >
                    <span className="sched-num" aria-hidden="true">
                      {cell.dayNumber}
                    </span>
                    <span className="sched-dots" aria-hidden="true">
                      {kindsOn(items, day).slice(0, 3).map((kind) => (
                        <span key={kind} className={`sched-dot is-${kind}`} />
                      ))}
                    </span>
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
        </>
      )}
      {listed ? <div className="sched-list">{listed}</div> : null}
      {feed ? (
        // Hears input from whichever form is open, through its dialog.
        <div className="sched-forms" onInput={markInput} onChange={markInput}>
          <ShiftForm
            feed={feed}
            roles={roles}
            restMinimumHours={restMinimum}
            editing={form?.kind === "shift" && form.id ? { shiftId: form.id } : null}
            isOpen={form?.kind === "shift"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={() => {
              void reload();
              onShiftsChanged?.();
            }}
            onSetUpShifts={onSetUpShifts}
          />
          <TaskForm
            feed={feed}
            editing={form?.kind === "task" && form.id ? { taskId: form.id } : null}
            isOpen={form?.kind === "task"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={() => void reload()}
          />
          <InterviewForm
            feed={feed}
            editing={form?.kind === "interview" && form.id ? { interviewId: form.id } : null}
            isOpen={form?.kind === "interview"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={() => void reload()}
            onOpenOpportunities={() => {
              setForm(null);
              onOpenOpportunities();
            }}
          />
          <OfferForm
            feed={feed}
            editing={form?.kind === "offer" && form.id ? { offerId: form.id } : null}
            isOpen={form?.kind === "offer"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={() => void reload()}
            onOpenOpportunities={() => {
              setForm(null);
              onOpenOpportunities();
            }}
          />
        </div>
      ) : null}
    </HomePanel>
  );
}

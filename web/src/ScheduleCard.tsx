import { clock, clockRange } from "@core/clock";
import { useTimeFormat } from "./time-format";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useCalendarDays, useCalendarNavigation, type ISODateString } from "@astryxdesign/core/Calendar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { ChevronDown, ChevronLeft, ChevronRight, ListFilter, Plus, TriangleAlert } from "lucide-react";
import {
  comingUp,
  filterSchedule,
  hoursLabel,
  itemsOn,
  localDay,
  scheduleJobIds,
  scheduleKinds,
  paydayWindow,
  scheduleItems,
  undatedItems,
  shiftClashes,
  weekHours,
  type ScheduleFeed,
  type ScheduleKindFilter,
  type ScheduleShow,
  type ScheduleItem,
  type ScheduleKind,
} from "@core/home-schedule";
import { shiftTimes } from "@core/role-shifts";
import { nextShift, restGaps, restLabel, weekTitle } from "@core/shift-week";
import { ScheduleWeek } from "./ScheduleWeek";
import { ScheduleYear } from "./ScheduleYear";
import { holdsToday, periodStart, pickTarget, stepPeriod, type ScheduleView } from "@core/schedule-periods";
import { monthLanes, spanText } from "@core/schedule-month";
import { InterviewForm, KindTabs, OfferForm, TaskForm, type AddKind } from "./ScheduleForms";
import { EventForm } from "./EventForm";
import { ScheduleItemCard } from "./ScheduleItemCard";
import { PeriodPicker } from "./PeriodPicker";
import { ShiftForm, type ShiftRole } from "./ShiftForm";
import { HomePanel, type PanelControls } from "./HomePanel";
import "./schedule-card.css";


/** Whether Coming up is folded, kept on this computer. */
const FOLDED_KEY = "docier:schedule-coming-up-folded";

function readFolded(): boolean {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}

/** What the card's Filter narrows to, kept on this computer. */
const FILTER_KEY = "docier:schedule-filter";
const KIND_FILTERS: ScheduleKindFilter[] = ["shifts", "events", "pay", "rest"];
const SHOW_EVERYTHING: ScheduleShow = { kinds: [], job: "" };

function readFilter(): ScheduleShow {
  try {
    const saved = window.localStorage.getItem(FILTER_KEY);
    if (!saved) return SHOW_EVERYTHING;
    // Before the Filter icon, one kind was kept on its own.
    if ((KIND_FILTERS as string[]).includes(saved)) return { kinds: [saved as ScheduleKindFilter], job: "" };
    const parsed = JSON.parse(saved) as { kinds?: unknown; job?: unknown };
    return {
      kinds: Array.isArray(parsed.kinds) ? KIND_FILTERS.filter((kind) => (parsed.kinds as unknown[]).includes(kind)) : [],
      job: typeof parsed.job === "string" ? parsed.job : "",
    };
  } catch {
    return SHOW_EVERYTHING;
  }
}

function writeFilter(show: ScheduleShow) {
  try {
    if (show.kinds.length === 0 && !show.job) window.localStorage.removeItem(FILTER_KEY);
    else window.localStorage.setItem(FILTER_KEY, JSON.stringify(show));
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
  return kind === "event" ? "Event" : kind === "shift" ? "Shift" : kind === "pay" ? "Payday" : kind === "interview" ? "Interview" : kind === "offer" ? "Offer decision" : "Task";
}

/** The month, and what is coming up, from events, shifts, interviews, offer decisions and dated tasks. */
export function ScheduleCard({
  today,
  refreshKey = 0,
  canAddApplicationItems,
  onOpenOpportunities,
  onShiftsChanged,
  panel,
  hideWhenEmpty = false,
  onBusyChange,
}: {
  today: Date;
  /** A change reloads the schedule; while a form is open the reload waits for it to close. */
  refreshKey?: number;
  canAddApplicationItems: boolean;
  onOpenOpportunities: () => void;
  /** After a shift is added, changed or removed here, so other cards can show it. */
  onShiftsChanged?: () => void;
  /** On Home: fold, fill and close. */
  panel?: PanelControls;
  /** Shows only once loaded with something on it (Home with no jobs or schools: a task or event can outlive its job). */
  hideWhenEmpty?: boolean;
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
  // Interviews and offers open here only to change, while their own area is left out.
  // Each opening of a form has its own number, so a save from an earlier one can't close it.
  const [form, setForm] = useState<{ kind: AddKind | "interview" | "offer"; id: string | null; opening: number } | null>(null);
  const openings = useRef(0);
  function openForm(kind: AddKind | "interview" | "offer", id: string | null) {
    setForm({ kind, id, opening: ++openings.current });
  }
  const shownOpening = form?.opening;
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
  // A new item's title and day, kept while you switch between Event, Shift and Task.
  const [draft, setDraft] = useState<{ title: string; day: string | undefined }>({ title: "", day: undefined });
  const [reading, setReading] = useState<{ item: ScheduleItem; anchor: HTMLElement } | null>(null);
  // The card open now, so a removal that finishes later can tell whether its own card is still the one open.
  const readingNow = useRef(reading);
  readingNow.current = reading;
  // What Edit was pressed on: Cancel goes back to reading it.
  const [editedFrom, setEditedFrom] = useState<{ item: ScheduleItem; anchor: HTMLElement } | null>(null);
  const [picking, setPicking] = useState<HTMLElement | null>(null);
  // Read by a reload as it lands: with a form open, the schedule on screen stays put until it closes.
  const formOpenNow = useRef(false);
  formOpenNow.current = form !== null;
  const [stale, setStale] = useState(false);
  // Paydays that couldn't be loaded: "load" when none have, "refresh" when the last ones loaded stay on show.
  const feedHadPay = useRef(false);
  const [payTrouble, setPayTrouble] = useState<"load" | "refresh" | null>(null);
  /** Loads the schedule again. Forms call it after a change. */
  const reload = useCallback(async () => {
    const request = ++latest.current;
    // Paydays are extra: asked for alongside, but Schedule shows without waiting for them.
    type PayBody = Omit<NonNullable<ScheduleFeed["pay"]>, "from" | "to">;
    const payRequest: Promise<PayBody | null> = fetch("/api/pay-schedules")
      .then((payResponse) => (payResponse.ok ? (payResponse.json() as Promise<PayBody>) : null))
      .catch(() => null);
    try {
      const [response, shiftResponse, settingsResponse, eventResponse] = await Promise.all([
        fetch("/api/career-management"),
        fetch("/api/shifts"),
        // Settings only set the rest warning: Schedule still shows without them.
        fetch("/api/home-settings").catch(() => null),
        fetch("/api/schedule-events"),
      ]);
      if (!response.ok || !shiftResponse.ok || !eventResponse.ok) throw new Error("load failed");
      const eventBody = (await eventResponse.json()) as { events: NonNullable<ScheduleFeed["events"]> };
      const settingsBody = settingsResponse?.ok ? ((await settingsResponse.json().catch(() => null)) as { settings: { restMinimumHours: number } } | null) : null;
      const body = (await response.json()) as ScheduleFeed;
      const shiftBody = (await shiftResponse.json()) as { shifts: NonNullable<ScheduleFeed["shifts"]>; roles: ShiftRole[] };
      if (!live.current || request !== latest.current) return;
      if (formOpenNow.current && loaded.current) {
        // Started before the form opened; load again once it closes.
        setStale(true);
        return;
      }
      // The paydays already loaded stay until this load's own answer comes.
      setFeed((previous) => ({ ...body, shifts: shiftBody.shifts, events: eventBody.events, pay: previous?.pay }));
      setRoles(shiftBody.roles);
      // A failed settings load keeps the last rest minimum, or none, so no warning is made up.
      if (settingsBody) setRestMinimum(settingsBody.settings.restMinimumHours);
      loaded.current = true;
      setFailed(false);
    } catch {
      // A schedule already on screen stays; the failure shows only when nothing has loaded.
      if (live.current && request === latest.current) setFailed(!loaded.current);
      return;
    }
    const payBody = await payRequest;
    if (!live.current || request !== latest.current) return;
    if (formOpenNow.current) {
      // A form opened while paydays were on their way: they join once it closes.
      setStale(true);
      return;
    }
    // A failed payday request keeps the paydays already loaded; an answer with none clears them.
    setFeed((previous) => (previous ? { ...previous, pay: payBody ? { ...payBody, from: "", to: "" } : previous.pay } : previous));
    setPayTrouble((trouble) => (payBody ? null : feedHadPay.current || trouble === "refresh" ? "refresh" : "load"));
    if (payBody) feedHadPay.current = true;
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

  const [filter, setFilter] = useState<ScheduleShow>(readFilter);
  // Paydays run two years each way from today. Every part of the card reads this one feed, so all see the same paydays.
  const windowed = useMemo(() => (feed?.pay ? { ...feed, pay: { ...feed.pay, ...paydayWindow(todayDay) } } : feed), [feed, todayDay]);
  const allItems = useMemo(() => (windowed ? scheduleItems(windowed) : []), [windowed]);
  // Open tasks and offers with no date: the calendar can't place them, so Coming up lists them last.
  const allUndated = useMemo(() => (feed ? undatedItems(feed) : []), [feed]);
  // The Filter covers what Coming up lists, dated or not; the calendar itself takes the dated ones only.
  const filterable = useMemo(() => [...allItems, ...allUndated], [allItems, allUndated]);
  const kindChoices = useMemo(() => scheduleKinds(filterable, canAddApplicationItems), [filterable, canAddApplicationItems]);
  const jobIds = useMemo(() => scheduleJobIds(filterable), [filterable]);
  // A kept kind or job that isn't on the calendar now narrows nothing; the choice stays for when it is.
  const shown = useMemo<ScheduleShow>(
    () => ({
      kinds: filter.kinds.filter((kind) => kindChoices.some((choice) => choice.value === kind)),
      job: jobIds.includes(filter.job) ? filter.job : "",
    }),
    [filter, kindChoices, jobIds],
  );
  const filtersOn = shown.kinds.length + (shown.job ? 1 : 0);
  const items = useMemo(() => filterSchedule(allItems, shown), [allItems, shown]);
  const undated = useMemo(() => filterSchedule(allUndated, shown), [allUndated, shown]);

  function changeFilter(next: ScheduleShow) {
    setFilter(next);
    writeFilter(next);
  }
  const clashes = useMemo(() => shiftClashes(allItems), [allItems]);
  useEffect(() => {
    setReading((current) => {
      if (!current) return current;
      // A payday keeps its id when it moves, so its card follows it to the new day's cell.
      const pay = current.item.kind === "pay";
      const fresh = [...allItems, ...allUndated].find((item) => item.kind === current.item.kind && item.id === current.item.id && (pay || item.day === current.item.day));
      if (!fresh) return null;
      if (fresh === current.item) return current;
      if (fresh.day === current.item.day) return { ...current, item: fresh };
      const anchor = cells.current.get(fresh.day) ?? (current.anchor.isConnected ? current.anchor : null);
      return anchor ? { item: fresh, anchor } : null;
    });
  }, [allItems, allUndated]);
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
  const periodRef = useRef<HTMLButtonElement>(null);
  const periodName = mode === "week" ? weekTitle(start) : mode === "year" ? start.slice(0, 4) : navigation.monthYearLabel;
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

  /** Opens an item to read, beside what was clicked. */
  function openItem(item: ScheduleItem, anchor: HTMLElement) {
    setReading({ item, anchor });
  }

  /** Opens the add form on Event, on the picked day when there is one. */
  function add(day: string | null = picked) {
    setReading(null);
    setEditedFrom(null);
    setDraft({ title: "", day: day ?? undefined });
    // The forms sit in the panel's body, which a folded panel leaves out.
    if (panel?.folded) panel.onFold();
    openForm("event", null);
  }

  function editItem(item: ScheduleItem) {
    // A payday is changed in pay settings, never here.
    if (item.kind === "pay") return;
    setEditedFrom(reading);
    setReading(null);
    openForm(item.kind, item.id);
  }

  const adding = form && form.id === null && form.kind !== "interview" && form.kind !== "offer" ? form.kind : null;
  const kindTabs = adding ? <KindTabs value={adding} onChange={(kind) => setForm((open) => (open ? { ...open, kind, id: null } : open))} /> : undefined;

  /** After a save or a delete the item's row may be gone: the keyboard goes back to it, or to the period. */
  function refocus(anchor: HTMLElement | undefined) {
    window.setTimeout(() => {
      if (anchor?.isConnected && anchor.tagName === "BUTTON") anchor.focus();
      else periodRef.current?.focus();
    }, 0);
  }

  /** When a row says it happens: a shift's times, a range's day, a time, All day, or Due. */
  /** A form closed: after Cancel on a change, the item opens to read again. */
  function closeForm() {
    // A save started in an earlier opening may land after another form opened: that one stays.
    if (shownOpening !== openings.current) return;
    setForm(null);
    if (editedFrom?.anchor.isConnected) setReading(editedFrom);
    setEditedFrom(null);
  }

  /** A form saved: it closed first, and what it changed is read again from the calendar. */
  function savedForm() {
    void reload();
    if (shownOpening !== openings.current) return;
    const back = editedFrom?.anchor;
    setReading(null);
    setEditedFrom(null);
    refocus(back);
  }

  function whenOf(item: ScheduleItem): string {
    if (item.kind === "shift" && item.time && item.until) return shiftTimes(item.time, item.until, timeFormat);
    if (item.kind === "event") {
      const day = spanText(item);
      if (day) return day;
      return item.time ? clock(item.time, timeFormat) : "All day";
    }
    if (item.kind === "pay") return "Payday";
    if (!item.day) return "No date";
    return item.time ? clock(item.time, timeFormat) : "Due";
  }

  function row(item: ScheduleItem) {
    const time = whenOf(item);
    const overlaps = clashes.get(item.id) ?? [];
    const gap = rest.get(item.id);
    const spoken = overlaps.map((c) => `, overlaps ${c.with.title} ${clockRange(c.from, c.to, timeFormat)}`).join("") + (gap ? `, ${restLabel(gap)}` : "");
    return (
      <li key={`${item.kind}-${item.id}`}>
        <button
          type="button"
          className={`sched-item is-${item.kind}${item.done ? " is-done" : ""}${overlaps.length > 0 ? " is-clash" : ""}`}
          aria-label={`${item.title}, ${item.detail}, ${time === "Due" || time === "Payday" ? time.toLowerCase() : time}${spoken}`}
          onClick={(event) => openItem(item, event.currentTarget)}
        >
          <span className="sched-time">{item.day ? time : ""}</span>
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
            <h3 className="sched-heading">{dayName(picked)}</h3>
            <span className="sched-list-tools">
              <button type="button" className="sched-link" aria-label="Add on this day" onClick={() => add(picked)}>
                <Plus size={13} aria-hidden="true" />
                Add
              </button>
              <button type="button" className="sched-link" onClick={() => setPicked(null)}>
                Coming up
              </button>
            </span>
          </div>
          <div className="sched-list-box">
            {day.length === 0 ? <p className="sched-note">Nothing on this day.</p> : <ul className="sched-items">{day.map(row)}</ul>}
          </div>
        </>
      );
    }
    // With nothing ahead, the calendar says enough on its own.
    const total = upcoming.overdue.length + upcoming.days.reduce((n, d) => n + d.items.length, 0) + undated.length;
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
      </div>
    );
    if (folded) return head;
    const overdue = upcoming.overdue;
    const days = upcoming.days;
    return (
      <>
        {head}
        <div id={listId} className="sched-list-box">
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
        {undated.length > 0 ? (
          <>
            <h4 className="sched-day">No date</h4>
            <ul className="sched-items">{undated.map(row)}</ul>
          </>
        ) : null}
        </div>
      </>
    );
  }

  const listed = list();
  if (hideWhenEmpty && (!feed || (allItems.length === 0 && allUndated.length === 0))) return null;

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
          <button
            type="button"
            className="sched-step-btn sched-today"
            aria-label="Back to today"
            title="Back to today"
            disabled={atToday}
            onClick={() => {
              choose(mode, todayDay);
              // Today turns itself off; the keyboard goes to the period's name.
              periodRef.current?.focus();
            }}
          >
            Today
          </button>
          {/* The menu's hidden parts sit inside, so they take no gap in the header. */}
          <span className="sched-view-wrap">{viewMenu}</span>
          {/* Always there, as in Activity: with nothing on the calendar it says so. */}
          <DropdownMenu
            renderTrigger={(props) => (
              <button
                {...props}
                type="button"
                className={`sched-filter${filtersOn ? " is-on" : ""}`}
                aria-label={filtersOn ? `Filter, ${filtersOn} on` : "Filter"}
                title={filtersOn ? `Filter · ${filtersOn} on` : "Filter"}
              >
                <ListFilter size={14} aria-hidden="true" />
                {filtersOn ? (
                  <span className="sched-filter-badge" aria-hidden="true">
                    {filtersOn}
                  </span>
                ) : null}
              </button>
            )}
            alignment="end"
            // Anchored on every device: the default loads a bottom sheet for touch on first open.
            presentation="popover"
          >
            <DropdownMenuGroup title="Show">
              {kindChoices.length === 0 ? <DropdownMenuItem label="Nothing on the calendar yet" isDisabled /> : null}
              {kindChoices.map((kind) => (
                <DropdownMenuCheckboxItem
                  key={kind.value}
                  label={kind.label}
                  value={shown.kinds.includes(kind.value)}
                  hasCloseOnSelect={false}
                  onChange={(checked) =>
                    changeFilter({
                      ...shown,
                      kinds: KIND_FILTERS.filter((value) => (value === kind.value ? checked : shown.kinds.includes(value))),
                    })
                  }
                  endContent={<span className="sched-menu-count">{filterSchedule(filterable, { kinds: [kind.value], job: shown.job }).length}</span>}
                />
              ))}
            </DropdownMenuGroup>
            {jobIds.length > 0 ? (
              <>
                <DropdownMenuDivider />
                <DropdownMenuRadioGroup
                  label="Job"
                  value={shown.job || "all"}
                  hasCloseOnSelect={false}
                  onChange={(value) => changeFilter({ ...shown, job: value === "all" ? "" : value })}
                >
                  <DropdownMenuRadioItem value="all" label="All jobs" />
                  {jobIds.map((id) => {
                    // A job with only paydays, such as a past one, isn't among the shift roles: its pay names it.
                    const role = roles.find((item) => item.id === id) ?? feed?.pay?.jobs.find((item) => item.id === id);
                    return (
                      <DropdownMenuRadioItem
                        key={id}
                        value={id}
                        label={role ? (role.organization ? `${role.title} · ${role.organization}` : role.title) : "A job"}
                        endContent={<span className="sched-menu-count">{filterSchedule(filterable, { kinds: shown.kinds, job: id }).length}</span>}
                      />
                    );
                  })}
                </DropdownMenuRadioGroup>
              </>
            ) : null}
          </DropdownMenu>
          <button
            type="button"
            className="sched-add"
            aria-label="Add to schedule"
            title={picked ? `Add on ${dayName(picked)}` : "Add to schedule"}
            // The forms need the schedule; until it loads, an opened form would never show.
            disabled={!feed}
            onClick={() => add()}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        </>
      }
    >
      {next ? (
        <button type="button" className="sched-next" title={next.text} onClick={(event) => openItem(next.item, event.currentTarget)}>
          {next.text}
        </button>
      ) : null}
      <div className="sched-period-row">
        <button type="button" className="sched-step-btn" aria-label={`Previous ${STEP_NAMES[mode]}`} title={`Previous ${STEP_NAMES[mode]}`} onClick={() => step(-1)}>
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <h3 className="sched-period" aria-live="polite">
          <button
            ref={periodRef}
            type="button"
            className="sched-period-btn"
            aria-haspopup="dialog"
            aria-expanded={picking !== null}
            title={mode === "year" ? "Go to a year" : "Go to a month"}
            onClick={(event) => setPicking(picking ? null : event.currentTarget)}
          >
            {periodName}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        </h3>
        <button type="button" className="sched-step-btn" aria-label={`Next ${STEP_NAMES[mode]}`} title={`Next ${STEP_NAMES[mode]}`} onClick={() => step(1)}>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        {weekMinutes > 0 && atToday ? <span className="sched-week-hours">{`${hoursLabel(weekMinutes)} this week`}</span> : null}
      </div>
      {mode === "week" ? (
        <ScheduleWeek items={items} today={todayDay} start={start} rest={rest} onOpen={openItem} onPickDay={setPicked} />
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
        {weeks.map((week) => {
          const lanes = monthLanes(items, week.map((cell) => cell.iso));
          return (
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
                  </button>
                </span>
              );
            })}
            {/* Mouse shortcuts to what a day holds; the keyboard reads the same items in the day's list. */}
            <div className="sched-lanes" aria-hidden="true">
              {lanes.bars.map((bar) => (
                <span
                  key={`${bar.item.kind}-${bar.item.id}-${bar.from}`}
                  className={`sched-bar-m is-${bar.item.kind}${bar.before ? " is-before" : ""}${bar.after ? " is-after" : ""}${bar.item.done ? " is-done" : ""}`}
                  style={{ gridColumn: `${bar.from + 1} / ${bar.to + 2}`, gridRow: bar.lane + 1 }}
                  title={`${bar.item.title} · ${whenOf(bar.item)}`}
                  onClick={(event: MouseEvent<HTMLSpanElement>) => openItem(bar.item, event.currentTarget)}
                >
                  {bar.item.time && bar.item.kind !== "event" ? <span className="sched-bar-time">{clock(bar.item.time, timeFormat)}</span> : null}
                  {bar.item.kind === "task" ? (bar.item.done ? "✓ " : "☐ ") : null}
                  {bar.item.title}
                </span>
              ))}
              {lanes.hidden.map((count, i) =>
                count > 0 ? (
                  <span key={`more-${i}`} className="sched-more" style={{ gridColumn: i + 1, gridRow: 4 }}>
                    {`+${count}`}
                  </span>
                ) : null,
              )}
            </div>
          </div>
          );
        })}
      </div>
        </>
      )}
      {payTrouble ? (
        <p className="sched-note" role="status">
          {payTrouble === "refresh" ? "Paydays couldn't be refreshed." : "Paydays couldn't be loaded."}
        </p>
      ) : null}
      {listed ? <div className="sched-list">{listed}</div> : null}
      {feed ? (
        <>
          {/* Hears input from whichever form is open, through its dialog. */}
          <div className="sched-forms" onInput={markInput} onChange={markInput}>
          <EventForm
            feed={windowed!}
            roles={roles}
            editing={form?.kind === "event" && form.id ? { eventId: form.id } : null}
            isOpen={form?.kind === "event"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={savedForm}
            kinds={adding === "event" ? kindTabs : undefined}
            seed={draft}
            onTitle={(title) => setDraft((current) => ({ ...current, title }))}
          />
          <ShiftForm
            feed={windowed!}
            roles={roles}
            restMinimumHours={restMinimum}
            onTypesSaved={(roleId, types) => setRoles((all) => all.map((item) => (item.id === roleId ? { ...item, namedShifts: types } : item)))}
            editing={form?.kind === "shift" && form.id ? { shiftId: form.id } : null}
            isOpen={form?.kind === "shift"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={() => {
              savedForm();
              onShiftsChanged?.();
            }}
            kinds={adding === "shift" ? kindTabs : undefined}
            seed={draft}
          />
          <TaskForm
            feed={windowed!}
            editing={form?.kind === "task" && form.id ? { taskId: form.id } : null}
            isOpen={form?.kind === "task"}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={savedForm}
            kinds={adding === "task" ? kindTabs : undefined}
            seed={draft}
            onTitle={(title) => setDraft((current) => ({ ...current, title }))}
          />
          <InterviewForm
            feed={windowed!}
            editing={form?.kind === "interview" && form.id ? { interviewId: form.id } : null}
            isOpen={form?.kind === "interview" && form.id !== null}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={savedForm}
            onOpenOpportunities={closeForm}
          />
          <OfferForm
            feed={windowed!}
            editing={form?.kind === "offer" && form.id ? { offerId: form.id } : null}
            isOpen={form?.kind === "offer" && form.id !== null}
            onClose={closeForm}
            onSaving={onSaving}
            onPicked={markInput}
            onSaved={savedForm}
            onOpenOpportunities={closeForm}
          />
          </div>
          {reading ? (
            <ScheduleItemCard
              key={`${reading.item.kind}-${reading.item.id}-${reading.item.day}`}
              item={reading.item}
              anchor={reading.anchor}
              feed={windowed!}
              onClose={(refocus) => {
                const back = reading.anchor;
                setReading(null);
                if (refocus && back.isConnected && back.tagName === "BUTTON") back.focus();
              }}
              onEdit={() => editItem(reading.item)}
              onOpenApplication={() => {
                setReading(null);
                onOpenOpportunities();
              }}
              applicationShown={canAddApplicationItems}
              onPayChanged={() => void reload()}
              onSaving={onSaving}
              onRemoved={() => {
                // Only this card closes: one opened since its removal started stays open.
                if (readingNow.current === reading) {
                  refocus(reading.anchor);
                  setReading(null);
                }
                void reload();
                if (reading.item.kind === "shift") onShiftsChanged?.();
              }}
            />
          ) : null}
        </>
      ) : null}
      {picking ? (
        <PeriodPicker
          anchor={picking}
          view={mode}
          year={Number(start.slice(0, 4))}
          month={Number(start.slice(5, 7)) - 1}
          onGo={(year, month) => {
            setPicking(null);
            setStart(pickTarget(mode, year, month, todayDay));
            setStop(null);
            setPicked(null);
            periodRef.current?.focus();
          }}
          onClose={(refocus) => {
            setPicking(null);
            if (refocus) periodRef.current?.focus();
          }}
        />
      ) : null}
    </HomePanel>
  );
}
